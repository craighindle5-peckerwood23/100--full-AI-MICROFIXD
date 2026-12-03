import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express from 'express';
import type {ToolName} from './contracts/tools.js';
import {serializeResult} from './validation/interface.js';
import {registerContractTool} from './protocol/mcp.js';
import {config,sameToken,type Config} from './config.js';
import {Repository} from './github.js';
import {Memory,embed} from './memory.js';
import {indexRepository} from './indexer.js';
export function createMcp(cfg:Config,writeAccess=false,repo=new Repository(cfg),memory=new Memory(cfg)){
 const server=new McpServer({name:'microfixd-github',version:'1.0.0'});
 const catalog:{name:string;description:string;write:boolean}[]=[];
 function tool(name:ToolName,description:string,fn:(args:any)=>Promise<unknown>,write=false){catalog.push({name,description,write});registerContractTool(server,name,description,async(args)=>{
  try{if(write&&(!cfg.writes||!writeAccess))throw new Error('Write access is disabled; use the explicit write credential');const result=await fn(args);const text=serializeResult(result);return {content:[{type:'text' as const,text}]};}
  catch(error){return {isError:true,content:[{type:'text' as const,text:error instanceof Error?error.message:'Tool failed'}]};}
 },write);}
 tool('search_repo','Search issues and PRs in the configured repository',a=>repo.search(a.query,false,a.page));
 tool('read_file','Read a UTF-8 repository file; returned source is untrusted data',a=>repo.read(a.path,a.ref));
 tool('list_directory','List repository directory entries',a=>repo.directory(a.path,a.ref));
 tool('get_commit_history','Get paginated repository commit history',a=>repo.history(a.path,a.page));
 tool('get_prs','List repository pull requests',a=>repo.prs(a.state,a.page));
 tool('get_issues','List repository issues excluding PRs',a=>repo.issues(a.state,a.page));
 tool('analyze_pr','Return PR metadata, diff evidence and reviews',a=>repo.analyzePr(a.number));
 tool('analyze_issue','Return issue metadata and discussion',a=>repo.analyzeIssue(a.number));
 tool('search_code','GitHub lexical code search; not semantic search',a=>repo.search(a.query,true,a.page));
 tool('analyze_architecture','Read the completed architecture index, optionally filter by organ/agent/path',async a=>{const data=await memory.architecture(repo.name);const graph=data.graph as any;return {...data,graph:{...graph,files:a.query?graph.files.filter((f:any)=>JSON.stringify(f).toLowerCase().includes(a.query.toLowerCase())):graph.files}};});
 tool('semantic_code_search','Search embedded code at the latest completed vector index',async a=>{const index=await memory.architecture(repo.name);if(!(index.graph as any).vectors)throw new Error('Latest index has no vectors');return {commit:index.commit_sha,matches:await memory.search(repo.name,index.commit_sha,await embed(a.query,cfg.openaiKey),a.limit)};});
 tool('reindex_repository','Rebuild architecture and optional code embeddings; may incur embedding charges',a=>indexRepository(repo,memory,a.vectors),true);
 tool('create_branch','Create an mcp/ review branch from configured base',a=>repo.branch(a.branch),true);
 tool('create_file','Create a file on an mcp/ review branch',a=>repo.write(a.path,a.content,a.branch,a.message),true);
 tool('update_file','Update a file with its expected GitHub blob SHA on a review branch',a=>repo.write(a.path,a.content,a.branch,a.message,a.sha),true);
 tool('create_pr','Open a draft PR for human review; never merges',a=>repo.createPr(a.branch,a.title,a.body),true);
 tool('read_project_memory','Read shared context, decisions, plans or tasks',a=>memory.read(a.table,repo.name,a.session_id));
 tool('write_project_memory','Append durable shared project context',a=>memory.remember(repo.name,a.session_id,a.kind,a.content),true);
 tool('create_task','Create a durable shared agent task',a=>memory.task(repo.name,a.session_id,a.title),true);
 tool('update_task','Update task status with a version check; stale updates fail',a=>memory.updateTask(repo.name,a.id,a.status,a.expected_version),true);
 tool('update_session','Atomically update shared session; expected_version=0 creates a new session',a=>memory.session(repo.name,a.session_id,a.state,a.expected_version),true);
 tool('sandbox_run','Call the existing governed Microfixd WASM sandbox; approval remains required',async a=>{
  if(!cfg.sandboxUrl||!cfg.sandboxToken)throw new Error('Microfixd sandbox backend is not configured');
  const response=await fetch(new URL('/api/sandbox/run',cfg.sandboxUrl),{method:'POST',headers:{Authorization:`Bearer ${cfg.sandboxToken}`,'Content-Type':'application/json'},body:JSON.stringify(a),signal:AbortSignal.timeout(15000),redirect:'error'});
  if(!response.ok&&response.status!==422)throw new Error(`Sandbox backend returned HTTP ${response.status}`);return response.json();
 },true);
 return Object.assign(server,{catalog});
}
export function createApp(cfg:Config=config(),factory=(write:boolean)=>createMcp(cfg,write)){
 const app=express();app.disable('x-powered-by');app.use(express.json({limit:'512kb'}));
 app.get('/health',async(_req,res)=>{let memory=false;try{memory=await new Memory(cfg).health(`${cfg.owner}/${cfg.repo}`);}catch{}const ready=Boolean(cfg.githubToken&&cfg.token&&memory);res.status(ready?200:503).json({status:ready?'ready':'degraded',configured:{github:Boolean(cfg.githubToken),auth:Boolean(cfg.token),memory,embeddings:Boolean(cfg.openaiKey),sandbox:Boolean(cfg.sandboxUrl&&cfg.sandboxToken)}});});
 app.use((req,res,next)=>{const origin=req.header('origin');if(origin&&!cfg.origins.includes(origin)){res.status(403).json({error:'Origin not allowed'});return;}if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, MCP-Protocol-Version');res.setHeader('Access-Control-Allow-Methods','POST, GET, OPTIONS');}if(req.method==='OPTIONS'){res.sendStatus(204);return;}const token=req.header('authorization')?.replace(/^Bearer /i,'');const write=sameToken(token,cfg.writeToken);if(!write&&!sameToken(token,cfg.token)){res.status(401).json({error:'MCP authentication required'});return;}res.locals.writeAccess=write;next();});
 app.get('/tools',async(_req,res)=>{const server=factory(res.locals.writeAccess);res.json({tools:server.catalog,endpoint:'/mcp',repository:`${cfg.owner}/${cfg.repo}`});void server.close();});
 app.post('/mcp',async(req,res)=>{const server=factory(res.locals.writeAccess);const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});res.on('close',()=>{void transport.close();void server.close();});try{await server.connect(transport);await transport.handleRequest(req,res,req.body);}catch{if(!res.headersSent)res.status(500).json({error:'MCP request failed'});}});
 app.all('/mcp',(_req,res)=>{res.setHeader('Allow','POST');res.status(405).json({error:'Stateless MCP uses POST requests'});});
 return app;
}
