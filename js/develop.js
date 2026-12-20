// From the frames the camera caught to the room, the torch alone, and the clipped pixels.
import { sortFrames, align, combine, reader } from './light.js';

const MIN_SCORE = 0.5;
const MOVED = 'The phone moved too much to line the pictures up. Brace your elbows against your sides, hold it still, and try again.';

export function brightness(p) {
  const v = reader(p), n = p.width * p.height;
  let sum = 0, count = 0;
  for (let i = 0; i < n; i += 7) { sum += v(4 * i) + v(4 * i + 1) + v(4 * i + 2); count += 3; }
  return sum / count;
}

/** { room, torch, photo, clipped, width, height, ref } or { problem } in words. The frames are emptied. */
export function develop(frames, { maxShift = Math.round(frames[0].width / 20) } = {}) {
  const sorted = sortFrames(frames.map(brightness));
  if (!sorted.kinds) return { problem: sorted.reason };
  const kinds = [...sorted.kinds], ref = kinds.findIndex(k => k !== null);
  const shifts = frames.map((f, i) => (kinds[i] === null ? null : i === ref ? { dx: 0, dy: 0, score: 1 } : align(frames[ref], f, maxShift)));
  shifts.forEach((s, i) => { if (s && (s.score < MIN_SCORE || Math.abs(s.dx) > maxShift + 1 || Math.abs(s.dy) > maxShift + 1)) { kinds[i] = null; shifts[i] = null; } });
  if (kinds.filter(k => k === 0).length < 2 || kinds.filter(k => k === 1).length < 2) { frames.length = 0; return { problem: MOVED }; }
  const out = combine(frames, kinds, shifts);
  frames.forEach(f => { f.data = null; });
  frames.length = 0;
  return { ...out, photo: out.lit[0], torch: out.lights[0], ref, shifts };
}
