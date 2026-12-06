const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0023",54,"后字第985号"],["v04-0023",55,"使人民运盐获利"],["v04-0024",55,"提出减少四千驮"],["v04-0105",212,"此数应为"],["v07-0241",496,"柴草的分配条件"],["v07-0241",497,"归出肥料方面"],["v13-0140",315,"各该县工商业发展"],["v13-0141",315,"呈文原缺"],["v13-0141",316,"杨明轩"],["v13-0143",316,"白②院长"],["v13-0034",123,"司药4"],["v13-0087",205,"处长2、秘书1"],["v13-0087",206,"中灶伙夫"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=32';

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
      if (id === 'v04-0105') {
        assert((await page.locator('#rdinner').innerText()).includes('6①'));
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①此数应为“0”。']);
      }
      if (id === 'v13-0141' && number === 315) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①李景林。', '②呈文原缺。']);
        await page.click('#pnext');
        await onScan(page, 'v13/0316.webp', '杨明轩', false);
      }
      if (id === 'v13-0087' && number === 205) {
        assert((await page.locator('#rdinner').innerText()).includes('总计｜103'));
        await page.click('#pnext');
        await onScan(page, 'v13/0206.webp', '中灶伙夫', false);
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('九、中灶伙夫') && copied.includes('榆林分区公安分处增七人'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
