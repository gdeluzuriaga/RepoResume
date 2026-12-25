import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript'};
const allowed=new Set(['index.html','styles.css','app.mjs','core.mjs','fixtures.mjs','profile.mjs','word.mjs']);
let server,browser,base,temp;
before(async()=>{
 temp=await mkdtemp(join(tmpdir(),'repo-to-resume-test-'));
 server=createServer(async(req,res)=>{
   const path=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
   if(!allowed.has(path)){res.writeHead(404).end();return;}
   try{res.writeHead(200,{'Content-Type':types[extname(path)]});res.end(await readFile(join(root,path)));}catch{res.writeHead(500).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));await rm(temp,{recursive:true,force:true});});
const waitText=(page,selector,text)=>page.locator(selector).filter({hasText:text}).waitFor();
async function addClaim(page,category,file,topic,credit='personal'){
 await page.locator('#file').selectOption(file);
 await page.selectOption('#credit',credit);
 await page.locator('#category').selectOption(category);
 await page.locator('#topic').fill(topic);
 await page.locator('#confirmed').check();
 await page.locator('#approve').click();
}
async function download(page,button,name){
 const pending=page.waitForEvent('download');await page.locator(button).click();
 const file=await pending;assert.equal(file.suggestedFilename(),name);const path=join(temp,name);await file.saveAs(path);return readFile(path,'utf8');
}
test('offline demonstration: review, reject, approve, download Markdown/evidence/PDF, mobile and reset',async()=>{
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
 const errors=[],external=[];page.on('pageerror',err=>errors.push(err.message));page.on('request',req=>{if(!req.url().startsWith(base))external.push(req.url());});
 await page.goto(base);assert.equal(await page.locator('#download-md').isDisabled(),true);
 await page.locator('#sample').click();await waitText(page,'#import-status','1 eligible');
 assert.equal(await page.getByRole('button',{name:'Review PR 17'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Review PR 18'}).count(),0);
 await page.getByRole('button',{name:'Review PR 17'}).click();
 await page.locator('#file').selectOption('src/csv.mjs');await page.locator('#topic').fill('CSV input validation');await page.locator('#approve').click();
 await waitText(page,'#review-status','Confirm you personally');
 await addClaim(page,'implementation','src/csv.mjs','40% faster');await waitText(page,'#review-status','omit numbers');
 assert.equal(await page.locator('#download-md').isDisabled(),true);
 await addClaim(page,'implementation','src/csv.mjs','deployment');await waitText(page,'#review-status','omit numbers');
 await addClaim(page,'implementation','src/csv.mjs','CSV input validation');await waitText(page,'#count','1');
 await addClaim(page,'tests','tests/csv.test.mjs','CSV input validation');await waitText(page,'#count','2');
 await page.getByText('Résumé details',{exact:true}).first().click();
 await page.locator('#name').fill('Fictional Applicant');await page.locator('#summary').fill('Sample developer');
 assert.equal(await page.locator('#download-md').isDisabled(),false);
 const text=await download(page,'#download-md','fictional-resume.md');
 assert.match(text,/FICTIONAL SAMPLE/);assert.match(text,/Implemented CSV input validation/);assert.match(text,/Added automated tests for CSV input validation/);
 assert.doesNotMatch(text,/40%|PR #18|deploy|tests\/csv/i);
 const evidence=JSON.parse(await download(page,'#download-evidence','fictional-evidence.json'));
 assert.equal(evidence.fictionalSample,true);assert.equal(evidence.claims.length,2);assert.ok(evidence.claims.every(c=>c.evidence.pr===17&&c.classification==='Candidate-confirmed'));
 const pdf=await page.pdf({format:'Letter'});assert.ok(pdf.subarray(0,4).toString()==='%PDF');
 const extracted=spawnSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'});assert.equal(extracted.status,0,extracted.stderr);
 assert.match(extracted.stdout,/Fictional Applicant/);assert.match(extracted.stdout,/Implemented CSV input validation/);assert.match(extracted.stdout,/Added automated tests for CSV input validation/);
 assert.doesNotMatch(extracted.stdout,/Import contributions|Approve contribution|40%|PR #18|Changed file/);
 if(process.env.RENDER_DIR){await page.screenshot({path:join(process.env.RENDER_DIR,'desktop.png'),fullPage:true});await writeFile(join(process.env.RENDER_DIR,'sample.pdf'),pdf);}
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(process.env.RENDER_DIR)await page.screenshot({path:join(process.env.RENDER_DIR,'mobile.png'),fullPage:true});
 assert.equal(await page.locator('#export-status').innerText(),'Export prepared.');
 await page.getByRole('button',{name:'Remove Implemented CSV input validation.'}).click();assert.equal(await page.locator('#count').innerText(),'1');
 assert.equal(await page.locator('#export-status').innerText(),'','Editing approved claims must clear stale export confirmation');
 await page.locator('#username').fill('different-user');assert.equal(await page.locator('#download-md').isDisabled(),true);assert.equal(await page.locator('#count').innerText(),'0');
 await page.reload();assert.equal(await page.locator('#count').innerText(),'0');assert.equal(await page.locator('#download-md').isDisabled(),true);assert.equal(await page.locator('#name').inputValue(),'');
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);await page.close();
});
test('browser public API contract and failure recovery: mocked GitHub response, no untrusted HTML',async()=>{
 const page=await browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true});
 const calls=[],errors=[];page.on('pageerror',err=>errors.push(err.message));
 let rateLimit=false;
 await page.route('https://api.github.com/**',async route=>{
   const req=route.request(),url=req.url();calls.push([req.method(),url,req.headers()]);
   let body,status=200;
   if(rateLimit){status=429;body={};}
   else if(url.endsWith('/repos/fixture-owner/parser'))body={full_name:'fixture-owner/parser',private:false};
   else if(url.includes('/pulls?'))body=[
      {number:31,state:'closed',user:{login:'fictional-candidate'},merged_at:'2026-02-01T00:00:00Z',title:'<img src=x onerror=alert(1)> parser'},
      {number:32,state:'closed',user:{login:'other'},merged_at:'2026-02-02T00:00:00Z',title:'Deploy'},
      ...Array.from({length:98},(_,i)=>({number:310+i,state:'closed',user:{login:'fictional-candidate'},merged_at:'2026-02-01T00:00:00Z',title:'Update CSV helper '+i}))
   ];
   else if(url.includes('/pulls/31/files'))body=[{filename:'src/parser.ts',patch:'@@ -0,0 +1 @@\n+await api.verifyWebhookSignature(req);'},{filename:'__tests__/parser.spec.ts'}];
   else{status=404;body={};}
   await route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(body)});
 });
 await page.goto(base);await page.locator('#repo').fill('fixture-owner/parser');await page.locator('#username').fill('fictional-candidate');await page.locator('#load').click();
 await waitText(page,'#import-status','99 eligible');assert.equal(await page.locator('#prs img').count(),0);assert.equal(await page.getByRole('button',{name:'Review PR 32',exact:true}).count(),0);
 const search=page.getByRole('searchbox',{name:'Search pull requests'});
 assert.equal(await search.count(),1,'Search imported pull requests');
 await search.fill('  cSv HELPER  ');assert.equal(await page.locator('#prs .pr').count(),98);
 assert.match(await page.locator('#search-status').innerText(),/98 of 99/);
 await search.fill('31');assert.equal(await page.locator('#prs .pr').count(),1);
 await search.fill('#31');assert.equal(await page.locator('#prs .pr').count(),1);
 await page.getByRole('button',{name:'Review PR 31',exact:true}).click();await waitText(page,'#file-status','2 changed files');
 await page.selectOption('#file','src/parser.ts');
 await page.selectOption('#credit','requirements');
 await waitText(page,'#suggestion','Defined requirements for AI-assisted development of webhook signature verification.');
 await waitText(page,'#change-source','Added lines');
 await addClaim(page,'tests','__tests__/parser.spec.ts','parser behavior');await waitText(page,'#count','1');
 await page.getByText('Résumé details',{exact:true}).first().click();
 await page.locator('#summary').fill('Fictional developer');
 await page.setViewportSize({width:390,height:844});
 await search.fill('Deploy');assert.equal(await page.locator('#prs .pr').count(),0);
 assert.match(await page.locator('#search-status').innerText(),/No matches/);
 assert.equal(await page.locator('#count').innerText(),'1');
 assert.equal(await page.locator('#summary').inputValue(),'Fictional developer');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'Clear search'}).click();
 assert.equal(await search.inputValue(),'');assert.equal(await page.locator('#prs .pr').count(),99);
 await search.fill('#407');assert.equal(await page.locator('#prs .pr').count(),1);
 const output=await download(page,'#download-md','resume.md');assert.match(output,/Added automated tests for parser behavior/);assert.doesNotMatch(output,/fixture:\/\/|<img|Deploy/);
 assert.equal(calls.length,3);assert.ok(calls.every(([method,url,headers])=>method==='GET'&&url.startsWith('https://api.github.com/repos/fixture-owner/parser')&&!headers.authorization));
 rateLimit=true;await page.locator('#load').click();await waitText(page,'#import-status','rate limit');assert.equal(await search.isVisible(),false);assert.equal(await page.locator('#pr-search').inputValue(),'');assert.equal(await page.locator('#download-md').isDisabled(),true);assert.equal(await page.locator('#count').innerText(),'0');
 assert.deepEqual(errors,[]);await page.close();
});

test('private snapshot stays local, keeps evidence separate and resets on invalid input',async()=>{
 const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
 page.setDefaultTimeout(3500);
 const external=[];
 await page.route(/^https:/,route=>{external.push(route.request().url());return route.abort();});
 await page.goto(base);
 const privateMode=page.getByRole('button',{name:'Private file',exact:true});
 assert.equal(await privateMode.count(),1,'Switch to private file import');
 assert.equal(await page.locator('#private-user').isVisible(),false);
 await privateMode.click();
 assert.equal(await page.locator('#repo').isVisible(),false);
 const input=page.locator('#private-file');
 assert.equal(await input.count(),1,'Choose a local private snapshot');
 await page.locator('#private-user').fill('dev');
 const row={number:17,url:'https://github.com/HiddenOrg/SecretRepo/pull/17',author:{login:'dev'},state:'MERGED',mergedAt:'2026-01-01T00:00:00Z',title:'<img src=x> SensitiveTitle',files:[{path:'internal/HiddenFile.js'}]};
 const choose=data=>input.setInputFiles({name:'input.json',mimeType:'application/json',buffer:Buffer.from(data)});
 await choose(JSON.stringify([row]));
 await page.locator('#pr-search').fill('#17');
 await page.getByRole('button',{name:'Review PR 17',exact:true}).click();
 assert.equal(await page.locator('#prs img, #selected-pr a').count(),0);
 assert.doesNotMatch(await page.locator('#resume-preview').innerText(),/SecretRepo/);
 await addClaim(page,'implementation','internal/HiddenFile.js','data validation');
 await waitText(page,'#count','1');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const theme=page.getByRole('button',{name:'Dark mode',exact:true});
 await page.emulateMedia({colorScheme:'light'});
 const light=await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);
 await theme.click();
 assert.equal(await theme.getAttribute('aria-pressed'),'true');
 assert.notEqual(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),light);
 assert.equal(await page.locator('#count').innerText(),'1');
 const jump=page.getByRole('link',{name:'View résumé',exact:true});
 assert.equal(await jump.count(),1,'Mobile shortcut from approved work to the preview');
 await jump.click();assert.ok(await page.locator('#preview-title').evaluate(el=>el.getBoundingClientRect().top<innerHeight));
 await page.getByRole('button',{name:'Public GitHub',exact:true}).click();
 assert.equal(await page.locator('#private-notice').isVisible(),true);
 assert.equal(await page.locator('#count').innerText(),'1');
 await privateMode.click();
 assert.equal(await page.locator('#paper').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
 const md=await download(page,'#download-md','resume.md');
 const pdf=spawnSync('pdftotext',['-','-'],{input:await page.pdf({format:'Letter'}),encoding:'utf8'});
 assert.equal(pdf.status,0);
 for(const text of [md,pdf.stdout]){
   assert.match(text,/Private project/);assert.match(text,/Implemented data validation/);
   assert.doesNotMatch(text,/HiddenOrg|SecretRepo|SensitiveTitle|HiddenFile|github.com|PR #17/i);
 }
 const report=JSON.parse(await download(page,'#download-evidence','evidence.json'));
 assert.equal(report.claims[0].evidence.url,row.url);
 assert.match(report.notice,/unverified/);
 await choose('{invalid');await waitText(page,'#import-status','Cannot import');
 assert.equal(await page.locator('#count').innerText(),'0');
 assert.equal(await page.locator('#download-md').isDisabled(),true);
 assert.doesNotMatch(await page.locator('body').textContent(),/HiddenFile|SensitiveTitle/);
 assert.deepEqual(external,[]);await page.close();
});

test('discover a public project and combine it with a private file on mobile',async()=>{
 const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
 page.setDefaultTimeout(4000);
 const calls=[],errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.route(/^https:/,async route=>{
   const url=new URL(route.request().url());calls.push(url.href);
   const body={
     '/users/dev/repos':[],
     '/search/issues':{items:[{user:{login:'dev'},pull_request:{},repository_url:'https://api.github.com/repos/team/public'}]},
     '/repos/team/public':{private:false,full_name:'team/public'},
     '/repos/team/public/pulls':[{number:10,user:{login:'dev'},state:'closed',merged_at:'2026-01-02T00:00:00Z',title:'Parser'}],
     '/repos/team/public/pulls/10/files':[{filename:'src/parser.js'}]
   }[url.pathname];
   await route.fulfill({status:body?200:404,headers:{'Access-Control-Allow-Origin':'*'},json:body||{}});
 });
 await page.goto(base);
 const discover=page.getByRole('button',{name:'Find repositories',exact:true});
 assert.equal(await discover.count(),1,'Username discovery');
 await page.fill('#username','dev');await discover.click();
 await page.selectOption('#suggestions','team/public');
 await page.click('#load');await page.click('#prs button');
 await addClaim(page,'implementation','src/parser.js','input parsing');
 await page.getByRole('button',{name:'Add another project'}).click();
 assert.equal(await page.isDisabled('#sample'),true);
 await page.fill('#username','someone-else');await discover.click();
 await waitText(page,'#discovery-status','same GitHub username');
 await page.fill('#username','dev');await page.fill('#repo','team/missing');await page.click('#load');
 await waitText(page,'#import-status','unavailable');
 assert.match(await page.innerText('#resume-preview'),/input parsing/);
 assert.equal(await page.isEnabled('#download-md'),true);
 await page.click('#private-mode');await page.fill('#private-user','dev');
 const row={number:10,url:'https://github.com/PrivateOrg/SecretRepo/pull/10',state:'MERGED',author:{login:'dev'},mergedAt:'2026-01-02T00:00:00Z',title:'Secret title',files:[{path:'internal/Hidden.js'}]};
 const upload=r=>page.setInputFiles('#private-file',{name:'file.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([r]))});
 await upload({...row,url:'https://github.com/team/public/pull/10'});
 await waitText(page,'#import-status','already included');
 assert.match(await page.innerText('#resume-preview'),/input parsing/);
 await upload(row);await page.click('#prs button');
 await addClaim(page,'implementation','internal/Hidden.js','request routing','reviewed');
 await waitText(page,'#preview-state','2 approved');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const md=await download(page,'#download-md','resume.md');
 const pdf=spawnSync('pdftotext',['-','-'],{input:await page.pdf({format:'Letter'}),encoding:'utf8'});
 assert.equal(pdf.status,0);
 const wordPending=page.waitForEvent('download');await page.click('#word');
 const word=await wordPending;assert.equal(word.suggestedFilename(),'resume.docx');
 const xml=spawnSync('unzip',['-p',await word.path(),'word/document.xml'],{encoding:'utf8'});
 assert.equal(xml.status,0);
 for(const output of [md,pdf.stdout,xml.stdout,await page.innerText('#resume-preview')]){
   assert.match(output,/team\/public[\s\S]*input parsing[\s\S]*Private project[\s\S]*Reviewed AI-generated code for request routing/);
   assert.doesNotMatch(output,/Secret|PrivateOrg|Hidden|PR #10|internal/);
 }
 const evidence=JSON.parse(await download(page,'#download-evidence','evidence.json'));
 assert.equal(evidence.projects[1].claims[0].evidence.candidateRole,'reviewed');
 assert.deepEqual(evidence.projects.map(p=>p.claims[0].evidence.url),['https://github.com/team/public/pull/10',row.url]);
 assert.equal(calls.length,6);assert.ok(calls.every(url=>!url.includes('PrivateOrg')&&!url.includes('someone-else')));
 await page.getByRole('button',{name:'Remove project team/public'}).click();
 assert.doesNotMatch(await page.innerText('#resume-preview'),/team\/public|input parsing/);
 await page.getByRole('button',{name:'Remove Reviewed AI-generated code for request routing.'}).click();
 assert.equal(await page.isDisabled('#download-md'),true);
 assert.deepEqual(errors,[]);await page.close();
});

test('suggestion, job comparison and three printable Word templates stay separate from unapproved data',async()=>{
 const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
 page.setDefaultTimeout(3500);
 const external=[];page.on('request',r=>{if(!r.url().startsWith(base))external.push(r.url())});
 await page.goto(base);
 assert.equal(await page.locator('#word').count(),1,'Word export control');
 await page.click('#sample');await page.click('#prs button');
 await page.selectOption('#file','tests/csv.test.mjs');
 assert.equal(await page.locator('#credit').count(),1,'explicit role selector');
 assert.equal(await page.inputValue('#credit'),'');
 assert.equal(await page.isVisible('#draft-box'),false);
 await page.selectOption('#credit','reviewed');
 await waitText(page,'#suggestion','Reviewed AI-generated automated tests for CSV input validation.');
 await page.check('#confirmed');await page.selectOption('#credit','directed');
 assert.equal(await page.isChecked('#confirmed'),false);
 await waitText(page,'#suggestion','Directed AI-assisted automated tests for CSV input validation.');
 await page.selectOption('#file','src/csv.mjs');
 assert.equal(await page.inputValue('#credit'),'');
 await page.selectOption('#file','tests/csv.test.mjs');
 await page.selectOption('#credit','assisted');
 await waitText(page,'#suggestion','Added automated tests for CSV input validation with AI assistance.');
 await page.check('#confirmed');await page.click('#use-draft');
 assert.equal(await page.isChecked('#confirmed'),false);
 assert.equal(await page.isDisabled('#word'),true);
 assert.equal(await page.inputValue('#category'),'tests');
 await page.check('#confirmed');await page.click('#approve');
 assert.equal(await page.inputValue('#credit'),'');
 const audit=JSON.parse(await download(page,'#download-evidence','fictional-evidence.json'));
 assert.equal(audit.claims[0].evidence.candidateRole,'assisted');
 await page.click('#tailor summary');
 await page.fill('#job','EmployerSecret: JavaScript, CSV, SQL. <img src=x>');
 await waitText(page,'#signals','JavaScript');
 await waitText(page,'#matched','CSV');
 await waitText(page,'#missing','SQL');
 await page.click('#details summary');
 await page.fill('#name','Renée & Lee <Demo>');
 await page.fill('#skills','JavaScript');
 await waitText(page,'#matched','JavaScript');
 const seen=new Set();
 for(const theme of ['classic','modern','compact']){
   await page.selectOption('#template',theme);
   assert.equal(await page.getAttribute('#paper','data-template'),theme);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const pending=page.waitForEvent('download');await page.click('#word');
   const doc=await pending;assert.equal(doc.suggestedFilename(),'fictional-resume.docx');
   const path=join(temp,theme+'.docx');await doc.saveAs(path);
   const result=spawnSync('unzip',['-p',path,'word/document.xml'],{encoding:'utf8'});
   assert.equal(result.status,0);seen.add(result.stdout);
   assert.match(result.stdout,/Renée &amp; Lee &lt;Demo&gt;/);
   const pdf=spawnSync('pdftotext',['-','-'],{input:await page.pdf({format:'Letter'}),encoding:'utf8'});
   for(const content of [result.stdout,pdf.stdout]){
     assert.match(content,/FICTIONAL SAMPLE/);assert.match(content.replace(/\s+/g,' '),/Added automated tests for CSV input validation with AI assistance/);
     assert.doesNotMatch(content,/EmployerSecret|tests\/csv|Choose template|SQL|fixture:|Download Word/);
   }
   if(process.env.RENDER_DIR)await writeFile(join(process.env.RENDER_DIR,theme+'.docx'),await readFile(path));
 }
 assert.equal(seen.size,3);
 await page.locator('#claims button').click();
 assert.equal(await page.isDisabled('#word'),true);
 assert.doesNotMatch(await page.innerText('#signals'),/JavaScript/);
 assert.deepEqual(external,[]);await page.close();
});

test('two applications in one private import retain separate roles and hide code in all downloads',async()=>{
 const p=await browser.newPage({viewport:{width:360,height:800},acceptDownloads:true});
 try{
 p.setDefaultTimeout(2600);await p.goto(base);
 const external=[];await p.route(/^https?:/,route=>{external.push(route.request().url());return route.abort()});
 const row={number:17,url:'https://github.com/org/HiddenRepo/pull/17',author:{login:'dev'},state:'MERGED',mergedAt:'2026-01-01T00:00:00Z',title:'Change',files:[
 {path:'apps/SecretBlue/src/main.js',patch:'@@ -0,0 +1 @@\n+map.addControl(new mapboxgl.NavigationControl()); // privateNeedle'},
 {path:'services/SecretGreen/tasks.js',patch:'@@ -0,0 +1 @@\n+await runner.dispatchAgent(secretPayload)'}]};
 await p.click('#private-mode');await p.fill('#private-user','dev');
 await p.setInputFiles('#private-file',{name:'local.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([row]))});
 await p.click('#prs button');
 assert.equal(await p.locator('#change-source').count(),1,'show where the topic came from');
 for(const [i,role] of ['architecture','coordination'].entries()){
  await p.selectOption('#file',row.files[i].path);
  await waitText(p,'#change-source','Added lines');
  assert.equal(await p.inputValue('#credit'),'');
  await p.selectOption('#credit',role);await p.click('#use-draft');
  assert.equal(await p.isChecked('#confirmed'),false);
  await p.check('#confirmed');await p.click('#approve');
 }
 assert.equal(await p.locator('.project-entry').count(),2);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const pending=p.waitForEvent('download');await p.click('#word');
 const doc=spawnSync('unzip',['-p',await (await pending).path(),'word/document.xml'],{encoding:'utf8'});
 const pdf=spawnSync('pdftotext',['-','-'],{input:await p.pdf({format:'Letter'}),encoding:'utf8'});
 for(const out of [doc.stdout,pdf.stdout,await download(p,'#download-md','resume.md'),await p.innerText('#resume-preview')]){
  assert.match(out.replace(/\s+/g,' '),/Private project 1.*Designed the architecture for Mapbox navigation controls with AI assistance.*Private project 2.*Coordinated AI agents working on agent task dispatch/);
  assert.doesNotMatch(out,/privateNeedle|secret|HiddenRepo|dispatchAgent|apps\//i);
 }
 const audit=await download(p,'#download-evidence','evidence.json');
 assert.doesNotMatch(audit,/privateNeedle|secretPayload|dispatchAgent/);
 assert.deepEqual(JSON.parse(audit).projects.map(g=>g.claims[0].evidence.candidateRole),['architecture','coordination']);
 await p.locator('#details summary').click();
 await p.fill('#experience','Finance workflows');
 await p.fill('#role','Agent dispatch');
 assert.match(await p.innerText('#resume-preview'),/Featured project/i);
 for(const theme of ['classic','modern','compact']){
   await p.selectOption('#template',theme);
   const pages=spawnSync('pdftotext',['-','-'],{input:await p.pdf({format:'Letter'}),encoding:'utf8'}).stdout.split('\f').filter(t=>t.trim());
   assert.equal(pages.length,2);
   assert.match(pages[0],/agent task dispatch/);assert.match(pages[0],/Finance workflows/);
   assert.match(pages[1],/Mapbox/);
   const wait=p.waitForEvent('download');await p.click('#word');
   const file=await (await wait).path();
   const xml=spawnSync('unzip',['-p',file,'word/document.xml'],{encoding:'utf8'}).stdout;
   if(process.env.RENDER_DIR)await writeFile(join(process.env.RENDER_DIR,'focused-'+theme+'.docx'),await readFile(file));
   for(const out of [xml,await download(p,'#download-md','resume.md'),pages.join(' ')]){
     assert.match(out.replace(/\s+/g,' '),/agent task dispatch.*Finance workflows.*Mapbox/);
     assert.doesNotMatch(out,/HiddenRepo|privateNeedle|secret|Focused résumé/i);
   }
   assert.match(xml,/w:pageBreakBefore/);
 }
 assert.deepEqual(JSON.parse(await download(p,'#download-evidence','evidence.json')).projects.map(g=>g.claims[0].evidence.candidateRole),['coordination','architecture']);
 await p.selectOption('#edition','all');
 assert.doesNotMatch(await p.innerText('#resume-preview'),/Featured project/i);
 await p.selectOption('#edition','focus');
 await p.locator('#claims button').first().click();
 assert.equal(await p.locator('.project-entry').count(),1);
 assert.doesNotMatch(await p.innerText('#resume-preview'),/Mapbox/);
 assert.deepEqual(external,[]);
 }finally{await p.close()}
});

test('ranked project review isolates each interview and keeps reported counts private',async()=>{
 const p=await browser.newPage({viewport:{width:365,height:810},acceptDownloads:true});
 try{
 p.setDefaultTimeout(3000);await p.goto(base);
 const row={number:2,author:{login:'dev'},url:'https://github.com/team/secret/pull/2',state:'MERGED',title:'Changes',baseRefName:'stage',mergedAt:'2026-01-01T00:00:00Z',files:[
 {path:'projects/Alpha/checkpoint.md',patch:'@@ -0,0 +1,2 @@\n+Transactional request tracking prevents duplicate assignments.\n+13 tests passed.'},
 {path:'projects/Beta/server.py',patch:'@@ -0,0 +1 @@\n+db=sqlite3.connect(path)'}]};
 await p.click('#private-mode');await p.fill('#private-user','dev');
 await p.setInputFiles('#private-file',{name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([row]))});
 await p.waitForSelector('#prs button');
 assert.equal(await p.locator('#project-list').count(),1);
 await p.click('#tailor summary');await p.fill('#job','SQLite Python');
 assert.match(await p.locator('#project-list option').nth(1).textContent(),/Beta/);
 await p.selectOption('#project-list','projects/Alpha');
 await p.click('#prs button');assert.equal(await p.locator('#file option').count(),2);
 await p.selectOption('#file',row.files[0].path);
 await waitText(p,'#change-source','13 tests passed');
 await p.selectOption('#credit','brief');await p.click('#use-draft');
 await p.check('#confirmed');await p.selectOption('#verification','review');
 assert.equal(await p.isChecked('#confirmed'),false);
 await p.check('#confirmed');await p.click('#approve');
 await waitText(p,'#resume-preview','directed AI agents');
 assert.match(await p.innerText('#project-note'),/1 group with approved work/);
 assert.match(await p.innerText('#project-note'),/inventory only/i);
 const note=JSON.parse(await download(p,'#download-evidence','evidence.json')).claims[0].evidence;
 assert.equal(note.verification,'review');assert.equal(note.target,'stage');assert.equal(note.reported,'13 tests passed');
 assert.doesNotMatch(await download(p,'#download-md','resume.md'),/Alpha|stage|13 tests|SQLite/);
 await p.selectOption('#project-list','projects/Beta');
 assert.equal(await p.isVisible('#review-panel'),false);
 await p.click('#prs button');assert.equal(await p.inputValue('#credit'),'');
 assert.equal(await p.inputValue('#verification'),'unspecified');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }finally{await p.close()}
});

test('public discovery separates inventory-only folders and checks receipts read-only before approval',async()=>{
 const p=await browser.newPage();p.setDefaultTimeout(2500);
 const sha='c'.repeat(40),repo='sample/tools',requests=[];
 try{
 await p.route('https://api.github.com/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;requests.push(req.method());
  const result={
   '/repos/sample/tools':{full_name:repo,private:false},
   '/repos/sample/tools/pulls':[{number:21,state:'closed',title:'Storage',user:{login:'dev'},head:{sha},base:{ref:'main'},merged_at:'2026-01-01T00:00:00Z'}],
   '/repos/sample/tools/git/trees/HEAD':{tree:[{type:'blob',path:'tools/Outside/README.md'}]},
   '/repos/sample/tools/pulls/21/files':[{filename:'apps/cache/store.py',patch:'@@ -0,0 +1 @@\n+db=sqlite3.connect(path)'}],
   '/repos/sample/tools/actions/runs':{workflow_runs:[{id:3,event:'pull_request',head_sha:sha,status:'completed',conclusion:'success',repository:{full_name:repo},pull_requests:[{number:21}]}]}
  }[path];
  await route.fulfill({json:result||{},headers:{'Access-Control-Allow-Origin':'*'}});
 });
 await p.goto(base);await p.fill('#username','dev');await p.fill('#repo',repo);await p.click('#load');
 await p.click('#scan');await waitText(p,'#scan-status','complete');
 await p.selectOption('#project-list','tools/Outside');assert.equal(await p.locator('#prs button').count(),0);
 await p.selectOption('#project-list','apps/cache');await p.click('#prs button');
 assert.equal(await p.locator('#workflow-check').count(),1);
 await p.click('#workflow-check');await waitText(p,'#workflow-result','1 successful');
 assert.equal(await p.isDisabled('#word'),true);
 await addClaim(p,'implementation','apps/cache/store.py','SQLite persistence','assisted');
 const evidence=JSON.parse(await download(p,'#download-evidence','evidence.json'));
 assert.match(evidence.claims[0].evidence.workflow,/1 successful/);
 assert.doesNotMatch(await download(p,'#download-md','resume.md'),/successful|Actions/);
 assert.deepEqual(requests,Array(5).fill('GET'));
 }finally{await p.close()}
});

test('seven projects with fourteen long bullets leave room for education on page two',async()=>{
 const p=await browser.newPage();
 try{
 p.setDefaultTimeout(3500);await p.goto(base);
 const files=Array.from({length:14},(_,i)=>({path:'apps/group'+Math.floor(i/2)+'/file'+i+'.js'}));
 const row={number:1,url:'https://github.com/example/hidden/pull/1',state:'MERGED',author:{login:'dev'},mergedAt:'2026-01-01T00:00:00Z',title:'Fixture',files};
 await p.click('#private-mode');await p.fill('#private-user','dev');await p.setInputFiles('#private-file',{name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([row]))});await p.click('#prs button');
 for(let i=0;i<14;i++){
  await p.selectOption('#file',files[i].path);await p.selectOption('#credit','brief');
  await p.fill('#topic','inventory reporting and history validation '+String.fromCharCode(65+i));await p.check('#confirmed');await p.click('#approve')
 }
 await p.click('#details summary');await p.fill('#experience','Reviewed monthly reports and guided changes to workflow approval rules. '.repeat(25));
 await p.fill('#skills','Automation, reporting, data validation, review workflows, integration testing, technical documentation and enterprise applications');
 await p.fill('#education','Sample education');
 for(const t of ['classic','compact','modern']){
  await p.selectOption('#template',t);
  const bytes=await p.pdf({format:'Letter'});
  const pages=spawnSync('pdftotext',['-','-'],{input:bytes,encoding:'utf8'}).stdout.split('\f').filter(s=>s.trim());
  assert.equal(pages.length,2);assert.match(pages[1],/Sample education/);
  assert.equal(pages.join('').match(/history validation/g)?.length,14);

 }
 }finally{await p.close()}
});

test('local résumé import, tailored downloads, private interview notes and reconfirmation',async()=>{
 const p=await browser.newPage({viewport:{width:390,height:850},acceptDownloads:true});
 try{
 p.setDefaultTimeout(2800);await p.goto(base);
 const external=[];await p.route(/^https?:/,r=>{external.push(r.request().url());return r.abort()});
 await p.click('#sample');await p.click('#prs button');
 await addClaim(p,'implementation','src/csv.mjs','CSV validation','brief');
 await p.click('#import-profile summary');
 const upload=(name,buffer)=>p.setInputFiles('#resume-file',{name,mimeType:'application/octet-stream',buffer});
 await upload('bad.docx',Buffer.from('bad'));
 await waitText(p,'#profile-status','Could not');
 assert.equal(await p.isDisabled('#word'),true);
 await upload('local.txt',Buffer.from('Taylor Example\nDeveloper\nExperience\nExample Corp\nSaved 40%\nProjects\nFake project\nSkills\nSQL, Excel, Python\nEducation\nCollege\nCertifications\nSecurity+'));
 await p.click('#apply-profile');
 assert.match(await p.innerText('#risk-list'),/40%/);
 assert.equal(await p.isDisabled('#word'),true);
 await p.click('#tailor summary');await p.fill('#job','Python Kubernetes EmployerSecret');
 assert.match(await p.innerText('#missing'),/Kubernetes/);
 await p.click('#practice summary');assert.match(await p.innerText('#questions'),/CSV validation.*agents/);
 await p.check('#profile-confirm');
 assert.equal(await p.inputValue('#edition'),'preserve');
 const kept=await download(p,'#download-md','fictional-resume.md');
 assert.match(kept,/SQL, Excel, Python/);
 assert.doesNotMatch(kept,/Fake project|EmployerSecret|Kubernetes|What did you/);
 await p.selectOption('#edition','focus');
 const md=await download(p,'#download-md','fictional-resume.md');
 assert.match(md,/Example Corp[\s\S]*CSV validation[\s\S]*Python, SQL, Excel[\s\S]*College[\s\S]*Security/);
 assert.doesNotMatch(md,/Fake project|EmployerSecret|Kubernetes|What did you/);
 const audit=await download(p,'#download-evidence','fictional-evidence.json');
 assert.doesNotMatch(audit,/Taylor|EmployerSecret|Saved 40|Example Corp/);
 await p.fill('#experience','Revised role');
 assert.equal(await p.isDisabled('#word'),true);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(external,[]);
 }finally{await p.close()}
});

test('local résumé DOCX excludes external resources and refuses unresolved revisions',async()=>{
 const p=await browser.newPage();
 try{
 p.setDefaultTimeout(2500);await p.goto(base);
 const calls=[];await p.route(/^https?:/,r=>{calls.push(r.request().url());return r.abort()});
 await p.click('#import-profile summary');
 for(const stale of [true,false]){
   const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Experience</w:t></w:r></w:p><w:p><w:r><w:t>Analyst</w:t></w:r>'+(stale?'<w:ins><w:r><w:t>Unapproved</w:t></w:r></w:ins>':'')+'</w:p></w:body></w:document>';
   const file=spawnSync('python',['-c','import sys,zipfile,io; b=io.BytesIO(); z=zipfile.ZipFile(b,"w",zipfile.ZIP_DEFLATED);z.writestr("word/document.xml",sys.stdin.buffer.read());z.writestr("word/_rels/document.xml.rels","https://example.com");z.close();sys.stdout.buffer.write(b.getvalue())'],{input:xml});
   assert.equal(file.status,0);
   await p.setInputFiles('#resume-file',{name:'test.docx',mimeType:'application/octet-stream',buffer:file.stdout});
   if(stale){await waitText(p,'#profile-status','Could not');assert.equal(await p.inputValue('#resume-text'),'')}
   else{await p.click('#apply-profile');assert.equal(await p.inputValue('#experience'),'Analyst')}
 }
 assert.deepEqual(calls,[]);
 }finally{await p.close()}
});

test('job assessment compares original with approved draft without leaking review notes',async()=>{
 const p=await browser.newPage({viewport:{width:360,height:800},acceptDownloads:true});
 try{
 p.setDefaultTimeout(2800);await p.goto(base);await p.click('#sample');await p.click('#prs button');
 await addClaim(p,'implementation','src/csv.mjs','document review','brief');
 await p.click('#import-profile summary');await p.fill('#resume-text','Example Person\nExperience\nReviewed reports\nProjects\nKubernetes');await p.click('#apply-profile');
 await p.click('#tailor summary');await p.fill('#job','Document formatting and Kubernetes');
 await waitText(p,'#transferable','Document quality');
 await waitText(p,'#quality','Kubernetes');
 assert.equal(await p.inputValue('#edition'),'preserve');
 await p.click('#change-review summary');await waitText(p,'#change-list','Kubernetes');
 assert.match(await p.innerText('#release-gate'),/Keep original/);
 assert.match(await p.innerText('#selection'),/Keep original/);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.check('#profile-confirm');
 assert.doesNotMatch(await download(p,'#download-md','fictional-resume.md'),/Kubernetes|Document quality|Transferable|Original résumé/);
 await p.fill('#job','ZZZZ');
 await waitText(p,'#unknown','No recognized');
 assert.doesNotMatch(await p.innerText('#quality'),/Kubernetes/);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }finally{await p.close()}
});

test('targeted summary and confirmed detail survive export and a job change cannot reuse stale results',async()=>{
 const p=await browser.newPage({viewport:{width:360,height:820},acceptDownloads:true});
 try{
 p.setDefaultTimeout(2600);await p.goto(base);await p.click('#sample');await p.click('#prs button');
 await p.selectOption('#file','src/csv.mjs');await p.selectOption('#credit','brief');await p.fill('#topic','inventory reporting');
 await p.check('#confirmed');await p.selectOption('#detail','halt');assert.equal(await p.isChecked('#confirmed'),false);
 const text=await p.innerText('#bullet-preview');assert.match(text,/prior processing history/);
 await p.check('#confirmed');await p.click('#approve');
 await p.click('#details summary');await p.fill('#experience','Managed procurement for a finance team.');
 await p.selectOption('#edition','target');assert.equal(await p.isDisabled('#word'),true);
 await p.click('#tailor summary');await p.fill('#job','Inventory reporting and procurement EmployerSecret');
 await waitText(p,'#resume-preview','Managed procurement');
 const md=await download(p,'#download-md','fictional-resume.md');
 assert.match(md,/## Summary\s+Managed procurement/);assert.ok(md.includes(text));assert.doesNotMatch(md,/EmployerSecret/);
 const a=JSON.parse(await download(p,'#download-evidence','fictional-evidence.json'));
 assert.equal(a.claims[0].evidence.detail,'halt');
 await p.fill('#job','Marine biology');
 assert.equal(await p.isDisabled('#word'),true);
 await waitText(p,'#selection','No relevant');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.selectOption('#edition','all');assert.ok(await p.isEnabled('#word'));
 }finally{await p.close()}
});
test('local project record is reviewed, removable and separated from the document',async()=>{
 const p=await browser.newPage({viewport:{width:360,height:800},acceptDownloads:true});
 try{
 p.setDefaultTimeout(2600);await p.goto(base);
 await p.click('#records summary');
 const file={account:'dev',project:'pilot',revision:'b'.repeat(40),records:[{kind:'tests',ref:'test-42',status:'passed'}]};
 await p.fill('#record-data',JSON.stringify(file));await p.fill('#record-topic','approval controls');await p.selectOption('#record-credit','requirements');
 await p.check('#record-check');await p.check('#record-confirm');
 await p.fill('#record-topic','approval workflows');assert.equal(await p.isChecked('#record-confirm'),false);
 await p.check('#record-check');await p.check('#record-confirm');await p.click('#record-add');
 await waitText(p,'#resume-preview','approval workflows');
 assert.doesNotMatch(await download(p,'#download-md','resume.md'),/test-42|pilot|passed/);
 assert.match(await download(p,'#download-evidence','evidence.json'),/test-42/);
 await p.click('#saved-list button');assert.ok(await p.isDisabled('#word'));
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }finally{await p.close()}
});
test('offline profiles reload as drafts, held profiles and changed selections cannot export',async()=>{
 const p=await browser.newPage({viewport:{width:360,height:850},acceptDownloads:true});
 try{
 p.setDefaultTimeout(3000);await p.goto(base);
 const data={account:'dev',project:'hidden',revision:'c'.repeat(40),records:[{kind:'tests',ref:'run-77',status:'passed'}],report:{ref:'run-77',revision:'c'.repeat(40),passed:8,total:8,failed:0,skipped:0}};
 await p.click('#records summary');await p.fill('#record-data',JSON.stringify(data));await p.fill('#record-topic','agent routing');await p.selectOption('#record-credit','policy');
 await p.check('#record-outcome');await p.check('#record-check');await p.check('#record-confirm');await p.click('#record-add');
 await waitText(p,'#resume-preview','8 of 8');
 await p.click('#profiles summary');
 const pack=JSON.parse(await download(p,'#save-profiles','project-profiles.json'));
 pack.profiles.push({name:'Needs evidence',hold:'source'});
 await p.reload();await p.click('#profiles summary');
 await p.setInputFiles('#profile-file',{name:'p.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))});
 await p.selectOption('#profile-list','0');await waitText(p,'#profile-preview','8 of 8');
 assert.ok(await p.isDisabled('#word'));await p.check('#profile-ok');
 await p.selectOption('#profile-list','1');assert.ok(await p.isDisabled('#use-profile'));assert.ok(!await p.isChecked('#profile-ok'));
 await p.selectOption('#profile-list','0');await p.check('#profile-ok');await p.click('#use-profile');
 const md=await download(p,'#download-md','resume.md');
 assert.match(md,/8 of 8/);assert.doesNotMatch(md,/hidden|run-77|Needs evidence/);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }finally{await p.close()}
});
