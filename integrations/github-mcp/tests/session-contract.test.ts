import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createApp,createMcp} from '../src/server.js';
import {config} from '../src/config.js';
import {Repository} from '../src/github.js';
import {Memory} from '../src/memory.js';

test('session contract survives real MCP discovery, validation and write authority',async()=>{
  const cfg=config({MCP_TOKEN:'read-test',MCP_WRITE_TOKEN:'write-test',MCP_ALLOW_WRITES:'true'});
  const calls:unknown[][]=[];
  const memory=Object.assign(new Memory(cfg),{session:async(...args:unknown[])=>{calls.push(args);return {version:1};}});
  const repo=new Repository(cfg,{} as any);
  const app=createApp(cfg,write=>createMcp(cfg,write,repo,memory));
  const listener=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>listener.once('listening',resolve));
  const url=new URL('http://127.0.0.1:'+(listener.address() as any).port+'/mcp');
  const writer=new Client({name:'session-writer-test',version:'1'});
  const reader=new Client({name:'session-reader-test',version:'1'});
  const connect=(client:Client,token:string)=>client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+token}}}));
  try{
    await connect(writer,'write-test');await connect(reader,'read-test');
    const tools=await writer.listTools();
    const session=tools.tools.find(t=>t.name==='update_session');assert.ok(session);
    assert.equal(tools.tools.length,22);assert.equal(session.annotations?.destructiveHint,true);
    const state={nested:{items:[1,true,null]},message:'preserve'};
    const input={session_id:'session-1',state,expected_version:0};
    assert.equal((await reader.callTool({name:'update_session',arguments:input})).isError,true);
    assert.equal(calls.length,0);
    const invalid=await writer.callTool({name:'update_session',arguments:{...input,expected_version:-1}}).catch(e=>{assert.match(String(e),/invalid|input|validation|schema/i);return {isError:true};});
    assert.equal(invalid.isError,true);assert.equal(calls.length,0);
    const result=await writer.callTool({name:'update_session',arguments:input});
    assert.equal(result.isError,undefined);assert.deepEqual(calls,[[repo.name,'session-1',state,0]]);
  }finally{await writer.close();await reader.close();await new Promise<void>(resolve=>listener.close(()=>resolve()));}
});
