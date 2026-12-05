/**
 * Builds every ArrangeIt brand asset from the designer's masters.
 *
 *   npm run brand      (alias: npm run icons)
 *
 * Masters live in `docs/brand/source/`:
 *   mark.png           — the stacked-chevron mark, transparent, 1000×1000
 *   lockup-sheet.jpg   — the original sheet: the same mark above the wordmark
 *
 * Outputs
 *   src-tauri/icons/*  — app, installer, taskbar and store icons (ico + icns + png)
 *   docs/icon.png      — README icon
 *   docs/brand/lockup-{light,dark}.png — mark + wordmark, for light and dark surfaces
 *   public/brand/icon.png              — the in-app mark
 *   public/favicon.png                 — the browser build's tab icon
 *
 * The wordmark on the sheet reads ARRENGEIT (the fourth glyph is an E); the brand
 * is ArrangeIt, so the glyphs are re-set here in the right order — A R R A N G E I T —
 * reusing the designer's own letterforms, so nothing is redrawn.
 *
 * Windows note: the .ico is hand-written because Windows only honours
 * PNG-compressed entries at 256 px — 16/24/32/48/64/128 must be classic 32-bit
 * DIBs or Explorer falls back to a blurry resample.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const icons = join(root, "src-tauri", "icons");
const brandDir = join(root, "docs", "brand");
const publicDir = join(root, "public");
mkdirSync(icons, { recursive: true });
mkdirSync(brandDir, { recursive: true });
mkdirSync(publicDir, { recursive: true });

const SOURCE = {
  mark: join(brandDir, "source", "mark.png"),
  sheet: join(brandDir, "source", "lockup-sheet.jpg"),
};

/* ------------------------------------------------------------------ */
/* Colour                                                              */
/* ------------------------------------------------------------------ */

/** The designer's gradient, sampled from the artwork: cyan → royal → deep blue. */
const GRADIENT = { from: "#5CC8F8", via: "#2E7BE4", to: "#161CCB" };
const INK = "#0B1220";

/* ------------------------------------------------------------------ */
/* The mark                                                            */
/* ------------------------------------------------------------------ */

const markTrimmed = await sharp(SOURCE.mark).trim({ threshold: 8 }).png().toBuffer({ resolveWithObject: true });
const MARK_W = markTrimmed.info.width;
const MARK_H = markTrimmed.info.height;

/** The mark's own gradient, untouched — used for lockups and the About art. */
const markColour = await sharp(markTrimmed.data).png().toBuffer();

/** Alpha channel of the mark, as a single-channel raw buffer. */
const markAlpha = await sharp(markTrimmed.data).ensureAlpha().extractChannel("alpha").raw().toBuffer();

/** The mark painted in one flat colour, keeping its cut-outs. */
async function markSolid(rgb) {
  const out = Buffer.alloc(MARK_W * MARK_H * 4);
  for (let i = 0; i < markAlpha.length; i += 1) {
    out[i * 4] = rgb[0];
    out[i * 4 + 1] = rgb[1];
    out[i * 4 + 2] = rgb[2];
    out[i * 4 + 3] = markAlpha[i];
  }
  return sharp(out, { raw: { width: MARK_W, height: MARK_H, channels: 4 } }).png().toBuffer();
}

const markWhite = await markSolid([255, 255, 255]);

/* ------------------------------------------------------------------ */
/* App icon: gradient tile + white mark                                */
/* ------------------------------------------------------------------ */

function tileSvg(size) {
  const r = Math.round(size * 0.2226);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <linearGradient id="plate" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${GRADIENT.from}"/>
        <stop offset="0.52" stop-color="${GRADIENT.via}"/>
        <stop offset="1" stop-color="${GRADIENT.to}"/>
      </linearGradient>
      <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.26"/>
        <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="${size}" height="${size}" rx="${r}" fill="url(#plate)"/>
    <rect width="${size}" height="${Math.round(size * 0.585)}" rx="${r}" fill="url(#sheen)"/>
  </svg>`;
}

/**
 * The mark fills more of the tile at small sizes: 14 % padding next to a 32 px
 * taskbar icon would leave the chevrons a couple of pixels tall.
 */
const insetFor = (size) => Math.round(size * (size <= 48 ? 0.085 : size <= 128 ? 0.11 : 0.145));

async function tile(size) {
  const inset = insetFor(size);
  const inner = await sharp(markWhite)
    .resize({ width: size - inset * 2, height: size - inset * 2, fit: "inside" })
    .toBuffer();
  const plate = await sharp(Buffer.from(tileSvg(size))).png().toBuffer();
  return sharp(plate).composite([{ input: inner, gravity: "center" }]).png({ compressionLevel: 9 }).toBuffer();
}

const icon1024 = await tile(1024);

/* ------------------------------------------------------------------ */
/* The wordmark, re-set from the designer's own glyphs                 */
/* ------------------------------------------------------------------ */

/** Connected components of ink inside the wordmark band of the sheet. */
async function wordmarkGlyphs() {
  const { data, info } = await sharp(SOURCE.sheet).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const TOP = Math.round(H * 0.6);
  const ink = (x, y) => data[y * W + x] < 128;

  const seen = new Uint8Array(W * H);
  const glyphs = [];
  for (let y = TOP; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const start = y * W + x;
      if (!ink(x, y) || seen[start]) continue;
      const stack = [start];
      seen[start] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;
      while (stack.length) {
        const p = stack.pop();
        count += 1;
        const py = Math.floor(p / W);
        const px = p - py * W;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || ny < TOP) continue;
          const next = ny * W + nx;
          if (ink(nx, ny) && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
      // Letters are ~8 000 px; the sliver of the mark above is a wide bar.
      const width = maxX - minX + 1;
      if (count > 500 && width < W * 0.25) glyphs.push({ minX, maxX, minY, maxY, count });
    }
  }
  return glyphs.sort((a, b) => a.minX - b.minX);
}

const glyphs = await wordmarkGlyphs();
if (glyphs.length !== 9) throw new Error(`expected 9 glyphs on the sheet, found ${glyphs.length}`);

/** A R R A N G E I T — glyph 0 (A) reused for the fourth letter. */
const WORD = [0, 1, 2, 0, 4, 5, 6, 7, 8];
const GAP = Math.round(glyphs[0].maxX ? (glyphs[1].minX - glyphs[0].maxX - 1) * 0.95 : 12);

/**
 * Renders the wordmark line as an alpha mask on a transparent canvas.
 */
async function wordmarkMask(height, top) {
  const inkPixels = [];
  let x = 0;
  for (const index of WORD) {
    const glyph = glyphs[index];
    const w = glyph.maxX - glyph.minX + 1;
    const h = glyph.maxY - glyph.minY + 1;
    const crop = await sharp(SOURCE.sheet)
      .extract({ left: glyph.minX, top: glyph.minY, width: w, height: h })
      .greyscale()
      .raw()
      .toBuffer();
    inkPixels.push({ x, crop, w, h });
    x += w + GAP;
  }
  const width = x - GAP;
  const top_ = top;
  const mask = Buffer.alloc(width * (height + top_) * 4);
  for (const { x: gx, crop, w, h } of inkPixels) {
    for (let yy = 0; yy < h; yy += 1) {
      for (let xx = 0; xx < w; xx += 1) {
        const src = crop[yy * w + xx];
        if (src > 110) continue;
        const alpha = 255 - src; // pure black ink → 255
        const px = gx + xx;
        const py = top_ + yy;
        const at = (py * width + px) * 4;
        if (alpha > mask[at + 3]) {
          mask[at] = 255;
          mask[at + 1] = 255;
          mask[at + 2] = 255;
          mask[at + 3] = alpha;
        }
      }
    }
  }
  return { mask, width, height: height + top_ };
}

/* ------------------------------------------------------------------ */
/* Lockups: mark above corrected wordmark                              */
/* ------------------------------------------------------------------ */

const WORD_HEIGHT = glyphs[0].maxY - glyphs[0].minY + 1; // 246 on the sheet
const MARK_TARGET_W = 794;
const MARK_TARGET_H = Math.round((MARK_TARGET_W * MARK_H) / MARK_W); // ≈ 499
const GAP_BELOW_MARK = 64;

async function lockup(inkRgb) {
  const mark = await sharp(markColour).resize({ width: MARK_TARGET_W }).toBuffer();
  const words = await wordmarkMask(WORD_HEIGHT, MARK_TARGET_H + GAP_BELOW_MARK);
  const tinted = Buffer.alloc(words.mask.length);
  for (let i = 0; i < words.mask.length; i += 4) {
    tinted[i] = inkRgb[0];
    tinted[i + 1] = inkRgb[1];
    tinted[i + 2] = inkRgb[2];
    tinted[i + 3] = words.mask[i + 3];
  }
  const width = 1000;
  const height = MARK_TARGET_H + GAP_BELOW_MARK + WORD_HEIGHT;
  const wordImage = await sharp(tinted, { raw: { width: words.width, height: words.height, channels: 4 } })
    .png()
    .toBuffer();
  const pad = 24;
  return sharp({ create: { width, height: height + pad * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: mark, left: Math.round((width - MARK_TARGET_W) / 2), top: pad },
      { input: wordImage, left: Math.round((width - words.width) / 2), top: pad },
    ])
    .png({ compressionLevel: 9 })
    .trim({ threshold: 2 })
    .toBuffer();
}

const lockupLight = await lockup([11, 18, 32]); // #0B1220
const lockupDark = await lockup([255, 255, 255]);

/* ------------------------------------------------------------------ */
/* Windows .ico (DIB entries up to 128 px, PNG at 256)                 */
/* ------------------------------------------------------------------ */

const DIB_SIZES = [16, 24, 32, 48, 64, 128];
const PNG_256 = 256;

function dib(raw, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(size * size * 4, 20);

  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const src = ((size - 1 - y) * size + x) * 4;
      const dst = (y * size + x) * 4;
      pixels[dst] = raw[src + 2];
      pixels[dst + 1] = raw[src + 1];
      pixels[dst + 2] = raw[src];
      pixels[dst + 3] = raw[src + 3];
    }
  }
  const maskStride = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskStride * size);
  return Buffer.concat([header, pixels, mask]);
}

async function buildIco() {
  const entries = [];
  for (const size of DIB_SIZES) {
    const { data } = await sharp(await tile(size)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    entries.push({ size, data: dib(data, size) });
  }
  entries.push({ size: PNG_256, data: await tile(PNG_256) });

  const dir = Buffer.alloc(6);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dirEntries = [];
  for (const entry of entries) {
    const header = Buffer.alloc(16);
    header.writeUInt8(entry.size >= 256 ? 0 : entry.size, 0);
    header.writeUInt8(entry.size >= 256 ? 0 : entry.size, 1);
    header.writeUInt8(0, 2);
    header.writeUInt8(0, 3);
    header.writeUInt16LE(1, 4);
    header.writeUInt16LE(32, 6);
    header.writeUInt32LE(entry.data.length, 8);
    header.writeUInt32LE(offset, 12);
    dirEntries.push(header);
    offset += entry.data.length;
  }
  return Buffer.concat([dir, ...dirEntries, ...entries.map((entry) => entry.data)]);
}

/* ------------------------------------------------------------------ */
/* macOS .icns (PNG chunks — read by every macOS ≥ 10.7)               */
/* ------------------------------------------------------------------ */

async function buildIcns() {
  const chunks = [];
  for (const [type, size] of [["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024], ["ic11", 32], ["ic12", 64], ["ic13", 256], ["ic14", 512]]) {
    const png = await tile(size);
    const head = Buffer.alloc(8);
    head.write(type, 0, 4, "ascii");
    head.writeUInt32BE(png.length + 8, 4);
    chunks.push(Buffer.concat([head, png]));
  }
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(8);
  head.write("icns", 0, 4, "ascii");
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

/* ------------------------------------------------------------------ */
/* Write everything                                                    */
/* ------------------------------------------------------------------ */

const pngAt = async (size, file, dir = icons) => {
  const buffer = await tile(size);
  writeFileSync(join(dir, file), buffer);
  return buffer.length;
};

writeFileSync(join(icons, "icon.ico"), await buildIco());
writeFileSync(join(icons, "icon.icns"), await buildIcns());
await pngAt(512, "icon.png");
await pngAt(32, "32x32.png");
await pngAt(64, "64x64.png");
await pngAt(128, "128x128.png");
await pngAt(256, "128x128@2x.png");
await pngAt(30, "Square30x30Logo.png");
await pngAt(44, "Square44x44Logo.png");
await pngAt(71, "Square71x71Logo.png");
await pngAt(89, "Square89x89Logo.png");
await pngAt(107, "Square107x107Logo.png");
await pngAt(142, "Square142x142Logo.png");
await pngAt(150, "Square150x150Logo.png");
await pngAt(284, "Square284x284Logo.png");
await pngAt(310, "Square310x310Logo.png");
await pngAt(50, "StoreLogo.png");

// Docs + web.
writeFileSync(join(root, "docs", "icon.png"), await tile(512));
writeFileSync(join(brandDir, "lockup-light.png"), lockupLight);
writeFileSync(join(brandDir, "lockup-dark.png"), lockupDark);
mkdirSync(join(publicDir, "brand"), { recursive: true });
writeFileSync(join(publicDir, "brand", "icon.png"), await tile(256));
writeFileSync(join(publicDir, "brand", "lockup-dark.png"), lockupDark);
writeFileSync(join(publicDir, "favicon.png"), await tile(64));

console.log("brand assets written — icons, lockups, favicon");
