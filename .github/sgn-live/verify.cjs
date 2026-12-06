const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v01-0010",44,"粮食只指谷子麦子包谷糜子荞麦"],["v02-0074",165,"一九四〇年三月十七日"],["v02-0180",326,"爱国华侨领袖"],["v02-0191",343,"总计株数应为31841株"],["v02-0276",508,"抗日根据地政策条例汇集"],["v08-0148",509,"识字组组数"],["v08-0148",511,"今年春节只延安市就有"],["v12-0168",283,"尽量恢复原有学校数量"],["v12-0168",284,"各种课程统须联系实际"],["v12-0168",285,"准备春节期间的娱乐宣传"],["v12-0169",285,"附表随令发下"],["v12-0172",290,"可耕荒地每亩缴纳细粮三勺"],["v12-0172",291,"荒地及牧畜地免费登记"],["v12-0175",293,"九百五十七万元"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=41';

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
      if (id === 'v02-0180') {
        assert.equal(await page.locator('#rdinner p.fn').count(), 1);
        assert((await page.locator('#rdinner p.fn').innerText()).includes('爱国华侨领袖'));
      }
      if (id === 'v02-0191') {
        assert((await page.locator('#rdinner').innerText()).includes('29141株①'));
        assert((await page.locator('#rdinner p.fn').innerText()).includes('总计株数应为31841株'));
      }
      if (id === 'v08-0148' && number === 509) {
        const contents = await page.locator('#rdinner').innerText();
        assert(contents.includes('字迹欠清处'));
        assert(contents.includes('二十五处民教馆'));
        assert(contents.includes('20,919'));
      }

    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
