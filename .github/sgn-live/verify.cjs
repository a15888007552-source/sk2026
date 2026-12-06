const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v08-0043",175,"庆阳大多为川塬地"],["v08-0043",176,"并参考其牛具，劳动力等"],["v08-0043",177,"张兴庄｜416｜680｜｜815"],["v08-0043",178,"少了一三一垧致影响负担"],["v08-0043",179,"用那张大的弓只丈十亩"],["v08-0043",180,"须〔需〕要解决干部问题和技术问题"],["v08-0043",181,"在习惯不用亩的地区"],["v08-0043",182,"钟丕林｜中农｜35｜5｜1.83｜1.38｜0.45"],["v08-0043",183,"争荒山占25件，占总数43.1%"],["v08-0043",184,"在“谁开属于谁的”原则下"],["v05-0117",208,"小米｜40,143.000斤｜51,626.25斤｜172.857石"],["v05-0117",210,"八月份｜1,030.425｜2,884.43｜超｜1,854.005"],["v05-0117",211,"买猪54口从五月到十月底止｜8,228.00｜13,446.50｜5,218.50"],["v05-0117",217,"民政厅经费超过｜｜3,321.95"],["v05-0117",218,"2516.5｜679.15｜1837.4｜1999.95｜2377.4｜3698.2元"],["v05-0117",219,"计划任务｜10000元｜实在完成｜45968元"],["v05-0117",220,"固定资本｜流动资本｜损失估计｜可收盈余"],["v05-0117",221,"合计｜102,626.85｜102,010.82"],["v05-0117",222,"水缸｜笼｜水甬｜铁刀｜称"],["v05-0117",223,"原定任务｜22000｜实得｜139776.85"],["v05-0117",224,"不敷25551.42元外借"],["v06-0257",392,"你拖欠公粮及公盐代金"],["v06-0257",393,"粮、交公盐代金看做你自己应尽的责任"],["v06-0258",393,"以本年夏季延榆公路多被冲坏"],["v06-0259",394,"政府设总务处，统一供给"],["v06-0260",395,"富县谢县长"],["v06-0261",395,"成立绥西办事处及有关事项"],["v06-0261",396,"安定属南沟岔、涧峪岔二区"],["v06-0262",396,"平剧院及边区所属中等以上学校"],["v06-0263",397,"为保证三十二年度全边区军政人员食粮"],["v06-0263",398,"甘泉县｜660,000｜合计｜16,800,000"],["v06-0263",399,"甘泉｜3,800｜1,000｜714｜3,086"],["v14-0239",468,"主分子一致拥护，成为建设新中国的蓝图"],["v14-0239",469,"新老干部必须很好团结"],["v14-0239",470,"1949年10月11日《群众日报》"],["v14-0240",471,"新解放区各县召开区乡农民代表会议"],["v14-0240",472,"真正代表发言只有一天"],["v14-0240",473,"长安县农会简章草案第四条"],["v14-0240",474,"九区农代会五十六个代表中只有十四个中农"],["v14-0240",475,"1949年11月5日《群众日报》社论"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=57';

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
      if (id === 'v08-0043' && number === 177) {
        await page.click('#pnext');
        await onScan(page, 'v08/0178.webp', "少了一三一垧致影响负担", false);
      }
      if (id === 'v06-0257' && number === 392) {
        await page.click('#pnext');
        await onScan(page, 'v06/0393.webp', "粮、交公盐代金看做你自己应尽的责任", false);
      }
      if (id === 'v06-0263' && number === 398) {
        await page.click('#pnext');
        await onScan(page, 'v06/0399.webp', "甘泉｜3,800｜1,000｜714｜3,086", false);
      }
      if (id === 'v05-0117' && number === 223) {
        await page.click('#pnext');
        await onScan(page, 'v05/0224.webp', "不敷25551.42元外借", false);
      }
    }

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
