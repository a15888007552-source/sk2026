const assert = require('node:assert/strict');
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
  ['v14-0138', '工商厅备案', 'v14/0272.webp', '存根'],
  ['v03-0089', '本规程如有未尽事宜', 'v03/0261.webp', '公用粮草的转运'],
  ['v06-0211', '汇兑管理委员会', 'v06/0328.webp', '四十五人'],
  ['v14-0203', '干部108', 'v14/0399.webp', '事务人员36人'],
  ['v14-0231', '2,165,183.81', 'v14/0438.webp', '2,161,500.00'],
];

async function waitForRelease() {
  for (let retries = 0; retries < 30; retries += 1) {
    const response = await fetch(base + '?release=sgn-20261206scans-' + retries);
    if (response.ok && /data\/library\.js\?v=(?:24|25)"/.test(await response.text())) return;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  throw new Error('GitHub Pages has not published the updated reader');
}

async function main() {
  await waitForRelease();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [id, term, scan, mustContain] of checks) {
      const query = new URLSearchParams({ q: term });
      await page.goto(base + '?release=sgn-20261206tables#/doc/sgn:' + id + '?' + query,
                      { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(({ scan, mustContain }) => {
        const img = document.querySelector('#scanimg');
        const body = document.querySelector('#rdinner');
        return img?.currentSrc.endsWith(scan) && img.complete && img.naturalWidth &&
          body?.innerText.includes(mustContain) && body.querySelector('mark');
      }, { scan, mustContain }, { timeout: 35000 });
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
