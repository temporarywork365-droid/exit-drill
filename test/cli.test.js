import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {zipSync,strToU8} from 'fflate';

test('CLI audits a local vault, gates failures, and never overwrites a report',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'exit-drill-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const src=join(dir,'source.zip'), dest=join(dir,'vault'), report=join(dir,'report.html');
  await mkdir(dest);
  await writeFile(src,zipSync({'Home.html':strToU8('<h1>Home</h1><p><a href="a.pdf">Attachment</a></p>'),'a.pdf':strToU8('present at source')}));
  await writeFile(join(dest,'Home.md'),'# Home\n');
  const run = (...extra) => spawnSync(process.execPath,['bin/exit-drill.mjs','--source',src,'--target',dest,...extra],{encoding:'utf8'});
  const r = run('--fail-on','missing');
  assert.equal(r.status,1,r.stderr);
  assert.equal(JSON.parse(r.stdout).counts.missing,1);
  assert.equal(run('--format','html','--output',report).status,0);
  assert.match(await readFile(report,'utf8'),/Migration evidence/);
  assert.equal(run('--output',report).status,2);
  assert.equal(run('--format','toml').status,2);
});
