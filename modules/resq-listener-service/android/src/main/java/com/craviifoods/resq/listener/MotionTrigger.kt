package com.craviifoods.resq.listener

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlin.math.sqrt

/**
 * Accelerometer triggers, running inside the foreground service so they work
 * with the screen off and RESQ swiped away. Both are opt-in (Settings).
 *
 * SHAKE → SOS. Deliberately hard to do by accident: [SHAKE_PEAKS] hard jolts
 * (> [SHAKE_G] g) within [SHAKE_WINDOW_MS]. Walking, running, a bumpy okada or
 * a bag being dropped produce one or two such peaks, not six in two seconds.
 *
 * CRASH → countdown, then SOS. A violent impact (> [IMPACT_G] g) followed by
 * [STILL_MS] of near-stillness — the phone lying where it landed. That is also
 * what a hard-dropped phone looks like, which is why this never sends the SOS
 * itself: JS shows a loud 30-second "Are you OK?" countdown that any tap
 * cancels (resqEngine.ts).
 *
 * Power: samples are batched by the sensor hub (delivered once a second) so
 * the CPU can sleep between batches; the batch still contains every sample,
 * so short impact spikes aren't missed.
 */
class MotionTrigger(
  context: Context,
  private val onTrigger: (String) -> Unit,
) : SensorEventListener {
  companion object {
    private const val TAG = "ResqMotion"
    private const val SAMPLE_US = 20_000          // ~50 Hz
    private const val BATCH_LATENCY_US = 1_000_000 // deliver once a second

    private const val SHAKE_G = 2.6f
    private const val SHAKE_PEAKS = 6
    private const val SHAKE_WINDOW_MS = 2_000L
    private const val SHAKE_PEAK_GAP_MS = 120L      // one jolt = one peak
    private const val SHAKE_COOLDOWN_MS = 20_000L

    private const val IMPACT_G = 6.0f
    private const val STILL_MS = 8_000L
    private const val STILL_TOLERANCE_G = 0.15f     // |a| within 1 g ± this
    private const val CRASH_COOLDOWN_MS = 60_000L
  }

  private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
  private val accelerometer: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
  private val main = Handler(Looper.getMainLooper())

  private var shakeEnabled = false
  private var crashEnabled = false
  private var registered = false

  private val shakePeaks = ArrayDeque<Long>()
  private var lastPeakAt = 0L
  private var lastShakeAt = 0L

  // Crash state: time of the impact we're watching, and when stillness began.
  private var impactAt = 0L
  private var stillSince = 0L
  private var lastCrashAt = 0L

  fun configure(shake: Boolean, crash: Boolean) {
    shakeEnabled = shake
    crashEnabled = crash
    val want = shake || crash
    if (want && !registered && accelerometer != null) {
      registered = sensorManager.registerListener(this, accelerometer, SAMPLE_US, BATCH_LATENCY_US)
    } else if (!want && registered) {
      sensorManager.unregisterListener(this)
      registered = false
    }
    if (!crash) impactAt = 0L
  }

  fun stop() = configure(shake = false, crash = false)

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

  override fun onSensorChanged(event: SensorEvent) {
    val (x, y, z) = Triple(event.values[0], event.values[1], event.values[2])
    val g = sqrt(x * x + y * y + z * z) / SensorManager.GRAVITY_EARTH
    // event.timestamp is nanoseconds since boot — the same clock as
    // elapsedRealtime, and correct even for samples delivered in a batch.
    val t = event.timestamp / 1_000_000

    if (shakeEnabled) checkShake(g, t)
    if (crashEnabled) checkCrash(g, t)
  }

  private fun checkShake(g: Float, t: Long) {
    if (g < SHAKE_G || t - lastPeakAt < SHAKE_PEAK_GAP_MS) return
    lastPeakAt = t
    shakePeaks.addLast(t)
    while (shakePeaks.isNotEmpty() && t - shakePeaks.first() > SHAKE_WINDOW_MS) shakePeaks.removeFirst()
    if (shakePeaks.size >= SHAKE_PEAKS && t - lastShakeAt > SHAKE_COOLDOWN_MS) {
      lastShakeAt = t
      shakePeaks.clear()
      Log.i(TAG, "shake detected")
      fire(ResqListenerService.ACTION_SHAKE_SOS)
    }
  }

  private fun checkCrash(g: Float, t: Long) {
    if (g >= IMPACT_G) {
      if (t - lastCrashAt > CRASH_COOLDOWN_MS) {
        impactAt = t
        stillSince = 0L
      }
      return
    }
    if (impactAt == 0L) return

    if (kotlin.math.abs(g - 1f) <= STILL_TOLERANCE_G) {
      if (stillSince == 0L) stillSince = t
      if (t - stillSince >= STILL_MS) {
        impactAt = 0L
        lastCrashAt = t
        Log.i(TAG, "possible crash detected")
        fire(ResqListenerService.ACTION_CRASH_DETECTED)
      }
    } else {
      stillSince = 0L
      // Moving normally again well after the impact — someone picked it up.
      if (t - impactAt > STILL_MS * 3) impactAt = 0L
    }
  }

  private fun fire(action: String) {
    main.post { onTrigger(action) }
  }
}
