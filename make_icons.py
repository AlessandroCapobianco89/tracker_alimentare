"""Genera icon-192.png e icon-512.png (solo libreria standard)."""
import struct, zlib

def png(size, path):
    c = size / 2
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if d < size * 0.28 and d > size * 0.18:      # anello bianco
                px = (255, 255, 255)
            elif d <= size * 0.18 and (x - c) > -size * 0.02 and (x - c) < size * 0.02:  # lancetta
                px = (255, 255, 255)
            else:
                px = (15, 118, 110)
            row += bytes(px)
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(t, d):
        b = t + d
        return struct.pack('>I', len(d)) + b + struct.pack('>I', zlib.crc32(b))
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

png(192, 'icon-192.png')
png(512, 'icon-512.png')
