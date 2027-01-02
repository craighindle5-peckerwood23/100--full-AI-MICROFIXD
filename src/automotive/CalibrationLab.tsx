import React,{useEffect,useState} from 'react';
import type {sessionView} from '../../server/automotive/obd/interpreter';
import Wideband from './Wideband';
import {cellValue,changes,checksum,csvOf,demo,identifier,linkContext,parseGrid,profile,simulate,stage,type Grid,type Bench} from './calibration';

const csvLink=(g:Grid)=>'data:text/csv;charset=utf-8,'+encodeURIComponent(csvOf(g));
const tabs=['Calibration','Wideband λ','Flash & recovery'] as const;
export default function CalibrationLab({session}:{session?:ReturnType<typeof sessionView>}){
 const [link]=useState(()=>linkContext(location.hash));
 const [base,baseline]=useState(()=>parseGrid(demo)),[draft,setDraft]=useState(base);
 const [example,setExample]=useState(true),[tab,select]=useState<typeof tabs[number]>('Calibration');
 const [point,focus]=useState([0,0]),[entry,type]=useState('1'),[problem,warn]=useState('');
 const [part,setPart]=useState(''),[cal,setCal]=useState('');
 const [history,remember]=useState<Grid[]>([]),[bench,setBench]=useState<Bench|null>(null);
 const [receipt,save]=useState(''),[busy,loading]=useState(false);
 const diff=changes(base,draft),[row,col]=point;
 const bound=identifier.test(part)&&identifier.test(cal);
 const ready=bound&&!example&&diff.length>0;
 useEffect(()=>{
  let cancelled=false;
  save('');
  if(link&&ready)void Promise.all([checksum(csvOf(base)),checksum(csvOf(draft))]).then(([before,after])=>{
   if(!cancelled)save(JSON.stringify({format:'powerband-review-v1',...link,part,cal,table:base.kind,before,after,edited:diff.length,
    preview:diff.slice(0,8),hardwareVerified:false},null,2));
  }).catch(()=>{if(!cancelled)warn('Cannot generate review digests in this browser.');});
  return ()=>{cancelled=true;};
 },[base,draft,part,cal,link,ready]);
 function pick(g:Grid,i:number,j:number){focus([i,j]);type(String(g.cells[i][j]));warn('');}
 function replace(g:Grid){save('');setDraft(g);pick(g,row,col);}
 function edit(e:React.FormEvent){
  e.preventDefault();if(bench)return;
  try{
   const n=cellValue(base.kind,entry);
   if(n===draft.cells[row][col])return;
   const next=structuredClone(draft);next.cells[row][col]=n;
   remember(h=>[...h.slice(-49),draft]);replace(next);
  }catch(err){warn((err as Error).message);}
 }
 async function read(file:File){
  if(bench||busy||!file)return;
  if(diff.length&&!window.confirm('Replace your unsaved table edits?'))return;
  loading(true);
  try{
   if(file.size>65536)throw Error('Use a CSV file of at most 64 KiB.');
   const g=parseGrid(await file.text());
   baseline(g);setDraft(g);setExample(false);pick(g,0,0);remember([]);save('');setPart('');setCal('');
  }catch(err){warn((err as Error).message);}finally{loading(false);}
 }
 function step(action:'stage'|'flash'|'interrupt'|'restore'){
  try{setBench(action==='stage'?stage(base,draft):simulate(bench!,action));warn('');}
  catch(err){warn((err as Error).message);}
 }
 return <details className="ecu-lab" id="calibration" open={Boolean(link)||location.search.includes('tool=calibration')}>
  <summary>Powerband AI · ECU calibration lab</summary>
  <div className="ecu-row"><h3>{profile}</h3><span className="ecu-badge">OFFLINE EDITS · VEHICLE WRITES LOCKED</span></div>
  <small>Target profile only. Match the responding PCM separately. {link?'Powerband project '+link.project.slice(0,8)+' · revision '+link.revision:'Open from a Powerband project for review export.'}</small>
  <nav className="ecu-row" aria-label="Calibration tools">{tabs.map(t=><button type="button" key={t} aria-pressed={tab===t} onClick={()=>{select(t);warn('');}}>{t}</button>)}</nav>
  {problem&&<p role="alert" className="error">{problem}</p>}
  <div hidden={tab!=='Calibration'}>
   <p>{example?'Synthetic practice table. No factory calibration loaded.':'Imported table · source and compatibility unverified.'} Changes stay in this tab until exported.</p>
   <div className="ecu-row">
    <label>Import table CSV<input type="file" accept=".csv" disabled={!!bench||busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f);}}/></label>
    <a href={csvLink(parseGrid(demo))} download="practice.csv">CSV template</a>
   </div>
   <small>First cell defines units (lambda, spark_deg or ve_pct). Columns are RPM. Rows are MAP in kPa. CSV tables cannot be flashed as firmware.</small>
   <div className="ecu-row">
    <label>PCM part number<input maxLength={48} disabled={!!bench} value={part} onChange={e=>{save('');setPart(e.target.value.trim());}}/></label>
    <label>Calibration ID<input maxLength={48} disabled={!!bench} value={cal} onChange={e=>{save('');setCal(e.target.value.trim());}}/></label>
   </div>
   <div className="ecu-row"><b>{draft.kind} · {draft.load.length} × {draft.rpm.length}</b><span>{diff.length} changed cells</span></div>
   <div className="ecu-scroll"><table><thead><tr><th>kPa / rpm</th>{draft.rpm.map(r=><th key={r}>{r}</th>)}</tr></thead>
    <tbody>{draft.cells.map((r,i)=><tr key={i}><th>{draft.load[i]}</th>{r.map((v,j)=><td key={j}>
     <button type="button" aria-label={draft.load[i]+' kPa '+draft.rpm[j]+' rpm'} aria-pressed={row===i&&col===j} data-edited={v!==base.cells[i][j]} onClick={()=>pick(draft,i,j)}>{v}</button>
    </td>)}</tr>)}</tbody></table></div>
   <form className="ecu-row" onSubmit={edit}>
    <label>{draft.load[row]} kPa · {draft.rpm[col]} rpm · original {base.cells[row][col]}<input aria-label="Draft cell value" inputMode="text" disabled={!!bench||busy} value={entry} onChange={e=>type(e.target.value)}/></label>
    <button disabled={!!bench||busy}>Apply cell</button>
    <button type="button" disabled={!!bench||busy||!history.length} onClick={()=>{replace(history.at(-1)!);remember(history.slice(0,-1));}}>Undo</button>
    <button type="button" disabled={!!bench||busy||!diff.length} onClick={()=>{remember([draft]);replace(base);}}>Reset edits</button>
   </form>
   {bench&&<p>End the simulation under Flash &amp; recovery to unlock editing.</p>}
   <div className="ecu-row"><a href={csvLink(base)} download="original-table.csv">Save original table</a>
    <a href={csvLink(draft)} download="draft-table.csv">Export draft CSV</a>
    {link&&receipt?<a href={'data:application/json;charset=utf-8,'+encodeURIComponent(receipt)} download="powerband-review.json">Export Powerband review</a>:link&&<small>Import a table, enter both IDs and edit a cell to export a review.</small>}</div>
  </div>
  <div hidden={tab!=='Wideband λ'}><Wideband session={session}/></div>
  {tab==='Flash & recovery'&&<>
   <h3>Virtual PCM · simulation only</h3>
   <p>Test a table update, interruption and restore in memory. The backup covers a single table. It cannot recover a physical ECU.</p>
   <div className="ecu-row">
    {!bench&&<button type="button" disabled={!diff.length||busy} onClick={()=>step('stage')}>Back up &amp; stage draft</button>}
    {bench?.phase==='staged'&&<><button type="button" onClick={()=>step('flash')}>Simulate flash</button>
    <button type="button" onClick={()=>step('interrupt')}>Simulate interruption</button></>}
    {(bench?.phase==='verified'||bench?.phase==='interrupted')&&<button type="button" onClick={()=>step('restore')}>Restore virtual backup</button>}
    {bench&&bench.phase!=='interrupted'&&<button type="button" onClick={()=>setBench(null)}>End simulation</button>}
   </div>
   <p role="status">{!bench?(diff.length?'Draft available for simulation.':'Apply a calibration edit first.'):({
    staged:'Original table saved in memory. Draft staged.',verified:'Simulated flash readback matched.',interrupted:'Simulation interrupted. Restore required before retry.',restored:'Virtual backup restored and checked.'
   })[bench.phase]}</p>
   <h3>Physical PCM · OEM service</h3>
   <p>{session?.adapter??'No OBD session'} · {session?.state??'disconnected'} · diagnostics only. No live programming or recovery driver registered.</p>
   <p>PCM part {part||'unknown'} · CAL ID {cal||'unknown'} · operator supplied. Verify OEM software part number, supported pass-through, power requirements and exact recovery procedure in the applicable service information.</p>
   <div className="ecu-row"><a href="https://kb.fcawitech.com/print-699.html" target="_blank" rel="noreferrer">Chrysler flash applicability</a>
   <a href="https://kb.fcawitech.com/print-917.html" target="_blank" rel="noreferrer">Legacy J2534 application</a></div>
   <p>Interrupted physical update? Preserve the OEM error and session log. Follow the OEM recovery procedure before any further attempt. This simulator cannot communicate with the vehicle.</p>
  </>}
 </details>;
}
