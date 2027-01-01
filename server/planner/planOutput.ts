/** Parse provider formatting without weakening plan or tool authorization checks. */
export function parsePlanOutput(content:string):unknown[] {
 let text=content.trim();
 const fence=/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(text);
 if(fence)text=fence[1].trim();
 let value:unknown;
 try{value=JSON.parse(text);}catch{throw Object.assign(new Error('INVALID_PLAN_JSON'),{code:'INVALID_PLAN_JSON'});}
 if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&'steps' in value)value=(value as {steps:unknown}).steps;
 if(!Array.isArray(value)||!value.length||value.length>8)throw Object.assign(new Error('INVALID_PLAN'),{code:'INVALID_PLAN'});
 return value;
}
export function planningErrorCode(error:unknown):string {
 if(error instanceof SyntaxError)return 'INVALID_PLAN_JSON';
 const candidate=String((error as {code?:unknown})?.code??(error instanceof Error?error.message:''));
 return /^[A-Z][A-Z0-9_]{1,79}$/.test(candidate)?candidate:'PLANNING_FAILED';
}

/** Durable, bounded stop diagnostics; never persist raw provider error strings. */
export function planningErrorDetails(error:unknown):{code:string;reasons:string[]} {
 const code=planningErrorCode(error);
 const assessment=(error as {assessment?:{reasons?:unknown}}|null)?.assessment;
 const reasons=Array.isArray(assessment?.reasons)?assessment.reasons.filter((reason):reason is string=>typeof reason==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(reason)).slice(0,8):[];
 return {code,reasons};
}


/** Only a complete single-action command can select an explicit plan.
 * Text never grants authority. Other objectives still need the portfolio planner. */
export function capabilityCheckPlan(objective:string, permissions:unknown) {
 const command=objective.trim().replace(/\s+/g,' ').toLowerCase();
 if(!/^(run|execute) (the )?(authorized )?list_system_capabilities( tool)?\.?$/.test(command)
    && command!=='execute the authorized list_system_capabilities tool. return its actual results, mission id, tool execution id, and persisted verification evidence. do not simulate execution.')return null;
 const name='list_system_capabilities';
 if(!Array.isArray(permissions)||!permissions.includes(name))throw new Error('CAPABILITY_SCOPE_REQUIRED');
 return [{
  agent_id:null,tool_permissions:[name],input_context:{objective},
  expected_output_schema:{
   type:'object',required:['result'],additionalProperties:false,
   properties:{result:{type:'object',required:['tools'],properties:{
    tools:{type:'array',minItems:1,items:{type:'object',required:['name'],properties:{name:{type:'string',minLength:1}}}}
   }}}
  },
  subtasks:[{agent_id:null,tool_request:{name,arguments:{}},input:{objective}}]
 }];
}
