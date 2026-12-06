const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');

const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [
  ['v03-0089', '各级动委会推举主任一人', 'v03/0260.webp', '分掌本会事务'],
  ['v04-0054', '巡视股股长一', 'v04/0114.webp', '平信快信包裹寄递办法'],
  ['v05-0069', '民字第四十一号', 'v05/0120.webp', '三十一年一月二十一日归档'],
  ['v05-0069', '精兵简政议决案', 'v05/0122.webp', '三十年十二月一日'],
  ['v05-0117', '生产存物表', 'v05/0222.webp', '合计164.9石'],
  ['v05-0119', '关中专员公署干部配备表', 'v05/0226.webp', '田润芝'],
  ['v06-0320', '工作技术', 'v06/0542.webp', '1942年11月13日'],
  ['v14-0138', '并截留存根备查', 'v14/0272.webp', '存根'],
  ['v03-0089', '本规程如有未尽事宜', 'v03/0261.webp', '公用粮草的转运'],
  ['v06-0211', '汇兑管理委员会', 'v06/0328.webp', '四十五人'],
  ['v14-0203', '干部108', 'v14/0399.webp', '事务人员36人'],
  ['v14-0231', '2,165,183.81', 'v14/0438.webp', '2,161,500.00'],
  ['v11-0046', '每年最高之帮柴标准', 'v11/0119.webp', '1200斤'],
  ['v14-0147', '分区卫生院各科总设床位', 'v14/0289.webp', '30张'],
  ['v09-0049', '本年一月十二日', 'v09/0114.webp', '司法座谈会'],
  ['v05-0152', '一九四二年二月二十日', 'v05/0272.webp', '各分区专员各县市长'],
  ['v08-0078', '总计450', 'v08/0336.webp', '模范行政工作人员'],
  ['v08-0078', '总计400', 'v08/0337.webp', '文化卫生80'],
];

async function waitForRelease() {
  for (let retries = 0; retries < 30; retries += 1) {
    const response = await fetch(base + '?release=sgn-20261206scans-' + retries);
    if (response.ok && (await response.text()).includes('data/library.js?v=25')) return;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  throw new Error('GitHub Pages has not published the updated reader');
}

async function verifySiteFiles() {
  const context = { window: {} };
  vm.runInNewContext(await readFile('data/library.js', 'utf8'), context);
  const book = context.window.LIBRARY.books.find(entry => entry.id === 'sgn');
  const assets = ['data/library.js?v=25', book.catalog];
  for (let volume = 1; volume <= 14; volume += 1) {
    assets.push('data/books/sgn/text/v' + String(volume).padStart(2, '0') + '.js?v='
                + book.textRevisions[volume]);
  }
  const hash = input => createHash('sha256').update(input).digest('hex');
  await Promise.all(assets.map(async asset => {
    const response = await fetch(base + asset);
    assert(response.ok, asset + ' returned ' + response.status);
    assert.equal(hash(Buffer.from(await response.arrayBuffer())),
                 hash(await readFile(asset.split('?')[0])), asset);
  }));
  console.log('Library, table of contents and all 14 text files match the published Git commit.');
}

async function main() {
  await waitForRelease();
  await verifySiteFiles();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [id, term, scan, mustContain] of checks) {
      const query = new URLSearchParams({ q: term });
      await page.goto(base + '?release=sgn-20261206finalcheck#/doc/sgn:' + id + '?' + query,
                      { waitUntil: 'domcontentloaded' });
      try {
        await page.waitForFunction(({ scan, mustContain }) => {
          const img = document.querySelector('#scanimg');
          const body = document.querySelector('#rdinner');
          return img?.currentSrc && new URL(img.currentSrc).pathname.endsWith(scan) &&
            img.complete && img.naturalWidth &&
            body?.innerText.includes(mustContain) && body.querySelector('mark');
        }, { scan, mustContain }, { timeout: 20000 });
      } catch (error) {
        console.error(id, term, scan, await page.evaluate(() => ({
          source: document.querySelector('#scanimg')?.currentSrc,
          body: document.querySelector('#rdinner')?.innerText.slice(0, 300),
          marks: [...document.querySelectorAll('#rdinner mark')].map(mark => mark.textContent),
        })));
        throw error;
      }
      console.log(id, scan, 'scan, highlighted text and page match');
      if (id === 'v05-0069' && scan === 'v05/0120.webp') {
        await page.click('#pnext');
        await page.waitForFunction(() => document.querySelector('#scanimg')?.src.endsWith('/0121.webp') &&
          document.querySelector('#rdinner')?.innerText.includes('名章（或签名章）'));
        await page.click('#copytext');
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert(copied.includes('民字第四十一号') && copied.includes('三十年十二月一日'));
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
