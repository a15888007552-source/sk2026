const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v02-0184",332,"民夫、牲口的规定①"],["v02-0191",344,"58411株"],["v06-0302",446,"批字第293号"],["v06-0302",447,"此批"],["v06-0303",447,"刘海滨"],["v08-0042",171,"绥德县辛店区各阶层负担比较表"],["v11-0098",197,"晋冀鲁豫边府通报一册原缺"],["v11-0099",197,"边区政府"],["v11-0128",237,"员工系邮工"],["v11-0129",239,"原文此处空白"],["v12-0230",398,"使市场不致缺盐暴涨"],["v12-0230",399,"棉花一百五十万斤"],["v12-0230",400,"一九四八年绥德、延安物价指数表"],["v14-0042",102,"黑志德"],["v14-0085",158,"晁哲甫、贾心斋、韩哲一"],["v14-0086",158,"杨玉亭、张凤歧"],["v14-0086",159,"孙一君、马洪山"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=38';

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
      if (id === 'v11-0098') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①晋冀鲁豫边府通报一册原缺。']);
      }
      if (id === 'v11-0099') {
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '边府通报一册原缺'}).count(), 0);
      }
      if (id === 'v12-0230' && number === 398) {
        await page.click('#pnext');
        await onScan(page, 'v12/0399.webp', '赚净利八百万元', false);
        await page.click('#pnext');
        await onScan(page, 'v12/0400.webp', '黑豆项为玉米', false);
      }
      if (id === 'v14-0086' && number === 158) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['③谢怀德。', '④杨玉亭、张凤歧。', '⑤白兴武。']);
        await page.click('#pnext');
        await onScan(page, 'v14/0159.webp', '原孙、马①县长', false);
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①孙一君、马洪山。', '②雷荣。']);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
