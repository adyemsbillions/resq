package com.craviifoods.resq.directsms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Sends SMS directly from the device's own SIM via Android's SmsManager —
 * silently, without opening the Messages app. This is what lets a RESQ SOS go
 * out on the USER's own airtime (and over the cellular network, so it works
 * with no internet), instead of every alert in the country costing the RESQ
 * server its SMS credit.
 *
 * Requires the SEND_SMS runtime permission. Android-only — there is no silent
 * SMS send on iOS, where the caller falls back to the server relay. "sent" here
 * means Android accepted the message into the radio's send queue (no exception
 * thrown); a per-recipient delivery receipt would need PendingIntent callbacks,
 * which can be layered on later. We never report "sent" for a number that threw.
 */
class ResqDirectSmsModule : Module() {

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

      val sent = mutableListOf<String>()
      val failed = mutableListOf<String>()
      for (address in addresses) {
        try {
          val parts = smsManager.divideMessage(message)
          if (parts.size > 1) {
            smsManager.sendMultipartTextMessage(address, null, parts, null, null)
          } else {
            smsManager.sendTextMessage(address, null, message, null, null)
          }
          sent.add(address)
        } catch (e: Exception) {
          failed.add(address)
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
