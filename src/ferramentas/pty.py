# Abre um terminal de verdade (Linux e macOS) para pty.mjs, que fala com ele por linhas; o conteudo vai em base64.
# Entra: i colunas linhas pasta comando | t texto do modelo | k teclas, ou o que a pessoa digitou | s colunas linhas | m encerra.
# Sai:   i pronto | d dados | e modo (0 linha com eco, 1 linha sem eco: e senha, 2 tecla por tecla) | r texto recusado | f codigo | x erro.
import base64, errno, fcntl, os, pty, select, signal, struct, sys, termios, time


def diz(tipo, dados=None):
    sys.stdout.write(tipo + (" " + base64.b64encode(dados).decode() if dados is not None else "") + "\n")
    sys.stdout.flush()


def modo(fd):
    try:
        l = termios.tcgetattr(fd)[3]
    except termios.error:
        return 0
    return 2 if not l & termios.ICANON else 0 if l & termios.ECHO else 1


def da_sessao(pid):
    """Tudo o que o programa abriu nesta sessao, inclusive o que ele pos em segundo plano."""
    achados = {pid}
    try:
        for p in os.listdir("/proc"):
            try:
                if p.isdigit() and os.getsid(int(p)) == pid:
                    achados.add(int(p))
            except OSError:
                pass
    except OSError:
        pass  # macOS: sem /proc, vale o grupo
    return achados


def mata(pid, fd):
    for sinal, pausa in ((signal.SIGHUP, 0.3), (signal.SIGKILL, 0)):
        grupos = {pid}
        try:
            grupos.add(os.tcgetpgrp(fd))
        except OSError:
            pass
        for g in grupos:
            try:
                if g > 1:
                    os.killpg(g, sinal)
            except OSError:
                pass
        for p in da_sessao(pid):
            try:
                os.kill(p, sinal)
            except OSError:
                pass
        time.sleep(pausa)


def main():
    pedido = sys.stdin.buffer.readline().split()
    colunas, linhas = int(pedido[1]), int(pedido[2])
    pasta, comando = (base64.b64decode(p).decode("utf-8", "surrogateescape") for p in pedido[3:5])
    pid, fd = pty.fork()
    if pid == 0:
        try:
            for s in (signal.SIGPIPE, signal.SIGXFSZ):  # o Python ignora os dois, e o programa herdaria isso
                signal.signal(s, signal.SIG_DFL)
            fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", linhas, colunas, 0, 0))
            os.chdir(pasta)
            os.execvp("bash", ["bash", "-c", comando])
        except BaseException as e:
            os.write(2, str(e).encode())
        os._exit(127)
    os.set_blocking(fd, False)
    diz("i")
    entrada, resto, espera = sys.stdin.fileno(), b"", b""
    agora, codigo, fim, aberto = 0, None, None, True
    while True:
        try:
            le, escreve, _ = select.select([entrada] + ([fd] if aberto else []), [fd] if espera and aberto else [], [], 0.1)
        except InterruptedError:
            continue
        if fd in le:
            try:
                dados = os.read(fd, 65536)
            except OSError as e:
                dados = None if e.errno in (errno.EAGAIN, errno.EINTR) else b""
            if dados == b"":
                aberto = False
            elif dados:
                diz("d", dados)
        novo = modo(fd) if aberto else agora
        if novo != agora:
            agora = novo
            diz("e " + str(agora))
        if fd in escreve:
            try:
                espera = espera[os.write(fd, espera):]
            except OSError as e:
                if e.errno not in (errno.EAGAIN, errno.EINTR):
                    espera = b""
        if entrada in le:
            chegou = os.read(entrada, 65536)
            if not chegou:  # o NewCodex fechou
                mata(pid, fd)
                return
            *inteiras, resto = (resto + chegou).split(b"\n")
            for l in inteiras:
                if l[:1] == b"m":
                    mata(pid, fd)
                elif l[:1] == b"s":  # o kernel avisa o programa com SIGWINCH
                    c, n = (int(x) for x in l.split()[1:3])
                    try:
                        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", n, c, 0, 0))
                    except OSError:
                        pass
                elif l[:1] == b"t" and modo(fd) == 1:  # olhado agora, e nao na ultima volta: a senha pode ter acabado de ser pedida
                    diz("r")
                elif l[:1] in (b"t", b"k"):
                    espera += base64.b64decode(l[2:])
        if codigo is None:
            quem, s = os.waitpid(pid, os.WNOHANG)
            if quem:
                codigo = 128 + os.WTERMSIG(s) if os.WIFSIGNALED(s) else os.WEXITSTATUS(s)
                fim = time.monotonic() + 0.3  # um filho dele pode segurar o terminal aberto para sempre
        if codigo is not None and (not aberto or (fd not in le and time.monotonic() > fim) or time.monotonic() > fim + 5):
            mata(pid, fd)
            diz("f " + str(codigo))
            return


try:
    main()
except Exception as e:
    diz("x", str(e).encode())
