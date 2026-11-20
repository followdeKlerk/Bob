package com.bobmobile

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream

class VoicePcmStreamTest {
    private fun frame(type: Int, size: Int, payload: ByteArray = byteArrayOf()): ByteArray {
        val bytes = ByteArrayOutputStream()
        DataOutputStream(bytes).apply { writeByte(type); writeInt(size); write(payload) }
        return bytes.toByteArray()
    }
    private fun rejects(bytes: ByteArray) {
        try { VoicePcmStream.read(ByteArrayInputStream(bytes), { true }, {}); fail("Accepted malformed stream") }
        catch (_: java.io.IOException) {}
    }
    @Test fun pcmThenExplicitSuccess() {
        val seen = mutableListOf<ByteArray>()
        VoicePcmStream.read(ByteArrayInputStream(frame(1, 4, byteArrayOf(0, 1, -1, 127)) + frame(2, 0)), { true }, seen::add)
        assertEquals(1, seen.size); assertArrayEquals(byteArrayOf(0, 1, -1, 127), seen.single())
    }
    @Test fun boundedMaximumFrame() {
        var size = 0
        VoicePcmStream.read(ByteArrayInputStream(frame(1, 65536, ByteArray(65536)) + frame(2, 0)), { true }, { size = it.size })
        assertEquals(65536, size)
    }
    @Test fun rejectsMalformedAndTruncatedFrames() {
        listOf(byteArrayOf(), byteArrayOf(1), frame(1, 0), frame(1, 3), frame(1, 65538), frame(1, -2),
            frame(1, 4, byteArrayOf(0, 0)), frame(2, 2), frame(3, 0), frame(3, 2), frame(9, 0),
            frame(1, 2, byteArrayOf(0, 0))).forEach(::rejects)
    }
    @Test fun stopBeforeBytesDoesNotReadOrStart() {
        val input = object : java.io.InputStream() { override fun read(): Int { fail("Read after Stop"); return -1 } }
        var calls = 0
        try { VoicePcmStream.read(input, { false }, { calls++ }); fail("Expected cancellation") }
        catch (_: java.io.IOException) {}
        assertEquals(0, calls)
    }
    @Test fun failureAfterPossibleAudioDoesNotReplay() {
        var calls = 0
        try {
            VoicePcmStream.read(ByteArrayInputStream(frame(1, 2, byteArrayOf(0, 1)) + frame(3, 0)), { true }, { calls++ })
            fail("Expected failure terminal")
        } catch (_: java.io.IOException) {}
        assertEquals(1, calls)
    }
    @Test fun cancellationAfterFrameDoesNotReadNextFrame() {
        var live = true
        var calls = 0
        try {
            VoicePcmStream.read(ByteArrayInputStream(frame(1, 2, byteArrayOf(0, 1)) + frame(1, 2, byteArrayOf(0, 2)) + frame(2, 0)), { live }, { calls++; live = false })
            fail("Expected cancellation")
        } catch (_: java.io.IOException) {}
        assertEquals(1, calls)
    }
}
