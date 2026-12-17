"""Rebuild the benchmark into a new, editable work directory, offline."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from compose import compose

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('workdir',type=Path)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    work=args.workdir.resolve()
    if work.exists(): raise FileExistsError('Use a new workdir')
    example=Path(__file__).resolve().parents[1]/'example'
    shutil.copytree(example, work)
    subprocess.run([sys.executable,'-X','utf8',str(work/'edit.py')],check=True)
    plan=json.loads((work/'plan.json').read_text('utf-8'))
    ff=os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'
    for shot in plan['shots']:
        frames=work/'frames'/Path(shot['file']).stem
        if not frames.is_dir(): continue
        # JPEGs decode full-range. Restore the capture's range before concatenation
        # so the first clip's full-range flag cannot propagate to the whole film.
        color=['-vf','scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']
        if frames.name=='glass':
            color=['-vf','scale=in_range=pc:out_range=tv,format=yuv420p','-color_range','tv']
        subprocess.run([ff,'-v','error','-framerate','25','-i',str(frames/'%04d.jpg'),*color,'-c:v','libx264','-crf','14',str(work/shot['file'])],check=True)
        shot['start']=0
    planpath=work/'rebuild-plan.json'
    planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2),'utf-8')
    compose(planpath,args.output)

if __name__=='__main__': main()
