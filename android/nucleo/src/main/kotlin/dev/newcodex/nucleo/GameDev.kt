package dev.newcodex.nucleo

import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/** O modo Game Dev: com que o projeto é feito, lido dos arquivos, e o que o modelo recebe. É src/agente/especial.mjs e jogo.mjs; os textos e o guia vêm de lá. */
object GameDev {
    class Engine(val nome: String, val versao: String, val capitulo: String, val onde: String, val web: Boolean)
    private const val PASTAS = 300; private const val NIVEIS = 3; private const val LETRAS = 200_000
    private val DA_WEB = mapOf("three" to "three.js", "phaser" to "Phaser", "@babylonjs/core" to "Babylon.js", "babylonjs" to "Babylon.js", "pixi.js" to "PixiJS", "playcanvas" to "PlayCanvas", "kaplay" to "KAPLAY", "excalibur" to "Excalibur")
    private val IGNORADAS = Arvore.GERADAS + setOf("Binaries", "Intermediate", "DerivedDataCache", "Saved", "Library", "Temp")
    private val GODOT = Regex("^config/features=PackedStringArray\\(\"(\\d[\\d.]*)\"", RegexOption.MULTILINE); private val UNITY = Regex("^m_EditorVersion: *(\\S+)", RegexOption.MULTILINE)
    private val BEVY = Regex("^\\s*bevy\\s*=\\s*(.+)$", RegexOption.MULTILINE); private val PYGAME = Regex("(?:^|[\"'\\s])(pygame(?:-ce)?)(?![\\w-])\\s*[=~<>!^]*\\s*[\"']?[~^=<>]*(\\d[\\w.]*)?")
    private val MAPA = Regex("<script[^>]*type=[\"']importmap[\"'][^>]*>([\\s\\S]*?)</script>", RegexOption.IGNORE_CASE); private val FORA = Regex("[^\\w.^~<>=*+ -]")
    private val DOCUMENTO = setOf("md", "txt", "rst", "adoc")

    private fun le(f: File) = if (f.isFile && f.length() < 5_000_000) f.readText().take(LETRAS) else ""
    private fun json(t: String) = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(t.removePrefix("\uFEFF")).jsonObject }.getOrDefault(JsonObject(emptyMap()))
    private fun versao(v: String?) = v.orEmpty().replace(FORA, "").take(40)
    private fun numero(v: String) = Regex("version\\s*=\\s*\"([^\"]+)\"").find(v)?.groupValues?.get(1) ?: Regex("^\"([^\"]+)\"").find(v)?.groupValues?.get(1)

    private fun de(f: File, onde: String): List<Engine> = when {
        f.name == "project.godot" -> listOf(Engine("Godot", versao(GODOT.find(le(f))?.groupValues?.get(1)), "godot.md", onde, false))
        f.name == "ProjectVersion.txt" && f.parentFile.name == "ProjectSettings" -> listOf(Engine("Unity", versao(UNITY.find(le(f))?.groupValues?.get(1)), "unity.md", onde, false))
        f.extension == "uproject" -> listOf(Engine("Unreal Engine", versao(json(le(f)).texto("EngineAssociation")), "unreal.md", onde, false))
        f.name == "package.json" -> json(le(f)).let { j -> (j.obj("devDependencies").orEmpty() + j.obj("dependencies").orEmpty()).let { tem -> DA_WEB.filter { it.key in tem }.map { (n, nome) ->
            Engine(nome, versao(json(le(f.resolveSibling("node_modules/$n/package.json"))).texto("version")).ifEmpty { versao(textoDe(tem[n])) }, "web.md", onde, true) } } }
        f.name == "Cargo.toml" -> BEVY.find(le(f))?.groupValues?.get(1)?.let { l -> listOf(Engine("Bevy", versao(Regex("name = \"bevy\"\\r?\\nversion = \"([^\"]+)\"").find(le(f.resolveSibling("Cargo.lock")))?.groupValues?.get(1) ?: numero(l)), "other.md", onde, false)) }.orEmpty()
        f.name == "requirements.txt" || f.name == "pyproject.toml" -> PYGAME.find(le(f).lines().filterNot { it.trimStart().startsWith("#") }.joinToString("\n"))?.let { listOf(Engine(it.groupValues[1], versao(it.groupValues[2]), "other.md", onde, false)) }.orEmpty()
        f.extension == "html" -> MAPA.find(le(f))?.groupValues?.get(1)?.let { json(it).obj("imports") }?.let { i -> DA_WEB.filter { it.key in i }.map { (n, nome) -> Engine(nome, versao(Regex("${Regex.escape(n)}@([^/]+)").find(textoDe(i[n]))?.groupValues?.get(1)), "web.md", onde, true) } }.orEmpty()
        else -> emptyList()
    }

    /** As engines do projeto, da mais perto do topo à mais funda, e se há páginas. A última resposta é false se o limite de pastas cortou a busca. */
    fun engines(raiz: File): Triple<List<Engine>, Boolean, Boolean> {
        val achadas = ArrayList<Engine>(); var paginas = false; val fila = ArrayDeque(listOf(raiz to 0)); var n = 0
        while (fila.isNotEmpty()) {
            if (n++ >= PASTAS) return Triple(achadas.take(5), paginas, false)
            val (pasta, nivel) = fila.removeFirst()
            for (f in pasta.listFiles().orEmpty().sortedBy { it.name }) {
                if (f.isDirectory) { if (nivel < NIVEIS && !f.name.startsWith(".") && f.name !in IGNORADAS) fila += f to nivel + 1; continue }
                if (f.extension == "html") paginas = true
                for (e in runCatching { de(f, f.relativeTo(raiz).invariantSeparatorsPath) }.getOrDefault(emptyList())) if (achadas.none { it.nome == e.nome }) achadas += e
            }
        }
        return Triple(achadas.take(5), paginas, true)
    }
    /** Abre num navegador: tem biblioteca da web ou página, e nenhuma engine que exporta de outro jeito. */
    fun deNavegador(raiz: File): Boolean { val (l, paginas) = engines(raiz); return if (l.isEmpty()) paginas else l.all { it.web } }
    fun doJogo(caminho: String) = caminho.substringAfterLast('.', "").lowercase() !in DOCUMENTO

    /** Com que o projeto é feito e onde está o guia, que fica em `guia`. */
    fun fato(raiz: File, guia: File): String {
        if (!guia.resolve("SKILL.md").isFile) { guia.mkdirs(); for ((nome, t) in Dados.guiaDoJogo) guia.resolve(nome).writeText(t) }
        val (l, _, inteiro) = engines(raiz)
        val tem = if (l.isEmpty()) "No known engine found in the project files${if (inteiro) "" else ", in the part that was searched"}. For a new game, choosing.md helps to pick one."
            else "Found in the project files: ${l.joinToString("; ") { "${it.nome}${if (it.versao.isEmpty()) "" else " ${it.versao}"} (${it.onde})" }}. Read ${l.map { it.capitulo }.distinct().joinToString(" and ")} before using its API."
        return "# Project\n$tem\n${Dados.ondeDoGuia(guia.path + "/")}"
    }

    /** O esforço do modo, quando a pessoa não fixou outro: o primeiro que o modelo tem. */
    fun esforco(m: Modelo): String? = (if ("sonnet" in m.slug) listOf("high", "medium") else listOf("xhigh", "high")).firstOrNull { it in m.esforcos }
}
