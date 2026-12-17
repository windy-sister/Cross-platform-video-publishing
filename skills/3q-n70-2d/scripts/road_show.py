"""Parametric side-view demonstrations. The camera and both axles share a ground distance."""
from functools import lru_cache
from math import sin,cos,pi,exp,isfinite
from PIL import Image,ImageDraw,ImageFilter,ImageChops
import layout,tracking
from director import check,smooth,ramp
from motion_math import wheel_angle_deg

WHITE='#FFF8E9'
MINT='#70EFDB'
GOLD='#FFBA68'
BLUE='#08202F'

def prepare(s,index):
    if 'road_test' not in s:return
    r=s['road_test']
    here=f'第 {index+1} 镜 road_test '
    check(isinstance(r,dict) and s['kind']=='drive' and s.get('view')=='side',here+'需用 drive 和 view=side')
    check(not s.get('layers') and not s.get('continue_drive') and not s.get('part_notes'),here+'用本镜自身读数与部件模式，切换镜头不继承旧偏移')
    mode=r.get('camera','follow')
    check(mode in ('follow','pass','wheel','catch','motor','cabin','flag'),here+'机位未知')
    check(s.get('car_view') in ('side','side_left'),here+'使用 side 或独立生成的 side_left')
    for key in ['kmh','length_m','wind_kmh']:
        v=r.get(key)
        check(type(v) in (int,float) and isfinite(v),here+key+' 需为有限数')
    check(0<r['length_m']<=35 and 0<r['kmh']<=400 and abs(r['wind_kmh'])<r['kmh'],here+'适用恒速、纵向风速小于车速')
    sign=-1 if s['car_view']=='side_left' else 1
    w=s.setdefault('width',{'wheel':1860,'pass':415,'catch':740,'motor':945,'cabin':970,'flag':535}.get(mode,860))
    check(type(w)==int and 250<=w<=(2400 if mode=='wheel' else 995),here+'核对投影车长，特写请用 wheel')
    speed=sign*r['kmh']/3.6*w/r['length_m']
    s['speed']=speed
    s['track']=0 if mode in ('pass','flag') else 1
    s['moving_road']=True
    s['bounce']=0
    s['road']=False
    s.setdefault('ground',1310)
    s.setdefault('rail_factor',.21)
    s.setdefault('far_factor',.018)
    s.setdefault('x',540)
    if mode in ('pass','flag'):
        check(mode=='flag' or .55<=s['frames']/24<=(1080+w)/abs(speed)+1.5,here+'路边机位只保留驶过的短瞬间，拆短或改用 flag')
        s['x']=round(540-(s['frames']-1)*speed/48)
    elif mode=='wheel':
        s['x']=round(540+w*(.5-s['wheels'][-1 if sign==1 else 0][0]))
    check(isinstance(r.get('flag',True),bool),here+'flag 应为布尔值')
    check(r.get('meter','') in ('','air','drag','work'),here+'meter 应选 air、drag 或 work')
    check(r.get('meter')!='work' or type(r.get('baseline')) in (int,float) and 0<=r['baseline']<r['kmh'],here+'work 需给稳态风速 baseline')
    end=-1
    for read in r.get('reveal',[]):
        check(isinstance(read,list) and len(read)==3 and type(read[0])==int and end<read[0]<s['frames'] and all(isinstance(x,str) and len(x)<=20 for x in read[1:]),here+'reveal 按镜内帧递增填写 [帧,量名,短读数]')
        end=read[0]
    for name in ('purpose','fixed','action','next_subject'):
        check(isinstance(s.get(name),str) and s[name].strip(),here+'缺少'+name)

def travel(s,u):
    u=max(0,min(u,s['frames']-1))
    r=s['road_test'];v=s['speed'];mode=r.get('camera','follow')
    delta=(1-s['track'])*ramp(s,u)
    if mode=='catch':
        delta=-(1 if v>0 else -1)*460*(1-smooth(u/min(38,s['frames']-1 or 1)))
    return s['x']+delta,ramp(s,u)-delta

@lru_cache(12)
def chassis(path,w,wheels,v):
    raw=Image.open(path).convert('RGBA')
    car=raw.resize((w,round(w*raw.height/raw.width)),Image.Resampling.LANCZOS)
    parts=[]
    for wx,wy,wr in wheels:
        x,y,r=round(wx*w),round(wy*car.height),round(wr*w)
        check(4<=r<=1+min(x,w-x,y,car.height-y),'轮心半径超出车层，请重测半径')
        r=min(r,x,w-x,y,car.height-y)
        box=x-r,y-r,x+r,y+r
        tile=car.crop(box)
        blur=tile
        for i in range(1,19):
            blur=Image.blend(blur,tile.rotate(wheel_angle_deg(v*i/(18*72),r),Image.Resampling.BILINEAR),1/(i+1))
        mask=Image.new('L',tile.size)
        ImageDraw.Draw(mask).ellipse((1,1,2*r-2,2*r-2),255)
        parts.append((x-r,y-r,r,blur,mask))
    shadow=Image.new('L',(w+44,76))
    ImageDraw.Draw(shadow).ellipse((16,21,w+28,57),196)
    return car,parts,shadow.filter(ImageFilter.GaussianBlur(9))

@lru_cache(6)
def road(path,rail,near,fast,image):
    raw=tracking.strip(path,image)
    bands=[]
    for (a,b),sigma in zip([(0,rail),(rail,near),(near,1920)],(0,1.3,3.3)):
        band=raw.crop((0,a,2160,b))
        if fast and sigma:band=band.filter(ImageFilter.GaussianBlur(sigma))
        bands.append(band)
    return bands

def scenery(s,root,cam,image):
    top,bot,far,mid=tracking.planes(s)
    out=Image.new('RGB',(1080,1920))
    for band,y,factor in zip(road(root/s['background'],top,bot,bool(s['track']),image),(0,top,bot),(far,mid,1)):
        dx=round(cam*factor)%2160
        out.paste(band,(-dx,y))
        if dx>1080:out.paste(band,(2160-dx,y))
    return out

def pennant(d,x,y,f,wind):
    d.line((x,y-14,x,y+440),'#38495B',9)
    d.line((x-2,y-14,x-2,y+434),'#E8EADE',3)
    d.ellipse((x-8,y-22,x+8,y-6),fill=GOLD)
    for i in range(0,170,2):
        p=i/170
        dx=i*(1 if wind>0 else -1) if wind else 12*sin(p*pi)
        dy=(18*sin(i*.049-f*.28)*p+9*p) if wind else i
        h=round(79-20*p)
        rgb=(239,round(98+31*cos(i*.049-f*.28)),36)
        pts=(x+dx,y+dy,x+dx+(0 if wind else 69),y+dy+(h if wind else 2))
        d.line(pts,fill=rgb,width=4)
        if wind:d.line((x+dx,y+dy+10,x+dx,y+dy+15),WHITE,3)

def airflow(im,x,roof,w,v,t,air):
    layer=Image.new('RGBA',im.size)
    d=ImageDraw.Draw(layer)
    sign=1 if v>0 else -1
    for j in range(5):
        pts=[]
        for xx in range(-24,1112,4):
            z=(xx-x)*sign/w
            yy=roof-30-j*32+w*(.22/(1+exp(-(z-.364)*14))+.115/(1+exp((z+.46)*17)))*(1-.124*j)
            pts.append((xx,round(yy)))
        d.line(pts,fill=(8,35,44,110),width=6)
        d.line(pts,fill=(204,251,255,185),width=2)
        for k in range(4):
            a=int((j*21+k*72-sign*t*air/40)%len(pts))
            if a+12<len(pts):
                d.line(pts[a:a+13],WHITE,5)
                cx,cy=pts[a if sign==1 else a+12]
                d.ellipse((cx-4,cy-4,cx+4,cy+4),fill=MINT)
    im.paste(layer,(0,0),layer)

def mechanism(d,s,x,y,w,h,u,mode):
    if mode=='motor':
        hub=s['wheels'][0 if s['speed']>0 else -1]
        a=round(x+w*hub[0]);b=round(y+h*hub[1]);cx=x+w//2
        d.rounded_rectangle((cx-106,b-57,cx+106,b+26),12,BLUE,MINT,4)
        for i in range(8):
            d.rectangle((cx-94+i*24,b-45,cx-75+i*24,b+14),MINT if i<7 else '#244459')
        edge=cx+(-106 if a<cx else 106)
        d.line((edge,b-16,a,b-16,a,b),GOLD,6)
        for i in range(4):
            q=round(edge+(a-edge)*((u*.05+i/4)%1))
            d.ellipse((q-6,b-22,q+6,b-10),fill=WHITE)
        d.ellipse((a-42,b-42,a+42,b+42),BLUE,GOLD,5)
        for i in range(5):
            angle=u*.31+i*2*pi/5
            d.line((a,b,a+30*cos(angle),b+30*sin(angle)),GOLD,7)
        if u>=6:layout.label(d,cx,1450,'电池供电   ·   电机驱动车轮',47,910,WHITE,'mm')
    elif mode=='cabin':
        a=x+round(.52*w);b=y+round(.35*h)
        d.ellipse((a-52,b-52,a+52,b+52),BLUE,MINT,3)
        for i in range(5):
            angle=i*72+u*11
            d.pieslice((a-39,b-39,a+39,b+39),angle,angle+38,fill=MINT)
        layout.label(d,540,1450,'空调也需要供电',47,910,WHITE,'mm')

@lru_cache(1)
def veil():
    m=Image.new('L',(1,1920))
    m.putdata([round(max(235*(1-smooth((y-390)/530)),240*smooth((y-1300)/230))) for y in range(1920)])
    return m.resize((1080,1920))

def draw(s,root,f,u,image,hide):
    r=s['road_test'];mode=r.get('camera','follow');v=s['speed'];w=s['width'];g=s['ground']
    u=max(0,min(u,s['frames']-1));x,cam=travel(s,u)
    im=scenery(s,root,cam,image)
    d=ImageDraw.Draw(im)
    wind=r['wind_kmh'];sign=1 if v>0 else -1
    air=r['kmh']-wind*sign
    if mode in ('pass','flag') and r.get('flag',True):
        pennant(d,182 if wind>=0 else 890,g-603,f,wind)
    if s['track']:
        for i in range(-1,4):
            z=round(i*795-(cam*1.11)%795)
            d.rounded_rectangle((z,g+57,z+268,g+67),4,'#EFF0E7')
    car,parts,shadow=chassis(root/s['car'],w,tuple(tuple(z) for z in s['wheels']),v)
    top=g-car.height;left=round(x)-w//2
    im.paste('#010B13',(left-22,g-40),shadow)
    im.paste(car,(left,top),car)
    for a,b,rad,tile,mask in parts:
        tire=tile.rotate(wheel_angle_deg(ramp(s,u),rad),Image.Resampling.BILINEAR)
        im.paste(tire,(left+a,top+b),ImageChops.multiply(mask,tire.getchannel('A')))
    if r.get('flow',False):airflow(im,x,top,w,v,u,air)
    im.paste(BLUE,(0,0,1080,1920),veil())
    if hide:return im
    d=ImageDraw.Draw(im)
    if mode in ('motor','cabin'):mechanism(d,s,left,top,w,car.height,u,mode)
    tint=GOLD if wind*sign<0 else MINT
    if s.get('lead'):layout.label(d,70,241,s['lead'],53,930,WHITE)
    layout.label(d,66,358,s['title'],94,946,GOLD if r.get('accent','warm')=='warm' else MINT)
    for tick,name,val in reversed(r.get('reveal',[])):
        if u>=tick:
            layout.label(d,70,512,name,49,940,WHITE)
            layout.label(d,66,615,val,83,947,tint)
            break
    meter=r.get('meter')
    if meter:
        scale=air/r['kmh']
        if meter=='work':
            pct=100*(r['baseline']/r['kmh'])**2
            ratio=1+pct/100
        else:ratio=scale if meter=='air' else scale**2
        # Reference distance is constant. Show a moving endpoint on one continuous scale.
        mark=round(900/max(1.65,ratio+.06))
        show=next((row[0] for row in r.get('reveal',[])),0)
        if u>=show:
            progress=smooth((u-show)/13)
            end=round(80+mark*(1+(ratio-1)*progress))
            base=80+mark
            d.line((80,1447,1000,1447),'#577684',6)
            d.line((80,1447,end,1447),tint,10)
            d.line((base,1425,base,1469),WHITE,4)
            d.ellipse((end-11,1436,end+11,1458),fill=tint)
            layout.label(d,80,1397,{'drag':'风阻','air':'相对风速','work':'往返风阻做功'}[meter],38,340,WHITE)
            layout.label(d,999,1397,'白线为无风基准',34,420,WHITE,'rm')
    return im
