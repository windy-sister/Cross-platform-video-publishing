"""Render a 25 fps same-source double-panel sequence. Usage: compose.py plan.json output.mp4"""
import argparse
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

def compose(plan_path, output):
    base = plan_path.resolve().parent
    plan = json.loads(plan_path.read_text('utf-8-sig'))
    ff = os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'
    probe = os.environ.get('FFPROBE') or shutil.which('ffprobe') or str(Path(ff).with_name('ffprobe'+Path(ff).suffix))
    output=output.resolve()
    if output.exists(): raise FileExistsError(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    vf = ('fps=25,setsar=1,split=2[o][z];[z]scale=90:160,boxblur=9,scale=1080:1920,setsar=1,eq=brightness=-0.15[bg];'
          '[o]scale=1080:810:force_original_aspect_ratio=increase,crop=1080:810,setsar=1,split[a][b];'
          '[bg][a]overlay=0:150[x];[x][b]overlay=0:960,setsar=1[v]')
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp)
        def run(*args): subprocess.run([ff,'-v','error','-nostdin',*map(str,args)],cwd=work,check=True)
        def info(path):
            return json.loads(subprocess.check_output([probe,'-v','error','-show_streams','-of','json',str(path)]))['streams']
        names=[]
        total=0
        for i,s in enumerate(plan['shots']):
            n=s['frames']
            if type(n)!=int or n<1 or s['start']<0: raise ValueError(s)
            dest=work/f'{i:04}.mp4'
            run('-ss',s['start'],'-i',base/s['file'],'-filter_complex_threads',2,'-filter_complex',vf,'-map','[v]','-frames:v',n,'-an','-c:v','libx264','-preset','ultrafast','-threads',3,dest)
            if int(info(dest)[0]['nb_frames'])!=n: raise ValueError(f'Short source: {s}')
            names.append('file '+dest.name)
            total+=n
        (work/'clips.txt').write_text('\n'.join(names),'ascii')
        shutil.copyfile(base/plan['captions'],work/'caption.ass')
        run('-f','concat','-safe',0,'-i','clips.txt','-i',base/plan['mix'],'-map','0:v','-map','1:a:0','-vf','ass=caption.ass,setsar=1','-t',total/25,'-c:v','libx264','-preset','veryfast','-threads',8,'-crf',18,'-c:a','aac','-b:a','192k','-movflags','+faststart','result.mp4')
        video,audio=info(work/'result.mp4')[:2]
        if int(video['nb_frames'])!=total or abs(float(audio['duration'])-total/25)>.05: raise ValueError('Audio/video duration mismatch')
        shutil.copyfile(work/'result.mp4',output)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('plan',type=Path)
    p.add_argument('output',type=Path)
    a=p.parse_args()
    compose(a.plan,a.output)
