import {candidatePRs} from './core.mjs';
export function fictionalSample(){
  const repo='demo/csv-validation',username='fictional-dev';
  const records=[
    {number:17,user:{login:username},state:'closed',merged_at:'2026-01-02T00:00:00Z',title:'Add CSV input validation and automated tests'},
    {number:18,user:{login:'fictional-teammate'},state:'closed',merged_at:'2026-01-03T00:00:00Z',title:'Deploy utility'},
    {number:19,user:{login:username},state:'closed',merged_at:null,title:'Unmerged change'}
  ];
  const prs=candidatePRs(records,username,repo).map(p=>({...p,url:'fixture://csv-validation/pull/'+p.number,files:['src/csv.mjs','tests/csv.test.mjs'],fileLimited:false}));
  return {id:crypto.randomUUID(),mode:'demo',repo,username,prs,scanned:records.length,limited:false};
}
