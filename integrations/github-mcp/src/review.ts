import {Octokit} from '@octokit/rest';
import {createAppAuth} from '@octokit/auth-app';
import {readFileSync} from 'node:fs';
import {config, reviewBranch, safePath, type Config} from './config.js';
import {Repository} from './github.js';

export type Target='microfixd'|'powerband';
export type Scope={repo:string,id:number,ref:string,defaultRef:string,readRefs:string[]};
const primary={repo:'100--full-AI-MICROFIXD',id:1377793671,ref:'main',defaultRef:'main',readRefs:[]};
export function targets(env:NodeJS.ProcessEnv):Record<Target,Scope>{
  const repo=env.POWERBAND_REPO, id=Number(env.POWERBAND_REPO_ID),ref=env.POWERBAND_BASE;
  const defaultRef=env.POWERBAND_DEFAULT||'Main';
  const readRefs=[...new Set([defaultRef,...(env.POWERBAND_READ_REFS||'').split(',').map(x=>x.trim()).filter(Boolean)])];
  const validRef=(v:string)=>v.length<=180 && v.split('/').every(part=>
    /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(part)&&!part.includes('..')&&!part.endsWith('.lock')&&!part.endsWith('.'));
  if(!repo||!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(repo)||repo.toLowerCase()===primary.repo.toLowerCase()
      ||!Number.isSafeInteger(id)||id<=0||id===primary.id||!ref||!validRef(ref)||ref.startsWith('mcp/')
      ||readRefs.length>16||readRefs.some(r=>!validRef(r)||r.startsWith('mcp/')))
    throw Error('Invalid Powerband repository, numeric ID, base or read references');
  return {microfixd:primary,powerband:{repo,id,ref,defaultRef,readRefs}};
}
export function profile(env: NodeJS.ProcessEnv, target: Target) {
  const scopes=targets(env);
  const {repo,ref}=scopes[target];
  const key = target.toUpperCase();
  const token = env[key+'_READ_KEY'];
  const writes = env.MCP_ALLOW_WRITES === 'true';
  const writeToken = writes ? env[key+'_WRITE_KEY'] : undefined;
  const valid = (s?: string) => !!s && /^[A-Za-z0-9_-]{40,128}$/.test(s);
  if(!valid(token) || (writes && !valid(writeToken))) throw Error('Missing or invalid key for '+target);
  const keys = Object.keys(scopes).flatMap(n=>['READ','WRITE'].map(t=>env[n.toUpperCase()+'_'+t+'_KEY'])).filter(Boolean);
  if(new Set(keys).size !== keys.length) throw Error('Every client key must be distinct');
  return config({GITHUB_REPO:repo,GITHUB_REF:ref,MCP_TOKEN:token,MCP_WRITE_TOKEN:writeToken,
    MCP_ALLOW_WRITES:writes?'true':'false',MCP_ALLOWED_ORIGINS:env.BRIDGE_ORIGIN});
}

export function installScope(scope:Scope, write:boolean) {
  const level = write ? 'write' as const : 'read' as const;
  return {repositoryIds:[scope.id],permissions:{contents:level,issues:level,pull_requests:level}};
}
export function githubFactory(env:NodeJS.ProcessEnv) {
  const scopes=targets(env);
  const appId=Number(env.BRIDGE_APP_ID),installationId=Number(env.BRIDGE_INSTALLATION_ID);
  if(![appId,installationId].every(n=>Number.isSafeInteger(n)&&n>0)||!env.BRIDGE_KEY_FILE)
    throw Error('Set BRIDGE_APP_ID, BRIDGE_INSTALLATION_ID and BRIDGE_KEY_FILE');
  const privateKey=readFileSync(env.BRIDGE_KEY_FILE,'utf8');
  const auth=createAppAuth({appId,privateKey,installationId});
  return (target:Target,write:boolean) => {
    const api=new Octokit({request:{timeout:20000,redirect:'error'},log:{debug(){},info(){},warn(){},error(){}}});
    api.hook.before('request',async options=>{
      const {token}=await auth({type:'installation',installationId,...installScope(scopes[target],write)});
      options.headers.authorization='Bearer '+token;
    });
    return api;
  };
}

export const reviewTools=new Set(['connection','read_file','list_directory','get_prs','get_issues',
  'create_branch','create_file','update_file','create_issue','create_pr']);
export function checkArgs(a:Record<string,unknown>,binding:Scope) {
  if(typeof a.branch==='string' || (typeof a.ref==='string' &&
    a.ref!==binding.ref && !binding.readRefs.includes(a.ref))){
    const name=reviewBranch(String(a.branch??a.ref));
    if(!/^mcp\/[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(name)) throw Error('Use mcp/ followed by a short slug');
  }
  if(typeof a.path==='string' && a.path){
    safePath(a.path);
    if(!a.path.split('/').every(p=>/^[A-Za-z0-9_@+()[\]-][A-Za-z0-9_@+.()[\] -]*$/.test(p) &&
       !/(^|[._-])(credential[s]?|secret[s]?|id_rsa|id_ed25519|private[-_]?key)([._-]|$)|\.(p12|pfx|jks|kdbx|keystore)$/i.test(p)))
      throw Error('Restricted path');
  }
  for(const k of ['title','message','content','body']){
    const v=a[k];
    if(typeof v==='string' && (v.includes('\0')||/-----BEGIN [^\r\n]*PRIVATE KEY-----|github_pat_|gh[pousr]_[A-Za-z0-9]{20,}/.test(v)))
      throw Error('Blocked binary or possible credential');
  }
}

export function safeFailure(error:unknown){
  const e=error as {status?:number,response?:{headers?:Record<string,string>},message?:string};
  const id=e?.response?.headers?.['x-github-request-id'];
  if(Number.isInteger(e?.status)){
    const hints:Record<number,string>={401:'Verify the app credentials',403:'Check app grants, rules and rate limits',
      404:'Check installation, branch and path',409:'Refresh file and review changes',422:'Check existing refs, input and pull request eligibility'};
    return 'GitHub HTTP '+e.status+' · '+(hints[e.status!]??'Check GitHub before retrying')+
      (id && /^[a-z0-9:.-]+$/i.test(id)?' · request '+id:'');
  }
  if(/^(Restricted path|Invalid repository path|Blocked binary|Write access is disabled|Writes require|Use mcp\/|Secret file|File exceeds|Path is not|Content exceeds|Binary file|Result exceeds|Repository mismatch)/.test(e?.message??''))return e.message!;
  return 'Operation failed. Verify GitHub state before retrying.';
}

export class ReviewRepository extends Repository {
  constructor(cfg:Config,api:Octokit,readonly binding:Scope){super(cfg,api);}
  async connection(){
    const {data:r}=await this.api.repos.get(this.scope);
    if(r.id!==this.binding.id || r.default_branch!==this.binding.defaultRef || r.archived || r.disabled)
      throw Error('Repository mismatch or unavailable');
    const {data:c}=await this.api.repos.getCommit({...this.scope,ref:this.cfg.ref});
    return {repository:this.name,readRefs:this.binding.readRefs,defaultBranch:r.default_branch,base:this.cfg.ref,head:c.sha,private:r.private,issuesEnabled:r.has_issues};
  }
  async issue(title:string,body:string){
    const {data}=await this.api.issues.create({...this.scope,title,body});
    return {number:data.number,url:data.html_url};
  }
}

// Return compact receipts instead of echoing PR bodies, GitHub profiles or file contents on a write.
export function summary(name:string,value:any){
  switch(name){
    case 'get_prs': case 'get_issues':
      return value.map((v:any)=>({number:v.number,title:v.title,state:v.state,url:v.html_url,branch:v.head?.ref}));
    case 'create_file': case 'update_file': return {path:value.content.path,sha:value.content.sha,commit:value.commit.sha,url:value.commit.html_url};
    case 'create_branch': return {ref:value.ref,head:value.object.sha};
    case 'create_pr': return {number:value.number,url:value.html_url,draft:value.draft};
    default:return value;
  }
}
