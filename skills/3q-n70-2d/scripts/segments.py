"""按镜头缓存合成后的完整 RGB 帧，音轨始终另混。--shots 以 1 开始，供局部预览。"""
import hashlib,json,os,sys,io,zipfile,tempfile
from pathlib import Path
from PIL import Image
import director
from motion import scene_frame,scenes,image
import argparse

def sha(p):
    with p.open('rb') as handle:return hashlib.file_digest(handle,'sha256').hexdigest()
def signature():
    import layout,PIL
    folder=Path(__file__).resolve().parent
    return [PIL.__version__,*[sha(p) for p in sorted(folder.glob('*.py'))],sha(layout.LOGO),
        *[sha(Path(layout.font(46,num).path)) for num in (True,False)]]

def stream_for(plan,root,subs,selection=None):
    image.cache_clear()
    if not plan.get('cache') and not selection:
        yield from scenes(plan,root,subs);return
    folder=root/'.036-cache'
    if plan.get('cache'):folder.mkdir(exist_ok=True)
    shots=plan['shots'];f=0;fingerprint=signature()
    hashes={}
    for i,s in enumerate(shots):
        start=f;n=s['frames'];f+=n
        if selection and i+1 not in selection:continue
        neighbours=shots[max(0,i-1):i+2]
        inputs={}
        for row in neighbours:
            for name in director.assets(row):
                if name not in hashes:hashes[name]=sha(root/name)
                inputs[name]=hashes[name]
        payload=[fingerprint,subs,i,start,neighbours,inputs,plan.get('section'),plan.get('_first'),plan.get('_ai_start')]
        key=hashlib.sha256(json.dumps(payload,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
        target=folder/(key+'.zip')
        if plan.get('cache') and target.exists():
            try:
                with zipfile.ZipFile(target) as z:
                    valid=z.namelist()==[f'{j}.png' for j in range(n)] and not z.testzip()
            except (zipfile.BadZipFile,OSError,EOFError):valid=False
            if valid:
                print('036 cache hit',i+1,file=sys.stderr)
                with zipfile.ZipFile(target) as z:
                    for j in range(n):
                        with Image.open(io.BytesIO(z.read(f'{j}.png'))) as pic:yield pic.convert('RGB')
                continue
        if not plan.get('cache'):
            for j in range(n):yield scene_frame(plan,root,subs,i,start,j)
            continue
        with tempfile.TemporaryDirectory(dir=folder) as td:
            path=Path(td)/'frames.zip'
            with zipfile.ZipFile(path,'w') as z:
                for j in range(n):
                    frame=scene_frame(plan,root,subs,i,start,j)
                    with z.open(f'{j}.png','w') as handle:frame.save(handle,format='PNG',compress_level=1)
                    yield frame
            os.replace(path,target)

def preview():
    from render import check_plan
    import subprocess as sp,imageio_ffmpeg
    p=argparse.ArgumentParser(description='局部无声预览，保留全片帧号和相邻转场。')
    p.add_argument('plan',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--shots',type=int,nargs='+',required=True)
    args=p.parse_args();data=json.loads(args.plan.read_text(encoding='utf-8-sig'))
    root=args.plan.parent
    _,subs,engine=check_plan(data,root)
    if engine!='scenes' or not all(1<=i<=len(data['shots']) for i in args.shots):raise ValueError('仅限有效的新题镜号')
    if args.out.exists() or args.out.suffix.lower()!='.mp4':raise ValueError('请另存为新的 MP4')
    with tempfile.TemporaryDirectory(dir=args.out.parent) as td:
        temp=Path(td)/'clip.mp4'
        with sp.Popen([imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r','24','-i','-','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-an',str(temp)],stdin=sp.PIPE) as proc:
            try:
                for frame in stream_for(data,root,subs,set(args.shots)):proc.stdin.write(frame.tobytes())
            finally:proc.stdin.close()
            if proc.wait():raise RuntimeError('局部渲染失败')
        with args.out.open('xb') as handle:handle.write(temp.read_bytes())
if __name__=='__main__':preview()

