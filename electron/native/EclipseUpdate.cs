using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class EclipseUpdate
{
    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [STAThread]
    private static int Main(string[] args)
    {
        int launcherPid;
        Version target;
        if (args.Length != 8 || !Int32.TryParse(args[1], out launcherPid) || launcherPid <= 0 ||
            !Path.IsPathRooted(args[0]) || !Path.IsPathRooted(args[2]) || !Path.IsPathRooted(args[3]) ||
            !Version.TryParse(args[5].Split('+')[0], out target) || target.Build < 0) return 2;

        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var update = new UpdateInstall(args[0], launcherPid, args[2], args[3], args[4], target, args[7] == "elevate");
        using (var window = new UpdateWindow(update, args[6] == "de")) Application.Run(window);
        return 0;
    }
}

internal sealed class UpdateInstall
{
    private readonly string folder, installer, expectedHash;
    private readonly int launcherPid;
    private readonly Version target;
    private readonly bool elevate;
    public string Launcher { get; private set; }

    public UpdateInstall(string folder, int launcherPid, string launcher, string installer, string expectedHash, Version target, bool elevate)
    {
        this.folder = folder;
        this.launcherPid = launcherPid;
        Launcher = launcher;
        this.installer = installer;
        this.expectedHash = expectedHash;
        this.target = target;
        this.elevate = elevate;
    }

    private FileStream OpenInstaller()
    {
        // Keep the same verified file locked against changes until NSIS finishes.
        var file = new FileStream(installer, FileMode.Open, FileAccess.Read, FileShare.Read, 1024 * 1024, FileOptions.SequentialScan);
        try
        {
            using (var hash = SHA512.Create())
                if (Convert.ToBase64String(hash.ComputeHash(file)) != expectedHash) throw new InvalidDataException();
            return file;
        }
        catch { file.Dispose(); throw; }
    }

    public bool Run(Action installing)
    {
        var status = Path.Combine(folder, "status");
        var commit = Path.Combine(folder, "install");
        bool committed = false;
        try
        {
            using (var parent = Process.GetProcessById(launcherPid))
            using (OpenInstaller())
            {
                if (parent.HasExited) return false;
                File.WriteAllText(status, "ready");
                var wait = Stopwatch.StartNew();
                while (!File.Exists(commit))
                {
                    if (parent.HasExited || !Directory.Exists(folder) || wait.ElapsedMilliseconds >= 20000) return false;
                    Thread.Sleep(75);
                }
                committed = true;
                if (!parent.WaitForExit(45000)) throw new TimeoutException();

                installing();
                var start = new ProcessStartInfo(installer, "--updated /S")
                {
                    WorkingDirectory = Path.GetDirectoryName(installer),
                    UseShellExecute = elevate,
                    CreateNoWindow = !elevate,
                };
                if (elevate) start.Verb = "runas";
                using (var process = Process.Start(start))
                {
                    if (process == null) throw new InvalidOperationException();
                    process.WaitForExit();
                    if (process.ExitCode != 0) throw new InvalidOperationException();
                }
            }

            // Some NSIS aborts can return zero. Reopen only after the new app
            // executable and archive are in place.
            var installed = FileVersionInfo.GetVersionInfo(Launcher);
            var archive = Path.Combine(Path.GetDirectoryName(Launcher), "resources", "app.asar");
            if (installed.FileMajorPart != target.Major || installed.FileMinorPart != target.Minor ||
                installed.FileBuildPart != target.Build || !File.Exists(archive)) throw new InvalidDataException();
            return true;
        }
        catch (Exception error)
        {
            if (committed) throw;
            bool invalid = error is InvalidDataException || error is FileNotFoundException || error is DirectoryNotFoundException;
            try { File.WriteAllText(status, invalid ? "invalid" : "failed"); } catch (IOException) {}
            return false;
        }
        finally
        {
            if (committed)
            {
                try { File.Delete(status); File.Delete(commit); Directory.Delete(folder); }
                catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
        }
    }

    public void Restart(bool updated)
    {
        var start = new ProcessStartInfo(Launcher, updated ? "--updated" : "")
        {
            UseShellExecute = false,
            WorkingDirectory = Path.GetDirectoryName(Launcher),
        };
        using (var process = Process.Start(start))
            if (process == null) throw new InvalidOperationException();
    }
}

internal sealed class UpdateWindow : Form
{
    private static readonly Color Surface = Color.FromArgb(28, 24, 23);
    private static readonly Color Foreground = Color.FromArgb(255, 246, 239);
    private static readonly Color Muted = Color.FromArgb(207, 189, 181);
    private static readonly Color Edge = Color.FromArgb(77, 56, 47);
    private readonly UpdateInstall update;
    private readonly bool german;
    private readonly Label heading, description, stage;
    private readonly UpdateBar bar;
    private readonly Button recovery;
    private bool working = true;

    public UpdateWindow(UpdateInstall update, bool german)
    {
        this.update = update;
        this.german = german;
        Text = german ? "Eclipse wird aktualisiert" : "Updating Eclipse";
        AccessibleName = Text;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        BackColor = Surface;
        FormBorderStyle = FormBorderStyle.None;
        ClientSize = new Size(442, 146);
        StartPosition = FormStartPosition.Manual;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Location = new Point(screen.Left + (screen.Width - Width) / 2, screen.Top + (screen.Height - Height) / 2);
        try { Icon = Icon.ExtractAssociatedIcon(update.Launcher); } catch (ArgumentException) {}
        DoubleBuffered = true;

        heading = AddLabel(Text, new Rectangle(22, 18, 396, 30), 14.5f, FontStyle.Bold, Foreground);
        description = AddLabel(german ? "Eclipse startet neu, sobald die Installation abgeschlossen ist." : "Eclipse will restart when the installation is complete.",
            new Rectangle(23, 55, 396, 44), 10, FontStyle.Regular, Muted);
        bar = new UpdateBar { Bounds = new Rectangle(23, 108, 247, 8), AccessibleRole = AccessibleRole.ProgressBar };
        Controls.Add(bar);
        stage = AddLabel(german ? "Wird vorbereitet …" : "Preparing…", new Rectangle(276, 99, 142, 27), 9, FontStyle.Bold, Muted);
        stage.TextAlign = ContentAlignment.MiddleRight;
        recovery = new Button
        {
            Bounds = new Rectangle(274, 97, 144, 30), FlatStyle = FlatStyle.Flat, BackColor = Edge, ForeColor = Foreground,
            Text = german ? "Eclipse öffnen" : "Open Eclipse", Visible = false,
        };
        recovery.FlatAppearance.BorderSize = 0;
        recovery.Click += OpenEclipse;
        Controls.Add(recovery);
        Shown += ApplyUpdate;
    }

    private Label AddLabel(string text, Rectangle bounds, float size, FontStyle weight, Color color)
    {
        var label = new Label { Text = text, Bounds = bounds, UseMnemonic = false, Font = new Font("Segoe UI", size, weight), ForeColor = color };
        Controls.Add(label);
        return label;
    }

    private async void ApplyUpdate(object sender, EventArgs args)
    {
        Activate();
        try
        {
            var installed = await Task.Run(() => update.Run(() => BeginInvoke(new Action(() =>
                stage.Text = german ? "Wird installiert …" : "Installing…"))));
            if (installed)
            {
                stage.Text = german ? "Startet neu …" : "Restarting…";
                bar.Complete();
                await Task.Delay(250);
                update.Restart(true);
            }
            working = false;
            Close();
        }
        catch (Exception)
        {
            working = false;
            heading.Text = german ? "Update fehlgeschlagen" : "Update failed";
            description.Text = german ? "Die Installation konnte nicht abgeschlossen werden." : "The installation could not be completed.";
            bar.Visible = stage.Visible = false;
            recovery.Visible = true;
            recovery.Focus();
        }
    }

    private void OpenEclipse(object sender, EventArgs args)
    {
        try { update.Restart(false); Close(); }
        catch (Win32Exception) { ShowMissingApp(); }
        catch (InvalidOperationException) { ShowMissingApp(); }
    }

    private void ShowMissingApp()
    {
        description.Text = german ? "Eclipse konnte nicht gestartet werden. Öffne die Setup-Datei erneut." : "Eclipse could not start. Open the setup file again.";
        recovery.Text = german ? "Schließen" : "Close";
        recovery.Click -= OpenEclipse;
        recovery.Click += delegate { Close(); };
    }

    protected override void OnFormClosing(FormClosingEventArgs args)
    {
        if (working && args.CloseReason == CloseReason.UserClosing) args.Cancel = true;
        base.OnFormClosing(args);
    }

    protected override void OnSizeChanged(EventArgs args)
    {
        base.OnSizeChanged(args);
        if (Width < 30 || Height < 30) return;
        using (var path = UpdateBar.Round(ClientRectangle, CornerRadius)) Region = new Region(path);
    }

    internal float CornerRadius { get { return 18f * ClientSize.Width / 442f; } }

    protected override void OnPaint(PaintEventArgs args)
    {
        base.OnPaint(args);
        args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var path = UpdateBar.Round(new RectangleF(1, 1, ClientSize.Width - 2, ClientSize.Height - 2), CornerRadius - 1))
        using (var pen = new Pen(Edge)) args.Graphics.DrawPath(pen, path);
    }
}

internal sealed class UpdateBar : Control
{
    private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 35 };
    private readonly Stopwatch time = Stopwatch.StartNew();
    private bool complete;

    public UpdateBar()
    {
        DoubleBuffered = true;
        timer.Tick += delegate { Invalidate(); };
    }

    public void Complete() { complete = true; timer.Stop(); Invalidate(); }

    protected override void OnVisibleChanged(EventArgs args)
    {
        base.OnVisibleChanged(args);
        timer.Enabled = Visible && !complete && SystemInformation.IsMenuAnimationEnabled;
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var track = Round(new RectangleF(0, 0, Width, Height), Height / 2f))
        using (var background = new SolidBrush(Color.FromArgb(67, 51, 44)))
        using (var orange = new SolidBrush(Color.FromArgb(247, 133, 78)))
        {
            args.Graphics.FillPath(background, track);
            args.Graphics.SetClip(track);
            var segment = Width * 0.36f;
            var left = timer.Enabled ? ((time.ElapsedMilliseconds % 1650) / 1650f) * (Width + segment) - segment : 0;
            using (var fill = Round(new RectangleF(left, 0, complete ? Width : segment, Height), Height / 2f)) args.Graphics.FillPath(orange, fill);
        }
    }

    protected override void Dispose(bool disposing) { if (disposing) timer.Dispose(); base.Dispose(disposing); }

    internal static GraphicsPath Round(RectangleF rect, float radius)
    {
        var path = new GraphicsPath();
        var diameter = radius * 2;
        path.AddArc(rect.Left, rect.Top, diameter, diameter, 180, 90);
        path.AddArc(rect.Right - diameter, rect.Top, diameter, diameter, 270, 90);
        path.AddArc(rect.Right - diameter, rect.Bottom - diameter, diameter, diameter, 0, 90);
        path.AddArc(rect.Left, rect.Bottom - diameter, diameter, diameter, 90, 90);
        path.CloseFigure();
        return path;
    }
}
