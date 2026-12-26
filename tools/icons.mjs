// Original vector-node Bezier curve icon for svg-trace. Pure Node PNG encoder.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

// Distance from (x, y) to cubic Bezier curve via fine sampling.
function bezierDist(x, y, p0, p1, p2, p3) {
  let minD = Infinity;
  let px = p0[0], py = p0[1];
  const steps = 64;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const cx = mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0];
    const cy = mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1];
    const vx = cx - px, vy = cy - py;
    const lenSq = vx * vx + vy * vy || 1;
    let s = ((x - px) * vx + (y - py) * vy) / lenSq;
    s = s < 0 ? 0 : s > 1 ? 1 : s;
    const dx = x - (px + vx * s), dy = y - (py + vy * s);
    const d = Math.hypot(dx, dy);
    if (d < minD) minD = d;
    px = cx;
    py = cy;
  }
  return minD;
}

function segDist(x, y, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const lenSq = vx * vx + vy * vy || 1;
  let s = ((x - a[0]) * vx + (y - a[1]) * vy) / lenSq;
  s = s < 0 ? 0 : s > 1 ? 1 : s;
  return Math.hypot(x - (a[0] + vx * s), y - (a[1] + vy * s));
}

function lerpColor(bg, fg, alpha) {
  const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  return [
    Math.round(bg[0] + (fg[0] - bg[0]) * a),
    Math.round(bg[1] + (fg[1] - bg[1]) * a),
    Math.round(bg[2] + (fg[2] - bg[2]) * a)
  ];
}

const bg = [0x34, 0x57, 0x47];     // forest accent
const fg = [0xf5, 0xf3, 0xec];     // warm linen
const soft = [0xa8, 0xc2, 0xb4];   // subtle handle line

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const p0 = [0.22, 0.72];
  const p1 = [0.28, 0.24];
  const p2 = [0.72, 0.76];
  const p3 = [0.78, 0.28];
  const strokeW = 0.046;
  const handleW = 0.022;
  const aa = 1.6 / n;

  for (let y = 0; y < n; y++) {
    const ny = (y + 0.5) / n;
    const rowOff = y * (n * 3 + 1) + 1;
    for (let x = 0; x < n; x++) {
      const nx = (x + 0.5) / n;
      let col = bg;

      // Tangent handle guide lines
      const dH1 = segDist(nx, ny, p0, p1);
      const dH2 = segDist(nx, ny, p2, p3);
      const dHandle = Math.min(dH1, dH2);
      if (dHandle < handleW / 2 + aa) {
        col = lerpColor(col, soft, 1 - (dHandle - handleW / 2) / aa);
      }

      // Main Bezier curve
      const dCurve = bezierDist(nx, ny, p0, p1, p2, p3);
      if (dCurve < strokeW / 2 + aa) {
        col = lerpColor(col, fg, 1 - (dCurve - strokeW / 2) / aa);
      }

      // Handle control dots
      for (const h of [p1, p2]) {
        const dDot = Math.hypot(nx - h[0], ny - h[1]);
        const r = 0.048;
        if (dDot < r + aa) {
          col = lerpColor(col, soft, 1 - (dDot - r) / aa);
        }
        const ir = 0.024;
        if (dDot < ir + aa) {
          col = lerpColor(col, bg, 1 - (dDot - ir) / aa);
        }
      }

      // Anchor square nodes at endpoints
      for (const a of [p0, p3]) {
        const dBox = Math.max(Math.abs(nx - a[0]), Math.abs(ny - a[1]));
        const hs = 0.068;
        if (dBox < hs + aa) {
          col = lerpColor(col, fg, 1 - (dBox - hs) / aa);
        }
        const ihs = 0.036;
        if (dBox < ihs + aa) {
          col = lerpColor(col, bg, 1 - (dBox - ihs) / aa);
        }
      }

      const i = rowOff + x * 3;
      data[i] = col[0];
      data[i + 1] = col[1];
      data[i + 2] = col[2];
    }
  }

  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated icons/app-180.png, app-192.png, app-512.png');
