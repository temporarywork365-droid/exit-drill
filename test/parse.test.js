import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { readInput } from '../src/archive.js';
import { parseFiles } from '../src/parse.js';

function zipFile(entries, options) {
  const bytes = zipSync(Object.fromEntries(Object.entries(entries).map(([path, value]) =>
    [path, typeof value === 'string' ? strToU8(value) : value])), options);
  return { name: 'Export.zip', size: bytes.length, arrayBuffer: async () => bytes.buffer };
}

function folderFile(path, text) {
  const bytes = strToU8(text);
  return { name: path.split('/').at(-1), webkitRelativePath: path,
    size: bytes.length, arrayBuffer: async () => bytes.buffer };
}

test('reads nested paths and UTF-8 from a deflated ZIP with exact bytes', async () => {
  const bytes = Uint8Array.from([0, 44, 255, 10, 32]);
  const zip = zipFile({ 'Notes/रिसर्च.html': '<p>' + 'a'.repeat(80_000) + '</p>',
    'Notes/शोध file.pdf': bytes });
  const input = await readInput([zip], 'source');
  assert.deepEqual(input.get('Notes/शोध file.pdf'), bytes);
  assert.equal(input.get('Notes/रिसर्च.html').length, 80_007);
});

test('folder selection strips only the actual UI root', async () => {
  const result = await readInput([folderFile('Vault/projects/Note.md', '# Note')], 'target');
  assert.deepEqual([...result.keys()], ['projects/Note.md']);
});

test('archive rejects traversal, normalized duplicates and unsupported nested archives', async () => {
  await assert.rejects(readInput([zipFile({ '../Note.md': 'x' })], 'target'), /unsafe/i);
  await assert.rejects(readInput([zipFile({ 'café.md': 'x', 'cafe\u0301.md': 'y' })], 'target'), /duplicate/i);
  await assert.rejects(readInput([zipFile({ 'sub-export.zip': 'x' })], 'source'), /Nested archives/i);
});

test('archive rejects file corruption and false declared expansion sizes', async () => {
  const entry = zipFile({ 'One.md': 'hello' }, { level: 0 });
  const bytes = new Uint8Array(await entry.arrayBuffer());
  bytes[30 + 'One.md'.length] ^= 1;
  await assert.rejects(readInput([entry], 'target'), /integrity/i);
  const compressed = zipFile({ 'One.md': 'z'.repeat(16_000) });
  const view = new DataView(await compressed.arrayBuffer());
  const central = view.getUint32(view.byteLength - 22 + 16, true);
  view.setUint32(22, 1, true);
  view.setUint32(central + 24, 1, true);
  await assert.rejects(readInput([compressed], 'target'), /invalid expanded file size/i);
});

test('archive rejects unsupported input type and oversized files before reading', async () => {
  await assert.rejects(readInput([folderFile('Vault/note.md', '# Note')], 'source'), /Notion HTML workspace ZIP/i);
  const large = { ...folderFile('Vault/note.md', '# Note'), size: 33 * 1024 * 1024,
    arrayBuffer: () => { throw new Error('Should not read'); } };
  await assert.rejects(readInput([large], 'target'), /per-file limit/i);
});

test('Notion HTML extraction uses inert text, attachments and relative link evidence', () => {
  const html = '<title>Fallback</title>' +
    '<article class="page"><header><h1 class="page-title">R&amp;D &lt;Draft&gt;</h1></header>' +
    '<div class="page-body"><a href="attachments/शोध%20file.txt">Research asset</a>' +
    '<a href="Other%20Note.html#part">Other</a><img src="photo.png" alt="Snapshot">' +
    '<script>void "test"</script><template><img src="skip.png"></template></div></article>';
  const result = parseFiles(new Map([['Note.html', strToU8(html)]]), 'source');
  assert.equal(result.pages[0].title, 'R&D <Draft>');
  assert.deepEqual(result.pages[0].links, [
    { label: 'Research asset', raw: 'attachments/शोध%20file.txt', kind: 'attachment' },
    { label: 'Other', raw: 'Other%20Note.html#part', kind: 'link' },
    { label: 'Snapshot', raw: 'photo.png', kind: 'attachment' },
  ]);
  assert.ok(result.warnings.some(w => /native database views/i.test(w)));
});

test('Obsidian extraction handles wiki aliases, embeds, references, and ignores code and properties', () => {
  const b = String.fromCharCode(96);
  const text = [
    '---', 'link: "[[property]]"', '---', '# Plain title', '',
    'First [[Next Note#Heading|next]] then ![[assets/image.png|a picture]].',
    'A [reference][id] and [document](paper.pdf).', '',
    b + '[[inline example]]' + b, '',
    '~~~md', '[[fenced example]]', '~~~', '',
    '[id]: guide.md',
  ].join('\n');
  const result = parseFiles(new Map([['Doc.md', strToU8(text)]]), 'target');
  assert.equal(result.pages[0].title, 'Plain title');
  assert.deepEqual(result.pages[0].links, [
    { label: 'next', raw: 'Next Note#Heading', kind: 'wiki', wiki: true },
    { label: 'a picture', raw: 'assets/image.png', kind: 'attachment', wiki: true },
    { label: 'reference', raw: 'guide.md', kind: 'link' },
    { label: 'document', raw: 'paper.pdf', kind: 'attachment' },
  ]);
});

test('unsupported formats and invalid UTF-8 fail without partial loss claims', () => {
  assert.throws(() => parseFiles(new Map([['readme.md', strToU8('# Note')]]), 'source'), /No HTML pages/);
  assert.throws(() => parseFiles(new Map([['broken.md', Uint8Array.of(0xff)]]), 'target'), /UTF-8/);
});



test('recognizes a synthetic Notion sitemap and keeps real index notes', () => {
  const id = '412f41baf483f32ca2d47d022d753a4a';
  const note = 'Index ' + id + '.html';
  const sitemap = '<title>Workspace sitemap</title><nav aria-label="Sitemap"><ul><li>' +
    '<a href="Index%20' + id + '.html">My Index note</a></li></ul></nav>';
  const namedNote = '<article class="page"><h1 class="page-title">Index</h1>' +
    '<div class="page-body"><p>A genuine note.</p></div></article>';
  const ordinaryIndex = '<title>Index</title><main><ul><li>' +
    '<a href="../Index%20' + id + '.html">My Index note</a></li></ul></main>';
  const entries = new Map([
    ['Export/index.html', strToU8(sitemap)],
    ['Export/' + note, strToU8(namedNote)],
    ['Export/library/index.html', strToU8(ordinaryIndex)],
  ]);
  const result = parseFiles(entries, 'source');
  assert.deepEqual(result.pages.map(page => page.path), ['Export/' + note, 'Export/library/index.html']);
  assert.ok(result.warnings.some(w => /Excluded a generated workspace sitemap: Export\/index.html/u.test(w)));
  assert.equal(result.entries, entries, 'sitemap bytes remain available for path evidence');

  const uncertain = parseFiles(new Map([
    ['index.html', strToU8(sitemap)],
    ['Different.html', strToU8(namedNote)],
  ]), 'source');
  assert.ok(uncertain.pages.some(page => page.path === 'index.html'), 'no proof of a local export-linked sitemap');
  const rootNote = parseFiles(new Map([
    ['index.html', strToU8('<title>Workspace Sitemap</title>' + namedNote + sitemap)],
    [note, strToU8(namedNote)],
  ]), 'source');
  assert.ok(rootNote.pages.some(page => page.path === 'index.html'), 'ordinary Notion note markup wins');
});

test('recognizes the exporter workspace-details index format, not a similar regular page', () => {
  const uuid = '12345678-90ab-4cde-8123-1234567890ab';
  const page = 'Field Notes 1234567890ab4cde81231234567890ab.html';
  const index = '<title>Export-'+uuid+'</title><ul id="id::'+uuid+'"><li>' +
    '<h3>Workspace details:</h3><p>Workspace identifier: '+uuid+'</p><p>Workspace name: Sample</p>' +
    '</li><li><a href="'+page+'">Field Notes</a></li></ul>';
  const entries = new Map([['Export/index.html',strToU8(index)],['Export/'+page,strToU8('<h1>Field Notes</h1>')]]);
  assert.deepEqual(parseFiles(entries,'source').pages.map(p=>p.path),['Export/'+page]);
  entries.set('Export/index.html',strToU8(index.replace('Workspace name: Sample','Field Notes')));
  assert.ok(parseFiles(entries,'source').pages.some(p=>p.path.endsWith('/index.html')));
});

test('initial horizontal rules do not hide Markdown links', () => {
  const text = '---\n\n# Home\n\n[Next](Next.md)\n\n---\n\nExtra text';
  const { pages } = parseFiles(new Map([['Home.md', strToU8(text)]]), 'target');
  assert.equal(pages[0].title, 'Home');
  assert.equal(pages[0].links[0].raw, 'Next.md');
});

test('properties can contain unindented YAML sequences without adding note references', () => {
  const text = '---\naliases:\n- "[[Not a link]]"\n"review date": 2026-12-20\n---\n# Home\n[[Next]]';
  const { pages } = parseFiles(new Map([['Home.md', strToU8(text)]]), 'target');
  assert.equal(pages[0].title, 'Home');
  assert.deepEqual(pages[0].links.map(link => link.raw), ['Next']);
});
