import json
import math
import os
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

here = Path(__file__).resolve().parent
ffmpeg = os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'
src = here / '素材'
prepared = here / '镜头'
prepared.mkdir(exist_ok=True)
rows = json.loads((here / '口播.json').read_text('utf-8'))
fps, rate = 25, 48000
duration = 60
font = ImageFont.truetype(os.environ.get('CJK_BOLD_FONT', 'C:/Windows/Fonts/msyhbd.ttc'), 58)
label = ImageFont.truetype(os.environ.get('CJK_BOLD_FONT', 'C:/Windows/Fonts/msyhbd.ttc'), 30)

def pcm(path):
    return np.frombuffer(subprocess.check_output([str(ffmpeg),'-v','error','-i',str(path),'-ac','1','-ar',str(rate),'-f','f32le','-']),'<f4').copy()

def sc(t):
    return max(0, min(1, t))

def ease(t):
    t = sc(t)
    return t*t*(3-2*t)

def crop_photo(img, center, fraction, progress):
    width, height = img.size
    pan = ease(progress)
    w = min(width, height*4/3) * fraction * (1 - .072*pan)
    h = w * .75
    x = min(max(0,center[0]*width - w/2),width-w)
    y = min(max(0,center[1]*height - h/2),height-h)
    return img.resize((1080,810),Image.Resampling.LANCZOS,box=(x,y,x+w,y+h))

def folded_diagram(t):
    img = Image.new('RGB',(1080,810),(234,239,235))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((65,57,178,115),24,fill=(209,220,214))
    draw.text((88,63),'示意',font=label,fill=(43,67,62))
    close = ease((t-.24)/.37)
    shake = 11*math.sin(t*78)*max(0,1-t/.31)
    cx, top = 540+shake, 235-28*close
    draw.ellipse((315,644,765,674),fill=(212,222,215))
    draw.line((cx,top,cx,592),fill=(83,98,96),width=10)
    draw.rounded_rectangle((cx-20,558,cx+20,634),14,fill=(194,148,79))
    radius=300*(1-close)+37*close
    bottom=top+162+164*close
    for k, color in enumerate(['#354e50','#426366','#52777a','#38585b','#496d70','#294648']):
        lo=-1+k/3
        hi=lo+1/3
        edge=lambda u: bottom-(1-u*u)*(48*(1-close))+math.sin((u+1)*math.pi*3)*4
        points=[(cx,top)]
        for u in np.linspace(lo,hi,28):
            x=cx+radius*u
            y=edge(u)-math.sin((u-lo)*math.pi*3)*13*(1-close)
            points.append((x,y))
        draw.polygon(points,fill=color)
        draw.line((cx,top,points[1][0],points[1][1]),fill='#789092',width=2)
    draw.ellipse((cx-5,top-6,cx+5,top+5),fill='#313d39')
    if t<.35:
        for k in range(8):
            phase=(t*3.4+k*.23)%1
            dx=(-1 if k%2 else 1)*(122+k*18+phase*16)
            yy=bottom+phase*99
            draw.line((cx+dx,yy,cx+dx-2,yy+8),fill='#87a8ad',width=3)
    wrap=ease((t-.65)/.23)
    if wrap:
        draw.rounded_rectangle((cx-29,top+223,cx-29+60*wrap,top+240),4,fill='#c79c5c')
    return img

def make_clip(name,frames,center=(.5,.5),fraction=1,box=None):
    path=prepared/(name+'.mp4')
    if name != 'fold':
        im=Image.open(src/(name+'.jpg')).convert('RGB')
        if box: im=im.crop(box)
    command=[str(ffmpeg),'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1080x810','-r','25','-i','-','-an','-c:v','libx264','-preset','veryfast','-crf','16','-threads','3','-pix_fmt','yuv420p',str(path)]
    with subprocess.Popen(command,stdin=subprocess.PIPE) as enc:
        for frame in range(frames+2):
            progress=sc(frame/max(1,frames-1))
            img=folded_diagram(progress) if name=='fold' else crop_photo(im,center,fraction,progress)
            enc.stdin.write(img.tobytes())
        enc.stdin.close()
        if enc.wait(): raise RuntimeError(name)
    return path.relative_to(here).as_posix()

def stamp(t,ass=False):
    scale=100 if ass else 1000
    ticks=round(t*scale)
    whole,sub=divmod(ticks,scale)
    h,r=divmod(whole,3600)
    m,s=divmod(r,60)
    return f'{h}:{m:02}:{s:02}.{sub:02}' if ass else f'{h:02}:{m:02}:{s:02},{sub:03}'

marks=[json.loads((here/f'人声/{i}.json').read_text('utf-8')) for i in range(len(rows))]
ends=[(m[-1]['offset']+m[-1]['duration'])/1e7 for m in marks]
room=(duration-sum(ends)) / len(rows)
lengths=[round((v+room)*fps) for v in ends]
lengths[-1]=duration*fps-sum(lengths[:-1])
track=np.zeros(duration*rate,dtype=np.float32)
captions=[]
shots=[]
elapsed=0

def add(file,frames,start=0):
    shots.append(dict(file=file,frames=frames,start=start))

for i,(row,bounds,nframes) in enumerate(zip(rows,marks,lengths)):
    lead=.32 if i==0 else .13
    start=elapsed/fps+lead
    sig=pcm(here/f'人声/{i}.mp3')[:int((ends[i]+.1)*rate)]
    pos=round(start*rate)
    track[pos:pos+len(sig)] += sig
    speech=''.join(x['text'] for x in bounds)
    assert speech==''.join(row).replace('YU7','御七'),(row,speech)
    offsets=[]
    for word in bounds:
        offsets.extend([word['offset']/1e7]*len(word['text']))
    char=0
    for j,line in enumerate(row):
        begin=offsets[char]
        char+=len(line.replace('YU7','御七'))
        end=offsets[char]-.012 if char<len(offsets) else ends[i]+.14
        assert font.getlength(line) < 1010
        captions.append((start+begin,start+end,line))
    if i==0: add('umbrella.mp4',nframes,1.2)
    elif i==1: add('handle.mp4',nframes,.72)
    elif i==2: add(make_clip('361',nframes,(.69,.69),.78),nframes)
    elif i==3: add(make_clip('360',nframes,(.52,.54),.99),nframes)
    elif i==4: add(make_clip('door3',nframes,(.61,.58),.96),nframes)
    elif i==5: add(make_clip('fold',nframes),nframes)
    elif i==6: add(make_clip('door4',nframes,(.52,.62),.94,(73,395,1244,1523)),nframes)
    elif i==7: add(make_clip('door2',nframes,(.47,.37),.94),nframes)
    elif i==8: add(make_clip('folded',nframes,(.53,.39),.98),nframes)
    elif i==9:
        split=round((lead+offsets[len(row[0])+len(row[1])])*fps)
        add('glass.mp4',split,.7)
        add(make_clip('367',nframes-split,(.56,.56),.70),nframes-split)
    elif i==10:
        split=round((lead+offsets[len(row[0])])*fps)
        add(make_clip('home',split,(.53,.56),.98),split)
        add(make_clip('dry',nframes-split,(.56,.47),.99),nframes-split)
    elapsed+=nframes

voice_peak=np.max(np.abs(track))
track*=.82/voice_peak
rain=pcm(here/'雨声.wav')
rain/=max(.00001,np.sqrt(np.mean(rain**2)))
# Exterior rain falls away when the door opens and returns behind the wet windscreen.
for start,end,amount in [(0,10,.027),(25,34,.014),(46,55,.017)]:
    count=(end-start)*rate
    env=np.minimum(1,np.arange(count)/(rate*.18))*np.minimum(1,np.arange(count)[::-1]/(rate*.65))
    track[start*rate:end*rate]+=rain[:count]*amount*env
with wave.open(str(here/'混音.wav'),'wb') as w:
    w.setparams((1,2,rate,0,'NONE','not compressed'))
    w.writeframes((np.clip(track,-.98,.98)*32767).astype('<i2').tobytes())

ass='''[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Microsoft YaHei,64,&H00FFFFFF,&H00FFFFFF,&H00232424,&H60000000,-1,0,0,0,100,100,0,0,1,3.2,0,5,38,38,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
'''
ass+=''.join(f'Dialogue: 0,{stamp(a,True)},{stamp(b,True)},Default,,0,0,0,,{{\\an5\\pos(540,960)}}{line}\n' for a,b,line in captions)
(here/'中缝.ass').write_text(ass,'utf-8-sig')
(here/'rebuilt.srt').write_text('\n\n'.join(f'{i+1}\n{stamp(a)} --> {stamp(b)}\n{line}' for i,(a,b,line) in enumerate(captions))+'\n','utf-8-sig')
(here/'plan.json').write_text(json.dumps(dict(shots=shots,captions='中缝.ass',mix='混音.wav'),ensure_ascii=False,indent=2),'utf-8')
print(len(shots),'shots',elapsed,'frames',len(captions),'cues',flush=True)
