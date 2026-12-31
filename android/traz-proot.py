#!/usr/bin/env python3
"""Traz o proot do repositório do Termux para app/src/main/jniLibs, conferindo a soma de cada pacote.

O Android só executa o que veio no APK, e só extrai arquivos chamados lib*.so: daí os nomes. O proot procura "libtalloc.so.2"; o nome é
encurtado dentro dele, sem mudar o tamanho de nada. Rode de novo para atualizar: python3 traz-proot.py
proot é GPL-2.0 (fonte: https://github.com/termux/proot), talloc é LGPL-3.0 e libandroid-shmem, BSD: ver LICENCAS-proot.md.
"""
import hashlib, io, lzma, pathlib, tarfile, urllib.request

BASE = 'https://packages.termux.dev/apt/termux-main/'
ABIS = {'aarch64': 'arm64-v8a', 'arm': 'armeabi-v7a', 'x86_64': 'x86_64'}
PRE = './data/data/com.termux/files/usr/'
AQUI = pathlib.Path(__file__).parent / 'app/src/main/jniLibs'

def pega(u): return urllib.request.urlopen(BASE + u, timeout=60).read()
def campos(lista, nome):
    for b in lista.split('\n\n'):
        c = dict(l.split(': ', 1) for l in b.split('\n') if ': ' in l and not l.startswith(' '))
        if c.get('Package') == nome: return c
def arquivos(deb):
    i = 8 # formato ar
    while i < len(deb):
        nome, tam = deb[i:i + 16].decode().strip(' /'), int(deb[i + 48:i + 58]); i += 60
        if nome == 'data.tar.xz': return tarfile.open(fileobj=io.BytesIO(lzma.decompress(deb[i:i + tam])))
        i += tam + tam % 2

for arq, abi in ABIS.items():
    lista = pega(f'dists/stable/main/binary-{arq}/Packages').decode()
    saida = AQUI / abi; saida.mkdir(parents=True, exist_ok=True)
    for pacote, quer in {'proot': {'bin/proot': 'libproot.so', 'libexec/proot/loader': 'libproot-loader.so', 'libexec/proot/loader32': 'libproot-loader32.so'}, 'libtalloc': {'lib/libtalloc.so.2': 'libtalloc.so'}, 'libandroid-shmem': {'lib/libandroid-shmem.so': 'libandroid-shmem.so'}}.items():
        c = campos(lista, pacote); deb = pega(c['Filename'])
        assert hashlib.sha256(deb).hexdigest() == c['SHA256'], pacote
        t = arquivos(deb)
        for de, para in quer.items():
            try: m = t.getmember(PRE + de)
            except KeyError: continue
            while m.issym(): m = t.getmember(PRE + str(pathlib.PurePosixPath(de).parent / m.linkname))
            b = t.extractfile(m).read().replace(b'libtalloc.so.2\0', b'libtalloc.so\0\0\0')
            (saida / para).write_bytes(b)
            print(abi, para, c['Version'], len(b))
