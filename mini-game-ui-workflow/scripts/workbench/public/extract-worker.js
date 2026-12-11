onmessage=async ({data:image})=>{
  try{
    const {width:w,height:h}=image,c=new OffscreenCanvas(w,h),ctx=c.getContext('2d');
    ctx.drawImage(image,0,0);image.close();
    const data=ctx.getImageData(0,0,w,h),p=data.data,colors=new Map(),edges=[];
    for(let x=0;x<w;x++)edges.push(x,(h-1)*w+x);
    for(let y=1;y<h-1;y++)edges.push(y*w,y*w+w-1);
    for(const index of edges){
      const i=index*4;if(p[i+3]<200)continue;
      const key=(p[i]>>4)*256+(p[i+1]>>4)*16+(p[i+2]>>4);
      const color=colors.get(key)||{count:0,r:p[i],g:p[i+1],b:p[i+2]};colors.set(key,color);color.count++;
    }
    const color=[...colors.values()].sort((a,b)=>b.count-a.count)[0];
    if(color){
      const queue=new Uint32Array(w*h);let head=0,tail=0,opaque=0;
      for(let i=3;i<p.length;i+=4)if(p[i])opaque++;
      const visit=n=>{const i=n*4;if(!p[i+3]||Math.abs(p[i]-color.r)+Math.abs(p[i+1]-color.g)+Math.abs(p[i+2]-color.b)>48)return;p[i+3]=0;queue[tail++]=n};
      for(const n of edges)visit(n);
      while(head<tail){const n=queue[head++],x=n%w;if(x>0)visit(n-1);if(x<w-1)visit(n+1);if(n>=w)visit(n-w);if(n<w*(h-1))visit(n+w)}
      if(tail===opaque)throw Error('去背景会清空选区，已保留原图');
      ctx.putImageData(data,0,0);
    }
    postMessage({blob:await c.convertToBlob({type:'image/png'})});
  }catch(e){postMessage({error:e.message})}
};
