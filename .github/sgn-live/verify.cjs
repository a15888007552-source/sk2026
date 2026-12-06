const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v03-0006",34,"分别送往学习与工作"],["v03-0006",35,"关中｜30｜15｜10｜15｜30"],["v03-0006",36,"每天每人以五毛计"],["v07-0113",182,"登记证用二联单，凡须发给货主以登记证"],["v07-0113",184,"货物登记出入过境证"],["v07-0113",185,"格子多少，视五日统计结果决定"],["v07-0248",546,"富县｜1,500人｜｜"],["v07-0248",549,"靖边｜2｜2｜4"],["v09-0032",70,"收三万八千七百九十斤"],["v09-0032",71,"棉花｜收获量｜1544.5斤｜741斤｜2275.5斤"],["v09-0032",72,"合计｜29,759,465.65｜合计｜29,759,465.65"],["v09-0032",73,"区乡干部主要是研究报纸"],["v09-0109",225,"并强调牧保是目前中心工作之一"],["v09-0109",226,"白羊｜共多少｜13886｜9461｜12788"],["v12-0227",384,"绥德七百石"],["v12-0227",390,"加强贸易出入口的管理"],["v12-0228",385,"安塞｜7｜41｜145｜1,143｜10,166"],["v12-0228",386,"2,018,664.5｜户数按四人一户推算"],["v12-0228",387,"206,956.6｜五个新县数字未计"],["v12-0228",388,"行政村内有64小组"],["v12-0228",389,"3,595,095｜69,14,691.4"],["v12-0231",404,"0.8—1.5｜0.7"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=52';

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
  const assets = [releaseVersion, 'app.js?v=18', book.catalog];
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
      && body?.innerText.includes(term) && (!requireMark || [...body.querySelectorAll('mark')].some(m => m.textContent === term));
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

      if (id === 'v12-0227' && number === 384) {
        const taxMeta = await page.locator('.rd-head .meta').innerText();
        assert.match(taxMeta, /第360—363、369页/);
        await page.click('#pnext');
        await onScan(page, 'v12/0390.webp', '加强贸易出入口的管理', false);
        assert.match(page.url(), /v12-0227/);
        await page.click('#copytext');
        const full = await page.evaluate(() => navigator.clipboard.readText());
        assert(full.includes('加强老干部教育'), 'Copied tax plan includes the first condition');
        assert(full.includes('加强贸易出入口的管理'), 'Copied tax plan includes the second condition');
        assert(!full.includes('区划户口统计表'), 'Independent census text is outside copied tax plan');
        await page.click('#pprev');
        await onScan(page, 'v12/0384.webp', '绥德七百石');
      }
      if (id === 'v12-0228' && number === 389) {
        await page.click('#pnext');
        await onScan(page, 'v12/0390.webp', '如何贯彻执行农业税条例', false);
        assert.match(page.url(), /v12-0229/);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
