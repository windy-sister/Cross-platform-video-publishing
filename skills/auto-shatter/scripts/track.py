"""Portrait film layout, time remapping and an illustrative RPM-synced sound layer."""
from pathlib import Path
from functools import lru_cache
import numpy as np,cv2 as cv
from PIL import ImageFont,Image,ImageDraw

def rpm_sound(sc,sr,dur,duck):
    knots=np.array(sc['rpm'])
    t=np.arange(len(duck))/sr
    rpm=np.interp(t,*knots.T)
    # Ignition pulses every two revolutions for each four-stroke cylinder.
    phase=2*np.pi*np.cumsum(rpm/60)/sr
    firing=phase*sc.get('cylinders',6)/2
    u=rpm/sc.get('limit',9000)
    rng=np.random.default_rng(91)
    n=rng.normal(0,1,len(t))
    flutter=.06*np.sin(phase*.5)+.011*np.sin(phase*.125)
    tone=.53*np.sin(phase)+.24*np.sin(phase*1.5)+.74*np.sin(firing+flutter)
    for i in range(2,9):tone+=(.19+.41*u)*np.sin(i*(firing+flutter)+.3*i)/i
    color=np.convolve(n,np.ones(10)/3.16,'same')
    x=np.tanh(1.28*tone)*(.83+.071*color)+.143*color
    edge=np.minimum(1,np.minimum(t*17,(dur-t)*9))
    return x*sc.get('motor',0)*duck*(.51+.63*u)*edge.clip(0,1)

def remap(sc,w,h,fps,n):
    if sc.get('audio'):raise ValueError('Use a separate soundtrack when retiming video.')
    keys=np.array(sc.get('ramp',[[0,0,.5],[sc['seconds'],sc['seconds'],.5]]),float)
    if np.any(np.diff(keys[:,0])<=0) or np.any(np.diff(keys[:,1])<0):raise ValueError('ramp times must advance.')
    cap=cv.VideoCapture(sc['src'])
    rate=cap.get(cv.CAP_PROP_FPS)
    if not cap.isOpened() or not rate:raise ValueError('Cannot time-remap '+sc['src'])
    height=round(h*sc.get('window',.56))
    if not 0<height<=h:raise ValueError('window must be 0..1')
    y=(h-height)//2
    grid=np.arange(height,dtype='f4')[:,None,None]/height
    opacity=np.clip(np.minimum(grid,1-grid)*sc.get('edge',8),0,1)
    opacity=opacity*opacity*(3-2*opacity)
    gray=np.uint8((12,11,11))
    buf=np.full((h,w,3),gray,dtype='uint8')
    nxt=None;index=-1
    limit=round(cap.get(cv.CAP_PROP_FRAME_COUNT))-1
    try:
        for k in range(n):
            t=k/fps
            frame=(sc.get('in',0)+np.interp(t,keys[:,0],keys[:,1]))*rate
            if frame>limit+1.01 and not sc.get('hold'):raise ValueError('Ramp exceeds footage '+sc['src'])
            frame=min(limit,frame)
            i=int(np.floor(frame))
            while index<min(i+1,limit):
                prev=nxt
                ok,nxt=cap.read()
                if not ok:raise ValueError('Short source '+sc['src'])
                index+=1
            x=np.interp(t,keys[:,0],keys[:,2])
            if index==i:prev=nxt
            a,b=nxt.shape[:2]
            span=min(a/height,b/w)
            cw,ch=round(w*span),round(height*span)
            l=max(0,min(b-cw,round(x*b-cw/2)));top=(a-ch)//2
            def fit(f):return cv.resize(f[top:top+ch,l:l+cw],(w,height),interpolation=cv.INTER_LINEAR)
            v=fit(prev)
            if frame-i>.005:v=cv.addWeighted(v,1-frame+i,fit(nxt),frame-i,0)
            # Blend only the boundary strips.
            strip=min(height//2,round(height/sc.get('edge',8))+1)
            for sl in [slice(0,strip),slice(-strip,None)]:
                alpha=opacity[sl]
                v[sl]=v[sl]*alpha+gray*(1-alpha)
            img=buf.copy()
            img[y:y+height]=v
            yield img
    finally:cap.release()

@lru_cache(120)
def typeface(title,px,path,ink):
    f=ImageFont.truetype(path,px)
    l,t,r,b=f.getbbox(title);im=Image.new('RGBA',(r-l+10,b-t+10))
    ImageDraw.Draw(im).text((5-l,5-t),title,font=f,fill=ink,stroke_width=max(1,px//55),stroke_fill=ink)
    orig=cv.cvtColor(np.asarray(im),cv.COLOR_RGBA2BGRA)
    h,w=orig.shape[:2]
    return cv.warpAffine(orig,np.float32([[1,-.16,.16*h],[0,1,0]]),(round(w+.17*h),h))

def tach(d,img,sc,i,t):
    w,h,s=d.w,d.h,d.s;accent=d.color;ink='#F4F3EF'
    thick=max(1,round(3*s))
    def line(x,y,u,v,col,wt=1):cv.line(img,(round(x*w),round(y*h)),(round(u*w),round(v*h)),col,max(1,round(wt*s)),cv.LINE_AA)
    for j in range(3):line(.069+j*.017,.066,.081+j*.017,.048,accent,10)
    d.put(img,d.title,.141,.05,34,ink,num=d.title.isascii())
    d.put(img,f'{i+1:02}   /   {d.count:02}',.938,.05,34,'#B9BEC6',align='right',num=True)
    line(.064,.085,.94,.085,(66,61,58),2)
    line(.064,.085,.064+.876*(i+t/sc['seconds'])/d.count,.085,accent,4)
    reveal=sc.get('reveal',.16 if i else -.3)
    def show(main,dt):
        parts=[typeface(word,max(8,round(s*sc.get('headline_px',153))),d.num if word.isascii() else d.font,
              ink if j==0 else d.accent) for j,word in enumerate(main)]
        fac=min(1,w*.90/sum(x.shape[1] for x in parts))
        start=int(.053*w)
        for j,im in enumerate(parts):
            speed=min(1,max(0,(dt-.05*j)/.19))
            v=(1-speed)**3
            size=fac*(1+.1*v)
            a=cv.resize(im,None,fx=size,fy=size)
            ah,aw=a.shape[:2]
            x=start-int(v*.49*w);y=int(.192*h-ah)
            if speed and x+aw>0:
                region=img[y:y+ah,max(0,x):min(x+aw,w)]
                tile=a[:,max(0,-x):max(0,-x)+region.shape[1]]
                alpha=tile[:,:,3:4].astype('f4')*min(1,3*speed)/255
                region[:]=region*(1-alpha)+tile[:,:,:3]*alpha
            start+=round(im.shape[1]*fac)
    if sc.get('answer') and t>=sc['answer'][0]:show(sc['answer'][1:],t-sc['answer'][0])
    else:show(sc['headline'],t-reveal)
    d.put(img,sc.get('detail',''),.067,.210,33,'#CBCDD1')
    if sc.get('rpm'):
        value=round(np.interp(t,*np.array(sc['rpm']).T))
        limit=sc.get('limit',9000)
        d.put(img,f'{value:04} RPM',.937,.736,52,ink,align='right',num=True)
        d.put(img,'转速示意',.066,.742,32,'#C6CCD2')
        for j in range(72):
            x=.071+j*.0121
            c=(accent if j>=57 else (230,235,238)) if j<72*value/limit else (58,55,57)
            line(x,.802,x+.006,.778,c,8)
    else:
        d.put(img,sc.get('note',''),.065,.781,30,'#AEB1BA')
    line(.065,.826,.94,.826,(52,50,49),2)
    for a,b,txt in sc.get('subs',[]):
        if a<=t<b:
            alpha=min(1,(t-a)*18,(b-t)*17)
            d.put(img,txt,.5,.857,min(62,900/len(txt)),ink,alpha,'center')
    return img
