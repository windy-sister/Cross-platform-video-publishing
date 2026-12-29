import json,numpy as np,imageio_ffmpeg,subprocess as sp,wave,math,re
from pathlib import Path
ff=imageio_ffmpeg.get_ffmpeg_exe()
def read(f,af='anull',rate=48000,chan=1):
 return np.frombuffer(sp.check_output([ff,'-v','error','-i',str(f),'-af',af,'-ar',str(rate),'-ac',str(chan),'-f','f32le','-']),np.float32).reshape(-1,chan)
def write(f,a,sr=48000):
 with wave.open(str(f),'wb') as w:
  w.setparams((a.shape[1],2,sr,0,'NONE',''));w.writeframes((a.clip(-1,1)*32767).astype('<i2').tobytes())
def load(f):return json.loads(Path(f).read_text(encoding='utf-8-sig'))
def save(f,a):Path(f).write_text(json.dumps(a,ensure_ascii=False,indent=1),encoding='utf8')
def prepare():
 data=load('timing.json')
 dry=np.zeros((math.ceil(data['totalSec']*60)*800,1),np.float32)
 for r in data['lines']:
  n=r['index']; a=read(f'voice/{n:02}.wav','silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse,silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse')
  st=round(r['startSec']*48000); dry[st:st+len(a)]=a*min(.118/np.sqrt((a*a).mean()),.975/np.max(abs(a)))
 write('record/dry.wav',dry)
if __name__=='__main__':prepare()
