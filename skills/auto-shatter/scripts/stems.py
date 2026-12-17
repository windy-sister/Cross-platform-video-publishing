"""Export an aligned, dry narration WAV and an SRT from a render project."""
from pathlib import Path
import json,argparse,wave,os
import numpy as np
from render import SR,decode

def tc(seconds):
    ms=round(seconds*1000)
    hours,ms=divmod(ms,3600000);minutes,ms=divmod(ms,60000);sec,ms=divmod(ms,1000)
    return f'{hours:02}:{minutes:02}:{sec:02},{ms:03}'

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project',type=Path)
    parser.add_argument('stem',type=Path)
    args=parser.parse_args()
    target=args.stem.absolute()
    cfg=json.loads(args.project.read_text(encoding='utf-8-sig'))
    os.chdir(args.project.resolve().parent)
    fps=cfg.get('fps',30)
    starts=np.cumsum([0]+[round(sc['seconds']*fps) for sc in cfg['scenes']])/fps
    voice=np.zeros(round(starts[-1]*SR),np.float32)
    subs=[]
    for i,sc in enumerate(cfg['scenes']):
        start,end=starts[i:i+2]
        for cue in sc.get('voice',[]):
            if Path(cue['src']).resolve()==target.with_suffix('.wav'):parser.error('Output overlaps a recording.')
            pcm=decode(cue['src'],gain=cue.get('gain',1))
            a=round((start+cue.get('at',0))*SR)
            b=min(a+len(pcm),round(end*SR))
            if a<0 or b<a or np.any(abs(pcm[b-a:])>.008):parser.error('Check voice duration in scene '+str(i+1))
            voice[a:b]+=pcm[:b-a]
        for a,b,line in sc.get('subs',[]):
            subs.append(f'{len(subs)+1}\n{tc(start+a)} --> {tc(min(end,start+b))}\n{line}\n')
    target.parent.mkdir(exist_ok=True,parents=True)
    target.with_suffix('.srt').write_text('\n'.join(subs),encoding='utf-8-sig')
    with wave.open(str(target.with_suffix('.wav')),'wb') as wav:
        wav.setparams((1,2,SR,0,'NONE','not compressed'))
        wav.writeframes((voice*(31000/max(.01,abs(voice).max()))).astype('<i2').tobytes())
    print(round(starts[-1],3),'seconds,',len(subs),'captions')

