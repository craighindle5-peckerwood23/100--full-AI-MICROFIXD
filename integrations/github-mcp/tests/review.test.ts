import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {bridge} from '../src/bridge.js';
import {targets,profile,installScope, type Target} from '../src/review.js';
const env={POWERBAND_REPO:'test-project',POWERBAND_REPO_ID:'881122',POWERBAND_BASE:'release/pilot',POWERBAND_READ_REFS:'feature/example',MICROFIXD_READ_KEY:'a'.repeat(48),MICROFIXD_WRITE_KEY:'b'.repeat(48),POWERBAND_READ_KEY:'c'.repeat(48),POWERBAND_WRITE_KEY:'d'.repeat(48),MCP_ALLOW_WRITES:'true'};
const scopes=targets(env);
const powerbandRefs=scopes.powerband.readRefs;
test('Public sources require an explicit private target, separate from review branches',()=>{
  for(const entry of [{POWERBAND_REPO_ID:'1377793671'},{POWERBAND_REPO:'../other'},{POWERBAND_BASE:'mcp/test'},{POWERBAND_REPO:''},{POWERBAND_DEFAULT:'mcp/live'},{POWERBAND_READ_REFS:'bad/../path'}])
    assert.throws(()=>targets({...env,...entry}));
});
const sha='2'.repeat(40);
const expected=['connection','read_file','list_directory','get_prs','get_issues'];
test('Fail closed on incomplete or reused credentials',()=>{
  assert.throws(()=>profile({...env,MICROFIXD_READ_KEY:''},'microfixd'));
  assert.throws(()=>profile({...env,MICROFIXD_WRITE_KEY:env.POWERBAND_READ_KEY},'powerband'));
  assert.equal(profile({...env,MCP_ALLOW_WRITES:'false'},'microfixd').writeToken,undefined);
});
for(const target of ['microfixd','powerband'] as Target[]){
 test(target+': read and write tools, branch protections, isolation and stale SHA',async()=>{
   const scope=scopes[target];
   const readKey=target==='powerband'?env.POWERBAND_READ_KEY:env.MICROFIXD_READ_KEY;
   const writeKey=target==='powerband'?env.POWERBAND_WRITE_KEY:env.MICROFIXD_WRITE_KEY;
   const other=target==='microfixd'?env.POWERBAND_WRITE_KEY:env.MICROFIXD_WRITE_KEY;
   assert.deepEqual(installScope(scope,true).repositoryIds,[scope.id]);
   assert.equal(installScope(scope,false).permissions.contents,'read');
   assert.equal(installScope(scope,true).permissions.issues,'write');
   const calls:any[]=[];
   let wrongIdentity=false;
   const app=bridge(env,(t,write)=>{
     const record=(a:any)=>{assert.equal(t,target);assert.ok(write);assert.equal(a.repo,scope.repo);calls.push(a);};
     return {repos:{
       get:async()=>({data:{id:wrongIdentity?123:scope.id,default_branch:t==='powerband'?'Main':'main'}}),
       getCommit:async(a:any)=>{assert.equal(a.ref,scope.ref);return {data:{sha}};},
       getContent:async(a:any)=>({data:{type:'file',encoding:'base64',size:4,sha,content:'dGVzdA=='}}),
       createOrUpdateFileContents:async(a:any)=>{
        if(a.sha&&a.sha!==sha)throw {status:409,message:'do not leak details',response:{headers:{'x-github-request-id':'12:ABC'}}};
        record(a);return {data:{content:{sha,path:a.path},commit:{sha}}};
       }},
       issues:{create:async(a:any)=>{record(a);return {data:{number:11}};}},
       git:{createRef:async(a:any)=>{record(a);return {data:{ref:a.ref,object:{sha}}};}},
       pulls:{create:async(a:any)=>{record(a);return {data:{draft:a.draft,number:12}};}}
     } as any;
   });
   const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
   const base='http://127.0.0.1:'+(server.address() as any).port+'/'+target;
   const clients:Client[]=[];
   const login=async(key:string)=>{
     const client=new Client({name:'review',version:'1'});clients.push(client);
     await client.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+key}}}));
     return client;
   };
   try{
    assert.equal((await fetch(base+'/tools',{headers:{authorization:'Bearer '+other}})).status,401);
    assert.equal((await fetch(base+'/tools',{headers:{origin:'https://untrusted.invalid'}})).status,403);
    assert.equal((await fetch(base+'/tools',{headers:{'x-bridge-key':writeKey}})).status,200);
    assert.equal((await fetch(base+'/tools',{headers:{'x-bridge-key':writeKey,Authorization:'Bearer '+readKey}})).status,400);
    const reader=await login(readKey),writer=await login(writeKey);
    const branch='mcp/test-write';
    assert.deepEqual((await reader.listTools()).tools.map(t=>t.name).sort(),[...expected].sort());
    assert.equal((await reader.callTool({name:'create_branch',arguments:{branch}})).isError,true);
    const tools=(await writer.listTools()).tools.map(t=>t.name);
    assert.deepEqual(tools.sort(),[...expected,'create_branch','create_pr','create_issue','create_file','update_file'].sort());
    const run=async(name:string,args:object={},ok=true)=>{
      const result=await writer.callTool({name,arguments:args});
      assert.equal(!result.isError,ok,JSON.stringify(result.content));
      return (result.content as any)[0].text;
    };
    assert.equal(JSON.parse(await run('connection')).base,scope.ref);
    assert.equal(JSON.parse(await run('read_file',{path:'src/test.ts'})).content,'test');
    for(const ref of powerbandRefs)await run('read_file',{path:'README.md',ref},target==='powerband');
    for(const b of ['main','Main','release/pilot','mcp/../main','mcp/a.lock'])await run('create_branch',{branch:b},false);
    const file={branch,path:'src/test.ts',message:'test',content:'change'};
    for(const path of ['.env','.github/workflows/build.yml','foo/../README.md','auth.pem','private.key','a/%2e%2e'])await run('create_file',{...file,path},false);
    await run('update_file',file,false);
    const error=await run('update_file',{...file,sha:'5'.repeat(40)},false);
    assert.match(error,/409.*12:ABC/);assert.doesNotMatch(error,/leak/);
    wrongIdentity=true;await run('create_branch',{branch},false);wrongIdentity=false;
    assert.equal(calls.length,0);
    await run('create_branch',{branch});await run('create_file',file);await run('update_file',{...file,sha});
    await run('create_issue',{title:'issue',body:'test'});await run('create_pr',{branch,title:'draft',body:'review'});
    assert.equal(calls.length,5);assert.equal(calls[0].ref,'refs/heads/'+branch);
    assert.equal(calls[0].sha,sha);assert.equal(calls[1].branch,branch);
    assert.equal(calls[2].sha,sha);assert.equal(calls[4].base,scope.ref);assert.equal(calls[4].draft,true);
   }finally{for(const c of clients)await c.close();server.close();}
 });
}
