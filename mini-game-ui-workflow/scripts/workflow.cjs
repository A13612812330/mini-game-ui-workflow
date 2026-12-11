const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {planBatch}=require('./workbench/public/batch-plan.js');
const MANIFEST='mini-game-ui.workflow.json';
const IMAGE_LIMIT=30*1024*1024;

function signature(buffer){
  if(buffer.length>=24&&buffer.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&buffer.toString('ascii',12,16)==='IHDR')return 'png';
  if(buffer.length>=4&&buffer[0]===0xff&&buffer[1]===0xd8&&buffer[2]===0xff)return 'jpg';
  if(buffer.length>=16&&buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP')return 'webp';
  if(buffer.length>=26&&buffer.toString('ascii',0,4)==='8BPS'&&buffer.readUInt16BE(4)===1)return 'psd';
  throw Error('请用有效的 PNG／JPG／WebP／PSD 文件');
}
function workspaceFile(root,relative){
  if(typeof relative!=='string'||path.isAbsolute(relative))throw Error('清单必须使用项目内相对路径');
  const actual=fs.realpathSync(path.resolve(root,relative));
  const relation=path.relative(fs.realpathSync(root),actual);
  if(!relation||relation==='..'||relation.startsWith('..'+path.sep)||path.isAbsolute(relation))throw Error('文件不在当前项目内');
  if(!fs.statSync(actual).isFile())throw Error('项目素材必须是文件');
  return actual;
}
function stagedName(dir,prefix,ext){
  for(let n=1;n<10000;n++){
    const candidate=path.join(dir,`${prefix}-${String(n).padStart(3,'0')}.${ext}`);
    if(!fs.existsSync(candidate))return candidate;
  }
  throw Error('作品文件太多');
}
function copyAsset(root,input,folder,prefix,allowed){
  const source=path.resolve(input),info=fs.statSync(source);
  if(!info.isFile()||info.size>IMAGE_LIMIT)throw Error('单张输入须为文件且小于 30MB');
  const raw=fs.readFileSync(source),ext=signature(raw);
  if(!allowed.includes(ext))throw Error(`需要 ${allowed.join('／').toUpperCase()} 文件`);
  const target=stagedName(path.join(root,folder),prefix,ext);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
  return {id:crypto.randomUUID(),file:path.relative(root,target).split(path.sep).join('/'),name:path.basename(source),kind:ext==='psd'?'psd':'image',sha256:crypto.createHash('sha256').update(raw).digest('hex')};
}
function parseArgs(args){
  const result={};
  for(let i=0;i<args.length;i+=2){
    const key=args[i],value=args[i+1];
    if(!key?.startsWith('--')||value===undefined)throw Error('参数必须为 --名称 值');
    const name=key.slice(2);(result[name]||=[]).push(value);
  }
  return result;
}
function get(args,key,fallback){
  if(args[key]?.length>1)throw Error(`${key} 只能传一次`);
  return args[key]?.[0]??fallback;
}
function int(value,min,max,name){const n=Number(value);if(!Number.isInteger(n)||n<min||n>max)throw Error(`${name} 须为 ${min}–${max} 的整数`);return n}
function readFocus(entries,referenceCount){
  const focus=new Map();
  for(const entry of entries){
    const match=/^(\d+)=(.+)$/s.exec(entry);
    if(!match)throw Error('参考用途格式为 --ref-focus "1=只参考配色"');
    const index=int(match[1],1,referenceCount,'参考序号');
    const value=match[2].trim();
    if(!value||value.length>200||focus.has(index))throw Error('同一参考重复指定，或参考用途超过 200 字');
    focus.set(index,value);
  }
  return focus;
}
function plan(settings,references){return planBatch(settings,references).slots}
function readSession(manifest){
  const data=JSON.parse(fs.readFileSync(manifest,'utf8'));
  if(data.format!=='mini-game-ui-workflow'||data.version!==1||!data.main?.id||!data.settings||!Array.isArray(data.references)||!Array.isArray(data.slots)||!Array.isArray(data.results))throw Error('工作流项目清单无效');
  return data;
}
function writeSession(manifest,session){
  const draft=manifest+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(draft,JSON.stringify(session,null,2)+'\n',{flag:'wx'});
  fs.renameSync(draft,manifest);
}
function probePSD(buffer){
  const dimensions={height:buffer.readUInt32BE(14),width:buffer.readUInt32BE(18)};
  let at=26;
  for(let i=0;i<2;i++){
    if(at+4>buffer.length)throw Error('PSD 文件不完整');
    at+=4+buffer.readUInt32BE(at);
  }
  if(at+4>buffer.length)throw Error('PSD 文件不完整');
  if(buffer.readUInt32BE(at)===0)return {...dimensions,layers:0};
  at+=4;
  if(at+6>buffer.length)throw Error('PSD 图层信息不完整');
  return {...dimensions,layers:buffer.readUInt32BE(at)?Math.abs(buffer.readInt16BE(at+4)):0};
}
function cli(command,args){
  const input=parseArgs(args);
  const projectDir=get(input,'project-dir');
  if(!projectDir)throw Error('请指定 --project-dir');
  const root=path.resolve(projectDir),manifest=path.join(root,MANIFEST);
  if(command==='build')return require('./build-workbench.cjs').buildWorkbench({
    project:root,output:get(input,'out-dir'),port:int(get(input,'port',4296),1024,65535,'端口'),
  });
  if(command==='init'){
    const main=get(input,'main'),name=get(input,'name',path.basename(root)),scope=get(input,'scope','materials'),strength=get(input,'strength','balanced');
    if(!main)throw Error('请先明确主图，再通过 --main 指定');
    if(!['materials','ui','restyle'].includes(scope)||!['subtle','balanced','bold'].includes(strength))throw Error('生图范围或力度无效');
    if(input.count&&input.variants)throw Error('请指定总张数或每参考变种数，二选一');
    const refs=input.ref||[];
    if(refs.length>8)throw Error('参考最多 8 张');
    if(fs.existsSync(manifest))throw Error('项目已经存在，请继续该清单或换目录');
    const focus=readFocus(input['ref-focus']||[],refs.length);
    const settings={scope,strength,referenceMode:get(input,'reference-mode','auto'),title:get(input,'game-title',''),prompt:get(input,'prompt','').trim(),count:input.count?int(get(input,'count'),1,32,'总张数'):0,variants:int(get(input,'variants',2),1,4,'每方向变种数')};
    if(!settings.prompt)throw Error('请先确认本轮生图需求，再通过 --prompt 指定');
    const planned=planBatch(settings,refs.map((_,i)=>({id:String(i)})));
    const mainAsset=copyAsset(root,main,'inputs','main',['png','jpg','webp','psd']);
    const references=refs.map((file,index)=>({...copyAsset(root,file,'inputs','ref',['png','jpg','webp']),focus:focus.get(index+1)||''}));
    const session={format:'mini-game-ui-workflow',version:1,id:crypto.randomUUID(),name,main:mainAsset,references,settings,resolvedReferenceMode:planned.mode,slots:plan(settings,references),results:[]};
    writeSession(manifest,session);
    return {manifest,main:mainAsset,references,planned:session.slots.length};
  }
  const session=readSession(manifest);
  if(command==='plan')return {manifest,main:session.main,references:session.references,settings:session.settings,remaining:session.slots.filter(slot=>!session.results.some(result=>result.slot===slot.slot)),completed:session.results.length};
  if(command==='append'){
    const count=int(get(input,'count'),1,32,'追加张数');
    if(session.slots.length+count>128)throw Error('单个项目最多 128 个候选位置');
    const oldMode=session.resolvedReferenceMode||(session.slots.some(slot=>slot.referenceIds.length>1)?'together':'directions');
    const extension=planBatch({...session.settings,count},session.references,{offset:session.slots.length,lockedMode:oldMode});
    session.resolvedReferenceMode=extension.mode;
    session.slots.push(...extension.slots);
    writeSession(manifest,session);
    return {manifest,planned:session.slots.length,actual:session.results.length,added:extension.slots};
  }
  if(command==='add-result'){
    const items=input.file||[];
    if(!items.length)throw Error('请用 --file 指定已经实际生成的图片');
    if(input.slot&&items.length!==1)throw Error('指定 --slot 时只允许传一张图');
    const remaining=session.slots.filter(slot=>!session.results.some(result=>result.slot===slot.slot));
    if(items.length>remaining.length)throw Error('结果数量超出未完成的计划');
    const target=input.slot?remaining.find(row=>row.slot===Number(get(input,'slot'))):null;
    if(input.slot&&!target)throw Error('该任务已完成或不存在');
    const hashes=new Set([session.main.sha256,...session.references.map(r=>r.sha256),...session.results.map(r=>r.sha256)]);
    const imported=[];
    for(const [index,file] of items.entries()){
      const raw=fs.readFileSync(path.resolve(file)),hash=crypto.createHash('sha256').update(raw).digest('hex');
      if(hashes.has(hash))throw Error('不能把原图、参考图或重复结果算作新变种');
      if(!['png','jpg','webp'].includes(signature(raw)))throw Error('结果须为 PNG、JPG 或 WebP');
      hashes.add(hash);
      imported.push({file,slot:target||remaining[index]});
    }
    for(const row of imported)session.results.push({...copyAsset(root,row.file,'generated','result',['png','jpg','webp']),slot:row.slot.slot});
    writeSession(manifest,session);return {manifest,planned:session.slots.length,actual:session.results.length};
  }
  if(command==='record-final'){
    if(!get(input,'file'))throw Error('请指定当前确认的实际终版 PNG');
    const final=copyAsset(root,get(input,'file'),'outputs','final',['png']);
    session.final=final;delete session.layered;
    writeSession(manifest,session);return {manifest,final:path.join(root,final.file)};
  }
  if(command==='record-psd'){
    if(!session.final)throw Error('先登记确认的终版 PNG');
    const file=get(input,'file');if(!file)throw Error('请指定实际生成的分层 PSD');
    const bytes=fs.readFileSync(path.resolve(file));if(signature(bytes)!=='psd')throw Error('文件不是 PSD');
    const probe=probePSD(bytes),final=fs.readFileSync(workspaceFile(root,session.final.file));
    if(probe.width!==final.readUInt32BE(16)||probe.height!==final.readUInt32BE(20)||probe.layers<2)throw Error('PSD 尺寸与终版不符或没有独立图层');
    session.layered={...copyAsset(root,file,'outputs','layered',['psd']),layers:probe.layers};
    writeSession(manifest,session);return {manifest,psd:path.join(root,session.layered.file),layers:probe.layers,width:probe.width,height:probe.height};
  }
  throw Error('可用命令：build、init、plan、append、add-result、record-final、record-psd');
}
if(require.main===module){
  try{console.log(JSON.stringify(cli(process.argv[2],process.argv.slice(3)),null,2))}
  catch(error){console.error(error.message);process.exitCode=1}
}
module.exports={readSession,workspaceFile,plan,MANIFEST};
