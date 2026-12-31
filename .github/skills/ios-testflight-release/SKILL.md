---
name: ios-testflight-release
description: "Use when building, testing on the iOS Simulator, archiving, or publishing the Panino iOS app (`ios/`) to TestFlight via the local macOS build VM (`kris@localhost:22220` / `panino-mac`). Covers rsync exclusions, `swift test`, `xcodegen`, `PaninoUITests` on iPhone 17 Pro, keychain-unlocked Release signing, `.ipa` export, and unattended App Store Connect API key (`altool --apiKey --apiIssuer`) TestFlight uploads."
---

# Panino iOS — Build, Simulator Test & TestFlight Release

Use this skill whenever syncing changes in `ios/` to the macOS build VM, running `PaninoCore` unit tests or iOS 26 Simulator UI tests, or publishing a new build to TestFlight.

---

## Prerequisites & One-Time VM Layout

All signing material and App Store Connect credentials live **strictly on the macOS VM** (never committed to git, never printed to logs, never pasted in chat):

| Path on macOS VM (`kris@localhost:22220`) | Mode | Purpose |
|---|---|---|
| `~/Developer/panino-ios/` | `755` | Synced checkout of `ios/` (preserves `Vendor/CRSQLite.xcframework`) |
| `~/Developer/signing/panino-build.keychain-db` | `644` | Dedicated codesigning keychain (`iPhone Distribution`, partition list `apple-tool:,apple:,codesign:`) |
| `~/.zshenv` | `644` | Puts `$HOME/bin` (`xcodegen`), `/opt/homebrew/bin`, `/usr/local/bin` on non-interactive SSH `PATH` |
| `~/bin/panino-release.sh` | `755` | Single entry-point script (`verify`, `test-unit`, `test-ui`, `archive`, `upload`, `release`) |
| `~/.config/panino-release/keychain.env` | `600` | Exports `PANINO_BUILD_KEYCHAIN` and `PANINO_BUILD_KEYCHAIN_PASS` |
| `~/.config/panino-release/release.env` | `600` | Exports either `APPLE_ID` (with App-Specific Password stored in `panino-build.keychain-db` under service `panino-altool`) **or** `ASC_API_KEY_ID` + `ASC_API_ISSUER_ID` |
| `~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8` | `600` | Optional App Store Connect API private key (when Account Holder enables API keys) |

Optional Linux `~/.ssh/config` shortcut:
```sshconfig
Host panino-mac
  HostName localhost
  Port 22220
  User kris
  BatchMode yes
```

---

## Standard Release Workflow

### 1) Bump Build Number (for every TestFlight upload)
Increment `CURRENT_PROJECT_VERSION` in `ios/App/project.yml` before syncing.

### 2) Sync `ios/` to the macOS VM
Always exclude `Vendor` (so `Vendor/CRSQLite.xcframework` is preserved) and generated build/xcodeproj artifacts:

```bash
rsync -az --delete \
  --exclude '.git' --exclude '.build' --exclude 'build' \
  --exclude 'Vendor' --exclude 'App/Panino.xcodeproj' \
  -e 'ssh -p 22220 -o BatchMode=yes' \
  ./ios/ kris@localhost:~/Developer/panino-ios/
```

### 3) Run Tests & Release via `~/bin/panino-release.sh`

Run individual stages or the full pipeline over SSH:

```bash
# Verify toolchain, signing identity, and upload auth without uploading
ssh -p 22220 -o BatchMode=yes kris@localhost "~/bin/panino-release.sh verify"

# Headless PaninoCore unit, CR-SQLite, Sync, Search & JSC tests
ssh -p 22220 -o BatchMode=yes kris@localhost "~/bin/panino-release.sh test-unit"

# End-to-end iOS 26 Simulator UI tests (iPhone 17 Pro)
ssh -p 22220 -o BatchMode=yes kris@localhost "~/bin/panino-release.sh test-ui"

# Signed Release arm64 archive + TestFlight .ipa export
ssh -p 22220 -o BatchMode=yes kris@localhost "~/bin/panino-release.sh archive"

# Unattended TestFlight upload (uses API key if configured, otherwise panino-altool keychain item)
ssh -p 22220 -o BatchMode=yes kris@localhost "~/bin/panino-release.sh upload"

# Full pipeline: test-unit -> test-ui -> archive -> upload
ssh -p 22220 -o BatchMode=yes kris@localhost "~/bin/panino-release.sh release"
```

---

## Verified Gotchas & Safeguards

1. **Keychain unlock is per-SSH-session on macOS (and `zsh` `POSIX_TRAPS`):** Unlocking `panino-build.keychain-db` in one terminal does not unlock it for another SSH command. `panino-release.sh` sets `setopt POSIX_TRAPS` so `trap ... EXIT` inside `unlock_build_keychain()` locks the keychain on script exit (not function return), passes `OTHER_CODE_SIGN_FLAGS="--keychain $PANINO_BUILD_KEYCHAIN"` to `xcodebuild archive`, and re-locks on exit.
2. **Shut down booted Simulators before archiving:** On the QEMU macOS VM, `actool` can fail compiling `Assets.xcassets` if a Simulator is booted. `panino-release.sh archive` runs `xcrun simctl shutdown all` first.
3. **Simulator Debug backend host (`10.0.2.2:8010`):** `PaninoEndToEndUITests` connects to the Linux host backend at `http://10.0.2.2:8010`. `ServerConfiguration.validatedCustomServer` permits `http://10.0.2.2` strictly under `#if DEBUG && targetEnvironment(simulator)` while Release builds enforce HTTPS (except loopback).
4. **Never leak secrets:** Never echo `PANINO_BUILD_KEYCHAIN_PASS`, read `.p8`/`.key`/`.p12` contents into tool output, or commit any file under `~/.config/panino-release/` or `~/Developer/signing/`.
5. **Release signing scope:** Keep manual Release signing settings scoped strictly under each app/extension target's `settings.configs.Release` (`Panino`, `PaninoShareExtension`, `PaninoWidgetsExtension`) in `ios/App/project.yml` so SwiftPM resource bundle targets (`PaninoCore_PaninoCore`) do not inherit an app provisioning profile.
