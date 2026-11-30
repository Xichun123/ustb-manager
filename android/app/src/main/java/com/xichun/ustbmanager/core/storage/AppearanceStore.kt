package com.xichun.ustbmanager.core.storage

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.xichun.ustbmanager.core.designsystem.AppAppearance
import com.xichun.ustbmanager.core.designsystem.AppThemeMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.appearanceDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "ustb_appearance",
)

class AppearanceStore(private val context: Context) {

    val appearance: Flow<AppAppearance> = context.appearanceDataStore.data.map { prefs ->
        val mode = prefs[KEY_THEME_MODE]
            ?.let { raw -> AppThemeMode.entries.firstOrNull { it.name == raw } }
            ?: AppThemeMode.SYSTEM
        val dynamic = prefs[KEY_DYNAMIC_COLOR] ?: false
        AppAppearance(themeMode = mode, dynamicColor = dynamic)
    }

    suspend fun setThemeMode(mode: AppThemeMode) {
        context.appearanceDataStore.edit { prefs ->
            prefs[KEY_THEME_MODE] = mode.name
        }
    }

    suspend fun setDynamicColor(enabled: Boolean) {
        context.appearanceDataStore.edit { prefs ->
            prefs[KEY_DYNAMIC_COLOR] = enabled
        }
    }

    companion object {
        private val KEY_THEME_MODE = stringPreferencesKey("theme_mode")
        private val KEY_DYNAMIC_COLOR = booleanPreferencesKey("dynamic_color")
    }
}
