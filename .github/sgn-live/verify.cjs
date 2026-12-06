const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0116",261,"对此业已根绝之毒物，断不容其重见于边区"],["v04-0117",262,"持字第549号"],["v04-0118",262,"持字第550号"],["v04-0118",263,"保证边区内部完全行使边币"],["v04-0118",264,"查年来各级政府，每每借口生产自给擅自"],["v04-0118",265,"务须详加讨论，切实执行"],["v04-0119",265,"此时间系考证的"],["v04-0119",266,"办理税款报解、现金出纳、帐簿登记、表册编造等事宜"],["v04-0119",267,"得由税务总局汇提意见"],["v04-0120",267,"抗字第1084号"],["v04-0120",268,"交公盐九万四千二百六十七斤"],["v14-0235",455,"用实际行动来庆祝人民政协的开幕"],["v14-0235",456,"和打倒国民党反动派的统治，以建立独立、自由、和平"],["v14-0235",457,"目前西北军事上已发生了新的情况，颇值得注意"],["v14-0235",459,"但在若干工厂中资方不注意适当改善工人生活"],["v14-0235",460,"未适当地结合宽大与镇压"],["v14-0235",461,"对少数民族中之知识分子、阿訇、喇嘛"],["v14-0235",462,"解放青海柴达木的人民解放军某部"],["v04-0121",268,"二千零九十个"],["v04-0121",269,"共计全县二千二百七十驮"],["v04-0121",270,"税卡的盘查"],["v04-0121",271,"九万四千二百六十七斤"],["v04-0121",272,"秤已稍较公平"],["v04-0121",273,"十月十九日"],["v06-0282",417,"不应随便抽调司法干部"],["v06-0282",418,"史裁判员四月余未能视事"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=62';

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
      if (id === 'v04-0121' && number === 268) {
        await page.click('#pnext');
        await onScan(page, 'v04/0269.webp', "共计全县二千二百七十驮", false);
      }
      if (id === 'v14-0235' && number === 460) {
        await page.click('#pnext');
        await onScan(page, 'v14/0461.webp', "对少数民族中之知识分子、阿訇、喇嘛", false);
      }
      if (id === 'v06-0282' && number === 417) {
        await page.click('#pnext');
        await onScan(page, 'v06/0418.webp', "史裁判员四月余未能视事", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
