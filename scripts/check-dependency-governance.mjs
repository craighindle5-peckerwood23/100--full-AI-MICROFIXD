import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const weight={NONE:0,PATCH:1,MINOR:2,MAJOR:3};
const version=s=>typeof s==='string'&&s.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
export function classifyVersion(from,to){
  if(from===to)return 'NONE';
  const a=version(from),b=version(to);
  if(!a||!b)return 'MINOR'; // new/removed entries, ranges, non-semver, graph changes require review
  const [am,an,ap]=a.slice(1,4).map(Number),[bm,bn,bp]=b.slice(1,4).map(Number);
  if(am!==bm||(am===0&&an!==bn))return 'MAJOR';
  if(an!==bn||a[4]||b[4]||bp<ap)return 'MINOR';
  return 'PATCH';
}
const stable=x=>JSON.stringify(x===undefined?null:x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const specSections=['dependencies','devDependencies','optionalDependencies','peerDependencies','overrides'];
function asMap(lock){if(!lock||![2,3].includes(lock.lockfileVersion)||!lock.packages||typeof lock.packages!=='object')throw Error('Unsupported or missing npm lockfile packages');return lock.packages;}
export function dependencyChanges(lockfile,oldLock,newLock,oldManifest,newManifest){
  const a=oldLock?asMap(oldLock):{},b=newLock?asMap(newLock):{};
  if(!newLock||!newManifest)throw Error('Package removal requires explicit migration: '+lockfile);
  const changes=[];
  const add=(path,from,to,tier,detail)=>changes.push({lockfile,path,from:from??null,to:to??null,tier,detail});
  for(const section of specSections){
    const before=oldManifest?.[section]||{},after=newManifest[section]||{};
    if(section!=='overrides'&&stable(after)!==stable(b['']?.[section]||{}))throw Error('Manifest and lockfile mismatch: '+lockfile+' '+section);
    for(const key of [...new Set([...Object.keys(before),...Object.keys(after)])].sort()){
      if(stable(before[key])===stable(after[key]))continue;
      const from=typeof before[key]==='string'?before[key]:stable(before[key]),to=typeof after[key]==='string'?after[key]:stable(after[key]);
      add('manifest:'+section+':'+key,from,to,classifyVersion(from,to),'manifest-spec');
    }
  }
  for(const path of [...new Set([...Object.keys(a),...Object.keys(b)])].sort()){
    if(path===''||stable(a[path])===stable(b[path]))continue;
    const from=a[path]?.version??null,to=b[path]?.version??null;
    let tier=classifyVersion(from,to);
    if(tier==='NONE')tier='MINOR'; // integrity, source or graph metadata changed at same version
    add(path,from,to,tier,'resolved-package');
  }
  return changes;
}
export function highestTier(changes){return changes.reduce((tier,c)=>weight[c.tier]>weight[tier]?c.tier:tier,'NONE');}
const sameSet=(a,b)=>a.length===new Set(a).size&&b.length===new Set(b).size&&stable([...a].sort())===stable([...b].sort());
const key=c=>stable([c.lockfile,c.path,c.from,c.to]);
const nonempty=x=>typeof x==='string'&&x.trim().length>0;

export function enforcePolicy({changes,paths,migrations,protectedPaths,policy,pr}){
  if(policy.version!==1)throw Error('Unsupported dependency policy version');
  const tier=highestTier(changes);
  if(tier==='NONE')return {tier,reviewRequired:false};
  if(paths.includes(policy.protectedManifest)||paths.some(p=>protectedPaths.includes(p)))throw Error('Dependency change touches protected boundary');
  if((tier==='MINOR'||tier==='MAJOR')&&pr?.autoMerge)throw Error('Automatic merge is prohibited for '+tier);
  if(tier!=='MAJOR'){
    if(tier==='MINOR'&&changes.some(c=>c.detail==='manifest-spec'||c.from===c.to||!version(c.from)||!version(c.to))&&pr&&!pr.approved)
      throw Error('Compatibility-risk dependency change requires human review');
    return {tier,reviewRequired:tier==='MINOR'};
  }
  if(migrations.length!==1)throw Error('Major upgrade requires exactly one dedicated migration audit');
  const {path:recordPath,record}=migrations[0];
  if(!record||!nonempty(record.reason)||!Array.isArray(record.audit)||!record.audit.length||!record.audit.every(nonempty)||!Array.isArray(record.changes)||!Array.isArray(record.files))
    throw Error('Incomplete migration audit');
  const locks=[...new Set(changes.map(c=>c.lockfile))];
  if(locks.length!==1||record.lockfile!==locks[0])throw Error('Major migration must target one lockfile');
  if(!sameSet(record.changes.map(key),changes.map(key))||!record.changes.every(c=>nonempty(c.reason)))throw Error('Migration audit does not cover exact dependency changes and reasons');
  if(!sameSet(record.files,paths.filter(p=>p!==recordPath)))throw Error('Migration audit does not cover exact changed files');
  const scope=locks[0].slice(0,-'package-lock.json'.length);
  for(const path of record.files){
    if(path===policy.protectedManifest||protectedPaths.includes(path))throw Error('Protected migration path: '+path);
    if(scope&&!path.startsWith(scope)&&!policy.migrationAdditionalPaths.includes(path))throw Error('Major migration contains unrelated path: '+path);
    if(path.startsWith('.github/')||path.startsWith('governance/')||path==='AGENTS.md'||path.startsWith('scripts/check-dependency-governance'))throw Error('Major migration cannot alter its own governance: '+path);
  }
  if(pr&&!pr.approved)throw Error('Major migration requires independent human approval of current head');
  return {tier,reviewRequired:true};
}
export function approvalForHead(reviews,head,author){
  const latest=new Map();
  const ordered=[...reviews].sort((a,b)=>String(a.submitted_at).localeCompare(String(b.submitted_at))||a.id-b.id);
  for(const r of ordered){
    if(!r.user||r.user.login===author||r.user.type!=='User'||!['OWNER','MEMBER','COLLABORATOR'].includes(r.author_association))continue;
    if(['APPROVED','CHANGES_REQUESTED','DISMISSED'].includes(r.state))latest.set(r.user.login,r);
  }
  return ![...latest.values()].some(r=>r.state==='CHANGES_REQUESTED')&&[...latest.values()].some(r=>r.state==='APPROVED'&&r.commit_id===head);
}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024});
const list=ref=>new Set(git('ls-tree','-r','--name-only','-z',ref).split('\0').filter(Boolean));
const jsonAt=(ref,path,files)=>files.has(path)?JSON.parse(git('show',ref+':'+path)):null;
async function currentReview(event,head){
  if(!event.pull_request)return undefined;
  const token=process.env.GH_TOKEN;
  if(!token||!process.env.GITHUB_REPOSITORY)throw Error('Review evidence unavailable');
  const url=(process.env.GITHUB_API_URL||'https://api.github.com')+'/repos/'+process.env.GITHUB_REPOSITORY+'/pulls/'+event.pull_request.number;
  const get=async target=>{
    const response=await fetch(target,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}});
    if(!response.ok)throw Error('Review evidence HTTP '+response.status);
    return response.json();
  };
  const p=await get(url);
  if(p.head.sha!==head)throw Error('PR head moved; rerun validation');
  const reviews=[];
  for(let page=1;;page++){
    const batch=await get(url+'/reviews?per_page=100&page='+page);
    if(!Array.isArray(batch))throw Error('Invalid review evidence');
    reviews.push(...batch);
    if(batch.length<100)break;
    if(page>=100)throw Error('Review evidence exceeds bounded pagination');
  }
  return {autoMerge:!!p.auto_merge,approved:approvalForHead(reviews,head,p.user.login)};
}
async function main(){
  const [base,head]=process.argv.slice(2);
  if(!/^[a-f0-9]{40}$/.test(base||'')||!/^[a-f0-9]{40}$/.test(head||''))throw Error('Usage: check-dependency-governance.mjs <base SHA> <head SHA>');
  const oldFiles=list(base),newFiles=list(head),paths=git('diff','--name-only','-z',base,head).split('\0').filter(Boolean);
  const policyPath='governance/dependency-policy.json';
  // Once policy is adopted, evaluate against base policy; candidate cannot weaken it.
  const policy=jsonAt(base,policyPath,oldFiles)||jsonAt(head,policyPath,newFiles);
  if(!policy)throw Error('Missing dependency policy');
  const boundary=jsonAt(base,policy.protectedManifest,oldFiles);
  if(!boundary?.files)throw Error('Missing protected boundary manifest');
  const lockfiles=new Set(paths.filter(p=>/(^|\/)package-lock\.json$/.test(p)));
  for(const p of paths.filter(p=>/(^|\/)package\.json$/.test(p)))lockfiles.add(p.slice(0,-'package.json'.length)+'package-lock.json');
  const changes=[];
  for(const lockfile of lockfiles){
    const manifest=lockfile.slice(0,-'package-lock.json'.length)+'package.json';
    changes.push(...dependencyChanges(lockfile,jsonAt(base,lockfile,oldFiles),jsonAt(head,lockfile,newFiles),jsonAt(base,manifest,oldFiles),jsonAt(head,manifest,newFiles)));
  }
  const migrations=paths.filter(p=>p.startsWith(policy.migrationDirectory)&&p.endsWith('.json')).map(path=>({path,record:jsonAt(head,path,newFiles)}));
  const event=process.env.GITHUB_EVENT_PATH?JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')):{};
  const tier=highestTier(changes);
  const pr=tier==='NONE'?undefined:await currentReview(event,head);
  const result=enforcePolicy({changes,paths,migrations,protectedPaths:Object.keys(boundary.files),policy,pr});
  console.log(JSON.stringify({base,head,...result,changes,approval:pr?pr.approved:'candidate-only; PR review still required'},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Dependency governance rejected:',e.message);process.exitCode=1;});
