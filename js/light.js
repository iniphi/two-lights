// The arithmetic of two lights. No page and no camera in here, so Node can test all of it.
// A picture is { data, width, height }, RGBA. Bytes are sRGB; a Float32Array is linear light, 0 to 1.

export const CARD = 0.9; // the card's white patch sends back this share of the light that falls on it
const CLOSE = 0.04; // OKLab: twice the least step an eye sees (0.02), which leaves room for one phone picture's noise
const MIN_CONTRAST = 0.03;
const CLIPPED = 0.98; // linear; about byte 253 and up

/* ---- sRGB and OKLab (Ottosson's published matrices) ---- */

export const toLinear = v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toByte = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
const LUT = Float32Array.from({ length: 256 }, (_, i) => toLinear(i));
export const reader = p => (p.data instanceof Uint8ClampedArray ? i => LUT[p.data[i]] : i => p.data[i]);

export function labOf([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const toLab = (red, green, blue) => labOf([toLinear(red), toLinear(green), toLinear(blue)]);

export function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return hexOf([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]);
}
export const hexOf = rgb => '#' + rgb.map(v => toByte(v).toString(16).padStart(2, '0')).join('');
export const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/* ---- which frames are lit ---- */

/** kinds[i] is 0 for unlit, 1 for lit, null for in between. Or { kinds: null, reason } when the torch did nothing clear. */
export function sortFrames(means) {
  const sorted = [...means].sort((a, b) => a - b), q = Math.max(1, sorted.length >> 2);
  const middle = a => a[a.length >> 1], low = middle(sorted.slice(0, q)), high = middle(sorted.slice(-q)), span = high - low;
  if (!(high > 0) || span / high < MIN_CONTRAST) return { kinds: null, reason: 'The torch made no clear difference to the picture. Come closer to the thing, or find a dimmer spot, and try again.' };
  const kinds = means.map(m => (m >= low + 0.75 * span ? 1 : m <= low + 0.25 * span ? 0 : null));
  if (kinds.filter(k => k === 0).length < 2 || kinds.filter(k => k === 1).length < 2) return { kinds: null, reason: 'Too few pictures were clearly lit or clearly unlit. Try again.' };
  return { kinds, low, high };
}

/* ---- line up: shift found on gradient magnitude, coarse to fine ---- */

const pyramids = new WeakMap();

function pyramid(p) {
  if (pyramids.has(p)) return pyramids.get(p);
  const byte = p.data instanceof Uint8ClampedArray, d = p.data;
  let w = p.width, h = p.height, g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) { const k = 4 * i, y = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]; g[i] = byte ? y : 255 * Math.sqrt(Math.max(0, y)); }
  g = blur(g, w, h);
  const levels = [];
  for (;;) {
    levels.push({ m: gradient(g, w, h), w, h });
    if (Math.min(w, h) < 64 || levels.length >= 5) break;
    const hw = w >> 1, hh = h >> 1, s = new Float32Array(hw * hh);
    for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) s[y * hw + x] = (g[2 * y * w + 2 * x] + g[2 * y * w + 2 * x + 1] + g[(2 * y + 1) * w + 2 * x] + g[(2 * y + 1) * w + 2 * x + 1]) / 4;
    g = s; w = hw; h = hh;
  }
  pyramids.set(p, levels);
  return levels;
}

function blur(g, w, h) {
  const t = new Float32Array(g.length), o = new Float32Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = (g[y * w + Math.max(x - 1, 0)] + g[y * w + x] + g[y * w + Math.min(x + 1, w - 1)]) / 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = (t[Math.max(y - 1, 0) * w + x] + t[y * w + x] + t[Math.min(y + 1, h - 1) * w + x]) / 3;
  return o;
}

function gradient(g, w, h) {
  const m = new Float32Array(g.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) m[y * w + x] = Math.hypot(g[y * w + x + 1] - g[y * w + x - 1], g[(y + 1) * w + x] - g[(y - 1) * w + x]);
  return m;
}

// Normalised correlation, so a change of light does not matter: A(x, y) against B(x + dx, y + dy).
function ncc(A, B, dx, dy) {
  const { w, h } = A, x0 = Math.max(2, 2 - dx), x1 = Math.min(w - 2, w - 2 - dx), y0 = Math.max(2, 2 - dy), y1 = Math.min(h - 2, h - 2 - dy);
  if (x1 - x0 < w / 2 || y1 - y0 < h / 2) return -1;
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const a = A.m[y * w + x], b = B.m[(y + dy) * w + x + dx];
    n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
  }
  const va = saa - sa * sa / n, vb = sbb - sb * sb / n;
  return va > 0 && vb > 0 ? (sab - sa * sb / n) / Math.sqrt(va * vb) : 0;
}

/** Where the frame sits against the reference: reference(x, y) is frame(x + dx, y + dy). Good to about half a pixel. */
export function align(reference, frame, maxShift = 24) {
  const A = pyramid(reference), B = pyramid(frame), top = A.length - 1;
  let best = { s: -2, dx: 0, dy: 0 };
  const scan = (l, cx, cy, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const s = ncc(A[l], B[l], cx + dx, cy + dy);
      if (s > best.s) best = { s, dx: cx + dx, dy: cy + dy };
    }
  };
  scan(top, 0, 0, Math.ceil(maxShift / 2 ** top) + 1);
  for (let l = top - 1; l >= 0; l--) { const cx = best.dx * 2, cy = best.dy * 2; best = { s: -2, dx: cx, dy: cy }; scan(l, cx, cy, 1); }
  const peak = (s0, sm, sp) => { const d = sm - 2 * s0 + sp; return d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (sm - sp) / d)) : 0; };
  const at = (dx, dy) => ncc(A[0], B[0], dx, dy);
  return { dx: best.dx + peak(best.s, at(best.dx - 1, best.dy), at(best.dx + 1, best.dy)), dy: best.dy + peak(best.s, at(best.dx, best.dy - 1), at(best.dx, best.dy + 1)), score: best.s };
}

/* ---- subtract ---- */

function accumulate(sum, frame, { dx, dy }, clipped) {
  const { width: w, height: h } = frame, v = reader(frame), edge = (a, n) => Math.min(n - 1, Math.max(0, a));
  for (let y = 0; y < h; y++) {
    const sy = edge(y + dy, h), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = edge(x + dx, w), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
      const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4, o = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) sum[o + k] += (v(a + k) * (1 - fx) + v(b + k) * fx) * (1 - fy) + (v(c + k) * (1 - fx) + v(d + k) * fx) * fy;
      const n = (Math.round(sy) * w + Math.round(sx)) * 4;
      if (v(n) >= CLIPPED || v(n + 1) >= CLIPPED || v(n + 2) >= CLIPPED) clipped[y * w + x] = 1;
    }
  }
}

/**
 * kinds[i] is null (left out), 0 (unlit: the room alone) or k (lit by light k). Gives the room, and for
 * each light k its mean as photographed (lit[k - 1]) and with the room taken away (lights[k - 1]).
 * clipped marks pixels that reached white in any frame kept; every picture carries it.
 */
export function combine(frames, kinds, shifts) {
  const { width, height } = frames[0], n = width * height, top = Math.max(0, ...kinds.filter(k => k !== null));
  const means = Array.from({ length: top + 1 }, () => ({ data: new Float32Array(n * 4), width, height })), counts = new Array(top + 1).fill(0), clipped = new Uint8Array(n);
  frames.forEach((f, i) => { if (kinds[i] === null || !shifts[i]) return; counts[kinds[i]]++; accumulate(means[kinds[i]].data, f, shifts[i], clipped); });
  means.forEach((m, k) => { for (let i = 0; i < m.data.length; i++) m.data[i] = i % 4 === 3 ? 1 : m.data[i] / (counts[k] || 1); m.clipped = clipped; });
  const room = means[0], lit = means.slice(1);
  const lights = lit.map(l => ({ data: l.data.map((x, i) => (i % 4 === 3 ? 1 : x - room.data[i])), width, height, clipped }));
  return { room, lit, lights, clipped, width, height };
}

/* ---- colours ---- */

/** Robust mean colour (linear) of a disc: clipped pixels left out, the top and bottom tenth of each channel trimmed. Null if too little is usable. */
export function patch(p, x, y, radius) {
  const v = reader(p), cx = Math.round(x), cy = Math.round(y), chan = [[], [], []];
  let total = 0;
  for (let j = Math.max(0, cy - radius); j <= Math.min(p.height - 1, cy + radius); j++) for (let i = Math.max(0, cx - radius); i <= Math.min(p.width - 1, cx + radius); i++) {
    if ((i - cx) ** 2 + (j - cy) ** 2 > radius * radius) continue;
    total++;
    if (p.clipped?.[j * p.width + i]) continue;
    for (let k = 0; k < 3; k++) chan[k].push(v((j * p.width + i) * 4 + k));
  }
  const used = chan[0].length;
  if (used < 5 || used < total * 0.4) return null;
  const rgb = chan.map(c => { c.sort((a, b) => a - b); const cut = Math.floor(c.length * 0.1), s = c.slice(cut, c.length - cut); return s.reduce((a, b) => a + b, 0) / s.length; });
  return { rgb, used, total };
}

/** A colour as the thing itself returns it, once the card patch's colour (the light, times CARD) is taken out. */
export const underLight = (colour, white) => colour.map((c, i) => (white[i] > 1e-6 ? c * CARD / white[i] : 0));

/** Pixels for a canvas. White null shows the picture as it is. */
export function paint(p, white) {
  const out = new Uint8ClampedArray(p.data.length), s = white ? white.map(w => (w > 1e-6 ? CARD / w : 0)) : [1, 1, 1];
  for (let i = 0; i < out.length; i += 4) { out[i] = toByte(p.data[i] * s[0]); out[i + 1] = toByte(p.data[i + 1] * s[1]); out[i + 2] = toByte(p.data[i + 2] * s[2]); out[i + 3] = 255; }
  return out;
}

/** The room's light against the torch's, from the card in each: red against blue. */
export function warmth(roomWhite, torchWhite) {
  const ratio = (roomWhite[0] / roomWhite[2]) / (torchWhite[0] / torchWhite[2]), peak = Math.max(...roomWhite);
  return { word: ratio > 1.08 ? 'warmer' : ratio < 0.92 ? 'cooler' : 'about the same', ratio, hex: hexOf(roomWhite.map(c => 0.85 * c / peak)) };
}

/** a and b hold one corrected colour (linear) per light. 'part' is close in one light and apart in another. */
export function matches(a, b) {
  const distances = a.map((c, i) => distance(labOf(c), labOf(b[i]))), close = distances.map(d => d <= CLOSE);
  return { distances, verdict: close.every(Boolean) ? 'match' : close.some(Boolean) ? 'part' : 'differ' };
}

/* ---- the room's own light: daylight and lamplight ---- */

// Stand-in white points, linear camera RGB at peak 1, for a light not yet measured: D65 daylight (about 6500 K)
// is equal red, green and blue; a 2700 K lamp is the Planckian colour 255, 169, 87 in sRGB, here as linear light.
// They are textbook sRGB values, not any one phone's camera, so they are a stand-in and the page says so.
export const STAND_IN = { daylight: [1, 1, 1], lamplight: [1, 0.4, 0.1] };
// The room is called lamplight when its red-to-blue ratio is over this times the torch's (warmth's ratio), else daylight.
// 1.25 sits well above the 1.08 where warmth says "warmer", so only a clearly warmer room is lamplight.
export const LAMP_RATIO = 1.25;

export const labelFor = (roomWhite, torchWhite) => (warmth(roomWhite, torchWhite).ratio > LAMP_RATIO ? 'lamplight' : 'daylight');

/**
 * on is { daylight, lamplight } (booleans); saved is the measured lights, newest first: { white, time, label }.
 * Gives the whites to add and the names that had to be stood in. A stand-in is given the mean peak of what was
 * measured, so a measured light and a stand-in are of a like strength.
 */
export function chooseLights(on, saved) {
  const names = ['daylight', 'lamplight'], latest = n => saved.find(s => s.label === n);
  const peaks = names.map(latest).filter(Boolean).map(s => Math.max(...s.white));
  const base = peaks.length ? peaks.reduce((a, b) => a + b, 0) / peaks.length : 1;
  const whites = [], standIn = [];
  for (const n of names) {
    if (!on[n]) continue;
    const m = latest(n);
    if (m) whites.push(m.white); else { whites.push(STAND_IN[n].map(c => c * base)); standIn.push(n); }
  }
  return { whites, standIn };
}

/** The lights added, each at the strength it was measured, then scaled so the brightest channel is 1. */
export function mixLights(whites) {
  const sum = [0, 1, 2].map(k => whites.reduce((a, w) => a + w[k], 0)), peak = Math.max(...sum);
  return peak > 0 ? sum.map(c => c / peak) : [1, 1, 1];
}

/** torchColour is a thing's colour under the torch, card-calibrated (underLight). Under no light it stays; else it is multiplied channel by channel. */
export function underRoomLight(torchColour, whites) {
  if (!whites.length) return torchColour;
  const light = mixLights(whites);
  return torchColour.map((c, i) => c * light[i]);
}
