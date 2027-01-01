// /music: o que toca enquanto você trabalha.
import { busca, dita, faixasDe, tocador } from '../ferramentas/musica.mjs';
import { limpa } from '../ferramentas/ferramentas.mjs';
import { tr } from '../idioma.mjs';

const agora = (m) => (m.atual ? `${{ tocando: tr`Tocando`, carregando: tr`Abrindo`, pausado: tr`Pausado` }[m.estado] ?? tr`Parado`}: ${limpa(dita(m.atual))}` : tr`Nada tocando.`);

/** /music [texto | radio <texto> | album <texto> | computer <texto> | pause | next | previous | off | like | working | sleep <minutos>] */
export async function comandoMusica(t, arg, escolhe, m = tocador) {
  m.aoMudar = () => t.pede();
  const [acao, resto] = [/^\S*/.exec(arg)[0].toLowerCase(), arg.replace(/^\S*\s*/, '').trim()];
  const diz = async () => { await m.espera(); t.poe('info', agora(m)); };
  const abre = (l) => escolhe(tr`Música`, l.map((x) => ({ rotulo: limpa(x.titulo), detalhe: limpa([x.artista, x.fonte].filter(Boolean).join(' · ')), valor: x })), 0, async (x) => { m.toca(x.album ? await faixasDe(x) : l, x.album ? 0 : l.indexOf(x)); await diz(); });
  const procura = async (q, tipo) => { t.avisa(tr`Procurando música`); const l = await busca(q, tipo); return l.length ? abre(l) : t.poe('info', tr`Não achei "${limpa(q)}". Aqui tocam músicas livres, shows e rádios; o catálogo das gravadoras, não.`); };
  const comandos = {
    pause: () => { if (m.estado === 'pausado') m.segue(); else m.pausa(); },
    next: async () => { m.proxima(); await diz(); }, previous: async () => { m.anterior(); await diz(); },
    off: () => { m.para(); t.poe('info', tr`Música parada.`); },
    like: () => { const ficou = m.favorita(); t.poe('info', ficou === undefined ? agora(m) : ficou ? tr`Guardada nas favoritas.` : tr`Tirada das favoritas.`); },
    working: () => { m.comAgente = !m.comAgente; t.salva({ musicaComAgente: m.comAgente || undefined }); t.poe('info', m.comAgente ? tr`A música toca só enquanto o agente trabalha: o silêncio avisa que ele terminou.` : tr`A música não para mais quando o agente termina.`); },
    sleep: () => { const n = Number(resto); m.dormeEm(n > 0 ? n : 0); t.poe('info', n > 0 ? tr`A música para em ${n} minutos.` : tr`A música não para mais sozinha.`); },
    radio: () => procura(resto, 'radio'), album: () => (resto ? procura(resto, 'album') : t.poe('aviso', tr`Diga qual: /music album bossa nova`)), computer: () => procura(resto, 'computer'),
  };
  if (Object.hasOwn(comandos, acao)) return comandos[acao]();
  if (arg) return procura(arg, 'song');
  return escolhe(agora(m), [
    ...(m.atual ? [{ rotulo: m.estado === 'pausado' ? tr`Continuar` : tr`Pausar`, valor: comandos.pause }, { rotulo: tr`Próxima`, valor: comandos.next }, { rotulo: tr`Guardar ou tirar das favoritas`, valor: comandos.like }, { rotulo: tr`Parar`, valor: comandos.off }] : []),
    { rotulo: tr`Em alta`, detalhe: tr`músicas inteiras e livres, do Audius`, valor: () => procura('', 'song') },
    { rotulo: tr`Rádios daqui`, detalhe: tr`ao vivo; /music radio jazz procura no mundo todo`, valor: () => procura('', 'radio') },
    ...(m.favoritas.length ? [{ rotulo: tr`Favoritas`, valor: () => abre(m.favoritas) }] : []),
    { rotulo: tr`Deste computador`, detalhe: tr`a sua pasta Música`, valor: () => procura('', 'computer') },
    { rotulo: m.comAgente ? tr`Tocar sempre` : tr`Tocar só enquanto o agente trabalha`, valor: comandos.working },
  ], 0, (f) => f());
}
