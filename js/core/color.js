/**
 * Extracts a dominant/ambient color from artwork so pages can tint
 * their glass panels and background glow to match the art on screen —
 * this is what powers the "album-color-inspired accents" and dynamic
 * ambient backgrounds across artist/album pages.
 */

const swatchCache = new Map();

function averageColorFromImageData(data) {
  let r = 0, g = 0, b = 0, count = 0;
  for (let i = 0; i < data.length; i += 4 * 6) {
    const alpha = data[i + 3];
    if (alpha < 128) continue;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    count++;
  }
  if (!count) return null;
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

function boostSaturation([r, g, b], factor = 1.35) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2 / 255;
  const mix = (c) => Math.round(c + (c - l * 255) * (factor - 1));
  return [clampByte(mix(r)), clampByte(mix(g)), clampByte(mix(b))];
}

function clampByte(n) {
  return Math.min(255, Math.max(0, n));
}

export function toRgbString([r, g, b], alpha = 1) {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Resolve the ambient accent color for an image URL. Returns [r,g,b] or a fallback. */
export function extractAccentColor(imageUrl) {
  return new Promise((resolve) => {
    const fallback = [138, 99, 210]; // brand violet fallback
    if (!imageUrl) return resolve(fallback);
    if (swatchCache.has(imageUrl)) return resolve(swatchCache.get(imageUrl));

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 48;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const avg = averageColorFromImageData(data) || fallback;
        const boosted = boostSaturation(avg);
        swatchCache.set(imageUrl, boosted);
        resolve(boosted);
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = imageUrl;
  });
}

/** Applies an extracted accent color to CSS custom properties on a target element. */
export async function applyAmbientAccent(imageUrl, target = document.documentElement) {
  const rgb = await extractAccentColor(imageUrl);
  target.style.setProperty('--accent-rgb', rgb.join(', '));
  target.style.setProperty('--accent', toRgbString(rgb));
  return rgb;
}
