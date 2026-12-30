// A conversa do /skills find: buscar, mostrar o que há dentro e só gravar depois de um sim. A rede e o disco são de ferramentas/acha-skills.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { baixa, busca, examina, instala, pilha } from '../ferramentas/acha-skills.mjs';
import { aVista } from '../ferramentas/escondido.mjs';
import { limpa, listaArquivos } from '../ferramentas/ferramentas.mjs';
import { descobre } from '../ferramentas/skills.mjs';
import { mil, tr } from '../idioma.mjs';

export async function achaSkills(tui, palavras, escolhe, parado) {
  if (!parado()) return;
  // A resposta da rede demora: se nesse meio tempo veio outra pergunta ou o agente começou, o menu não passa por cima.
  const livre = () => {
    if (!tui.menu && !tui.controle) return true;
    tui.poe('aviso', tr`A busca de skills ficou de lado: há outra coisa em andamento. Repita o /skills find.`);
    return false;
  };
  /** Uma espera da rede que Esc cancela e que tem prazo. undefined se não veio: o porquê já foi para a tela. */
  const espera = async (fase, prazo, fn) => {
    let r;
    await tui.trabalha(async (esc) => { tui.fase = fase; r = await fn({ sinal: AbortSignal.any([esc, AbortSignal.timeout(prazo)]) }); });
    return r;
  };

  const mostra = async (achada) => {
    const p = await espera(tr`Baixando para mostrar…`, 60_000, (op) => baixa(achada, op));
    if (!p || !livre()) return;
    const { scripts, escondidos } = examina(p);
    const dito = (a) => { const t = aVista(a.dito || a.cru || ''); return t.length > 500 ? `${t.slice(0, 500)}…` : t; }; // o corte aparece: quem esconde algo contaria com ele
    const homonima = (tui.extras.skills ?? []).find((s) => s.nome === p.nome);
    tui.topo = null;
    // O resumo vai no fim, junto da pergunta: é o que fica à vista sem rolar.
    tui.poe('info', [
      `--- SKILL.md ---\n${aVista(p.texto)}\n--- ${tr`fim do SKILL.md`} ---`,
      `${p.nome} · github.com/${p.repo}/${p.caminho} @ ${p.commit}`,
      `${tr`Arquivos:`}\n${p.arquivos.map((a) => `  ${a.caminho} (${a.dados.length} B)`).join('\n')}`,
      scripts.length ? tr`Traz scripts, que o agente pode pedir para rodar: ${scripts.join(', ')}` : tr`Sem scripts.`,
      escondidos.length
        ? `${tr`ATENÇÃO, há texto que não aparece na tela:`}\n${escondidos.slice(0, 50).map((a) => `  ${a.arquivo}, ${tr`linha ${a.linha}`} (${a.tipo}): ${dito(a)}`).join('\n')}${escondidos.length > 50 ? `\n${tr`… mais ${escondidos.length - 50}`}` : ''}`
        : tr`Nenhum texto escondido achado.`,
      homonima ? tr`Já há uma skill chamada ${p.nome} em ${homonima.pasta}.` : '',
    ].filter(Boolean).join('\n\n'));
    escolhe(tr`Instalar ${p.nome}? (PgUp lê o que há nela)`, [
      { rotulo: tr`Não`, valor: null },
      { rotulo: tr`Sim, neste projeto`, detalhe: '.agents/skills', valor: path.join(process.cwd(), '.agents', 'skills') },
      { rotulo: tr`Sim, para todas as pastas`, detalhe: '~/.agents/skills', valor: path.join(os.homedir(), '.agents', 'skills') },
    ], 0, (raiz) => {
      if (!raiz) return undefined;
      const alvo = path.join(raiz, p.pasta);
      if (!fs.lstatSync(alvo, { throwIfNoEntry: false })) return grava(p, raiz, false);
      return escolhe(tr`Já existe ${alvo}. Substituir?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, substituir`, valor: true }], 0, (sim) => sim && grava(p, raiz, true));
    });
  };

  const grava = (p, raiz, substituir) => {
    if (!parado()) return;
    const onde = instala(p, raiz, { substituir });
    const s = descobre({ desativadas: tui.desativadas }).skills.find((x) => x.nome === p.nome);
    tui.topo = null;
    tui.poe('info', tr`Skill ${p.nome} instalada em ${onde}, do commit ${p.commit.slice(0, 12)}.`);
    if (!s) return tui.poe('aviso', tr`Ela está desligada: /skills on ${p.nome} liga na próxima vez que você abrir.`);
    if (s.pasta !== onde) return tui.poe('aviso', tr`Já há uma skill chamada ${p.nome} em ${s.pasta}.`); // a mais específica ganha: a instalada não é a que vale aqui
    tui.extras.skills = tui.sessao.extras.skills = [...(tui.extras.skills ?? []).filter((k) => k.nome !== s.nome), s];
    tui.sessao.instalou(s);
  };

  const procura = async (termos) => {
    const achadas = await espera(tr`Procurando no skills.sh…`, 30_000, (op) => busca(termos, op));
    if (!achadas || !livre()) return;
    if (!achadas.length) return tui.poe('info', tr`Nada encontrado no skills.sh para: ${termos.join(', ')}.`);
    escolhe(tr`Skills do skills.sh: ${termos.join(', ')}`, achadas.map((a) => ({
      rotulo: limpa(a.nome),
      detalhe: limpa([a.repo, a.instalacoes !== undefined && tr`${mil(a.instalacoes)} instalações`, a.descricao].filter(Boolean).join(' · ')),
      valor: a,
    })), 0, mostra);
  };

  if (palavras) return procura([palavras]);
  const termos = pilha(await listaArquivos());
  if (!livre()) return;
  if (!termos.length) return tui.poe('info', tr`Não reconheci a pilha deste projeto. Diga o que procurar: /skills find <palavras>.`);
  escolhe(tr`Enviar ao skills.sh só isto: ${termos.join(', ')}?`, [{ rotulo: tr`Não`, valor: false }, { rotulo: tr`Sim, buscar`, valor: true }], 0, (sim) => sim && procura(termos));
}
