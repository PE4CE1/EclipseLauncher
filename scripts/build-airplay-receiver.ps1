param([string]$MsysRoot = 'C:\msys64')

$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
$ucrt = Join-Path $MsysRoot 'ucrt64'
$bin = Join-Path $ucrt 'bin'
$cmake = Join-Path $bin 'cmake.exe'
$ninja = Join-Path $bin 'ninja.exe'
$objdump = Join-Path $bin 'objdump.exe'
foreach ($program in @($cmake, $ninja, $objdump, (Join-Path $bin 'pkgconf.exe'))) {
    if (!(Test-Path -LiteralPath $program -PathType Leaf)) { throw "Missing MSYS2 UCRT64 build dependency: $program" }
}

$revision = '566f3460e3cbb16c2c33a7ac607d3d2d0dd09b14'
$sourceHash = '7F6F569CBA337FA7A89C300ECA78F4EB0CC9056DCE995F05FE285DA82D0734BB'
$work = Join-Path $workspace '.cache\airplay-build'
$archive = Join-Path $work "uxplay-$revision.tar.gz"
New-Item -ItemType Directory -Path $work -Force | Out-Null
if (!(Test-Path -LiteralPath $archive -PathType Leaf)) {
    curl.exe --fail --location --silent --show-error --retry 2 --max-time 60 "https://codeload.github.com/FDH2/UxPlay/tar.gz/$revision" --output $archive
    if ($LASTEXITCODE -ne 0) { throw 'Download of the pinned UxPlay source failed' }
}
$sha256 = [System.Security.Cryptography.SHA256]::Create()
$sourceStream = [System.IO.File]::OpenRead($archive)
try { $downloadHash = [BitConverter]::ToString($sha256.ComputeHash($sourceStream)).Replace('-', '') }
finally { $sourceStream.Dispose(); $sha256.Dispose() }
if ($downloadHash -ne $sourceHash) { throw 'UxPlay source SHA-256 mismatch' }

$buildId = [guid]::NewGuid().ToString('N')
$source = Join-Path $work "source-$buildId"
$build = Join-Path $work "build-$buildId"
$stage = Join-Path $work "stage-$buildId"
$plugins = Join-Path $stage 'gstreamer'
$scannerDir = Join-Path $stage 'libexec\gstreamer-1.0'
New-Item -ItemType Directory -Path $source,$plugins,$scannerDir | Out-Null
tar.exe -xf $archive -C $source --strip-components 1
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the verified UxPlay source' }
node (Join-Path $PSScriptRoot 'patch-airplay-receiver.cjs') $source
if ($LASTEXITCODE -ne 0) { throw 'Could not add the Eclipse receiver telemetry' }

$previousPath = $env:Path
$previousPkgConfig = $env:PKG_CONFIG_PATH
try {
    $env:Path = "$bin;$previousPath"
    $env:PKG_CONFIG_PATH = "$ucrt\lib\pkgconfig;$ucrt\share\pkgconfig"
    # The receiver has its own video window. Use a GUI binary so launching it needs no console to hide.
    & $cmake -S $source -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release -DUSE_DNS_SD=OFF -DNO_MARCH_NATIVE=ON -DCMAKE_EXE_LINKER_FLAGS=-mwindows "-DCMAKE_PREFIX_PATH=$ucrt" "-DCMAKE_MAKE_PROGRAM=$ninja" "-DCMAKE_C_COMPILER=$bin\gcc.exe" "-DCMAKE_CXX_COMPILER=$bin\g++.exe" "-DPKG_CONFIG_EXECUTABLE=$bin\pkgconf.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Could not configure UxPlay' }
    & $cmake --build $build --parallel 4
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile UxPlay' }
} finally {
    $env:Path = $previousPath
    $env:PKG_CONFIG_PATH = $previousPkgConfig
}

Copy-Item -LiteralPath (Join-Path $build 'uxplay.exe') -Destination $stage
$gstreamerPath = Join-Path $ucrt 'lib\gstreamer-1.0'
$requiredPlugins = @(
    'app','audioconvert','audioresample','autodetect','coreelements','d3d11','level','libav',
    'playback','typefindfunctions','videoconvertscale','videofilter','videoparsersbad','volume','wasapi'
)
foreach ($plugin in $requiredPlugins) {
    Copy-Item -LiteralPath (Join-Path $gstreamerPath "libgst$plugin.dll") -Destination $plugins
}
$scanner = Get-ChildItem -LiteralPath $ucrt -Filter 'gst-plugin-scanner.exe' -File -Recurse | Select-Object -First 1
if (!$scanner) { throw 'The GStreamer plugin scanner is missing from UCRT64' }
Copy-Item -LiteralPath $scanner.FullName -Destination $scannerDir

# Copy the PE import closure of the receiver and the selected plugins.
$queue = [System.Collections.Generic.Queue[string]]::new()
$copied = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
Get-ChildItem -LiteralPath $stage -Recurse -File | ForEach-Object { $queue.Enqueue($_.FullName) }
while ($queue.Count -gt 0) {
    $binary = $queue.Dequeue()
    $headers = & $objdump -p $binary
    if ($LASTEXITCODE -ne 0) { throw "Could not inspect DLL dependencies for $binary" }
    foreach ($header in $headers) {
        if ($header -notmatch '^\s+DLL Name:\s+([A-Za-z0-9._+-]+\.dll)\s*$') { continue }
        $dll = $Matches[1]
        if (!$copied.Add($dll)) { continue }
        $candidate = Join-Path $bin $dll
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            Copy-Item -LiteralPath $candidate -Destination $stage
            $queue.Enqueue((Join-Path $stage $dll))
        } elseif ($dll -notmatch '^(api|ext)-ms-win-' -and !(Test-Path -LiteralPath (Join-Path "$env:SystemRoot\System32" $dll) -PathType Leaf)) {
            throw "Missing runtime dependency $dll"
        }
    }
}

$notices = Join-Path $stage 'source-and-licenses'
New-Item -ItemType Directory -Path $notices | Out-Null
Copy-Item -LiteralPath (Join-Path $source 'LICENSE') -Destination (Join-Path $notices 'UxPlay-GPL-3.0.txt')
Copy-Item -LiteralPath $archive -Destination $notices
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'patch-airplay-receiver.cjs') -Destination $notices
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'airplay-window-host.h') -Destination $notices
$ucrtLicenses = Join-Path $ucrt 'share\licenses'
if (Test-Path -LiteralPath $ucrtLicenses) { Copy-Item -LiteralPath $ucrtLicenses -Destination (Join-Path $notices 'msys2') -Recurse }
@(
    "UxPlay source revision $revision"
    'https://github.com/FDH2/UxPlay'
    'The adjacent source archive and patch script provide the receiver source used for Eclipse.'
    'The UCRT64 media libraries are distributed by MSYS2. Their package sources are published at https://mirror.msys2.org/mingw/sources/.'
    'Build configuration: Windows x64, MSYS2 UCRT64, GStreamer, internal mDNS.'
) | Set-Content -LiteralPath (Join-Path $notices 'source.txt') -Encoding utf8

$native = (Resolve-Path -LiteralPath (Join-Path $workspace 'electron\native')).Path
$receiverRoot = Join-Path $native 'airplay'
New-Item -ItemType Directory -Path $receiverRoot -Force | Out-Null
if ((Resolve-Path -LiteralPath $receiverRoot).Path -ne $receiverRoot) { throw 'Unexpected AirPlay resource directory' }
$target = Join-Path $receiverRoot 'x64'
$backup = Join-Path $receiverRoot "previous-$buildId"
if (Test-Path -LiteralPath $target) {
    if ((Resolve-Path -LiteralPath $target).Path -ne $target) { throw 'Unexpected existing AirPlay runtime directory' }
    Move-Item -LiteralPath $target -Destination $backup
}
try { Move-Item -LiteralPath $stage -Destination $target }
catch {
    if ((Test-Path -LiteralPath $backup) -and !(Test-Path -LiteralPath $target)) { Move-Item -LiteralPath $backup -Destination $target }
    throw
}
if (Test-Path -LiteralPath $backup) {
    if ((Resolve-Path -LiteralPath $backup).Path -ne $backup) { throw 'Unexpected AirPlay backup directory' }
    Remove-Item -LiteralPath $backup -Recurse -Force
}
Write-Output "Built and staged the Eclipse AirPlay receiver at $target"
