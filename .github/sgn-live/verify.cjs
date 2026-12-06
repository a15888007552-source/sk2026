const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v02-0105",218,"四百二十匹｜六百五十打"],["v02-0105",219,"十二月份｜18名｜22名｜2200页｜390口"],["v02-0105",220,"九月份｜6名｜28名｜｜520张｜28件｜42条｜48斤"],["v02-0302",545,"合计｜200,000元"],["v02-0303",548,"志丹｜1000亩｜25000亩｜20000亩"],["v02-0303",549,"总计｜共30000亩｜共460500亩｜共210300亩"],["v02-0302",544,"不亏公不转嫁于人民的原则"],["v02-0303",546,"一九四〇年十二月十一日"],["v02-0303",547,"棉田免收农业税或救国公粮"],["v02-0301",543,"继以雹雾〔霜〕等灾"],["v02-0302",543,"〔持字第377号〕"],["v02-0303",550,"由建设厅酌量贷给之"],["v02-0304",550,"五度星期，想公务纷繁"],["v05-0117",207,"留生产会｜学习｜分配各厅处｜转民厅干部科"],["v05-0117",212,"印刷｜6,440.00｜5,053.00｜减｜1,387.00"],["v05-0117",213,"第二季｜临时｜2,740.00｜1,627.02｜减｜1,112.98"],["v05-0117",214,"临时补助费｜6,600.00｜6,600.71｜增｜0.71"],["v05-0117",215,"新增干部用具｜4,977.00｜｜印刷及临时｜27,916.84"],["v05-0117",216,"总计｜201,462.60｜｜｜201,462.60"],["v06-0256",382,"第二十九条　凡查获偷税货物送报税务机关者"],["v06-0256",383,"黑羊毛｜5%｜10斤"],["v06-0256",384,"棉花｜1%｜100斤"],["v06-0256",385,"牲畜类｜马匹｜5%｜1匹"],["v06-0256",386,"大盐｜骆驼一驮｜280元/驮"],["v06-0256",387,"纸烟｜30%｜2条"],["v06-0256",388,"颜色｜10%｜一斤桶5桶"],["v14-0015",44,"快信加回执｜20公分｜475｜20公分｜500"],["v14-0068",135,"灾情表一份（略——编者）"],["v14-0069",135,"具造清册，报告边府备查"],["v14-0069",136,"① 意见原缺"],["v14-0070",136,"〔洁字第9号〕"],["v14-0071",137,"重点征购方法，迅速征购"],["v14-0071",138,"保证随到随收，价款随收随付"],["v14-0072",139,"② 来函原缺"],["v14-0073",140,"这次便报了一千一百亩"],["v14-0073",141,"县长 崔士杰"],["v14-0074",141,"银行发放部分贷款"],["v14-0074",142,"采用“以工代赈”有计划的收容集训"],["v14-0122",225,"陕北缉私委员会统一掌握"],["v14-0124",227,"筹筑陇海路富白支线事"],["v14-0124",228,"领导煤矿生产，并处理有关问题"],["v14-0125",228,"捉获匪众十二人"],["v14-0126",232,"均未经正当手续批准"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=55';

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
      if (id === 'v02-0303' && number === 546) {
        await page.click('#pnext');
        await onScan(page, 'v02/0547.webp', "棉田免收农业税或救国公粮", false);
      }
      if (id === 'v05-0117' && number === 213) {
        await page.click('#pnext');
        await onScan(page, 'v05/0214.webp', "临时补助费｜6,600.00｜6,600.71｜增｜0.71", false);
      }
      if (id === 'v06-0256' && number === 383) {
        await page.click('#pnext');
        await onScan(page, 'v06/0384.webp', "棉花｜1%｜100斤", false);
      }
      if (id === 'v14-0074' && number === 141) {
        await page.click('#pnext');
        await onScan(page, 'v14/0142.webp', "采用“以工代赈”有计划的收容集训", false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
