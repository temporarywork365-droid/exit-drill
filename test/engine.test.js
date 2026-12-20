import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {compare,loadInput,matchPages,reportHtml} from '../src/engine.js';
import {demoInputs} from '../src/demo.js';

const z = rows => [new File([zipSync(Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,strToU8(v)])))], 'fixture.zip')];
const html = (title,body) => '<!doctype html><article class="page"><h1>'+title+'</h1><div class="page-body">'+body+'</div></article>';
const from = async (src,dst) => compare(await loadInput(z(src),'source'),await loadInput(z(dst),'target'));
const get = (r,label,type) => r.items.find(i=>i.label === label && (!type || i.type === type));

test('sample exercises four statuses and accurately labels original omissions', async() => {
  const {source,target} = await demoInputs();
  const r = await compare(await loadInput(source,'source'), await loadInput(target,'target'));
  assert.deepEqual(r.counts,{preserved:4,changed:1,missing:2,unverified:1});
  assert.equal(get(r,'Vendor exhibit').status,'unverified');
  assert.equal(get(r,'Build receipt').status,'preserved');
  assert.equal(get(r,'Export diagram').status,'changed');
});

test('encoded Unicode link to a valid page is preserved; wrong destination is changed',async()=>{
  const r=await from({
    'Home.html':html('Home','<a href="caf%C3%A9.html">Cafe</a><a href="%E0%A4%A8%E0%A5%8B%E0%A4%9F.html">Hindi</a>'),
    'café.html':html('Café',''), 'नोट.html':html('नोट',''),
  },{'Home.md':'# Home\n[Cafe](cafe%CC%81.md)\n[Hindi](caf%C3%A9.md)','café.md':'# Café','नोट.md':'# नोट'});
  assert.equal(get(r,'Cafe','Link').status,'preserved');
  assert.equal(get(r,'Hindi','Link').status,'changed');
});

test('anchor claims are unverified rather than inferred',async()=>{
  const r=await from({'N.html':html('N','<a href="H.html#section">Read section</a>'),'H.html':html('H','')},{'N.md':'# N\n[Read section](H.md#changed)','H.md':'# H'});
  assert.equal(get(r,'Read section').status,'unverified');
});

test('matched note links to byte-identical attachments even when renamed',async()=>{
  const r=await from({'N.html':html('N','<img src="assets/img.png" alt="Diagram">'),'assets/img.png':'same bytes'},{'N.md':'# N\n![Original](changed/pic.png)','changed/pic.png':'same bytes'});
  assert.equal(get(r,'Diagram').status,'preserved');
  assert.match(get(r,'Diagram').target,/changed\/pic\.png/);
});

test('external destinations are skipped without treating them as lost',async()=>{
  const r=await from({'N.html':html('N','<img src="https://example.org/file.png" alt="Outside">')},{'N.md':'# N'});
  assert.equal(r.items.length,1);
  assert.match(r.warnings.join(' '),/1 external source reference/);
});

test('duplicate candidates and colliding claims never pick a winner',()=>{
  const page = (path,title) => ({path,title,links:[]});
  assert.equal(matchPages([page('A.html','N')],[page('other/a.md','N'),page('another/b.md','N')]).get('A.html').ambiguous,true);
  assert.equal(matchPages([page('A.html','N'),page('B.html','N')],[page('something.md','N')]).get('B.html').ambiguous,true);
});

test('unsafe-looking evidence stays text in standalone HTML',()=>{
  const r={sample:true,stats:{sourcePages:1,targetPages:1},counts:{preserved:1},items:[{label:'<img onerror="bad()">',status:'preserved',type:'Page',detail:'& note'}],warnings:[]};
  const report=reportHtml(r);
  assert.ok(report.includes('&lt;img onerror=&quot;bad()&quot;&gt;'));
  assert.ok(!report.includes('<script'));
  assert.match(report,/synthetic demo/i);
});

test('matches duplicate note titles by their paths when a vault ZIP adds a common folder', async () => {
  const r = await from({
    'Team A/Overview.html': html('Overview', '<a href="../Team%20B/Overview.html">Other team</a>'),
    'Team B/Overview.html': html('Overview', ''),
  }, {
    'Vault/Team A/Overview.md': '# Overview\n[Other team](../Team%20B/Overview.md)',
    'Vault/Team B/Overview.md': '# Overview',
  });
  assert.deepEqual(r.counts, { preserved: 3, changed: 0, missing: 0, unverified: 0 });
  assert.equal(get(r, 'Other team').status, 'preserved');
  assert.equal(r.items[0].target, 'Vault/Team A/Overview.md');
});

test('plain links are verified if an anchored link to that page appears first', async () => {
  const r = await from({
    'Home.html': html('Home', '<a href="Docs.html">Full page</a><a href="Docs.html#intro">Intro</a>'),
    'Docs.html': html('Docs', ''),
  }, {
    'Home.md': '# Home\n[Intro](Docs.md#intro)\n[Full page](Docs.md)',
    'Docs.md': '# Docs',
  });
  assert.equal(get(r, 'Full page').status, 'preserved');
  assert.equal(get(r, 'Intro').status, 'unverified');
  assert.match(get(r, 'Full page').target, /→ Docs\.md$/);
});

test('tilde characters in paths and anchors do not collapse separate checks', async () => {
  const r = await from({
    'Home.html': html('Home', '<a href="A.html#B.html~x">First</a><a href="A.html~B.html#x">Second</a>'),
    'A.html': html('A', ''),
    'A.html~B.html': html('B', ''),
  }, {
    'Home.md': '# Home\n[First](A.md#one)\n[Second](B.md#two)',
    'A.md': '# A', 'B.md': '# B',
  });
  assert.equal(get(r, 'First').status, 'unverified');
  assert.equal(get(r, 'Second').status, 'unverified');
});
