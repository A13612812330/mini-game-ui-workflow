const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {readSession,workspaceFile}=require('../workflow.cjs');
const args=Object.fromEntries(Array.from({length:Math.floor(process.argv.slice(2).length/2)},(_,i)=>[process.argv[2+i*2],process.argv[3+i*2]]));
const port=Number(args['--port']||4296);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('端口应为 1024–65535');
const manifest=args['--session']?path.resolve(args['--session']):null;
if(manifest)readSession(manifest);
const storage=args['--runtime']?path.resolve(args['--runtime']):manifest?path.join(path.dirname(manifest),'.workflow-runtime'):path.join(os.homedir(),'.mini-game-ui-workflow','runtime');
process.env.ART_WORKFLOW_RUNTIME=storage;
const bridge=require('./codex-bridge-service.cjs');
const decomposition=require('./decomposition.cjs');
const files=new Set(['/index.html','/studio.css','/studio.js','/pixels.js','/storage.js','/extract-worker.js','/batch-plan.js','/vendor/ag-psd.js']);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.psd':'application/octet-stream'};
const api=/^\/api\/codex\/(?:hello|connect|jobs(?:\/psd-run-[a-f0-9]{24}(?:\/cancel|\/images\/concept\.png)?)?)$/;
const status=(res,code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))};
const server=http.createServer((req,res)=>{
  const hosts=[`127.0.0.1:${port}`,`localhost:${port}`],origin=req.headers.origin;
  if(!hosts.includes(req.headers.host)||(origin&&origin!==`http://${req.headers.host}`))return status(res,403,{error:'仅开放本机工作台'});
  const url=new URL(req.url,'http://localhost'),pathname=url.pathname;
  if(req.method==='GET'&&pathname==='/api/health')return status(res,200,{app:'mini-game-ui-workflow',port});
  if(api.test(pathname)&&bridge.handle(req,res,url,port))return;
  if(pathname==='/api/decompositions'||pathname.startsWith('/api/decompositions/'))return decomposition.serve(req,res,pathname,bridge.isAuthorized,port);
  if(req.method==='GET'&&(pathname==='/api/workflow/session'||pathname.startsWith('/api/workflow/assets/'))){
    if(!manifest)return status(res,404,{error:'未载入工作流项目清单'});
    if(req.headers['sec-fetch-site']!=='same-origin')return status(res,403,{error:'请从本机工作台读取素材'});
    try{
      const data=readSession(manifest),assets=[data.main,...data.references,...data.results,...(data.final?[data.final]:[])];
      const clean=({id,name,kind,slot,focus})=>({id,name,kind,slot,focus,url:'/api/workflow/assets/'+id});
      if(pathname==='/api/workflow/session')return status(res,200,{id:data.id,name:data.name,main:clean(data.main),references:data.references.map(clean),settings:data.settings,slots:data.slots,results:data.results.map(clean),final:data.final?clean(data.final):null});
      const id=pathname.slice('/api/workflow/assets/'.length),asset=assets.find(item=>item.id===id);
      if(!asset)return status(res,404,{error:'项目中没有此素材'});
      const disk=workspaceFile(path.dirname(manifest),asset.file),body=fs.readFileSync(disk);
      const expected=crypto.createHash('sha256').update(body).digest('hex');
      if(expected!==asset.sha256)return status(res,409,{error:'素材已被改动，请使用项目中的原始副本'});
      res.writeHead(200,{'Content-Type':types[path.extname(disk)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      return res.end(body);
    }catch(e){return status(res,400,{error:e.message})}
  }
  const file=pathname==='/'?'/index.html':pathname;
  if(req.method!=='GET'||!files.has(file)){res.writeHead(404);return res.end('Not found');}
  const body=fs.readFileSync(path.join(__dirname,'public',file.slice(1)));
  res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(body);
});
server.listen(port,'127.0.0.1',()=>console.log(`小游戏 UI 美术画布：http://127.0.0.1:${port}/`));
server.on('error',error=>{console.error(error.message);process.exitCode=1});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{bridge.close();server.close(()=>process.exit(0))});
