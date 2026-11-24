package com.bobmobile

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.SystemClock
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit
import java.net.URI

/** One bounded in-memory stream. The enclosing BobSpeech lease owns focus and cancellation. */
internal class VoicePcmPlayback(private val current: () -> Boolean) {
    private val lock = Any()
    @Volatile private var closed = false
    @Volatile private var call: Call? = null
    private var track: AudioTrack? = null
    private var possibleAudio = false
    fun cancelTransport() { closed = true; call?.cancel() }
    fun close(): Boolean = synchronized(lock) {
        cancelTransport()
        val value = track ?: return@synchronized true
        // Retain a failed track so Stop can retry cleanup; never authorize another owner.
        try { value.pause(); value.flush(); value.stop(); value.release(); track = null; true }
        catch (_: Exception) { !possibleAudio && try { value.release(); track = null; true } catch (_: Exception) { false } }
    }
    private companion object {
        // Same platform TLS trust and direct paired bearer/identity headers as native outbox.
        val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false).cache(null).connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS).callTimeout(10, TimeUnit.MINUTES).build()
    }
    private fun live() = !closed && current()
    fun play(url: URI, token: String, backend: String, admit: (() -> Unit) -> Boolean, started: () -> Unit) {
        val request = Request.Builder().url(url.toString()).post(byteArrayOf().toRequestBody(null))
            .header("Authorization", "Bearer $token").header("x-bob-backend", backend)
            .header("Accept", VoicePcmStream.MIME).header("Accept-Encoding", "identity").build()
        val pending = client.newCall(request)
        call = pending
        // OkHttp cancel is sticky even BEFORE execute; Stop cannot race a fresh socket open.
        if (!live()) { pending.cancel(); error("Cancelled") }
        try { pending.execute().use { response ->
            require(response.code == 200)
            require(response.header("Content-Type")?.substringBefore(';')?.trim() == VoicePcmStream.MIME)
            require(response.header("Content-Encoding").let { it == null || it.equals("identity", true) })
            val deadline = SystemClock.elapsedRealtime() + 600000
            var written = 0L
            var needsLeadIn = true
            requireNotNull(response.body).byteStream().use { input ->
                VoicePcmStream.read(input, { live() && SystemClock.elapsedRealtime() < deadline }) { bytes ->
                    synchronized(lock) {
                        check(live())
                        if (track == null) {
                            val minimum = AudioTrack.getMinBufferSize(24000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
                            require(minimum in 1..65536)
                            track = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                                .setAudioFormat(AudioFormat.Builder().setSampleRate(24000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                                .setBufferSizeInBytes(maxOf(8192, minimum)).setTransferMode(AudioTrack.MODE_STREAM).build()
                            check(track?.state == AudioTrack.STATE_INITIALIZED)
                        }
                    }
                    // Include the lead-in in the playback-head drain count, or
                    // short replies could be cut off when the track is closed.
                    val segments = if (needsLeadIn) listOf(ByteArray(24000 * 2 * 750 / 1000), bytes) else listOf(bytes)
                    needsLeadIn = false
                    for (segment in segments) {
                        var offset = 0
                        while (offset < segment.size) {
                            check(live() && SystemClock.elapsedRealtime() < deadline)
                            var count = 0
                            // Same synchronous authority fence as TTS. Nonblocking writes keep Stop prompt.
                            check(admit {
                                synchronized(lock) {
                                    check(live())
                                    if (!possibleAudio) { possibleAudio = true; track!!.play(); started() }
                                    count = track!!.write(segment, offset, segment.size - offset, AudioTrack.WRITE_NON_BLOCKING)
                                }
                            })
                            check(count >= 0 && count % 2 == 0)
                            offset += count; written += count / 2
                            if (count == 0) Thread.sleep(10)
                        }
                    }
                }
            }
            val drainDeadline = SystemClock.elapsedRealtime() + 10000
            while (live() && synchronized(lock) { track?.playbackHeadPosition?.toLong()?.and(0xffffffffL) ?: written } < written) {
                check(SystemClock.elapsedRealtime() < drainDeadline)
                Thread.sleep(10)
            }
            check(live())
        } } finally { pending.cancel(); if (call === pending) call = null }
    }
}
