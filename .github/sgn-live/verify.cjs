const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v02-0148",279,"开荒原计五万亩"],["v02-0152",284,"最近时有阎司令长官部新兵"],["v02-0153",284,"指阎锡山"],["v02-0153",285,"是现农村多给群众佣工"],["v02-0218",420,"以济眉急"],["v08-0124",444,"工农通讯学习组"],["v09-0032",75,"893.35石"],["v09-0032",76,"抗属典型调查表"],["v09-0032",77,"十五天完成"],["v09-0173",428,"毒品及副产品"],["v14-0018",50,"通字第45号"],["v14-0018",51,"每组设监视人员三人"],["v14-0018",52,"按县警卫队员"],["v14-0019",52,"章夷伯"],["v14-0019",53,"审讯员七人"],["v14-0028",67,"按照大荔、渭南、三原"],["v14-0028",68,"管卷收发"],["v14-0028",69,"本表编制仅用于长安县"],["v14-0028",70,"法警十五人"],["v14-0028",71,"警卫队40人"],["v14-0028",72,"警卫战士40人"],["v14-0028",73,"丙等区八人"],["v14-0028",74,"陕甘交通要冲"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=29';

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
      if (id === 'v02-0148') {
        const body = page.locator('#rdinner');
        const workItems = ['开荒原计五万亩', '修水利。', '植树种棉。', '合作社扩大股金'];
        for (const item of workItems) {
          assert.equal(await body.locator('p').filter({hasText: item}).count(), 1, item);
          assert.equal(await body.locator('p.fn').filter({hasText: item}).count(), 0, item);
        }
      }
      if (id === 'v02-0218') {
        assert.equal(await page.locator('#rdinner p.fn').filter({hasText: '七月五日第二次军政联席会'}).count(), 0);
      }
      if (id === 'v14-0019' && number === 52) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(),
          ['①王子宜。', '②章夷伯。', '③白如冰。', '④刘墉如。']);
        await page.click('#pnext');
        await onScan(page, 'v14/0053.webp', '审讯员七人', false);
      }
      if (id === 'v14-0028' && number === 68) {
        await page.click('#pnext');
        await onScan(page, 'v14/0069.webp', '本表编制仅用于长安县', false);
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('管卷收发') && copied.includes('本表编制仅用于长安县'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
