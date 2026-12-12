package com.craviifoods.resq.listener

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.telephony.TelephonyManager
import android.util.Log
import android.Manifest
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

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

    // Accelerometer triggers (see MotionTrigger).
    const val ACTION_SHAKE_SOS = "resq-shake-sos"
    const val ACTION_CRASH_DETECTED = "resq-crash-detected"
    /** "I'm OK" on the crash notification — cancels the countdown. */
    const val ACTION_CRASH_OK = "resq-crash-ok"

    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    /** Disguise mode: plain notification, no SOS buttons, nothing that says RESQ. */
    const val EXTRA_DISCREET = "discreet"

    const val CHANNEL_ID = "resq-armed-service"
    const val NOTIFICATION_ID = 4711
    const val CRASH_CHANNEL_ID = "resq-crash-alert"
    const val CRASH_NOTIFICATION_ID = 4713

    private const val PREFS = "resq-listener"
    private const val PREF_ARMED = "armed"
    private const val PREF_SHAKE = "shake"
    private const val PREF_CRASH = "crash"
    // Find-my-phone over SMS (see ResqSmsCommandReceiver). Read by the receiver
    // with no running service, so it lives in the same prefs.
    private const val PREF_FIND_ENABLED = "find_enabled"
    private const val PREF_FIND_PIN = "find_pin"
    // Numbers the SIM-change alert texts (the owner's emergency contacts),
    // stored newline-joined so the receiver can read them with no service.
    private const val PREF_FIND_NUMBERS = "find_numbers"
    // SIM-change alert (see SimWatch).
    private const val PREF_SIM_ALERT = "sim_alert"
    private const val PREF_SIM_FP = "sim_fingerprint"
    // Hardened mode: whether the remote WIPE command is allowed (opt-in).
    private const val PREF_WIPE_ALLOWED = "remote_wipe"
    // Theft-moment alert: burst the owner's contacts a location the instant the
    // phone is switched off or a SIM is pulled while armed (see ResqAntiTheft).
    private const val PREF_THEFT_ALERT = "theft_alert"

    private const val TAG = "ResqListener"

    @Volatile
    var isRunning = false
      private set

    /** The running service, so settings changes apply without a restart. */
    @Volatile
    private var instance: ResqListenerService? = null

    /** Saves the shake / crash switches and applies them to the running service. */
    fun setMotionTriggers(context: Context, shake: Boolean, crash: Boolean) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putBoolean(PREF_SHAKE, shake).putBoolean(PREF_CRASH, crash).apply()
      instance?.applyMotionPrefs()
    }

    fun dismissCrashAlert(context: Context) {
      NotificationManagerCompat.from(context).cancel(CRASH_NOTIFICATION_ID)
    }

    /** Saves the find-my-phone switch + secret locate code (used by the SMS receiver). */
    fun setFinderConfig(context: Context, enabled: Boolean, pin: String) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putBoolean(PREF_FIND_ENABLED, enabled).putString(PREF_FIND_PIN, pin).apply()
    }

    fun finderEnabled(context: Context): Boolean =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_FIND_ENABLED, false)

    fun finderPin(context: Context): String =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PREF_FIND_PIN, "")?.trim().orEmpty()

    /** Numbers the SIM-change alert texts. Stored newline-joined. */
    fun setFinderNumbers(context: Context, numbers: List<String>) {
      val clean = numbers.map { it.trim() }.filter { it.isNotEmpty() }
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putString(PREF_FIND_NUMBERS, clean.joinToString("\n")).apply()
    }

    fun finderNumbers(context: Context): List<String> =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PREF_FIND_NUMBERS, "")
        ?.split("\n")?.map { it.trim() }?.filter { it.isNotEmpty() } ?: emptyList()

    /** SIM-change alert on/off (see SimWatch). */
    fun setSimAlert(context: Context, enabled: Boolean) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(PREF_SIM_ALERT, enabled).apply()
    }

    fun simAlertEnabled(context: Context): Boolean =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_SIM_ALERT, false)

    /** The last-seen SIM fingerprint, so SimWatch can tell when it changes. */
    fun simFingerprint(context: Context): String =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PREF_SIM_FP, "").orEmpty()

    fun setSimFingerprint(context: Context, value: String) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PREF_SIM_FP, value).apply()
    }

    /** Whether the remote WIPE command may erase the phone (opt-in, off by default). */
    fun setRemoteWipeAllowed(context: Context, allowed: Boolean) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(PREF_WIPE_ALLOWED, allowed).apply()
    }

    fun remoteWipeAllowed(context: Context): Boolean =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_WIPE_ALLOWED, false)

    /** Theft-moment alert on/off: texts a location on shutdown / SIM pull (see ResqAntiTheft). */
    fun setTheftAlert(context: Context, enabled: Boolean) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(PREF_THEFT_ALERT, enabled).apply()
    }

    fun theftAlertEnabled(context: Context): Boolean =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(PREF_THEFT_ALERT, false)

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
  private var motionTrigger: MotionTrigger? = null
  private var theftReceiver: BroadcastReceiver? = null

  // Tracks SIM presence so the theft watch alerts only on the present→absent
  // edge, not on every SIM_STATE_CHANGED (there are several during boot).
  @Volatile
  private var simWasPresent = true

  private fun applyMotionPrefs() {
    val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val trigger = motionTrigger ?: MotionTrigger(this) { action -> onMotion(action) }.also { motionTrigger = it }
    trigger.configure(prefs.getBoolean(PREF_SHAKE, false), prefs.getBoolean(PREF_CRASH, false))
  }

  private fun onMotion(action: String) {
    if (action == ACTION_CRASH_DETECTED) postCrashAlert()
    dispatch(action)
  }

  /**
   * Loud, heads-up "Are you OK?" — posted natively the instant a crash is
   * suspected, before JS even hears about it. JS runs the countdown and sends
   * the SOS if nobody taps "I'm OK".
   */
  private fun postCrashAlert() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java)
      if (manager.getNotificationChannel(CRASH_CHANNEL_ID) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CRASH_CHANNEL_ID, "Crash alerts", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Asks if you're OK after a possible crash, before sending an SOS."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 600, 300, 600, 300, 600)
          },
        )
      }
    }
    val builder = NotificationCompat.Builder(this, CRASH_CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_dialog_alert)
      .setContentTitle("Are you OK?")
      .setContentText("A possible crash was detected. An SOS will be sent in 30 seconds.")
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setAutoCancel(true)
      .addAction(0, "I'm OK — cancel", actionIntent(ACTION_CRASH_OK, 3))
    launchIntent(this)?.let {
      builder.setContentIntent(it)
      // Lights the screen up over the lock screen where the OS allows it.
      builder.setFullScreenIntent(it, true)
    }
    try {
      NotificationManagerCompat.from(this).notify(CRASH_NOTIFICATION_ID, builder.build())
    } catch (_: SecurityException) {
      // Notification permission off — JS's countdown still runs.
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        shutdown()
        return START_NOT_STICKY
      }
      ACTION_SOS, ACTION_RECORD, ACTION_CRASH_OK -> {
        if (intent.action == ACTION_CRASH_OK) dismissCrashAlert(this)
        dispatch(intent.action!!)
        // A tap on a stale notification can start us without the foreground
        // part; don't linger in that state.
        if (!isRunning) stopSelf(startId)
        return START_NOT_STICKY
      }
    }

    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "RESQ is armed"
    val body = intent?.getStringExtra(EXTRA_BODY) ?: "Listening for your phrase."
    val discreet = intent?.getBooleanExtra(EXTRA_DISCREET, false) ?: false
    val notification = buildNotification(title, body, discreet)

    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        // Location type too, when location permission is granted: without it
        // Android refuses location to a backgrounded app, so an SOS triggered
        // by voice or the volume keys went out with no location at all.
        // Android 14+ throws if a declared type's permission is missing, so
        // only add it when granted.
        var types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (hasLocationPermission()) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        startForeground(NOTIFICATION_ID, notification, types)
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
    instance = this
    applyMotionPrefs()
    registerTheftWatch()
    isRunning = true
    setArmedFlag(this, true)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    volumeTrigger?.stop()
    volumeTrigger = null
    motionTrigger?.stop()
    motionTrigger = null
    if (instance === this) instance = null
    unregisterTheftWatch()
    releaseWakeLock()
    isRunning = false
    super.onDestroy()
  }

  private fun shutdown() {
    setArmedFlag(this, false)
    volumeTrigger?.stop()
    volumeTrigger = null
    motionTrigger?.stop()
    motionTrigger = null
    if (instance === this) instance = null
    unregisterTheftWatch()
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

  private fun hasLocationPermission(): Boolean =
    ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED ||
      ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED

  /**
   * While armed, watch for the two theft-moment signals — the phone being
   * switched off (ACTION_SHUTDOWN) and a SIM being pulled (SIM_STATE_CHANGED).
   * Both are protected/implicit broadcasts a manifest receiver on modern
   * Android wouldn't get, so they're registered dynamically here for as long as
   * the service runs. Either one fires ResqAntiTheft.burst.
   */
  private fun registerTheftWatch() {
    if (theftReceiver != null) return
    val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    simWasPresent = tm?.simState == TelephonyManager.SIM_STATE_READY
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
          Intent.ACTION_SHUTDOWN -> ResqAntiTheft.burst(ctx, ResqAntiTheft.Reason.SHUTDOWN)
          "android.intent.action.SIM_STATE_CHANGED" -> {
            val state = (ctx.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager)?.simState
            if (simWasPresent && state == TelephonyManager.SIM_STATE_ABSENT) {
              ResqAntiTheft.burst(ctx, ResqAntiTheft.Reason.SIM_REMOVED)
            }
            if (state == TelephonyManager.SIM_STATE_READY || state == TelephonyManager.SIM_STATE_ABSENT) {
              simWasPresent = state == TelephonyManager.SIM_STATE_READY
            }
          }
        }
      }
    }
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SHUTDOWN)
      addAction("android.intent.action.SIM_STATE_CHANGED")
    }
    try {
      ContextCompat.registerReceiver(this, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
      theftReceiver = receiver
    } catch (e: Exception) {
      Log.w(TAG, "theft watch register failed", e)
    }
  }

  private fun unregisterTheftWatch() {
    theftReceiver?.let {
      try {
        unregisterReceiver(it)
      } catch (e: Exception) {
      }
    }
    theftReceiver = null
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

  private fun buildNotification(title: String, body: String, discreet: Boolean): Notification {
    ensureChannel(this)
    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(if (discreet) android.R.drawable.ic_menu_info_details else android.R.drawable.ic_btn_speak_now)
      .setContentTitle(title)
      .setContentText(body)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
    if (!discreet) {
      builder
        .addAction(0, "Send SOS now", actionIntent(ACTION_SOS, 1))
        .addAction(0, "Start recording", actionIntent(ACTION_RECORD, 2))
    }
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
