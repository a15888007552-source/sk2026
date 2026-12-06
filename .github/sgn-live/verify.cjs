const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const vm = require('node:vm');
const { chromium } = require('playwright');
const base = 'https://a15888007552-source.github.io/sk2026/';
const checks = [["v04-0106",231,"一九四一年九月二十九日"],["v04-0106",232,"从价收百分之二查验手续费"],["v04-0106",233,"本条例税率表所列起征点八倍以下者"],["v04-0106",234,"不得擅自处理"],["v04-0106",238,"营业税应由纳税人按期向税务机关直接缴纳"],["v04-0106",239,"从价征收手续费百分之五"],["v04-0106",243,"解释之权属于边区政府"],["v06-0267",404,"未经正式手续，各县绝对不得擅自支粮"],["v06-0268",404,"水灾殉难干部之郭学智、李俊英、朱瑾等三人"],["v06-0269",405,"拟请主席各批准抚恤费三千元"],["v06-0270",405,"本文与11月1日命令发文号相同，原件如此"],["v06-0270",406,"纵在执行有不适当处，应采取从旁协助解决问题的态度"],["v06-0271",407,"十二月颁布《破坏金融惩罚条例》"],["v06-0271",408,"一概不得加以搜查没收或处罚"],["v06-0272",408,"划延安等十县市为延属分区"],["v06-0272",409,"谢承恩、杨正谊为镇原县政府委员"],["v06-0273",409,"各分区、县附加公粮总额，不得超过一万二千石"],["v06-0274",410,"共计全年各分区、各县需粮一万三千三百二十八石"],["v06-0275",411,"总计九百三十四根"],["v14-0242",481,"一九四九年十一月二十日"],["v14-0242",482,"老一套的和一般化的把那些尚未经过思想改造"],["v14-0242",483,"1949年11月20日《群众日报》社论"],["v14-0245",489,"1950年1月19日至27日在西安举行"],["v14-0245",490,"委员参考，故不再详述"],["v14-0245",491,"四四、六一二、五四〇个"],["v14-0245",492,"救灾粮食二万一千四百市石"],["v14-0245",493,"人民电厂超过百分之二四三"],["v14-0245",494,"公立专科以上学校九处"],["v14-0245",495,"协商机关等"],["v14-0245",496,"三人的饭五人匀着吃"],["v14-0245",497,"折实存款，恢复税收"],["v14-0245",498,"扩大地方武装至二万四千余人"],["v14-0245",499,"棉花减产四十余万市担"],["v14-0245",500,"《西北军政委员会第一次会议汇刊》"],["v04-0106",235,"小盐每斗｜三点五元｜三点五元"],["v04-0106",236,"非边区产品在边区销售之税率表"],["v04-0106",237,"棉制品类｜棉花｜1%｜一百元"]];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const releaseVersion = 'data/library.js?v=59';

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
      if (id === 'v04-0106' && number === 235) {
        await page.click('#pnext');
        await onScan(page, 'v04/0236.webp', "非边区产品在边区销售之税率表", false);
      }
      if (id === 'v04-0106' && number === 236) {
        await page.click('#pnext');
        await onScan(page, 'v04/0237.webp', "棉制品类｜棉花｜1%｜一百元", false);
      }
      if (id === 'v14-0245' && number === 489) {
        await page.click('#pnext');
        await onScan(page, 'v14/0490.webp', "委员参考，故不再详述", false);
      }
    }


    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
