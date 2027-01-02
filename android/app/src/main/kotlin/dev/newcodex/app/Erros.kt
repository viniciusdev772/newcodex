package dev.newcodex.app

import android.content.Context
import android.system.ErrnoException
import android.system.OsConstants
import dev.newcodex.nucleo.ErroApi
import dev.newcodex.nucleo.ErroDito
import dev.newcodex.nucleo.Falhas

/** As chaves do núcleo (`ErroDito`) e a frase de cada uma, na língua da pessoa. */
private val FRASES = mapOf(
    "nao_pasta" to R.string.e_nao_pasta, "renomear" to R.string.e_renomear, "criar_pasta" to R.string.e_criar_pasta, "criar_arquivo" to R.string.e_criar_arquivo,
    "fora_do_zip" to R.string.e_fora_do_zip, "caminho_ruim" to R.string.e_caminho_ruim, "arquivos_demais" to R.string.e_arquivos_demais, "grande_demais" to R.string.e_grande_demais,
    "sem_linux" to R.string.e_sem_linux, "http" to R.string.e_http, "soma_alpine" to R.string.e_soma_alpine, "instalacao" to R.string.e_instalacao,
    "login_nao_conferiu" to R.string.e_login_nao_conferiu, "openai_recusou" to R.string.e_openai_recusou, "openrouter_codigo" to R.string.e_openrouter_codigo, "http_de" to R.string.e_http_de,
    "resposta_grande" to R.string.e_resposta_grande, "sem_commit_github" to R.string.e_sem_commit_github, "repo_grande" to R.string.e_repo_grande, "sem_skill_md" to R.string.e_sem_skill_md,
    "skill_arquivos" to R.string.e_skill_arquivos, "skill_ligacao" to R.string.e_skill_ligacao, "arquivo_grande" to R.string.e_arquivo_grande, "skill_grande" to R.string.e_skill_grande,
    "nao_confere" to R.string.e_nao_confere, "skill_cabecalho" to R.string.e_skill_cabecalho, "so_https" to R.string.e_so_https, "sem_git" to R.string.e_sem_git,
    "ja_git" to R.string.e_ja_git, "git_criado" to R.string.e_git_criado, "git_commit" to R.string.e_git_commit, "git_segredos" to R.string.e_git_segredos,
    "git_ramo_novo" to R.string.e_git_ramo_novo, "git_ramo" to R.string.e_git_ramo, "git_recebido" to R.string.e_git_recebido, "git_conflitos" to R.string.e_git_conflitos,
    "git_em_dia" to R.string.e_git_em_dia, "git_enviado" to R.string.e_git_enviado, "pull_mudancas" to R.string.e_pull_mudancas, "pull_falhou" to R.string.e_pull_falhou,
    "sem_remoto" to R.string.e_sem_remoto, "sem_ramo" to R.string.e_sem_ramo, "push_recusado" to R.string.e_push_recusado, "nada_commit" to R.string.e_nada_commit,
    "nada_commit_segredos" to R.string.e_nada_commit_segredos, "fechou" to R.string.e_fechou, "fechou_motivo" to R.string.e_fechou_motivo, "programa_fechou" to R.string.e_programa_fechou,
    "programa" to R.string.e_programa, "nao_toca" to R.string.e_nao_toca, "mcp_login" to R.string.e_mcp_login, "mcp_falta_valor" to R.string.e_mcp_falta_valor, "mcp_versao" to R.string.e_mcp_versao, "mcp_pasta" to R.string.e_mcp_pasta, "mcp_endereco" to R.string.e_mcp_endereco, "mcp_sem_login" to R.string.e_mcp_sem_login, "mcp_sem_registro" to R.string.e_mcp_sem_registro, "mcp_registro" to R.string.e_mcp_registro, "mcp_sem_nada" to R.string.e_mcp_sem_nada, "mcp_link" to R.string.e_mcp_link, "mcp_falta_campo" to R.string.e_mcp_falta_campo, "mcp_numero" to R.string.e_mcp_numero, "json" to R.string.e_json, "sem_resposta" to R.string.e_sem_resposta, "demorou" to R.string.e_demorou,
    "anthropic_assinatura" to R.string.e_anthropic_assinatura, "anthropic_sem_modelo" to R.string.e_anthropic_sem_modelo,
    "versao_acp" to R.string.e_versao_acp, "recusou_responder" to R.string.e_recusou_responder, "sem_revisor" to R.string.e_sem_revisor, "conexao_caiu" to R.string.e_conexao_caiu,
    "modelo_mudo" to R.string.e_modelo_mudo, "claude_disse" to R.string.e_claude_disse, "regras_estragadas" to R.string.e_regras_estragadas, "trava_invalida" to R.string.e_trava_invalida,
    "trava_fora" to R.string.e_trava_fora, "sem_ferramenta" to R.string.e_sem_ferramenta, "comando_destrutivo" to R.string.e_comando_destrutivo, "resposta_formato" to R.string.e_resposta_formato,
    "filtro_invalido" to R.string.e_filtro_invalido, "hook_evento" to R.string.e_hook_evento, "hook_tipo" to R.string.e_hook_tipo, "hook_if" to R.string.e_hook_if,
    "hook_comando" to R.string.e_hook_comando, "hook_on_failure" to R.string.e_hook_on_failure, "hook_args" to R.string.e_hook_args, "hook_prazo" to R.string.e_hook_prazo,
    "modo_recusado" to R.string.e_modo_recusado, "nao_zip" to R.string.e_nao_zip, "existe" to R.string.arq_existe, "nome_ruim" to R.string.arq_nome_ruim, "dentro" to R.string.arq_dentro,
    "at_sem" to R.string.at_sem, "cel_instala" to R.string.cel_instala, "at_soma" to R.string.at_soma, "at_assinatura" to R.string.at_assinatura, "at_falhou" to R.string.at_falhou,
)

/** null: chave que a tela não conhece. */
fun Context.emFrase(chave: String, args: List<String>): String? = FRASES[chave]?.let { getString(it, *args.toTypedArray()) }

/** O que se sabe dizer sobre o erro, pelo tipo dele e das causas, nunca pelo texto. null: só resta a mensagem dele. Todo erro mostrado passa por aqui, e fica anotado. */
fun Context.conhecido(e: Throwable): String? = explica(e).also { app.anota(e, if (it == null) Falhas.Tipo.APARECEU else Falhas.Tipo.PREVISTO) }
private fun Context.explica(e: Throwable): String? {
    if (e is ErroDito) emFrase(e.chave, e.args)?.let { return it }
    if (e is ErroApi) when (e.tipo) {
        ErroApi.Tipo.DESCONECTADO -> return getString(R.string.erro_desconectado)
        ErroApi.Tipo.LIMITE -> return e.volta?.let { getString(R.string.erro_limite_volta, java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).format(java.util.Date(it))) } ?: getString(R.string.erro_limite)
        ErroApi.Tipo.SEM_CREDITO -> return getString(R.string.erro_credito)
        ErroApi.Tipo.NAO_PERMITIDO -> return getString(R.string.erro_plano)
        ErroApi.Tipo.BLOQUEADO -> return getString(R.string.erro_bloqueado)
        ErroApi.Tipo.CONTEXTO, ErroApi.Tipo.OUTRO -> {}
    }
    val causas = generateSequence(e) { it.cause }.take(8).toList()
    if (causas.any { (it as? ErrnoException)?.errno == OsConstants.ENOSPC }) return getString(R.string.e_sem_espaco)
    return causas.firstNotNullOfOrNull { when (it) {
        is java.net.UnknownHostException -> R.string.e_sem_internet
        is java.net.ConnectException -> R.string.e_nao_conectou
        is java.net.SocketTimeoutException -> R.string.e_rede_demorou
        is javax.net.ssl.SSLException -> R.string.e_ssl
        else -> null
    } }?.let(::getString)
}

/** Um erro como a pessoa o lê. O que vai ao modelo continua em inglês e não passa por aqui. */
fun Context.diz(e: Throwable): String = conhecido(e) ?: e.message ?: e.toString()
