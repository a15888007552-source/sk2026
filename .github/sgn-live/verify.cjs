const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0170",403,"在乡级还聘请些群众参加"],["v04-0170",404,"13,455.5"],["v04-0170",405,"若再考查干部实在"],["v04-0171",405,"抗字第1139号"],["v04-0172",406,"七——十一月份五个月"],["v04-0172",407,"郑唐子、张廷栋、赵彦连"],["v04-0172",408,"齐登旺"],["v04-0172",409,"主任高百"],["v04-0172",410,"2,030"],["v04-0173",413,"指字第27号"],["v04-0173",414,"帮助普查团同志"],["v04-0174",414,"底字第36号"],["v04-0175",415,"抗字第1150号"],["v04-0175",416,"两者并重才好"],["v04-0176",416,"共十一万二千五百二十九亩"],["v04-0176",417,"下欠七十六驮"],["v04-0176",418,"此数应为259人"],["v04-0176",419,"曲子街天成兴号出公债一千五百元"],["v04-0176",420,"各处苦役一个月"],["v04-0176",421,"二元五角边币抵法币一元使"],["v04-0176",422,"公粮在明年一月二十日全数入仓"],["v04-0177",423,"保安处处长周兴"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=70';

async function verifyFiles() {
  for (let attempt = 1; attempt <= 42; attempt += 1) {
    try {
      const response = await fetch(base + '?sgn-proof=' + attempt, { signal: AbortSignal.timeout(7000) });
      if (response.ok && (await response.text()).includes(releaseVersion)) break;
    } catch (error) {
      console.error(error.message);
    }
    if (attempt === 42) throw new Error('New GitHub Pages build is not live');
    await new Promise(resolve => setTimeout(resolve, 4000));
  }
  const assetContext = { window: {} };
  vm.runInNewContext(await readFile('expected/data/library.js', 'utf8'), assetContext);
  const book = assetContext.window.LIBRARY.books.find(entry => entry.id === 'sgn');
  const assets = [releaseVersion, book.catalog];
  for (let volume = 1; volume <= 14; ++volume) {
    let name = 'data/books/sgn/text/v' + String(volume).padStart(2, '0') + '.js';
    assets.push(name + '?v=' + book.textRevisions[volume]);
  }
  for (const asset of assets) {
    const response = await fetch(base + asset, { signal: AbortSignal.timeout(10000) });
    assert(response.ok, asset);
    assert.equal(hash(Buffer.from(await response.arrayBuffer())), hash(await readFile('expected/' + asset.split('?')[0])), asset);
  }
  console.log('Published catalog and all 14 text volumes match the verified commit.');
}

async function onScan(page, scan, term, requireMark = true) {
  await page.waitForFunction(({scan, term, requireMark}) => {
    const image = document.querySelector('#scanimg');
    const body = document.querySelector('#rdinner');
    return image?.complete && image.naturalWidth && image.currentSrc.endsWith(scan)
      && body?.innerText.replace(/\s+/gu, ' ').includes(term.replace(/\s+/gu, ' '))
      && (!requireMark || term.trim().split(/\s+/u).every(t => [...body.querySelectorAll('mark')].some(m => m.textContent === t)));
  }, {scan, term, requireMark}, {timeout: 25000});
}

async function run() {
  await verifyFiles();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({permissions: ['clipboard-read', 'clipboard-write']});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [id, number, term] of checks) {
      const scan = id.slice(0,3) + '/' + String(number).padStart(4,'0') + '.webp';
      await page.goto(base + '?sgn-proof=active#/doc/sgn:' + id + '?' + new URLSearchParams({q: term}),
                      {waitUntil: 'domcontentloaded'});
      try {
        await onScan(page, scan, term);
      } catch (error) {
        console.error(id, term, await page.evaluate(() => ({
          image: document.querySelector('#scanimg')?.currentSrc,
          marks: [...document.querySelectorAll('#rdinner mark')].map(element => element.textContent)
        })));
        throw error;
      }
      console.log(id, scan, term, 'live image and search highlight verified');
      if (id === 'v04-0170' && number === 403) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0404.webp', "13,455.5", false);
      }
      if (id === 'v04-0176' && number === 417) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0418.webp', "此数应为259人", false);
      }
      if (id === 'v04-0176' && number === 421) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0422.webp', "公粮在明年一月二十日全数入仓", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
