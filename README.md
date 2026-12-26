# SVG Vectorizer

A local-first, zero-upload raster-to-SVG vectorizer for handwritten signatures, stamps/seals, line art, and simple icons. Works on desktop, tablets, and phones — completely offline.

> Planned public site (pending initial GH Pages publish): `https://peterkuo.github.io/svg-trace/`

## Features

- **100% local processing**: Drag and drop, pick, or paste (`Ctrl+V` / `⌘V`) PNG, JPG, WebP, GIF, or BMP images. Images never leave your device.
- **Built-in raster samples**: Try the procedural Signature, Seal, and Icon samples immediately on first load (run through the exact same tracing pipeline).
- **Focused controls**: Threshold slider with Otsu Auto and Invert, Denoise & Smooth (dust speck and paper-grain cleanup), Simplify (closed-loop Ramer–Douglas–Peucker curve simplification with corner pinning), Ink color swatches + custom picker, and Transparent / White background toggle.
- **Synchronized zoom & pan**: Compare Original and Vector SVG side by side (or switch between Split, Original, and Vector on phones) with synchronized zoom and pan.
- **Clean SVG output**: Copy SVG source code in one tap, inspect the raw markup, or download a compact `.svg` file with `fill-rule="evenodd"`.

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/svg-trace/`. The request uses a fixed title and a random cache buster. It excludes URL parameters, fragments, images, user input, and actions. Local previews, offline launches, and downloaded files skip counting.

## Updates and offline use

Browser tabs check for a new release each time you open or reload the page. An installed app keeps a separate copy; use **? → Check for updates and install** to upgrade it. Both modes work offline with their last complete copy.

With the page focused, press `Ctrl+S`, `⌘S`, or **? → Download offline HTML** to save a standalone single-file copy that never updates itself automatically and works offline.

## Languages

`v001 · Beta` provides full English (`en`) and Traditional Chinese (`zh-TW`) UI copy alongside all 18-language shared Help/install/update strings (app-specific controls fall back to English for other locales during Beta). Public directory names in `tools/directory-names.json` cover all 18 languages.

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## Limitations

Optimized for monochrome foreground graphics (signatures, seals, line art, and simple icons). Multi-color photos or soft gradients should be prepared as high-contrast line art first.

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
