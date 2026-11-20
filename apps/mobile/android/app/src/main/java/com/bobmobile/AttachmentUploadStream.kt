package com.bobmobile

import java.io.InputStream
import java.io.OutputStream

/** Counts bytes accepted by the transport stream, not read-ahead or elapsed time. */
internal object AttachmentUploadStream {
    fun copy(input: InputStream, output: OutputStream, limit: Long, progress: ((Long) -> Unit)? = null, cancelled: (() -> Boolean)? = null) {
        val buffer = ByteArray(65536)
        var count = 0L
        while (true) {
            check(cancelled?.invoke() != true) { "Attachment transfer interrupted" }
            val n = input.read(buffer)
            if (n < 0) return
            count += n
            require(count <= limit) { "Transfer exceeds configured limit" }
            output.write(buffer, 0, n)
            progress?.invoke(count)
        }
    }
}
