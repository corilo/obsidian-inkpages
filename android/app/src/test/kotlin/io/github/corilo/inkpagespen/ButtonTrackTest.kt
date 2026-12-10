package io.github.corilo.inkpagespen

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ButtonTrackTest {
    @Test
    fun flagErasesOnceOrdinaryStrokesShowItFalse() {
        val b = ButtonTrack()
        assertFalse("no history yet: don't trust the flag", b.drawingBegins(true, 1))
        repeat(3) { assertFalse(b.drawingBegins(false, 2)) }
        assertTrue(b.drawingBegins(true, 3))
        assertFalse(b.drawingBegins(false, 4))
        assertEquals(1, b.viaFlag)
    }

    @Test
    fun flagTrueOnEveryStrokeNeverErases() {
        val b = ButtonTrack()
        repeat(30) { assertFalse(b.drawingBegins(true, it.toLong())) }
        assertEquals(0, b.viaFlag)
    }

    @Test
    fun flagTrueOnMostRecentStrokesStopsErasing() {
        val b = ButtonTrack()
        repeat(5) { b.drawingBegins(false, 0) }
        var erased = 0
        repeat(20) { if (b.drawingBegins(true, 1)) erased++ }
        assertTrue(erased in 1..6)
        assertFalse(b.drawingBegins(true, 2))
    }

    @Test
    fun erasingCallbacksCount() {
        val b = ButtonTrack()
        b.erasingBegins(5000)
        assertTrue(b.summary(7000).contains("2 s ago, via erasing callbacks"))
    }
}
