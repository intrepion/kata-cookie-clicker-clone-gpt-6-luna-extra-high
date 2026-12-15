const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require("node:path");
process.chdir(path.resolve(__dirname,"../../.."));

const {createServer} = require('node:http');
const {chromium} = require('playwright');
const {createInstrumenter} = require('istanbul-lib-instrument');
const {createCoverageMap} = require('istanbul-lib-coverage');
const ts = require('typescript');

const instrumenter = createInstrumenter({parserPlugins:['typescript'], compact:false});
const original = fs.readFileSync('game.ts','utf8');
const bundle = ts.transpileModule(instrumenter.instrumentSync(original,'game.ts'), {
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}
}).outputText;
const map = createCoverageMap({'game.ts':instrumenter.lastFileCoverage()});
const shipped=process.argv.includes('--shipped');
const layout=instrumenter.lastFileCoverage();
function combine(raw){
  if(shipped)return;
  assert.deepEqual(Object.keys(raw),['game.ts']);
  for(const key of ['statementMap','branchMap','fnMap'])assert.deepEqual(raw['game.ts'][key],layout[key]);
  map.merge(raw);
}
const assets = {
  '/': ['text/html', fs.readFileSync('index.html')],
  '/game.js': ['text/javascript',shipped?fs.readFileSync('game.js'):bundle],
  '/styles.css': ['text/css',fs.readFileSync('styles.css')],
};
const server = createServer((req,res)=>{
  const asset = assets[req.url];
  if (!asset){ res.writeHead(404).end(); return; }
  res.writeHead(200,{'content-type':asset[0]}).end(asset[1]);
});
const time = new Date('2026-01-01T12:00:00Z');
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port+'/';
  const browser = await chromium.launch();
  async function scenario(test,{saved, blocked, random=0, audioAbsent, markup, errorsExpected=[]}={}){
    const page=await browser.newPage();
    page.setDefaultTimeout(8000);

    try{
      await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
      const errors=[]; page.on('pageerror',error=>errors.push(error.message));
      await page.clock.install({time});
      await page.addInitScript(({saved,blocked,random,audioAbsent})=>{
        Math.random=()=>random;
        if(audioAbsent){
          Object.defineProperty(window,'AudioContext',{value:undefined});
          Object.defineProperty(window,'webkitAudioContext',{value:undefined});
        }
        if(blocked) Storage.prototype.setItem=()=>{throw Error('Storage unavailable');};
        if(saved!==undefined) localStorage.setItem('cookie-crumb-save-v1',saved);
      },{saved,blocked,random,audioAbsent});
      if(markup){
        const html=assets['/'][1].toString().replace(...markup);
        await page.route(url,route=>route.fulfill({contentType:'text/html',body:html}));
      }
      await page.goto(url);
      await test(page);
      assert.deepEqual(errors,errorsExpected);
      combine(await page.evaluate(()=>globalThis.__coverage__));
    }finally{await page.close();}
  }
  try{
    await scenario(async page=>{
      await page.locator('[data-tab=upgrades]').click();
      assert.equal(await page.locator('#empty-upgrades').isVisible(),true);
      await page.locator('[data-tab=buildings]').click();
      await page.locator('#cookie-button').evaluate(el=>{for(let i=0;i<100;i++)el.click();});
      await page.locator('.buy-building').first().click();
      assert.equal(await page.locator('#cps-count').textContent(),'0.1');
      await page.locator('[data-tab=upgrades]').click();
      await page.getByText('Polished rolling pin',{exact:true}).click();
      assert.equal(await page.locator('#click-count').textContent(),'2.0');
      await page.clock.runFor(25000);
      await page.locator('#golden-cookie').click();
      assert.match(await page.locator('#toast').textContent(),/COOKIE|production/i);
      assert.equal(await page.locator('#cps-count').textContent(),'0.7');
      await page.clock.runFor(13750);
      assert.equal(await page.locator('#cps-count').textContent(),'0.1');
      page.once('dialog',dialog=>dialog.dismiss());
      await page.locator('#reset-button').click();
      assert.notEqual(await page.locator('#current-count').textContent(),'0');
      page.once('dialog',dialog=>dialog.accept());
      await page.locator('#reset-button').click();
      assert.equal(await page.locator('#current-count').textContent(),'0');
    });
    await scenario(async page=>{
      assert.match(await page.locator('#toast').textContent(),/while you were away/i);
      await page.locator('#sound-toggle').click();
      await page.locator('#sound-toggle').click();
      await page.locator('[data-quantity="100"]').click();
      await page.locator('.buy-building').first().click();
      await page.clock.runFor(60000);
      await page.locator('#golden-cookie').click();
      assert.match(await page.locator('#toast').textContent(),/windfall/i);
    },{random:.99,saved:JSON.stringify({cookies:1e15,cookiesBaked:1e15,owned:{grandma:5},boughtUpgrades:['grandma-recipe','butter-secret'],lastSeen:+time-90000})});
    await scenario(async page=>{
      await page.locator('#cookie-button').click();
      await page.clock.runFor(11000);

      assert.equal(await page.locator('#save-status').textContent(),'SAVE UNAVAILABLE');
    },{blocked:true});
    await scenario(async page=>{
      assert.equal(await page.locator('#current-count').textContent(),'0');
    },{saved:'{broken'});
    await scenario(async page=>{
      await page.keyboard.down('Space');
      await page.keyboard.down('Space');
      await page.keyboard.up('Space');
      assert.equal(await page.locator('#current-count').textContent(),'1');
      await page.locator('#cookie-button').focus();
      await page.keyboard.press('Space');
      assert.equal(await page.locator('#current-count').textContent(),'2');
      await page.clock.runFor(25000);
      assert.equal(await page.locator('#golden-cookie').isVisible(),true);
      await page.clock.runFor(10000);
      assert.equal(await page.locator('#golden-cookie').isVisible(),false);
    },{saved:'null'});
    await scenario(async page=>{
      assert.equal(await page.locator('#current-count').textContent(),'0');
      assert.doesNotMatch(await page.locator('#toast').textContent(),/while you were away/i);
    },{saved:JSON.stringify({cookies:-3,cookiesBaked:-3,clicks:-1,boughtUpgrades:[],owned:{},lastSeen:+time-90000})});
    await scenario(async page=>{
      assert.equal(await page.locator('#current-count').textContent(),'0');
      assert.equal(await page.locator('#sound-toggle').getAttribute('aria-label'),'Turn sound off');
      await page.locator('.shop-tab').first().evaluate(el=>{el.dataset.tab='unknown';el.click();});
      assert.equal(await page.locator('#shop-list').getAttribute('aria-label'),'Available buildings');
      await page.locator('[data-quantity="100"]').click();
      assert.match(await page.locator('.buy-building').first().textContent(),/BUY UP TO 100/);
      await page.locator('.buy-building').first().dispatchEvent('click');
      assert.match(await page.locator('#toast').textContent(),/need 15 more cookies/);
      await page.locator('#cookie-button').click();
      assert.equal(await page.locator('#current-count').textContent(),'1','soundless browsers still bake cookies');
    },{audioAbsent:true,saved:JSON.stringify({cookies:'bad',cookiesBaked:'bad',boughtUpgrades:{},sound:true,lastSeen:null})});
    await scenario(async page=>{
      const cursor=page.locator('.buy-building').first();
      const garden=page.getByRole('button',{name:/Cookie garden/});
      const staleGarden=await garden.elementHandle();
      await cursor.click();
      await page.locator('[data-tab=upgrades]').click();
      const pin=page.locator('.upgrade-card').filter({hasText:'Polished rolling pin'});
      assert.equal(await pin.isDisabled(),true);
      const stalePin=await pin.elementHandle();
      await stalePin.dispatchEvent('click');
      assert.match(await page.locator('#toast').textContent(),/more cookies/);
      assert.equal(await page.locator('#click-count').textContent(),'1.0');
      await page.locator('#cookie-button').evaluate(el=>{for(let i=0;i<16;i++)el.click();});
      await pin.click();
      await stalePin.dispatchEvent('click');
      assert.equal(await page.locator('#click-count').textContent(),'2.0');
      page.once('dialog',d=>d.accept()); await page.locator('#reset-button').click();
      await stalePin.dispatchEvent('click'); await staleGarden.dispatchEvent('click');
      assert.equal(await page.locator('#click-count').textContent(),'1.0');
      assert.doesNotMatch(await page.locator('#toast').textContent(),/joined|need/i);
      await stalePin.dispose();await staleGarden.dispose();
    },{saved:JSON.stringify({cookies:50,cookiesBaked:26,lastSeen:+time})});
    await scenario(async page=>{
      assert.equal(await page.locator('#cookie-button').count(),0);
    },{markup:['id="cookie-button"','id="missing-cookie-button"'],errorsExpected:['Missing #cookie-button']});
    await scenario(async page=>{
      await page.locator('#cookie-button').dispatchEvent('click');
    },{markup:['class="scene"','class="missing-scene"'],errorsExpected:['Missing cookie scene']});
    await scenario(async page=>{
      const cursor=page.locator('.buy-building').first();
      assert.match(await cursor.locator('.building-price').textContent(),/∞/);
      assert.equal(await cursor.isDisabled(),true,'overflowed prices cannot be bought with finite savings');
    },{saved:JSON.stringify({cookies:100,cookiesBaked:100,owned:{cursor:20000},lastSeen:+time})});
    await scenario(async page=>{
      assert.equal(await page.locator('#current-count').textContent(),'∞');
    },{saved:'{"cookies":1e400,"cookiesBaked":1e400}'});
    if(shipped)console.log('Shipped loopback browser scenarios passed.');
    else console.log(JSON.stringify(map.getCoverageSummary().toJSON(),null,2));
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
