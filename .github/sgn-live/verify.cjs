const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v01-0245",504,"便于春耕运动中"],["v03-0126",337,"老人之待遇"],["v03-0035",84,"谢觉哉秘书长"],["v04-0176",418,"此数应为259人"],["v04-0190",451,"延安川口区统计表"],["v06-0316",525,"原载1942年10月23日"],["v06-0317",525,"河曲、绥远、宁夏"],["v09-0169",410,"十一、二岁就做革命工作"],["v10-0039",153,"传令嘉奖"],["v12-0002",24,"原文此如"],["v12-0060",132,"五月十九日呈文原缺"],["v12-0169",286,"运输员包括马夫在内"],["v12-0217",356,"环县至固东邮路"],["v12-0218",357,"公粮入仓时间迫近"],["v12-0218",358,"评定各户的临时常年产量"],["v14-0109",205,"送金簿支票簿"],["v14-0109",206,"每件每年贴印花税票六百元"],["v14-0109",207,"授产析产契据"],["v14-0109",208,"换算其全年租金连同押金"],["v14-0109",209,"车船航空机证照"],["v14-0113",213,"贺志坚及高李阎"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=39';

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
      if (id === 'v04-0176') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①此数应为259人。']);
        assert((await page.locator('#rdinner').innerText()).includes('已经在九月份前全部推销到群众中去'));
      }
      if (id === 'v12-0217') {
        assert(!(await page.locator('#rdinner').innerText()).includes('公粮入仓时间迫近'));
        await page.click('#pnext');
        await onScan(page, 'v12/0357.webp', '公粮入仓时间迫近', false);
        assert(page.url().includes('sgn:v12-0218'));
      }
      if (id === 'v12-0218' && number === 357) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①此文载于一九四九年一月二日《群众日报》第二版。']);
        await page.click('#pnext');
        await onScan(page, 'v12/0358.webp', '实，凡未进行评产地区', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
