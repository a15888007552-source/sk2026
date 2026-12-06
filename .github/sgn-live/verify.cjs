const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v05-0008",38,"各级人员编制名额缺"],["v05-0186",314,"附录四原件缺"],["v05-0186",322,"高等法院收结案件统计"],["v05-0186",323,"霍维德兼处长"],["v05-0186",326,"各专署建设处长及四科长"],["v05-0186",327,"县教费管委会组织规程"],["v05-0186",328,"推广植棉实施办法"],["v05-0186",329,"光华盐店转运栈收发及保管公盐暂行条例"],["v05-0187",330,"逮捕人犯应有充分证据"],["v05-0187",331,"第二十一条"],["v05-0188",332,"充实三三制及开好各级议会"],["v07-0109",170,"附件未找见"],["v07-0221",380,"此处数目字不清"],["v08-0148",509,"二十五处民教馆"],["v08-0148",513,"代耕细粮五石"],["v10-0140",298,"副厅长惠中权"],["v10-0141",299,"百分之五十以上的地区"],["v10-0142",314,"此表数字不符"],["v14-0109",202,"慈善机关发放赈款"],["v14-0109",203,"借贷质押及欠款契据"],["v14-0109",204,"发生险故凭以取偿"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=40';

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
      if (id === 'v05-0186' && number === 314) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①附录四原件缺。', '②附录五原件缺。']);
      }
      if (id === 'v05-0186' && number === 329) {
        await page.click('#pnext');
        await onScan(page, 'v05/0330.webp', '第九条', false);
        assert(page.url().includes('sgn:v05-0187'));
      }
      if (id === 'v05-0187' && number === 331) {
        await page.click('#pnext');
        await onScan(page, 'v05/0332.webp', '持字第33号', false);
        assert(page.url().includes('sgn:v05-0188'));
      }
      if (id === 'v10-0140') {
        await page.click('#pnext');
        await onScan(page, 'v10/0299.webp', '百分之五十以上的地区', false);
        assert(page.url().includes('sgn:v10-0141'));
      }
      if (id === 'v10-0141') {
        assert((await page.locator('#rdinner p.fn').innerText()).includes('第三届政府委员会第二次会议'));
      }
      if (id === 'v10-0142' && number === 314) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①此表数字不符，系原件如此。']);
        assert((await page.locator('#rdinner').innerText()).includes('四五年调查时·上升·中'));
      }

    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
