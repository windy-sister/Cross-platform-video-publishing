"""可复用二维机构和场景。时间为所在镜的局部帧，连续运动取整片帧。"""
import importlib.util
from math import pi, sin, cos, tan, atan, radians, degrees, isfinite
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps, ImageFilter
from layout import Page, label, progress, wheel_angle, INK, WHITE, MINT, GOLD, SOFT, LINE
import film, direction, director, studio
from motion_math import driven_gear_deg

KINDS={'route','weekly','energy','engine','electric','awd','suspension','hero','compare','interval','bill','years','gears','steering','charging','curve','flow','custom'}
CUTS={'cut','canopy','hub','route','scale','account','lift'}
KINDS.update(director.KINDS|studio.KINDS)
CUTS.update(director.CUTS)
MECH={'chambers','damper','differential','engine','electric','awd','suspension','gears','steering','charging','curve','flow','custom'}
STAGES={'bench':0,'station':1,'lab':2,'coast':3,'plain':4,'lake':5}
def check(ok,why):
    if not ok:raise ValueError(why)
def unit(t):return max(0.,min(t,1.))
def ease(t):return progress(unit(t))
def timing(shot,u):
    """默认让最终结论停留 20 帧。可通过三个语义触发点重映射。"""
    beats=shot.get('beats')
    n=shot['frames']
    if beats:
        a,b,c=beats
        if u<a:return 0.
        if u<b:return (u-a+1)/(b-a)*.3333333333333333
        if u<c:return (1+(u-b+1)/(c-b))/3
        return 2/3+min(1,(u-c)/max(1,n-c-1))/3
    return unit(u/max(1,n-1))
def number(value):return type(value) in (int,float) and isfinite(value)
def steering_state(front,rear,wb,track,p):
    """低速共瞬心几何。角度为等效车轴转角，左转为正。画面车头向上。"""
    f,r=map(radians,(front*p,rear*p))
    diff=tan(f)-tan(r)
    if abs(diff)<1e-9:return None,[degrees(f)]*2+[degrees(r)]*2
    radius=wb/diff
    ic_y=-radius*tan(r)
    angles=[degrees(atan((y-ic_y)/(radius-x))) for y in [wb,0] for x in [track/2,-track/2]]
    return (radius,ic_y),angles

def gear_state(teeth,f,speed):
    a=radians(speed*f/24)
    return a,pi+pi/teeth[1]+radians(driven_gear_deg(speed*f/24,*teeth))

class ShotError(ValueError):
    def __init__(self,index,message):
        self.index=index
        super().__init__(message)

def validate(plan):
    old=None
    for i,s in enumerate(plan['shots']):
        k=s['kind']; n=s['frames']; tr=s.get('transition','cut')
        check(k in KINDS and isinstance(s.get('title'),str) and s['title'].strip(),f'第 {i+1} 镜类型或标题不完整')
        check(tr in CUTS and (i or tr=='cut'),'首镜不用转场或转场名称无效')
        if tr!='cut':
            w=s.get('transition_frames',10)
            check(type(w)==int and 6<=w<=min(16,n-1),'转场应为 6–16 帧且短于本镜')
        if k=='years':
            check(number(s.get('price')) and s['price']>0 and number(s.get('annual')),'price 必须是正数，annual 必须是数字')
        if k=='compare':
            rows=s.get('rows');cells=s.get('cells',20)
            check(isinstance(s.get('unit'),str) and s['unit'].strip(),'比较需要共同单位')
            check(isinstance(rows,list) and len(rows)==2 and all(isinstance(row,list) and len(row)==2 and isinstance(row[0],str) and row[0].strip() and number(row[1]) and row[1]>=0 for row in rows) and any(row[1]>0 for row in rows),'比较需要两组名称及非负数值，且至少一个为正')
            check(type(cells)==int and 1<=cells<=48,'格数必须为 1–48 整数')
        def here(ok,why):
            if not ok:raise ShotError(i+1,why)
        direction.check_shot(s,old,here,number)
        if tr=='account' and old['kind']!='weekly':
            check(old['kind']=='bill' and k=='years','account 只接年节省账单与回收年限')
            check(number(old.get('annual_value')) and old.get('annual_value')==s['annual'] and s['annual']>0,'跨镜必须是同一年度节省且大于零')
            check(old['total'][1].replace(',','').replace(' ','').replace('元/年','').replace('元','') in
                  (str(s['annual']),str(float(s['annual'])),str(s['annual']).removesuffix('.0')),'账单末尾金额须与年节省相同')
        if 'beats' in s:
            m=s['beats']
            check(len(m)==3 and all(type(x)==int for x in m) and 0<=m[0]<m[1]<m[2]<n,'三拍必须为镜内递增帧号')
            check(k in ('wind','drag','compare','bill','charging','years','interval','steering','weekly','energy','curve','flow'),'该组件不接受 beats')
        if 'stage' in s:check(False,'新题请使用独立背景')
        if k in ('steering','overhead'):
            a,b,l,t=(s[x] for x in ['front_deg','rear_deg','wheelbase','track'])
            check(all(map(number,[a,b,l,t])) and 0<=abs(a)<=36 and abs(b)<=15 and (abs(b)<abs(a) or (a==0 and b==0)) and t>0 and 1.3<=l/t<=2.5,'转向参数超出示意范围')
        if k=='gears':
            teeth=s['teeth'];speed=s.get('speed_deg',36)
            check(len(teeth)==2 and all(type(x)==int and 12<=x<=36 for x in teeth) and max(teeth)<=min(teeth)*2,'齿数须为 12–36，齿比至多 2')
            check(number(speed) and 0<abs(speed)*teeth[0]<4320,'速度会导致相邻帧齿距混叠')
        if k=='charging':
            check(all(number(s[x]) and s[x]>0 for x in ('power_kw','low_v','high_v')) and s['low_v']<s['high_v'],'需要正功率及两档递增电压')
        if k=='curve':
            series=s.get('series')
            check(isinstance(series,list) and 1<=len(series)<=2,'curve 需要 1–2 条曲线')
            for item in series:
                pts=item.get('points') if isinstance(item,dict) else None
                check(isinstance(item.get('name'),str) and item['name'].strip() and isinstance(pts,list) and len(pts)>=2 and all(isinstance(pt,list) and len(pt)==2 and number(pt[0]) and number(pt[1]) for pt in pts),'每条曲线需名称与至少 2 个数值坐标点')
        if k=='flow':
            nodes=s.get('nodes')
            check(isinstance(nodes,list) and 2<=len(nodes)<=4 and all(isinstance(nd,dict) and isinstance(nd.get('label'),str) and nd['label'].strip() for nd in nodes),'flow 需要 2–4 个带标题的节点')
        if k=='custom':
            mod=s.get('module')
            check(isinstance(mod,str) and mod.strip().endswith('.py') and '..' not in Path(mod).parts,'custom 镜头需要任务目录内的 .py 模块路径')
        if s.get('overlay_module'):
            omod=s.get('overlay_module')
            check(isinstance(omod,str) and omod.strip().endswith('.py') and '..' not in Path(omod).parts,'overlay_module 需要任务目录内的 .py 模块路径')
        if k=='hero':check('car' in s and 'background' in s,'亮车镜头需要透明车图与同场背景')
        old=s

@lru_cache(8)
def image(path,alpha):
    with Image.open(path) as im:
        if alpha:
            check('A' in im.getbands() and im.getchannel('A').getextrema()[0]<255,'主体或前景需真透明通道')
            return im.convert('RGBA')
        return ImageOps.fit(im.convert('RGB'),(1080,1920),method=Image.Resampling.LANCZOS)
def bg_for(s,root,f,u):
    bg=studio.backdrop(s,root,f,image,u)
    if s.get('lights'):
        film.bind(bg)
        for j,(x,y,r) in enumerate(s['lights']):
            check(0<=x<1080 and 500<=y<=1460 and 4<=r<=220,'局部光源超界')
            film.glow(x,y,r,MINT,.11+.08*sin(f*.083-j))
    return bg

def gears(d,s,f):
    teeth=s['teeth'];m=710/sum(teeth);a,b=gear_state(teeth,f,s.get('speed_deg',36))
    for n,x,phase,col in [(teeth[0],185+teeth[0]*m/2,a,MINT),(teeth[1],895-teeth[1]*m/2,b,GOLD)]:
        r=n*m/2;y=923
        def pt(rad,theta):return (x+rad*cos(theta),y+rad*sin(theta))
        pts=[]
        for i in range(n):
            for z,h in [(-.36,-1.18),(-.155,.92),(.155,.92),(.36,-1.18)]:
                pts.append(pt(r+h*m,phase+2*pi*(i+z)/n))
        d.polygon(pts,'#123847',col,width=4)
        ri=r*.66
        d.ellipse((x-ri,y-ri,x+ri,y+ri),INK,LINE,width=4)
        for i in range(6):
            t=phase+pi*i/3
            d.line((pt(0,t),pt(ri,t)),col if not i else LINE,int(r*.14))
        d.ellipse((x-29,y-29,x+29,y+29),INK,col,width=5)
        u,v=pt(.8*r,phase);d.ellipse((u-8,v-8,u+8,v+8),WHITE)
        label(d,x,1250,f'{n} 齿',50,282,col,'mm')
    label(d,540,1390,f'从动轮转速为主动轮的 {teeth[0]/teeth[1]:.2f} 倍',42,900,WHITE,'mm')

def steering(d,s,p):
    l,t=s['wheelbase'],s['track'];a,b=s['front_deg'],s['rear_deg']
    turn=1 if s.get('front_fixed') else ease(1.5*p)
    if s.get('front_fixed'):b*=ease((p-s.get('rear_at',.25))/.24)
    ic,angles=steering_state(a,b,l,t,turn)
    zoom=min(220/t,432/l)
    cx,cy=535,1200
    for yy in [cy-l*zoom,cy]:
        d.line([(cx-t*zoom/2,yy),(cx+t*zoom/2,yy)],SOFT,14)
    for xx in (cx-48,cx+48):d.line([(xx,cy-l*zoom),(xx,cy)],LINE,13)
    for k,theta in enumerate(angles):
        x=cx+(-1 if not k%2 else 1)*t*zoom/2
        y=cy-l*zoom if k<2 else cy
        c=MINT if k<2 else GOLD
        q=radians(theta)
        def local(u,v):return (x+u*cos(q)+v*sin(q),y-u*sin(q)+v*cos(q))
        d.line([local(-126,0),local(126,0)],LINE,3)
        d.line([(x,y-140),(x,y+140)],SOFT,2)
        d.polygon([local(u,v) for u,v in [(-29,-69),(29,-69),(29,69),(-29,69)]],INK,c,width=5)
        for offset in range(-48,49,16):d.line([local(-20,offset),local(20,offset)],c,3)
        d.line([local(0,-72),local(0,-145)],c,5)
        d.polygon([local(0,-155),local(-10,-134),local(10,-134)],c)
    for y,x,n,c in [(cy-l*zoom,82,a,MINT),(cy,810,b,GOLD)]:
        label(d,x,y-68,'等效前角' if c==MINT else '等效后角',32,168,SOFT)
        label(d,x,y+4,'0.0°' if abs(n*turn)<.05 else f'{n*turn:+.1f}°',51,188,c)
    label(d,540,1410,'原地展示转角   ·   车头朝上',38,842,SOFT,'mm')

def charging(d,s,p):
    power=s['power_kw'];lo=s['low_v'];hi=s['high_v']
    for i,(v,c) in enumerate(((lo,GOLD),(hi,MINT))):
        y=654+i*310
        r=ease(3*p-i)
        label(d,78,y,f'{v:g} V',66,355,c)
        if r>0:label(d,995,y,f'{1000*power/v:.1f} A',72,514,WHITE,'rm')
        d.rounded_rectangle((80,y+85,996,y+169),10,LINE)
        if r>0:d.rounded_rectangle((80,y+85,80+916*lo/v*r,y+169),10,c)
    label(d,540,1278,f'同功率 {power:g} kW   ·   I = P ÷ U',52,920,WHITE,'mm')
    if p>=2/3:label(d,540,1400,'理想直流计算，不代表实车充电速度',36,910,SOFT,'mm')

def curve(d,s,p):
    """N70 风格动态双曲线图：深色圆角面板 + 网格 + 随时间推进的曲线 + 阈值参考线。"""
    px0,py0,px1,py1=76,580,1004,1260
    d.rounded_rectangle((px0,py0,px1,py1),24,fill='#081F2C',outline=LINE,width=3)
    gx0,gy0,gx1,gy1=136,650,956,1150
    for step in range(5):
        yy=gy0+(gy1-gy0)*step/4
        d.line([(gx0,yy),(gx1,yy)],'#183B4A',2)
    d.line([(gx0,gy1),(gx1,gy1)],SOFT,3)
    d.line([(gx0,gy0),(gx0,gy1)],SOFT,3)
    series=s['series']
    all_x=[pt[0] for item in series for pt in item['points']]
    all_y=[pt[1] for item in series for pt in item['points']]
    if isinstance(s.get('threshold'),dict) and number(s['threshold'].get('y')):all_y.append(s['threshold']['y'])
    min_x,max_x=min(all_x),max(all_x); span_x=max(1e-6,max_x-min_x)
    min_y=min(0,min(all_y)); max_y=max(all_y)*1.12; span_y=max(1e-6,max_y-min_y)
    def to_px(x,y):
        return (gx0+(x-min_x)/span_x*(gx1-gx0), gy1-(y-min_y)/span_y*(gy1-gy0))
    thr=s.get('threshold')
    if isinstance(thr,dict) and number(thr.get('y')):
        _,ty=to_px(min_x,thr['y'])
        for xx in range(gx0,gx1-12,24):d.line([(xx,ty),(min(gx1,xx+12),ty)],GOLD,3)
        if thr.get('label'):label(d,gx1-8,ty-24,thr['label'],30,360,GOLD,'rm')
    for idx,item in enumerate(series):
        col=direction.resolve_color(item.get('color'),MINT if idx==0 else GOLD)
        pts=[to_px(x,y) for x,y in item['points']]
        prog=ease(min(1.0,p*1.25-idx*0.12))
        if prog>0:
            total=len(pts)-1; pos=prog*total; whole=int(pos); frac=pos-whole
            drawn=pts[:whole+1]
            if whole<total and frac>0:
                ax,ay=pts[whole]; bx,by=pts[whole+1]
                drawn.append((ax+(bx-ax)*frac,ay+(by-ay)*frac))
            if len(drawn)>=2:d.line(drawn,col,8,joint='curve')
            ex,ey=drawn[-1]
            d.ellipse((ex-10,ey-10,ex+10,ey+10),fill=col,outline=WHITE,width=3)
        lx=gx0+idx*420
        d.rounded_rectangle((lx,1202,lx+36,1216),6,fill=col)
        label(d,lx+48,1209,item['name'],34,350,col,'lm')
    if s.get('y_label'):label(d,gx0,614,s['y_label'],30,360,SOFT,'lm')
    if s.get('x_label'):label(d,gx1,1176,s['x_label'],30,360,SOFT,'rm')
    if s.get('summary') and p>=0.55:label(d,540,1365,s['summary'],46,920,WHITE,'mm')

def flow(d,s,p,f):
    """N70 风格深色卡片节点能量/链路流图，带流动脉冲光点，确保任意背景下清晰可读。"""
    nodes=s['nodes']; n=len(nodes)
    top_y,bot_y=600,1260
    card_w,card_h=780,min(156,int((bot_y-top_y-(n-1)*64)/n))
    gap=int((bot_y-top_y-n*card_h)/max(1,n-1))
    cx=540
    for idx,nd in enumerate(nodes):
        col=direction.resolve_color(nd.get('color'),MINT if idx==n-1 else (GOLD if idx==0 else WHITE))
        reveal=ease((p*1.25-idx*0.22)/0.45)
        y0=top_y+idx*(card_h+gap); y1=y0+card_h
        if reveal>0:
            d.rounded_rectangle((cx-card_w//2,y0,cx+card_w//2,y1),22,fill='#081F2C',outline=col,width=4)
            label(d,cx,y0+card_h*0.38 if nd.get('sub') else (y0+y1)//2,nd['label'],48,card_w-64,col,'mm')
            if nd.get('sub'):label(d,cx,y0+card_h*0.74,nd['sub'],32,card_w-64,SOFT,'mm')
        if idx<n-1 and reveal>0.4:
            ny0=y1+gap
            d.line([(cx,y1+4),(cx,ny0-14)],col,5)
            d.polygon([(cx,ny0-4),(cx-12,ny0-20),(cx+12,ny0-20)],fill=col)
            pulse=((f%18)/18.0)
            py=y1+6+(ny0-y1-22)*pulse
            d.ellipse((cx-8,py-8,cx+8,py+8),fill=WHITE,outline=col,width=2)
    if s.get('summary') and p>=0.65:label(d,540,1375,s['summary'],46,920,WHITE,'mm')

@lru_cache(16)
def load_custom(root_str,rel):
    root=Path(root_str).resolve()
    path=(root/rel).resolve()
    check(path.is_file() and (root in path.parents),'custom 模块必须在任务目录内且存在')
    spec=importlib.util.spec_from_file_location('threeq_custom_'+path.stem,path)
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    fn=getattr(mod,'draw',None)
    check(callable(fn),'custom 模块必须导出 draw(im, d, u, n, f, shot) 函数')
    return fn

def draw_body(s,root,f,u,hide=False):
    if s.get("road_test"):
        import road_show
        return road_show.draw(s,root,f,u,image,hide)
    k=s['kind'];n=s['frames']
    q=timing(s,u)
    import travel
    if s.get('_front_open'):base=travel.opening(s,root,u,image)
    elif k=='overhead':base=travel.overhead(s,root,u,hide)
    else:base=bg_for(s,root,f,u)
    page=Page('',base)
    page.d._hide_labels=hide
    director.layers(page.im,s,root,u,image,'back',hide)
    if k=='overhead' or s.get('_front_open'):pass
    elif k in studio.KINDS:studio.paint(page,s,root,u,image,hide)
    elif k=='drive':
        director.vehicle(page,s,root,u,image)
        if s.get('_front_track'):travel.track(page.im,s,u)
    elif k in ('drag','differential','damper'):director.instrument(page,s,u)
    elif k=='chambers':director.chambers(page,s,u)
    elif k=='layers':pass
    elif direction.paint(page,s,root,f,u,image,hide):pass
    elif k=='bill':
        if 'beats' in s:step=sum(u>=mark for mark in s['beats'])
        else:step=min(3,1+int(q*4))
        page.bill(s['rows'],s['total'],s['caption'],step)

    elif k=='interval':page.interval(s['distance'],s['base'],s['upgrade'],s['scale'],min(1,q*1.5))
    elif k=='gears':gears(page.d,s,f)
    elif k in ('steering','overhead'):steering(page.d,s,q)
    elif k=='charging':charging(page.d,s,q)
    elif k=='curve':curve(page.d,s,q)
    elif k=='flow':flow(page.d,s,q,f)
    elif k=='custom':load_custom(str(root),s['module'])(page.im,page.d,u,n,f,s)
    director.layers(page.im,s,root,u,image,'front',hide)
    if s.get('overlay_module'):
        from vehicle_link import pose
        arg=dict(s,_pose=pose(s,u,image(root/s['car'],True).size)) if k in ('drive','wind') else s
        load_custom(str(root),s['overlay_module'])(page.im,page.d,u,n,f,arg)
    if s.get('foreground'):
        front=image(root/s['foreground'],True)
        check(front.size==(1080,1920),'前景需为 1080×1920，按原坐标合成')
        page.im.paste(front,(0,0),front)
    return page.im

def scene_frame(plan,root,subs,i,start,u):
    return direction.compose(plan,root,subs,i,start,u,draw_body)

def scenes(plan,root,subs):
    validate(plan)
    start=0
    for i,s in enumerate(plan['shots']):
        for u in range(s['frames']):yield scene_frame(plan,root,subs,i,start,u)
        start+=s['frames']
