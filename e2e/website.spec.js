import { test, expect } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const roleAction = (page, name) => page.getByRole('button', { name })
  .or(page.getByRole('link', { name }));

async function saveDownload(page, action, directory) {
  await mkdir(directory, { recursive: true });
  const pending = page.waitForEvent('download');
  await action.click();
  const download = await pending;
  const name = download.suggestedFilename();
  const path = join(directory, name);
  await download.saveAs(path);
  return { path, name, buffer: await readFile(path) };
}

const reportRegion = (page) => page.getByRole('region', { name: 'Audit report' });
const readReport = async (page, directory) => JSON.parse((await saveDownload(
  page, page.getByRole('button', { name: 'Download JSON' }), directory,
)).buffer);

test('downloadable synthetic example ZIPs can be audited through the actual file inputs', async ({ page }, testInfo) => {
  await page.goto('/');
  const directory = testInfo.outputPath('real-downloads');
  const source = await saveDownload(page, roleAction(page, /download.*notion/i), directory);
  const target = await saveDownload(page, roleAction(page, /download.*obsidian/i), directory);
  expect(source.name).toMatch(/notion.*\.zip$/i);
  expect(target.name).toMatch(/obsidian.*\.zip$/i);
  for (const archive of [source, target]) {
    expect(archive.buffer.length).toBeGreaterThan(100);
    expect(archive.buffer.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  }
  expect(source.buffer).not.toEqual(target.buffer);

  await page.getByRole('button', { name: 'Try sample audit' }).click();
  await expect(reportRegion(page)).toBeVisible();
  const sample = await readReport(page, join(directory, 'in-app'));

  // Reload to clear all in-memory case state. The only inputs to this comparison
  // are the actual ZIP bytes downloaded above, selected by their saved paths.
  await page.reload();
  const run = page.getByRole('button', { name: 'Run comparison' });
  await expect(run).toBeDisabled();
  await page.getByLabel('Choose Notion ZIP').setInputFiles(source.path);
  await expect(run).toBeDisabled();
  await page.getByLabel('Choose vault ZIP').setInputFiles(target.path);
  await expect(run).toBeEnabled();
  await run.click();
  await expect(reportRegion(page)).toBeVisible();
  await expect(reportRegion(page).getByRole('heading', { name: 'Old launch notes' })).toBeVisible();
  await expect(reportRegion(page).getByRole('heading', { name: 'Export diagram' })).toBeVisible();
  const checked = await readReport(page, join(directory, 'uploaded'));
  expect(checked.counts).toEqual(sample.counts);
  expect(checked.stats).toEqual(sample.stats);
  expect(checked.items).toEqual(sample.items);
  expect(checked.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: 'Old launch notes', status: 'missing' }),
    expect.objectContaining({ label: 'Export diagram', status: 'changed' }),
    expect.objectContaining({ label: 'Vendor exhibit', status: 'unverified' }),
  ]));
});

