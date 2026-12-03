import test from 'node:test';
import assert from 'node:assert/strict';
import {toolContracts,type ToolName} from '../src/contracts/tools.js';
import {zodValidation} from '../src/validation/zod.js';
import {serializeResult} from '../src/validation/interface.js';

const sha='a'.repeat(40);
const samples:Record<ToolName,unknown>={
  search_repo:{query:'query'},read_file:{path:'src/a.ts'},list_directory:{},
  get_commit_history:{},get_prs:{},get_issues:{},analyze_pr:{number:1},analyze_issue:{number:2},
  search_code:{query:'term'},analyze_architecture:{},semantic_code_search:{query:'test'},
  reindex_repository:{},create_branch:{branch:'mcp/test'},
  create_file:{path:'a.ts',content:'',branch:'mcp/test',message:'test'},
  update_file:{path:'a.ts',content:'',branch:'mcp/test',message:'test',sha},
  create_pr:{branch:'mcp/test',title:'test',body:''},
  read_project_memory:{table:'session_state'},write_project_memory:{session_id:'s',kind:'note',content:'x'},
  create_task:{session_id:'s',title:'test'},update_task:{id:'123e4567-e89b-12d3-a456-426614174000',status:'pending',expected_version:1},
  update_session:{session_id:'s',state:{nested:{a:[1,null,true]},extra:'value'},expected_version:0},
  sandbox_run:{code:'1+1',lang:'javascript',session_id:'s'}
};
test('all 22 canonical tools accept existing valid input',()=>{
  assert.equal(Object.keys(toolContracts).length,22);
  for(const name of Object.keys(samples) as ToolName[])assert.equal(zodValidation.validate(toolContracts[name],samples[name]).ok,true,name);
});
test('defaults, optional input, normalization and opaque state preserve the existing contract',()=>{
  for(const [name,input,expected] of [
    ['search_repo',{query:'a',extra:true},{query:'a',page:1}],
    ['list_directory',{}, {path:''}],['get_prs',{}, {state:'open',page:1}],
    ['reindex_repository',{}, {vectors:true}],['semantic_code_search',{query:'a'},{query:'a',limit:10}],
    ['update_session',samples.update_session,samples.update_session]
  ] as const)assert.deepEqual(zodValidation.validate(toolContracts[name],input),{ok:true,value:expected});
});
test('invalid contracts fail closed with normalized issues',()=>{
  for(const [name,input] of [
    ['update_session',{session_id:'s',state:[],expected_version:0}],
    ['update_session',{session_id:'s',state:{},expected_version:-1}],
    ['update_session',{session_id:'',state:{},expected_version:0}],
    ['update_task',{id:'not-uuid',status:'pending',expected_version:1}],
    ['search_repo',{query:'a',page:101}],['search_repo',{query:'a',page:1.5}],
    ['create_file',{path:'a',content:'x'.repeat(200001),branch:'mcp/a',message:'a'}],
    ['update_file',{path:'a',content:'',branch:'mcp/a',message:'a',sha:'bad'}],
    ['sandbox_run',{code:'a',lang:'python',session_id:'s'}],
    ['read_project_memory',{table:'private_table'}]
  ] as const){
    const result=zodValidation.validate(toolContracts[name],input);
    assert.equal(result.ok,false,name);
    if(!result.ok){assert.ok(result.issues.length);assert.ok(result.issues.every(x=>x.code==='INVALID_INPUT'));}
  }
});
test('serialization preserves payload and enforces existing byte budget',()=>{
  assert.equal(serializeResult({x:[1,null]}),'{"x":[1,null]}');
  assert.throws(()=>serializeResult('x'.repeat(300001)),/response budget/);
});
