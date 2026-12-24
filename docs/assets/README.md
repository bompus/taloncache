# Assets

All banner artwork is generated from [`scripts/make-banners.mjs`](../../scripts/make-banners.mjs):

- `banner-dark.svg` and `banner-light.svg` (1280 × 320 viewBox) are the dual-theme SVG banners at the top of `README.md`.
- `social-preview.svg` (1280 × 640 viewBox) is the vector source for GitHub's social preview image.
- `social-preview.png` (1280 × 640) is the raster export uploaded under GitHub **Settings → General → Social preview** (a commit here does not update GitHub's preview automatically; regenerate and upload it whenever the banner changes).

Regenerate the SVG banners (zero external dependencies):

```bash
bun scripts/make-banners.mjs
```

Regenerate the SVG banners and `social-preview.png` (requires `rsvg-convert`, `resvg`, or headless Chrome/Chromium via `CHROME_BIN`, `CHROME`, or `PATH`):

```bash
bun scripts/make-banners.mjs --png
```

The charts are drawn from the results in [`bench/`](../../bench) by [`scripts/make-figures.ts`](../../scripts/make-figures.ts): `overview-*.svg` for the README, and `hits-*.svg`, `speed-*.svg` and `memory-*.svg` for the benchmarks page.

```bash
bun scripts/make-figures.ts
```
