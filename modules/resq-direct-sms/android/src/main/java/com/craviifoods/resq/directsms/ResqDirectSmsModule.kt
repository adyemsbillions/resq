package com.craviifoods.resq.directsms

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Sends SMS directly from the device's own SIM via Android's SmsManager —
 * silently, without opening the Messages app. This is what lets a RESQ SOS go
 * out on the USER's own airtime (and over the cellular network, so it works
 * with no internet), instead of every alert in the country costing the RESQ
 * server its SMS credit.
 *
 * "sent" means the NETWORK accepted the message, not just that Android queued
 * it. SmsManager happily queues a text with zero airtime and fails it a moment
 * later; treating "queued" as "sent" meant the server fallback never ran for
 * someone with no credit. So we attach a sent-status PendingIntent to every
 * part, wait for the radio's answer (up to [RESULT_TIMEOUT_SECONDS]), and only
 * report a number as sent when every part of its message succeeded. No answer
 * in time counts as failed — the server sending a duplicate beats nobody
 * receiving the SOS.
 *
 * Requires the SEND_SMS runtime permission. Android-only — on iOS the caller
 * falls back to the server relay.
 */
class ResqDirectSmsModule : Module() {

  companion object {
    private const val RESULT_TIMEOUT_SECONDS = 25L
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ResqDirectSms")

    AsyncFunction("isAvailable") {
      context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
    }

    AsyncFunction("hasPermission") {
      ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) ==
        PackageManager.PERMISSION_GRANTED
    }

    // Runs on the module's background queue, so blocking while we wait for
    // the radio's results doesn't touch the UI thread.
    AsyncFunction("sendDirect") { addresses: List<String>, message: String, promise: Promise ->
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) !=
        PackageManager.PERMISSION_GRANTED
      ) {
        promise.resolve(buildResult(emptyList(), addresses, "permission-denied"))
        return@AsyncFunction
      }

      if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) {
        promise.resolve(buildResult(emptyList(), addresses, "no-telephony"))
        return@AsyncFunction
      }

      val smsManager: SmsManager
      try {
        smsManager = resolveSmsManager()
      } catch (e: Exception) {
        promise.resolve(buildResult(emptyList(), addresses, "error:" + (e.message ?: "sms-manager")))
        return@AsyncFunction
      }

      val parts = smsManager.divideMessage(message)
      val action = "com.craviifoods.resq.SMS_SENT." + UUID.randomUUID()
      // address -> number of parts still waiting / whether any part failed
      val pending = HashMap<String, Int>()
      val failedAddresses = HashSet<String>()
      val totalParts = addresses.size * parts.size
      val latch = CountDownLatch(totalParts)

      val receiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
          val address = intent.getStringExtra("address") ?: return
          synchronized(pending) {
            if (resultCode != Activity.RESULT_OK) failedAddresses.add(address)
            pending[address] = (pending[address] ?: 1) - 1
          }
          latch.countDown()
        }
      }
      ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)

      try {
        var requestCode = 0
        for (address in addresses) {
          synchronized(pending) { pending[address] = parts.size }
          try {
            val sentIntents = ArrayList<PendingIntent>()
            for (i in parts.indices) {
              val intent = Intent(action).setPackage(context.packageName).putExtra("address", address)
              sentIntents.add(
                PendingIntent.getBroadcast(
                  context,
                  requestCode++,
                  intent,
                  PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                ),
              )
            }
            if (parts.size > 1) {
              smsManager.sendMultipartTextMessage(address, null, parts, sentIntents, null)
            } else {
              smsManager.sendTextMessage(address, null, message, sentIntents[0], null)
            }
          } catch (e: Exception) {
            // Never handed to the radio — no callbacks will come for it.
            synchronized(pending) {
              failedAddresses.add(address)
              pending[address] = 0
            }
            repeat(parts.size) { latch.countDown() }
          }
        }

        latch.await(RESULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
      } finally {
        try {
          context.unregisterReceiver(receiver)
        } catch (_: IllegalArgumentException) {
        }
      }

      val sent = mutableListOf<String>()
      val failed = mutableListOf<String>()
      synchronized(pending) {
        for (address in addresses) {
          // Still waiting after the timeout = no confirmation = treat as failed.
          if (address in failedAddresses || (pending[address] ?: 0) > 0) failed.add(address) else sent.add(address)
        }
      }

      val status = when {
        sent.isEmpty() -> "failed"
        failed.isEmpty() -> "ok"
        else -> "partial"
      }
      promise.resolve(buildResult(sent, failed, status))
    }
  }

  @Suppress("DEPRECATION")
  private fun resolveSmsManager(): SmsManager {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      context.getSystemService(SmsManager::class.java)
    } else {
      SmsManager.getDefault()
    }
  }

  private fun buildResult(sent: List<String>, failed: List<String>, status: String): Map<String, Any> {
    return mapOf(
      "status" to status,
      "sent" to sent,
      "failed" to failed,
    )
  }
}
