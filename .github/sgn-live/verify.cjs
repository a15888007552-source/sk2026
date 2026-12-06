const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0190",450,"崔田夫同志讲话"],["v04-0190",451,"此数应为36.01"],["v04-0190",452,"霍家坡全村出八十三石"],["v04-0190",453,"六乡申占斌等五人"],["v04-0192",454,"持字第505号"],["v04-0193",455,"抗字第1162号"],["v04-0194",456,"每两银子折合现行货币四元"],["v04-0195",457,"卖牛肉场所"],["v04-0197",459,"管理委员会委员定为九人至十一人"],["v04-0197",460,"有权控送司法机关"],["v04-0197",461,"侵蚀霸占教育资产"],["v04-0198",461,"抗字第1168号"],["v04-0191",453,"孙克崾崄"],["v04-0191",454,"路局均在内"],["v04-0196",458,"丁泉砭芦维其"],["v04-0198",462,"一月底全数入仓"],["v04-0199",462,"扩大副产征收范围"],["v04-0199",463,"周家崄区原分为三百石"],["v04-0199",464,"绥德增派县委三人"],["v04-0199",465,"新粮开始入仓"],["v04-0199",466,"租息问题和春耕的布置"],["v06-0289",430,"计查明死者家属"],["v06-0289",431,"延安县发放水灾赈款计划"],["v06-0289",432,"拟定七万元赈款"],["v06-0289",433,"共同组织纺织供销栈"],["v06-0289",434,"十二万元赈款的分配"],["v06-0289",435,"在放赈中开群众会"],["v06-0290",435,"战字第625号"],["v06-0290",436,"公营工厂"],["v06-0290",437,"应究查之"],["v06-0291",437,"剿匪训令内云"],["v06-0291",438,"慰劳剿匪军队"],["v06-0292",438,"战字第626号"],["v06-0293",439,"米脂龙镇税所原呈略去"],["v06-0294",439,"战字第628号"],["v14-0224",423,"努字第207号"],["v14-0225",424,"前字第123号"],["v14-0226",425,"前字第124号"],["v14-0227",426,"渭南分区公安分驻所"],["v14-0227",427,"此批。"],["v14-0228",427,"张凤岐"],["v14-0228",428,"三原分区公安分驻所"],["v14-0229",429,"刘文蔚"],["v14-0229",430,"大荔分区公安分驻所"],["v14-0230",431,"警察人数四百八十六"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=73';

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
      if (id === 'v04-0191' && number === 453) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0454.webp', "路局均在内", false);
      }
      if (id === 'v04-0191' && number === 454) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0454.webp', "持字第505号", false);
      }
      if (id === 'v04-0198' && number === 462) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0462.webp', "扩大副产征收范围", false);
      }
      if (id === 'v06-0289' && number === 434) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v06/0435.webp', "在放赈中开群众会", false);
      }
      if (id === 'v06-0289' && number === 435) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v06/0435.webp', "战字第625号", false);
      }
      if (id === 'v14-0226' && number === 425) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v14/0426.webp', "渭南分区公安分驻所", false);
      }
      if (id === 'v14-0227' && number === 426) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v14/0427.webp', "此批。", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
