// Canonical GitHub MCP domain inputs, independent of validation and transport libraries.
type Modifiers = { readonly optional?: boolean; readonly default?: string | number | boolean };
export type Field = Modifiers & (
  | { readonly kind: 'string'; readonly min?: number; readonly max?: number; readonly pattern?: string; readonly format?: 'uuid' }
  | { readonly kind: 'integer'; readonly min?: number; readonly max?: number }
  | { readonly kind: 'boolean' }
  | { readonly kind: 'enum'; readonly values: readonly [string, ...string[]] }
  | { readonly kind: 'record' }
);
export type Shape = Readonly<Record<string, Field>>;
const short = {kind:'string',min:1,max:200} as const;
const page = {kind:'integer',min:1,max:100,default:1} as const;
const positive = {kind:'integer',min:1} as const;
const optionalShort = {...short,optional:true} as const;
const stateFilter = {kind:'enum',values:['open','closed','all'],default:'open'} as const;
const memoryKind = {kind:'enum',values:['context','decision','plan','note']} as const;
const taskStatus = {kind:'enum',values:['pending','running','completed','blocked']} as const;
export const toolContracts = {
  search_repo: {query:short,page},
  read_file: {path:short,ref:optionalShort},
  list_directory: {path:{kind:'string',max:200,default:''},ref:optionalShort},
  get_commit_history: {path:optionalShort,page},
  get_prs: {state:stateFilter,page},
  get_issues: {state:stateFilter,page},
  analyze_pr: {number:positive},
  analyze_issue: {number:positive},
  search_code: {query:short,page},
  analyze_architecture: {query:optionalShort},
  semantic_code_search: {query:{kind:'string',min:1,max:6000},limit:{kind:'integer',min:1,max:30,default:10}},
  reindex_repository: {vectors:{kind:'boolean',default:true}},
  create_branch: {branch:short},
  create_file: {path:short,content:{kind:'string',max:200000},branch:short,message:short},
  update_file: {path:short,content:{kind:'string',max:200000},branch:short,message:short,sha:{kind:'string',pattern:'^[a-f0-9]{40}$'}},
  create_pr: {branch:short,title:short,body:{kind:'string',max:30000}},
  read_project_memory: {table:{kind:'enum',values:['agent_memory','agent_tasks','session_state']},session_id:optionalShort},
  write_project_memory: {session_id:short,kind:memoryKind,content:{kind:'string',min:1,max:30000}},
  create_task: {session_id:short,title:short},
  update_task: {id:{kind:'string',format:'uuid'},status:taskStatus,expected_version:positive},
  update_session: {session_id:short,state:{kind:'record'},expected_version:{kind:'integer',min:0}},
  sandbox_run: {code:{kind:'string',min:1,max:30000},lang:{kind:'enum',values:['javascript','typescript']},session_id:short,approval_id:optionalShort},
} as const satisfies Record<string,Shape>;
export type ToolName = keyof typeof toolContracts;
export type SessionState = Record<string,unknown>;
