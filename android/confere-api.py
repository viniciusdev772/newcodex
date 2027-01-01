#!/usr/bin/env python3
"""Que métodos do Java o app chama e o Android mais antigo que ele aceita não tem.

A JVM dos testes tem todos eles, então só isto (ou um aparelho velho) mostra a falta. Lê o .dex final do APK, já depois do R8 e das trocas do D8.
uso: confere-api.py <apk> <api-versions.xml> <minSdk>
"""
import re, struct, sys, zipfile
import xml.etree.ElementTree as ET

def leb(b, i):
    r = s = 0
    while True:
        x = b[i]; i += 1; r |= (x & 127) << s; s += 7
        if x < 128: return r, i

def refs(b):
    """(classe, nome, descrição) de todo método citado no dex."""
    u = lambda o: struct.unpack_from('<I', b, o)[0]
    ns, so, nt, to, np, po = (u(56 + 4 * k) for k in range(6)); nm, mo = u(88), u(92)
    def texto(i):
        o = u(so + 4 * i); _, o = leb(b, o); return b[o:b.index(0, o)].decode('utf8', 'replace')
    tipo = lambda i: texto(u(to + 4 * i))
    def proto(i):
        ret, ps = u(po + 12 * i + 4), u(po + 12 * i + 8)
        args = [tipo(struct.unpack_from('<H', b, ps + 4 + 2 * k)[0]) for k in range(u(ps))] if ps else []
        return '(' + ''.join(args) + ')' + tipo(ret)
    for i in range(nm):
        c, p, n = struct.unpack_from('<HHI', b, mo + 8 * i)
        yield i, tipo(c), texto(n), proto(p)

def chamado(b, i):
    """Alguém chama o método `i`? Só `invoke-super` (0x6f) é uma classe que o sobrescreve: num Android sem ele, ninguém chega lá."""
    idx = struct.pack('<H', i); o = b.find(idx)
    while o >= 0:
        if o % 2 == 0 and o >= 2 and b[o - 2] in (0x6e, 0x70, 0x71, 0x72, 0x74, 0x76, 0x77, 0x78): return True
        o = b.find(idx, o + 1)
    return False

apk, versoes, minimo = sys.argv[1], sys.argv[2], int(sys.argv[3])
classes = {}
for c in ET.parse(versoes).getroot().iter('class'):
    classes[c.get('name')] = (int(c.get('since', '1').split('.')[0]), {m.get('name'): int(m.get('since', c.get('since', '1')).split('.')[0]) for m in c.findall('method')}, [(e.get('name'), int(e.get('since', '1').split('.')[0])) for k in ('extends', 'implements') for e in c.findall(k)])

def desde(classe, metodo):
    """A menor versão em que o método existe na classe ou acima dela; None se a classe não é do Android."""
    if classe not in classes: return None
    s, ms, pais = classes[classe]
    achados = [max(s, ms[metodo])] if metodo in ms else []
    for p, sp in pais:
        d = desde(p, metodo)
        if d: achados.append(max(d, sp))
    return min(achados) if achados else 0

# O que aparece e não roda: o JGit só usa JMX se a configuração pedir (não pede) e PatchApplier não é usado; o OkHttp e o Media3 (threadId) olham a versão antes.
SABIDOS = {'java/lang/management', 'javax/management', 'java/sql/Timestamp', 'nullInputStream', 'nullOutputStream', 'setApplicationProtocols', 'getApplicationProtocol', 'threadId'}
ruins = set()
with zipfile.ZipFile(apk) as z:
    for n in z.namelist():
        if not re.fullmatch(r'classes\d*\.dex', n): continue
        b = z.read(n)
        for i, c, m, p in refs(b):
            if not re.match(r'L(java|javax)/', c): continue
            d = desde(c[1:-1], m + p)
            if d is None: ruins.add((c[1:-1], '(a classe não existe)', '')) 
            elif (d > minimo or d == 0) and chamado(b, i): ruins.add((c[1:-1], m + p, f'API {d}' if d else 'não existe'))
ruins = {r for r in ruins if not any(k in r[0] or r[1].startswith(k) for k in SABIDOS)}
for r in sorted(ruins): print(*r)
sys.exit(bool(ruins))
