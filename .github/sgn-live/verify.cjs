const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0112",253,"共计大人八十二名，小孩子二十三名"],["v04-0112",254,"荞麦〈被〉冰雹打的全无收成"],["v04-0112",255,"三千零七十三石一斗四升七合"],["v04-0112",256,"三区四乡二政村西湾杨继成的羊"],["v04-0113",257,"妥为办理该市来往难民工作"],["v04-0113",258,"指定专人负责调查登记来往延市的难民"],["v04-0114",258,"一方面，日寇只一"],["v04-0114",259,"现在已经有一百一十九个了"],["v04-0114",260,"一面加紧生产，割马兰草，纺纱织布"],["v04-0115",260,"搜集整理汇呈各项统计材料"],["v14-0236",462,"庆祝人民政协开幕做好西北支援战争和各项建设工作"],["v14-0236",463,"1949年9月24日《群众日报》"],["v14-0237",463,"长安县决定十月初召开全县各界代表会议"],["v14-0237",464,"六十万人口中的五十多万农民"],["v14-0237",465,"1949年9月28日《群众日报》社论"],["v14-0238",465,"庆祝毛主席荣任中央人民政府主席"],["v14-0238",466,"世界和平阵线胜利万岁"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=61';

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
      && body?.innerText.replace(/\s+/gu, ' ').includes(term.replace(/\s+/gu, ' '))
      && (!requireMark || term.trim().split(/\s+/u).every(t => [...body.querySelectorAll('mark')].some(m => m.textContent === t)));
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
      if (id === 'v04-0112' && number === 254) {
        await page.click('#pnext');
        await onScan(page, 'v04/0255.webp', "三千零七十三石一斗四升七合", false);
      }
      if (id === 'v04-0112' && number === 255) {
        await page.click('#pnext');
        await onScan(page, 'v04/0256.webp', "三区四乡二政村西湾杨继成的羊", false);
      }
      if (id === 'v04-0113' && number === 257) {
        await page.click('#pnext');
        await onScan(page, 'v04/0258.webp', "指定专人负责调查登记来往延市的难民", false);
      }
      if (id === 'v14-0237' && number === 464) {
        await page.click('#pnext');
        await onScan(page, 'v14/0465.webp', "1949年9月28日《群众日报》社论", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
