package dev.newcodex.app

import android.app.LocaleManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.LocaleList
import androidx.core.content.edit

/**
 * O idioma do app: o do celular, ou o que a pessoa escolheu. Do Android 13 em diante quem guarda é o sistema, e a escolha também aparece nas
 * configurações dele; antes disso, é uma preferência nossa, vestida em cada contexto que lê textos.
 */
object Idioma {
    val TODOS = listOf("pt" to "Português", "en" to "English", "es" to "Español")
    private val doSistema = Build.VERSION.SDK_INT >= 33
    private fun prefs(c: Context) = c.getSharedPreferences("ajustes", Context.MODE_PRIVATE)
    /** O escolhido pela pessoa. null: o do celular. */
    fun escolhido(c: Context): String? = if (doSistema) c.getSystemService(LocaleManager::class.java).applicationLocales.takeIf { !it.isEmpty }?.get(0)?.language else prefs(c).getString("idioma", null)
    /** O que aparece agora. */
    fun atual(c: Context): String = c.resources.configuration.locales[0].language.takeIf { l -> TODOS.any { it.first == l } } ?: "pt"
    /** Num celular em francês, inglês serve a mais gente que português. */
    private fun doCelular(): String? = LocaleList.getDefault().let { l -> (0 until l.size()).map { l[it].language } }.let { l -> if (l.any { x -> TODOS.any { it.first == x } }) null else "en" }
    /** Na primeira abertura, antes de a pessoa escolher. */
    fun comeca(c: Context) { if (doSistema && escolhido(c) == null) doCelular()?.let { usa(c, it) } }

    /** Do Android 13 em diante, o sistema refaz as telas sozinho; antes, quem chama as refaz. */
    fun usa(c: Context, id: String?) {
        if (doSistema) c.getSystemService(LocaleManager::class.java).applicationLocales = if (id == null) LocaleList.getEmptyLocaleList() else LocaleList.forLanguageTags(id)
        else { prefs(c).edit(commit = true) { putString("idioma", id) }; c.app.falaDeNovo(); (c as? android.app.Activity)?.recreate() }
    }
    /** O contexto com os textos no idioma escolhido. */
    fun veste(base: Context): Context {
        if (doSistema) return base
        val id = prefs(base).getString("idioma", null) ?: doCelular() ?: return base
        return base.createConfigurationContext(Configuration(base.resources.configuration).apply { setLocales(LocaleList.forLanguageTags(id)) })
    }
}
