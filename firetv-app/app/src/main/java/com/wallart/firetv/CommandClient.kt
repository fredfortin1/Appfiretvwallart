package com.wallart.firetv

import android.os.Handler
import android.os.Looper
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class CommandClient(
    private val wsUrl: String,
    private val listener: Listener,
) : WebSocketListener() {

    interface Listener {
        fun onConnected()
        fun onDisconnected(reason: String)
        fun onCommand(msg: JSONObject)
    }

    val httpBase: String = wsUrl
        .replaceFirst("ws://", "http://")
        .replaceFirst("wss://", "https://")
        .removeSuffix("/tv")

    private val client = OkHttpClient.Builder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private var socket: WebSocket? = null
    private val main = Handler(Looper.getMainLooper())
    private var stopped = false
    private var retryDelayMs = 2000L

    fun start() {
        stopped = false
        connect()
    }

    fun stop() {
        stopped = true
        socket?.close(1000, "bye")
        socket = null
    }

    private fun connect() {
        val req = Request.Builder().url(wsUrl).build()
        socket = client.newWebSocket(req, this)
    }

    private fun scheduleReconnect() {
        if (stopped) return
        main.postDelayed({ connect() }, retryDelayMs)
        retryDelayMs = (retryDelayMs * 2).coerceAtMost(30_000L)
    }

    override fun onOpen(webSocket: WebSocket, response: Response) {
        Log.d(TAG, "connected to $wsUrl")
        retryDelayMs = 2000L
        listener.onConnected()
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
        try { listener.onCommand(JSONObject(text)) }
        catch (e: Exception) { Log.w(TAG, "bad message: $text", e) }
    }

    override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
        onMessage(webSocket, bytes.utf8())
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(1000, null)
    }

    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        Log.d(TAG, "closed: $code $reason")
        listener.onDisconnected("fermé")
        scheduleReconnect()
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        Log.w(TAG, "failure: ${t.message}")
        listener.onDisconnected(t.message ?: "erreur réseau")
        scheduleReconnect()
    }

    companion object {
        private const val TAG = "WallArtWS"
    }
}
