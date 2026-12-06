const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0178",424,"用农家记帐式的方法"],["v04-0178",425,"为要！"],["v04-0179",425,"坚字第75号"],["v04-0180",426,"抗字第1152号"],["v04-0181",426,"职等由延归来"],["v04-0181",427,"减低为一百二十斤"],["v04-0181",428,"募捐时，可计算其纯收益"],["v04-0181",429,"派赴干部姓名"],["v04-0182",430,"后字第1152号"],["v04-0183",430,"各区均先实验了一个乡"],["v04-0183",431,"一五一十的都实报出来"],["v04-0183",432,"辛镇×村"],["v04-0184",433,"战字第106号"],["v04-0184",434,"布告已收进第五辑"],["v04-0185",435,"抗字第1153号"],["v04-0186",436,"本年征收二十万石公粮"],["v14-0231",432,"共计运出为一千零八十一吨"],["v14-0231",433,"长安谷种于九日起开始集中"],["v14-0231",434,"特别重视了谷种的分类"],["v14-0231",435,"小结"],["v14-0231",436,"误将周至70526斤错计为70256斤"],["v14-0231",437,"少付1635.27市斤"],["v14-0231",438,"238,259.00"],["v14-0231",439,"49,043.19"],["v14-0232",440,"关于新区工作的检讨和当前任务"],["v14-0232",441,"零散土匪和潜伏敌特更加孤立"],["v14-0232",442,"尚需一个时期"],["v14-0232",443,"征粮要坚决按条例办事"],["v14-0232",444,"深入到农村中去做艰苦的群众工作"],["v14-0232",445,"各地再根据当地情况制订自己的工作计划"],["v14-0232",446,"逮捕人犯须县府或专署批准"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=71';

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
      if (id === 'v04-0180' && number === 426) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0426.webp', "职等由延归来", false);
      }
      if (id === 'v04-0181' && number === 428) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0429.webp', "派赴干部姓名", false);
      }
      if (id === 'v14-0231' && number === 439) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v14/0440.webp', "关于新区工作的检讨和当前任务", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
