const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0154",364,"为躲避公粮出卖牲畜"],["v04-0154",365,"去年打粮大石四十五石"],["v04-0154",366,"雷有则打粮八石报三石"],["v04-0154",367,"调查统计另有表"],["v04-0154",368,"由属府三科科长谈锋代作了征粮征草意义的报告"],["v04-0154",369,"乌阳区｜二千二百石｜三十万斤"],["v04-0154",370,"金盆区组长范怀银"],["v05-0118",225,"建设处依照编整委员会规定"],["v05-0119",225,"关中分区专署关于精编的呈文"],["v05-0119",227,"秘书室　庶务｜王金海"],["v05-0120",228,"高兆勋另行分配工作"],["v05-0121",228,"县级原有人员四十名"],["v05-0121",229,"安太、赤峰、临镇等三区"],["v05-0121",230,"固临县县长赵建国"],["v05-0122",230,"优待难民实施办法"],["v05-0122",231,"下列各地区设立移民站"],["v05-0122",232,"第六条移民站应帮助移民解决以下困难"],["v05-0123",233,"到字第183号"],["v05-0126",235,"学习干部，须于二月十五日以前处理完毕"],["v05-0126",236,"颁布边区检查行旅办法"],["v05-0127",236,"现行犯"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=67';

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
      if (id === 'v04-0154' && number === 369) {
        await page.click('#pnext');
        await onScan(page, 'v04/0370.webp', "金盆区组长范怀银", false);
      }
      if (id === 'v05-0126' && number === 235) {
        await page.click('#pnext');
        await onScan(page, 'v05/0236.webp', "颁布边区检查行旅办法", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
