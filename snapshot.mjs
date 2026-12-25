// Optional local preparation for private code review. Requires an existing GitHub CLI login.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

function readGitHub(endpoint){
  const data=execFileSync('gh',['api','--hostname','github.com','--method','GET',endpoint],
    {encoding:'utf8',maxBuffer:12*1024*1024,stdio:['ignore','pipe','pipe']});
  return JSON.parse(data);
}
export function snapshot(repo,picks,read=readGitHub){
  if(!/^[\w-]+\/[\w-][\w.-]*$/.test(repo||'')||!picks.length||picks.length>100)throw Error('Invalid selection');
  const scan=picks[0]==='--portfolio';
  if(scan)picks=picks.slice(1);
  if(!picks.length)throw Error('Choose at least one file');
  const byPR=new Map();
  for(const pick of picks){
    const parsed=/^([1-9]\d{0,9}):([^\x00-\x1f]{1,500})$/.exec(pick);
    if(!parsed)throw Error('Use NUMBER:path');
    const n=Number(parsed[1]);
    if(!byPR.has(n))byPR.set(n,new Set());
    byPR.get(n).add(parsed[2]);
  }
  const {login}=read('user');
  if(!login)throw Error('No signed-in account');
  const rows=[];
  for(const [number,paths] of byPR){
    const endpoint='repos/'+repo+'/pulls/'+number;
    const pr=read(endpoint);
    if(pr.number!==number||pr.state!=='closed'||!pr.merged_at||pr.user?.login!==login||
       pr.html_url!=='https://github.com/'+repo+'/pull/'+number)throw Error('Ineligible PR');
    const changed=read(endpoint+'/files?per_page=100');
    const files=[...paths].map(path=>{
      const match=changed.find(f=>f.filename===path);
      if(!match)throw Error('Selected path missing');
      const patch=match.patch;
      return {path,...(typeof patch==='string'&&patch.length<=65536?{patch}:{})};
    });
    rows.push({number,baseRefName:pr.base?.ref,url:pr.html_url,author:{login},title:pr.title,state:'MERGED',mergedAt:pr.merged_at,changedFiles:pr.changed_files,files});
  }
  let output=rows;
  if(scan){
    const data=read('repos/'+repo+'/git/trees/HEAD?recursive=1');
    const paths=data.tree.slice(0,30000).filter(f=>f.type==='blob'&&f.path.length<=500).map(f=>f.path);
    output={repo,paths,partial:!!data.truncated||data.tree.length>30000,rows};
  }
  const json=JSON.stringify(output);
  if(Buffer.byteLength(json)>2*1024*1024)throw Error('File too large');
  return json;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [, ,repo,...picks]=process.argv;
    const data=snapshot(repo,picks);
    writeFileSync('private-review.json',data,{flag:'wx',mode:0o600});
    console.log('Created private-review.json. It can contain source code. Keep it private.');
  }catch{
    console.error('Cannot prepare snapshot. Check your existing gh login, exact repository, merged PRs, paths in the first 100 files, size and unused output filename.');
    process.exitCode=1;
  }
}
