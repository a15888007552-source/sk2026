const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0078",161,"今春因土布滞销"],["v04-0079",161,"给富甘两县被雹灾区拨款"],["v04-0079",162,"可拨给二、三千元"],["v04-0080",162,"十个村庄秋禾计六千多垧"],["v04-0081",163,"在牲口所驮的重量超过部分能达到增加任务的"],["v04-0081",164,"延安县｜6,000｜500｜1,000｜5,500"],["v04-0081",165,"于八月起开始运，九月底一律运足"],["v04-0082",165,"一九四一年八月制"],["v11-0023",60,"分配给无住处、或少住处之人民承购"],["v11-0023",61,"24｜14.8｜14.82｜14.84｜14.86"],["v11-0023",62,"应加数｜1.0石｜3.0石｜6.0石｜10.0石｜12.5石"],["v11-0023",63,"3.0石＋12.5石＝15.5石"],["v11-0128",237,"高等法院看守所｜7｜28｜｜2｜｜37"],["v11-0128",238,"总计｜106｜24｜｜20｜｜150｜10｜41｜4｜55｜"],["v13-0084",196,"每双均发代价白土布八点四市方尺"],["v13-0084",197,"关中分区｜三万六千七百双｜七万三千双｜十万九千七百双"],["v13-0084",198,"军鞋质量标准"],["v13-0165",380,"刘义维、张又明"],["v13-0165",381,"分局襄办五人工作分配"],["v14-0108",191,"土烟丝：凡用烟叶切成之土烟丝均属之"],["v14-0108",192,"凡硫化磷火柴、黄磷火柴、安全火柴均属之"],["v14-0108",193,"上列各类货品，征收本税，其税率及税目另行列表附后"],["v14-0108",195,"有下列行为之一者，没收其货物"],["v14-0108",196,"并报上级税务机关查核"],["v14-0108",197,"麦粉类｜麦粉｜2.5%"],["v14-0108",198,"本条例修改之权属于本区最高政府"],["v14-0109",198,"〔努字第171号〕"],["v14-0109",206,"商业所发之售货栈单"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=53';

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
      if (id === 'v13-0165' && number === 380) {
        await page.click('#pnext');
        await onScan(page, 'v13/0381.webp', '分局襄办五人工作分配', false);
      }
      if (id === 'v14-0108' && number === 197) {
        await page.click('#pnext');
        await onScan(page, 'v14/0198.webp', '本条例修改之权属于本区最高政府', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
