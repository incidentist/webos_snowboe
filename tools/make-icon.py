# Draw app/icon.png (64x64): a speaker dot with sound arcs on a dark rounded tile. No dependencies.
import struct, zlib, sys, math
W = H = 64
def inside_round(x, y, r=12):
    cx = min(max(x, r), W - 1 - r); cy = min(max(y, r), H - 1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
rows = []
for y in range(H):
    row = b"\x00"
    for x in range(W):
        px = (0, 0, 0, 0)
        if inside_round(x, y):
            px = (20, 20, 22, 255)
            d = math.hypot(x - 18, y - 32); a = abs(math.atan2(y - 32, x - 18))
            if d <= 6 or (a < 0.8 and any(abs(d - r) <= 2.2 for r in (16, 26, 36))):
                px = (245, 245, 245, 255)
        row += bytes(px)
    rows.append(row)
def chunk(t, d):
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
open(sys.argv[1], "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
    + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b""))
