// Share card (2.27): a picture of a finished workout, or of a new record, drawn on a
// canvas and handed to the iPhone share sheet (Messages, Instagram, Save Image).
// Drawn in code, so nothing leaves the phone unless you share it.

import { formatDuration, formatTotal, formatWeight } from '../lib/calc';
import type { Unit } from '../lib/types';
import { localDay } from '../lib/body';

export interface ShareLine {
  name: string;
  best: string;
  pr?: string;
}

export interface ShareData {
  kind: 'workout' | 'record';
  title: string;
  date: string;
  durationMs: number;
  sets: number;
  volumeKg: number;
  unit: Unit;
  lines: ShareLine[];
  accent: string;
  accentRgb: string;
}

const W = 1080;
const H = 1350;

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function fit(c: CanvasRenderingContext2D, text: string, max: number): string {
  if (c.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

export function drawShareCard(d: ShareData): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  // Titles and numbers use the app's condensed type (3.0), which is narrower, so drawn a little larger.
  const font = (w: number, s: number) => `${w >= 800 ? 600 : w} ${w >= 800 ? Math.round(s * 1.2) : s}px ${w >= 800 ? '"Barlow Condensed", ' : ''}-apple-system, "SF Pro Display", system-ui, sans-serif`;

  // Background: dark with the accent glowing from the top corner.
  c.fillStyle = '#0e1115';
  c.fillRect(0, 0, W, H);
  const g = c.createRadialGradient(140, 80, 0, 140, 80, 900);
  g.addColorStop(0, `rgba(${d.accentRgb}, 0.45)`);
  g.addColorStop(1, `rgba(${d.accentRgb}, 0)`);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const g2 = c.createRadialGradient(W, H, 0, W, H, 700);
  g2.addColorStop(0, 'rgba(122, 167, 255, 0.16)');
  g2.addColorStop(1, 'rgba(122, 167, 255, 0)');
  c.fillStyle = g2;
  c.fillRect(0, 0, W, H);

  // Wordmark with a small dumbbell.
  c.fillStyle = d.accent;
  roundRect(c, 80, 92, 12, 44, 4); c.fill();
  roundRect(c, 98, 100, 10, 28, 3); c.fill();
  c.fillRect(108, 110, 34, 8);
  roundRect(c, 142, 100, 10, 28, 3); c.fill();
  roundRect(c, 158, 92, 12, 44, 4); c.fill();
  c.font = font(800, 40);
  c.fillStyle = '#eef1f4';
  c.fillText('REP', 196, 130);
  const rw = c.measureText('REP').width;
  c.fillStyle = d.accent;
  c.fillText('WELL', 196 + rw, 130);

  c.fillStyle = '#9aa5b1';
  c.font = font(600, 34);
  // "Back and Biceps (Strength)": the bracketed part goes with the date, so the name fits on its line.
  const m = d.kind === 'workout' ? /^(.*\S)\s*\(([^()]{1,24})\)$/.exec(d.title.trim()) : null;
  c.fillText(m ? `${d.date} · ${m[2]}` : d.date, 80, 236);
  c.fillStyle = '#eef1f4';
  c.font = font(800, d.kind === 'record' ? 84 : 76);
  c.fillText(fit(c, d.kind === 'record' ? 'New record' : m ? m[1] : d.title, W - 160), 80, 330);

  let y = 400;
  if (d.kind === 'workout') {
    // Three stat tiles.
    const stats: [string, string][] = [
      ['Time', formatDuration(d.durationMs)],
      ['Sets', String(d.sets)],
      ['Lifted', `${formatTotal(d.volumeKg, d.unit, true)} ${d.unit}`]
    ];
    const tw = (W - 160 - 2 * 24) / 3;
    stats.forEach(([k, v], i) => {
      const x = 80 + i * (tw + 24);
      c.fillStyle = 'rgba(255, 255, 255, 0.06)';
      roundRect(c, x, y, tw, 170, 28); c.fill();
      c.fillStyle = '#9aa5b1';
      c.font = font(600, 30);
      c.fillText(k, x + 30, y + 58);
      c.fillStyle = '#eef1f4';
      c.font = font(800, 54);
      c.fillText(fit(c, v, tw - 50), x + 30, y + 130);
    });
    y += 230;
  } else {
    c.fillStyle = d.accent;
    c.font = font(700, 38);
    c.fillText(fit(c, d.title, W - 160), 80, y + 10);
    y += 70;
  }

  // Best sets, records marked.
  const big = d.kind === 'record';
  const gap = 14;
  const rowH = (l: ShareLine) => (big ? 170 : l.pr ? 126 : 92);
  // As many as fit above the line at the bottom. Records get their place first; the workout's order is kept.
  let room = H - 130 - y;
  const keep = new Set<ShareLine>();
  for (const l of [...d.lines.filter((x) => x.pr), ...d.lines.filter((x) => !x.pr)]) {
    if (rowH(l) > room) break;
    keep.add(l);
    room -= rowH(l) + gap;
  }
  for (const l of d.lines.filter((x) => keep.has(x))) {
    const h = rowH(l);
    c.fillStyle = l.pr ? `rgba(${d.accentRgb}, 0.16)` : 'rgba(255, 255, 255, 0.05)';
    roundRect(c, 80, y, W - 160, h, 24); c.fill();
    if (l.pr) {
      c.strokeStyle = `rgba(${d.accentRgb}, 0.6)`;
      c.lineWidth = 3;
      roundRect(c, 80, y, W - 160, h, 24); c.stroke();
    }
    c.fillStyle = '#eef1f4';
    c.font = font(700, big ? 42 : 36);
    c.fillText(fit(c, l.name, W - 160 - 60 - (big ? 0 : 290)), 110, y + (big ? 64 : 58));
    c.font = font(800, big ? 64 : 38);
    c.fillStyle = l.pr ? d.accent : '#c4ccd4';
    if (big) c.fillText(l.best, 110, y + 140);
    else {
      const bw = c.measureText(l.best).width;
      c.fillText(l.best, W - 110 - bw, y + 60);
    }
    if (l.pr) {
      c.font = font(700, 28);
      c.fillStyle = '#f2b45a';
      const t = `★ ${l.pr}`;
      const pw = c.measureText(t).width;
      if (big) c.fillText(t, W - 110 - pw, y + 140);
      else c.fillText(t, 110, y + 104);
    }
    y += h + gap;
  }

  c.fillStyle = '#6b7682';
  c.font = font(600, 28);
  c.fillText('Logged with Repwell', 80, H - 80);
  return cv;
}

/** Opens the share sheet with the card as a PNG, or downloads it where sharing files is not possible. */
export async function shareCard(d: ShareData): Promise<void> {
  const cv = drawShareCard(d);
  const blob: Blob | null = await new Promise((r) => cv.toBlob(r, 'image/png'));
  if (!blob) return;
  const name = `repwell-${d.kind}-${localDay()}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
