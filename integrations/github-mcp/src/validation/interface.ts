import type {Shape} from '../contracts/tools.js';

export type ValidationIssue = { readonly code:'INVALID_INPUT'; readonly path:readonly string[]; readonly message:string };
export type ValidationResult = {readonly ok:true;readonly value:Record<string,unknown>} | {readonly ok:false;readonly issues:readonly ValidationIssue[]};
export interface ValidationAdapter {
  // Validation includes normalization (defaults and stripping undeclared fields).
  validate(shape:Shape,input:unknown):ValidationResult;
}

// Preserve the existing transport response budget and JSON encoding.
export function serializeResult(value:unknown):string {
  const text=JSON.stringify(value);
  if(Buffer.byteLength(text)>300000)throw new Error('Result exceeds response budget; narrow the query');
  return text;
}
