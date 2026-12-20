"""把正式干声的字词时间戳转为镜内触发帧。可选离线 faster-whisper，禁止上传干声。"""
from pathlib import Path
from motion_math import frame_at
from hashlib import sha256
import json, sys, re, unicodedata, argparse, math

def digest(p):return sha256(p.read_bytes()).hexdigest()
def norm(text):return re.sub(r'[^\w]+','',unicodedata.normalize('NFKC',text).lower())
def load(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def save(p,data):
    with p.open('x',encoding='utf8') as out:json.dump(data,out,ensure_ascii=False,indent=2)
def extract(audio,model,glossary='汽车机械解说，使用简体中文。发动机、增程车、燃油车、驱动电机、发电、车轮。'):
    if not model.is_dir():raise ValueError('请指定已下载的本机模型目录')
    from faster_whisper import WhisperModel
    engine=WhisperModel(str(model),device='cpu',compute_type='int8',local_files_only=True)
    import imageio_ffmpeg,subprocess,numpy as np
    pcm=subprocess.check_output([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-i',str(audio),'-ar','16000','-ac','1','-f','f32le','pipe:1'])
    segments,_=engine.transcribe(np.frombuffer(pcm,dtype='<f4').copy(),language='zh',initial_prompt=glossary,word_timestamps=True,condition_on_previous_text=False)
    return {'audio_sha256':digest(audio),'words':[{'word':w.word,'start':w.start,'end':w.end,'probability':w.probability}
                 for seg in segments for w in (seg.words or [])]}

def timed(words):
    text='';owners=[];last=-1
    for i,w in enumerate(words):
        a,b=w['start'],w['end']
        if not all(math.isfinite(x) for x in (a,b)) or a<0 or a<last or a>b:raise ValueError('词级时间戳须按全片秒数递增')
        last=a
        part=norm(w['word'])
        text+=part;owners.extend([i]*len(part))
    return text,owners

def compile_plan(plan,track,root):
    audio=root/plan['narration_path']
    if digest(audio)!=track['audio_sha256'].lower():raise ValueError('语音已经改变，请重新识别并复核时间戳')
    words=track['words'];text,owner=timed(words)
    if not text:raise ValueError('没有有效词级时间戳')
    if words[-1]['end']>plan['frames']/24+.04:raise ValueError('计划会截断口播，请延长画面')
    from difflib import SequenceMatcher
    differences=[]
    if plan.get('approved_text'):
        approved=norm(plan['approved_text'])
        for tag,a,b,c,d in SequenceMatcher(None,approved,text,autojunk=False).get_opcodes():
            if tag!='equal':
                differences.append(dict(expected=approved[a:b],heard=text[c:d],seconds=words[owner[min(c,len(owner)-1)]]['start']))
    start=0;matches=[]
    for i,s in enumerate(plan['shots'],1):
        stop=start+s['frames']
        def lookup(raw):
            spec={'word':raw} if isinstance(raw,str) else raw
            token=norm(spec['word'])
            if not token:raise ValueError('关键词为空')
            hits=[]
            for found in re.finditer(re.escape(token),text):
                a,b=owner[found.start()],owner[found.end()-1]
                f=frame_at(words[a]['start'])
                if start<=f<stop:hits.append((f,a,b))
            nth=spec.get('nth',1)
            if not hits or nth<1 or nth>len(hits) or (len(hits)>1 and 'nth' not in spec):
                raise ValueError(f'第 {i} 镜「{token}」匹配 {len(hits)} 次，核对读音或指定 nth')
            f,a,b=hits[nth-1]
            if min(w.get('probability',1) for w in words[a:b+1])<.45:raise ValueError(f'第 {i} 镜「{token}」识别置信度低，请复听并修正词表')
            pos=f-start+spec.get('offset',0)
            if type(pos)!=int or not 0<=pos<s['frames']:raise ValueError('关键词偏移超过镜头范围')
            matches.append(dict(shot=i,word=token,start=f,trigger=pos+start,local=pos))
            return pos
        if 'anchors' in s:
            triggers=[lookup(x) for x in s.pop('anchors')]
            if len(triggers)!=3 or any(a>=b for a,b in zip(triggers,triggers[1:])):raise ValueError('需要三个递增触发词')
            key='drive' if s['kind'] in ('electric','engine','awd') else 'beats'
            s[key]=triggers
        for layer in s.get('layers',[]):
            if 'keyword' in layer:layer['start']=lookup(layer.pop('keyword'))
        if 'phrases' in s:
            cues=[dict(start=lookup(p['on']),text=p['text']) for p in s.pop('phrases')]
            for j,c in enumerate(cues):
                c['end']=cues[j+1]['start'] if j+1<len(cues) else s['frames']
                if c['start']>=c['end']:raise ValueError('字幕关键词顺序错误')
            s['cues']=cues
        start=stop
    plan['alignment']={'audio_sha256':track['audio_sha256'].lower(),'matches':matches,'transcript_check':differences if plan.get('approved_text') else None}
    return plan

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('plan',type=Path);p.add_argument('output',type=Path)
    g=p.add_mutually_exclusive_group(required=True)
    g.add_argument('--words',type=Path);g.add_argument('--model',type=Path)
    a=p.parse_args()
    if a.plan.resolve().parent!=a.output.resolve().parent:raise ValueError('为保留相对路径，请在原计划同目录另存')
    obj=load(a.plan);root=a.plan.parent
    track=load(a.words) if a.words else extract(root/obj['narration_path'],a.model,**({'glossary':obj['glossary']} if obj.get('glossary') else {}))
    if a.model:save(a.output.with_suffix('.words.json'),track)
    save(a.output,compile_plan(obj,track,root))

