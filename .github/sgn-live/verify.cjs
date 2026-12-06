const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v06-0015",51,"一九四二年四月六日"],["v06-0289",429,"十二万元分配绥德分区"],["v14-0243",484,"1949年12月8日《群众日报》"],["v08-0073",319,"六斗七升六到六斗九升六"],["v04-0106",240,"3,001—3,300｜4.5%"],["v07-0070",108,"草织物｜凉席"],["v09-0032",80,"棉花｜收获｜240斤｜200斤"],["v14-0229",430,"干部数｜12｜18｜21｜15｜9｜9｜21｜21｜126"],["v04-0106",242,"7,201—7,500｜每百元抽十四元"],["v14-0230",431,"渭南分区警察人数四百八十六"],["v13-0075",183,"十三至三十六个月者发布四十方尺"],["v08-0004",60,"行字第18号"],["v08-0005",61,"绥市商户停业，拒用边币"],["v09-0032",66,"九千一百六十人"],["v12-0009",40,"野战医院、兵站医院按收容量发70%"],["v13-0112",261,"营造尺为计算单位"],["v04-0105",225,"合计｜1,516③｜2,102｜｜749④"],["v04-0105",227,"共计种地｜35垧｜162亩｜132垧①｜16垧"],["v04-0105",229,"此数应为4,568.7"],["v04-0105",230,"牛驴总计｜1,876｜2,033｜924"],["v07-0245",518,"中22.2、地33.3、富中14.5"],["v07-0246",520,"增加·菜地｜294｜781｜44｜1119"],["v07-0246",521,"1200000｜658000｜495000｜94000｜130000｜2577000"],["v07-0246",523,"共计｜37｜4,600,000｜46｜15,590,000"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=49';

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
      if (id === 'v04-0105' && number === 227) {
        await page.click('#pnext');
        await onScan(page, 'v04/0228.webp', '670.5｜1,538.3｜407.4｜866', false);
      }
      if (id === 'v04-0106' && number === 240) {
        await page.click('#pnext');
        await onScan(page, 'v04/0241.webp', '60,001—80,000｜20%', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
