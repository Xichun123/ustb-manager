package com.xichun.ustbmanager.core.network

import com.xichun.ustbmanager.core.security.SecureSessionStore
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.FormBody
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URI
import java.util.concurrent.TimeUnit

sealed class ByytException(message: String, cause: Throwable? = null) : Exception(message, cause) {
    class SessionExpired(message: String = "登录已失效，请重新登录") : ByytException(message)
    class RateLimited(message: String = "教务系统请求过于频繁，请稍后重试") : ByytException(message)
    class Unavailable(message: String = "无法连接教务系统，请检查网络后重试", cause: Throwable? = null) :
        ByytException(message, cause)
    class Upstream(
        val statusCode: Int,
        message: String,
    ) : ByytException(message)
}

/**
 * Unified direct-connect HTTP client for USTB BYYT (`https://byyt.ustb.edu.cn`).
 *
 * Enforces:
 * - `followRedirects = false` so 302 redirects to SSO are classified immediately as [ByytException.SessionExpired].
 * - Never clears stored sessions on transient 5xx / timeout / IO failures.
 * - Typed rate-limit detection (`请求频率过高`) and optional opt-in retry strictly for idempotent read queries.
 * - Single-flight coalescing + short TTL cache helper for rate-limited endpoints like `queryKxrw`.
 */
class ByytClient(
    private val sessionStore: SecureSessionStore,
    private val baseUrl: String = DEFAULT_BASE_URL,
    private val okHttpClient: OkHttpClient = defaultOkHttpClient(),
    private val json: Json = DefaultJson,
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    private val singleFlightMutex = Mutex()
    private val inFlight = HashMap<String, CompletableDeferred<JsonElement?>>()
    private val cacheLock = Any()
    private val shortCache = object : LinkedHashMap<String, CacheEntry>(MAX_SHORT_CACHE_ENTRIES + 1, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CacheEntry>?): Boolean =
            size > MAX_SHORT_CACHE_ENTRIES
    }

    private data class CacheEntry(val value: JsonElement?, val expiresAtMs: Long)

    suspend fun get(
        path: String,
        queryParams: List<Pair<String, String>> = emptyList(),
        extraHeaders: Map<String, String> = emptyMap(),
        allowEmpty: Boolean = false,
        retryOnTransient: Boolean = true,
    ): JsonElement? = execute(
        method = "GET",
        path = path,
        queryParams = queryParams,
        formParams = null,
        jsonBody = null,
        extraHeaders = extraHeaders,
        allowEmpty = allowEmpty,
        retryOnTransient = retryOnTransient,
    )

    suspend fun postEmpty(
        path: String,
        queryParams: List<Pair<String, String>> = emptyList(),
        extraHeaders: Map<String, String> = emptyMap(),
        allowEmpty: Boolean = false,
        retryOnTransient: Boolean = true,
    ): JsonElement? = execute(
        method = "POST",
        path = path,
        queryParams = queryParams,
        formParams = null,
        jsonBody = null,
        extraHeaders = extraHeaders,
        allowEmpty = allowEmpty,
        retryOnTransient = retryOnTransient,
    )

    suspend fun postForm(
        path: String,
        formParams: List<Pair<String, String>>,
        queryParams: List<Pair<String, String>> = emptyList(),
        extraHeaders: Map<String, String> = emptyMap(),
        allowEmpty: Boolean = false,
        retryOnTransient: Boolean = false,
    ): JsonElement? = execute(
        method = "POST",
        path = path,
        queryParams = queryParams,
        formParams = formParams,
        jsonBody = null,
        extraHeaders = extraHeaders,
        allowEmpty = allowEmpty,
        retryOnTransient = retryOnTransient,
    )

    suspend fun postJson(
        path: String,
        jsonBody: String,
        queryParams: List<Pair<String, String>> = emptyList(),
        extraHeaders: Map<String, String> = emptyMap(),
        allowEmpty: Boolean = false,
        retryOnTransient: Boolean = false,
    ): JsonElement? = execute(
        method = "POST",
        path = path,
        queryParams = queryParams,
        formParams = null,
        jsonBody = jsonBody,
        extraHeaders = extraHeaders,
        allowEmpty = allowEmpty,
        retryOnTransient = retryOnTransient,
    )

    suspend fun postFormSingleFlight(
        cacheKey: String,
        ttlMs: Long,
        path: String,
        formParams: List<Pair<String, String>>,
        extraHeaders: Map<String, String> = emptyMap(),
    ): JsonElement? {
        val now = clock()
        synchronized(cacheLock) {
            pruneExpiredLocked(now)
            val cached = shortCache[cacheKey]
            if (cached != null && cached.expiresAtMs > now) {
                return cached.value
            }
        }
        var leader: CompletableDeferred<JsonElement?>? = null
        val waiter: CompletableDeferred<JsonElement?>? = singleFlightMutex.withLock {
            val existing = inFlight[cacheKey]
            if (existing != null) {
                existing
            } else {
                val created = CompletableDeferred<JsonElement?>()
                inFlight[cacheKey] = created
                leader = created
                null
            }
        }

        if (waiter != null) {
            return waiter.await()
        }

        val deferred = leader!!
        return try {
            val result = postForm(
                path = path,
                formParams = formParams,
                extraHeaders = extraHeaders,
                allowEmpty = false,
                retryOnTransient = false,
            )
            synchronized(cacheLock) {
                val currentNow = clock()
                pruneExpiredLocked(currentNow)
                shortCache[cacheKey] = CacheEntry(result, currentNow + ttlMs)
            }
            singleFlightMutex.withLock {
                inFlight.remove(cacheKey)
            }
            deferred.complete(result)
            result
        } catch (t: Throwable) {
            singleFlightMutex.withLock {
                inFlight.remove(cacheKey)
            }
            deferred.completeExceptionally(t)
            throw t
        }
    }

    suspend fun clearShortCache() {
        evictShortCacheNow()
    }

    fun evictShortCacheNow() {
        synchronized(cacheLock) {
            shortCache.clear()
        }
    }

    internal fun shortCacheSizeForTest(): Int = synchronized(cacheLock) { shortCache.size }

    private fun pruneExpiredLocked(nowMs: Long) {
        val it = shortCache.entries.iterator()
        while (it.hasNext()) {
            if (it.next().value.expiresAtMs <= nowMs) {
                it.remove()
            }
        }
    }

    private suspend fun execute(
        method: String,
        path: String,
        queryParams: List<Pair<String, String>>,
        formParams: List<Pair<String, String>>?,
        jsonBody: String?,
        extraHeaders: Map<String, String>,
        allowEmpty: Boolean,
        retryOnTransient: Boolean,
    ): JsonElement? {
        val maxAttempts = if (retryOnTransient) 2 else 1
        var attempt = 0
        var lastUnavailable: ByytException.Unavailable? = null
        while (attempt < maxAttempts) {
            attempt++
            try {
                return executeOnce(
                    method = method,
                    path = path,
                    queryParams = queryParams,
                    formParams = formParams,
                    jsonBody = jsonBody,
                    extraHeaders = extraHeaders,
                    allowEmpty = allowEmpty,
                )
            } catch (unavailable: ByytException.Unavailable) {
                lastUnavailable = unavailable
                if (attempt < maxAttempts) {
                    delay(350L * attempt)
                }
            }
        }
        throw lastUnavailable ?: ByytException.Unavailable()
    }

    private suspend fun executeOnce(
        method: String,
        path: String,
        queryParams: List<Pair<String, String>>,
        formParams: List<Pair<String, String>>?,
        jsonBody: String?,
        extraHeaders: Map<String, String>,
        allowEmpty: Boolean,
    ): JsonElement? = withContext(Dispatchers.IO) {
        val cookieHeader = sessionStore.currentByytCookieHeader()
            ?: throw ByytException.SessionExpired()

        val normalizedBase = baseUrl.trimEnd('/')
        val normalizedPath = if (path.startsWith('/')) path else "/$path"
        val urlBuilder = "$normalizedBase$normalizedPath".toHttpUrl().newBuilder()
        for ((k, v) in queryParams) {
            urlBuilder.addQueryParameter(k, v)
        }

        val requestBuilder = Request.Builder()
            .url(urlBuilder.build())
            .header("Accept", "application/json, text/plain, */*")
            .header("X-Requested-With", "XMLHttpRequest")
            .header("RoleCode", "01")
            .header("Cookie", cookieHeader)

        for ((k, v) in extraHeaders) {
            requestBuilder.header(k, v)
        }

        when (method) {
            "GET" -> requestBuilder.get()
            "POST" -> {
                val body = when {
                    jsonBody != null -> jsonBody.toRequestBody(JSON_MEDIA_TYPE)
                    formParams != null -> {
                        FormBody.Builder().apply {
                            for ((k, v) in formParams) add(k, v)
                        }.build()
                    }
                    else -> ByteArray(0).toRequestBody(null)
                }
                requestBuilder.post(body)
            }
            else -> error("Unsupported HTTP method: $method")
        }

        val response = try {
            okHttpClient.newCall(requestBuilder.build()).execute()
        } catch (io: IOException) {
            throw ByytException.Unavailable("无法连接教务系统，请检查网络后重试", io)
        }

        response.use { res ->
            val status = res.code
            val setCookies = res.headers("Set-Cookie")
            if (status in 200..299 && setCookies.isNotEmpty()) {
                sessionStore.updateByytFromSetCookieHeaders(setCookies)
            }

            if (status == 401) {
                throw ByytException.SessionExpired()
            }

            if (status in 300..399) {
                val location = res.header("Location").orEmpty()
                if (isSsoRedirect(location)) {
                    throw ByytException.SessionExpired()
                }
                throw ByytException.Upstream(status, "教务系统返回意外跳转")
            }

            if (status >= 500) {
                throw ByytException.Unavailable("教务系统暂时不可用（HTTP $status）")
            }

            val contentType = res.header("Content-Type").orEmpty()
            val rawBody = res.body.string()
            val trimmed = rawBody.trim()

            if (status in 400..499) {
                throw ByytException.Upstream(status, extractErrorMessage(trimmed) ?: "请求被教务系统拒绝（HTTP $status）")
            }

            val looksLikeHtml = contentType.contains("text/html", ignoreCase = true) || trimmed.startsWith('<')
            if (looksLikeHtml) {
                if (looksLikeLoginHtml(trimmed)) {
                    throw ByytException.SessionExpired()
                }
                throw ByytException.Upstream(status, "教务系统返回了无法识别的页面响应")
            }

            if (trimmed.isEmpty()) {
                if (allowEmpty) return@withContext null
                throw ByytException.Upstream(status, "教务系统返回了空响应")
            }

            val parsed = try {
                json.parseToJsonElement(trimmed)
            } catch (e: Exception) {
                throw ByytException.Upstream(status, "教务系统返回的数据格式异常")
            }

            validateEnvelope(parsed, status)
        }
    }

    private fun validateEnvelope(element: JsonElement, statusCode: Int): JsonElement? {
        if (element is JsonObject) {
            val combinedMsg = listOfNotNull(
                element["msg"].asStringOrNull(),
                element["msg_en"].asStringOrNull(),
                element["message"].asStringOrNull(),
            ).joinToString(" ")

            if (combinedMsg.contains("请求频率过高")) {
                throw ByytException.RateLimited()
            }

            val codeElement = element["code"]
            if (codeElement != null && codeElement !is JsonNull) {
                val codeText = codeElement.asStringOrNull()
                if (codeText != null && codeText != "200") {
                    val errMsg = element["msg"].asStringOrNull()
                        ?: element["message"].asStringOrNull()
                        ?: "教务系统返回错误（代码 $codeText）"
                    throw ByytException.Upstream(statusCode, errMsg)
                }
            }
        }
        return element
    }

    private fun isSsoRedirect(location: String): Boolean {
        if (location.isBlank()) return false
        if (location.contains("authentication", ignoreCase = true) ||
            location.contains("sso.ustb.edu.cn", ignoreCase = true) ||
            location.contains("/oauth/login", ignoreCase = true)
        ) {
            return true
        }
        val host = runCatching { URI(location).host.orEmpty() }.getOrDefault("")
        return host.isBlank() || host.contains("sso.ustb.edu.cn", ignoreCase = true)
    }

    private fun looksLikeLoginHtml(body: String): Boolean =
        body.contains("统一身份认证") ||
            body.contains("authentication", ignoreCase = true) ||
            body.contains("sso.ustb.edu.cn", ignoreCase = true) ||
            body.contains("login", ignoreCase = true)

    private fun extractErrorMessage(trimmedBody: String): String? {
        if (trimmedBody.isBlank() || trimmedBody.startsWith('<')) return null
        return runCatching {
            val obj = json.parseToJsonElement(trimmedBody) as? JsonObject ?: return null
            obj["msg"].asStringOrNull() ?: obj["message"].asStringOrNull()
        }.getOrNull()
    }

    companion object {
        const val DEFAULT_BASE_URL = "https://byyt.ustb.edu.cn"
        private const val MAX_SHORT_CACHE_ENTRIES = 16
        private val JSON_MEDIA_TYPE = "application/json; charset=UTF-8".toMediaType()

        val DefaultJson: Json = Json {
            ignoreUnknownKeys = true
            isLenient = true
        }

        fun defaultOkHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build()
    }
}

fun JsonElement?.asStringOrNull(): String? = when (this) {
    null, is JsonNull -> null
    is JsonPrimitive -> contentOrNull?.trim()?.takeIf { it.isNotEmpty() && !it.equals("null", ignoreCase = true) }
    else -> null
}

fun JsonElement?.asIntOrNull(): Int? = asStringOrNull()?.toIntOrNull()
    ?: asStringOrNull()?.toDoubleOrNull()?.toInt()

fun JsonElement?.asDoubleOrNull(): Double? = asStringOrNull()?.replace(",", "")?.toDoubleOrNull()

fun JsonElement?.unwrapContent(): JsonElement? {
    val obj = this as? JsonObject ?: return this
    val hasEnvelope = obj.containsKey("content") && (obj.containsKey("code") || obj.containsKey("msg"))
    return if (hasEnvelope) obj["content"] else this
}

fun JsonElement?.asObjectOrNull(): JsonObject? = this as? JsonObject

fun JsonElement?.asArrayOrEmpty(): JsonArray = this as? JsonArray ?: JsonArray(emptyList())
