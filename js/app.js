// The page: one screen at a time. Live view, the blink, then the result and what is read from it.
import { $, el } from './dom.js';
import { openCamera, torchCamera, capture, allows, guard, release, sleep, SAYS } from './camera.js';
import { develop } from './develop.js';
import { paint, patch, underLight, warmth, matches, hexOf, CARD, labelFor, chooseLights, underRoomLight } from './light.js';
import { isLaptopHost } from './art.js';
import { initArt } from './artpage.js';
import { checkCameras } from './diag.js';
import { saveCanvas, shareCanvas, canShareFiles, stamp } from './share.js';

const LIGHTS = ['torch light', 'room light'];
const NAMES = { torch: 'Torch', exposure: 'Exposure', whiteBalance: 'White balance', focus: 'Focus' };
const KEY = 'twolights.lights', KEEP = 20;
let session = null, result = null, white = null, view = 'torch', step = 'white', pair = [], spotNow = null, spotC = null, can = null, locked = null, measured = null;

const say = text => { $('say').textContent = text; };
const show = name => {
  for (const s of document.querySelectorAll('[data-screen]')) s.hidden = s.id !== name;
  $('stage').hidden = name === 'result';
  $('art').hidden = name === 'hold';
};

/* ---- the room's lights, kept on this phone ---- */

const loadLights = () => {
  try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v.filter(l => Array.isArray(l?.white) && l.white.length === 3 && ['daylight', 'lamplight'].includes(l.label)) : []; } catch { return []; }
};
const saveLights = () => { try { localStorage.setItem(KEY, JSON.stringify(lights)); } catch { /* storage may be off; the page still works */ } };
let lights = loadLights();

function showMeasured() {
  if (!measured) return;
  const other = measured.label === 'daylight' ? 'lamplight' : 'daylight';
  $('room-label').textContent = `Measured ${new Date(measured.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, called ${measured.label}.`;
  $('relabel').textContent = `Call it ${other}`;
}
$('relabel').onclick = () => { if (!measured) return; measured.label = measured.label === 'daylight' ? 'lamplight' : 'daylight'; saveLights(); showMeasured(); underNow(); };

const cap = s => s[0].toUpperCase() + s.slice(1);
function underNow() {
  if (!spotC) return;
  const on = { daylight: $('daylight').getAttribute('aria-pressed') === 'true', lamplight: $('lamplight').getAttribute('aria-pressed') === 'true' };
  const { whites, standIn } = chooseLights(on, lights), hex = hexOf(underRoomLight(spotC[0], whites)), names = ['daylight', 'lamplight'].filter(n => on[n]);
  $('under-sw').style.background = hex;
  $('under-hex').textContent = hex;
  $('under-name').textContent = names.length ? `Under ${names.join(' and ')}${names.length > 1 ? ' together' : ''}` : 'Under the torch alone';
  $('under-note').textContent = standIn.length ? `${standIn.map(cap).join(' and ')}: not yet measured; a standard light stands in (daylight about 6500 K, lamplight about 2700 K).` : '';
}
for (const id of ['daylight', 'lamplight']) $(id).onclick = () => { $(id).setAttribute('aria-pressed', String($(id).getAttribute('aria-pressed') !== 'true')); underNow(); };

/* ---- on its own: where it is served from ---- */

$('send').hidden = !isLaptopHost(location.hostname);
$('secure-note').hidden = !!globalThis.isSecureContext;
if (globalThis.isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (canShareFiles()) $('share').hidden = false;
$('save').onclick = () => saveCanvas($('pic'), `two-lights-${stamp()}.png`);
$('share').onclick = () => shareCanvas($('pic'), `two-lights-${stamp()}.png`).catch(() => say('Sharing did not work. Save it instead.'));

function listCaps() {
  const word = (k, yes, no) => (!can ? 'not known until the camera is open' : can[k] ? yes : no);
  $('caps').replaceChildren(...Object.entries(NAMES).map(([k, name]) => el('li', {}, `${name}: ${k === 'torch' ? word(k, 'can be switched', 'cannot be switched') : word(k, 'can be locked', 'cannot be locked')}${locked?.[k] ? ' (locked for the last picture)' : ''}`)));
}

async function start(note, deviceId) {
  show('live');
  $('go').disabled = true;
  $('retry').hidden = true;
  say(note ?? 'Opening the camera.');
  const open = globalThis.twoLightsCamera ?? openCamera;
  const got = deviceId ? await open($('video'), deviceId) : await torchCamera($('video'), open);
  if (got.problem) { say(got.problem); $('retry').hidden = false; return; }
  session = got.session;
  guard(session, () => { session = null; $('go').disabled = true; $('retry').hidden = false; $('video').srcObject = null; say(SAYS.hidden); });
  can = allows(session.track);
  listCaps();
  if (!can.torch) {
    const n = got.tried?.length ?? 0;
    say(SAYS.torch + (n > 1 ? ` Tried ${n} rear cameras: ${got.tried.join('; ')}.` : ''));
    $('retry').hidden = false; return;
  }
  $('go').disabled = false;
  say(note ?? 'Ready. Hold the phone steady, then press the button.');
}

$('retry').onclick = () => start();
document.addEventListener('visibilitychange', () => { if (!document.hidden && !session && !$('live').hidden) start(); });

$('go').onclick = async () => {
  const s = session;
  if (!s) return;
  show('hold');
  $('bar').value = 0;
  say('Hold still. The torch is blinking.');
  const got = await capture(s, { onProgress: p => { $('bar').value = p; } });
  session = null;
  $('video').srcObject = null;
  if (got.allows) { can = got.allows; locked = got.locked ?? locked; }
  if (got.problem) return start(got.problem);
  say('Lining the pictures up.');
  await sleep(30);
  const done = develop(got.frames);
  if (done.problem) return start(done.problem);
  showResult(done);
};

/* ---- the result ---- */

function showResult(done) {
  result = done; white = null; view = 'torch'; step = 'white'; pair = []; spotNow = null; spotC = null; measured = null; art.refresh();
  $('pic').width = done.width; $('pic').height = done.height;
  for (const id of ['room-line', 'spot']) $(id).hidden = true;
  $('nocard').hidden = false; $('match').disabled = true; $('verdict').textContent = '';
  ask('Tap the white patch of your card in the picture.');
  clearPins(); draw(); show('result');
  say('The torch picture and the room picture are ready.');
  $('pic').focus({ preventScroll: true });
}

const ask = text => { $('prompt').textContent = text; };

function draw() {
  const p = { torch: result.torch, room: result.room, photo: result.photo }[view], w = white && view !== 'photo' ? white[view] : null;
  $('pic').getContext('2d').putImageData(new ImageData(paint(p, w), p.width, p.height), 0, 0);
  for (const b of $('views').children) b.setAttribute('aria-pressed', String(b.dataset.view === view));
}

for (const b of $('views').children) b.onclick = () => { view = b.dataset.view; draw(); };

function clearPins() { for (const p of $('wrap').querySelectorAll('.pin:not(.ghost)')) p.remove(); }
function pin(fx, fy, text) {
  const p = el('span', { className: 'pin' }, text);
  p.style.left = fx * 100 + '%'; p.style.top = fy * 100 + '%';
  $('wrap').append(p);
}

// Both lights' colour of one place, with the card taken out; null if it is too bright to read.
function colours(x, y) {
  const r = Math.round(result.width / 80), read = [result.torch, result.room].map((p, i) => { const got = patch(p, x, y, r); return got && underLight(got.rgb, white[i === 0 ? 'torch' : 'room']); });
  return read.every(Boolean) ? read : null;
}

function tap(fx, fy) {
  const x = fx * result.width, y = fy * result.height;
  if (step === 'white') return readCard(x, y);
  const c = colours(x, y);
  if (!c) return say('That place is too bright to read, where the picture reached white. Tap somewhere else.');
  if (step === 'pick') { clearPins(); pair = []; $('verdict').textContent = ''; pin(fx, fy, ''); return spot(c); }
  pair.push(c); pin(fx, fy, pair.length === 1 ? 'A' : 'B');
  if (pair.length === 1) { step = 'm2'; return ask('Now tap the second thing.'); }
  const m = matches(pair[0], pair[1]), [near, far] = m.distances[0] <= m.distances[1] ? [0, 1] : [1, 0];
  const nums = m.distances.map(d => d.toFixed(2)).join(' and ');
  $('verdict').textContent = { match: 'They match in both lights.', differ: 'They are different in both lights.', part: `They match in the ${LIGHTS[near]} but part in the ${LIGHTS[far]}.` }[m.verdict] + ` (distance ${nums}.)`;
  step = 'pick'; pair = []; ask('Tap any thing to see its colour.'); say('Compared.');
}

function readCard(x, y) {
  const r = Math.round(result.width / 50), t = patch(result.torch, x, y, r), m = patch(result.room, x, y, r);
  if (!t || !m) return say('That part is too bright to read. Tap a different part of the white patch, or press "I have no card".');
  if (Math.max(...t.rgb) < 0.02) return say('The torch hardly lit that spot. Tap the white patch of the card.');
  white = { torch: t.rgb, room: m.rgb, card: true };
  const w = warmth(m.rgb, t.rgb);
  $('room-sw').style.background = w.hex;
  $('room-text').textContent = `The room's light is ${w.word === 'about the same' ? 'about the same as' : w.word + ' than'} the torch's.`;
  measured = { white: m.rgb, time: new Date().toISOString(), label: labelFor(m.rgb, t.rgb) };
  lights = [measured, ...lights].slice(0, KEEP);
  saveLights(); showMeasured();
  $('room-line').hidden = false;
  afterWhite('Card read. Tap any thing to see its colour.');
}

$('nocard').onclick = () => {
  white = { torch: [CARD, CARD, CARD], room: [CARD, CARD, CARD], card: false };
  $('room-line').hidden = true;
  afterWhite('Using the torch as it is. The colours are less sure without the card.');
};

function afterWhite(words) {
  step = 'pick'; $('nocard').hidden = true; $('match').disabled = false;
  ask('Tap any thing to see its colour.'); say(words); draw();
}

function spot(c) {
  spotNow = c.map(hexOf);
  $('spots').replaceChildren(...c.map((rgb, i) => { const sw = el('span', { className: 'sw' }); sw.style.background = spotNow[i]; return el('div', { className: 'swrow' }, sw, el('p', {}, `In the ${LIGHTS[i]} `, el('code', {}, spotNow[i]))); }));
  spotC = c;
  $('spot').hidden = false;
  underNow();
}

$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(spotNow.map((h, i) => `${LIGHTS[i]} ${h}`).join('\n')); say('Copied the two hex codes.'); } catch { say('This browser would not copy. The codes are on the screen.'); }
};

$('match').onclick = () => { step = 'm1'; pair = []; clearPins(); $('spot').hidden = true; $('verdict').textContent = ''; ask('Tap the first thing.'); };

$('pic').onclick = e => { const r = $('pic').getBoundingClientRect(); $('cursor').hidden = true; tap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
let at = [0.5, 0.5];
$('pic').onkeydown = e => {
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (move) at = [Math.min(1, Math.max(0, at[0] + move[0] * 0.04)), Math.min(1, Math.max(0, at[1] + move[1] * 0.04))];
  else if (e.key === 'Enter' || e.key === ' ') tap(...at);
  else return;
  e.preventDefault();
  $('cursor').hidden = false; $('cursor').style.left = at[0] * 100 + '%'; $('cursor').style.top = at[1] * 100 + '%';
};
$('pic').onblur = () => { $('cursor').hidden = true; };

$('send').onclick = async () => {
  const blob = await new Promise(r => $('pic').toBlob(r, 'image/png'));
  say('Sending.');
  try {
    const sent = await fetch('/send', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob }), data = await sent.json();
    say(sent.ok ? `Sent. ${data.saved} is in Pictures/Two lights on the laptop.` : data.error);
  } catch { say('The laptop did not answer. Is serve.py still running, and the cable still plugged in?'); }
};

$('again').onclick = () => { result = null; white = null; start(); };

const art = initArt({ session: () => session, result: () => result, drop: () => { session = null; }, open: (id, opts) => (globalThis.twoLightsCamera ?? openCamera)($('video'), id, undefined, opts), restart: () => start() });
// The camera check: the live camera is let go first, since a phone opens one camera at a time.
$('check').onclick = async () => {
  $('check').disabled = true;
  $('check-out').hidden = false;
  $('check-out').textContent = 'Checking each camera in turn.';
  if (session) { const s = session; session = null; await release(s); }
  try { $('check-out').textContent = (await checkCameras()).join('\n'); }
  catch (e) { $('check-out').textContent = `The check stopped: ${e?.name ?? 'error'}`; }
  $('check').disabled = false;
  $('check-copy').hidden = !navigator.clipboard?.writeText;
  start();
};
$('check-copy').onclick = () => navigator.clipboard.writeText($('check-out').textContent).then(() => say('The check is copied.'), () => say('Copying did not work. Take a screenshot instead.'));
listCaps();
start().finally(() => { document.documentElement.dataset.ready = 'yes'; });
addEventListener('pagehide', () => { if (session) release(session); });
