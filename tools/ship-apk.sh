#!/usr/bin/env bash
set -euo pipefail

# Fast signed arm64-v8a release APK build + direct Tailscale transfer.
# Skips the 10-minute full test gate and Android Lint Vital so UI/app updates
# build and reach the phone in ~1-2 minutes (or ~30-60s on a warm Gradle cache).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE="$ROOT/apps/mobile"
GRADLE_FILE="$MOBILE/android/app/build.gradle"
MAINT_CONFIG="$(ls -1 "$HOME"/.local/share/bob-maintenance/*/config.json 2>/dev/null | head -n 1 || true)"
read_cfg() {
  [[ -n "$MAINT_CONFIG" && -f "$MAINT_CONFIG" ]] || return 0
  node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(c[process.argv[2]]||"");' "$MAINT_CONFIG" "$1"
}

SIGNING_PROPS="${BOB_SIGNING_PROPERTIES:-$(read_cfg signingProperties)}"
SIGNING_PROPS="${SIGNING_PROPS:-$HOME/.local/share/bob-signing/signing.properties}"
OUT_DIR="${BOB_APK_OUT_DIR:-$HOME/Work/agent-work/artifacts/bob/apk}"
TARGET_PEER="${BOB_TAILSCALE_TARGET:-}"
ABIS="${BOB_ANDROID_ABIS:-arm64-v8a}"

detect_android_peer() {
  command -v tailscale >/dev/null 2>&1 || return 0
  tailscale status --json 2>/dev/null | node -e '
    const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const peers = Object.values(data.Peer || {}).filter(p => (p.OS || "").toLowerCase() === "android");
    const online = peers.filter(p => p.Online);
    const pick = p => (p.DNSName ? p.DNSName.split(".")[0] : "") || (p.TailscaleIPs && p.TailscaleIPs[0]) || "";
    if (online.length === 1) process.stdout.write(pick(online[0]));
    else if (online.length === 0 && peers.length === 1) process.stdout.write(pick(peers[0]));
  ' 2>/dev/null || true
}

BUMP=1
SEND_TAILSCALE=1
EXPLICIT_TAILSCALE=0
SEND_DRIVE=0
DRIVE_PARENT="${BOB_DRIVE_PARENT:-}"
RUN_TSC=0

for arg in "$@"; do
  case "$arg" in
    --no-bump) BUMP=0 ;;
    --no-send) SEND_TAILSCALE=0 ;;
    --tailscale) SEND_TAILSCALE=1; EXPLICIT_TAILSCALE=1 ;;
    --drive) SEND_DRIVE=1; [[ "$EXPLICIT_TAILSCALE" -eq 0 ]] && SEND_TAILSCALE=0 ;;
    --drive-parent=*) SEND_DRIVE=1; DRIVE_PARENT="${arg#--drive-parent=}"; [[ "$EXPLICIT_TAILSCALE" -eq 0 ]] && SEND_TAILSCALE=0 ;;
    --check) RUN_TSC=1 ;;
    --target=*) TARGET_PEER="${arg#--target=}"; SEND_TAILSCALE=1; EXPLICIT_TAILSCALE=1 ;;
    --abis=*) ABIS="${arg#--abis=}" ;;
    -h|--help)
      cat <<EOF
Usage: $(basename "$0") [--no-bump] [--no-send] [--drive] [--drive-parent=<id>] [--tailscale] [--check] [--target=<tailscale-peer>] [--abis=<abis>]

  --no-bump            Keep current versionCode/versionName
  --no-send            Build and save APK locally without transferring
  --drive              Upload signed APK to Google Drive only (via official gws CLI)
  --drive-parent=<id>  Google Drive folder ID (implies --drive; or set BOB_DRIVE_PARENT)
  --tailscale          Send via Tailscale Taildrop (default when --drive is not set)
  --check              Run mobile TypeScript check (tsc --noEmit) before building
  --target=<peer>      Tailscale peer name (implies --tailscale; default: auto-detect active Android peer)
  --abis=<abis>        Android ABIs (default: arm64-v8a)
EOF
      exit 0
      ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

if [[ ! -f "$SIGNING_PROPS" ]]; then
  echo "Signing properties not found at $SIGNING_PROPS" >&2
  exit 1
fi

export ANDROID_HOME="${ANDROID_HOME:-$(read_cfg androidHome)}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/.local/android-sdk}"
export JAVA_HOME="${JAVA_HOME:-$(read_cfg javaHome)}"
export PATH="$JAVA_HOME/bin:$PATH"

t0=$(date +%s)
step_time() {
  local now; now=$(date +%s)
  echo "$((now - $1))s"
}

if [[ "$BUMP" -eq 1 ]]; then
  node -e '
    const fs = require("fs");
    const gradlePath = process.argv[1];
    const pkgPath = process.argv[2];
    const lockPath = process.argv[3];
    let gradle = fs.readFileSync(gradlePath, "utf8");
    const vc = Number(gradle.match(/versionCode\s+(\d+)/)?.[1] ?? 0);
    const vn = gradle.match(/versionName\s+"([^"]+)"/)?.[1] ?? "0.3.0";
    const parts = vn.split(".").map(Number);
    parts[2] = (parts[2] || 0) + 1;
    const nextVc = vc + 1;
    const nextVn = parts.join(".");
    gradle = gradle.replace(/versionCode\s+\d+/, "versionCode " + nextVc)
                   .replace(/versionName\s+"[^"]+"/, "versionName \"" + nextVn + "\"");
    fs.writeFileSync(gradlePath, gradle);
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    pkg.version = nextVn;
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
    if (fs.existsSync(lockPath)) {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      lock.version = nextVn;
      if (lock.packages && lock.packages[""]) lock.packages[""].version = nextVn;
      fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
    }
    console.log(`Version bumped: ${vn} (${vc}) -> ${nextVn} (${nextVc})`);
  ' "$GRADLE_FILE" "$MOBILE/package.json" "$MOBILE/package-lock.json"
fi

VERSION_CODE=$(grep -oP 'versionCode\s+\K\d+' "$GRADLE_FILE" | head -n 1)
VERSION_NAME=$(grep -oP 'versionName\s+"\K[^"]+' "$GRADLE_FILE" | head -n 1)

t_core=$(date +%s)
echo "==> Building @bob-local/core contracts..."
npm --prefix "$ROOT" run build --workspace @bob-local/core --silent
echo "    done in $(step_time "$t_core")"

if [[ "$RUN_TSC" -eq 1 ]]; then
  t_tsc=$(date +%s)
  echo "==> Checking mobile TypeScript..."
  "$ROOT/node_modules/.bin/tsc" --noEmit -p "$MOBILE/tsconfig.json"
  echo "    done in $(step_time "$t_tsc")"
fi

t_gradle=$(date +%s)
echo "==> Building signed release APK ($VERSION_NAME / vc$VERSION_CODE, ABI: $ABIS)..."
(
  cd "$MOBILE"
  BOB_SIGNING_PROPERTIES="$SIGNING_PROPS" \
    ./android/gradlew -p android assembleRelease \
    "-PreactNativeArchitectures=$ABIS" \
    -x lintVitalAnalyzeRelease \
    -x lintVitalReportRelease \
    -x lintVitalRelease \
    --parallel --build-cache
)
echo "    Gradle done in $(step_time "$t_gradle")"

APK_SRC="$MOBILE/android/app/build/outputs/apk/release/app-release.apk"
if [[ ! -f "$APK_SRC" ]]; then
  echo "Release APK not found at $APK_SRC" >&2
  exit 1
fi

APKSIGNER="$ANDROID_HOME/build-tools/36.0.0/apksigner"
if [[ -x "$APKSIGNER" ]]; then
  echo "==> Verifying APK signature..."
  "$APKSIGNER" verify --print-certs "$APK_SRC" | grep -E "Signer #1 certificate SHA-256 digest:" || true
fi

mkdir -p "$OUT_DIR"
APK_DEST="$OUT_DIR/bob-${VERSION_NAME}-vc${VERSION_CODE}.apk"
cp -f "$APK_SRC" "$APK_DEST"
APK_SIZE=$(du -h "$APK_DEST" | awk '{print $1}')
echo "==> Saved signed APK: $APK_DEST ($APK_SIZE)"

if [[ "$SEND_TAILSCALE" -eq 1 ]]; then
  if [[ -z "$TARGET_PEER" ]]; then
    TARGET_PEER="$(detect_android_peer)"
  fi
  if [[ -z "$TARGET_PEER" ]]; then
    echo "==> No single active Android Tailscale peer auto-detected. Pass --target=<peer> or set BOB_TAILSCALE_TARGET. APK saved at: $APK_DEST"
  else
    t_ts=$(date +%s)
    echo "==> Sending to Tailscale peer '$TARGET_PEER'..."
    if tailscale file cp "$APK_DEST" "${TARGET_PEER}:"; then
      echo "    Tailscale transfer done in $(step_time "$t_ts")"
    else
      echo "    Tailscale Taildrop failed (check Taildrop permissions or peer online status). APK is saved at: $APK_DEST" >&2
    fi
  fi
fi

if [[ "$SEND_DRIVE" -eq 1 ]]; then
  if ! command -v gws >/dev/null 2>&1; then
    echo "==> gws CLI not found. Install with: npm install -g @googleworkspace/cli" >&2
  else
    t_drv=$(date +%s)
    echo "==> Uploading to Google Drive via gws..."
    drv_args=(drive +upload "$APK_DEST")
    [[ -n "$DRIVE_PARENT" ]] && drv_args+=(--parent "$DRIVE_PARENT")
    if gws "${drv_args[@]}"; then
      echo "    Google Drive upload done in $(step_time "$t_drv")"
    else
      echo "    Google Drive upload failed (run 'gws auth login -s drive' first). APK is saved at: $APK_DEST" >&2
    fi
  fi
fi

echo "==> Total time: $(step_time "$t0")"
