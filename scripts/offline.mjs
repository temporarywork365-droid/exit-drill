import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';

const folder = resolve('dist');
let html = await readFile(join(folder,'index.html'),'utf8');
const script = html.match(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/);
const style = html.match(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/);
if (!script || !style) throw new Error('Unexpected bundle shape. Run npm run build first.');
const javascript = (await readFile(join(folder,script[1]),'utf8'))
  .replace(/\r\n?/g,'\n').replace(/\x00/g, '\\x00').replace(/<\/script/gi,'<\\/script');
const css = (await readFile(join(folder,style[1]),'utf8')).replace(/<\/style/gi,'<\\/style');
const hash = createHash('sha256').update(javascript).digest('base64');
const csp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'`;
html = html.replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/,(_,first,last)=>first+csp+last)
  .replace(script[0],()=>'<script type="module">'+javascript+'</script>')
  .replace(style[0],()=>'<style>'+css+'</style>');
const notices = await readFile(join(folder,'THIRD-PARTY-NOTICES.md'),'utf8');
const license = await readFile('LICENSE','utf8');
html += '\n<!--\n'+(license+'\n'+notices).replaceAll('--','- -')+'\n-->\n';
const out = resolve(process.argv[2] || 'dist/exit-drill-offline.html');
if (dirname(out) !== folder && process.argv[2] === undefined) throw new Error('Invalid output path');
await writeFile(out,html);
console.log('Wrote '+out);
