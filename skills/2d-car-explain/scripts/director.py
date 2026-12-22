"""纯二维新题组件。位置均为 1080×1920 合成坐标，机位锁定后再标定轮心。"""
import math,re,hashlib
from functools import lru_cache
from pathlib import Path
from PIL import Image,ImageDraw,ImageFilter,ImageColor
import layout,tracking
from layout import label,font,progress
from motion_math import rotate_point
import wheel_motion
from math import sin,cos,pi
CUTS={'focus','match','occlude','curtain','fade','light','split','gather','reveal','trace','shape','inherit'}
KINDS={'chambers','drive','layers','differential','drag','damper'}
DEFAULT={'base':'#071C28','mid':'#103747','ink':'#FFF8E9','accent':'#FFB56E','flow':'#68E7CF'}
def check(x,msg):
    if not x:raise ValueError(msg)
def clamp(x):return max(0,min(1,x))
def smooth(x):return progress(clamp(x))
def lerp(a,b,p):return a+(b-a)*p
def phase(s,u):
    return clamp(u/max(1,s['frames']-1))
def ramp(s,u):
    """分段线性速度积分，px/s，正号向右。"""
    n=s['frames'];u=min(max(u,0),n)
    speed=s.get('speed',0)
    v=[[0,speed],[n,speed]] if isinstance(speed,(float,int)) else speed
    dist=0
    for (i,a),(j,b) in zip(v,v[1:]):
        dt=max(0,min(u,j)-i)
        dist+=dt*(a+(b-a)*dt/(j-i)/2)/24
    return s.get('distance_start',0)+dist
def spin(s,u):
    return s.get('_phase',0)-s.get('wheel_dps',96)*u/24
def assets(s):
    for key in ['car','foreground','background','car_record','wheel_mask','caliper_mask','interior','window_mask','wheel_texture','mechanism']:
        if s.get(key):yield s[key]
    for layer in s.get('layers',[]):
        if layer.get('src'):yield layer['src']
@lru_cache(1)
def sample_hashes():
    folder=Path(__file__).resolve().parents[1]/'assets'/'case'
    gallery=folder.parents[1]/'references'/'gallery'
    examples=[*folder.glob('*.png'),*(p for p in gallery.rglob('*') if p.suffix.lower() in ('.jpg','.webp','.gif'))]
    examples.extend(p for p in (gallery.parent/'covers').glob('*') if p.suffix.lower() in ('.jpg','.png','.webp'))
    return {hashlib.sha256(path.read_bytes()).digest() for path in examples}

def validate(plan,root):
    palette={**DEFAULT,**plan.get('art',{}).get('palette',{})}
    check(all(re.fullmatch('#[0-9a-fA-F]{6}',x) for x in palette.values()),'色板需为六位十六进制色')
    check(abs(sum(ImageColor.getrgb(palette['base']))-sum(ImageColor.getrgb(palette['ink'])))>260,'底色与标题色对比不足')
    first=None;flags=[];start=0;angle=0;distance={};old=None;seen=set()
    if 'alignment' in plan:
        check(hashlib.sha256((root/plan['narration_path']).read_bytes()).hexdigest()==plan['alignment']['audio_sha256'],'干声发生变化，请重做词级对齐')
    import travel
    travel.prepare(plan,root)
    for i,s in enumerate(plan['shots']):
        k=s['kind'];n=s['frames'];s['_palette']=palette;s['_frame0']=start
        if 'background_mode' not in s and plan.get('art',{}).get('background_mode'):s['background_mode']=plan['art']['background_mode']
        check(not any(t in s for t in ('anchors','phrases')),'先运行 storyboard.py 完成关键词定时')
        check('stage' not in s,'新题不得指定案例舞台，请使用本期 background 或独立图解底色')
        if 'car' in s:check(k in ('drive','hero','overhead','cutaway','wind'),'请使用整车镜头，避免漏绘')
        if k in ('drive','hero','overhead','cutaway','wind'):
            check(s.get('car') and s.get('background'),'整车必须使用独立生成的本期空景和车层')
        import studio
        import visual_intent
        visual_intent.validate(s,i)
        import road_show
        if k in ('drive','wind'):
            wheel_motion.prepare(s,root)
        road_show.prepare(s,i)
        tracking.validate(s)
        studio.validate(s,i)
        used=list(assets(s))
        for name in used:
            p=(root/name).resolve()
            check(p.is_file(),f'第 {i+1} 镜缺少 {name}')
            check(not p.is_relative_to(Path(__file__).resolve().parents[1]/'assets'/'case'),'案例资产只供观察')
            if p not in seen and p.suffix.lower() in ('.png','.jpg','.jpeg','.webp','.gif'):
                check(hashlib.sha256(p.read_bytes()).digest() not in sample_hashes(),'不可用改名的样片素材制作新题')
                seen.add(p)
        if s.get('background') and s.get('car'):
            check((root/s['background']).resolve()!=(root/s['car']).resolve(),'空景与车辆不能是同一张图')
        uses_ai=k in ('drive','hero','overhead','cutaway','wind') or s.get('ai',False) or (bool(s.get('background')) and s.get('background_mode')!='licensed') or bool(s.get('mechanism') or s.get('wheel_texture')) or any(z.get('src') and z.get('ai',True) for z in s.get('layers',[])) or bool(s.get('foreground'))
        if first is None and uses_ai:first=i
        check(type(s.get('first_ai',False)) is bool,'AI 声明必须使用布尔值')
        if s.get('first_ai'):flags.append(i)
        check('画面为AI示意' not in s.get('note',''),'AI 声明由 first_ai 合成')
        if k in ('drive','wind'):
            check(s.get('side_view') is True,'行驶只使用已核对的正侧车层')
            wheels=s.get('wheels',[])
            check(len(wheels)>=2 and all(len(w)==3 and 0<w[2]<=min(w[0],w[1],1-w[0],1-w[1]) for w in wheels),'轮心与半径为合成车层宽度、车层高度、车层宽度的归一值')
            check(s.get('width',890)>0 and 0<=s.get('track',1)<=1,'车宽或跟拍比例错误')
            if 'speed' not in s:
                w_px=s.get('width',890)
                r_px=sum(w[2]*w_px for w in wheels)/len(wheels)
                try:
                    import sys as _sys
                    _shared=str(Path(__file__).resolve().parents[2]/'_shared')
                    if _shared not in _sys.path: _sys.path.insert(0,_shared)
                    import motion_core as _mc
                    s['speed']=_mc.vehicle_cruise_speed(r_px,mode=s.get('speed_mode','cruise'),facing=s.get('facing','right'))
                except Exception:
                    sign=-1 if s.get('facing')=='left' else 1
                    s['speed']=sign*round(6.6*2*pi*r_px)
            speed=s.get('speed',0)
            if isinstance(speed,list):
                check(len(speed)>=2 and speed[0][0]==0 and speed[-1][0]==n and all(a[0]<b[0] for a,b in zip(speed,speed[1:])),'速度曲线应覆盖 0 到 frames，按帧递增')
            ident=s.get('vehicle','main')
            if s.get('continue_drive'):
                check(ident in distance and old['kind'] in ('drive','wind') and old.get('vehicle','main')==ident,'请从相邻同车行驶镜头续接')
                prev=distance[ident]
                check(s.get('width',890)==old.get('width',890) and s['wheels']==old['wheels'] and s['car']==old['car'],'连续侧视需相同车图、轮心、尺度')
                s['distance_start']=prev
                s['_camera0']=tracking.camera(old,prev)
                s['_start_x']=old.get('_start_x',old.get('x',540))+(1-old.get('track',1))*(prev-old.get('distance_start',0))
            distance[ident]=ramp(s,n)
        s['_phase']=angle
        check(abs(s.get('wheel_dps',96))<=720,'原理轮速过高')
        angle=spin(s,n)
        if k=='drag':
            check(0<s['v1']<s['v2'] and s.get('unit') in ('km/h','m/s'),'请使用同单位的两档正速度')
        if k=='differential':
            check(0<=s.get('bias',.25)<=1,'差速幅度需在 0–1')
        if k=='damper':
            check(0<s.get('travel',86)<=110 and s.get('period',1.5)>.25,'检查悬架行程与周期')
        if k=='layers':check(s.get('layers'),'自由图层镜头缺少内容')
        if s.get('transition')=='trace':
            check(len(s.get('trace',[[0,0],[1,1]]))>=2,'trace 至少两个点')
        if k=='hero' and 'fade_out' in s:
            check(0<=s['fade_out'][0]<s['fade_out'][1]<=n,'车层消隐区间无效')
        if s.get('transition')=='inherit':
            check(old and old.get('carry') and old.get('carry')==s.get('carry'),'跨镜读数及单位需完全一致')
        if s.get('transition')=='match':
            check(old and s.get('car') and old.get('car')==s.get('car') and old['kind']==k and old.get('width')==s.get('width'),'匹配转场需同机位同尺寸车图')
        for z in s.get('layers',[]):
            check('keyword' not in z,'请先对齐图层关键词')
            check(z['kind'] in ('part','line','text','meter','cells','dial','sparks','arrow','reflection','pointer','path'),'未知图层')
            check(0<=z.get('start',0)<z.get('end',n)<=n,'图层时段越界')
            if z['kind']=='part':check(z.get('src') and z.get('role') in ('part','environment','mask'),'独立图层只放部件、环境和遮罩，整车须走车图核验')
        old=s;start+=n
    check(flags==([] if first is None else [first]),'AI 声明缺失、重复或延迟，请仅在首次 AI 镜头上设置 first_ai')
    plan['_first']=first
    if first is not None:
        shot=plan['shots'][first]
        # 区间左端含转场预显帧，字幕和角标仍在内容遮罩之后单独绘制。
        plan['_ai_start']=sum(x['frames'] for x in plan['shots'][:first])-(shot.get('transition_frames',10)//2 if shot.get('transition','cut')!='cut' else 0)

def ai_now(plan,i,f):
    index=plan.get('_first')
    return index is not None and i<=index and f>=plan['_ai_start']

@lru_cache(256)
def fit(text,max_size,min_size,width):
    def measure(s,n):return font(n).getlength(s)
    if measure(text,min_size)<=width:
        for n in range(max_size,min_size-1,-1):
            if measure(text,n)<=width:return n,[text]
    tokens=re.findall(r'[A-Za-z0-9+,-]+(?:[.][0-9]+)?(?:\s*(?:km/h|kWh|km|元|%|度|年|秒|米|V|A|W))?|.',text)
    cuts=[(''.join(tokens[:i]).strip(),''.join(tokens[i:]).strip()) for i in range(1,len(tokens))]
    cuts=[(l,r) for l,r in cuts if l and r and r[0] not in '，。？！：、）”%.,!?']
    for n in range(max_size,min_size-1,-2):
        pairs=[(abs(measure(l,n)-measure(r,n)),l,r) for l,r in cuts if max(measure(l,n),measure(r,n))<=width]
        if pairs:
            _,l,r=min(pairs);return n,[l,r]
    raise ValueError('文字过长，按原稿停顿拆开显示，不截断数字或单位')
def multiline(d,x,y,text,hi,lo,width,color,align='mm',gap=0):
    if not text:return
    size,parts=fit(str(text),hi,lo,width)
    for j,part in enumerate(parts):label(d,x,round(y+(j-(len(parts)-1)/2)*(size+gap)),part,size,width,color,align,floor=lo)
def _title_alpha_and_dy(s, u, trigger_frame=0):
    raw_hold = s.get('title_hold')
    if raw_hold in (0, False):
        return 1.0, 0
    if raw_hold is None:
        if s.get('kind') in ('drive', 'wind', 'hero', 'overhead', 'cutaway', 'custom', 'layers') and s.get('frames', 0) >= 84:
            hold_f = round(2.4 * 24)
        else:
            return 1.0, 0
    else:
        hold_f = max(12, round(float(raw_hold) * 24))
    age_f = u - trigger_frame
    if age_f <= hold_f:
        return 1.0, 0
    u_out = clamp((age_f - hold_f) / 13.0)
    k = smooth(u_out)
    return 1.0 - k, -round(k * 22)

def heading(img,s,u,i):
    if s.get("road_test"):return
    palette=s['_palette']
    t=s.get('beats',[0,0,round(.66*s['frames'])])[2]
    main=s.get('result_title') if u>=t else None
    trig=t if main else 0
    alpha,exit_dy=_title_alpha_and_dy(s,u,trig)
    if alpha<=0.02:return
    if alpha>=0.995:
        d=ImageDraw.Draw(img)
        if s.get('typography'):
            import studio
            return studio.titles(d,s,u,exit_dy=exit_dy)
        lead=s.get('lead') or s.get('detail')
        center=s.get('align','center' if s['kind'] in ('bill','weekly','years') else 'left')=='center'
        x,anchor=(540,'mm') if center else (68,'lm')
        rise=round(14*(1-smooth((u-trig)/8)))+exit_dy
        color=palette['flow'] if s['kind'] in ('electric','charging','steering') else palette['accent']
        if lead:label(d,x,238+exit_dy,lead,41,940,palette['ink'],anchor,floor=32)
        multiline(d,x,364+rise,main or s['title'],82 if lead else 92,52,940,color,anchor,5)
        return
    ov=Image.new('RGBA',img.size,(0,0,0,0))
    od=ImageDraw.Draw(ov)
    prev_trace=layout.TRACE
    layout.TRACE=None
    try:
        if s.get('typography'):
            import studio
            studio.titles(od,s,u,exit_dy=exit_dy)
        else:
            lead=s.get('lead') or s.get('detail')
            center=s.get('align','center' if s['kind'] in ('bill','weekly','years') else 'left')=='center'
            x,anchor=(540,'mm') if center else (68,'lm')
            rise=round(14*(1-smooth((u-trig)/8)))+exit_dy
            color=palette['flow'] if s['kind'] in ('electric','charging','steering') else palette['accent']
            if lead:label(od,x,238+exit_dy,lead,41,940,palette['ink'],anchor,floor=32)
            multiline(od,x,364+rise,main or s['title'],82 if lead else 92,52,940,color,anchor,5)
    finally:
        layout.TRACE=prev_trace
    ov.putalpha(ov.getchannel('A').point(lambda v:round(v*alpha)))
    img.paste(ov,(0,0),ov)
def shade(bg,s):
    if s.get('background'):
        dark=Image.new('RGB',bg.size,s['_palette']['base'])
        bg=Image.composite(dark,bg,shade_mask())
    return bg
@lru_cache(1)
def shade_mask():
    m=Image.new('L',(1,1920))
    m.putdata([int(max(clamp((555-y)/220)*214,clamp((y-1430)/160)*225)) for y in range(1920)])
    return m.resize((1080,1920))

def vehicle(page,s,root,u,image):
    car=image(root/s['car'],True)
    width=s.get('width',760);height=round(car.height*width/car.width)
    dist=ramp(s,u);track=s.get('track',1)
    x=round(s.get('_start_x',s.get('x',540))+(1-track)*(dist-s.get('distance_start',0)))
    ground=s.get('ground',1370)
    top=ground-height
    y=top+round(s.get('bounce',0)*sin(dist/52))
    d=page.d
    if s.get('road',not s.get('background')):
        d.line((0,ground+15,1080,ground+15),'#8397A0',2)
        for dx in range(-1,6):
            a=round(dx*245-tracking.camera(s,dist)%245)
            d.polygon([(a,ground+41),(a+125,ground+41),(a+136,ground+49),(a+7,ground+49)],'#A6B3B7')
    sp_cur=s.get('speed',0)
    sp_mag=max(abs(v) for _,v in sp_cur) if isinstance(sp_cur,list) else abs(sp_cur)
    if s.get('speed_lines',sp_mag>=550) and sp_mag>0:
        streak=Image.new('RGBA',(1080,1920),(0,0,0,0))
        sd=ImageDraw.Draw(streak)
        cam=tracking.camera(s,dist)
        for idx,(ry,ln,al,fac) in enumerate((
            (ground-height-52,180,34,1.25),(ground-height*0.58,240,28,1.45),
            (ground-height*0.22,160,30,1.35),(ground+24,260,42,1.65),(ground+68,210,36,1.85),
        )):
            span=1420
            sx=1200-round((cam*fac+idx*317)%span)
            sd.line((sx,round(ry),sx+ln,round(ry)),fill=(175,235,230,al),width=2 if ry<ground else 3)
        page.im.paste(streak,(0,0),streak)
    pic,parts=wheel_motion.setup(s,root,width)
    reflect=float(s.get('reflect',0.14))
    if reflect>0.01:
        import numpy as np
        rw,rh0=pic.size
        rh=max(16,int(rh0*0.26))
        strip_r=pic.crop((0,rh0-rh,rw,rh0)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        a_arr=np.asarray(strip_r.getchannel('A'),dtype=np.float32)
        grad=np.linspace(reflect,0.0,rh,dtype=np.float32)[:,None]
        strip_r.putalpha(Image.fromarray(np.clip(a_arr*grad,0,255).astype(np.uint8),'L'))
        strip_r=strip_r.filter(ImageFilter.GaussianBlur(3.0))
        page.im.paste(strip_r,(x-width//2,round(ground-3)),strip_r)
    shadow=Image.new('L',(width+60,96))
    ImageDraw.Draw(shadow).ellipse((32,30,width+28,65),172)
    page.im.paste('#020911',(x-width//2-30,ground-52,x-width//2+width+30,ground+44),shadow.filter(ImageFilter.GaussianBlur(14)))
    for pt in parts:
        tw=max(16,round(pt.radius*1.85))
        tsh=Image.new('L',(tw+24,36))
        ImageDraw.Draw(tsh).ellipse((12,8,12+tw,28),185)
        hx_scr=round(x-width//2+pt.left+pt.axis[0])
        page.im.paste('#01060B',(hx_scr-tw//2-12,round(ground-18)),tsh.filter(ImageFilter.GaussianBlur(5)))
    if s.get('glint'):
        import studio
        pic=studio.glint(pic,u,s.get('frames',96))
    page.im.paste(pic,(x-width//2,y),pic)
    instantaneous=(ramp(s,u+1)-ramp(s,u))*24 if u<s['frames'] else 0
    wheel_motion.paint(page.im,parts,x-width//2,y,dist,instantaneous,s.get('wheel_blur',True))
    if s.get('part_notes'):
        import visual_intent
        visual_intent.callouts(page,s,u,x-width//2,y,width,height)

def instrument(page,s,u):
    pal=s['_palette'];a,b,ink=pal['flow'],pal['accent'],pal['ink'];d=page.d
    k=s['kind'];p=phase(s,u)
    if k=='damper':
        t=u/24;period=s.get('period',1.5)
        h=round(1140-s.get('travel',86)*sin(2*pi*t/period)*sin(pi*p))
        d.rounded_rectangle((155,600,925,669),10,'#7996A5')
        d.rounded_rectangle((155,h,925,h+65),10,'#7996A5')
        for j in range(5):
            y=675+(h-680)*j/5;w=142+(1140-h)*.14
            d.rounded_rectangle((350-w,y,350+w,y+(h-680)/5-4),25,'#154558',a,4)
        d.rectangle((706,665,742,h-80),ink)
        d.rounded_rectangle((632,h-305,816,h),18,'#173948',b,6)
        d.rectangle((706,h-305,742,984),ink)
        d.rectangle((644,968,804,997),b)
        d.line((541,680,541,h-4),ink,3)
        label(d,350,1365,'气囊',44,310,a,'mm');label(d,730,1365,'减振筒',44,310,b,'mm')
    elif k=='drag':
        ratio=(s['v2']/s['v1'])**2
        for i,(v,col) in enumerate([(s['v1'],a),(s['v2'],b)]):
            y=640+i*340
            label(d,92,y,f"{v:g} {s['unit']}",56,400,ink)
            z=smooth((u-s['beats'][i])/max(1,s['beats'][i+1]-s['beats'][i])) if 'beats' in s else smooth((p-i*.34)*3)
            d.rounded_rectangle((92,y+65,970,y+183),12,'#254452')
            if z: d.rounded_rectangle((92,y+65,92+878*z*(1 if i else 1/ratio),y+183),12,col)
            if z==1:label(d,967,y,f'{ratio if i else 1:.3g} 倍',58,400,col,'rm')
        label(d,540,1320,'其余条件相同，仅比较空气阻力',42,920,ink,'mm')
        label(d,540,1410,'不代表整车能耗或实测续航',34,900,b,'mm')
    else:
        bias=s.get('bias',.25);q=smooth(p*2)
        d.line((190,940,890,940),ink,16)
        for j,scale in enumerate((1-bias,1+bias)):
            x=236+j*608
            d.ellipse((x-140,800,x+140,1080),pal['base'],a,6)
            for h in range(6):
                dx,dy=rotate_point(x,812,x,940,60*h-120*u/24*scale)
                d.line((x,940,dx,dy),b if not h else a,9)
            label(d,x,1204,f'{scale:.2f} ×',48,280,ink,'mm')
        d.rounded_rectangle((427,841,653,1039),26,'#1B4856',b,5)
        label(d,540,940,'平均转速',38,218,ink,'mm')
        label(d,540,1370,'等齿数开放式差速器 · 归一化示意',38,924,ink,'mm')


def layers(im,s,root,u,image,plane='front',hide=False):
    d=ImageDraw.Draw(im);pal=s['_palette']
    for z in s.get('layers',[]):
        if z.get('plane','front')!=plane:continue
        kind=z['kind'];start=z.get('start',0);stop=z.get('end',s['frames'])
        if not start<=u<stop:continue
        t=u-start;duration=max(1,z.get('duration',stop-start-1))
        p=clamp(t/duration);p=p if z.get('linear') else smooth(p)
        x,y=z.get('at',[540,952]);dx,dy=z.get('by',[0,0])
        x+=dx*p;y+=dy*p
        c=z.get('color',pal['flow']);w=z.get('width',550)
        if kind=='part':
            src=image(root/z['src'],True)
            w=max(1,round(z.get('width',src.width)*lerp(1,z.get('scale',1),p)))
            h=max(1,round(w*src.height/src.width))
            pic=src.resize((w,h),Image.Resampling.LANCZOS)
            opacity=clamp(lerp(z.get('alpha',1),z.get('to_alpha',z.get('alpha',1)),p))
            if opacity!=1:pic.putalpha(pic.getchannel('A').point(lambda v:round(v*opacity)))
            ax,ay=z.get('pivot',[.5,.5]);cx,cy=ax*w,ay*h
            turn=z.get('rotate',0)*p
            if turn:
                # 贴图围绕铰点旋转，端点与绑定标注使用同一变换。
                size=math.ceil(math.hypot(w,h))
                pad=Image.new('RGBA',(size*2,size*2))
                pad.alpha_composite(pic,(round(size-cx),round(size-cy)))
                pic=pad.rotate(turn,Image.Resampling.BICUBIC)
                cx=cy=size
            px,py=round(x-cx),round(y-cy)
            if 'parallax' in z:
                px-=round(ramp(s,u)*z['parallax'])%pic.width
                px=px%pic.width-pic.width
                for col in range(px,1080,pic.width):im.paste(pic,(col,py),pic)
            else:im.paste(pic,(px,py),pic)
            if z.get('label') and not hide:
                lx,ly=z.get('attach',[.9,.5])
                ex,ey=rotate_point(x+(lx-ax)*w,y+(ly-ay)*h,x,y,turn)
                tx,ty=z['label_at'];d.line((ex,ey,tx,ty),c,3)
                label(d,tx,ty-29,z['label'],36,360,c,'mm')
        elif kind in ('path','line','arrow','pointer'):
            pts=z.get('points',[(x,y),z.get('to',(x+w,y))])
            length=sum(math.dist(a,b) for a,b in zip(pts,pts[1:]))
            remain=length*p
            for a,b in zip(pts,pts[1:]):
                mag=math.dist(a,b)
                if not mag:continue
                q=clamp(remain/mag)
                end=tuple(lerp(m,v,q) for m,v in zip(a,b))
                d.line([a,end],c,z.get('thickness',7))
                if remain<=mag:
                    ex,ey=end
                    if kind=='arrow':
                        ang=math.atan2(b[1]-a[1],b[0]-a[0])
                        d.polygon([end]+[(ex-24*cos(ang+k),ey-24*sin(ang+k)) for k in (-.5,.5)],c)
                    else:d.ellipse((ex-10,ey-10,ex+10,ey+10),c)
                    break
                remain-=mag
        elif kind=='text' and not hide:
            text=z.get('text','')
            if 'value' in z:
                value=lerp(z.get('from',0),z['value'],p)
                text+=f"{value:,.{z.get('digits',0)}f}"+z.get('unit','')
            multiline(d,x,y,text,z.get('size',62),z.get('floor',32),w,c)
        elif kind in ('meter','cells'):
            count=z.get('count',16 if kind=='cells' else 1)
            for j in range(count):
                x0=x-w/2+j*w/count;h=z.get('height',75);ww=w/count-4
                d.rounded_rectangle((x0,y,x0+ww,y+h),7,'#244856')
                fraction=clamp(count*p*z.get('fraction',1)-j)
                if fraction>0:d.rounded_rectangle((x0,y,x0+ww*fraction,y+h),6,c)
        elif kind=='dial':
            r=w/2;theta=math.radians(145+250*p*z.get('fraction',1))
            d.arc((x-r,y-r,x+r,y+r),145,395,'#416575',12)
            d.arc((x-r,y-r,x+r,y+r),145,math.degrees(theta),c,12)
            d.line((x,y,x+.8*r*cos(theta),y+.8*r*sin(theta)),pal['accent'],7)
        elif kind in ('sparks','reflection'):
            hh=z.get('height',80)
            region=Image.new('RGBA',(w,hh));rd=ImageDraw.Draw(region)
            for j in range(20):
                a0=round((j*79+t*(j%3+1)*.6)%w);b0=(j*41)%hh
                rd.line((a0,b0,a0+(23 if kind=='reflection' else 2),b0),(*ImageColor.getrgb(c),round(75+42*sin(j+t*.14))),2)
            im.paste(region,(round(x-w/2),round(y-hh/2)),region)

def transition(left,right,p,s):
    k=s['transition'];w,h=left.size
    if p<=0:return left
    if p>=1:return right
    if k in ('match','fade','inherit','light'):
        result=Image.blend(left,right,p)
        if k=='light':result=Image.blend(result,Image.new('RGB',left.size,s['_palette']['base']),.82*sin(pi*p))
        return result
    mask=Image.new('L',left.size);d=ImageDraw.Draw(mask)
    if k in ('focus','shape'):
        x,y=s.get('focus',[540,950])
        r=math.ceil(max(math.hypot(i-x,j-y) for i in (0,w) for j in (0,h))*p)
        if k=='focus':d.ellipse((x-r,y-r,x+r,y+r),255)
        else:d.rounded_rectangle((x-r,y-r,x+r,y+r),round(r*.25),255)
    elif k in ('split','gather','curtain'):
        if k=='curtain':d.rectangle((0,0,w,round(h*p)),255)
        elif k=='split':d.rectangle((w*(1-p)/2,0,w*(1+p)/2,h),255)
        else:
            d.rectangle((0,0,w*p/2,h),255);d.rectangle((w*(1-p/2),0,w,h),255)
    elif k=='trace':
        points=s.get('trace',[(40,1750),(550,890),(1020,70)])
        n=len(points)-1;j=min(n-1,int(p*n))
        pt=tuple(lerp(a,b,p*n-j) for a,b in zip(points[j],points[j+1]))
        d.line([*points[:j+1],pt],255,max(1,round(240*p)),joint='curve')
        d.ellipse((pt[0]-120*p,pt[1]-120*p,pt[0]+120*p,pt[1]+120*p),255)
        mask=Image.blend(mask,Image.new('L',left.size,255),smooth((p-.48)/.52))
    else:d.rectangle((0,0,w*p,h),255)
    result=Image.composite(right,left,mask)
    if k=='occlude':
        x=round((w+170)*p-85)
        ImageDraw.Draw(result).rectangle((x-85,0,x+85,h),s['_palette']['base'])
    return result

def carry(im,shots,i,u):
    s=shots[i];value=s.get('carry')
    if not value:return
    x,y=s.get('carry_at',[540,1350])
    for j in (i,i+1):
        if 0<j<len(shots) and shots[j].get('transition')=='inherit':
            w=shots[j].get('transition_frames',10)
            v=u if j==i else u-s['frames']
            if -w//2<=v<=w//2:
                a=shots[j-1].get('carry_at',[540,1350]);b=shots[j].get('carry_at',[540,1350])
                x,y=[lerp(l,r,smooth((v+w//2)/w)) for l,r in zip(a,b)]
    label(ImageDraw.Draw(im),x,y,value,60,810,s['_palette']['accent'],'mm')

 
def chambers(page,s,u):
    d=page.d;pal=s['_palette'];flow=pal['flow'];accent=pal['accent']
    close=s.get('valves_at',round(.55*s['frames']))
    p=smooth((u-close)/10)
    shade='#214858' if p>.5 else '#11675E'
    for i,x in enumerate((210,540,870)):
        central=i==1
        d.rounded_rectangle((x-119,645,x+119,1090),42,fill='#11675E' if central else shade,outline=flow if central or p<.5 else '#85A2B1',width=5)
        for j in range(22):
            dx=73*sin(1.6*j+.035*u);dy=165*cos(j*3.91+.043*u)
            d.ellipse((x+dx-5,860+dy-5,x+dx+5,860+dy+5),fill=pal['ink'] if central or p<.5 else '#85A2B1')
        label(d,x,1168,'主气室' if central else '辅助气室',42,259,pal['ink'],'mm')
    for x in (375,705):
        d.rectangle((x-50,835,x+50,880),fill='#11675E',outline=flow,width=3)
        d.rounded_rectangle((x-9,771+p*44,x+9,847+p*44),6,accent)
        d.ellipse((x-19,748+p*44,x+19,785+p*44),accent)
    label(d,540,1334,'连通容积减小' if p>.5 else '三个气室连通',56,904,accent,'mm')
