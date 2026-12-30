import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
/**
 * Genera los íconos PNG de la PWA (192, 512 y maskable 512) sin dependencias.
 * Uso: bun run scripts/generate-icons.ts
 */
import { deflateSync } from 'node:zlib';

function crc32(buf: Buffer): number {
  let crcTable = crc32.table;
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
    crc32.table = crcTable;
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}
// eslint-disable-next-line @typescript-eslint/no-namespace
namespace crc32 {
  export let table: Int32Array | undefined;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = y * (width * 4 + 1) + 1 + x * 4;
      raw[dst] = rgba[src];
      raw[dst + 1] = rgba[src + 1];
      raw[dst + 2] = rgba[src + 2];
      raw[dst + 3] = rgba[src + 3];
    }
  }
  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function drawIcon(size: number, maskable: boolean): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const radius = maskable ? size * 0.5 : size * 0.22;
  const bgStart = [16, 26, 48];
  const bgEnd = [42, 84, 220];

  const paint = (x: number, y: number, color: [number, number, number, number]) => {
    const i = (Math.floor(y) * size + Math.floor(x)) * 4;
    const a = color[3] / 255;
    rgba[i] = Math.round(lerp(rgba[i], color[0], a));
    rgba[i + 1] = Math.round(lerp(rgba[i + 1], color[1], a));
    rgba[i + 2] = Math.round(lerp(rgba[i + 2], color[2], a));
    rgba[i + 3] = Math.min(255, Math.round(rgba[i + 3] + 255 * a));
  };

  // Fondo (degradado dentro de la forma).
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      // Distancia a un rectángulo redondeado
      let inside = true;
      if (!maskable) {
        const rx = Math.max(Math.abs(dx) - (size * 0.5 - radius), 0);
        const ry = Math.max(Math.abs(dy) - (size * 0.5 - radius), 0);
        inside = Math.hypot(rx, ry) <= radius;
      }
      if (!inside) continue;
      const t = Math.max(0, Math.min(1, (x * 0.45 + y * 0.55) / size));
      const color: [number, number, number, number] = [
        Math.round(lerp(bgStart[0], bgEnd[0], t)),
        Math.round(lerp(bgStart[1], bgEnd[1], t)),
        Math.round(lerp(bgStart[2], bgEnd[2], t)),
        255,
      ];
      const i = (y * size + x) * 4;
      rgba[i] = color[0];
      rgba[i + 1] = color[1];
      rgba[i + 2] = color[2];
      rgba[i + 3] = 255;
    }
  }

  // Letra "K" estilizada en blanco.
  const kLeft = cx - size * 0.13;
  const kTop = cy - size * 0.22;
  const kBottom = cy + size * 0.22;
  const strokeW = size * 0.075;
  const white: [number, number, number, number] = [255, 255, 255, 255];
  const cyan: [number, number, number, number] = [143, 196, 255, 255];

  for (let y = Math.floor(kTop); y <= kBottom; y++) {
    for (let x = Math.floor(kLeft); x <= kLeft + strokeW; x++) paint(x, y, white);
  }
  // Diagonales
  const diagLen = (kBottom - kTop) / 2;
  for (let t = 0; t <= 1; t += 1 / (size * 1.5)) {
    const y = lerp(kTop, cy, t);
    const x = lerp(kLeft + strokeW, kLeft + strokeW + diagLen * 0.85, t);
    for (let w = 0; w < strokeW; w++) {
      for (let h = 0; h < strokeW; h++) {
        paint(x + w, y + h - strokeW / 2, cyan);
      }
    }
    const y2 = lerp(cy, kBottom, t);
    const x2 = lerp(kLeft + strokeW, kLeft + strokeW + diagLen * 0.95, t);
    for (let w = 0; w < strokeW; w++) {
      for (let h = 0; h < strokeW; h++) {
        paint(x2 + w, y2 + h - strokeW / 2, white);
      }
    }
  }

  return rgba;
}

const outDir = join(process.cwd(), 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const targets: { file: string; size: number; maskable: boolean }[] = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
];

for (const target of targets) {
  const png = encodePng(target.size, target.size, drawIcon(target.size, target.maskable));
  const path = join(outDir, target.file);
  writeFileSync(path, png);
  console.log(`Icono generado: ${path} (${(png.byteLength / 1024).toFixed(1)} KB)`);
}
