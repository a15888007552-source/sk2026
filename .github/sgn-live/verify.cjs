const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v08-0043",186,"中农｜7｜42.37｜7.2｜6.6｜17｜15.5｜3"],["v08-0043",187,"贫农｜0.841｜0.0579｜0.7831｜6.8"],["v08-0043",188,"去年由四乡摊来公粮不明"],["v08-0043",189,"白凤其｜中农｜2｜4｜0.5"],["v08-0043",185,"超过部分搁置荒芜"],["v08-0043",190,"评议员“圆成”为三斗二升"],["v08-0043",191,"而没有考查等级彻不彻"],["v08-0043",192,"下地只有三六〇亩——8.8%"],["v12-0012",54,"须先具保售货，经查明属实者方得销保"],["v12-0012",55,"棉织品类｜棉花｜2%｜五十斤"],["v12-0012",56,"陕区三边、陇东、关中征30%入境"],["v12-0012",57,"棉麻织品类｜各种土布｜5%｜一匹"],["v12-0012",58,"牲畜类｜羊｜10%｜一只｜母羊禁出境"],["v12-0012",59,"烟酒类｜制酒｜30%｜五斤｜只限晋绥、陕区禁止"],["v06-0256",378,"坚字第82号"],["v06-0256",379,"凡边产应税货物运销边区境内外者"],["v06-0256",380,"应报请当地税务机关查验，另贴验证封口"],["v06-0256",381,"查验粘贴验证或印花，并割取转运证后"],["v06-0256",389,"应在售货地点按营业额之多寡"],["v06-0256",390,"35001—40000｜10%｜75001—80000｜18%"],["v06-0256",391,"80001—90000｜14｜220001—230000｜28"],["v06-0256",392,"430001—440000｜49"],["v14-0125",229,"每日出煤四百余吨"],["v14-0125",230,"直接和企业厅发生联系"],["v14-0125",231,"每月六十四斤小米"],["v14-0135",262,"应发动群众努力保护"],["v14-0238",467,"1949年10月3日《群众日报》"],["v14-0239",467,"《中国人民政治协商会议共同纲领》"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=56';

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
      if (id === 'v08-0043' && number === 186) {
        await page.click('#pnext');
        await onScan(page, 'v08/0187.webp', "贫农｜0.841｜0.0579｜0.7831｜6.8", false);
      }
      if (id === 'v12-0012' && number === 55) {
        await page.click('#pnext');
        await onScan(page, 'v12/0056.webp', "陕区三边、陇东、关中征30%入境", false);
      }
      if (id === 'v06-0256' && number === 389) {
        await page.click('#pnext');
        await onScan(page, 'v06/0390.webp', "35001—40000｜10%｜75001—80000｜18%", false);
      }
      if (id === 'v14-0125' && number === 229) {
        await page.click('#pnext');
        await onScan(page, 'v14/0230.webp', "直接和企业厅发生联系", false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
