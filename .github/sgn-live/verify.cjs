const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v06-0063",163,"孙克崾岘设有公盐转运站"],["v13-0019",59,"呈文原缺"],["v13-0107",249,"票照稽核表、货物统计表"],["v09-0179",446,"今年每垧收获二斗至六斗者"],["v09-0179",448,"年成特殊、另定办法，照顾周到"],["v05-0235",388,"委托光华商店向山西各地购买铁铧五万元"],["v12-0229",391,"把土地数量、质量、产量评清楚"],["v12-0229",394,"裴区三斗二升二合"],["v12-0229",395,"并由各行政村选出三人到五人的评议小组"],["v12-0001",22,"子洲｜80—120｜30｜20"],["v12-0001",23,"延川｜50—80｜｜"],["v12-0002",23,"当为1948年"],["v12-0066",136,"一九四八年六月十二日《群众日报》"],["v12-0137",231,"甘肃人民出版社"],["v11-0148",275,"乙等｜15"],["v11-0148",284,"三十三年｜小计｜｜596｜191｜10,756｜542.9%"],["v11-0148",287,"杨家园子｜子长｜6｜120｜360,000"],["v11-0148",288,"苟池｜77｜213｜430｜39｜759"],["v11-0148",296,"延安县｜曹扶｜｜△李兴旺｜△吴满有"],["v11-0148",297,"志丹｜816｜811｜5｜271｜—｜545"],["v04-0054",111,"真武洞——靖边"],["v04-0054",116,"延安——延长——固临——临镇"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=50';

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
      if (id === 'v12-0229' && number === 394) {
        await page.click('#pnext');
        await onScan(page, 'v12/0395.webp', '并由各行政村选出三人到五人的评议小组', false);
      }
      if (id === 'v12-0001' && number === 22) {
        await page.click('#pnext');
        await onScan(page, 'v12/0023.webp', '延川｜50—80｜｜', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
