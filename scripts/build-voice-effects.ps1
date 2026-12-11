param([switch]$Verify)
$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
$locator = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$installation = if (Test-Path -LiteralPath $locator) {
  & $locator -latest -prerelease -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
if (!$installation) { throw 'The Visual Studio x64 C++ build tools are required.' }
$setup = Join-Path $installation 'VC\Auxiliary\Build\vcvars64.bat'
$native = Join-Path $workspace 'electron\native'
$cache = Join-Path $workspace '.cache'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$source = Join-Path $native 'EclipseVoiceEffects.cpp'
$dll = Join-Path $cache 'EclipseVoiceEffects.dll'
$object = Join-Path $cache 'EclipseVoiceEffects.obj'
$compile = 'call "{0}" >nul && cl /nologo /std:c++17 /O2 /EHsc /MT /LD "{1}" /Fe:"{2}" /Fo:"{3}" /link /IMPLIB:"{4}"' -f $setup, $source, $dll, $object, (Join-Path $cache 'EclipseVoiceEffects.lib')
& cmd.exe /d /c $compile
if ($LASTEXITCODE -ne 0) { throw 'Eclipse Voice Effects compilation failed.' }
$clownfishSource = Join-Path $native 'EclipseClownfishControl.cpp'
$clownfish = Join-Path $cache 'EclipseClownfishControl.exe'
$compileControl = 'call "{0}" >nul && cl /nologo /std:c++17 /O2 /EHsc /MT "{1}" /Fe:"{2}" /Fo:"{3}" /link user32.lib' -f $setup, $clownfishSource, $clownfish, (Join-Path $cache 'EclipseClownfishControl.obj')
& cmd.exe /d /c $compileControl
if ($LASTEXITCODE -ne 0) { throw 'Eclipse Clownfish helper compilation failed.' }
if ($Verify) {
  $fixture = Join-Path $workspace 'tests\voice-effects-native.cpp'
  $test = Join-Path $cache 'voice-effects-native-test.exe'
  $verifyCommand = 'call "{0}" >nul && cl /nologo /std:c++17 /O2 /EHsc /MT "{1}" /Fe:"{2}" /Fo:"{3}"' -f $setup, $fixture, $test, (Join-Path $cache 'voice-effects-native-test.obj')
  & cmd.exe /d /c $verifyCommand
  if ($LASTEXITCODE -ne 0) { throw 'Eclipse Voice Effects test compilation failed.' }
  & $test $dll
  if ($LASTEXITCODE -ne 0) { throw 'Eclipse Voice Effects native test failed.' }
  $controlFixture = Join-Path $workspace 'tests\clownfish-control-native.cpp'
  $controlTest = Join-Path $cache 'clownfish-control-test.exe'
  $verifyControl = 'call "{0}" >nul && cl /nologo /std:c++17 /O2 /EHsc /MT "{1}" /Fe:"{2}" /Fo:"{3}" /link user32.lib' -f $setup, $controlFixture, $controlTest, (Join-Path $cache 'clownfish-control-test.obj')
  & cmd.exe /d /c $verifyControl
  if ($LASTEXITCODE -ne 0) { throw 'Clownfish Control API test compilation failed.' }
  & $controlTest $clownfish
  if ($LASTEXITCODE -ne 0) { throw 'Clownfish Control API test failed.' }
}
Copy-Item -LiteralPath $dll -Destination (Join-Path $native 'EclipseVoiceEffects.dll') -Force
Copy-Item -LiteralPath $clownfish -Destination (Join-Path $native 'EclipseClownfishControl.exe') -Force
