import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyVersion,dependencyChanges,enforcePolicy,approvalForHead,highestTier} from '../scripts/check-dependency-governance.mjs';

const policy={version:1,protectedManifest:'governance/boundaries.json',migrationAdditionalPaths:['PLANS.md']};
const lockfile='integrations/github-mcp/package-lock.json';
const entry={lockfile,path:'node_modules/zod',from:'3.25.76',to:'4.6.7',tier:'MAJOR',detail:'resolved-package'};
const manifest='integrations/github-mcp/package.json';
const auditPath='governance/dependency-migrations/zod4.json';
const paths=[lockfile,manifest,auditPath];
const audit={path:auditPath,record:{lockfile,reason:'Zod compatibility',audit:['MCP schema compatibility'],changes:[{...entry,reason:'requested migration'}],files:[lockfile,manifest]}};
const input={changes:[entry],paths,migrations:[audit],protectedPaths:['microfixd/topology.json'],policy,pr:{approved:true,autoMerge:false}};
test('semver classification is conservative for prerelease, downgrade, pre-1 and structural changes',()=>{
  for(const [a,b,t] of [['4.13.13','4.13.23','PATCH'],['4.13.13','4.14.0','MINOR'],['3.25.76','4.6.7','MAJOR'],['0.4.0','0.5.0','MAJOR'],['1.2.3','1.2.2','MINOR'],['1.2.3','1.2.4-rc.1','MINOR'],[null,'1.2.3','MINOR']])assert.equal(classifyVersion(a,b),t);
});
test('lockfile-only transitive major and same-version integrity drift are detected',()=>{
  const before={lockfileVersion:3,packages:{'':{},'node_modules/zod':{version:'3.25.76'},'node_modules/a':{version:'1.0.0',integrity:'old'}}};
  const after={lockfileVersion:3,packages:{'':{},'node_modules/zod':{version:'4.6.7'},'node_modules/a':{version:'1.0.0',integrity:'new'}}};
  const changes=dependencyChanges(lockfile,before,after,{},{});
  assert.equal(highestTier(changes),'MAJOR');assert.equal(changes.find(x=>x.path==='node_modules/a').tier,'MINOR');
  assert.throws(()=>dependencyChanges(lockfile,before,after,{}, {dependencies:{zod:'4.6.7'}}),/mismatch/);
});
test('major upgrades fail closed without exact audit, isolated paths and independent approval',()=>{
  assert.equal(enforcePolicy(input).tier,'MAJOR');
  assert.throws(()=>enforcePolicy({...input,migrations:[]}),/migration audit/);
  assert.throws(()=>enforcePolicy({...input,pr:{approved:false}}),/human approval/);
  assert.throws(()=>enforcePolicy({...input,pr:{approved:true,autoMerge:true}}),/Automatic merge/);
  assert.throws(()=>enforcePolicy({...input,paths:[...paths,'microfixd/topology.json']}),/protected boundary/);
  assert.throws(()=>enforcePolicy({...input,paths:[...paths,'server/index.ts']}),/exact changed files/);
  assert.throws(()=>enforcePolicy({...input,paths:[...paths,'server/index.ts'],migrations:[{...audit,record:{...audit.record,files:[...audit.record.files,'server/index.ts']}}]}),/unrelated path/);
  assert.throws(()=>enforcePolicy({...input,changes:[entry,{...entry,path:'node_modules/hono',from:'4.13.13',to:'4.13.23',tier:'PATCH'}]}),/exact dependency changes/);
});
test('review evidence rejects author, bot, stale head and outstanding changes',()=>{
  const review={id:1,user:{login:'reviewer',type:'User'},author_association:'OWNER',state:'APPROVED',commit_id:'head',submitted_at:'2026-01-01T00:00:00Z'};
  assert.equal(approvalForHead([review],'head','author'),true);
  assert.equal(approvalForHead([review],'new','author'),false);
  assert.equal(approvalForHead([review],'head','reviewer'),false);
  assert.equal(approvalForHead([{...review,user:{login:'bot',type:'Bot'}}],'head','author'),false);
  assert.equal(approvalForHead([review,{...review,id:2,state:'CHANGES_REQUESTED'}],'head','author'),false);
});
test('patches stay eligible; minor auto-merge and unreviewed range changes fail',()=>{
  const patch={...entry,from:'4.13.13',to:'4.13.23',tier:'PATCH'};
  assert.equal(enforcePolicy({...input,changes:[patch],migrations:[],pr:{autoMerge:true}}).tier,'PATCH');
  const minor={...entry,from:'^3.0.0',to:'^3.1.0',tier:'MINOR',detail:'manifest-spec'};
  assert.throws(()=>enforcePolicy({...input,changes:[minor],pr:{autoMerge:true}}),/Automatic merge/);
  assert.throws(()=>enforcePolicy({...input,changes:[minor],pr:{approved:false}}),/human review/);
});
