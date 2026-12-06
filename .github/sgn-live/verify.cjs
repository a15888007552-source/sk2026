const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v03-0104",296,"各合作社和公营商店的牲口未计算在内"],["v04-0048",88,"应为1247驮"],["v04-0181",429,"靖边县三十年征收救国公粮公草"],["v07-0070",109,"化学器具"],["v07-0071",109,"一九四三年二月十六日"],["v07-0096",152,"乡上审查后"],["v07-0210",340,"战字第776号"],["v07-0210",341,"根据七月间南线备战动员材料"],["v07-0234",420,"载于1943年12月17日"],["v07-0235",420,"原文时间"],["v07-0236",433,"运盐与走水生意的联系"],["v13-0086",201,"陕甘宁晋南晋西北各类邮件资费表"],["v13-0086",202,"补领副汇票"],["v13-0086",203,"医院伤病军人"],["v13-0086",204,"欠资邮件照规定之资费加倍收取"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=31';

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
      if (id === 'v04-0048') {
        assert((await page.locator('#rdinner').innerText()).includes('1243驮①'));
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①应为1247驮。']);
      }
      if (id === 'v07-0096') {
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '乡上审查后'}).count(), 0);
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①原文如此——编者。']);
      }
      if (id === 'v13-0086' && number === 201) {
        await page.click('#pnext');
        await onScan(page, 'v13/0202.webp', '补领副汇票', false);
        await page.click('#pnext');
        await onScan(page, 'v13/0203.webp', '医院伤病军人', false);
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('与立卷新闻纸同｜｜') && copied.includes('一千元，最低不得少于一百元'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
