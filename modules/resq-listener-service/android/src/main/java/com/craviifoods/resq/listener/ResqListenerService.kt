package com.craviifoods.resq.listener

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat

/**
 * Microphone foreground service that keeps the RESQ process — and with it the
 * JS wake-phrase listener (useWakeWordListener + expo-speech-recognition) —
 * alive while the app is backgrounded or the screen is off.
 *
 * It does no recognition itself. Android only lets a backgrounded app keep
 * using the microphone while it runs a foreground service of type
 * "microphone" with a visible notification; this is that service. The
 * notification doubles as the always-there manual trigger ("Send SOS now" /
 * "Start recording"), forwarded to JS through [actionListener].
 *
 * Android 14+ forbids STARTING a microphone foreground service from the
 * background (including after a reboot), so this is only ever started while
 * RESQ is on screen, and it is deliberately not sticky: if the system kills
 * the process, the JS listener is gone too, and the backend heartbeat sweep
 * is what notices the phone went quiet.
 */
class ResqListenerService : Service() {

  companion object {
    const val ACTION_START = "com.craviifoods.resq.listener.START"
    const val ACTION_STOP = "com.craviifoods.resq.listener.STOP"

    // Same identifiers the JS notification actions use (notificationService.ts),
    // so the provider can handle both through one code path.
    const val ACTION_SOS = "resq-sos-now"
    const val ACTION_RECORD = "resq-record-now"

    // Volume-up press sequences (see VolumeKeyTrigger): 5 = record, 6+ = SOS.
    const val ACTION_VOLUME_RECORD = "resq-volume-record"
    const val ACTION_VOLUME_SOS = "resq-volume-sos"

    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"

    const val CHANNEL_ID = "resq-armed-service"
    const val NOTIFICATION_ID = 4711

    private const val PREFS = "resq-listener"
    private const val PREF_ARMED = "armed"

    @Volatile
    var isRunning = false
      private set

    /** Set by the Expo module while JS is observing. */
    @Volatile
    var actionListener: ((String) -> Unit)? = null

    /** Remembered so the boot receiver knows to prompt a re-arm. */
    fun setArmedFlag(context: Context, armed: Boolean) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit().putBoolean(PREF_ARMED, armed).apply()
    }

    fun wasArmed(context: Context): Boolean =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_ARMED, false)

    fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      val channel = NotificationChannel(CHANNEL_ID, "RESQ armed", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shown while RESQ is listening for your phrase in the background."
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }

    fun launchIntent(context: Context): PendingIntent? {
      val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      return PendingIntent.getActivity(
        context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }
  }

  private var wakeLock: PowerManager.WakeLock? = null
  private var volumeTrigger: VolumeKeyTrigger? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        shutdown()
        return START_NOT_STICKY
      }
      ACTION_SOS, ACTION_RECORD -> {
        dispatch(intent.action!!)
        // A tap on a stale notification can start us without the foreground
        // part; don't linger in that state.
        if (!isRunning) stopSelf(startId)
        return START_NOT_STICKY
      }
    }

    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "RESQ is armed"
    val body = intent?.getStringExtra(EXTRA_BODY) ?: "Listening for your phrase."
    val notification = buildNotification(title, body)

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      // Missing RECORD_AUDIO, or the OS refused a background start.
      isRunning = false
      stopSelf(startId)
      return START_NOT_STICKY
    }

    acquireWakeLock()
    if (volumeTrigger == null) {
      volumeTrigger = VolumeKeyTrigger(this) { action -> dispatch(action) }.also { it.start() }
    }
    isRunning = true
    setArmedFlag(this, true)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    volumeTrigger?.stop()
    volumeTrigger = null
    releaseWakeLock()
    isRunning = false
    super.onDestroy()
  }

  private fun shutdown() {
    setArmedFlag(this, false)
    volumeTrigger?.stop()
    volumeTrigger = null
    releaseWakeLock()
    isRunning = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    stopSelf()
  }

  private fun dispatch(action: String) {
    val listener = actionListener
    if (listener != null) {
      listener(action)
    } else {
      // JS isn't attached — at least bring the app up so the person can act.
      launchIntent(this)?.send()
    }
  }

  private fun buildNotification(title: String, body: String): Notification {
    ensureChannel(this)
    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle(title)
      .setContentText(body)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .addAction(0, "Send SOS now", actionIntent(ACTION_SOS, 1))
      .addAction(0, "Start recording", actionIntent(ACTION_RECORD, 2))
    launchIntent(this)?.let { builder.setContentIntent(it) }
    return builder.build()
  }

  private fun actionIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, ResqListenerService::class.java).setAction(action)
    return PendingIntent.getService(
      this, requestCode, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }

  // Held for as long as RESQ is armed — the CPU has to stay awake for the
  // recognizer to keep hearing with the screen off. Released on disarm.
  @SuppressLint("WakelockTimeout")
  private fun acquireWakeLock() {
    if (wakeLock?.isHeld == true) return
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "resq:listener").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  private fun releaseWakeLock() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }
}
