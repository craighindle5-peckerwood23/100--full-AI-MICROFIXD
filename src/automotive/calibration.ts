export const tables = ['lambda','spark_deg','ve_pct'] as const;
export type Kind = typeof tables[number];
export type Grid = {kind:Kind; rpm:number[]; load:number[]; cells:number[][]};
export const profile = '2006 Dodge Ram 1500 · 5.7L HEMI';
export const demo = 'lambda,1000,2000,3000,4000\n30,1,1,1,1\n60,1,1,1,1\n90,1,1,1,1';
export const identifier = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$/;
export function numeric(s:string){
 if(!/^-?\d{1,6}(?:\.\d{1,6})?$/.test(s.trim())) throw Error('Use a decimal number with up to six digits on each side of the decimal point.');
 return Number(s);
}
export function cellValue(kind:Kind,s:string){
 const v=numeric(s);
 if((kind==='lambda'&&(v<=0||v>3))||(kind==='ve_pct'&&(v<0||v>500))||(kind==='spark_deg'&&Math.abs(v)>180))
  throw Error('Value outside the table format. Format limits do not establish safe engine settings.');
 return v;
}
export function parseGrid(csv:string):Grid {
 if(csv.length>65536)throw Error('Use a table no larger than 64 KiB.');
 const [head,...lines]=csv.trim().split(/\r?\n/).map(l=>l.split(',').map(s=>s.trim()));
 const kind=head[0] as Kind;
 if(!tables.includes(kind))throw Error('First field must be lambda, spark_deg or ve_pct.');
 if(head.length<3||head.length>33||lines.length<2||lines.length>32||lines.some(r=>r.length!==head.length))
  throw Error('Use 2–32 rows and columns of values with matching axes.');
 const rpm=head.slice(1).map(numeric),load=lines.map(r=>numeric(r[0]));
 for(const axis of [rpm,load])if(axis.some((v,i)=>v<0||(i>0&&v<=axis[i-1])))throw Error('Axes must increase without duplicates.');
 return {kind,rpm,load,cells:lines.map(r=>r.slice(1).map(s=>cellValue(kind,s)))};
}
export function csvOf(g:Grid){
 return [[g.kind,...g.rpm],...g.cells.map((r,i)=>[g.load[i],...r])].map(r=>r.join(',')).join('\n')+'\n';
}
export function changes(base:Grid,draft:Grid){
 if(base.kind!==draft.kind||base.rpm.join()!==draft.rpm.join()||base.load.join()!==draft.load.join())throw Error('Map axes differ.');
 return draft.cells.flatMap((row,i)=>row.flatMap((to,j)=>to===base.cells[i][j]?[]:
  [{rpm:base.rpm[j],kPa:base.load[i],from:base.cells[i][j],to}]));
}
export async function checksum(text:string){
 const sum=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
}
// Virtual table memory only. No adapter handles or ECU commands.
export type Bench={backup:string;staged:string;memory:string|null;phase:'staged'|'interrupted'|'verified'|'restored'};
export function stage(base:Grid,draft:Grid):Bench{
 if(!changes(base,draft).length)throw Error('Edit at least one cell first.');
 const backup=csvOf(base);
 return {backup,staged:csvOf(draft),memory:backup,phase:'staged'};
}
export function simulate(b:Bench,action:'flash'|'interrupt'|'restore'):Bench {
 if(action==='restore'){
  if(b.phase!=='interrupted'&&b.phase!=='verified')throw Error('No simulation to recover.');
  const memory=csvOf(parseGrid(b.backup));
  if(memory!==b.backup)throw Error('Backup round trip failed.');
  return {...b,memory,phase:'restored'};
 }
 if(b.phase!=='staged'||b.memory!==b.backup)throw Error('Simulation locked. Recover or reset.');
 if(action==='interrupt')return {...b,memory:null,phase:'interrupted'};
 const memory=csvOf(parseGrid(b.staged));
 if(memory!==b.staged)throw Error('Virtual table readback failed.');
 return {...b,memory,phase:'verified'};
}
export function serialLambda(line:string){
 const m=/^LAMBDA,(\d(?:\.\d{1,5})?),OK$/.exec(line.trim());
 const value=m?Number(m[1]):0;
 return value>0&&value<3?value:null;
}
export function linkContext(hash:string){
 const q=new URLSearchParams(hash.slice(1)),project=q.get('project')||'',revision=q.get('revision')||'';
 if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(project)||!/^\d{1,9}$/.test(revision))return null;
 return {project,revision:Number(revision)};
}
