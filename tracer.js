'use strict';

// Pure local raster-to-SVG vectorization engine (zero dependencies).
// Pipeline: grayscale composite -> optional blur/denoise -> binary mask ->
// exact manifold crack-following contours -> signed-area speckle/pinhole filter ->
// corner-preserving smoothing -> closed-loop RDP simplification ->
// cubic Bezier fitting with sharp-corner preservation -> compact SVG output.

(function (global) {
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function formatNum(n) {
    const r = Math.round(n * 10) / 10;
    if (Object.is(r, -0) || r === 0) return '0';
    return Number.isInteger(r) ? String(r) : r.toFixed(1).replace(/\.0$/, '');
  }

  function computeGrayscale(rgba, width, height) {
    const count = width * height;
    const gray = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const idx = i * 4;
      const a = rgba[idx + 3] / 255;
      // Composite transparent pixels over crisp white so alpha PNGs trace cleanly.
      const r = rgba[idx] * a + 255 * (1 - a);
      const g = rgba[idx + 1] * a + 255 * (1 - a);
      const b = rgba[idx + 2] * a + 255 * (1 - a);
      gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
    return gray;
  }

  // Otsu automatic thresholding (0..255).
  function otsuThreshold(gray) {
    const hist = new Uint32Array(256);
    const total = gray.length;
    if (!total) return 128;
    let sum = 0;
    for (let i = 0; i < total; i++) {
      const v = clamp(Math.round(gray[i]), 0, 255);
      hist[v]++;
      sum += v;
    }
    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let threshold = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) {
        maxVar = between;
        threshold = t;
      }
    }
    return threshold;
  }

  function boxBlurGray(gray, width, height, radius) {
    if (radius <= 0) return gray;
    const tmp = new Float32Array(gray.length);
    const out = new Float32Array(gray.length);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let cnt = 0;
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        for (let k = x0; k <= x1; k++) {
          sum += gray[row + k];
          cnt++;
        }
        tmp[row + x] = sum / cnt;
      }
    }
    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let cnt = 0;
        for (let k = y0; k <= y1; k++) {
          sum += tmp[k * width + x];
          cnt++;
        }
        out[y * width + x] = sum / cnt;
      }
    }
    return out;
  }

  // Build padded binary mask: dimensions (w + 2) x (h + 2), outer ring guaranteed 0.
  function buildMask(gray, width, height, threshold, invert, smooth) {
    const pw = width + 2;
    const ph = height + 2;
    const blurR = smooth >= 4 ? 2 : smooth >= 2 ? 1 : 0;
    const lum = blurR > 0 ? boxBlurGray(gray, width, height, blurR) : gray;
    const mask = new Uint8Array(pw * ph);
    for (let y = 0; y < height; y++) {
      const sRow = y * width;
      const dRow = (y + 1) * pw;
      for (let x = 0; x < width; x++) {
        const dark = lum[sRow + x] <= threshold;
        mask[dRow + x + 1] = invert ? (dark ? 0 : 1) : (dark ? 1 : 0);
      }
    }
    if (smooth >= 3) {
      // Gentle 3x3 majority filter to suppress single-pixel JPEG tooth.
      const copy = mask.slice();
      for (let y = 1; y <= height; y++) {
        for (let x = 1; x <= width; x++) {
          let sum = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const r = (y + dy) * pw + x;
            sum += copy[r - 1] + copy[r] + copy[r + 1];
          }
          if (sum >= 6) mask[y * pw + x] = 1;
          else if (sum <= 3) mask[y * pw + x] = 0;
        }
      }
    }
    return { mask, pw, ph };
  }

  // Extract directed crack-following loops keeping ink (1) strictly on the right (screen y-down).
  // Outer loops are CW (positive signed area), hole loops are CCW (negative signed area).
  function extractContours(mask, pw, ph) {
    const maxV = (pw + 1) * (ph + 1);
    const vKey = (vx, vy) => vy * (pw + 1) + vx;
    // Direction codes: 0=East(+1,0), 1=South(0,+1), 2=West(-1,0), 3=North(0,-1)
    const dx = [1, 0, -1, 0];
    const dy = [0, 1, 0, -1];
    // Outgoing edges stored by vertex: packed bitmask per vertex + edge lookup
    const outDirs = new Uint8Array(maxV);
    const edgeCountEstimate = [];

    const hasEdge = (x, y, dir) => {
      if (dir === 0) return y > 0 && y < ph && mask[(y) * pw + x] === 1 && mask[(y - 1) * pw + x] === 0;
      if (dir === 1) return x > 0 && x < pw && mask[y * pw + (x - 1)] === 1 && mask[y * pw + x] === 0;
      if (dir === 2) return x > 0 && y < ph && mask[y * pw + (x - 1)] === 0 && y > 0 && mask[(y - 1) * pw + (x - 1)] === 1;
      if (dir === 3) return x > 0 && x < pw && y > 0 && mask[(y - 1) * pw + x] === 1 && mask[(y - 1) * pw + (x - 1)] === 0;
      return false;
    };

    // Build exact directed boundary edges directly from every ink pixel (x,y).
    // Ink right-hand rule (y down):
    //   top edge (y, x -> x+1) if neighbor (x, y-1) == 0    -> dir 0 from (x, y)
    //   right edge (x+1, y -> y+1) if neighbor (x+1, y) == 0 -> dir 1 from (x+1, y)
    //   bottom edge (y+1, x+1 -> x) if neighbor (x, y+1) == 0 -> dir 2 from (x+1, y+1)
    //   left edge (x, y+1 -> y) if neighbor (x-1, y) == 0   -> dir 3 from (x, y+1)
    for (let y = 1; y < ph - 1; y++) {
      const row = y * pw;
      for (let x = 1; x < pw - 1; x++) {
        if (!mask[row + x]) continue;
        if (!mask[row - pw + x]) outDirs[vKey(x, y)] |= 1;
        if (!mask[row + x + 1]) outDirs[vKey(x + 1, y)] |= 2;
        if (!mask[row + pw + x]) outDirs[vKey(x + 1, y + 1)] |= 4;
        if (!mask[row + x - 1]) outDirs[vKey(x, y + 1)] |= 8;
      }
    }

    // Saddle disambiguation: prefer turning RIGHT (+1 mod 4) to keep diagonally touching
    // ink corners separated into clean non-self-intersecting loops.
    const nextDirOrder = dir => [(dir + 1) & 3, dir, (dir + 3) & 3];
    const loops = [];
    void hasEdge;
    void edgeCountEstimate;

    for (let vy = 1; vy < ph; vy++) {
      const row = vy * (pw + 1);
      for (let vx = 1; vx < pw; vx++) {
        let bits = outDirs[row + vx];
        while (bits) {
          let startDir = 0;
          if (bits & 1) startDir = 0;
          else if (bits & 2) startDir = 1;
          else if (bits & 4) startDir = 2;
          else startDir = 3;

          const pts = [];
          let cx = vx;
          let cy = vy;
          let dir = startDir;
          let guard = 0;
          const maxSteps = pw * ph * 4;
          while (guard++ < maxSteps) {
            const k = vKey(cx, cy);
            const bit = 1 << dir;
            if (!(outDirs[k] & bit)) break;
            outDirs[k] &= ~bit;
            // Shift back by -1 so original pixel (0,0) spans [0,1]x[0,1].
            pts.push([cx - 1, cy - 1]);
            cx += dx[dir];
            cy += dy[dir];
            if (cx === vx && cy === vy && dir === startDir) break;
            const nk = vKey(cx, cy);
            const avail = outDirs[nk];
            if (!avail) break;
            const prefs = nextDirOrder(dir);
            let picked = -1;
            for (let i = 0; i < prefs.length; i++) {
              if (avail & (1 << prefs[i])) {
                picked = prefs[i];
                break;
              }
            }
            if (picked < 0) break;
            dir = picked;
          }
          if (pts.length >= 4) {
            loops.push(removeCollinear(pts));
          }
          bits = outDirs[row + vx];
        }
      }
    }
    return loops;
  }

  function removeCollinear(pts) {
    const n = pts.length;
    if (n <= 4) return pts;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n];
      const b = pts[i];
      const c = pts[(i + 1) % n];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (cross !== 0) out.push(b);
    }
    return out.length >= 3 ? out : pts;
  }

  function signedArea(pts) {
    let sum = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      sum += a[0] * b[1] - b[0] * a[1];
    }
    return sum * 0.5;
  }

  // Corner-preserving Laplacian smoothing for closed polygons.
  function smoothContour(pts, iterations, sharpCos) {
    let cur = pts;
    const n = cur.length;
    if (n < 5 || iterations <= 0) return cur;
    for (let it = 0; it < iterations; it++) {
      const next = new Array(n);
      for (let i = 0; i < n; i++) {
        const prev = cur[(i - 1 + n) % n];
        const p = cur[i];
        const nxt = cur[(i + 1) % n];
        const v1x = p[0] - prev[0];
        const v1y = p[1] - prev[1];
        const v2x = nxt[0] - p[0];
        const v2y = nxt[1] - p[1];
        const l1 = Math.hypot(v1x, v1y);
        const l2 = Math.hypot(v2x, v2y);
        let weight = 0.5;
        if (l1 > 0 && l2 > 0) {
          const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
          // Pin crisp corners so geometric shapes and seals stay sharp across iterations.
          if (cos < sharpCos) weight = 0;
        }
        const mx = (prev[0] + nxt[0]) * 0.5;
        const my = (prev[1] + nxt[1]) * 0.5;
        next[i] = [p[0] + (mx - p[0]) * weight, p[1] + (my - p[1]) * weight];
      }
      cur = next;
    }
    return cur;
  }

  function pointToSegmentDistSq(p, a, b) {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const lenSq = abx * abx + aby * aby;
    if (lenSq === 0) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
    let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / lenSq;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = p[0] - (a[0] + t * abx);
    const dy = p[1] - (a[1] + t * aby);
    return dx * dx + dy * dy;
  }

  function rdpOpen(pts, tolSq) {
    const n = pts.length;
    if (n <= 2) return pts.slice();
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [lo, hi] = stack.pop();
      let maxD = -1;
      let idx = -1;
      const a = pts[lo];
      const b = pts[hi];
      for (let i = lo + 1; i < hi; i++) {
        const d = pointToSegmentDistSq(pts[i], a, b);
        if (d > maxD) {
          maxD = d;
          idx = i;
        }
      }
      if (maxD > tolSq && idx !== -1) {
        keep[idx] = 1;
        stack.push([lo, idx], [idx, hi]);
      }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }

  // Split closed loop at its farthest opposite pair to avoid artificial seam kinks.
  function simplifyClosed(pts, tolerance) {
    const n = pts.length;
    if (tolerance <= 0 || n <= 6) return pts;
    const tolSq = tolerance * tolerance;
    let iA = 0;
    let iB = Math.floor(n / 2);
    let maxDist = -1;
    const p0 = pts[0];
    for (let i = 1; i < n; i++) {
      const d = (pts[i][0] - p0[0]) ** 2 + (pts[i][1] - p0[1]) ** 2;
      if (d > maxDist) {
        maxDist = d;
        iA = i;
      }
    }
    maxDist = -1;
    const pA = pts[iA];
    for (let i = 0; i < n; i++) {
      if (i === iA) continue;
      const d = (pts[i][0] - pA[0]) ** 2 + (pts[i][1] - pA[1]) ** 2;
      if (d > maxDist) {
        maxDist = d;
        iB = i;
      }
    }
    const first = [];
    for (let i = iA; ; i = (i + 1) % n) {
      first.push(pts[i]);
      if (i === iB) break;
    }
    const second = [];
    for (let i = iB; ; i = (i + 1) % n) {
      second.push(pts[i]);
      if (i === iA) break;
    }
    const s1 = rdpOpen(first, tolSq);
    const s2 = rdpOpen(second, tolSq);
    const merged = s1.slice(0, -1).concat(s2.slice(0, -1));
    return merged.length >= 3 ? merged : pts.slice(0, 3);
  }

  // Convert closed loop to compact SVG path using corner-preserving Catmull-Rom cubic Beziers.
  function contourToPathData(pts, curveTension, cornerCos) {
    const n = pts.length;
    if (n < 3) return '';
    const isCorner = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const ax = p1[0] - p0[0];
      const ay = p1[1] - p0[1];
      const bx = p2[0] - p1[0];
      const by = p2[1] - p1[1];
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      if (la === 0 || lb === 0) {
        isCorner[i] = 1;
        continue;
      }
      const cos = (ax * bx + ay * by) / (la * lb);
      if (cos < cornerCos) isCorner[i] = 1;
    }

    let d = `M${formatNum(pts[0][0])} ${formatNum(pts[0][1])}`;
    if (curveTension <= 0) {
      for (let i = 1; i < n; i++) {
        d += `L${formatNum(pts[i][0])} ${formatNum(pts[i][1])}`;
      }
      return d + 'Z';
    }

    const scale = curveTension / 6;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      if (isCorner[i] && isCorner[(i + 1) % n]) {
        d += i === n - 1 ? 'Z' : `L${formatNum(p2[0])} ${formatNum(p2[1])}`;
        continue;
      }
      const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const maxHandle = segLen * 0.45;
      let t1x = isCorner[i] ? 0 : (p2[0] - p0[0]) * scale;
      let t1y = isCorner[i] ? 0 : (p2[1] - p0[1]) * scale;
      let t2x = isCorner[(i + 1) % n] ? 0 : (p3[0] - p1[0]) * scale;
      let t2y = isCorner[(i + 1) % n] ? 0 : (p3[1] - p1[1]) * scale;

      const l1 = Math.hypot(t1x, t1y);
      if (l1 > maxHandle && l1 > 0) {
        const f = maxHandle / l1;
        t1x *= f;
        t1y *= f;
      }
      const l2 = Math.hypot(t2x, t2y);
      if (l2 > maxHandle && l2 > 0) {
        const f = maxHandle / l2;
        t2x *= f;
        t2y *= f;
      }

      const cp1x = p1[0] + t1x;
      const cp1y = p1[1] + t1y;
      const cp2x = p2[0] - t2x;
      const cp2y = p2[1] - t2y;
      d += `C${formatNum(cp1x)} ${formatNum(cp1y)} ${formatNum(cp2x)} ${formatNum(cp2y)} ${formatNum(p2[0])} ${formatNum(p2[1])}`;
    }
    return d.endsWith('Z') ? d : d + 'Z';
  }

  function sanitizeColor(hex, fallback) {
    const s = String(hex ?? '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
  }

  function buildSvgString({ width, height, viewWidth, viewHeight, pathData, color, transparent, bgColor }) {
    const fill = sanitizeColor(color, '#1e2420');
    const bg = sanitizeColor(bgColor, '#ffffff');
    const bgRect = transparent ? '' : `<rect width="${formatNum(viewWidth)}" height="${formatNum(viewHeight)}" fill="${bg}"/>`;
    const body = pathData
      ? `<path d="${pathData}" fill="${fill}" fill-rule="evenodd"/>`
      : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${formatNum(viewWidth)} ${formatNum(viewHeight)}" width="${Math.round(width)}" height="${Math.round(height)}">${bgRect}${body}</svg>`;
  }

  function traceImageData(imageData, options = {}) {
    const width = imageData.width;
    const height = imageData.height;
    const outWidth = options.outputWidth || width;
    const outHeight = options.outputHeight || height;
    const gray = options.gray instanceof Float32Array ? options.gray : computeGrayscale(imageData.data, width, height);
    const threshold = clamp(Math.round(options.threshold ?? otsuThreshold(gray)), 0, 255);
    const smooth = clamp(Math.round(options.smooth ?? 2), 0, 5);
    const simplify = clamp(Number(options.simplify ?? 1.2), 0, 4);
    const invert = Boolean(options.invert);
    const transparent = options.transparent !== false;
    const color = sanitizeColor(options.color, '#1e2420');
    const bgColor = sanitizeColor(options.bgColor, '#ffffff');

    const { mask, pw, ph } = buildMask(gray, width, height, threshold, invert, smooth);
    const rawLoops = extractContours(mask, pw, ph);

    // Scale minimum speckle area with smooth level and image size.
    const baseMinArea = smooth === 0 ? 1 : (1 + smooth * smooth * 2.4) * Math.max(1, (width * height) / (480 * 480));
    const smoothIters = smooth === 0 ? 0 : smooth <= 1 ? 2 : smooth <= 3 ? 3 : 4;
    const sharpCos = smooth <= 1 ? 0.45 : smooth <= 3 ? 0.30 : 0.10;
    const cornerCos = smooth === 0 ? 1.1 : smooth <= 1 ? 0.62 : smooth <= 3 ? 0.50 : 0.25;
    const curveTension = smooth === 0 ? 0 : clamp(0.65 + smooth * 0.08, 0.55, 1.0);
    const rdpTol = Math.max(0, simplify * 0.9);

    const pathParts = [];
    let totalNodes = 0;

    for (let i = 0; i < rawLoops.length; i++) {
      const loop = rawLoops[i];
      const area = Math.abs(signedArea(loop));
      if (area < baseMinArea) continue;
      const smoothed = smoothIters > 0 ? smoothContour(loop, smoothIters, sharpCos) : loop;
      const simplified = simplifyClosed(smoothed, rdpTol);
      if (simplified.length < 3) continue;
      const d = contourToPathData(simplified, curveTension, cornerCos);
      if (!d) continue;
      pathParts.push(d);
      totalNodes += simplified.length;
    }

    const pathData = pathParts.join('');
    const svg = buildSvgString({
      width: outWidth,
      height: outHeight,
      viewWidth: width,
      viewHeight: height,
      pathData,
      color,
      transparent,
      bgColor
    });

    return {
      svg,
      pathData,
      paths: pathParts.length,
      nodes: totalNodes,
      bytes: typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(svg).length : svg.length,
      threshold,
      viewWidth: width,
      viewHeight: height,
      width: outWidth,
      height: outHeight
    };
  }

  const api = {
    computeGrayscale,
    otsuThreshold,
    buildMask,
    extractContours,
    signedArea,
    smoothContour,
    simplifyClosed,
    contourToPathData,
    buildSvgString,
    traceImageData
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.SvgTracer = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
