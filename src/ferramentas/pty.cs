// Abre um terminal de verdade no Windows (ConPTY) para pty.mjs, que fala com ele por linhas; o conteúdo vai em base64.
// As mensagens são as de pty.py, onde estão explicadas. Compilado pelo PowerShell 5.1: nada aqui pode passar do C# 5.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class Pty
{
    [StructLayout(LayoutKind.Sequential)] struct COORD { public short X, Y; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO
    {
        public int cb; public IntPtr r1, desktop, titulo; public int x, y, w, h, cw, ch, cor, flags; public short mostra, r2; public IntPtr r3, entrada, saida, erro;
    }
    [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO s; public IntPtr lista; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESSO { public IntPtr processo, thread; public int pid, tid; }

    [DllImport("kernel32", SetLastError = true)] static extern bool CreatePipe(out SafeFileHandle le, out SafeFileHandle escreve, IntPtr seguranca, int tamanho);
    [DllImport("kernel32")] static extern int CreatePseudoConsole(COORD tamanho, SafeFileHandle entrada, SafeFileHandle saida, uint flags, out IntPtr console);
    [DllImport("kernel32")] static extern void ClosePseudoConsole(IntPtr console);
    [DllImport("kernel32")] static extern int ResizePseudoConsole(IntPtr console, COORD tamanho);
    [DllImport("kernel32", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr lista, int quantos, int flags, ref IntPtr tamanho);
    [DllImport("kernel32", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr lista, uint flags, IntPtr qual, IntPtr valor, IntPtr tamanho, IntPtr r1, IntPtr r2);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessW(string app, StringBuilder comando, IntPtr r1, IntPtr r2, bool herda, uint flags, IntPtr ambiente, string pasta, ref STARTUPINFOEX inicio, out PROCESSO p);
    [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out uint codigo);
    [DllImport("kernel32")] static extern bool FreeConsole();
    [DllImport("kernel32")] static extern bool AttachConsole(int pid);
    [DllImport("kernel32")] static extern bool SetConsoleCtrlHandler(IntPtr f, bool ignora);
    [DllImport("kernel32")] static extern bool GetConsoleMode(SafeFileHandle h, out uint modo);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFileW(string nome, uint acesso, uint divide, IntPtr r1, uint como, uint flags, IntPtr r2);

    static readonly object trava = new object(), noConsole = new object();
    static StreamWriter sai;
    static PROCESSO filho;
    static int agora;

    static void Diz(string l) { lock (trava) { sai.Write(l + "\n"); sai.Flush(); } }
    static string Em64(string s) { return Convert.ToBase64String(Encoding.UTF8.GetBytes(s)); }
    static byte[] De64(string s) { return Convert.FromBase64String(s); }
    static void Exige(bool deu, string oque) { if (!deu) throw new Exception(oque + " failed: " + Marshal.GetLastWin32Error()); }

    /** O modo de leitura é do console do programa: entra nele, olha e sai. Ficar dentro faria o Ctrl+C dele chegar aqui. */
    static int Modo()
    {
        lock (noConsole)
        {
            if (!AttachConsole(filho.pid)) return agora;
            try
            {
                SetConsoleCtrlHandler(IntPtr.Zero, true);
                using (var h = CreateFileW("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero))
                {
                    uint m;
                    if (h.IsInvalid || !GetConsoleMode(h, out m)) return agora;
                    return (m & 2) == 0 ? 2 : (m & 4) != 0 ? 0 : 1; // 2: lê linha; 4: mostra o que se digita
                }
            }
            finally { FreeConsole(); }
        }
    }

    static void Mata()
    {
        try
        {
            var p = Process.Start(new ProcessStartInfo("taskkill", "/pid " + filho.pid + " /T /F") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true });
            p.WaitForExit(5000);
        }
        catch { }
    }

    public static void Laco()
    {
        sai = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        var le = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        // O 5.1 põe os módulos dele nesta variável, e o programa a herdaria: volta a ser a de quem abriu o NewCodex.
        Environment.SetEnvironmentVariable("PSModulePath", Environment.GetEnvironmentVariable("NEWCODEX_PSMODULEPATH"));
        Environment.SetEnvironmentVariable("NEWCODEX_PSMODULEPATH", null);
        Environment.SetEnvironmentVariable("NEWCODEX_PTY", null);
        try { Abre(le); } catch (Exception e) { Diz("x " + Em64(e.Message)); Environment.Exit(1); }
    }

    static void Abre(StreamReader le)
    {
        var pedido = le.ReadLine().Split(' ');
        string pasta = Encoding.UTF8.GetString(De64(pedido[3])), comando = Encoding.UTF8.GetString(De64(pedido[4]));
        SafeFileHandle entraLe, entraEscreve, saiLe, saiEscreve;
        Exige(CreatePipe(out entraLe, out entraEscreve, IntPtr.Zero, 0), "CreatePipe");
        Exige(CreatePipe(out saiLe, out saiEscreve, IntPtr.Zero, 0), "CreatePipe");
        IntPtr console;
        int r = CreatePseudoConsole(new COORD { X = short.Parse(pedido[1]), Y = short.Parse(pedido[2]) }, entraLe, saiEscreve, 0, out console);
        if (r != 0) throw new Exception("CreatePseudoConsole failed: " + r);
        entraLe.Dispose(); saiEscreve.Dispose(); // o console tem as cópias dele

        var tamanho = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref tamanho); // só diz o tamanho
        var inicio = new STARTUPINFOEX { lista = Marshal.AllocHGlobal(tamanho) };
        inicio.s.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
        inicio.s.flags = 0x100; // STARTF_USESTDHANDLES, com os três vazios: senão o programa herdaria os nossos pipes, e não o console
        Exige(InitializeProcThreadAttributeList(inicio.lista, 1, 0, ref tamanho), "InitializeProcThreadAttributeList");
        Exige(UpdateProcThreadAttribute(inicio.lista, 0, (IntPtr)0x20016, console, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero), "UpdateProcThreadAttribute");
        FreeConsole(); // o escondido, com que o PowerShell nasceu
        Exige(CreateProcessW(null, new StringBuilder(comando), IntPtr.Zero, IntPtr.Zero, false, 0x80000, IntPtr.Zero, pasta, ref inicio, out filho), "CreateProcess"); // 0x80000: EXTENDED_STARTUPINFO_PRESENT
        Diz("i");

        var leitor = new Thread(() =>
        {
            var b = new byte[65536];
            using (var f = new FileStream(saiLe, FileAccess.Read, 1))
                try { for (int n; (n = f.Read(b, 0, b.Length)) > 0;) Diz("d " + Convert.ToBase64String(b, 0, n)); } catch (IOException) { }
        }) { IsBackground = true };
        leitor.Start();

        new Thread(() =>
        {
            while (WaitForSingleObject(filho.processo, 120) != 0)
            {
                int m = Modo();
                if (m != agora) { agora = m; Diz("e " + m); }
            }
            uint codigo;
            GetExitCodeProcess(filho.processo, out codigo);
            Thread.Sleep(100); // o console ainda desenha o que o programa escreveu por último
            var fecha = new Thread(() => ClosePseudoConsole(console)) { IsBackground = true }; // espera quem ainda está nele, e nos Windows antigos trava se ninguém ler a saída
            fecha.Start();
            fecha.Join(5000);
            leitor.Join(2000);
            Diz("f " + (int)codigo);
            Environment.Exit(0);
        }) { IsBackground = true }.Start();

        using (var entra = new FileStream(entraEscreve, FileAccess.Write, 1))
        {
            for (string l; (l = le.ReadLine()) != null;)
            {
                if (l[0] == 'm') { Mata(); continue; }
                if (l[0] == 's') { var s = l.Split(' '); ResizePseudoConsole(console, new COORD { X = short.Parse(s[1]), Y = short.Parse(s[2]) }); continue; }
                if (l[0] == 't' && Modo() == 1) { Diz("r"); continue; } // olhado agora: a senha pode ter acabado de ser pedida
                var dados = De64(l.Substring(2));
                try { entra.Write(dados, 0, dados.Length); entra.Flush(); } catch (IOException) { }
            }
            Mata(); // o NewCodex fechou; o console acaba junto com este processo
        }
        Environment.Exit(0);
    }
}
