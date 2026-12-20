import {expect,test} from '@playwright/test';

test('single downloaded HTML runs from disk without network or a server', async({page,context})=>{
  const remote = [];
  const failures = [];
  page.on('request', r => { if (/^https?:/i.test(r.url())) remote.push(r.url()); });
  page.on('pageerror', e => failures.push(e.message));
  await context.setOffline(true);
  await page.goto(new URL('../dist/exit-drill-offline.html', import.meta.url).href);
  await page.getByRole('button',{name:'Try sample audit'}).click();
  await expect(page.getByRole('heading',{name:'Audit report'})).toBeVisible();
  await expect(page.getByText(/^Synthetic sample ·/)).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button',{name:'Download JSON'}).click()
  ]);
  expect(file.suggestedFilename()).toBe('exit-drill-report.json');
  expect(remote).toEqual([]);
  expect(failures).toEqual([]);
});
