package com.craviifoods.resq.listener

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/**
 * After a reboot, Android 14+ does not allow a microphone foreground service
 * to be started from BOOT_COMPLETED. So instead of silently staying disarmed,
 * RESQ posts a notification asking the person to open it — opening the app
 * re-arms it, because the arm setting is still on.
 */
class ResqBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED) return

    // A SIM swap almost always means a reboot (the slot needs the phone off),
    // so boot is the moment to check — independent of whether RESQ was armed.
    try {
      SimWatch.check(context)
    } catch (e: Exception) {
      // Never let the SIM check stop the re-arm prompt below.
    }

    if (!ResqListenerService.wasArmed(context)) return

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      return
    }

    ResqListenerService.ensureChannel(context)
    val builder = NotificationCompat.Builder(context, ResqListenerService.CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle("RESQ is not listening")
      .setContentText("Your phone restarted. Tap to turn RESQ back on.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
    ResqListenerService.launchIntent(context)?.let { builder.setContentIntent(it) }

    try {
      NotificationManagerCompat.from(context).notify(ResqListenerService.NOTIFICATION_ID + 1, builder.build())
    } catch (_: SecurityException) {
      // Notification permission revoked between the check and the post.
    }
  }
}
