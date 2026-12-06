const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v11-0036",90,"火硝三十万斤"],["v11-0036",91,"由工业局派员前来"],["v11-0037",91,"胜字第15号"],["v11-0037",92,"领款人须填写收据备查"],["v11-0037",93,"千分之十五计算征收之"],["v11-0037",94,"准许出入境与禁止出入境两种"],["v11-0037",95,"取得过境保证票"],["v02-0019",47,"报告书准予备查"],["v02-0020",48,"骑兵团草数"],["v02-0020",49,"仰查收准案"],["v02-0021",50,"而发展经济为荷"],["v02-0021",51,"公布营业税收条例"],["v02-0022",51,"陕甘宁边区营业税收条例"],["v02-0022",52,"第二条之（甲）项"],["v02-0022",53,"惩奖规则另定之"],["v02-0023",53,"者可折钱交纳"],["v02-0024",54,"谨呈"],["v02-0025",54,"发展定盐分区经济"],["v02-0025",55,"定盐分区经济环境"],["v02-0026",55,"丁高玉亭等的处置"],["v12-0173",291,"财政厅粮食局增设仓库管理科"],["v12-0173",292,"抚委会黄龙办事处"],["v12-0174",292,"组织小型运输合作"],["v08-0148",500,"国民教育随着有更大的发展"],["v08-0148",501,"区域——陇东的"],["v08-0148",502,"各教育行政机关"],["v08-0148",503,"每月麦2斗"],["v08-0147",495,"陕甘宁边区土地租佃条例"],["v08-0149",514,"实行生产自给"],["v08-0149",515,"28,027,785,000"],["v08-0149",516,"粮食生产奖金就有八千万元"],["v08-0149",517,"陕甘宁边区三十二年度财政收支总决算"],["v08-0147",499,"原承租人有依原契约继续承租权"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=44';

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
      if (id === 'v08-0147' && number === 499) {
        assert(!(await page.locator('#rdinner').innerText()).includes('国民教育随着有更大的发展'));
        await page.click('#pnext');
        await onScan(page, 'v08/0500.webp', '国民教育随着有更大的发展', false);
        assert(page.url().includes('sgn:v08-0148'));
      }
      if (id === 'v08-0149' && number === 515) {
        await page.click('#pnext');
        await onScan(page, 'v08/0516.webp', '粮食生产奖金就有八千万元', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
