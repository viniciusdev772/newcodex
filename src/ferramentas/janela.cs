// Ajudante do /window no Windows: fotografa UMA janela e age nela. Recebe um pedido JSON por linha e responde com o mesmo "n".
// Quem decide o que pode é janela.mjs; aqui ficam as travas que dependem do instante: janela certa na frente, mouse da pessoa, Esc.
// Compilado pelo Windows PowerShell 5.1 (C# 5): sem recursos novos da linguagem.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

public static class Janela
{
    [StructLayout(LayoutKind.Sequential)] struct PONTO { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct RET { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)] struct CURSOR { public int tamanho, flags; public IntPtr h; public PONTO p; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSE { public int dx, dy, dado; public uint flags, tempo; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct TECLA { public ushort vk, scan; public uint flags, tempo; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct UNIAO { [FieldOffset(0)] public MOUSE m; [FieldOffset(0)] public TECLA k; }
    [StructLayout(LayoutKind.Sequential)] struct ENTRADA { public uint tipo; public UNIAO u; }
    delegate bool Enumera(IntPtr h, IntPtr p);

    [DllImport("user32.dll")] static extern bool EnumWindows(Enumera f, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int como);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint qual);
    [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint qual);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PONTO p);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RET r);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool liga);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out PONTO p);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSOR c);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint vk, uint tipo);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, ENTRADA[] e, int tamanho);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RET r, int n);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);

    const int LADO = 1600; // maior que isso o texto não fica mais legível para o modelo, só mais caro
    const int FOLGA = 12; // pixels que o mouse pode tremer sem contar como você assumindo

    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    static readonly object saida = new object(), trava = new object();
    static StreamWriter escreve;
    static IntPtr alvo, terminal;
    static string exe = "", titulo = "";
    static int fotoW, fotoH, janelaW, janelaH; // da última foto: é dela que vêm as coordenadas do modelo
    static volatile bool armado, parou, nossoEsc;
    static PONTO ultimo;

    static void Diz(Dictionary<string, object> d) { lock (saida) { escreve.Write(json.Serialize(d) + "\n"); escreve.Flush(); } }
    static Dictionary<string, object> D(params object[] v) { var d = new Dictionary<string, object>(); for (int i = 0; i < v.Length; i += 2) d[(string)v[i]] = v[i + 1]; return d; }
    static int N(Dictionary<string, object> p, string k) { object v; return p.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : 0; }

    public static void Laco()
    {
        escreve = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        var le = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        var fila = new BlockingCollection<Dictionary<string, object>>();
        var faz = new Thread(() =>
        {
            SetThreadDpiAwarenessContext(new IntPtr(-4)); // sem isto, as coordenadas saem erradas em tela com escala
            foreach (var p in fila.GetConsumingEnumerable())
            {
                Dictionary<string, object> r;
                try { r = Faz(p); } catch (Exception e) { r = D("erro", e.Message); }
                r["n"] = p["n"];
                Diz(r);
            }
        });
        faz.Start();
        new Thread(Vigia) { IsBackground = true }.Start();
        new Thread(Filma) { IsBackground = true }.Start();
        for (string l; (l = le.ReadLine()) != null;)
        {
            var p = json.Deserialize<Dictionary<string, object>>(l);
            // Estes passam na frente da fila, e não têm resposta.
            if ((string)p["op"] == "para") { armado = false; parou = true; Solta(); }
            else if ((string)p["op"] == "barra") Barra.Mostra(p);
            else fila.Add(p);
        }
        armado = false; parou = true; Solta(); // o NewCodex fechou
        fila.CompleteAdding();
        faz.Join(3000);
        Environment.Exit(0);
    }

    static Dictionary<string, object> Faz(Dictionary<string, object> p)
    {
        switch ((string)p["op"])
        {
            case "lista": terminal = GetForegroundWindow(); return D("janelas", Lista());
            case "abre": return Abre(new IntPtr(Convert.ToInt64(p["h"])));
            case "foto": return Foto(N(p, "lado"), N(p, "calma"), N(p, "filme") != 0);
            case "arma": Acha(); if (!Foca(GetLastActivePopup(alvo))) throw new Exception("could not bring the window to the front"); lock (trava) { GetCursorPos(out ultimo); parou = false; armado = true; } return D();
            case "calmo": return Calmo(N(p, "ms"));
            case "segura": return Segura((System.Collections.ArrayList)p["vks"]);
            case "olha": ExigeFrente(); if (parou) return Parou(); return Olha(N(p, "dx"), N(p, "dy"));
            case "marca": { var q = NaTela(N(p, "x"), N(p, "y")); Marca.Mostra(q.x, q.y, (string)p["texto"]); return D(); }
            case "volta": armado = false; Solta(); if (DaJanela(GetForegroundWindow()) && IsWindow(terminal)) Foca(terminal); return D();
            case "elemento": return NoPonto(NaTela(N(p, "x"), N(p, "y")));
            case "foco": return Elemento(() => AutomationElement.FocusedElement);
            case "clica": return Clica(N(p, "x"), N(p, "y"), (string)p["botao"], N(p, "vezes"));
            case "arrasta": return Arrasta(N(p, "x"), N(p, "y"), N(p, "x2"), N(p, "y2"));
            case "rola": return Rola(N(p, "x"), N(p, "y"), N(p, "passos"));
            case "teclas": return Teclas((System.Collections.ArrayList)p["vks"], N(p, "ms"));
            case "texto": return Texto((string)p["texto"]);
        }
        throw new Exception("unknown op");
    }

    // ---------- janelas ----------

    static string Titulo(IntPtr h) { var s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
    static bool Aparece(IntPtr h) { int oculta; return IsWindowVisible(h) && !(DwmGetWindowAttribute(h, 14, out oculta, 4) == 0 && oculta != 0); }
    static RET Moldura(IntPtr h) { RET r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r); return r; }
    static uint Pid(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
    static string Exe(IntPtr h) { try { using (var p = Process.GetProcessById((int)Pid(h))) return p.ProcessName; } catch { return ""; } }

    static List<object> Lista()
    {
        var todas = new List<object>();
        EnumWindows((h, _) =>
        {
            var r = Moldura(h);
            bool ferramenta = (GetWindowLong(h, -20) & 0x80) != 0;
            var classe = new StringBuilder(100); GetClassName(h, classe, 100);
            bool console = classe.ToString() == "ConsoleWindowClass" || classe.ToString().StartsWith("CASCADIA"); // digitar num terminal é rodar comando
            if (h != terminal && !console && Aparece(h) && !ferramenta && GetWindowTextLength(h) > 0 && (IsIconic(h) || (r.r - r.l > 100 && r.b - r.t > 60)))
                todas.Add(D("h", h.ToInt64(), "titulo", Titulo(h), "exe", Exe(h)));
            return true;
        }, IntPtr.Zero);
        return todas;
    }

    static Dictionary<string, object> Abre(IntPtr h)
    {
        if (!IsWindow(h)) throw new Exception("the window was closed");
        alvo = h; exe = Exe(h); titulo = Titulo(h); fotoW = 0;
        Elemento(() => AutomationElement.FocusedElement); // o navegador só liga a acessibilidade depois da primeira pergunta
        return D();
    }

    /** O jogo que o agente recompilou volta em outra janela: serve a do mesmo programa com o mesmo título, e nenhuma outra. */
    static void Acha()
    {
        if (IsWindow(alvo) && IsWindowVisible(alvo)) return; // escondida na bandeja conta como fechada
        IntPtr nova = IntPtr.Zero;
        EnumWindows((h, _) => { if (h != terminal && Aparece(h) && Titulo(h) == titulo && Exe(h) == exe) { nova = h; return false; } return true; }, IntPtr.Zero);
        if (nova == IntPtr.Zero) throw new Exception("the window is closed. If you can start that program again, its window is found by the same title; otherwise ask the user to run /window");
        alvo = nova; fotoW = 0;
    }

    /** A janela escolhida, um diálogo dela ou um menu aberto por ela. */
    static bool DaJanela(IntPtr h)
    {
        if (h == IntPtr.Zero || alvo == IntPtr.Zero) return false;
        IntPtr raiz = GetAncestor(h, 2);
        return raiz == alvo || GetAncestor(h, 3) == alvo || (Pid(raiz) == Pid(alvo) && GetWindowTextLength(raiz) == 0 && exe != "explorer");
    }

    static bool Foca(IntPtr h)
    {
        if (IsIconic(h)) ShowWindow(h, 9);
        for (int i = 0; i < 4; i++)
        {
            IntPtr frente = GetForegroundWindow();
            if (frente == h) return true;
            uint pid, dela = GetWindowThreadProcessId(frente, out pid), minha = GetCurrentThreadId();
            if (i == 2) Manda(TeclaDe(0x12, false), TeclaDe(0x12, true)); // o Windows só libera a troca depois de um Alt
            AttachThreadInput(minha, dela, true);
            BringWindowToTop(h); SetForegroundWindow(h);
            AttachThreadInput(minha, dela, false);
            Thread.Sleep(80);
        }
        return GetForegroundWindow() == h;
    }

    // ---------- foto ----------

    static bool Vazia(Bitmap b)
    {
        int cor = b.GetPixel(b.Width / 2, b.Height / 2).ToArgb();
        for (int i = 1; i < 24; i++) for (int j = 1; j < 24; j++) if (b.GetPixel(b.Width * i / 24, b.Height * j / 24).ToArgb() != cor) return false;
        return true;
    }

    static Bitmap Desenha(RET m)
    {
        // Atrás de outras: o Windows desenha só ela, sem tirar você do que está fazendo.
        RET r; GetWindowRect(alvo, out r);
        using (var inteira = new Bitmap(Math.Max(1, r.r - r.l), Math.Max(1, r.b - r.t), PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(inteira)) { IntPtr dc = g.GetHdc(); PrintWindow(alvo, dc, 2); g.ReleaseHdc(dc); }
            var parte = Rectangle.Intersect(new Rectangle(m.l - r.l, m.t - r.t, m.r - m.l, m.b - m.t), new Rectangle(0, 0, inteira.Width, inteira.Height));
            return inteira.Clone(parte, inteira.PixelFormat);
        }
    }

    static Bitmap Copia(RET m)
    {
        // Na frente: copia da tela, que mostra também os menus e diálogos dela. O que for de outro programa sai coberto de preto.
        var b = new Bitmap(m.r - m.l, m.b - m.t, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(b))
        {
            var cobre = new List<Rectangle>();
            for (IntPtr h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero && h != alvo; h = GetWindow(h, 2))
            {
                if (!Aparece(h) || IsIconic(h) || DaJanela(h) || Nossa(h) ||(GetWindowLong(h, -20) & 0x20) != 0) continue;
                var o = Moldura(h);
                cobre.Add(Rectangle.FromLTRB(o.l - m.l, o.t - m.t, o.r - m.l, o.b - m.t));
            }
            g.CopyFromScreen(m.l, m.t, 0, 0, b.Size);
            foreach (var o in cobre) g.FillRectangle(Brushes.Black, o);
        }
        return b;
    }

    static byte[] Jpeg(Bitmap b, long qualidade)
    {
        using (var sai = new MemoryStream())
        using (var q = new EncoderParameters(1))
        {
            q.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, qualidade);
            b.Save(sai, Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg"), q);
            return sai.ToArray();
        }
    }

    static Bitmap Menor(Bitmap b, int w, int h)
    {
        var m = new Bitmap(Math.Max(1, w), Math.Max(1, h), PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(m)) { g.InterpolationMode = InterpolationMode.HighQualityBilinear; g.DrawImage(b, 0, 0, m.Width, m.Height); }
        return m;
    }

    /** Quanto dois quadros diferem, de 0 a 255, numa grade de pontos. */
    static int Muda(Bitmap a, Bitmap b)
    {
        if (a.Size != b.Size) return 255;
        int maior = 0;
        for (int i = 0; i < 40; i++) for (int j = 0; j < 24; j++)
        {
            int x = (a.Width - 1) * i / 39, y = (a.Height - 1) * j / 23; Color c = a.GetPixel(x, y), d = b.GetPixel(x, y);
            maior = Math.Max(maior, Math.Abs(c.R - d.R) + Math.Abs(c.G - d.G) + Math.Abs(c.B - d.B));
        }
        return Math.Min(255, maior);
    }

    // ---------- filme: o que aconteceu entre uma foto e outra ----------

    const int QUADRO = 250; // ms entre quadros
    static readonly List<KeyValuePair<DateTime, Bitmap>> filme = new List<KeyValuePair<DateTime, Bitmap>>();

    static void Filma()
    {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        for (; ; Thread.Sleep(QUADRO))
        {
            if (!armado || !DaJanela(GetForegroundWindow())) continue;
            try
            {
                var m = Moldura(alvo);
                using (var b = Copia(m))
                {
                    var pequeno = Menor(b, 400, 400 * b.Height / b.Width);
                    lock (filme) { filme.Add(new KeyValuePair<DateTime, Bitmap>(DateTime.Now, pequeno)); if (filme.Count > 80) for (int i = 77; i > 0; i -= 2) { filme[i].Value.Dispose(); filme.RemoveAt(i); } } // cheio: fica um sim, um não, e ele continua cobrindo tudo
                }
            }
            catch { } // a janela fechou no meio: a foto conta isso
        }
    }

    /** Até 9 quadros numa imagem só, espalhados no tempo e com a idade de cada um. Nada se mexeu: nada a contar. */
    static byte[] Tira()
    {
        List<KeyValuePair<DateTime, Bitmap>> q;
        lock (filme) { q = new List<KeyValuePair<DateTime, Bitmap>>(filme); filme.Clear(); }
        try
        {
            bool mexeu = false;
            for (int i = 1; i < q.Count && !mexeu; i++) mexeu = Muda(q[0].Value, q[i].Value) > 60;
            if (!mexeu) return null;
            double dura = (q[q.Count - 1].Key - q[0].Key).TotalSeconds;
            int n = Math.Min(9, q.Count), w = q[0].Value.Width, h = q[0].Value.Height, colunas = Math.Min(3, n);
            using (var folha = new Bitmap(colunas * w, (n + colunas - 1) / colunas * h, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(folha))
                using (var f = new Font("Segoe UI", 16, FontStyle.Bold, GraphicsUnit.Pixel))
                    for (int i = 0; i < n; i++)
                    {
                        var k = q.FindLast(o => (o.Key - q[0].Key).TotalSeconds <= dura * i / (n - 1) + 0.001);
                        int x = i % colunas * w, y = i / colunas * h;
                        g.DrawImage(k.Value, x, y, w, h);
                        string t = "-" + (DateTime.Now - k.Key).TotalSeconds.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + "s";
                        g.FillRectangle(Brushes.Black, x, y, 58, 22); g.DrawString(t, f, Brushes.Yellow, x + 3, y);
                        g.DrawRectangle(Pens.Black, x, y, w - 1, h - 1);
                    }
                return Jpeg(folha, 70L);
            }
        }
        finally { foreach (var k in q) k.Value.Dispose(); }
    }

    static Dictionary<string, object> Foto(int lado, int calma, bool comFilme)
    {
        Acha();
        // Espera a tela assentar, e só o tanto que precisa: programa parado responde já, jogo que não para vai até o limite.
        if (calma > 0 && DaJanela(GetForegroundWindow()))
        {
            Bitmap antes = null;
            for (var r = Stopwatch.StartNew(); r.ElapsedMilliseconds < calma; Thread.Sleep(30))
            {
                var agora = Copia(Moldura(alvo)); bool igual = antes != null && r.ElapsedMilliseconds > 90 && Muda(antes, agora) < 12;
                if (antes != null) antes.Dispose();
                antes = agora;
                if (igual) break;
            }
            if (antes != null) antes.Dispose();
        }
        if (IsIconic(alvo)) { ShowWindow(alvo, 4); Thread.Sleep(300); }
        var m = Moldura(alvo);
        if (m.r - m.l < 1 || m.b - m.t < 1) throw new Exception("the window has no visible area");
        Bitmap b = null;
        try
        {
            if (!DaJanela(GetForegroundWindow())) { b = Desenha(m); if (Vazia(b)) { b.Dispose(); b = null; if (!Foca(GetLastActivePopup(alvo))) throw new Exception("could not bring the window to the front"); Thread.Sleep(200); m = Moldura(alvo); } }
            if (b == null) b = Copia(m);
            double e = Math.Min(1.0, (double)(lado > 0 ? lado : LADO) / Math.Max(b.Width, b.Height));
            using (var menor = Menor(b, (int)(b.Width * e), (int)(b.Height * e)))
            {
                fotoW = menor.Width; fotoH = menor.Height; janelaW = m.r - m.l; janelaH = m.b - m.t;
                var r = D("jpeg", Convert.ToBase64String(Jpeg(menor, 82L)), "w", fotoW, "h", fotoH, "titulo", Titulo(alvo));
                byte[] tira = comFilme ? Tira() : null;
                if (tira != null) r["filme"] = Convert.ToBase64String(tira);
                return r;
            }
        }
        finally { if (b != null) b.Dispose(); }
    }

    // ---------- ações ----------

    static PONTO NaTela(int x, int y)
    {
        var m = Moldura(alvo);
        if (fotoW == 0 || m.r - m.l != janelaW || m.b - m.t != janelaH) throw new Exception("the window changed size since the last screenshot; take a new one first");
        return new PONTO { x = m.l + (int)((x + 0.5) * janelaW / fotoW), y = m.t + (int)((y + 0.5) * janelaH / fotoH) };
    }

    /** Nome e tipo do que está ali, para saber que é um botão "Enviar" ou um campo de senha. Jogo e canvas não dizem nada. */
    static Dictionary<string, object> Elemento(Func<AutomationElement> acha)
    {
        var t = Task.Run(() =>
        {
            var nomes = new List<string>(); string tipo = ""; bool senha = false;
            var el = acha();
            for (int i = 0; el != null && i < 3; i++, el = TreeWalker.ControlViewWalker.GetParent(el))
            {
                var c = el.Current;
                string dele = c.ControlType.ProgrammaticName.Replace("ControlType.", "");
                if (i == 0) { tipo = dele; senha = c.IsPassword; }
                else if (dele != "Button" && dele != "Hyperlink" && dele != "MenuItem" && dele != "SplitButton") continue;
                if (!string.IsNullOrEmpty(c.Name)) nomes.Add(c.Name.Length > 200 ? c.Name.Substring(0, 200) : c.Name);
            }
            return D("nomes", nomes, "tipo", tipo, "senha", senha);
        });
        // Programa ocupado não responde: em vez de travar junto, diz que não sabe, e aí quem decide é a pessoa.
        try { if (t.Wait(1500)) return t.Result; } catch { }
        return D("mudo", true);
    }

    /** O navegador responde primeiro o que havia no ponto consultado antes, e só depois o certo: pergunta até repetir, e na dúvida diz que não sabe. */
    static Dictionary<string, object> NoPonto(PONTO q)
    {
        string antes = null;
        for (int i = 0; i < 8; i++)
        {
            var r = Elemento(() => AutomationElement.FromPoint(new System.Windows.Point(q.x, q.y)));
            string agora = json.Serialize(r);
            if (r.ContainsKey("mudo") || (i > 1 && agora == antes)) return r; // a primeira nunca conta: pode ser a velha, repetida
            antes = agora;
            Thread.Sleep(60);
        }
        return D("mudo", true);
    }

    static void Manda(params ENTRADA[] e) { if (SendInput((uint)e.Length, e, Marshal.SizeOf(typeof(ENTRADA))) != e.Length) throw new Exception("Windows refused the input"); }
    static ENTRADA MouseDe(uint flags, int dado) { var e = new ENTRADA { tipo = 0 }; e.u.m = new MOUSE { flags = flags, dado = dado }; return e; }
    static ENTRADA TeclaDe(int vk, bool solta)
    {
        bool longe = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E;
        var e = new ENTRADA { tipo = 1 };
        // Com o código da tecla, que é o que os jogos leem.
        e.u.k = new TECLA { vk = (ushort)vk, scan = (ushort)MapVirtualKey((uint)vk, 0), flags = (longe ? 1u : 0u) | (solta ? 2u : 0u) };
        return e;
    }

    static Dictionary<string, object> Parou() { return D("parou", true); }
    static bool Espera(int ms) { for (var r = Stopwatch.StartNew(); r.ElapsedMilliseconds < ms && !parou;) Thread.Sleep(Math.Max(1, Math.Min(10, ms - (int)r.ElapsedMilliseconds))); return !parou; }
    /** Outra janela veio para a frente: o que eu digitasse cairia nela. */
    static void ExigeFrente() { IntPtr h = GetForegroundWindow(); if (!DaJanela(h)) throw new Exception("another window came to the front (" + (Nossa(h) ? "the NewCodex bar" : Exe(h)) + "); nothing was sent to it"); }
    static void Move(PONTO p) { lock (trava) { if (parou) return; SetCursorPos(p.x, p.y); GetCursorPos(out ultimo); } Manda(MouseDe(0x0001, 0)); }
    static PONTO Livre(int x, int y)
    {
        ExigeFrente();
        var p = NaTela(x, y);
        IntPtr h = WindowFromPoint(p);
        if (Nossa(h)) { Barra.Some(); h = WindowFromPoint(p); } // a nossa barra sai da frente sozinha
        if (!DaJanela(h)) throw new Exception("that point is covered by another program (" + Exe(h) + ")");
        return p;
    }

    static Dictionary<string, object> Clica(int x, int y, string botao, int vezes)
    {
        var p = Livre(x, y);
        bool direito = (botao == "right") != (GetSystemMetrics(23) != 0); // 23: botões trocados, para canhotos
        Move(p);
        if (!Espera(30)) return Parou();
        for (int i = 0; i < Math.Max(1, vezes); i++)
        {
            Manda(MouseDe(direito ? 0x0008u : 0x0002u, 0));
            Espera(40); // jogo que olha o botão uma vez por quadro perderia um clique instantâneo
            Manda(MouseDe(direito ? 0x0010u : 0x0004u, 0));
            if (!Espera(40)) return Parou();
        }
        return D();
    }

    static Dictionary<string, object> Arrasta(int x, int y, int x2, int y2)
    {
        PONTO a = Livre(x, y), b = NaTela(x2, y2);
        bool trocado = GetSystemMetrics(23) != 0;
        Move(a);
        if (!Espera(40)) return Parou();
        Manda(MouseDe(trocado ? 0x0008u : 0x0002u, 0));
        try { for (int i = 1; i <= 25 && Espera(12); i++) Move(new PONTO { x = a.x + (b.x - a.x) * i / 25, y = a.y + (b.y - a.y) * i / 25 }); Espera(40); }
        finally { Manda(MouseDe(trocado ? 0x0010u : 0x0004u, 0)); }
        return parou ? Parou() : D();
    }

    static Dictionary<string, object> Rola(int x, int y, int passos)
    {
        Move(Livre(x, y));
        for (int i = 0; i < Math.Abs(passos); i++) { if (!Espera(20)) return Parou(); Manda(MouseDe(0x0800, passos > 0 ? -120 : 120)); }
        return D();
    }

    static Dictionary<string, object> Teclas(System.Collections.ArrayList vks, int ms)
    {
        ExigeFrente();
        if (parou) return Parou();
        var apertadas = new Stack<int>();
        try
        {
            foreach (object v in vks) { int vk = Convert.ToInt32(v); if (vk == 0x1B) nossoEsc = true; apertadas.Push(vk); Manda(TeclaDe(vk, false)); }
            for (var r = Stopwatch.StartNew(); r.ElapsedMilliseconds < Math.Max(40, ms) && Espera(10);) if (!DaJanela(GetForegroundWindow())) break;
        }
        finally { while (apertadas.Count > 0) Manda(TeclaDe(apertadas.Pop(), true)); if (nossoEsc) { Thread.Sleep(80); nossoEsc = false; } }
        return parou ? Parou() : D();
    }

    static Dictionary<string, object> Texto(string t)
    {
        foreach (char c in t)
        {
            if (!Espera(4)) return Parou();
            ExigeFrente();
            var e = new ENTRADA { tipo = 1 }; e.u.k = new TECLA { scan = c, flags = 4 };
            var s = e; s.u.k.flags = 4 | 2;
            Manda(e, s);
        }
        return D();
    }

    /** Câmera em primeira pessoa: o jogo prende o cursor e só lê o quanto ele andou. Em passos, porque um salto só vira um tranco. */
    static Dictionary<string, object> Olha(int dx, int dy)
    {
        int n = Math.Max(1, Math.Max(Math.Abs(dx), Math.Abs(dy)) / 20), x = 0, y = 0;
        for (int i = 1; i <= n; i++)
        {
            var e = MouseDe(0x0001, 0); e.u.m.dx = dx * i / n - x; e.u.m.dy = dy * i / n - y; x += e.u.m.dx; y += e.u.m.dy;
            lock (trava) { if (parou) return Parou(); Manda(e); Thread.Sleep(2); GetCursorPos(out ultimo); }
            if (!Espera(6)) return Parou();
        }
        return D();
    }

    // Teclas que seguem apertadas enquanto o modelo pensa. Nunca sem alguém de olho: ver Vigia.
    const int ESQUECIDA = 5000; // ms sem novo pedido até soltar sozinha
    static readonly List<int> seguradas = new List<int>();
    static DateTime segurouEm;

    static void Solta() { lock (seguradas) { foreach (int vk in seguradas) try { Manda(TeclaDe(vk, true)); } catch { } seguradas.Clear(); } }
    static Dictionary<string, object> Segura(System.Collections.ArrayList vks)
    {
        var quer = new List<int>(); foreach (object v in vks) quer.Add(Convert.ToInt32(v));
        if (quer.Count > 0) ExigeFrente();
        lock (seguradas)
        {
            if (parou) return Parou();
            foreach (int vk in seguradas.ToArray()) if (!quer.Contains(vk)) { Manda(TeclaDe(vk, true)); seguradas.Remove(vk); }
            foreach (int vk in quer) if (!seguradas.Contains(vk)) { Manda(TeclaDe(vk, false)); seguradas.Add(vk); }
            segurouEm = DateTime.Now;
        }
        return D();
    }

    // ---------- você no comando ----------

    [StructLayout(LayoutKind.Sequential)] struct ULTIMA { public int tamanho; public uint quando; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref ULTIMA u);

    /** Espera você largar o mouse e o teclado, e sair da barra. */
    static Dictionary<string, object> Calmo(int ms)
    {
        for (parou = false; !parou; Thread.Sleep(50))
        {
            var u = new ULTIMA { tamanho = Marshal.SizeOf(typeof(ULTIMA)) }; GetLastInputInfo(ref u);
            if (unchecked((uint)Environment.TickCount - u.quando) >= ms && !Barra.Escrevendo) return D();
        }
        return Parou();
    }

    static readonly HashSet<IntPtr> nossas = new HashSet<IntPtr>();
    static bool Nossa(IntPtr h) { lock (nossas) return nossas.Contains(h) || nossas.Contains(GetAncestor(h, 2)); }

    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
    /** Janela nossa por cima da tela: não entra nas fotos e o modelo não consegue clicar nela. */
    static void Registra(Form f) { lock (nossas) nossas.Add(f.Handle); SetWindowDisplayAffinity(f.Handle, 0x11); }

    static readonly object abrindo = new object();
    static Control linha; // a thread das nossas janelas
    static void NaLinha(Action a)
    {
        lock (abrindo) if (linha == null)
        {
            var pronta = new ManualResetEvent(false);
            var t = new Thread(() => { SetThreadDpiAwarenessContext(new IntPtr(-4)); Application.EnableVisualStyles(); linha = new Control(); IntPtr h = linha.Handle; pronta.Set(); Application.Run(); }) { IsBackground = true };
            t.SetApartmentState(ApartmentState.STA); t.Start(); pronta.WaitOne();
        }
        linha.BeginInvoke(a);
    }

    /** A barra: o que o agente está fazendo, onde você escreve ou dita, e os botões. */
    class Barra : Form
    {
        static Barra b;
        public static volatile bool Escrevendo;
        readonly Label diz = new Label(); readonly TextBox campo = new TextBox();
        readonly Button fala = new Button(), sim = new Button(), nao = new Button(), para = new Button();
        readonly System.Windows.Forms.Timer relogio = new System.Windows.Forms.Timer { Interval = 200 };
        bool ditando; string ouvido = ""; DateTime mudou, some;

        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x8; return c; } }

        Barra()
        {
            float e; using (var g = CreateGraphics()) e = g.DpiX / 96f;
            Func<int, int> k = v => (int)(v * e);
            // Sem TopMost = true: ele tomaria o foco da janela ao aparecer. O estilo 0x8, acima, já a deixa por cima.
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(28, 28, 34); ForeColor = Color.White; Font = new Font("Segoe UI", 10f * e * 96f / 72f, GraphicsUnit.Pixel); Text = "NewCodex";
            ClientSize = new Size(k(640), k(72));
            diz.SetBounds(k(12), k(8), k(616), k(22)); diz.AutoEllipsis = true; diz.UseMnemonic = false;
            campo.SetBounds(k(12), k(38), k(380), k(24)); campo.BackColor = Color.FromArgb(48, 48, 58); campo.ForeColor = Color.White; campo.BorderStyle = BorderStyle.FixedSingle;
            string[] r = (Environment.GetEnvironmentVariable("NEWCODEX_BARRA") ?? "Ditar|Parar|Permitir|Não").Split('|'); // no idioma da tela
            Bota(fala, r[0], k(400), k(36), k(70), k(28)); Bota(para, r[1], k(558), k(36), k(70), k(28));
            Bota(sim, r[2], k(400), k(36), k(90), k(28)); Bota(nao, r[3], k(494), k(36), k(60), k(28));
            sim.BackColor = Color.FromArgb(40, 120, 70);
            Controls.Add(diz); Controls.Add(campo); Controls.AddRange(new Control[] { fala, sim, nao, para });
            fala.Click += (s, a) => { ditando = true; ouvido = campo.Text; Activate(); campo.Focus(); Manda(TeclaDe(0x5B, false), TeclaDe(0x48, false), TeclaDe(0x48, true), TeclaDe(0x5B, true)); }; // Win+H, o ditado do Windows
            para.Click += (s, a) => Diz(D("evento", "esc"));
            sim.Click += (s, a) => Responde("sim"); nao.Click += (s, a) => Responde("");
            campo.KeyDown += (s, a) => { if (a.KeyCode == Keys.Enter) { a.SuppressKeyPress = true; Envia(); } else if (a.KeyCode == Keys.Escape) { a.SuppressKeyPress = true; Diz(D("evento", "esc")); } };
            campo.Enter += (s, a) => Escrevendo = true; Activated += (s, a) => Escrevendo = campo.Focused;
            Deactivate += (s, a) => { Escrevendo = ditando; };
            relogio.Tick += (s, a) =>
            {
                if (some != DateTime.MinValue && DateTime.Now > some) { some = DateTime.MinValue; Show(); }
                if (!ditando) return;
                if (campo.Text != ouvido) { ouvido = campo.Text; mudou = DateTime.Now; }
                else if (ouvido.Trim() != "" && (DateTime.Now - mudou).TotalMilliseconds > 1800) Envia(); // você parou de falar
            };
            relogio.Start();
        }

        void Bota(Button x, string t, int l, int c, int w, int h) { x.Text = t; x.SetBounds(l, c, w, h); x.FlatStyle = FlatStyle.Flat; x.FlatAppearance.BorderSize = 0; x.BackColor = Color.FromArgb(62, 62, 74); x.TabStop = false; }
        void Larga() { Escrevendo = false; ditando = false; if (IsWindow(alvo)) Foca(GetLastActivePopup(alvo)); }
        void Envia() { string t = campo.Text.Trim(); campo.Clear(); ouvido = ""; mudou = DateTime.Now; Larga(); if (t != "") Diz(D("evento", "recado", "texto", t)); }
        void Responde(string r) { Pergunta(false); Larga(); Diz(D("evento", "resposta", "texto", r)); }
        void Pergunta(bool sim_) { sim.Visible = nao.Visible = sim_; fala.Visible = !sim_; diz.ForeColor = sim_ ? Color.Gold : Color.White; }

        /** { texto, pergunta }: o que dizer, e se é uma pergunta de sim ou não. Sem texto, some. */
        public static void Mostra(Dictionary<string, object> p)
        {
            NaLinha(() =>
            {
                object t, q; p.TryGetValue("texto", out t); p.TryGetValue("pergunta", out q);
                if (t == null) { if (b != null) b.Hide(); return; }
                if (b == null) { b = new Barra(); Registra(b); }
                b.diz.Text = ((string)t).Replace("\n", " "); b.Pergunta(q is bool && (bool)q);
                if (b.Visible || b.some != DateTime.MinValue && !(q is bool && (bool)q)) return;
                b.some = DateTime.MinValue;
                var tela = Screen.FromHandle(alvo).WorkingArea;
                b.Location = new Point(tela.Left + (tela.Width - b.Width) / 2, tela.Top + 6);
                b.Show();
            });
        }

        /** O modelo quer clicar no que está debaixo dela. */
        public static void Some()
        {
            var foi = new ManualResetEvent(false);
            NaLinha(() => { if (b != null) { b.Hide(); b.some = DateTime.Now.AddMilliseconds(1500); } foi.Set(); });
            foi.WaitOne(1000);
        }
    }

    /** Um círculo e uma frase por cima da tela, para mostrar a você onde clicar. Não recebe clique nem entra na foto. */
    class Marca : Form
    {
        static Marca m; string texto = ""; readonly System.Windows.Forms.Timer relogio = new System.Windows.Forms.Timer();
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80 | 0x8 | 0x20 | 0x80000 | 0x8000000; return c; } }
        Marca()
        {
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
            BackColor = Color.Magenta; TransparencyKey = Color.Magenta; ClientSize = new Size(560, 150);
            relogio.Tick += (s, a) => { relogio.Stop(); Hide(); };
        }
        protected override void OnPaint(PaintEventArgs a)
        {
            using (var c = new Pen(Color.OrangeRed, 5)) a.Graphics.DrawEllipse(c, 40, 40, 70, 70);
            if (texto == "") return;
            using (var f = new Font("Segoe UI", 20, FontStyle.Bold, GraphicsUnit.Pixel))
            {
                var r = new RectangleF(125, 30, 425, 90); var t = a.Graphics.MeasureString(texto, f, r.Size);
                a.Graphics.FillRectangle(Brushes.Black, r.X - 6, r.Y - 4, t.Width + 12, t.Height + 8);
                a.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.SingleBitPerPixelGridFit; // suavizada, a letra pegaria a cor transparente
                a.Graphics.DrawString(texto, f, Brushes.White, r);
            }
        }
        public static void Mostra(int x, int y, string t)
        {
            NaLinha(() =>
            {
                if (m == null) { m = new Marca(); Registra(m); }
                m.texto = t ?? ""; m.Location = new Point(x - 75, y - 75); m.Show(); m.Invalidate();
                m.relogio.Stop(); m.relogio.Interval = 8000; m.relogio.Start();
            });
        }
    }

    static void Vigia()
    {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        for (; ; Thread.Sleep(15))
        {
            // Tecla segurada só vale com a janela na frente, sem você no comando e com o modelo ainda mandando.
            if (seguradas.Count > 0 && (!armado || !DaJanela(GetForegroundWindow()) || (DateTime.Now - segurouEm).TotalMilliseconds > ESQUECIDA)) Solta();
            if (!armado) continue;
            string quem = null;
            if (!nossoEsc && (GetAsyncKeyState(0x1B) & 0x8000) != 0 && DaJanela(GetForegroundWindow())) quem = "esc";
            else lock (trava)
            {
                var c = new CURSOR { tamanho = Marshal.SizeOf(typeof(CURSOR)) };
                // Cursor escondido: é o jogo que o prende no centro, não você.
                if (GetCursorInfo(ref c) && c.flags == 1 && (Math.Abs(c.p.x - ultimo.x) > FOLGA || Math.Abs(c.p.y - ultimo.y) > FOLGA)) { quem = "mouse"; parou = true; }
            }
            if (quem == null) continue;
            armado = false; parou = true;
            Diz(D("evento", quem));
        }
    }
}
