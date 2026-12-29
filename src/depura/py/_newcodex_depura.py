# Dentro do Python depurado: anota o que passa pelos pontos de parada, mostra valores e, sem o debugpy, e o proprio depurador (sys.settrace),
# falando o mesmo protocolo que ele (DAP) numa porta de 127.0.0.1. So a biblioteca padrao, para Python 3.8 ou mais novo.
import json
import os
import queue
import secrets
import socket
import sys
import threading
import time

TEXTO = 4000
ITENS = 20
DENTRO = 5  # do que esta dentro de outro valor
NOS = 400
ANOTA = 20000
TOTAL = 40000  # o debugpy corta uma resposta em 64 mil caracteres

_pasta = None
_passou = {}
_trava = threading.Lock()


# ---------- valores ----------

def _curto(f, n=TEXTO):
    try:
        return str(f())[:n]
    except Exception as e:
        return '<%s in repr>' % type(e).__name__


def arvore(valor, fundo):
    """Um valor em arvore, no mesmo formato de liga.cjs. So chama __repr__ de quem escreveu um."""
    conta = [NOS, TOTAL]
    pais = set()

    def texto(s):
        s = s[:TEXTO]
        conta[1] -= len(s)
        return s

    def no(v, nivel):
        conta[0] -= 1
        t = type(v)
        if t is str:
            return {'s': texto(v), 'n': len(v)}
        if v is None or t in (bool, int, float, complex):
            return {'t': _curto(lambda: repr(v), 300)}
        if t in (bytes, bytearray):
            return {'t': '%s(%d) %s' % (t.__name__, len(v), texto(repr(bytes(v[:200]))))}
        if id(v) in pais:
            return {'t': '<circular>'}
        dic = isinstance(v, dict)
        lista = isinstance(v, (list, tuple, set, frozenset))
        maximo = ITENS if nivel == fundo else DENTRO
        campos = None
        if not dic and not lista:
            if isinstance(v, type) or callable(v) and not hasattr(v, '__dict__'):
                return {'t': _curto(lambda: repr(v), 300)}
            if isinstance(v, BaseException):
                return {'t': texto('%s: %s' % (t.__name__, _curto(lambda: v)))}
            if t.__repr__ is not object.__repr__ and not hasattr(t, '__dataclass_fields__'):
                return {'t': texto(_curto(lambda: repr(v)))}
            campos = dict(getattr(v, '__dict__', None) or {})
            for c in t.__mro__:
                nomes = c.__dict__.get('__slots__', ())
                for s in (nomes,) if isinstance(nomes, str) else nomes:
                    try:
                        campos.setdefault(s, object.__getattribute__(v, s))
                    except Exception:
                        pass
        if campos is not None:
            o, c, total, itens = t.__name__ + '(', ')', len(campos), list(campos.items())[:maximo]
        else:
            total = len(v)
            o, c = ('{', '}') if dic or isinstance(v, (set, frozenset)) else ('(', ')') if isinstance(v, tuple) else ('[', ']')
            if t not in (dict, list, tuple, set):
                o = '%s(%d) %s' % (t.__name__, total, o)
            itens = []
            try:
                for x in (v.items() if dic else v):
                    if len(itens) == maximo:
                        break
                    itens.append(x)
            except RuntimeError:  # outra thread mudou no meio
                pass
        if nivel <= 0:
            return {'o': o, 'c': c, 'k': [], 'm': total}
        pais.add(id(v))
        k = []
        for x in itens:
            if conta[0] <= 0 or conta[1] <= 0:
                break
            if campos is not None:
                k.append([x[0], no(x[1], nivel - 1)])
            elif dic:
                k.append([no(x[0], 0), no(x[1], nivel - 1)])
            else:
                k.append([None, no(x, nivel - 1)])
        pais.discard(id(v))
        return {'o': o, 'c': c, 'k': k, 'm': total - len(k)}

    return no(valor, fundo)


def _seguro(exp, g, l, fundo):
    try:
        return arvore(eval(exp.strip(), g, l), fundo)
    except Exception as e:
        return {'e': '%s: %s' % (type(e).__name__, _curto(lambda: e, 500))}


class Cru(object):
    """O debugpy devolve o repr do valor: este e o proprio texto."""
    def __init__(self, texto):
        self.texto = texto

    def __repr__(self):
        return self.texto


def ve(exps, fundo, g, l):
    return Cru(json.dumps([_seguro(e, g, l, fundo) for e in exps]))


def locais(g, l):
    fora = lambda n: n.startswith('__') or n.startswith('@') or (l is g and (callable(l[n]) or type(l[n]) is type(sys)))
    nomes = [n for n in list(l) if not fora(n)][:40]
    saida = []
    for n in nomes:
        try:
            saida.append([n, arvore(l[n], 2)])
        except Exception as e:
            saida.append([n, {'e': type(e).__name__}])
    return Cru(json.dumps(saida))


# ---------- pontos ----------

def _escreve(o):
    try:
        with open(os.path.join(_pasta, '%d.jsonl' % os.getpid()), 'a', encoding='utf-8') as f:
            f.write(json.dumps(o) + '\n')
    except Exception:
        pass


def bate(id, condicao, valores, para, g, l):
    """A condicao de todo ponto de parada. Devolve se e para parar."""
    with _trava:
        n = _passou.get(id, 0) + 1
        o = {'id': id, 'n': n, 'q': int(time.time() * 1000)}
        if condicao:
            try:
                if not eval(condicao.strip(), g, l):
                    return False
            except Exception as e:
                if n <= 3:
                    _escreve({'id': id, 'falhou': '%s: %s' % (type(e).__name__, _curto(lambda: e, 500))})
                return False
        _passou[id] = n
        if n <= ANOTA:
            if valores:
                o['v'] = [_seguro(e, g, l, 2) for e in valores]
            _escreve(o)
        elif n % 1000 == 0:
            _escreve(o)
        return para


def _conta():
    for i, n in list(_passou.items()):
        if n > ANOTA:
            _escreve({'id': i, 'n': n, 'q': int(time.time() * 1000)})


# ---------- ligar ----------

def _anuncia(porta, ficha, motor):
    fim = os.path.join(_pasta, '%d.alvo' % os.getpid())
    with open(fim + '.tmp', 'w', encoding='utf-8') as f:
        json.dump({'tipo': 'python', 'porta': porta, 'ficha': ficha, 'motor': motor, 'pid': os.getpid()}, f)
    os.replace(fim + '.tmp', fim)


def liga(pasta):
    global _pasta
    import atexit
    _pasta = pasta
    atexit.register(_conta)
    debugpy = None
    # O nosso para em 0,08 s e anda em 1 ms; o debugpy leva 0,7 s e 130 ms. Ele so entra se a pessoa pedir.
    if os.environ.get('NEWCODEX_DEBUG_PYTHON') == 'debugpy':
        os.environ.setdefault('PYDEVD_DISABLE_FILE_VALIDATION', '1')  # senao ele escreve um aviso na saida do programa
        try:
            import debugpy
        except Exception:
            pass
    if debugpy is not None:
        os.environ.pop('NEWCODEX_DEBUG_DIR', None)  # o adaptador do debugpy e outro Python, e nao e para depurar
        try:
            debugpy.configure(subProcess=False)
            porta = debugpy.listen(('127.0.0.1', 0))[1]
        finally:
            os.environ['NEWCODEX_DEBUG_DIR'] = pasta
        _anuncia(porta, '', 'debugpy')
        debugpy.wait_for_client()
        return
    Depurador().comeca()


# ---------- o depurador proprio ----------

_EU = os.path.normcase(os.path.abspath(__file__))
_CONTROLE = (StopIteration, StopAsyncIteration, GeneratorExit)


class Depurador(object):
    def __init__(self):
        self.pontos = {}  # arquivo -> {linha: condicao}
        self.nomes = {}
        self.excecoes = set()
        self.passo = None  # (como, frame, thread)
        self.pausar = False
        self.fila = queue.Queue()
        self.parado = None  # (thread, quadros)
        self.vez = threading.RLock()
        self.escrita = threading.Lock()
        self.pronto = threading.Event()
        self.ultima = None
        self.seq = 0
        self.raiz = os.path.normcase(os.path.realpath(os.getcwd()))
        self.vivo = True

    def comeca(self):
        ouvinte = socket.socket()
        ouvinte.bind(('127.0.0.1', 0))
        ouvinte.listen(1)
        ouvinte.settimeout(20)
        ficha = secrets.token_hex(16)
        _anuncia(ouvinte.getsockname()[1], ficha, 'settrace')
        try:
            self.fio = ouvinte.accept()[0]
        except Exception:
            return  # ninguem veio: roda sem depurador
        finally:
            ouvinte.close()
        self.fio.settimeout(None)
        self.fio.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self.ficha = ficha
        t = threading.Thread(target=self.escuta, name='newcodex')
        t.daemon = True
        t.start()
        self.eu = t
        self.pronto.wait(20)
        if not self.vivo:
            return
        self.gancho, sys.excepthook = sys.excepthook, self.escapou
        if hasattr(os, 'register_at_fork'):
            os.register_at_fork(after_in_child=self.solta)
        threading.settrace(self.trace)
        sys.settrace(self.trace)

    def solta(self):
        self.vivo = False
        threading.settrace(None)
        sys.settrace(None)

    # ----- protocolo -----

    def manda(self, m):
        with self.escrita:
            self.seq += 1
            corpo = json.dumps(dict(m, seq=self.seq)).encode('utf-8')
            try:
                self.fio.sendall(b'Content-Length: %d\r\n\r\n' % len(corpo) + corpo)
            except OSError:
                self.vivo = False

    def responde(self, p, corpo=None, erro=None):
        self.manda({'type': 'response', 'request_seq': p['seq'], 'command': p['command'], 'success': erro is None, 'body': corpo or {}, **({'message': erro} if erro else {})})

    def escuta(self):
        arq = self.fio.makefile('rb')
        entrou = False
        try:
            while True:
                tamanho = 0
                while True:
                    l = arq.readline()
                    if not l:
                        raise EOFError
                    if l == b'\r\n':
                        break
                    if l.lower().startswith(b'content-length:'):
                        tamanho = int(l[15:])
                p = json.loads(arq.read(tamanho).decode('utf-8'))
                c, a = p['command'], p.get('arguments') or {}
                if c == 'initialize':
                    self.responde(p, {'supportsConfigurationDoneRequest': True})
                elif c == 'attach':
                    # Qualquer programa da maquina alcanca a porta; so quem leu a pasta da sessao tem a ficha.
                    if not secrets.compare_digest(str(a.get('ficha', '')), self.ficha):
                        self.responde(p, erro='refused')
                        raise EOFError
                    entrou = True
                    self.responde(p)
                    self.manda({'type': 'event', 'event': 'initialized'})
                elif not entrou:
                    self.responde(p, erro='attach first')
                elif c == 'setBreakpoints':
                    self.responde(p, {'breakpoints': self.poe(a)})
                elif c == 'setExceptionBreakpoints':
                    self.excecoes = set(a.get('filters', []))
                    self.responde(p)
                elif c == 'configurationDone':
                    self.responde(p)
                    self.pronto.set()
                elif c == 'pause':
                    self.pausar = True
                    self.rastreia()
                    self.responde(p)
                elif self.parado is not None:
                    self.fila.put(p)
                else:
                    self.responde(p, erro='not stopped')
        except Exception:
            pass
        self.vivo = False
        self.pronto.set()
        self.fila.put(None)

    def poe(self, a):
        caminho = a['source']['path']
        try:
            with open(caminho, 'rb') as f:
                tem = self.linhas(compile(f.read(), caminho, 'exec'))
        except Exception:
            tem = set()
        daqui, saida = {}, []
        for b in a.get('breakpoints', []):
            linha = min([x for x in tem if x >= b['line']] or [0])
            if linha:
                daqui.setdefault(linha, []).append(compile(b.get('condition') or 'True', '<breakpoint>', 'eval'))
            saida.append({'verified': bool(linha), 'line': linha or b['line']})
        self.pontos[os.path.normcase(os.path.realpath(caminho))] = daqui
        self.rastreia()
        return saida

    def linhas(self, codigo):
        import dis
        tem = {l for _, l in dis.findlinestarts(codigo) if l}
        for c in codigo.co_consts:
            if hasattr(c, 'co_code'):
                tem |= self.linhas(c)
        return tem

    # ----- rastro -----

    def arquivo(self, codigo):
        n = codigo.co_filename
        r = self.nomes.get(n)
        if r is None:
            r = self.nomes[n] = os.path.normcase(os.path.realpath(n)) if not n.startswith('<') else ''
        return r

    def projeto(self, codigo):
        a = self.arquivo(codigo)
        if not a.startswith(self.raiz + os.sep):
            return False
        partes = a[len(self.raiz):].split(os.sep)
        return not any(p in ('site-packages', 'node_modules', '.venv', 'venv', '.tox', '.nox') for p in partes)

    def rastreia(self):
        """As funcoes que ja estao abertas tambem passam a ser olhadas."""
        for t, f in list(sys._current_frames().items()):
            if t == self.eu.ident:
                continue
            while f is not None:
                if self.projeto(f.f_code) or self.arquivo(f.f_code) in self.pontos:
                    f.f_trace = self.local
                f = f.f_back

    def trace(self, frame, evento, arg):
        if not self.vivo:
            return None
        c = frame.f_code
        a = self.arquivo(c)
        if a in self.pontos and self.pontos[a]:
            return self.local
        if (self.pausar or self.passo is not None or 'raised' in self.excecoes) and self.projeto(c):
            return self.local
        return None

    def local(self, frame, evento, arg):
        if not self.vivo:
            return None
        if evento == 'line':
            motivo = None
            for cond in self.pontos.get(self.arquivo(frame.f_code), {}).get(frame.f_lineno, ()):
                try:
                    if eval(cond, frame.f_globals, frame.f_locals):
                        motivo = 'breakpoint'
                except Exception:
                    pass
            p = self.passo
            if motivo is None and p is not None and p[2] == threading.get_ident() and self.projeto(frame.f_code) and (p[0] == 'into' or p[1] is frame):
                motivo = 'step'
            if motivo is None and self.pausar and self.projeto(frame.f_code):
                motivo = 'pause'
            if motivo:
                self.para(motivo, self.quadros(frame))
        elif evento == 'return':
            p = self.passo
            if p is not None and p[1] is frame:
                self.passo = self.acima(p[0], frame)
        elif evento == 'exception' and 'raised' in self.excecoes:
            v = arg[1]
            if self.projeto(frame.f_code) and v is not self.ultima and not isinstance(v, _CONTROLE):
                self.ultima = v
                self.para('exception', self.quadros(frame), v)
        return self.local

    def acima(self, como, frame):
        f = frame.f_back
        while f is not None and not self.projeto(f.f_code):
            f = f.f_back
        if f is None:
            return ('into', None, threading.get_ident()) if como == 'into' else None
        f.f_trace = self.local
        return (como, f, threading.get_ident())

    def quadros(self, frame):
        saida = []
        while frame is not None:
            if self.arquivo(frame.f_code) != _EU:
                saida.append((frame, frame.f_lineno))
            frame = frame.f_back
        return saida

    def escapou(self, tipo, valor, tb):
        if self.vivo and 'uncaught' in self.excecoes | ({'uncaught'} if 'raised' in self.excecoes else set()) and valor is not self.ultima and not isinstance(valor, KeyboardInterrupt):
            quadros, t = [], tb
            while t is not None:
                quadros.insert(0, (t.tb_frame, t.tb_lineno))
                t = t.tb_next
            sys.settrace(None)
            self.ultima = valor
            self.para('exception', quadros, valor)
        self.gancho(tipo, valor, tb)

    # ----- parado -----

    def para(self, motivo, quadros, exc=None):
        with self.vez:  # uma thread de cada vez; as outras seguem ate chegar num ponto
            if not self.vivo:
                return
            self.passo, self.pausar = None, False
            self.parado = quadros
            while not self.fila.empty():
                self.fila.get()
            quem = threading.get_ident()
            self.manda({'type': 'event', 'event': 'stopped', 'body': {'reason': motivo, 'threadId': quem, 'allThreadsStopped': False,
                                                                     **({'text': '%s: %s' % (type(exc).__name__, _curto(lambda: exc))} if exc is not None else {})}})
            while True:
                p = self.fila.get()
                if p is None:
                    break
                c, a = p['command'], p.get('arguments') or {}
                try:
                    if c == 'stackTrace':
                        self.responde(p, {'stackFrames': [{'id': i, 'name': f.f_code.co_name, 'line': n, 'column': 1, 'source': {'path': f.f_code.co_filename if f.f_code.co_filename.startswith('<') else os.path.abspath(f.f_code.co_filename)}} for i, (f, n) in enumerate(quadros[:60])]})
                    elif c == 'evaluate':
                        f = quadros[a.get('frameId') or 0][0]
                        self.responde(p, {'result': repr(eval(a['expression'], f.f_globals, f.f_locals)), 'variablesReference': 0})
                    elif c in ('continue', 'next', 'stepIn', 'stepOut'):
                        f = quadros[0][0] if quadros else None
                        if c == 'stepIn':
                            self.passo = ('into', None, quem)
                        elif c == 'next' and f is not None:
                            self.passo = ('next', f, quem)
                        elif c == 'stepOut' and f is not None:
                            self.passo = self.acima('out', f)
                        if c != 'continue' and f is not None:
                            f.f_trace = self.local
                            if self.passo is not None and c == 'stepIn' and f.f_back is not None:
                                self.acima('into', f)  # deixa quem chamou sendo olhado
                        self.parado = None
                        self.responde(p)
                        break
                    else:
                        self.responde(p, erro='unknown request')
                except Exception as e:
                    self.responde(p, erro='%s: %s' % (type(e).__name__, _curto(lambda: e)))
            self.parado = None
