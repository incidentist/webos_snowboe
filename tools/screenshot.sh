#!/bin/sh
# Grab the TouchPad screen to a PNG: tools/screenshot.sh out.png
# fb1 is 1024 wide, 32bpp BGRA, triple-buffered (1024x2304); the visible page is chosen by yoffset.
set -e
OUT=${1:-screen.png}
TMP=$(mktemp -d)
echo 'cat /sys/class/graphics/fb1/pan 2>/dev/null; cat /dev/fb1' | novacom run file:///bin/sh > $TMP/raw || true
python3 - "$TMP/raw" "$OUT" <<'PY'
import sys, struct, zlib
data = open(sys.argv[1], "rb").read()
nl = data.find(b"\n")
yoff = 0
if 0 < nl < 20 and b"," in data[:nl]:
    yoff = int(data[:nl].split(b",")[1]); data = data[nl+1:]
W, H = 1024, 768
best = None
pages = [yoff] + [p for p in (0, 768, 1536) if p != yoff]
page = data[yoff*W*4:(yoff+H)*W*4]
rows = b"".join(b"\x00" + bytes(b for i in range(0, W*4, 4) for b in (page[y*W*4+i+2], page[y*W*4+i+1], page[y*W*4+i])) for y in range(H))
def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
open(sys.argv[2], "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
print("page yoffset", yoff)
PY
rm -rf $TMP
