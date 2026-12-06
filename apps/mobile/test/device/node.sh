#!/bin/bash
# node.sh <up|claim|reverse|down|status> <k> — local cadre-cli test node k for a phone on USB.
#
#   up       create node k on first use (cadre init) and start it in the background
#   claim    print node k's claim code, with a 127.0.0.1 address added so a phone on USB can use it
#            (open it with: adb shell am start -a android.intent.action.VIEW -d "'<code>'" org.sereus.health)
#   reverse  adb-reverse every port node k listens on, including its strand's random ports; redo it
#            after each node restart (the strand ports change). With only the control ports forwarded
#            the phone joins the cadre but commits its strand alone, and saves still read as synced.
#   down     stop node k
#   status   cadre status for node k
#
# Ports: p2p 45k1 (tcp) / 45k2 (ws), health 18k8, metrics 19k9.  On the same Wi-Fi as the phone none
# of this is needed: `cadre start` and the code `cadre code` prints are enough.
#
# env: DEVICE=<adb serial> (default: the only device)   NODES_DIR (default: test/stack/.nodes)
#      CADRE=<cadre-cli bin> (default: test/stack's, the same stack version the bench runs)
set -e
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STACK="$(cd "$HERE/../../../../test/stack" && pwd)"
CADRE="${CADRE:-$STACK/node_modules/.bin/cadre}"
NODES_DIR="${NODES_DIR:-$STACK/.nodes}"
ADB=(adb ${DEVICE:+-s "$DEVICE"})
cmd=$1; k=$2
[ -n "$cmd" ] && [ -n "$k" ] || { sed -n '2,20p' "$0"; exit 1; }
[ -x "$CADRE" ] || { echo "no cadre-cli at $CADRE (run npm install in $STACK)"; exit 1; }
dir="$NODES_DIR/n$k"; tcp=45${k}1; ws=45${k}2; hp=18${k}8; mp=19${k}9
# Only the node process itself: the calling shell's command line can hold the same text.
pids() { pgrep -f "^node .*cadre start -c cadre.yaml --health-port $hp( |$)" || true; }

case $cmd in
  up)
    mkdir -p "$NODES_DIR"
    [ -d "$dir" ] || "$CADRE" init --dir "$dir" --port $tcp --ws-port $ws >/dev/null
    [ -z "$(pids)" ] || { echo "node $k already running"; exit 0; }
    (cd "$dir" && nohup "$CADRE" start -c cadre.yaml --health-port $hp --metrics-port $mp > node.log 2>&1 &)
    echo "node $k starting ($dir; log node.log)";;
  reverse)
    n=0
    for p in $(pids); do
      for port in $(lsof -nP -a -p "$p" -iTCP -sTCP:LISTEN 2>/dev/null | awk 'NR>1{split($9,a,":"); print a[2]}'); do
        case $port in $hp|$mp) ;; *) "${ADB[@]}" reverse tcp:$port tcp:$port >/dev/null; n=$((n+1));; esac
      done
    done
    echo "node $k: $n port(s) forwarded";;
  claim)
    (cd "$dir" && "$CADRE" code -c cadre.yaml --health-port $hp 2>/dev/null) | python3 "$HERE/loopback-code.py";;
  down)
    for p in $(pids); do kill "$p"; done
    for _ in $(seq 1 10); do [ -z "$(pids)" ] && break; sleep 1; done
    for p in $(pids); do kill -9 "$p"; done   # a node that ignores SIGTERM for 10 s
    echo "node $k stopped";;
  status)
    (cd "$dir" && "$CADRE" status -c cadre.yaml --health-port $hp);;
  *) sed -n '2,20p' "$0"; exit 1;;
esac
