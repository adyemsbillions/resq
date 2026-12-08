package com.craviifoods.resq.listener

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent

/**
 * Optional guard. It does two separate jobs, each behind its own switch and
 * its own flag, so one can be on without the other:
 *
 * 1. LOCKDOWN DURING SOS ([guardActive]). While an SOS the owner triggered is
 *    active, it resists the two quick ways an attacker silences a phone:
 *      - the power menu (long-press power → "Power off" / "Restart"), and
 *      - the quick-settings shade (airplane mode, mobile data, location).
 *    When either appears, the service sends BACK to dismiss it.
 *
 * 2. BLOCK SETTINGS WHILE ARMED ([blockSettingsActive]). While RESQ is armed,
 *    it bounces anyone out of the phone's Settings app (back to the home
 *    screen) — so a thief can't open Settings → App info → Force stop, turn off
 *    Accessibility (and so disable this very guard), or flip data/location off.
 *    Only the system Settings app is bounced; RESQ's own screens are never
 *    touched, so the owner can still reach RESQ. To change system settings the
 *    owner simply disarms first.
 *
 * Owner stays in control, always:
 *   - Both are off by default and only the phone's owner can enable them.
 *   - Lockdown acts only while [guardActive] is true — set by the engine during
 *     an SOS the owner triggered, cleared the instant the owner enters the
 *     safety PIN (and cleared on the DURESS PIN too, so a forced "cancel" looks
 *     real). The Settings block acts only while [blockSettingsActive] is true —
 *     set by the engine whenever RESQ is armed with the block switched on.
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
    private const val SETTINGS = "com.android.settings"

    /** Set true by the engine only during an owner-triggered SOS with lockdown on. */
    @Volatile
    var guardActive = false

    /** Set true by the engine while RESQ is armed with "block Settings while armed" on. */
    @Volatile
    var blockSettingsActive = false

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
    if (event == null) return
    if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString() ?: return

    // Block Settings while armed: send HOME, not BACK — BACK only pops one
    // Settings screen, so the attacker could keep navigating. HOME throws them
    // fully out to the launcher.
    if (blockSettingsActive && pkg == SETTINGS) {
      Log.i(TAG, "bouncing settings app to home (armed)")
      performGlobalAction(GLOBAL_ACTION_HOME)
      return
    }

    // Lockdown during SOS: dismiss the power menu / quick-settings shade.
    if (!guardActive || pkg != SYSTEMUI) return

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
