const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v01-0010",41,"第一条　本附则根据边区政府所颁布之征收救国公粮条例"],["v01-0010",42,"第四条　收获量和应缴公粮数量的登记"],["v01-0010",45,"麦子四升折合谷子一斗"],["v01-0010",47,"依法与〔予〕以处罚"],["v01-0011",47,"第四条　边区粮食局得于各分区及各县设立仓库管理处"],["v01-0011",48,"并将支粮证妥慎〔善〕保存"],["v03-0044",109,"一九四一年三月五日"],["v03-0044",110,"神府｜10,000｜总计｜35,080"],["v03-0044",111,"总计｜256,000｜144,000｜400,000"],["v03-0044",115,"陕甘宁边区政府主席　林祖涵"],["v06-0264",399,"边币对法币的比价提高了三分之一左右"],["v06-0264",400,"一面抢购物产出口的毒计遭到失败"],["v06-0265",401,"呈件均悉。查被告张景杨犯诈欺取财及伪造文书印章二罪"],["v06-0266",401,"新宁县五区二乡班北人"],["v06-0266",402,"但核其所犯罪刑〔行〕，均未至死刑程度"],["v06-0266",403,"其所少缴公粮加一倍征收"],["v05-0116",202,"黄亚光、刘约〔耀〕三"],["v05-0117",202,"本年十二月间即奉命取消"],["v05-0117",203,"本处对生产科只负检查督促执行的责任"],["v05-0117",204,"如张廷贞、高盛章等"],["v05-0117",205,"本处二十七个人连办公仅住三间房子、土窑两个"],["v05-0117",206,"供给股股长一人，股员二人——运输队"],["v14-0241",475,"筹借粮食一百三十万市石"],["v14-0241",476,"贫农一般不借"],["v14-0241",477,"二百五十余头，破坏大车八十余辆"],["v14-0241",478,"三句好话不如一马棒"],["v14-0241",479,"碾场六十个工，揭地八百亩"],["v14-0241",480,"1949年11月10日《边区政报》第一卷第六期"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=58';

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
      if (id === 'v06-0264' && number === 399) {
        await page.click('#pnext');
        await onScan(page, 'v06/0400.webp', "一面抢购物产出口的毒计遭到失败", false);
      }
      if (id === 'v06-0266' && number === 401) {
        await page.click('#pnext');
        await onScan(page, 'v06/0402.webp', "但核其所犯罪刑〔行〕，均未至死刑程度", false);
      }
      if (id === 'v05-0117' && number === 202) {
        await page.click('#pnext');
        await onScan(page, 'v05/0203.webp', "本处对生产科只负检查督促执行的责任", false);
      }
      if (id === 'v03-0044' && number === 109) {
        await page.click('#pnext');
        await onScan(page, 'v03/0110.webp', "神府｜10,000｜总计｜35,080", false);
      }
    }

    await page.goto(base + '?sgn-proof=boundary#/doc/sgn:v06-0264?' + new URLSearchParams({q: '一面抢购物产出口的毒计遭到失败'}), {waitUntil: 'domcontentloaded'});
    await onScan(page, 'v06/0400.webp', '一面抢购物产出口的毒计遭到失败');
    assert.equal((await page.locator('#rdinner').innerText()).includes('查被告张景杨'), false);
    await page.goto(base + '?sgn-proof=boundary#/doc/sgn:v06-0265?' + new URLSearchParams({q: '查被告张景杨犯诈欺取财及伪造文书印章二罪'}), {waitUntil: 'domcontentloaded'});
    await onScan(page, 'v06/0401.webp', '查被告张景杨犯诈欺取财及伪造文书印章二罪');
    console.log('Finance directive ends at scan 400 and court reply opens independently on scan 401.');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
