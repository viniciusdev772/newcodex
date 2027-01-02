package dev.newcodex.maos

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.Process
import org.json.JSONObject

/** Por onde o NewCodex pede. Um pedido por vez, em JSON (`op`), e a resposta também; uma foto vai à parte, em JPEG. */
class Porta : ContentProvider() {
    /** Só quem foi assinado com a mesma chave que este app. Qualquer outro app do celular leva uma recusa. */
    private fun confere() { val quem = Binder.getCallingUid(); if (quem != Process.myUid() && context!!.packageManager.checkSignatures(quem, Process.myUid()) != PackageManager.SIGNATURE_MATCH) throw SecurityException("not signed by NewCodex") }

    override fun call(method: String, arg: String?, extras: Bundle?): Bundle { confere(); val volta = Bundle(); val eu = Binder.clearCallingIdentity()
        val r = try { atende(context!!, JSONObject(arg ?: "{}")) { volta.putByteArray("foto", it) } } catch (e: Exception) { JSONObject().put("erro", "${e.javaClass.simpleName}: ${e.message}") } finally { Binder.restoreCallingIdentity(eu) }
        return volta.apply { putString("r", r.toString()) } }

    private fun atende(c: Context, o: JSONObject, foto: (ByteArray) -> Unit): JSONObject { val op = o.getString("op"); val maos = Maos.vivo; val ouvidos = Ouvidos.vivo
        if (op == "estado") return JSONObject().put("maos", maos != null).put("ouvidos", ouvidos != null).put("versao", c.packageManager.getPackageInfo(c.packageName, 0).versionName)
        if (op in setOf("recados", "responde", "tira")) return (ouvidos ?: return erro("desligado")).atende(op, o)
        return (maos ?: return erro("desligado")).atende(op, o, foto) }

    override fun onCreate() = true
    override fun query(uri: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?) = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, v: ContentValues?): Uri? = null
    override fun delete(uri: Uri, s: String?, a: Array<String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
}
internal fun erro(qual: String): JSONObject = JSONObject().put("erro", qual)
