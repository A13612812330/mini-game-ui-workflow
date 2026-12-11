const opened=new Promise((resolve,reject)=>{
  const request=indexedDB.open('mini-game-ui-workflow',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});

async function update(id,change){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('projects','readwrite');
    const store=tx.objectStore('projects');
    const request=store.get(id);
    let result;
    request.onsuccess=()=>{
      result=change(request.result);
      if(result!==undefined)store.put(result);
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=tx.onerror=()=>reject(tx.error||Error('项目保存失败'));
  });
}
export async function save(project){
  if(project.deletedAt)return;
  return update(project.id,current=>current?.deletedAt||current?.purged?undefined:project);
}
export function trashProject(id){
  return update(id,current=>current&&!current.purged?{...current,deletedAt:current.deletedAt||Date.now()}:undefined);
}
export function restoreProject(id){
  return update(id,current=>{
    if(!current?.deletedAt||current.purged)return;
    const {deletedAt,...restored}=current;
    return restored;
  });
}
export function purgeProject(id){
  // Keep only its identifier so a stale tab cannot write the deleted project back.
  return update(id,current=>current?.deletedAt&&!current.purged?{id,purged:true}:undefined);
}
export async function wasPurged(id){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const request=db.transaction('projects').objectStore('projects').get(id);
    request.onsuccess=()=>resolve(!!request.result?.purged);
    request.onerror=()=>reject(request.error);
  });
}
export async function loadAll(){
  const db=await opened;
  return new Promise((resolve,reject)=>{
    const request=db.transaction('projects').objectStore('projects').getAll();
    request.onsuccess=()=>resolve(request.result.filter(project=>!project.purged));
    request.onerror=()=>reject(request.error);
  });
}
export function dataURL(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob)})}
export async function pack(project){
  const indexes=new Map(),blobs=[];
  const json=JSON.stringify(project,(_key,value)=>{
    if(!(value instanceof Blob))return value;
    if(!indexes.has(value)){ indexes.set(value,blobs.length); blobs.push(value); }
    return {$asset:indexes.get(value)};
  });
  return new Blob([JSON.stringify({format:'art-canvas-studio',version:1,project:json,assets:await Promise.all(blobs.map(dataURL))})],{type:'application/json'});
}
export async function unpack(file){
  const data=JSON.parse(await file.text());
  if(!['art-canvas-studio','mini-game-ui-workflow'].includes(data.format)||data.version!==1||!Array.isArray(data.assets)||!data.assets.every(v=>typeof v==='string'&&v.startsWith('data:')))throw Error('请选择美术画布独立版的备份');
  const blobs=await Promise.all(data.assets.map(async value=>(await fetch(value)).blob()));
  const project=JSON.parse(data.project,(_key,value)=>value&&Number.isInteger(value.$asset)?blobs[value.$asset]:value);
  if(!project?.name||!Array.isArray(project.assets)||!Array.isArray(project.edits)||!Array.isArray(project.runs)||!Array.isArray(project.versions))throw Error('备份缺少项目数据');
  return project;
}
