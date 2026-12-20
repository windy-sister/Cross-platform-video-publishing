"""Compile one short editorial draft locally. No upload or TTS requests."""
import argparse, hashlib, json, math, re, sys, wave
from pathlib import Path
from model_shots import SHOTS

def write(path, text):
    if not isinstance(text,str):
        text=json.dumps(text,ensure_ascii=False,indent=2)+'\n'
    path.write_text(text,encoding='utf-8')

def count(s):
    return len(re.findall(r'[\u3400-\u9fff]|[A-Za-z]+|\d',s))

def align(path,phrases):
    import numpy as np
    with wave.open(str(path),'rb') as f:
        rate=f.getframerate()
        if f.getsampwidth()!=2: raise ValueError('请使用 16 位 PCM WAV')
        x=np.frombuffer(f.readframes(f.getnframes()),'<i2').reshape(-1,f.getnchannels()).mean(1)/32768.
    step=max(1,rate//100)
    energy=np.sqrt(np.mean(x[:len(x)//step*step].reshape(-1,step)**2,axis=1))
    active=np.flatnonzero(energy>.009)
    if not len(active):raise ValueError('空录音 '+str(path))
    interval=step/rate
    first=max(0,active[0]*interval-.045)
    last=min(len(x)/rate,(active[-1]+1)*interval+.085)
    time=np.arange(len(energy))*interval
    smooth=np.convolve(energy,np.ones(min(9,len(energy)))/min(9,len(energy)),'same')
    weights=[max(count(s),1) for s in phrases]
    limits=[first]
    gap=min(.42,(last-first)/len(phrases)*.7)
    for i,frac in enumerate(np.cumsum(weights)[:-1]/sum(weights)):
        expect=first+(last-first)*frac
        valid=(time>=limits[-1]+gap)&(time<=last-gap*(len(weights)-i-1))
        cost=np.minimum(.09,smooth)*30+((time-expect)/.45)**2
        limits.append(float(time[np.argmin(np.where(valid,cost,np.inf))]) if valid.any() else expect)
    gain=float(np.clip(.135/np.sqrt(np.mean(energy[active]**2)),.62,1.85))
    return len(x)/rate,limits+[last],round(gain,3)

def cover_check(path, expected=None):
    from PIL import Image
    with Image.open(path) as im:
        w,h=im.size
        im.verify()
    with Image.open(path) as im:
        if im.getexif().get(274) in (5,6,7,8): w,h=h,w
        im.load()
    ratio='3:4' if w*4==h*3 else '4:3' if w*3==h*4 else None
    if not ratio or (expected and ratio!=expected):
        raise ValueError(f"{path.name} 为 {w}×{h}，需要 {expected or '3:4 或 4:3'}")
    print(f'{path.name} 通过校验，{ratio}，{w}×{h}。文字、车型和运动方向请看图核对。')

def compile_draft(d,root,mode):
    car=d['car'].strip()
    title=d.get('title') or car+'，'+''.join(d['cover'])
    short=d['short'];tags=[x.lstrip('#') for x in d['tags']]
    if len(tags)!=5 or len(set(tags))!=5 or '3Q智能' not in tags or any(re.search(r'[\s#]',x) or not x for x in tags):
        raise ValueError('本地发布模板需五个不同话题，含 3Q智能')
    if not d['shots'] or not car or not short.strip() or not d['intro'].strip():raise ValueError('请检查车名、分镜、短标题和简介')
    fps=d.get('fps',60);bpm=d.get('bpm',135)
    if not 30<=bpm<=300 or not 1<=fps<=120:raise ValueError('请检查 bpm 与 fps')
    tone=d.get('tone','清晰自然，重读动作');speed=d.get('speed',1.02)
    voice={'reference_id':d.get('reference_id','4a89ebe9c3e046bbb97dfc0b9de74602'),'takes':[]}
    edit={'size':[1080,1920],'fps':fps,'style':'tach','series':d.get('series',car),'accent':d.get('accent','#FF5E34'),'cycle':True,'beat':{'bpm':bpm,'gain':.36},'scenes':[]}
    length=0;total=0;spoken=[];seen=set();missing=[]
    board=['# '+title,'','实录时间' if mode=='align' else '估计时间，按配音复核','',
           '| 秒 | 动作 | 屏幕重点 | 口播 | 转场 |','|---|---|---|---|---|']
    offset=len(board)
    if d.get('model') in ('rev','g580','mx5'):
        marks={'rev':'revuelto','g580':'g580','mx5':'mx5rf'}
        if marks[d['model']] not in re.sub(r'[^a-z0-9]','',car.lower()) and any(row['src'] in SHOTS for row in d['shots']):
            raise ValueError('车名与内置精模不匹配，请改用对应车型素材。')
    for i,row in enumerate(d['shots'],1):
        src=row['src'];model=src in SHOTS
        if model and d.get('model')!=src.split('.')[0]:
            raise ValueError(f'第 {i} 镜与 model 字段不符。其他车型请替换为对应素材。')
        if not model and (src.startswith('model:') or '://' in src):raise ValueError('使用模型简称或本地文件路径')
        action=row.get('action') or (SHOTS[src][2] if model else Path(src).stem)
        text=row.get('say','').strip()
        parts=[p.strip() for p in text.split('|') if p.strip()]
        labels=row.get('subs',parts)
        if not isinstance(labels,list) or len(labels)!=len(parts) or any(not label.strip() for label in labels):raise ValueError(f'第 {i} 镜字幕与口播分句数量不同')
        line=''.join(parts);spoken.append(line);length+=count(line)
        for sentence in parts:
            token=re.sub(r'\W','',sentence)
            if len(token)>=5 and token in seen:print(f'复核重复句 · 第 {i} 镜 · {sentence}')
            seen.add(token)
        head=row['head'].split('|',1)
        sc={'src':'model:'+src if model else src,'headline':head,'detail':row.get('detail',''),
            'note':row.get('note','机构示意' if model else '实车画面')}
        if 'exit' in row:sc['exit']=row['exit']
        for key in ['progress','in','window','ramp','fit','hold','rpm','motor','cylinders','limit','answer','headline_px']:
            if key in row:sc[key]=row[key]
        if mode!='preview' and line and d.get('ai_voice',True) and not sc.get('rpm'):sc['note']='AI 配音   /   '+sc['note']
        lead=row.get('at',.14);duration=0
        if parts:
            cue={'text':'['+row.get('tone',tone)+']'+line,'speed':row.get('speed',speed)}
            signature=json.dumps([voice['reference_id'],cue,'drama-3'],ensure_ascii=False,sort_keys=True)
            name='raw/'+hashlib.sha256(signature.encode()).hexdigest()[:20]+'.wav'
            if name not in [c['src'] for c in voice['takes']]:voice['takes'].append(dict(src=name,**cue))
            if mode=='align':
                if not (root/name).is_file():missing.append(name);continue
                duration,bounds,gain=align(root/name,parts)
                sc['voice']=[dict(src=name,at=lead,gain=gain)]
            else:
                weights=[max(.63,count(s)/4.65+.09) for s in parts]
                bounds=[sum(weights[:j]) for j in range(len(parts)+1)]
                duration=bounds[-1]
            sc['subs']=[[round(a+lead,3),round(b+lead,3),re.sub('[，。]$','',line)] for a,b,line in zip(bounds,bounds[1:],labels)]
        dur=max(1.25,row.get('min',0),lead+duration+row.get('tail',.25))
        n=math.ceil(dur*fps-1e-8) if 'min' in row else round(math.ceil(dur*bpm/30)*30*fps/bpm)
        sc['seconds']=n/fps
        edit['scenes'].append(sc)
        board.append((total/fps,(total+n)/fps,action,''.join(head),line))
        total+=n
    if missing:raise ValueError('缺少本次稿件对应录音。先用 plan 更新 voice.json，再合成缺段。'+str(missing))
    from impacts import plan
    plan(edit)
    for i,sc in enumerate(edit['scenes']):
        a,b,action,head,line=board[offset+i]
        fx=sc.get('exit')
        kind=(fx.get('type','shatter') if fx else '连切') if i+1<len(edit['scenes']) else '收尾'
        board[offset+i]=f'| {a:.2f}–{b:.2f} | {action} | {head} | {line} | {kind} |'
    print(car,length,'字左右',round(total/fps,2),'秒',len(voice['takes']),'段独立配音')
    if mode=='align':
        write(root/'edit.json',edit)
        write(root/'分镜.md','\n'.join(board)+'\n')
    elif mode=='preview':
        write(root/'preview.json',edit)
    else:
        write(root/'voice.json',voice)
        write(root/'口播.txt','\n'.join(s for s in spoken if s)+'\n')
        write(root/'分镜草案.md','\n'.join(board)+'\n')
        info=d.get('credit','')
        write(root/'发布文案.txt',f'发布标题\n{title}\n\n视频号短标题\n{short}\n\n简介\n'+d['intro']+('\n\n'+info if info else '')+'\n\n抖音话题\n'+' '.join('#'+t for t in tags)+'\n')
        cap='、'.join('「'+s+'」' for s in [car,*d['cover']])
        common=('用核验过的车型图作参考，单车，保持车身比例、灯组和车型特征。'+d.get('art','')+
              '顶部按顺序准确排字 '+cap+'。粗体高反差，强调一处，文字离边缘留空，主体完整。右下角清晰小字「画面为AI示意」。'+
              ('若车牌可见，只写「'+d['plate']+'」。' if d.get('plate') else '')+'不要额外标语和箭头。\n')
        write(root/'封面提示词.txt','独立 3:4 竖版。上方放标题，下方保留完整车辆。\n'+common+
              '\n独立 4:3 横版。标题靠左上，车身横贯下半幅，画面留边。与竖版同车同色，按横幅重新构图。\n'+common)
        write(root/'来源.txt','\n'.join(d.get('sources',[]))+'\n')
if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('mode',choices=['plan','preview','align','cover'])
    cli.add_argument('input',type=Path)
    cli.add_argument('landscape',type=Path,nargs='?',help='cover 模式第二个文件为 4:3 横封面')
    args=cli.parse_args()
    if args.landscape and args.mode!='cover':cli.error('仅 cover 可传两张图')
    try:
        if args.mode=='cover':
            cover_check(args.input,'3:4' if args.landscape else None)
            if args.landscape:cover_check(args.landscape,'4:3')
        else:compile_draft(json.loads(args.input.read_text(encoding='utf-8-sig')),args.input.resolve().parent,args.mode)
    except (KeyError,ValueError,OSError,wave.Error) as exc:sys.exit('请检查输入 '+str(exc))



