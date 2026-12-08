package com.craviifoods.resq.listener

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log

/**
 * Find-my-phone over SMS.
 *
 * Why SMS and not the internet: a lost or stolen phone in Nigeria usually has
 * no mobile data (switched off, finished, or the thief turned it off), and
 * Google Find My Device is useless the moment data is off. SMS rides the
 * cellular control channel, so it still reaches the phone with data off, Wi-Fi
 * off, no internet at all — as long as the SIM has signal.
 *
 * The owner texts this phone, from ANY phone, a command carrying their secret
 * locate code:
 *     RESQ FIND <code>        (FIND / LOCATE / WHERE all work)
 * The phone silently replies, to whatever number the command came from, with a
 * Google Maps link to where it is. It never replies to anything that doesn't
 * carry the exact code the owner set, so a random text does nothing.
 *
 * This is owner-installed anti-theft on the owner's own phone, verified by a
 * secret only the owner knows — the same model as Cerberus and Prey. It is a
 * manifest receiver so it wakes the app even when RESQ isn't running; it does
 * nothing until the owner turns "Find my phone" on and sets a code.
 *
 * Replying needs SEND_SMS and reading the command needs RECEIVE_SMS — both
 * Play-restricted, which is fine for RESQ's direct-APK / government build.
 */
class ResqSmsCommandReceiver : BroadcastReceiver() {

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    if (!ResqListenerService.finderEnabled(context)) return
    val code = ResqListenerService.finderPin(context)
    if (code.isEmpty()) return

    val messages = try {
      Telephony.Sms.Intents.getMessagesFromIntent(intent)
    } catch (e: Exception) {
      null
    } ?: return
    if (messages.isEmpty()) return

    val sender = messages.firstOrNull { it?.originatingAddress != null }?.originatingAddress ?: return
    // Long commands can arrive as several parts — stitch them back together.
    val body = messages.joinToString("") { it?.messageBody ?: "" }

    val command = ResqFinder.parse(body, code) ?: return

    // The fresh-fix wait must stay within the ~10s a broadcast receiver is
    // allowed, so goAsync + a short, bounded location attempt on a worker
    // thread, then finish.
    val pending = goAsync()
    Thread {
      try {
        ResqFinder.handle(context, command, sender)
      } catch (e: Exception) {
        Log.w(TAG, "command failed", e)
      } finally {
        pending.finish()
      }
    }.start()
  }

  companion object {
    const val TAG = "ResqFinder"
  }
}

/** Parsing + handling for the remote SMS commands. */
private object ResqFinder {

  enum class Command { LOCATE, LOCK, WIPE }

  private val WORDS = mapOf(
    "find" to Command.LOCATE,
    "locate" to Command.LOCATE,
    "where" to Command.LOCATE,
    "lock" to Command.LOCK,
    "wipe" to Command.WIPE,
    "erase" to Command.WIPE,
  )
  private const val FRESH_TIMEOUT_MS = 8000L

  /**
   * A valid command is "RESQ", a known action word, and the exact code, in any
   * order with any spacing (people type these under stress on a borrowed
   * keypad). Returns null for anything that isn't an exact match, so ordinary
   * texts are ignored.
   */
  fun parse(body: String, code: String): Command? {
    val tokens = body.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (tokens.size < 2) return null
    if (!tokens[0].equals("resq", ignoreCase = true)) return null
    if (tokens.none { it == code }) return null
    return tokens.firstNotNullOfOrNull { WORDS[it.lowercase()] }
  }

  fun handle(context: Context, command: Command, sender: String) {
    when (command) {
      Command.LOCATE -> locateAndReply(context, sender)
      Command.LOCK -> {
        val ok = ResqAdmin.lock(context)
        ResqSms.send(
          context,
          sender,
          if (ok) "RESQ: this phone has been locked."
          else "RESQ: couldn't lock — RESQ isn't set as a device admin on this phone (Settings → Hardened mode).",
        )
      }
      Command.WIPE -> {
        if (!ResqListenerService.remoteWipeAllowed(context)) {
          ResqSms.send(context, sender, "RESQ: remote wipe is turned off on this phone, so nothing was erased.")
          return
        }
        if (!ResqAdmin.isAdminActive(context)) {
          ResqSms.send(context, sender, "RESQ: couldn't wipe — RESQ isn't set as a device admin on this phone.")
          return
        }
        // Tell the owner first; the wipe tears everything down immediately after.
        ResqSms.send(context, sender, "RESQ: wiping this phone now. This cannot be undone.")
        ResqAdmin.wipe(context)
      }
    }
  }

  private fun locateAndReply(context: Context, sender: String) {
    // Device Owner can turn GPS back on if a thief switched it off.
    if (!ResqLocation.hasPermission(context)) {
      ResqSms.send(
        context,
        sender,
        "RESQ: location permission is off on this phone, so its position can't be sent. Call the phone, or contact the network.",
      )
      return
    }
    ResqAdmin.enableLocation(context)
    val location = ResqLocation.best(context, FRESH_TIMEOUT_MS)
    val message = if (location == null) {
      "RESQ: this phone is on, but no location fix is available yet (GPS may be off or indoors). Send FIND again shortly."
    } else {
      "RESQ: this phone is here.\n${ResqLocation.describe(location)}"
    }
    ResqSms.send(context, sender, message)
  }
}
