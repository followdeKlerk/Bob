package com.bobmobile

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineMoonshineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.sqrt

internal data class VoiceModelSpec(
    val id: String,
    val kind: String, // "tts" | "stt"
    val name: String,
    val description: String,
    val url: String,
    val sizeBytes: Long,
    val sentinelFile: String,
)

internal object SherpaVoiceRuntime {
    private const val PREFS = "bob-voice-models-v1"
    private const val KEY_ACTIVE_TTS = "active_tts"
    private const val KEY_ACTIVE_STT = "active_stt"
    private const val KEY_KOKORO_SPEAKER = "kokoro_speaker"

    val catalog: List<VoiceModelSpec> = listOf(
        VoiceModelSpec(
            id = "kokoro-en",
            kind = "tts",
            name = "Kokoro-82M v1.0 (English)",
            description = "Natural offline neural voices (UK & US) · ~126 MB",
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2",
            sizeBytes = 132_000_000L,
            sentinelFile = "lexicon-gb-en.txt",
        ),
        VoiceModelSpec(
            id = "moonshine-en",
            kind = "stt",
            name = "Moonshine Tiny (English)",
            description = "Fast conversational offline speech-to-text · ~103 MB",
            url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-moonshine-tiny-en-int8.tar.bz2",
            sizeBytes = 107_600_538L,
            sentinelFile = "encode.int8.onnx",
        ),
    )

    private val ttsLock = Any()
    private val sttLock = Any()
    @Volatile private var ttsEngine: OfflineTts? = null
    @Volatile private var ttsLexicon: Set<String> = emptySet()
    @Volatile private var sttEngine: OfflineRecognizer? = null
    private val activeTtsCancel = AtomicReference<AtomicBoolean?>(null)
    private val activeTrack = AtomicReference<AudioTrack?>(null)
    private val activeSttStop = AtomicReference<AtomicBoolean?>(null)
    private val activeSttCancel = AtomicReference<AtomicBoolean?>(null)
    private val worker = Executors.newCachedThreadPool()

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun modelDir(context: Context, id: String): File = File(File(context.filesDir, "bob-voice-models"), id)

    fun isInstalled(context: Context, spec: VoiceModelSpec): Boolean {
        val dir = modelDir(context, spec.id)
        return File(dir, spec.sentinelFile).isFile && File(dir, ".ready").isFile
    }

    fun activeTts(context: Context): String = prefs(context).getString(KEY_ACTIVE_TTS, "system") ?: "system"
    fun activeStt(context: Context): String = prefs(context).getString(KEY_ACTIVE_STT, "system") ?: "system"
    fun kokoroSpeaker(context: Context): Int = prefs(context).getInt(KEY_KOKORO_SPEAKER, 21) // 21 = bf_emma (UK)

    fun setActive(context: Context, kind: String, id: String) {
        val key = if (kind == "tts") KEY_ACTIVE_TTS else KEY_ACTIVE_STT
        prefs(context).edit().putString(key, id).apply()
    }

    fun setKokoroSpeaker(context: Context, sid: Int) {
        prefs(context).edit().putInt(KEY_KOKORO_SPEAKER, sid.coerceIn(0, 53)).apply()
    }

    fun ttsActive(context: Context): Boolean {
        val spec = catalog.firstOrNull { it.id == activeTts(context) && it.kind == "tts" } ?: return false
        return isInstalled(context, spec)
    }

    fun sttActive(context: Context): Boolean {
        val spec = catalog.firstOrNull { it.id == activeStt(context) && it.kind == "stt" } ?: return false
        return isInstalled(context, spec)
    }

    fun releaseTts() {
        cancelTts()
        synchronized(ttsLock) {
            runCatching { ttsEngine?.release() }
            ttsEngine = null
            ttsLexicon = emptySet()
        }
    }

    fun releaseStt() {
        cancelStt()
        synchronized(sttLock) {
            runCatching { sttEngine?.release() }
            sttEngine = null
        }
    }

    fun cancelTts(): Boolean {
        activeTtsCancel.getAndSet(null)?.set(true)
        val track = activeTrack.getAndSet(null)
        if (track != null) {
            return runCatching {
                try { track.pause() } catch (_: Exception) {}
                try { track.flush() } catch (_: Exception) {}
                try { track.stop() } catch (_: Exception) {}
                track.release()
                true
            }.getOrDefault(false)
        }
        return true
    }

    fun finishStt() {
        activeSttStop.get()?.set(true)
    }

    fun cancelStt() {
        activeSttCancel.getAndSet(null)?.set(true)
        activeSttStop.getAndSet(null)?.set(true)
    }

    private fun ensureTts(context: Context): OfflineTts {
        synchronized(ttsLock) {
            ttsEngine?.let { return it }
            val dir = modelDir(context, "kokoro-en")
            val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            val lexiconFiles = listOf(File(dir, "lexicon-gb-en.txt"), File(dir, "lexicon-us-en.txt"))
            val kokoro = OfflineTtsKokoroModelConfig(
                model = File(dir, "model.int8.onnx").absolutePath,
                voices = File(dir, "voices.bin").absolutePath,
                tokens = File(dir, "tokens.txt").absolutePath,
                lexicon = lexiconFiles.joinToString(",") { it.absolutePath },
                lang = "en",
            )
            val config = OfflineTtsConfig(
                model = OfflineTtsModelConfig(kokoro = kokoro, numThreads = threads, provider = "cpu"),
            )
            ttsLexicon = KokoroTextNormalizer.loadLexiconWords(lexiconFiles)
            return OfflineTts(assetManager = null, config = config).also { ttsEngine = it }
        }
    }

    private fun ensureStt(context: Context): OfflineRecognizer {
        synchronized(sttLock) {
            sttEngine?.let { return it }
            val dir = modelDir(context, "moonshine-en")
            val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            val moonshine = OfflineMoonshineModelConfig(
                preprocessor = File(dir, "preprocess.onnx").absolutePath,
                encoder = File(dir, "encode.int8.onnx").absolutePath,
                uncachedDecoder = File(dir, "uncached_decode.int8.onnx").absolutePath,
                cachedDecoder = File(dir, "cached_decode.int8.onnx").absolutePath,
            )
            val config = OfflineRecognizerConfig(
                featConfig = FeatureConfig(sampleRate = 16000, featureDim = 80),
                modelConfig = OfflineModelConfig(
                    moonshine = moonshine,
                    tokens = File(dir, "tokens.txt").absolutePath,
                    numThreads = threads,
                    provider = "cpu",
                ),
            )
            return OfflineRecognizer(assetManager = null, config = config).also { sttEngine = it }
        }
    }

    fun speak(
        context: Context,
        chunks: List<String>,
        attributes: AudioAttributes,
        onSpeaking: () -> Unit,
        onDone: () -> Unit,
        onError: (String) -> Unit,
    ) {
        cancelTts()
        val cancelled = AtomicBoolean(false)
        activeTtsCancel.set(cancelled)
        val sid = kokoroSpeaker(context)
        worker.execute {
            var track: AudioTrack? = null
            try {
                val tts = ensureTts(context)
                if (cancelled.get()) return@execute
                val sr = tts.sampleRate().takeIf { it > 0 } ?: 24000
                val minBuf = AudioTrack.getMinBufferSize(
                    sr,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                ).coerceAtLeast(8192)
                track = AudioTrack.Builder()
                    .setAudioAttributes(attributes)
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sr)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(maxOf(minBuf * 2, sr))
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
                if (track.state != AudioTrack.STATE_INITIALIZED) {
                    throw IllegalStateException("AudioTrack failed to initialize (rate=$sr)")
                }
                activeTrack.set(track)
                track.play()
                var started = false
                var totalFrames = 0L

                fun writeFloats(samples: FloatArray) {
                    if (samples.isEmpty() || cancelled.get()) return
                    if (!started) {
                        started = true
                        onSpeaking()
                        // Brief 200ms silence lead-in so Bluetooth/speaker HAL warms up cleanly.
                        val leadIn = ShortArray((sr * 200) / 1000)
                        val leadWritten = track?.write(leadIn, 0, leadIn.size, AudioTrack.WRITE_BLOCKING) ?: 0
                        if (leadWritten > 0) totalFrames += leadWritten
                    }
                    val pcm16 = ShortArray(samples.size) { i ->
                        val clamped = samples[i].coerceIn(-1.0f, 1.0f)
                        (clamped * 32767.0f).toInt().toShort()
                    }
                    var offset = 0
                    while (offset < pcm16.size && !cancelled.get()) {
                        val n = track?.write(pcm16, offset, pcm16.size - offset, AudioTrack.WRITE_BLOCKING) ?: break
                        if (n <= 0) break
                        offset += n
                        totalFrames += n
                    }
                }

                val lexicon = ttsLexicon
                fun splitSentences(text: String): List<String> {
                    val out = ArrayList<String>()
                    // Split on line breaks first, then normalize each paragraph BEFORE sentence splitting
                    // so abbreviations ("Mr. Wolf.", "e.g. foo"), versions ("v0.3.264"), and URLs are never
                    // broken mid-phrase on internal periods.
                    for (line in text.split(Regex("\\r?\\n+"))) {
                        val normalized = KokoroTextNormalizer.normalize(line, lexicon)
                        if (normalized.isEmpty()) continue
                        for (part in normalized.split(Regex("(?<=[.!?])\\s+"))) {
                            var rem = part.trim()
                            while (rem.length > 220) {
                                val cut = rem.lastIndexOf(' ', 220).takeIf { it > 40 } ?: 220
                                out.add(rem.substring(0, cut).trim())
                                rem = rem.substring(cut).trim()
                            }
                            if (rem.isNotEmpty()) out.add(rem)
                        }
                    }
                    return out
                }

                val sentences = chunks.flatMap { splitSentences(it) }
                if (sentences.isEmpty()) {
                    onError("Kokoro produced no audio for this reply.")
                    return@execute
                }

                // Synthesize sentence N+1 in parallel while sentence N plays so AudioTrack never underruns
                // and clips the first word after punctuation or a new paragraph.
                val queue = LinkedBlockingQueue<FloatArray>(3)
                val eos = FloatArray(0)
                val producerError = AtomicReference<Throwable?>(null)
                val producer = worker.submit {
                    try {
                        for (sentence in sentences) {
                            if (cancelled.get()) break
                            var generated = tts.generate(sentence, sid, 1.05f)
                            if (cancelled.get()) break
                            if (generated.samples.isEmpty()) {
                                val fallback = KokoroTextNormalizer.forceSpellUnknown(sentence, lexicon)
                                if (fallback.isNotEmpty() && fallback != sentence) {
                                    generated = tts.generate(fallback, sid, 1.05f)
                                }
                            }
                            if (cancelled.get()) break
                            if (generated.samples.isNotEmpty()) {
                                while (!cancelled.get()) {
                                    if (queue.offer(generated.samples, 100, TimeUnit.MILLISECONDS)) break
                                }
                            }
                        }
                    } catch (t: Throwable) {
                        producerError.set(t)
                    } finally {
                        while (!queue.offer(eos, 100, TimeUnit.MILLISECONDS)) {
                            if (cancelled.get()) break
                        }
                    }
                }

                val sentenceGap = FloatArray((sr * 110) / 1000) // 110ms natural pause between sentences
                var sentenceCount = 0
                while (!cancelled.get()) {
                    val samples = queue.poll(100, TimeUnit.MILLISECONDS) ?: continue
                    if (samples === eos) break
                    if (sentenceCount > 0) writeFloats(sentenceGap)
                    writeFloats(samples)
                    sentenceCount++
                }
                producer.cancel(true)
                producerError.get()?.let { throw it }
                if (!cancelled.get()) {
                    if (totalFrames == 0L) {
                        onError("Kokoro produced no audio for this reply.")
                        return@execute
                    }
                    // Wait until AudioTrack has actually played through all written frames.
                    val drainStart = System.currentTimeMillis()
                    val maxDrainMs = ((totalFrames * 1000L) / sr) + 4000L
                    while (!cancelled.get() && System.currentTimeMillis() - drainStart < maxDrainMs) {
                        val played = try { track.playbackHeadPosition.toLong() and 0xFFFFFFFFL } catch (_: Exception) { totalFrames }
                        if (played >= totalFrames) break
                        try { Thread.sleep(30) } catch (_: InterruptedException) { break }
                    }
                    if (!cancelled.get()) onDone()
                }
            } catch (e: Exception) {
                if (!cancelled.get()) {
                    onError("Kokoro speech failed: ${e.message ?: "check installed model in Settings → Voice"}")
                }
            } finally {
                val old = activeTrack.getAndSet(null) ?: track
                if (old != null) {
                    runCatching {
                        try { old.pause() } catch (_: Exception) {}
                        try { old.flush() } catch (_: Exception) {}
                        try { old.stop() } catch (_: Exception) {}
                        old.release()
                    }
                }
                activeTtsCancel.compareAndSet(cancelled, null)
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun listen(
        context: Context,
        onListening: () -> Unit,
        onPartial: (String) -> Unit,
        onFinishing: () -> Unit,
        onResult: (String) -> Unit,
        onCancelled: () -> Unit,
        onError: (String) -> Unit,
    ) {
        cancelStt()
        val stopFlag = AtomicBoolean(false)
        val cancelFlag = AtomicBoolean(false)
        activeSttStop.set(stopFlag)
        activeSttCancel.set(cancelFlag)
        worker.execute {
            var recorder: AudioRecord? = null
            try {
                val recognizer = ensureStt(context)
                if (cancelFlag.get()) { onCancelled(); return@execute }
                val sampleRate = 16000
                val minBuf = AudioRecord.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                ).coerceAtLeast(sampleRate / 2)
                recorder = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minBuf * 2,
                )
                if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                    onError("Could not initialize microphone for on-device recognition.")
                    return@execute
                }
                recorder.startRecording()
                onListening()

                val pcm = ArrayList<Float>(sampleRate * 10)
                val readBuf = ShortArray(1600) // 100ms chunks at 16kHz
                val startMs = System.currentTimeMillis()
                var speechDetected = false
                var lastSpeechMs = startMs
                var lastPartialMs = startMs
                var lastPartialText = ""

                while (!stopFlag.get() && !cancelFlag.get()) {
                    val n = recorder.read(readBuf, 0, readBuf.size)
                    if (n <= 0) break
                    var sumSq = 0.0
                    for (i in 0 until n) {
                        val f = readBuf[i] / 32768.0f
                        pcm.add(f)
                        sumSq += f * f
                    }
                    val rms = sqrt(sumSq / n)
                    val now = System.currentTimeMillis()
                    if (rms > 0.015) {
                        speechDetected = true
                        lastSpeechMs = now
                    }
                    // Auto-stop after 1.6s of silence once speech started, or 8s of pure silence, or 30s max.
                    val elapsed = now - startMs
                    val silentFor = now - lastSpeechMs
                    if (elapsed >= 30_000L) break
                    if (speechDetected && silentFor >= 1_600L) break
                    if (!speechDetected && elapsed >= 8_000L) break

                    // Emit live partial transcription every ~1.2s while speech is active.
                    if (speechDetected && now - lastPartialMs >= 1_200L && pcm.size >= 4000) {
                        lastPartialMs = now
                        val snapshot = FloatArray(pcm.size) { pcm[it] }
                        val text = decodeSamples(recognizer, snapshot, sampleRate)
                        if (text.isNotEmpty() && text != lastPartialText && !cancelFlag.get()) {
                            lastPartialText = text
                            onPartial(text)
                        }
                    }
                }

                runCatching { recorder.stop() }
                runCatching { recorder.release() }
                recorder = null

                if (cancelFlag.get()) { onCancelled(); return@execute }
                onFinishing()
                if (!speechDetected || pcm.size < 2400) {
                    onError("No usable speech was recognized. Tap the microphone and try again.")
                    return@execute
                }
                val finalSamples = FloatArray(pcm.size) { pcm[it] }
                val text = decodeSamples(recognizer, finalSamples, sampleRate)
                if (cancelFlag.get()) { onCancelled(); return@execute }
                if (text.isBlank()) {
                    onError("No usable speech was recognized. Tap the microphone and try again.")
                } else {
                    onResult(text)
                }
            } catch (e: Exception) {
                if (!cancelFlag.get()) {
                    onError("Moonshine recognition failed: ${e.message ?: "check installed model in Settings → Voice"}")
                }
            } finally {
                if (recorder != null) {
                    runCatching { recorder.stop() }
                    runCatching { recorder.release() }
                }
                activeSttStop.compareAndSet(stopFlag, null)
                activeSttCancel.compareAndSet(cancelFlag, null)
            }
        }
    }

    private fun decodeSamples(recognizer: OfflineRecognizer, samples: FloatArray, sampleRate: Int): String {
        val stream = recognizer.createStream()
        return try {
            stream.acceptWaveform(samples, sampleRate)
            recognizer.decode(stream)
            recognizer.getResult(stream).text.trim()
        } finally {
            stream.release()
        }
    }
}

class BobVoiceModels(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val main = Handler(Looper.getMainLooper())
    private val downloader = Executors.newSingleThreadExecutor()
    private val cancels = ConcurrentHashMap<String, AtomicBoolean>()
    private val progressMap = ConcurrentHashMap<String, Double>()
    private val errorMap = ConcurrentHashMap<String, String>()

    override fun getName() = "BobVoiceModels"
    @ReactMethod fun addListener(name: String) {}
    @ReactMethod fun removeListeners(count: Double) {}

    private fun emitProgress(id: String, progress: Double, stage: String, error: String? = null) {
        if (!context.hasActiveReactInstance()) return
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("BobVoiceModelProgress", Arguments.createMap().apply {
                putString("id", id)
                putDouble("progress", progress)
                putString("stage", stage)
                if (error != null) putString("error", error)
            })
    }

    private fun buildStatus(): WritableMap {
        val activeTts = SherpaVoiceRuntime.activeTts(context)
        val activeStt = SherpaVoiceRuntime.activeStt(context)
        val models = Arguments.createArray()
        for (spec in SherpaVoiceRuntime.catalog) {
            val installed = SherpaVoiceRuntime.isInstalled(context, spec)
            val active = if (spec.kind == "tts") activeTts == spec.id && installed else activeStt == spec.id && installed
            val downloading = cancels.containsKey(spec.id)
            models.pushMap(Arguments.createMap().apply {
                putString("id", spec.id)
                putString("kind", spec.kind)
                putString("name", spec.name)
                putString("description", spec.description)
                putDouble("sizeBytes", spec.sizeBytes.toDouble())
                putBoolean("installed", installed)
                putBoolean("active", active)
                putBoolean("downloading", downloading)
                putDouble("progress", progressMap[spec.id] ?: if (installed) 1.0 else 0.0)
                errorMap[spec.id]?.let { putString("error", it) }
            })
        }
        return Arguments.createMap().apply {
            putArray("models", models)
            putInt("kokoroSpeaker", SherpaVoiceRuntime.kokoroSpeaker(context))
        }
    }

    @ReactMethod fun status(promise: Promise) {
        main.post { promise.resolve(buildStatus()) }
    }

    @ReactMethod fun setActive(kind: String, id: String, promise: Promise) {
        main.post {
            if (kind != "tts" && kind != "stt") { promise.reject("voice", "Invalid model kind"); return@post }
            if (id != "system") {
                val spec = SherpaVoiceRuntime.catalog.firstOrNull { it.id == id && it.kind == kind }
                if (spec == null || !SherpaVoiceRuntime.isInstalled(context, spec)) {
                    promise.reject("voice", "Download this model before enabling it.")
                    return@post
                }
            }
            SherpaVoiceRuntime.setActive(context, kind, id)
            promise.resolve(buildStatus())
        }
    }

    @ReactMethod fun setKokoroSpeaker(sid: Int, promise: Promise) {
        main.post {
            SherpaVoiceRuntime.setKokoroSpeaker(context, sid)
            promise.resolve(buildStatus())
        }
    }

    @ReactMethod fun cancelDownload(id: String, promise: Promise) {
        cancels[id]?.set(true)
        promise.resolve(null)
    }

    @ReactMethod fun remove(id: String, promise: Promise) {
        downloader.execute {
            try {
                cancels[id]?.set(true)
                val spec = SherpaVoiceRuntime.catalog.firstOrNull { it.id == id }
                if (spec != null) {
                    if (spec.kind == "tts") {
                        SherpaVoiceRuntime.releaseTts()
                        if (SherpaVoiceRuntime.activeTts(context) == id) SherpaVoiceRuntime.setActive(context, "tts", "system")
                    } else {
                        SherpaVoiceRuntime.releaseStt()
                        if (SherpaVoiceRuntime.activeStt(context) == id) SherpaVoiceRuntime.setActive(context, "stt", "system")
                    }
                    SherpaVoiceRuntime.modelDir(context, id).deleteRecursively()
                }
                progressMap.remove(id)
                errorMap.remove(id)
                main.post { promise.resolve(buildStatus()) }
            } catch (e: Exception) {
                main.post { promise.reject("voice", e.message ?: "Could not delete model") }
            }
        }
    }

    @ReactMethod fun download(id: String, promise: Promise) {
        val spec = SherpaVoiceRuntime.catalog.firstOrNull { it.id == id }
        if (spec == null) { promise.reject("voice", "Unknown voice model"); return }
        if (cancels.containsKey(id)) { promise.resolve(buildStatus()); return }
        val cancelled = AtomicBoolean(false)
        cancels[id] = cancelled
        errorMap.remove(id)
        progressMap[id] = 0.0
        emitProgress(id, 0.0, "downloading")
        promise.resolve(buildStatus())

        downloader.execute {
            val tmpArchive = File(context.cacheDir, "bob-voice-$id.tar.bz2.tmp")
            val stageDir = File(context.cacheDir, "bob-voice-$id-extract")
            try {
                var conn = URL(spec.url).openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = true
                conn.connectTimeout = 20_000
                conn.readTimeout = 30_000
                conn.connect()
                var redirects = 0
                while (conn.responseCode in 300..399 && redirects < 5) {
                    val next = conn.getHeaderField("Location") ?: break
                    conn.disconnect()
                    conn = URL(next).openConnection() as HttpURLConnection
                    conn.instanceFollowRedirects = true
                    conn.connectTimeout = 20_000
                    conn.readTimeout = 30_000
                    conn.connect()
                    redirects++
                }
                if (conn.responseCode !in 200..299) throw IllegalStateException("Download failed (HTTP ${conn.responseCode})")
                val total = conn.contentLengthLong.takeIf { it > 0 } ?: spec.sizeBytes
                var downloaded = 0L
                var lastEmit = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(tmpArchive).use { out ->
                        val buf = ByteArray(65536)
                        while (true) {
                            if (cancelled.get()) throw InterruptedException("Cancelled")
                            val n = input.read(buf)
                            if (n <= 0) break
                            out.write(buf, 0, n)
                            downloaded += n
                            val now = System.currentTimeMillis()
                            if (now - lastEmit >= 200) {
                                lastEmit = now
                                val p = (downloaded.toDouble() / total.toDouble()).coerceIn(0.0, 0.85)
                                progressMap[id] = p
                                emitProgress(id, p, "downloading")
                            }
                        }
                    }
                }
                conn.disconnect()
                if (cancelled.get()) throw InterruptedException("Cancelled")

                progressMap[id] = 0.88
                emitProgress(id, 0.88, "extracting")
                stageDir.deleteRecursively()
                stageDir.mkdirs()
                val canonicalStage = stageDir.canonicalPath
                FileInputStream(tmpArchive).use { fis ->
                    BufferedInputStream(fis, 65536).use { bis ->
                        BZip2CompressorInputStream(bis).use { bzis ->
                            TarArchiveInputStream(bzis).use { tis ->
                                while (true) {
                                    if (cancelled.get()) throw InterruptedException("Cancelled")
                                    val entry = tis.nextEntry ?: break
                                    // Strip top-level archive folder (e.g. kokoro-int8-en-v0_19/model.int8.onnx -> model.int8.onnx)
                                    val rawName = entry.name.trimStart('/')
                                    val slash = rawName.indexOf('/')
                                    val rel = if (slash >= 0) rawName.substring(slash + 1) else rawName
                                    if (rel.isEmpty() || rel.contains("..")) continue
                                    val target = File(stageDir, rel)
                                    if (!target.canonicalPath.startsWith(canonicalStage + File.separator)) continue
                                    if (entry.isDirectory) {
                                        target.mkdirs()
                                    } else {
                                        target.parentFile?.mkdirs()
                                        FileOutputStream(target).use { out -> tis.copyTo(out, 65536) }
                                    }
                                }
                            }
                        }
                    }
                }
                if (!File(stageDir, spec.sentinelFile).isFile) {
                    throw IllegalStateException("Archive missing expected model file ${spec.sentinelFile}")
                }
                File(stageDir, ".ready").writeText("ok\n")
                val dest = SherpaVoiceRuntime.modelDir(context, id)
                if (spec.kind == "tts") SherpaVoiceRuntime.releaseTts() else SherpaVoiceRuntime.releaseStt()
                dest.deleteRecursively()
                dest.parentFile?.mkdirs()
                if (!stageDir.renameTo(dest)) {
                    stageDir.copyRecursively(dest, overwrite = true)
                    stageDir.deleteRecursively()
                }
                SherpaVoiceRuntime.setActive(context, spec.kind, id)
                progressMap[id] = 1.0
                emitProgress(id, 1.0, "ready")
            } catch (_: InterruptedException) {
                progressMap.remove(id)
                emitProgress(id, 0.0, "cancelled")
            } catch (e: Exception) {
                val msg = e.message ?: "Download failed"
                errorMap[id] = msg
                progressMap.remove(id)
                emitProgress(id, 0.0, "error", msg)
            } finally {
                tmpArchive.delete()
                stageDir.deleteRecursively()
                cancels.remove(id)
            }
        }
    }
}

class BobVoiceModelsPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(BobVoiceModels(context))
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
