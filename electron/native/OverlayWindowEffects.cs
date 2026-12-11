using System;
using System.Runtime.InteropServices;

internal static class OverlayWindowEffects
{
    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll", EntryPoint = "SetPropW", CharSet = CharSet.Unicode, ExactSpelling = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetProp(IntPtr window, string name, IntPtr value);
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, uint attribute, ref int value, uint size);

    private static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--foreground-pid")
        {
            uint pid;
            var foreground = GetForegroundWindow();
            Console.Write(foreground != IntPtr.Zero && GetWindowThreadProcessId(foreground, out pid) != 0 ? pid : 0);
            return 0;
        }
        long handle; uint expected, actual;
        if (args.Length != 2 || !long.TryParse(args[0], out handle) || handle <= 0 || !uint.TryParse(args[1], out expected)) return 2;
        var window = new IntPtr(handle);
        if (GetWindowThreadProcessId(window, out actual) == 0 || actual != expected) return 3;
        // The shell otherwise treats a monitor-sized HUD as a fullscreen app.
        if (!SetProp(window, "NonRudeHWND", new IntPtr(1))) return 5;
        // Only this HUD window changes; desktop-wide animation preferences stay intact.
        const uint TransitionsForceDisabled = 3;
        int disabled = 1;
        if (DwmSetWindowAttribute(window, TransitionsForceDisabled, ref disabled, 4) < 0) return 4;
        Console.Write("overlay-ready");
        return 0;
    }
}
