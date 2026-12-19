import { beforeEach, describe, expect, it } from 'vitest';
import { db, getSettings } from '../src/lib/db';
import { buildBackup, parseBackup, restoreBackup } from '../src/lib/backup';
import { bodyEntries, bodyToCsv, changeOver, cmFromDisplay, cmToDisplay, dayTime, lastValues, metricsWithData, rollingAverage, saveBody, series } from '../src/lib/body';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('body log', () => {
  it('keeps one entry per day and only changes the fields given', async () => {
    await saveBody('2026-12-01', { weightKg: 80, sizesCm: { waist: 86 } });
    await saveBody('2026-12-01', { weightKg: 79.5 });
    const all = await bodyEntries();
    expect(all).toHaveLength(1);
    expect(all[0].weightKg).toBe(79.5);
    expect(all[0].sizesCm.waist).toBe(86);
  });

  it('clears a measurement and deletes a day left empty', async () => {
    await saveBody('2026-12-01', { weightKg: 80, sizesCm: { waist: 86 } });
    await saveBody('2026-12-01', { sizesCm: { waist: undefined } });
    expect((await bodyEntries())[0].sizesCm.waist).toBeUndefined();
    await saveBody('2026-12-01', { weightKg: null });
    expect(await bodyEntries()).toHaveLength(0);
  });

  it('sets the profile bodyweight from the newest weigh in, not the last edited', async () => {
    await saveBody('2026-12-05', { weightKg: 81 });
    await saveBody('2026-12-01', { weightKg: 83 });
    expect((await getSettings()).profile?.bodyweightKg).toBe(81);
  });

  it('prefills from the last value of each field before a day', async () => {
    await saveBody('2026-12-01', { weightKg: 80, sizesCm: { waist: 86, arm: 38 } });
    await saveBody('2026-12-03', { weightKg: 79 });
    const last = lastValues(await bodyEntries(), '2026-12-04');
    expect(last.weightKg).toBe(79);
    expect(last.sizesCm).toEqual({ waist: 86, arm: 38 });
    expect(lastValues(await bodyEntries(), '2026-12-03').weightKg).toBe(80);
  });

  it('averages over 7 days and reports change between averages', () => {
    const pts = [0, 1, 2, 3, 10, 11].map((d, i) => ({ t: dayTime('2026-12-01') + d * 86400000, v: [80, 81, 82, 83, 78, 79][i] }));
    const avg = rollingAverage(pts);
    expect(avg[3].v).toBeCloseTo(81.5);
    // Day 10 window covers days 4 to 10, so only day 10 itself.
    expect(avg[4].v).toBe(78);
    expect(avg[5].v).toBe(78.5);
    // 30 day window starts before the first point, so compare with the first average.
    expect(changeOver(pts, 30)).toBeCloseTo(-1.5);
    expect(changeOver([pts[0]], 30)).toBeNull();
  });

  it('converts lengths for display', () => {
    expect(cmToDisplay(86.36, 'lb')).toBe(34);
    expect(cmToDisplay(86.36, 'kg')).toBe(86.4);
    expect(cmFromDisplay(34, 'lb')).toBeCloseTo(86.36);
    expect(cmFromDisplay(0, 'lb')).toBeNull();
  });

  it('lists metrics with data and writes a CSV', async () => {
    await saveBody('2026-12-01', { weightKg: 80, sizesCm: { waist: 86 } });
    const all = await bodyEntries();
    expect(metricsWithData(all)).toEqual(['weight', 'waist']);
    expect(series(all, 'waist')).toHaveLength(1);
    const csv = bodyToCsv(all).split('\n');
    expect(csv[0].startsWith('date,weight_kg,weight_lb,body_fat_pct,waist_cm,waist_in')).toBe(true);
    expect(csv[1].startsWith('2026-12-01,80,176.4,,86,33.9')).toBe(true);
  });

  it('goes into backups and restores, matching the same day from another phone', async () => {
    await saveBody('2026-12-01', { weightKg: 80 });
    const file = parseBackup(JSON.stringify(await buildBackup()));
    expect(file.counts.body).toBe(1);
    await db.body.clear();
    await saveBody('2026-12-01', { weightKg: 90 }); // different id, same day, newer
    const res = await restoreBackup(file, 'merge');
    expect(res.unchanged).toBeGreaterThanOrEqual(1);
    let all = await bodyEntries();
    expect(all).toHaveLength(1);
    expect(all[0].weightKg).toBe(90);
    await restoreBackup(file, 'replace');
    all = await bodyEntries();
    expect(all).toHaveLength(1);
    expect(all[0].weightKg).toBe(80);
  });

  it('loads older backup files without a body log, and keeps rep ranges', () => {
    const f = parseBackup(JSON.stringify({ format: 'repwell-backup', version: 1, data: { templates: [{ id: 't', name: 'A', items: [{ id: 'i', exerciseId: 'lib:a', repRange: { low: 6, high: 8 }, sets: [] }] }] } }));
    expect(f.data.body).toEqual([]);
    expect(f.data.templates[0].items[0].repRange).toEqual({ low: 6, high: 8 });
  });
});
