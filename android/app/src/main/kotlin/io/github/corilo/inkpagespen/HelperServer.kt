package io.github.corilo.inkpagespen

import android.util.Log
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import kotlin.concurrent.thread

// A tiny HTTP server on 127.0.0.1 only: the InkPages plugin (inside
// Obsidian on the same tablet) posts where the page is and which pen is
// active. Nothing outside the tablet can reach it.
class HelperServer(private val port: Int, private val handle: (method: String, path: String, body: String) -> String) {
    private var socket: ServerSocket? = null
    @Volatile private var running = false

    fun start() {
        running = true
        thread(name = "inkpages-pen-http", isDaemon = true) {
            while (running) {
                try {
                    val s = ServerSocket(port, 16, InetAddress.getByName("127.0.0.1"))
                    socket = s
                    while (running) {
                        val c = s.accept()
                        thread(isDaemon = true) { serve(c) }
                    }
                } catch (e: Exception) {
                    if (!running) break
                    Log.w(TAG, "server error, retrying", e)
                    Thread.sleep(1000)
                }
            }
        }
    }

    fun stop() {
        running = false
        try { socket?.close() } catch (_: Exception) {}
    }

    private fun serve(c: Socket) {
        c.use { sock ->
            try {
                sock.soTimeout = 3000
                val input = BufferedInputStream(sock.getInputStream())
                val requestLine = readLine(input) ?: return
                val parts = requestLine.split(" ")
                if (parts.size < 2) return
                val method = parts[0]
                val path = parts[1]
                var length = 0
                while (true) {
                    val h = readLine(input) ?: break
                    if (h.isEmpty()) break
                    val i = h.indexOf(':')
                    if (i > 0 && h.substring(0, i).trim().equals("content-length", true))
                        length = h.substring(i + 1).trim().toIntOrNull() ?: 0
                }
                if (length > 256 * 1024) return
                val body = ByteArray(length)
                var read = 0
                while (read < length) {
                    val n = input.read(body, read, length - read)
                    if (n < 0) break
                    read += n
                }
                val out = sock.getOutputStream()
                if (method == "OPTIONS") {
                    out.write(("HTTP/1.1 204 No Content\r\n" + CORS + "Content-Length: 0\r\nConnection: close\r\n\r\n").toByteArray())
                    out.flush()
                    return
                }
                val reply = handle(method, path, String(body, 0, read, Charsets.UTF_8)).toByteArray(Charsets.UTF_8)
                out.write(
                    ("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n" + CORS +
                        "Content-Length: ${reply.size}\r\nConnection: close\r\n\r\n").toByteArray()
                )
                out.write(reply)
                out.flush()
            } catch (_: SocketException) {
            } catch (e: Exception) {
                Log.w(TAG, "request failed", e)
            }
        }
    }

    private fun readLine(input: InputStream): String? {
        val buf = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) return if (buf.size() == 0) null else buf.toString("UTF-8")
            if (b == '\n'.code) break
            if (b != '\r'.code) buf.write(b)
            if (buf.size() > 8192) return null
        }
        return buf.toString("UTF-8")
    }

    companion object {
        private const val TAG = "InkPagesPen"
        private const val CORS = "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Content-Type\r\n" +
            "Access-Control-Allow-Private-Network: true\r\n"
    }
}
