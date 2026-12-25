import {wordResume} from './word.mjs';
import {profileText} from './profile.mjs';
import {readProfiles,projectProfiles,recordNarrative,reuseProfile,projectFit,withScope,recordImport,originalScope,contextOptions,reviewedBullet,taskMatchesForLead,compareResume,qualificationReview,readProfile,profileWarnings,interviewPrompt,resumeSections,workflowSummary,portfolio,scanTree,appRoot,bulletText,suggestBullet,jobReview,privateImport,loadCandidate,loadFiles,approveClaim,combinedResume,discoverRepositories,markdownResume,evidenceReport} from './core.mjs';
import {fictionalSample} from './fixtures.mjs';
const $=id=>document.getElementById(id);
const fields=['name','role','contact','summary','skills','experience','education','certifications'];
let context=null, claims=[], imported=0, reviewing=0, selected=null, busy=false;
const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
function status(id,message='',error=false){$(id).textContent=message;$(id).classList.toggle('error',error);}
function person(){return Object.fromEntries(fields.map(id=>[id,$(id).value]));}
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
function setDark(dark){
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('theme').setAttribute('aria-pressed',String(dark));
}
setDark(systemTheme.matches);
$('theme').addEventListener('click',()=>setDark(document.documentElement.dataset.theme!=='dark'));

function chooseSource(local){
  $('private-panel').hidden=!local;
  $('public-panel').hidden=local;
  $('private-mode').setAttribute('aria-pressed',String(local));
  $('public-mode').setAttribute('aria-pressed',String(!local));
}
$('public-mode').addEventListener('click',()=>chooseSource(false));
$('private-mode').addEventListener('click',()=>chooseSource(true));
const saved=[];
function checkAccount(login){
  if(saved.length&&login.trim().toLowerCase()!==saved[0].ctx.username.toLowerCase())throw Error('Use the same GitHub username for every project.');
}
function checkProject(ctx){
  checkAccount(ctx.username);
  if(saved.some(entry=>entry.ctx.repo.toLowerCase()===ctx.repo.toLowerCase()))throw Error('This project is already included. Choose a different repository.');
}
let discovery=0;
function resetDiscovery(){
  discovery++;$('discover').disabled=false;$('choices').hidden=true;
  $('suggestions').replaceChildren();status('discovery-status');
}
$('username').addEventListener('input',resetDiscovery);
$('discover').addEventListener('click',async()=>{
  resetDiscovery();
  const token=discovery;
  const login=$('username').value;
  $('discover').disabled=true;status('discovery-status','Finding public repositories…');
  try{
    checkAccount(login);
    const {repos,partial}=await discoverRepositories(login);
    if(token!==discovery)return;
    $('choices').hidden=!repos.length;
    $('suggestions').append(new Option('Choose a repository',''),...repos.map(name=>new Option(name,name)));
    const message=repos.length?repos.length+' public '+(repos.length===1?'repository':'repositories')+' found. Select one or enter a name below.':'No public matches found. Enter a repository manually or use a private file.';
    status('discovery-status',(partial?'Partial results. ':'')+message);
  }catch(error){if(token===discovery)status('discovery-status',error.message,true);}
  finally{if(token===discovery)$('discover').disabled=false;}
});
$('suggestions').addEventListener('change',()=>{
  const repo=$('suggestions').value;
  if(repo===$('repo').value)return;
  if(context||busy)invalidate();
  $('repo').value=repo;
});
$('repo').addEventListener('input',()=>{$('suggestions').value='';});
const roleHelp=$('role-help').textContent;
function clearReview(){$('verification').value='unspecified';$('followup').hidden=true;status('change-source');status('role-help',roleHelp);$('credit').value='';$('category').value='implementation';$('draft-box').hidden=true;status('suggestion');status('bullet-preview');$('selected-pr').replaceChildren();reviewing++;selected=null;$('review-panel').hidden=true;$('confirmed').checked=false;$('topic').value='';$('file').replaceChildren();status('review-status');status('file-status');$('approve').disabled=true;}
function invalidate(message=''){$('private-notice').hidden=true;imported++;busy=false;context=null;claims=[];showPortfolio();clearReview();$('pr-search').value='';renderPRs();$('sample-banner').hidden=true;$('load').disabled=false;status('import-status',message);renderClaims();}
const groupKey=file=>appRoot(file)||'@shared';
const currentProject=()=>$('project-list').value;
function showPortfolio(){
  const ctx=context;
  $('portfolio').hidden=!ctx;
  if(!ctx){
    $('project-list').replaceChildren();$('project-evidence').replaceChildren();
    status('project-note');status('scan-status');return;
  }
  const job=$('job').value.trim(),prior=currentProject();
  const groups=portfolio(ctx,job);
  const list=$('project-list');
  list.replaceChildren(new Option('All projects',''));
  for(const g of groups){
    const count=g.files.length;
    const suffix=!count?'Inventory only':job?g.matches.length+' matching terms':count+' file '+(count===1?'change':'changes');
    list.append(new Option((g.root||'Repository-wide work')+' · '+suffix,g.root||'@shared'));
  }
  list.value=prior;
  if(list.selectedIndex===-1)list.selectedIndex=0;
  const remaining=ctx.prs.filter(p=>!p.files).length;
  $('scan').hidden=ctx.mode!=='live'||(!remaining&&!!ctx.inventory);
  $('scan').disabled=!!ctx.scanning;
  $('scan').textContent=ctx.inventory?'Scan next pull requests':'Scan public projects';
  const scope=ctx.inventory?(ctx.inventory.partial?'Partial file tree. ':'Default branch file tree. '):'Imported changes only. ';
  const approvedRoots=new Set(claims.map(c=>appRoot(c.file)));
  const inventoryOnly=groups.filter(g=>!g.files.length).length;
  const coverage=approvedRoots.size+' group'+(approvedRoots.size===1?'':'s')+' with approved work. '+inventoryOnly+' inventory only. ';
  status('project-note',scope+groups.length+' groups. '+coverage+(remaining?remaining+' pull requests awaiting file review. ':'')+(job?'Ranked by distinct matching terms. ':'')+'Folder and skill hints do not prove personal work.');
  const box=$('project-evidence');box.replaceChildren();
  const group=groups.find(g=>(g.root||'@shared')===list.value);
  if(!group){
    if(job&&groups[0]?.matches.length)box.append(node('strong','Top match · '+(groups[0].root||'Repository-wide work')),node('p',groups[0].matches.join(', ')));
    return;
  }
  if(!group.files.length){
    box.append(node('p','Inventory only. No matching contribution is loaded for this folder.'));return;
  }
  if(job)box.append(node('strong',group.matches.join(', ')||'No matching terms'));
  if(group.markers)box.append(node('p',group.markers+' documentation or manifest files found.'));
  if(group.tags.length)box.append(node('p','Project signals · '+group.tags.join(', ')));
  const seen=new Set();
  for(const item of group.files){
    const detail=[item.topic,item.reported&&'Reported · '+item.reported].filter(Boolean).join(' · ');
    if(!detail||seen.has(detail))continue;
    seen.add(detail);box.append(node('p','#'+item.pr+' · '+detail));
    if(seen.size===5)break;
  }
}
$('rank-job').addEventListener('click',()=>{$('tailor').open=true;$('job').focus()});
$('project-list').addEventListener('change',()=>{
  clearReview();$('pr-search').value='';showPortfolio();renderPRs();
});
function applyFiles(pr,result){
  if(!pr.files)Object.assign(pr,{files:result.files,codeTopics:result.codeTopics,findings:result.findings,fileLimited:result.limited});
}
$('scan').addEventListener('click',async()=>{
  const ctx=context;
  if(ctx?.mode!=='live'||ctx.scanning)return;
  ctx.scanning=true;$('scan').disabled=true;
  status('scan-status','Reading the public file tree and up to eight eligible changes…');
  try{
    if(!ctx.inventory)ctx.inventory=await scanTree(ctx);
    for(const pr of ctx.prs.filter(p=>!p.files).slice(0,8)){
      if(ctx!==context)return;
      const result=await loadFiles(ctx,pr.number);
      if(ctx!==context)return;
      applyFiles(pr,result);
    }
    if(ctx===context)status('scan-status','Scan complete for this batch.');
  }catch(error){if(ctx===context)status('scan-status',error.message,true)}
  finally{ctx.scanning=false;if(ctx===context){showPortfolio();renderPRs()}}
});

function showImport(ctx){
  checkProject(ctx);
  chooseSource(ctx.mode==='private');context=ctx;claims=[];$('sample-banner').hidden=ctx.mode!=='demo';
  $('private-notice').hidden=ctx.mode!=='private';
  const limit=ctx.mode==='private'?' Local file only. Earlier work and some files may be missing.':ctx.limited?' Scan limited to the first 200 closed PRs; older contributions may be missing.':'';
  status('import-status',ctx.prs.length?ctx.prs.length+' eligible merged '+(ctx.prs.length===1?'pull request':'pull requests')+' found.'+limit:'No eligible merged pull requests in the scanned records.'+limit+' Nothing will be invented; try another public repository.');
  showPortfolio();renderPRs();
  renderClaims();
}
function renderPRs(){
  const root=currentProject();
  const all=(context?.prs??[]).filter(pr=>!root||pr.files?.some(f=>groupKey(f)===root));
  const query=$('pr-search').value.trim().toLowerCase();
  const number=/^#?([0-9]+)$/.exec(query);
  const matches=all.filter(pr=>number?pr.number===Number(number[1]):pr.title.toLowerCase().includes(query));
  $('search-panel').hidden=!all.length;
  $('clear-search').disabled=!$('pr-search').value;
  status('search-status',matches.length+' of '+all.length+' shown'+(matches.length?'':'. No matches. Try another title or PR number.'));
  $('prs').replaceChildren();
  for(const pr of matches){
    const row=node('div',undefined,'pr'), info=node('div'), title=node('strong',pr.title);
    info.append(title,node('small','#'+pr.number+' · @'+pr.author+' · merged '+pr.mergedAt.slice(0,10)));
    const review=node('button','Review','secondary');review.type='button';review.setAttribute('aria-label','Review PR '+pr.number);review.addEventListener('click',()=>selectPR(pr.number));row.append(info,review);$('prs').append(row);
  }
}
$('pr-search').addEventListener('input',renderPRs);
$('clear-search').addEventListener('click',()=>{
  $('pr-search').value='';
  renderPRs();
  $('pr-search').focus();
});
$('import-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const repo=$('repo').value,username=$('username').value;
  invalidate();busy=true;$('load').disabled=true;status('import-status','Reading public GitHub metadata…');
  const revision=imported;
  try{checkAccount(username);const ctx=await loadCandidate(repo,username);if(revision===imported)showImport(ctx);}
  catch(error){if(revision===imported)status('import-status',error.message,true);}
  finally{if(revision===imported){busy=false;$('load').disabled=false;}}
});
for(const id of ['repo','username'])$(id).addEventListener('input',()=>{if(context||busy)invalidate('Repository or username changed. Review and approve new evidence before export.');});
$('sample').addEventListener('click',()=>{resetDiscovery();invalidate();const ctx=fictionalSample();$('repo').value=ctx.repo;$('username').value=ctx.username;showImport(ctx);});
$('private-user').addEventListener('input',()=>{
  $('private-file').disabled=!$('private-user').value.trim();
  if(context?.mode==='private'||busy)invalidate('Account changed. Import the file again.');
});
$('private-file').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(!file)return;
  event.target.value='';
  resetDiscovery();invalidate('Reading local evidence…');
  $('repo').value='';$('username').value='';
  const revision=imported;
  busy=true;
  try{
    if(file.size>2*1024*1024)throw Error('File too large.');
    const text=await file.text();
    if(revision!==imported)return;
    const ctx=privateImport(JSON.parse(text),$('private-user').value);
    try{showImport(ctx);}catch(err){status('import-status',err.message,true);}
  }catch{
    if(revision===imported)status('import-status','Cannot import this file. Check the login, merged records, export format and 2 MiB limit.',true);
  }finally{if(revision===imported)busy=false;}
});
async function selectPR(number){
  if(!context)return;
  const ctx=context,pr=ctx.prs.find(p=>p.number===number);if(!pr)return;
  clearReview();const rev=reviewing;selected=number;$('review-panel').hidden=false;
  $('selected-pr').replaceChildren(node('strong',pr.title),node('p','PR #'+number+' · authored by @'+pr.author+' · merged '+pr.mergedAt.slice(0,10),'help'));
  if(ctx.mode==='live'){const a=node('a','View public pull request');a.href=pr.url;a.target='_blank';a.rel='noopener noreferrer';$('selected-pr').append(a);}
  else if(ctx.mode==='private')$('selected-pr').append(node('p','Local snapshot · '+ctx.repo+' · Unverified','help'));
  else $('selected-pr').append(node('p','Fictional example','help'));
  if(ctx.mode==='live'&&/^[a-f0-9]{40}$/.test(pr.head)){
    const check=node('button','Check GitHub Actions','secondary'),result=node('p',pr.workflow||'','help');
    check.type='button';check.id='workflow-check';result.id='workflow-result';result.setAttribute('role','status');
    check.hidden=!!pr.workflow||claims.some(c=>c.pr===number);
    check.addEventListener('click',async()=>{
      check.disabled=true;
      try{
        const receipt=await workflowSummary(ctx,number);
        if(context!==ctx||rev!==reviewing||claims.some(c=>c.pr===number))return;
        pr.workflow=receipt;result.textContent=receipt+' · This checks run status only.';check.hidden=true;previewDraft();
      }catch(error){result.textContent=error.message}
      finally{check.disabled=false}
    });
    $('selected-pr').append(check,result);
  }
  status('file-status','Reading changed-file evidence…');
  try{
    if(!pr.files){const result=await loadFiles(ctx,number);if(rev!==reviewing||context!==ctx)return;applyFiles(pr,result);showPortfolio();}
    if(rev!==reviewing||context!==ctx)return;
    $('file').append(new Option('Choose a changed file',''));
    for(const f of pr.files)if(!currentProject()||groupKey(f)===currentProject())$('file').append(new Option(f,f));
    const visibleCount=$('file').options.length-1;
    status('file-status',visibleCount?visibleCount+' changed '+(visibleCount===1?'file':'files')+' available.'+(pr.fileLimited?' Only the first 100 changed files are shown.':''):'No usable changed-file evidence. This PR cannot support a claim.');
    $('approve').disabled=!pr.files.length;reviewSelection();
    $('review-panel').scrollIntoView({block:'nearest'});
  }catch(error){if(rev===reviewing&&context===ctx)status('file-status',error.message,true);}
}
function previewDraft(event){
  $('confirmed').checked=false;
  status('review-status');
  const topic=$('topic').value.trim().replace(/\s+/g,' ');
  const credit=$('credit').value,verification=$('verification').value,detail=$('detail');
  if(event?.target!==detail){
    const options=Object.entries(contextOptions(topic,credit,verification));
    detail.replaceChildren(new Option('No extra statement',''),...options.map(([value,text])=>new Option(text,value)));
    $('detail-box').hidden=!options.length;
  }
  const scope=originalScope(originalText,topic,credit);
  if(event?.target!==$('reuse-scope'))$('reuse-scope').checked=false;
  $('scope-box').hidden=!scope||!!detail.value;
  $('scope-label').textContent='Keep original wording · '+scope;
  try{status('bullet-preview',$('reuse-scope').checked&&scope?withScope('',scope,credit,topic):topic&&credit?reviewedBullet(credit,$('category').value,topic,verification,detail.value):'')}catch(e){status('bullet-preview',e.message,true)}
}
function selectedDraft(){return suggestBullet(context,selected,$('file').value,$('credit').value);}
function refreshSuggestion(){
  const credit=$('credit').value;
  const file=$('file').value;
  const root=appRoot(file);
  const hint=selectedDraft();
  const draft=credit&&hint;
  const pr=context?.prs.find(p=>p.number===selected);
  const finding=pr?.findings?.get(file);
  const match=pr?.codeTopics?.get(file)||finding?.topic;
  const doc=/\.(md|rst|txt)$/i.test(file);
  if(doc)$('category').value='documentation';
  $('category').disabled=doc;
  $('followup').hidden=!credit||!file;
  $('verification').value='unspecified';
  $('followup-label').textContent=['coordination','brief','directed','requirements'].includes(credit)?'How did you check the agents’ work?':credit==='reviewed'||credit==='review'?'What did your review include?':'How did you check this change?';
  const basis=hint&&match===hint.topic?(doc?'Project record suggests ':'Added lines suggest ')+match+'.':hint?'Suggested from filename and pull request title.':'No matching pattern. Enter a topic yourself.';
  const group=root?'Separate project section for '+root+'. ':'';
    const result=finding?.reported?' Record reports '+finding.reported+'. Verify independently.':'';
  const target=pr?.target?' Merge target · '+pr.target+'.':' Merge target unknown.';
  status('change-source',file?group+basis+result+target:'');
  $('draft-box').hidden=!draft;
  status('suggestion',draft?.text||'');
  status('role-help',credit&&!draft?'Enter the specific task below. The file and title give too little detail for a suggestion.':roleHelp);
  previewDraft();
}
function resetCredit(){
  $('credit').value='';
  $('category').value='implementation';
  $('topic').value='';
  refreshSuggestion();
}
$('file').addEventListener('change',resetCredit);
$('credit').addEventListener('change',refreshSuggestion);
for(const id of ['category','topic','verification','detail','reuse-scope'])$(id).addEventListener('input',previewDraft);
$('use-draft').addEventListener('click',()=>{
  const draft=selectedDraft();if(!draft||!$('credit').value)return;
  $('category').value=draft.category;
  $('topic').value=draft.topic;
  previewDraft();$('topic').focus();
});
$('review-form').addEventListener('submit',event=>{
  event.preventDefault();
  try{
    const claim=approveClaim(context,{scope:$('reuse-scope').checked?originalScope(originalText,$('topic').value.trim(),$('credit').value):'',detail:$('detail').value,verification:$('verification').value,credit:$('credit').value,pr:selected,file:$('file').value,category:$('category').value,topic:$('topic').value,confirmed:$('confirmed').checked});
    if(claims.some(c=>appRoot(c.file)===appRoot(claim.file)&&c.text.toLowerCase()===claim.text.toLowerCase()))throw Error('That contribution has already been approved.');
    claims.push(claim);if($('workflow-check'))$('workflow-check').hidden=true;resetCredit();status('review-status','Contribution approved.');renderClaims();
  }catch(error){status('review-status',error.message,true);}
});
let profiles=[],profileLoad=0;
function reviewSelection(){
  $('profile-ok').checked=false;$('profile-ok').disabled=true;$('use-profile').disabled=true;
  status('profile-preview');status('profile-source');
  const profile=profiles[$('profile-list').value];
  if(!profile)return;
  if(profile.hold){status('profile-preview',profile.hold==='role'?'On hold · Confirm the specific responsibility first.':'On hold · A matching source is still needed.');return}
  try{
    if(context?.mode==='demo')throw Error('Leave the fictional sample to use profiles.');
    const p=profile;
    if(p.record){
      const ctx=recordImport(p.record);checkProject(ctx);
      status('profile-source',ctx.revision+' · '+ctx.basis+' · Local records are unverified.');
      status('profile-preview',recordNarrative(ctx,p));
    }else{
      status('profile-source',p.repo+' · PR #'+p.pr+' · '+p.file);
      const row=context?.prs.find(r=>r.number===p.pr);
      if(!row||context.repo!==p.repo||context.username!==p.account||row.mergedAt!==p.mergedAt||!row.files?.includes(p.file))
        throw Error('Load the matching repository and changed file first.');
      if(p.scope&&originalScope(originalText,p.topic,p.credit)!==p.scope)throw Error('Load the original résumé to match this wording.');
      status('profile-preview',withScope(reviewedBullet(p.credit,p.category,p.topic,p.verification,p.detail),p.scope,p.credit,p.topic));
    }
    $('profile-ok').disabled=false;
  }catch(e){status('profile-preview',e.message,true)}
}
$('profile-file').addEventListener('change',async e=>{
  const file=e.target.files[0],rev=++profileLoad;
  e.target.value='';profiles=[];$('profile-list').replaceChildren();reviewSelection();status('profiles-status');
  if(!file)return;
  try{
    if(file.size>524288)throw Error('Profile file exceeds 512 KiB.');
    const data=await file.text();if(rev!==profileLoad)return;
    profiles=readProfiles(JSON.parse(data));
    $('profile-list').replaceChildren(new Option('Choose a project',''),...profiles.map((p,i)=>new Option(p.name+(p.hold?' · On hold':' · '+p.topic),String(i))));
    status('profiles-status',profiles.length+' loaded. Review each project before reuse.');
  }catch(err){if(rev===profileLoad)status('profiles-status',err instanceof SyntaxError?'Invalid JSON.':err.message,true)}
});
$('profile-list').addEventListener('change',reviewSelection);
$('profile-ok').addEventListener('change',()=>{$('use-profile').disabled=!$('profile-ok').checked});
$('use-profile').addEventListener('click',()=>{
  try{
    if(context?.mode==='demo'||$('profile-ok').disabled)throw Error('Review a project first.');
    const item=reuseProfile(profiles[$('profile-list').value],context,$('profile-ok').checked,originalText);
    if(item.ctx===context){
      const c=item.claims[0];
      if(claims.some(old=>old.text===c.text&&appRoot(old.file)===appRoot(c.file)))throw Error('Already approved.');
      claims.push(c);
    }else{
      checkProject(item.ctx);
      if(context&&context.username.toLowerCase()!==item.ctx.username.toLowerCase())throw Error('Use the same account.');
      combinedResume({},[...saved,item,...(claims.length?[{ctx:context,claims}]:[])]);
      saved.push(item);
    }
    $('profile-list').value='';renderClaims();status('profiles-status','Added after review.');
  }catch(e){status('profiles-status',e.message,true)}
});
$('save-profiles').addEventListener('click',()=>{
  try{
    const entries=claims.length?[...saved,{ctx:context,claims}]:saved;
    download('project-profiles.json',JSON.stringify(projectProfiles(entries),null,2),'application/json');
    status('profiles-status','Saved approved drafts and source references only. Keep this file private.');
  }catch(e){status('profiles-status',e.message,true)}
});
function reviewRecord(add=false){
  const check=$('record-check').checked,confirm=$('record-confirm').checked;
  $('record-add').disabled=true;
  status('record-preview');status('record-status');
  try{
    const ctx=recordImport(JSON.parse($('record-data').value));
    checkProject(ctx);
    if(context?.mode==='demo')throw Error('Leave the sample before reviewing private records.');
    if(context&&context.username.toLowerCase()!==ctx.username.toLowerCase())throw Error('Use the same GitHub username.');
    const credit=$('record-credit').value,topic=$('record-topic').value.trim();
    if(!credit||!topic)throw Error('Choose a role and enter a technical topic.');
    const draft={credit,topic,detail:$('record-detail').value,outcome:$('record-outcome').checked,checked:check,confirmed:confirm,verification:'review'};
    status('record-preview',recordNarrative(ctx,draft));
    status('record-status','Local records · unverified. Confirm the source and role to include this project.');
    if(!check||!confirm)return;
    const claim=approveClaim(ctx,draft);
    $('record-add').disabled=false;
    if(!add)return;
    const item={ctx,claims:[claim]};
    combinedResume(person(),[...saved,item,...(claims.length?[{ctx:context,claims}]:[])]);
    saved.push(item);
    for(const key of ['record-data','record-topic','record-credit'])$(key).value='';
    $('record-outcome').checked=$('record-check').checked=$('record-confirm').checked=false;
    $('record-detail').replaceChildren(new Option('No extra statement',''));
    $('record-add').disabled=true;status('record-preview');
    status('record-status','Added privately. Your role is candidate-confirmed.');renderClaims();
  }catch(e){status('record-status','Insufficient evidence. '+(e instanceof SyntaxError?'Check the JSON format.':e.message),true)}
}
$('records').addEventListener('input',e=>{
  if(['record-topic','record-credit','record-data'].includes(e.target.id)){
    $('record-outcome').checked=false;
    const options=contextOptions($('record-topic').value,$('record-credit').value,'review');
    $('record-detail').replaceChildren(new Option('No extra statement',''),...Object.entries(options).map(([k,v])=>new Option(v,k)));
  }
  if(!['record-check','record-confirm'].includes(e.target.id))$('record-check').checked=$('record-confirm').checked=false;
  reviewRecord();
});
$('record-add').addEventListener('click',()=>reviewRecord(true));
function addCurrent(){
  if(!claims.length||context.mode==='demo')return;
  combinedResume(person(),[...saved,{ctx:context,claims}]);
  saved.push({ctx:context,claims});
  const local=context.mode==='private';
  $('repo').value='';$('suggestions').value='';
  if(local){resetDiscovery();$('username').value='';}
  invalidate('Project kept in this résumé. Choose another repository or file.');
  chooseSource(local);
  document.querySelector('.modes').scrollIntoView({block:'start'});
}
$('add-project').addEventListener('click',addCurrent);
function renderSaved(){
  $('saved').hidden=!saved.length;
  $('sample').disabled=!!saved.length;
  $('saved-list').replaceChildren();
  $('same-account').textContent=saved.length?'Continue as @'+saved[0].ctx.username+'. Projects stay in this tab until you reload.':'';
  saved.forEach(({ctx,claims:items},index)=>{
    const row=node('div',undefined,'claim'),info=node('div');
    info.append(node('strong',ctx.repo),node('small',(ctx.mode==='private'?'Private file · ':'Public · ')+items.length+' approved'));
    if(ctx.revision)info.append(node('small',items[0].text),node('small','Candidate-confirmed · local records unverified'));
    const remove=node('button','Remove','secondary');
    remove.type='button';remove.setAttribute('aria-label','Remove project '+ctx.repo);
    remove.addEventListener('click',()=>{saved.splice(index,1);renderClaims();});
    row.append(info,remove);$('saved-list').append(row);
  });
}
function renderClaims(){
  $('save-profiles').disabled=context?.mode==='demo'||(!saved.length&&!claims.length);
  reviewSelection();
  if(context)showPortfolio();
  renderSaved();
  $('add-project').hidden=!claims.length||context.mode==='demo';
  $('approved').hidden=!context;
  $('replace-warning').hidden=!claims.length||context.mode==='demo';
  $('count').textContent=String(claims.length);$('claims').replaceChildren();
  if(!claims.length)$('claims').append(node('p','No approved contributions yet.','empty'));
  claims.forEach((claim,index)=>{
    const row=node('div',undefined,'claim'),info=node('div');
    info.append(node('strong',claim.text),node('small','Candidate-confirmed · PR #'+claim.evidence.pr+' · '+claim.evidence.basis),node('small','Changed file: '+claim.evidence.file));
    if(context?.mode==='live'){const link=node('a','Verified GitHub metadata · View public evidence');link.href=claim.evidence.url;link.target='_blank';link.rel='noopener noreferrer';info.append(link);}
    else info.append(node('small',context.mode==='private'?'Local snapshot · Unverified':'Fictional fixture'));
    const remove=node('button','Remove','secondary');remove.type='button';remove.setAttribute('aria-label','Remove '+claim.text);remove.addEventListener('click',()=>{claims.splice(index,1);renderClaims();});
    row.append(info,remove);$('claims').append(row);
  });
  renderPreview();
}
function appendSection(root,heading,content){
  if(!content)return;
  const section=node('section',undefined,'resume-section');section.append(node('h3',heading));
  if(typeof content==='string')section.append(node('p',content));else section.append(content);
  root.append(section);
}
let originalText='';
let profileRevision=0,importPending=false,hasImport=false,confirmedProfile='';
function stageProfile(message,loading=false){
  importPending=true;
  $('apply-profile').disabled=loading||!$('resume-text').value.trim();
  status('profile-status',message);
  renderPreview();
}
$('resume-file').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  const rev=++profileRevision;
  e.target.value='';$('resume-text').value='';
  stageProfile('Reading locally…',true);
  try{
    const text=await profileText(file);
    if(rev!==profileRevision)return;
    if(!text.trim()||text.length>100000)throw Error();
    $('resume-text').value=text;
    stageProfile('Check headings and reading order. Remove any unrelated or sensitive text.');
  }catch{
    if(rev===profileRevision)stageProfile('Could not read this file. Resolve tracked changes or hidden text, paste plain text, or cancel to keep current details.');
  }
});
$('resume-text').addEventListener('input',()=>{profileRevision++;stageProfile('Check headings and reading order before replacing details.')});
function endImport(){
  profileRevision++;importPending=false;
  $('resume-text').value='';$('apply-profile').disabled=true;
  status('profile-status');$('import-profile').open=false;
}
$('cancel-profile').addEventListener('click',()=>{endImport();renderPreview()});
$('apply-profile').addEventListener('click',()=>{
  try{
    const data=readProfile($('resume-text').value);
    originalText=$('resume-text').value;
    reviewSelection();if(selected)previewDraft();
    for(const id of fields)$(id).value=data[id];
    if(!hasImport&&$('edition').value==='focus')$('edition').value='preserve';
    endImport();hasImport=true;confirmedProfile='';
    $('details').open=true;renderPreview();
    $('details').scrollIntoView({block:'start'});
  }catch(err){stageProfile(err.message)}
});
$('profile-confirm').addEventListener('change',()=>{
  confirmedProfile=$('profile-confirm').checked?JSON.stringify(person()):'';
  renderPreview();
});
function needsReview(data){
  return (hasImport||profileWarnings(data).length>0)&&confirmedProfile!==JSON.stringify(data);
}
function reviewBeforeExport(model){
  const data=person(),flags=profileWarnings(data);
  const {missing}=qualificationReview($('job').value,model);
  const review=hasImport||flags.length>0;
  $('preflight').hidden=!importPending&&!review&&!missing.length;
  $('risk-note').textContent=importPending?'Finish or cancel the pending résumé import.':review?
    'Personal details are self-reported. Check dates, credentials and claims against your records. GitHub cannot verify them.':'';
  $('risk-list').replaceChildren(...flags.map(t=>node('li',t)));
  $('risk-list').hidden=importPending||!flags.length;
  $('confirm-row').hidden=importPending||!review;
  $('profile-confirm').checked=review&&!needsReview(data);
  $('gap-note').textContent=missing.length?'Check for missing examples — '+missing.join(', ')+'. Include only skills you can demonstrate.':'';
  $('practice').hidden=!model.claims.length;
  const notes=$('questions');notes.replaceChildren();
  for(const group of model.approvedProjects||[]){
    notes.append(node('h3',group.project));
    for(const c of group.claims){
      notes.append(node('p',c.text),node('p',interviewPrompt(c),'help'));
    }
  }
  const locked=importPending||needsReview(data)||!model.claims.length;
  document.body.toggleAttribute('data-locked',locked);
  for(const id of ['word','download-md','print','download-evidence'])$(id).disabled=locked;
}
function checkedModel(){
  const entries=claims.length?[...saved,{ctx:context,claims}]:saved;
  return combinedResume(person(),entries,{preserve:$('edition').value==='preserve',targeted:$('edition').value==='target',focus:$('edition').value==='focus',job:$('job').value});
}
function showComparison(model){
  const job=$('job').value.trim();
  const {matches,missing,signals}=jobReview(job,model.person,model.claims);
  $('comparison').hidden=!job;
  $('matched').textContent=matches.join(', ')||(missing.length?'No matching terms yet.':'No named tools matched. Check the task review below.');
  const result=qualificationReview(job,model);
  for(const key of ['demonstrated','transferable','missing','unknown']){
    $(key).textContent=result[key].join(', ')||'No examples identified.';
  }
  const changes=$('change-list'),fit=$('fit-list');
  changes.replaceChildren();fit.replaceChildren();
  $('change-review').hidden=!originalText||!model.claims.length;
  status('release-gate');status('review-count');
  const view=$('quality');
  view.replaceChildren();
  if(!originalText||!model.claims.length)view.append(node('p','Import a résumé and approve a project to compare versions.'));
  else{
    const diff=compareResume(job,originalText,model);
    const context=taskMatchesForLead(job,model.claims[0]);
    status('release-gate',diff.gate+(diff.gate==='Keep original'?' · Changes need review or there is no demonstrated gain.':' · Coverage increased. Check each claim before use.'));
    status('review-count',diff.changes.length+' changed lines · '+diff.changes.filter(x=>x.kind==='Removed').length+' removed');
    for(const row of diff.changes){
      const pair=node('div',undefined,'change-row');
      pair.append(node('strong',row.kind),node('p',row.before||'—'),node('p',row.after||'—'));
      changes.append(pair);
    }
    if(!diff.changes.length)changes.append(node('p','No text changes detected.'));
    for(const group of model.projects||[])for(const c of group.claims){
      const line=node('p');
      line.append(node('strong',projectFit(c,job)),document.createTextNode(' · '+c.topic));
      fit.append(line);
    }
    const [before,after,total]=diff.coverage;
    view.append(node('strong',diff.verdict),node('p','Explicit job terms · original '+before+'/'+total+' · draft '+after+'/'+total+'. Check evidence and context before replacing a résumé.'));
    view.append(node('p','Original résumé · '+diff.before+' words   /   Draft · '+diff.after+' words'),
      node('p',diff.gained.length?'New topic mentions — '+diff.gained.join(', '):'No new recognized topics.'),
      node('p',diff.lost.length?'Review omitted topics — '+diff.lost.join(', '):'No recognized topics lost.'),
      node('p',diff.omittedNumbers?diff.omittedNumbers+' distinct numbers from the original are absent. Check dates and supported results before using this draft.':'All distinct numbers from the original still appear. Check their meaning.'),
      node('p',diff.repeats?diff.repeats+' repeated bullet openings. Review the wording.':'Each bullet has a distinct opening.'),
      node('p',context));
  }
  $('signals').textContent=signals.join(', ')||(model.claims.length?'No specific skills identified.':'Approve a contribution to see suggested skills.');
}
$('edition').addEventListener('change',renderPreview);
$('job').addEventListener('input',()=>{showPortfolio();renderPreview()});
$('template').addEventListener('change',()=>{
  $('paper').dataset.template=$('template').value;
  status('export-status');
});
function renderPreview(){
  status('export-status');
  let model,problem='';try{model=checkedModel();}catch(e){problem=e.message;model={person:person(),project:context?.mode==='private'?'Private project':context?.repo||'',claims:[],sample:context?.mode==='demo'};}
  showComparison(model);
  const ready=model.claims.length>0;
  reviewBeforeExport(model);
  $('preview-state').textContent=ready?model.claims.length+' approved':'Draft';
  const root=$('resume-preview');root.replaceChildren();
  if(model.sample)root.append(node('p','FICTIONAL SAMPLE — NOT FOR SUBMISSION','sample-print'));
  const p=model.person;
  root.append(node('h2',p.name||'Your name','resume-name'),node('p',p.role||'Target role','resume-role'));
  if(p.contact)root.append(node('p',p.contact,'resume-contact'));
  const count=ready?model.claims.length+' of '+model.total+' approved bullets included. ':'';
  $('selection').textContent=count+($('edition').value==='focus'?
    'Ranks by job description or target role. Up to seven projects and two distinct bullets each. '+(model.split?'Two-page layout. Check print preview for overflow.':'Add experience and two projects for a two-page layout.'):
    'All approved bullets in original order. Evidence follows this selection.');
  if($('edition').value==='preserve')$('selection').textContent=problem||count+'Keeps reviewed sections and all approved projects. Job relevance sets the order, then role fit breaks ties.';
  if($('edition').value==='target'){
    $('selection').textContent=problem||count+'Up to three matches. Your confirmed role breaks ties between equally relevant topics. Check the summary against your original details. Use All approved to see omitted work.';
  }
  if(originalText&&ready)$('selection').prepend(node('strong',$('release-gate').textContent+' '));
  for(const part of resumeSections(model)){
    if(!part.groups){appendSection(root,part.heading,part.content);continue;}
    const projects=node('div');
    for(const group of part.groups){
      if(!ready){
        if(group.project)projects.append(node('strong',group.project));
        projects.append(node('p','Approve a contribution to add your first bullet.','placeholder'));
        continue;
      }
      const section=node('div',undefined,'project-entry'),ul=node('ul');
      for(const c of group.claims)ul.append(node('li',c.text));
      section.append(node('strong',group.project),ul);projects.append(section);
    }
    appendSection(root,part.heading,projects);
    if(part.page)root.lastElementChild.classList.add('next-page');
  }
}
for(const id of fields)$(id).addEventListener('input',()=>{confirmedProfile='';renderPreview()});
$('profile').addEventListener('submit',e=>e.preventDefault());
function download(name,content,mime){
  const url=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type:mime}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportAction(action){try{if(importPending||needsReview(person()))throw Error('Check résumé details before exporting.');action(checkedModel());status('export-status','Export prepared.');}catch(e){status('export-status',e.message,true);}}
$('word').addEventListener('click',()=>exportAction(model=>download(model.sample?'fictional-resume.docx':'resume.docx',wordResume(model,$('template').value))));
$('download-md').addEventListener('click',()=>exportAction(model=>download(model.sample?'fictional-resume.md':'resume.md',markdownResume(model),'text/markdown;charset=utf-8')));
$('download-evidence').addEventListener('click',()=>exportAction(model=>download(model.sample?'fictional-evidence.json':'evidence.json',JSON.stringify(evidenceReport(model),null,2)+'\n','application/json')));
$('print').addEventListener('click',()=>exportAction(()=>window.print()));
renderClaims();
