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
const assets = {
  '/': ['text/html', fs.readFileSync('index.html')],
  '/game.js': ['text/javascript',bundle],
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
  async function scenario(test,{saved, blocked, random=0}={}){
    const page=await browser.newPage();
    page.setDefaultTimeout(8000);

    try{
      await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
      const errors=[]; page.on('pageerror',error=>errors.push(error.message));
      await page.clock.install({time});
      await page.addInitScript(({saved,blocked,random})=>{
        Math.random=()=>random;
        if(blocked) Storage.prototype.setItem=()=>{throw Error('Storage unavailable');};
        if(saved!==undefined) localStorage.setItem('cookie-crumb-save-v1',saved);
      },{saved,blocked,random});
      await page.goto(url);
      await test(page);
      assert.deepEqual(errors,[]);
      map.merge(await page.evaluate(()=>globalThis.__coverage__));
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
    console.log(JSON.stringify(map.getCoverageSummary().toJSON(),null,2));
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
