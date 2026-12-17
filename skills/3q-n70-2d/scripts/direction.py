"""跨题复用精修片绘制方法。f 为全片帧，u 为镜内帧。"""
from math import ceil,isclose,pi,sin
import layout,director
from PIL import Image
from layout import Page,font
import film as a
from film import v,e,clamp,box,txt,note,line,dot,tint,glow,wire,Y,G,K,W
def stage(kind):
    if kind in ('hero',):return 'lake'
    if kind in ('bill','interval'):return 'plain'
    if kind in ('years','route'):return 'coast' if kind=='years' else 'plain'
    if kind in ('compare','charging','weekly'):return 'station'
    if kind=='energy':return 'lab'
    return 'bench'

def check_shot(s,old,check,num):
    k=s['kind'];n=s['frames']
    if 'anchors' in s:raise ValueError('请先用 storyboard.py 将 anchors 转成 beats')
    if k=='weekly':
        check(all(num(s.get(j)) and s[j]>=0 for j in ['oil','power','annual_value']) and type(s.get('weeks'))==int and 1<=s['weeks']<=52,'需要两项非负周费用和 1–52 周')
        check(isclose((s['oil']-s['power'])*s['weeks'],s['annual_value'],abs_tol=1e-6),'周差额乘周数应等于年节省')
    if k=='energy':
        check(s.get('source') in ('oil','power') and all(num(s.get(j)) and s[j]>0 for j in ('rate','usage')),'能源种类、百公里用量、单价缺失')
    if k=='route':
        check(isinstance(s.get('days'),str) and len(s['days'])==7 and set(s['days'])<={'1','0'} and type(s.get('calendar'))==int and 0<=s['calendar']<n and s.get('value') and s.get('caption') and len(s.get('stops',['家','公司']))==2,'地图需要数值、口径、七天补能标记与日历起帧')
    if s.get('transition')=='account' and old and old['kind']=='weekly':
        check(k=='years' and old['annual_value']==s['annual'] and s['annual']>0,'跨镜年节省不一致或非正')
    if k=='compare' and 'prices' in s:check(len(s['prices'])==2 and all(isinstance(x,str) for x in s['prices']),'两个价格须带单位')
    if 'drive' in s:check(k in ('engine','electric','awd') and len(s['drive'])==3 and all(type(t)==int for t in s['drive']) and 0<=s['drive'][0]<s['drive'][1]<s['drive'][2]<n,'drive 指定传动开始、第二级开始、完成三帧')
    if s.get('transition','cut')!='cut':
        check(old['frames']>=16 and n>=16,'转场前后需至少 16 帧')
    if k=='hero' and 'contacts' in s:check(all(0<=x<=1 and -150<=y<=50 for x,y in s['contacts']),'接地点范围错误')

def marks(s):
    n=s['frames']
    return s.get('beats',[0,round(.33*n),round(.66*n)])
def number(n):return format(n,',.12g')

def resolve_color(c,fallback):
    if not isinstance(c,str) or not c.strip():return fallback
    low=c.strip().lower()
    if low in ('mint','green','cyan','g'):return G
    if low in ('gold','amber','orange','yellow','y'):return Y
    if low in ('white','w'):return W
    return c.strip()

def compare(s,u):
    rows=s['rows'];unit=s['unit'];mx=max(r[1] for r in rows)
    battery=unit.lower() in ('kwh','度','度电')
    t=marks(s)
    raw_cols=s.get('colors')
    cols=[resolve_color(raw_cols[0],G),resolve_color(raw_cols[1],Y)] if isinstance(raw_cols,list) and len(raw_cols)==2 else [G,Y]
    for j,((name,value),c) in enumerate(zip(rows,cols)):
        y=605+j*380
        p=e((u-t[j])/min(20,t[j+1]-t[j]))
        txt(91,y,name,62,c,185,'lm')
        if u>=t[j]:
            if 'prices' in s:txt(294,y+4,s['prices'][j],40,W,373,'lm')
            txt(980,y,f'{value:g} {unit}',57,W,302 if 'prices' in s else 500,'rm')
        if battery and value/mx>.22:
            count=max(1,round(s.get('cells',19)*value/mx))
            a.gauge(91,y+78,855*value/mx,166,count,p,c if u>=t[j] else a.L)
        else:
            box(91,y+78,855,140,K,18,a.L,3)
            for h in range(44):
                xx=107+18.75*h
                box(xx,y+94,13,108,a.L,4)
                fill=clamp(value/mx*44*p-h)
                if fill:box(xx,y+94,max(1,13*fill),108,c,3)
    if u>=t[2]:
        p=e((u-t[2])/12)
        x=91+round(855*min(r[1] for r in rows)/mx)
        line([(x,922),(x,893),(x+(946-x)*p,893),(x+(946-x)*p,922)],Y,4)
        if p>.6:txt(min(860,(x+946)//2+4),854,f"{rows[1][1]-rows[0][1]:+g} {unit}",41,Y,326)
        if s.get('summary'):note(s['summary'])

def energy(s,u):
    oil=s['source']=='oil';x=269 if oil else 811;side=1 if oil else -1;c=Y if oil else G
    a1,b,c1=marks(s)
    unit='L' if oil else 'kWh'
    value=f"{s['usage']:g} {unit}";p=e((u-a1+5)/12)
    box(x-145,611,290,531,K,36,c,5);box(x-113,673,226,134,c,13)
    reading=value if u>=a1 else '—'
    if font(51,True).getlength(reading)>213:raise ValueError('请缩短百公里用量读数')
    a.d.text((x,740),reading,font=font(51,True),anchor='mm',fill=K)
    if oil:v.drop(x,969,83,c)
    else:v.bolt(x,969,83,c)
    box(x-168,1132,336,39,c,10)
    wire([(x+145*side,765),(x+206*side,826),(x+206*side,1093),(x+289*side,1093),(x+289*side,910)],c,p)
    h=x+side*494
    txt(h,684,'每升油' if oil else '每度电',47)
    txt(h,817,f"{s['rate']:g} 元" if u>=b else '？',109,c,463)
    txt(h,992,s.get('metric','百公里用量'),44,W,412)
    if u>=a1:txt(h,1074,value+' / 100 km',36,c,344)
    if u>=b:
        expr=f"{s['usage']:g} × {s['rate']:g}"
        if u>=c1:expr+=' = '+number(s['usage']*s['rate'])+' 元'
        txt(540,1306,expr,78,c)
    if s.get('summary'):note(s['summary'])

def weekly(s,u):
    t,b,end=marks(s);w=s['weeks'];delta=s['oil']-s['power']
    if u>=t:
        txt(540,616,f"{s['oil']:g} 元  −  {s['power']:g} 元",69)
        txt(540,767,f'{delta:g} 元 / 周',94,G)
    for j in range(w):
        p=e((u-(b-5+j*(end-b+2.5)/w))/5)
        box(90+j%10*91,918+j//10*(57 if w<=50 else 50),78,41,tint('#25434D',Y,p),7)
    if u<end:txt(540,1310,'每格代表一周' if u<b else f'{delta:g} × {w} 周',66,Y)
    if s.get('summary'):note(s['summary'])

def years(s,u):
    start,b,end=marks(s);price=s['price'];annual=s['annual']
    if annual<=0:
        txt(540,845,'仅靠这项节省无法回收差价',72,Y)
        return
    if u<start:return
    ratio=price/annual
    if u>=b:txt(338,632,number(price)+' 元  ÷',67,W,464)
    p=e((u-b)/(end-b))
    if ratio<=30:
        count=ceil(ratio)
        for k in range(count):
            x=143+159*(k%6);y=792+(k//6)*(123 if count<=24 else 99)
            r=53 if count<=24 else 45
            fill=clamp(ratio*p-k)
            z=e((u-start-k*min(.56,(b-start)/count))/9)
            dot(x,y,r*z,'#22414A')
            if fill>0:
                a.d.pieslice((x-r,y-r,x+r,y+r),-90,-90+360*fill,G)
            if 0<fill<1:dot(x,y,36,K)
            if z>.5:a.d.text((x,y),str(k+1),font=font(39,True),anchor='mm',fill=K if fill==1 else W)
    else:txt(540,943,'回收期超过 30 年' if u>=end else '差价 ÷ 年节省',64,G)
    answer=f'约 {ratio:,.1f} 年' if ratio>=.1 else '不到 0.1 年'
    txt(540,1316,('每格代表一年' if ratio<=30 else '') if u<end else answer,83,Y)
    if s.get('summary'):note(s['summary'])

def paint(page,s,root,f,u,image,hide):
    k=s['kind'];n=s['frames']
    a.F=v.f=f;a.I=v.i=0
    a.scene_angle=director.spin(s,u)
    a.bind(page.im);a.d._hide_labels=hide
    if s.get('_handoff'):return True
    if k=='hero':
        pic=image(root/s['car'],True)
        p=e((u-s.get('delay',0))/max(1,n-s.get('delay',0)))
        import studio
        vertical=studio.choose(s) in ('top','underside')
        width=round(s.get('width',353 if vertical else 902)+s.get('zoom',24 if vertical else 112)*e(p))
        if width>1080 or width<=0 or width*pic.height/pic.width>(1090 if vertical else 810):raise ValueError('请校准车图宽度和透明边界')
        if 'door' in s:raise ValueError('开门请用独立 part 图层标定铰点')
        fade=s.get('fade_out')
        if fade:
            pic=pic.copy()
            alpha=1-director.smooth((u-fade[0])/max(1,fade[1]-fade[0]))
            pic.putalpha(pic.getchannel('A').point(lambda v:round(v*alpha)))
        if s.get('glint'):pic=studio.glint(pic,u,n)
        if vertical:
            h=round(pic.height*width/pic.width);mid=s.get('center',[s.get('x',540),962])
            x,y=mid[0]-width//2,mid[1]-h//2
            pic=pic.resize((width,h),Image.Resampling.LANCZOS)
            if studio.choose(s)=='top':studio.shadow(page.im,pic,x,y)
            page.im.paste(pic,(x,y),pic)
        else:v.parked(width,s.get('ground',1405),x=s.get('x',540),pic=pic,contacts=s.get('contacts',[]))
        p=e((u-s.get('accent',9))/12)
        if p and s.get('tag'):
            line([(68,600),(68+p*72,600)],G,6)
            if p>.45:txt(165,597+16*(1-p),s['tag'],45,W,835,'lm')
    elif k in ('engine','electric','awd'):
        i={'engine':5,'electric':6,'awd':24}[k]
        a.I=v.i=i
        t,b,c=s.get('drive',{'engine':(12,29,41),'electric':(24,38,56),'awd':(24,34,54)}[k])
        if 'drive' not in s and c>=n:
            t,b,c=[x*(n-1)/max(1,c) for x in (t,b,c)]
        action=[e((u-t)/max(1,(c-b if k=='awd' else b-t))),e((u-b)/max(1,c-b))]
        if k=='awd':a.chassis(action)
        else:a.power(i,action)
    elif k=='suspension':
        a.F=2736+71*u/max(1,n-1);a.suspension()
    elif k=='route':
        v.p=e(u/n);a.route(10,dict(s,elapsed=u))
    elif k=='compare':compare(s,u)
    elif k=='energy':energy(s,u)
    elif k=='weekly':weekly(s,u)
    elif k=='years':years(s,u)
    else:return False
    return True

def heading(img,s,u,i):
    k=s['kind']
    a.bind(img)
    lead=s.get('lead') or s.get('detail') or ''
    main=s['title'];t=0
    if s.get('result_title') and u>=marks(s)[2]:main=s['result_title'];t=marks(s)[2]
    mech=k in ('engine','electric','awd','steering','suspension','gears','charging','energy','curve','flow')
    a.I=5 if mech else 20 if k in ('bill','weekly','years') else 1
    color=G if k in ('electric','steering','charging','curve') or s.get('source')=='power' else Y
    shift=0 if i==0 and k=='hero' else round(22*(1-e((u-t)/9)))
    if lead:a.draw_title(lead,main,color,k=='hero',shift_px=shift)
    else:txt(540 if a.I==20 else 64,363+shift,main,94,color,949,'mm' if a.I==20 else 'lm')

def compose(plan,root,subs,i,start,u,draw):
    shots=plan['shots'];s=shots[i];f=start+u
    offset=0
    # 转场中心和字幕切点重合。前半段已出现下个主体，两个机构共享绝对时间。
    for j in (i,i+1):
        if j<=0 or j>=len(shots):continue
        new=shots[j];key=new.get('transition','cut')
        if key=='cut':continue
        w=new.get('transition_frames',10);half=w//2
        offset=u if i==j else u-s['frames']
        if key=='account' and shots[j-1]['kind']=='weekly':
            if not -max(half,6)<=offset<max(9,w-half):continue
            left=draw(dict(shots[j-1],_handoff=True),root,f,0,True)
            right=draw(dict(new,_handoff=True),root,f,0,True)
            img=a.join_layers(left,right,e((offset+half)/w),key)
            break
        if not -half<=offset<w-half:continue
        old=shots[j-1];p=e((offset+half)/w)
        if key=='account':
            img=draw(new if offset>=0 else old,root,f,offset if offset>=0 else old['frames']+offset,True)
        else:
            # 两个遮罩互斥，单独跟踪各自的文字边界，避免隐藏层被当作重叠。
            trace=layout.TRACE
            try:
                if offset>=0:layout.TRACE=None
                left=draw(old,root,f,old['frames']+offset,offset>=0 and key!='hub')
                layout.TRACE=trace if offset>=0 else None
                right=draw(new,root,f,offset,offset<0 and key!='hub')
            finally:layout.TRACE=trace
            if key=='hub':
                from vehicle_link import reveal
                img=a.join_layers(left,right,p,key,reveal(old,new,offset,root))
            else:img=director.transition(left,right,p,new) if key in director.CUTS else a.join_layers(left,right,p,key)
        break
    else:img=draw(s,root,f,u,False)
    director.heading(img,s,u,i)
    director.carry(img,shots,i,u)
    a.bind(img)
    k=s['kind'];n=s['frames']
    if k=='weekly' and u>=marks(s)[2]:
        linked=i+1<len(shots) and shots[i+1].get('transition')=='account'
        a.carry(s['annual_value'],e((u-n+6)/15) if linked else 0)
    if k=='years' and s['annual']>0:
        if s.get('transition')=='account':
            if shots[i-1]['kind']=='bill' and u<9:
                p=e(u/9);txt(756,1250-618*p,number(s['annual'])+' 元/年',65,Y,487)
            else:a.carry(s['annual'],e((u+6)/15))
        else:a.carry(s['annual'],1)
    page=Page(s.get('section') or plan.get('section') or plan.get('topic') or '',img)
    text=s.get('subtitle','')
    for cue in s.get('cues',[]):
        if cue['start']<=u<cue['end']:text=cue['text']
    return page.finish(text if subs else '',s.get('note',''),first_ai=director.ai_now(plan,i,f),adaptive=True,subtitle_y=s.get("typography",{}).get("subtitle_y",1590))
