#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

fail=0

echo "[SURFACE_VALIDATE]"

for f in \
  "$ROOT/README.md" \
  "$ROOT/COPY_RULES.md" \
  "$ROOT/INTEGRATION_RULES.md" \
  "$ROOT/tokens/tokens.css" \
  "$ROOT/shell/base.css" \
  "$ROOT/templates/root.html" \
  "$ROOT/templates/reference.html" \
  "$ROOT/templates/tool.html" \
  "$ROOT/templates/status.html"
do
  if [ -f "$f" ]; then
    echo "OK   ${f#$ROOT/}"
  else
    echo "FAIL ${f#$ROOT/} :: missing"
    fail=1
  fi
done

for f in "$ROOT"/host-profiles/*.json; do
  python3 - <<PY "$f" >/dev/null || { echo "FAIL ${f#$ROOT/} :: invalid json"; fail=1; }
import json, pathlib, sys
json.loads(pathlib.Path(sys.argv[1]).read_text())
PY
  echo "OK   ${f#$ROOT/}"
done

grep -q "VERIFRAX-SURFACE controls form." "$ROOT/README.md" || { echo "FAIL README.md :: missing form-control rule"; fail=1; }
grep -qi "host-owning repositories control function and content" "$ROOT/README.md" || { echo "FAIL README.md :: missing function-control rule"; fail=1; }

# The system kit: the one world, the shell around it and the parts a host instrument is built from.
for f in \
  "$ROOT/system/system.js" \
  "$ROOT/system/system.css" \
  "$ROOT/system/instrument.html" \
  "$ROOT/system/VENDORED.json" \
  "$ROOT/system/MANIFEST.json" \
  "$ROOT/system/assets/scene.js" \
  "$ROOT/system/vendor/three.module.min.js" \
  "$ROOT/system/data/verifrax-observatory.json" \
  "$ROOT/scripts/check-system.mjs" \
  "$ROOT/scripts/system_manifest.py"
do
  if [ -f "$f" ]; then
    echo "OK   ${f#$ROOT/}"
  else
    echo "FAIL ${f#$ROOT/} :: missing"
    fail=1
  fi
done

python3 "$ROOT/scripts/system_manifest.py" --check || { echo "FAIL system/MANIFEST.json :: the kit does not match its manifest"; fail=1; }

python3 - "$ROOT" <<'PY' || { echo "FAIL system/VENDORED.json :: a world file is not the pinned one"; fail=1; }
import hashlib, json, pathlib, sys
root = pathlib.Path(sys.argv[1]) / "system"
pins = json.loads((root / "VENDORED.json").read_text())
assert pins["source_repository"] == "Verifrax/VERIFRAX-WWW" and len(pins["source_commit"]) == 40
for entry in pins["files"]:
    data = (root / entry["path"]).read_bytes()
    assert hashlib.sha256(data).hexdigest() == entry["sha256"] and len(data) == entry["bytes"], entry["path"]
PY

if command -v node >/dev/null 2>&1; then
  node --check "$ROOT/system/system.js" || { echo "FAIL system/system.js :: does not parse"; fail=1; }
  node --check "$ROOT/scripts/check-system.mjs" || { echo "FAIL scripts/check-system.mjs :: does not parse"; fail=1; }
fi

grep -q "{{title}}" "$ROOT/system/instrument.html" || { echo "FAIL system/instrument.html :: the skeleton lost its title slot"; fail=1; }

if [ "$fail" -eq 0 ]; then
  echo "[SURFACE_VALIDATE_OK]"
else
  echo "[SURFACE_VALIDATE_FAIL]"
  exit 1
fi
