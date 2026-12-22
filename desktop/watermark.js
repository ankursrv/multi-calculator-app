const fs = require('fs');
const path = require('path');
// NOTE: sharp/pdf-lib are loaded lazily inside watermarkImage/watermarkPdf.
// Loading them at the top would crash the whole backup server on machines
// where the native sharp binary is missing, even though watermarking is
// off by default. Lazy loads fail gracefully via applyWatermark's catch.

// Adds a "Cloud Backup" watermark (icon + text) to images and PDFs that the
// phone sends to the PC. Other file types stay unchanged so they never break.

const WATERMARK_PATH = path.join(__dirname, 'assets', 'watermark.png');
const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const WATERMARK_VERSION = 1;

let watermarkBytesCache = null;

function watermarkBytes() {
  if (!watermarkBytesCache) watermarkBytesCache = fs.readFileSync(WATERMARK_PATH);
  return watermarkBytesCache;
}

function fileExt(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  return ext && ext !== String(name || '').toLowerCase() ? ext : '';
}

// Replace the original with the watermarked temp file. The original is
// never deleted first: rename replaces it atomically, and on failure the
// temp is cleaned up and the untouched original stays in place.
async function replaceFileWithTemp(temp, filePath) {
  try {
    await fs.promises.rename(temp, filePath);
  } catch (err) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    throw err;
  }
}

async function watermarkImage(filePath) {
  const sharp = require('sharp');
  const meta = await sharp(filePath, { limitInputPixels: 40000000 }).metadata();
  if (!meta.width || !meta.height) return false;
  if (meta.width < 140 || meta.height < 140) return false;
  if ((meta.pages || 1) > 1) return false; // do not touch animated files

  const w = meta.width;
  const h = meta.height;
  const ext = String(meta.format || '').toLowerCase();
  const rotatedBase = await sharp(watermarkBytes())
    .resize({ width: Math.max(110, Math.round(Math.min(w, h) * 0.34)) })
    .rotate(-24, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const { data: wmData, info: wmInfo } = await sharp(rotatedBase)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const opacity = 0.34;
  for (let i = 3; i < wmData.length; i += 4) {
    wmData[i] = Math.round(wmData[i] * opacity);
  }
  const wm = { input: wmData, raw: { width: wmInfo.width, height: wmInfo.height, channels: 4 } };

  // Repeated watermark grid: 2 columns and 2 rows spread over the photo.
  const centers = [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ];
  const composites = centers
    .map(([cx, cy]) => ({
      ...wm,
      left: Math.round(w * cx - wmInfo.width / 2),
      top: Math.round(h * cy - wmInfo.height / 2),
    }))
    .filter((c) => c.left > -wmInfo.width && c.top > -wmInfo.height && c.left < w && c.top < h);

  let pipeline = sharp(filePath, { limitInputPixels: 40000000 }).composite(composites).withMetadata();
  if (ext === 'png') pipeline = pipeline.png();
  else if (ext === 'webp') pipeline = pipeline.webp({ quality: 92 });
  else pipeline = pipeline.jpeg({ quality: 92 });

  const temp = `${filePath}.wm`;
  await pipeline.toFile(temp);
  await replaceFileWithTemp(temp, filePath);
  return true;
}

async function watermarkPdf(filePath) {
  const { PDFDocument, degrees } = require('pdf-lib');
  const bytes = await fs.promises.readFile(filePath);
  let pdfDoc;
  try {
    pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    return false;
  }
  if (pdfDoc.isEncrypted) return false;
  const image = await pdfDoc.embedPng(watermarkBytes());
  const pages = pdfDoc.getPages();
  const theta = (-30 * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  for (const page of pages) {
    const { width, height } = page.getSize();
    if (!width || !height) continue;
    const targetWidth = Math.min(width, height) * 0.52;
    const ratio = image.height / image.width;
    const drawW = targetWidth;
    const drawH = drawW * ratio;
    // Align the rotated watermark's visual center with the page center.
    const cx = (drawW / 2) * cos - (drawH / 2) * sin;
    const cy = (drawW / 2) * sin + (drawH / 2) * cos;
    page.drawImage(image, {
      x: width / 2 - cx,
      y: height / 2 - cy,
      width: drawW,
      height: drawH,
      opacity: 0.36,
      rotate: degrees(-30),
    });
  }

  const out = await pdfDoc.save();
  const temp = `${filePath}.wm`;
  await fs.promises.writeFile(temp, out);
  await replaceFileWithTemp(temp, filePath);
  return true;
}

// Returns { watermarked: boolean }. On any error the original file is kept.
async function applyWatermark(filePath, originalName) {
  const ext = fileExt(originalName || filePath);
  try {
    if (IMAGE_EXTS.has(ext)) {
      const ok = await watermarkImage(filePath);
      return { watermarked: ok };
    }
    if (ext === 'pdf') {
      const ok = await watermarkPdf(filePath);
      return { watermarked: ok };
    }
  } catch (err) {
    console.error('Watermark failed, file saved without it:', err?.message || err);
  }
  return { watermarked: false };
}

function isWatermarkable(name) {
  const ext = fileExt(name);
  return IMAGE_EXTS.has(ext) || ext === 'pdf';
}

module.exports = { applyWatermark, WATERMARK_VERSION, WATERMARK_PATH, isWatermarkable, fileExt };
