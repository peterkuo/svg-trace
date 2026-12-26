'use strict';

const el = id => document.getElementById(id);
const STORAGE_LANG = 'svg-trace.language';
const STORAGE_PREFS = 'svg-trace.prefs';
const MAX_TRACE_DIM = 640;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;

const language = el('language');
const dialog = document.querySelector('dialog');
const toast = el('toast');
let toastTimer = 0;

function showToast(message, durationMs = 1800) {
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = String(message ?? '');
  if (typeof toast.showPopover === 'function') {
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    try { toast.showPopover(); } catch {}
  }
  toast.classList.add('show');
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
    if (typeof toast.hidePopover === 'function') {
      try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    }
  }, durationMs);
}

let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
try { choice ||= matchLanguage(localStorage.getItem(STORAGE_LANG)); } catch {}

function currentLang() {
  return choice || detectLanguage(navigator.languages, navigator.language);
}

function t(key) {
  const code = currentLang();
  return messages[code]?.[key] || messages.en[key] || key;
}

el('version').textContent = (typeof RELEASE === 'string' ? RELEASE : 'v001') + ' · Beta';
language.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) language.add(new Option(text.name, code));

function translate() {
  const code = currentLang();
  const dict = messages[code] || messages.en;
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  document.title = t('appTitle');
  language.options[0].textContent = dict.auto;
  language.value = choice || 'auto';
  for (const id of ['language', 'help', 'close']) {
    el(id).setAttribute('aria-label', dict[id]);
  }
  el('zoomIn').setAttribute('aria-label', t('zoomIn'));
  el('zoomOut').setAttribute('aria-label', t('zoomOut'));
  el('swatchInk').setAttribute('aria-label', t('colorInk'));
  el('swatchSeal').setAttribute('aria-label', t('colorSeal'));
  el('swatchNavy').setAttribute('aria-label', t('colorNavy'));
  el('swatchForest').setAttribute('aria-label', t('colorForest'));
  el('colorInput').setAttribute('aria-label', t('ctrlCustomColor'));
  el('svgCode').setAttribute('aria-label', t('codeSummary'));
  for (const node of document.querySelectorAll('[data-text]')) {
    node.textContent = t(node.dataset.text);
  }
  const fb = el('feedback');
  if (fb) {
    const ver = typeof RELEASE === 'string' ? RELEASE : 'v001';
    const params = new URLSearchParams({ app: 'svg-trace', v: ver, lang: code });
    fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
  }
}

language.onchange = () => {
  choice = matchLanguage(language.value);
  try {
    if (choice) localStorage.setItem(STORAGE_LANG, choice);
    else localStorage.removeItem(STORAGE_LANG);
  } catch {}
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};

window.addEventListener('languagechange', () => {
  if (!choice) translate();
});
el('help').onclick = () => dialog.showModal();
translate();

// Application state
let hasCustomImage = false;
let currentSample = 'signature';
let sourceName = 'signature-sample';
let workingImage = null; // { width, height, outputWidth, outputHeight, gray, autoThreshold }
let lastResult = null;
let traceRaf = 0;

const state = {
  threshold: 160,
  smooth: 2,
  simplify: 1.2,
  color: '#1f2622',
  transparent: true,
  invert: false,
  view: window.innerWidth < 680 ? 'vector' : 'split',
  zoom: 1,
  panX: 0,
  panY: 0
};

function loadSavedViewPref() {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      if (typeof saved.transparent === 'boolean') state.transparent = saved.transparent;
      if (typeof saved.view === 'string' && ['split', 'original', 'vector'].includes(saved.view)) {
        state.view = saved.view;
      }
    }
  } catch {}
}

function saveViewPref() {
  try {
    localStorage.setItem(STORAGE_PREFS, JSON.stringify({
      transparent: state.transparent,
      view: state.view
    }));
  } catch {}
}

loadSavedViewPref();

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
}

function syncControlsUI() {
  el('thresholdRange').value = String(state.threshold);
  el('thresholdVal').textContent = String(state.threshold);
  el('smoothRange').value = String(state.smooth);
  el('smoothVal').textContent = String(state.smooth);
  el('simplifyRange').value = String(state.simplify);
  el('simplifyVal').textContent = state.simplify.toFixed(1);
  el('invertBtn').setAttribute('aria-pressed', String(state.invert));
  el('colorHex').textContent = state.color.toLowerCase();
  el('colorInput').value = state.color.toLowerCase();
  for (const sw of document.querySelectorAll('.swatch')) {
    sw.classList.toggle('active', sw.dataset.color.toLowerCase() === state.color.toLowerCase());
  }
  el('bgTransparent').classList.toggle('active', state.transparent);
  el('bgTransparent').setAttribute('aria-pressed', String(state.transparent));
  el('bgWhite').classList.toggle('active', !state.transparent);
  el('bgWhite').setAttribute('aria-pressed', String(!state.transparent));
  const vecVp = el('vecViewport');
  vecVp.classList.toggle('checker', state.transparent);
  vecVp.classList.toggle('solid-bg', !state.transparent);

  el('previewGrid').dataset.mode = state.view;
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.classList.toggle('active', btn.dataset.view === state.view);
    btn.setAttribute('aria-pressed', String(btn.dataset.view === state.view));
  }
  for (const chip of document.querySelectorAll('.chip')) {
    chip.classList.toggle('active', !hasCustomImage && chip.dataset.sample === currentSample);
  }
  el('fileName').textContent = sourceName;
  applyTransform();
}

function applyTransform() {
  const tr = `translate(${state.panX.toFixed(1)}px, ${state.panY.toFixed(1)}px) scale(${state.zoom.toFixed(3)})`;
  el('origLayer').style.transform = tr;
  el('vecLayer').style.transform = tr;
  el('zoomReadout').textContent = Math.round(state.zoom * 100) + '%';
}

function resetView() {
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  applyTransform();
}

function setZoom(nextZoom) {
  state.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 100) / 100));
  if (state.zoom <= 1) {
    state.panX = 0;
    state.panY = 0;
  }
  applyTransform();
}

function ingestCanvas(srcCanvas, meta) {
  const origW = srcCanvas.width;
  const origH = srcCanvas.height;
  if (!origW || !origH) return;

  const scale = Math.min(1, MAX_TRACE_DIM / Math.max(origW, origH));
  const w = Math.max(16, Math.round(origW * scale));
  const h = Math.max(16, Math.round(origH * scale));

  const origCanvas = el('origCanvas');
  origCanvas.width = w;
  origCanvas.height = h;
  const ctx = origCanvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(srcCanvas, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const gray = SvgTracer.computeGrayscale(imageData.data, w, h);
  const autoThreshold = Math.max(10, Math.min(245, SvgTracer.otsuThreshold(gray)));

  workingImage = { width: w, height: h, outputWidth: origW, outputHeight: origH, gray, autoThreshold };
  sourceName = meta.name || 'image';
  hasCustomImage = Boolean(meta.custom);
  if (meta.sample) currentSample = meta.sample;
  state.threshold = autoThreshold;
  state.invert = false;
  if (typeof meta.smooth === 'number') state.smooth = meta.smooth;
  if (typeof meta.simplify === 'number') state.simplify = meta.simplify;
  if (typeof meta.color === 'string') state.color = meta.color;
  if (typeof meta.transparent === 'boolean') state.transparent = meta.transparent;

  resetView();
  syncControlsUI();
  runTrace();
}

function runTrace() {
  if (!workingImage) return;
  const t0 = performance.now();
  const result = SvgTracer.traceImageData(
    { width: workingImage.width, height: workingImage.height, data: null },
    {
      gray: workingImage.gray,
      outputWidth: workingImage.outputWidth,
      outputHeight: workingImage.outputHeight,
      threshold: state.threshold,
      smooth: state.smooth,
      simplify: state.simplify,
      invert: state.invert,
      transparent: state.transparent,
      color: state.color,
      bgColor: '#ffffff'
    }
  );
  const elapsed = Math.max(1, Math.round(performance.now() - t0));
  lastResult = result;

  // Render clean SVG via DOM parser to avoid arbitrary innerHTML risks.
  const out = el('vecOutput');
  const parser = new DOMParser();
  const parsed = parser.parseFromString(result.svg, 'image/svg+xml');
  const svgEl = parsed.documentElement;
  if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
    out.replaceChildren(document.importNode(svgEl, true));
  } else {
    out.replaceChildren();
  }

  el('emptyNotice').hidden = result.paths > 0;
  el('statPaths').textContent = String(result.paths);
  el('statNodes').textContent = String(result.nodes);
  el('statSize').textContent = formatBytes(result.bytes);
  el('statTime').textContent = elapsed + ' ms';
  el('svgCode').value = result.svg;
}

function scheduleTrace() {
  if (traceRaf) cancelAnimationFrame(traceRaf);
  traceRaf = requestAnimationFrame(() => {
    traceRaf = 0;
    runTrace();
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && traceRaf) {
    cancelAnimationFrame(traceRaf);
    traceRaf = 0;
  }
});

function loadSample(kind) {
  const sample = SvgSamples.createSample(kind);
  ingestCanvas(sample.canvas, {
    name: sample.name,
    sample: kind,
    custom: false,
    color: sample.color,
    smooth: sample.smooth,
    simplify: sample.simplify,
    transparent: sample.transparent
  });
}

function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast(t('toastInvalidImage'));
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => showToast(t('toastInvalidImage'));
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => showToast(t('toastInvalidImage'));
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const baseName = (file.name || 'image').replace(/\.[^.]+$/, '').slice(0, 60) || 'image';
      ingestCanvas(c, {
        name: baseName,
        custom: true,
        smooth: 2,
        simplify: 1.2
      });
      showToast(t('toastLoaded'));
    };
    img.setAttribute('src', String(reader.result));
  };
  reader.readAsDataURL(file);
}

// Copy helper with safe clipboard fallback
async function copyText(text, successMsg, failMsg) {
  let ok = false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
  }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch {
      ok = false;
    }
  }
  showToast(ok ? successMsg : failMsg);
}

function downloadSvgFile() {
  if (!lastResult) return;
  const blob = new Blob([lastResult.svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (sourceName || 'vector').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'vector';
  a.setAttribute('href', url);
  a.download = safeName + '-vector.svg';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(t('toastDownloaded'));
}

// Bind controls
el('uploadBtn').onclick = () => el('fileInput').click();
el('fileInput').onchange = e => {
  const file = e.target.files?.[0];
  if (file) loadImageFile(file);
  e.target.value = '';
};

for (const sampleId of ['sampleSignature', 'sampleSeal', 'sampleGeometry']) {
  const chip = el(sampleId);
  chip.onclick = () => loadSample(chip.dataset.sample);
}

for (const viewId of ['viewSplit', 'viewOriginal', 'viewVector']) {
  const btn = el(viewId);
  btn.onclick = () => {
    state.view = btn.dataset.view;
    saveViewPref();
    syncControlsUI();
  };
}

el('zoomIn').onclick = () => setZoom(state.zoom * 1.4);
el('zoomOut').onclick = () => setZoom(state.zoom / 1.4);
el('zoomFit').onclick = () => resetView();

el('thresholdRange').oninput = e => {
  state.threshold = Number(e.target.value);
  el('thresholdVal').textContent = String(state.threshold);
  scheduleTrace();
};
el('autoThreshold').onclick = () => {
  if (!workingImage) return;
  state.threshold = workingImage.autoThreshold;
  el('thresholdRange').value = String(state.threshold);
  el('thresholdVal').textContent = String(state.threshold);
  scheduleTrace();
};
el('invertBtn').onclick = () => {
  state.invert = !state.invert;
  el('invertBtn').setAttribute('aria-pressed', String(state.invert));
  scheduleTrace();
};

el('smoothRange').oninput = e => {
  state.smooth = Number(e.target.value);
  el('smoothVal').textContent = String(state.smooth);
  scheduleTrace();
};
el('simplifyRange').oninput = e => {
  state.simplify = Number(e.target.value);
  el('simplifyVal').textContent = state.simplify.toFixed(1);
  scheduleTrace();
};

for (const swatchId of ['swatchInk', 'swatchSeal', 'swatchNavy', 'swatchForest']) {
  const sw = el(swatchId);
  sw.onclick = () => {
    state.color = sw.dataset.color;
    syncControlsUI();
    scheduleTrace();
  };
}
el('colorInput').oninput = e => {
  state.color = e.target.value;
  el('colorHex').textContent = state.color.toLowerCase();
  for (const sw of document.querySelectorAll('.swatch')) {
    sw.classList.toggle('active', sw.dataset.color.toLowerCase() === state.color.toLowerCase());
  }
  scheduleTrace();
};

el('bgTransparent').onclick = () => {
  state.transparent = true;
  saveViewPref();
  syncControlsUI();
  scheduleTrace();
};
el('bgWhite').onclick = () => {
  state.transparent = false;
  saveViewPref();
  syncControlsUI();
  scheduleTrace();
};

el('copySvg').onclick = () => {
  if (!lastResult) return;
  copyText(lastResult.svg, t('toastCopied'), t('toastCopyFail'));
};
el('downloadSvg').onclick = downloadSvgFile;

el('resetBtn').onclick = () => {
  if (!workingImage) return;
  if (!hasCustomImage) {
    loadSample(currentSample);
    return;
  }
  state.threshold = workingImage.autoThreshold;
  state.smooth = 2;
  state.simplify = 1.2;
  state.color = '#1f2622';
  state.transparent = true;
  state.invert = false;
  resetView();
  syncControlsUI();
  runTrace();
};

el('shareTool').onclick = async () => {
  const cleanUrl = location.protocol === 'file:'
    ? 'https://peterkuo.github.io/svg-trace/'
    : location.origin + location.pathname;
  if (navigator.share) {
    try {
      await navigator.share({ title: t('appTitle'), url: cleanUrl });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  copyText(cleanUrl, t('toastShareCopied'), cleanUrl);
};

// Synchronized pointer pan & wheel zoom on both viewports
let activePointer = null;
for (const vp of [el('origViewport'), el('vecViewport')]) {
  vp.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    activePointer = { id: e.pointerId, x: e.clientX, y: e.clientY, px: state.panX, py: state.panY, vp };
    vp.classList.add('dragging');
    try { vp.setPointerCapture(e.pointerId); } catch {}
  });
  vp.addEventListener('pointermove', e => {
    if (!activePointer || activePointer.id !== e.pointerId) return;
    state.panX = activePointer.px + (e.clientX - activePointer.x);
    state.panY = activePointer.py + (e.clientY - activePointer.y);
    applyTransform();
  });
  const endPan = e => {
    if (!activePointer || activePointer.id !== e.pointerId) return;
    activePointer.vp.classList.remove('dragging');
    activePointer = null;
  };
  vp.addEventListener('pointerup', endPan);
  vp.addEventListener('pointercancel', endPan);
  vp.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setZoom(state.zoom * factor);
  }, { passive: false });
}

// Drag-and-drop image files onto the stage or anywhere on window
let dragDepth = 0;
const dropOverlay = el('dropOverlay');
function hasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files');
}
window.addEventListener('dragenter', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener('dragover', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
});
window.addEventListener('dragleave', e => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (file) loadImageFile(file);
});

// Paste image directly from clipboard (Ctrl+V / Cmd+V)
window.addEventListener('paste', e => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        loadImageFile(file);
        break;
      }
    }
  }
});

// Load built-in signature sample on first open for 1-second instant delight.
loadSample('signature');
