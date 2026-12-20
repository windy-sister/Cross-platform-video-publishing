"""Front-biased camera and road-relative overhead travel for 036."""
from pathlib import Path
from functools import lru_cache
from math import sin, cos, atan, pi, degrees, radians
import re
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import layout, studio

def require(ok, message):
    if not ok:
        raise ValueError('036 行驶镜头：'+message)

def mode(s):
    f,r=s['front_deg'],s['rear_deg']
    return 'straight' if f==0 else 'lane_change' if f*r>0 else 'bend'

def prepare(plan,root):
    shots=plan['shots']
    for s in shots:
        for key in ('_front_open','_front_track'):
            s.pop(key,None)
        if s['kind']=='overhead':
            require(s['frames']>=48 and not s.get('road_test'),'俯视须至少 48 帧，用 overhead 原生行驶')
            require(s.get('travel_mode',mode(s))==mode(s),'弯道前后轮反向，变线同向，直行均为零')
    # Adjacent views of the same manoeuvre share progress, including the tyre phase.
    for s in shots:
        for key in ('_run_start','_run_frames'):
            s.pop(key,None)
    i=0
    while i<len(shots):
        first=shots[i]
        i+=1
        if first['kind']!='overhead' or mode(first)=='straight':
            continue
        group=[first]
        while i<len(shots):
            shot=shots[i]
            if shot['kind']!='overhead' or shot.get('replay') is True:
                break
            if any(shot.get(k)!=first.get(k) for k in ('car','front_deg','rear_deg','wheelbase','track')):
                break
            group.append(shot)
            i+=1
        length=sum(s['frames'] for s in group)
        offset=0
        for shot in group:
            shot.update(_run_start=offset,_run_frames=length)
            offset+=shot['frames']
    if sum(s['frames'] for s in shots)<600:
        return
    first=shots[0]
    require(first['kind']=='hero' and studio.choose(first)=='front_quarter' and not first.get('road_test'),'首镜用 hero + front_quarter 车头前斜侧')
    require(24<=first['frames']<=72 and first.get('nose') in ('left','right'),'首镜 24–72 帧，按实图填写 nose=left 或 right')
    require(len(shots)>1 and shots[1]['kind'] in ('drive','overhead','wind'),'第二镜需立刻进入行驶，使用 drive、wind 或 overhead')
    first['_front_open']=True
    if shots[1]['kind']=='drive' and not shots[1].get('road_test'):
        shots[1]['_front_track']=True
    file=root/'confirmed-script.txt'
    script=file.read_text(encoding='utf-8-sig') if file.exists() else ''
    top=[s for s in shots if s['kind']=='overhead']
    if re.search(r'后轮转向|四轮转向',script) and '低速' in script and '高速' in script and re.search(r'变线|换道|换到.{0,6}车道',script):
        bends=[s for s in top if mode(s)=='bend' and s['rear_deg']!=0]
        lanes=[s for s in top if mode(s)=='lane_change']
        require(bends and lanes and bends[0]['background']!=lanes[0]['background'],'低速弯道与高速变线各用独立俯视路面及对应转角')
        high=script.split('高速',1)[1]
        sign=re.search(r'(?:往|向|朝)(左|右)',high)
        if sign:
            require(lanes[0]['front_deg']*(1 if sign[1]=='左' else -1)>0,'高速变线方向需与原文一致，左正右负')

W,H=1080,1920
mint='#77F3DE';amber='#FFBB69';deep='#061B28'
def sat(t):return min(1,max(0,t))
def smooth(t):
 t=sat(t);return t*t*(3-2*t)
def blend(v,lo,hi):return lo+(hi-lo)*v
def shade(im,alpha=200):
 im.paste(deep,(0,0,W,H),studio.falloff(alpha,226,0))
 return im

def opening(s,root,u,image):
  t=sat(u/(s['frames']-1));q=1-(1-t)**1.6
  plate=image(root/s['background'],False)
  z=1.26-.2*q
  sign=1 if s['nose']=='right' else -1
  x=540+sign*54*(1-q);y=960+65*(1-q)
  im=plate.resize((W,H),Image.Resampling.BICUBIC,box=(x-540/z,y-960/z,x+540/z,y+960/z)).filter(ImageFilter.GaussianBlur(2.2-1.4*q))
  src=trim(str(root/s['car']))
  width=round(blend(q,min(1630,1040*src.width/src.height),955))
  height=round(width*src.height/src.width)
  gap=round(blend(q,30,62));floor=round(blend(q,1390,1308))
  left=gap if sign<0 else W-gap-width
  right=left+width
  under=Image.new('L',(1080,240))
  ImageDraw.Draw(under).ellipse((left+14,57,right-15,172),210)
  im.paste('#010910',(0,floor-133,1080,floor+107),under.filter(ImageFilter.GaussianBlur(27)))
  pic=studio.glint(src,t*45+7,52).resize((width,height),Image.Resampling.LANCZOS)
  im.paste(pic,(left,floor-height),pic)
  return shade(im,230)

@lru_cache(5)
def trim(file):
  import motion
  src=motion.image(Path(file),True)
  box=src.getchannel('A').point(lambda a:255 if a>32 else 0).getbbox()
  require(box,'车辆透明图为空')
  return src.crop(box)

def track(im,s,u):
  t=sat(u/min(58,s['frames']-1));q=1-(1-t)**2
  if q>=1:return
  z=2.02-1.02*q
  left=102*(1-q) if s.get('car_view')=='side_left' else W-102*(1-q)-W/z
  bottom=1640+280*q
  im.paste(im.resize((W,H),Image.Resampling.BICUBIC,box=(left,bottom-H/z,left+W/z,bottom)))
  im.paste(deep,(0,0,W,H),studio.falloff(int(148*(1-q)),int(158*(1-q)),0))

# Curved racetrack and two-lane road textures, parametrized in travelled distance.
@lru_cache(2)
def road(file,bend):
 import motion
 tex=np.asarray(motion.image(Path(file),False))
 if bend:
  # Keep the asphalt and kerbs, with grass beyond the track.
  tex=cv2.resize(tex,(960,1720),interpolation=cv2.INTER_AREA)
  tex=np.vstack([tex,tex[::-1]])
  # Fill the area beyond each kerb with dim asphalt, never duplicate the kerb.
  middle=tex[:,300:660].mean(axis=1,keepdims=True)
  falloff=np.linspace(.22,.63,940,dtype='f')[None,:,None]
  shoulder=np.clip(middle*falloff,0,255).astype('uint8')
  return cv2.blur(np.hstack([shoulder,tex,shoulder[:,::-1]]),(1,6))
 # Use a single road surface across the passing line, with shoulders at both edges.
 center=cv2.resize(tex[:,253:827],(962,1920),interpolation=cv2.INTER_CUBIC)
 middle=np.hstack([tex[:,:218],center,tex[:,862:]])
 middle=np.vstack([middle,middle[::-1]])
 for xx in (217,1179):
  cv2.line(middle,(xx,0),(xx,3839),(202,204,197),6)
 for y in range(0,3840,384):
  cv2.line(middle,(698,y+5),(698,y+147),(236,236,221),12)
 return cv2.blur(middle,(1,25))
# Screen X right, world Y forward, yaw positive left.
X=np.arange(0,1080,3,dtype='f')[None,:]+1
Y=np.arange(0,1920,3,dtype='f')[:,None]+1
R=1170.;arc=R*pi*.5
def path(s):
 if s<0:return 0.,s,0.
 if s>arc:return -R-(s-arc),R,pi*.5
 return R*(cos(s/R)-1),R*sin(s/R),s/R

def pose(shot,t):
 f,r=shot['front_deg'],shot['rear_deg']
 if mode(shot)=='bend':
  u=46+147*t
  s=(u-62)*16.4
  theta=path(s)[2]
  enter=smooth((u-45)/34);leave=smooth((u-153)/35)
  bank=enter-leave
  yaw=16*sin(pi*sat(s/arc))-3.6*bank
  x=round(608-151*smooth((u-39)/114)+48*smooth((u-159)/35))
  y=round(1098-147*smooth(t)+20*sin(pi*t))
  return x,y,yaw,f*bank,r*(smooth((u-53)/29)-leave),s,0
 u=116*t
 a=sat((u-4)/88)
 d=a*a*a*(10+a*(-15+a*6))
 slope=30*a*a*(1-a)*(1-a)
 split=640-round(212*smooth((u-14)/98))
 x=round(split-240+480*d)
 y=round(1058-138*smooth(t))
 speed=72+.066*u
 factor=max(.7,min(3.5,(shot.get("_run_frames",shot.get("frames",117))-1)/116))
 v=(u*72+u*u*.033)*factor
 yaw=-degrees(atan(480*slope/(88*speed*factor)))*.62
 if f==0:return 465,y,0,0,0,v*.68,705
 return x,y,yaw,f*slope/1.875,r*slope/1.875,v,split

def mirror(s):
 return (mode(s)=='bend' and s['front_deg']<0) or (mode(s)=='lane_change' and s['front_deg']>0)

def progress(s,u):
 return sat((s.get('_run_start',0)+u)/(s.get('_run_frames',s['frames'])-1))

def audit(s):
 poses=[pose(s,i/8) for i in range(9)]
 dx=poses[-1][0]-poses[0][0]
 return dict(start=round(progress(s,0),4),end=round(progress(s,s['frames']-1),4),mode=mode(s),dx=-dx if mirror(s) else dx,dy=poses[-1][1]-poses[0][1],
             scroll=round(poses[-1][5]-poses[0][5]),yaw_peak=round(max(abs(p[2]) for p in poses),2))

def track_view(tex,cx,cy,s):
 gx,gy,theta=path(s)
 cam=theta-radians(16)*sin(pi*sat(s/arc))
 dx=X-cx;dy=cy-Y
 a=dx*cos(cam)-dy*sin(cam)+gx+R
 b=dx*sin(cam)+dy*cos(cam)+gy
 off=cv2.magnitude(a,b)-R
 run=cv2.phase(a,b)*R
 pre=(b<0)&(a>0);post=a<0
 off[pre]=a[pre]-R;run[pre]=b[pre]
 off[post]=b[post]-R;run[post]=arc-a[post]
 # Outside the kerbs the extra road shoulder is grass, never another roadway.

 mapx=cv2.resize(np.clip(1420+off,0,tex.shape[1]-1),(W,H),interpolation=cv2.INTER_LINEAR)
 mapy=cv2.resize(1327-run,(W,H),interpolation=cv2.INTER_LINEAR)
 base=cv2.remap(tex,mapx,mapy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
 return base

def lane_view(tex,v,split):
 xmap=np.arange(W,dtype='f')+698-split
 ymap=(np.arange(H,dtype='f')-v)%tex.shape[0]
 base=cv2.remap(tex,*np.meshgrid(xmap,ymap),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
 return base

@lru_cache(2)
def bodybase(h,file,front,back):
 import motion
 src=motion.image(Path(file),True)
 w=round(h*src.width/src.height)
 car=src.resize((w,h),Image.Resampling.LANCZOS)
 mask=Image.new('L',(w,h))
 d=ImageDraw.Draw(mask)
 axles=[round(h*front),round(h*back)]
 for a in axles:d.rounded_rectangle((5,a-h*.098,w-5,a+h*.098),18,218)
 mask=mask.filter(ImageFilter.GaussianBlur(11))
 tint=Image.new('RGBA',(w,h),deep)
 open_car=Image.composite(tint,car,mask)
 open_car.putalpha(car.getchannel('A'))
 return car,open_car,axles

def overhead(s,root,u,hide):
 import motion
 t=progress(s,u)
 x,y,yaw,fa,ra,travel,split=pose(s,t)
 bend=mode(s)=='bend'
 tex=road(str(root/s['background']),bend)
 base=track_view(tex,x,y,travel) if bend else lane_view(tex,travel,split)
 if mirror(s):
  base=cv2.flip(base,1)
  x=W-x;yaw=-yaw
 h=int(max(480,min(640 if bend else 570,s.get('height',600))))
 im=shade(Image.fromarray(base),231)
 # Keep moving paint behind the heading subdued without masking the road around the car.
 edge=Image.fromarray(np.interp(np.arange(610),[0,320,423,609],[46,116,111,0]).astype('uint8')[:,None]).resize((W,610))
 im.paste(deep,(0,0,W,610),edge)
 car,skeleton,axles=bodybase(h,str(root/s["car"]),*s["axles"][:2])
 w=car.width;half=w*s["axles"][2]/2
 reveal=smooth((s.get('_run_start',0)+u+1)/min(20,s['frames']*.22))
 pic=Image.blend(car,skeleton,reveal)
 board=Image.new('RGBA',(800,800));anchor=400
 board.paste(pic,(anchor-w//2,anchor-h//2))
 mech=Image.new('RGBA',board.size);d=ImageDraw.Draw(mech)
 angles=motion.steering_state(fa,ra,s["wheelbase"],s["track"],1)[1]
 pins=[]
 for n,(ay,c) in enumerate(zip(axles,(mint,amber))):
  yy=anchor-h//2+ay
  d.line((anchor-half,yy,anchor+half,yy),'#163341',13)
  d.line((anchor-half,yy,anchor+half,yy),c,3)
  d.rounded_rectangle((anchor-27,yy-14,anchor+27,yy+14),7,deep,c,2)
  d.line((anchor-16,yy,anchor+16,yy),c,4)
  for side in (-1,1):
   xx=anchor+round(side*half);th=angles[2*n+int(side>0)]
   size=round(.144*h);wide=round(size*.46)
   tire=Image.new('RGBA',(wide+8,size+8));td=ImageDraw.Draw(tire)
   td.rounded_rectangle((4,4,wide+3,size+3),9,'#0E1B22',c,3)
   for k in range(-2,10):
    pos=k*11+int(travel*.36)%11
    if 9<pos<size-2:td.line([(10,pos),(wide//2+4,pos+3),(wide-1,pos)],'#68818B',2)
   td.line((wide//2+4,9,wide//2+4,size-2),c,2)
   rot=tire.rotate(th,resample=Image.Resampling.BICUBIC,expand=True)
   mech.alpha_composite(rot,(xx-rot.width//2,yy-rot.height//2))
   if side==(-1 if n==0 else 1):pins.append(((xx-anchor),(yy-anchor),c))
   # A short straight reference lets the wheel angle read without arrow diagrams.
   if abs(th)>2:
    d.line((xx,yy-size*.58,xx,yy-size*.82),'#D0DEDD',2)
    sn=sin(radians(th));cs=cos(radians(th))
    d.line((xx-sn*size*.49,yy-cs*size*.49,xx-sn*size*.83,yy-cs*size*.83),c,4)
 mech.putalpha(mech.getchannel('A').point(lambda v:round(v*reveal)))
 board.alpha_composite(mech)
 board=board.rotate(yaw,resample=Image.Resampling.BICUBIC)
 box=board.getbbox();crop=board.crop(box)
 left=x-anchor+box[0];top=y-anchor+box[1]
 studio.shadow(im,crop,left,top)
 im.paste(crop,(left,top),crop)
 if reveal>.85 and not hide and s.get('wheel_labels',True):
  draw=ImageDraw.Draw(im)
  for n,(xx,yy,c) in enumerate(pins):
   a=radians(yaw);px=x+xx*cos(a)+yy*sin(a);py=y+yy*cos(a)-xx*sin(a)
   side=1 if n else -1
   tagx=round(px+side*142)
   tagx=min(958,max(122,tagx))
   tagy=round(py-12)
   draw.line((px+side*33,py,tagx-side*45,tagy),deep,5)
   draw.line((px+side*33,py,tagx-side*45,tagy),c,2)
   patch=Image.new('L',(154,98));pd=ImageDraw.Draw(patch)
   pd.ellipse((12,15,142,83),fill=200)
   im.paste(deep,(tagx-77,tagy-49,tagx+77,tagy+49),patch.filter(ImageFilter.GaussianBlur(13)))
   draw.text((tagx,tagy),'后轮' if n else '前轮',fill=c,font=layout.font(36),anchor='mm',stroke_width=4,stroke_fill=deep)
 return im
