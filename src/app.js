import './styles.css';
import { loadInput, compare, reportHtml } from './engine.js';
import { demoInputs } from './demo.js';

const byId = (id) => document.getElementById(id);
const source = byId('source'), target = byId('target'), folder = byId('folder');
const run = byId('compare'), demo = byId('demo'), clear = byId('clear');
const results = byId('results'), status = byId('state'), error = byId('error');
const metrics = byId('metrics'), evidence = byId('evidence'), filter = byId('filter');
const warningBox = byId('warnings'), empty = byId('empty');
const downloadJson = byId('download-json'), downloadHtml = byId('download-html');
const keys = ['preserved', 'changed', 'missing', 'unverified'];
const display = {preserved:'Preserved', changed:'Changed', missing:'Missing', unverified:'Unverified'};
let generation = 0;
let current = null;
const pageSize = 75;
let limit = pageSize;
let busy = false;
let picked = { source: [], target: [] };
let sampleFiles;
function getSample() { return sampleFiles ??= demoInputs(); }
async function isSample(pair) {
  const sample = await getSample();
  for (const side of ['source', 'target']) {
    if (pair[side].length !== 1) return false;
    const [candidate] = pair[side], [known] = sample[side];
    if (candidate.size !== known.size || !/\.zip$/i.test(candidate.name)) return false;
    const one = new Uint8Array(await candidate.arrayBuffer());
    const two = new Uint8Array(await known.arrayBuffer());
    if (!one.every((byte, i) => byte === two[i])) return false;
  }
  return true;
}

function element(tag, attrs = {}, content) {
  const el = document.createElement(tag);
  for (const [name, val] of Object.entries(attrs)) el.setAttribute(name, val);
  if (content !== undefined && content !== null) el.textContent = String(content);
  return el;
}

function present(value) {
  if (value == null || value === '') return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function refresh() {
  run.disabled = busy || !picked.source.length || !picked.target.length;
  demo.disabled = busy;
  clear.disabled = !busy && !current && !picked.source.length && !picked.target.length && error.hidden;
  for (const input of [source, target, folder]) input.disabled = busy;
  byId('audit').setAttribute('aria-busy', busy ? 'true' : 'false');
}

function clearResult() {
  results.hidden = true;
  current = null;
  filter.value = 'all';
  limit = pageSize;
  metrics.replaceChildren();
  evidence.replaceChildren();
  warningBox.replaceChildren();
  byId('summary').textContent = '';
}

function select(input, side, alternative, isFolder = false) {
  if (input.files.length === 0) return;
  if (alternative) alternative.value = '';
  picked[side] = [...input.files];
  const first = picked[side][0];
  const name = isFolder && first.webkitRelativePath ? first.webkitRelativePath.split('/')[0] : first.name;
  byId(side + '-choice').textContent = isFolder ? name + ' · ' + input.files.length + ' files' : name;
  clearResult();
  error.hidden = true;
  status.textContent = side === 'source' ? 'Source selected.' : 'Destination selected.';
  refresh();
}

source.addEventListener('change', () => select(source, 'source'));
target.addEventListener('change', () => select(target, 'target', folder));
folder.addEventListener('change', () => select(folder, 'target', target, true));

clear.addEventListener('click', () => {
  generation++;
  busy = false;
  current = null;
  picked = { source: [], target: [] };
  for (const input of [source, target, folder]) input.value = '';
  byId('source-choice').textContent = 'No file selected';
  byId('target-choice').textContent = 'No files selected';
  clearResult();
  error.hidden = true;
  error.textContent = '';
  status.textContent = 'Audit cleared.';
  refresh();
  source.focus();
});

function renderEvidence() {
  const visible = current.items.filter((item) => filter.value === 'all' || item.status === filter.value);
  const fragment = document.createDocumentFragment();
  for (const item of visible.slice(0, limit)) {
    const key = keys.includes(item.status) ? item.status : 'unverified';
    const card = element('li', {class:'evidence-item'});
    const header = element('div', {class:'item-head'});
    header.append(element('span', {class:'badge ' + key}, display[key]), element('span', {class:'type'}, item.type));
    card.append(header, element('h4', {}, item.label));
    if (item.detail) card.append(element('p', {class:'detail'}, present(item.detail)));
    if (item.source || item.target) {
      const paths = element('dl', {class:'paths'});
      for (const [key, value] of [['Source', item.source], ['Destination', item.target]]) {
        if (value) paths.append(element('dt', {}, key), element('dd', {}, present(value)));
      }
      card.append(paths);
    }
    fragment.append(card);
  }
  evidence.replaceChildren(fragment);
  empty.hidden = visible.length !== 0;
  byId('more-row').hidden = visible.length <= limit;
  byId('shown').textContent = 'Showing ' + Math.min(visible.length, limit) + ' of ' + visible.length;
}
byId('more').addEventListener('click', () => {
  const firstNew = limit;
  limit += pageSize;
  renderEvidence();
  const card = evidence.children[firstNew];
  if (card) { card.tabIndex = -1; card.focus(); }
});
filter.addEventListener('change', () => {
  if (current) {
    limit = pageSize;
    renderEvidence();
    status.textContent = evidence.childElementCount + ' evidence items shown.';
  }
});

async function execute(sample = false) {
  if (busy || (!sample && (!picked.source.length || !picked.target.length))) return;
  const token = ++generation;
  const captured = picked;
  clearResult();
  busy = true;
  error.hidden = true;
  status.textContent = sample ? 'Running the sample audit.' : 'Comparing files.';
  refresh();
  try {
    const files = sample ? await getSample() : captured;
    const usesSample = sample || await isSample(files);
    const [sourceModel, targetModel] = await Promise.all([loadInput(files.source, 'source'), loadInput(files.target, 'target')]);
    const report = await compare(sourceModel, targetModel);
    if (token !== generation) return;
    current = { ...report, sample: usesSample };
    const stats = report.stats ?? {};
    byId('summary').textContent = (usesSample ? 'Synthetic sample · ' : '') + (stats.sourcePages ?? 0) + ' source pages · ' + (stats.targetPages ?? 0) + ' destination notes';
    for (const key of keys) {
      const card = element('div', {class:'metric ' + key});
      card.append(element('p', {}, display[key]), element('strong', {}, report.counts[key] ?? 0));
      metrics.append(card);
    }
    const warnings = report.warnings ?? [];
    warningBox.hidden = !warnings.length;
    if (warnings.length) {
      const list = element('ul');
      for (const warning of warnings) list.append(element('li', {}, present(warning)));
      warningBox.append(element('h3', {}, 'Audit limits'), list);
    }
    renderEvidence();
    results.hidden = false;
    status.textContent = 'Audit complete. ' + report.items.length + ' evidence items.';
    byId('report-title').focus();
  } catch (failure) {
    if (token !== generation) return;
    error.textContent = failure instanceof Error && failure.message ? failure.message : 'These files could not be compared. Check the file formats and try again.';
    error.hidden = false;
    status.textContent = '';
    error.tabIndex = -1;
    error.focus();
  } finally {
    if (token === generation) {
      busy = false;
      refresh();
    }
  }
}
demo.addEventListener('click', () => execute(true));
run.addEventListener('click', () => execute());

function download(body, type, name) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = element('a', {href:url,download:name});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
downloadJson.addEventListener('click', () => {
  if (current) download(JSON.stringify(current, null, 2) + '\n', 'application/json', 'exit-drill-report.json');
});
downloadHtml.addEventListener('click', () => {
  if (current) download(reportHtml(current), 'text/html;charset=utf-8', 'exit-drill-report.html');
});
refresh();

for (const [id, side] of [['download-sample-source','source'],['download-sample-target','target']]) {
  byId(id)?.addEventListener('click', async () => {
    const file = (await getSample())[side][0];
    download(file, 'application/zip', file.name);
    status.textContent = file.name + ' downloaded. You can select it in the audit below.';
  });
}
