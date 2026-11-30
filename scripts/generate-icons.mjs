/**
 * Gera todos os ícones PNG do PWA sem dependências externas.
 *
 * Estratégia: desenha em um canvas RGBA em ponto flutuante (com supersampling
 * 4x para suavizar as bordas) e codifica o PNG manualmente com zlib.
 * Assim o projeto não precisa de sharp / canvas / ImageMagick.
 *
 * Uso: npm run icons
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.join(import.meta.dirname, '..', 'public', 'icons');
const SS = 4; // fator de supersampling

/* --------------------------------------------------------------------------
 * Codificador PNG (RGBA, 8 bits por canal)
 * ------------------------------------------------------------------------ */

let crcTable = null;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

function crc32(buffer) {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = table[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtro "none"
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // profundidade
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compressão
  ihdr[11] = 0; // filtro
  ihdr[12] = 0; // entrelaçado

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* --------------------------------------------------------------------------
 * Canvas RGBA pré-multiplicado (0..1) e primitivas de desenho
 * ------------------------------------------------------------------------ */

function createCanvas(size) {
  return { size, data: new Float32Array(size * size * 4) };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp255(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** colors são arrays [r, g, b] em 0..1 */
function blendPixel(canvas, x, y, color, alpha) {
  if (alpha <= 0) return;
  const i = (y * canvas.size + x) * 4;
  const d = canvas.data;
  const inv = 1 - alpha;
  d[i] = color[0] * alpha + d[i] * inv;
  d[i + 1] = color[1] * alpha + d[i + 1] * inv;
  d[i + 2] = color[2] * alpha + d[i + 2] * inv;
  d[i + 3] = alpha + d[i + 3] * inv;
}

function resolveColor(color, x, y) {
  return typeof color === 'function' ? color(x, y) : color;
}

function fillRoundedRect(canvas, x, y, w, h, radius, color, alpha = 1) {
  const x0 = Math.max(0, Math.floor(x));
  const x1 = Math.min(canvas.size, Math.ceil(x + w));
  const y0 = Math.max(0, Math.floor(y));
  const y1 = Math.min(canvas.size, Math.ceil(y + h));
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));

  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const cx = Math.min(Math.max(px + 0.5, x + r), x + w - r);
      const cy = Math.min(Math.max(py + 0.5, y + r), y + h - r);
      const dx = px + 0.5 - cx;
      const dy = py + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) {
        blendPixel(canvas, px, py, resolveColor(color, px, py), alpha);
      }
    }
  }
}

function fillCircle(canvas, cx, cy, radius, color, alpha = 1) {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(canvas.size, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(canvas.size, Math.ceil(cy + radius));
  const r2 = radius * radius;

  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const dx = px + 0.5 - cx;
      const dy = py + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) {
        blendPixel(canvas, px, py, resolveColor(color, px, py), alpha);
      }
    }
  }
}

function downsample(canvas, factor) {
  const size = Math.round(canvas.size / factor);
  const out = new Float32Array(size * size * 4);
  const total = factor * factor;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < factor; sy++) {
        const row = (y * factor + sy) * canvas.size;
        for (let sx = 0; sx < factor; sx++) {
          const i = (row + x * factor + sx) * 4;
          r += canvas.data[i];
          g += canvas.data[i + 1];
          b += canvas.data[i + 2];
          a += canvas.data[i + 3];
        }
      }
      const o = (y * size + x) * 4;
      out[o] = r / total;
      out[o + 1] = g / total;
      out[o + 2] = b / total;
      out[o + 3] = a / total;
    }
  }

  return { size, data: out };
}

function toRgba(canvas) {
  const { size, data } = canvas;
  const out = new Uint8Array(size * size * 4);

  for (let i = 0; i < size * size * 4; i += 4) {
    const alpha = data[i + 3];
    if (alpha <= 0.0001) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }
    out[i] = clamp255((data[i] / alpha) * 255);
    out[i + 1] = clamp255((data[i + 1] / alpha) * 255);
    out[i + 2] = clamp255((data[i + 2] / alpha) * 255);
    out[i + 3] = clamp255(alpha * 255);
  }

  return out;
}

/* --------------------------------------------------------------------------
 * Desenho do ícone
 * ------------------------------------------------------------------------ */

const GRADIENT_TOP = [0x63 / 255, 0x66 / 255, 0xf1 / 255]; // indigo
const GRADIENT_BOTTOM = [0x8b / 255, 0x5c / 255, 0xf6 / 255]; // violeta
const WHITE = [1, 1, 1];
const CORAL = [0xe1 / 255, 0x1d / 255, 0x48 / 255];
const LINE = [0xc9 / 255, 0xce / 255, 0xe6 / 255];

/**
 * Desenha o ícone: fundo em gradiente, duas folhas de papel sobrepostas
 * (a de trás semitransparente) e um selo coral com um "+" (juntar).
 */
function drawIcon(size, { rounded = true, contentScale = 1 } = {}) {
  const S = size * SS;
  const canvas = createCanvas(S);

  // Fundo (quadrado arredondado ou sangrado, para ícones maskable/iOS)
  const radius = rounded ? S * 0.225 : 0;
  fillRoundedRect(canvas, 0, 0, S, S, radius, (px, py) => {
    const t = (px / S) * 0.45 + (py / S) * 0.55;
    return [
      lerp(GRADIENT_TOP[0], GRADIENT_BOTTOM[0], t),
      lerp(GRADIENT_TOP[1], GRADIENT_BOTTOM[1], t),
      lerp(GRADIENT_TOP[2], GRADIENT_BOTTOM[2], t),
    ];
  });

  // Transformações das coordenadas normalizadas (0..1) para pixels
  const origin = (S - S * contentScale) / 2;
  const X = (value) => origin + value * S * contentScale;
  const L = (value) => value * S * contentScale;

  // Folha de trás
  fillRoundedRect(canvas, X(0.375), X(0.205), L(0.29), L(0.46), L(0.03), WHITE, 0.48);

  // Folha da frente
  fillRoundedRect(canvas, X(0.27), X(0.29), L(0.35), L(0.53), L(0.035), WHITE, 0.98);

  // Cabeçalho coral da folha (cantos superiores arredondados)
  fillRoundedRect(canvas, X(0.27), X(0.29), L(0.35), L(0.11), L(0.035), CORAL, 1);
  fillRoundedRect(canvas, X(0.27), X(0.34), L(0.35), L(0.06), 0, CORAL, 1);

  // Linhas de texto
  const lines = [
    [0.50, 0.23],
    [0.565, 0.19],
    [0.63, 0.23],
  ];
  for (const [y, w] of lines) {
    fillRoundedRect(canvas, X(0.325), X(y), L(w), L(0.024), L(0.012), LINE, 1);
  }

  // Selo com "+" para representar a união
  fillCircle(canvas, X(0.72), X(0.72), L(0.175), WHITE, 1);
  fillCircle(canvas, X(0.72), X(0.72), L(0.142), CORAL, 1);
  fillRoundedRect(canvas, X(0.645), X(0.7), L(0.15), L(0.042), L(0.021), WHITE, 1);
  fillRoundedRect(canvas, X(0.699), X(0.646), L(0.042), L(0.15), L(0.021), WHITE, 1);

  return downsample(canvas, SS);
}

/* --------------------------------------------------------------------------
 * Saída
 * ------------------------------------------------------------------------ */

const VARIANTS = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-maskable-512.png', size: 512, rounded: false, contentScale: 0.8 },
  { file: 'apple-touch-icon.png', size: 180, rounded: false },
  { file: 'favicon-96.png', size: 96 },
  { file: 'favicon-32.png', size: 32 },
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  for (const variant of VARIANTS) {
    const { size, ...options } = variant;
    const image = drawIcon(size, options);
    const png = encodePng(image.size, image.size, toRgba(image));
    await writeFile(path.join(OUT_DIR, variant.file), png);
    console.log(`[icons] ${variant.file} (${image.size}x${image.size}, ${(png.length / 1024).toFixed(1)} KB)`);
  }
}

main().catch((error) => {
  console.error('[icons] Falha:', error);
  process.exitCode = 1;
});
