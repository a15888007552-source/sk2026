const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0105",209,"以前计划十二月底完成任务"],["v04-0105",210,"悦乐区没召开村民会"],["v04-0105",211,"调借了鞍架二十七付"],["v04-0105",212,"此数应为“0”"],["v04-0105",213,"驴一晚一元五角"],["v04-0105",214,"今后数目分配"],["v04-0105",215,"每人保证种麦二亩"],["v04-0105",216,"73,217.5"],["v04-0105",217,"各乡村发行公债均是经过群众大会"],["v04-0105",218,"三千零一十五点三一七石"],["v04-0105",219,"40,162石"],["v04-0105",220,"全县共七区"],["v04-0105",221,"张守清"],["v04-0105",222,"救济灾民家庭经济状况表"],["v04-0105",223,"建立拘票捕人制度"],["v04-0105",229,"4,566.36"],["v05-0127",237,"无正当理由而拒绝检查者"],["v05-0128",238,"由各主管机关自行决定"],["v05-0129",239,"所属警保人员"],["v05-0129",240,"应鸣笛通知取得援助"],["v05-0129",241,"一户内有多数非常家属杂居者"],["v05-0129",242,"须将每日工作情形及意见详实报告长"],["v05-0129",243,"贻误职务者分别处罚之"],["v05-0130",243,"认为须暂缓办理"],["v05-0131",243,"惟迄未经边府或贵署明令确定"],["v05-0131",244,"俾得区划显明"],["v05-0132",244,"批字第73号"],["v05-0133",245,"七千八百六十八石六斗七升五合"],["v05-0133",246,"旧的帐项清查与仓库结束"],["v05-0133",247,"该人到光华盐栈要收据"],["v05-0133",248,"要饲养准备明年耕地"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=74';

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
      if (id === 'v04-0105' && number === 211) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0212.webp', "此数应为“0”", false);
      }
      if (id === 'v04-0105' && number === 213) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0214.webp', "今后数目分配", false);
      }
      if (id === 'v05-0129' && number === 241) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v05/0242.webp', "须将每日工作情形及意见详实报告长", false);
      }
      if (id === 'v05-0129' && number === 243) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v05/0243.webp', "认为须暂缓办理", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
