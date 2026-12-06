const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0082",169,"跟运盐牲口时间全不在内"],["v04-0082",173,"每双平均贴二元计"],["v04-0082",174,"每劳动力四十五元均不计算在内"],["v04-0072",151,"仍可采用背箱投票的办法"],["v04-0072",152,"由县府审查明白再行指示处理"],["v04-0072",153,"加油的作争取模范的民主区域"],["v04-0073",153,"抗字第1034号"],["v04-0074",154,"准备阶段工作报告一纸"],["v04-0074",155,"郑玉文留守团部"],["v04-0075",157,"连前数为一千四百五十驮"],["v04-0075",158,"即此二万驮亦可完成"],["v04-0076",158,"前已呈报在案"],["v04-0076",159,"脚费共需四十八万元"],["v04-0077",160,"准予豁免土布征税"],["v04-0078",160,"可抵买洋纱棉花之输出"],["v04-0074",156,"丁雪松｜委员｜20｜四川｜"],["v14-0200",390,"通字第181号"],["v14-0200",391,"布置情形从速具报为要"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=77';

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
      if (id === 'v04-0072' && number === 151) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0152.webp', "由县府审查明白再行指示处理", false);
      }
      if (id === 'v04-0073' && number === 153) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0154.webp', "准备阶段工作报告一纸", false);
      }
      if (id === 'v04-0074' && number === 155) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0156.webp', "丁雪松｜委员｜20｜四川｜", false);
      }
      if (id === 'v14-0200' && number === 390) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v14/0391.webp', "布置情形从速具报为要", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
