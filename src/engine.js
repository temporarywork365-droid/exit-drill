import {readInput} from './archive.js';
import {parseFiles} from './parse.js';

export async function loadInput(files, side) {
  const entries = await readInput(Array.from(files), side);
  const model = parseFiles(entries, side);
  if (!model.pages.length) throw new Error(side === 'source'
    ? 'No HTML pages were found in the source. Export Notion as HTML and choose the resulting ZIP.'
    : 'No Markdown pages were found in the target. Select an Obsidian vault folder or ZIP.');
  return model;
}

const name = p => p.split('/').at(-1);
const fold = s => s.normalize('NFC').trim().toLowerCase();
const clean = s => fold(s.replace(/\.(?:html?|md|markdown)$/i, '').replace(/(?: |%20)[0-9a-f]{32}$/i, ''));
const key = p => p.split('/').map(clean).join('/');
const stem = p => clean(name(p));
const html = /\.html?$/i;
const markdown = /\.(?:md|markdown)$/i;
function index(list, by) {
  const result = new Map();
  for (const item of list) {
    const k = by(item);
    if (!k) continue;
    if (!result.has(k)) result.set(k, []);
    result.get(k).push(item);
  }
  return result;
}
function chooses(list) {
  return list && list.length ? list.length === 1 ? {value:list[0]} : {ambiguous:true} : null;
}

// ZIP tools may wrap an entire vault in one enclosing directory. Preserve raw
// paths for display and link resolution, and only relax matching as a fallback.
function commonWrapper(pages) {
  const path = pages[0]?.path;
  if (!path?.includes('/')) return '';
  const prefix = path.slice(0, path.indexOf('/') + 1);
  return pages.every(page => page.path.startsWith(prefix)) ? prefix : '';
}
export function matchPages(source, target) {
  const paths = index(target, p => key(p.path));
  const sourceWrapper = commonWrapper(source);
  const targetWrapper = commonWrapper(target);
  const relativeTargets = targetWrapper
    ? index(target, p => key(p.path.slice(targetWrapper.length))) : new Map();
  const unwrappedMatch = p => {
    const relative = sourceWrapper ? key(p.path.slice(sourceWrapper.length)) : null;
    const possible = new Set([
      ...(relative ? paths.get(relative) || [] : []),
      ...(relativeTargets.get(key(p.path)) || []),
      ...(relative ? relativeTargets.get(relative) || [] : []),
    ]);
    return chooses([...possible]);
  };
  const titles = index(target, p => fold(p.title || stem(p.path)));
  const filenames = index(target, p => stem(p.path));
  // Only one source page may claim a target. Prefer the exact normalized path.
  const candidates = new Map();
  for (const p of source) {
    const result = chooses(paths.get(key(p.path))) ?? unwrappedMatch(p) ??
      chooses(titles.get(fold(p.title || stem(p.path)))) ??
      chooses(filenames.get(stem(p.path)));
    candidates.set(p.path, result || {});
  }
  const claims = index([...candidates.entries()].filter(([, m]) => m.value), ([, m]) => m.value.path);
  for (const group of claims.values()) {
    if (group.length > 1) for (const [path] of group) candidates.set(path, {ambiguous:true});
  }
  return candidates;
}

function decodeSegment(part) {
  // Encoded separators are not accepted as path separators.
  if (/%(?:2f|5c)/i.test(part)) return null;
  try { return decodeURIComponent(part).normalize('NFC'); }
  catch { return part.normalize('NFC'); } // literal percent is valid in a filename
}
function resolvePath(base, ref) {
  const out = ref.startsWith('/') ? [] : base.split('/').slice(0,-1);
  for (const raw of ref.split('/')) {
    const part = decodeSegment(raw);
    if (part === null || /[\\\u0000-\u001f]/.test(part)) return null;
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

function resolver(model) {
  const actual = [...model.entries.keys()];
  const folded = index(actual, fold);
  const byName = index(actual, p => fold(name(p)));
  const byStem = index(model.pages.map(p => p.path), stem);
  const byPageKey = index(model.pages.map(p => p.path), key);
  const pageSet = new Set(model.pages.map(p => p.path));
  return (page, link) => {
    const raw = link.raw.trim();
    if (!raw) return {invalid:true};
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) return {external:true};
    const cut = raw.indexOf('#');
    const fragment = cut >= 0 ? raw.slice(cut + 1) : '';
    const ref = (cut >= 0 ? raw.slice(0, cut) : raw).split('?')[0];
    if (!ref) return {path:page.path,fragment,isPage:true};
    const relative = resolvePath(page.path, ref);
    if (relative === null) return {invalid:true};
    const wiki = link.kind === 'wiki' || link.wiki === true;
    let result = model.entries.has(relative) ? {value:relative} : chooses(folded.get(fold(relative)));
    if (!result && (wiki || !/\.[^/]+$/.test(ref))) {
      result = chooses(byPageKey.get(key(relative)));
      if (!result && wiki) result = chooses(byPageKey.get(key(ref)));
      if (!result && wiki && !ref.includes('/')) result = chooses(byStem.get(stem(ref)));
    }
    // Wiki links can refer to a vault-relative attachment. Never use basename
    // fallback for an ordinary Markdown/HTML relative reference.
    if (!result && wiki) {
      const root = resolvePath('index', ref);
      if (root !== null) result = model.entries.has(root) ? {value:root} : chooses(folded.get(fold(root)));
      if (!result && !ref.includes('/')) result = chooses(byName.get(fold(name(relative))));
    }
    if (!result?.value) return {path:relative,fragment,ambiguous:result?.ambiguous === true,broken:!result?.ambiguous};
    return {path:result.value,fragment,isPage:pageSet.has(result.value)};
  };
}
const byteEqual = (a,b) => a && b && a.length === b.length && a.every((v,i) => v === b[i]);
const referenceKey = (r,l) => JSON.stringify([r.path,r.fragment,l.kind === 'attachment']);
const labelKey = l => fold(l.label || '');
const excludes = l => l.raw === '' || /^data:/i.test(l.raw);
const item = (type,label,status,source,target,detail) => ({type,label,status,source,target,detail});

export async function compare(source,target) {
  const matches = matchPages(source.pages,target.pages);
  const sResolve = resolver(source), tResolve = resolver(target);
  const items = [];
  let external = 0;
  for (const p of source.pages) {
    const m = matches.get(p.path);
    if (!m?.value) {
      items.push(item('Page',p.title,m?.ambiguous ? 'unverified' : 'missing',p.path,'',
        m?.ambiguous ? 'More than one page could be the match. No guess was made.' :
        'No target page matched by normalized path, title, or filename. A renamed page may need manual review.'));
      continue;
    }
    const q = m.value;
    items.push(item('Page',p.title,'preserved',p.path,q.path,'Matching note found. Presence only; page text and formatting were not compared.'));
    const refs = q.links.filter(l => !excludes(l)).map(link => ({link, result:tResolve(q,link)}));
    const seen = new Set();
    for (const link of p.links) {
      if (excludes(link)) continue;
      const old = sResolve(p,link);
      if (old.external) {external++; continue;}
      const k = referenceKey(old,link);
      if (old.path && seen.has(k)) continue;
      seen.add(k);
      const type = link.kind === 'attachment' || (old.path && (!old.isPage && !html.test(old.path) && !markdown.test(old.path))) ? 'Attachment' : 'Link';
      const label = link.label || name(old.path || link.raw);
      const before = p.path + ' → ' + link.raw;
      if (old.invalid || old.ambiguous || old.broken) {
        items.push(item(type,label,'unverified',before,'',
          old.ambiguous ? 'The original reference was ambiguous in the source export.' : 'The original reference could not be resolved in the source export. It was not counted as a migration loss.'));
        continue;
      }
      let exact, near;
      if (type === 'Link') {
        const expected = matches.get(old.path);
        if (!expected?.value && expected?.ambiguous) {
          items.push(item(type,label,'unverified',before,'','The corresponding destination note could not be identified uniquely.'));
          continue;
        }
        const expectedPath = expected?.value?.path;
        const pageRefs = refs.filter(x => x.result.isPage && x.result.path === expectedPath);
        // If both forms survive, a plain link must not inherit another link's
        // anchor uncertainty merely because the anchored reference came first.
        exact = old.fragment ? pageRefs.find(x => x.result.fragment) :
          (pageRefs.find(x => !x.result.fragment) ?? pageRefs[0]);
        near = refs.filter(x => !x.result.external && (labelKey(x.link) === labelKey(link) || (expectedPath && x.result.path === expectedPath)));
        if (exact && (old.fragment || exact.result.fragment)) {
          items.push(item(type,label,'unverified',before,q.path + ' → ' + exact.link.raw,
            'The destination page matches, but heading and block anchors are not validated.'));
        } else if (exact) {
          items.push(item(type,label,'preserved',before,q.path + ' → ' + exact.link.raw,'The note still links to the matching destination page.'));
        }
      } else {
        const original = source.entries.get(old.path);
        const wantedName = fold(name(old.path));
        const attachmentRefs = refs.filter(x => !x.result.external && !x.result.isPage);
        exact = attachmentRefs.find(x => !x.result.broken && !x.result.ambiguous && byteEqual(original,target.entries.get(x.result.path)));
        near = attachmentRefs.filter(x => labelKey(x.link) === labelKey(link) || (x.result.path && fold(name(x.result.path)) === wantedName));
        if (exact) items.push(item(type,label,'preserved',before,q.path + ' → ' + exact.link.raw,
          'The target note references a file with identical bytes.'));
      }
      if (exact) continue;
      const closest = near?.length === 1 ? near[0] : null;
      const after = closest ? q.path + ' → ' + closest.link.raw : '';
      if (near?.length > 1 || closest?.result.ambiguous || closest?.result.invalid) {
        items.push(item(type,label,'unverified',before,after,'More evidence is needed to determine what replaced the original reference.'));
      } else if (closest && !closest.result.broken) {
        items.push(item(type,label,'changed',before,after,type === 'Attachment'
          ? 'A likely replacement is linked, but the file bytes differ.'
          : 'The matching label now leads somewhere else, or the original anchor was removed.'));
      } else {
        items.push(item(type,label,'missing',before,after,closest
          ? 'The corresponding reference points to a file not found in the target.'
          : 'The matching target note does not contain the corresponding reference.'));
      }
    }
  }
  const counts = {preserved:0,changed:0,missing:0,unverified:0};
  for (const row of items) counts[row.status]++;
  const warnings = [...source.warnings,...target.warnings];
  if (external) warnings.push(external + ' external source ' +(external === 1 ? 'reference was' : 'references were')+ ' skipped. No external URL was fetched.');
  warnings.push('Coverage is limited to matching notes, local references, and attachment bytes. Database behavior, formatting, permissions, and original data absent from the export are not verified.');
  return {counts,items,stats:{sourcePages:source.pages.length,targetPages:target.pages.length},warnings};
}
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function reportHtml(report) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Exit Drill · Migration evidence</title>
  <style>body{font:16px/1.5 system-ui,sans-serif;color:#142622;background:#f4f7f3;max-width:76rem;margin:auto;padding:2rem}h1{line-height:1.05}ul{padding-left:1.25rem}.table{overflow:auto}table{width:100%;border-collapse:collapse;background:white}th,td{padding:.7rem;text-align:left;vertical-align:top;border-bottom:1px solid #d9e1dc;overflow-wrap:anywhere}small{display:block;margin-top:.3rem;color:#43544f}</style>
  <main><h1>Exit Drill: Migration evidence</h1>${report.sample ? '<p><strong>Synthetic demo. This report is not evidence of live vendor behavior.</strong></p>' : ''}
  <p>${escape(report.stats.sourcePages)} source pages · ${escape(report.stats.targetPages)} target pages</p>
  <p>${Object.entries(report.counts).map(([k,v])=>escape(v)+' '+escape(k)).join(' · ')}</p>
  <ul>${report.warnings.map(w=>'<li>'+escape(w)+'</li>').join('')}</ul>
  <p><strong>Sharing notice:</strong> This report contains file names, titles, and reference paths. Review them before sharing.</p>
  <div class="table"><table><thead><tr><th scope="col">Status</th><th scope="col">Evidence</th><th scope="col">Source</th><th scope="col">Target</th></tr></thead>
  <tbody>${report.items.map(i=>`<tr><td>${escape(i.status)}</td><td><strong>${escape(i.label)}</strong><small>${escape(i.type)} · ${escape(i.detail)}</small></td><td>${escape(i.source)}</td><td>${escape(i.target)}</td></tr>`).join('')}</tbody></table></div></main></html>`;
}
