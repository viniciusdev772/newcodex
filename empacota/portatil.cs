// Lançador do newcodex.exe portátil (C# 5, o csc.exe do .NET Framework que vem no Windows). Traz o node.exe e o pacote num zip
// embutido ("pacote"), extrai uma vez em %LOCALAPPDATA%\newcodex-portatil\<id> e passa o console para `node cli.mjs`.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;

static class Lancador
{
    delegate bool Trata(uint evento);
    [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(Trata trata, bool poe);
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr seguranca, string nome);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int classe, IntPtr dados, int tamanho);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr processo);

    // Ctrl+C e Ctrl+Break são do NewCodex. É um tratador, e não o "ignorar Ctrl+C", que o filho herdaria.
    // Janela fechada ou sessão encerrada (2 em diante): espera o Node arrumar a casa; quando ele sai, o Main termina.
    static readonly Trata Segura = evento => { if (evento >= 2) Thread.Sleep(Timeout.Infinite); return true; };

    static int Main()
    {
        try { return Roda(); }
        catch (Exception e) { Console.Error.WriteLine("newcodex: " + e.Message); return 1; }
    }

    static int Roda()
    {
        string id;
        using (var leitor = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("id"))) id = leitor.ReadToEnd().Trim();
        var local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var pasta = Path.Combine(Path.GetFullPath(local), "newcodex-portatil", id);
        if (!Directory.Exists(pasta)) Extrai(pasta);
        var node = Path.Combine(pasta, "node.exe");
        if (!File.Exists(node))
            throw new FileNotFoundException(Fala("Falta o node.exe (antivírus?). Apague esta pasta e abra de novo: ",
                "node.exe is missing (antivirus?). Delete this folder and open again: ", "Falta node.exe (¿antivirus?). Borra esta carpeta y abre de nuevo: ") + pasta);

        // Os argumentos vão como chegaram: a linha de comando menos o nome do programa, sem separar nem citar de novo.
        var linha = Environment.CommandLine;
        var i = 0;
        for (var aspas = false; i < linha.Length && (aspas || (linha[i] != ' ' && linha[i] != '\t')); i++)
            if (linha[i] == '"') aspas = !aspas;

        Environment.SetEnvironmentVariable("NEWCODEX_PORTATIL", "1");
        SetConsoleCtrlHandler(Segura, true);
        var inicio = new ProcessStartInfo(node, "\"" + Path.Combine(pasta, "cli.mjs") + "\"" + linha.Substring(i)) { UseShellExecute = false };
        var job = CreateJobObject(IntPtr.Zero, null);
        // Se o lançador morrer, o Node vai junto (KILL_ON_JOB_CLOSE); o que o Node abrir fica de fora (SILENT_BREAKAWAY_OK).
        var tamanho = IntPtr.Size == 8 ? 144 : 112; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION; LimitFlags fica no byte 16
        var limites = Marshal.AllocHGlobal(tamanho);
        for (var b = 0; b < tamanho; b++) Marshal.WriteByte(limites, b, 0);
        Marshal.WriteInt32(limites, 16, 0x2000 | 0x1000);
        SetInformationJobObject(job, 9, limites, tamanho);
        using (var filho = Process.Start(inicio))
        {
            AssignProcessToJobObject(job, filho.Handle);
            filho.WaitForExit();
            return filho.ExitCode;
        }
    }

    /// Extrai ao lado e renomeia no fim: a pasta com o nome certo está sempre inteira, mesmo com duas aberturas juntas ou queda no meio.
    static void Extrai(string pasta)
    {
        var raiz = Path.GetDirectoryName(pasta);
        Directory.CreateDirectory(raiz);
        // Restos de uma extração que caiu. Um dia de folga para não mexer na de outra abertura.
        foreach (var resto in Directory.GetDirectories(raiz, "*.tmp-*"))
            if (Directory.GetLastWriteTimeUtc(resto) < DateTime.UtcNow.AddDays(-1)) Apaga(resto);
        if (!Console.IsErrorRedirected) Console.Error.WriteLine(Fala("Preparando o NewCodex (só na primeira vez)…", "Preparing NewCodex (first run only)…", "Preparando NewCodex (solo la primera vez)…"));
        var tmp = pasta + ".tmp-" + Guid.NewGuid().ToString("N").Substring(0, 8);
        try
        {
            Directory.CreateDirectory(tmp);
            using (var zip = new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("pacote"), ZipArchiveMode.Read))
                foreach (var entrada in zip.Entries)
                {
                    var nome = entrada.FullName.Replace('\\', '/');
                    if (Array.IndexOf(nome.Split('/'), "..") >= 0 || nome.StartsWith("/") || nome.Contains(":"))
                        throw new InvalidDataException("zip: " + entrada.FullName);
                    var destino = Path.Combine(tmp, nome.Replace('/', '\\'));
                    Directory.CreateDirectory(Path.GetDirectoryName(destino));
                    if (!nome.EndsWith("/")) entrada.ExtractToFile(destino);
                }
            // O antivírus costuma segurar por um instante o que acabou de ser escrito.
            for (var vez = 0; ; vez++)
            {
                try { Directory.Move(tmp, pasta); return; }
                catch (Exception e)
                {
                    if (!(e is IOException || e is UnauthorizedAccessException)) throw;
                    if (Directory.Exists(pasta)) return; // outra abertura chegou antes
                    if (vez == 100) throw;
                    Thread.Sleep(100);
                }
            }
        }
        finally { if (Directory.Exists(tmp)) Apaga(tmp); }
    }

    static void Apaga(string pasta)
    {
        try { Directory.Delete(pasta, true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    static string Fala(string pt, string en, string es)
    {
        var lingua = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
        return lingua == "pt" ? pt : lingua == "es" ? es : en;
    }
}
