const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const engine=require('./semantic-decomposition.cjs');
const root=path.join(process.env.ART_WORKFLOW_RUNTIME||require('node:os').tmpdir(),'ui-analysis');
const idPattern=/^ui-[a-f0-9]{24}$/;
const finished=new Set(['completed','failed']);
const jobs=new Map(),queue=[];
let active=false;
fs.mkdirSync(root,{recursive:true});
for(const id of fs.readdirSync(root).filter(name=>idPattern.test(name))){
  try{
    const job=JSON.parse(fs.readFileSync(path.join(root,id,'status.json'),'utf8'));
    if(!finished.has(job.state)){job.state='failed';report(job,'服务曾重启，可以重试解析。')}
    jobs.set(id,job);
  }catch{ /* Incomplete records are not advertised. */ }
}
function directory(job){return path.join(root,job.id)}
function report(job,message){
  job.message=message;job.updated=Date.now();
  fs.writeFileSync(path.join(directory(job),'status.json'),JSON.stringify(job));
}
async function pump(){
  if(active||!queue.length)return;
  active=true;
  const job=queue.shift(),dir=directory(job);
  try{
    job.state='recognizing';report(job,'正在识别 UI 元素');
    const layout=await engine.identify(dir,message=>report(job,message));
    job.state='segmenting';report(job,`已识别 ${layout.elements.length} 个候选元素，正在分离原图像素`);
    const result=await engine.extract(dir,message=>report(job,message));
    if(!result.layers.length)throw Error('没有找到可独立分离的 UI 元素');
    job.state='completed';job.layerCount=result.layers.length;
    report(job,`已分离 ${job.layerCount} 个元素，边缘和遮挡补底待复核`);
  }catch(error){job.state='failed';report(job,error.message)}
  finally{active=false;setImmediate(pump)}
}
function create(bytes){
  if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR')throw Error('请选择有效的 PNG');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(!width||!height||width*height>12000000)throw Error('解析图须小于 1200 万像素');
  const hash=crypto.createHash('sha256').update(bytes).digest('hex');
  const prior=[...jobs.values()].find(job=>job.hash===hash&&job.state!=='failed');
  if(prior)return prior;
  const job={id:'ui-'+crypto.randomBytes(12).toString('hex'),hash,width,height,state:'queued',created:Date.now()};
  fs.mkdirSync(directory(job));fs.writeFileSync(path.join(directory(job),'source.png'),bytes);
  jobs.set(job.id,job);report(job,'已排队，等待识别 UI');queue.push(job);setImmediate(pump);return job;
}
function serve(req,res,pathname,authorize,port){
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body))};
  const host=req.headers.host,origin=req.headers.origin;
  if(!['127.0.0.1','localhost'].some(name=>host===name+':'+port)||origin&&origin!=='http://'+host||!authorize(req.headers['x-psd-bridge-key']))return send(403,{error:'仅允许本机工作台解析'});
  if(req.method==='POST'&&pathname==='/api/decompositions'){
    if(req.headers['content-type']!=='image/png')return send(415,{error:'须提交 PNG'});
    const chunks=[];let size=0;
    req.on('data',chunk=>{size+=chunk.length;if(size<=24*1024*1024)chunks.push(chunk)});
    req.on('end',()=>{
      if(size>24*1024*1024)return send(413,{error:'解析图须小于 24MB'});
      try{send(201,create(Buffer.concat(chunks)))}catch(error){send(400,{error:error.message})}
    });
    return;
  }
  const match=pathname.match(/^\/api\/decompositions\/(ui-[a-f0-9]{24})(?:\/(manifest|images\/(?:background|E\d{3})\.png))?$/);
  if(req.method!=='GET'||!match)return send(404,{error:'解析路径不存在'});
  const job=jobs.get(match[1]);if(!job)return send(404,{error:'解析任务不存在'});
  if(!match[2])return send(200,job);
  if(job.state!=='completed')return send(409,{error:'解析尚未完成'});
  const dir=directory(job),manifest=JSON.parse(fs.readFileSync(path.join(dir,'result.json'),'utf8'));
  if(match[2]==='manifest')return send(200,manifest);
  const file=path.basename(match[2]);
  if(file!=='background.png'&&!manifest.layers.some(layer=>layer.id+'.png'===file))return send(404,{error:'图层不存在'});
  const image=fs.createReadStream(path.join(dir,'output',file));
  image.on('error',()=>{if(!res.headersSent)send(404,{error:'图层文件不存在'});else res.end()});
  image.on('open',()=>{res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});image.pipe(res)});
}
module.exports={serve};
