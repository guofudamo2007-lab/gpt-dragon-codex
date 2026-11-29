const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.DRAGON_PLAYWRIGHT_MODULE || 'playwright');
const root=process.cwd(), out=path.resolve(process.argv[2]), probe=path.join(__dirname,'native-companion.ps1');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const ready=path.join(out,'pair.json');
let backend,native,browser,rec,exitCode=0;
async function until(check, ms=7000, label='condition'){
  const end=Date.now()+ms;
  while(Date.now()<end){if(await check())return;await delay(60)}
  throw Error('timeout '+label);
}
async function service(){
  await fs.rm(ready,{force:true});
  backend=spawn(process.execPath,['server.mjs','--http','--port','0','--demo','--ready-file',ready],{cwd:root,windowsHide:true,stdio:'ignore'});
  await until(()=>fs.access(ready).then(()=>true,()=>false));
  return JSON.parse(await fs.readFile(ready,'utf8'));
}
async function askNative(name,form='',act='',pat=false){
 const file=path.join(out,'native-request.json');
 await fs.writeFile(file+'.tmp',JSON.stringify({name,form,act,pat}));
 await fs.rename(file+'.tmp',file);
}
async function saved(name){ await until(()=>fs.access(path.join(out,name+'.png')).then(()=>true,()=>false),8000,name) }
(async()=>{
 await fs.mkdir(out,{recursive:true});
 assert.equal((await fs.readdir(out)).length,0,'录屏输出需要新目录');
 const pair=await service();
 native=spawn('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-STA','-File',probe,'-Root',root,'-Out',out,'-Ready',ready],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 native.stderr.on('data',d=>console.error(String(d)));native.stdout.on('data',d=>console.log(String(d)));
 browser=await chromium.launch({headless:true,executablePath:process.env.DRAGON_CHROMIUM || undefined});
 const panelContext=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1.5});
 const panel=await panelContext.newPage();
 await panel.goto(pair.url+'?demo=1');
 const petContext=await browser.newContext({viewport:{width:540,height:550},deviceScaleFactor:2});
 const pet=await petContext.newPage();
 await pet.goto(pair.url+'pet?demo=1&size=lg');
 const errors=[];for(const page of [panel,pet])page.on('pageerror',e=>errors.push(e.message));
 await askNative('wpf-pure');await saved('wpf-pure');
 const recording=await browser.newContext({viewport:{width:1920,height:1080},recordVideo:{dir:out,size:{width:1920,height:1080}}});
 rec=await recording.newPage();await rec.goto(pair.url+'pet?demo=1&capture=1&size=lg');
 await rec.waitForSelector('.dragon-rig.articulated .body-skin'); const video=rec.video();
 await panel.locator('#play-show').click();await panel.mouse.move(0,0);
 const shots=[['sleepy','sleepy','idle'],['awake','awake','idle'],['max','awakened','running'],['ultra','awakened','needs_input'],['pat','awakened','needs_input'],['completed','awake','completed'],['failed','awake','failed']];
 for(let i=0;i<shots.length;i++){
  const [name,form,act]=shots[i];
  await askNative('wpf-'+name,form,act,i===4);
  await Promise.all([panel,pet].map(p=>p.waitForFunction(i=>document.getElementById('play-show').textContent.includes((i+1)+'/7'),i,{timeout:6500})));
  if(i!==4)await delay(320);
  await Promise.all([panel.screenshot({path:path.join(out,'panel-'+name+'.png')}),pet.screenshot({path:path.join(out,'pet-'+name+'.png')})]);
  await saved('wpf-'+name);console.log('captured '+name);
 }
 await rec.waitForFunction(()=>document.getElementById('play-show').getAttribute('aria-pressed')==='false',null,{timeout:6000});
 await recording.close();await video.saveAs(path.join(out,'龙娘 自动演示.webm'));const originalVideo=await video.path();await fs.rm(originalVideo,{force:true});
 // Capture the same two eye levels on a dark console and both OBS backgrounds.
 const post = patch=>fetch(pair.url+'api/demo',{method:'POST',headers:{'Content-Type':'application/json','X-Dragon-Token':pair.token},body:JSON.stringify(patch)});
 await panel.locator('#theme-button').click();
 for (const [i,level] of [[3,'max'],[4,'ultra']]) {
   await post({active:true,form:'awakened',effortIndex:i,activity:'running'});
   await Promise.all([panel,pet].map(p=>p.waitForFunction(l=>document.querySelector('#character-stage').dataset.eyeLevel===l,level)));
   await delay(400);await panel.screenshot({path:path.join(out,'panel-dark-'+level+'.png')});
   for (const bg of ['transparent','chroma']) {
     while(await pet.locator('body').getAttribute('data-bg')!==bg) await pet.locator('#pet-bg-btn').click();
     await pet.screenshot({omitBackground:true,path:path.join(out,'pet-'+bg+'-'+level+'.png')});
   }
 }
 const before=Date.now();
 await askNative('wpf-offline');backend.kill();await saved('wpf-offline');
 const disconnect=Date.now()-before;
 await pet.waitForFunction(()=>document.getElementById('pet-mode-pill').textContent.includes('失联'));
 await pet.screenshot({path:path.join(out,'pet-offline.png')});
 const restart=Date.now();await service();await askNative('wpf-restored');await saved('wpf-restored');
 const recovered=Date.now()-restart;
 await askNative('probe-settings');await saved('probe-settings');
 await askNative('quit');
 await until(()=>native.exitCode!==null,5000,'first native exit');
 native=spawn('powershell.exe',['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',probe,'-Root',root,'-Out',out,'-Restore'],{windowsHide:true,stdio:'inherit'});
 await until(()=>native.exitCode!==null,10000,'restore preferences');
 const nativeLog=await fs.readFile(path.join(out,'native-result.txt'),'utf8');
 assert.match(nativeLog,/Preferences restored/);
 assert.ok(disconnect<3000,'native disconnect exceeded three seconds');
 assert.ok(recovered<2000,'native reconnect exceeded two seconds');
 console.log(JSON.stringify({disconnectMsIncludingCapture:disconnect,reconnectMsIncludingRestartAndCapture:recovered,errors}));assert.equal(errors.length,0);
})().catch(e=>{console.error(e);exitCode=1}).finally(async()=>{
 if(browser)await browser.close();
 if(native && native.exitCode===null){await askNative('quit');await delay(400);if(native.exitCode===null)native.kill()}
 if(backend)backend.kill();
 await fs.rm(ready,{force:true});
 await fs.rm(path.join(out,'native-request.json'),{force:true});
 process.exitCode=exitCode;
});
