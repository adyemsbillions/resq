package com.craviifoods.resq.listener

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * SIM-change alert. When the phone reboots with a different SIM — the usual
 * first move after a phone is stolen, since the SIM slot needs the phone
 * powered off — RESQ silently texts the owner's contacts that the SIM changed,
 * with the new network / number (where Android still lets an app read it) and
 * the phone's location. So even once a "RESQ FIND" to the old number stops
 * reaching it, the owner learns the new number and can locate the phone again.
 *
 * Honest about the platform: modern Android (10+) hides the SIM serial and
 * phone number from ordinary apps, so detection leans on what is still
 * readable — the carrier, country and subscription id — and the new number may
 * come back "unknown". The alert's real payload is the location and the fact
 * that the SIM changed. On the older budget phones common in Nigeria, the full
 * serial is usually still readable, which makes detection exact.
 */
internal object SimWatch {

  private const val TAG = "ResqSimWatch"
  private const val LOCATION_TIMEOUT_MS = 8000L

  /** Compares the current SIM against the stored baseline; alerts on a change. Safe to call often. */
  fun check(context: Context) {
    if (!ResqListenerService.simAlertEnabled(context)) return

    val current = fingerprint(context)
    if (current.isEmpty()) return // no SIM, or nothing readable to compare

    val previous = ResqListenerService.simFingerprint(context)
    ResqListenerService.setSimFingerprint(context, current)

    // First time we've seen a SIM (or it's unchanged): record the baseline, don't alert.
    if (previous.isEmpty() || previous == current) return

    val numbers = ResqListenerService.finderNumbers(context)
    if (numbers.isEmpty()) {
      Log.w(TAG, "SIM changed but no contacts to alert")
      return
    }

    val location = ResqLocation.best(context, LOCATION_TIMEOUT_MS)
    val message = buildString {
      append("RESQ ALERT: the SIM in this phone has changed. It may have been lost or stolen.\n")
      append(describeSim(context))
      append("\n")
      append(ResqLocation.describe(location))
    }
    var sent = 0
    for (n in numbers) if (ResqSms.send(context, n, message)) sent += 1
    Log.i(TAG, "SIM change alert sent to $sent of ${numbers.size} contact(s)")
  }

  private fun hasPhoneState(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE) ==
      PackageManager.PERMISSION_GRANTED

  /**
   * A best-effort identity for the current SIM: the serial if the OS still
   * hands it over, plus carrier, country and subscription id — enough to notice
   * a swap even when the serial is hidden.
   */
  private fun fingerprint(context: Context): String {
    val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return ""
    if (tm.simState != TelephonyManager.SIM_STATE_READY) return ""
    val parts = mutableListOf<String>()
    if (hasPhoneState(context)) {
      try {
        @Suppress("DEPRECATION", "HardwareIds")
        val serial = tm.simSerialNumber
        if (!serial.isNullOrEmpty()) parts.add("icc:$serial")
      } catch (e: Exception) {
      }
      try {
        val subId = SubscriptionManager.getDefaultSubscriptionId()
        if (subId != SubscriptionManager.INVALID_SUBSCRIPTION_ID) parts.add("sub:$subId")
      } catch (e: Exception) {
      }
    }
    tm.simOperator?.takeIf { it.isNotEmpty() }?.let { parts.add("op:$it") }
    tm.simOperatorName?.takeIf { it.isNotEmpty() }?.let { parts.add("nm:$it") }
    tm.simCountryIso?.takeIf { it.isNotEmpty() }?.let { parts.add("cc:$it") }
    return parts.joinToString("|")
  }

  private fun describeSim(context: Context): String {
    val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
      ?: return "New SIM details are unavailable."
    val carrier = tm.simOperatorName?.takeIf { it.isNotEmpty() } ?: "unknown network"
    val country = tm.simCountryIso?.uppercase()?.takeIf { it.isNotEmpty() } ?: "?"
    var number = "unknown"
    if (hasPhoneState(context)) {
      try {
        @Suppress("DEPRECATION", "HardwareIds")
        val line = tm.line1Number
        if (!line.isNullOrEmpty()) number = line
      } catch (e: Exception) {
      }
    }
    return "New network: $carrier ($country). New number: $number."
  }
}
