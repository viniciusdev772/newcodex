# O Python carrega este arquivo sozinho ao abrir, porque a pasta dele esta no PYTHONPATH do comando depurado. Tira a pasta do caminho, chama o
# sitecustomize que o projeto ja tivesse e, se a sessao ainda existe, liga o depurador.
import sys


def _liga():
    import os
    aqui = os.path.dirname(os.path.abspath(__file__))
    igual = lambda p: os.path.normcase(os.path.abspath(p or '.')) == os.path.normcase(aqui)
    pasta = os.environ.get('NEWCODEX_DEBUG_DIR')
    modulo = None
    try:
        if pasta and os.path.isdir(pasta) and not getattr(sys.flags, 'isolated', 0):
            import _newcodex_depura as modulo
    except Exception:
        modulo = None
    sys.path[:] = [p for p in sys.path if not igual(p)]
    eu = sys.modules.pop('sitecustomize', None)
    try:
        import sitecustomize  # noqa: F401  o do projeto
    except ImportError:
        if eu is not None:
            sys.modules['sitecustomize'] = eu
    if modulo is not None:
        try:
            modulo.liga(pasta)
        except Exception as e:
            sys.stderr.write('newcodex debugger: %r\n' % (e,))


_liga()
