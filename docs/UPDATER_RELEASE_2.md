# Eclipse 2.0.8 Windows release

Eclipse uses the app ID `com.eclipse.launcher`, per-user NSIS installation, and the GitHub update feed for `PE4CE1/EclipseLauncher`. The updater cache name remains `eclipse-launcher-updater`.

Eclipse downloads updates in the background and displays progress in the title bar. Clicking the ready indicator starts the Windows update window, which verifies the installer, waits for Eclipse to exit, runs NSIS silently, and relaunches Eclipse.

## Build and verification

Run these commands from the workspace root.

```powershell
npm run build:app
node scripts/build-github-release.cjs
$env:ECLIPSE_UPDATER_TRANSFER='1'
node tests/run-electron-smoke.cjs --disable-gpu
```

The release script writes to `release/github-<version>` and verifies installer size, version, SHA-512, the blockmap, and packaged resources. The transfer test checks the live feed, then downloads the new installer from a local test feed. It checks checksum rejection, same-version behavior, and the installation handoff without executing the release installer. Results are stored in `release-verification.json` and `update-test-report.json`.

## Upload these three assets together

Create a regular release tagged **`v2.0.8`** in `PE4CE1/EclipseLauncher` and attach these files from `release/github-2.0.8`.

1. `Eclipse.Launcher.Setup.2.0.8.exe`
2. `Eclipse.Launcher.Setup.2.0.8.exe.blockmap`
3. `latest.yml`

Keep the asset names as generated and attach all three before publishing. Set the release as the latest stable release. The build uses SHA-512 verification and has no configured Authenticode signing certificate. [Release notes](CHANGELOG_2.0.8.md)

End-to-end encrypted chat requires the matching chat rules in Firestore and an encryption-capable Eclipse build on both devices. [Firestore rules](../firestore.rules)
