package com.craviifoods.resq.listener

import android.content.Context
import android.location.Location
import android.util.Log

/**
 * The theft-moment burst — RESQ's answer to "the thief switched it off / pulled
 * the SIM the instant they grabbed it."
 *
 * No app can track a phone that is already powered off with no SIM — that's
 * physics. What RESQ can do is react in the seconds BEFORE it goes dark. While
 * armed, [ResqListenerService] registers a receiver for ACTION_SHUTDOWN and SIM
 * removal; either one fires [burst], which grabs a location and texts the
 * owner's contacts "this phone is being switched off / its SIM was pulled — it
 * was last here", before the phone dies.
 *
 * Honest limits, same as everywhere in RESQ's anti-theft:
 *  - A forced power-off (holding the button for a hard reset) sends no
 *    ACTION_SHUTDOWN, so only an orderly "slide to power off" is caught.
 *  - At shutdown the radio is seconds from dying, so the text is best-effort —
 *    it may be queued but not transmitted. There's no time for a fresh GPS fix
 *    either, so the shutdown burst uses the most recent cached location.
 *  - On SIM removal there is no SIM to text FROM — so this only delivers on a
 *    dual-SIM phone (very common in Nigeria) where the second SIM is still in,
 *    or when the removed SIM was the non-default one.
 *
 * The real recovery play lives in [SimWatch]: when the phone is powered back on
 * with a new SIM, RESQ texts the owner the new number and current location.
 */
internal object ResqAntiTheft {

  private const val TAG = "ResqTheft"

  /** On SIM removal the phone is still on, so a short fresh fix is worth trying. */
  private const val SIM_FIX_TIMEOUT_MS = 6000L

  enum class Reason { SHUTDOWN, SIM_REMOVED }

  /**
   * Fire the theft-moment alert: the phone's location → the owner's contacts.
   * A no-op unless the owner turned the theft-moment alert on and has contacts.
   */
  fun burst(context: Context, reason: Reason) {
    if (!ResqListenerService.theftAlertEnabled(context)) return

    val numbers = ResqListenerService.finderNumbers(context)
    if (numbers.isEmpty()) {
      Log.w(TAG, "theft event ($reason) but no contacts to alert")
      return
    }

    // At shutdown there is no time for a fresh fix — the cached one is instant.
    // On SIM removal the phone is still running, so try briefly for a fresh fix.
    val location: Location? = when (reason) {
      Reason.SHUTDOWN -> ResqLocation.cached(context)
      Reason.SIM_REMOVED -> ResqLocation.best(context, SIM_FIX_TIMEOUT_MS)
    }

    val lead = when (reason) {
      Reason.SHUTDOWN ->
        "RESQ ALERT: this phone is being switched off. It may be lost or stolen."
      Reason.SIM_REMOVED ->
        "RESQ ALERT: a SIM was just removed from this phone. It may be lost or stolen."
    }
    val message = lead + "\n" + ResqLocation.describe(location)

    var sent = 0
    for (n in numbers) if (ResqSms.send(context, n, message)) sent += 1
    Log.i(TAG, "theft burst ($reason) sent to $sent of ${numbers.size} contact(s)")
  }
}
