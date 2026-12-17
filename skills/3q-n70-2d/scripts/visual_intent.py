"""036 chart-free wind readouts and part callouts. All times are shot-local frames."""
from math import isfinite
from layout import label, font

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def point(value, left, right, top, bottom):
    return (isinstance(value, list) and len(value)==2 and
            all(type(x) in (int,float) and isfinite(x) for x in value) and
            left<=value[0]<=right and top<=value[1]<=bottom)

def validate(s, index):
    where=f'第 {index+1} 镜'
    if s['kind']=='wind':
        style=s.get('wind_layout','flow')
        require(style in ('flow','compare','bars'),where+' 风阻排版应选 flow、compare 或 bars')
        require(all(type(s.get(k)) in (float,int) and isfinite(s[k]) for k in ('v1','v2'))
                and 0<s['v1']<s['v2'],where+' 请填写两档递增的相对风速')
        require(s.get('air_state','low') in ('low','high') and ('air_state' not in s or style=='flow'),
                where+' 单档气流用 flow 和 low 或 high')
        if style=='compare':
            require(s.get('ground',1130)<=1260,where+' 读数与车轮重叠，调整构图或用 flow 单独表现气流')
            require(s.get('air_order','low-high') in ('low-high','high-low'),where+' 两档风速的先后顺序有误')
        elif 'air_order' in s:
            raise ValueError(where+' air_order 只用于 compare')
    else:
        require(not any(k in s for k in ('wind_layout','air_state','air_order')),where+' 气流参数只适用于 wind')
    if 'part_notes' not in s:
        return
    require(s['kind']=='drive' and isinstance(s['part_notes'],list),where+' 部位标注应放在 drive 的 part_notes 数组中')
    for part in s['part_notes']:
        require(isinstance(part,dict) and isinstance(part.get('text'),str) and part['text'].strip(),
                where+' 部位标注缺少文字')
        require(point(part.get('pin'),0,1,0,1) and point(part.get('at'),64,1016,460,1450),
                where+' pin 使用车图归一化坐标，at 使用画面安全区内像素坐标')
        a,b=part.get('start',0),part.get('end',s['frames'])
        require(type(a)==type(b)==int and 0<=a<b<=s['frames'],where+' 部位标注时间越界')

def speeds(s):
    pair=(s['v1'],s['v2'])
    return pair[::-1] if s.get('air_order')=='high-low' else pair

def airflow_phase(s,u):
    """Integrate air travel separately from distance along the road."""
    v,w=speeds(s)
    if s.get('wind_layout','flow')=='flow':
        v=w if s.get('air_state')=='high' else v
        w=v
    change=s['beats'][1]
    # 80 km/h corresponds to 32 samples per second on the schematic flow path.
    travelled=min(u,change)*v+max(0,u-change)*w
    return travelled*(3.6 if s['unit']=='m/s' else 1)*32/(80*24)

def readout(page,s,u):
    a,b,c=s['beats']
    if u<a:
        return
    pal=s['_palette']
    pair=speeds(s)
    v=pair[int(u>=b)]
    ink=pal['ink']
    accent=pal['accent'] if v==s['v2'] else pal['flow']
    # A value and its unit share one fixed baseline throughout both conditions.
    label(page.d,72,1338,'相对风速',44,276,ink)
    label(page.d,72,1424,f'{v:g}',102,215,accent,num=True)
    label(page.d,300,1438,s['unit'],44,178,ink,num=True)
    if u>=c:
        label(page.d,1006,1338,'高风速阻力 / 低风速阻力',34,410,ink,'rm')
        label(page.d,1006,1424,f"{(s['v2']/s['v1'])**2:.3g} 倍",75,375,pal['accent'],'rm')

def callouts(page,s,u,left,top,width,height):
    """Track each measured anchor in the translated and scaled vehicle layer."""
    if getattr(page.d,'_hide_labels',False):
        return
    for note in s.get('part_notes',[]):
        a,b=note.get('start',0),note.get('end',s['frames'])
        if not a<=u<b:
            continue
        px,py=note['pin']
        x,y=round(left+width*px),round(top+height*py)
        require(0<=x<1080 and 0<=y<1920,'部位标注已出画，缩短时段或重新标定跟拍位置')
        ex,ey=note['at']
        ink=s['_palette']['ink']
        color=s['_palette']['accent']
        p=min(1,(u-a+1)/min(8,b-a))
        line=(x,y,x+(ex-x)*p,y+(ey-y)*p)
        page.d.line(line,'#172834',7)
        page.d.line(line,color,4)
        page.d.ellipse((x-8,y-8,x+8,y+8),color)
        if p==1:
            align='lm' if ex<540 else 'rm'
            ty=ey+(-37 if ey<y else 37)
            # Contrast follows the area behind the text, not just the color of the scene.
            w=min(425,round(font(49).getlength(note['text'])))
            x0=ex if align=='lm' else ex-w
            luma=page.im.crop((x0,ty-26,x0+w,ty+26)).convert('L').resize((1,1)).getpixel((0,0))
            label(page.d,ex,ty,note['text'],49,425,'#071923' if luma>145 else '#FFFFFF',align)

def review(shots):
    """Flag review points without treating an intentional diagram as an error."""
    hints=[]
    run=[]
    for i,s in enumerate(shots,1):
        k=s['kind']
        if k in ('wind','drive','overhead','cutaway','layers'):
            missing=[key for key in ('purpose','fixed','action','next_subject') if not str(s.get(key) or '').strip()]
            if missing:
                hints.append([i,'分镜意图待补充',missing])
        if k in ('wind','drive') and any(t.get('kind')=='arrow' for t in s.get('layers',[])):
            hints.append([i,'复看箭头指向。是风向、车速还是受力？是否有清晰的起点和参照？'])
        if k=='wind' and s.get('wind_layout')=='bars':
            hints.append([i,'确认本期需要标尺而且已给出比较条件'])
        if k=='layers' and not s.get('background'):
            run.append(i)
        else:
            run=[]
        if len(run)==3:
            hints.append([i,'连续图层镜头从第 %d 镜开始，检查是否需要回到实物或保留同一参照'%run[0]])
    return hints
