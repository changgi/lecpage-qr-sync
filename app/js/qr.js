// qr.js — QR drawing on top of the vendored qrcode-generator (no network needed).
export function drawQr(canvas, text, { size = 380, margin = 3, dark = '#191410', light = '#ffffff' } = {}) {
  if (!canvas) return;
  const qr = window.qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();

  const count = qr.getModuleCount();
  const cell = Math.max(1, Math.floor((size - margin * 2) / count));
  const drawn = cell * count + margin * 2;

  canvas.width = drawn;
  canvas.height = drawn;
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, drawn, drawn);
  ctx.fillStyle = dark;
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) {
        ctx.fillRect(margin + col * cell, margin + row * cell, cell, cell);
      }
    }
  }
}

export function qrDataUrl(text, size = 380) {
  const canvas = document.createElement('canvas');
  drawQr(canvas, text, { size });
  return canvas.toDataURL('image/png');
}
