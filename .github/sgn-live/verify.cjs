const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v02-0293",530,"四千四百零三名"],["v03-0084",237,"二千八百九十五亩"],["v04-0156",375,"一千二百三十六石"],["v07-0248",547,"延安等十九县市合作社概况比较表"],["v07-0248",548,"148,820,886元"],["v08-0083",347,"在近日来不论公私"],["v09-0029",55,"民国二十八年年底"],["v09-0150",322,"民国二十五、六年间"],["v09-0150",323,"由分地到现在已经十年了"],["v09-0187",474,"自六月至十二月共七个月"],["v09-0032",63,"全年夏秋收获量统计表"],["v10-0040",156,"张翔、吴志渊"],["v10-0119",261,"县长王振喜"],["v10-0120",262,"历年未进行过减租者"],["v10-0108",245,"十三斗者｜百分之十二｜百分之十一"],["v10-0108",246,"三十八斗者｜百分之三十二｜百分之三十二"],["v11-0005",21,"比以前加了五人"],["v11-0059",137,"文内空白处原文如此"],["v11-0066",148,"战马草十斤、料一点八升"],["v11-0148",279,"312987"],["v13-0203",445,"第一、二年小米三百五十市斤"],["v14-0198",385,"年在四十五岁以上参加革命满十二年者"],["v14-0131",247,"征齐了今年的夏征"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=47';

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
      if (id === 'v09-0150' && number === 322) {
        await page.click('#pnext');
        await onScan(page, 'v09/0323.webp', '由分地到现在已经十年了', false);
      }
      if (id === 'v10-0108' && number === 245) {
        await page.click('#pnext');
        await onScan(page, 'v10/0246.webp', '三十八斗者', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
