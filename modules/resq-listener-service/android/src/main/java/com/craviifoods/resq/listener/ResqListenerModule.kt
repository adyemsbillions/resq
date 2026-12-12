package com.craviifoods.resq.listener

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS bridge for [ResqListenerService]. See src/services/listenerService.ts.
 */
class ResqListenerModule : Module() {

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ResqListener")

    Events("onAction", "onSpeech")

    OnStartObserving {
      ResqListenerService.actionListener = { action ->
        sendEvent("onAction", mapOf("action" to action))
      }
      VoskWakeEngine.listener = { type, text ->
        sendEvent("onSpeech", mapOf("type" to type, "text" to text))
      }
    }

    OnStopObserving {
      ResqListenerService.actionListener = null
      VoskWakeEngine.listener = null
    }

    /**
     * Disguise mode: swaps the launcher entry between RESQ and "Calculator"
     * (activity aliases added by plugins/withDisguise.js). The launcher can
     * take a few seconds to show the change.
     */
    AsyncFunction("setDisguise") { enabled: Boolean ->
      val pm = context.packageManager
      val pkg = context.packageName
      val (on, off) = if (enabled) "LauncherCalculator" to "LauncherDefault" else "LauncherDefault" to "LauncherCalculator"
      // Enable the new entry before disabling the old one, so there's never a
      // moment with no launcher icon at all.
      pm.setComponentEnabledSetting(
        ComponentName(pkg, "$pkg.$on"),
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
        PackageManager.DONT_KILL_APP,
      )
      pm.setComponentEnabledSetting(
        ComponentName(pkg, "$pkg.$off"),
        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
        PackageManager.DONT_KILL_APP,
      )
    }

    /** True once the user has enabled RESQ's guard in Settings → Accessibility. */
    AsyncFunction("isGuardServiceEnabled") {
      ResqGuardService.isEnabled(context)
    }

    /** Opens the system Accessibility list so the user can turn the guard on. */
    AsyncFunction("openAccessibilitySettings") {
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    /** Engine toggles this: true only during an owner-triggered SOS with lockdown on. */
    AsyncFunction("setGuardActive") { active: Boolean ->
      ResqGuardService.guardActive = active
    }

    /** Engine toggles this: true while RESQ is armed with "block Settings while armed" on. */
    AsyncFunction("setSettingsBlockActive") { active: Boolean ->
      ResqGuardService.blockSettingsActive = active
    }

    /** Find-my-phone over SMS: the on/off switch and the secret locate code (see ResqSmsCommandReceiver). */
    AsyncFunction("setFinderConfig") { enabled: Boolean, pin: String ->
      ResqListenerService.setFinderConfig(context, enabled, pin)
    }

    /** Numbers the SIM-change alert texts (the owner's emergency contacts). */
    AsyncFunction("setFinderNumbers") { numbers: List<String> ->
      ResqListenerService.setFinderNumbers(context, numbers)
    }

    /** SIM-change alert on/off (see SimWatch). */
    AsyncFunction("setSimAlert") { enabled: Boolean ->
      ResqListenerService.setSimAlert(context, enabled)
    }

    /** Theft-moment alert on/off: texts a location on shutdown / SIM pull while armed (see ResqAntiTheft). */
    AsyncFunction("setTheftAlert") { enabled: Boolean ->
      ResqListenerService.setTheftAlert(context, enabled)
    }

    /** Checks the SIM against the stored baseline now (JS calls this on launch, as a backup to boot). */
    AsyncFunction("checkSimChange") {
      SimWatch.check(context)
    }

    // ─── Hardened mode (device admin / device owner) ─────────────────────────

    AsyncFunction("isDeviceAdminActive") {
      ResqAdmin.isAdminActive(context)
    }

    AsyncFunction("isDeviceOwner") {
      ResqAdmin.isDeviceOwner(context)
    }

    /** Opens the system screen where the owner approves RESQ as a device admin. */
    AsyncFunction("requestDeviceAdmin") {
      val intent = Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
        .putExtra(
          android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN,
          ResqDeviceAdminReceiver.component(context),
        )
        .putExtra(
          android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION,
          "RESQ uses this to lock or erase your phone remotely by SMS if it is lost or stolen, and to keep protection on.",
        )
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    /** Opt-in for the remote WIPE command (off by default). */
    AsyncFunction("setRemoteWipeAllowed") { allowed: Boolean ->
      ResqListenerService.setRemoteWipeAllowed(context, allowed)
    }

    /** Hides/shows the status bar during an SOS lockdown (Device Owner only). */
    AsyncFunction("setStatusBarHidden") { hidden: Boolean ->
      ResqAdmin.setStatusBarDisabled(context, hidden)
    }

    /** Shake-to-SOS and crash detection switches (see MotionTrigger). Persisted. */
    AsyncFunction("setMotionTriggers") { shake: Boolean, crash: Boolean ->
      ResqListenerService.setMotionTriggers(context, shake, crash)
    }

    AsyncFunction("dismissCrashAlert") {
      ResqListenerService.dismissCrashAlert(context)
    }

    /** Offline wake-phrase listening (see VoskWakeEngine). [grammar] is a JSON array of words. */
    AsyncFunction("startOfflineListening") { grammar: String ->
      VoskWakeEngine.start(context, grammar)
    }

    AsyncFunction("stopOfflineListening") {
      VoskWakeEngine.stop()
    }

    /**
     * Starts the service. Returns "ok", or why it couldn't: "no-microphone-permission"
     * (Android rejects a microphone FGS without RECORD_AUDIO) or "background-start"
     * (the app wasn't in the foreground — call again when it is).
     */
    AsyncFunction("start") { title: String, body: String, discreet: Boolean ->
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
        PackageManager.PERMISSION_GRANTED
      ) {
        return@AsyncFunction "no-microphone-permission"
      }
      val intent = Intent(context, ResqListenerService::class.java)
        .setAction(ResqListenerService.ACTION_START)
        .putExtra(ResqListenerService.EXTRA_TITLE, title)
        .putExtra(ResqListenerService.EXTRA_BODY, body)
        .putExtra(ResqListenerService.EXTRA_DISCREET, discreet)
      // Plain startService, not startForegroundService: it is only legal while
      // RESQ is in the foreground (which a mic FGS needs anyway), and it avoids
      // the "did not call startForeground in time" crash if startForeground fails.
      try {
        context.startService(intent)
      } catch (e: IllegalStateException) {
        return@AsyncFunction "background-start"
      }
      startKeepAliveTask()
      "ok"
    }

    AsyncFunction("stop") {
      ResqListenerService.setArmedFlag(context, false)
      finishKeepAliveTask()
      if (!ResqListenerService.isRunning) return@AsyncFunction null
      val intent = Intent(context, ResqListenerService::class.java)
        .setAction(ResqListenerService.ACTION_STOP)
      try {
        context.startService(intent)
      } catch (e: IllegalStateException) {
        context.stopService(Intent(context, ResqListenerService::class.java))
      }
      null
    }

    /** Starts a silent recording (see SilentRecorder). Rejects if the mic can't be opened. */
    AsyncFunction("startRecording") {
      SilentRecorder.start(context)
    }

    /** Stops it: { uri, durationMs }, or null if no usable audio was captured. */
    AsyncFunction("stopRecording") {
      SilentRecorder.stop()
    }

    AsyncFunction("isRunning") {
      // Both halves have to be up: the service (mic + process alive) and the
      // keep-alive task (JS timers running). If either dropped, JS re-arms.
      ResqListenerService.isRunning && isKeepAliveRunning()
    }

    AsyncFunction("isIgnoringBatteryOptimizations") {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    /**
     * Opens the system battery-optimization list so the person can set RESQ to
     * "unrestricted"/"not optimized". (The direct one-tap prompt needs a
     * Play-restricted permission, so we send them to the setting instead.)
     */
    AsyncFunction("openBatterySettings") {
      val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
      } catch (e: Exception) {
        context.startActivity(
          Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      }
    }
  }

  // React Native pauses every JS timer (setTimeout/setInterval) when the app
  // leaves the screen, unless a headless JS task is active. The wake-phrase
  // listener restarts the recognizer with setTimeout after every pause in
  // speech, and the SOS flow uses timers too — so without this, listening
  // stopped after the first session in the background and only resumed when
  // the app was reopened. While armed we keep one never-ending task running
  // ("ResqKeepAlive", registered in src/services/listenerService.ts).
  private var keepAliveTaskId: Int? = null

  private fun reactContextOrNull(): ReactContext? = appContext.reactContext as? ReactContext

  private fun isKeepAliveRunning(): Boolean {
    val id = keepAliveTaskId ?: return false
    val rc = reactContextOrNull() ?: return false
    return HeadlessJsTaskContext.getInstance(rc).isTaskRunning(id)
  }

  private fun startKeepAliveTask() {
    val rc = reactContextOrNull() ?: return
    UiThreadUtil.runOnUiThread {
      val tasks = HeadlessJsTaskContext.getInstance(rc)
      val existing = keepAliveTaskId
      if (existing != null && tasks.isTaskRunning(existing)) return@runOnUiThread
      try {
        keepAliveTaskId = tasks.startTask(
          HeadlessJsTaskConfig(KEEP_ALIVE_TASK, Arguments.createMap(), 0, true),
        )
      } catch (e: Exception) {
        keepAliveTaskId = null
      }
    }
  }

  private fun finishKeepAliveTask() {
    val id = keepAliveTaskId ?: return
    keepAliveTaskId = null
    val rc = reactContextOrNull() ?: return
    UiThreadUtil.runOnUiThread {
      HeadlessJsTaskContext.getInstance(rc).finishTask(id)
    }
  }

  companion object {
    const val KEEP_ALIVE_TASK = "ResqKeepAlive"
  }
}
