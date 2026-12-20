import { parse as parseHtml, parseFragment } from 'parse5';
import { fromMarkdown } from 'mdast-util-from-markdown';

const decoder = new TextDecoder('utf-8', { fatal: true });
const htmlExt = /\.html?$/i;
const mdExt = /\.(md|markdown)$/i;
const findAttr = (node, name) => node.attrs?.find(attr => attr.name === name)?.value;
const isClass = (node, name) => (findAttr(node, 'class') || '').split(/\s+/u).includes(name);
const hiddenTag = new Set(['nav', 'script', 'style', 'template', 'noscript', 'title', 'head']);

function clean(value) {
  return String(value || '').replace(/\s+/gu, ' ').trim();
}

function fileTitle(path) {
  const base = path.split('/').at(-1).replace(/\.(?:html?|md|markdown)$/i, '');
  return base.replace(/ [0-9a-f]{32}$/i, '');
}

function textContent(node) {
  const stack = [node];
  const parts = [];
  while (stack.length) {
    const current = stack.pop();
    if (!current) continue;
    if (current.nodeName === '#text') parts.push(current.value);
    else if (current.type === 'text' || current.type === 'inlineCode') parts.push(current.value);
    else if (current.type === 'image') parts.push(current.alt || '');
    else if (!hiddenTag.has(current.tagName) || current === node) {
      const children = current.childNodes || current.children || [];
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return clean(parts.join(''));
}

function scan(root, visit, field = 'childNodes') {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (!node || visit(node) === false) continue;
    const children = node[field] || [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

function linkKind(raw) {
  const plain = raw.split(/[?#]/u, 1)[0];
  if (!plain || /^(?:[A-Za-z][\w+.-]*:|\/\/)/u.test(plain)) return 'link';
  const last = plain.split('/').at(-1);
  return /\.[a-z0-9]{1,16}$/i.test(last) && !htmlExt.test(last) && !mdExt.test(last)
    ? 'attachment' : 'link';
}

function collector() {
  const seen = new Set();
  const links = [];
  return {
    links,
    add(label, value, kind, wiki = false) {
      const raw = typeof value === 'string' ? value.trim() : '';
      if (!raw) return;
      const finalKind = kind || linkKind(raw);
      const key = JSON.stringify([finalKind, raw, wiki]);
      if (!seen.has(key)) {
        seen.add(key);
        links.push({ label: clean(label) || raw, raw, kind: finalKind, ...(wiki ? { wiki: true } : {}) });
      }
    },
  };
}

function collectHtmlLinks(root, add) {
  scan(root, node => {
    if (hiddenTag.has(node.tagName)) return false;
    if (node.tagName === 'a' || node.tagName === 'area') {
      add(textContent(node) || findAttr(node, 'aria-label') || findAttr(node, 'alt'),
        findAttr(node, 'href'), findAttr(node, 'download') !== undefined ? 'attachment' : undefined);
    } else if (['img', 'video', 'audio', 'source', 'track', 'embed'].includes(node.tagName)) {
      add(findAttr(node, 'alt') || findAttr(node, 'title'), findAttr(node, 'src'), 'attachment');
      if (node.tagName === 'video') add('Video poster', findAttr(node, 'poster'), 'attachment');
    } else if (node.tagName === 'object') {
      add(findAttr(node, 'title'), findAttr(node, 'data'), 'attachment');
    }
  });
}

// Notion documents a workspace sitemap named index.html. Never infer that
// every index.html is generated: location, navigation evidence and an actual
// export-style target must all agree, with no ordinary Notion note markers.
function pointsToExportedPage(path, raw, entries) {
  if (!raw || /^(?:[A-Za-z][\w+.-]*:|\/\/)/u.test(raw)) return false;
  const ref = raw.split(/[?#]/u, 1)[0];
  if (!ref) return false;
  const parts = ref.startsWith('/') ? [] : path.split('/').slice(0, -1);
  for (const segment of ref.split('/')) {
    let decoded;
    try { decoded = decodeURIComponent(segment).normalize('NFC'); }
    catch { return false; }
    if (/[\/\\\u0000-\u001f\u007f]/u.test(decoded)) return false;
    if (!decoded || decoded === '.') continue;
    if (decoded === '..') {
      if (!parts.length) return false;
      parts.pop();
    } else parts.push(decoded);
  }
  const target = parts.join('/');
  return / [0-9a-f]{32}\.html?$/i.test(target) && entries.has(target);
}

function knownSitemap(candidates, root, path, entries) {
  if (candidates.pageTitle || candidates.pageBody || candidates.article) return false;
  const sitemap = /\b(?:site[\s-]*map|workspace\s+export\s+index)\b/iu;
  const guid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
  const exportTitle = new RegExp('^Export-' + guid + '$', 'i').test(textContent(candidates.title));
  const listId = new RegExp('^id::' + guid + '$', 'i');
  const workspaceIdentifier = new RegExp('^Workspace identifier:\\s*' + guid + '$', 'i');
  let marker = sitemap.test(textContent(candidates.title)) || sitemap.test(textContent(candidates.heading));
  let workspaceDetails = false, workspaceId = false, workspaceName = false, generatedExportList = false;
  let list = false;
  let link = false;
  scan(root, node => {
    if (['script', 'style', 'template', 'noscript'].includes(node.tagName)) return false;
    if (node.tagName === 'ul' || node.tagName === 'ol') {
      list = true;
      if (listId.test(findAttr(node, 'id') || '')) generatedExportList = true;
    }
    if (exportTitle && node.tagName === 'h3' && /^Workspace details:$/i.test(textContent(node))) workspaceDetails = true;
    if (exportTitle && node.tagName === 'p') {
      const text = textContent(node);
      if (workspaceIdentifier.test(text)) workspaceId = true;
      if (/^Workspace name:\s*\S/i.test(text)) workspaceName = true;
    }
    if (node.tagName === 'nav' && sitemap.test(findAttr(node, 'aria-label') || '')) marker = true;
    if (node.tagName === 'a' && pointsToExportedPage(path, findAttr(node, 'href'), entries)) link = true;
  });
  return list && link && (marker || (exportTitle && generatedExportList && workspaceDetails && workspaceId && workspaceName));
}

function htmlPage(text, path, sitemapEntries) {
  const doc = parseHtml(text, { scriptingEnabled: false });
  const candidates = {};
  scan(doc, node => {
    if (node.tagName === 'h1' && isClass(node, 'page-title')) candidates.pageTitle ??= node;
    if (node.tagName === 'h1') candidates.heading ??= node;
    if (node.tagName === 'title') candidates.title ??= node;
    if (isClass(node, 'page-body')) candidates.pageBody ??= node;
    if (node.tagName === 'article' && isClass(node, 'page')) candidates.article ??= node;
    if (node.tagName === 'body') candidates.body ??= node;
    if (['script', 'style', 'template', 'nav', 'noscript'].includes(node.tagName)) return false;
  });
  const root = candidates.body || doc;
  if (sitemapEntries && knownSitemap(candidates, root, path, sitemapEntries)) return null;
  const { add, links } = collector();
  collectHtmlLinks(candidates.pageBody || candidates.article || root, add);
  return {
    path, links,
    title: textContent(candidates.pageTitle || candidates.heading || candidates.title) || fileTitle(path),
  };
}

const wikiPattern = /(!?)\[\[([^\[\]\n]+?)\]\]/gu;
function wikiLinks(text, add) {
  for (const match of text.matchAll(wikiPattern)) {
    // CommonMark positions let us inspect raw escaping for text nodes.
    let preceding = 0;
    while (match.index > preceding && text[match.index - preceding - 1] === '\\') preceding++;
    if (preceding % 2) continue;
    const bar = match[2].indexOf('|');
    const raw = bar < 0 ? match[2] : match[2].slice(0, bar);
    const alias = bar < 0 ? '' : match[2].slice(bar + 1);
    add(alias || raw, raw, match[1] ? 'attachment' : 'wiki', true);
  }
}

function stripProperties(text) {
  const block = /^---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(text);
  if (!block || block.index !== 0) return text;
  // Not every note that starts with a rule has frontmatter. Only skip a
  // recognizable Obsidian properties mapping with no intervening Markdown.
  const lines = block[1].split(/\r?\n/u).filter(line => line.trim() && !/^\s*#/u.test(line));
  const property = /^(?:"[^"]+"|'[^']+'|[^\s\[\]{}<>*:&!|>%@\x60-][^:\[\]{}<>]*):(?:[ \t]|$)/u;
  if (!lines.length || !property.test(lines[0])) return text;
  return lines.every(line => property.test(line) || /^[ \t]+\S|^-[ \t]+\S/u.test(line))
    ? text.slice(block[0].length) : text;
}

function markdownPage(text, path) {
  text = stripProperties(text);
  const doc = fromMarkdown(text);
  const defs = new Map();
  let heading;
  scan(doc, node => {
    if (node.type === 'definition' && !defs.has(node.identifier)) defs.set(node.identifier, node);
    if (node.type === 'heading' && node.depth === 1) heading ??= node;
  }, 'children');
  const { add, links } = collector();
  scan(doc, node => {
    switch (node.type) {
      case 'link': add(textContent(node), node.url); return false;
      case 'image': add(node.alt, node.url, 'attachment'); return false;
      case 'linkReference': add(textContent(node), defs.get(node.identifier)?.url); return false;
      case 'imageReference': add(node.alt, defs.get(node.identifier)?.url, 'attachment'); return false;
      case 'code': case 'inlineCode': case 'definition': return false;
      case 'html': collectHtmlLinks(parseFragment(node.value, { scriptingEnabled: false }), add); return false;
      case 'text': {
        const start = node.position?.start?.offset;
        const end = node.position?.end?.offset;
        wikiLinks(Number.isInteger(start) && Number.isInteger(end) ? text.slice(start, end) : node.value, add);
        return false;
      }
    }
  }, 'children');
  return { path, title: textContent(heading) || fileTitle(path), links };
}

export function parseFiles(entries, side) {
  const source = side === 'source';
  const pages = [];
  const warnings = [];
  const paths = [...entries.keys()];
  const wrapper = paths[0]?.split('/')[0];
  const wrapperIndex = wrapper && paths.every(path => path.startsWith(wrapper + '/'))
    ? wrapper + '/index.html' : '';
  for (const [path, bytes] of entries) {
    if ((source ? htmlExt : mdExt).test(path) === false) continue;
    if (!source && path.split('/').some(part => part === '.obsidian' || part === '.trash')) continue;
    try {
      const text = decoder.decode(bytes);
      const sitemapPath = source && (path === 'index.html' || path === wrapperIndex);
      const page = source ? htmlPage(text, path, sitemapPath ? entries : null) : markdownPage(text, path);
      if (page) pages.push(page);
      else warnings.push('Excluded a generated workspace sitemap: ' + path + '.');
    } catch {
      // An incomplete baseline/target must not imply a lost item.
      throw new Error('A document could not be read as UTF-8. Re-export the workspace and try again: ' + path);
    }
  }
  if (!pages.length) {
    throw new Error(source
      ? 'No HTML pages found. In Notion, choose HTML as the export format.'
      : 'No Markdown notes found. Choose the Obsidian vault folder or a ZIP of that folder.');
  }
  if (source) warnings.push('An HTML export cannot prove which native database views or other metadata existed before export.');
  return { pages, entries, warnings };
}

