package com.xichun.ustbmanager.core.storage

import com.xichun.ustbmanager.core.model.CachedSnapshot
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json

class OfflineSnapshotStore(
    private val dao: OfflineSnapshotDao,
    val json: Json = DefaultJson,
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    fun <T> observe(key: String, serializer: KSerializer<T>): Flow<CachedSnapshot<T>?> =
        dao.observeByKey(key).map { entity ->
            entity?.let { decode(it, serializer) }
        }

    suspend fun <T> read(key: String, serializer: KSerializer<T>): CachedSnapshot<T>? =
        dao.getByKey(key)?.let { decode(it, serializer) }

    suspend fun <T> save(
        key: String,
        namespace: String,
        value: T,
        serializer: KSerializer<T>,
    ) {
        val payload = json.encodeToString(serializer, value)
        dao.upsert(
            OfflineSnapshotEntity(
                cacheKey = key,
                namespace = namespace,
                payloadJson = payload,
                updatedAtEpochMs = clock(),
            ),
        )
    }

    suspend fun deleteByNamespace(namespace: String) {
        dao.deleteByNamespace(namespace)
    }

    suspend fun clearAll() {
        dao.clearAll()
    }

    private fun <T> decode(
        entity: OfflineSnapshotEntity,
        serializer: KSerializer<T>,
    ): CachedSnapshot<T>? = runCatching {
        CachedSnapshot(
            data = json.decodeFromString(serializer, entity.payloadJson),
            updatedAtEpochMs = entity.updatedAtEpochMs,
        )
    }.getOrNull()

    companion object {
        val DefaultJson: Json = Json {
            ignoreUnknownKeys = true
            isLenient = true
            coerceInputValues = true
            encodeDefaults = true
        }
    }
}
