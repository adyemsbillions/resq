package com.craviifoods.resq.listener

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent

/**
 * Optional "lockdown during SOS" guard.
 *
 * While an SOS the user triggered is active AND the user turned this on, it
 * resists the two quick ways an attacker silences a phone:
 *   - the power menu (long-press power → "Power off" / "Restart"), and
 *   - the quick-settings shade (where airplane mode, mobile data and location
 *     are toggled).
 * When either appears, the service sends BACK to dismiss it.
 *
 * Owner stays in control, always:
 *   - It is off by default and only the phone's owner can enable it.
 *   - It only acts while [guardActive] is true — set by the engine during an
 *     SOS the owner triggered, cleared the instant the owner enters the safety
 *     PIN (and cleared on the DURESS PIN too, so a forced "cancel" looks real).
 *   - It CANNOT block the hardware force-restart (hold power + volume-down),
 *     which no app can intercept — so nobody is ever truly locked out.
 *
 * An AccessibilityService is used because it is the only API that can see and
 * dismiss these system windows. The user must enable it once by hand in
 * Settings → Accessibility; the app never enables it silently. This is for the
 * direct-APK / government build, not a Play Store release (Play restricts
 * accessibility use).
 */
class ResqGuardService : AccessibilityService() {
  companion object {
    private const val TAG = "ResqGuard"
    private const val SYSTEMUI = "com.android.systemui"

    /** Set true by the engine only during an owner-triggered SOS with lockdown on. */
    @Volatile
    var guardActive = false

    /** Whether the user has enabled our service in Settings → Accessibility. */
    fun isEnabled(context: Context): Boolean {
      val expected = context.packageName + "/" + ResqGuardService::class.java.name
      val enabled = Settings.Secure.getString(
        context.contentResolver,
        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
      ) ?: return false
      return enabled.split(':').any { it.equals(expected, ignoreCase = true) }
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    Log.i(TAG, "guard service connected")
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (!guardActive || event == null) return
    if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    if (event.packageName?.toString() != SYSTEMUI) return

    val cls = event.className?.toString() ?: ""
    // Don't fight the volume panel — that's our own volume-key trigger's UI,
    // and it toggles nothing dangerous.
    if (cls.contains("volume", ignoreCase = true)) return

    // Logged so we can confirm on-device which window fired (power dialog vs
    // shade) and tune per brand, the same way the volume trigger was tuned.
    Log.i(TAG, "dismissing systemui window: $cls")
    performGlobalAction(GLOBAL_ACTION_BACK)
  }

  override fun onInterrupt() {}
}
