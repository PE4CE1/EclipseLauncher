using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class EclipseWallpaperHost
{
    private const int Style = -16;
    private const int ExtendedStyle = -20;
    private const int Child = 0x40000000;
    private const int Popup = unchecked((int)0x80000000);
    private const int Caption = 0x00C00000;
    private const int ThickFrame = 0x00040000;
    private const int SystemMenu = 0x00080000;
    private const int WindowEdge = 0x00000100;
    private const int ClientEdge = 0x00000200;
    private const int StaticEdge = 0x00020000;
    private const int Layered = 0x00080000;
    private const int NoRedirectionBitmap = 0x00200000;
    private const int ToolWindow = 0x00000080;
    private const int NoActivate = 0x08000000;
    private const int Transparent = 0x00000020;
    private const uint NoActivatePosition = 0x0010;
    private const uint FrameChanged = 0x0020;
    private const uint ForegroundEvent = 0x0003;
    private const uint DesktopSwitchEvent = 0x0020;
    private const uint QuitMessage = 0x0012;

    [StructLayout(LayoutKind.Sequential)]
    private struct Point
    {
        internal int X;
        internal int Y;
        internal Point(int x, int y) { X = x; Y = y; }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Message
    {
        internal IntPtr Window;
        internal uint Id;
        internal UIntPtr WParam;
        internal IntPtr LParam;
        internal uint Time;
        internal Point Cursor;
        internal uint Private;
    }

    private delegate bool EnumWindow(IntPtr window, IntPtr context);
    private delegate void WinEvent(IntPtr hook, uint type, IntPtr window, int objectId, int childId, uint threadId, uint time);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string className, string title);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string title);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindow callback, IntPtr context);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")]
    private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")]
    private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetParent(IntPtr window, IntPtr parent);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
    private static extern int SetWindowLong(IntPtr window, int index, int value);
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, IntPtr lParam,
        uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetLayeredWindowAttributes(IntPtr window, uint key, byte alpha, uint flags);
    [DllImport("user32.dll")]
    private static extern int MapWindowPoints(IntPtr from, IntPtr to, ref Point point, uint count);
    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module, WinEvent callback,
        uint process, uint thread, uint flags);
    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")]
    private static extern bool PeekMessage(out Message message, IntPtr window, uint minimum, uint maximum, uint options);
    [DllImport("user32.dll")]
    private static extern int GetMessage(out Message message, IntPtr window, uint minimum, uint maximum);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr DispatchMessage(ref Message message);
    [DllImport("user32.dll")]
    private static extern bool PostThreadMessage(uint thread, uint message, UIntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    private static bool DesktopHasFocus()
    {
        IntPtr foreground = GetForegroundWindow();
        if (foreground == IntPtr.Zero) return false;
        IntPtr root = GetAncestor(foreground, 2);
        if (root == IntPtr.Zero) root = foreground;
        IntPtr shell = GetShellWindow();
        if (root == shell) return true;
        uint shellOwner, foregroundOwner;
        if (shell == IntPtr.Zero || GetWindowThreadProcessId(shell, out shellOwner) == 0
            || GetWindowThreadProcessId(root, out foregroundOwner) == 0 || foregroundOwner != shellOwner) return false;
        var name = new StringBuilder(32);
        GetClassName(root, name, name.Capacity);
        return name.ToString() == "Progman"
            || (name.ToString() == "WorkerW" && (FindWindowEx(root, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero || root == LegacyWallpaperLayer()));
    }

    private static int WatchForeground()
    {
        Message message;
        PeekMessage(out message, IntPtr.Zero, 0, 0, 0);
        uint listenerThread = GetCurrentThreadId();
        bool? previous = null;
        Action publish = delegate {
            bool desktop = DesktopHasFocus();
            if (previous == desktop) return;
            previous = desktop;
            Console.WriteLine(desktop ? "desktop" : "app");
            Console.Out.Flush();
        };
        WinEvent changed = delegate { publish(); };
        IntPtr foreground = SetWinEventHook(ForegroundEvent, ForegroundEvent, IntPtr.Zero, changed, 0, 0, 0);
        if (foreground == IntPtr.Zero) return Fail("foreground", Marshal.GetLastWin32Error());
        IntPtr switched = SetWinEventHook(DesktopSwitchEvent, DesktopSwitchEvent, IntPtr.Zero, changed, 0, 0, 0);
        var parentPipe = new Thread(delegate() {
            try { Console.ReadLine(); }
            finally { PostThreadMessage(listenerThread, QuitMessage, UIntPtr.Zero, IntPtr.Zero); }
        });
        parentPipe.IsBackground = true;
        parentPipe.Start();
        try {
            publish();
            while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) DispatchMessage(ref message);
        } finally {
            if (switched != IntPtr.Zero) UnhookWinEvent(switched);
            UnhookWinEvent(foreground);
            GC.KeepAlive(changed);
        }
        return 0;
    }

    private static IntPtr LegacyWallpaperLayer()
    {
        IntPtr layer = IntPtr.Zero;
        EnumWindows(delegate(IntPtr window, IntPtr context) {
            if (FindWindowEx(window, IntPtr.Zero, "SHELLDLL_DefView", null) == IntPtr.Zero) return true;
            IntPtr candidate = FindWindowEx(IntPtr.Zero, window, "WorkerW", null);
            if (candidate == IntPtr.Zero || FindWindowEx(candidate, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) return true;
            layer = candidate;
            return false;
        }, IntPtr.Zero);
        return layer;
    }

    private static int Fail(string step, int error)
    {
        Console.Error.WriteLine(step + ":" + error);
        return 5;
    }

    private static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--watch-focus") return WatchForeground();
        long handle;
        uint owner, actual;
        int x, y, width, height;
        if (args.Length != 6 || !long.TryParse(args[0], out handle) || !uint.TryParse(args[1], out owner)
            || !int.TryParse(args[2], out x) || !int.TryParse(args[3], out y)
            || !int.TryParse(args[4], out width) || !int.TryParse(args[5], out height)
            || width < 1 || height < 1 || width > 32768 || height > 32768) return 2;
        IntPtr window = new IntPtr(handle);
        if (GetWindowThreadProcessId(window, out actual) == 0 || actual != owner) return 3;
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
        catch (EntryPointNotFoundException) { }

        IntPtr desktop = FindWindow("Progman", null);
        IntPtr shell = GetShellWindow();
        uint shellOwner, desktopOwner;
        if (desktop == IntPtr.Zero || shell == IntPtr.Zero
            || GetWindowThreadProcessId(shell, out shellOwner) == 0
            || GetWindowThreadProcessId(desktop, out desktopOwner) == 0 || shellOwner != desktopOwner) return 4;
        bool raised = (GetWindowLong(desktop, ExtendedStyle) & NoRedirectionBitmap) != 0;
        IntPtr parent, order;
        if (raised)
        {
            parent = desktop;
            order = FindWindowEx(desktop, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (order == IntPtr.Zero) return 4;
            if (FindWindowEx(desktop, IntPtr.Zero, "WorkerW", null) == IntPtr.Zero)
            {
                IntPtr ignored;
                SendMessageTimeout(desktop, 0x052C, IntPtr.Zero, IntPtr.Zero, 2, 600, out ignored);
            }
        }
        else
        {
            parent = LegacyWallpaperLayer();
            if (parent == IntPtr.Zero)
            {
                IntPtr ignored;
                SendMessageTimeout(desktop, 0x052C, IntPtr.Zero, IntPtr.Zero, 2, 600, out ignored);
                parent = LegacyWallpaperLayer();
            }
            if (parent == IntPtr.Zero) return 4;
            order = IntPtr.Zero;
        }

        int style = GetWindowLong(window, Style) & ~(Popup | Caption | ThickFrame | SystemMenu);
        SetWindowLong(window, Style, style | Child);
        int extended = (GetWindowLong(window, ExtendedStyle) & ~(WindowEdge | ClientEdge | StaticEdge))
            | ToolWindow | NoActivate | Transparent;
        SetWindowLong(window, ExtendedStyle, raised ? extended | Layered : extended);
        if (GetParent(window) != parent)
        {
            SetParent(window, parent);
            int parentError = Marshal.GetLastWin32Error();
            if (GetParent(window) != parent) return Fail("parent", parentError);
        }
        if (raised && !SetLayeredWindowAttributes(window, 0, 255, 2)) return Fail("layer", Marshal.GetLastWin32Error());
        Point origin = new Point(x, y);
        MapWindowPoints(IntPtr.Zero, parent, ref origin, 1);
        if (!SetWindowPos(window, order, origin.X, origin.Y, width, height, NoActivatePosition | FrameChanged)) return Fail("position", Marshal.GetLastWin32Error());
        Console.WriteLine("wallpaper-ready");
        return 0;
    }
}
