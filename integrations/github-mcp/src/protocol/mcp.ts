import type {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {toolContracts,type ToolName} from '../contracts/tools.js';
import {compileShape,zodValidation} from '../validation/zod.js';

type ToolHandler=(args:any)=>Promise<{content:{type:'text';text:string}[];isError?:boolean}>;
export function registerContractTool(server:McpServer,name:ToolName,description:string,fn:ToolHandler,write:boolean){
  const contract=toolContracts[name];
  // SDK-native validation keeps MCP wire schema, discovery and error behavior.
  server.registerTool(name,{description,inputSchema:compileShape(contract),annotations:{readOnlyHint:!write,destructiveHint:write,openWorldHint:true}},async(args)=>{
    const normalized=zodValidation.validate(contract,args);
    if(!normalized.ok)return {isError:true,content:[{type:'text' as const,text:'Invalid tool input'}]};
    return fn(normalized.value);
  });
}
