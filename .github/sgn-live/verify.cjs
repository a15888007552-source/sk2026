const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0107",244,"由找价人依找价数目照章缴费"],["v04-0107",245,"猪娃不满五只，确系自用者"],["v04-0108",246,"税率不满百分之五者，按现行市价百分之八十五折算之"],["v04-0108",247,"限于每月一号以前由估委会公布施行"],["v04-0109",247,"调和碱等钱三角"],["v04-0109",248,"重工业工人每月发给二十五元至七十五元之货币工资"],["v04-0109",249,"工人子女在七岁以上而不送学校读书者，厂方不予任何补助"],["v04-0110",250,"实行合理的税收制度，筹措抗日经费"],["v04-0110",251,"南汉宸"],["v04-0111",251,"应检查凡小驴病驴"],["v04-0111",252,"抗属救济问题，应由当地设法解决"],["v04-0112",252,"集中借买粮、收公债"],["v06-0276",413,"李鼎铭"],["v06-0277",413,"三十年十二月十一日命令规定棉田在三年内免交农业税"],["v06-0278",414,"三年内棉田免缴公粮之规定执行"],["v06-0279",414,"估计今年边区能收净花一百四十万斤"],["v06-0279",415,"东三县自当一视同仁，不可单独征收"],["v06-0280",416,"大会期限暂定为十日，高干会议结束后召开"],["v06-0276",412,"当地保安部队及驻军配合进行，设法肃清"],["v06-0281",417,"一九四二年十一月十六日"],["v14-0243",483,"一九四九年十二月八日"],["v14-0244",484,"西北五省全部解放"],["v14-0244",485,"展开大规模的经济建设和文化建设"],["v14-0244",486,"是因为部队自扶眉战役后"],["v14-0244",487,"各民族间存在着复杂关系"],["v14-0244",488,"全国闻名的模范抗日民主根据地"],["v14-0244",489,"1949年12月12日《群众日报》社论"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=60';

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
      if (id === 'v04-0107' && number === 244) {
        await page.click('#pnext');
        await onScan(page, 'v04/0245.webp', "猪娃不满五只，确系自用者", false);
      }
      if (id === 'v04-0109' && number === 247) {
        await page.click('#pnext');
        await onScan(page, 'v04/0248.webp', "重工业工人每月发给二十五元至七十五元之货币工资", false);
      }
      if (id === 'v06-0279' && number === 414) {
        await page.click('#pnext');
        await onScan(page, 'v06/0415.webp', "东三县自当一视同仁，不可单独征收", false);
      }
      if (id === 'v14-0244' && number === 488) {
        await page.click('#pnext');
        await onScan(page, 'v14/0489.webp', "1949年12月12日《群众日报》社论", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
