#!/bin/bash
# screens.sh [rounds] — time New Entry, Catalog and History on a phone from health's History screen.
#
# Each round opens New Entry, returns to History, opens Catalog, returns to History. Every tap is
# guarded: it happens only while health is in the foreground on the expected screen, and the run
# aborts otherwise (an unguarded tap once landed in another app). Needs a build with HEALTH_PERF=1
# (src/debug-bootstrap.js); prints the screens' [perf] sql lines and stalls over 1 s.
#
# Coordinates are for a 1080x1920 screen (Galaxy S7). Start on History.
# env: DEVICE=<adb serial> (default: the only device)
ROUNDS=${1:-2}
ADB=(adb ${DEVICE:+-s "$DEVICE"})
fg() { "${ADB[@]}" shell dumpsys window | grep -m1 mCurrentFocus | grep -q org.sereus.health; }
on() { "${ADB[@]}" exec-out uiautomator dump /dev/tty 2>/dev/null | grep -q "text=\"$1\""; }
tap() { fg || { echo "ABORT: health not in the foreground ($3)"; exit 1; }; "${ADB[@]}" shell input tap "$1" "$2"; }

"${ADB[@]}" logcat -c
for i in $(seq 1 "$ROUNDS"); do
  on History || { echo "ABORT: not on History (round $i)"; exit 1; }
  tap 965 152 new-entry; sleep 7
  on "Edit Entry" || on "New Entry" || on "Type" || { echo "ABORT: entry screen not shown"; exit 1; }
  tap 115 175 back-arrow; sleep 9
  on History || { echo "ABORT: not back on History"; exit 1; }
  tap 670 1830 catalog-tab; sleep 7
  tap 120 1830 home-tab; sleep 9
done
"${ADB[@]}" logcat -d -s ReactNativeJS:V | grep -E "\[perf\] (sql|screen|stall)" \
  | grep -E "screen|stall [0-9]{4}|items|categories|bundles|lei\." | sed -E 's/.*\[perf\] //' | cut -c1-100
