"""生成扩展图标（16/32/48/128）。用法：python tools/make_icons.py"""

import struct
import zlib
import os

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'icons')
os.makedirs(OUT, exist_ok=True)

BG = (83, 74, 183)      # #534AB7
FG = (255, 255, 255)
SS = 4                  # supersampling


def rounded_rect(x, y, w, h, r):
    def inside(px, py):
        cx = min(max(px, x + r), x + w - r)
        cy = min(max(py, y + r), y + h - r)
        dx = px - cx
        dy = py - cy
        return dx * dx + dy * dy <= r * r
    return inside


def draw(size):
    n = size * SS
    px = bytearray(n * n * 4)
    rr = rounded_rect(0.0, 0.0, float(n), float(n), n * 0.24)
    cx = n * 0.5
    cy_head = n * 0.40
    r_head = n * 0.125
    stem_top = n * 0.44
    stem_bot = n * 0.70

    for y in range(n):
        for x in range(n):
            i = (y * n + x) * 4
            if not rr(x + 0.5, y + 0.5):
                continue
            color = BG
            # 钥匙孔：圆头 + 下收的柄
            dx = x + 0.5 - cx
            dy = y + 0.5 - cy_head
            if dx * dx + dy * dy <= r_head * r_head:
                color = FG
            elif stem_top <= y + 0.5 <= stem_bot:
                t = (y + 0.5 - stem_top) / (stem_bot - stem_top)
                half = n * (0.038 + 0.030 * t)
                if abs(dx) <= half:
                    color = FG
            px[i] = color[0]
            px[i + 1] = color[1]
            px[i + 2] = color[2]
            px[i + 3] = 255

    # 下采样
    out = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    si = ((y * SS + sy) * n + (x * SS + sx)) * 4
                    aa = px[si + 3]
                    r += px[si] * aa
                    g += px[si + 1] * aa
                    b += px[si + 2] * aa
                    a += aa
            oi = (y * size + x) * 4
            if a:
                out[oi] = r // a
                out[oi + 1] = g // a
                out[oi + 2] = b // a
            out[oi + 3] = a // (SS * SS)
    return bytes(out)


def write_png(path, size, rgba):
    raw = b''.join(b'\x00' + rgba[y * size * 4:(y + 1) * size * 4] for y in range(size))

    def chunk(tag, data):
        return (
            struct.pack('>I', len(data))
            + tag
            + data
            + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(raw, 9))
    png += chunk(b'IEND', b'')
    with open(path, 'wb') as fh:
        fh.write(png)


for s in (16, 32, 48, 128):
    write_png(os.path.join(OUT, 'icon%d.png' % s), s, draw(s))
    print('icon%d.png' % s)
