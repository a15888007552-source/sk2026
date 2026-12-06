const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0082",166,"牛5,246"],["v04-0082",167,"170,000天"],["v04-0082",168,"158,545天"],["v05-0094",168,"单独运输方法"],["v05-0094",169,"每驮以运足十站"],["v05-0094",170,"取得上一级政府的总收据"],["v05-0094",171,"祗折实为三驮"],["v05-0094",172,"应有技术专管人"],["v05-0095",175,"六县增加六人"],["v06-0105",208,"冯军邮视察员即冯玉松"],["v06-0106",208,"绥德专员公署"],["v06-0036",106,"此处应为12951人"],["v08-0003",59,"亦统计在内"],["v08-0015",73,"已于敬日"],["v08-0079",339,"李岐山"],["v10-0061",188,"江校长即江隆基校长"],["v13-0087",207,"共计76"],["v13-0087",208,"文书与收发共1"],["v13-0087",209,"稽查10"],["v13-0216",466,"351｜35,100元"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=36';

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
      if (id === 'v05-0094' && number === 170) {
        await page.click('#pnext');
        await onScan(page, 'v05/0171.webp', '斤，此项卤耗仍须缴交', false);
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('另每驮加发卤耗十五斤'));
      }
      if (id === 'v06-0105') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①冯军邮视察员即冯玉松。']);
      }
      if (id === 'v06-0106') {
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '冯玉松'}).count(), 0);
      }
      if (id === 'v08-0003') {
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '亦统计在内'}).count(), 0);
      }
      if (id === 'v13-0087' && number === 207) {
        await page.click('#pnext');
        await onScan(page, 'v13/0208.webp', '文书与收发共1', false);
        await page.click('#pnext');
        await onScan(page, 'v13/0209.webp', '稽查10', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
