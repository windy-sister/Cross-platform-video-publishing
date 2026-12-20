"""纯二维镜头。整车、背景、机构与光照独立合成，姿态取自真实图层。"""
from PIL import Image,ImageDraw,ImageChops,ImageFilter,ImageOps,ImageColor
from math import sin,cos,pi,radians
from functools import lru_cache
import numpy as np
from layout import label,font
from director import smooth,clamp,phase,check,multiline
KINDS={'overhead','cutaway','wind','reservoir'}
VIEWS={
 'front_quarter':('前侧三分之四，镜头与前灯等高','建立车型与场景关系，表现外观和光影'),
 'rear_quarter':('后侧三分之四，完整露出尾部和一侧车身','表现尾灯、尾门及后部造型'),
 'high':('斜俯视，保留车顶和车身一侧，地面有纵深','交代环境和车辆位置，不量尺寸'),
 'top':('垂直正俯视，车头向上，光轴垂直地面，无广角畸变','路径、车位、转向、前后轴和动力分流'),
 'side':('水平正侧面，镜头与轮心等高，两轮圆形且同尺度','行驶、气流、高度、悬架、轴距与纵向剖面'),
 'front':('正前方居中，镜头水平，两侧对称','迎风面积、左右轮距、侧倾和灯组'),
 'rear':('正后方居中，镜头水平','尾灯、后轴和尾门开口'),
 'underside':('垂直仰视车辆底盘，无透视偏移，车头向上','底部防护、电池位置、结构连接'),
 'detail':('部件微距，保留固定参照','连接点与机械内部，单独生成部件，不裁参考车')}
def choose(s):
    if s.get('view'):return s['view']
    if s.get('car_view') in VIEWS:return s['car_view']
    k=s['kind']
    if k in ('drive','wind'):return 'side'
    if k in ('overhead','steering'):return 'top'
    options=[('high','斜俯 环境全景'),('front','迎风面积 侧倾 轮距 正前'),('rear','正后 尾门开口'),('underside','仰视 底盘保护'),('top','俯视 转向 掉头 车位 停车入库 四驱 差速锁 传动路径 车门开启 前后轴'),('side','侧面 纵向 侧视 剖面 减速带 悬架 行驶 气流 风阻 高度 轴距 点头 座椅 乘坐空间'),('rear_quarter','尾灯 后侧'),('detail','铰点 阀门 局部特写')]
    for t in (s.get('car_view',''),s.get('purpose',''),s.get('title','')):
        for k,words in options:
            if any(w in t for w in words.split()):return k
    return 'front_quarter'
def validate(s,i):
    k=s['kind'];mode=s.get('background_mode')
    here=f'第 {i+1} 镜'
    check(mode in (None,'ai','licensed','studio','diagram'),here+'背景类型未知')
    if mode in ('ai','licensed') or (s.get('environment') and not mode):
        check(s.get('background'),here+'未完成本期空景，请先生成或选用合适的授权背景')
    if mode=='licensed':check(s.get('background_source'),here+'请记录背景来源与授权')
    if mode in ('diagram','studio'):check(not s.get('background'),here+'程序背景与图片背景只能选一项')
    view=choose(s);check(view in VIEWS,here+'机位不明')
    if k in ('hero','drive','overhead','cutaway','wind'):
        if s.get('car_view') in VIEWS:check(view==s['car_view'],here+'机位代号不一致')
        check(view!='detail',here+'独立特写请用部件层')
    if k in ('drive','wind'):check(view=='side',here+'轮胎滚动需正侧面')
    if k=='wind':
        check(s.get('unit') in ('km/h','m/s') and 0<s['v1']<s['v2'],here+'需要同单位递增速度')
        check(len(s.get('beats',[]))==3,here+'需要三个速度与结论触发点')
    if k=='overhead':
        check(view=='top' and s.get('front_fixed') is True,here+'需要正俯视与固定前轮参照')
        check(0<=abs(s['front_deg'])<=36 and (abs(s['rear_deg'])<abs(s['front_deg']) or (s['front_deg']==0 and s['rear_deg']==0)) and 0<s['track']<s['wheelbase'],here+'转向几何不适用')
        if s.get('yaw_deg'):
            check(0<s['yaw_deg']*s['front_deg'] and abs(s['yaw_deg'])<=12 and 0<=s.get('yaw_at',0)<s['frames']-9,here+'车身航向应跟随前轮，检查起帧与方向')
        a,b,t=s['axles']
        check(0<a<b<1 and 0<t<1 and 0<=s.get('rear_at',.25)<.9,here+'请标定前轴、后轴与轮距')
    if k=='wind':
        check(0<s.get('horizon',943)<s.get('ground',1130)<1420,here+'请重新标定地平线与轮胎接地点')
    if k=='cutaway':
        check(s.get('view') in ('top','side','front','rear','underside','front_quarter','rear_quarter','high'),here+'透视镜头需指定真实车图机位')
        check(s.get('interior') and s.get('window_mask') and s.get('structure_source'),here+'缺少同机位机构层、透视区域或结构证据')
        check(0<=s['reveal'][0]<s['reveal'][1]<=s['frames'],here+'揭示时间无效')
        if 'restore' in s:check(s['reveal'][1]<=s['restore'][0]<s['restore'][1]<=s['frames'],here+'还原时段无效')
    if 'scene_push' in s:check(0<=s['scene_push']<=1,here+'推近幅度超出背景范围')
    if s.get('typography'):
        z=s['typography']
        check(z.get('align','left') in ('left','center','right'),here+'文字对齐无效')
        check(0<=z.get('subtitle_y',1590)<=1630,here+'字幕超出可读区')
def titles(d,s,u,exit_dy=0):
    z=s['typography'];pal=s['_palette'];al=z.get('align','left')
    ax={'left':'lm','right':'rm','center':'mm'}[al]
    x,y=z.get('at',[{'left':68,'right':1012,'center':540}[al],350])
    w=z.get('width',936);col=z.get('color',pal['ink'])
    intro=round((1-smooth(u/10))*12)+exit_dy
    lead=s.get('lead')
    title=s.get('result_title') if u>=(s.get('beats') or [0,0,s['frames']])[2] else None
    if lead:label(d,x,y-z.get('gap',100)+exit_dy,lead,z.get('lead_size',38),w,pal['accent'],ax)
    multiline(d,x,y+intro,title or s['title'],z.get('size',89),z.get('min_size',52),w,col,ax,4)
    if z.get('second'):multiline(d,x,y+z.get('line_gap',110)+intro,z['second'],z.get('second_size',95),56,w,pal['accent'],ax,4)
def rgb(c):return ImageColor.getrgb(c)
@lru_cache(5)
def studio_bg(a,b):
    y,x=np.mgrid[0:1920,0:1080];x=x/1080;y=y/1920
    glow=np.exp(-((x-.38)**2*3+(y-.44)**2*11))
    light=np.exp(-((x+y*.7-.52)**2*21+y*2.7))
    fine=np.random.default_rng(36).normal(0,1.9,(1920,1080))
    values=np.stack([v+glow*(w-v)+light*41+fine for v,w in zip(rgb(a),rgb(b))],axis=-1)
    return Image.fromarray(np.clip(values,0,255).astype('uint8'))
@lru_cache(24)
def falloff(upper,lower,mid=0):
    m=max(0,min(235,int(mid)))
    lut=np.interp(np.arange(1920),[0,260,600,1000,1290,1560,1919],[upper,max(m,upper*.76),max(m,18),m,max(m,42),max(m,lower*.87),lower])
    return Image.fromarray(lut.astype('uint8')[:,None]).resize((1080,1920))
SCRIM_KINDS={'charging','compare','energy','weekly','years','bill','interval','gears','steering','engine','electric','awd','suspension','layers','curve','flow','custom'}
def backdrop(s,root,f,image,u=None):
    import layout
    pal=s['_palette']
    if not s.get('background'):
        if s.get('background_mode')=='diagram':return layout.wash(pal['base'],pal['mid'],pal['base']).copy()
        return studio_bg(pal['base'],pal['mid']).copy()
    if s['kind'] in ('drive','wind') and s.get('track',1):
        from tracking import follow,camera
        from director import ramp
        travelled=ramp(s,u if u is not None else f-s.get('_frame0',0))
        orig=follow(s,root/s['background'],image,camera(s,travelled))
    else:
        orig=image(root/s['background'],False)
    amount=s.get('scene_push',0)
    if amount:
        z=1+amount*smooth((f-s.get('_frame0',0))/max(1,s['frames']-1))
        l=540*(1-1/z);t=960*(1-1/z)
        orig=orig.resize((1080,1920),Image.Resampling.BICUBIC,box=(l,t,1080-l,1920-t))
    result=orig.copy()
    top,bot=s.get('scrim',[212,228])
    mid=s.get('mid_scrim',92 if s['kind'] in SCRIM_KINDS else 0)
    result.paste(pal['base'],(0,0,1080,1920),falloff(top,bot,mid))
    return result
def glint(src,u,n):
    x=round((src.width+440)*phase({'frames':n},u)-240)
    strip=Image.new('L',src.size)
    d=ImageDraw.Draw(strip)
    for j in range(140):
        d.line((x+j,0,x+j-165,src.height),int(38*sin(pi*j/140)**2),2)
    out=src.copy()
    out.paste('#f8ffe6',(0,0,*out.size),strip);out.putalpha(src.getchannel('A'))
    return out
def shadow(im,body,x,y):
    a=body.getchannel('A')
    mask=Image.new('L',(body.width+100,body.height+100));mask.paste(a,(50,50))
    mask=mask.filter(ImageFilter.GaussianBlur(23)).point(lambda v:v*.78)
    im.paste('#00070C',(x-34,y-29,x-34+mask.width,y-29+mask.height),mask)
def cutaway(page,s,root,u,image,hide=False):
    raw=image(root/s['car'],True);inside=image(root/s['interior'],True)
    with Image.open(root/s['window_mask']) as opened:
        stencil=opened.getchannel('A') if 'A' in opened.getbands() and opened.getchannel('A').getextrema()[0]<255 else opened.convert('L')
    check(raw.size==inside.size==stencil.size,'车层、结构和透视遮罩应同画布并配准')
    check(stencil.getextrema()[0]<40 and stencil.getextrema()[1]>210,'透视遮罩需保留车身轮廓及明确的揭示区')
    w=s.get('width',420 if s['view']=='top' else 960);h=round(w*raw.height/raw.width)
    x,y=s.get('center',[540,957]);x-=w//2;y-=h//2
    check(0<=x<=1080-w and 0<=y<=1920-h,'局部透视范围超出画布')
    car=raw.resize((w,h),Image.Resampling.LANCZOS);shadow(page.im,car,x,y)
    a,b=s['reveal'];q=smooth((u-a)/(b-a))
    if 'restore' in s:
        t,r=s['restore'];q*=1-smooth((u-t)/(r-t))
    mask=ImageChops.multiply(car.getchannel('A'),stencil.resize((w,h)))
    inside=inside.resize((w,h),Image.Resampling.LANCZOS)
    composite=Image.new('RGBA',car.size,'#0A212F');composite.alpha_composite(inside)
    if s.get('wipe'):
        line=np.clip((q*(h+70)-np.arange(h))/70,0,1)
        mask=ImageChops.multiply(mask,Image.fromarray(np.uint8(255*line[:,None])).resize((w,h)))
    else:mask=mask.point(lambda v:round(v*q))
    body=Image.composite(composite,car,mask);body.putalpha(car.getchannel('A'))
    page.im.paste(body,(x,y),body)
def path(d,x,y,theta,color,len_px=156):
    a=radians(theta);dx=-sin(a);dy=-cos(a)
    end=(x+len_px*dx,y+len_px*dy)
    d.line([(x,y),end],color,5)
    d.polygon([end]+[(end[0]-dx*24+dy*i,end[1]-dy*24-dx*i) for i in (-10,10)],color)
@lru_cache(128)
def tread(width,height,color):
    v=Image.new('RGBA',(width+8,height+8));d=ImageDraw.Draw(v)
    d.rounded_rectangle((4,4,width+3,height+3),radius=12,fill='#10191E',outline=color,width=3)
    for xx in range(10,width-5,7):d.line((xx,12,xx,height-5),'#60727C',2)
    for yy in range(12,height-5,12):
        d.line((8,yy,width//2,yy+5,width,yy),'#364750',4)
    return v
def overhead(page,s,root,u,image,hide):
    from motion import steering_state
    raw=image(root/s['car'],True)
    h=s.get('height',640);w=round(h*raw.width/raw.height)
    cx,cy=s.get('center',[540,962]);x=cx-w//2;y=cy-h//2
    car=raw.resize((w,h),Image.Resampling.LANCZOS)
    layer=Image.new('RGBA',page.im.size)
    pal=s['_palette'];mint=pal['flow'];gold=pal['accent'];ink=pal['ink']
    art=Image.new('RGBA',car.size);d=ImageDraw.Draw(art)
    a,b,t=s['axles'];xf,xr=round(h*a),round(h*b);dx=w*t/2
    p=phase(s,u);open_=smooth((u-s.get('open_at',10))/22)
    shift=smooth((p-s.get('rear_at',.25))/.24)
    fa,ba=s['front_deg'],s['rear_deg']*shift
    center,angles=steering_state(fa,ba,s['wheelbase'],s['track'],1)
    mask=Image.new('L',car.size)
    win_h=max(46,round(h*.095))
    for j,(ax,c) in enumerate(((xf,mint),(xr,gold))):
        ImageDraw.Draw(mask).rounded_rectangle((-5,ax-win_h,w+4,ax+win_h),22,255)
        d.rectangle((25,ax-9,w-25,ax+9),'#182F38',outline='#93A2AD',width=3)
        d.line((25,ax,w-25,ax),c,3)
        d.rounded_rectangle((w//2-42,ax-25,w//2+42,ax+25),11,'#243C43',c,3)
        d.line((w//2-26,ax,w//2+26,ax),c,5)
    tint=Image.new('RGBA',car.size,'#051B24')
    mask=ImageChops.multiply(mask.filter(ImageFilter.GaussianBlur(15)),car.getchannel('A'))
    body=Image.composite(tint,car,mask.point(lambda v:round(v*.86*open_)))
    body.putalpha(car.getchannel('A'))
    art.putalpha(art.getchannel('A').point(lambda v:v*open_))
    body.alpha_composite(art)
    layer.alpha_composite(body,(x,y))
    lines=Image.new('RGBA',page.im.size);d=ImageDraw.Draw(lines)
    for j,theta in enumerate(angles):
        xx=cx+round((-1 if not j%2 else 1)*dx);yy=y+(xf if j<2 else xr);c=mint if j<2 else gold
        radius=round(h*.067)
        tile=tread(round(radius*.77),radius*2,c).rotate(theta,resample=Image.Resampling.BICUBIC,expand=True)
        lines.alpha_composite(tile,(xx-tile.width//2,yy-tile.height//2))
        d.line((xx,yy-radius-3,xx,yy-radius-78),'#81919D',3)
        path(d,xx,yy,theta,c,radius+80)
        if u>=s.get('open_at',10)+20:
            t=radius*.32+(u%27)/27*(radius+45)
            px=xx-t*sin(radians(theta));py=yy-t*cos(radians(theta))
            d.ellipse((px-5,py-5,px+5,py+5),pal['ink'])
    lines.putalpha(lines.getchannel('A').point(lambda v:v*open_))
    layer.alpha_composite(lines)
    # 纵向跟拍示意。以前后轴侧向速度的零点为参考，车头和车尾向两边分开。
    yaw=0;axis=cy
    if s.get('yaw_deg') and center:
        axis=y+xr-center[1]*(xr-xf)/s['wheelbase']
        start=s.get('yaw_at',round(.55*s['frames']))
        yaw=s['yaw_deg']*smooth((u-start)/max(1,s['frames']-start-9))
        if yaw:
            layer=layer.rotate(yaw,Image.Resampling.BICUBIC,center=(cx,axis))

    region=layer.getbbox()
    if region:
        shadow(page.im,layer.crop(region),region[0],region[1])
    page.im.paste(layer,(0,0),layer)
    if not hide and s.get('show_angles',True):
        for j,(ax,c,angle,name) in enumerate(((xf,mint,fa,'前轮等效角'),(xr,gold,ba,'后轮等效角'))):
            if u<(5 if not j else 28):continue
            local_x=dx+44 if j else -dx-44
            yy=y+ax+(30 if j else 0)-local_x*sin(radians(yaw))
            xx=cx+local_x*cos(radians(yaw))
            xx+=(yy-axis)*sin(radians(yaw))
            edge=807 if j else 212
            page.d.line((xx,yy,edge,yy),c,3)
            page.d.ellipse((edge-5,yy-5,edge+5,yy+5),c)
            tx=884 if j else 157
            label(page.d,tx,yy-49,name,32,189,ink,'mm')
            label(page.d,tx,yy+49,'0°' if abs(angle)<.05 else f'{angle:+.1f}°',56,190,c,'mm',num=True)


def wind(page,s,root,u,image,hide):
    from director import ramp,vehicle
    pal=s['_palette'];gold=pal['accent'];cold=pal['flow'];light=pal['ink']
    import visual_intent
    layout=s.get('wind_layout','flow')
    a,b,c=s['beats'];p=smooth((u-b)/max(1,c-b-12));dist=ramp(s,u)
    travel=dist*.042 if layout=='bars' else visual_intent.airflow_phase(s,u)
    ground=s.get('ground',1130)
    vehicle(page,dict(s,ground=ground,road=not s.get("background") and s.get("road",True)),root,u,image)
    # 示意流线以车宽和车身高度为基准，不代表 CFD 或实测速度。
    v=Image.new('RGBA',page.im.size);d=ImageDraw.Draw(v)
    z=s.get('width',890);raw=image(root/s['car'],True);roof=ground-z*raw.height/raw.width
    for j in range(7):
        points=[]
        for x in range(-20,1110,6):
            y=roof-40-j*31+(.24*z/(1+np.exp(-(x-862)/85))+.17*z/(1+np.exp((x-55)/37)))*(1-j*.088)
            points.append((x,y))
        if layout!='bars':
            d.line(points, (8,28,42,round(84*smooth(u/16))),5)
        d.line(points,(*rgb('#E7FBFF'),round((100+35*p)*smooth(u/16))),2)
        for k in range(3):
            n=round(230-(travel+j*16+k*77)%230)
            if n<len(points)-4:
                d.line(points[n:n+15],(*rgb(light),round(220*smooth(u/16))),3 if layout=='bars' else 5)
                x,y=points[n];d.ellipse((x-4,y-4,x+4,y+4),fill=(*rgb(light),round(221*smooth(u/16))))
    page.im.paste(v,(0,0),v)
    if hide:return
    if layout=='flow':
        return
    if layout=='compare':
        visual_intent.readout(page,s,u)
        return
    # 两根线性标尺保留相同零点和单位
    ratio=(s['v2']/s['v1'])**2
    for i,t in enumerate((a,b)):
        if u<t:continue
        color=(cold,gold)[i];y=1281+110*i
        label(page.d,72,y,f"{s['v2' if i else 'v1']:g} {s['unit']}",40,245,light)
        page.d.rounded_rectangle((340,y-11,790,y+11),8,'#3E515D')
        progress=smooth((u-t)/max(1,((c-b) if i else min(20,b-a))))
        x=340+450*(1 if i else 1/ratio)*progress
        if x>340:page.d.rounded_rectangle((340,y-11,x,y+11),8,color)
        if not i or u>=c:
            label(page.d,1000,y,f'{ratio if i else 1:.3g} 倍',56,192,color,'rm')
    if u>=a:label(page.d,72,1187,'相同条件下的空气阻力',34,770,light)
@lru_cache(14)
def metal(w,h,brass=False):
    y,x=np.mgrid[0:h,0:w]
    x=x/max(1,w-1)
    stops=[0,.035,.09,.16,.24,.43,.54,.64,.79,.91,1]
    lum=np.interp(x,stops,[.08,.62,.32,.75,1,.34,.18,.45,.8,.28,.05])
    lum+=np.random.default_rng(12).normal(0,.014,(h,w))
    a=np.stack([lum*ch for ch in ((255,194,111) if brass else (191,216,220))],axis=-1)
    return Image.fromarray(np.uint8(np.clip(a,0,255)))
def rod(im,x,y,w,h,brass=False,rounding=4):
    w,h=round(w),round(h);m=Image.new('L',(w,h))
    ImageDraw.Draw(m).rounded_rectangle((0,0,w-1,h-1),rounding,255)
    im.paste(metal(w,h,brass),(round(x-w/2),round(y)),m)
def reservoir(page,s,root,u,image,hide):
    im=page.im;d=page.d;pal=s['_palette'];flow=pal['flow'];gold=pal['accent'];ink=pal['ink']
    closed=smooth((u-s.get('valves_at',s['frames']//2))/12)
    if s.get('mechanism'):
        layer=image(root/s['mechanism'],True)
        check(layer.size==im.size,'外壳材质须与机构同画布')
        im.paste(layer,(0,0),layer)
    for i,x in enumerate((246,540,834)):
        main=i==1;top=606 if main else 705;bottom=1226 if main else 1156
        w=231 if main else 181
        rod(im,x,top-36,w-95,61,True)
        rod(im,x,top,w,bottom-top,False,32)
        for j in (top+38,bottom-55):
            rod(im,x,j,w+16,22,False)
            d.line((x-w//2,j+21,x+w//2,j+21),'#0A1B24',3)
        left=x-w//2+16;right=x+w//2-16
        c=1 if main else 1-closed
        col=tuple(round(v*(.23+.77*c)) for v in rgb(flow))
        d.rounded_rectangle((left,top+69,right,bottom-68),16,'#04141A',outline=col,width=3)
        for j in range(1,7):
            d.line((right-14,top+80+j*42,right-35,top+80+j*42),col,2)
        for j in range(37 if main else 21):
            m=x+sin(j*37.2+u*.022)*(w/2-39)
            n=top+92+(bottom-top-183)*(.5+.495*cos(j*6.73+u*.027))
            r=3+j%4
            d.ellipse((m-r,n-r,m+r,n+r),col)
        if not hide:label(d,x,bottom+75,'主气室' if main else '辅助气室',38,201,ink if main or closed<.6 else '#C1C8C7','mm')
    for x in (381,699):
        d.rounded_rectangle((x-86,900,x+86,970),8,'#142933','#93A4A5',4)
        d.line((x-80,935,x+80,935),'#194E54',32)
        if closed<.8:
            for j in range(4):
                xx=x-71+(j*37+u*2)%148
                d.ellipse((xx-4,931,xx+4,939),flow)
        rod(im,x,773,37,118+72*closed,True)
        rod(im,x,724,66,69,False)
        rod(im,x,833+72*closed,54,59,True)
        d.rounded_rectangle((x-26,694,x+26,718),9,gold if closed>.5 else flow)
    if not hide:
        title='双阀关闭' if closed>.5 else '三室连通'
        label(d,540,1418,title,58,545,gold if closed>.5 else flow,'mm')
def paint(page,s,root,u,image,hide):
    fn={'overhead':overhead,'wind':wind,'cutaway':cutaway,'reservoir':reservoir}[s['kind']]
    fn(page,s,root,min(s['frames']-1,max(0,u)),image,hide)
