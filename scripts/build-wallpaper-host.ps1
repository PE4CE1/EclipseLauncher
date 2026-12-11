$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = Join-Path $workspace 'electron\native\EclipseWallpaperHost.cs'
$target = Join-Path $workspace 'electron\native\EclipseWallpaperHost.exe'
& $compiler /nologo /optimize+ /target:exe /platform:x64 "/out:$target" $source
if ($LASTEXITCODE -ne 0) { throw 'Wallpaper host helper compilation failed.' }
