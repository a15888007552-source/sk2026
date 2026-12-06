const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0161",387,"二元边币折法币一元"],["v04-0162",388,"任君顺"],["v04-0163",388,"指字第25号"],["v04-0163",389,"建设骡马店、大车鞍架工厂"],["v04-0163",390,"伙食及返回的路费"],["v04-0164",390,"自三十一年一月一日施行之"],["v04-0164",391,"一般标准百分之八十"],["v04-0164",392,"由边区教育厅转呈边区政府修正之"],["v04-0165",393,"指字第26号"],["v04-0165",394,"应以五人至九人为委员"],["v04-0165",395,"评判员数人"],["v04-0165",396,"本简章如有未尽事项"],["v04-0166",396,"战字第103号"],["v04-0166",397,"以诬告论罪"],["v04-0167",398,"抗字第1137号"],["v04-0168",398,"现完成九百七十七驮"],["v04-0168",399,"五千八百零九头"],["v04-0168",400,"此数字应为一万五千"],["v04-0168",401,"照例出租"],["v04-0169",402,"抗字第1138号"],["v06-0288",422,"战字第623号"],["v06-0288",423,"砖瓦窑"],["v06-0288",424,"没有谷糠"],["v06-0288",425,"人数三人至五人不等"],["v06-0288",426,"适当组织和调剂运输力"],["v06-0288",427,"一千六百万斤"],["v06-0288",428,"苜蓿一斤抵谷草一斤"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=69';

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
      if (id === 'v04-0164' && number === 390) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0391.webp', "一般标准百分之八十", false);
      }
      if (id === 'v04-0168' && number === 399) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0400.webp', "此数字应为一万五千", false);
      }
      if (id === 'v06-0288' && number === 427) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v06/0428.webp', "苜蓿一斤抵谷草一斤", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
