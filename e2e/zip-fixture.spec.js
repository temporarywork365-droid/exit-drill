import { test, expect } from '@playwright/test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Independent, minimal STORE-only ZIP producer: no production archive library or
// demo fixtures are used, so a shared encoding flaw cannot make this test pass.
function zip(entries) {
  const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, content] of Object.entries(entries)) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(content);
    const crc = crc32(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6); // UTF-8 paths.
    header.writeUInt16LE(0x21, 12); // Jan 1, 1980.
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(bytes.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x800, 8);
    directory.writeUInt16LE(0x21, 14);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(bytes.length, 20);
    directory.writeUInt32LE(bytes.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(header, name, bytes);
    central.push(directory, name);
    offset += header.length + name.length + bytes.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBytes, end]);
}

const SRC = {
  'Lab Notes 11223344556677889900112233445566.html': `<!doctype html><title>Lab Notes</title>
    <article class="page"><header><h1 class="page-title">Lab Notes</h1></header>
    <div class="page-body"><p><a href="Reference%2011223344556677889900112233445567.html">Reference</a></p>
    <p><a href="attachments/शोध%20file.txt">Research asset</a></p>
    <p><a href="attachments/missed.txt">Lost asset</a></p>
    <p><img src="https://example.invalid/notion-export-image.png" alt="External"></p>
    </div></article>`,
  'Reference 11223344556677889900112233445567.html': `<!doctype html><title>Reference</title>
    <article class="page"><header><h1 class="page-title">Reference</h1></header><div class="page-body">Real content.</div></article>`,
  'attachments/शोध file.txt': 'identical artifact',
  'attachments/missed.txt': 'missing from target',
};

const TARGET = {
  'Lab Notes.md': '# Lab Notes\n\n[[Reference]]\n\n[Research asset](attachments/शोध%20file.txt)\n',
  'Reference.md': '# Reference\n\nReal content.\n',
  'attachments/शोध file.txt': 'identical artifact',
};

const zipFile = (name, entries) => ({ name, mimeType: 'application/zip', buffer: zip(entries) });

async function getDownload(page, button) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const path = await download.path();
  expect(path).not.toBeNull();
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
}

const sourceInput = (page) => page.getByLabel('Choose Notion ZIP');
const targetInput = (page) => page.getByLabel('Choose vault ZIP');
const runButton = (page) => page.getByRole('button', { name: 'Run comparison' });
const demoButton = (page) => page.getByRole('button', { name: 'Try sample audit' });
const results = (page) => page.getByRole('region', { name: 'Audit report' });
const jsonButton = (page) => page.getByRole('button', { name: 'Download JSON' });
const htmlButton = (page) => page.getByRole('button', { name: 'Download HTML' });

test('sample audit renders evidence, filters statuses, downloads, and resets', async ({ page }) => {
  await page.goto('/');
  await expect(runButton(page)).toBeDisabled();
  await demoButton(page).click();
  await expect(results(page)).toBeVisible();
  const list = results(page).locator('ol');
  const all = await list.getByRole('listitem').count();
  expect(all).toBeGreaterThan(1);
  await results(page).getByRole('combobox', { name: 'Status' }).selectOption('missing');
  await expect(list.getByRole('listitem').first()).toBeVisible();
  expect(await list.getByRole('listitem').count()).toBeLessThan(all);
  const { name, bytes } = await getDownload(page, jsonButton(page));
  expect(name).toMatch(/\.json$/);
  const report = JSON.parse(bytes);
  expect(report.items).toHaveLength(all);
  expect(report.counts.missing).toBeGreaterThan(0);
  expect(report.counts.preserved).toBeGreaterThan(0);
  const html = await getDownload(page, htmlButton(page));
  expect(html.name).toMatch(/\.html$/);
  expect(html.bytes.toString()).toMatch(/<!doctype html/i);
  await page.getByRole('button', { name: 'Clear audit' }).click();
  await expect(results(page)).toBeHidden();
  await expect(runButton(page)).toBeDisabled();
});

test('independently generated ZIPs detect a lost file offline and escape report markup', async ({ page, context }) => {
  const literal = '<strong data-review-marker>Literal page title</strong>';
  const htmlTitle = '&lt;strong data-review-marker&gt;Literal page title&lt;/strong&gt;';
  await page.goto('/');
  await context.setOffline(true);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await sourceInput(page).setInputFiles(zipFile('notion-html.zip', {
    ...SRC,
    'Markup 11223344556677889900112233445568.html': `<!doctype html><title>${htmlTitle}</title><h1 class="page-title">${htmlTitle}</h1>`,
  }));
  await targetInput(page).setInputFiles(zipFile('vault.zip', { ...TARGET, 'Markup.md': '# Markup' }));
  await runButton(page).click();
  await expect(results(page)).toBeVisible();
  const { bytes } = await getDownload(page, jsonButton(page));
  const data = JSON.parse(bytes);
  expect(data.stats.sourcePages).toBe(3);
  expect(data.stats.targetPages).toBe(3);
  expect(data.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: expect.stringMatching(/attachment/i), status: 'missing' }),
    expect.objectContaining({ type: expect.stringMatching(/attachment/i), status: 'preserved' }),
  ]));
  const serialized = JSON.stringify(data.items);
  expect(serialized).toMatch(/missed\.txt/);
  expect(serialized).toContain(literal);
  const report = await getDownload(page, htmlButton(page));
  expect(report.bytes.toString()).toContain('&lt;strong data-review-marker&gt;');
  const exported = await context.newPage();
  await exported.setContent(report.bytes.toString());
  await expect(exported.locator('strong[data-review-marker]')).toHaveCount(0);
  expect(requests.filter(url => /^https?:/.test(url))).toEqual([]);
});

test('invalid source gives an error, then succeeds with a valid ZIP and real vault folder', async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'exit-drill-test-vault-'));
  try {
    for (const [path, contents] of Object.entries(TARGET)) {
      const parts = path.split('/');
      if (parts.length > 1) await mkdir(join(folder, ...parts.slice(0, -1)), { recursive: true });
      await writeFile(join(folder, ...parts), contents);
    }
    await page.goto('/');
    await sourceInput(page).setInputFiles({
      name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from('not a ZIP'),
    });
    await page.getByLabel('Choose vault folder').setInputFiles(folder);
    await runButton(page).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(results(page)).toBeHidden();
    await sourceInput(page).setInputFiles(zipFile('fixed.zip', SRC));
    await runButton(page).click();
    await expect(results(page)).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
    const { bytes } = await getDownload(page, jsonButton(page));
    expect(JSON.parse(bytes).stats.targetPages).toBe(2);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('390px layout has no horizontal overflow; keyboard can launch the demo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(await overflow()).toBe(false);
  for (let i = 0; i < 8; i += 1) {
    if (await demoButton(page).evaluate(el => el === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(demoButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(results(page)).toBeVisible();
  expect(await overflow()).toBe(false);
  await expect(results(page).getByRole('combobox', { name: 'Status' })).toBeVisible();
});

test('excludes a generated index and audits wrapped vault ZIPs with repeated note titles', async ({ page }) => {
  const first = 'Overview aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.html';
  const second = 'Overview bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.html';
  const uuid = '01234567-89ab-cdef-0123-456789abcdef';
  const pageHtml = body => '<article class="page"><h1 class="page-title">Overview</h1>' +
    '<div class="page-body">' + body + '</div></article>';
  await page.goto('/');
  await sourceInput(page).setInputFiles(zipFile('notion-export.zip', {
    'index.html': `<title>Export-${uuid}</title><h3>Workspace details:</h3>
      <p>Workspace identifier: ${uuid}</p><p>Workspace name: Fixture</p>
      <ul id="id::${uuid}"><li><a href="Team%20A/${encodeURIComponent(first)}">Overview</a></li></ul>`,
    ['Team A/' + first]: pageHtml(`<a href="../Team%20B/${encodeURIComponent(second)}">Next</a>`),
    ['Team B/' + second]: pageHtml(''),
  }));
  await targetInput(page).setInputFiles(zipFile('vault-wrapped.zip', {
    'Vault/Team A/Overview.md': '---\n\n# Overview\n\n[Next](../Team%20B/Overview.md)\n\n---\n',
    'Vault/Team B/Overview.md': '# Overview',
  }));
  await runButton(page).click();
  await expect(results(page)).toBeVisible();
  const { bytes } = await getDownload(page, jsonButton(page));
  const data = JSON.parse(bytes);
  expect(data.stats.sourcePages).toBe(2);
  expect(data.stats.targetPages).toBe(2);
  expect(data.counts).toEqual({ preserved: 3, changed: 0, missing: 0, unverified: 0 });
  expect(data.warnings).toContain('Excluded a generated workspace sitemap: index.html.');
});
