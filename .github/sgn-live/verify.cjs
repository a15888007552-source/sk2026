const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v05-0063",97,"〔批字第33号〕"],["v05-0064",97,"现在制成表格送上，请查核备案"],["v05-0064",101,"绥德专署｜33｜／｜／｜48｜81｜1,474.20｜475.50｜1,386.00｜3,335.70"],["v05-0064",102,"总计｜958｜1,040｜1,333｜1,150｜4,481"],["v11-0138",249,"每斗粮随征17斤草"],["v11-0145",261,"均获得同等的土地"],["v11-0145",262,"附录"],["v11-0146",262,"南泥湾垦区｜｜2｜6｜21×｜212×"],["v11-0146",263,"新宁县｜5｜27｜88×｜357×"],["v11-0146",264,"312,987｜844,361｜750,704｜1,595,065"],["v09-0032",72,"县府经费｜4,525,393"],["v09-0109",226,"死亡数｜8｜｜｜8｜8｜9"],["v05-0100",179,"县区两级行政干部之配备如表书明"],["v05-0100",180,"县长｜王恩惠｜28｜神木"],["v05-0100",181,"建设助理员｜张步恩｜42｜吴堡"],["v05-0100",182,"刘韶英、王生雄、丁学杰、薛俊年"],["v05-0100",183,"辛培树、牛兴华、尚振亭、郭应升、宋具全"],["v08-0067",259,"大盐｜同上｜7%｜1驮"],["v08-0067",260,"植物油｜半必需品｜20%｜10斤"],["v14-0065",130,"列表附下"],["v14-0065",131,"彬县区｜60,000,000｜麦｜市石｜10,000｜8,000"],["v14-0066",132,"呈文原缺"],["v14-0067",133,"本着天下农民是一家的精神"],["v14-0067",134,"采取积极防水办法"],["v14-0068",134,"并发给灾民赈济粮每人九十市斤"],["v14-0122",226,"附："],["v14-0123",226,"李景林"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=54';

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
      if (id === 'v05-0064' && number === 101) {
        await page.click('#pnext');
        await onScan(page, 'v05/0102.webp', '总计｜958｜1,040｜1,333｜1,150｜4,481', false);
      }
      if (id === 'v08-0067' && number === 260) {
        await page.click('#pnext');
        await onScan(page, 'v08/0261.webp', '食盐类｜大盐｜｜30%｜1驮', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
