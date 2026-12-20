"""Side-view wheel calibration in original pixels. Output is relative to width, height, width."""
from pathlib import Path
from functools import lru_cache
import json,sys
import cv2
import numpy as np
from PIL import Image

angles=np.arange(144)*np.pi/72
unit=np.stack((np.cos(angles),np.sin(angles)),axis=1).astype('f')

def locate(gray,alpha,left,right):
    """Find the strongest concentric rim inside the contact silhouette."""
    h,w=gray.shape
    y,x=np.nonzero(alpha[:,left:right]>128)
    if not len(x):raise ValueError('正侧车层没有可用的轮胎轮廓，请检查透明通道与方向')
    floor=int(y.max())
    mid=float(np.median(x[y>=floor-max(3,round(w*.012))]))+left
    # Measure the contact line beneath this wheel, ignoring both bumpers.
    if not .07*w<mid<.93*w:raise ValueError('轮胎位置异常，请去除阴影和透明边距或重生正侧车层')
    lo,hi=.055*w,.098*w
    radii=np.arange(int(lo*.56),int(hi*.94),dtype='f')
    offsets=(radii[:,None,None]*unit[None,:,:]).astype('f')
    best=(-1,None)
    def candidate(cx,cy):
        r=floor+.5-cy
        if r<lo or r>hi or cx-r<0 or cx+r>w or cy-r<0:return -1,None
        xy=offsets+np.float32([cx,cy])
        values=cv2.remap(gray,xy,None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        edges=values[2:]-values[:-2]
        scores=np.abs(np.clip(edges,-54,54).mean(axis=1))+.28*np.abs(edges).clip(0,64).mean(axis=1)
        scores*=((radii[1:-1]>.56*r)&(radii[1:-1]<.91*r))
        # Multiple concentric edges distinguish the wheel from lettering and brake hardware.
        idx=int(np.argmax(scores))
        score=np.partition(scores,-4)[-4:].mean()+.35*scores[idx]
        return score,(cx,cy,r,float(radii[idx+1]))
    for scale in (max(2,w/480),.75,.25):
        if best[1] is None:
            xx=np.arange(mid-.014*w,mid+.014*w,scale)
            yy=np.arange(floor-hi,floor-lo,scale)
        else:
            cx,cy=best[1][:2]
            xx=cx+np.arange(-4,5)*scale
            yy=cy+np.arange(-4,5)*scale
        for cx in xx:
            for cy in yy:
                trial=candidate(cx,cy)
                if trial[0]>best[0]:best=trial
    score,result=best
    if result is None or score<5:raise ValueError('无法定位同心轮辋，请重生无阴影、完整清晰的正侧车图')
    cx,cy,r,rim=result
    # The centre cap can sit slightly off the best outer-ellipse fit.
    rr=np.arange(1,round(.23*r),.5,dtype='f')
    cap=rr[:,None,None]*unit[None,:,:]
    def hub(dx,dy):
        sample=cv2.remap(gray,cap+np.float32([cx+dx,cy+dy]),None,cv2.INTER_LINEAR)
        step=sample[3:]-sample[:-3]
        avg=np.abs(np.clip(step,-68,68).mean(axis=1))
        avg*=(rr[2:-1]>.048*r)&(rr[2:-1]<.16*r)
        return float(np.partition(avg,-3)[-3:].mean())-1.6*(dx*dx+dy*dy),dx,dy
    delta=np.arange(-3,3.25,.5)
    strength,dx,dy=max(hub(q,b) for q in delta for b in delta)
    if strength>12:
        cx+=dx;cy+=dy;r-=dy
    return tuple(round(float(z),3) for z in (cx,cy,r,rim,score))

def measure(im):
    a=np.asarray(im.convert('RGBA'))
    h,w=a.shape[:2]
    if w<320 or h<90 or not 1.75<w/h<5:raise ValueError('需要裁净透明留白的高清正侧车图')
    gray=cv2.cvtColor(a[:,:,:3],cv2.COLOR_RGB2GRAY).astype('f')
    return [locate(gray,a[:,:,3],x0,x1) for x0,x1 in [(0,int(w*.44)),(int(w*.56),w)]]

def detect_wheels(im):
    return [[round(x/im.width,6),round(y/im.height,6),round(r/im.width,6)] for x,y,r,_,_ in measure(im)]

def refine_wheel(im,cx,cy,rad,max_shift_ratio=.32):
    fit=min(measure(im),key=lambda t:abs(t[0]-cx))
    if abs(fit[0]-cx)>max_shift_ratio*rad:raise ValueError('轮心横向偏差过大，请重新标定')
    return tuple(round(z) for z in fit[:3])

if __name__=='__main__':
    path=Path(sys.argv[1])
    with Image.open(path) as im:
        print(json.dumps({'file':str(path),'wheels':detect_wheels(im)},ensure_ascii=False))
