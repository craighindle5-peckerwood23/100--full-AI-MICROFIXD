import {z} from 'zod';
import type {Field,Shape} from '../contracts/tools.js';
import type {ValidationAdapter} from './interface.js';

function compile(field:Field):z.ZodTypeAny {
  let schema:z.ZodTypeAny;
  switch(field.kind){
    case 'string': {
      let s=z.string();
      if(field.min!==undefined)s=s.min(field.min);
      if(field.max!==undefined)s=s.max(field.max);
      if(field.pattern!==undefined)s=s.regex(new RegExp(field.pattern));
      if(field.format==='uuid')s=s.uuid();
      schema=s;break;
    }
    case 'integer': {
      let s=z.number().int();
      if(field.min!==undefined)s=s.min(field.min);
      if(field.max!==undefined)s=s.max(field.max);
      schema=s;break;
    }
    case 'boolean':schema=z.boolean();break;
    case 'enum':schema=z.enum([...field.values] as [string,...string[]]);break;
    case 'record':schema=z.record(z.string(),z.unknown());break;
  }
  if(field.optional)schema=schema.optional();
  if(field.default!==undefined)schema=schema.default(field.default);
  return schema;
}

// Only the concrete implementation and MCP bridge see vendor schema objects.
export function compileShape(shape:Shape):Record<string,z.ZodTypeAny> {
  return Object.fromEntries(Object.entries(shape).map(([name,field])=>[name,compile(field)]));
}

export const zodValidation:ValidationAdapter={
  validate(shape,input){
    const result=z.object(compileShape(shape)).safeParse(input);
    if(result.success)return {ok:true,value:result.data};
    return {ok:false,issues:result.error.issues.map(issue=>({
      code:'INVALID_INPUT' as const,path:issue.path.map(String),message:issue.message
    }))};
  }
};
