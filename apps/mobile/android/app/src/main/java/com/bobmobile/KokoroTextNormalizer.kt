package com.bobmobile

import java.io.File
import java.text.Normalizer

/**
 * Prepares arbitrary English LLM output for Sherpa-ONNX v2.x Kokoro TTS, which relies strictly
 * on static lexicon lookup (lexicon-gb-en.txt / lexicon-us-en.txt) without an eSpeak G2P fallback.
 * Expands numbers, ranges, fractions, currencies, times, ordinals, units, symbols, markdown,
 * diacritics, contractions, camelCase/snake_case, acronyms (e.g. CV -> "see vee"), and OOV
 * compound words so nothing is silently skipped or causes empty audio.
 */
internal object KokoroTextNormalizer {
    private val LETTER_WORDS = mapOf(
        'a' to "a",
        'b' to "bee",
        'c' to "see",
        'd' to "dee",
        'e' to "ee",
        'f' to "eff",
        'g' to "gee",
        'h' to "aitch",
        'i' to "eye",
        'j' to "jay",
        'k' to "kay",
        'l' to "ell",
        'm' to "em",
        'n' to "en",
        'o' to "oh",
        'p' to "pee",
        'q' to "cue",
        'r' to "are",
        's' to "ess",
        't' to "tee",
        'u' to "you",
        'v' to "vee",
        'w' to "double you",
        'x' to "ex",
        'y' to "why",
        'z' to "zed",
    )

    // Always spell these ALL-CAPS tokens even if their lowercase form exists in the lexicon.
    private val FORCE_INITIALISMS = setOf(
        "CV", "AI", "UI", "UX", "API", "APK", "SSH", "URL", "PDF", "TTS", "STT",
        "CPU", "RAM", "GPU", "VPN", "DNS", "HTTP", "HTTPS", "CLI", "SDK", "USB",
        "HDMI", "CEO", "CTO", "CFO", "HR", "UK", "US", "USA", "EU", "OK", "ID",
        "FAQ", "PR", "CI", "CD", "DB", "IP", "OS", "PIN", "SIM", "SMS", "QR",
        "TV", "PC", "AM", "PM", "GMT", "UTC", "BST", "CET", "EST", "PST", "DST",
        "MCP", "LLM", "GPT", "MP", "FA", "HD", "SSD", "HDD", "RGB", "LED", "LCD",
    )

    // Terms with dedicated spoken forms (always applied regardless of lexicon).
    private val SPECIAL_TERMS = mapOf(
        "wi-fi" to "why fie",
        "wifi" to "why fie",
        "json" to "jason",
        "sql" to "sequel",
        "sqlite" to "sequel light",
        "macos" to "mac oh ess",
        "ios" to "eye oh ess",
        "github" to "git hub",
        "typescript" to "type script",
        "javascript" to "java script",
        "chatgpt" to "chat gee pee tee",
        "openai" to "open a eye",
        "oauth" to "oh authentication",
        "kubectl" to "cube control",
        "nginx" to "engine ex",
        "gradle" to "gray dull",
        "kotlin" to "cot lin",
        "kokoro" to "co co row",
        "espeak" to "ee speak",
        "onnx" to "on ex",
        "sherpa" to "sherpa",
        "etc." to "et cetera",
        "e.g." to "for example",
        "i.e." to "that is",
        "vs." to "versus",
        "vs" to "versus",
        "mr." to "mister",
        "mrs." to "missus",
        "ms." to "miz",
        "dr." to "doctor",
        "st." to "saint",
        "prof." to "professor",
    )

    // Fallback expansions used ONLY when a token is absent from the loaded Kokoro lexicon.
    private val OOV_FALLBACK_TERMS = mapOf(
        "ok" to "okay",
        "repo" to "repository",
        "repos" to "repositories",
        "config" to "configuration",
        "configs" to "configurations",
        "auth" to "authentication",
        "async" to "a sink",
        "sync" to "sink",
        "env" to "environment",
        "dev" to "development",
        "prod" to "production",
        "docs" to "documents",
        "regex" to "regular expression",
        "stdin" to "standard in",
        "stdout" to "standard out",
        "stderr" to "standard error",
        "localhost" to "local host",
        "readme" to "read me",
        "changelog" to "change log",
        "codebase" to "code base",
        "monorepo" to "mono repository",
        "worktree" to "work tree",
        "subagent" to "sub agent",
        "subagents" to "sub agents",
        "hmm" to "hum",
        "yep" to "yes",
        "nope" to "no",
    )

    private val COMMON_PREFIXES = listOf(
        "multi", "micro", "macro", "super", "inter", "trans", "under",
        "auto", "over", "anti", "meta", "non", "pre", "sub", "dis", "mis",
        "out", "un", "re", "co", "de", "up",
    )

    private val UNIT_WORDS = mapOf(
        "ms" to "milliseconds",
        "kb" to "kilobytes",
        "mb" to "megabytes",
        "gb" to "gigabytes",
        "tb" to "terabytes",
        "km" to "kilometres",
        "cm" to "centimetres",
        "mm" to "millimetres",
        "kg" to "kilograms",
        "mg" to "milligrams",
        "hz" to "hertz",
        "khz" to "kilohertz",
        "mhz" to "megahertz",
        "ghz" to "gigahertz",
        "px" to "pixels",
        "fps" to "frames per second",
        "mph" to "miles per hour",
        "kph" to "kilometres per hour",
        "hrs" to "hours",
        "hr" to "hours",
        "h" to "hours",
        "mins" to "minutes",
        "min" to "minutes",
        "secs" to "seconds",
        "sec" to "seconds",
    )

    private val COMMON_FRACTIONS = mapOf(
        "1/2" to "one half",
        "1/3" to "one third",
        "2/3" to "two thirds",
        "1/4" to "one quarter",
        "3/4" to "three quarters",
        "1/5" to "one fifth",
        "1/8" to "one eighth",
    )

    private val ONES = arrayOf(
        "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
        "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
    )
    private val TENS = arrayOf(
        "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
    )
    private val ORDINAL_ONES = mapOf(
        1 to "first", 2 to "second", 3 to "third", 4 to "fourth", 5 to "fifth",
        6 to "sixth", 7 to "seventh", 8 to "eighth", 9 to "ninth", 10 to "tenth",
        11 to "eleventh", 12 to "twelfth", 13 to "thirteenth", 14 to "fourteenth", 15 to "fifteenth",
        16 to "sixteenth", 17 to "seventeenth", 18 to "eighteenth", 19 to "nineteenth",
    )
    private val ORDINAL_TENS = mapOf(
        20 to "twentieth", 30 to "thirtieth", 40 to "fortieth", 50 to "fiftieth",
        60 to "sixtieth", 70 to "seventieth", 80 to "eightieth", 90 to "ninetieth",
    )

    fun loadLexiconWords(files: List<File>): Set<String> {
        val set = HashSet<String>(131072)
        for (file in files) {
            if (!file.isFile) continue
            runCatching {
                file.bufferedReader().useLines { lines ->
                    for (line in lines) {
                        val sp = line.indexOf(' ')
                        if (sp > 0) set.add(line.substring(0, sp).lowercase())
                    }
                }
            }
        }
        return set
    }

    fun spellLetters(word: String): String =
        word.lowercase().mapNotNull { LETTER_WORDS[it] }.joinToString(" ")

    /**
     * Last-resort fallback: if Kokoro returns 0 audio samples for an entire sentence,
     * spell out any remaining non-lexicon words letter-by-letter so the sentence still speaks.
     */
    fun forceSpellUnknown(normalizedSentence: String, lexicon: Set<String>): String {
        val tokens = normalizedSentence.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val out = ArrayList<String>(tokens.size)
        for (tok in tokens) {
            val core = tok.trim(',', '.', '!', '?', ';', ':')
            if (core.isEmpty()) continue
            val lower = core.lowercase()
            if (lexicon.isNotEmpty() && lexicon.contains(lower)) {
                out.add(tok)
            } else {
                val spelled = spellLetters(core)
                if (spelled.isNotEmpty()) out.add(spelled)
            }
        }
        return out.joinToString(" ").trim()
    }

    fun numberToWords(n: Long): String {
        if (n < 0) return "minus " + numberToWords(-n)
        if (n < 20) return ONES[n.toInt()]
        if (n < 100) {
            val t = TENS[(n / 10).toInt()]
            val r = n % 10
            return if (r == 0L) t else "$t ${ONES[r.toInt()]}"
        }
        if (n < 1000) {
            val h = "${ONES[(n / 100).toInt()]} hundred"
            val r = n % 100
            return if (r == 0L) h else "$h ${numberToWords(r)}"
        }
        if (n < 1_000_000) {
            val th = "${numberToWords(n / 1000)} thousand"
            val r = n % 1000
            return if (r == 0L) th else "$th ${numberToWords(r)}"
        }
        if (n < 1_000_000_000) {
            val m = "${numberToWords(n / 1_000_000)} million"
            val r = n % 1_000_000
            return if (r == 0L) m else "$m ${numberToWords(r)}"
        }
        return n.toString().map { ONES[it - '0'] }.joinToString(" ")
    }

    private fun yearOrNumberToWords(n: Long): String {
        if (n in 1900L..2099L) {
            val hi = (n / 100).toInt()
            val lo = (n % 100).toInt()
            return when {
                lo == 0 -> if (hi == 20) "two thousand" else "${numberToWords(hi.toLong())} hundred"
                hi == 20 && lo < 10 -> "two thousand ${ONES[lo]}"
                lo < 10 -> "${numberToWords(hi.toLong())} oh ${ONES[lo]}"
                else -> "${numberToWords(hi.toLong())} ${numberToWords(lo.toLong())}"
            }
        }
        return numberToWords(n)
    }

    private fun ordinalToWords(n: Int): String {
        ORDINAL_ONES[n]?.let { return it }
        ORDINAL_TENS[n]?.let { return it }
        if (n in 21..99) {
            val tens = (n / 10) * 10
            val ones = n % 10
            return "${TENS[tens / 10]} ${ORDINAL_ONES[ones] ?: numberToWords(ones.toLong())}"
        }
        return numberToWords(n.toLong())
    }

    fun normalize(raw: String, lexicon: Set<String> = emptySet()): String {
        var s = raw
        // 1. Strip Unicode diacritics (café -> cafe, résumé -> resume, naïve -> naive)
        //    and normalize curly apostrophes, arrows, bullets, dashes, and ellipses.
        s = Normalizer.normalize(s, Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        s = s.replace('\u2019', '\'').replace('\u2018', '\'').replace('\u02BC', '\'')
        s = s.replace("\u2026", ". ")
        s = s.replace("->", " to ").replace("=>", " to ")
            .replace("\u2192", " to ").replace("\u21D2", " to ")
            .replace("\u2248", " about ").replace("\u2260", " not equal to ")
            .replace("\u2264", " less than or equal to ").replace("\u2265", " greater than or equal to ")
            .replace("\u00F7", " divided by ").replace("\u00B1", " plus or minus ")
            .replace("\u2022", ", ").replace("\u00B7", ", ").replace("\u25AA", ", ").replace("\u25B8", ", ")

        // 2. Markdown cleanup: [label](url) -> label, strip fenced code markers.
        s = s.replace(Regex("\\[([^\\]]+)]\\([^)]+\\)")) { it.groupValues[1] }
        s = s.replace(Regex("```[A-Za-z0-9_-]*"), " ")

        // 3. Simplify URLs to readable hostnames.
        s = s.replace(Regex("https?://(?:www\\.)?([A-Za-z0-9.-]+)(?:/\\S*)?")) { m ->
            m.groupValues[1].replace(".", " dot ")
        }

        // 4. Dotted initialisms (U.S.A. -> USA, U.K. -> UK, P.M. -> PM) and dot abbreviations (Mr., Dr., e.g.).
        s = s.replace(Regex("\\b((?:[A-Za-z]\\.){2,})(?=\\s*$|\\s+[A-Z])")) { m ->
            m.groupValues[1].replace(".", "").uppercase() + "."
        }
        s = s.replace(Regex("\\b(?:[A-Za-z]\\.){2,}")) { m ->
            m.value.replace(".", "").uppercase()
        }
        s = s.replace(Regex("\\b(etc|e\\.g|i\\.e|vs|Mr|Mrs|Ms|Dr|St|Prof)\\.", RegexOption.IGNORE_CASE)) { m ->
            SPECIAL_TERMS[m.value.lowercase()] ?: m.groupValues[1]
        }

        // 5. Version strings (e.g. v0.3.264 -> version zero point three point two six four, v2 -> version two).
        s = s.replace(Regex("\\bv(\\d+(?:\\.\\d+)+)\\b", RegexOption.IGNORE_CASE)) { m ->
            "version " + m.groupValues[1].split('.').joinToString(" point ") { part ->
                part.toLongOrNull()?.let { if (it < 100) numberToWords(it) else part.map { c -> ONES[c - '0'] }.joinToString(" ") } ?: part
            }
        }
        s = s.replace(Regex("\\bv(\\d{1,2})\\b", RegexOption.IGNORE_CASE)) { m ->
            val n = m.groupValues[1].toLongOrNull()
            if (n != null) "version ${numberToWords(n)}" else m.value
        }

        // 6. Times (e.g. 9:30, 14:05, 09:00).
        s = s.replace(Regex("\\b(\\d{1,2}):(\\d{2})\\b")) { m ->
            val h = m.groupValues[1].toIntOrNull() ?: return@replace m.value
            val min = m.groupValues[2].toIntOrNull() ?: return@replace m.value
            when {
                min == 0 -> "${numberToWords(h.toLong())} o clock"
                min < 10 -> "${numberToWords(h.toLong())} oh ${ONES[min]}"
                else -> "${numberToWords(h.toLong())} ${numberToWords(min.toLong())}"
            }
        }

        // 7. Currencies ($45.50, £20, €15).
        s = s.replace(Regex("([£$€])(\\d+(?:,\\d{3})*)(?:\\.(\\d{1,2}))?")) { m ->
            val unit = when (m.groupValues[1]) {
                "$" -> "dollars"
                "£" -> "pounds"
                else -> "euros"
            }
            val whole = m.groupValues[2].replace(",", "").toLongOrNull() ?: 0L
            val frac = m.groupValues[3]
            if (frac.isEmpty()) "${numberToWords(whole)} $unit"
            else "${numberToWords(whole)} $unit ${numberToWords(frac.padEnd(2, '0').toLongOrNull() ?: 0L)}"
        }

        // 8. Temperatures, percentages, multipliers, and number+unit pairs (90°C, 50%, 1.2×, 500ms, 143MB, 24h).
        s = s.replace(Regex("(-?\\d+(?:\\.\\d+)?)\\s*°\\s*([CF])\\b", RegexOption.IGNORE_CASE)) { m ->
            val scale = if (m.groupValues[2].equals("C", ignoreCase = true)) "celsius" else "fahrenheit"
            "${expandSignedDecimal(m.groupValues[1])} degrees $scale"
        }
        s = s.replace(Regex("(-?\\d+(?:\\.\\d+)?)\\s*°")) { m ->
            "${expandSignedDecimal(m.groupValues[1])} degrees"
        }
        s = s.replace(Regex("(\\d+(?:\\.\\d+)?)%")) { m ->
            expandDecimal(m.groupValues[1]) + " percent"
        }
        s = s.replace(Regex("(?<![A-Za-z0-9])(\\d+(?:\\.\\d+)?)(?:x\\b|×)")) { m ->
            expandDecimal(m.groupValues[1]) + " times"
        }
        s = s.replace(
            Regex("\\b(\\d+(?:\\.\\d+)?)(ms|kb|mb|gb|tb|km|cm|mm|kg|mg|khz|mhz|ghz|hz|px|fps|mph|kph|hrs|hr|mins|min|secs|sec|h)\\b", RegexOption.IGNORE_CASE)
        ) { m ->
            val unit = UNIT_WORDS[m.groupValues[2].lowercase()] ?: m.groupValues[2]
            "${expandDecimal(m.groupValues[1])} $unit"
        }

        // 9. Numeric ranges (10-20, 3–5, 2024-2026) BEFORE dash cleanup and negative numbers.
        s = s.replace(Regex("\\b(\\d+(?:,\\d{3})*)\\s*[-\\u2013]\\s*(\\d+(?:,\\d{3})*)\\b")) { m ->
            val left = m.groupValues[1]
            val right = m.groupValues[2]
            "${formatIntegerToken(left)} to ${formatIntegerToken(right)}"
        }
        s = s.replace("\u2014", ", ").replace("\u2013", ", ").replace(" - ", ", ")

        // 10. Common fractions (1/2, 3/4) and ordinals (1st, 2nd, 21st).
        s = s.replace(Regex("\\b(\\d/\\d)\\b")) { m ->
            COMMON_FRACTIONS[m.groupValues[1]] ?: m.value
        }
        s = s.replace(Regex("\\b(\\d{1,2})(?:st|nd|rd|th)\\b", RegexOption.IGNORE_CASE)) { m ->
            val n = m.groupValues[1].toIntOrNull()
            if (n != null && n in 1..99) ordinalToWords(n) else m.value
        }

        // 11. Split remaining glued letter<->digit boundaries (4K -> 4 K, 5G -> 5 G, GPT4 -> GPT 4, arm64 -> arm 64).
        s = s.replace(Regex("(?<=[A-Za-z])(?=\\d)"), " ")
        s = s.replace(Regex("(?<=\\d)(?=[A-Za-z])"), " ")

        // 12. Leading-dot decimals (.5 -> zero point five), standard decimals, negative & plain integers.
        s = s.replace(Regex("(?<![\\w.])\\.(\\d+)\\b")) { m -> "zero point " + m.groupValues[1].map { ONES[it - '0'] }.joinToString(" ") }
        s = s.replace(Regex("\\b(\\d+\\.\\d+)\\b")) { m -> expandDecimal(m.groupValues[1]) }
        s = s.replace(Regex("(?<![A-Za-z0-9])-(\\d+(?:,\\d{3})*)\\b")) { m ->
            val n = m.groupValues[1].replace(",", "").toLongOrNull()
            if (n != null) "minus ${numberToWords(n)}" else m.value
        }
        s = s.replace(Regex("\\b(\\d+(?:,\\d{3})*)\\b")) { m -> formatIntegerToken(m.groupValues[1]) }

        // 13. Internal dots (App.tsx, README.md, 192.168.1.1) and non-time colons (localhost:3000).
        s = s.replace(Regex("(?<=[A-Za-z0-9])\\.(?=[A-Za-z0-9])"), " dot ")
        s = s.replace(Regex("(?<=[A-Za-z0-9]):(?=[A-Za-z0-9])"), " ")

        // 14. Common symbols.
        s = s.replace("&", " and ")
            .replace("+", " plus ")
            .replace("=", " equals ")
            .replace("@", " at ")
            .replace("/", " slash ")

        // 15. Split snake_case, kebab-case, and camelCase identifiers (preserving plural acronyms like CVs/APIs).
        s = s.replace("_", " ")
        s = s.replace(Regex("(?<=\\p{L})-(?=\\p{L})"), " ")
        s = s.replace(Regex("(?<=[a-z])(?=[A-Z])"), " ")
        s = s.replace(Regex("(?<=[A-Z])(?=[A-Z](?:[a-rt-z]|s[a-z]))"), " ")

        // 16. Strip quotes, brackets, emojis, and non-ASCII symbols that can poison tokenization.
        s = s.replace(Regex("[\"\u201C\u201D()\\[\\]{}*~`#<>|\\\\]"), " ")
        s = s.replace(Regex("[^\\x20-\\x7E\\n]"), " ")
        s = s.replace(Regex("(?<!\\p{L})'|'(?!\\p{L})"), " ")

        // 17. Per-token acronym, special-term, and OOV lexicon resolution.
        val tokens = s.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val resolved = ArrayList<String>(tokens.size)
        for (tok in tokens) {
            resolved.add(resolveToken(tok, lexicon))
        }
        return resolved.joinToString(" ").replace(Regex("\\s+([,.;:!?])"), "$1").replace(Regex("\\s+"), " ").trim()
    }

    private fun formatIntegerToken(rawNum: String): String {
        val n = rawNum.replace(",", "").toLongOrNull() ?: return rawNum
        return if (!rawNum.contains(',') && rawNum.length == 4) yearOrNumberToWords(n) else numberToWords(n)
    }

    private fun expandSignedDecimal(text: String): String =
        if (text.startsWith('-')) "minus " + expandDecimal(text.substring(1)) else expandDecimal(text)

    private fun expandDecimal(text: String): String {
        val parts = text.split('.')
        val whole = parts[0].toLongOrNull()?.let { numberToWords(it) } ?: parts[0]
        if (parts.size < 2) return whole
        val frac = parts[1].map { ONES[it - '0'] }.joinToString(" ")
        return "$whole point $frac"
    }

    private fun resolveToken(token: String, lexicon: Set<String>): String {
        // Preserve leading/trailing sentence punctuation (, . ! ? ; :) while inspecting the core word.
        var lead = ""
        var trail = ""
        var core = token
        while (core.isNotEmpty() && core.first() in ",.!?;:") {
            lead += core.first()
            core = core.substring(1)
        }
        while (core.isNotEmpty() && core.last() in ",.!?;:") {
            trail = core.last() + trail
            core = core.dropLast(1)
        }
        if (core.isEmpty()) return token

        val lower = core.lowercase()
        SPECIAL_TERMS[lower]?.let { return lead + it + trail }

        // Single letters other than 'a' and 'I' (e.g. "Option B", "4 K", "5 G", "X").
        if (core.length == 1 && core[0].isLetter() && lower != "a" && lower != "i") {
            LETTER_WORDS[lower[0]]?.let { return lead + it + trail }
        }

        // ALL-CAPS initialisms (e.g. CV, API, SSH, APK, UI, UX, OK).
        if (core.length in 2..5 && core.all { it in 'A'..'Z' }) {
            if (FORCE_INITIALISMS.contains(core) || (lexicon.isNotEmpty() && !lexicon.contains(lower))) {
                return lead + spellLetters(core) + trail
            }
        }
        // Pluralized ALL-CAPS initialisms (e.g. CVs, APIs, APKs, URLs).
        if (core.length in 3..6 && core.endsWith('s') && core.dropLast(1).all { it in 'A'..'Z' }) {
            val base = core.dropLast(1)
            if (FORCE_INITIALISMS.contains(base) || (lexicon.isNotEmpty() && !lexicon.contains(lower))) {
                val spelled = spellLetters(base)
                val lastWord = spelled.substringAfterLast(' ')
                val plural = if (lexicon.isEmpty() || lexicon.contains(lastWord + "s")) spelled + "s" else "$spelled ess"
                return lead + plural + trail
            }
        }

        if (lexicon.isEmpty() || lexicon.contains(lower)) return lead + core + trail

        // OOV fallback 0: curated dev/chat abbreviations (only when missing from lexicon).
        OOV_FALLBACK_TERMS[lower]?.let { return lead + it + trail }

        // OOV fallback 1: possessive or contraction suffix ('s) when base word is in lexicon.
        if (lower.endsWith("'s") && lower.length > 2) {
            val base = lower.dropLast(2)
            if (lexicon.contains(base)) return lead + base + " ess" + trail
        }

        // OOV fallback 2: common prefix + known lexicon word (e.g. reanimated -> re animated).
        if (lower.length >= 5 && lower.all { it in 'a'..'z' }) {
            for (prefix in COMMON_PREFIXES) {
                if (lower.startsWith(prefix) && lower.length - prefix.length >= 3) {
                    val rest = lower.substring(prefix.length)
                    if (lexicon.contains(rest) && lexicon.contains(prefix)) {
                        return lead + "$prefix $rest" + trail
                    }
                }
            }
        }

        // OOV fallback 3: split compound word into two known lexicon words (e.g. workstation -> work station).
        if (lower.length >= 5 && lower.all { it in 'a'..'z' }) {
            for (split in 3..(lower.length - 2)) {
                val left = lower.substring(0, split)
                val right = lower.substring(split)
                if (lexicon.contains(left) && lexicon.contains(right)) {
                    return lead + "$left $right" + trail
                }
            }
        }

        // OOV fallback 4: short vowel-less abbreviations (e.g. npm, adb, xhr, tsx, jwt, css, png, md).
        if (lower.length in 2..5 && lower.all { it in 'a'..'z' } && lower.none { it in "aeiouy" }) {
            return lead + spellLetters(lower) + trail
        }

        return lead + core + trail
    }
}
