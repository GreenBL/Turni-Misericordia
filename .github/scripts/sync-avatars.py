#!/usr/bin/env python3
"""Validate the public avatar catalog and materialize the backend allowlist in CI."""
import json
import pathlib
import re
import struct
import zlib

ROOT = pathlib.Path(__file__).resolve().parents[2]

def fail(message):
    raise ValueError(message)

def validate_png(path):
    if not path.is_file() or path.is_symlink():
        fail(f"Missing regular PNG: {path.name}")
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        fail(f"Invalid PNG signature: {path.name}")
    i, first, idat, ended = 8, True, False, False
    while i + 12 <= len(data):
        size = struct.unpack_from(">I", data, i)[0]
        if i + 12 + size > len(data):
            fail(f"Truncated PNG: {path.name}")
        kind = data[i+4:i+8]
        payload = data[i+8:i+8+size]
        crc = struct.unpack_from(">I", data, i+8+size)[0]
        if zlib.crc32(kind + payload) & 0xffffffff != crc:
            fail(f"PNG checksum error: {path.name}")
        if first:
            if kind != b"IHDR" or size != 13:
                fail(f"Missing PNG header: {path.name}")
            w, h = struct.unpack_from(">II", payload)
            if w < 1 or h < 1:
                fail(f"Invalid PNG dimensions: {path.name}")
            first = False
        if kind == b"IDAT":
            idat = True
        i += size + 12
        if kind == b"IEND":
            if size or i != len(data):
                fail(f"Invalid PNG end: {path.name}")
            ended = True
            break
    if not idat or not ended:
        fail(f"Incomplete PNG: {path.name}")

def catalog(root):
    directory = root / "avatars"
    data = json.loads((directory / "catalog.json").read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("avatars"), list):
        fail("catalog.json must contain an avatars array")
    levels = {"initial": 1}
    images = set()
    for entry in data["avatars"]:
        if not isinstance(entry, dict):
            fail("Every avatar must be an object")
        key, name, level, image = (entry.get(k) for k in ("id", "name", "level", "file"))
        if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9_-]{1,48}", key) or key in levels or key in {"__proto__", "constructor", "prototype"}:
            fail(f"Invalid, reserved or duplicate ID: {key!r}")
        if not isinstance(name, str) or not name.strip() or len(name.encode("utf-16-le")) // 2 > 60:
            fail(f"Invalid name for {key}")
        if type(level) is not int or not 1 <= level <= 100:
            fail(f"Invalid level for {key}: expected 1–100")
        if not isinstance(image, str) or not re.fullmatch(r"[a-zA-Z0-9_-]+\.png", image, re.IGNORECASE | re.ASCII):
            fail(f"Invalid PNG filename for {key}")
        if image not in images:
            validate_png(directory / image)
            images.add(image)
        levels[key] = level
    return levels, images

def sync(root):
    levels, images = catalog(root)
    path = root / "backend" / "Avatar.gs"
    source = path.read_text(encoding="utf-8")
    output, count = re.subn(
        r"(?m)^const AVATAR_LEVELS_=\{[^\n]*\};$",
        lambda _: "const AVATAR_LEVELS_=" + json.dumps(levels, ensure_ascii=True, separators=(",", ":")) + ";",
        source,
    )
    if count != 1:
        fail("Could not locate exactly one AVATAR_LEVELS_ declaration")
    if output != source:
        path.write_text(output, encoding="utf-8")
    print(f"Validated {len(levels)-1} avatars / {len(images)} PNG files; generated backend allowlist.")

if __name__ == "__main__":
    try:
        sync(ROOT)
    except (OSError, ValueError, UnicodeError, struct.error) as error:
        raise SystemExit(f"Avatar catalog validation failed: {error}") from None
