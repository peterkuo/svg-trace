'use strict';

// Procedural local raster sample generator (zero external assets).
// Samples are intentionally rendered as realistic bitmaps with grain/antialiasing
// so users immediately experience real vectorization through the exact same pipeline.

(function (global) {
  function pseudoNoise(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function addPaperGrain(ctx, w, h, strength, specks, seed) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const rng = pseudoNoise(seed);
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * strength;
      d[i] = Math.min(255, Math.max(0, d[i] + n));
      d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
      d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
    // Tiny stray dust specks to showcase despeckle filtering.
    ctx.fillStyle = '#383d39';
    for (let i = 0; i < specks; i++) {
      const sx = Math.floor(rng() * (w - 16)) + 8;
      const sy = Math.floor(rng() * (h - 16)) + 8;
      const r = 0.8 + rng() * 1.1;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawVariableStroke(ctx, pts, baseWidth, color) {
    ctx.fillStyle = color;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0, w0] = pts[i];
      const [x1, y1, w1] = pts[i + 1];
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(2, Math.ceil(dist * 1.4));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        const r = (baseWidth * (w0 + (w1 - w0) * t)) * 0.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function cubicSamples(p0, p1, p2, p3, wStart, wEnd, count) {
    const out = [];
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const mt = 1 - t;
      const x = mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0];
      const y = mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1];
      const w = wStart + (wEnd - wStart) * t;
      out.push([x, y, w]);
    }
    return out;
  }

  function renderSignature(canvas) {
    const w = 640;
    const h = 320;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#f8f5ee';
    ctx.fillRect(0, 0, w, h);

    const ink = '#1f2622';
    // Expressive cursive "TaiOne" fountain-pen signature
    drawVariableStroke(ctx, cubicSamples([78, 128], [122, 102], [202, 86], [248, 92], 1.1, 0.85, 28), 9, ink);
    drawVariableStroke(ctx, cubicSamples([166, 98], [150, 152], [134, 212], [116, 236], 1.25, 0.7, 30), 10, ink);
    // "ai" loop
    drawVariableStroke(ctx, [
      ...cubicSamples([192, 178], [164, 152], [148, 208], [184, 202], 0.9, 1.05, 22),
      ...cubicSamples([184, 202], [206, 198], [218, 166], [212, 196], 1.0, 0.75, 18),
      ...cubicSamples([212, 196], [208, 216], [234, 206], [248, 178], 0.75, 0.9, 18)
    ], 8.5, ink);
    // Dot on "i"
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(254, 146, 5.2, 4.2, -0.35, 0, Math.PI * 2);
    ctx.fill();
    // "O" grand oval
    drawVariableStroke(ctx, [
      ...cubicSamples([332, 104], [272, 98], [262, 198], [308, 214], 0.95, 1.2, 26),
      ...cubicSamples([308, 214], [362, 226], [398, 138], [356, 106], 1.15, 0.85, 26),
      ...cubicSamples([356, 106], [336, 94], [312, 114], [326, 128], 0.8, 0.55, 16)
    ], 9.5, ink);
    // "ne" tail
    drawVariableStroke(ctx, [
      ...cubicSamples([388, 184], [398, 150], [418, 194], [430, 172], 0.95, 0.85, 18),
      ...cubicSamples([430, 172], [448, 144], [462, 204], [488, 194], 0.9, 0.75, 22),
      ...cubicSamples([488, 194], [520, 184], [534, 148], [510, 152], 0.85, 0.95, 18),
      ...cubicSamples([510, 152], [486, 156], [492, 206], [560, 196], 0.95, 0.45, 24)
    ], 8.2, ink);
    // Elegant flourish underline
    drawVariableStroke(ctx, cubicSamples([102, 250], [248, 232], [420, 222], [562, 224], 1.0, 0.25, 40), 5.8, ink);

    addPaperGrain(ctx, w, h, 18, 26, 20261226);
    return { name: 'signature-sample', color: '#1f2622', transparent: true, smooth: 2, simplify: 1.2 };
  }

  function renderSeal(canvas) {
    const w = 480;
    const h = 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#faf6f0';
    ctx.fillRect(0, 0, w, h);

    const red = '#b23428';
    ctx.strokeStyle = red;
    ctx.fillStyle = red;
    ctx.lineWidth = 28;
    // Outer stone-carved rounded square border
    const r = 34;
    const pad = 74;
    const size = w - pad * 2;
    ctx.beginPath();
    ctx.roundRect(pad, pad, size, size, r);
    ctx.stroke();

    // Inner stylized seal-script geometric glyph ("印 / TaiOne mark")
    ctx.lineWidth = 24;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    // Top crossbar + central vertical pillar
    ctx.beginPath();
    ctx.moveTo(148, 162);
    ctx.lineTo(332, 162);
    ctx.moveTo(240, 126);
    ctx.lineTo(240, 354);
    ctx.stroke();

    // Left symmetric arch
    ctx.beginPath();
    ctx.moveTo(154, 214);
    ctx.lineTo(206, 214);
    ctx.lineTo(206, 286);
    ctx.lineTo(154, 286);
    ctx.lineTo(154, 344);
    ctx.stroke();

    // Right symmetric arch
    ctx.beginPath();
    ctx.moveTo(274, 214);
    ctx.lineTo(326, 214);
    ctx.lineTo(326, 336);
    ctx.lineTo(274, 336);
    ctx.closePath();
    ctx.stroke();

    // Subtle distressed ink texture simulating hand-stamped vermilion pad
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const rng = pseudoNoise(99173);
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * 26;
      d[i] = Math.min(255, Math.max(0, d[i] + n));
      d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
      d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
      // Occasional tiny missing ink pinhole inside seal ink
      if (d[i + 1] < 120 && rng() > 0.992) {
        d[i] = 248;
        d[i + 1] = 244;
        d[i + 2] = 238;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { name: 'seal-sample', color: '#b23428', transparent: true, smooth: 1, simplify: 0.8 };
  }

  function renderGeometry(canvas) {
    const w = 520;
    const h = 420;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#f5f4ef';
    ctx.fillRect(0, 0, w, h);

    // Clean modernist emblem (mountain/sun/bridge geometric icon)
    ctx.fillStyle = '#1f2824';
    // Outer ring
    ctx.beginPath();
    ctx.arc(260, 210, 148, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5f4ef';
    ctx.beginPath();
    ctx.arc(260, 210, 118, 0, Math.PI * 2);
    ctx.fill();

    // Sun circle
    ctx.fillStyle = '#1f2824';
    ctx.beginPath();
    ctx.arc(312, 152, 26, 0, Math.PI * 2);
    ctx.fill();

    // Twin geometric peaks
    ctx.beginPath();
    ctx.moveTo(132, 272);
    ctx.lineTo(222, 142);
    ctx.lineTo(272, 214);
    ctx.lineTo(310, 184);
    ctx.lineTo(388, 272);
    ctx.closePath();
    ctx.fill();

    // Negative-space horizontal water band
    ctx.fillStyle = '#f5f4ef';
    ctx.fillRect(110, 240, 300, 14);
    ctx.fillRect(110, 270, 300, 12);

    // Slight crisp raster noise
    addPaperGrain(ctx, w, h, 8, 6, 44217);
    return { name: 'geometry-sample', color: '#345747', transparent: true, smooth: 1, simplify: 1.4 };
  }

  function createSample(kind) {
    const canvas = document.createElement('canvas');
    if (kind === 'seal') {
      const meta = renderSeal(canvas);
      return { canvas, ...meta };
    }
    if (kind === 'geometry') {
      const meta = renderGeometry(canvas);
      return { canvas, ...meta };
    }
    const meta = renderSignature(canvas);
    return { canvas, ...meta };
  }

  global.SvgSamples = { createSample };
})(typeof globalThis !== 'undefined' ? globalThis : window);
