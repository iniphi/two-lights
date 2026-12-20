// Save and share a canvas as a PNG. Nothing is sent anywhere: a download, or the phone's own share sheet.
const toPng = c => new Promise(r => c.toBlob(r, 'image/png'));
const pad = n => String(n).padStart(2, '0');

export const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export function canShareFiles() {
  try { return !!navigator.share && !!navigator.canShare?.({ files: [new File(['x'], 'a.png', { type: 'image/png' })] }); } catch { return false; }
}

export async function saveCanvas(canvas, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await toPng(canvas));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** True if shared; false if the owner closed the sheet. */
export async function shareCanvas(canvas, name) {
  try { await navigator.share({ files: [new File([await toPng(canvas)], name, { type: 'image/png' })], title: 'Two lights' }); return true; } catch (e) { if (e?.name === 'AbortError') return false; throw e; }
}
