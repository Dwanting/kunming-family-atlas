const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../我们走过的昆明 · 彩铅绘本原型.html')).href;
const key = 'kunming-family-atlas-v1';
const fixture = {visits:[], walks:[], prepId:'market', customPreps:[
  {id:'market', location:'楼下菜市场', title:'楼下菜市场', stations:[], destination:{name:'楼下菜市场'}}
]};
let browser;
before(async () => {browser = await chromium.launch({headless:true,channel:'chrome'});});
after(async () => {await browser?.close();});
async function setup(t, data=fixture) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  const page = await context.newPage();
  const errors=[];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(1800);
  await page.goto(url);
  await page.evaluate(({key,data})=>localStorage.setItem(key,JSON.stringify(data)),{key,data});
  await page.reload();
  t.after(async()=>{await context.close();assert.deepEqual(errors,[]);});
  return page;
}
const click = (page,action) => page.locator(`[data-action="${action}"]`).first().click();
const saved = page => page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);

test('自定义地点可独立打卡且不会保存到讲武堂',async t=>{
  const page=await setup(t);
  await click(page,'checkin');
  assert.equal(await page.locator('select[name=place] option:checked').textContent(),'楼下菜市场');
  await page.locator('[name=quote]').fill('这把菜为什么这么长？');
  await page.locator('[type=submit]').click();
  const data=await saved(page);
  assert.equal(data.visits.length,1);
  assert.notEqual(data.visits[0].place,'academy');
  assert.equal(data.visits[0].walkId,null);
  assert.equal(await page.locator('h1').textContent(),'楼下菜市场');
});

test('自定义备课直接提供提示并能开始完整散步',async t=>{
  const page=await setup(t);
  await click(page,'prep');
  assert.equal(await page.locator('[data-action=start]').count(),1);
  assert.match(await page.locator('.focus-card').textContent(),/菜|秤/);
  await click(page,'start');
  assert.equal(await page.locator('h1').textContent(),'楼下菜市场');
  await click(page,'checkin');
  await page.locator('[name=quote]').fill('数字变了！');
  await page.locator('[type=submit]').click();
  await click(page,'end');
  assert.equal(await page.locator('[data-segment-choice]').count(),0);
  await click(page,'save-walk');
  assert.match(await page.locator('h1').textContent(),/楼下菜市场/);
  assert.equal(await page.locator('.map-scene').count(),0);
  const data=await saved(page);
  assert.equal(data.visits[0].walkId,data.walks[0].id);
  assert.deepEqual(data.walks[0].segments,[]);
});

test('切换备课及刷新不改变进行中散步的地点和提示',async t=>{
  const page=await setup(t);
  await click(page,'start');
  await click(page,'home');
  await click(page,'prep');
  await click(page,'prep-picker');
  await page.locator('[data-action=select-prep][data-value=railway]').click();
  await page.reload();
  await click(page,'active');
  assert.equal(await page.locator('h1').textContent(),'楼下菜市场');
  assert.match(await page.locator('.focus-card').textContent(),/菜|秤/);
  await click(page,'checkin');
  assert.equal(await page.locator('select option:checked').textContent(),'楼下菜市场');
});

test('结束计时不自动认定已走翠湖示例路段，手动选路可保存',async t=>{
  const page=await setup(t,{visits:[],walks:[]});
  await click(page,'start');
  await click(page,'end');
  assert.equal(await page.locator('[data-segment-choice]:checked').count(),0);
  await page.locator('[data-segment-choice="0"]').check();
  await click(page,'save-walk');
  assert.deepEqual((await saved(page)).walks[0].segments,[0]);
});

test('真实记录能发起重访，旧原话保留，新到访另存',async t=>{
  const page=await setup(t,{...fixture,visits:[{id:'old',place:'prep:market',timestamp:1794000000000,quote:'上次秤上的数字会跳',note:'',photo:'',walkId:null}]});
  await click(page,'archive');
  await click(page,'place');
  await click(page,'revisit');
  assert.match(await page.locator('.return-card').textContent(),/上次秤上的数字会跳/);
  await click(page,'start');
  await click(page,'checkin');
  await page.locator('[name=quote]').fill('这次看到了两把葱');
  await page.locator('[type=submit]').click();
  const data=await saved(page);
  assert.equal(data.visits.length,2);
  assert.equal(data.visits[0].quote,'上次秤上的数字会跳');
  assert.equal(data.visits[0].place,data.visits[1].place);
});

test('已有翠湖历史、进行中记录及自定义备课兼容',async t=>{
  const page=await setup(t,{...fixture,active:{id:'old-active',start:1794000000000,pausedAt:1794000060000,pausedFor:0},walks:[{id:'old-walk',start:1794000000000,end:1794000060000,segments:[0],color:'#d34c74'}],visits:[{id:'v',place:'academy',timestamp:1794000000000,quote:'以前来过',photo:'',note:'',walkId:'old-walk'}]});
  await click(page,'active');
  assert.equal(await page.locator('h1').textContent(),'翠湖西路');
  await click(page,'home');
  await click(page,'archive');
  await click(page,'walk');
  assert.match(await page.locator('h1').textContent(),/翠湖/);
  assert.match(await page.locator('.visit').textContent(),/以前来过/);
});

test('存储失败时保留输入并允许重试',async t=>{
  const page=await setup(t);
  await click(page,'checkin');
  await page.locator('[name=quote]').fill('不能丢掉这句话');
  await page.evaluate(()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException('Full','QuotaExceededError')};});
  await page.locator('[type=submit]').click();
  assert.equal(await page.locator('[name=quote]').inputValue(),'不能丢掉这句话');
  assert.equal(await page.locator('#form-error').isVisible(),true);
  await page.evaluate(()=>Storage.prototype.setItem=window.originalSetItem);
  await page.locator('[type=submit]').click();
  assert.equal((await saved(page)).visits[0].quote,'不能丢掉这句话');
});

test('第一次散步中新记的内容不冒充上次到访',async t=>{
  const page=await setup(t);
  await click(page,'start');
  await click(page,'checkin');
  await page.locator('[name=quote]').fill('这是第一次看到');
  await page.locator('[type=submit]').click();
  assert.equal(await page.locator('.return-card').count(),0);
});

test('随手添加新地点、重访和散步补记使用同一个地点',async t=>{
  const page=await setup(t);
  await click(page,'checkin');
  await page.locator('select[name=place]').selectOption('__new__');
  await page.locator('[name=newPlaceName]').fill('大树 <小树>');
  await page.locator('[name=note]').fill('第一次发现');
  await page.locator('[type=submit]').click();
  assert.equal(await page.locator('h1').textContent(),'大树 <小树>');
  const original=(await saved(page)).visits[0].place;
  await click(page,'revisit');
  await click(page,'start');
  await click(page,'end');
  await click(page,'save-walk');
  await click(page,'walk-backfill');
  assert.equal(await page.locator('select option:checked').textContent(),'大树 <小树>');
  await page.locator('[name=note]').fill('补上这次看到的');
  await page.locator('[type=submit]').click();
  const data=await saved(page);
  assert.equal(data.visits[1].place,original);
  assert.equal(data.visits[1].walkId,data.walks[0].id);
});

test('编辑准备的目的地不改写已有到访及正在进行的散步',async t=>{
  const page=await setup(t,{...fixture,visits:[{id:'market-old',place:'prep:market',timestamp:1794000000000,quote:'在菜市场',note:'',photo:'',walkId:null}]});
  await click(page,'start');
  await click(page,'home');
  await click(page,'prep');
  await click(page,'edit-prep');
  await click(page,'pick-destination');
  await page.locator('#destination-query').fill('另一个公园');
  await click(page,'destination-by-name');
  await click(page,'confirm-destination');
  await page.locator('[type=submit]').click();
  await click(page,'active');
  await click(page,'checkin');
  assert.equal(await page.locator('select option:checked').textContent(),'楼下菜市场');
  await click(page,'cancel-checkin');
  await click(page,'home');
  await click(page,'archive');
  await click(page,'place');
  assert.equal(await page.locator('h1').textContent(),'楼下菜市场');
});
