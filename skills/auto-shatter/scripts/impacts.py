"""Frame-accurate transitions. Durations after the cut, anticipation before it."""
import cv2 as cv
import numpy as np
from math import sin,cos,pi,hypot
from fracture import Fracture

# Values are post-cut seconds and anticipation seconds.
TIMES={'slash':(.30,.10),'tunnel':(.34,.17),'shatter':(.49,.10),
       'rotor':(.38,.10),'split':(.32,.13),'glitch':(.22,.10),'wave':(.43,.10),'redline':(.27,.12)}
def plan(cfg):
    cycle=cfg.get('cycle',[])
    if cycle is True:cycle=list(TIMES)
    if not isinstance(cycle,list) or any(k not in TIMES for k in cycle):
        raise ValueError('cycle must be true or a list of supported transition names.')
    if cycle:
        # Skip effects already used this round. Respect explicit choices and straight cuts.
        left=list(cycle)
        previous=None
        for i,sc in enumerate(cfg['scenes'][:-1]):
            fx=sc.setdefault('exit',{})
            if fx is None or fx is False:
                previous=None
                continue
            kind=fx if isinstance(fx,str) else fx.get('type')
            if not left:left=list(cycle)
            if not kind:
                nxt=cfg['scenes'][i+1].get('exit') or {}
                following=nxt if isinstance(nxt,str) else nxt.get('type')
                pool=[k for k in left if k!=previous and k!=following]
                if not pool:pool=[k for k in left if k!=previous] or left
                kind=pool[0]
                fx['type']=kind
            if kind in left:left.remove(kind)
            previous=kind
    for i,sc in enumerate(cfg['scenes'][:-1]):
        fx=sc.get('exit')
        if not fx:continue
        if isinstance(fx,str):fx=sc['exit']={'type':fx}
        name=fx.get('type','shatter')
        if name not in TIMES:raise ValueError('Unknown transition '+name+'; choose '+', '.join(TIMES))
        dur,lead=TIMES[name]
        fx.setdefault('duration',dur if 'type' in fx else .63)
        fx.setdefault('lead',fx.get('crack',lead))
        if fx['duration']<=0 or fx['lead']<0:raise ValueError('Invalid transition timing.')
        if not 0<=fx.get('power',1)<=2:raise ValueError('power must be 0..2')

def punch(frame,scale,anchor=(.5,.5),angle=0,dx=0,dy=0):
    h,w=frame.shape[:2]
    m=cv.getRotationMatrix2D((w*anchor[0],h*anchor[1]),angle,scale)
    m[:,2]+=[dx*w,dy*h]
    return cv.warpAffine(frame,m,(w,h),borderMode=cv.BORDER_REFLECT_101)

def blend(a,b,m):
    q=np.clip(m,0,1).astype('f4')
    return cv.convertScaleAbs(cv.blendLinear(a,b,1-q,q))

def streak(im,n):
    return cv.blur(im,(max(1,int(n)),1))

class Impact:
    def __init__(self,shape,fx,seed):
        h,w=shape[:2];self.h=h;self.w=w;self.kind=fx.get('type','shatter')
        self.s=min(w,h);self.anchor=fx.get('at',[.5,.5])
        self.x,self.y=x,y=np.array(self.anchor)*[w,h]
        if not(0<=x<=w and 0<=y<=h):raise ValueError('exit.at must lie within the frame')
        self.pow=fx.get('power',1);self.seed=seed;self.direction=-1 if fx.get('reverse') else 1
        if self.kind=='shatter':
            self.frag=Fracture(shape,fx,seed);return
        self.X=np.arange(w,dtype='f4')[None,:]
        self.Y=np.arange(h,dtype='f4')[:,None]
        self.D=hypot(max(x,w-x),max(y,h-y))
        if self.kind in ('rotor','tunnel','wave'):
            self.dx,self.dy=np.broadcast_arrays(self.X-np.float32(x),self.Y-np.float32(y))
            self.rad,self.angle=cv.cartToPolar(self.dx,self.dy)
        self.color=(22,81,255)
        self.ice=(255,230,62)
        self.rng=np.random.default_rng(seed)
        self.rays=self.rng.uniform(size=(128,4))
    def cracks(self,img,u):
        if self.kind=='shatter':return self.frag.cracks(img,u)
        if self.kind=='glitch':return self.glitch(img,img,u*.32,True)
        p=self.pow*u*u
        if self.kind=='rotor':return self.spin_blur(img,-14*p*self.direction,1+.29*p)
        if self.kind=='tunnel':return self.zoom(img,1+1.25*p,.73*p)
        if self.kind=='slash':return streak(punch(img,1+.19*p,dx=-.08*p*self.direction),1+self.w*.083*p)
        if self.kind=='split':
            img=punch(img,1+.044*p,self.anchor)
            return self.doors(img,img,0,u)
        return punch(img,1+.12*p,self.anchor,0,.006*p*sin(11*u))
    def render(self,old,new,u):
        if u<=0:return old
        if u>=1:return new
        if self.kind=='shatter':return self.frag.render(old,new,u)
        # A short lens recoil settles before the incoming title becomes readable.
        p=(1-u)**3*self.pow
        b=punch(new,1+.17*p,dx=.011*p*sin(30*u),dy=.009*p*cos(27*u))
        return getattr(self,self.kind)(old,b,u)
    def spin_blur(self,a,deg,scale):
        out=np.zeros_like(a,dtype='f4')
        for f in np.linspace(.64,1,6):
            out+=punch(a,scale,self.anchor,deg*f)
        return cv.convertScaleAbs(out,alpha=1/6)
    def zoom(self,a,z,delta):
        out=np.zeros_like(a,dtype='f4')
        for f in np.linspace(0,1,7):
            out+=punch(a,max(1,z-f*delta),self.anchor)
        return cv.convertScaleAbs(out,alpha=1/7)
    def slash(self,a,b,u):
        # Slanted speed panels move in staggered bands with a thin white chase line.
        w,h=self.w,self.h
        uu=1-(1-u)**1.52
        x=(self.X/w if self.direction>0 else 1-self.X/w)
        y=self.Y/h
        travel=1.32-1.94*uu
        front=travel-.33*(y-.5)+.11*np.sin(15*np.floor(y*7))
        d=x-front
        base=streak(punch(a,1.19,dx=-self.direction*(.08+.40*u)),w*.135)
        incoming=streak(b,1+w*.076*(1-u)**3)
        frame=np.where((d>0)[:,:,None],incoming,base)
        for left,right,color in [(-.176,-.157,self.ice),(-.12,-.019,self.color),(-.019,.016,(249,249,249)),(.016,.07,(20,16,16)),(.083,.094,self.color)]:
            frame[(d>left)&(d<right)]=color
        return frame
    def tunnel(self,a,b,u):
        # Project streaks through the departure point and expand a portal onto moving footage.
        z=self.zoom(a,2.25+5*u,1.15+u*1.5)
        b=self.zoom(b,1+.7*(1-u)**3,.68*(1-u)**3)
        radius=self.D*(.018+1.23*u**1.45)
        d=(self.rad-radius)/self.s
        frame=blend(z,b,.5-d*14)
        self.arcglow(frame,d,.017,(1-u)**.6,self.ice)
        over=frame.copy()
        for theta,r,amt,k in self.rays:
            vx,vy=cos(theta*2*pi),sin(theta*2*pi)
            r0=radius+((r+u*.7)%1)*self.s*.63
            r1=r0+(.04+amt*.39)*self.s
            cv.line(over,(int(self.x+r0*vx),int(self.y+r0*vy)),(int(self.x+r1*vx),int(self.y+r1*vy)),self.ice if k>.4 else (255,253,226),max(1,int(k*5*self.s/1080)),cv.LINE_AA)
        return cv.addWeighted(frame,u,over,1-u,0)
    def arcglow(self,frame,d,width,alpha,color):
        v=np.exp(-np.square(d/width))+.31*np.exp(-np.square(d/(width*4)))
        flare=cv.merge([cv.convertScaleAbs(v,alpha=c*alpha*self.pow) for c in color])
        cv.add(frame,flare,frame)
    def rotor(self,a,b,u):
        u=1-(1-u)**1.48
        blades=6;seg=2*pi/blades
        ang=(self.direction*self.angle+1.42*self.rad/self.s-2.8*u)%seg/seg
        z=self.spin_blur(a,-self.direction*(14+105*u),1.3+.29*u)
        fresh=self.spin_blur(b,self.direction*42*(1-u)**2,1+.31*(1-u))
        d=u*1.32-.16-ang
        frame=blend(z,fresh,d*50+.5)
        frame[(d>-.125)&(d<-.033)]=(19,17,17)
        frame[(d>-.063)&(d<-.012)]=self.color
        frame[(d>-.012)&(d<.001)]=(254,247,238)
        if u>.95:return frame
        for k in range(3):
            rad=round(self.s*(.245+.059*k))
            for i in range(3):
                v=120*i+(k%2*2-1)*310*u
                cv.ellipse(frame,(round(self.x),round(self.y)),(rad,rad),0,v,v+76,self.ice if k==1 else (255,250,243),max(1,int(self.s*.008*sin(pi*u))),cv.LINE_AA)
        return frame
    def doors(self,a,b,u,prime=1):
        # Separate two interlocking halves of the actual outgoing frame.
        w,h=self.w,self.h
        s=self.s
        seam=self.x+s*.072*np.interp(self.Y[:,0]/h,[0,.24,.29,.44,.56,.69,.74,1],[0,0,1,1,-1,-1,0,0])
        gap=(1-(1-u)**2.35)*max(w-self.x,self.x)+.16*s*u
        result=b.copy()
        width=max(1,round(s*.008))
        for sign in (-1,1):
            edge=seam+sign*gap
            coords=np.column_stack([edge,np.arange(h)]).astype('i4')
            if u:
                mask=(self.X-edge[:,None])*sign>0
                slides=np.roll(a,sign*round(gap),axis=1)
                result[mask]=slides[mask]
            for m,col in [(6,(23,18,18)),(3,self.color),(1,(246,245,255))]:
                cv.polylines(result,[coords],False,col,max(1,round(width*m*prime*(1-u))),cv.LINE_AA)
            for y in (.11,.14,.17,.81,.84,.87):
                xx=int(edge[int(y*h)]+sign*width*5)
                cv.line(result,(xx,int(y*h)),(xx+sign*width*5,int(y*h)-width*3),self.color,max(1,round(width*prime)),cv.LINE_AA)
        return result
    def split(self,a,b,u):return self.doors(punch(a,1.04,self.anchor),b,u)
    def glitch(self,a,b,u,prime=False):
        h,w=self.h,self.w
        rng=np.random.default_rng(self.seed+round(u*51))
        pulse=(u*2.2 if prime else (1-u)**1.35)*self.pow
        frame=(a if prime else b).copy()
        for i in range(39):
            y=int(rng.integers(0,h));e=min(h,y+round(h*rng.uniform(.005,.075))+1)
            shift=round(pulse*w*rng.uniform(-.31,.31))
            src=a if rng.random()>(u*1.58) else b
            frame[y:e]=np.roll(src[y:e],shift,axis=1)
            if i%3==0:
                x=int(rng.integers(0,w))
                frame[y:y+max(1,round(pulse*h*.006)),x:x+round(w*pulse*.43)]=self.ice if i%2 else self.color
        offset=round(w*.036*pulse)
        frame[:,:,0]=np.roll(frame[:,:,0],-offset,axis=1)
        frame[:,:,2]=np.roll(frame[:,:,2],offset,axis=1)
        frame[::4]=cv.convertScaleAbs(frame[::4],alpha=max(.35,1-.42*pulse))
        return frame
    def redline(self,a,b,u):
        # Illuminate successive shift lights, then release the next shot.
        w,h=self.w,self.h
        edge=1.65*(1-(1-u)**1.6)-.24
        dist=edge-self.X/w-.23*(self.Y/h-.5)
        im=np.where((dist>0)[:,:,None],b,punch(a,1.12,self.anchor))
        seg=(self.X/w+.23*(self.Y/h-.5))*32
        lit=(dist>-.22)&(dist<.075)&((seg%1)>.16)
        im[lit]=(27,35,249)
        im[(dist>-.045)&(dist<0)&lit]=(208,239,255)
        return streak(im,1+sin(pi*u)*.024*w)
    def wave(self,a,b,u):
        r=self.D*(1.17*(1-(1-u)**1.75))
        d=(self.rad-r)/self.s
        force=np.exp(-np.square(d/.084))*(1-u)*self.pow
        f=1+.29*force*np.sin(d*28)
        mx=self.dx*f+np.float32(self.x);my=self.dy*f+np.float32(self.y)
        src=blend(punch(a,1.12,self.anchor),b,.5-d*18)
        frame=cv.remap(src,mx,my,cv.INTER_LINEAR,borderMode=cv.BORDER_REFLECT_101)
        self.arcglow(frame,d,.024,1-u*u,(67,173,255))
        self.arcglow(frame,d+.087,.005,.78*(1-u),(38,117,250))
        self.arcglow(frame,d-.038,.006,1-u,(192,223,255))
        return frame
