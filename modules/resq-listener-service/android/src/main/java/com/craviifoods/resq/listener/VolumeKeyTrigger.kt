package com.craviifoods.resq.listener

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * Counts quick volume-button presses (up or down) — screen on or off, app open
 * or not — as a discreet trigger that works even when the wake phrase can't be
 * said:
 *
 *   5 presses → start (or stop) a silent recording
 *   6+ presses → send the SOS
 *
 * A sequence is presses no more than [MAX_GAP_MS] apart; it's evaluated once
 * the presses stop for [SETTLE_MS], so pressing 6 times never fires the
 * 5-press action on the way. Fewer than 5 presses is ordinary volume use.
 *
 * Background apps can't read hardware keys, so presses are detected two ways:
 *
 *  - Screen ON: we don't touch the keys at all. We watch the system's
 *    volume-changed broadcast, so the buttons and the volume panel behave
 *    exactly as normal. (A press at max/min volume changes nothing, so it
 *    isn't seen — pressing the other button works.)
 *
 *  - Screen OFF: the broadcast doesn't help (a press may not change anything),
 *    so we hold a "remote playback" media session, which Android hands volume
 *    keys to. Only while the screen is off: with it on, Samsung shows a
 *    remote-device volume slider and normal volume stops working. Presses are
 *    deliberately NOT forwarded to the system volume — doing that routed them
 *    straight back into this session, a loop that made the panel flash.
 */
class VolumeKeyTrigger(
  private val context: Context,
  private val onTrigger: (String) -> Unit,
) {
  companion object {
    private const val TAG = "ResqVolume"
    private const val MAX_GAP_MS = 1200L
    private const val SETTLE_MS = 1500L
    // One press can produce several broadcasts (aliased streams like ring and
    // notification); collapse anything this close together into one press.
    private const val DEDUPE_MS = 120L
    private const val RECORD_PRESSES = 5
    private const val SOS_PRESSES = 6
    private const val VOLUME_CHANGED_ACTION = "android.media.VOLUME_CHANGED_ACTION"
    private const val EXTRA_VOLUME = "android.media.EXTRA_VOLUME_STREAM_VALUE"
    private const val EXTRA_PREV_VOLUME = "android.media.EXTRA_PREV_VOLUME_STREAM_VALUE"
  }

  private val handler = Handler(Looper.getMainLooper())
  private var session: MediaSession? = null
  private var started = false
  private var count = 0
  private var lastPressAt = 0L

  private val evaluate = Runnable {
    val presses = count
    count = 0
    Log.i(TAG, "sequence of $presses presses")
    when {
      presses >= SOS_PRESSES -> onTrigger(ResqListenerService.ACTION_VOLUME_SOS)
      presses == RECORD_PRESSES -> onTrigger(ResqListenerService.ACTION_VOLUME_RECORD)
    }
  }

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
      when (intent.action) {
        Intent.ACTION_SCREEN_OFF -> activateSession()
        Intent.ACTION_SCREEN_ON -> releaseSession()
        VOLUME_CHANGED_ACTION -> {
          // While the session is active the keys come through it instead.
          if (session != null) return
          val now = intent.getIntExtra(EXTRA_VOLUME, -1)
          val prev = intent.getIntExtra(EXTRA_PREV_VOLUME, -1)
          if (now != prev) onPress()
        }
      }
    }
  }

  fun start() {
    if (started) return
    started = true
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(VOLUME_CHANGED_ACTION)
    }
    // Not exported: these come from the system, which is always allowed — and
    // no other app should be able to fake presses into an SOS.
    ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!pm.isInteractive) activateSession()
  }

  fun stop() {
    if (!started) return
    started = false
    try {
      context.unregisterReceiver(receiver)
    } catch (_: IllegalArgumentException) {
      // already unregistered
    }
    releaseSession()
    handler.removeCallbacks(evaluate)
    count = 0
  }

  private fun activateSession() {
    if (session != null) return
    val provider = object : VolumeProvider(VOLUME_CONTROL_RELATIVE, 100, 50) {
      override fun onAdjustVolume(direction: Int) {
        if (direction != 0) onPress()
      }
    }
    session = MediaSession(context, "resq-volume-trigger").apply {
      // Without a callback, MediaSession silently drops volume adjustments
      // instead of handing them to the VolumeProvider.
      setCallback(object : MediaSession.Callback() {}, handler)
      setPlaybackToRemote(provider)
      // Android only routes volume keys to a session that reports it's playing.
      setPlaybackState(
        PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING, 0, 1f).build(),
      )
      isActive = true
    }
  }

  private fun releaseSession() {
    session?.let {
      it.isActive = false
      it.release()
    }
    session = null
  }

  private fun onPress() {
    val now = SystemClock.elapsedRealtime()
    if (now - lastPressAt < DEDUPE_MS) return
    if (now - lastPressAt > MAX_GAP_MS) count = 0
    lastPressAt = now
    count += 1
    handler.removeCallbacks(evaluate)
    handler.postDelayed(evaluate, SETTLE_MS)
  }
}
