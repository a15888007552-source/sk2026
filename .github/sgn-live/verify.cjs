const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v02-0303",546,"一九四〇年十二月十一日"],["v03-0013",45,"民国二十九年十二月二十七日"],["v05-0117",209,"38273.36"],["v05-0104",184,"战士原为四十六名"],["v05-0103",184,"及编余战士的处理"],["v06-0015",52,"参加抗战建国事宜"],["v06-0015",78,"第七、八、十一、十八各条之规定"],["v06-0322",544,"1942年12月13日"],["v08-0127",447,"十一月十六日边区文教大会通过"],["v09-0097",178,"一九四五年七月二十五日"],["v01-0058",128,"真正的按照"],["v12-0043",108,"干部配备表原缺"],["v12-0212",349,"正气不整，邪气十足"],["v13-0194",419,"中国革命与中国共产党"],["v14-0194",363,"一九四九年十二月十二日"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=35';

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
      if (id === 'v05-0117') {
        const body = await page.locator('#rdinner').innerText();
        assert(body.includes('959.62｜994.49｜超｜358.70'));
        assert(body.includes('五月份以前的单据帐簿没有'));
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('2540.71｜3386.75｜超｜846.04'));
      }
      if (id === 'v01-0058') {
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '真正的按照'}).count(), 0);
      }
      if (id === 'v12-0043') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①干部配备表原缺。']);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
