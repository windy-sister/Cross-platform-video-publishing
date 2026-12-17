"""Break a composited BGR video frame into textured flying shards."""
import cv2 as cv
import numpy as np
from math import pi, cos, sin, hypot

def turn(a):
    return np.array([[cos(a),-sin(a)],[sin(a),cos(a)]],np.float32)

class Fracture:
    def __init__(self,shape,settings,seed):
        h,w=shape[:2]
        self.h,self.w=h,w
        self.scale=hypot(w,h)
        self.center=c=np.array(settings.get('at',[.5,.5]),np.float32)*[w,h]
        if not (0<=c[0]<=w and 0<=c[1]<=h):raise ValueError('The impact must be inside the frame.')
        self.twist=float(settings.get('spin',0))
        rng=np.random.default_rng(seed)
        n=int(settings.get('rays',21))
        if not 6<=n<=64:raise ValueError('Use 6 to 64 rays.')
        self.shards=[]
        phase=(np.arange(n)+rng.uniform(-.32,.32,n))*2*pi/n
        inner=np.broadcast_to(c,(n,2))
        for k,r in enumerate([.049,.137,.285,.52,.89,1.8]):
            theta=phase+rng.uniform(-.16,.16,n)*2*pi/n
            outer=c+np.column_stack([np.cos(theta),np.sin(theta)])*r*self.scale*rng.uniform(.82,1.17,(n,1))
            for i in range(n):
                a,b,d,e=inner[i-1],inner[i],outer[i],outer[i-1]
                triangles=([a,b,d],[d,e,a]) if rng.random()>.5 else ([a,b,e],[e,b,d])
                for tri in triangles:
                    p=np.float32(tri)
                    if abs(cv.contourArea(p))<1 or np.any(p.max(0)<0) or np.any(p.min(0)>[w,h]):continue
                    # Clip oversize peripheral pieces to avoid reflecting edge pixels.
                    area,poly=cv.intersectConvexConvex(p,np.float32([[0,0],[w,0],[w,h],[0,h]]))
                    if area<=.5:continue
                    p=poly.reshape(-1,2)
                    mid=p.mean(0)
                    delta=mid-c
                    radius=np.linalg.norm(delta)/self.scale
                    vec=(turn(rng.uniform(-.26,.26))@delta)/max(.001,np.linalg.norm(delta))
                    self.shards.append((rng.uniform(.73,1.64),mid,p,vec,radius,
                        rng.uniform(-3.8,3.8),rng.uniform(-5.5,5.5),rng.uniform(-pi,pi),rng.uniform(.74,1.13)))
            inner=outer
        self.shards.sort(key=lambda item:item[0])
        self.sparks=[(rng.uniform(-pi,pi),rng.uniform(.14,.93),rng.uniform(.005,.06),rng.uniform(.35,1)) for i in range(n*5)]
        self.glow=None

    def cracks(self,img,u):
        layer=img.copy()
        for _,_,p,_,r,*_ in self.shards:
            if r<.53*u:
                cv.polylines(layer,[np.int32(p)],True,(255,246,225),max(1,self.h//880),cv.LINE_AA)
        return cv.addWeighted(img,1-u*.68,layer,u*.68,0)

    def render(self,old,new,u):
        if u<=0:return old
        if u>=1:return new
        s=self.scale;center=self.center
        result=new.copy()
        for speed,mid,p,v,r,roll,flip,axis,bright in self.shards:
            t=max(0,(u-.22*r)*1.18)*speed
            if t>1.1:continue
            rot=turn(axis)
            A=turn(roll*t+self.twist*t)@rot@np.diag([cos(flip*t),1.])@rot.T
            A*=1+t*(speed-.55)*1.55
            travel=(turn(self.twist*t*.67)@v)*s*(.32*t+1.12*t*t)
            pos=mid+travel+[0,.133*s*t*t]
            dest=(p-mid)@A.T+pos
            x,y,w,h=cv.boundingRect(np.float32(dest))
            l,b=max(x-1,0),max(y-1,0)
            w,h=min(self.w,x+w+1)-l,min(self.h,y+h+1)-b
            if w<2 or h<2:continue
            mat=np.column_stack([A,pos-[l,b]-A@mid])
            tex=cv.warpAffine(old,mat,(w,h),flags=cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
            strength=min(1,t*6)
            tex=cv.convertScaleAbs(tex,alpha=1+strength*(bright-1),beta=44*strength*abs(sin(flip*t))**8)
            outline=np.int32(np.round(dest-[l,b]))
            mask=cv.fillConvexPoly(np.zeros((h,w),np.uint8),outline,255)
            cv.polylines(tex,[outline],True,(209,224,237),max(1,round(self.h/680)),cv.LINE_AA)
            cv.copyTo(tex,mask,result[b:b+h,l:l+w])
        if u<.78:
            glints=result.copy()
            for ang,speed,length,life in self.sparks:
                if u>life*.78:continue
                d=np.array([cos(ang+self.twist*u*.4),sin(ang+self.twist*u*.4)])*s
                p=center+d*speed*u**.7
                cv.line(glints,tuple(np.int32(p)),tuple(np.int32(p+d*length*(1-u))),(118,207,255),max(1,self.h//640),cv.LINE_AA)
            result=cv.addWeighted(glints,1-u,result,u,0)
        if u<.29:
            if self.glow is None:
                y,x=np.ogrid[:self.h,:self.w]
                r2=((x-center[0])**2+(y-center[1])**2)/(s*s)
                self.glow=np.uint8(np.minimum(255,215*np.exp(-r2/.032)+40*np.exp(-r2/.25)))
                self.glow=cv.cvtColor(self.glow,cv.COLOR_GRAY2BGR)
            result=cv.addWeighted(result,1.,self.glow,(1-u/.29)**2,0)
        return result

