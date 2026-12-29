// A prova do que o agente diz: o que foi conferido depois da última mudança, e se algum teste ficou mais fraco no caminho.
// Nada aqui pergunta ao modelo nem lê o que ele afirma: sai do código de saída dos comandos e da diferença entre as fotos do projeto.
import { tr } from '../idioma.mjs';

const CONFERE = /(^|[\s;&|/\\"'(:.])((unit|e2e|integration)?tests?|testes?|specs?|check|typecheck|type-check|lint|build|rebuild|compile|verify|tsc|vue-tsc|eslint|biome|oxlint|jest|vitest|mocha|ava|playwright|cypress|pytest|tox|nox|unittest|ruff|mypy|pyright|clippy|nextest|vet|staticcheck|golangci-lint|msbuild|ctest|make|ninja|gradlew?|mvnw?|phpunit|pest|phpstan|rspec|rubocop|runuat|unrealbuildtool|automation)(\.(bat|cmd|sh|exe|ps1))?(?=$|[\s;&|"'):])|--test\b/i;
const SO_OLHA = /^\s*(ls|dir|cat|type|head|tail|grep|rg|find|git|echo|rm|del|rmdir|remove-item|gc|gci|get-\S+|select-string|cd|mkdir|cp|mv|touch|npm (i|install|ci|view|ls)|pip install)\b[^;&|\n]*$/i;
/** O comando prova alguma coisa sobre o código: teste, build, tipos ou lint? */
export const confere = (comando) => CONFERE.test(comando) && !SO_OLHA.test(comando);
/** O código de saída não é o do teste: um cano ou o que vem depois dele o esconde. */
export const mascarado = (comando) => /\|\||;\s*(true|exit 0|echo)\b|\|(?!\|)|;\s*:\s*$/.test(comando.replace(/'[^']*'|"[^"]*"/g, ''));

const CODIGO = /\.(m?[jt]sx?|c[jt]s|py|rb|go|rs|java|kt|kts|scala|cs|fs|vb|php|swift|dart|lua|ex|exs|erl|clj|c|cc|cpp|cxx|h|hh|hpp|m|mm|vue|svelte|sh|ps1|gd|zig|jl|r)$/i;
export const ehTeste = (p) => CODIGO.test(p) && (/(^|\/)(tests?|testes|specs?|__tests__|e2e|pruebas)\//i.test(p) || /(^|\/|[._-])(tests?|testes?|specs?)([._-][^/]*)?\.\w+$/i.test(p) || /[a-z\d](Tests?|Spec|IT)\.\w+$/.test(p));
export const ehCodigo = (p) => CODIGO.test(p);

const CASO = /^\s*(?:(?:[xf]?it|x?test|specify|scenario|Deno\.test)(?:\.\w+)*\s*[(`]|(?:async\s+)?def\s+test_?\w*|func\s+Test\w+\s*\(|(?:public\s+)?function\s+test\w+|#\[(?:\w+::)*test\b|@(?:Parameterized)?Test\b|\[(?:Fact|Theory|Test|TestCase|TestMethod)\b|TEST(?:_[FP])?\s*\(|IMPLEMENT_\w*AUTOMATION_TEST)/;
const PULA = /\b(?:it|test|describe|context|suite)\.(?:skip|only|todo|fixme)\b|^\s*(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|@(?:pytest\.mark\.|unittest\.)?(?:skip\w*|xfail|expectedFailure)\b|\bpytest\.(?:skip|xfail)\(|\bSkipTest\b|\bskipTest\(|\bt\.Skip(?:Now|f)?\(|#\[ignore|@(?:Disabled|Ignore)\b|\[Ignore\b|\bSkip\s*=\s*"|\bGTEST_SKIP\b|\bDISABLED_\w|\bskip:\s*(?:true|['"`])|markTestSkipped/;
const AFIRMA = /\bassert\w*\b|\bexpect\w*\s*\(|\.should\b|\b(?:ASSERT|EXPECT|REQUIRE|CHECK)(?:_\w+)?\s*\(|\bTest(?:True|False|Equal|NotEqual|Null|NotNull|Valid)\s*\(|\brequire\.\w+\s*\(|\bt\.(?:Error|Fatal|Fail)\w*\(/;
const VAZIA = /\bassert(?:True)?(?:\.ok)?\s*[( ]\s*(?:true|True|1)\s*\)?\s*;?\s*$|\bexpect\(\s*(true|1)\s*\)\.to(?:Be|Equal)\(\s*\1\s*\)|\bassert\b.*\bor True\b|\bassert\w*\(.*\|\|\s*true\s*\)/;

/**
 * Os testes ficaram mais fracos? `diffs` é [{ path, diff }] só dos arquivos de teste. Casos e verificações contam no total, para
 * mudar um teste de arquivo não parecer remoção; o que foi pulado ou esvaziado aparece onde está.
 */
// ponytail: não vê um valor esperado trocado por outro errado; isso quem pega é rodar o teste no código de antes (run_before).
export function afrouxou(diffs) {
  const total = { casos: 0, afirma: 0 };
  const onde = new Map(); // arquivo -> quanto encolheu
  const achados = [];
  for (const { path, diff } of diffs) {
    const n = { casos: 0, afirma: 0, pula: 0, vazia: 0 };
    for (const l of diff.split('\n')) {
      if (!/^[+-](?![+-]{2} )/.test(l)) continue;
      const [s, t] = [l[0] === '+' ? 1 : -1, l.slice(1)];
      // Comentar um teste é tirá-lo: a linha "-" conta, a "+" não. Importar não é verificar.
      if (/^\s*(\/\/|#(?!\[)|\*|\/\*|--|import\b|from\b|using\b|#include|const\b.*\brequire\()/.test(t)) continue;
      if (PULA.test(t)) n.pula += s;
      if (VAZIA.test(t)) n.vazia += s;
      else if (AFIRMA.test(t)) n.afirma += s;
      if (CASO.test(t)) n.casos += s;
    }
    total.casos += n.casos;
    total.afirma += n.afirma;
    if (n.casos < 0 || n.afirma < 0) onde.set(path, n);
    if (n.pula > 0) achados.push({ tipo: 'pulado', n: n.pula, em: [path] });
    if (n.vazia > 0) achados.push({ tipo: 'vazia', n: n.vazia, em: [path] });
  }
  const em = [...onde.keys()];
  if (total.casos < 0) achados.push({ tipo: 'casos', n: -total.casos, em });
  else if (total.afirma < 0) achados.push({ tipo: 'afirma', n: -total.afirma, em });
  return achados;
}

const lista = (em) => (em.length > 3 ? `${em.slice(0, 3).join(', ')} +${em.length - 3}` : em.join(', '));
const paraModelo = { pulado: (n) => `${n} skipped or focused (.only)`, vazia: (n) => `${n} assertion(s) that can never fail`, casos: (n) => `${n} fewer test case(s)`, afirma: (n) => `${n} fewer assertion(s)` };
/** A mesma coisa para o modelo, em inglês, e para a pessoa, no idioma dela. */
export const contaAoModelo = (achados) => achados.map((a) => `${paraModelo[a.tipo](a.n)} in ${lista(a.em)}`).join('; ');
export const conta = ({ tipo, n, em }) => ({
  pulado: () => tr`testes pulados: ${n} em ${lista(em)}`, vazia: () => tr`verificações que nunca falham: ${n} em ${lista(em)}`,
  casos: () => tr`testes a menos: ${n} em ${lista(em)}`, afirma: () => tr`verificações a menos: ${n} em ${lista(em)}`,
})[tipo]();

const curto = (c) => { const l = c.replace(/\s+/g, ' ').trim(); return l.length > 60 ? `${l.slice(0, 59)}…` : l; };
/**
 * O que a pessoa lê no fim: [{ tom: 'ok' | 'erro' | 'aviso', texto }]. `ultima` é a última conferência, { comando, codigo, velha };
 * `antes` guarda, por comando, como ele se saiu no código de antes do pedido.
 */
export function laudo({ codigo = [], ultima, antes = new Map(), achados = [] }) {
  const linhas = [];
  const velho = ultima && antes.get(ultima.comando);
  if (ultima && !ultima.velha) {
    const c = curto(ultima.comando);
    if (ultima.codigo) linhas.push({ tom: 'erro', texto: velho?.codigo && !velho.com.length ? tr`${c} falhou (código ${ultima.codigo}); também falha no código de antes deste pedido` : tr`${c} falhou (código ${ultima.codigo})` });
    else if (mascarado(ultima.comando)) linhas.push({ tom: 'aviso', texto: tr`${c} rodou, mas o próprio comando esconde se falhou` });
    else linhas.push({ tom: 'ok', texto: velho?.codigo ? velho.com.length ? tr`${c} passou, e o mesmo teste falha no código de antes deste pedido` : tr`${c} passou, e falhava antes deste pedido` : tr`${c} passou depois da última mudança` });
  } else if (codigo.length) linhas.push({ tom: 'aviso', texto: ultima ? tr`o código mudou depois do último teste ou build (${curto(ultima.comando)})` : tr`nenhum teste ou build rodou neste pedido` });
  return [...linhas, ...achados.map((a) => ({ tom: 'aviso', texto: conta(a) }))];
}
