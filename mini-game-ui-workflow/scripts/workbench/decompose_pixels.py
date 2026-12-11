"""Original-pixel UI decomposition using semantic regions and GrabCut.
Reconstruction of occluded pixels is approximate and recorded in the manifest.
"""
import sys,json
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

def segment(image,element,width,height):
    x,y,w,h=[int(round(element[k]*s/1000)) for k,s in [('x',width),('y',height),('w',width),('h',height)]]
    x=max(0,min(width-1,x));y=max(0,min(height-1,y));w=max(2,min(width-x,w));h=max(2,min(height-y,h))
    pad=max(4,min(24,int(min(w,h)*.15)));xx=max(0,x-pad);yy=max(0,y-pad);xr=min(width,x+w+pad);yb=min(height,y+h+pad)
    crop=image[yy:yb,xx:xr].copy();rgb=crop[:,:,:3];alpha=crop[:,:,3];ch,cw=alpha.shape
    scale=min(1,500/max(cw,ch));small=cv2.resize(rgb,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA) if scale<1 else rgb
    hh,ww=small.shape[:2];lab=cv2.cvtColor(small,cv2.COLOR_RGB2LAB).astype(np.float32)
    border=np.concatenate([lab[:2].reshape(-1,3),lab[-2:].reshape(-1,3),lab[:,:2].reshape(-1,3),lab[:,-2:].reshape(-1,3)])
    # The border estimates initialize GrabCut; they are not used as a final mask.
    colors=np.median(border,axis=0);distance=np.linalg.norm(lab-colors,axis=2)
    rx=max(1,int((x-xx)*scale));ry=max(1,int((y-yy)*scale));rw=max(1,min(ww-rx-1,int(w*scale)));rh=max(1,min(hh-ry-1,int(h*scale)))
    allowed=np.zeros((hh,ww),np.uint8);allowed[ry:ry+rh,rx:rx+rw]=1
    labels=np.where(allowed,cv2.GC_PR_BGD,cv2.GC_BGD).astype(np.uint8)
    labels[(allowed>0)&(distance>16)]=cv2.GC_PR_FGD
    seeds=(allowed>0)&(distance>35)
    if seeds.any():labels[seeds]=cv2.GC_FGD
    else:labels[ry:ry+rh,rx:rx+rw]=cv2.GC_PR_FGD
    note=[]
    try:
        cv2.grabCut(cv2.cvtColor(small,cv2.COLOR_RGB2BGR),labels,None,np.zeros((1,65),np.float64),np.zeros((1,65),np.float64),4,cv2.GC_INIT_WITH_MASK)
        mask=np.isin(labels,[cv2.GC_FGD,cv2.GC_PR_FGD]).astype(np.uint8)*255
    except cv2.error:
        mask=((distance>20)&(allowed>0)).astype(np.uint8)*255;note.append('图割未收敛，使用前景种子，需复核')
    mask=cv2.resize(mask,(cw,ch),interpolation=cv2.INTER_NEAREST)
    mask=np.minimum(mask,alpha)
    if element['kind'] in ['panel','button']:
        contours,_=cv2.findContours((mask>0).astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        filled=np.zeros_like(mask)
        for contour in contours:
            if cv2.contourArea(contour)>w*h*.08:cv2.drawContours(filled,[contour],-1,255,cv2.FILLED)
        mask=np.maximum(mask,np.minimum(filled,alpha))
    # Exclude isolated compression noise while retaining all glyph strokes.
    count,components,stats,_=cv2.connectedComponentsWithStats((mask>0).astype(np.uint8),8)
    for i in range(1,count):
        if stats[i,cv2.CC_STAT_AREA]<max(2,int(w*h*.00003)):mask[components==i]=0
    if not np.any(mask):return None,dict(id=element['id'],name=element['name'],reason='未提取到可靠前景，未伪造区域图层')
    full=np.zeros((height,width),np.uint8);full[yy:yb,xx:xr]=mask
    coverage=np.count_nonzero(mask)/max(1,w*h)
    if coverage>.94:note.append('前景接近矩形区域，检查是否混入背景')
    return full,dict(id=element['id'],name=element['name'],coverage=round(coverage,3),warnings=note)

def run(folder):
    root=Path(folder);image=np.array(Image.open(root/'source.png').convert('RGBA'));height,width=image.shape[:2]
    layout=json.loads((root/'layout.json').read_text(encoding='utf-8'));elements=layout['elements'];masks={};reports=[];skipped=[]
    if width * height * len(elements) > 420_000_000:
        raise ValueError('画布与元素数量超出解析内存预算，请缩小图像后重试')
    for e in elements:
        mask,report=segment(image,e,width,height)
        if mask is None:skipped.append(report)
        else:masks[e['id']]=mask;reports.append(report)
    if not masks:raise ValueError('未识别出可靠的独立元素，请检查原图或手动校正识别区域')
    byid={e['id']:e for e in elements};out=root/'output';out.mkdir(exist_ok=True)
    def ancestors(e):
        seen=set();p=e.get('parentId','')
        while p and p in byid and p not in seen:
            seen.add(p);p=byid[p].get('parentId','')
        return seen
    # Semantic children render over their parent, even if the model returns an
    # unsorted list. Smaller peer shapes win overlapping visible pixels.
    ordered=sorted([e for e in elements if e['id'] in masks],key=lambda e:(len(ancestors(e)),-e['w']*e['h']))
    union=np.zeros((height,width),np.uint8)
    for mask in masks.values():np.maximum(union,mask,out=union)
    rgb=image[:,:,:3]
    bgr=cv2.cvtColor(rgb,cv2.COLOR_RGB2BGR)
    dilated=cv2.dilate(union,np.ones((3,3),np.uint8))
    background=cv2.cvtColor(cv2.inpaint(bgr,dilated,5,cv2.INPAINT_TELEA),cv2.COLOR_BGR2RGB)
    bg=np.dstack([background,image[:,:,3]]);Image.fromarray(bg).save(out/'background.png')
    layers=[]
    for e in ordered:
        own=masks[e['id']].copy();child=np.zeros_like(own)
        # A tight semantic box can still include a smaller neighboring element.
        # Give that visible pixel to the more specific element, not both.
        for other in ordered:
            if other['id']==e['id'] or other['id'] in ancestors(e) or e['id'] in ancestors(other):continue
            if other['w']*other['h']<e['w']*e['h']:own[masks[other['id']]>0]=0
        for other in ordered:
            if e['id'] in ancestors(other):
                child=np.maximum(child,masks[other['id']])
                # Clear the entire child footprint, including anti-alias and
                # glow pixels which a binary foreground mask can miss.
                bx=max(0,int(other['x']*width/1000)-3);by=max(0,int(other['y']*height/1000)-3)
                ex=min(width,int((other['x']+other['w'])*width/1000)+4);ey=min(height,int((other['y']+other['h'])*height/1000)+4)
                child[by:ey,bx:ex]=255
        # Reconstruct the parent behind child text/icons. Actual child pixels
        # remain separate above it; the parent does not contain baked labels.
        fill=(cv2.dilate(child,np.ones((9,9),np.uint8))>0)&(own>0)
        painted=cv2.cvtColor(cv2.inpaint(bgr,fill.astype(np.uint8)*255,3,cv2.INPAINT_TELEA),cv2.COLOR_BGR2RGB) if fill.any() else rgb
        ys,xs=np.where(own>0)
        if not len(xs):
            skipped.append(dict(id=e['id'],name=e['name'],reason='像素完全归属于更精确元素，未重复生成'));continue
        x1,x2=int(xs.min()),int(xs.max())+1;y1,y2=int(ys.min()),int(ys.max())+1
        rgba=np.dstack([painted,own])[y1:y2,x1:x2];name=e['id']+'.png';Image.fromarray(rgba).save(out/name)
        layers.append(dict(id=e['id'],name=e['name'],kind=e['kind'],parentId=e.get('parentId',''),left=x1,top=y1,width=x2-x1,height=y2-y1,file=name,confidence=e.get('confidence',.5),reconstructedBehindChildren=bool(fill.any())))
    # Keep the true source as a hidden reference, never as a visible layer.
    Image.fromarray(image).save(out/'reference.png')
    result=dict(width=width,height=height,method='codex-semantic-layout+opencv-grabcut',qualityReview=layout.get('qualityReview','not-run'),layers=layers,reports=reports,skipped=skipped,reviewRequired=True,backgroundReconstruction='OpenCV Telea approximate inpaint; occluded original content cannot be guaranteed',notes=layout.get('notes',''))
    (root/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(dict(layers=len(layers),skipped=len(skipped))))
if __name__=='__main__':
    try:run(sys.argv[1])
    except Exception as error:print(str(error),file=sys.stderr);sys.exit(1)
