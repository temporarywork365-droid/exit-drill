import { chromium } from '@playwright/test';
import { resolve,dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';

const binary = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(binary ? {executablePath:binary} : {});
try {
  const page = await browser.newPage({viewport:{width:1440,height:1530},deviceScaleFactor:1});
  await page.goto(pathToFileURL(resolve('dist/exit-drill-offline.html')).href);
  await page.getByRole('button',{name:'Try sample audit'}).click();
  await page.getByRole('heading',{name:'Audit report'}).waitFor();
  await page.evaluate(()=>window.scrollTo(0,0));
  const out = resolve(process.argv[2] || 'docs/preview.png');
  await mkdir(dirname(out),{recursive:true});
  await page.screenshot({path:out,animations:'disabled',clip:{x:0,y:0,width:1440,height:1510},captureBeyondViewport:true});
} finally {await browser.close();}
