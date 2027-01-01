#!/usr/bin/env python3
"""Traz o emulador de terminal do Termux para app/libs, conferindo as somas, e compila a parte em C dele para app/src/main/jniLibs.

A libtermux.so publicada é alinhada a 4 KB, e os celulares com páginas de 16 KB reclamam dela: por isso sai daqui, do mesmo código.
Uso: python3 traz-terminal.py <pasta bin do clang do NDK>
terminal-emulator e terminal-view são Apache-2.0: ver LICENCAS-proot.md.
"""
import hashlib, io, pathlib, subprocess, sys, tempfile, urllib.request, zipfile

VERSAO = 'v0.119.0-beta.3'
SOMAS = {
    'terminal-emulator': '00af57db503ee21d807a2d60442edaab367399465e608204490bb6a4ff78a0dd',
    'terminal-view': '7d2871f89af9f493dbd6a8e264e05e0255f307856caff47abf467d5586bd17e0',
    'termux.c': 'af9485e2f170eb91b5c5594063190727fd5d4b7932a30e32349c6fdea0b7eee5',
}
ABIS = {'arm64-v8a': 'aarch64-linux-android26', 'armeabi-v7a': 'armv7a-linux-androideabi26', 'x86_64': 'x86_64-linux-android26'}
AQUI = pathlib.Path(__file__).parent / 'app'

def pega(url, nome):
    b = urllib.request.urlopen(url, timeout=60).read()
    assert hashlib.sha256(b).hexdigest() == SOMAS[nome], nome
    return b

(AQUI / 'libs').mkdir(exist_ok=True)
aar = {n: pega(f'https://jitpack.io/com/termux/termux-app/{n}/{VERSAO}/{n}-{VERSAO}.aar', n) for n in ('terminal-emulator', 'terminal-view')}
(AQUI / 'libs/terminal-view.aar').write_bytes(aar['terminal-view'])
# Só as classes: a .so que vem junto é a de 4 KB.
(AQUI / 'libs/terminal-emulator.jar').write_bytes(zipfile.ZipFile(io.BytesIO(aar['terminal-emulator'])).read('classes.jar'))
with tempfile.TemporaryDirectory() as d:
    c = pathlib.Path(d) / 'termux.c'
    c.write_bytes(pega(f'https://raw.githubusercontent.com/termux/termux-app/{VERSAO}/terminal-emulator/src/main/jni/termux.c', 'termux.c'))
    for abi, alvo in ABIS.items():
        subprocess.run([str(pathlib.Path(sys.argv[1]) / 'clang'), f'--target={alvo}', '-shared', '-fPIC', '-std=c11', '-Os', '-s', '-Wl,-z,max-page-size=16384', '-Wl,--gc-sections',
                        '-Wl,-soname,libtermux.so', '-Wl,--build-id=none', '-o', str(AQUI / 'src/main/jniLibs' / abi / 'libtermux.so'), str(c)], check=True)
