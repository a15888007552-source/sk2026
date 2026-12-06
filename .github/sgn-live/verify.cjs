const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0126",297,"征收比额米麦占百分之七十，杂粮占百分之三十"],["v04-0126",298,"麦子一斗四升折合小米一斗"],["v04-0126",299,"其征粮起征额得提高至二百一十斤"],["v04-0126",300,"本条例所称之斗以三十斤为准"],["v04-0126",301,"5｜150斤｜5"],["v04-0126",302,"28｜840斤｜28"],["v04-0127",303,"粮食局设局长一人，副局长一人。"],["v04-0127",304,"关于公文之撰拟、复核、缮印、校对、收发、保管事项。"],["v04-0127",305,"关于粮草帐簿票据、各种表报之稽核、登记与编造事项"],["v04-0127",306,"得随时提请财政厅转呈边区政府修改之"],["v04-0128",306,"仓库之裁撤或设立，须经粮食局核准"],["v04-0128",307,"因转运之消耗率，亦不得超过百分之二"],["v04-0128",308,"请其向发票机关更换粮证"],["v04-0128",309,"运输沿途短少粮食，仓库概不负责"],["v04-0129",309,"本年度征收公草二千六百万斤"],["v04-0129",310,"马兰草一斤折合谷草一斤"],["v04-0130",310,"凡边区所有粮食，不问属于原料或制造品"],["v04-0130",311,"直接负责督导检查各级查禁粮食出境委员会之查禁工作"],["v04-0130",312,"绝对不得擅自动用"],["v04-0131",312,"悉依本办法之规定办理"],["v04-0131",313,"详报财政厅与粮食局"],["v04-0131",314,"但用于营业上之牲口，一概不得支用公草"],["v04-0131",315,"并按旬送交上级机关"],["v04-0131",316,"征收公草收据存根"],["v04-0132",316,"乙等仓库——设于各县人口集中之地区"],["v04-0132",317,"关于各种粮票之核算、登记及报销事项"],["v04-0133",317,"调剂边区粮食，防止年荒"],["v04-0133",318,"平粜处应以事务之繁简"],["v04-0134",318,"粮食马干支付预计算规则"],["v04-0134",319,"分区直属县之各机关"],["v04-0134",320,"有向各机关调查人员之权"],["v04-0135",320,"仓库工作人员奖惩规则"],["v06-0283",419,"实碍难照准，希即转告为荷"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=64';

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
      if (id === 'v04-0126' && number === 301) {
        await page.click('#pnext');
        await onScan(page, 'v04/0302.webp', "28｜840斤｜28", false);
      }
      if (id === 'v04-0131' && number === 315) {
        await page.click('#pnext');
        await onScan(page, 'v04/0316.webp', "征收公草收据存根", false);
      }
      if (id === 'v04-0134' && number === 319) {
        await page.click('#pnext');
        await onScan(page, 'v04/0320.webp', "有向各机关调查人员之权", false);
      }
    }

    console.log('Verified the source receipt and the next-page counterfoil in the same document.');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
