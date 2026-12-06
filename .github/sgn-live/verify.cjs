const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0082",175,"而缴粮去了一斗一升"],["v04-0082",176,"市价则需九元"],["v04-0082",177,"运盐动员十五天均未统计在内"],["v04-0082",178,"进行深入的动员宣传鼓动工作"],["v04-0083",178,"八月三十日报告及九月二日来信缺"],["v04-0084",179,"财政之困难日甚一日"],["v04-0085",180,"底字第31号"],["v04-0086",180,"后字第1107号"],["v04-0086",181,"每月吃双粮者几达七千人之多"],["v04-0087",181,"持字第524号"],["v04-0088",182,"争字第54号"],["v04-0089",183,"即二十一日"],["v04-0090",184,"此件史料缺最后署名的一页"],["v04-0091",185,"持字第526号"],["v04-0091",186,"粮食运送分配表一件"],["v04-0092",186,"有无调换坏盐情事"],["v04-0105",213,"驴一晚一元五角"],["v04-0105",215,"每人保证种麦二亩"],["v04-0105",212,"此数应为“0”"],["v14-0223",422,"张方海"],["v14-0222",422,"并转知所属遵照执行"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=76';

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
      if (id === 'v04-0082' && number === 177) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0178.webp', "进行深入的动员宣传鼓动工作", false);
      }
      if (id === 'v04-0086' && number === 180) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0181.webp', "每月吃双粮者几达七千人之多", false);
      }
      if (id === 'v04-0091' && number === 185) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0186.webp', "粮食运送分配表一件", false);
      }
      if (id === 'v14-0222' && number === 422) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v14/0422.webp', "张方海", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
