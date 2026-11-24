package com.bobmobile

import java.io.File
import org.junit.Assert.*
import org.junit.Test

/** Source guards supplement framing/admission tests; not device AudioTrack execution. */
class VoicePcmWiringTest {
    private val speech get() = File("src/main/java/com/bobmobile/BobSpeech.kt").readText()
    private val player get() = File("src/main/java/com/bobmobile/VoicePcmPlayback.kt").readText()
    @Test fun automaticPathSharesNativeLeaseAndClosesRequestOnImmediateRevocation() {
        val start = speech.substringAfter("@ReactMethod fun speakVoiceReply(").substringBefore("private fun rejectStop")
        for (guard in listOf("preferences.ashApproved", "ConnectionPolicy.token(token)", "PhoneLocationPolicy.endpoint", "admission.claim(ticketOwner, id)",
            "NativeSpeechEngineLease.cleanBeforePlayback()", "NativeVoiceCapture.active", "NativeSpeechEngineLease.owner = this", "admission.admit(ticket, action)",
            "generation == generationAtStart && current()", "requestAudioFocus", "player.cancelTransport()")) assertTrue(guard, start.contains(guard))
        assertFalse(start.contains("TextToSpeech("))
        assertTrue(speech.contains("if (id.isEmpty() || revoked != null) pcm?.cancelTransport()"))
        assertTrue(speech.contains("val pcmCleaned = pcm?.close() ?: true"))
        assertTrue(speech.contains("if (pcmCleaned) pcm = null"))
        assertTrue(speech.contains("cleanupRegistry.cleanup(engineLease) && pcmCleaned"))
    }
    @Test fun transportIsNoReplayBoundedAndUsesPairedAuthentication() {
        for (guard in listOf("followRedirects(false)", "followSslRedirects(false)", "retryOnConnectionFailure(false)", "cache(null)",
            "pending.cancel()", "response.code == 200", "VoicePcmStream.MIME", "header(\"Authorization\", \"Bearer \$token\")", "header(\"x-bob-backend\", backend)",
            "VoicePcmStream.read", "AudioTrack.WRITE_NON_BLOCKING", "setSampleRate(24000)", "ENCODING_PCM_16BIT", "CHANNEL_OUT_MONO", "minimum in 1..65536")) assertTrue(guard, player.contains(guard))
        assertFalse(player.contains("File(")); assertFalse(player.contains("TextToSpeech"))
        assertTrue(player.indexOf("possibleAudio = true") < player.indexOf("track!!.play()"))
        assertTrue(player.contains("ByteArray(24000 * 2 * 750 / 1000)"))
        assertTrue(player.contains("needsLeadIn = false"))
        assertTrue(player.contains("offset += count; written += count / 2"))
    }
}
