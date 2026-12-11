export function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
export function png(c){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('无法编码图片')),'image/png'))}
export async function bitmap(blob){
  const image=await createImageBitmap(blob);
  try{if(image.width*image.height>20000000)throw Error('图片最多 2000 万像素');const c=canvas(image.width,image.height);c.getContext('2d').drawImage(image,0,0);return c}
  finally{image.close()}
}
export async function openRaster(file,kind){
  if(kind!=='psd')return {image:await bitmap(file),doc:null};
  const doc=agPsd.readPsd(await file.arrayBuffer(),{skipThumbnail:true,totalMemoryLimit:512*1024*1024});
  if(doc.width*doc.height>20000000)throw Error('PSD 最多 2000 万像素');
  const image=doc.canvas||canvas(doc.width,doc.height);
  if(!doc.canvas)paintNodes(image.getContext('2d'),doc.children,doc.width,doc.height);
  return {image,doc};
}
export function leaves(nodes=[],prefix=''){
  return nodes.flatMap((node,index)=>{
    const path=prefix+index;
    return node.children?leaves(node.children,path+'/'):[{path,node}];
  });
}
const blend={multiply:'multiply',screen:'screen',overlay:'overlay',darken:'darken',lighten:'lighten','soft light':'soft-light','hard light':'hard-light',difference:'difference'};
export function paintNodes(ctx,nodes=[],width,height,replacements=new Map(),prefix=''){
  for(const [index,node]of nodes.entries()){
    const key=prefix+index;
    if(replacements.has(key)) {const item=replacements.get(key);paintItem(ctx,item.edit,item.image);continue}
    if(node.hidden)continue;
    ctx.save();ctx.globalAlpha=node.opacity??1;ctx.globalCompositeOperation=blend[node.blendMode]||'source-over';
    if(node.children){const group=canvas(width,height);paintNodes(group.getContext('2d'),node.children,width,height,replacements,key+'/');ctx.drawImage(group,0,0)}
    else if(node.canvas)ctx.drawImage(node.canvas,node.left||0,node.top||0);
    ctx.restore();
  }
}
export function paintItem(ctx,e,image){
  if(e.hidden||!image)return;
  ctx.save();ctx.globalAlpha=e.alpha??1;
  ctx.translate(e.x+e.w/2,e.y+e.h/2);ctx.rotate((e.angle||0)*Math.PI/180);
  ctx.drawImage(image,-e.w/2,-e.h/2,e.w,e.h);ctx.restore();
}
export function rasterLayer(edit,image,name){
  const a=(edit.angle||0)*Math.PI/180,s=Math.abs(Math.sin(a)),c=Math.abs(Math.cos(a));
  const w=Math.max(1,Math.ceil(edit.w*c+edit.h*s)),h=Math.max(1,Math.ceil(edit.w*s+edit.h*c));
  const left=Math.floor(edit.x+(edit.w-w)/2),top=Math.floor(edit.y+(edit.h-h)/2),imageLayer=canvas(w+1,h+1);
  paintItem(imageLayer.getContext('2d'),{...edit,alpha:1,hidden:false,x:edit.x-left,y:edit.y-top},image);
  return {name,left,top,opacity:edit.alpha??1,hidden:!!edit.hidden,canvas:imageLayer};
}
export function extract(image,points,lasso){
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const x=Math.floor(Math.max(0,Math.min(...xs))),y=Math.floor(Math.max(0,Math.min(...ys)));
  const w=Math.ceil(Math.min(image.width,Math.max(...xs)))-x,h=Math.ceil(Math.min(image.height,Math.max(...ys)))-y;
  if(w<2||h<2)return null;
  const c=canvas(w,h),ctx=c.getContext('2d');
  if(lasso){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x-x,p.y-y):ctx.moveTo(p.x-x,p.y-y));ctx.closePath();ctx.clip()}
  ctx.drawImage(image,x,y,w,h,0,0,w,h);
  return {rect:{x,y,w,h},image:c};
}
export function photoPoint(e,c){
  const r=c.getBoundingClientRect();
  const clip=(v,max)=>Math.min(max,Math.max(0,Math.round(v)));
  return {x:clip((e.clientX-r.left)*c.width/r.width,c.width),y:clip((e.clientY-r.top)*c.height/r.height,c.height)};
}
export function cropArea(regions,width,height){
  if(!regions.length)return null;
  const pad=Math.max(24,Math.round(Math.min(width,height)*.09));
  const x=Math.max(0,Math.min(...regions.map(r=>r.x))-pad),y=Math.max(0,Math.min(...regions.map(r=>r.y))-pad);
  const w=Math.min(width,Math.max(...regions.map(r=>r.x+r.w))+pad)-x,h=Math.min(height,Math.max(...regions.map(r=>r.y+r.h))+pad)-y;
  return w*h<width*height*.65?{x,y,w,h}:null;
}
export function localRegions(regions,area){
  if(!area)return regions;
  return regions.flatMap(r=>{
    const x=Math.max(area.x,r.x),y=Math.max(area.y,r.y),right=Math.min(area.x+area.w,r.x+r.w),bottom=Math.min(area.y+area.h,r.y+r.h);
    if(right<=x||bottom<=y)return [];
    const local={x:x-area.x,y:y-area.y,w:right-x,h:bottom-y};
    if(r.points)local.points=r.points.map(point=>({x:point.x-area.x,y:point.y-area.y}));
    return [local];
  });
}
export function tracePolygon(ctx,points,offsetX=0,offsetY=0){
  ctx.beginPath();
  points.forEach((p,index)=>index?ctx.lineTo(p.x-offsetX,p.y-offsetY):ctx.moveTo(p.x-offsetX,p.y-offsetY));
  ctx.closePath();
}
function blendRepair(ctx,patch,{x,y,w,h,points}){
  const region=canvas(w,h),mask=region.getContext('2d');
  mask.save();
  if(points){tracePolygon(mask,points,x,y);mask.clip()}
  mask.drawImage(patch,x,y,w,h,0,0,w,h);
  mask.restore();
  mask.globalCompositeOperation='destination-in';
  const fade=Math.max(1,Math.min(8,Math.floor(w/7),Math.floor(h/7)));
  const edges=[
    [x>0,0,0,fade,0],
    [y>0,0,0,0,fade],
    [x+w<ctx.canvas.width,w,0,w-fade,0],
    [y+h<ctx.canvas.height,0,h,0,h-fade],
  ];
  for(const [blend,x1,y1,x2,y2] of edges){
    if(!blend)continue;
    const gradient=mask.createLinearGradient(x1,y1,x2,y2);
    gradient.addColorStop(0,'transparent');gradient.addColorStop(1,'black');
    mask.fillStyle=gradient;mask.fillRect(0,0,w,h);
  }
  ctx.drawImage(region,x,y);
}
export function mergeGenerated(main,result,area,edits=[],locks=[],blendEdges=false){
  const {width,height}=main,out=canvas(width,height),ctx=out.getContext('2d');
  if(edits.length){
    ctx.drawImage(main,0,0);
    const patch=canvas(width,height);
    const box=area||{x:0,y:0,w:width,h:height};
    patch.getContext('2d').drawImage(result,box.x,box.y,box.w,box.h);
    for(const rect of edits){
      if(blendEdges){blendRepair(ctx,patch,rect);continue}
      const {x,y,w,h}=rect;ctx.clearRect(x,y,w,h);ctx.drawImage(patch,x,y,w,h,x,y,w,h);
    }
  }else ctx.drawImage(result,0,0,width,height);
  for(const {x,y,w,h} of locks){ctx.clearRect(x,y,w,h);ctx.drawImage(main,x,y,w,h,x,y,w,h)}
  return out;
}
