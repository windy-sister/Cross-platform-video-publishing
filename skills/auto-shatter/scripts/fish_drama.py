"""Generate only the directed narration in a local take list. No saved credentials."""
from pathlib import Path
import json,os,sys,getpass,argparse,io,wave
import requests


def record(voice,track,token,file):
    req={'text':track['text'],'reference_id':voice,'format':'wav','sample_rate':44100,
         'prosody':{'speed':track.get('speed',1.0),'normalize_loudness':True,'volume':0},
         'temperature':.7,'top_p':.7,'latency':'normal'}
    try:
        res=requests.post('https://api.fish.audio/v1/tts',headers={'model':'drama-3','Authorization':'Bearer '+token},
            json=req,timeout=(12,95),allow_redirects=False)
    except requests.RequestException as exc:
        raise RuntimeError(type(exc).__name__+' during speech generation. No automatic retry.') from None
    if res.status_code!=200:
        detail=''
        try:detail=str(res.json().get('message','')).replace(token,'[redacted]')[:180]
        except Exception:pass
        raise RuntimeError('Fish Audio HTTP '+str(res.status_code)+' '+detail)
    buf=res.content
    if buf[:4]!=b'RIFF':raise RuntimeError('Fish Audio did not return WAV')
    with wave.open(io.BytesIO(buf),'rb') as src:
        rate=src.getframerate();channels=src.getnchannels();width=src.getsampwidth()
        pcm=src.readframes(min(src.getnframes(),len(buf)//width))
    if len(pcm)<rate*.13*width*channels:raise RuntimeError('Empty audio')
    file.parent.mkdir(parents=True,exist_ok=True)
    with file.open('xb') as f:
        with wave.open(f,'wb') as out:
            out.setparams((channels,width,rate,0,'NONE','not compressed'));out.writeframes(pcm)
    print(file.name,round(len(pcm)/rate/width/channels,3),'s',flush=True)

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('takes',type=Path)
    cli.add_argument('--only',nargs='+',type=int,help='One-based take numbers')
    cli.add_argument('--check',action='store_true',help='Local validation only')
    args=cli.parse_args()
    cfg=json.loads(args.takes.read_text(encoding='utf-8-sig'))
    jobs=[]
    root=args.takes.resolve().parent
    for i,item in enumerate(cfg['takes'],1):
        if args.only and i not in args.only:continue
        f=(root/item['src']).resolve()
        if not f.is_relative_to(root) or f.suffix.lower()!='.wav' or not item['text'].strip():cli.error('Expected local WAV and text.')
        if not f.exists():jobs.append((item,f))
    print('drama-3',len(jobs),'new takes,',sum(len(c['text'].encode()) for c,_ in jobs),'UTF-8 bytes',flush=True)
    if not jobs or args.check:sys.exit(0)
    key=os.environ.get('FISH_API_KEY') or getpass.getpass('Fish Audio key (hidden): ')
    if not key:cli.error('Empty key')
    for cue,path in jobs:
        try:record(cfg['reference_id'],cue,key.strip(),path)
        except RuntimeError as e:sys.exit(str(e))
