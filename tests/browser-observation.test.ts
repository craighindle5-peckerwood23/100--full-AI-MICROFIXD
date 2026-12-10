import test from 'node:test';
import assert from 'node:assert/strict';
import {BrowserManager} from '../server/playwright/browserManager';
import {getTool} from '../server/tools/toolRegistry';
import {BROWSER_TOOLS,READ_TOOLS,systemCapabilities} from '../server/planner/governedTools';

test('browser observation is discoverable and retains browser approval policy',()=>{
 const tool=getTool('inspect_browser_page')!;
 assert.deepEqual(tool.parameters.required,['url']);
 assert.equal(BROWSER_TOOLS.has(tool.name),true);
 assert.equal(READ_TOOLS.has(tool.name),false);
 assert.equal(systemCapabilities().tools.some(t=>t.name===tool.name&&t.durable),true);
});
test('real Chromium observes accessible controls and explicitly bounds Unicode output',async()=>{
 const previousEnvironment=process.env.NODE_ENV;
 if(!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)process.env.NODE_ENV='production';
 const browser=new BrowserManager();
 try {
  const page=await browser.getPage();
  await page.setContent('<title>Observation fixture</title><h1>Repair dashboard</h1><label>Case number<input /></label><button>Open case</button>');
  const result=await browser.inspect();
  assert.equal(result.title,'Observation fixture');
  assert.match(result.snapshot,/heading "Repair dashboard"/);
  assert.match(result.snapshot,/textbox "Case number"/);
  assert.match(result.snapshot,/button "Open case"/);
  assert.equal(result.truncated,false);
  assert.equal(result.authority,'untrusted_page_content');
  assert.equal(result.session,'fresh_context_per_tool_call');
  await page.setContent(`<p>${'🔧'.repeat(17000)}</p>`);
  const large=await browser.inspect();
  assert.equal(large.truncated,true);
  assert.equal(Array.from(large.snapshot).length,16000);
  assert.ok(large.total_characters>17000);
  assert.equal(large.snapshot.includes('\ufffd'),false);
 } finally {await browser.stop();if(previousEnvironment===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousEnvironment;}
 assert.equal(browser.isStarted(),false);
});

import {parseBrowserWorkflow,runBrowserWorkflow} from '../server/playwright/browserWorkflow';
test('semantic browser workflow validates named tabs and rejects unsupported fields',()=>{
 const steps=parseBrowserWorkflow(JSON.stringify([{action:'observe'},{action:'open_tab',tab:'research',url:'https://example.com/second'},{action:'switch_tab',tab:'main'}]));
 assert.equal(steps.length,3);
 assert.throws(()=>parseBrowserWorkflow(JSON.stringify([{action:'open_tab',tab:'bad tab',url:'https://example.com'}])));
 assert.throws(()=>parseBrowserWorkflow(JSON.stringify([{action:'open_tab',tab:'x',url:'http://example.com'}])));
 assert.throws(()=>parseBrowserWorkflow(JSON.stringify([{action:'observe',selector:'body'}])));
 assert.throws(()=>parseBrowserWorkflow(JSON.stringify([{action:'open_tab',tab:'broken',url:'not a URL'}])),/INVALID_BROWSER_URL/);
});
test('real Chromium maintains named tabs and revisioned observations within an approved workflow',async()=>{
 const previousEnvironment=process.env.NODE_ENV;
 if(!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)process.env.NODE_ENV='production';
 const browser=new BrowserManager();
 try{
  const page=await browser.getPage();
  await page.context().route('https://example.com/**',route=>{
   const path=new URL(route.request().url()).pathname;
   return route.fulfill({status:path==='/missing'?404:200,contentType:'text/html',body:'<h1>'+path+'</h1>'});
  });
  await browser.navigate('https://example.com/first');
  const result=await runBrowserWorkflow(browser,parseBrowserWorkflow(JSON.stringify([{action:'observe'},{action:'open_tab',tab:'research',url:'https://example.com/second'},{action:'switch_tab',tab:'main'}])));
  const observation=result.observation as Record<string,unknown>;
  assert.equal(observation.active_tab,'main');
  assert.equal(observation.revision,4);
  assert.match(String(observation.snapshot),/first/);
  assert.equal((observation.tabs as unknown[]).length,2);
  const pagesBeforeFailure=page.context().pages().length;
  await assert.rejects(runBrowserWorkflow(browser,parseBrowserWorkflow(JSON.stringify([{action:'open_tab',tab:'missing',url:'https://example.com/missing'}]))),/Navigation failed: HTTP 404/);
  assert.equal(page.context().pages().length,pagesBeforeFailure);
  await assert.rejects(runBrowserWorkflow(browser,parseBrowserWorkflow(JSON.stringify([{action:'open_tab',tab:'outside',url:'https://other.example/'}]))),/BROWSER_TAB_ORIGIN_DENIED/);
 }finally{await browser.stop();if(previousEnvironment===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousEnvironment;}
});
