"""036 双画幅封面。先按定稿写需求，再用本期合格素材排版。不会联网或发送文件。"""
from pathlib import Path
import argparse, json, hashlib, math
from PIL import Image, ImageDraw, ImageOps, ImageFilter, ImageChops, ImageColor
from layout import brand, font
from director import sample_hashes

ROOT=Path(__file__).resolve().parents[1]
TYPES=json.loads((ROOT/'references/covers/directions.json').read_text(encoding='utf-8-sig'))
SIZES={'portrait':(1200,1600),'landscape':(1600,1200)}
FILES={'portrait':'封面_3-4.png','landscape':'封面_4-3.png'}
POSITIONS={'portrait':'主体完整置于中下部，上方四成留暗部排字，轮胎落地，四周留背景',
           'landscape':'主体偏右下，左上方多留低反差空间，车头向画面内侧，不切断车灯和轮心'}
def check(cond,msg):
    if not cond:raise ValueError(msg)
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,obj):p.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def text(d,k):
    v=d.get(k)
    check(isinstance(v,str) and v.strip() and '\n' not in v,'缺少单行字段 '+k)
    return v.strip()
def directions(plan):
    key=text(plan,'type')
    check(key in TYPES,'请按封面手册选择 A 至 F 的一种方向')
    rows=plan.get('lines')
    check(isinstance(rows,list) and len(rows) in (1,2) and all(isinstance(r,str) and r.strip() and '\n' not in r for r in rows),'主标题用一行或两行')
    for k in ('topic','basis','subject','scene'):text(plan,k)
    d=TYPES[key];result={}
    for kind,wh in SIZES.items():
        ed=plan.get(kind,{})
        mode=ed.get('mode','photo')
        check(mode in ('photo','layers','detail'),'选择 photo、layers 或 detail')
        view=ed.get('view') or d['view'];where=ed.get('space') or POSITIONS[kind]
        ratio='3:4' if kind=='portrait' else '4:3'
        style=plan.get('light','单一主光，暗部保留纹理，轮胎接地点有接触影，漆面反射呼应现场')
        common=f"{ratio}，{where}。{style}。{plan['scene']}。{d['action']}。无主持人、无标题、无角标、无水印。"
        vehicle=f"实际附入同款第三方实拍，仅参考外形与配置，独立重绘{plan['subject']}，{view}。核对车灯、轮毂和前后悬，牌面可见时只写3Q智能。"
        if mode=='layers':
            prompts=[f'{ratio} 无车空景，{plan["scene"]}。{where}。{style}。清空车辆、预画投影、文字和人物。',vehicle+style+'。完整单车透明层，保留四周余量，无地面、无文字角标。']
        elif mode=='detail':
            prompts=[f"仅表现{plan['subject']}的部件，{view}，按已核结构依据绘制，画面无整车。"+common]
        else:prompts=[vehicle+common]
        result[kind]=dict(size=wh,view=view,mode=mode,space=where,prompts=prompts,output=FILES[kind])
        if key=='C' or mode=='detail':
            result[kind]['structure_source']=text(ed,'structure_source')
    return result

def asset(root,name,allow_alpha=False):
    p=(root/name).resolve()
    check(p.is_file(),f'找不到素材 {name}')
    digest=sha(p)
    check(bytes.fromhex(digest) not in sample_hashes(),'历史案例只供观察，禁止用作本期输入')
    with Image.open(p) as src:
        im=ImageOps.exif_transpose(src).convert('RGBA')
        if not allow_alpha:check(im.getchannel('A').getextrema()==(255,255),'底图应完整不透明')
    return im,digest
def background(root,plan,kind,spec):
    ed=plan[kind];mode=spec['mode'];size=SIZES[kind]
    raw,digest=asset(root,text(ed,'base'))
    check(abs(raw.width/raw.height/(size[0]/size[1])-1)<.015,kind+' 底图比例不符，请按对应画幅重新构图')
    proof={k:text(ed,k) for k in ('source','prompt')}
    proof.update(base=ed['base'],sha256=digest,mode=mode,view=spec['view'],original_size=raw.size)
    if ed.get('generation_id'):proof['generation_id']=ed['generation_id']
    if mode=='photo':
        from car_generation import copied,scaled_copy
        ref,refhash=asset(root,text(ed,'reference'),True)
        check(refhash!=digest and not copied(ref,raw) and not scaled_copy(ref,raw),'疑似原照、去背或裁图，须按指定画幅重新生成')
        proof.update(reference=ed['reference'],reference_sha256=refhash,generation_id=text(ed,'generation_id'))
    if 'structure_source' in spec:proof['structure_source']=text(ed,'structure_source')
    im=ImageOps.fit(raw.convert('RGB'),size,method=Image.Resampling.LANCZOS)
    if raw.width<size[0] or raw.height<size[1]:proof['resolution_note']='底图发生放大，请检查细节。'
    base_pixels=hashlib.sha256(im.tobytes()).hexdigest()
    if mode=='layers':
        from car_generation import verify
        verify({'shots':[dict(kind='hero',car=text(ed,'car'),car_record=text(ed,'car_record'),car_view=text(ed,'view'))]},root)
        car,h=asset(root,ed['car'],True)
        record=read(root/ed['car_record'])
        cx,ground,frac=ed.get('place',[.5,.89,.91] if kind=='portrait' else [.59,.89,.78])
        check(0<frac<=1 and 0<cx<1 and 0<ground<=1,'检查放置参数')
        w=round(frac*size[0]);height=round(w*car.height/car.width)
        x=round(cx*size[0]-w/2);y=round(ground*size[1]-height)
        check(x>=0 and y>=0 and x+w<=size[0] and y+height<=size[1],'车层超出画布')
        car=car.resize((w,height),Image.Resampling.LANCZOS)
        shadow=Image.new('L',size);ImageDraw.Draw(shadow).ellipse((x+w*.05,y+height-37,x+w*.95,y+height+18),180)
        im.paste('#050b11',(0,0,*size),shadow.filter(ImageFilter.GaussianBlur(15)))
        im.paste(car,(x,y),car)
        proof.update(car=ed['car'],car_sha256=h,car_record=ed['car_record'],car_prompt=record['prompt'],reference=record['reference'],reference_sha256=record['reference_sha256'],car_generation=record['generation_id'],box=[x,y,x+w,y+height])
    return im,proof,base_pixels

def stripe(t,size,ink,slope):
    stroke=max(1,round(size*.017));face=font(size)
    left,top,right,bottom=face.getbbox(t,stroke_width=stroke)
    h=bottom-top+8;pad=math.ceil(abs(slope)*h)+6
    mask=Image.new('L',(right-left+2*pad,h))
    ImageDraw.Draw(mask).text((pad-left,4-top),t,fill=255,font=face,stroke_width=stroke)
    if slope:mask=mask.transform(mask.size,Image.Transform.AFFINE,(1,slope,-slope*h/2,0,1,0),Image.Resampling.BICUBIC)
    check(mask.getbbox(),'空白或不支持的标题')
    mask=mask.crop(mask.getbbox())
    tile=Image.new('RGBA',mask.size,ink);tile.putalpha(mask)
    return tile
def grade(im,kind,amount):
    w,h=im.size
    check(0<=amount<=1,'shade 取 0 到 1')
    alpha=Image.new('L',(1,h))
    alpha.putdata([round(255*max(amount*max(0,1-(y/h-.20)/.43),.42*max(0,(y/h-.85)/.15))) for y in range(h)])
    alpha=alpha.resize((w,h))
    if kind=='landscape':
        side=Image.new('L',(w,1));side.putdata([round(255*amount*.56*max(0,1-x/(w*.7))) for x in range(w)])
        alpha=ImageChops.lighter(alpha,side.resize((w,h)))
    im.paste('#031420',(0,0,w,h),alpha)

def compose(im,p,kind,proof):
    ed=p[kind];wide=kind=='landscape';w,h=im.size
    grade(im,kind,ed.get('shade',.40))
    d=ImageDraw.Draw(im);white='#fffaf0';accent=p.get('accent','#ffba49')
    check(len(ImageColor.getrgb(accent))==3,'强调色应不透明')
    safe=ed.get('square_safe',wide)
    left=round((.155 if wide and safe else .08)*w)
    head=round(h*(.154 if safe and not wide else .082))
    foot=round(h*(.85 if safe and not wide else .941))
    align=ed.get('align','left' if wide else 'center')
    check(align in ('center','left','right'),'检查文字对齐方式')
    span=ed.get('span',.66 if wide else .84);slope=p.get('slant',.12)
    check(.3<=span<=.84 and abs(slope)<=.24,'请核对标题宽度与倾斜度')
    lines=p['lines'];width=round(w*span)
    px=ed.get('size',142 if not wide else 124)
    check(isinstance(px,int) and 56<=px<=200,'标题字号超出范围')
    check(type(p.get('accent_line',0))==int and 0<=p.get('accent_line',0)<len(lines),'强调行越界')
    check(max(map(len,lines))<=48,'标题过长，请按定稿提炼')
    while px>=56:
        if all(font(px).getlength(line)<=width+px*.15 for line in lines):
            tiles=[stripe(line,px,accent if i==p.get('accent_line',len(lines)-1) else white,slope) for i,line in enumerate(lines)]
            if max(t.width for t in tiles)<=width:break
        px-=2
    else:raise ValueError('标题过长，无法保持缩略图可读，请保留原意提炼')
    y=round(h*ed.get('top',.195 if wide else (.211 if safe else .185)))
    check(y>=head+52,'标题会遮挡顶部品牌区')
    boxes=[];alerts=[]
    for tile in tiles:
        inset=round(w*ed.get('inset',.155 if wide else .08))
        check(0<=inset<=w-tile.width,'标题已越界')
        x={'left':inset,'center':(w-tile.width)//2,'right':w-inset-tile.width}[align]
        shadow=Image.new('L',im.size)
        shadow.paste(tile.getchannel('A'),(x+3,y+6))
        im.paste('#010812',(0,0,w,h),shadow.filter(ImageFilter.GaussianBlur(7)))
        im.paste(tile,(x,y),tile)
        boxes.append([x,y,x+tile.width,y+tile.height]);y+=tile.height+round(px*.14)
    check(boxes[-1][3]<.71*h,'标题区过低，检查行数与字号')
    if 'box' in proof:
        a,b,c,e=proof['box']
        if any(min(c,r)>max(a,l) and min(e,bot)>max(b,t) for l,t,r,bot in boxes):alerts.append('标题进入车层矩形，检查是否挡车')
    if px<82:alerts.append('主标题偏小，检查手机阅读')
    if any(l<(w-h)/2 or r>(w+h)/2 or t<(h-w)/2 or b>(h+w)/2 for l,t,r,b in boxes):alerts.append('方形裁切可能截断标题，调整对齐、宽度或位置')
    if not safe:proof['crop_note']='边角标识按交付画幅排版，方形仅作主体和标题预检。若要保留全部标识，开启 square_safe 后核对。'
    def small(x,y,word,anchor,limit,n):
        while n>22 and font(n).getlength(word)>limit:n-=1
        check(font(n).getlength(word)<=limit,'眉标或声明过长，检查留白')
        d.text((x,y),word,anchor=anchor,font=font(n),fill=white,stroke_width=2,stroke_fill='#07131e')
    if p.get('eyebrow'):
        dot=head;d.ellipse((left,dot-6,left+12,dot+6),accent)
        small(left+27,dot,text(p,'eyebrow'),'lm',w-left*2-210,32)
    brand(im,y=head,right=left,size=52)
    note=p.get('note','').strip()
    check('画面为AI示意' not in note and '\n' not in note,'示意说明自动合并，勿重复 AI 声明或换行')
    small(w-left,foot,' · '.join(filter(None,[note,'画面为AI示意'])),'rm',w-2*left,28)
    proof.update(size=im.size,title_px=px,title_boxes=boxes,alerts=alerts,
                 manual={k:'待核验' for k in ('题意与事实','实拍来源与授权','车辆配置与3Q智能牌面','主光和轮胎接地','文字遮挡与中文','两版一致性','手机与中心裁切','商标和声明')})
    return im


def review(img,kind,out):
    thumb=img.copy();thumb.thumbnail((480,480),Image.Resampling.LANCZOS)
    thumb.save(out/(kind+'-mobile.png'))
    ImageOps.fit(img,(360,360),method=Image.Resampling.LANCZOS).save(out/(kind+'-square.png'))

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('action',choices=['brief','render','review'])
    ap.add_argument('input',type=Path);ap.add_argument('output',type=Path)
    args=ap.parse_args()
    out=args.output
    check(not out.exists(),'请为本次输出使用新目录，保留上版')
    if args.action=='review':
        imgs={}
        for key,name in FILES.items():
            with Image.open(args.input/name) as im:
                check(im.format=='PNG' and im.width*SIZES[key][1]==im.height*SIZES[key][0],name+' 格式或画幅不符')
                imgs[key]=im.convert('RGB')
        out.mkdir(parents=True)
        for key,img in imgs.items():review(img,key,out)
        dump(out/'复核.json',{key:dict(size=im.size,sha256=sha(args.input/FILES[key]),format='通过',manual='待核验') for key,im in imgs.items()})
        return
    p=read(args.input);root=args.input.parent
    specs=directions(p)
    if args.action=='brief':
        out.mkdir(parents=True)
        dump(out/'封面任务.json',dict(topic=p['topic'],basis=p['basis'],lines=p['lines'],direction=TYPES[p['type']],editions=specs,notice='仅供发起生图使用，尚未生成。记录真实请求和输出。'))
        return
    proofs={};imgs={};seen=set()
    for k in SIZES:
        im,proof,pixels=background(root,p,k,specs[k])
        check(proof['sha256'] not in seen and pixels not in seen,'两版底图需分别构图')
        seen.update([proof['sha256'],pixels])
        imgs[k]=compose(im,p,k,proof);proofs[k]=proof
    for field in ('reference_sha256','car_sha256'):
        check(not any(proof.get(field) in seen for proof in proofs.values()),'底图不能用作另一版的参考或车层')
    if all(z['mode']=='layers' for z in proofs.values()):
        from car_generation import verify
        verify({'shots':[dict(kind='hero',car=p[k]['car'],car_record=p[k]['car_record'],car_view=p[k]['view']) for k in SIZES]},root)
    out.mkdir(parents=True)
    prompts=[]
    for k,im in imgs.items():
        f=out/FILES[k];im.save(f);review(im,k,out)
        with Image.open(f) as checkfile:check(checkfile.size==SIZES[k] and checkfile.format=='PNG','输出异常')
        proofs[k].update(output=f.name,output_sha256=sha(f),format='通过')
        prompts.append(f.name+'\n'+proofs[k]['prompt']+('\n车层\n'+proofs[k]['car_prompt'] if 'car_prompt' in proofs[k] else ''))
    (out/'封面提示词.txt').write_text('\n\n'.join(prompts)+'\n',encoding='utf8')
    dump(out/'封面记录.json',dict(topic=p['topic'],title=p['lines'],basis=p['basis'],type=p['type'],plan_sha256=sha(args.input),editions=proofs,status='待核验'))
    print('画幅与文件格式检查通过。请查看原图、手机预览和中心裁切，核对封面记录中的待核验项。')
def legacy_trip(path):
    """Replay the legacy 3.4.0 single-plan command for projects without a cover design."""
    from PIL import PngImagePlugin
    root=path.parent
    plan=read(path)
    lines=plan.get('cover_title')
    check(isinstance(lines,list) and len(lines)==2 and all(isinstance(t,str) and 0<len(t.strip())<=9 for t in lines),'cover_title 填两段短标题，每段 1–9 字')
    shot=next(s for s in plan['shots'] if s.get('road_test') and s['car_view']=='side')
    p=dict(lines=lines,type='B',basis='定稿中的顺逆风往返对照',topic=''.join(lines),subject=read(root/shot['car_record'])['model'],scene='平视公路')
    out=root/'036封面检查'
    out.mkdir(exist_ok=True)
    proofs={}
    for kind,name in FILES.items():
        tall=kind=='portrait'
        dest=root/name
        plate=root/('036底图_'+kind+'.png')
        with Image.open(dest) as prev:
            if '036-base' not in prev.info:plate.write_bytes(dest.read_bytes())
            else:check(prev.info['036-base']==sha(plate),'请重新生成本版空景')
        p[kind]=dict(mode='layers',view='side',source=kind,base=plate.name,prompt='实际请求见任务封面提示词.txt',
            car=shot['car'],car_record=shot['car_record'],place=[.5,.77,.91] if tall else [.5,.799,.718],
            square_safe=True,shade=.58,size=150 if tall else 120)
    specs=directions(p)
    check(sha(root/p['portrait']['base'])!=sha(root/p['landscape']['base']),'请按画幅独立生成')
    for kind,name in FILES.items():
        im,proof,_=background(root,p,kind,specs[kind])
        im=compose(im,p,kind,proof)
        review(im,kind,out)
        im.save(out/name)
        meta=PngImagePlugin.PngInfo()
        meta.add_text('036-base',proof['sha256'])
        meta.add_text('036-car',proof['car_sha256'])
        im.resize((900,1200) if kind=='portrait' else (1200,900),Image.Resampling.LANCZOS).save(root/name,pnginfo=meta)
        proof.update(delivered_sha256=sha(root/name))
        proofs[kind]=proof
    dump(out/'复核.json',proofs)

if __name__=='__main__':
    import sys
    if len(sys.argv)==2 and sys.argv[1].endswith('.json'):
        plan=Path(sys.argv[1])
        design=plan.with_name('cover.json')
        if design.exists():
            sys.argv[1:]=['render',str(design),str(plan.parent/'036封面检查')]
            main()
        else:
            legacy_trip(plan)
    else:main()
