package io.github.corilo.inkpagespen

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.HttpURLConnection
import java.net.URL

class HelperServerTest {
    private val port = 47391
    private val seen = ArrayList<String>()
    private lateinit var server: HelperServer

    @Before
    fun up() {
        server = HelperServer(port) { method, path, body ->
            synchronized(seen) { seen.add("$method $path $body") }
            "{\"ok\":true,\"drawing\":true}"
        }
        server.start()
        Thread.sleep(300)
    }

    @After
    fun down() = server.stop()

    private fun call(method: String, path: String, body: String?): Pair<Int, Map<String, String>> {
        val c = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "text/plain")
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val code = c.responseCode
        val headers = c.headerFields.filterKeys { it != null }.mapValues { it.value.joinToString() }
        if (code == 200) assertEquals("{\"ok\":true,\"drawing\":true}", c.inputStream.bufferedReader().readText())
        c.disconnect()
        return Pair(code, headers)
    }

    @Test
    fun postStateReachesHandler() {
        val big = "{\"v\":1,\"active\":true,\"rects\":[" + (1..400).joinToString(",") { "[1,2,3,4]" } + "]}"
        val (code, h) = call("POST", "/state", big)
        assertEquals(200, code)
        assertEquals("*", h["Access-Control-Allow-Origin"])
        synchronized(seen) { assertEquals("POST /state $big", seen.last()) }
    }

    @Test
    fun getPing() {
        assertEquals(200, call("GET", "/ping", null).first)
        synchronized(seen) { assertTrue(seen.last().startsWith("GET /ping")) }
    }

    @Test
    fun corsPreflight() {
        val (code, h) = call("OPTIONS", "/state", null)
        assertEquals(204, code)
        assertEquals("true", h["Access-Control-Allow-Private-Network"])
    }

    @Test
    fun manyRequestsInARow() {
        repeat(50) { assertEquals(200, call("POST", "/state", "{\"v\":1,\"active\":false}").first) }
    }
}
