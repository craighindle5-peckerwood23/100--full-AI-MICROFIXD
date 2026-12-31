'use strict';
const el=id=>document.getElementById(id), val=id=>el(id).value;
let loaded=null,tools=[],id=0;
function status(message,failed=false,url){
  const out=el('status');
  out.textContent=message;
  out.className=failed?'bad':'';
  if(url?.startsWith('https://github.com/craighindle5-peckerwood23/')){
    const a=document.createElement('a');a.href=url;a.rel='noreferrer';a.target='_blank';
    a.textContent=' View on GitHub';out.append(a);
  }
}
function reset(){
  tools=[];loaded=null;el('work').hidden=true;
  for(const name of ['key','path','title','body','message','content'])el(name).value='';
  el('results').textContent='';el('results').hidden=true;el('branch').value='mcp/';
  const power=val('project')==='powerband';
  el('target').textContent=power?'Powerband Automotive Intelligence':'Microfixd';
  el('source').options.length=2;

  el('source').selectedIndex=0;status('Disconnected');
}
el('clear').onclick=reset;el('project').onchange=reset;
el('key').oninput=()=>{tools=[];el('work').hidden=true;loaded=null;};
window.addEventListener('pagehide',reset);reset();
async function rpc(method,params){
  const r=await fetch('/'+val('project')+'/mcp',{method:'POST',credentials:'omit',redirect:'error',
    headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+val('key')},
    body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params}),signal:AbortSignal.timeout(40000)});
  if(!r.ok)throw Error('Bridge HTTP '+r.status+' · check project and bridge key.');
  const data=await r.json();
  if(data.error)throw Error('MCP error '+data.error.code);
  return data.result;
}
async function call(name,args={}){
  if(!tools.includes(name))throw Error('Tool unavailable for this key.');
  const data=await rpc('tools/call',{name,arguments:args});
  if(data.isError)throw Error(data.content[0].text);
  return JSON.parse(data.content[0].text);
}
function action(button,fn){
  el(button).onclick=async()=>{
    const inputs=[...document.querySelectorAll('button,input,textarea,select')];
    inputs.forEach(n=>n.disabled=true);
    try{await fn();}catch(error){status(error.message,true);}
    finally{inputs.forEach(n=>n.disabled=false);}
  };
}
action('connect',async()=>{
  el('work').hidden=true;status('Checking GitHub…');
  tools=(await rpc('tools/list',{})).tools.map(t=>t.name);
  const c=await call('connection');
  el('target').textContent=c.repository+' / '+c.base;
  el('source').options.length=2;
  for(const ref of c.readRefs)el('source').add(new Option(ref,ref));
  el('work').hidden=false;
  const writer=tools.includes('create_branch');
  document.querySelectorAll('[data-write]').forEach(b=>b.hidden=!writer);
  status('Read verified · '+c.head.slice(0,9)+(writer?' · Write tools enabled, pending a successful write':' · Read only'));
});
function ref(){return val('source')==='branch'?val('branch'):val('source')||undefined;}
function display(v){el('results').textContent=JSON.stringify(v,null,2);el('results').hidden=false;}
for(const [button,tool] of [['prs','get_prs'],['issues','get_issues'],['list','list_directory']]){
  action(button,async()=>{
    display(await call(tool,button==='list'?{path:val('path'),ref:ref()}:{}));status('Results below');
  });
}
action('read',async()=>{
  if(val('content')&&!confirm('Replace the current editor text?'))return;
  const f=await call('read_file',{path:val('path'),ref:ref()});
  loaded=f;el('content').value=f.content;status('Read '+f.path+' at '+f.ref+' · '+f.sha.slice(0,9));
});
for(const [button,name] of [['branchNew','create_branch'],['create','create_file'],['update','update_file'],['issue','create_issue'],['pr','create_pr']]){
  action(button,async()=>{
    const branch=val('branch'),path=val('path'),args={branch};
    if(button==='create'||button==='update'){
      if(!path||!val('message')||!val('content'))throw Error('A path, full file and message are required.');
      Object.assign(args,{path,content:val('content'),message:val('message')});
      if(button==='update'){
        if(!loaded||loaded.path!==path||loaded.ref!==branch)throw Error('Read this file from the selected review branch first.');
        args.sha=loaded.sha;
        if(loaded.content.includes('\r\n'))args.content=args.content.replaceAll('\n','\r\n');
      }
    }
    if(button==='issue'||button==='pr'){
      if(button==='issue')delete args.branch;
      Object.assign(args,{title:val('title'),body:val('body')});
    }
    if(!confirm('Confirm '+name+' on '+el('target').textContent+'?\n'+
      [args.branch,args.path,args.title,args.message].filter(Boolean).join('\n')+'\nThis may publish content or trigger CI.'))return;
    const result=await call(name,args);
    if(result.commit)loaded=null;
    if(button==='branchNew')el('source').value='branch';
    status(name+' succeeded · '+(result.commit||result.ref||'#'+result.number),false,result.url);
  });
}
