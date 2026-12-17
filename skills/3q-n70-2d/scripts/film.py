"""N70 参考动画，绝对帧驱动，显示数据只对已审案例有效。"""
import bisect, layout
import layers as v
from PIL import Image,ImageDraw
from layout import Page,WHITE,GOLD,MINT,font
from math import pi, sin, cos, atan2, sqrt, hypot, radians
from functools import lru_cache
import numpy as np
from layout import wheel_angle,brand
from PIL import ImageOps
W,Y,G,B,K,L=WHITE,GOLD,MINT,'#BAD4D6','#061F2B','#416572'
steel='#839FA5'
cue_starts=[c['start'] for c in v.C]
M=v.mix
def e(x): return v.ease(x)
def ramp(start,dur=12):return e((F-start)/dur)
def clamp(x):return min(1,max(0,x))
def bind(im):
    global canvas,d
    canvas=im;d=ImageDraw.Draw(im);v.im,v.d=im,d
def txt(x,y,s,n=48,c=W,width=940,a='mm',num=False):
    if s=='':return
    font0=font(n,num)
    if font0.getlength(s)>width:n=max(20,int(n*width/font0.getlength(s)))
    face=font(n,num)
    x,y=round(x),round(y)
    box=d.textbbox((x,y),s,anchor=a,font=face)
    if box[0]<45 or box[2]>1035:raise ValueError((F,s,box))
    if getattr(d, "_hide_labels", False):return
    if layout.TRACE:layout.TRACE(s,box)
    d.text((x+1,y+3),s,font=face,anchor=a,fill='#061923')
    d.text((x,y),s,font=face,anchor=a,fill=c)
def line(points,c,w=3):d.line(points,c,w,joint='curve')
def dot(x,y,r,c,o=None,w=2):v.dot(x,y,r,c,o,w)
def box(x,y,w,h,c=K,r=12,o=None,b=2):v.rect(x,y,w,h,c,r,o,b)
def pol(x,y,r,a):return x+cos(a)*r,y+sin(a)*r
def tint(a,b,p):
    return tuple(round(M(u,v,clamp(p))) for u,v in zip(bytes.fromhex(a[1:]),bytes.fromhex(b[1:])))
@lru_cache(60)
def lightmask(r):
    y,x=np.mgrid[-1:1:101j,-1:1:101j]
    return Image.fromarray(np.uint8(255*np.maximum(0,1-x*x-y*y)**3)).resize((r*2,r*2))
def glow(x,y,r,c,p=.3):
    x,y=round(x),round(y)
    if p<=0:return
    mask=lightmask(r).point(lambda t:round(t*min(1,p)))
    canvas.paste(c,(x-r,y-r,x+r,y+r),mask)
def wire(points,c,p=1,speed=5):
    line(points,'#06202B',16);line(points,L,6)
    intervals=[hypot(b[0]-a[0],b[1]-a[1]) for a,b in zip(points,points[1:])]
    upto=sum(intervals)*clamp(p);start=0
    for a,b,length in zip(points,points[1:],intervals):
        if length==0:continue
        def at(s):return M(a[0],b[0],s/length),M(a[1],b[1],s/length)
        h=min(length,upto-start)
        if h<=0:break
        line([a,at(h)],c,5)
        t=(F*speed-start)%76
        while t<h:
            line([at(max(0,t-15)),at(t)],c,10)
            dot(*at(t),5,W)
            t+=76
        if h<length:dot(*at(h),7,W)
        start+=length

def fade_mask(h,vals):
    return Image.fromarray(np.uint8(np.interp(np.arange(h),*zip(*vals)))[:,None]).resize((1080,h))
top=fade_mask(540,[(0,104),(300,67),(539,0)])
bottom=fade_mask(525,[(0,0),(120,135),(244,199),(524,202)])
@lru_cache(6)
def backdrop(j):
    if j==4:im=v.bg(0).copy()
    elif j==5:im=v.lake.copy()
    else:im=v.setbg(j).crop((32,50,1112,1970))
    im.paste('#021822',(0,0,1080,540),top)
    im.paste('#021822',(0,1395,1080,1920),bottom)
    return im
stages=[5,2,1,1,0,0,0,2,2,1,4,2,2,4,3,3,3,3,1,2,2,3,1,1,0,1,0,2,5,4,5]
def environment(i):
    j=stages[i];bind(backdrop(j).copy())
    if j==5:
        # 湖面反光限于水面；车和车影最后覆盖。
        for n in range(30):
            x=145+76*sin(n*2.3)+10*sin(.06*F+n)
            y=1180+(n*19)%96
            w=(7+17*(.5+.5*sin(.12*F+n)))
            if n%3==0:x-=95
            line([(x-w,y),(x+w,y)],tint('#D68154','#FFDB92',.5+.5*sin(n+F*.07)),2)
        z=(F%110)/110
        glow(1042-442*z,709+129*z,103,Y,.36*sin(z*pi))
        glow(153,1012,207,'#FFD785',.09+.055*cos(F*.056))
    elif j==0:
        for x in [144,936]:
            for k in range(3):
                y=683+k*257
                p=.5+.5*sin((F-8*k)*.09)
                glow(x,y,108,G,.14*p)
                line([(x,y-37),(x,y+37)],tint('#31575C',G,p*.8),4)
    elif j==2:
        for x in [74,1006]:
            for k in range(3):
                glow(x,754+128*k,105,G,.07+.09*(.5+.5*cos(.084*F-k)))
    elif j==1:
        glow(705+135*cos(F*.032),489,230,Y,.13+.05*cos(F*.075))
    elif j==3:
        glow(928,638,260,Y,.12+.062*sin(.042*F))
        # 海面气光与道路分开，山体边界固定。
        glow(883,780,140,'#A0E0ED',.05+.044*cos(.064*F))
captions={}
def title(*args,**kwargs):
    captions[I]=(args,kwargs)
def draw_title(lead,main,clr=Y,hero=False,when=None,shift_px=None):
    shift=0 if I==0 else round(22*(1-ramp(v.S[I] if when is None else when,9)))
    if shift_px is not None:shift=shift_px
    if hero:
        txt(65,318+shift,lead,86,W,944,'lm')
        txt(62,469+shift,main,117,clr,953,'lm')
    elif I in (4,5,6,18,19,24,26):
        # 动力示意用短眉题与一行主结论，下方空间给活动机构。
        line([(68,280+shift),(108,280+shift)],clr,6)
        txt(133,278+shift,lead,48,W,874,'lm')
        txt(64,401+shift,main,92,clr,949,'lm')
    elif I in (16,20,21,22,23,25):
        txt(540,270+shift,lead,48,B,935)
        txt(540,389+shift,main,88,clr,949)
    else:
        txt(69,281+shift,lead,49,B,935,'lm')
        txt(64,405+shift,main,94,clr,949,'lm')
def note(s):txt(540,1435,s,38,B,917)
def ring(x,y,r,c,ang,extent=81):
    d.arc((x-r,y-r,x+r,y+r),ang,ang+extent,c,5)
scene_angle=None
def tire(x,y,r):
    if scene_angle is None:
        v.rim(x,y,r,wheel_angle(F));return
    dot(x,y,r,'#101D26',steel,5)
    dot(x,y,r*.77,K,steel,7)
    for j in range(10):
        theta=radians(36*j-scene_angle)
        line([pol(x,y,r*.16,theta),pol(x,y,r*.74,theta)],G if not j else steel,12)
    dot(x,y,r*.18,L,W,4)
def gauge(x,y,w,h,n,p,c,extra=0):
    box(x+w+2,y+.33*h,16,.34*h,c,5)
    box(x,y,w,h,K,18,c,4)
    step=(w-30)/n
    for k in range(n):
        xx=x+15+k*step;hh=h-30
        box(xx,y+15,step-6,hh,'#254652',5)
        a=clamp(p*n-k)
        if a>.01:
            cc=tint(c,'#FFE7B8',extra) if k>=13 else c
            box(xx,y+15,max(1,(step-6)*a),hh,cc,5)
            if a==1:line([(xx+4,y+21),(xx+step-11,y+21)],W,2)
def hero(i):
    if i==27:
        title('动力和舒适性','也要一起算')
        v.parked(round(878+99*v.p),1170)
        for n,s in enumerate(['双电机四驱','空气悬架','可变阻尼']):
            x=206+334*n;p=ramp(2808+n*9,13)
            if p:
                line([(x-45*p,1266),(x+45*p,1266)],G,5)
                txt(x,1333+22*(1-p),s,44,W,297)
    else:
        u=1-v.p if i==30 else v.p
        v.parked(round(902+112*e(u)),1405)
        a,b,c={0:('能加油，为什么','还要 76 度电？','52 kWh    /    76 kWh'),28:('买增程车','先别只看一箱油','续航相加之前，先算日常'),30:('选 Pro 还是 Max？','先看充电间隔','家充频率   ×   日常里程')}[i]
        title(a,b,Y,True)
        p=ramp(v.S[i]+9,12)
        if p:
            line([(68,600),(68+p*72,600)],G,6)
            if p>.45:txt(165,597+16*(1-p),c,45,W,835,'lm')

def battery(i):
    onset=i==1
    if onset:title('Pro  与  Max','电池差多少？' if F<191 else '差价 3 万元',Y,when=96 if F<191 else 191)
    elif i==11:title('每晚都能充电','早上都是满电',G)
    else:title('多出的 24 度电','每天用得上吗？')
    for k,(name,price,n,c) in enumerate([('Pro','20.99 万元',13,G),('Max','23.99 万元',19,Y)]):
        y=605+k*380;x=91
        start=[127,160][k]
        active=F>=start if onset else True
        p=ramp(start,20) if onset else .74+.26*ramp(1073,25)
        txt(x,y,name,62,c,185,'lm')
        if onset and active:txt(x+203,y+4,price,40,W,373,'lm')
        if active:txt(980,y,f'{n*4} 度' if onset else (f'{n*4} 度   ·   {round(p*100)}%' if p==1 else f'{n*4} 度'),57,W,500,'rm')
        if active:gauge(x,y+78,45*n,166,n,p,c,.8*ramp(1133,14) if i==12 else 0)
        else:gauge(x,y+78,45*n,166,n,0,L)
    if (onset and F>=191) or i==12:
        u=ramp(191 if onset else 1133,12)
        x=676+270*u
        line([(676,922),(676,893),(x,893),(x,922)],Y,4)
        if u>.6:txt(815,854,'+24 度',41,Y)
    if onset and F>=191:note('电池容量相差 24 kWh   ·   配置也不同')
    if not onset:note('每天往返 40 公里   ·   每晚补电')

# 机械符号全部由平面形状构成。连杆由曲柄端反解活塞销的位置。
def piston(x,cy,theta,scale):
    if scene_angle is not None:
        from motion_math import crank_slider
        (px,py),(_,sy)=crank_slider(x,cy,29*scale,99*scale,theta*180/pi-90)
        return px,py,sy
    r=29*scale;length=99*scale
    px=x+sin(theta)*r;py=cy+cos(theta)*r
    sy=py-sqrt(length**2-(px-x)**2)
    return px,py,sy
def engine(x,y,s=1):
    box(x-270*s,y-165*s,540*s,314*s,'#061D29',round(39*s),steel,4)
    line([(x-222*s,y+81*s),(x+222*s,y+81*s)],'#657F87',round(20*s))
    for k in range(4):
        h=x+(k-1.5)*119*s;cy=y+81*s
        a=F*.211+(pi if k in (1,2) else 0)
        px,py,sy=piston(h,cy,a,s)
        box(h-49*s,y-131*s,98*s,152*s,'#274755',round(11*s),L,2)
        if sin(a)<0:
            box(h-42*s,y-124*s,84*s,max(1,sy-y+97*s),tint('#6B4736',Y,.34+.43*abs(sin(a))),6)
        dot(h,cy,40*s,'#12303C',steel,3)
        line([(h,cy),(px,py)],Y,round(21*s))
        line([(px,py),(h,sy)],'#DBE4DE',round(14*s))
        line([(px,py),(h,sy)],'#6C888B',round(6*s))
        dot(px,py,11*s,W,K,2)
        box(h-40*s,sy-24*s,80*s,48*s,'#F5A665',6)
        for j in [-15,-7]:line([(h-39*s,sy+j*s),(h+39*s,sy+j*s)],K,round(3*s))
        dot(h,sy+7*s,7*s,K)
        dot(h,cy,7*s,B,K)
    for a in [-1,1]:
        for b in [-1,1]:dot(x+a*243*s,y+b*129*s-7*s,6*s,B)
def motor(x,y,r,c,phase=0,active=1):
    dot(x,y,r,K,steel,3)
    for j in range(12):
        a=j*pi/6
        col=tint('#526773',c,active*(.6+.4*cos(a*2-F*.27)))
        vs=[pol(x,y,r*rad,a+z) for rad,z in [(.72,-.17),(.91,-.19),(.91,.19),(.72,.17)]]
        d.polygon(vs,col)
    dot(x,y,.63*r,'#143646',c,3)
    for j in range(6):
        a=radians(F*8)+phase+j*pi/3
        line([pol(x,y,r*.23,a),pol(x,y,r*.52,a)],c if j%2==0 else steel,max(4,int(.112*r)))
    dot(x,y,r*.235,W,L,3);dot(x,y,r*.112,K)
def shaft(x0,x1,y):
    line([(x0,y),(x1,y)],K,32)
    line([(x0,y),(x1,y)],steel,15)
    line([(x0,y-4),(x1,y-4)],B,4)
    for a in (x0+129,x1-129):
        for j in range(-2,3):box(a+9*j-3,y-21,7,42,'#7D9399',3)
def power(i,action=None):
    fuel=i==5
    if i==4:title('先看动力路径','增程车靠什么跑？',G)
    elif fuel:title('燃油车','发动机参与驱动')
    else:title('增程车','电机驱动车轮',G)
    c=Y if fuel else G
    shaft(265,815,1212)
    if fuel:
        wire([(540,879),(540,1212)],Y,ramp(517,17) if action is None else action[0])
        engine(540,743,1.12)
        txt(540,521,'发动机',46,Y)
        box(398,983,284,92,K,26,steel,3);txt(540,1026,'传动系统',43)
        p=ramp(534,12) if action is None else action[1]
    else:
        a=1 if i==4 else ramp(602,14)
        b=1 if i==4 else ramp(616,18)
        if action is not None:a,b=action
        glow(280,686,202,Y,.25*a)
        glow(540,1066,180,G,.3*b)
        wire([(266,727),(266,918),(540,918),(540,1010)],Y,a)
        wire([(814,727),(814,918),(540,918),(540,1010)],G,1)
        wire([(540,1115),(540,1212)],G,b)
        engine(266,670,.66)
        gauge(660,578,292,177,8,.75,G)
        for x,s,col in [(266,'增程器发电',Y),(814,'动力电池',G)]:
            box(x-150,796,300,78,K,14)
            txt(x,833,s,43,col)
        motor(540,1063,109,G,active=b)
        p=b
        txt(540,1280,'驱动电机',42,G,236)
    for x in [265,815]:
        wire([(540,1212),(x,1212)],c,p)
        glow(x,1212,190,c,.22*p)
        tire(x,1212,144)
    dot(540,1212,13,K,c,4)
    note('发动机  →  传动系统  →  车轮' if fuel else '电能  →  驱动电机  →  车轮')
def reserve(i):
    title(*{7:('随车的“充电宝”','就是增程器'),8:('已经能发电','还要大电池？'),9:('关键在于','什么时候用油？')}[i])
    p=ramp(685,20)
    a=ramp(702,16) if i==7 else (1-ramp(891,20))
    wire([(294,749),(294,867),(442,867),(442,953)],Y,a)
    wire([(789,752),(789,867),(638,867),(638,953)],G,1)
    engine(294,666,.64)
    gauge(626,587,304,166,10,.6+.3*ramp(811,27)-.48*ramp(873,49),G)
    for x,s,c in [(294,'增程器',Y),(789,'动力电池',G)]:
        box(x-117,789,234,65,K,14);txt(x,820,s,39,c)
    box(231,931,618,151,K,23,steel,3)
    # 汇合后的能量通往驱动电机。
    motor(540,1006,68,G)
    for side in (-1,1):
        for j in range(5):
            x=540+side*(101+34*j)
            line([(x,976),(x,1036)],tint(L,G,.5+.5*sin(F*.19-j*.84)),9)
    for x in (296,784):
        wire([(540,1082),(540,1150),(x,1150),(x,1272)],G,p)
        tire(x,1272,95)
    txt(540,1270,"驱动电机",43,G,240)
    note('增程器按需发电   ·   电池储存电能')
def chassis(action=None):
    title('76 度电之外','还有双电机四驱')
    v.assembly()
    for k,y in enumerate([702,1190]):
        p=ramp(2441+10*k,20) if I==24 else 1
        if action is not None:p=action[k]
        glow(540,y,199,G,.32*p)
        wire([(540,944),(540,y)],G,p)
        for x in [217,863]:
            wire([(540,y),(x,y)],G,p)
            tire(x,y,154)
        motor(540,y,103,G,k*.65,p)
        txt(540,559 if k==0 else 1332,'前电机' if k==0 else '后电机',42,W,232)
    box(372,862,336,164,K,23,Y,4)
    v.bolt(428,942,38,Y);txt(585,939,'动力电池',44,Y,216)
    note('前后轴协同驱动')
def suspension():
    title('空气悬架','可变阻尼减振器',Y,when=2736)
    # 一个轮端位移同时控制下座、气囊高度、筒体位置和回油方向。
    t=(F-2736)/24
    z=round(1152-82*sin(2*pi*t/1.65)*sin(pi*clamp(t/3))**.65)
    up=z < 1152
    cap=616
    box(108,cap,864,58,'#7B959E',15)
    box(120,z,840,48,'#829EA3',11)
    for k in (173,493,616,883):
        dot(k,cap+27,11,K,steel,3);dot(k,z+23,10,K,steel,3)
    cx=330
    for y in (cap+57,z-24):box(170,y,320,25,'#BED0CF',7)
    lo=cap+83;h=z-24-lo
    for j in range(4):
        y=lo+j*h/4
        wide=148+(1152-z)*.13
        box(cx-wide,y,wide*2,h/4-3,'#104C59',round(h/9),G,4)
        for n in range(7):
            dot(cx+(n-3)*33+6*sin(t*3+n),y+h/8+9*cos(n+j+t*5),5,G)
    # 上安装点接活塞杆；下安装点接贮油筒。
    box(736,674,34,260,'#D3DFDC',7)
    top_y=z-365
    box(631,top_y,244,365,K,25,steel,6)
    box(650,top_y+24,206,z-top_y-43,'#874833',14)
    box(736,top_y-2,34,930-top_y,'#D3DFDC',4)
    box(653,907,200,39,'#E8E9D6',7)
    aperture=round(8+7*(.5+.5*cos(2*pi*t/1.65)))
    for x in [689,814]:
        box(x-aperture,907,aperture*2,39,K,3)
        for j in range(3):
            py=927+(((j*48+z*.94)%144)-72)
            if top_y+32<py<z-30:dot(x,py,6,Y)
    for x,s,col in [(330,'空气弹簧',G),(753,'阻尼调节',Y)]:
        txt(x,1347,s,47,col,350)
    note('气囊与减振器随轮端一起运动')

def route(i,params=None):
    if params is None:canvas.paste(v.city,(0,365),v.alpha)
    canvas.paste('#021822',(0,0,1080,540),top)
    title(*{10:('每天往返 40 公里','到家就充电'),13:('换个条件','一周只充一次'),29:('两次充电之间','你跑多少公里？')}[i])
    x1,y1=190,1290;x2,y2=905,575
    path=[(x1,y1),(x2,y2)]
    line(path,K,39)
    u=v.p
    wire(path,G,u,7)
    x=M(x1,x2,u);y=M(y1,y2,u)
    glow(x,y,88,G,.4);dot(x,y,26,K,G,5);dot(x,y,11,W)
    stops=params.get('stops',['家','公司']) if params else (['家','公司'] if i!=29 else ['充电','再充'])
    for x,y,s in [(x1,y1,stops[0]),(x2,y2,stops[1])]:
        dot(x,y,74,K,G,4);txt(x,y,s,43)
    box(75,576,382,196,K,28)
    txt(266,644,params['value'] if params else {10:'40 km',13:'7 天',29:'? km'}[i],79,Y)
    txt(266,725,params['caption'] if params else {10:'每日往返',13:'一次补能',29:'实际里程'}[i],35)
    for k in range(7):
        x=309+99*k
        if params:
            end=params['days'][k]=='1'
            p=e((params['elapsed']-params['calendar']-(k*4 if end else (6-k)*5))/(6 if end else 8))
            if params.get('reverse'):p=1 if end else 1-p
            elif not end:p=0
        elif i==10:p=ramp(991+k*4,6)
        elif i==13:p=1 if k==0 else 1-ramp(1213+(6-k)*5,8)
        else:p=1 if k==0 else 0
        c=tint('#729092',G,p)
        box(x,1206,84,116,K,16,c,3)
        txt(x+42,1239,'一二三四五六日'[k],30,c)
        if p>.08:v.bolt(x+42,1290,20*p,c)
        else:dot(x+42,1290,4,c)
    if i==29:note('把上一次充电后的里程记下来')
def distance(i):
    if i==14:title('同为增程','纯电能跑多远？')
    else:title('多出 154 公里','能替代多少油？')
    for j,(name,value,c) in enumerate([('Pro',351,G),('Max',505,Y)]):
        y=613+350*j
        p=ramp([1334,1397][j],21)
        txt(85,y,name,59,c,295,'lm')
        if p>0:txt(990,y,f'{value} km',74,W,532,'rm')
        box(84,y+80,910,114,K,18)
        for k in range(50):
            x=99+17.68*k;u=clamp(value/505*50*p-k)
            box(x,y+96,13,81,L,4)
            if u>0:box(x,y+96,13*u,81,c,4)
        if 0<p<1:dot(99+884*value*p/505,y+137,12,W)
    if i==15:
        p=ramp(1432)
        x=714+267*p
        line([(714,1183),(714,1213),(x,1213),(x,1183)],Y,5)
        if p>.5:txt(848,1274,'154 km',53,Y,305)
    note('CLTC 纯电续航   /   非实测里程')
def cost(i):
    oil=i==18;x=269 if oil else 811;side=1 if oil else -1;c=Y if oil else G
    title('同样跑 100 公里','用油花多少钱？' if oil else '换成用电呢？',c)
    s1,s2,s3=(1779,1797,1833) if oil else (1929,1956,1974)
    p=ramp(s1-5,12)
    box(x-145,611,290,531,K,36,c,5)
    box(x-113,673,226,134,c,13)
    val=('5.7 L' if oil else '20 kWh') if F>=s1 else '—'
    d.text((x,740),val,font=font(51,True),anchor='mm',fill=K)
    if oil:v.drop(x,969,83,c)
    else:v.bolt(x,969,83,c)
    box(x-168,1132,336,39,c,10)
    path=[(x+145*side,765),(x+206*side,826),(x+206*side,1093),(x+289*side,1093),(x+289*side,910)]
    wire(path,c,p)
    a=x+side*494
    txt(a,684,'每升油' if oil else '每度电',47)
    txt(a,817,('8 元' if oil else '1 元') if F>=s2 else '？',109,c)
    txt(a,992,'亏电油耗' if oil else '假设电耗',44)
    if F>=s1:txt(a,1074,'5.7 L / 100 km' if oil else '20 kWh / 100 km',36,c,344)
    if F>=s2:
        s='5.7 × 8' if oil else '20 × 1'
        if F>=s3:s+=(' = 45.6 元' if oil else ' = 20 元')
        txt(540,1306,s,78,c)
    note('Pro 版 WLTC 亏电油耗   ·   假设油价' if oil else '电价为假设值   ·   未单列充电损耗')
def week():
    title('每周省 25.6 元','一年省多少？')
    if F>=2119:
        return
    txt(540,616,'45.6 元  −  20 元',69)
    txt(540,767,'25.6 元 / 周',94,G)
    for a in range(50):
        x=90+a%10*91;y=918+a//10*57
        p=ramp(2041+a*.57,5)
        box(x,y,78,41,tint('#25434D',Y,p),7)
    if F<2072:txt(540,1310,'每格代表一周' if F<2046 else '25.6 × 50 周',66,Y)
    note('每周替代 100 公里   ·   一年按 50 周算')
def payoff():
    title('只靠能源差价','多久省回 3 万？')
    if F<2134:return
    if F>=2158:txt(338,632,'30,000 元  ÷',67,W,464)
    p=ramp(2158,41)
    for k in range(24):
        x=143+159*(k%6);y=792+(k//6)*123
        fill=clamp((30000/1280)*p-k)
        dot(x,y,53*ramp(2134+k*.56,9),'#22414A')
        if fill>0:
            d.pieslice((x-53,y-53,x+53,y+53),-90,-90+360*fill,G)
        if 0<fill<1:dot(x,y,36,K)
        if ramp(2134+k*.56,9)>.5:d.text((x,y),str(k+1),font=font(39,True),anchor='mm',fill=K if fill==1 else W)
    txt(540,1316,'每格代表一年' if F<2199 else '约 23.4 年',83,Y)
    note('按假设的能源差价估算，未折算其他配置价值')
def carry(amount=1280,p=None):
    if p is None:p=ramp(2119,15)
    x=M(540,756,p);y=M(1310,632,p)
    if p<1:glow(x,y,154,Y,.22*sin(pi*p))
    txt(x,y,format(amount,',.12g')+(' 元' if p<.5 else ' 元/年'),round(M(88,65,p)),Y,487)
def economy(i):
    title(*{22:('还有个细节','容易被忽略'),23:('电池更大','亏电油耗却更高'),25:('很少充电','油钱可能更多')}[i])
    for j,(x,c,name,n) in enumerate([(285,G,'Pro',5.7),(795,Y,'Max',6.1)]):
        p=ramp(2339+22*j,14)
        v.dial(x,856,214,n/8*p,c,name,str(n) if p>.3 else '?','升 / 百公里')
    if i==22 or F<2368:txt(540,1249,'同样是亏电行驶',59,B)
    else:txt(540,1249,'每百公里差 0.4 升',75,Y)
    note('同一测试标准对比   ·   实际油耗因路况而异')
def question(i):
    if i in (2,3):
        title('少烧油','就能省回 3 万？' if i==2 else '还得算电费')
        v.dial(291,862,214,.35+.55*ramp(239,39),G,'电池容量','76','度电')
        v.dial(792,862,214,.88-.51*ramp(270,43),Y,'燃油开支','?','元')
        txt(540,1203,'30,000 元',108,Y)
        txt(540,1350,'每年能省多少？' if i==2 else '少花的油钱  −  多花的电费',48)
    else:
        title('一周下来' if i==16 else '假设每周','能省多少钱？' if i==16 else '少用油跑 100 km' if F>=1674 else '多用电，少用油')
        for k,(x,c,s) in enumerate([(287,Y,'用油'),(793,G,'用电')]):
            dot(x,744,172,K,c,4);ring(x,744,192,c,F*2,101)
            if k:v.bolt(x,744,104,c)
            else:v.drop(x,742,97,c)
            txt(x,1003,s,53,c)
            if F>=1674:txt(x,1116,'100 km',65,c)
        txt(540,744,'VS',49,W)
        txt(540,1298,'油费  −  电费' if i==16 else '每周替代里程   ×   每公里差价',55)
        note('按相同出行距离比较')

def scene(i):
    v.i=i
    v.p=e((F-v.S[i])/(v.S[i+1]-v.S[i]))
    global I
    I=i
    environment(i)
    if i in (0,27,28,30):hero(i)
    elif i in (1,11,12):battery(i)
    elif i in (2,3,16,17):question(i)
    elif i in (4,5,6):power(i)
    elif i<10:reserve(i)
    elif i in (10,13,29):route(i)
    elif i in (14,15):distance(i)
    elif i in (18,19):cost(i)
    elif i==20:week()
    elif i==21:payoff()
    elif i in (22,23,25):economy(i)
    elif i==24 or (i==26 and F<2736):chassis()
    else:suspension()
    return canvas
def transition(i,idx,t,w,kind):
    # 在内容层交接。顶栏与字幕仅在最后一次合成。
    p=ramp(t-w,2*w)
    a=scene(idx-1);b=scene(idx)
    return join_layers(a,b,p,kind)

def join_layers(a,b,p,kind,center=(540,1110)):
    mask=Image.new('L',a.size)
    m=ImageDraw.Draw(mask)
    edge=[]
    if kind=='canopy':
        y=round(-20+2290*p);edge=[(0,y),(1080,y-316)]
        m.polygon([(0,-360),(1080,-360),*edge[::-1]],255)
    elif kind=='hub':
        cx,cy=center
        r=round(p*(max(cx,1080-cx)**2+max(cy,1920-cy)**2)**.5)
        m.ellipse((cx-r,cy-r,cx+r,cy+r),255)
    elif kind=='route':
        x=round(-2050+3170*p)
        edge=[(x+1920,0),(x,1920)]
        m.polygon([(-2600,0),*edge,(-2600,1920)],255)
    elif kind=='scale':
        y=round(1940-1985*p);edge=[(0,y),(1080,y)]
        m.rectangle((0,y,1080,1950),255)
    elif kind=='lift':
        hh=round(1110*p)
        m.rectangle((0,915-hh,1080,915+hh),255)
    elif kind=='account':
        # 上段的金额独立运动，周格退场后再显示年格。
        mask.paste(round(255*p),(0,0,1080,1920))
    bind(Image.composite(b,a,mask))
    clean=canvas.copy()
    if kind=='hub' and r>0:
        ring(cx,cy,r,G,200,140)
    if edge:
        c=Y if kind=='canopy' else G
        line(edge,K,14);line(edge,c,5)
    if kind=='lift':
        for y in (915-hh,915+hh):line([(0,y),(1080,y)],steel,5)
    canvas.paste(clean.crop((0,0,1080,490)),(0,0))
    canvas.paste(clean.crop((0,1490,1080,1920)),(0,1490))
    return canvas

cuts={96:(1,6,'canopy'),578:(6,6,'hub'),950:(10,6,'route'),1564:(16,6,'scale'),2125:(21,4,'account'),2808:(27,7,'lift')}
def frame(f, subtitles=True):
    global F,I,scene_angle
    scene_angle=None
    captions.clear()
    F=v.f=f
    i=max(0,bisect.bisect_right(v.S,F)-1)
    for t,(idx,w,kind) in cuts.items():
        if t-w<=F<t+w:
            transition(i,idx,t,w,kind);break
    else:scene(i)
    I=i
    args,kwargs=captions[i]
    draw_title(*args,**kwargs)
    if 2072<=F<2234:carry()
    section=('增程大五座' if i in (0,28,30) else '上市指导价' if i==1 else '用车成本' if i in (2,3) else '动力路径' if i<10 else '充电习惯' if i<=15 or i==29 else '能源差价    /    假设算例' if i<=21 else 'WLTC 亏电油耗' if i in (22,23,25) else '配置价值' if i==27 else 'Max 版')
    disc=('简化原理示意' if i in range(4,10) or (i==26 and F>=2736) else '动力路径示意' if i in (24,26) else '日常出行示意' if i in (10,13,29) else '')
    cue=v.C[max(0,bisect.bisect_right(cue_starts,F)-1)]
    s=cue['text'] if cue['start']<=F<cue['end'] else ''
    return Page('小米澎程 N70   /   '+section,canvas).finish(s if subtitles else "",disc,first_ai=i==0)


