import type {Page} from 'playwright';
import type {BrowserManager} from './browserManager';
import type {JSONObject,JSONValue} from '../planner/executionSpine';
export type BrowserAction={action:'click'|'fill'|'press'|'select'|'scroll'|'wait'|'observe'|'open_tab'|'switch_tab';tab?:string;url?:string;selector?:string;value?:string;direction?:'up'|'down'};
export function parseBrowserWorkflow(text:unknown,mode:unknown='dom'):BrowserAction[]{
 if(mode!=='dom')throw new Error('UNSUPPORTED_BROWSER_STRATEGY');
 if(typeof text!=='string'||text.length>12000)throw new Error('INVALID_BROWSER_WORKFLOW');
 let steps:unknown;try{steps=JSON.parse(text);}catch{throw new Error('INVALID_BROWSER_WORKFLOW');}
 if(!Array.isArray(steps)||steps.length<1||steps.length>8)throw new Error('INVALID_BROWSER_WORKFLOW');
 for(const step of steps){
  if(!step||typeof step!=='object'||Array.isArray(step)||Object.keys(step).some(k=>!['action','selector','value','direction','tab','url'].includes(k))||!['click','fill','press','select','scroll','wait','observe','open_tab','switch_tab'].includes(step.action))throw new Error('INVALID_BROWSER_ACTION');
  if(['observe','open_tab','switch_tab'].includes(step.action)){
   if(step.selector!==undefined||step.value!==undefined||step.direction!==undefined)throw new Error('INVALID_BROWSER_ACTION');
   if(step.action==='observe'){if(step.tab!==undefined||step.url!==undefined)throw new Error('INVALID_BROWSER_ACTION');}
   else{
    if(typeof step.tab!=='string'||!/^[a-zA-Z0-9_-]{1,32}$/.test(step.tab))throw new Error('INVALID_BROWSER_TAB');
    if(step.action==='open_tab'){
     if(typeof step.url!=='string'||step.url.length>2000)throw new Error('INVALID_BROWSER_URL');
     const u=URL.parse(step.url);if(!u||u.protocol!=='https:'||u.username||u.password)throw new Error('INVALID_BROWSER_URL');
    }else if(step.url!==undefined)throw new Error('INVALID_BROWSER_ACTION');
   }
   continue;
  }
  if(step.tab!==undefined||step.url!==undefined)throw new Error('INVALID_BROWSER_ACTION');
  if(step.action==='scroll'){if(!['up','down'].includes(step.direction)||step.selector!==undefined||step.value!==undefined)throw new Error('INVALID_BROWSER_ACTION');}
  else {if(typeof step.selector!=='string'||!step.selector.trim()||step.selector.length>500||step.direction!==undefined)throw new Error('INVALID_BROWSER_SELECTOR');
   if(['fill','press','select'].includes(step.action)){if(typeof step.value!=='string'||step.value.length>2000)throw new Error('INVALID_BROWSER_VALUE');}
   else if(step.value!==undefined)throw new Error('INVALID_BROWSER_VALUE');
   if(step.action==='press'&&!['Enter','Tab','Escape','ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Space','Backspace','Delete','Home','End'].includes(step.value))throw new Error('UNSUPPORTED_BROWSER_KEY');
  }
 }
 return steps as BrowserAction[];
}
/** Runs only a prevalidated, exactly approved action list; never page-provided instructions. */
export async function runBrowserWorkflow(browser:BrowserManager,steps:BrowserAction[]):Promise<JSONObject>{
 let page=await browser.getPage();const completed:JSONValue[]=[];
 const origin=new URL(page.url()).origin;
 const tabs=new Map<string,Page>([['main',page]]);
 let active='main';
 let revision=0;
 const observe=async():Promise<JSONObject>=>{
  if(new URL(page.url()).origin!==origin)throw new Error('BROWSER_TAB_ORIGIN_DENIED');
  const snapshot=await page.locator('body').ariaSnapshot({timeout:5000});
  const chars=Array.from(snapshot);
  return {protocol:'microfixd.browser.semantic.v1',revision:++revision,active_tab:active,
   tabs:[...tabs].map(([id,p])=>({id,url:p.url(),closed:p.isClosed()})),
   url:page.url(),title:await page.title(),snapshot:chars.slice(0,16000).join(''),
   total_characters:chars.length,truncated:chars.length>16000,authority:'untrusted_page_content',session:'same_context_for_this_workflow_only'};
 };
 let timedOut=false;
 const timer=setTimeout(()=>{timedOut=true;void browser.stop().catch(()=>{});},60000);
 try{
  for(const [index,step] of steps.entries()){
   if(timedOut)throw new Error('BROWSER_WORKFLOW_TIMEOUT');
   if(step.action==='open_tab'){
    if(tabs.has(step.tab!)||tabs.size>=4)throw new Error('BROWSER_TAB_LIMIT_OR_DUPLICATE');
    if(new URL(step.url!).origin!==origin)throw new Error('BROWSER_TAB_ORIGIN_DENIED');
    const newPage=await page.context().newPage();
    // Existing context-level origin policy applies to every tab.
    try {
     const response=await newPage.goto(step.url!,{waitUntil:'domcontentloaded',timeout:15000});
     if(new URL(newPage.url()).origin!==origin)throw new Error('BROWSER_TAB_ORIGIN_DENIED');
     if(!response)throw new Error('BROWSER_TAB_NAVIGATION_UNVERIFIED');
     if(response.status()>=400)throw new Error(`Navigation failed: HTTP ${response.status()}`);
    } catch (error) {
     await newPage.close().catch(()=>{});
     throw error;
    }
    tabs.set(step.tab!,newPage);page=newPage;active=step.tab!;
   }else if(step.action==='switch_tab'){
    const next=tabs.get(step.tab!);if(!next||next.isClosed())throw new Error('BROWSER_TAB_UNAVAILABLE');
    page=next;active=step.tab!;
   }
   if(step.action==='observe'||step.action==='open_tab'||step.action==='switch_tab'){
    completed.push({index,action:step.action,completed:true,observation:await observe()});continue;
   }
   if(new URL(page.url()).origin!==origin)throw new Error('BROWSER_TAB_ORIGIN_DENIED');
   const target=step.selector?page.locator(step.selector):null;
   if(step.action==='click')await target!.click({timeout:5000});
   else if(step.action==='fill')await target!.fill(step.value!,{timeout:5000});
   else if(step.action==='press')await target!.press(step.value!,{timeout:5000});
   else if(step.action==='select')await target!.selectOption(step.value!,{timeout:5000});
   else if(step.action==='wait')await target!.waitFor({state:'visible',timeout:5000});
   else await page.mouse.wheel(0,step.direction==='down'?640:-640);
   completed.push({index,action:step.action,url:page.url(),completed:true});
  }
  const observation=await observe();if(timedOut)throw new Error('BROWSER_WORKFLOW_TIMEOUT');
  return {steps:completed,observation,control_mode:'dom',session:'same_context_for_this_workflow_only'};
 }finally{clearTimeout(timer);}
}
