package com.bobmobile

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import org.junit.Assert.*
import org.junit.Test

class AttachmentUploadStreamTest {
    @Test fun reportsOnlyWrittenBytesAndExactFinalLength() {
        val bytes = ByteArray(150001) { (it % 251).toByte() }
        val output = ByteArrayOutputStream()
        val counts = mutableListOf<Long>()
        AttachmentUploadStream.copy(ByteArrayInputStream(bytes), output, bytes.size.toLong(), { count ->
            assertEquals(output.size().toLong(), count)
            counts.add(count)
        })
        assertEquals(listOf(65536L, 131072L, 150001L), counts)
        assertArrayEquals(bytes, output.toByteArray())
    }
    @Test fun failedWriteNeverReportsUnwrittenBytes() {
        val counts = mutableListOf<Long>()
        val output = object : OutputStream() { override fun write(b: Int) { throw IOException("offline") } }
        try { AttachmentUploadStream.copy(ByteArrayInputStream(ByteArray(10)), output, 100, { counts.add(it) }); fail() }
        catch (_: IOException) { assertTrue(counts.isEmpty()) }
    }
    @Test fun cancellationStopsBeforeAnotherChunkAndOversizeIsNotWritten() {
        val output = ByteArrayOutputStream()
        var cancelled = false
        try {
            AttachmentUploadStream.copy(ByteArrayInputStream(ByteArray(150000)), output, 200000, { cancelled = true }, { cancelled })
            fail()
        } catch (_: IllegalStateException) { assertEquals(65536, output.size()) }
        val oversize = ByteArrayOutputStream()
        try { AttachmentUploadStream.copy(ByteArrayInputStream(ByteArray(10)), oversize, 9); fail() }
        catch (_: IllegalArgumentException) { assertEquals(0, oversize.size()) }
    }
}
