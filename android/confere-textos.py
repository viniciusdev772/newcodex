#!/usr/bin/env python3
"""Se as três línguas do app dizem a mesma coisa: mesmas chaves, mesmos argumentos, plurais inteiros.

Lê todos os .xml de values (português, a fonte), values-en e values-es. Erro sai com código 1; aviso só informa.
uso: confere-textos.py
"""
import re, sys
import xml.etree.ElementTree as ET
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
RES = RAIZ / 'app/src/main/res'
LINGUAS = {'values': {'one', 'many', 'other'}, 'values-en': {'one', 'other'}, 'values-es': {'one', 'many', 'other'}}
ARGUMENTO = re.compile(r'%%|%(?:\d+\$)?[-#+ 0,(]*\d*(?:\.\d+)?[a-zA-Z]')
erros, avisos = [], []

def le(pasta):
    """{(tipo, nome): {quantidade: texto}}; a string comum tem só a quantidade ''."""
    textos = {}
    for arq in sorted((RES / pasta).glob('*.xml')):
        onde = f'{pasta}/{arq.name}'
        try: raiz = ET.parse(arq).getroot()
        except ET.ParseError as e:
            erros.append(f'{onde}: XML inválido: {e}'); continue
        for e in raiz:
            if e.tag not in ('string', 'plurals') or e.get('translatable') == 'false': continue
            chave = (e.tag, e.get('name'))
            if chave in textos: erros.append(f'{onde}: chave repetida: {chave[1]}')
            itens = e.findall('item') if e.tag == 'plurals' else [e]
            textos[chave] = {i.get('quantity', ''): ''.join(i.itertext()) for i in itens}
            for q, t in textos[chave].items():
                nome = f'{onde}: {chave[1]} {q}'.rstrip()
                if not t.strip().strip('"').strip(): erros.append(f'{nome}: texto vazio')
                # entre aspas, o Android aceita o apóstrofo como está
                entre_aspas = len(t) > 1 and t[0] == t[-1] == '"'
                if not entre_aspas and "'" in re.sub(r'\\.', '', t): erros.append(f'{nome}: apóstrofo sem escape')
    return textos

def argumentos(itens):
    """Os de uma string, com repetição; os de um plural, juntados (uma quantidade pode omitir o número)."""
    achados = [[a for a in ARGUMENTO.findall(t) if a != '%%'] for t in itens.values()]
    return sorted(achados[0]) if list(itens) == [''] else sorted({a for l in achados for a in l})

linguas = {p: le(p) for p in LINGUAS}
fonte = linguas['values']
for pasta, textos in linguas.items():
    for tipo, nome in sorted(fonte.keys() - textos.keys()): erros.append(f'{pasta}: falta {nome} ({tipo})')
    for tipo, nome in sorted(textos.keys() - fonte.keys()): erros.append(f'{pasta}: sobra {nome} ({tipo}), que não existe em values')
    for chave, itens in textos.items():
        if chave[0] == 'plurals' and set(itens) != LINGUAS[pasta]:
            erros.append(f'{pasta}: {chave[1]}: plural com {sorted(itens)}, e deve ter {sorted(LINGUAS[pasta])}')
        if pasta == 'values' or chave not in fonte: continue
        if argumentos(itens) != argumentos(fonte[chave]):
            erros.append(f'{pasta}: {chave[1]}: argumentos {argumentos(itens)}, e em português {argumentos(fonte[chave])}')
        if any(t == fonte[chave].get(q) and len(t.split()) > 2 for q, t in itens.items()):
            avisos.append(f'{pasta}: {chave[1]}: igual ao português')

codigo = '\n'.join(a.read_text(encoding='utf-8') for m in ('app/src', 'nucleo/src') for a in (RAIZ / m).rglob('*') if a.suffix in ('.kt', '.xml'))
usadas = set(re.findall(r'(?:R\.|@)(string|plurals)[./](\w+)', codigo))
for tipo, nome in sorted(fonte.keys() - usadas): avisos.append(f'{nome} ({tipo}): nenhum .kt nem .xml usa')

for a in avisos: print('aviso:', a)
for e in erros: print('erro:', e)
print(f'{len(fonte)} textos, {len(erros)} erros, {len(avisos)} avisos')
sys.exit(1 if erros else 0)
