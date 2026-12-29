// Colar e arrastar para a caixa de texto: imagem copiada, arquivo de imagem e texto comprido viram etiquetas, como [Imagem 1].
// Aqui fica a leitura; quem põe a etiqueta na caixa é a tela.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { textoDe } from '../agente/compacta.mjs';
import { SAIDAS, SHELL } from './ferramentas.mjs';
import { FOTO, destino } from './imagem.mjs';
import { tr } from '../idioma.mjs';

const executa = promisify(execFile);
const WINDOWS = process.platform === 'win32';
const WSL = process.platform === 'linux' && /microsoft/i.test(os.release());
const LADO = 2048; // maior que isso só pesa: os modelos reduzem do lado deles
const MAXIMO = 15e6;

// Em qualquer idioma: a conversa pode ser retomada em outro.
export const ETIQUETA = /\[(?:(?:Imagem|Imagen|Image) \d+|(?:Texto|Text) \d+ · \d+ (?:linhas|líneas|lines))\]/;
export const EH_IMAGEM = /^\[Ima/;
/** Parte do pedido que explica uma etiqueta. Vai para o modelo e fica no registro; na tela ela vira uma linha clicável. */
export const NOTA = new RegExp(`^Attachment (${ETIQUETA.source}): ([\\s\\S]*)$`);
/** O que a pessoa escreveu, sem as notas das etiquetas nem as imagens. */
export const pedidoDe = (content) => (typeof content === 'string' ? content : textoDe(content.filter((p) => p.type !== 'input_image' && !NOTA.test(p.text ?? ''))));

/** Os arquivos, se o texto colado ou arrastado for só caminhos de imagens que existem. Frase que cita uma imagem continua texto. */
export function imagensNo(texto) {
  const t = texto.trim();
  if (!t || t.length > 8000) return [];
  const acha = (p) => (/^(file:\/\/|[a-z]:[\\/]|\/)/i.test(p) && FOTO.test(p) && destino(p)?.arquivo) || null;
  if (acha(t)) return [acha(t)]; // sem aspas, com espaços: é assim que o Windows Terminal cola um arquivo copiado
  const partes = [...t.matchAll(/"([^"]+)"|'([^']+)'|((?:\\[ '()&]|[^\s"'])+)/g)];
  const arquivos = partes.map((m) => acha(m[1] ?? m[2] ?? (WINDOWS ? m[3] : m[3].replace(/\\(.)/g, '$1'))));
  return arquivos.every(Boolean) ? arquivos : [];
}

// ---------- área de transferência ----------

// Sai em base64 pela saída padrão, sem arquivo temporário: serve igual para o Windows e para o WSL. Sem aspas duplas, que a linha de comando comeria.
const LE = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
function Sai($t,$b){[Console]::Out.WriteLine($t+[Convert]::ToBase64String($b))}
$u=[Text.Encoding]::UTF8
for($i=0;;$i++){try{$d=[Windows.Forms.Clipboard]::GetDataObject();break}catch{if($i -ge 5){throw};Start-Sleep -Milliseconds 100}}
if($d){
$f=$d.GetData('FileDrop'); if($f){foreach($x in $f){Sai 'F' $u.GetBytes($x)}}
else{
$p=$d.GetData('PNG')
if($p -is [IO.MemoryStream]){Sai 'I' $p.ToArray()}
elseif([Windows.Forms.Clipboard]::ContainsImage()){$m=New-Object IO.MemoryStream;[Windows.Forms.Clipboard]::GetImage().Save($m,[Drawing.Imaging.ImageFormat]::Png);Sai 'I' $m.ToArray()}
$t=$d.GetData('UnicodeText'); if($t){Sai 'T' $u.GetBytes($t)}
}}`;

const guarda = (png) => {
  fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 });
  const arquivo = path.join(SAIDAS, `colada-${Date.now()}-${process.hrtime.bigint() % 1000n}.png`);
  fs.writeFileSync(arquivo, png, { mode: 0o600 });
  return arquivo;
};

/** O que está copiado: { arquivos, texto }. A imagem copiada é salva e entra em `arquivos`. `roda(comando, args)` devolve a saída em Buffer. */
export async function areaDeTransferencia({ sistema = WSL ? 'wsl' : process.platform, remoto = Boolean(process.env.SSH_CONNECTION || process.env.SSH_TTY),
  roda = async (cmd, args) => (await executa(cmd, args, { encoding: 'buffer', maxBuffer: 200e6, windowsHide: true, timeout: 15_000 })).stdout } = {}) {
  if (remoto) throw new Error(tr`Por SSH não dá para ler o que está copiado no seu computador. Copie o arquivo para esta máquina e cole o caminho dele.`);
  if (sistema === 'win32' || sistema === 'wsl') {
    let saida;
    try { saida = await roda(sistema === 'wsl' ? 'powershell.exe' : SHELL, ['-NoProfile', '-NonInteractive', '-STA', '-Command', LE]); } catch (e) {
      throw new Error(e.killed ? tr`O Windows demorou demais para entregar o que está copiado. Tente de novo.` : tr`Não consegui ler a área de transferência.`);
    }
    const itens = saida.toString('latin1').split(/\r?\n/).filter(Boolean).map((l) => [l[0], Buffer.from(l.slice(1), 'base64')]);
    const [imagem] = itens.filter(([t]) => t === 'I');
    let arquivos = itens.filter(([t]) => t === 'F').map(([, b]) => b.toString('utf8'));
    if (sistema === 'wsl') arquivos = await Promise.all(arquivos.map(async (a) => (await roda('wslpath', ['-u', a])).toString('utf8').trim()));
    return { arquivos: imagem ? [guarda(imagem[1])] : arquivos, texto: itens.find(([t]) => t === 'T')?.[1].toString('utf8') ?? '' };
  }
  const tenta = (cmd, ...args) => roda(cmd, args).catch((e) => (e.code === 'ENOENT' ? null : Buffer.alloc(0)));
  if (sistema === 'darwin') {
    const hex = (await tenta('osascript', '-e', 'the clipboard as «class PNGf»'))?.toString('utf8').match(/PNGf([0-9A-F]+)/i)?.[1];
    const arquivo = hex ? '' : (await tenta('osascript', '-e', 'POSIX path of (the clipboard as «class furl»)'))?.toString('utf8').trim();
    return { arquivos: hex ? [guarda(Buffer.from(hex, 'hex'))] : arquivo ? [arquivo] : [], texto: (await tenta('pbpaste'))?.toString('utf8') ?? '' };
  }
  for (const [cmd, foto, texto] of [['wl-paste', ['-n', '-t', 'image/png'], ['-n', '-t', 'text/plain']], ['xclip', ['-selection', 'clipboard', '-t', 'image/png', '-o'], ['-selection', 'clipboard', '-o']]]) {
    const png = await tenta(cmd, ...foto);
    if (!png) continue; // este não está instalado
    if (png.length) return { arquivos: [guarda(png)], texto: '' };
    const t = await tenta(cmd, ...texto);
    if (t.length) return { arquivos: [], texto: t.toString('utf8') };
    if (cmd === 'xclip') return { arquivos: [], texto: '' };
  }
  throw new Error(tr`Para colar imagens no Linux, instale o wl-clipboard (Wayland) ou o xclip (X11).`);
}

// ---------- imagem pronta para o modelo ----------

/** O formato de verdade, pelos primeiros bytes: um .png que é outra coisa seria recusado pela API em toda chamada seguinte. */
function formato(b) {
  if (b.readUInt32BE(0) === 0x89504e47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return b.toString('latin1', 0, 2) === 'BM' ? 'bmp' : null;
}

// Reduz, endireita a foto do celular (EXIF) e converte o que a API não aceita. Foto sai em JPEG; o resto, em PNG.
const REDUZ = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationCore,WindowsBase
$s=[IO.File]::OpenRead($env:NEWCODEX_ENTRA)
$f=[Windows.Media.Imaging.BitmapDecoder]::Create($s,'PreservePixelFormat','OnLoad').Frames[0]; $s.Close()
$e=[Math]::Min([double]1,[double]$env:NEWCODEX_LADO/[Math]::Max($f.PixelWidth,$f.PixelHeight))
$g=0; try{$g=@{3=180;6=90;8=270}[[int]$f.Metadata.GetQuery('/app1/ifd/{ushort=274}')]}catch{}
$m=New-Object Windows.Media.TransformGroup
$m.Children.Add((New-Object Windows.Media.ScaleTransform($e,$e)))
if($g){$m.Children.Add((New-Object Windows.Media.RotateTransform([double]$g)))}
$t=New-Object Windows.Media.Imaging.TransformedBitmap($f,$m)
if($env:NEWCODEX_FOTO){$t=New-Object Windows.Media.Imaging.FormatConvertedBitmap($t,[Windows.Media.PixelFormats]::Bgr24,$null,0);$k=New-Object Windows.Media.Imaging.JpegBitmapEncoder;$k.QualityLevel=88}else{$k=New-Object Windows.Media.Imaging.PngBitmapEncoder}
$k.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($t))
$o=[IO.File]::Create($env:NEWCODEX_SAI);$k.Save($o);$o.Close()
$w=$f.PixelWidth;$h=$f.PixelHeight; if($g -eq 90 -or $g -eq 270){$w,$h=$h,$w}
[Console]::Out.Write((@($w,$h,$t.PixelWidth,$t.PixelHeight) -join ' '))`;

/** Confere e, se preciso, reduz. Devolve { arquivo, envia, nota, tamanho }: `arquivo` é o original, que o modelo pode ler ou copiar. */
export async function prepara(arquivo) {
  const nome = path.basename(arquivo);
  const { size } = fs.statSync(arquivo);
  if (size > 50e6) throw new Error(tr`${nome} tem mais de 50 MB.`);
  const dados = fs.readFileSync(arquivo);
  const tipo = size > 24 ? formato(dados) : null;
  if (!tipo) throw new Error(tr`${nome} não é uma imagem que eu saiba abrir (PNG, JPEG, WebP, GIF ou BMP).`);
  let [w, h] = tipo === 'png' ? [dados.readUInt32BE(16), dados.readUInt32BE(20)] : [];
  let envia = arquivo;
  let visto = '';
  const fim = { png: Buffer.from('IEND'), jpeg: Buffer.from([0xff, 0xd9]) }[tipo];
  const cortada = Boolean(fim) && dados.lastIndexOf(fim) < 0; // download pela metade: o Windows ainda aproveita; a API recusaria
  if (cortada && !WINDOWS) throw new Error(tr`${nome} está incompleta ou corrompida.`);
  // PNG diz o tamanho no começo; nos outros, o peso do arquivo decide.
  if (cortada || tipo === 'bmp' || size > 5e6 || (w ? Math.max(w, h) > LADO : size > 1e6)) {
    // ponytail: no Mac e no Linux vai do tamanho que está; sips ou ImageMagick se alguém reclamar.
    if (WINDOWS) {
      const foto = ['jpeg', 'webp'].includes(tipo) || size > 5e6;
      envia = path.join(SAIDAS, `reduzida-${Date.now()}-${process.hrtime.bigint() % 1000n}.${foto ? 'jpg' : 'png'}`);
      fs.mkdirSync(SAIDAS, { recursive: true, mode: 0o700 });
      try {
        const { stdout } = await executa(SHELL, ['-NoProfile', '-NonInteractive', '-Command', REDUZ], { windowsHide: true, timeout: 20_000,
          env: { ...process.env, NEWCODEX_ENTRA: arquivo, NEWCODEX_SAI: envia, NEWCODEX_LADO: String(LADO), NEWCODEX_FOTO: foto ? '1' : '' } });
        const [ow, oh, nw, nh] = stdout.trim().split(' ').map(Number);
        [w, h] = [ow, oh];
        if (nw !== ow) visto = `, shown to you at ${nw}x${nh}`; // para o modelo converter coordenadas
      } catch { throw new Error(tr`Não consegui abrir ${nome}; o arquivo pode estar corrompido.`); }
    } else if (tipo === 'bmp') throw new Error(tr`${nome} é BMP, que os modelos não aceitam. Converta para PNG.`);
  }
  if (fs.statSync(envia).size > MAXIMO) throw new Error(tr`${nome} é grande demais para enviar.`);
  return { arquivo, envia, tamanho: w ? `${w}×${h}` : '', nota: `${w ? `${w}x${h} pixels${visto}, ` : ''}saved at ${arquivo}` };
}

/** A parte da API com a imagem. Lê na hora de enviar, para não segurar megabytes enquanto a pessoa escreve. */
export function parte({ envia, imagem }) {
  if (imagem) return imagem;
  const dados = fs.readFileSync(envia);
  return { type: 'input_image', image_url: `data:image/${formato(dados)};base64,${dados.toString('base64')}` };
}

/** Copia para a área de transferência. No Windows, por ele mesmo: funciona em qualquer terminal; o OSC 52 depende do terminal. */
export async function copiaTexto(texto) {
  if (process.platform !== 'win32') return void process.stdout.write(`\x1b]52;c;${Buffer.from(texto).toString('base64')}\x07`);
  const p = promisify(execFile)('powershell', ['-NoProfile', '-Command', '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false); Set-Clipboard -Value ([Console]::In.ReadToEnd())'], { windowsHide: true, timeout: 15_000 });
  p.child.stdin.on('error', () => {}).end(texto);
  await p;
}
