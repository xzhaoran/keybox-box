#!/usr/bin/env python3
"""Build the flashable Keybox Box module ZIP with deterministic permissions."""
from __future__ import annotations

import hashlib
import os
import stat
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "module"
DIST = ROOT / "dist"
VERSION = "v1.2.0"
ZIP_PATH = DIST / f"keybox-box-{VERSION}.zip"
EXECUTABLES = {
    "action.sh",
    "customize.sh",
    "uninstall.sh",
    "bin/keyboxctl",
}


def main() -> int:
    if not (MODULE / "module.prop").is_file():
        raise SystemExit("module/module.prop not found")
    DIST.mkdir(parents=True, exist_ok=True)
    files = sorted(p for p in MODULE.rglob("*") if p.is_file())
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in files:
            rel = file.relative_to(MODULE).as_posix()
            info = zipfile.ZipInfo(rel, date_time=time.localtime(file.stat().st_mtime)[:6])
            info.create_system = 3  # Unix, so external_attr modes are honored by unzip.
            mode = 0o755 if rel in EXECUTABLES else 0o644
            info.external_attr = (stat.S_IFREG | mode) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            info.flag_bits |= 0x800  # UTF-8 names, though all module entries are ASCII.
            archive.writestr(info, file.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(ZIP_PATH) as archive:
        bad = archive.testzip()
        if bad:
            raise SystemExit(f"CRC failure: {bad}")
        names = archive.namelist()
        if "module.prop" not in names or any(name.startswith("/") or ".." in name.split("/") for name in names):
            raise SystemExit("unsafe or malformed archive layout")
        if len(names) != len(set(names)):
            raise SystemExit("duplicate entries in archive")
        if "tests/shell.test.sh" in names or any(name.startswith("tests/") for name in names):
            raise SystemExit("tests must not be shipped in module ZIP")
        print(f"Built {ZIP_PATH.name}: {len(names)} files, {ZIP_PATH.stat().st_size} bytes")
        for name in names:
            mode = (archive.getinfo(name).external_attr >> 16) & 0o777
            print(f"  {mode:04o}  {name}")
    digest = hashlib.sha256(ZIP_PATH.read_bytes()).hexdigest()
    (DIST / "SHA256SUMS.txt").write_text(f"{digest}  {ZIP_PATH.name}\n", encoding="ascii")
    print(f"SHA-256 {digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
