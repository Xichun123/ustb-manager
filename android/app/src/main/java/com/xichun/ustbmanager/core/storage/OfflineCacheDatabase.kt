package com.xichun.ustbmanager.core.storage

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

/**
 * Structured offline-first SQLite snapshot table backed by Room.
 * Enables zero-latency cold start rendering for schedule, grades, exams, notices,
 * profile, and campus network snapshots even when the device is offline.
 */
@Entity(tableName = "offline_snapshots")
data class OfflineSnapshotEntity(
    @PrimaryKey val cacheKey: String,
    val namespace: String,
    val payloadJson: String,
    val updatedAtEpochMs: Long,
)

@Dao
interface OfflineSnapshotDao {
    @Query("SELECT * FROM offline_snapshots WHERE cacheKey = :cacheKey LIMIT 1")
    fun observeByKey(cacheKey: String): Flow<OfflineSnapshotEntity?>

    @Query("SELECT * FROM offline_snapshots WHERE cacheKey = :cacheKey LIMIT 1")
    suspend fun getByKey(cacheKey: String): OfflineSnapshotEntity?

    @Query("SELECT * FROM offline_snapshots WHERE namespace = :namespace ORDER BY updatedAtEpochMs DESC")
    fun observeByNamespace(namespace: String): Flow<List<OfflineSnapshotEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: OfflineSnapshotEntity)

    @Query("DELETE FROM offline_snapshots WHERE cacheKey = :cacheKey")
    suspend fun deleteByKey(cacheKey: String)

    @Query("DELETE FROM offline_snapshots WHERE namespace = :namespace")
    suspend fun deleteByNamespace(namespace: String)

    @Query("DELETE FROM offline_snapshots")
    suspend fun clearAll()
}

@Database(
    entities = [OfflineSnapshotEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class UstbDatabase : RoomDatabase() {
    abstract fun snapshotDao(): OfflineSnapshotDao

    companion object {
        private const val DB_NAME = "ustb_manager_offline.db"

        fun create(context: Context): UstbDatabase =
            Room.databaseBuilder(
                context.applicationContext,
                UstbDatabase::class.java,
                DB_NAME,
            )
                .fallbackToDestructiveMigration(dropAllTables = true)
                .build()
    }
}
