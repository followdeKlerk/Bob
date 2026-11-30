package com.bobmobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class KokoroTextNormalizerTest {
    private val sampleLexicon = setOf(
        "send", "your", "can't", "i'm", "it's", "at", "on", "the", "first", "hand",
        "sub", "agent", "work", "station", "run", "now", "update", "ready", "for", "vees",
        "cafe", "resume", "option", "hello", "mister", "wolf", "re", "animated",
    )

    @Test
    fun spellsAcronymsAndInitialisms() {
        assertEquals("Send your see vee and a pee kay via ess ess aitch.", KokoroTextNormalizer.normalize("Send your CV and APK via SSH.", sampleLexicon))
        assertEquals("Updated the a pee eye and you eye.", KokoroTextNormalizer.normalize("Updated the API and UI.", sampleLexicon))
        assertEquals("Both see vees and a pee kay ess are ready.", KokoroTextNormalizer.normalize("Both CVs and APKs are ready.", sampleLexicon))
        assertEquals("Shipped from you ess a to you kay.", KokoroTextNormalizer.normalize("Shipped from U.S.A. to U.K.", sampleLexicon))
    }

    @Test
    fun expandsNumbersTimesCurrenciesRangesAndUnits() {
        assertEquals("Meeting at nine thirty for twenty five pounds.", KokoroTextNormalizer.normalize("Meeting at 9:30 for £25.", sampleLexicon))
        assertEquals("first run is fifty percent faster in twenty twenty six.", KokoroTextNormalizer.normalize("1st run is 50% faster in 2026.", sampleLexicon))
        assertEquals("Build version zero point three point two six four is one point two times faster.", KokoroTextNormalizer.normalize("Build v0.3.264 is 1.2× faster.", sampleLexicon))
        assertEquals("minus five degrees and one thousand two hundred dollars.", KokoroTextNormalizer.normalize("-5 degrees and $1,200.", sampleLexicon))
        assertEquals("Takes ten to twenty seconds or five hundred milliseconds for one hundred forty three megabytes.", KokoroTextNormalizer.normalize("Takes 10-20 seconds or 500ms for 143MB.", sampleLexicon))
        assertEquals("Wait one half hour at twenty two degrees celsius.", KokoroTextNormalizer.normalize("Wait 1/2 hour at 22°C.", sampleLexicon))
    }

    @Test
    fun handlesMixedAlphanumericDiacriticsMarkdownAndSingleLetters() {
        assertEquals("Supports four kay on five gee with gee pee tee four and arm sixty four.", KokoroTextNormalizer.normalize("Supports 4K on 5G with GPT4 and arm64.", sampleLexicon))
        assertEquals("Visit cafe for your resume.", KokoroTextNormalizer.normalize("Visit café for your résumé! 🎉", sampleLexicon).replace("!", "."))
        assertEquals("See App dot tee ess ex and the documents.", KokoroTextNormalizer.normalize("See App.tsx and [the docs](https://example.com).", sampleLexicon))
        assertEquals("Pick option bee or ex.", KokoroTextNormalizer.normalize("Pick option B or X.", sampleLexicon))
    }

    @Test
    fun normalizesContractionsIdentifiersAndOovWords() {
        assertEquals("I'm sure you can't miss first hand.", KokoroTextNormalizer.normalize("I’m sure you can’t miss “first-hand”.", sampleLexicon))
        assertEquals("run now on the sub agent work station with en pee em.", KokoroTextNormalizer.normalize("run_now on the subagent workstation with npm.", sampleLexicon))
        assertEquals("re animated repository on local host three thousand.", KokoroTextNormalizer.normalize("reanimated repo on localhost:3000.", sampleLexicon))
        val camel = KokoroTextNormalizer.normalize("BobVoiceModels", sampleLexicon)
        assertTrue(camel.contains("Bob Voice Models"))
    }

    @Test
    fun forceSpellUnknownRecoversAllOovSentences() {
        assertEquals("hello ex why zed", KokoroTextNormalizer.forceSpellUnknown("hello xyz", sampleLexicon))
    }
}
