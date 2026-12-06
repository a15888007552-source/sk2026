const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0093",187,"复米佳县选及该区公粮意见"],["v04-0093",188,"准备派冯正凡同志"],["v04-0094",188,"移县府到武家坡住"],["v04-0094",189,"未分配增加亩数"],["v04-0095",189,"抗字第1057号"],["v04-0095",190,"所需法币宜由脚户自行设法解决"],["v04-0096",190,"决定公私盐运销的计划"],["v04-0096",191,"一千五百驮义务盐"],["v04-0096",192,"驴一千七百六十七头"],["v04-0096",193,"总计解决盐本路费洋九万六千七百八十五元"],["v04-0096",194,"一千零四十四头是新动员的运输力量"],["v04-0096",195,"小驴带驹的"],["v04-0096",196,"运销食盐的任务应分配到行政村或运盐小队为止"],["v04-0096",197,"每头驴平均可驮一百五十斤"],["v04-0096",198,"尽可能动员于这次交到一半"],["v04-0097",199,"抗字第1059号"],["v04-0097",200,"膏丹丸散"],["v04-0098",201,"后字1116号"],["v04-0099",202,"战字第90号"],["v04-0100",202,"持字第528号"],["v04-0100",203,"交接情形汇报备查"],["v04-0101",203,"边区参议会决定十一月五日开会"],["v04-0101",204,"心中有数"],["v04-0101",205,"参议员的旅费应发足"],["v04-0102",205,"抗字第1067号"],["v04-0102",206,"确实查有有意破坏的真凭实据"],["v04-0103",206,"区长冯常春九月十日呈称"],["v04-0103",207,"祥瑞恒、晋胜西、永聚源"],["v04-0104",208,"抗字第1072号"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=75';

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
      if (id === 'v04-0096' && number === 196) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0197.webp', "每头驴平均可驮一百五十斤", false);
      }
      if (id === 'v04-0097' && number === 199) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0200.webp', "膏丹丸散", false);
      }
      if (id === 'v04-0100' && number === 202) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0203.webp', "交接情形汇报备查", false);
      }
      if (id === 'v04-0102' && number === 206) {
        await page.locator('#pnext').evaluate(button => button.click());
        await onScan(page, 'v04/0206.webp', "区长冯常春九月十日呈称", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
