package com.craviifoods.resq.listener

import android.app.admin.DevicePolicyManager
import android.content.Context
import android.os.Build
import android.util.Log

/**
 * Thin wrapper over DevicePolicyManager for RESQ's Hardened mode. Every call is
 * safe to make unconditionally — it checks what level RESQ actually has and
 * quietly does nothing (returning false) if it isn't allowed, so callers don't
 * have to branch on API level or admin state.
 *
 * Two levels:
 *  - DEVICE ADMIN (one-tap approval): lock the screen, wipe the phone.
 *  - DEVICE OWNER (adb, one-time, on a reset phone): also turn location on and
 *    disable the status bar.
 */
internal object ResqAdmin {

  private const val TAG = "ResqAdmin"

  private fun dpm(context: Context): DevicePolicyManager =
    context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager

  fun isAdminActive(context: Context): Boolean =
    try {
      dpm(context).isAdminActive(ResqDeviceAdminReceiver.component(context))
    } catch (e: Exception) {
      false
    }

  fun isDeviceOwner(context: Context): Boolean =
    try {
      dpm(context).isDeviceOwnerApp(context.packageName)
    } catch (e: Exception) {
      false
    }

  /** Locks the screen now (remote LOCK). Needs device admin. */
  fun lock(context: Context): Boolean {
    if (!isAdminActive(context)) return false
    return try {
      dpm(context).lockNow()
      true
    } catch (e: Exception) {
      Log.w(TAG, "lockNow failed", e)
      false
    }
  }

  /** Factory-resets the phone (remote WIPE). Needs device admin. Irreversible. */
  fun wipe(context: Context): Boolean {
    if (!isAdminActive(context)) return false
    return try {
      dpm(context).wipeData(0)
      true
    } catch (e: Exception) {
      Log.w(TAG, "wipeData failed", e)
      false
    }
  }

  /** Turns location services on. Needs Device Owner. Returns whether it could. */
  fun enableLocation(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !isDeviceOwner(context)) return false
    return try {
      dpm(context).setLocationEnabled(ResqDeviceAdminReceiver.component(context), true)
      true
    } catch (e: Exception) {
      Log.w(TAG, "setLocationEnabled failed", e)
      false
    }
  }

  /** Hides / shows the status bar (and its pull-down). Needs Device Owner. */
  fun setStatusBarDisabled(context: Context, disabled: Boolean): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || !isDeviceOwner(context)) return false
    return try {
      dpm(context).setStatusBarDisabled(ResqDeviceAdminReceiver.component(context), disabled)
    } catch (e: Exception) {
      Log.w(TAG, "setStatusBarDisabled failed", e)
      false
    }
  }
}
