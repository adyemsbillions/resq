package com.craviifoods.resq.listener

import android.content.Context
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import java.io.File

/**
 * Silent audio recording that works with RESQ off screen.
 *
 * expo-audio can't be used for this in the background: its recorder can only
 * be created while an activity exists (gone after a swipe-away), and it pauses
 * every recording when the app leaves the screen unless it runs a second
 * foreground service of its own. RESQ's microphone foreground service already
 * gives this process background mic access, so a plain MediaRecorder here is
 * enough. Output: AAC in .m4a, in the cache dir — JS moves it into permanent
 * storage (recordingService.persistRecording).
 */
object SilentRecorder {
  private var recorder: MediaRecorder? = null
  private var file: File? = null
  private var startedAt = 0L

  val isRecording: Boolean
    get() = recorder != null

  /** Returns the file:// uri being written, or throws if the mic can't be opened. */
  fun start(context: Context): String {
    if (recorder != null) return Uri.fromFile(file).toString()
    val out = File(context.cacheDir, "resq-${System.currentTimeMillis()}.m4a")
    val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else {
      @Suppress("DEPRECATION")
      MediaRecorder()
    }
    try {
      rec.setAudioSource(MediaRecorder.AudioSource.MIC)
      rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      rec.setAudioEncodingBitRate(128_000)
      rec.setAudioSamplingRate(44_100)
      rec.setAudioChannels(1)
      rec.setOutputFile(out.absolutePath)
      rec.prepare()
      rec.start()
    } catch (e: Exception) {
      rec.release()
      out.delete()
      throw e
    }
    recorder = rec
    file = out
    startedAt = SystemClock.elapsedRealtime()
    return Uri.fromFile(out).toString()
  }

  /** Stops and returns { uri, durationMs }, or null if nothing usable was recorded. */
  fun stop(): Map<String, Any>? {
    val rec = recorder ?: return null
    val out = file
    val durationMs = SystemClock.elapsedRealtime() - startedAt
    recorder = null
    file = null
    var ok = true
    try {
      rec.stop()
    } catch (e: RuntimeException) {
      // stop() throws when almost no audio was captured; the file is unusable.
      ok = false
    } finally {
      rec.release()
    }
    if (!ok || out == null || !out.exists() || out.length() == 0L) {
      out?.delete()
      return null
    }
    return mapOf("uri" to Uri.fromFile(out).toString(), "durationMs" to durationMs)
  }
}
