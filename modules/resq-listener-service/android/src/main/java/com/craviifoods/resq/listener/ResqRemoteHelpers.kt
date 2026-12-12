package com.craviifoods.resq.listener

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.telephony.SmsManager
import android.util.Log
import androidx.core.content.ContextCompat
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Shared helpers for the remote (SMS-triggered) features — find-my-phone and
 * the SIM-change alert. Kept here so both do location and SMS the same way.
 */

internal object ResqLocation {

  fun hasPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED ||
      ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED

  /** A fresh fix if one can be had inside [timeoutMs], else the most recent last-known. */
  fun best(context: Context, timeoutMs: Long): Location? {
    if (!hasPermission(context)) return null
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
    val fresh = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) awaitCurrent(context, lm, timeoutMs) else null
    return fresh ?: lastKnown(lm)
  }

  /**
   * The most recent cached fix, with no wait at all — for the shutdown path,
   * where there's no time to ask for a fresh one before the phone powers down.
   */
  fun cached(context: Context): Location? {
    if (!hasPermission(context)) return null
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
    return lastKnown(lm)
  }

  fun mapsUrl(location: Location): String = "https://maps.google.com/?q=${location.latitude},${location.longitude}"

  /** A human line: "Location (3 min ago) (within ~20 m): <url>", or a note when unavailable. */
  fun describe(location: Location?): String {
    if (location == null) return "Location is not available yet (GPS may be off or indoors)."
    val accuracy = if (location.hasAccuracy()) " (within ~${location.accuracy.toInt()} m)" else ""
    val ageMin = ((System.currentTimeMillis() - location.time) / 60000L).coerceAtLeast(0)
    val age = if (ageMin <= 1) "now" else "$ageMin min ago"
    return "Location ($age)$accuracy: ${mapsUrl(location)}"
  }

  @androidx.annotation.RequiresApi(Build.VERSION_CODES.R)
  private fun awaitCurrent(context: Context, lm: LocationManager, timeoutMs: Long): Location? {
    val provider = when {
      lm.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
      lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
      else -> return null
    }
    val latch = CountDownLatch(1)
    val holder = AtomicReference<Location?>()
    val signal = CancellationSignal()
    try {
      lm.getCurrentLocation(provider, signal, context.mainExecutor) { loc ->
        holder.set(loc)
        latch.countDown()
      }
    } catch (e: Exception) {
      return null
    }
    if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) signal.cancel()
    return holder.get()
  }

  private fun lastKnown(lm: LocationManager): Location? {
    val providers = listOf(
      LocationManager.GPS_PROVIDER,
      LocationManager.NETWORK_PROVIDER,
      LocationManager.PASSIVE_PROVIDER,
    )
    var best: Location? = null
    for (p in providers) {
      val loc = try {
        lm.getLastKnownLocation(p)
      } catch (e: SecurityException) {
        null
      } ?: continue
      if (best == null || loc.time > best!!.time) best = loc
    }
    return best
  }
}

internal object ResqSms {

  private const val TAG = "ResqSms"

  /** Sends [message] to [address] from the device SIM. Returns false if it couldn't try. */
  fun send(context: Context, address: String, message: String): Boolean {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      Log.w(TAG, "no SEND_SMS permission — cannot send")
      return false
    }
    val sms = try {
      resolve(context)
    } catch (e: Exception) {
      Log.w(TAG, "no SmsManager", e)
      return false
    }
    return try {
      val parts = sms.divideMessage(message)
      if (parts.size > 1) {
        sms.sendMultipartTextMessage(address, null, parts, null, null)
      } else {
        sms.sendTextMessage(address, null, message, null, null)
      }
      true
    } catch (e: Exception) {
      Log.w(TAG, "send failed", e)
      false
    }
  }

  @Suppress("DEPRECATION")
  private fun resolve(context: Context): SmsManager {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      context.getSystemService(SmsManager::class.java)
    } else {
      SmsManager.getDefault()
    }
  }
}
