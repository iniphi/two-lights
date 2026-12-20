// The art section: three triple shots. ctx gives it the page's camera session, the last result, and a way back.
import { $ } from './dom.js';
import { release, sleep } from './camera.js';
import { paint } from './light.js';
import { mergeChannels, blend, sideBySide, clampGap, rearCameras } from './art.js';
import { saveCanvas, shareCanvas, canShareFiles, stamp } from './share.js';

export function initArt(ctx) {
  const say = t => { $('art-say').textContent = t; };
  let last = null, busy = false;

  function put(picture, labels = []) {
    const canvas = $('art-pic'), band = labels.length ? 34 : 0, row = sideBySide(Array.isArray(picture) ? picture : [picture], { band });
    canvas.width = row.width; canvas.height = row.height;
    const c = canvas.getContext('2d');
    c.putImageData(new ImageData(row.data, row.width, row.height), 0, 0);
    c.fillStyle = '#34282C';
    c.font = `${Math.max(14, Math.round(row.height / 30))}px Georgia, serif`;
    labels.forEach((t, i) => c.fillText(t, row.xs[i] + 6, row.height - band * 0.3, row.panelWidths[i] - 12));
    canvas.hidden = false; $('art-save').hidden = false; $('art-share').hidden = !canShareFiles();
  }

  const guarded = async job => {
    if (busy) return;
    busy = true;
    for (const b of document.querySelectorAll('#art button')) b.disabled = true;
    try { await job(); } catch (e) { say(`That did not work${e?.message ? ` (${e.message})` : ''}.`); } finally { busy = false; for (const b of document.querySelectorAll('#art button')) b.disabled = false; setLightsReady(); }
  };
  const setLightsReady = () => { $('art-lights').disabled = !ctx.result(); };

  $('gap').oninput = () => { $('gap-out').textContent = `${clampGap(+$('gap').value).toFixed(1)} s`; };

  $('art-rgb').onclick = () => guarded(async () => {
    const s = ctx.session();
    if (!s || $('live').hidden) return say('Open the live view first (press "Take another"), then take this one.');
    const gap = clampGap(+$('gap').value) * 1000, frames = [];
    say('Hold still. Three pictures are coming.');
    for (let i = 0; i < 3; i++) { if (i) await sleep(gap); frames.push(await s.grab()); }
    put(frames.length === 3 ? mergeChannels(...frames) : frames[0]);
    last = 'rgb';
    say(`Three pictures, ${(gap / 1000).toFixed(1)} s apart: red from the first, green from the second, blue from the third, not lined up. Still things look normal; moving things leave colour fringes.`);
  });

  const lights = () => {
    const r = ctx.result(), t = +$('mix').value, pic = p => ({ data: paint(p, null), width: p.width, height: p.height });
    return { pictures: [blend(pic(r.torch), pic(r.room), t), pic(r.room), pic(r.photo)], labels: [t === 0 ? 'Torch alone' : t === 1 ? 'Room alone (the slider at its end)' : `Torch ${100 - Math.round(t * 100)}%, room ${Math.round(t * 100)}%`, 'Room alone', 'Both'] };
  };
  const drawLights = () => { const l = lights(); put(l.pictures, l.labels); };
  $('art-lights').onclick = () => guarded(async () => {
    if (!ctx.result()) return say('Take a blink first; this one is made from it.');
    drawLights(); last = 'lights';
    say('From one blink: the torch alone (lit minus unlit), the room alone, and both. The slider blends the torch alone into the room alone.');
  });
  $('mix').oninput = () => { if (last === 'lights' && ctx.result()) drawLights(); };

  $('art-cams').onclick = () => guarded(async () => {
    const s = ctx.session();
    if (!s || $('live').hidden) return say('Open the live view first (press "Take another"), then take this one.');
    const devices = rearCameras(await navigator.mediaDevices.enumerateDevices());
    if (devices.length < 2) return say(devices.length ? 'Only one rear camera is visible to the page, so there is nothing to put beside it.' : 'No rear camera is visible to the page.');
    ctx.drop();
    await release(s);
    const shots = [], labels = [];
    try {
      for (const d of devices.slice(0, 3)) {
        say(`Taking a frame from ${d.label || 'a camera'}.`);
        const got = await ctx.open(d.deviceId, { zoom: true });
        if (got.problem) { say(got.problem); continue; }
        await sleep(400);
        shots.push(await got.session.grab()); labels.push(d.label || `Camera ${shots.length}`);
        // A phone may hide its zoom lens behind the main camera and switch to it when zoomed in far enough.
        // With fewer than three cameras visible, the first that can zoom gives one more frame at its furthest.
        const zoom = got.session.track.getCapabilities?.().zoom;
        // Zoomed out below 1x, a phone may switch to its super-wide lens; zoomed right in, to its zoom lens.
        const ends = devices.length < 3 && !labels.some(l => /zoomed/.test(l)) && zoom
          ? [zoom.min < 1 && ['out', zoom.min], zoom.max >= 2 && ['in', zoom.max]].filter(Boolean) : [];
        for (const [way, at] of ends) {
          try {
            await got.session.track.applyConstraints({ advanced: [{ zoom: at }] });
            await sleep(700);
            shots.push(await got.session.grab()); labels.push(`${d.label || 'Camera'}, zoomed ${way} to ${Math.round(at * 10) / 10}x`);
          } catch { /* this camera would not zoom after all */ }
        }
        await release(got.session);
      }
    } finally { ctx.restart(); }
    if (shots.length < 2) return say('Fewer than two cameras gave a picture.');
    put(shots, labels); last = 'cams';
    say(`${shots.length} frames from ${devices.length} cameras, one after another.`);
  });

  $('art-save').onclick = () => saveCanvas($('art-pic'), `two-lights-art-${stamp()}.png`);
  $('art-share').onclick = () => shareCanvas($('art-pic'), `two-lights-art-${stamp()}.png`).catch(() => say('Sharing did not work. Save it instead.'));
  setLightsReady();
  return { refresh: setLightsReady };
}
