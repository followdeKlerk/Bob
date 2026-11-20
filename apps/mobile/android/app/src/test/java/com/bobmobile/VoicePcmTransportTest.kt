package com.bobmobile

import org.junit.Assert.*
import org.junit.Test
import java.net.ServerSocket
import java.net.SocketTimeoutException
import java.net.URI

/** Loopback synthetic HTTP only: no credentials, provider requests, Android audio, or phone. */
class VoicePcmTransportTest {
    @Test fun closedBeforeBytesCannotOpenANewRequest() {
        ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 200
            val playback = VoicePcmPlayback { true }
            assertTrue(playback.close())
            try {
                playback.play(URI("http://127.0.0.1:${server.localPort}/synthetic"), "test-token", "test-backend", { fail("Admitted after Stop"); false }, { fail("Started after Stop") })
                fail("Expected cancelled request")
            } catch (_: IllegalStateException) {}
            try { server.accept().close(); fail("Request opened after Stop") } catch (_: SocketTimeoutException) {}
        }
    }
    @Test fun non200IsBeforeAudioAndRedirectNeverForwardsBearer() {
        for (status in listOf(302, 401, 403, 409, 500)) {
            ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1")).use { source ->
                ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1")).use { target ->
                    source.soTimeout = 3000; target.soTimeout = 200
                    var requestHeaders = ""
                    var serverError: Throwable? = null
                    val worker = Thread {
                        try {
                            source.accept().use { socket ->
                                socket.soTimeout = 3000
                                val reader = socket.getInputStream().bufferedReader()
                                val headers = mutableListOf<String>()
                                while (true) { val line = reader.readLine() ?: break; if (line.isEmpty()) break; headers.add(line) }
                                requestHeaders = headers.joinToString("\n")
                                socket.getOutputStream().write(("HTTP/1.1 $status Test\r\nContent-Length: 0\r\nConnection: close\r\n" +
                                    "Location: http://127.0.0.1:${target.localPort}/must-not-receive-credentials\r\n\r\n").toByteArray())
                            }
                        } catch (error: Throwable) { serverError = error }
                    }.apply { start() }
                    val playback = VoicePcmPlayback { true }
                    try {
                        playback.play(URI("http://127.0.0.1:${source.localPort}/synthetic"), "test-token", "test-backend", { fail("Audio admitted on $status"); false }, { fail("Audio started on $status") })
                        fail("Accepted HTTP $status")
                    } catch (_: IllegalArgumentException) {}
                    finally { assertTrue(playback.close()); worker.join(4000) }
                    assertFalse(worker.isAlive); assertNull(serverError)
                    assertTrue(requestHeaders.startsWith("POST /synthetic HTTP/1.1"))
                    assertTrue(requestHeaders.contains("Authorization: Bearer test-token"))
                    assertTrue(requestHeaders.contains("x-bob-backend: test-backend"))
                    assertTrue(requestHeaders.contains("Content-Length: 0"))
                    try { target.accept().close(); fail("Followed redirect on $status") } catch (_: SocketTimeoutException) {}
                }
            }
        }
    }
}
