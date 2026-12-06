const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0147",344,"并且〈将〉县选动员工作也作了布置"],["v04-0147",345,"男选民一万零六百四十八名"],["v04-0147",346,"过去有个别的识字人，还是阴阳巫神"],["v04-0147",347,"公盐群众认交，但是运私盐群众要求公家不要管"],["v04-0147",348,"现在引起纠纷，不易解决"],["v04-0147",349,"要求三边自行动员牲口驮运"],["v04-0147",350,"关于加强司法保护人权案二件"],["v04-0147",351,"党派关系统计（附表）（缺——编者）"],["v04-0147",352,"于是相继发言者有数人之多"],["v04-0147",353,"九月份工作报告缺"],["v04-0148",353,"每逾开征期五日即按照应纳税款数额加征十分之一"],["v04-0149",354,"请在临镇设一小规模酒精厂"],["v04-0150",355,"抗字第1110号"],["v04-0151",356,"抗字第1112号"],["v04-0152",356,"待二号开了区长联席会后"],["v04-0152",357,"再作比较详细点的报告"],["v04-0152",358,"临镇区先开干部会后调查统计"],["v04-0152",359,"互相了解。此次则依据劳动力、土地质量为参考"],["v04-0152",360,"收获量及应交公粮数目字原文计算上有误"],["v04-0152",361,"庆元区五乡有逃到友区的一家等事"],["v04-0153",361,"抗字第1113号"],["v04-0153",362,"只有在相互竞赛之下，才有更好的成绩出来"],["v04-0154",362,"二万六千石公粮、三百四十五万斤公草"],["v04-0154",363,"第三阶段是集中和入仓"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=66';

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
      if (id === 'v04-0147' && number === 352) {
        await page.click('#pnext');
        await onScan(page, 'v04/0353.webp', "九月份工作报告缺", false);
      }
      if (id === 'v04-0152' && number === 356) {
        await page.click('#pnext');
        await onScan(page, 'v04/0357.webp', "再作比较详细点的报告", false);
      }
      if (id === 'v04-0152' && number === 359) {
        await page.click('#pnext');
        await onScan(page, 'v04/0360.webp', "收获量及应交公粮数目字原文计算上有误", false);
      }
      if (id === 'v04-0153' && number === 361) {
        await page.click('#pnext');
        await onScan(page, 'v04/0362.webp', "只有在相互竞赛之下，才有更好的成绩出来", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
