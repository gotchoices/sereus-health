# ui.sh — source me (bash or zsh) for guarded UI steps on a phone over USB.
#
#   DEVICE=<adb serial> source apps/mobile/test/device/ui.sh
#   tapt '<regex>'   tap the first element whose text or content-desc matches, only while health (or
#                    the system file picker) is in the foreground; returns 1 and says so otherwise
#   fgok             health (or the file picker) is in the foreground
#   dumpui           the screen's UI hierarchy (uiautomator)
#   texts [n]        the first n non-empty texts on screen (default 15)
#
# Taps by text rather than coordinates, so the same steps work on phones with different screens.
# An unguarded coordinate tap once landed in another app; every tap here checks the foreground first.
: "${DEVICE:?set DEVICE to the phone's adb serial}"
fgok() { adb -s "$DEVICE" shell dumpsys window | grep -m1 mCurrentFocus | grep -q -E "org.sereus.health|documentsui|DocumentsUI"; }
dumpui() { adb -s "$DEVICE" exec-out uiautomator dump /dev/tty 2>/dev/null; }
tapt() {
  fgok || { echo "ABORT: health is not in the foreground"; return 1; }
  local xy
  xy=$(dumpui | tr '>' '\n' | grep -E "(text|content-desc)=\"$1\"" | head -1 | grep -o 'bounds="[^"]*"' \
    | grep -oE '[0-9]+' | tr '\n' ' ' | awk 'NF==4{print int(($1+$3)/2), int(($2+$4)/2)}')
  [ -n "$xy" ] || { echo "ABORT: no element matching '$1'"; return 1; }
  # shellcheck disable=SC2086 # two numbers, split on purpose (bash; zsh needs the explicit split)
  if [ -n "${ZSH_VERSION:-}" ]; then adb -s "$DEVICE" shell input tap ${=xy}; else adb -s "$DEVICE" shell input tap $xy; fi
}
texts() { dumpui | grep -o 'text="[^"]*"' | grep -v '""' | head -"${1:-15}"; }
