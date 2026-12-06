const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v13-0216",465,"18,000元"],["v13-0072",172,"2130444"],["v04-0019",50,"往彻查钱款"],["v04-0057",126,"副主席高自立"],["v04-0058",126,"既定的收入预算"],["v07-0160",258,"方得出入口"],["v04-0072",147,"批评保长"],["v14-0116",216,"教育全体干部引起注意警惕"],["v14-0117",216,"宝鸡分区接管"],["v06-0053",149,"一九四二年三月三十一日"],["v06-0015",52,"未制定前"],["v06-0015",78,"以需要推举议员若干人"],["v08-0022",90,"一九四四年二月二十四日"],["v08-0104",407,"一九四四年十月三十一日"],["v08-0075",327,"一九四四年七月十三日"],["v08-0076",328,"一九四四年七月十四日"],["v10-0020",58,"一九四六年四月二十三日"],["v10-0044",170,"一九四六年五月二十三日"],["v10-0085",214,"一九四六年六月二十二日"],["v10-0088",217,"一九四六年七月五日"],["v14-0209",405,"一九四九年十二月二十八日"],["v11-0010",28,"一九四一年二月颁布"],["v11-0038",104,"一九四六年十二月三十一日"],["v11-0010",25,"一九四六年十一月十二日"],["v11-0052",126,"一九四七年二月十三日"],["v11-0139",250,"一九四七年十二月五日"],["v11-0141",253,"一九四七年十二月八日"],["v13-0062",157,"原载1949年3月18日"],["v13-0063",157,"一九四九年三月十八日"],["v13-0232",497,"原载1949年3月3日"],["v13-0236",520,"原载1949年5月3日"],["v13-0004",31,"一九四八年十一月二十日"],["v13-0078",190,"一九四九年三月二十六日"],["v07-0185",295,"一九四三年六月二十八日"],["v07-0188",297,"一九四三年六月二十九日"],["v07-0175",284,"一九四三年六月十二日"],["v03-0038",92,"一九四一年二月二十四日"],["v03-0076",160,"一九四一年四月二十三日"],["v03-0009",39,"一九四一年一月十一日"],["v04-0178",424,"一九四一年十二月二十二日"],["v04-0116",261,"一九四一年十月二十三日"],["v04-0159",381,"一九四一年十二月十五日"],["v04-0175",415,"一九四一年十二月二十日"],["v04-0043",83,"一九四一年七月三十日"],["v04-0049",100,"一九四一年八月二日"],["v12-0029",93,"一九四八年三月二十六日"],["v12-0031",95,"一九四八年三月二十七日"],["v09-0125",272,"1945年9月20日"],["v09-0067",139,"一九四五年五月二十一日"],["v09-0086",162,"一九四五年六月二十六日"],["v09-0120",261,"一九四五年八月二十四日"],["v09-0149",321,"一九四五年十二月十六日"],["v09-0170",411,"一九四五年七月二十五日"],["v09-0051",117,"一九四五年四月三十日"],["v09-0026",41,"一九四五年三月五日"],["v05-0004",26,"一九四一年十一月边区二届参议会通过"],["v05-0117",209,"边府总务处管理供给伙食结束统计表"],["v05-0093",164,"一九四二年二月一日"],["v02-0057",96,"一九三九年十二月十五日"],["v02-0111",226,"一九四〇年三月二十七日"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=34';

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
      if (id === 'v06-0015') {
        assert((await page.locator('#rdinner').innerText()).includes('一九四一年十一月边区第二届参议会修正'));
      }
      if (id === 'v05-0117') {
        assert((await page.locator('#rdinner').innerText()).includes('一九四一年十二月份制'));
      }
      if (id === 'v13-0004') {
        assert.equal(await page.locator('#rdinner p.fn').count(), 0);
        assert((await page.locator('#rdinner').innerText()).includes('邠县县政府'));
      }
      if (id === 'v13-0072') {
        assert((await page.locator('#rdinner').innerText()).includes('辛店｜13000｜58570｜97780'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
