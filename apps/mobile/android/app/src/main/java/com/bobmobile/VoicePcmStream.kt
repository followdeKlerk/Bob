package com.bobmobile

import java.io.DataInputStream
import java.io.InputStream
import java.io.IOException

/** Bounded framing only. No retries, whole-reply accumulation, files, or fallback authority. */
internal object VoicePcmStream {
    const val MIME = "application/vnd.bob.voice-pcm"
    fun read(input: InputStream, current: () -> Boolean, pcm: (ByteArray) -> Unit) {
        val source = DataInputStream(input)
        while (current()) {
            val type = source.readUnsignedByte() // EOF, including before a terminal, is failure.
            val size = source.readInt().toLong() and 0xffffffffL
            when (type) {
                1 -> {
                    if (size == 0L || size > 65536 || size % 2 != 0L) throw IOException("Invalid PCM frame")
                    val bytes = ByteArray(size.toInt())
                    source.readFully(bytes)
                    if (!current()) throw IOException("Playback cancelled")
                    pcm(bytes)
                }
                2 -> { if (size != 0L) throw IOException("Invalid terminal"); return }
                3 -> throw IOException("Voice generation failed")
                else -> throw IOException("Invalid voice frame")
            }
        }
        throw IOException("Playback cancelled")
    }
}
