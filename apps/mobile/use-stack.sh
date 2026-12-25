#!/usr/bin/env bash
#
# health/apps/mobile/use-stack.sh — switch this app between the two ways of
# consuming the ser-local stack (@optimystic/*, @quereus/*, @serfab/*, p2p-fret):
#
#   local  — resolve every ser package from your local clones under ser/ via
#            yarn `portal:` specs (dependencies + resolutions).  Use this when
#            you are co-developing one of those packages and want live source.
#            Requires the clones to be present + built (see ../../../pull-stack.sh).
#
#   npm    — resolve every ser package from npmjs.org at pinned semver ranges.
#            Use this for ordinary app work when you don't need local source.
#
# The ONLY file this script edits is package.json (the `dependencies` and
# `resolutions` blocks).  `metro.config.js` reads the resulting package.json to
# decide whether to alias the ser packages to local source, so it follows along
# automatically — there is no second switch to keep in sync.
#
# Usage:
#   bash use-stack.sh              # show current mode + per-package specs
#   bash use-stack.sh status       # same as above
#   bash use-stack.sh local        # rewrite package.json to portal specs
#   bash use-stack.sh npm          # rewrite package.json to npm semver ranges
#   bash use-stack.sh local --install   # also run `yarn install` afterwards
#   bash use-stack.sh npm   --install   # (default is to NOT install; just edit)
#   bash use-stack.sh npm   --app web   # the web app instead (apps/web); default --app mobile
#
# One version table serves every app, so the phone and the browser pin the same stack (a party's
# machines must all run one Quereus).  An app has rewritten only the ser dependencies it already
# declares -- the web app is never given the phone's React Native packages -- while the pins in
# `resolutions` go to every app, where a pin for a package an app does not use is harmless.
#
# After switching you must reinstall so node_modules matches:
#   yarn install          (add --install to have this script run it for you)
# and for iOS also: cd ios && pod install
#
# Verify a `local` switch wired up correctly with:  bash stack-check
#
# NOTE: the npm semver ranges below are a pinned snapshot.  Bump them here when
# you intend to adopt a newer published stack, then run `npm`.  Non-ser deps and
# the libp2p/etc. compatibility pins in `resolutions` are never touched.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CMD="${1:-status}"
DO_INSTALL=0
APP=mobile
prev=""
for arg in "$@"; do
  case "$arg" in
    --install) DO_INSTALL=1 ;;
  esac
  [ "$prev" = "--app" ] && APP="$arg"
  prev="$arg"
done
case "$APP" in
  mobile|web) ;;
  *) echo "use-stack.sh: unknown app '$APP' (expected: mobile | web)" >&2; exit 2 ;;
esac
APP_DIR="$(cd "${SCRIPT_DIR}/../${APP}" && pwd)"

case "$CMD" in
  local|npm|status) ;;
  -h|--help)
    sed -n '2,40p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 0 ;;
  *)
    echo "use-stack.sh: unknown command '$CMD' (expected: local | npm | status)" >&2
    exit 2 ;;
esac

REPORT=$(APP_DIR="$APP_DIR" MODE="$CMD" python3 - <<'PY'
import json, os, sys, collections

APP_DIR = os.environ['APP_DIR']
MODE    = os.environ['MODE']
pj_path = os.path.join(APP_DIR, 'package.json')

# ser-local package table — the single source of truth for the toggle.
#   name : (portal_path_relative_to_app, npm_range, npm_res, in_deps, in_res)
# Ordered to match the current resolutions layout so a `local` switch produces
# a minimal diff.  `in_deps` packages appear in `dependencies`; `in_res`
# packages appear in `resolutions` when in local mode.
#
# `npm_res` is the spec written to `resolutions` in npm mode; None means "same as
# npm_range".  The @optimystic/* packages carry an EXACT pin there on purpose --
# many stack packages declare ^1.x on them and an exact resolution guarantees one
# version even if a newer 1.x publishes mid-install.  Keeping this column means
# `use-stack.sh npm` reproduces the committed package.json byte for byte, so a
# local -> npm round-trip is a no-op instead of a surprise diff.
#
# NOTE: pinned snapshot for the 3.0 wave (2026-12-24): cadre 3.0.2 / optimystic 1.35.0 /
# quereus 6.4.0 / p2p-fret 1.3.0.  Optimystic and Quereus move together: Optimystic 1.35's Quereus
# plugins require Quereus 6.4.0, and every machine of a party must run the same Quereus (the
# transaction engine id is quereus@6.4.0), so phone, browser and cadrons upgrade together.  3.0
# migrates the control database to schema 7 on first start and an older release then refuses it.
# Optimystic is pinned EXACT at 1.35.0 although 1.36.0 is out: 1.35.0 is what sereus 3.0.2 was
# released and tested against.
#
# Not in this table: `@optimystic/rn-leveldb` (the renamed native LevelDB binding sereus 3.0 asks
# for, replacing `rn-leveldb`).  It has no local clone under ser/, so it is an ordinary npm
# dependency this script leaves alone.
#
# This table had drifted to the 1.17 wave (October) while package.json moved on, and this script
# only rewrites when switching mode -- so a local -> npm round trip would have silently put the app
# back on 1.17.  Bump it in the same change as package.json.
PACKAGES = collections.OrderedDict([
    ('@optimystic/db-core',                  ('../../../optimystic/packages/db-core',                  '^1.35.0', '1.35.0', True,  True)),
    ('@optimystic/db-p2p',                   ('../../../optimystic/packages/db-p2p',                   '^1.35.0', '1.35.0', True,  True)),
    ('@optimystic/db-p2p-storage-rn',        ('../../../optimystic/packages/db-p2p-storage-rn',        '^1.35.0', '1.35.0', True,  True)),
    ('@optimystic/db-p2p-storage-web',       ('../../../optimystic/packages/db-p2p-storage-web',       '^1.35.0', '1.35.0', False, True)),
    ('@optimystic/quereus-plugin-crypto',    ('../../../optimystic/packages/quereus-plugin-crypto',    '^1.35.0', '1.35.0', False, True)),
    ('@optimystic/quereus-plugin-optimystic',('../../../optimystic/packages/quereus-plugin-optimystic','^1.35.0', '1.35.0', False, True)),
    ('@serfab/quereus-plugin-sereus',        ('../../../sereus/packages/quereus-plugin-sereus',        '^3.0.2',  None,     False, True)),
    ('@quereus/quereus',                     ('../../../quereus/packages/quereus',                     '^6.4.0',  None,     True,  True)),
    ('@quereus/isolation',                   ('../../../quereus/packages/quereus-isolation',           '^6.4.0',  None,     True,  True)),
    ('@quereus/store',                       ('../../../quereus/packages/quereus-store',               '^6.4.0',  None,     True,  True)),
    ('@quereus/plugin-leveldb',              ('../../../quereus/packages/quereus-plugin-leveldb',      '^6.4.0',  None,     False, True)),
    ('p2p-fret',                             ('../../../fret/packages/fret',                           '^1.3.0',  None,     True,  True)),
    # dep-only ser packages (never in resolutions)
    ('@quereus/plugin-react-native-leveldb', ('../../../quereus/packages/quereus-plugin-react-native-leveldb', '^6.4.0',  None, True, False)),
    ('@serfab/cadre-core',                   ('../../../sereus/packages/cadre-core',                   '^3.0.2',  None,     True,  False)),
    ('@serfab/cadre-rn',                     ('../../../sereus/packages/cadre-rn',                     '^3.0.2',  None,     True,  False)),
])
NAMES = set(PACKAGES)
SENTINEL = '@serfab/cadre-core'  # its spec tells us the current mode

with open(pj_path) as f:
    p = json.load(f, object_pairs_hook=collections.OrderedDict)

deps = p.get('dependencies') or collections.OrderedDict()
res  = p.get('resolutions')  or collections.OrderedDict()

def current_mode():
    spec = deps.get(SENTINEL, '')
    return 'local' if str(spec).startswith('portal:') else 'npm'

cur = current_mode()

if MODE == 'status':
    print(f"__MODE__ {cur}")
    print(f"Current stack mode: {cur.upper()}")
    print()
    print(f"  {'package':<42s} {'dependencies':<34s} resolutions")
    print(f"  {'-'*42} {'-'*34} {'-'*20}")
    for name, (path, rng, rng_res, in_deps, in_res) in PACKAGES.items():
        d = deps.get(name, '(not a dependency)')
        r = res.get(name, '—')
        d = d if len(str(d)) <= 33 else str(d)[:30] + '...'
        r = r if len(str(r)) <= 20 else str(r)[:17] + '...'
        print(f"  {name:<42s} {str(d):<34s} {r}")
    sys.exit(0)

if MODE == cur:
    print(f"__MODE__ {cur}")
    print(f"__NOCHANGE__ already in {cur.upper()} mode; nothing to do.")
    sys.exit(0)

# --- rewrite dependencies (in place; keys already present) ---
for name, (path, rng, rng_res, in_deps, in_res) in PACKAGES.items():
    # Only what this app declares: one table serves every app, and the web app must never be
    # given the phone's React Native packages.
    if name not in deps:
        continue
    deps[name] = ('portal:' + path) if MODE == 'local' else rng

# --- rebuild resolutions: ser-local block + preserved rest ---
# The ser packages are pinned in `resolutions` in BOTH modes so a single version
# wins tree-wide.  In local mode that's the portal target; in npm mode it's the
# semver range — which also COERCES transitive deps that declare a stale range
# (e.g. optimystic still asks for @quereus/quereus@^0.16.2) onto our chosen
# version.  This is the npm equivalent of portal ignoring declared ranges.
preserved = collections.OrderedDict((k, v) for k, v in res.items() if k not in NAMES)
ser_block = collections.OrderedDict()
for name, (path, rng, rng_res, in_deps, in_res) in PACKAGES.items():
    if in_res:
        ser_block[name] = ('portal:' + path) if MODE == 'local' else (rng_res or rng)

new_res = collections.OrderedDict()
for k, v in ser_block.items():
    new_res[k] = v
for k, v in preserved.items():
    new_res[k] = v

p['dependencies'] = deps
p['resolutions'] = new_res

with open(pj_path, 'w') as f:
    json.dump(p, f, indent=2, ensure_ascii=False)
    f.write('\n')

print(f"__MODE__ {MODE}")
print(f"__CHANGED__ {cur} -> {MODE}")
PY
)
RC=$?

echo "$REPORT" | grep -vE '^__(MODE|NOCHANGE|CHANGED|WARN)__' | sed '/^$/N;/^\n$/D' 2>/dev/null || echo "$REPORT" | grep -vE '^__(MODE|NOCHANGE|CHANGED|WARN)__'
echo "$REPORT" | grep '^__WARN__' | sed 's/^__WARN__ /WARNING: /'

if [ $RC -ne 0 ]; then
  exit $RC
fi

if echo "$REPORT" | grep -q '^__NOCHANGE__'; then
  echo "$REPORT" | grep '^__NOCHANGE__' | sed 's/^__NOCHANGE__ //'
  exit 0
fi

if echo "$REPORT" | grep -q '^__CHANGED__'; then
  echo
  echo "package.json rewritten for '$CMD' mode."
  if [ "$DO_INSTALL" = "1" ]; then
    echo "Running yarn install ..."
    ( cd "$APP_DIR" && yarn install )
    IRC=$?
    echo
    if [ "$CMD" = "local" ]; then
      echo "Next: verify wiring with  bash stack-check"
      echo "      (run ../../../pull-stack.sh first if it reports stale builds)"
    else
      echo "Next (npm mode): the versions in this script's table (see its NOTE)."
      [ "$APP" = mobile ] && echo "      For iOS also run:  cd ios && pod install"
    fi
    exit $IRC
  else
    echo "Next steps:"
    echo "  1. yarn install          # sync node_modules to the new mode"
    if [ "$CMD" = "local" ]; then
      echo "  2. bash stack-check      # confirm portal wiring + built targets"
    else
      echo "  2. cd ios && pod install # (iOS native deps)"
      echo "     Note: the 1.17 wave — cadre 1.17 requires optimystic ^1.15.0,"
      echo "     so those two always move together."
    fi
  fi
fi

exit 0
