import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

function dependencies(source:string){
  const out:string[]=[];
  const tree=ts.createSourceFile('input.ts',source,ts.ScriptTarget.Latest,true);
  const add=(n:ts.Node|undefined)=>{if(n&&ts.isStringLiteralLike(n))out.push(n.text);};
  const walk=(n:ts.Node)=>{
    if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n))add(n.moduleSpecifier);
    if(ts.isImportEqualsDeclaration(n)&&ts.isExternalModuleReference(n.moduleReference))add(n.moduleReference.expression);
    if(ts.isImportTypeNode(n)&&ts.isLiteralTypeNode(n.argument))add(n.argument.literal);
    if(ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||(ts.isIdentifier(n.expression)&&n.expression.text==='require')))add(n.arguments[0]);
    ts.forEachChild(n,walk);
  };walk(tree);return out;
}
const vendor=/^(zod|valibot|arktype|ajv|@sinclair\/typebox)(\/|$)/;
function violations(path:string,source:string){
  return dependencies(source).filter(spec=>
    (vendor.test(spec)&&path!=='validation/zod.ts')||
    (path.startsWith('contracts/')&&!spec.startsWith('./'))||
    (path==='validation/interface.ts'&&vendor.test(spec))||
    (/validation\/zod(\.js)?$/.test(spec)&&path!=='protocol/mcp.ts')
  );
}
const root=fileURLToPath(new URL('../src/',import.meta.url));
function files(dir:string):string[]{return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):e.name.endsWith('.ts')?[join(dir,e.name)]:[]);}
test('migrated source has no validation vendor imports outside its implementation',()=>{
  for(const path of files(root))assert.deepEqual(violations(relative(root,path).replaceAll('\\','/'),readFileSync(path,'utf8')),[],path);
});
test('intentional static, type and dynamic vendor leaks are rejected',()=>{
  for(const code of ["import {z} from 'zod'","export * from 'zod/v4'","type X=import('zod').ZodType","const x=import('zod')","const x=require('zod')"])assert.deepEqual(violations('server.ts',code).length,1);
  assert.equal(violations('contracts/tools.ts',"import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'").length,1);
});
