const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v08-0143",486,"一九四四年十二月十七日"],["v10-0139",296,"一九四六年十一月十三、十四日"],["v10-0119",261,"一九四六年七月二十一日"],["v10-0055",182,"一九四六年六月十一日"],["v14-0170",334,"一九四九年十一月二十六日"],["v14-0185",353,"原载1949年12月9日"],["v11-0096",195,"来函原件缺"],["v11-0097",195,"一九四七年七月四日"],["v07-0125",203,"一九四三年三月九日"],["v07-0165",268,"一九四三年五月三十一日"],["v07-0127",205,"一九四三年四月十一日"],["v07-0154",251,"一九四三年五月十一日"],["v07-0201",325,"一九四三年九月十一日"],["v07-0203",329,"一九四三年九月十一日"],["v03-0127",338,"一九四一年六月二十四日"],["v05-0157",279,"一九四二年二月二十一日"],["v12-0030",94,"一九四八年三月二十七日"],["v02-0317",571,"一九四〇年十二月三十一日"],["v02-0225",433,"一九四〇年八月三十一日"],["v07-0009",31,"全年总需津贴数"],["v07-0111",176,"附件未找见"],["v07-0112",176,"战字第721号"],["v14-0104",182,"一月底完成七十万双"],["v13-0145",320,"今后工作是有很大的好处的"],["v07-0193",312,"审查各村户之调查材料"],["v04-0082",171,"全县189,000元"],["v04-0082",172,"驴145,190"],["v04-0082",173,"96,785石"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=33';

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
      if (id === 'v07-0111') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①附件未找见——编者。']);
        assert((await page.locator('#rdinner').innerText()).includes('均是附件。①'));
      }
      if (id === 'v07-0112') {
        assert.equal(await page.locator('#rdinner p.fn').count(), 0);
        await page.click('#pnext');
        await onScan(page, 'v07/0177.webp', '应', false);
      }
      if (id === 'v11-0096') {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①来函原件缺。']);
      }
      if (id === 'v04-0082' && number === 171) {
        assert((await page.locator('#rdinner').innerText()).includes('1,527,000元'));
        await page.click('#pnext');
        await onScan(page, 'v04/0172.webp', '1,352,175', false);
        await page.click('#pnext');
        await onScan(page, 'v04/0173.webp', '9,678,500元', false);
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('全边区人民各项动员负担统计表') && copied.includes('40,000双'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
