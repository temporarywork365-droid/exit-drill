#!/usr/bin/env node
import {readdir,readFile,lstat,writeFile} from 'node:fs/promises';
import {basename,join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {loadInput,compare,reportHtml} from '../src/engine.js';
import {archiveLimits} from '../src/archive.js';

const usage = `Usage: node bin/exit-drill.mjs --source notion.zip --target vault.zip|vault-folder [options]

Options:
  --format json|html        Output format (default: json)
  --output PATH             Create a report file; otherwise write to stdout
  --fail-on STATUS[,STATUS] Return 1 if any listed status is found
                            (changed, missing, unverified)
  --help                    Show this help

Exit codes: 0 finished; 1 requested findings present; 2 invalid input or error.
Local files are read only. Review names and paths before sharing a report.`;

async function zip(path, info) {
  if (!info.isFile() || !/\.zip$/i.test(path)) throw new Error('Expected a ZIP file: '+path);
  if (info.size > archiveLimits.archiveBytes) throw new Error('ZIP exceeds the 128 MiB limit.');
  return [new File([await readFile(path)],basename(path))];
}

async function folder(root) {
  const result = [], stack = [{path:root,parts:['vault']}];
  let total = 0, count = 0;
  while (stack.length) {
    const {path,parts}=stack.pop();
    if (parts.length > 64) throw new Error('The vault is nested more than 64 folders deep.');
    for (const entry of await readdir(path,{withFileTypes:true})) {
      if (++count > archiveLimits.entries) throw new Error('The vault has more than 4,000 entries.');
      if (entry.isSymbolicLink()) throw new Error('Symbolic links are not supported in vault folders.');
      const next = [...parts,entry.name], child = join(path,entry.name);
      if (entry.isDirectory()) {stack.push({path:child,parts:next});continue;}
      if (!entry.isFile()) throw new Error('The vault contains a non-regular file.');
      const info = await lstat(child);
      if (!info.isFile()) throw new Error('A file changed type while the vault was being read.');
      if (info.size > archiveLimits.fileBytes || (total += info.size) > archiveLimits.totalBytes) {
        throw new Error('The vault exceeds a 32 MiB per-file or 128 MiB total limit.');
      }
      const file = new File([await readFile(child)],entry.name);
      if (file.size !== info.size) throw new Error('A file changed size while the vault was being read.');
      Object.defineProperty(file,'webkitRelativePath',{value:next.join('/')});
      result.push(file);
    }
  }
  return result;
}

try {
  const {values} = parseArgs({options:{
    source:{type:'string'},target:{type:'string'},format:{type:'string',default:'json'},
    output:{type:'string'},'fail-on':{type:'string'},help:{type:'boolean',short:'h'},
  }});
  if (values.help) {
    console.log(usage);
  } else {
    if (!values.source || !values.target) throw new Error('Provide --source and --target. Use --help for examples.');
    if (!['json','html'].includes(values.format)) throw new Error('Use --format json or --format html.');
    const conditions = values['fail-on']?.split(',').map(s=>s.trim()) ?? [];
    if (conditions.some(s=>!['changed','missing','unverified'].includes(s))) throw new Error('Unknown status in --fail-on.');
    const src = resolve(values.source), dst = resolve(values.target);
    const [sInfo,tInfo] = await Promise.all([lstat(src),lstat(dst)]);
    const [sFiles,tFiles] = await Promise.all([zip(src,sInfo), tInfo.isDirectory() ? folder(dst) : zip(dst,tInfo)]);
    const report = await compare(await loadInput(sFiles,'source'),await loadInput(tFiles,'target'));
    const output = values.format === 'html' ? reportHtml(report) : JSON.stringify(report,null,2)+'\n';
    if (values.output) await writeFile(values.output,output,{flag:'wx'});
    else process.stdout.write(output);
    if (conditions.some(s=>report.counts[s] > 0)) process.exitCode = 1;
  }
} catch (error) {
  console.error('Exit Drill: '+error.message);
  process.exitCode = 2;
}
