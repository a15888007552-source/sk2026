const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v07-0049",82,"原呈文略——编者"],["v07-0240",463,"未有领导签署"],["v08-0042",170,"富裕中农｜77"],["v09-0032",87,"给群众调解缺乏耐心"],["v09-0179",444,"一般按原租额"],["v09-0179",445,"租额固定，农民"],["v11-0148",294,"二十八个县市县议员成份与职业统计"],["v11-0148",309,"社数｜260"],["v12-0169",287,"560｜53｜100｜139｜72"],["v14-0022",55,"武功县地图原缺"],["v14-0069",136,"意见原缺"],["v14-0070",136,"陕甘宁边区财政厅呈"],["v14-0091",164,"此处原文不清"],["v14-0100",178,"吴志渊"],["v14-0197",377,"渭南搜集站至虢镇搜集站"],["v14-0202",395,"干部1322"],["v14-0231",438,"135,122.80"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=37';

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
      if (id === 'v14-0069') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①意见原缺。']);
      }
      if (id === 'v14-0070') {
        const body = await page.locator('#rdinner').innerText();
        assert(body.includes('附：'));
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '意见原缺'}).count(), 0);
      }
      if (id === 'v08-0042') {
        const body = await page.locator('#rdinner').innerText();
        assert(body.includes('地主｜15｜2.1｜124｜2.7'));
        assert(body.includes('60%是塬地，40%是山地'));
      }
      if (id === 'v11-0148' && number === 294) {
        await page.click('#pnext');
        await onScan(page, 'v11/0295.webp', '中心区｜20', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
