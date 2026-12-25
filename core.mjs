export function candidatePRs(records, username, repo) {
  return records.filter(p=>p?.state==='closed' && typeof p.user?.login==='string' && p.user.login.toLowerCase()===username.toLowerCase() && typeof p.merged_at==='string' && Number.isFinite(Date.parse(p.merged_at)) && Number.isSafeInteger(p.number) && p.number>0).map(p=>({number:p.number,author:p.user.login,mergedAt:p.merged_at,target:p.base?.ref||'',head:p.head?.sha||'',title:typeof p.title==='string'?p.title:'Untitled pull request',url:`https://github.com/${repo}/pull/${p.number}`,repo}));
}
export const categories = Object.freeze({
  implementation: 'Implemented',
  tests: 'Added automated tests for',
  documentation: 'Documented',
  bugfix: 'Fixed issues in',
  refactor: 'Refactored'
});
const workType={implementation:'implementation of',tests:'automated tests for',documentation:'documentation for',bugfix:'fixes for',refactor:'refactoring of'};
export function bulletText(credit,category,topic){
  if(!Object.hasOwn(categories,category))throw Error('Select a contribution type.');
  switch(credit){
    case 'personal': return categories[category]+' '+topic+'.';
    case 'assisted': return categories[category]+' '+topic+' with AI assistance.';
    case 'brief':
      if(/^stopping .+ when .+/i.test(topic)){
        const [task,condition]=topic.slice(9).split(/ when (.*)/i);
        return 'Required '+task+' to stop when '+condition+', directed AI agents and reviewed the results.';
      }
      if(/^stopping .+/i.test(topic))return 'Required a stop to '+topic.slice(9)+', directed AI agents and reviewed their work.';
      if(/\b(routing|orchestration|approvals?)\b/i.test(topic))
        return 'Set requirements for '+topic+', directed AI agents and reviewed their output.';
      if(/\b(training|practice|playback)\b/i.test(topic))
        return 'Defined requirements for '+topic+'. Directed AI agents and checked the results.';
      if(/\b(inventory|reporting|workflow|process)\b/i.test(topic))
        return 'Directed AI agents on '+topic+', set requirements and reviewed their work.';
      if(/\b(document|evidence|quality)\b/i.test(topic))
        return 'Set requirements for '+topic+', directed AI agents and checked their output.';
      if(/\b(reconciliation|validation|analysis)\b/i.test(topic))
        return 'Specified requirements for '+topic+'. Directed AI agents and reviewed their work.';
      return 'Defined requirements for '+topic+', directed AI agents and reviewed the results.';
    case 'directed': return 'Directed AI-assisted '+workType[category]+' '+topic+'.';
    case 'policy':
      if(!/\b(routing|approvals?|orchestration|handoffs?|dispatch)\b/i.test(topic))throw Error('Use a routing or approval topic.');
      return 'Defined '+topic+' and reviewed the controlled pilot.';
    case 'architecture': return 'Designed the architecture for '+topic+' with AI assistance.';
    case 'requirements': return 'Defined requirements for AI-assisted development of '+topic+'.';
    case 'coordination': return 'Coordinated AI agents working on '+topic+'.';
    case 'validation': return 'Validated AI-generated changes to '+topic+'.';
    case 'decisions': return 'Made technical decisions about '+topic+' during AI-assisted development.';
    case 'reviewed':
    case 'review': {
      const work=category==='implementation'?'code for':workType[category];
      return (credit==='reviewed'?'Reviewed AI-generated ':'Reviewed ')+work+' '+topic+'.';
    }
    default: throw Error('Choose your role in this change.');
  }
}
const testPath = p => /(?:^|\/)(?:tests?|__tests__|specs?)(?:\/|$)|\.(?:test|spec)\.|_test\.|(?:^|\/)test_/i.test(p);
// Keep a fixed topic only. Never render, evaluate or export arbitrary patch content.
function addedTopic(file,patch){
  if(typeof patch!=='string'||patch.length>65536||!/\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|cs|php|swift|kt)$/i.test(file))return '';
  let inHunk=false;
  const lines=[];
  for(const line of patch.split('\n')){
    if(line.startsWith('@@')){inHunk=/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line);continue;}
    if(!inHunk||!line.startsWith('+')||line.length>600)continue;
    const statement=line.slice(1).trim();
    if(/^[A-Za-z_$]/.test(statement))lines.push(statement);
  }
  const has=rule=>lines.some(line=>rule.test(line));
  if(has(/^[\w$.]+\.addControl\(\s*new mapboxgl\.NavigationControl\(/))return 'Mapbox navigation controls';
  if(has(/\.getVoices\(\).*\.localService\b/)&&has(/^[\w$.]+\.speak\(/))return 'local speech playback';
  if(testPath(file)&&has(/^def test_\w*refresh\w*(?:token|renew)/)&&has(/^def test_\w*revoked\w*refresh/))return 'token renewal and revoked access';
  if(has(/^(?:await )?[\w$.]+\.verifyWebhookSignature\(/))return 'webhook signature verification';
  if(has(/^(?:await )?[\w$.]+\.dispatchAgent\(/))return 'agent task dispatch';
  if(has(/^(?:await )?[\w$.]+\.enqueue\(/))return 'task queuing';
  if(has(/^(?:await )?[\w$.]+\.rollback\(/))return 'transaction rollback';
  if(has(/^(?:const|let|var) \w+ = new AbortController\(/)&&has(/^\w+\.abort\(/))return 'request cancellation';
  return '';
}
function codeTopics(records,key){
  const topics=new Map();
  for(const row of records.slice(0,100)){
    const path=row?.[key];
    if(typeof path!=='string')continue;
    const topic=addedTopic(path,row.patch);
    if(topic)topics.set(path,topic);
  }
  return topics;
}
export function appRoot(file){
  const nested=/^(?:[\w.-]+\/scripts|projects\/[^/]+\/(?:jobs|packages|services))\/[\w.-]+(?=\/.)/i.exec(file);
  if(nested)return nested[0];
  return /^(?:projects|apps|packages|services|jobs|tools|modules)\/[a-z0-9][a-z0-9._-]*(?=\/.)/i.exec(file)?.[0]||'';
}
function basisFor(ctx,pr,file,topic){
  if(pr.findings?.get(file)?.topic===topic&&recordPath(file))return 'Reported in project documentation';
  if(pr.findings?.get(file)?.topic===topic||pr.codeTopics?.get(file)===topic)return ctx.mode==='private'?'Added lines in local snapshot':'Added lines in GitHub patch';
  return suggestBullet(ctx,pr.number,file)?.topic===topic?'Filename and pull request title':'Candidate-entered topic';
}
// Context is an additional candidate assertion, never inferred from a path or a test count.
export function contextOptions(topic,credit,verification){
  const allowed={};
  if(['brief','requirements','decisions'].includes(credit)&&/\b(r[eé]sum[eé]|candidate|portfolio)\b/i.test(topic))
    allowed.credit='Required candidates to confirm their role before export.';
  if(['brief','requirements','decisions','architecture','policy'].includes(credit)){
    if(/\b(?:reporting|inventory|processing|feeds?)\b/i.test(topic))
      allowed.halt='Required the workflow to stop if prior processing history was unreadable.';
    if(/\b(?:messages?|sending|delivery|alerts?|notifications?)\b/i.test(topic))
      allowed.retry='Required a manual check before retrying a send with an uncertain response.';
    if(/\b(?:training|playback|offline|practice)\b/i.test(topic))
      allowed.offline='Specified that practice must work without a network connection.';
    if(/\b(?:approval|review|routing|automation|evidence)\b/i.test(topic))
      allowed.gate='Required human approval before the next step.';
  }
  if(verification==='readback')allowed.matched='Independently checked that the saved result matched the expected output.';
  if(verification==='tested')allowed.rejected='Ran a negative test and confirmed the system rejected invalid input.';
  if(verification==='review'&&/\b(?:documents?|layouts?|portfolio|formatting)\b/i.test(topic))
    allowed.formats='Checked the Word and PDF outputs for consistency across layouts.';
  return allowed;
}
export function reviewedBullet(credit,category,topic,verification,detail=''){
  const base=bulletText(credit,category,topic);
  if(detail==='')return base;
  const allowed=contextOptions(topic,credit,verification);
  if(typeof detail!=='string'||!Object.hasOwn(allowed,detail))throw Error('Review the context and how you checked it.');
  if(credit==='brief'&&detail==='credit')
    return allowed.credit+' Directed AI agents on '+topic+' and reviewed their work.';
  return base+' '+allowed[detail];
}
const recordStatus={deployment:'succeeded',tests:'passed',checkpoint:'accepted'};
const recordRoles=new Set(['policy','brief','architecture','requirements','coordination','validation','decisions']);
export function recordImport(data){
  const validId=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(s);
  if(!data||typeof data.account!=='string'||!validId(data.project)||typeof data.revision!=='string'||!/^[0-9a-f]{40}$/i.test(data.revision)||
     !Array.isArray(data.records)||!data.records.length||data.records.length>3||
     Object.keys(data).some(k=>!['account','project','revision','records','report'].includes(k)))throw Error('Check the project, account, complete revision and records.');
  const seen=new Set();
  const basis=data.records.map(r=>{
    if(!r||typeof r.kind!=='string'||!Object.hasOwn(recordStatus,r.kind)||r.status!==recordStatus[r.kind]||
      !validId(r.ref)||seen.has(r.kind)||Object.keys(r).some(k=>!['kind','ref','status'].includes(k)))
      throw Error('Use one successful record of each kind from the same revision.');
    seen.add(r.kind);
    return r.kind+' '+r.ref+' ('+r.status+')';
  }).join(' · ');
  const report=data.report;
  if(report!==undefined){
    const test=data.records.find(r=>r.kind==='tests');
    if(!test||!report||report.revision!==data.revision||report.ref!==test.ref||
      !Number.isSafeInteger(report.total)||report.total<1||report.total!==report.passed||
      report.failed!==0||report.skipped!==0||
      Object.keys(report).some(k=>!['ref','revision','total','passed','failed','skipped'].includes(k)))
      throw Error('Check the test reference, revision, failures, skips and complete totals.');
  }
  const record=Object.freeze({...data,records:Object.freeze(data.records.map(r=>Object.freeze({...r}))),...(report?{report:Object.freeze({...report})}:{})});
  return Object.freeze({record,mode:'private',id:crypto.randomUUID(),repo:'record:'+data.project,username:parseUsername(data.account),
    revision:data.revision.toLowerCase(),basis,prs:Object.freeze([])});
}
export function originalScope(original,topic,credit){
  if(!topic||credit!=='brief')return '';
  const choices=['Set','Defined','Specified'].map(verb=>verb+' requirements for '+topic+'.');
  const stop=/^stopping (.+) when (.+) is (.+)$/i.exec(topic);
  if(stop)choices.push('Directed agents to halt '+stop[1]+' if '+stop[2]+' was '+stop[3]+'.');
  for(const line of choices){
    const source=original.split(/\r?\n/).map(s=>s.trim()).find(s=>s===line||s.startsWith(line+' '));
    if(!source)continue;
    const follow=source.slice(line.length).trim().split(/(?<=\.)\s+/)[0];
    const options=Object.values(contextOptions(topic,credit,'unspecified'));
    if(options.includes(follow))return line+' '+follow;
    if(/\b(offline|connectivity|network)\b/i.test(topic)&&
      /^Guided AI agents through (development|testing) and reviewed how the (prototype|app|system) (recovered from|handled) (lost connectivity|network loss|offline use)\.$/.test(follow))
      return line+' '+follow;
    return line;
  }
  return '';
}
export function withScope(text,scope,credit,topic){
  if(!scope)return text;
  if(typeof scope!=='string'||originalScope(scope,topic,credit)!==scope)throw Error('Review the original wording again.');
  if(scope.includes('. Guided AI agents through '))return scope;
  if(scope.startsWith('Directed agents'))return scope+' Set the requirements and reviewed the AI agents’ work.';
  return scope+' Directed AI agents and reviewed the results.';
}
export function recordNarrative(ctx,draft){
  if(!recordRoles.has(draft.credit)||draft.verification!=='review'||(draft.detail&&draft.scope))
    throw Error('Choose a supported role and a single reviewed constraint.');
  const topic=checkedTopic(draft.topic),report=ctx.record.report;
  if(draft.outcome!==undefined&&typeof draft.outcome!=='boolean')throw Error('Check the outcome selection.');
  if(draft.outcome&&!report)throw Error('A complete matching test report is required.');
  const base=reviewedBullet(draft.credit,'documentation',topic,'review',draft.detail||'');
  const text=withScope(base,draft.scope||'',draft.credit,topic);
  return text+(draft.outcome?' The project report shows '+report.passed+' of '+report.total+' checks passed.':'');
}
function approveRecord(ctx,draft){
  if(!ctx.id||draft.checked!==true||draft.confirmed!==true)throw Error('Review the source and confirm your own role separately.');
  const topic=checkedTopic(draft.topic),credit=draft.credit,scope=draft.scope??'',detail=draft.detail||'',outcome=!!draft.outcome;
  const text=recordNarrative(ctx,draft);
  const evidence=Object.freeze({basis:ctx.basis,revision:ctx.revision,source:ctx.repo,account:ctx.username,
    classification:'Local project records · user-reviewed, unverified',candidateRole:credit,verification:'review',scope,detail,
    testRef:outcome?ctx.record.report.ref:'',passed:outcome?ctx.record.report.passed:null});
  return Object.freeze({contextId:ctx.id,approved:true,confirmed:true,checked:true,credit,topic,scope,text,verification:'review',outcome,detail,
    file:'',category:'documentation',classification:'Candidate-confirmed',evidence});
}
// Portable drafts carry references and controlled fields, never an approval or résumé.
export function projectProfiles(entries){
  combinedResume({},entries);
  const profiles=[];
  for(const {ctx,claims} of entries){
    if(ctx.mode==='demo')throw Error('Keep fictional samples separate.');
    for(const claim of resumeModel({},ctx,claims).claims){
      const {topic,credit,verification,scope='',detail=''}=claim;
      const source=ctx.record?{record:ctx.record,outcome:!!claim.outcome}:
        {repo:ctx.repo,pr:claim.pr,mergedAt:claim.evidence.mergedAt,file:claim.file,category:claim.category,revision:claim.evidence.revision};
      profiles.push({name:ctx.record?.project||appRoot(claim.file)||ctx.repo,account:ctx.username,topic,credit,verification,scope,detail,...source});
    }
  }
  return {version:1,profiles};
}
export function readProfiles(pack){
  if(pack?.version!==1||!Array.isArray(pack.profiles)||!pack.profiles.length||pack.profiles.length>100)throw Error('Choose a version 1 project profile file with 1–100 entries.');
  const keys='name account topic credit verification scope detail '.split(' ');
  return pack.profiles.map(p=>{
    if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>500)throw Error('Missing project name.');
    const allowed=p.hold?['name','hold']:keys.concat(p.record?['record','outcome']:['repo','pr','mergedAt','file','category','revision']);
    if(Object.keys(p).some(k=>!allowed.includes(k)))throw Error('Unexpected profile fields.');
    if(p.hold){
      if(!['source','role'].includes(p.hold))throw Error('Unknown hold.');
    }else{
      if(typeof p.account!=='string'||!parseUsername(p.account))throw Error('Check the profile account.');
      checkedTopic(p.topic);
      if(p.record){
        if(recordImport(p.record).username!==p.account||typeof p.outcome!=='boolean')throw Error('Check record ownership and outcome.');
      }else if(!Number.isSafeInteger(p.pr)||p.pr<1||typeof p.repo!=='string'||typeof p.file!=='string'||!p.mergedAt)throw Error('Missing pull request reference.');
    }
    return Object.freeze({...p});
  });
}
export function reuseProfile(profile,source,confirmed,original=''){
  const [p]=readProfiles({version:1,profiles:[profile]});
  if(confirmed!==true||p.hold)throw Error('Review the current evidence and confirm your role.');
  const ctx=p.record?recordImport(p.record):source;
  if(!ctx||ctx.mode==='demo'||ctx.username!==p.account)throw Error('Load the matching account and repository first.');
  if(!p.record){
    const pr=ctx.prs.find(r=>r.number===p.pr);
    if(ctx.repo!==p.repo||!pr||pr.mergedAt!==p.mergedAt||(p.revision||'')!==(ctx.mode==='live'?pr.head||'':''))throw Error('Load the same repository, revision and merged request.');
  }
  if(p.scope&&originalScope(original,p.topic,p.credit)!==p.scope)throw Error('Import the matching original résumé before reusing this wording.');
  const claim=approveClaim(ctx,{...p,checked:true,confirmed:true});
  return {ctx,claims:[claim]};
}
function checkedTopic(value){
  const topic=typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
  // Deliberately limited noun phrase; semantic truth still requires candidate confirmation.
  if(!/^[A-Za-z][A-Za-z -]{2,79}$/.test(topic) || /\b(?:deploy\w*|releas\w*|production|own\w*|lead\w*|led|solo|sole|entire|all|every|faster|speed\w*|performance|benchmark\w*|metric\w*|percent\w*|guarantee\w*|best|most|double\w*|triple\w*|increase\w*|decrease\w*|reduc\w*|improv\w*)\b/i.test(topic)) throw Error('Use a short technical topic only; omit numbers, impact, ownership or deployment claims.');
  return topic;
}
export function approveClaim(ctx,draft) {
  if(ctx?.mode==='private'&&ctx.repo.startsWith('record:'))return approveRecord(ctx,draft);
  const pr=ctx?.prs?.find(p=>p.number===draft.pr);
  if(!ctx?.id || !pr || pr.repo.toLowerCase()!==ctx.repo.toLowerCase() || pr.author.toLowerCase()!==ctx.username.toLowerCase() || !pr.mergedAt) throw Error('Select a merged pull request authored by the selected account.');
  if(draft.confirmed!==true) throw Error('Confirm you personally performed this contribution.');
  if(!Object.hasOwn(categories,draft.category)) throw Error('Select a contribution type.');
  if(!pr.files?.includes(draft.file)) throw Error('Select a file from this pull request.');
  if(draft.category==='tests'&&!testPath(draft.file)) throw Error('Select a test-related file for a tests claim.');
  if(recordPath(draft.file)&&draft.category!=='documentation')throw Error('Documentation supports a documented task only.');
  const verification=draft.verification??'unspecified';
  if(verification==='pending'&&['brief','validation','policy'].includes(draft.credit))throw Error('Choose a role that does not claim review or validation of results.');
  if(!['unspecified','review','tested','readback','pending'].includes(verification))throw Error('Choose how you checked the change.');
  const topic=checkedTopic(draft.topic);
  const scope=draft.scope??'';
  if(scope&&draft.detail)throw Error('Choose one version of the wording.');
  const detail=draft.detail??"";
  return Object.freeze({scope,detail,contextId:ctx.id,approved:true,classification:'Candidate-confirmed',pr:draft.pr,category:draft.category,topic,file:draft.file,confirmed:true,text:withScope(reviewedBullet(draft.credit,draft.category,topic,verification,detail),scope,draft.credit,topic),credit:draft.credit,verification,evidence:Object.freeze({scope,detail,verification,workflow:ctx.mode==='live'?pr.workflow||'':'',revision:ctx.mode==='live'?pr.head||'':'',target:pr.target||'unknown',reported:pr.findings?.get(draft.file)?.reported||'',candidateRole:draft.credit,basis:basisFor(ctx,pr,draft.file,topic),pr:pr.number,url:pr.url,author:pr.author,mergedAt:pr.mergedAt,file:draft.file,classification:ctx.mode==='private'?'Local snapshot: account, merge and file supplied by user, unverified':'Repository-supported: PR authorship, merge and changed file'})});
}
export function parseRepository(value) {
  const raw=String(value).trim();
  const m=raw.match(/^(?:https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})\/?$/i);
  if(!m || ['.','..'].includes(m[2])) throw Error('Enter a public GitHub repository in owner/name or https://github.com/owner/name format.');
  return m[1]+'/'+m[2];
}
export function parseUsername(value) {
  const name=String(value).trim();
  if(!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(name)) throw Error('Enter a valid GitHub username.');
  return name;
}
async function githubGet(path,fetcher) {
  let res;
  try {res=await fetcher('https://api.github.com/'+path,{method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/vnd.github+json'}});}
  catch {throw Error('GitHub could not be reached. Retry later or use the offline sample.');}
  if(res.status===429||(res.status===403&&(res.headers?.get('x-ratelimit-remaining')==='0'||res.headers?.get('retry-after')))) throw Error('GitHub rate limit reached. Retry later or use the offline sample.');
  if(res.status===403||res.status===404)throw Error('Repository or pull request unavailable. Only accessible public data is supported.');
  if(!res.ok)throw Error('GitHub returned an error ('+res.status+'). No new evidence was imported.');
  let body;try {body=await res.json();}catch{throw Error('GitHub returned an invalid response. No new evidence was imported.');}
  return {body,more:/rel="next"/.test(res.headers?.get('link')||'')};
}
export async function loadCandidate(input,user,fetcher=fetch) {
  const repo=parseRepository(input), username=parseUsername(user);
  const meta=await githubGet('repos/'+repo,fetcher);
  if(meta.body?.private!==false||typeof meta.body.full_name!=='string'||meta.body.full_name.toLowerCase()!==repo.toLowerCase())throw Error('Only the selected public repository can be imported.');
  let records=[],limited=false;
  for(let page=1;page<=2;page++){
    const result=await githubGet('repos/'+repo+'/pulls?state=closed&sort=updated&direction=desc&per_page=100&page='+page,fetcher);
    if(!Array.isArray(result.body))throw Error('GitHub returned an invalid pull request list.');
    records.push(...result.body);
    if(!result.more){limited=false;break;}
    limited=true;
  }
  const prs=[...new Map(candidatePRs(records,username,repo).map(pr=>[pr.number,pr])).values()];
  return {id:crypto.randomUUID(),repo,username,prs,limited,scanned:records.length,mode:'live'};
}
export async function loadFiles(context,number,fetcher=fetch) {
  if(context.mode==='private')throw Error('Private evidence stays offline.');
  const pr=context.prs.find(p=>p.number===number);
  if(!pr)throw Error('Select an imported candidate pull request.');
  const result=await githubGet('repos/'+context.repo+'/pulls/'+number+'/files?per_page=100&page=1',fetcher);
  if(!Array.isArray(result.body))throw Error('GitHub returned an invalid changed-files response.');
  const files=[...new Set(result.body.map(f=>f?.filename).filter(f=>typeof f==='string'&&f.length>0&&f.length<=500))];
  const topics=codeTopics(result.body,'filename');
  const findings=recordSignals(result.body,"filename");
  return {files,limited:result.more,...(findings.size?{findings}:{}),...(topics.size?{codeTopics:topics}:{})};
}
export function resumeModel(person,ctx,claims){
  if(!ctx||!Array.isArray(claims)||!claims.length)throw Error('At least one approved contribution is required before export.');
  const checked=claims.map(claim=>{
    if(claim.approved!==true||claim.contextId!==ctx.id)throw Error('An unapproved or stale claim prevents export.');
    const regenerated=approveClaim(ctx,claim);
    if(regenerated.text!==claim.text||Object.keys(regenerated.evidence).some(k=>regenerated.evidence[k]!==claim.evidence?.[k]))throw Error('A changed claim must be reviewed again.');
    return regenerated;
  });
  const fields=Object.fromEntries(Object.keys(profileLimits).map(key=>[key,String(person?.[key]??'').trim().slice(0,4000)]));
  return {person:fields,project:ctx.mode==='private'?'Private project':ctx.repo,privateSnapshot:ctx.mode==='private',claims:checked,sample:ctx.mode==='demo'};
}
// Each row describes a requested task, direct evidence and adjacent experience.
// Only approved topic text participates in project ranking.
const taskFamilies=[
 ['Document quality',/\b(documents?|word processing|formatting|slides|file conversion|presentations?|version compatibility)\b/i,/\b(document (review|quality|checks?)|file conversion|formatting|word processing|presentation design)\b/i,/\b(office|sharepoint|documents?|version control|pdf|word|slides)\b/i],
 ['Spreadsheet analysis',/\b(spreadsheets?|formulas?|workbooks?|excel)\b/i,/\b(formulas?|spreadsheet (analysis|models?)|workbook validation|pivot tables?)\b/i,/\b(excel|power bi|financial reconciliation|spreadsheets?|reporting)\b/i],
 ['Process controls',/\b(operations?|operational|procurement|logistics|process(?:es)?|approval|supply chain)\b/i,/\b(process (controls?|improvement|history)|inventory reporting|procurement|approval workflows?|logistics|duplicate prevention)\b/i,/\b(reconciliation|workflows?|routing|inventory|reporting)\b/i],
 ['Financial checks',/\b(reconcil\w*|accounting|financial|billing|budgeting)\b/i,/\b(financial reconciliation|billing|accounting|budgeting)\b/i,/\b(finance|invoices?|payment|budget|financial reporting)\b/i],
 ['Instruction design',/\b(workshops?|trainees?|instructional|learning (?:and|&) development|training materials|lessons?|onboarding)\b/i,/\b(training materials|offline training|spoken instructions|trainees?|lessons?|onboarding)\b/i,/\b(training|guidance|tutorials?)\b/i],
 ['Reasoning and consistency',/\b(general reasoning|logical reasoning|contradict\w*|fact.check\w*|careful reading|inconsistenc\w*|follows? (?:the )?instructions?)\b/i,/\b(general reasoning|logical reasoning|contradict\w*|fact.check\w*|consistency checks?|instruction following)\b/i,/\b(evidence checks?|flagging missing data|reconcil\w*|source review|cross.check\w*)\b/i],
 ['Checking incomplete records',/\b(complete(?:ness)?|missing (?:data|records)|incomplete)\b/i,/\b(flagging missing data|missing records|incomplete data|completeness checks?)\b/i,/\b(unreadable|evidence checks?|validation|reconcil\w*)\b/i],
 ['Model evaluation',/\b(model output|grading|evaluate (?:the )?(?:ai|model)|rubrics?|ai evaluation)\b/i,/\b(model evaluation|grading model|evaluat\w+ ai (?:outputs?|responses?)|rubric design)\b/i,/\b(evidence checks?|quality assurance|validation|reviewed ai|reviewed the results)\b/i],
 ['Written communication',/\b(written communication|writing prompts|reference answers|written explanations)\b/i,/\b(wrote|authored|writing prompts|written guidance)\b/i,/\b(documentation|review|instructions|guidance)\b/i]
];
function requiredText(job){
  return job.replace(/\bno [\w+#. -]{1,45} (?:needed|required)\b|\b[\w+#.]+ (?:is )?not required\b/gi,' ');
}
function taskMatches(job){return taskFamilies.filter(([,pattern])=>pattern.test(job));}
function topicScorer(job,strict=false){
  job=requiredText(job);
  const tasks=taskMatches(job);
  const words=text=>new Set(text.toLowerCase().match(/[a-z][a-z0-9+#]{1,}/g)||[]);
  const target=words(job);
  for(const w of 'and or in for to the with of on at by from an is are be you your work working training using this that when it what which will'.split(' '))target.delete(w);
  if(strict)for(const word of 'data information system systems technology software development application applications projects project process tools team quality updates tasks task checks handling general instructions reporting output service services results support experience skills review ensure role other required requirements design business management operation operations technical client help candidate ability related responsibilities include about their our under through its prior including based where people into across'.split(' '))target.delete(word);
  const first=job.trim().split('\n')[0];
  const heading=strict&&first.length<=95&&!/[.!?]$/.test(first)&&job.trim().includes('\n')?first:'';
  const titleWords=words(heading),titleTasks=taskMatches(heading);
  // Training is usually incidental in postings for model evaluation.
  if(/\btraining\b/i.test(heading)&&!/\b(ai|model|machine learning|llm)\b/i.test(heading))target.add('training');
  // These signals rank related projects only. They never establish qualifications.
  const duties=strict?[
    [/\b(campaign (?:qa|quality|review)|marketing (?:operations|automation)|crm automation)\b/i,/\bcampaign (?:qa|quality|review)\b/i],
    [/\b(human oversight|sign[- ]off|approval (?:controls?|gates?|policies)|authorization checks?)\b/i,/\b(approval (?:rules?|controls?|gates?|workflows?)|human review)\b/i],
    [/\b(duplicate (?:alerts?|notifications?|messages?)|idempotenc[ey]|deduplication|repeat sends?)\b/i,/\b(duplicate prevention|deduplication|repeat sends?|duplicate (?:alerts?|notifications?|messages?))\b/i],
    [/\b(automation architect\w*|workflow automation|automated workflows?|process automation)\b/i,/\b(workflow automation|automated workflows?|process controls?|agent routing|orchestration|approval workflows?)\b/i],
    [/\b(payments?|settlements?|treasury)\b/i,/\b(financial reconciliation|payment processing|settlements?)\b/i],
    [/\b(agentic|multi[- ]agent|orchestrat\w*|human[- ]in[- ]the[- ]loop|agent workflows?|agent handoffs?|agent routing|worker dispatch)\b/i,/\b(agent routing|worker dispatch|approval (rules|workflows?|gates?)|orchestration)\b/i],
    [/\b(factual accuracy|groundedness|hallucinations?|(?:model|llm|ai) (?:evaluation|responses?|outputs?|evals?))\b/i,/\b(evidence checks?|fact checking|model evaluation|source verification)\b/i],
    [/\b(document (?:processing|automation|intelligence)|content governance)\b/i,/\b(document review|document validation|evidence checks?)\b/i],
  ].filter(([need])=>need.test(job)):[];
  const trainingRole=/\b(enablement|learning and development)\b/i.test(heading)&&/\b(workshops?|training|instructional)\b/i.test(job);
  const campaignRole=/\b(gtm|go[- ]to[- ]market)\b/i.test(heading)&&/\b(campaigns?|marketing operations)\b/i.test(job);
  return topic=>{
    const direct=[...words(topic)].filter(t=>target.has(t)).length;
    const titleHit=(trainingRole&&/\b(offline practice|training|spoken instructions)\b/i.test(topic))||
      (campaignRole&&/\bcampaign\b/i.test(topic))||[...words(topic)].some(t=>target.has(t)&&titleWords.has(t))||titleTasks.some(([, ,pattern])=>pattern.test(topic));
    const relevance=duties.reduce((n,[need,match])=>match.test(topic)?Math.max(n,need.test(heading)?28:10):n,0);
    return relevance+(titleHit?16:0)+Math.min(4,direct)+tasks.reduce((n,[,,specific,related])=>n+(specific.test(topic)?8:related.test(topic)?2:0),0);
  };
}
const lexical=(a,b)=>a<b?-1:a>b?1:0;
const sourceKey=c=>JSON.stringify([c.evidence.url||c.evidence.source,c.file,c.topic,c.credit,c.category,c.verification,c.detail]);
// Reuse complete candidate sentences. Never copy wording from the job.
function targetedSummary(fields,score,job,lead){
  const intro=fields.summary.split(/(?<!\b[A-Z]\.)(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
  const experience=fields.experience.split('\n').map(s=>s.trim().replace(/^[-•]\s*/,''))
    .filter(s=>s.length<=250&&s.length>=20&&/[.!?]$/.test(s)&&!/\b(?:no|never|not|seeking)\b/i.test(s));
  // Generic process overlap is too weak to feature an accomplishment in a specialist role.
  const target=requiredText(job);
  const specialty=[
    [/\b(payments?|settlements?|reconciliation)\b/i,/\b(payments?|settlements?|financial reporting|reconciliation)\b/i],
    [/\b(enablement|instructional design|workshops?|learning and development)\b/i,/\b(training|workshops?|instructional|onboarding)\b/i],
    [/\b(?:llm|model|ai) (?:qa|eval\w*|quality|trainer)|\bevaluat\w* (?:the )?(?:model|llm|ai)\b/i,/\b(?:model|llm|prompt|rubric|fact checking|evidence checks?)\b/i],
    [/\b(?:architect\w*|governance)\b/i,/\b(?:permissions|governance|access controls?|architecture|audit controls?)\b/i],
    [/\b(?:automation|automate|automated|workflows?)\b/i,/\b(?:automat\w*|workflows?)\b/i],
    [/\b(?:analytics|dashboards?)\b/i,/\b(?:dashboards?|reporting|analytics)\b/i],
  ];
  const specialtyFor=text=>specialty.find(([need])=>need.test(text))?.[1];
  const focus=specialtyFor(target.split('\n')[0])||specialtyFor(target);
  const best=experience.filter(s=>focus?focus.test(s):score(s)>0).sort((a,b)=>score(b)-score(a))[0];
  const tools=skillPatterns.filter(([,re])=>re.test(target)&&experience.some(s=>re.test(s))).map(([name])=>name);
  const retained=intro.filter((s,i)=>i===0||/\d/.test(s));
  const introCount=retained.length;
  if(focus&&best)retained.push(best);
  else if(tools.length)retained.push('Work experience includes '+tools.slice(0,3).join(', ')+'.');
  else if(best)retained.push(best);
  if(introCount&&retained.length>introCount)
    return [...new Set(retained)].join(' ');
  if(lead?.credit==='brief')retained.push('Directed AI agents and reviewed their work on '+lead.topic+'.');
  else if(lead)retained.push('Project focus — '+lead.topic+'.');
  return [...new Set(retained)].join(' ');
}
// A related topic is not evidence of the requested responsibility.
export function projectFit(claim,job,score=topicScorer(job,true)){
  const requested=requiredText(job);
  if(!requested.trim()||!score(claim.topic))return 'No clear match';
  const title=requested.trim().split('\n')[0];
  if(title.length<=95&&/\barchitects?\b/i.test(title)&&claim.credit!=='architecture')return 'Transferable';
  const topic=claim.topic.toLowerCase();
  const exact=requested.toLowerCase().includes(topic)||
    taskMatches(requested).some(([,,direct])=>direct.test(topic))||
    skillPatterns.some(([,pattern])=>pattern.test(topic)&&pattern.test(requested));
  const handsOn=['personal','assisted'].includes(claim.credit)&&claim.category!=='documentation';
  const role=handsOn||[
    [/\b(routing|approval rules|handoffs?|orchestration|dispatch)\b/i,['policy']],
    [/\b(requirements|specifications|acceptance criteria)\b/i,['brief','requirements']],
    [/\b(architect\w*|system design)\b/i,['architecture']],
    [/\b(coordinat\w*|supervis\w*|directing)\b/i,['brief','directed','coordination']],
    [/\b(validat\w*|testing|evaluation)\b/i,['validation']],
    [/\b(review\w*|auditing)\b/i,['reviewed','review']],
  ].some(([pattern,roles])=>pattern.test(requested)&&roles.includes(claim.credit));
  return exact&&role?'Direct':'Transferable';
}
export function combinedResume(person,entries,{focus=false,targeted=false,preserve=false,job=""}={}){
  if(preserve){focus=true;targeted=false}
  if(targeted){
    focus=true;
    if(!job.trim())throw Error('Add a job description under Job match & skills.');
  }
  if(!entries.length)throw Error('Approve a contribution before export.');
  const names=new Set(),login=entries[0].ctx.username.toLowerCase();
  const projects=entries.flatMap(({ctx,claims})=>{
    if(ctx.username.toLowerCase()!==login)throw Error('Use one GitHub account per résumé.');
    if(ctx.mode==='demo'&&entries.length>1)throw Error('Keep fictional examples separate.');
    const key=ctx.repo.toLowerCase();
    if(names.has(key))throw Error('This project is already included.');
    names.add(key);
    const checked=resumeModel(person,ctx,claims);
    const groups=new Map();
    for(const claim of checked.claims){
      const root=appRoot(claim.file);
      if(!groups.has(root))groups.set(root,{...checked,project:root&&!checked.privateSnapshot?ctx.repo+' / '+root:checked.project,claims:[]});
      groups.get(root).claims.push(claim);
    }
    return [...groups.values()];
  });
  const privateGroups=projects.filter(p=>p.privateSnapshot);
  const groupKey=p=>JSON.stringify([p.claims[0].evidence.source||p.claims[0].evidence.url.split('/pull/')[0],appRoot(p.claims[0].file)]);
  privateGroups.sort((a,b)=>lexical(groupKey(a),groupKey(b)));
  if(privateGroups.length>1)privateGroups.forEach((p,i)=>p.project+=' '+(i+1));
  // Only rank after validating every source claim, including those outside the cut.
  const fields={...projects[0].person};
  if(focus&&!preserve)fields.skills=tailorSkills(fields.skills,job);
  const total=projects.reduce((n,p)=>n+p.claims.length,0);
  let selected=projects;
  if(focus){
    const score=topicScorer(job.trim()||fields.role,targeted||preserve);
    // Role fit breaks topical ties. A role alone cannot qualify a project.
    const request=requiredText(job);
    const roleFit=c=>targeted&&(
      (/\b(architect\w*|system design)\b/i.test(request)&&c.credit==='architecture')||
      (/\b(validat\w*|testing|evaluation|quality assurance)\b/i.test(request)&&c.credit==='validation')||
      (/\b(requirements|specifications|stakeholders?)\b/i.test(request)&&['brief','requirements'].includes(c.credit))||
      (/\b(coordinat\w*|directing|oversee)\b/i.test(request)&&['brief','coordination','directed'].includes(c.credit))||
      (/\b(review|audit)\b/i.test(request)&&['review','reviewed'].includes(c.credit)));
    const rank=c=>score(c.topic);
    const tiers=new Map();
    if(preserve||targeted)for(const group of projects)for(const c of group.claims)
      tiers.set(c,['No clear match','Transferable','Direct'].indexOf(projectFit(c,job,score)));
    const compare=(a,b)=>rank(b)-rank(a)||(tiers.get(b)||0)-(tiers.get(a)||0)||Number(roleFit(b))-Number(roleFit(a));
    const ranked=projects.map(p=>({...p,claims:p.claims.slice().sort((a,b)=>compare(a,b)||lexical(sourceKey(a),sourceKey(b)))}))
      .sort((a,b)=>compare(a.claims[0],b.claims[0])||Number(a.privateSnapshot)-Number(b.privateSnapshot)||lexical(groupKey(a),groupKey(b)));
    const minimum=targeted?Math.max(1,Math.ceil(rank(ranked[0].claims[0])/2)):0;
    const seen=new Set();
    selected=preserve?ranked:[];
    if(!preserve)for(const group of ranked){
      const claims=[];
      for(const claim of group.claims){
        if(rank(claim)<minimum)continue;
        const key=claim.text.toLowerCase();
        if(seen.has(key))continue;
        seen.add(key);
        claims.push(claim);
        if(claims.length===2)break;
      }
      if(claims.length)selected.push({...group,claims});
      if(selected.length===(targeted?3:7))break;
    }
  }
  if(targeted&&selected.length)fields.summary=targetedSummary(fields,topicScorer(job,true),job,selected[0].claims[0]);
  if(!selected.length)throw Error('No relevant approved projects found. Review the job or choose All approved.');
  return {preserve,targeted,person:fields,projects:selected,sample:projects[0].sample,total,focus,approvedProjects:projects,
    split:focus&&!!fields.experience&&selected.length>1,claims:selected.flatMap(p=>p.claims)};
}
const md=value=>String(value).replace(/[\\`*_#<>\[\]\|]/g,'\\$&');
export function resumeSections(model){
  const groups=model.projects||[model],p=model.person;
  // Leave short drafts continuous. Keep the final project with supporting skills.
  const longSingle=model.targeted&&groups.length===1&&p.experience.length>=1350&&
    (p.skills.length+p.education.length+p.certifications.length)>0;
  const sections=[{heading:'Summary',content:p.summary}];
  if(model.split)sections.push({heading:'Featured project',groups:groups.slice(0,1)});
  sections.push({heading:'Experience',content:p.experience},
    {heading:model.split?'Additional projects':'Projects',groups:groups.slice(model.split?1:0),page:model.split||longSingle},
    {heading:'Skills',content:p.skills},{heading:'Education',content:p.education},{heading:'Certifications',content:p.certifications});
  return sections.filter(s=>s.content||s.groups);
}
export function markdownResume(model){
  const {person}=model;
  const lines=[...(model.sample?['**FICTIONAL SAMPLE — NOT FOR SUBMISSION**','']:[]),'# '+md(person.name||'Your name'),md(person.role),md(person.contact),''];
  for(const section of resumeSections(model)){
    lines.push('## '+section.heading);
    if(section.groups){
      for(const group of section.groups)lines.push('### '+md(group.project),...group.claims.map(c=>'- '+md(c.text)),'');
    }else lines.push(md(section.content),'');
  }
  return lines.join('\n').trim()+'\n';
}
export function evidenceReport(model){
  if(model.projects){
    if(model.projects.length===1)return evidenceReport(model.projects[0]);
    return {notice:'Private evidence. Keep this file separate from your résumé.',projects:model.projects.map(evidenceReport)};
  }
  return {project:model.project,fictionalSample:model.sample,notice:model.privateSnapshot?'Confidential local export. Metadata is user-supplied and unverified. Personal involvement is self-reported.':'Candidate confirmation is self-reported. Public GitHub metadata establishes PR account attribution, merge and changed files, not sole authorship or impact.',claims:model.claims.map(({text,classification,evidence})=>({text,classification,evidence}))};
}

// GitHub CLI JSON is user-provided evidence. Never follow links or fetch missing metadata.
export function privateImport(rows,login){
  const username=parseUsername(login);
  const envelope=Array.isArray(rows)?null:rows;
  if(envelope)rows=envelope.rows;
  if(!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('Choose an export with 1–100 pull requests.');
  const seen=new Set(),prs=[];
  let repo;
  for(const row of rows){
    const link=typeof row?.url==='string' && row.url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)$/);
    if(!link||!Number.isSafeInteger(row.number)||String(row.number)!==link[2]||seen.has(row.number))throw Error('Invalid or duplicate pull request.');
    const name=parseRepository(link[1]);
    if(repo && name!==repo)throw Error('Use one repository per file.');
    repo=name;seen.add(row.number);
    if(typeof row.author?.login!=='string'||row.author.login.toLowerCase()!==username.toLowerCase()||row.state!=='MERGED')continue;
    const date=row.mergedAt;
    if(typeof date!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString()!==date.slice(0,-1)+'.000Z')throw Error('Invalid merge date.');
    if(typeof row.title!=='string'||row.title.length>1024||!Array.isArray(row.files)||!row.files.length)throw Error('Missing title or files.');
    const files=row.files.slice(0,100).map(f=>f?.path);
    if(files.some(p=>typeof p!=='string'||!p.trim()||p.length>500||/[\x00-\x1f]/.test(p)))throw Error('Invalid file path.');
    prs.push({number:row.number,author:row.author.login,mergedAt:date,title:row.title,repo,url:row.url,files,target:typeof row.baseRefName==='string'?row.baseRefName.slice(0,120):'',findings:recordSignals(row.files,'path'),codeTopics:codeTopics(row.files,'path'),fileLimited:row.files.length>=100||row.changedFiles>files.length});
  }
  if(!prs.length)throw Error('No eligible merged contributions for this account.');
  if(envelope&&(envelope.repo!==repo||!Array.isArray(envelope.paths)||envelope.paths.some(p=>typeof p!=='string'||p.length>500)))throw Error('Invalid repository inventory.');
  const inventory=envelope?{paths:envelope.paths.slice(0,30000),partial:!!envelope.partial||envelope.paths.length>30000}:undefined;
  return {id:crypto.randomUUID(),mode:'private',repo,username,prs,scanned:rows.length,inventory};
}

// Suggestions only. loadCandidate independently checks visibility and authorship.
export async function discoverRepositories(login,fetcher=fetch){
  const user=parseUsername(login).toLowerCase();
  const query=encodeURIComponent('author:'+user+' is:pr is:merged is:public');
  const [search,owned]=await Promise.allSettled([
    githubGet('search/issues?q='+query+'&sort=updated&order=desc&per_page=100',fetcher),
    githubGet('users/'+user+'/repos?type=owner&sort=updated&per_page=100',fetcher)
  ]);
  const issues=search.value?.body?.items, list=owned.value?.body;
  const validSearch=Array.isArray(issues),validOwned=Array.isArray(list);
  if(!validSearch&&!validOwned)throw search.reason||owned.reason||Error('Invalid discovery response. Enter a repository manually.');
  const names=new Map();
  function add(name){
    if(typeof name!=='string'||!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(name)||/\/\.{1,2}$/.test(name))return;
    if(!names.has(name.toLowerCase()))names.set(name.toLowerCase(),name);
  }
  if(validSearch)for(const row of issues.slice(0,100)){
    const prefix='https://api.github.com/repos/';
    if(row?.pull_request&&typeof row.user?.login==='string'&&row.user.login.toLowerCase()===user&&typeof row.repository_url==='string'&&row.repository_url.startsWith(prefix))add(row.repository_url.slice(prefix.length));
  }
  if(validOwned)for(const repo of list.slice(0,100)){
    if(repo?.private===false&&typeof repo.full_name==='string'&&repo.full_name.toLowerCase().startsWith(user+'/'))add(repo.full_name);
  }
  return {repos:[...names.values()],partial:!!(!validSearch||!validOwned||search.value.more||owned.value.more||search.value.body.incomplete_results)};
}

const languages=new Map(Object.entries({
 js:'JavaScript',mjs:'JavaScript',cjs:'JavaScript',jsx:'JavaScript',ts:'TypeScript',tsx:'TypeScript',
 py:'Python',rb:'Ruby',java:'Java',go:'Go',rs:'Rust',php:'PHP',swift:'Swift',kt:'Kotlin',
 css:'CSS',scss:'Sass',html:'HTML',sql:'SQL',cs:'C#',cpp:'C++',sh:'Shell',ps1:'PowerShell',md:'Markdown'
}));
const languageOf=file=>languages.get(file.toLowerCase().split('.').pop());
const topicRules=[
 [/\bcsv\b.*\bvalidat\w*/i,'CSV input validation'],[/\bcsv\b/i,'CSV processing'],
 [/\bpar(sing|ser|se)\b/i,'data parsing'],[/\bsearch\b/i,'search functionality'],
 [/\b(auth|authentication|login)\b/i,'authentication'],[/\bpermissions?\b/i,'access controls'],
 [/\bvalidat\w*/i,'input validation'],[/\bnavigation\b/i,'navigation controls'],
 [/\bfilters?\b/i,'filtering'],[/\bsorting\b/i,'sorting'],[/\b(api|endpoints?)\b/i,'API handling'],
 [/\bexport\w*/i,'data export'],[/\bimport\w*/i,'data import'],[/\bcach(e|ing)\b/i,'caching'],
 [/\berror handling\b/i,'error handling'],[/\blogging\b/i,'logging'],[/\bqueries\b/i,'database queries']
];
export function suggestBullet(ctx,number,file,credit=''){
  if(credit==='policy')return null;
  const pr=ctx?.prs.find(p=>p.number===number);
  if(!pr?.files?.includes(file)||!pr.mergedAt||pr.author.toLowerCase()!==ctx.username.toLowerCase()||pr.repo!==ctx.repo)return null;
  const name=file.split('/').pop().replace(/\.[^.]+$/,'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[._-]+/g,' ');
  const title=pr.title.replace(/[_-]+/g,' ');
  const language=languageOf(file);
  const category=recordPath(file)?'documentation':testPath(file)?'tests':
    /\bfix(es|ed)?\b/i.test(title)?'bugfix':/\brefactor\w*/i.test(title)?'refactor':'implementation';
  // Require a clue in the selected filename. A PR title can narrow that clue.
  if(/\b(remove[ds]?|revert\w*|delete[ds]?|disable[ds]?)\b/i.test(title))return null;
  let topic=pr.codeTopics?.get(file)||pr.findings?.get(file)?.topic;
  if(topic)return {pr:number,file,category,topic,credit,text:credit?bulletText(credit,category,topic):''};
  if(/\bworkflow\b/i.test(name)&&/\brout(e|er|ing)\b/i.test(name+' '+title))topic='workflow routing';
  else if(/\barchitecture\b/i.test(name)&&/\bautomation\b/i.test(title))topic='automation architecture';
  else if(/\bwebhooks?\b/i.test(name)&&/\bsignatures?\b/i.test(title)&&/\bverif\w*/i.test(title))topic='webhook signature verification';
  else if(/\boauth\b/i.test(name)){
    const scope=/\bread *only\b/i.test(name+' '+title)?'read-only ':'';
    topic=scope+(/\brenew\w*|\brefresh\w*/i.test(title+' '+name)?'OAuth token renewal':'OAuth access');
  }else if(/\bsearch\b/i.test(name)&&/\b(styl\w*|css|layout|appearance)\b/i.test(title+' '+file)){
    topic=/\bsearch bar\b/i.test(title)?'search bar styling':'search styling';
  }else if(/\bmap\b/i.test(name)&&/\bzoom\b/i.test(title))topic='map zoom controls';
  else if(/\bpractice\b/i.test(name)&&/\boffline practice\b/i.test(title))topic=/\btraining\b/i.test(title)?'offline training practice':'offline practice';
  else if(/\bqueue\b/i.test(name)&&/\bretr(y|ies)\b/i.test(title))topic='queue retries';
  else if(/\bcsv\b/i.test(name)&&/\bvalidat\w*/i.test(title))topic='CSV input validation';
  else topic=topicRules.find(([rule])=>rule.test(name))?.[1];
  if(!topic)return null;
  return {pr:number,file,category,topic,credit,text:credit?bulletText(credit,category,topic):''};
}

const skillNames=[...new Set([...languages.values(),'React','Angular','Vue','Node.js','Express.js','Django','Flask','FastAPI','Rails','Spring Boot','PostgreSQL','MySQL','SQLite','MongoDB','Redis','REST','API','GraphQL','Git','GitHub Actions','Docker','Kubernetes','AWS','Azure','GCP','Terraform','Linux','CI/CD','Jest','Playwright','Automated testing','Unit testing','Data validation','CSV','JSON','Machine learning','Power BI','Excel','SharePoint','Power Automate','Accessibility','Documentation','Agile','Scrum','Power Apps','Power Platform','Security+','NIST','OAuth','AI automation','Microsoft 365','Windows','Tailscale','YAML'])];
const aliases={'Automated testing':['automated tests','test automation'],'Unit testing':['unit tests'],'Node.js':['nodejs'],'API':['apis'],'Data validation':['input validation'],'CI/CD':['ci cd'],'Rails':['ruby on rails']};
const skillPatterns=skillNames.map(name=>{
  const terms=[name,...(aliases[name]||[])].map(s=>s.replace(/[.+]/g,'\\$&'));
  return [name,new RegExp('(?:^|[^a-z0-9_])(?:'+terms.join('|')+')(?![a-z0-9_])','i')];
});
export function jobReview(job,person,claims){
  job=requiredText(job);
  const text=[person.summary,person.experience,person.skills,person.education,person.certifications,...claims.map(c=>c.text)].join('\n');
  const signals=new Set(),matches=[],missing=[];
  const handsOn=claims.filter(c=>!c.credit||c.credit==="personal"||c.credit==="assisted");
  for(const c of handsOn){
    const lang=languageOf(c.file);
    if(lang)signals.add(lang);
    if(c.category==='tests')signals.add('Automated testing');
    if(c.category==='documentation')signals.add('Documentation');
  }
  for(const [name,pattern] of skillPatterns){
    if(pattern.test(job))(pattern.test(text)?matches:missing).push(name);
    if(handsOn.some(c=>pattern.test(c.topic||'')))signals.add(name);
  }
  return {signals:[...signals],matches,missing};
}

// Only fixed labels and tightly scoped counts survive analysis.
const recordPath=file=>/\.(md|rst|txt)$/i.test(file);
const markerPath=file=>/(^|\/)(README(?:\.\w+)?|CONTEXT\.md|checkpoint\.md|package\.json|pyproject\.toml|Cargo\.toml|go\.mod|pom\.xml)$/i.test(file);
function recordSignals(rows,key){
  const findings=new Map();
  for(const row of rows.slice(0,100)){
    const file=row?.[key],patch=row?.patch;
    if(!file||typeof patch!=='string'||patch.length>65536)continue;
    let hunk=false;
    const added=[];
    for(const line of patch.split('\n')){
      if(line.startsWith('@@')){hunk=/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line);continue;}
      if(hunk&&line[0]==='+'&&line[1]!=='+'&&line.length<2000)added.push(line.slice(1).trim());
    }
    const doc=recordPath(file);
    if(!doc&&!/\.(py|[cm]?[jt]sx?|go|rs|java|cs|php)$/i.test(file))continue;
    const lines=doc?added:added.filter(l=>/^[\w$]/.test(l));
    let topic='',reported='';
    const has=re=>lines.some(l=>re.test(l));
    if(!doc){
      if(has(/\bsqlite3\.connect\(/))topic='SQLite persistence';
      else if(has(/^if not isinstance\(.*#.*fail closed.*dedup/i))topic='duplicate feed prevention';
      else if(has(/^self\.addEventListener\(['"]install.*caches\.open/)&&has(/^self\.addEventListener\(['"]fetch/))topic='offline caching';
      else if(has(/\b(?:requests|httpx)\.(?:post|get|put|patch)\(/))topic='HTTP API integration';
      else if(has(/^def test_.*(?:applied_feed_is_not_new|duplicate.*reject)/))topic='duplicate processing safeguards';
      else if(has(/^def test_.*(?:readback|round_trip)/))topic='data readback checks';
      else if(has(/\b(?:compare_digest|timingSafeEqual)\(/))topic='secure value comparison';
    }else{
      const facts=lines.filter(l=>!/\b(?:proposed|not implemented|TODO|planned|pending|next steps?|unverified|reverted)\b/i.test(l));
      const mentions=re=>facts.some(l=>re.test(l));
      if(mentions(/transactional request tracking/i)&&mentions(/duplicate assignment/i))topic='duplicate request prevention';
      else if(mentions(/multi[- ]agent|agent routing|specialist routing/i))topic='multi-agent orchestration';
      else if(mentions(/approval gates?|supervisor approval/i))topic='approval workflows';
      else if(mentions(/duplicate suppression|idempotenc\w*/i))topic='duplicate processing safeguards';
      else if(mentions(/replay conflicts|evidence[- ]gated/i))topic='evidence review controls';
      else if(mentions(/offline recovery|restored progress/i))topic='offline recovery';
      else if(mentions(/read.only OAuth|OAuth.*read.only/i))topic='read-only OAuth access';
      else if(mentions(/\b(?:row.level security|least privilege)\b/i))topic='access controls';
      if(/(?:checkpoint|receipt|test[-_ ]?results?|verification)/i.test(file)){
        for(const fact of facts){
          const outcome=fact.split(/after implementation /i).pop();
          if(/\b(?:failed|failures?|skipped|expected|baseline|hold|blocked|example|not|only|partial)\b/i.test(outcome))continue;
          for(const sentence of outcome.split(/(?<=[.!?])\s+/)){
            const line=sentence.replace(/^[-*] /,'');
            if(!/^[1-9]\d{0,4}\b.* passed[.!]?$/i.test(line))continue;
            const counts=[];
            const units=/^([1-9]\d{0,4})(?:\/\1)? ((?:(?:Python|JavaScript|unit|integration|embedded browser|browser|regression|automated) )?(?:tests|checks|cases|checkpoints))$/i;
            const parts=line.replace(/ passed[.!]?$/i,'').split(/, (?:and )?| and (?=\d)/);
            for(const part of parts){
              const match=units.exec(part);
              if(match)counts.push(match[1]+' '+match[2]);
              else if(!/^[a-z ]+ (?:simulations|syntax|checks)$/i.test(part)){counts.length=0;break}
            }
            if(counts.length){reported=counts.slice(0,4).join(' and ')+' passed';break}
          }
          if(reported)break;
        }
      }
    }
    if(topic||reported)findings.set(file,{topic,reported});
  }
  return findings;
}
export async function scanTree(ctx,fetcher=fetch){
  if(ctx.mode!=='live')throw Error('Only a public repository can be scanned online.');
  const {body}=await githubGet('repos/'+parseRepository(ctx.repo)+'/git/trees/HEAD?recursive=1',fetcher);
  if(!Array.isArray(body?.tree))throw Error('No file tree available.');
  const paths=body.tree.slice(0,30000).filter(x=>x?.type==='blob'&&typeof x.path==='string'&&x.path.length<=500).map(x=>x.path);
  return {paths,partial:!!body.truncated||body.tree.length>30000};
}
const domains=[
 ['Multi-agent orchestration',/multi[- ]agent|agent (?:coordination|dispatch|routing)|orchestrat/i],
 ['Approval workflows',/\b(?:approval|approvals|human.in.the.loop)\b/i],
 ['Reliability',/reliabil|duplicate|idempoten|retry|recovery|fail.closed/i],
 ['Security',/security|access controls|least privilege|OAuth/i],
 ['OAuth',/\boauth\b/i],['Integration',/integration|webhook|HTTP API/i],
 ['Testing',/\b(?:tests?|testing|validation)\b/i],['Automation',/\bautomation\b/i]
];
export function portfolio(ctx,job='',inventory=ctx.inventory||{paths:[]}){
  const groups=new Map();
  function group(root){
    if(!groups.has(root))groups.set(root,{root,files:[],tags:new Set(),markers:0});
    return groups.get(root);
  }
  for(const pr of ctx.prs)for(const file of pr.files||[]){
    const root=appRoot(file),g=group(root);
    const finding=pr.findings?.get(file);
    const topic=suggestBullet(ctx,pr.number,file)?.topic||'';
    const lang=languageOf(file);
    if(lang)g.tags.add(lang);
    if(testPath(file))g.tags.add('Testing');
    for(const [label,pattern] of domains)if(pattern.test(topic))g.tags.add(label);
    for(const [label,pattern] of skillPatterns)if(pattern.test(topic))g.tags.add(label);
    g.files.push({pr:pr.number,file,topic,reported:finding?.reported||'',marker:markerPath(file)});
  }
  for(const file of inventory.paths){
    if(/(^|\/)(node_modules|vendor|dist|\.git|\.venv)(\/|$)/i.test(file))continue;
    const root=appRoot(file);
    if(root||markerPath(file)){
      const g=group(root||file.split('/').slice(0,-1).join('/'));
      if(markerPath(file))g.markers++;
    }
  }
  const wanted=new Set([...skillPatterns,...domains].filter(([,re])=>re.test(job)).map(([label])=>label));
  return [...groups.values()].map(g=>{
    const matches=[...g.tags].filter(t=>wanted.has(t));
    g.files.sort((a,b)=>Number(!!b.reported)-Number(!!a.reported)||Number(!!b.topic)-Number(!!a.topic));
    return {...g,matches,tags:[...g.tags]};
  }).sort((a,b)=>Number(!!b.files.length)-Number(!!a.files.length)||b.matches.length-a.matches.length||a.root.localeCompare(b.root));
}

export async function workflowSummary(ctx,number,fetcher=fetch){
  const pr=ctx.prs.find(p=>p.number===number);
  if(ctx.mode!=='live'||!pr||!/^[a-f0-9]{40}$/.test(pr.head))throw Error('A public pull request revision is required.');
  const {body,more}=await githubGet('repos/'+ctx.repo+'/actions/runs?event=pull_request&head_sha='+pr.head+'&per_page=100',fetcher);
  if(!Array.isArray(body.workflow_runs))throw Error('No workflow records available.');
  const runs=new Map();
  for(const run of body.workflow_runs){
    if(!Number.isSafeInteger(run?.id)||run.head_sha!==pr.head||run.event!=='pull_request'||
       run.repository?.full_name?.toLowerCase()!==ctx.repo.toLowerCase()||
       !run.pull_requests?.some(p=>p.number===number))continue;
    runs.set(run.id,run.status==='completed'&&run.conclusion==='success');
  }
  if(!runs.size)return 'No matching workflow receipts found';
  const count=[...runs.values()].filter(Boolean).length;
  return count+' successful, '+(runs.size-count)+' other · GitHub Actions'+(more||body.total_count>body.workflow_runs.length?' · partial':'');
}

const profileLimits={name:120,role:120,contact:300,summary:4000,experience:4000,education:4000,certifications:4000,skills:4000};
export function readProfile(text){
  if(/fictional sample\s*[—–-]\s*not for submission/i.test(text))throw Error('Keep fictional samples out of personal imports.');
  const data=Object.fromEntries(Object.keys(profileLimits).map(k=>[k,'']));
  const header=[];
  let key='',found=false;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim().replace(/^#{1,4}\s+/,'');
    if(!line)continue;
    const label=line.toLowerCase().replace(/:$/,'');
    if(/^(?:professional |career |executive )?(summary|profile|objective)$/.test(label))key='summary';
    else if(/^(?:(?:professional|work|employment|career|relevant) )?(?:experience|history|employment)$/.test(label))key='experience';
    else if(/^(?:core |technical |key )*(?:skills|competencies|technologies)$/.test(label))key='skills';
    else if(/^(education|academic background|education and training)$/.test(label))key='education';
    else if(/^(?:professional |licenses and )?(?:certifications?|credentials|certificates)$/.test(label))key='certifications';
    else if(/^(?:(?:selected|featured|personal|key|other|professional|side|technical|additional|relevant|portfolio|open source|software|academic|ai|and|&|automation) )*projects?(?: experience| highlights| & portfolios?)?$|^portfolio$|\bfeatured project\s*\/|^references$|^publications$|^awards$/.test(label))key='skip';
    else{
      if(!key)header.push(line);
      else if(key!=='skip'&&!(header[0]&&line.startsWith(header[0])&&line.includes(' / ')))
        data[key]+=(data[key]?'\n':'')+line;
      continue;
    }
    if(key!=='skip')found=true;
  }
  if(!found)throw Error('No recognized sections. Use headings such as Experience, Skills or Education.');
  if(header.length){
    data.name=header.shift();
    if(header.length&&!/@|https?:|linkedin\.|[0-9]{3}/i.test(header[0]))data.role=header.shift();
    while(header.length&&/@|https?:|linkedin\.|[0-9]{3}/i.test(header[0]))data.contact+=(data.contact?' · ':'')+header.shift();
    data.summary=[...header,data.summary].filter(Boolean).join('\n');
  }
  for(const [field,max] of Object.entries(profileLimits)){
    if(data[field].length>max)throw Error('Shorten '+field+' to '+max+' characters before importing.');
  }
  if(![data.summary,data.skills,data.experience,data.certifications,data.education].some(Boolean))
    throw Error('No usable résumé sections found.');
  return data;
}
export function profileWarnings(data){
  const flags=[];
  for(const field of ['summary','experience','skills','education','certifications']){
    for(const line of (data[field]||'').split('\n')){
      if(/\d[\d,.]*\s*(?:%|\+|\bpercent\b|\byears?\b)|[$€£]\d|\b(?:sole|single-handedly|alone|owned|deployed|production|increased|reduced|saved|faster|guaranteed)\b/i.test(line))
        flags.push(field+' — '+line);
    }
  }
  return flags;
}
export function tailorSkills(skills,job){
  job=requiredText(job);
  if(!job.trim()||!skills)return skills;
  const separator=skills.includes('\n')?'\n':', ';
  if(separator!== '\n'&&/[()[\]{};]/.test(skills))return skills;
  const parts=separator==='\n'?skills.split('\n'):skills.split(/,\s*/);
  const targets=skillPatterns.filter(([,pattern])=>pattern.test(job));
  const score=line=>targets.filter(([,pattern])=>pattern.test(line)).length;
  return parts.sort((a,b)=>score(b)-score(a)).join(separator);
}
export function interviewPrompt(c){
  const questions={
    policy:'Which routing rule did you set and what did you check in the pilot?',
    brief:'What did you ask the agents to do, and how did you review their results?',
    reviewed:'How did you review AI-generated work and decide what needed correction?',
    review:'What did you review, and what feedback did you give?',
    architecture:'Which design tradeoff did you choose and what did AI contribute?',
    coordination:'How did you split the work between agents and handle dependencies?',
    requirements:'What acceptance criteria did you set for the AI-assisted work?',
    validation:'Which result did you check, and what would have counted as a failure?',
    decisions:'Which technical decision was yours and what alternatives did you consider?',
    directed:'How did you direct the AI work and decide when to intervene?',
    assisted:'Which part did you do yourself and which part did AI help with?',
    personal:'What did you personally change and how could you demonstrate it?'
  };
  return c.topic+' — '+questions[c.credit]+' '+(c.verification==='pending'?'What remains unverified?':'What evidence supports your answer?');
}

// A demonstrated task needs an action in work history or an appropriate confirmed
// role. A keyword in the skills list alone cannot supply that evidence.
export function qualificationReview(job,model){
  job=requiredText(job);
  const p=model.person,claims=model.claims;
  const q={demonstrated:[],transferable:[],missing:[],unknown:[]};
  const lines=t=>(t||'').split(/[\n;]|[.!?]\s+/);
  const work=lines(p.experience);
  const statements=[...work,...lines(p.summary),...lines(p.education),...lines(p.certifications),...lines(p.skills)];
  const action=/\b(?:manage[ds]?|buil[dt]|built|develop(?:ed)?|designed?|created?|review(?:ed)?|led|conducted|cut|implemented|automated|analyzed|used|wrote|authored|maintain(?:ed)?|deliver(?:ed)?|directed)\b/i;
  const uncertain=/\b(no|never|without|not|lack\w*|learning|aspir\w*|seeking|unfamiliar)\b/i;
  const handsOn=claims.filter(c=>['personal','assisted'].includes(c.credit));
  const classify=(label,direct,related)=>{
    const cited=statements.filter(line=>direct.test(line));
    if(work.some(line=>direct.test(line)&&action.test(line)&&!uncertain.test(line))||
      handsOn.some(c=>direct.test(c.topic)&&!uncertain.test(c.topic)&&['implementation','tests','bugfix','refactor'].includes(c.category)))
      q.demonstrated.push(label);
    else if(cited.some(s=>uncertain.test(s)))q.unknown.push(label);
    else if(claims.some(c=>direct.test(c.topic))||
       (related&&(statements.some(s=>related.test(s)&&!uncertain.test(s))||claims.some(c=>related.test(c.topic)))))
      q.transferable.push(label);
    else if(cited.length)q.unknown.push(label);
    else q.missing.push(label);
  };
  for(const [label,,direct,related] of taskMatches(job))classify(label,direct,related);
  for(const [label,re] of skillPatterns)if(re.test(job))classify(label,re);
  if(/\b(?:years?|yrs?|degree|certification|licen[cs]e|availability|eligibility|authorized|hours?|assessment|interview)\b/i.test(job))
    q.unknown.push('Check credentials, duration or eligibility with the employer');
  if(!Object.values(q).some(a=>a.length))q.unknown.push('No recognized requirements. Review the posting manually.');
  return q;
}
// Consume exact occurrences first so moving a line never hides a deletion.
function compareLines(original,draft){
  const lines=s=>s.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const available=new Map();
  const next=lines(draft);
  next.forEach((line,i)=>{
    if(!available.has(line))available.set(line,[]);
    available.get(line).push(i);
  });
  const removed=[],used=new Set();
  for(const line of lines(original)){
    const indexes=available.get(line);
    if(indexes?.length)used.add(indexes.pop());
    else removed.push(line);
  }
  const terms=s=>new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]);
  const added=next.map((after,i)=>({after,i,words:terms(after)})).filter(x=>!used.has(x.i));
  const changes=[];
  for(const before of removed){
    const words=terms(before);
    let best=null,score=0.54;
    // Bound similarity work on very large imports. Unpaired rows remain visible.
    if(removed.length*added.length<=20000)for(const row of added){
      if(used.has(row.i))continue;
      let common=0;
      for(const w of words)if(row.words.has(w))common++;
      const overlap=2*common/(words.size+row.words.size);
      if(common>=2&&overlap>score){best=row;score=overlap}
    }
    if(best)used.add(best.i);
    changes.push({kind:best?'Rewritten':'Removed',before,after:best?.after||''});
  }
  for(const row of added)if(!used.has(row.i))changes.push({kind:'Added',before:'',after:row.after});
  return changes;
}
export function compareResume(job,original,model){
  const p=model.person;
  const text=[p.name,p.role,p.contact,p.summary,p.experience,p.skills,p.education,p.certifications,...model.claims.map(c=>c.text)].filter(Boolean).join('\n');
  job=requiredText(job);
  const relevant=[...skillPatterns.filter(([,pattern])=>pattern.test(job)),
    ...taskMatches(job).map(([name,,direct])=>[name,direct])];
  const change=(before,after)=>relevant.filter(([,pattern])=>pattern.test(after)&&!pattern.test(before)).map(([name])=>name);
  const words=t=>(t.match(/\S+/g)||[]).length;
  const openings=model.claims.map(c=>c.text.split(' ').slice(0,3).join(' '));
  const numbers=t=>new Set(t.match(/\b\d+(?:\.\d+)?(?:%|\+)?/g)||[]);
  const retained=numbers(text);
  const omittedNumbers=[...numbers(original)].filter(n=>!retained.has(n)).length;
  const explicit=relevant.filter(([,pattern])=>pattern.test(job));
  const count=t=>explicit.filter(([,pattern])=>pattern.test(t)).length;
  const coverage=[count(original),count(text),explicit.length];
  const verdict=!explicit.length?'Insufficient comparison':omittedNumbers||change(text,original).length?'Review omissions':
    coverage[1]>coverage[0]?'Coverage improved':'No coverage gain';
  const changes=compareLines(original,text);
  const gate=original.trim()&&verdict==='Coverage improved'&&!changes.some(row=>row.before)&&
    !model.sample&&model.claims.length?'Review draft':'Keep original';
  return {gate,changes,coverage,verdict,omittedNumbers,before:words(original),after:words(text),gained:change(original,text),lost:change(text,original),
    repeats:openings.length-new Set(openings).size};
}
export function taskMatchesForLead(job,c){
  const related=taskMatches(requiredText(job)).filter(([,,direct,adjacent])=>direct.test(c.topic)||adjacent.test(c.topic));
  return related.length?'First bullet relates to '+related.map(([name])=>name).join(', ')+'.':
    'No task family identified for the first bullet. Review its fit manually.';
}
