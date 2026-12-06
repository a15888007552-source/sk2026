const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0135",321,"保管得法存粮消耗不满千分之一"],["v04-0135",322,"收发粮食不用粮食局规定之标准斗秤"],["v04-0136",323,"爰将边区盐税税率提高至五十元"],["v04-0137",323,"国民政府抗战建国纲领改善民生之原"],["v04-0137",324,"此时间系考证的"],["v04-0137",325,"不超过租四佃六之原则"],["v04-0137",326,"租粒不得超过租粮一石二斗"],["v04-0137",327,"不得短交或拖欠"],["v04-0137",328,"过去制订关于租佃之单行法令"],["v04-0138",328,"月息一分五厘至二分为准"],["v04-0138",329,"不得有加利作本行息之行为"],["v04-0139",329,"五十二个单位送陈展品八百余件"],["v04-0139",330,"一九四一｜98｜3,956,338｜3,875"],["v04-0139",331,"1941｜39,199｜｜"],["v04-0139",332,"边区棉纺织业只公营及生产社已有四十一个单位"],["v04-0139",333,"梭子竹扣条剪亦佳"],["v04-0139",334,"鲁艺之小提琴"],["v04-0139",335,"由每刀九斤重减至六斤"],["v04-0140",335,"一九四一年十二月一日"],["v04-0140",336,"依公平价格按章自由交换"],["v04-0141",336,"持字第564号"],["v04-0141",337,"对于新民主主义政权的建设和提高"],["v04-0141",338,"望严格执行，不得有误"],["v04-0142",338,"持字第566号"],["v04-0143",339,"本府委员会就职以后"],["v04-0143",340,"以做到精悍、灵活为原则"],["v04-0143",341,"马上建立正规的工作制度"],["v04-0144",341,"抗字第1090号"],["v04-0144",342,"将该原决议案全文呈送前来"],["v04-0145",342,"现津贴一元五角"],["v04-0146",343,"抗字第1099号"],["v06-0284",419,"此项抚恤金及埋葬费应即发给，以慰生者"],["v06-0284",420,"为祷"],["v06-0285",420,"兹特褒以“乡干模范”四字"],["v06-0286",421,"以励同侪"],["v06-0287",421,"底字第45号"],["v06-0287",422,"谆谆嘱托乡上干部爱护革命"],["v14-0233",446,"在长期被胡马黑暗统治的人民心中燃起强烈的希望"],["v14-0233",447,"必须切实改进工作作风与领导方法"],["v14-0233",448,"不会利用现代交通工具推动工作"],["v14-0233",449,"列宁领导下的会议"],["v14-0233",450,"使马列主义科学更加深入地渗入我们生活"],["v14-0233",451,"发动全体干部，联系实际"],["v14-0234",451,"先后借出粮食一百三十万石"],["v14-0234",452,"现在，新区各地的征粮工作有的在试办"],["v14-0234",453,"抱着十分兴奋的心情自愿地征献一些粮"],["v14-0234",454,"家破人亡"],["v14-0234",455,"产量特丰地区不超过百分之二十"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=65';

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
      if (id === 'v04-0139' && number === 330) {
        await page.click('#pnext');
        await onScan(page, 'v04/0331.webp', "1941｜39,199｜｜", false);
      }
      if (id === 'v14-0233' && number === 450) {
        await page.click('#pnext');
        await onScan(page, 'v14/0451.webp', "发动全体干部，联系实际", false);
      }
      if (id === 'v14-0234' && number === 454) {
        await page.click('#pnext');
        await onScan(page, 'v14/0455.webp', "产量特丰地区不超过百分之二十", false);
      }
      if (id === 'v06-0287' && number === 421) {
        await page.click('#pnext');
        await onScan(page, 'v06/0422.webp', "谆谆嘱托乡上干部爱护革命", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
