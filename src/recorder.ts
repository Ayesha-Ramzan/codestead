import type { BuildNote } from './CityScene';

/* Draws what the viewer sees during a build (3D city, sticky note, title) into one video frame. */

export interface VideoLabels { title: string; brand: string }

export function videoType() {
  const options = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return typeof MediaRecorder === 'undefined' ? null : options.find(type => MediaRecorder.isTypeSupported(type)) ?? null;
}

function wrap(context: CanvasRenderingContext2D, text: string, width: number, lines: number) {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(/\s+/)) {
    const next = row ? row + ' ' + word : word;
    if (row && context.measureText(next).width > width) {
      rows.push(row);
      row = word;
    } else row = next;
    if (rows.length === lines) break;
  }
  if (rows.length < lines) rows.push(row);
  else rows[lines - 1] = rows[lines - 1].replace(/.$/, '…');
  return rows;
}

const sans = 'Inter, system-ui, sans-serif';

export function drawFrame(context: CanvasRenderingContext2D, scene: HTMLCanvasElement, note: BuildNote | null,
  anchor: { x: number; y: number } | null, labels: VideoLabels) {
  const { width, height } = context.canvas;
  context.drawImage(scene, 0, 0, width, height);
  const unit = Math.max(.7, width / 1280);

  context.textBaseline = 'top';
  context.font = '800 ' + 28 * unit + 'px ' + sans;
  const titleWidth = context.measureText(labels.title).width;
  context.fillStyle = '#ffffffeb';
  context.beginPath();
  context.roundRect(20 * unit, 20 * unit, titleWidth + 36 * unit, 74 * unit, 14 * unit);
  context.fill();
  context.fillStyle = '#18181b';
  context.fillText(labels.title, 38 * unit, 31 * unit);
  context.fillStyle = '#f43f5e';
  context.font = '700 ' + 15 * unit + 'px ' + sans;
  context.fillText(labels.brand, 38 * unit, 67 * unit);

  if (!note) return;
  const cardWidth = 340 * unit;
  const pad = 16 * unit;
  context.font = '400 ' + 15 * unit + 'px ' + sans;
  const body = wrap(context, note.body, cardWidth - pad * 2, 4);
  const detail = wrap(context, (note.path.split('/').at(-1) ?? '') + ' — ' + note.detail, cardWidth - pad * 2, 2);
  const cardHeight = 78 * unit + body.length * 21 * unit + detail.length * 20 * unit;
  const pointX = anchor ? anchor.x * width : width / 2;
  const pointY = anchor ? anchor.y * height : height / 2;
  const x = Math.max(12, Math.min(pointX - 24 * unit, width - cardWidth - 12));
  const y = Math.max(108 * unit, Math.min(pointY - cardHeight - 26 * unit, height - cardHeight - 12));
  context.save();
  context.shadowColor = '#18181b40';
  context.shadowBlur = 24 * unit;
  context.shadowOffsetY = 8 * unit;
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.roundRect(x, y, cardWidth, cardHeight, 10 * unit);
  context.fill();
  context.restore();
  context.fillStyle = '#f43f5e';
  context.fillRect(x, y, cardWidth, 5 * unit);
  context.fillRect(Math.min(Math.max(pointX, x + 12), x + cardWidth - 12), y + cardHeight, 2 * unit, Math.max(0, pointY - y - cardHeight));
  context.font = '700 ' + 12 * unit + 'px ui-monospace, monospace';
  context.fillText(note.step.toUpperCase(), x + pad, y + 15 * unit);
  context.fillStyle = '#18181b';
  context.font = '800 ' + 19 * unit + 'px ' + sans;
  context.fillText(note.title, x + pad, y + 34 * unit, cardWidth - pad * 2);
  context.font = '400 ' + 15 * unit + 'px ' + sans;
  context.fillStyle = '#3f3f46';
  body.forEach((row, index) => context.fillText(row, x + pad, y + 64 * unit + index * 21 * unit));
  context.fillStyle = '#71717a';
  detail.forEach((row, index) => context.fillText(row, x + pad, y + 70 * unit + body.length * 21 * unit + index * 20 * unit));
}
