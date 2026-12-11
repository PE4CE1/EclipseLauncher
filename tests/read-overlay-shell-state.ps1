param([long]$Handle)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OverlayShellState {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr GetProp(IntPtr window, string name);
    [DllImport("shell32.dll")]
    public static extern int SHQueryUserNotificationState(out int state);
}
'@
$state = 0
if ([OverlayShellState]::SHQueryUserNotificationState([ref]$state) -ne 0) {
    throw 'Windows shell did not report the notification state.'
}
@{
    notifications = $state
    nonFullscreen = $Handle -gt 0 -and [OverlayShellState]::GetProp([IntPtr]$Handle, 'NonRudeHWND').ToInt64() -eq 1
} | ConvertTo-Json -Compress
