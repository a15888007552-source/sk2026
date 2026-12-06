const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0122",273,"一九四一年十一月六日"],["v04-0122",274,"我们要实行“三三制”"],["v04-0122",275,"只有在人民监督下，政府才能把工作做好"],["v04-0123",275,"各位参议员、全边区人民的优秀代表"],["v04-0123",276,"反法西斯蒂统一战线"],["v04-0123",277,"二百六十六个区，一千五百四十九个乡"],["v04-0123",278,"我们工作简单记录"],["v04-0123",279,"原计划扩大部队三千五百名，结果竟动员了五千多人"],["v04-0123",280,"规定替大人耕四垧、小孩两垧"],["v04-0123",281,"现在边区的残废军人共有五千余人"],["v04-0123",282,"从边区到乡级的行政干部，现有×千余人"],["v04-0123",283,"而执行死刑的仅有百分之零点六"],["v04-0123",284,"四万三千六百二十五个学生"],["v04-0123",285,"近把青干、女大、陕公合并为延安大学"],["v04-0123",286,"全边区的公路里程已达一千八百五十一公里"],["v04-0123",287,"公债共发行六百万"],["v04-0123",288,"我们的金融以银行作枢纽，并发行了地方钞票"],["v04-0123",289,"户口则由一百七十三户增至二百二十八户"],["v04-0123",290,"今年拨粮三千余石，赈款三十五万元"],["v04-0123",291,"经济建设规模还小"],["v04-0123",292,"扩大棉田十五万亩，而且要增加细粮生产二十万石"],["v04-0123",293,"准备明年运盐三十万驮出境"],["v04-0123",294,"广泛推行新文字，不断改进师资"],["v04-0123",295,"我的报告就此完结。"],["v04-0124",295,"税收制度还不够健全"],["v04-0125",296,"查本年各县要运之公盐六万驮"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=63';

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
      if (id === 'v04-0122' && number === 274) {
        await page.click('#pnext');
        await onScan(page, 'v04/0275.webp', "只有在人民监督下，政府才能把工作做好", false);
      }
      if (id === 'v04-0123' && number === 281) {
        await page.click('#pnext');
        await onScan(page, 'v04/0282.webp', "从边区到乡级的行政干部，现有×千余人", false);
      }
      if (id === 'v04-0123' && number === 294) {
        await page.click('#pnext');
        await onScan(page, 'v04/0295.webp', "我的报告就此完结。", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
