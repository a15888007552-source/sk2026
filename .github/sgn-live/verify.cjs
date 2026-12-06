const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v06-0036",101,"重划行政区域提高行政效率"],["v06-0036",102,"具体进行划分的步骤"],["v06-0036",103,"以上两案合并讨论"],["v06-0036",127,"请求政府授权贸易局"],["v06-0036",128,"以资提倡"],["v06-0312",470,"错误认识，一切不顾全局"],["v13-0087",204,"须增加人员马匹"],["v13-0087",205,"驮骡4"],["v13-0034",123,"公务马2"],["v13-0035",124,"通字第13号"],["v13-0036",124,"黄龙专署呈文"],["v13-0056",151,"杨芝芳，时任陕甘宁边区保育院院长"],["v13-0056",153,"补充必需的运输牲口"],["v13-0057",153,"延大学生不断扩大"],["v13-0058",154,"谨此请示"],["v13-0059",154,"生字第28号"],["v13-0211",458,"未详待考"],["v12-0055",121,"关于治安问题的几点规定"],["v12-0055",122,"司令员贺龙"],["v12-0056",122,"关于卫戍防空等工作"],["v12-0058",130,"恢复陇东中学开办费及流通生产基金预算表"],["v12-0138",233,"共做三种尺寸的军鞋"],["v12-0138",234,"四十六万双｜三十六万双｜三十六万双｜一百一十八万双"],["v12-0138",235,"附一九四八年十一月至一九四九年七月"],["v12-0160",267,"一斗六升一合"],["v12-0160",268,"本年各地夏借粮"],["v12-0160",269,"现有地区先布置二万四千石"],["v14-0231",434,"所收谷种分一百四十多品种"],["v14-0231",435,"三原分区增加铜川"],["v14-0231",436,"代收购谷种及运出实际数量统计表"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=45';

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
      if (id === 'v06-0036' && number === 102) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①此总数包括华池县划入的区、乡人口数。']);
        assert((await page.locator('#rdinner').innerText()).includes('④经费：按新编制造预算'));
      }
      if (id === 'v13-0211' && number === 458) {
        assert.deepEqual(await page.locator('#rdinner p.fn').allTextContents(), ['①白占玉','②未详待考。']);
      }
      if (id === 'v14-0231' && number === 436) {
        const body = await page.locator('#rdinner').innerText();
        assert(body.includes('1,834,053.71'));
        assert(body.includes('1,894,053.71'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
