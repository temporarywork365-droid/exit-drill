import {strToU8, zipSync} from 'fflate';

const bytes = strToU8;
const page = (title, body) => bytes('<!doctype html><meta charset="utf-8"><article class="page"><header><h1 class="page-title">'+title+'</h1></header><div class="page-body">'+body+'</div></article>');
const note = (title,body) => bytes('# '+title+'\n\n'+body+'\n');

function pdf(text) {
  const stream = 'BT /F1 18 Tf 42 105 Td ('+text+') Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 160] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((obj,i) => {
    const at = out.length;
    out += (i+1)+' 0 obj\n'+obj+'\nendobj\n';
    return at;
  });
  const xref = out.length;
  out += 'xref\n0 6\n0000000000 65535 f \n'+offsets.map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('');
  out += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return bytes(out);
}

export async function demoInputs() {
  const docs = 'Field Guide f08d67f1feea455fa677d1c395659da4.html';
  const project = 'Launch Plan 1da777503fc340019beee19226c62950.html';
  const archived = 'Archive f4df602969ab4eb2ba9c4e50e2d1424f.html';
  const same = pdf('Sample receipt. No personal information.');
  const src = {
    'index.html':bytes('<!doctype html><meta charset="utf-8"><title>Sitemap</title><main><h1>Sitemap</h1><ul><li><a href="'+project.replaceAll(' ','%20')+'">Launch Plan</a></li></ul></main>'),
    [project]:page('Launch Plan',`<p>Launch review. All files in this workspace are synthetic.</p>
      <p><a href="${docs.replaceAll(' ','%20')}">Field guide</a>
      <a href="${archived.replaceAll(' ','%20')}">Old launch notes</a>
      <a href="papers/receipt.pdf">Build receipt</a>
      <a href="papers/diagram.pdf">Export diagram</a>
      <a href="papers/missing-at-source.pdf">Vendor exhibit</a></p>`),
    [docs]:page('Field Guide','<p>Fictional sample handbook.</p>'),
    [archived]:page('Archive','<p>This sample note was intentionally removed from the target.</p>'),
    'papers/receipt.pdf':same,
    'papers/diagram.pdf':pdf('Baseline diagram.'),
  };
  const dst = {
    'Launch Plan.md':note('Launch Plan','[Field guide](Field%20Guide.md)\n[Build receipt](files/receipt.pdf)\n[Export diagram](files/diagram.pdf)'),
    'Field Guide.md':note('Field Guide','Fictional sample handbook.'),
    'files/receipt.pdf':same,
    'files/diagram.pdf':pdf('Different diagram.'),
  };
  return {
    source:[new File([zipSync(src,{mtime:new Date(2026,0,1,12)})],'sample-notion-html.zip',{type:'application/zip'})],
    target:[new File([zipSync(dst,{mtime:new Date(2026,0,1,12)})],'sample-obsidian.zip',{type:'application/zip'})],
  };
}
