const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v11-0046",120,"直系亲属为限"],["v11-0067",153,"英勇牺牲的精神"],["v11-0140",252,"一九四七年下半年营业税布置数目表"],["v11-0156",335,"在延川禹居区"],["v11-0157",335,"向粮多区募集救灾粮"],["v02-0051",89,"一月十四日呈称"],["v02-0309",560,"二十六年八月告抗战将士书"],["v08-0003",59,"以上二项的总合数"],["v08-0115",422,"为颁布三十三年度征收救国公粮公草"],["v08-0067",291,"统一登记工作办法草案"],["v08-0067",293,"有效期间与税票同"],["v08-0103",405,"战字第821号"],["v08-0103",406,"为民请命、制止暴行"],["v08-0103",407,"依此令指示即时处置"],["v08-0104",407,"战字第822号"],["v05-0069",112,"办理移交"],["v05-0069",114,"移交印信，已收到"],["v05-0069",125,"口头在喊建立"],["v05-0069",126,"三十年十月十一日归档"],["v05-0069",127,"三十年十月十一日收到"],["v05-0069",130,"十五岁以上，四十五岁以下"],["v02-0271",504,"属县定价每斗十元"],["v02-0323",594,"温台、元城二个区"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=46';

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
      if (id === 'v08-0103' && number === 406) {
        await page.click('#pnext');
        await onScan(page, 'v08/0407.webp', '依此令指示即时处置', false);
      }
      if (id === 'v02-0309') {
        const body = await page.locator('#rdinner').innerText();
        assert(body.includes('二十六年八月告抗战将士书'));
        assert(body.includes('十二月二十日'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
