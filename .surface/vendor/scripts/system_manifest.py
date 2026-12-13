#!/usr/bin/env python3
"""Writes or checks system/MANIFEST.json: every file of the system kit with its SHA-256 and size.

A host that vendors the kit carries this manifest with it, so the host's own checks, and anyone else,
can tell that the kit on that host is byte for byte the kit published here.

  python3 scripts/system_manifest.py            write the manifest
  python3 scripts/system_manifest.py --check    fail if the manifest is not current
  python3 scripts/system_manifest.py --check DIR   check a vendored copy at DIR against its own manifest
"""
from __future__ import annotations
import hashlib
import json
import sys
from pathlib import Path

NAME = "MANIFEST.json"

def build(root: Path) -> dict:
    files = []
    for path in sorted(p for p in root.rglob("*") if p.is_file() and p.name != NAME):
        data = path.read_bytes()
        files.append({"path": path.relative_to(root).as_posix(), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
    return {
        "schema": "verifrax.system-kit.v1",
        "source_repository": "Verifrax/VERIFRAX-SURFACE",
        "source_path": "system/",
        "rule": "Byte-identical copies. Change the kit in VERIFRAX-SURFACE, then sync again. A host never edits these files.",
        "files": files,
    }

def render(manifest: dict) -> str:
    return json.dumps(manifest, indent=2) + "\n"

def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check = "--check" in sys.argv[1:]
    root = Path(args[0]).resolve() if args else Path(__file__).resolve().parent.parent / "system"
    if not root.is_dir():
        print(f"missing system kit: {root}")
        return 1
    current = render(build(root))
    target = root / NAME
    if not check:
        target.write_text(current, encoding="utf-8")
        print(f"wrote {target} ({len(json.loads(current)['files'])} files)")
        return 0
    if not target.is_file():
        print(f"missing {target}")
        return 1
    if target.read_text(encoding="utf-8") != current:
        stored = {f["path"]: f["sha256"] for f in json.loads(target.read_text(encoding="utf-8")).get("files", [])}
        actual = {f["path"]: f["sha256"] for f in json.loads(current)["files"]}
        for path in sorted(set(stored) | set(actual)):
            if stored.get(path) != actual.get(path):
                print(f"differs: {path}")
        print("the system kit does not match its manifest")
        return 1
    print(f"system kit matches its manifest ({len(json.loads(current)['files'])} files)")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
