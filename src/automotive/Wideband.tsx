import React,{useEffect,useRef,useState} from 'react';
import type {sessionView} from '../../server/automotive/obd/interpreter';
import {serialLambda} from './calibration';

type ReadPort={open:(opts:{baudRate:number})=>Promise<void>;readable:ReadableStream<Uint8Array>;close:()=>Promise<void>};
type Point={ms:number;lambda:number};
export default function Wideband({session}:{session?:ReturnType<typeof sessionView>}){
 const [now,time]=useState(Date.now),[baud,setBaud]=useState(115200),[points,update]=useState<Point[]>([]);
 const [active,setActive]=useState(false),[message,say]=useState('No external controller connected.');
 const [valid,setValid]=useState(false);
 const epoch=useRef(0),reader=useRef<ReadableStreamDefaultReader<Uint8Array>|null>(null);
 useEffect(()=>{
  const interval=setInterval(()=>time(Date.now()),500);
  return ()=>{clearInterval(interval);epoch.current++;void reader.current?.cancel().catch(()=>{});};
 },[]);
 async function start(){
  const serial=(navigator as Navigator&{serial?:{requestPort:()=>Promise<ReadPort>}}).serial;
  if(!serial){say('Web Serial unavailable. Use a compatible desktop browser for this input.');return;}
  const id=++epoch.current;
  let port:ReadPort|undefined,stream:ReadableStreamDefaultReader<Uint8Array>|undefined;
  const stop=()=>id!==epoch.current;
  setActive(true);update([]);setValid(false);say('Choose the wideband controller port, separate from your vehicle adapter.');
  try{
   port=await serial.requestPort();if(stop())return;
   await port.open({baudRate:baud});if(stop())return;
   stream=port.readable.getReader();reader.current=stream;
   const decode=new TextDecoder();let buffer='';
   say('Connected. Waiting for valid controller frames.');
   while(!stop()){
    const {value,done}=await stream.read();if(done||stop())break;
    buffer+=decode.decode(value,{stream:true});
    const lines=buffer.split('\n');buffer=lines.pop()!;
    if(buffer.length>128||lines.some(line=>line.length>128))throw Error('Frame too long');
    if(!lines.length)continue;
    const lambda=serialLambda(lines[lines.length-1]);
    setValid(lambda!==null);
    if(lambda===null){say('Invalid frame or controller not ready.');continue;}
    const ms=Date.now();time(ms);update(old=>[...old.slice(-299),{ms,lambda}]);say('USB / serial · controller reports OK');
   }
   if(!stop())say('Controller disconnected.');
  }catch{if(!stop())say('Serial capture stopped. Check port access, baud and frame format.');}
  finally{
   stream?.releaseLock();if(reader.current===stream)reader.current=null;
   await port?.close().catch(()=>{});if(!stop()){setActive(false);setValid(false);}
  }
 }
 const latest=points.at(-1);
 const live=active&&valid&&latest&&now-latest.ms>=0&&now-latest.ms<2000;
 const ratios=session?.interpreted?.readings.filter(r=>r.unit==='λ')??[];
 const connected=session?.state==='connected'&&session.receivedAt&&now-Date.parse(session.receivedAt)<20000;
 const csv='timestamp_ms,lambda\n'+points.map(p=>p.ms+','+p.lambda).join('\n');
 return <div className="ecu-lambda">
  <div className="ecu-row">
   <div><small>External wideband · λ</small><strong className="ecu-number">{live?latest.lambda.toFixed(3):'—'}</strong>
    <small>{active&&valid&&!live?'Stale signal':message}</small></div>
   <div><small>ECU · read-only OBD</small>
    {!connected||!ratios.length?<p>No fresh lambda channel</p>:ratios.map((r,i)=>{
     const pid=r.name==='commandedLambda'?'44':r.name.slice(-2);
     const stamp=session?.queryFreshness.find(q=>q.command==='01'+pid)?.receivedAt;
     const age=stamp?now-Date.parse(stamp):Infinity;
     return <p key={i}>{pid==='44'?'Commanded':'Measured S'+r.name.split('PID')[0].slice(-1)} · PID {pid} · {r.ecu} <b>{age>=0&&age<15000?r.value.toFixed(4)+' λ':'stale'}</b></p>;
    })}
   </div>
  </div>
  {points.length>0&&<><svg viewBox="0 0 600 100" role="img" aria-label="Recent external lambda samples, clipped to 0.6–1.4 for display">
   <path d="M0 50H600" stroke="#95a9b9" strokeDasharray="4 5"/>
   <polyline fill="none" stroke="#55ebdd" strokeWidth="2" points={points.map((p,i)=>[i*600/Math.max(1,points.length-1),Math.min(99,Math.max(1,50-(p.lambda-1)*125))].join(',')).join(' ')}/>
  </svg><small>Sample order · center 1.0 λ · plot range 0.6–1.4 · last {points.length} accepted readings</small>
  <a download="wideband.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)}>Export wideband log</a></>}
  <p>Use a regulated wideband controller with a serial output or translator sending <code>LAMBDA,1.000,OK</code> followed by a newline. No raw sensor input. OBD values depend on PCM support.</p>
  <div className="ecu-row"><label>Baud<select disabled={active} value={baud} onChange={e=>setBaud(Number(e.target.value))}>{[9600,19200,38400,57600,115200].map(b=><option key={b}>{b}</option>)}</select></label>
   <button type="button" onClick={()=>{if(active){epoch.current++;void reader.current?.cancel().catch(()=>{});setActive(false);setValid(false);say('Capture stopped.');}else void start();}}>{active?'Stop capture':'Connect wideband'}</button></div>
 </div>;
}
