#!/usr/bin/env python3
"""Monta a fonte do terminal, app/src/main/res/font/terminal.ttf: a Hack, mais os símbolos que os agentes usam e ela não tem.

As fontes de sistema de muitos celulares não têm ⏵, ⏸, ⎿ nem os pontos em braille dos indicadores. A maior parte vem da DejaVu Sans Mono, que
tem a mesma origem, licença e medidas; os que nenhuma das duas tem são desenhados aqui. Precisa de: pip install fonttools
Hack (MIT e Bitstream Vera) e DejaVu (Bitstream Vera, mudanças em domínio público): ver LICENCAS-proot.md.
"""
import hashlib, io, math, pathlib, unicodedata, urllib.request, zipfile
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

FONTES = {
    'hack': ('https://github.com/source-foundry/Hack/releases/download/v3.003/Hack-v3.003-ttf.zip', '0c2604631b1f055041c68a0e09ae4801acab6c5072ba2db6a822f53c3f8290ac', 'Hack-Regular.ttf'),
    'dejavu': ('https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37/dejavu-fonts-ttf-2.37.zip', '7576310b219e04159d35ff61dd4a4ec4cdba4f35c00e002a136f00e96a908b0a', 'DejaVuSansMono.ttf'),
}
SAIDA = pathlib.Path(__file__).parent / 'app/src/main/res/font/terminal.ttf'

def abre(nome):
    url, soma, arquivo = FONTES[nome]
    b = urllib.request.urlopen(url, timeout=120).read()
    assert hashlib.sha256(b).hexdigest() == soma, nome
    z = zipfile.ZipFile(io.BytesIO(b))
    return TTFont(io.BytesIO(z.read(next(n for n in z.namelist() if n.endswith(arquivo)))))

f, outra = abre('hack'), abre('dejavu')
def largo(x): return x['hmtx'][x.getBestCmap()[ord('m')]][0], x['head'].unitsPerEm
LARGO = largo(f)[0]
assert largo(f) == largo(outra)
ordem, novos = f.getGlyphOrder()[:], {}

def poe(codigo, glifo):
    nome = f'uni{codigo:04X}'
    if nome in ordem: nome += '.term'
    ordem.append(nome); novos[codigo] = nome
    f['glyf'].glyphs[nome] = glifo
    f['hmtx'].metrics[nome] = (LARGO, getattr(glifo, 'xMin', 0) or 0)

def forma(*contornos):
    """Cada contorno é uma lista de pontos, no sentido horário; ao contrário, é um furo."""
    c = TTGlyphPen(None)
    for pontos in contornos:
        c.moveTo(pontos[0])
        for p in pontos[1:]: c.lineTo(p)
        c.closePath()
    g = c.glyph(); g.recalcBounds(None); return g
def caixa(x, y, l, a): return [(x, y), (x, y + a), (x + l, y + a), (x + l, y)]
def roda(x, y, r, n=24): return [(round(x + r * math.sin(2 * math.pi * i / n)), round(y + r * math.cos(2 * math.pi * i / n))) for i in range(n)]

tem, dela, glifos = f.getBestCmap(), outra.getBestCmap(), outra.getGlyphSet()
for codigo, nome in sorted(dela.items()):
    # Só símbolos: as letras de outras escritas precisam das regras da fonte delas, e o Android já as tem.
    if codigo < 0x2000 or codigo in tem or unicodedata.east_asian_width(chr(codigo)) in 'WF' or outra['hmtx'][nome][0] != LARGO: continue
    grava = DecomposingRecordingPen(glifos); glifos[nome].draw(grava)
    c = TTGlyphPen(None); grava.replay(c); g = c.glyph(); g.recalcBounds(None); poe(codigo, g)

M, Y = LARGO // 2, 720  # o meio da célula
def falta(codigo, glifo):
    if codigo not in tem and codigo not in novos: poe(codigo, glifo)
falta(0x23F4, forma([(1030, Y - 440), (200, Y), (1030, Y + 440)]))
falta(0x23F5, forma([(200, Y - 440), (200, Y + 440), (1030, Y)]))
falta(0x23F6, forma([(180, Y - 400), (M, Y + 430), (1050, Y - 400)]))
falta(0x23F7, forma([(180, Y + 400), (1050, Y + 400), (M, Y - 430)]))
falta(0x23F8, forma(caixa(260, Y - 420, 250, 840), caixa(720, Y - 420, 250, 840)))
falta(0x23F9, forma(caixa(M - 400, Y - 400, 800, 800)))
falta(0x23FA, forma(roda(M, Y, 440)))
falta(0x23BF, forma([(330, -120), (330, 1560), (470, 1560), (470, 20), (1130, 20), (1130, -120)]))
falta(0x29C9, forma(caixa(120, 300, 720, 720), caixa(230, 410, 500, 500)[::-1], [(400, 1130), (400, 1240), (1110, 1240), (1110, 530), (950, 530), (950, 640), (1000, 640), (1000, 1130)]))
falta(0x2B22, forma([(round(M + 520 * math.sin(math.pi * i / 3)), round(Y + 520 * math.cos(math.pi * i / 3))) for i in range(6)]))
PONTOS = [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2), (0, 3), (1, 3)]
for b in range(256): falta(0x2800 + b, forma(*[roda(380 + 470 * x, 1330 - 400 * y, 125, 12) for i, (x, y) in enumerate(PONTOS) if b >> i & 1]))

f.setGlyphOrder(ordem); f['glyf'].glyphOrder = ordem; f['maxp'].numGlyphs = len(ordem)
for t in f['cmap'].tables:
    if t.isUnicode(): t.cmap.update({c: n for c, n in novos.items() if t.format == 12 or c < 0x10000})
for t in ('hdmx', 'VDMX', 'LTSH', 'DSIG', 'FFTM', 'GSUB', 'GPOS', 'GDEF'):
    if t in f: del f[t]
f['post'].formatType = 3.0
# A licença da Vera pede outro nome para uma fonte mudada.
for n in f['name'].names:
    if n.nameID in (1, 3, 4, 6, 16): n.string = 'NewCodexTerminal' if n.nameID == 6 else 'NewCodex Terminal'
SAIDA.parent.mkdir(exist_ok=True); f.save(SAIDA)
print(len(novos), 'símbolos a mais,', SAIDA.stat().st_size, 'bytes')
