// The rear camera and its torch. Whatever a phone cannot do comes back as words, never as an exception.
// A session is { track, grab, stream }: grab() gives one picture { data, width, height } of what the camera sees now.
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const LONG_SIDE = 960; // frames are kept no larger than this, for memory
export const PHASES = [0, 1, 0, 1, 0, 1, 0, 1]; // torch off, on, four times each
export const PHASE_FRAMES = 3; // about 300 ms a phase at the default pace

export const SAYS = {
  secure: 'The camera needs an https address. Open this page from its https address, or over the USB cable at http://localhost:8378 (see the README).',
  NotAllowedError: 'The camera was refused. Allow the camera for this page in Chrome\'s site settings, then reload.',
  NotFoundError: 'No camera was found on this phone.',
  NotReadableError: 'The camera is in use by another app. Close that app and try again.',
  OverconstrainedError: 'No rear camera was found on this phone.',
  torch: 'This phone\'s browser gives no way to switch the torch. Without it there is nothing to blink.',
  hidden: 'The page was hidden, so the camera was stopped. Open it again to carry on.',
};

export const problemFor = e => SAYS[e?.name] ?? `The camera would not open${e?.name ? ` (${e.name})` : ''}.`;

export async function openCamera(video, deviceId, media = globalThis.navigator?.mediaDevices, { zoom = false } = {}) {
  if (!globalThis.isSecureContext || !media?.getUserMedia) return { problem: SAYS.secure };
  let stream;
  try { stream = await media.getUserMedia({ video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }), width: { ideal: 1280 }, height: { ideal: 720 }, ...(zoom ? { zoom: true } : {}) }, audio: false }); } catch (e) { return { problem: problemFor(e) }; }
  const track = stream.getVideoTracks()[0];
  if (!track) { stream.getTracks().forEach(t => t.stop()); return { problem: SAYS.NotFoundError }; }
  video.srcObject = stream;
  await video.play().catch(() => {});
  for (let i = 0; i < 60 && !video.videoWidth; i++) await sleep(50);
  const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true });
  const grab = () => {
    const scale = Math.min(1, LONG_SIDE / Math.max(video.videoWidth, video.videoHeight)), w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
    canvas.width = w; canvas.height = h;
    context.drawImage(video, 0, 0, w, h);
    return { data: context.getImageData(0, 0, w, h).data, width: w, height: h };
  };
  return { session: { track, grab, stream, closed: false } };
}

const KEPT = 'two-lights-camera';

/** Some phones say what a camera can do only once it is running, or once asked for photo settings. */
async function wake(track) {
  try { if (globalThis.ImageCapture) await Promise.race([new globalThis.ImageCapture(track).getPhotoCapabilities(), sleep(2000)]); } catch { /* not every phone has it */ }
  for (let i = 0; i < 10 && !allows(track).torch; i++) await sleep(100);
}

/**
 * A phone with several rear lenses may give the browser one with no torch beside it. Open the one kept
 * from last time, else the one the browser picks, else each rear camera in turn, and keep the first that
 * can switch its torch. Resolves as openCamera does, with `tried` naming what was tried when none could.
 */
export async function torchCamera(video, open = openCamera, media = globalThis.navigator?.mediaDevices, store = globalThis.localStorage) {
  const tried = [], seen = new Set();
  let last = null;
  const attempt = async id => {
    const got = await open(video, id, media);
    if (got.problem) return got;
    const track = got.session.track, own = track.getSettings?.().deviceId ?? id;
    if (own) seen.add(own);
    await wake(track);
    if (allows(track).torch) { if (own) store?.setItem?.(KEPT, own); return got; }
    tried.push(track.label || 'a camera');
    if (last) await release(last.session);
    last = got;
    return null;
  };
  const keep = got => { if (last && last !== got) release(last.session); return got; };
  const kept = store?.getItem?.(KEPT);
  let got = kept ? await attempt(kept) : null;
  if (got?.problem) got = null;                     // the kept one is gone: start again
  got ??= await attempt(undefined);
  if (got) return keep(got);
  const rear = (await media.enumerateDevices?.().catch(() => []) ?? [])
    .filter(d => d.kind === 'videoinput' && !seen.has(d.deviceId) && !/front|user/i.test(d.label));
  for (const d of rear) {
    got = await attempt(d.deviceId);
    if (got && !got.problem) return keep(got);
  }
  if (!last) return got ?? { problem: SAYS.torch };
  last.tried = tried;
  return last;
}

/** Which of these the phone lets us lock, from what it says it can do. */
export function allows(track) {
  const caps = track.getCapabilities?.() ?? {}, manual = key => Array.isArray(caps[key]) && caps[key].includes('manual');
  return { torch: !!caps.torch, exposure: manual('exposureMode'), whiteBalance: manual('whiteBalanceMode'), focus: manual('focusMode') };
}

const LOCKS = [['exposure', 'exposureMode', ['exposureTime', 'iso']], ['whiteBalance', 'whiteBalanceMode', ['colorTemperature']], ['focus', 'focusMode', ['focusDistance']]];

// Fix each setting at the value it settled on, only where the phone lists manual for it.
async function lockSettled(track) {
  const caps = track.getCapabilities?.() ?? {}, now = track.getSettings?.() ?? {}, locked = {};
  for (const [name, mode, values] of LOCKS) {
    if (!allows(track)[name]) { locked[name] = false; continue; }
    const set = { [mode]: 'manual' };
    for (const v of values) if (caps[v] !== undefined && now[v] !== undefined) set[v] = now[v];
    try { await track.applyConstraints({ advanced: [set] }); locked[name] = true; } catch { locked[name] = false; }
  }
  return locked;
}

const torch = async (session, on) => { await session.track.applyConstraints({ advanced: [{ torch: on }] }); session.torchOn = on; };

/** Torch off, tracks stopped. Safe to call twice, and on a session that failed half-way. */
export async function release(session) {
  if (session.closed) return;
  session.closed = true;
  session.unguard?.();
  if (session.torchOn) await session.track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
  session.torchOn = false;
  session.track.stop();
  session.stream?.getTracks().forEach(t => t.stop());
}

/** Let the camera go when the page is hidden, then say so through onHidden. */
export function guard(session, onHidden) {
  const watch = () => { if (document.hidden && !session.closed) { release(session); onHidden?.(); } };
  document.addEventListener('visibilitychange', watch);
  session.unguard = () => document.removeEventListener('visibilitychange', watch);
}

/** Settle with the torch on, lock, blink. { frames, commands, allows, locked } or { problem }. The camera is released either way. */
export async function capture(session, { frameMs = session.frameMs ?? 100, settleMs = session.settleMs ?? 900, onProgress = () => {} } = {}) {
  const frames = [], commands = [], can = allows(session.track), total = PHASES.length * PHASE_FRAMES, alive = () => { if (session.closed) throw new Error('closed'); };
  try {
    if (!can.torch) return { problem: SAYS.torch, allows: can };
    await torch(session, true);
    await sleep(settleMs);
    alive();
    const locked = await lockSettled(session.track);
    for (const on of PHASES) {
      await torch(session, !!on);
      commands.push({ t: performance.now(), on: !!on });
      for (let i = 0; i < PHASE_FRAMES; i++) {
        const start = performance.now();
        alive();
        frames.push({ ...(await session.grab()), t: performance.now() });
        onProgress(frames.length / total);
        await sleep(Math.max(0, frameMs - (performance.now() - start)));
      }
    }
    return { frames, commands, allows: can, locked };
  } catch (e) {
    frames.length = 0;
    return { problem: session.closed ? SAYS.hidden : `The camera stopped half-way${e?.name ? ` (${e.name})` : ''}. Try again.`, allows: can };
  } finally {
    await release(session);
  }
}
