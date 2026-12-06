const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v02-0323",593,"安定｜上半年｜全县｜63607"],["v02-0323",594,"合计｜｜73区｜21｜1980｜162,001.5亩"],["v02-0323",595,"志丹｜六月二八日｜一、七，二区｜3｜羊405｜29094亩"],["v02-0324",596,"延长县｜12912｜12485｜25397"],["v03-0044",110,"神府｜10,000｜总计｜35,080"],["v03-0044",111,"盐池｜15,000｜20,000｜35,000"],["v03-0044",112,"羊五十只、牛二百头、驴三百头"],["v03-0044",113,"神府｜5,000｜200｜200"],["v03-0044",114,"甘泉｜2,000｜新正｜4,000"],["v05-0064",98,"通讯站｜｜｜3｜3｜6｜11｜2｜"],["v05-0064",99,"农业厅｜｜｜1｜1｜8｜4｜8｜"],["v05-0064",100,"县区一级群众团体｜｜3｜1｜8｜5｜0｜｜"],["v06-0211",331,"秦炎、黄大明、张复、蒋宁、卫引棣"],["v06-0211",334,"派往分行工作者｜25｜｜25"],["v06-0222",344,"护士｜11｜｜11｜内有挂号一人"],["v06-0222",345,"总计｜30｜16｜46｜"],["v08-0067",261,"食盐类｜大盐｜｜30%｜1驮"],["v08-0067",262,"洋线腿带｜｜10%｜1打"],["v08-0067",263,"白秋羊毛｜｜20%｜10斤"],["v08-0067",264,"奢侈品类｜牙膏｜｜20%"],["v08-0067",265,"5万元｜10万元｜4%"],["v08-0067",266,"100万零1元｜110万元｜24%"],["v08-0067",267,"250万零1元｜260万元｜27.5"],["v08-0067",268,"搭配数量不得超过20%"],["v08-0067",269,"真正成为边区经济斗争的前哨了"],["v08-0067",270,"减除原税额作为纳税价格"],["v08-0067",296,"单位·位｜单位·含量｜单价"],["v08-0067",297,"目的地｜住在何地｜备考"],["v10-0006",20,"清涧县居民王生成"],["v10-0007",20,"子洲县居民马万高"],["v10-0038",118,"月利不得超过一毛"],["v10-0038",119,"每年每斗借粮息不得超过三升"],["v10-0038",125,"贯彻一九四四年文教大会提出的医药卫生方针"],["v10-0038",126,"大会讨论：大会以九十四票"],["v10-0039",154,"大会以九十三票大多数照审查意见通过"],["v10-0072",199,"子长｜69,541｜663,586｜10｜46｜280"],["v10-0097",224,"边洋二万"],["v10-0142",315,"收六石二斗到七石五斗的｜五户"],["v10-0142",316,"三个半劳动力的｜二户"],["v12-0008",32,"按各邮局人员编制表实行整编"],["v12-0008",33,"绥德邮政分局｜1｜2｜1｜1｜23｜28"],["v12-0008",34,"总计｜｜22｜7｜5｜10｜173｜217"],["v12-0009",34,"时间为编者考证所加"],["v12-0060",132,"继续耐心深入群众间解决"],["v12-0061",132,"关于关中分区应随时向本府报告工作"],["v12-0071",142,"希即分别执行。"],["v12-0072",142,"正副处长各一，外勤侦察三"],["v12-0074",149,"专署财经科分设问题"],["v12-0074",150,"文书兼收发一）。为应需要"],["v12-0075",150,"襄办兼通讯员一人"],["v12-0076",151,"法庭增设书记员一人"],["v12-0148",247,"增设脱产干部"],["v12-0149",247,"本着民厅关于增加乡级干部"],["v12-0151",249,"时间系编者根据有关材料推断，仅供参考"],["v12-0164",278,"凡业务性的干部"],["v12-0165",278,"一九四八年九月二十三"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=51';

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
      if (id === 'v02-0323' && number === 595) {
        await page.click('#pnext');
        await onScan(page, 'v02/0596.webp', '延长县｜12912｜12485｜25397', false);
        assert.match(page.url(), /v02-0324/);
      }
      if (id === 'v08-0067' && number === 265) {
        await page.click('#pnext');
        await onScan(page, 'v08/0266.webp', '100万零1元｜110万元｜24%', false);
      }
      if (id === 'v12-0008' && number === 33) {
        await page.click('#pnext');
        await onScan(page, 'v12/0034.webp', '总计｜｜22｜7｜5｜10｜173｜217', false);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
