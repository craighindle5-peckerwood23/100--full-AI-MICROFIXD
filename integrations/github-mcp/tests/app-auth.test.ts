import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {githubFactory,targets} from '../src/review.js';

test('Octokit requests one short-lived installation scope per project and role using mock HTTP', async()=>{
  const dir=mkdtempSync(join(tmpdir(),'review-'));
  const pem=join(dir,'test.pem');
  const original=globalThis.fetch;
  const grants:any[]=[];
  try{
    const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
    writeFileSync(pem,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
    globalThis.fetch=async(url:any,options:any)=>{
      const uri=String(url);
      const headers=new Headers(options.headers);
      if(uri==='https://api.github.com/app/installations/12345/access_tokens'){
        const body=JSON.parse(options.body);
        assert.match(headers.get('authorization')||'',/^bearer ey/i);
        grants.push(body);
        return Response.json({token:'test-token-'+grants.length,expires_at:new Date(Date.now()+3600000).toISOString(),permissions:body.permissions,repository_selection:'selected'},{status:201});
      }
      assert.match(headers.get('authorization')||'',/^Bearer test-token-[1-4]$/);
      assert.ok(uri.startsWith('https://api.github.com/repos/craighindle5-peckerwood23/'));
      return Response.json({id:1});
    };
    const binding={POWERBAND_REPO:'test-project',POWERBAND_REPO_ID:'881122',POWERBAND_BASE:'release/pilot'};
    const scopes=targets(binding);
    const factory=githubFactory({...binding,BRIDGE_APP_ID:'123',BRIDGE_INSTALLATION_ID:'12345',BRIDGE_KEY_FILE:pem});
    for(const t of ['microfixd','powerband'] as const){
      for(const mode of [false,true]){
        await factory(t,mode).repos.get({owner:'craighindle5-peckerwood23',repo:scopes[t].repo});
        const level=mode?'write':'read';
        assert.deepEqual(grants.at(-1),{repository_ids:[scopes[t].id],permissions:{contents:level,issues:level,pull_requests:level}});
      }
    }
    assert.equal(grants.length,4);
  }finally{globalThis.fetch=original;rmSync(dir,{recursive:true,force:true});}
});
