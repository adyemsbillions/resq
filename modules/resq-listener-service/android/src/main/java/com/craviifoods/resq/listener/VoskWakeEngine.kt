package com.craviifoods.resq.listener

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject
import org.vosk.LibVosk
import org.vosk.LogLevel
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.RecognitionListener
import org.vosk.android.SpeechService
import org.vosk.android.StorageService

/**
 * Offline wake-phrase recognition with Vosk (Apache 2.0), replacing Google's
 * recognizer for always-on listening.
 *
 * Why: Google's recognizer streamed the microphone to Google's servers
 * non-stop, restarting every few seconds — CPU, mobile radio and network all
 * busy, and the test phone reached 50 °C. Vosk decodes on the phone with no
 * network, never needs restarting, and is restricted to a tiny grammar of just
 * the trigger phrases' words (plus "[unk]" for everything else), which keeps
 * decoding cheap and makes ordinary speech map to "[unk]" rather than to a
 * phrase.
 *
 * Phrase matching stays in JS (phraseMatcher.ts): this only reports what it
 * heard — partial hypotheses as they change, and each final result.
 *
 * The model ships as an asset (assets/model-en-us) and is unpacked into app
 * storage once, on first use.
 */
object VoskWakeEngine {
  private const val TAG = "ResqVosk"
  private const val SAMPLE_RATE = 16000f

  /** (type, text): type is "partial" | "final" | "start" | "end" | "error". */
  @Volatile
  var listener: ((String, String) -> Unit)? = null

  private val main = Handler(Looper.getMainLooper())
  private var model: Model? = null
  private var loading = false
  private var recognizer: Recognizer? = null
  private var service: SpeechService? = null
  private var grammar: String? = null
  private var lastPartial = ""

  val isRunning: Boolean
    get() = service != null

  /** Starts listening for [grammarJson] (a JSON array of words), or updates it if running. */
  fun start(context: Context, grammarJson: String) {
    main.post {
      grammar = grammarJson
      val m = model
      when {
        m == null -> load(context.applicationContext)
        service != null -> {
          // Already listening — just swap the words it listens for.
          recognizer?.setGrammar(grammarJson)
          lastPartial = ""
        }
        else -> begin(m, grammarJson)
      }
    }
  }

  fun stop() {
    main.post {
      grammar = null
      teardown()
      emit("end", "")
    }
  }

  private fun load(context: Context) {
    if (loading) return
    loading = true
    LibVosk.setLogLevel(LogLevel.WARNINGS)
    StorageService.unpack(
      context,
      "model-en-us",
      "model",
      { m ->
        loading = false
        model = m
        // Only start if nobody called stop() while the model was unpacking.
        grammar?.let { begin(m, it) }
      },
      { e ->
        loading = false
        Log.w(TAG, "model unpack failed", e)
        emit("error", "Could not load the offline speech model: ${e.message}")
      },
    )
  }

  private fun begin(m: Model, grammarJson: String) {
    teardown()
    try {
      val rec = Recognizer(m, SAMPLE_RATE, grammarJson)
      val svc = SpeechService(rec, SAMPLE_RATE)
      if (!svc.startListening(recognitionListener)) {
        svc.shutdown()
        rec.close()
        emit("error", "The microphone is busy.")
        return
      }
      recognizer = rec
      service = svc
      lastPartial = ""
      emit("start", "")
    } catch (e: Exception) {
      Log.w(TAG, "start failed", e)
      emit("error", "Could not start offline listening: ${e.message}")
    }
  }

  private fun teardown() {
    service?.let {
      it.stop()
      it.shutdown()
    }
    service = null
    recognizer?.close()
    recognizer = null
  }

  private fun emit(type: String, text: String) {
    listener?.invoke(type, text)
  }

  private val recognitionListener = object : RecognitionListener {
    override fun onPartialResult(hypothesis: String?) {
      val text = parse(hypothesis, "partial")
      // Partials arrive several times a second; only forward real changes.
      if (text.isEmpty() || text == lastPartial) return
      lastPartial = text
      emit("partial", text)
    }

    override fun onResult(hypothesis: String?) {
      lastPartial = ""
      val text = parse(hypothesis, "text")
      if (text.isNotEmpty()) emit("final", text)
    }

    override fun onFinalResult(hypothesis: String?) {
      onResult(hypothesis)
    }

    override fun onError(exception: Exception?) {
      Log.w(TAG, "recognition error", exception)
      emit("error", exception?.message ?: "Offline recognition error")
    }

    override fun onTimeout() {}
  }

  private fun parse(json: String?, key: String): String {
    if (json.isNullOrEmpty()) return ""
    return try {
      JSONObject(json).optString(key, "").trim()
    } catch (_: Exception) {
      ""
    }
  }
}
