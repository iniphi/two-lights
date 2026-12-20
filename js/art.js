// The arithmetic of the art modes. No page and no camera in here. A picture is { data, width, height }, RGBA.
import { toByte } from './light.js';

/** Bytes of a picture, whether it is bytes already or linear light. */
export const bytesOf = p => (p.data instanceof Uint8ClampedArray ? p.data : Uint8ClampedArray.from(p.data, (v, i) => (i % 4 === 3 ? 255 : toByte(v))));

/** Red from the first picture, green from the second, blue from the third, with no alignment. */
export function mergeChannels(a, b, c) {
  if (a.width !== b.width || a.width !== c.width || a.height !== b.height || a.height !== c.height) throw new Error('The three pictures are not the same size.');
  const [r, g, bl] = [a, b, c].map(bytesOf), out = new Uint8ClampedArray(r.length);
  for (let i = 0; i < out.length; i += 4) { out[i] = r[i]; out[i + 1] = g[i + 1]; out[i + 2] = bl[i + 2]; out[i + 3] = 255; }
  return { data: out, width: a.width, height: a.height };
}

/** t = 0 gives a, t = 1 gives b. */
export function blend(a, b, t) {
  const x = bytesOf(a), y = bytesOf(b), s = Math.min(1, Math.max(0, t)), out = new Uint8ClampedArray(x.length);
  for (let i = 0; i < out.length; i++) out[i] = i % 4 === 3 ? 255 : Math.round(x[i] * (1 - s) + y[i] * s);
  return { data: out, width: a.width, height: a.height };
}

export const clampGap = s => Math.min(2, Math.max(0.1, Number.isFinite(s) ? s : 0.33));

/**
 * Pictures in a row on the page's ground, scaled to one height (the least), with a band below for words.
 * Gives { data, width, height, xs, panelWidths } so a caller can write a label under each.
 */
export function sideBySide(pictures, { gap = 8, band = 0, ground = [249, 249, 249] } = {}) {
  const height = Math.min(...pictures.map(p => p.height)), widths = pictures.map(p => Math.round(p.width * height / p.height));
  const width = widths.reduce((a, b) => a + b, 0) + gap * (pictures.length - 1), total = height + band, data = new Uint8ClampedArray(width * total * 4), xs = [];
  for (let i = 0; i < data.length; i += 4) { data[i] = ground[0]; data[i + 1] = ground[1]; data[i + 2] = ground[2]; data[i + 3] = 255; }
  let x0 = 0;
  pictures.forEach((p, n) => {
    const src = bytesOf(p);
    xs.push(x0);
    for (let y = 0; y < height; y++) {
      const sy = Math.min(p.height - 1, Math.floor(y * p.height / height));
      for (let x = 0; x < widths[n]; x++) {
        const sx = Math.min(p.width - 1, Math.floor(x * p.width / widths[n])), s = (sy * p.width + sx) * 4, o = (y * width + x0 + x) * 4;
        data[o] = src[s]; data[o + 1] = src[s + 1]; data[o + 2] = src[s + 2];
      }
    }
    x0 += widths[n] + gap;
  });
  return { data, width, height: total, xs, panelWidths: widths };
}

/** The rear cameras among the devices: video inputs, without those whose label says front. */
export const rearCameras = devices => devices.filter(d => d.kind === 'videoinput' && !/front|user|selfie/i.test(d.label ?? ''));

/** Only the laptop's own address may offer "Send to the laptop". */
export const isLaptopHost = hostname => hostname === 'localhost' || hostname === '127.0.0.1';
