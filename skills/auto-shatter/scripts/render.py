"""Compose local footage, timed typography, voice and shatter transitions."""
import argparse, json, os, subprocess as sp, tempfile, shutil
from pathlib import Path
from functools import lru_cache
import numpy as np
import cv2 as cv
from PIL import Image, ImageDraw, ImageFont
from impacts import Impact, plan, punch
from pulse import transition, score
from track import remap, tach, rpm_sound
try:
    from imageio_ffmpeg import get_ffmpeg_exe
    FF=get_ffmpeg_exe()
except ImportError:
    FF=shutil.which('ffmpeg')
if not FF:raise RuntimeError('Install imageio-ffmpeg or FFmpeg.')
SR=48000

def ease(x):
    x=min(1,max(0,x))
    return 1-(1-x)**3

def decode(src,start=0,duration=None,gain=1):
    args=[FF,'-v','error','-ss',str(start),'-i',str(src)]
    if duration is not None:args+=['-t',str(duration)]
    data=sp.check_output(args+['-vn','-ac','1','-ar',str(SR),'-f','f32le','-'])
    return np.frombuffer(data,'<f4')*gain

def soundscape(path,shots,times,project):
    audio=np.zeros(round(times[-1]*SR),np.float32)
    rng=np.random.default_rng(project.get('seed',27))
    def mix(t,x):
        j=round(t*SR);a=max(0,-j);b=min(len(x),len(audio)-j)
        if b>a:audio[j+a:j+b]+=x[a:b]
    duck=np.ones_like(audio)
    for idx,sc in enumerate(shots):
        begin,end=times[idx:idx+2]
        if sc.get('audio',0):
            x=decode(sc['src'],sc.get('in',0),end-begin,sc['audio'])
            f=min(len(x)//2,SR//50)
            if f:x[:f]*=np.linspace(0,1,f);x[-f:]*=np.linspace(1,0,f)
            mix(begin,x)
        for cue in sc.get('voice',[]):
            x=decode(cue['src'],gain=cue.get('gain',1))
            t=begin+cue.get('at',0)
            if t<begin or t>=end or np.any(abs(x[max(0,round((end-t)*SR)):])>.008):
                raise ValueError(f"Scene {idx+1} too short for {cue['src']}. Extend seconds.")
            mix(t,x[:round((end-t)*SR)])
            if (project.get('beat') or sc.get('motor')) and len(x):
                active=np.flatnonzero(abs(x)>.013)
                if len(active):
                    first=max(0,round(t*SR)+active[0]);last=min(len(duck),round(t*SR)+active[-1])
                    start=max(0,first-int(.05*SR));stop=min(len(duck),last+int(.14*SR))
                    gate=np.interp(np.arange(start,stop),[start,first,last,stop],[1,.52,.52,1])
                    duck[start:stop]=np.minimum(duck[start:stop],gate)
        if sc.get('motor'):
            q=duck[round(begin*SR):round(end*SR)]
            mix(begin,rpm_sound(sc,SR,end-begin,q))
        fx=sc.get('exit',{})
        if idx==len(shots)-1 or not fx:continue
        gain=fx.get('sfx',.75)
        if fx.get('type','shatter')!='shatter':
            transition(fx['type'],gain,end,mix,SR,rng)
            continue
        t=np.arange(SR)/SR
        n=rng.standard_normal(SR)
        # A rising air rush, a descending low impact and bright glass resonances.
        air=np.convolve(n,np.ones(19)/4.36,'same')
        mix(end-.27,gain*.089*air*np.exp(-abs(t-.27)*11))
        hit=.56*np.sin(2*np.pi*(43*t+3.55*(1-np.exp(-29*t))))*np.exp(-8*t)
        hit+=.17*n*np.exp(-61*t)
        for k in range(37):
            u=np.maximum(0,t-rng.exponential(.104))
            hz=rng.uniform(2300,10500)
            hit+=.056*np.sin(2*np.pi*hz*u)*np.exp(-u*rng.uniform(17,89))
        mix(end,gain*hit)
    if project.get('beat'):
        if not isinstance(project['beat'],dict) or not 30<=project['beat'].get('bpm',150)<=300:
            raise ValueError('beat must be an object with bpm between 30 and 300.')
        main=audio.copy()
        audio.fill(0)
        score(mix,SR,times[-1],project['beat'],rng)
        audio*=duck
        audio+=main
    if project.get('music'):
        music=project['music']
        mix(0,decode(music['src'],music.get('in',0),times[-1],music.get('gain',.12)))
    if project.get('beat'):audio=np.tanh(1.26*audio)
    audio*=min(1,.96/max(.001,float(np.max(abs(audio)))))
    audio[-min(2400,len(audio)):]*=np.linspace(1,0,min(2400,len(audio)))
    path.write_bytes(audio.astype('<f4').tobytes())

@lru_cache(128)
def stamp(fontname,px,label,ink):
    font=ImageFont.truetype(fontname,px)
    l,t,r,b=font.getbbox(label)
    im=Image.new('RGBA',(max(1,r-l+4),max(1,b-t+4)))
    ImageDraw.Draw(im).text((2-l,2-t),label,fill=ink,font=font)
    return cv.cvtColor(np.asarray(im),cv.COLOR_RGBA2BGRA)

class Design:
    def __init__(self,cfg):
        self.w,self.h=cfg['size']
        self.s=min(self.w,self.h)/1080
        self.font=cfg.get('font') or next((x for x in ['C:/Windows/Fonts/msyhbd.ttc','/System/Library/Fonts/PingFang.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'] if Path(x).exists()),None)
        self.num='C:/Windows/Fonts/bahnschrift.ttf' if Path('C:/Windows/Fonts/bahnschrift.ttf').exists() else self.font
        if not self.font:raise ValueError('Set font to a Chinese TTF or TTC file.')
        self.tach=cfg.get('style')=='tach'
        self.sport=cfg.get('style')=='race'
        self.title=cfg.get('series','')
        self.count=len(cfg['scenes'])
        self.accent=cfg.get('accent','#FF622D')
        self.color=tuple(bytes.fromhex(self.accent.lstrip('#'))[::-1])
        self.fade=np.repeat(np.linspace(1,.26,round(self.h*.185),dtype='f4')[:,None,None],self.w,1)
    def put(self,img,text,x,y,px,ink,alpha=1,align='left',num=False):
        if not text or alpha<=0:return
        im=stamp(self.num if num else self.font,max(6,round(px*self.s)),text,ink)
        h,w=im.shape[:2]
        l=round(x*self.w-{'left':0,'center':.5,'right':1}[align]*w);b=round(y*self.h)
        x1,x2=max(0,l),min(self.w,l+w);y1,y2=max(0,b),min(self.h,b+h)
        if x1>=x2 or y1>=y2:return
        block=im[y1-b:y2-b,x1-l:x2-l]
        a=block[:,:,3:4]*(alpha/255.)
        target=img[y1:y2,x1:x2]
        target[:]=block[:,:,:3]*a+target*(1-a)
    def headline(self,img,sc,i,t,ink):
        w,h,s=self.w,self.h,self.s
        start=sc.get('reveal',.0 if i==0 else .165)
        phrase=sc['headline']
        if isinstance(phrase,str):phrase=[phrase]
        unit=sc.get('headline_px',min(184,875/len(''.join(phrase))))
        anchor=sc.get('heading_at',[.5,.15] if h>w else [.5,.11])
        pos=anchor[0]*w-s*unit*len(''.join(phrase))*.50
        for k,word in enumerate(phrase):
            dt=t-start-k*.081
            if dt>=0:
                amp=1-ease(dt/.218)
                glyph=stamp(self.font,round(s*unit),word,self.accent if k%2 else ink)
                gh,gw=glyph.shape[:2]
                skew=.195
                buff=round(gh*skew)
                thick=max(1,round(s*unit*.047))
                glyph=cv.dilate(glyph,np.ones((thick,thick),np.uint8))
                glyph=cv.warpAffine(glyph,np.float32([[1,-skew,buff],[0,1,0]]),(gw+buff,gh))
                fac=1+.33*amp-.04*np.exp(-((dt-.16)/.065)**2)
                part=cv.resize(glyph,None,fx=fac,fy=fac)
                y=round(anchor[1]*h-(fac-1)*gh*.5)
                x=round(pos-(buff*.5)+(-1 if k%2==0 else 1)*.64*w*amp)
                ph,pw=part.shape[:2]
                l,r=max(0,x),min(w,x+pw);top,end=max(0,y),min(h,y+ph)
                if l<r and top<end:
                    tex=part[top-y:end-y,l-x:r-x]
                    back=img[top:end,l:r]
                    a=tex[:,:,3:4].astype('f4')/255
                    back[:]=back*(1-a)+tex[:,:,:3]*a
            pos+=s*unit*len(word)
        # The lower caption follows the beat, with a short racing stripe on each side.
        if sc.get('tag'):
            tag=sc['tag'];f=min(66,810/len(tag))
            a=ease((t-start-.08)/.18)
            ty=sc.get('tag_y',.798 if h>w else .84)
            self.put(img,tag,.5,ty,f,ink,a,'center')
            for side in (-1,1):
                x=w*.5+side*(len(tag)*f*.5+28)*s
                y=ty*h+f*s*.5
                cv.line(img,(round(x),round(y)),(round(x+side*a*s*82),round(y)),self.color,max(1,round(7*s*a)),cv.LINE_AA)
    def overlay(self,img,sc,i,t):
        w,h,s=self.w,self.h,self.s
        if self.tach:return tach(self,img,sc,i,t)
        if self.sport:
            motion=sc.get('motion',.065)
            zoom=1+motion*(.76*min(1,t/sc['seconds'])+1.36*np.exp(-t*14))
            img=punch(img,zoom,sc.get('focus',[.5,.5]))
        ink='#141C25' if sc.get('light') else '#F6F8FA'
        if self.sport and sc.get('headline'):
            if not sc.get('light'):
                top=round(h*.32);bot=round(h*.27)
                img[:top]=(img[:top]*np.linspace(.44,1,top,dtype='f4')[:,None,None]).astype('uint8')
                img[-bot:]=(img[-bot:]*np.linspace(1,.15,bot,dtype='f4')[:,None,None]).astype('uint8')
            self.headline(img,sc,i,t,ink)
        if self.title:
            x,y=round(.056*w),round(.062*h)
            for k in range(3):
                cv.fillConvexPoly(img,np.int32([[x+a*s,y+b*s] for a,b in [(0,32),(12,0),(24,0),(12,32)]]),self.color,cv.LINE_AA)
                x+=round(18*s)
            self.put(img,self.title,(x+22*s)/w,.062,31,ink)
            self.put(img,f'{i+1:02}  /  {self.count:02}',.944,.064,34,ink,align='right',num=True)
        for el in sc.get('labels',[]):
            start,end=el.get('time',[0,sc['seconds']+1])
            if not start<=t<end:continue
            a=ease((t-start)/.25)*ease((end-t)/.19)
            x,y=el['pos'];px=el.get('size',88)
            if 'point' in el:
                p=np.int32(np.array(el['point'])*[w,h])
                q=np.int32([x*w,y*h+px*s*1.26])
                r=np.int32([q[0]+px*s*len(el['text'])*a,q[1]])
                layer=img.copy()
                if p[0]>q[0]:q,r=r,q
                # Connect above the label when the feature is directly over its text.
                if min(q[0],r[0])<=p[0]<=max(q[0],r[0]) and p[1]<y*h:
                    q[1]=r[1]=round(y*h-px*s*.22)
                cv.polylines(layer,[np.array([p,q,r])],False,self.color,max(1,round(4*s)),cv.LINE_AA)
                cv.circle(layer,p,round(13*s),self.color,max(1,round(3*s)),cv.LINE_AA)
                cv.circle(layer,p,round(6*s),self.color,-1,cv.LINE_AA)
                cv.addWeighted(layer,a,img,1-a,0,img)
            self.put(img,el['text'],x,y+.03*(1-a),px,self.accent if el.get('accent') else ink,a,el.get('align','left'))
        for start,end,line in sc.get('subs',[]):
            if not start<=t<end:continue
            a=min(1,(t-start)*16,(end-t)*16)
            if not sc.get('light'):
                area=img[-len(self.fade):]
                area[:]=area*(1-a+a*self.fade)
            self.put(img,line,.5,sc.get('sub_y',.853 if w<h else .904),min(49,.88*w/s/max(1,len(line))),ink,a,'center')
        return img

def frames(sc,w,h,fps,n):
    if sc['src'].startswith('model:'):
        from model_shots import frames as model_frames
        yield from model_frames(sc,w,h,fps,n)
        return
    if 'window' in sc or 'ramp' in sc:
        yield from remap(sc,w,h,fps,n)
        return
    scale=f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
    if sc.get('fit')=='contain':
        scale=f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2"
    args=[FF,'-loglevel','error','-nostdin','-ss',str(sc.get('in',0)),'-i',sc['src'],'-an','-vf',f'fps={fps},{scale},setsar=1','-frames:v',str(n),'-f','rawvideo','-pix_fmt','bgr24','-']
    still=Path(sc['src']).suffix.lower() in {'.jpg','.jpeg','.png','.bmp','.webp','.tif','.tiff','.avif'}
    if still:
        seek=args.index('-ss')
        del args[seek:seek+2]
        args[args.index('-vf')+1]=scale+',setsar=1'
        args[args.index('-frames:v')+1]='1'
    last=None
    with sp.Popen(args,stdout=sp.PIPE) as p:
        for k in range(n):
            buf=p.stdout.read(w*h*3)
            if buf:last=np.frombuffer(buf,np.uint8).reshape(h,w,3)
            elif last is None:raise ValueError(f"No readable frame in {sc['src']}")
            elif not still and not sc.get('hold',False):
                raise ValueError(f"{sc['src']} ends at {k/fps:.2f}s. Set hold to true to freeze the last frame.")
            yield last.copy()
        if p.wait():raise RuntimeError(f"Decode failed: {sc['src']}")

def render(cfg,dest):
    fps=cfg.get('fps',30)
    plan(cfg)
    design=Design(cfg);w,h=design.w,design.h
    shots=cfg['scenes'];counts=[round(c['seconds']*fps) for c in shots]
    if not counts or min(counts)<1 or w%2 or h%2:raise ValueError('Use positive durations and even dimensions.')
    times=np.cumsum([0]+counts)/fps
    last=None;prev=None;burst=0
    dest.parent.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as d:
        wav=Path(d)/'mix.f32';temp=Path(d)/'render.mp4'
        soundscape(wav,shots,times,cfg)
        args=[FF,'-loglevel','error','-nostdin','-f','rawvideo','-pix_fmt','bgr24','-s',f'{w}x{h}','-r',str(fps),'-i','-','-f','f32le','-ar',str(SR),'-ac','1','-i',str(wav),'-c:v','libx264','-preset','fast','-crf',str(cfg.get('crf',17)),'-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart',str(temp)]
        with sp.Popen(args,stdin=sp.PIPE) as p:
            for i,(sc,n) in enumerate(zip(shots,counts)):
                print(f'{i+1}/{len(shots)}  {sc["src"]}  {times[i]:.2f}s',flush=True)
                fx=sc.get('exit') if i+1<len(shots) else None
                crack=Impact((h,w),fx,cfg.get('seed',27)+i) if fx else None
                lead=round(fx['lead']*fps) if fx else 0
                if burst+lead>=n:raise ValueError(f'Scene {i+1} shorter than transitions.')
                for k,img in enumerate(frames(sc,w,h,fps,n)):
                    base=design.overlay(img,sc,i,k/fps)
                    frame=base
                    if k<burst:frame=prev.render(last,base,(k+1)/(burst+1))
                    elif k>=n-lead:frame=crack.cracks(base,(k-n+lead+1)/lead)
                    p.stdin.write(frame.tobytes())
                last=base;prev=crack
                burst=max(1,round(fx['duration']*fps)) if fx else 0
            p.stdin.close()
            if p.wait():raise RuntimeError('FFmpeg encoding failed.')
        temp.replace(dest)
    print(f'{dest}  {w}x{h}  {times[-1]:.2f}s')

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('project',type=Path)
    cli.add_argument('output',type=Path)
    cli.add_argument('--width',type=int,help='Override width for quick previews, preserving aspect ratio.')
    args=cli.parse_args()
    cfg=json.loads(args.project.read_text(encoding='utf-8-sig'))
    target=args.output.resolve()
    if target.suffix.lower()!='.mp4':cli.error('Specify an MP4 output.')
    os.chdir(args.project.resolve().parent)
    for item in [*cfg['scenes'],*(v for sc in cfg['scenes'] for v in sc.get('voice',[])),cfg.get('music',{})]:
        if not item:continue
        if item in cfg['scenes'] and item['src'].startswith('model:'):
            from model_shots import SHOTS
            if item['src'][6:] not in SHOTS:cli.error('Unknown model '+item['src'])
            continue
        if not Path(item['src']).is_file():cli.error(f"Missing local file: {item['src']}")
        if Path(item['src']).resolve()==target:cli.error('Choose an output separate from the sources.')
    if args.width:
        w,h=cfg['size'];cfg['size']=[args.width,2*round(args.width*h/w/2)]
    render(cfg,target)
