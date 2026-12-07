// Turns a photo of a signature on paper into a clean PNG: the paper becomes transparent, the ink
// stays, and the picture is cropped close. Plain image code in the browser (no AI, no server).
//
// The paper's brightness is measured in small blocks, so a shadow across a phone photo is still
// treated as paper. A pixel much darker than the paper around it is ink.

const BLOCK = 24;
const MAX_WIDTH = 900;
const MAX_BYTES = 290 * 1024;

const luminance = (data, i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];

/** The paper's brightness around each block: the 85th percentile of the block and its neighbours. */
function paperLevels(data, width, height) {
  const cols = Math.ceil(width / BLOCK);
  const rows = Math.ceil(height / BLOCK);
  const raw = new Float32Array(cols * rows);
  for (let by = 0; by < rows; by += 1) {
    for (let bx = 0; bx < cols; bx += 1) {
      const histogram = new Uint32Array(256);
      let count = 0;
      for (let y = by * BLOCK; y < Math.min(height, (by + 1) * BLOCK); y += 2) {
        for (let x = bx * BLOCK; x < Math.min(width, (bx + 1) * BLOCK); x += 2) {
          histogram[Math.round(luminance(data, (y * width + x) * 4))] += 1;
          count += 1;
        }
      }
      let seen = 0;
      let level = 255;
      for (let value = 0; value < 256; value += 1) {
        seen += histogram[value];
        if (seen >= count * 0.85) { level = value; break; }
      }
      raw[by * cols + bx] = level;
    }
  }
  // A block that is all ink takes the brightest of its neighbours.
  const levels = new Float32Array(cols * rows);
  for (let by = 0; by < rows; by += 1) {
    for (let bx = 0; bx < cols; bx += 1) {
      let best = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = bx + dx; const ny = by + dy;
          if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) best = Math.max(best, raw[ny * cols + nx]);
        }
      }
      levels[by * cols + bx] = best;
    }
  }
  return { levels, cols };
}

/**
 * Makes the paper transparent in place and returns the box around the ink (or null when no ink
 * was found). `image` is { data, width, height } as from canvas getImageData.
 */
export function removePaper(image) {
  const { data, width, height } = image;
  const { levels, cols } = paperLevels(data, width, height);
  let minX = width; let minY = height; let maxX = -1; let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const paper = levels[Math.floor(y / BLOCK) * cols + Math.floor(x / BLOCK)];
      const darker = paper - luminance(data, i);
      // Less than 30 darker than the paper: paper. More than 90 darker: solid ink. Between: faded edge.
      const alpha = darker <= 30 ? 0 : darker >= 90 ? 255 : Math.round(((darker - 30) / 60) * 255);
      data[i + 3] = Math.min(data[i + 3], alpha);
      if (alpha > 0) {
        // Ink is deepened a little so a grey photo prints as a firm line.
        data[i] = Math.round(data[i] * 0.6); data[i + 1] = Math.round(data[i + 1] * 0.6); data[i + 2] = Math.round(data[i + 2] * 0.6);
      }
      if (alpha > 60) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const pad = 8;
  return { x: Math.max(0, minX - pad), y: Math.max(0, minY - pad), width: Math.min(width, maxX + pad + 1) - Math.max(0, minX - pad), height: Math.min(height, maxY + pad + 1) - Math.max(0, minY - pad) };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be opened as a picture.')); };
    img.src = url;
  });
}

const toBlob = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

/** A clean, cropped, transparent PNG File from a photo of a signature. */
export async function cleanSignatureFile(file) {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_WIDTH / (img.naturalWidth || img.width || MAX_WIDTH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const box = removePaper(image);
  if (!box) throw new Error('No signature was found in that picture. Sign in dark ink on white paper and try again.');
  ctx.putImageData(image, 0, 0);
  let out = document.createElement('canvas');
  out.width = box.width; out.height = box.height;
  out.getContext('2d').drawImage(canvas, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  let blob = await toBlob(out);
  // Too big for the 300 KB limit: shrink until it fits.
  while (blob && blob.size > MAX_BYTES && out.width > 120) {
    const smaller = document.createElement('canvas');
    smaller.width = Math.round(out.width * 0.75); smaller.height = Math.round(out.height * 0.75);
    smaller.getContext('2d').drawImage(out, 0, 0, smaller.width, smaller.height);
    out = smaller;
    blob = await toBlob(out);
  }
  if (!blob) throw new Error('The picture could not be prepared. Try another photo.');
  return new File([blob], 'signature.png', { type: 'image/png' });
}
