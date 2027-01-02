// O que o app lê para instalar o ajudante: maos.json, no formato de atualizacao.json. Roda no GitHub Actions (android.yml), depois de assinado.
// uso: publica.mjs <apk> <pasta de saída> [maos.json publicado]. Sem nada na pasta de saída, não há o que publicar.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** null: a publicada já é esta, ou mais nova. */
export function monta(gradle, dados, publicado) {
  const versionCode = Number(gradle.match(/versionCode = (\d+)/)?.[1]);
  const versionName = gradle.match(/versionName = "([^"]+)"/)?.[1];
  if (!versionCode || !versionName) throw new Error('maos/build.gradle.kts sem versionCode ou versionName');
  if (publicado && publicado.versionCode >= versionCode) return null;
  return { versionCode, versionName, apk: `newcodex-maos-${versionName}-${versionCode}.apk`, sha256: createHash('sha256').update(dados).digest('hex'), tamanho: dados.length, novidades: [] };
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [apk, saida, velho] = process.argv.slice(2);
  const v = monta(fs.readFileSync(path.join(import.meta.dirname, 'build.gradle.kts'), 'utf8'), fs.readFileSync(apk), velho && fs.existsSync(velho) ? JSON.parse(fs.readFileSync(velho, 'utf8')) : null);
  fs.mkdirSync(saida, { recursive: true });
  if (!v) { console.log('O ajudante publicado já é este.'); process.exit(0); }
  fs.copyFileSync(apk, path.join(saida, v.apk));
  fs.writeFileSync(path.join(saida, 'maos.json'), JSON.stringify(v, null, 1));
}
