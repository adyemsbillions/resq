package com.craviifoods.resq.listener

import android.app.admin.DeviceAdminReceiver
import android.content.ComponentName
import android.content.Context

/**
 * Device-admin (and, when provisioned via adb, Device Owner) component for
 * RESQ's Hardened mode. The receiver itself stays empty — it exists so the OS
 * recognises RESQ as a device administrator, which is what lets [ResqAdmin]
 * lock or wipe the phone, turn location on, and disable the status bar.
 *
 * Enabling plain device-admin is a one-tap approval the owner gives on the
 * system screen. Becoming full Device Owner needs a one-time adb command on a
 * freshly-reset phone and cannot be done from inside the app:
 *     adb shell dpm set-device-owner com.craviifoods.resq/.listener.ResqDeviceAdminReceiver
 */
class ResqDeviceAdminReceiver : DeviceAdminReceiver() {
  companion object {
    fun component(context: Context): ComponentName =
      ComponentName(context.packageName, ResqDeviceAdminReceiver::class.java.name)
  }
}
