package dev.newcodex.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle

/**
 * O que decide se o app continua trabalhando com a tela apagada. O Android tem as regras dele, que dá para conferir; cada fabricante soma as
 * suas, que não dão: ali só se abre a tela certa e se diz o que procurar. Os nomes das telas vêm de android-oem-settings (CC BY 4.0) e de dontkillmyapp.com.
 */
object Fundo {
    class Estado(val avisa: Boolean, val livre: Boolean, val barrado: Boolean, val economia: Boolean, val semDados: Boolean)
    /** Por que o Android encerrou o app da última vez. */
    class Morte(val quando: Long, val porque: Int)

    fun le(c: Context): Estado {
        val p = c.getSystemService(PowerManager::class.java)
        return Estado(NotificationManagerCompat.from(c).areNotificationsEnabled(), p.isIgnoringBatteryOptimizations(c.packageName), Build.VERSION.SDK_INT >= 28 && c.getSystemService(ActivityManager::class.java).isBackgroundRestricted, p.isPowerSaveMode,
            runCatching { c.getSystemService(ConnectivityManager::class.java).restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED }.getOrDefault(false))
    }
    fun morte(c: Context): Morte? {
        if (Build.VERSION.SDK_INT < 30) return null
        val e = runCatching { c.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 1).firstOrNull() }.getOrNull() ?: return null
        return Morte(e.timestamp, when (e.reason) {
            ApplicationExitInfo.REASON_LOW_MEMORY -> R.string.f_m_memoria; ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> R.string.f_m_erro; ApplicationExitInfo.REASON_ANR -> R.string.f_m_travou
            ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED -> R.string.f_m_voce; ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> R.string.f_m_bateria
            ApplicationExitInfo.REASON_EXIT_SELF, ApplicationExitInfo.REASON_PACKAGE_UPDATED, ApplicationExitInfo.REASON_PERMISSION_CHANGE -> return null
            else -> R.string.f_m_sistema
        })
    }

    class Fabricante(val nome: String, val passos: Int, val telas: List<Intent>)
    private fun t(pacote: String, classe: String) = Intent().setClassName(pacote, classe)
    private fun a(acao: String) = Intent(acao).addCategory(Intent.CATEGORY_DEFAULT)
    /** As telas, da mais nova para a mais antiga: a primeira que abrir vale. null: o Android dele não soma regras que se saiba. */
    fun doAparelho(marca: String = Build.BRAND, fabrica: String = Build.MANUFACTURER): Fabricante? {
        val m = marca.lowercase(java.util.Locale.ROOT); val f = fabrica.lowercase(java.util.Locale.ROOT); fun eh(vararg l: String) = l.any { it == m || it == f }
        val nome = marca.replaceFirstChar { it.uppercase() }
        return when { // a marca antes da fábrica: os Honor antigos dizem HUAWEI
            eh("xiaomi", "redmi", "poco") -> Fabricante(nome, R.string.f_xiaomi, listOf(t("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"), a("miui.intent.action.OP_AUTO_START")))
            eh("samsung") -> Fabricante(nome, R.string.f_samsung, listOf(t("com.samsung.android.lool", "com.samsung.android.sm.battery.ui.usage.CheckableAppListActivity"), t("com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"), Intent("com.samsung.android.sm.ACTION_BATTERY"), t("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity")))
            eh("oppo", "realme", "oneplus") -> Fabricante(nome, R.string.f_oppo, listOf(t("com.oplus.battery", "com.oplus.startupapp.view.StartupAppListActivity"), a("com.oplus.battery.permission.startup.StartupAppListActivity"), t("com.oplus.safecenter", "com.oplus.safecenter.startupapp.StartupAppListActivity"), t("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"), t("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"), t("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity")))
            eh("vivo", "iqoo") -> Fabricante(nome, R.string.f_vivo, listOf(t("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"), t("com.vivo.abe", "com.vivo.applicationbehaviorengine.ui.ExcessivePowerManagerActivity"), t("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager")))
            m == "honor" || f == "honor" -> Fabricante(nome, R.string.f_huawei, listOf(t("com.hihonor.systemmanager", "com.hihonor.systemmanager.appcontrol.activity.StartupAppControlActivity"), t("com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"), t("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity")))
            eh("huawei") -> Fabricante(nome, R.string.f_huawei, listOf(t("com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"), t("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"), t("com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity")))
            eh("tecno", "infinix", "itel") || "transsion" in f || "infinix" in f || "tecno" in f || "itel" in f -> Fabricante(nome, R.string.f_inicio, listOf(t("com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"), t("com.transsion.phonemanager", "com.itel.autobootmanager.activity.AutoBootMgrActivity")))
            eh("asus") -> Fabricante(nome, R.string.f_inicio, listOf(t("com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"), t("com.asus.mobilemanager", "com.asus.mobilemanager.powersaver.PowerSaverSettings")))
            eh("lenovo", "zuk") -> Fabricante(nome, R.string.f_inicio, listOf(t("com.lenovo.powersetting", "com.lenovo.powersetting.ui.Settings\$HighPowerApplicationsActivity"), t("com.lenovo.security", "com.lenovo.security.purebackground.PureBackgroundActivity")))
            eh("meizu") -> Fabricante(nome, R.string.f_inicio, listOf(t("com.meizu.safe", "com.meizu.safe.permission.SmartBGActivity"), t("com.meizu.safe", "com.meizu.safe.powerui.PowerAppPermissionActivity")))
            eh("zte", "nubia") -> Fabricante(nome, R.string.f_inicio, listOf(t("com.zte.heartyservice", "com.zte.heartyservice.autorun.AppAutoRunManager"), t("com.zte.heartyservice", "com.zte.heartyservice.setting.ClearAppSettingsActivity")))
            eh("nokia", "hmd", "hmd global") -> Fabricante(nome, R.string.f_inicio, listOf(t("com.evenwell.powersaving.g3", "com.evenwell.powersaving.g3.exception.PowerSaverExceptionActivity")))
            eh("letv", "leeco", "lemobile") -> Fabricante(nome, R.string.f_inicio, listOf(t("com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity")))
            else -> null
        }
    }
    fun doApp(c: Context) = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${c.packageName}"))
    /** Uma tela que não existe neste modelo, ou que só o sistema pode abrir, passa a vez para a próxima. */
    fun abre(c: Context, telas: List<Intent>) { for (i in telas + doApp(c) + Intent(Settings.ACTION_SETTINGS)) try { c.startActivity(i); return } catch (_: android.content.ActivityNotFoundException) { } catch (_: SecurityException) { } }
    @SuppressLint("BatteryLife") fun pedeBateria(c: Context) = abre(c, listOf(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${c.packageName}")), Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)))
}

@Composable fun TelaFundo(volta: () -> Unit) {
    val c = LocalContext.current; val app = c.app; val dono = LocalLifecycleOwner.current
    var e by remember { mutableStateOf(Fundo.le(c)) }; val f = remember { Fundo.doAparelho() }
    LaunchedEffect(Unit) { app.viuFundo(); dono.repeatOnLifecycle(Lifecycle.State.RESUMED) { e = Fundo.le(c) } } // relê ao voltar das configurações do celular
    val pede = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { e = Fundo.le(c); if (!it) Fundo.abre(c, listOf(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName))) }
    @Composable fun linha(ok: Boolean, t: Int, d: Int, faz: () -> Unit) = Linha({ Placa(if (ok) Icones.ok else Icones.erro, if (ok) cores.bom else cores.numero) }, stringResource(t), stringResource(if (ok) R.string.f_certo else d), aoTocar = if (ok) null else faz) { if (!ok) Icone(Icones.frente, cores.fraco, 18.dp) }
    val falta = listOf(!e.livre, !e.avisa, e.barrado, e.semDados, e.economia).count { it }; val bom = falta == 0
    Pagina(stringResource(R.string.f_titulo), volta) {
        item { Resumo(if (bom) Icones.ok else Icones.erro, if (bom) stringResource(R.string.d_fundo_bom) else pluralStringResource(R.plurals.d_fundo_falta, falta, falta), stringResource(R.string.f_dica), if (bom) cores.bom else cores.numero) }
        item { Parte(stringResource(R.string.f_do_android)) }
        item { Cartao {
            linha(e.livre, R.string.f_bateria, R.string.f_bateria_d) { Fundo.pedeBateria(c) }; Risca()
            linha(e.avisa, R.string.f_avisos, R.string.f_avisos_d) { if (Build.VERSION.SDK_INT >= 33) pede.launch(Manifest.permission.POST_NOTIFICATIONS) else Fundo.abre(c, listOf(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName))) }
            if (e.barrado) { Risca(); linha(false, R.string.f_barrado, R.string.f_barrado_d) { Fundo.abre(c, emptyList()) } }
            if (e.semDados) { Risca(); linha(false, R.string.f_dados, R.string.f_dados_d) { Fundo.abre(c, listOf(Intent(Settings.ACTION_IGNORE_BACKGROUND_DATA_RESTRICTIONS_SETTINGS, Uri.parse("package:${c.packageName}")))) } }
            if (e.economia) { Risca(); linha(false, R.string.f_economia, R.string.f_economia_d) { Fundo.abre(c, listOf(Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS))) } }
        } }
        if (f != null) { item { Parte(stringResource(R.string.f_do_fabricante, f.nome)) }
            item { Cartao { Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) { Row { Placa(Icones.celular, cores.azul); Text(stringResource(f.passos), Modifier.weight(1f).padding(start = 14.dp), fontSize = 15.sp, lineHeight = 22.sp) }; Borda(stringResource(R.string.f_abrir), modifier = Modifier.fillMaxWidth()) { Fundo.abre(c, f.telas) }; Text(stringResource(R.string.f_nao_sei), fontSize = 14.sp, lineHeight = 20.sp, color = cores.fraco) } } } }
        app.morte?.let { m -> item { Parte(stringResource(R.string.f_ultima)) }; item { Cartao { Linha({ Placa(Icones.alvo, cores.fraco) }, stringResource(m.porque), android.text.format.DateUtils.formatDateTime(c, m.quando, android.text.format.DateUtils.FORMAT_SHOW_DATE or android.text.format.DateUtils.FORMAT_SHOW_TIME)) } } }
    }
}
