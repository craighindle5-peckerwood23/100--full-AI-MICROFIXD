import express from 'express';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createApp,createMcp} from './server.js';
import {githubFactory,profile,ReviewRepository,targets,type Target} from './review.js';

export function bridge(env: NodeJS.ProcessEnv, github=githubFactory(env)){
  const scopes=targets(env);
  const app=express();
  app.disable('x-powered-by');
  app.use((req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    if(req.header('origin')&&req.header('origin')!==env.BRIDGE_ORIGIN){res.sendStatus(403);return;}
    if(req.method==='POST' && !req.is('application/json')){res.sendStatus(415);return;}
    next();
  });
  app.get('/health',(_req,res)=>res.json({process:'up',github:'untested'}));
  app.use(express.static(fileURLToPath(new URL('../web/',import.meta.url)),{dotfiles:'deny'}));
  for(const target of Object.keys(scopes) as Target[]){
    const cfg=profile(env,target);
    const reader=new ReviewRepository(cfg,github(target,false),scopes[target]);
    const writer=cfg.writes?new ReviewRepository(cfg,github(target,true),scopes[target]):undefined;
    const endpoint=createApp(cfg,write=>createMcp(cfg,write,write&&writer?writer:reader));
    app.use('/'+target,(req,res,next)=>{
      if(!['/mcp','/tools'].includes(req.path)){res.sendStatus(404);return;}
      const headerKey=req.header('x-bridge-key');
      if(headerKey){
        if(req.header('authorization')){res.sendStatus(400);return;}
        req.headers.authorization='Bearer '+headerKey;
        delete req.headers['x-bridge-key'];
      }
      if(!/^Bearer [A-Za-z0-9_-]{40,128}$/i.test(req.header('authorization')||'')){res.sendStatus(401);return;}
      next();
    },endpoint);
  }
  app.use((_err:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
    if(!res.headersSent)res.status(400).json({error:'Invalid request'});
  });
  return app;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const env=process.env;

  const port=Number(env.PORT||3002);
  const remote=env.BRIDGE_BEHIND_TLS_PROXY==='true';
  if(!remote)env.BRIDGE_ORIGIN='http://127.0.0.1:'+port;
  else if(!env.BRIDGE_ORIGIN?.startsWith('https://') || new URL(env.BRIDGE_ORIGIN).origin!==env.BRIDGE_ORIGIN)
    throw Error('Set the public HTTPS origin with no trailing slash');
  const server=bridge(env).listen(port,remote?'0.0.0.0':'127.0.0.1',()=>console.log('Review bridge at '+env.BRIDGE_ORIGIN));
  for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(()=>process.exit(0)));
}
