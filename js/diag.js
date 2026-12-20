// The camera check: what this browser says about each camera, in plain lines, so a phone that will not
// blink can be understood from a screenshot. Each camera is opened on its own and let go before the next.

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The browser's name and version, as far as it tells. Samsung Internet has no torch control at all. */
export function browserOf(ua = globalThis.navigator?.userAgent ?? '') {
  const samsung = ua.match(/SamsungBrowser\/([\d.]+)/), edge = ua.match(/EdgA?\/([\d.]+)/), chrome = ua.match(/Chrome\/([\d.]+)/);
  const android = ua.match(/Android ([\d.]+)/), model = ua.match(/Android [\d.]+; ([^;)]+)\)/);
  const name = samsung ? `Samsung Internet ${samsung[1]}` : edge ? `Edge ${edge[1]}` : chrome ? `Chrome ${chrome[1]}` : 'not known';
  return { name, samsung: !!samsung, system: android ? `Android ${android[1]}${model ? `, ${model[1]}` : ''}` : 'not Android' };
}

const list = v => (Array.isArray(v) ? v.join(', ') : v === undefined ? 'not listed' : String(v));

/** One camera, opened alone: lines saying what it allows. */
async function oneCamera(device, media) {
  const lines = [`${device.label || 'A camera with no name'}`];
  let stream;
  try {
    const asked = media.getUserMedia({ video: { ...(device.deviceId ? { deviceId: { exact: device.deviceId } } : {}), zoom: true }, audio: false });
    stream = await Promise.race([asked, sleep(8000).then(() => { asked.then(s => s.getTracks().forEach(t => t.stop()), () => {}); throw Object.assign(new Error('no answer within 8 seconds'), { name: 'Timeout' }); })]);
  } catch (e) {
    lines.push(`  would not open: ${e?.name ?? 'error'}${e?.message ? ` (${e.message})` : ''}`);
    return lines;
  }
  const track = stream.getVideoTracks()[0];
  try {
    await sleep(500);
    let photo = null;
    try { if (globalThis.ImageCapture) photo = await Promise.race([new globalThis.ImageCapture(track).getPhotoCapabilities(), sleep(2000).then(() => null)]); } catch { photo = null; }
    const caps = track.getCapabilities?.() ?? {}, now = track.getSettings?.() ?? {};
    lines.push(`  opened: ${now.width ?? '?'} by ${now.height ?? '?'}${now.facingMode ? `, facing ${now.facingMode}` : ''}`);
    lines.push(`  torch: ${'torch' in caps ? (caps.torch ? 'can be switched' : 'listed, but not switchable') : 'not listed'}`);
    lines.push(`  flash for photos: ${photo ? list(photo.fillLightMode) : 'not known'}`);
    lines.push(`  zoom: ${caps.zoom ? `${caps.zoom.min} to ${caps.zoom.max}${caps.zoom.min < 1 ? ' (below 1 is a wider lens)' : ''}` : 'not listed'}`);
    lines.push(`  exposure: ${list(caps.exposureMode)}; white balance: ${list(caps.whiteBalanceMode)}; focus: ${list(caps.focusMode)}`);
  } finally {
    stream.getTracks().forEach(t => t.stop());
    await sleep(300);
  }
  return lines;
}

/** Every line of the check, for every camera the page can see. */
export async function checkCameras(media = globalThis.navigator?.mediaDevices) {
  const b = browserOf();
  const lines = [`Browser: ${b.name}`, `System: ${b.system}`, `Secure address: ${globalThis.isSecureContext ? 'yes' : 'no'}`,
    `Photo settings (ImageCapture): ${globalThis.ImageCapture ? 'yes' : 'no'}`];
  if (b.samsung) lines.push('Samsung Internet gives a page no way to switch the torch. Open this address in Chrome instead.');
  if (!media?.enumerateDevices) return [...lines, 'This browser lists no cameras.'];
  const cameras = (await media.enumerateDevices()).filter(d => d.kind === 'videoinput');
  lines.push(`Cameras: ${cameras.length}`);
  for (const d of cameras) lines.push(...await oneCamera(d, media));
  return lines;
}
