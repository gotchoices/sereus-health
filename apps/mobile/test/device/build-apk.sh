#!/bin/bash
# build-apk.sh [install] — a release APK for test phones, signed with the DEBUG key.
#
# Test phones only ever get APKs signed with apps/mobile/android/app/debug.keystore (debug builds use
# the same key), so any test build can replace any other without wiping the phone's data. The
# owner's own key signs only what is published (sereus.org, the stores), from the owner's own shell.
# Mixing the two on one phone fails with INSTALL_FAILED_UPDATE_INCOMPATIBLE and means a wipe.
#
#   build-apk.sh            build, check the signature, copy to $OUT
#   build-apk.sh install    the same, then install $OUT on $DEVICE (dismissing Play Protect's prompt)
#
# Gradle writes app-release.apk to a folder an owner build also writes, so the result is copied to
# its own path and installs use the copy, never app-release.apk.
#
# env: DEVICE=<adb serial>  ARCH=arm64-v8a
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID="$(cd "$HERE/../../android" && pwd)"
KEYSTORE="$ANDROID/app/debug.keystore"
OUT_DIR="$ANDROID/app/build/outputs/apk/device-test"
OUT="$OUT_DIR/health-device-test.apk"
ARCH="${ARCH:-arm64-v8a}"
ADB=(adb ${DEVICE:+-s "$DEVICE"})

APKSIGNER="$(ls -d "${ANDROID_HOME:-$HOME/Library/Android/sdk}"/build-tools/*/ | tail -1)apksigner"
want=$(keytool -list -v -keystore "$KEYSTORE" -storepass android 2>/dev/null | awk '/SHA256:/{print $2; exit}' | tr -d ':' | tr 'A-F' 'a-f')

# The assistant's context pack is generated from design/specs. `prestart` rebuilds it for Metro,
# but a release bundle never runs that, so a device build would otherwise ship whatever pack was
# last committed -- which is how the assistant came to be told a schema without documents in it.
(cd "$HERE/../.." && node scripts/build-assistant-pack.js)

(
  cd "$ANDROID"
  # Explicit, whatever the calling shell exports: the debug keystore, never the owner's key.
  env -u STORE_FILE_HEALTH -u STORE_PASSWORD_HEALTH -u KEY_ALIAS_HEALTH \
    STORE_FILE_HEALTH="$KEYSTORE" STORE_PASSWORD_HEALTH=android KEY_ALIAS_HEALTH=androiddebugkey \
    ./gradlew :app:createBundleReleaseJsAndAssets --rerun assembleRelease -PreactNativeArchitectures="$ARCH" -q
)
mkdir -p "$OUT_DIR"
cp "$ANDROID/app/build/outputs/apk/release/app-release.apk" "$OUT"
got=$("$APKSIGNER" verify --print-certs "$OUT" | awk '/SHA-256 digest/{print $NF; exit}')
if [ "$got" != "$want" ]; then
  echo "build-apk: $OUT is not signed with the debug key (got $got)" >&2
  exit 1
fi
echo "built $OUT (debug key)"

[ "${1:-}" = "install" ] || exit 0
log=$(mktemp)
"${ADB[@]}" install -r "$OUT" > "$log" 2>&1 &
pid=$!
# Play Protect asks about every sideloaded APK on some phones; the install waits until it is answered.
while kill -0 "$pid" 2>/dev/null; do
  sleep 3
  xy=$("${ADB[@]}" exec-out uiautomator dump /dev/tty 2>/dev/null | tr '>' '\n' | grep -E 'text="Don.t send"' \
    | head -1 | grep -o 'bounds="[^"]*"' | grep -oE '[0-9]+' | tr '\n' ' ' | awk 'NF==4{print int(($1+$3)/2), int(($2+$4)/2)}' || true)
  [ -n "$xy" ] && "${ADB[@]}" shell input tap $xy
done
wait "$pid" || true
tail -1 "$log"
grep -q Success "$log"
