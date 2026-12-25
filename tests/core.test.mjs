import {fictionalSample} from '../fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { candidatePRs } from '../core.mjs';
const repo = 'example/csv-tool';
const pr = (number, login, merged_at) => ({number,user:{login},merged_at,title:'Changes',html_url:`https://github.com/${repo}/pull/${number}`,state:'closed'});
test('candidate review includes only their merged PR, never teammate or unmerged work',()=>{
  const actual=candidatePRs([pr(17,'newdev','2026-01-02'),pr(18,'teammate','2026-01-03'),pr(19,'newdev',null)],'NewDev',repo);
  assert.deepEqual(actual.map(p=>p.number),[17]);
});
import { approveClaim } from '../core.mjs';
const context={id:'run-1',repo,username:'newdev',prs:[{number:17,author:'newdev',repo,mergedAt:'2026-01-02',title:'CSV validation',url:`https://github.com/${repo}/pull/17`,files:['src/csv.mjs','tests/csv.test.mjs']}]};
const draft={pr:17,category:'implementation',topic:'CSV input validation',file:'src/csv.mjs',credit:'personal',confirmed:true};
test('approval locks personal contribution to selected merged evidence and blocks unsupported claims',()=>{
  for(const change of [{pr:18},{confirmed:false},{topic:'deployment'},{topic:'40% faster'},{file:'not-in-pr.js'},{category:'tests',file:'src/csv.mjs'}])assert.throws(()=>approveClaim(context,{...draft,...change}));
  const claim=approveClaim(context,draft);
  assert.equal(claim.text,'Implemented CSV input validation.');
  assert.equal(claim.classification,'Candidate-confirmed');
  assert.equal(claim.evidence.pr,17);
});
import { loadCandidate } from '../core.mjs';
const response=(body,status=200,link='')=>({ok:status===200,status,headers:{get:key=>key.toLowerCase()==='link'?link:null},json:async()=>body});
test('public-repository import reads only the selected public GitHub repository and bounds scans',async()=>{
  const visited=[];
  const fetched=await loadCandidate('https://github.com/example/csv-tool','NewDev',async(url,opts)=>{
    visited.push([url,opts]); if(url.endsWith('/example/csv-tool'))return response({full_name:repo,private:false});
    return response([pr(17,'newdev','2026-01-02'),pr(18,'teammate','2026-01-03')]);
  });
  assert.equal(fetched.repo,repo);
  assert.deepEqual(fetched.prs.map(p=>p.number),[17]);
  assert.equal(visited.length,2);
  assert.ok(visited.every(([u,o])=>u.startsWith('https://api.github.com/repos/example/csv-tool')&&o.method==='GET'&&o.credentials==='omit'&&o.signal instanceof AbortSignal));
  await assert.rejects(loadCandidate('https://evil.test/example/csv-tool','newdev',()=>{throw Error('unexpected call');}),/GitHub repository/);
  let calls=0;
  await assert.rejects(loadCandidate(repo,'newdev',async()=>{calls++;return response({full_name:repo,private:true});}),/public/);
  assert.equal(calls,1);
  await assert.rejects(loadCandidate(repo,'newdev',async()=>response({},429)),/rate limit/);
});
import {resumeModel,markdownResume,loadFiles} from '../core.mjs';
test('export rejects unapproved, forged, or stale claims and omits private evidence',()=>{
  const one=approveClaim(context,draft);
  const two=approveClaim(context,{...draft,category:'tests',file:'tests/csv.test.mjs'});
  for(const invalid of [{...one,approved:false},{...one,contextId:'old'},{...one,text:'Deployed the utility.'},{...one,confirmed:false}])assert.throws(()=>resumeModel({name:'Fictional Applicant'},context,[invalid]));
  assert.throws(()=>resumeModel({},context,[]),/approved/);
  const model=resumeModel({name:'Fictional Applicant',role:'Junior Software Developer'},context,[one,two]);
  const markdown=markdownResume(model);
  assert.match(markdown,/# Fictional Applicant/);assert.match(markdown,/- Implemented CSV input validation\./);assert.match(markdown,/- Added automated tests for CSV input validation\./);
  assert.doesNotMatch(markdown,/tests\/csv|PR #18|40%|deploy|candidate-confirmed/i);
});
test('unseen fixture: malformed, unmerged and other-author records cannot become eligible',()=>{
 const records=[{number:31,user:{login:'another-dev'},merged_at:'2026-02-01T00:00:00Z',state:'closed',title:'Parser changes'},{number:32,user:{login:'someone-else'},merged_at:'2026-02-01T00:00:00Z',state:'closed'},{number:33,user:{login:'another-dev'},merged_at:null,state:'closed'},{number:34,user:{login:12},merged_at:'2026-02-01T00:00:00Z',state:'closed'},{number:35,user:{login:'another-dev'},merged_at:'not-a-date',state:'closed'}];
 const unseen=candidatePRs(records,'ANOTHER-DEV','example/parser');
 assert.deepEqual(unseen.map(p=>p.number),[31]);
 const ctx={id:'unseen',repo:'example/parser',username:'another-dev',prs:unseen.map(p=>({...p,files:['src/parser.ts','__tests__/parser.spec.ts']}))};
 assert.throws(()=>approveClaim(ctx,{pr:32,category:'tests',file:'__tests__/parser.spec.ts',topic:'parser behavior',credit:'personal',confirmed:true}));
 const tested=approveClaim(ctx,{pr:31,category:'tests',file:'__tests__/parser.spec.ts',topic:'parser behavior',credit:'personal',confirmed:true});
 assert.equal(tested.text,'Added automated tests for parser behavior.');
});
test('bounded pages, file evidence and rate-limit failures are explicit',async()=>{
 const calls=[];
 const fetched=await loadCandidate(repo,'newdev',async url=>{
  calls.push(url);
  if(url.endsWith('/'+repo))return response({full_name:repo,private:false});
  return response([pr(17,'newdev','2026-01-02')],200,'<https://api.github.com/next>; rel="next"');
 });
 assert.equal(calls.length,3);assert.equal(fetched.limited,true);assert.equal(fetched.prs.length,1);
 const fileResult=await loadFiles(fetched,17,async url=>{
  assert.equal(url,'https://api.github.com/repos/example/csv-tool/pulls/17/files?per_page=100&page=1');
  return response([{filename:'src/csv.mjs'},{filename:'src/csv.mjs'},{filename:null}],200,'<https://api.github.com/next>; rel="next"');
 });
 assert.deepEqual(fileResult,{files:['src/csv.mjs'],limited:true});
 await assert.rejects(loadFiles(fetched,18,()=>{throw Error('unexpected network call');}),/candidate pull request/);
 await assert.rejects(loadCandidate(repo,'newdev',async()=>response({},404)),/unavailable/);
 await assert.rejects(loadCandidate(repo,'newdev',async()=>({ok:false,status:403,headers:{get:()=> '0'}})),/rate limit/);
});
test('fictional exports are marked and evidence classification remains separate',async()=>{
 const {fictionalSample}=await import('../fixtures.mjs');
 const {evidenceReport}=await import('../core.mjs');
 const ctx=fictionalSample(),claim=approveClaim(ctx,draft),model=resumeModel({name:'Fictional Applicant'},ctx,[claim]);
 assert.match(markdownResume(model),/FICTIONAL SAMPLE — NOT FOR SUBMISSION/);
 const ledger=evidenceReport(model);assert.equal(ledger.fictionalSample,true);
 assert.equal(ledger.claims[0].classification,'Candidate-confirmed');assert.equal(ledger.claims[0].evidence.url,'fixture://csv-validation/pull/17');
 assert.equal(ledger.claims[0].evidence.classification,'Repository-supported: PR authorship, merge and changed file');
});

test('local private evidence requires a consistent merged GitHub record and never fetches files',async()=>{
 const core=await import('../core.mjs');
 const row={number:9,url:'https://github.com/team/Hidden/pull/9',state:'MERGED',author:{login:'dev'},mergedAt:'2026-02-01T00:00:00Z',title:'Internal',files:[{path:'secret/a.js'}]};
 assert.equal(typeof core.privateImport,'function');
 const ctx=core.privateImport([row,{...row,number:10,url:row.url.replace('9','10'),author:{login:'other'}}],'DEV');
 assert.equal(ctx.prs.length,1);
 for(const change of [{state:'OPEN'},{author:{login:4}},{mergedAt:'2026-02-30T00:00:00Z'},{url:'https://other.com/team/Hidden/pull/9'},{files:[]},{number:12}]){
   assert.throws(()=>core.privateImport([{...row,...change}],'dev'));
 }
 assert.throws(()=>core.privateImport([row,row],'dev'));
 assert.throws(()=>core.privateImport([row,{...row,number:10,url:'https://github.com/team/Other/pull/10'}],'dev'));
 let requests=0;
 await assert.rejects(core.loadFiles(ctx,9,()=>requests++));assert.equal(requests,0);
 const draft={pr:9,category:'implementation',file:'secret/a.js',topic:'data validation'};
 assert.throws(()=>core.approveClaim(ctx,draft));
 const claim=core.approveClaim(ctx,{...draft,credit:'personal',confirmed:true});
 const model=core.resumeModel({},ctx,[claim]);
 assert.equal(model.project,'Private project');
 assert.doesNotMatch(core.markdownResume(model),/Hidden|secret|Internal|github|dev/);
 assert.match(core.evidenceReport(model).claims[0].evidence.classification,/Local snapshot/);
});

test('discovery combines public owned and contributed repositories without trusting search as evidence',async()=>{
 const {discoverRepositories}=await import('../core.mjs');
 assert.equal(typeof discoverRepositories,'function');
 const calls=[];
 const issue=(repo,login='dev')=>({user:{login},pull_request:{},repository_url:'https://api.github.com/repos/'+repo});
 const fetcher=async(url,options)=>{
   calls.push(url);assert.equal(options.credentials,'omit');assert.equal(options.method,'GET');
   if(url.includes('/users/'))return Response.json([{full_name:'dev/Lib',private:false},{full_name:'dev/Secret',private:true},{full_name:'dev/Fork',private:false}]);
   assert.match(decodeURIComponent(url),/author:dev is:pr is:merged is:public/);
   return Response.json({items:[issue('team/tool'),issue('DEV/lib'),issue('team/tool'),issue('team/other','else'),issue('x/y/z')],incomplete_results:true});
 };
 const result=await discoverRepositories('dev',fetcher);
 assert.deepEqual(result.repos.map(r=>r.toLowerCase()).sort(),['dev/fork','dev/lib','team/tool']);
 assert.equal(result.partial,true);assert.equal(calls.length,2);
 await assert.rejects(discoverRepositories('a&bad',fetcher));assert.equal(calls.length,2);
 const partial=await discoverRepositories('dev',(url,opts)=>url.includes('search/')?new Response('x',{status:429}):fetcher(url,opts));
 assert.equal(partial.partial,true);assert.equal(partial.repos.length,2);
 await assert.rejects(discoverRepositories('dev',()=>Response.json({}, {status:429})),/rate limit/);
});

test('combined résumé rechecks every project and isolates private names, accounts and sample data',async()=>{
 const core=await import('../core.mjs');
 assert.equal(typeof core.combinedResume,'function');
 const entry=(name,mode='private',login='dev')=>{
   const ctx=core.privateImport([{number:9,url:'https://github.com/team/'+name+'/pull/9',state:'MERGED',author:{login},mergedAt:'2026-02-01T00:00:00Z',title:'Internal',files:[{path:'secret/a.js'}]}],login);
   ctx.mode=mode;
   const claim=core.approveClaim(ctx,{pr:9,category:'implementation',file:'secret/a.js',topic:'data validation',credit:'personal',confirmed:true});
   return {ctx,claims:[claim]};
 };
 const a=entry('Tool','live'),b=entry('Hidden'),c=entry('Secret');
 const model=core.combinedResume({name:'A'},[a,b,c]);
 const md=core.markdownResume(model);
 assert.match(md,/team\/Tool/);assert.match(md,/Private project 1/);assert.match(md,/Private project 2/);
 assert.doesNotMatch(md,/Hidden|Secret|secret|github/);assert.equal((md.match(/^## Projects$/gm)||[]).length,1);
 const evidence=core.evidenceReport(model);
 assert.equal(evidence.projects[1].claims[0].evidence.url,b.ctx.prs[0].url);
 assert.throws(()=>core.combinedResume({},[a,entry('tool')]));
 assert.throws(()=>core.combinedResume({},[a,entry('Other','live','other')]));
 assert.throws(()=>core.combinedResume({},[a,entry('Fake','demo')]));
 assert.throws(()=>core.combinedResume({},[a,{ctx:b.ctx,claims:a.claims}]));
 b.ctx.prs[0].files=[];assert.throws(()=>core.combinedResume({},[a,b]));
});

test('drafts use selected file evidence and fixed vocabulary without copying claims or private names',async()=>{
 const core=await import('../core.mjs');
 assert.equal(typeof core.suggestBullet,'function');
 const {fictionalSample}=await import('../fixtures.mjs');
 const ctx=fictionalSample();
 const draft=core.suggestBullet(ctx,17,'tests/csv.test.mjs','personal');
 assert.equal(draft.text,'Added automated tests for CSV input validation.');
 assert.throws(()=>core.approveClaim(ctx,draft),/Confirm/);
 assert.equal(core.suggestBullet(ctx,18,'tests/csv.test.mjs'),null);
 assert.equal(core.suggestBullet(ctx,17,'not-a-file.js'),null);
 ctx.mode='private';ctx.prs[0].title='SecretCorp deployed 40% faster';
 const local=core.suggestBullet(ctx,17,'src/csv.mjs','personal');
 assert.doesNotMatch(local.text,/SecretCorp|deployed|40|faster|src|mjs/);
 assert.doesNotMatch(local.text,/validation/);
});

test('job matching distinguishes résumé text, skill clues and missing terms without mutating claims',async()=>{
 const core=await import('../core.mjs');
 assert.equal(typeof core.jobReview,'function');
 const claims=[{text:'Added automated tests for CSV input validation.',category:'tests',file:'private/customer.mjs'}];
 const result=core.jobReview('Java, JavaScript, Python, C++, SQL. Automated testing and React.',{skills:'SQL, Python'},claims);
 assert.deepEqual(result.matches.sort(),['Automated testing','Python','SQL']);
 assert.ok(result.signals.includes('JavaScript')&&result.signals.includes('Automated testing'));
 assert.deepEqual(result.missing.sort(),['C++','Java','JavaScript','React']);
 assert.doesNotMatch(JSON.stringify(result),/private|customer/);
 assert.equal(core.jobReview('JavaScript and NoSQL',{},[]).missing.join(),'JavaScript');
 assert.deepEqual(core.jobReview('',{},[]).signals,[]);
 assert.equal(claims[0].text,'Added automated tests for CSV input validation.');
});

test('specific topics stay within file and title evidence',async()=>{
 const {suggestBullet}=await import('../core.mjs');
 const ctx=fictionalSample();
 for(const [file,title,expected] of [
  ['test_oauth_readonly.py','Renewable read-only OAuth access','read-only OAuth token renewal'],
  ['practice.js','Bilingual training and offline practice','offline training practice'],
  ['Map.jsx','Add zoom and directinal controls','map zoom controls'],
  ['Search.jsx','Style search bar','search bar styling'],
  ['ui.js','Miscellaneous adjustments',null],
  ['workflowRouter.ts','Route approval events','workflow routing'],
  ['architecture.md','Document automation architecture','automation architecture'],
  ['webhook.py','Verify webhook signatures','webhook signature verification'],
  ['workflow.yml','Unrelated maintenance',null],
  ['search.js','Remove search functionality',null],
  ['package-lock.json','Style search bar',null],
  ['test_queue.py','Add retry handling for queue jobs','queue retries'],
  ['search.css','Update search styles','search styling']
 ]){
  Object.assign(ctx.prs[0],{files:[file],title});
  assert.equal(suggestBullet(ctx,17,file)?.topic??null,expected);
 }
});
test('credit is explicit, candidate-reported and rechecked at export',async()=>{
 const {evidenceReport,jobReview}=await import('../core.mjs');
 const ctx=fictionalSample();
 for(const credit of [undefined,'','constructor','auto'])assert.throws(()=>approveClaim(ctx,{...draft,credit}),/role/);
 for(const [credit,text] of [['personal','Implemented CSV input validation.'],['assisted','Implemented CSV input validation with AI assistance.'],['directed','Directed AI-assisted implementation of CSV input validation.'],['reviewed','Reviewed AI-generated code for CSV input validation.'],['review','Reviewed code for CSV input validation.']]){
  const c=approveClaim(ctx,{...draft,credit});
  assert.equal(c.text,text);
  assert.equal(evidenceReport(resumeModel({},ctx,[c])).claims[0].evidence.candidateRole,credit);
  assert.throws(()=>resumeModel({},ctx,[{...c,credit:credit==='personal'?'reviewed':'personal'}]));
  if(!['personal','assisted'].includes(credit))assert.deepEqual(jobReview('JavaScript',{},[c]).signals.filter(x=>x==='JavaScript'),[]);
 }
});

test('the draft engine waits for credit before suggesting personal wording',async()=>{
 const {suggestBullet}=await import('../core.mjs');
 const ctx=fictionalSample();
 assert.equal(suggestBullet(ctx,17,'src/csv.mjs').text,'');
 assert.equal(suggestBullet(ctx,17,'src/csv.mjs','reviewed').text,'Reviewed AI-generated code for CSV input validation.');
});

const codedRow=()=>({number:28,url:'https://github.com/acme/Hidden/pull/28',state:'MERGED',author:{login:'dev'},mergedAt:'2026-02-01T00:00:00Z',title:'Internal change',files:[
 {path:'projects/Blue/view.js',patch:'@@ -1 +1,3 @@\n-old()\n+const voice = player.getVoices().find(v => v.localService)\n+player.speak(message)\n+// privateNeedle'},
 {path:'projects/Green/test_session.py',patch:'@@ -0,0 +1,2 @@\n+def test_refresh_renews_token(self):\n+def test_revoked_refresh_stops(self):'},
 {path:'projects/Blue/map.jsx',patch:'@@ -1 +1 @@\n-old()\n+map.addControl(new mapboxgl.NavigationControl());'}]});
test('only added statements supply fixed topics and raw patches stay out of state',async()=>{
 const core=await import('../core.mjs'),row=codedRow(),ctx=core.privateImport([row],'dev');
 const topics=row.files.map(f=>core.suggestBullet(ctx,28,f.path)?.topic);
 assert.deepEqual(topics,['local speech playback','token renewal and revoked access','Mapbox navigation controls']);
 assert.doesNotMatch(JSON.stringify(ctx),/privateNeedle|getVoices/);
 for(const patch of ['@@ -1 +1 @@\n-map.addControl(new mapboxgl.NavigationControl());\n+other()','+map.addControl(new mapboxgl.NavigationControl());','@@ -0,0 +1 @@\n+// map.addControl(new mapboxgl.NavigationControl());','@@ -0,0 +1 @@\n+map.addControl(new mapboxgl.NavigationControl());'+' '.repeat(66000)]){
  const input={...row,files:[{path:'src/app.js',patch}]};
  assert.equal(core.suggestBullet(core.privateImport([input],'dev'),28,'src/app.js'),null);
 }
});
test('orchestration roles describe the decision, never automatic implementation credit',async()=>{
 const core=await import('../core.mjs');
 for(const [credit,verb] of [['architecture','Designed'],['requirements','Defined'],['coordination','Coordinated'],['validation','Validated'],['decisions','Made technical decisions']]){
  const c=approveClaim(context,{...draft,credit});
  assert.ok(c.text.startsWith(verb));assert.match(c.text,/AI/);assert.doesNotMatch(c.text,/Implemented/);
  assert.deepEqual(core.jobReview('JavaScript',{},[c]).signals,[]);
  assert.throws(()=>approveClaim(context,{...draft,credit,confirmed:false}));
 }
});
test('separate app roots group within a single validated repository and stay anonymous',async()=>{
 const core=await import('../core.mjs'),row=codedRow(),ctx=core.privateImport([row],'dev');
 const claims=row.files.map((f,i)=>approveClaim(ctx,{...draft,pr:28,file:f.path,topic:['local speech playback','token renewal and revoked access','Mapbox navigation controls'][i]}));
 const model=core.combinedResume({},[{ctx,claims}]);
 assert.deepEqual(model.projects.map(p=>[p.project,p.claims.length]),[['Private project 1',2],['Private project 2',1]]);
 assert.doesNotMatch(core.markdownResume(model),/Hidden|Blue|Green|privateNeedle/);
 assert.equal(core.evidenceReport(model).projects[0].claims[0].evidence.basis,'Added lines in local snapshot');
 assert.throws(()=>core.combinedResume({},[{ctx,claims:[{...claims[0],file:row.files[2].path}]}]));
 assert.throws(()=>core.combinedResume({},[{ctx,claims},{ctx,claims}]));
});

test('optional snapshot reads only selected merged PRs and selected patches',async()=>{
 const {snapshot}=await import('../snapshot.mjs');
 const requests=[];
 const read=endpoint=>{
  requests.push(endpoint);
  if(endpoint==='user')return {login:'dev'};
  if(endpoint.endsWith('/28'))return {number:28,html_url:'https://github.com/acme/Hidden/pull/28',user:{login:'dev'},title:'Example',merged_at:'2026-02-01T00:00:00Z',state:'closed',changed_files:2};
  if(endpoint.endsWith('/files?per_page=100'))return [{filename:'apps/a/main.js',patch:'@@ -0,0 +1 @@\n+map.addControl(new mapboxgl.NavigationControl());'},{filename:'other.js',patch:'keepOut'}];
  throw Error('unexpected request');
 };
 const json=snapshot('acme/Hidden',['28:apps/a/main.js'],read);
 assert.doesNotMatch(json,/keepOut|other.js/);
 assert.equal(requests.length,3);
 const core=await import('../core.mjs');
 const ctx=core.privateImport(JSON.parse(json),'dev');
 assert.equal(core.suggestBullet(ctx,28,'apps/a/main.js').topic,'Mapbox navigation controls');
 for(const bad of ['../oops','a/b/c','--help'])assert.throws(()=>snapshot(bad,['28:apps/a/main.js'],read));
 assert.throws(()=>snapshot('acme/Hidden',['28:missing.js'],read));
 assert.throws(()=>snapshot('acme/Hidden',['28:apps/a/main.js'],e=>e==='user'?{login:'someone'}:read(e)));
});

const portfolioRow=()=>({...codedRow(),baseRefName:'feature',files:[
 {path:'projects/Alpha/checkpoint.md',patch:'@@ -0,0 +1,3 @@\n+Implemented transactional request tracking to prevent duplicate assignments.\n+12 tests passed.\n+4 tests failed.'},
 {path:'services/Beta/worker.py',patch:'@@ -0,0 +1 @@\n+    db = sqlite3.connect(path)'},
 {path:'jobs/router/CONTEXT.md',patch:'@@ -0,0 +1 @@\n+Multi-agent orchestration with approval gates. secretNeedle'}]});
test('portfolio discovers context and inventory separately and ranks without annexing unrelated files',async()=>{
 const core=await import('../core.mjs'),ctx=core.privateImport([portfolioRow()],'dev');
 const list=core.portfolio(ctx,'Python SQLite',{paths:['tools/Example/README.md','apps/Unclaimed/package.json','services/Beta/README.md']});
 assert.equal(list[0].root,'services/Beta');
 assert.deepEqual(list[0].matches,['Python','SQLite']);
 assert.equal(list.find(x=>x.root==='apps/Unclaimed').files.length,0);
 assert.ok(list.some(x=>x.root==='tools/Example'));
 assert.ok(list.some(x=>x.root==='jobs/router'));
 assert.equal(core.suggestBullet(ctx,28,'apps/Unclaimed/package.json','personal'),null);
 assert.throws(()=>core.combinedResume({},[{ctx,claims:[]}]));
});
test('checkpoint results stay private, bounded and labeled. Documentation cannot claim implementation',async()=>{
 const core=await import('../core.mjs'),row=portfolioRow(),ctx=core.privateImport([row],'dev');
 const d=core.suggestBullet(ctx,28,row.files[0].path,'brief');
 assert.equal(d.topic,'duplicate request prevention');
 assert.equal(d.category,'documentation');
 assert.equal(d.text,'Defined requirements for duplicate request prevention, directed AI agents and reviewed the results.');
 assert.throws(()=>core.approveClaim(ctx,{...d,category:'implementation',credit:'personal',confirmed:true}));
 const c=core.approveClaim(ctx,{...d,confirmed:true,verification:'review'});
 assert.equal(c.evidence.reported,'12 tests passed');
 assert.equal(c.evidence.verification,'review');
 assert.equal(c.evidence.target,'feature');
 assert.doesNotMatch(core.markdownResume(core.resumeModel({},ctx,[c])),/12|feature|Alpha/);
 assert.throws(()=>core.approveClaim(ctx,{...d,confirmed:true,verification:'anything'}));
 assert.doesNotMatch(JSON.stringify(ctx),/secretNeedle/);
 for(const line of ['-12 tests passed.','+Not verified: 12 tests passed.','+12 tests passed but 2 failed.','+0 tests passed.','+Expected 12 tests passed.']){
   const file={path:'apps/z/checkpoint.md',patch:'@@ -1 +1 @@\n'+line};
   const other=core.privateImport([{...row,files:[file]}],'dev');
   assert.ok(!other.prs[0].findings?.get(file.path)?.reported);
 }
});
test('public project tree is bounded, respects truncation and never queries private contexts',async()=>{
 const core=await import('../core.mjs');let calls=0;
 const request=async url=>{calls++;assert.ok(url.endsWith('/git/trees/HEAD?recursive=1'));return new Response(JSON.stringify({truncated:true,tree:[{path:'apps/A/package.json',type:'blob'},{path:'bad',type:'tree'}]}))};
 await assert.rejects(core.scanTree({mode:'private',repo:'fake/secret'},request));
 assert.equal(calls,0);
 assert.deepEqual(await core.scanTree({mode:'live',repo:'demo/public'},request),{paths:['apps/A/package.json'],partial:true});
});

test('mixed checkpoint paragraphs report only explicit successful outcomes and distinguish branch targets',async()=>{
 const core=await import('../core.mjs'),row=portfolioRow(),f=row.files[0];
 f.patch='@@ -0,0 +1 @@\n+Baseline passed 4 tests. Initial tests failed. After implementation 11 Python cases, JavaScript syntax, voice and billing simulations, cache checks and 80 embedded browser checkpoints passed.';
 const ctx=core.privateImport([row],'dev');
 assert.equal(ctx.prs[0].findings.get(f.path)?.reported,'11 Python cases and 80 embedded browser checkpoints passed');
 assert.equal(core.candidatePRs([{number:2,state:'closed',user:{login:'dev'},merged_at:row.mergedAt,base:{ref:'staging'}}],'dev','a/b')[0].target,'staging');
});
test('private portfolio inventory keeps paths separate from claim eligibility',async()=>{
 const {snapshot}=await import('../snapshot.mjs');
 const read=url=>url==='user'?{login:'dev'}:url.endsWith('recursive=1')?{tree:[{type:'blob',path:'apps/Other/README.md'}]}:url.includes('/files?')?[{filename:'apps/One/ui.js'}]:{number:1,user:{login:'dev'},state:'closed',title:'Task',base:{ref:'staging'},merged_at:'2026-01-01T00:00:00Z',html_url:'https://github.com/a/b/pull/1'};
 const json=JSON.parse(snapshot('a/b',['--portfolio','1:apps/One/ui.js'],read));
 const core=await import('../core.mjs'),ctx=core.privateImport(json,'dev');
 assert.equal(ctx.prs[0].target,'staging');
 assert.equal(core.portfolio(ctx).length,2);
 assert.throws(()=>core.privateImport({...json,repo:'c/d'},'dev'));
});
test('workflow receipts require the exact public PR and revision and preserve other outcomes',async()=>{
 const core=await import('../core.mjs'),sha='a'.repeat(40);
 const ctx={...context,mode:'live',prs:[{...context.prs[0],head:sha}]};
 const run={head_sha:sha,id:1,event:'pull_request',status:'completed',conclusion:'success',repository:{full_name:repo},pull_requests:[{number:17}]};
 let requests=0;
 const fetcher=async url=>{
  requests++;assert.ok(url.includes('head_sha='+sha));
  return new Response(JSON.stringify({total_count:5,workflow_runs:[run,{...run,id:2,conclusion:'failure'},{...run,id:3,head_sha:'b'.repeat(40)},{...run,id:4,pull_requests:[{number:18}]},{...run,id:5,repository:{full_name:'other/org'}}]}));
 };
 await assert.rejects(core.workflowSummary({...ctx,mode:'private'},17,fetcher));
 assert.equal(requests,0);
 const result=await core.workflowSummary(ctx,17,fetcher);
 assert.equal(result,'1 successful, 1 other · GitHub Actions');
 assert.equal(requests,1);
});
test('receipt parsing handles test reports from different languages and rejects ambiguous totals',async()=>{
 const core=await import('../core.mjs');
 for(const [line,want] of [['22 JavaScript tests and 6 integration checks passed.','22 JavaScript tests and 6 integration checks passed'],['9/10 tests passed.',''],['18 tests passed. 3 failed.',''],['8 tests passed.','8 tests passed']]){
   let row=portfolioRow();row.files[0].patch='@@ -0,0 +1 @@\n+'+line;
   assert.equal(core.privateImport([row],'dev').prs[0].findings.get(row.files[0].path)?.reported||'',want);
 }
});
test('pending verification cannot be paired with confirmed outcome review',()=>{
 for(const credit of ['brief','validation'])assert.throws(()=>approveClaim(context,{...draft,credit,verification:'pending'}),/review/i);
});

test('focused résumé ranks confirmed topics, limits repetition and checks even omitted files',async()=>{
 const core=await import('../core.mjs');
 const files=Array.from({length:11},(_,i)=>({path:'apps/group'+Math.max(0,i-3)+'/file'+i+'.js'}));
 const ctx=core.privateImport([{number:1,url:'https://github.com/team/hidden/pull/1',state:'MERGED',author:{login:'dev'},mergedAt:'2026-01-01T00:00:00Z',title:'Hidden',files}],'dev');
 const claims=files.map(({path},i)=>core.approveClaim(ctx,{pr:1,category:'implementation',file:path,topic:['CSV parsing','CSV parsing','form validation','data routing'][i]|| (i===10?'AI dispatch':'file handling '+String.fromCharCode(65+i)),credit:'reviewed',confirmed:true}));
 const build=()=>core.combinedResume({experience:'Work'},[{ctx,claims}],{focus:true,job:'AI'});
 const m=build();
 assert.equal(m.projects[0].project,'Private project 8');
 assert.equal(m.projects.length,7);
 assert.deepEqual(m.projects[1].claims.map(c=>c.topic),['CSV parsing','form validation']);
 assert.equal(m.claims.length,8);
 assert.equal(core.combinedResume({},[{ctx,claims}]).claims.length,11);
 assert.doesNotMatch(core.markdownResume(m),/data routing|hidden|group0/);
 assert.equal(core.evidenceReport(m).projects[0].claims[0].evidence.candidateRole,'reviewed');
 const repeated=core.combinedResume({},[{ctx,claims:[claims[4],core.approveClaim(ctx,{...claims[5],topic:claims[4].topic})]}],{focus:true});
 assert.equal(repeated.claims.length,1);
 assert.equal(repeated.total,2);
 claims[3]={...claims[3],approved:false};
 assert.throws(build,/unapproved/);
});

test('import separates self-reported history from old projects and catches unsupported assertions',async()=>{
 const core=await import('../core.mjs');
 const p=core.readProfile('Taylor Example\nDeveloper\nt@example.org\nSummary\nAnalyst\nFeatured project\nOld claim\nWork Experience\nExample Corp\nSaved 40%\nSelected AI and Automation Projects\nImplemented everything\nEducation\nBA\nCertifications\nSecurity+\nTechnical skills\nExcel');
 assert.equal(p.experience,'Example Corp\nSaved 40%');
 assert.equal(p.certifications,'Security+');
 assert.equal(p.contact,'t@example.org');
 assert.doesNotMatch(JSON.stringify(p),/Old claim|Implemented/);
 assert.throws(()=>core.readProfile('Unstructured text'));
 assert.throws(()=>core.readProfile('Experience\n'+'a'.repeat(4001)));
 assert.match(core.profileWarnings(p).join(' '),/40%/);
 assert.match(core.profileWarnings({summary:'Sole owner and deployed to production'}).join(' '),/Sole owner/);
 assert.deepEqual(core.jobReview('Power Apps, Security+, Azure',p,[]).missing,['Azure','Power Apps']);
});
test('job tailoring orders existing skills only and interview questions respect the confirmed role',async()=>{
 const c=await import('../core.mjs');
 const p=c.readProfile('Skills\nSQL, Excel, Python\nEducation\nSchool');
 assert.equal(c.tailorSkills(p.skills,'Python and Kubernetes'),'Python, SQL, Excel');
 assert.equal(c.tailorSkills(p.skills,''),p.skills);
 assert.equal(c.tailorSkills('Data   Python, SQL\nOffice   Excel','Excel'),'Office   Excel\nData   Python, SQL');
 const claim={credit:'brief',topic:'CSV checks',verification:'review'};
 assert.match(c.interviewPrompt(claim),/CSV checks.*agents.*review/i);
 assert.match(c.interviewPrompt({...claim,credit:'review',verification:'pending'}),/review.*unverified/i);
});

test('preserve experience ending in projects and keep grouped skills intact',async()=>{
 const {readProfile,tailorSkills}=await import('../core.mjs');
 const p=readProfile('Experience\nManaged ten projects\nReviewed designs\nPortfolio Projects\nOld claim\nSkills\nSQL (joins, views), Python');
 assert.equal(p.experience,'Managed ten projects\nReviewed designs');
 assert.equal(tailorSkills(p.skills,'Python, SQL'),p.skills);
 assert.throws(()=>readProfile('FICTIONAL SAMPLE — NOT FOR SUBMISSION\nSummary\nDemo'),/fictional/i);
});

test('focused editions resolve ties consistently and match tasks beyond literal words',async()=>{
 const core=await import('../core.mjs');
 const files=['alpha','beta','gamma'].map(root=>({path:'apps/'+root+'/main.js'}));
 const ctx=core.privateImport([{number:1,url:'https://github.com/team/hidden/pull/1',state:'MERGED',author:{login:'dev'},mergedAt:'2026-01-01T00:00:00Z',title:'Updates',files}],'dev');
 const claims=files.map(({path},i)=>approveClaim(ctx,{...draft,pr:1,file:path,topic:['training materials','document review','inventory reporting'][i],credit:'brief'}));
 const run=(list,job)=>core.combinedResume({},[{ctx,claims:list}],{focus:true,job});
 for(const [job,expected] of [['AI training for editing slides and checking formatting',1],['Analyze procurement and logistics processes',2],['Run a workshop for trainees',0]]){
  const a=run(claims,job),b=run([...claims].reverse(),job);
  assert.equal(a.claims[0].topic,claims[expected].topic);
  assert.equal(core.markdownResume(a),core.markdownResume(b));
  assert.deepEqual(core.evidenceReport(a),core.evidenceReport(b));
  assert.equal(a.claims[0].evidence.file,files[expected].path);
 }
 assert.equal(new Set(claims.map(c=>c.text.split(' ')[0])).size,3);
 for(const c of claims)assert.match(c.text,/AI agents/i);
});
test('qualification review keeps adjacent, unsubstantiated and missing requirements separate',async()=>{
 const {qualificationReview,compareResume}=await import('../core.mjs');
 const claims=[approveClaim(context,{...draft,topic:'document review',credit:'brief'})];
 const model={person:{experience:'Designed procurement workflows',skills:'Excel'},claims};
 const job='Procurement, spreadsheet formulas, document formatting, Kubernetes, 5 years of experience';
 const q=qualificationReview(job,model);
 assert.deepEqual(q.demonstrated,['Process controls']);
 assert.ok(q.transferable.includes('Spreadsheet analysis')&&q.transferable.includes('Document quality'));
 assert.ok(q.missing.includes('Kubernetes'));
 assert.ok(q.unknown.length);
 assert.ok(qualificationReview('XYZ-specific expertise',model).unknown.length);
 const comparison=compareResume(job,'Kubernetes and Excel',model);
 assert.ok(comparison.lost.includes('Kubernetes'));
 assert.ok(comparison.gained.includes('Process controls'));
 assert.ok(!qualificationReview('Python',{person:{experience:'No Python experience'},claims:[]}).demonstrated.length);
});

test('comparison distinguishes related wording from explicit additions and notices lost context',async()=>{
 const c=await import('../core.mjs');
 const cl=approveClaim(context,{...draft,credit:'brief',topic:'stopping duplicate reporting'});
 assert.match(cl.text,/^Required .*directed AI agents.*reviewed/);
 const model={person:{experience:'Reviewed reports'},claims:[cl]};
 const diff=c.compareResume('Grading model output and explaining your reasoning','Reviewed 80 records for consistency',model);
 assert.deepEqual(diff.gained,[]);
 assert.equal(diff.omittedNumbers,1);
 assert.ok(!c.qualificationReview('Explain your reasoning',model).demonstrated.includes('Reasoning and consistency'));
 assert.deepEqual(c.qualificationReview('No Python required',model).missing,[]);
});

test('targeted edition keeps relevant projects, preserves accomplishments and never copies requirements',async()=>{
 const c=await import('../core.mjs');
 const files=['apps/a/main.js','apps/b/main.js','apps/c/main.js'].map(path=>({path}));
 const ctx=c.privateImport([{number:1,url:'https://github.com/team/private/pull/1',state:'MERGED',author:{login:'dev'},mergedAt:'2026-01-01T00:00:00Z',title:'Work',files}],'dev');
 const claims=files.map(({path},i)=>approveClaim(ctx,{...draft,pr:1,file:path,topic:['spoken instructions','inventory reporting','document review'][i]}));
 const p={experience:'Built dashboards in Excel.\nManaged procurement across 25 sites.\nDesigned training materials.',summary:'Reviewed 15 projects. Worked on internal systems.'};
 const run=(job,arr=claims)=>c.combinedResume(p,[{ctx,claims:arr}],{targeted:true,job});
 const m=run('Procurement and logistics. EmployerSecret needs 80% savings');
 assert.deepEqual(m.claims.map(x=>x.topic),['inventory reporting']);
 assert.equal(m.person.experience,p.experience);
 assert.match(m.person.summary,/Managed procurement across 25 sites/);
 assert.match(m.person.summary,/Reviewed 15 projects/);
 assert.doesNotMatch(c.markdownResume(m),/EmployerSecret|80%|spoken instructions/);
 assert.equal(c.markdownResume(m),c.markdownResume(run('Procurement and logistics',[...claims].reverse())));
 assert.equal(c.evidenceReport(m).claims.length,1);
 assert.equal(run('Instructional design and workshops').claims[0].topic,'spoken instructions');
 assert.throws(()=>run('Marine biology and oceanography'),/No relevant/);
 assert.throws(()=>run('Procurement',[...claims,{...claims[0],approved:false}]),/unapproved/);
});
test('context sentences require confirmation, role fit and a compatible check',async()=>{
 const c=await import('../core.mjs');
 const d={...draft,credit:'brief',topic:'inventory reporting',detail:'halt',verification:'review'};
 const claim=approveClaim(context,d);
 assert.match(claim.text,/stop.*history/i);
 assert.equal(claim.evidence.detail,'halt');
 for(const change of [{credit:'review'},{confirmed:false},{detail:'boosted 30%'},{topic:'video playback'},{detail:'matched',verification:'pending'}])assert.throws(()=>approveClaim(context,{...d,...change}));
 const verified=approveClaim(context,{...d,detail:'matched',verification:'readback'});
 assert.match(verified.text,/saved result matched/i);
 assert.throws(()=>approveClaim(context,{...d,detail:'matched',verification:'review'}));
 assert.throws(()=>c.resumeModel({},context,[{...verified,detail:'halt'}]));
});
test('targeted selection rejects generic overlap and keeps complete source-only summary facts',async()=>{
 const c=await import('../core.mjs');
 const claim=approveClaim(context,{...draft,topic:'data validation'});
 const person={experience:'Built dashboards in Excel.',summary:'Community volunteer. Managed 10 projects.'};
 const run=job=>c.combinedResume(person,[{ctx:context,claims:[claim]}],{targeted:true,job});
 assert.throws(()=>run('Gather marine data for research'),/No relevant/);
 const out=run('Excel and data validation');
 assert.match(out.person.summary,/Community volunteer/);
 assert.match(out.person.summary,/10 projects/);
 assert.equal(out.person.experience,person.experience);
 assert.doesNotMatch(out.person.summary,/Built dashboards in Excel/);
 assert.match(out.person.summary,/Excel/);
});
test('a short role heading outweighs incidental tasks in a long posting',async()=>{
 const c=await import('../core.mjs');
 const claims=['document review and evidence checks','spoken instructions','inventory reporting','financial reconciliation'].map(topic=>approveClaim(context,{...draft,topic}));
 const lead=job=>c.combinedResume({},[{ctx:context,claims}],{job,targeted:true}).claims[0].topic;
 assert.equal(lead('Instructional Designer\nDevelop workshops and review document formatting for completeness. Check evidence.'),'spoken instructions');
 assert.equal(lead('Inventory Coordinator\nUse Excel for financial reconciliation, logistics and incomplete records.'),'inventory reporting');
});

test('targeted output omits weak secondary matches behind a strong lead',async()=>{
 const c=await import('../core.mjs');
 const claims=['financial reconciliation','inventory reporting'].map(topic=>approveClaim(context,{...draft,topic}));
 const m=c.combinedResume({},[{ctx:context,claims}],{targeted:true,job:'Inventory Planner\nPlan inventory and track supply chain activity in spreadsheets.'});
 assert.equal(m.claims.length,1);
 assert.equal(m.approvedProjects[0].claims.length,2);
});

test('learning and development is a training function, distinct from machine learning',async()=>{
 const c=await import('../core.mjs');
 const claims=['inventory reporting','offline training'].map(topic=>approveClaim(context,{...draft,topic}));
 const lead=job=>c.combinedResume({},[{ctx:context,claims}],{targeted:true,job}).claims[0].topic;
 assert.equal(lead('Learning & Development Specialist\nTrack operations, logistics and workshops in Excel.'),'offline training');
 assert.throws(()=>lead('Machine Learning Engineer\nBuild model infrastructure.'),/No relevant/);
});

test('employee training in a title beats the client industry without promoting AI training boilerplate',async()=>{
 const c=await import('../core.mjs');
 const claims=['financial reconciliation','offline training','document review'].map(topic=>approveClaim(context,{...draft,topic}));
 const lead=job=>c.combinedResume({},[{ctx:context,claims}],{targeted:true,job}).claims[0].topic;
 assert.equal(lead('Training Lead\nCoach staff at a financial services company.'),'offline training');
 assert.equal(lead('AI Training\nReview document formatting.'),'document review');
});

test('payment operations with settlement duties prioritizes reconciliation over generic process controls',async()=>{
 const c=await import('../core.mjs');
 const claims=['inventory reporting','financial reconciliation'].map(topic=>approveClaim(context,{...draft,topic}));
 const run=job=>c.combinedResume({},[{ctx:context,claims}],{targeted:true,job}).claims[0].topic;
 assert.equal(run('Payment Operations Analyst\nManage payment settlements, processes and Excel.'),'financial reconciliation');
 assert.equal(run('Inventory Planner\nTrack shipment processes for a payment company.'),'inventory reporting');
});
test('AI workflow duties match approved routing and evaluation topics without implying model authorship',async()=>{
 const c=await import('../core.mjs');
 const claims=['inventory reporting','agent routing and approval rules','document review and evidence checks'].map(topic=>approveClaim(context,{...draft,topic,credit:'brief'}));
 const run=job=>c.combinedResume({},[{ctx:context,claims}],{targeted:true,job}).claims[0].topic;
 assert.equal(run('AI Solutions Architect\nOrchestrate agents and design human in the loop workflows. Improve processes.'),claims[1].topic);
 assert.equal(run('AI Quality Analyst\nEvaluate LLM responses for factual accuracy. Track operations.'),claims[2].topic);
});
test('a shared tool does not erase the confirmed project focus or agent role',async()=>{
 const c=await import('../core.mjs');
 const claims=['inventory reporting','financial reconciliation'].map(topic=>approveClaim(context,{...draft,topic,credit:'brief'}));
 const runs=claims.map(claim=>c.combinedResume({experience:'Built dashboards in Excel.'},[{ctx:context,claims:[claim]}],{targeted:true,job:claim.topic+' in Excel'}));
 assert.notEqual(runs[0].person.summary,runs[1].person.summary);
 for(const [i,m] of runs.entries()){assert.ok(m.person.summary.includes(claims[i].topic));assert.match(m.person.summary,/AI agents/)}
});
test('long targeted experience keeps a single project with skills on page two',async()=>{
 const c=await import('../core.mjs');
 const claim=approveClaim(context,draft);
 const run=n=>c.resumeSections(c.combinedResume({experience:'Reviewed source data. '.repeat(n),skills:'Excel'},[{ctx:context,claims:[claim]}],{targeted:true,job:'CSV validation'})).find(s=>s.groups);
 assert.ok(run(70).page);assert.ok(!run(1).page);
});
test('agent-led training and routing use distinct review wording before approval',()=>{
 const [a,b]=['offline training','agent routing'].map(topic=>approveClaim(context,{...draft,topic,credit:'brief'}).text);
 assert.notEqual(a.split(' ')[0],b.split(' ')[0]);
 for(const t of [a,b]){assert.match(t,/AI agents/);assert.match(t,/review|check/i);assert.match(t,/requirements/)}
});
test('targeted summaries omit unrelated process metrics for model evaluation and highlight governance for architecture',async()=>{
 const c=await import('../core.mjs');
 const claim=approveClaim(context,{...draft,topic:'document review and evidence checks',credit:'brief'});
 const person={experience:'Reduced procurement delays by 25% through approval workflows.\nManaged access permissions and audit controls for internal sites.'};
 const run=job=>c.combinedResume(person,[{ctx:context,claims:[claim]}],{targeted:true,job}).person;
 const qa=run('LLM Evaluation Analyst\nReview model responses, improve processes and document results.');
 assert.doesNotMatch(qa.summary,/procurement/);assert.match(qa.experience,/25%/);
 const arch=run('AI Solutions Architect\nDesign governance for document processing and workflows.');
 assert.match(arch.summary,/access permissions/);
});
test('targeted portfolio ranks the requested responsibility among nine approved projects without dropping the rest',async()=>{
 const c=await import('../core.mjs');
 const topics=['agent routing','agent routing','approval gates','offline practice','inventory reporting','financial reconciliation','document review','agent routing','alert deduplication'];
 const row=portfolioRow();row.files=topics.map((_,i)=>({path:'apps/p'+i+'/task.js'}));
 const ctx=c.privateImport([row],'dev');
 const claims=topics.map((topic,i)=>approveClaim(ctx,{...draft,pr:28,file:row.files[i].path,credit:i===1?'architecture':i===7?'validation':'review',topic}));
 const run=(job,arr=claims)=>c.combinedResume({},[{ctx,claims:arr}],{targeted:true,job});
 const architecture='AI Automation Architect\nDesign multi-agent handoffs and orchestrate workers.';
 assert.equal(run(architecture).claims[0].credit,'architecture');
 assert.equal(run('Validate agent routing').claims[0].credit,'validation');
 assert.equal(run('Human oversight\nRequire sign-off before executing actions.').claims[0].topic,'approval gates');
 assert.equal(run('Prevent duplicate notifications').claims[0].topic,'alert deduplication');
 assert.throws(()=>run('Design unrelated ocean charts'),/No relevant/);
 assert.equal(c.markdownResume(run(architecture)),c.markdownResume(run(architecture,[...claims].reverse())));
 assert.equal(c.combinedResume({},[{ctx,claims}]).projects.length,9);
});
test('an existing introduction and work example leave the project wording to its confirmed bullet',async()=>{
 const c=await import('../core.mjs');
 const claim=approveClaim(context,{...draft,topic:'agent routing',credit:'brief'});
 const m=c.combinedResume({summary:'Operations analyst.',experience:'Managed delivery workflows across five offices.'},[{ctx:context,claims:[claim]}],{targeted:true,job:'Agent routing and workflows'});
 assert.equal(m.person.summary,'Operations analyst. Managed delivery workflows across five offices.');
 assert.equal(c.markdownResume(m).split('agent routing').length,2);
 assert.equal(c.evidenceReport(m).claims[0].text,claim.text);
});
test('specific campaign quality duties outweigh incidental operations in a marketing title',async()=>{
 const c=await import('../core.mjs');
 const claims=['inventory reporting','campaign quality checks'].map(topic=>approveClaim(context,{...draft,topic,credit:'brief'}));
 const run=job=>c.combinedResume({},[{ctx:context,claims}],{targeted:true,job}).claims[0].topic;
 assert.equal(run('Marketing Operations Manager\nAutomate campaign QA and review campaign results.'),'campaign quality checks');
 assert.equal(run('Inventory Operations Manager\nManage inventory and coordinate with marketing.'),'inventory reporting');
});
test('payment and enablement roles choose different supported work examples without echoing project bullets',async()=>{
 const c=await import('../core.mjs');
 const claims=['offline training','financial reconciliation'].map(topic=>approveClaim(context,{...draft,topic,credit:'brief'}));
 const p={summary:'Operations analyst.',experience:'Managed workflow automation for general operations.\nReviewed financial reporting and settlement records.\nDeveloped training materials for regional workshops.'};
 const run=job=>c.combinedResume(p,[{ctx:context,claims}],{targeted:true,job}).person.summary;
 assert.match(run('Payments Operations\nImprove workflow automation for payments.'),/settlement records/);
 assert.match(run('AI Enablement Partner\nRun training workshops and workflow automation.'),/training materials/);
});

const records={account:'dev',project:'sandbox',revision:'a'.repeat(40),records:[
 {kind:'deployment',ref:'deploy-42',status:'succeeded'},
 {kind:'tests',ref:'run-45',status:'passed'},
 {kind:'checkpoint',ref:'review-55',status:'accepted'}]};
const reviewRecord={topic:'approval workflows',credit:'brief',confirmed:true,checked:true,verification:'review'};
test('project records stay private and require matching revision, source review and separate candidate credit',async()=>{
 const c=await import('../core.mjs');
 const ctx=c.recordImport(records);
 const claim=c.approveClaim(ctx,reviewRecord);
 const m=c.combinedResume({},[{ctx,claims:[claim]}]);
 assert.match(c.markdownResume(m),/approval workflows/);
 assert.doesNotMatch(c.markdownResume(m),/sandbox|deploy-42|succeeded|passed|review-55/);
 const e=c.evidenceReport(m).claims[0].evidence;
 assert.match(e.basis,/deploy-42.*run-45.*review-55/);
 assert.match(e.classification,/unverified/);
 assert.equal(e.candidateRole,'brief');assert.equal(e.pr,undefined);
 for(const edit of [{credit:'personal'},{credit:'assisted'},{checked:false},{confirmed:false},{topic:'shipped 50 releases'},{verification:'pending'}])assert.throws(()=>c.approveClaim(ctx,{...reviewRecord,...edit}));
 assert.throws(()=>c.resumeModel({},ctx,[{...claim,text:'Made unsupported changes'}]));
 assert.throws(()=>c.resumeModel({},ctx,[{...claim,evidence:{...e,basis:'verified'}}]));
 for(const edit of [{revision:'latest'},{records:[]},{records:[records.records[0],records.records[0]]},{records:[{...records.records[0],status:'failed'}]},{records:[{...records.records[1],revision:'b'.repeat(40)}]},{records:[{...records.records[1],ref:'https://bad.example'}]}])assert.throws(()=>c.recordImport({...records,...edit}));
});
test('restricted original wording retains a supported scope without importing adjacent impact or personal authorship',async()=>{
 const c=await import('../core.mjs');
 const topic='offline practice';
 const original='Set requirements for offline practice. Wrote every line and tripled speed.';
 assert.equal(c.originalScope(original,topic,'brief'),'Set requirements for offline practice.');
 assert.equal(c.originalScope(original,'payment processing','brief'),'');
 assert.equal(c.originalScope(original,topic,'personal'),'');
 const x=approveClaim(context,{...draft,topic,credit:'brief',scope:c.originalScope(original,topic,'brief')});
 assert.match(x.text,/^Set requirements for offline practice\. Directed AI agents/);
 assert.doesNotMatch(x.text,/tripled|every line/);
 assert.throws(()=>approveClaim(context,{...x,scope:original}));
 assert.throws(()=>approveClaim(context,{...x,topic:'a different topic'}));
});
test('quality comparison scores coverage on one denominator and withholds a recommendation after loss',async()=>{
 const c=await import('../core.mjs');
 const m=c.resumeModel({experience:'Used Excel and Python.'},context,[approveClaim(context,draft)]);
 const q=c.compareResume('Excel and Python','Used Excel to save 20%.',m);
 assert.deepEqual(q.coverage,[1,2,2]);assert.equal(q.verdict,'Review omissions');
 assert.equal(c.compareResume('Excel and Python','Used Excel.',m).verdict,'Coverage improved');
 assert.equal(c.compareResume('Whale watching','Used Excel.',m).verdict,'Insufficient comparison');
});
test('approved stop rules can reuse the matching sentence while keeping later claims out',async()=>{
 const c=await import('../core.mjs');
 const topic='stopping order imports when history is incomplete';
 const first='Directed agents to halt order imports if history was incomplete.';
 const scope=c.originalScope(first+' Shipped to 900 stores.',topic,'brief');
 assert.equal(scope,first);
 const claim=approveClaim(context,{...draft,topic,credit:'brief',scope});
 assert.match(claim.text,/^Directed agents to halt order imports if history was incomplete\. /);
 assert.match(claim.text,/AI|AI-assisted/);assert.doesNotMatch(claim.text,/900|stores/);
 assert.equal(c.originalScope(first,'stopping order imports when history is complete','brief'),'');
 assert.throws(()=>approveClaim(context,{...claim,scope:first+' Shipped to 900 stores.'}));
});

test('preserve keeps reviewed fields and every approved claim, prioritizing hands-on evidence',async()=>{
 const c=await import('../core.mjs');
 const topics=['document review','offline practice','data validation','inventory reporting','document review'];
 const claims=topics.map((topic,i)=>approveClaim(context,{...draft,topic,credit:i===4?'assisted':'brief'}));
 const person={summary:'Original introduction. Second sentence.',experience:'Cut processing time by 20%.',skills:'Excel, Python'};
 const m=c.combinedResume(person,[{ctx:context,claims}],{preserve:true,job:'Implement document review with Python'});
 assert.equal(m.claims.length,5);assert.equal(m.claims[0].credit,'assisted');
 for(const key of Object.keys(person))assert.equal(m.person[key],person[key]);
 assert.equal(c.projectFit(m.claims[0],'Implement document review'),'Direct');
 assert.equal(c.projectFit(claims[0],'Implement document review'),'Transferable');
 assert.equal(c.projectFit(claims[1],'Implement document review'),'No clear match');
 assert.equal(c.projectFit(claims[0],'Define requirements for document review'),'Direct');
 assert.equal(c.evidenceReport(m).claims.length,5);
});
test('a matching second sentence can survive while unsupported outcomes are excluded',async()=>{
 const c=await import('../core.mjs'),topic='offline practice';
 const narrative='Set requirements for offline practice. Specified that practice must work without a network connection.';
 const scope=c.originalScope(narrative+' Improved speed by 40%.',topic,'brief');
 assert.equal(scope,narrative);
 const claim=approveClaim(context,{...draft,topic,credit:'brief',scope,verification:'review'});
 assert.ok(claim.text.includes(narrative));assert.match(claim.text,/AI agents/);
 assert.throws(()=>approveClaim(context,{...claim,scope:narrative+' Owned production.'}));
 assert.equal(c.originalScope(narrative,'access controls','brief'),'');
});
test('side by side accounts for duplicate, changed, removed and new lines and blocks misplaced numbers',async()=>{
 const c=await import('../core.mjs');
 const model=c.resumeModel({experience:'Reviewed billing records.\nSaved 20% on shipping.\nNew assignment.'},context,[approveClaim(context,draft)]);
 const d=c.compareResume('CSV','Reviewed billing records.\nReviewed billing records.\nSaved 20% on staffing.\nLegacy work.',model);
 assert.equal(d.omittedNumbers,0);assert.equal(d.gate,'Keep original');
 assert.ok(d.changes.some(x=>x.kind==='Rewritten'&&x.before.includes('staffing')&&x.after.includes('shipping')));
 assert.ok(d.changes.some(x=>x.kind==='Removed'&&x.before==='Reviewed billing records.'));
 assert.ok(d.changes.some(x=>x.kind==='Added'&&x.after==='New assignment.'));
 assert.equal(c.compareResume('CSV','New assignment.',model).gate,'Review draft');
 assert.equal(c.compareResume('CSV','New assignment.\nImplemented CSV input validation.',model).gate,'Keep original');
});
test('enablement and campaign duties outrank incidental document tasks in a preserved portfolio',async()=>{
 const c=await import('../core.mjs');
 const claims=['offline practice and spoken instructions','document review and evidence checks','campaign quality checks'].map(topic=>approveClaim(context,{...draft,topic,credit:'brief'}));
 const run=job=>c.combinedResume({},[{ctx:context,claims}],{preserve:true,job}).claims[0].topic;
 assert.equal(run('AI Enablement Partner\nDeliver training workshops, check documents and model outputs.'),claims[0].topic);
 assert.equal(run('GTM Analyst\nSupport marketing operations and review documents for factual accuracy.'),claims[2].topic);
});
test('incidental requirements in an architecture job cannot elevate a documentation review to direct work',async()=>{
 const c=await import('../core.mjs');
 const brief=approveClaim(context,{...draft,topic:'document review and evidence checks',credit:'brief'});
 const job='AI System Architect\nOrchestrate agents, write documents and assess business requirements.';
 assert.equal(c.projectFit(brief,job),'Transferable');
 const design=approveClaim(context,{...draft,topic:'agent routing',credit:'architecture'});
 assert.equal(c.projectFit(design,'AI Architect\nDesign agent routing.'),'Direct');
});

test('profile replay requires an exact source and fresh confirmation and cannot import an approval',async()=>{
 const c=await import('../core.mjs');
 const pack=c.projectProfiles([{ctx:context,claims:[approveClaim(context,draft)]}]);
 const [profile]=c.readProfiles(JSON.parse(JSON.stringify(pack)));
 assert.ok(!('confirmed' in profile)&&!('approved' in profile));
 assert.throws(()=>c.reuseProfile(profile,context,false));
 for(const patch of [{username:'else'},{repo:'other/team'},{prs:[]},{prs:[{...context.prs[0],mergedAt:'2026-02-01'}]},{prs:[{...context.prs[0],files:[]}]}])
  assert.throws(()=>c.reuseProfile(profile,{...context,...patch},true));
 assert.throws(()=>c.readProfiles({...pack,profiles:[{...profile,approved:true}]}));
 assert.throws(()=>c.reuseProfile({name:'Blocked',hold:'source'},context,true));
 const rebuilt=c.reuseProfile(profile,context,true);
 assert.equal(rebuilt.claims[0].text,approveClaim(context,draft).text);
 assert.throws(()=>c.projectProfiles([{ctx:{...context,mode:'demo'},claims:[approveClaim(context,draft)]}]));
});
test('reported test outcomes require a matching revision and a complete report with no skipped or failed cases',async()=>{
 const c=await import('../core.mjs');
 const report={revision:records.revision,ref:'run-45',passed:23,total:23,failed:0,skipped:0};
 const input={...records,report};
 const ctx=c.recordImport(input);
 const withResult={...reviewRecord,outcome:true,detail:'gate'};
 const claim=c.approveClaim(ctx,withResult);
 assert.match(claim.text,/human approval.*23 of 23/);
 assert.doesNotMatch(claim.text,/deploy-42|run-45|I ran/);
 assert.doesNotMatch(c.approveClaim(ctx,reviewRecord).text,/23/);
 assert.equal(claim.evidence.testRef,'run-45');
 for(const change of [{revision:'c'.repeat(40)},{ref:'other'},{passed:24},{failed:1},{skipped:1},{total:0},{total:23.5}])assert.throws(()=>c.recordImport({...records,report:{...report,...change}}));
 assert.throws(()=>c.approveClaim(c.recordImport(records),withResult));
 const [profile]=c.readProfiles(c.projectProfiles([{ctx,claims:[claim]}]));
 assert.equal(c.reuseProfile(profile,null,true).claims[0].text,claim.text);
 assert.throws(()=>c.resumeModel({},ctx,[{...claim,outcome:false}]));
});
test('routing decisions and supervision remain separate from architecture and implementation',async()=>{
 const c=await import('../core.mjs'),ctx=c.recordImport(records);
 const claim=approveClaim(ctx,{...reviewRecord,credit:'policy',topic:'agent routing and approval rules'});
 assert.match(claim.text,/routing.*reviewed/i);
 assert.doesNotMatch(claim.text,/built|implemented|designed the architecture/i);
 assert.equal(c.projectFit(claim,'AI Architect\nDesign agent routing and approval rules.'),'Transferable');
 assert.equal(c.projectFit(claim,'Define agent routing and approval rules'),'Direct');
 assert.throws(()=>approveClaim(ctx,{...reviewRecord,credit:'policy',topic:'sales charts'}));
});
test('an unrelated suggestion cannot imply a routing pilot or fabricate an export decision',async()=>{
 const c=await import('../core.mjs');
 assert.equal(c.suggestBullet(context,17,'src/csv.mjs','policy'),null);
 const ctx=c.recordImport(records);
 const draft={...reviewRecord,topic:'evidence review for resume automation',detail:'credit'};
 assert.match(c.approveClaim(ctx,draft).text,/confirm their role before export/);
 assert.throws(()=>c.approveClaim(ctx,{...draft,topic:'shipping updates'}));
});
test('service folders and confirmed constraints produce specific, bounded credit',async()=>{
 const c=await import('../core.mjs');
 assert.equal(c.appRoot('archive/scripts/tools/main.py'),'archive/scripts/tools');
 assert.equal(c.appRoot('projects/demo/services/parser/lib.js'),'projects/demo/services/parser');
 const ctx=c.recordImport({...records,report:{revision:records.revision,ref:'run-45',passed:23,total:23,failed:0,skipped:0}});
 const claim=c.approveClaim(ctx,{...reviewRecord,topic:'candidate review',detail:'credit',outcome:true});
 assert.match(claim.text,/^Required candidates to confirm their role before export\. Directed AI agents.*candidate review.*reviewed.*report shows 23 of 23 checks passed\.$/);
});
