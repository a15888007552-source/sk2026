const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0155",371,"抗字第1115号"],["v04-0156",372,"白贞祥"],["v04-0156",373,"动员民夫一千五百名"],["v04-0156",374,"王官福他家种十余垧庄稼"],["v04-0156",375,"一担三百斤"],["v04-0156",376,"过境税四十一元四角"],["v04-0157",377,"抗字第1119号"],["v04-0158",377,"十月二十五号到县"],["v04-0158",378,"一区三千一百石"],["v04-0158",379,"订立了竞赛条例"],["v04-0158",380,"五万零七百九十九元零四分"],["v04-0158",381,"十二月三日呈"],["v04-0159",381,"持字第578号"],["v04-0159",382,"绥德分区 二万五千驮"],["v04-0159",383,"合共十二万七千五百驮"],["v04-0159",384,"随到随收"],["v04-0159",385,"五十元的价值"],["v04-0159",386,"此项薪金应不低于"],["v04-0160",386,"持字第579号"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=68';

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
  try { await page.waitForFunction(({scan, term, requireMark}) => {
    const image = document.querySelector('#scanimg');
    const body = document.querySelector('#rdinner');
    return image?.complete && image.naturalWidth && image.currentSrc.endsWith(scan)
      && body?.innerText.replace(/\s+/gu, ' ').includes(term.replace(/\s+/gu, ' '))
      && (!requireMark || term.trim().split(/\s+/u).every(t => [...body.querySelectorAll('mark')].some(m => m.textContent === t)));
  }, {scan, term, requireMark}, {timeout: 25000}); } catch (error) {
    console.error('Reader state', scan, term, requireMark, await page.evaluate(() => ({url: location.href, img: document.querySelector('#scanimg')?.currentSrc, next: document.querySelector('#pnext')?.outerHTML, text: document.querySelector('#rdinner')?.innerText.slice(0,1100)})));
    throw error;
  }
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
      if (id === 'v04-0156' && number === 375) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0376.webp', "过境税四十一元四角", false);
      }
      if (id === 'v04-0158' && number === 380) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0381.webp', "十二月三日呈", false);
      }
      if (id === 'v04-0159' && number === 382) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0383.webp', "合共十二万七千五百驮", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
