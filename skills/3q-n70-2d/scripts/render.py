"""036 原生渲染入口。调用者负责文案确认与音频生成，脚本离线合成。"""
import json, os, sys, subprocess as sp, math, tempfile
from pathlib import Path
import imageio_ffmpeg
from motion import scenes,validate
import director

RATE=24
def require(ok,msg):
    if not ok:raise ValueError(msg)

def flag(plan,key):
    override=os.getenv('THREEQ_'+key.upper())
    val=plan.get(key,key=='subtitles') if override is None else override=='1'
    require(type(val)==bool and override in (None,'0','1'),key+' 需要布尔值')
    return val

def check_plan(plan,root):
    require(plan.get('aspect','9:16')=='9:16' and plan.get('aspect_ratio','9:16')=='9:16' and os.getenv('THREEQ_ASPECT','9:16')=='9:16','仅支持 9:16')
    require(plan.get('fps',24)==RATE and plan.get('width',1080)==1080 and plan.get('height',1920)==1920,'需 1080×1920，24 fps')
    frames=plan['frames']
    low=max(8,int(os.getenv('THREEQ_MIN_SECONDS','8')))
    high=min(180,int(os.getenv('THREEQ_MAX_SECONDS','180')))
    require(type(frames)==int and RATE*low<=frames<=RATE*high,'时长超出模板或任务允许范围')
    subs=flag(plan,'subtitles')
    engine=plan.get('engine','scenes')
    if engine=='n70-reference':
        require(frames==3197 and not plan.get('shots'),'原案例限定 3197 帧，新选题请使用 scenes')
    else:
        require(engine=='scenes','未知引擎')
        shots=plan['shots']
        from car_generation import verify
        verify(plan,root)
        require(all(type(s['frames'])==int and s['frames']>0 for s in shots) and sum(s['frames'] for s in shots)==frames,'镜头帧数与总帧数不一致')
        director.validate(plan,root)
        import vehicle_link
        vehicle_link.validate(plan,root)
        validate(plan)
        for s in shots:
            end=0
            for c in s.get('cues',[]):
                require(0<=end<=c['start']<c['end']<=s['frames'],'字幕越界或重叠')
                end=c['end']
    for key in ('narration','bgm'):
        if flag(plan,key):
            filename=plan.get(key+'_path')
            require(isinstance(filename,str) and filename and (root/filename).is_file(),key+' 已开启，请提供对应音轨')
            if key=='bgm':
                vol=plan.get('bgm_volume',.14)
                require(type(vol) in (float,int) and 0<=vol<=1,'无效音量')
    return frames,subs,engine

def main(plan_file,target):
    path=Path(plan_file).resolve()
    root=path.parent
    target=Path(target).resolve()
    plan=json.loads(path.read_text(encoding='utf-8-sig'))
    require(target.suffix.lower()=='.mp4' and not target.exists(),'请使用未占用的 MP4 输出路径')
    frames,subs,engine=check_plan(plan,root)
    if engine=='n70-reference':
        import film
        stream=(film.frame(f,subs) for f in range(frames))
    else:
        from segments import stream_for
        stream=stream_for(plan,root,subs)
    inputs=[];filters=[]
    for key,vol in [('narration',1),('bgm',plan.get('bgm_volume',.14))]:
        if not flag(plan,key):continue
        filename=plan.get(key+'_path')
        i=len(filters)+1
        inputs+=['-i',str(root/filename)]
        filters.append(f'[{i}:a]aresample=48000,volume={vol},apad,atrim=duration={frames/RATE}[a{i}]')
    ff=imageio_ffmpeg.get_ffmpeg_exe()
    args=[ff,'-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size','1080x1920','-framerate','24','-i','pipe:0',*inputs]
    if filters:
        label=''.join(f'[a{i+1}]' for i in range(len(filters)))
        graph=';'.join(filters)+f';{label}amix=inputs={len(filters)}:normalize=0,alimiter=limit=0.95:level=0:latency=1[mix]'
        args+=['-filter_complex',graph,'-map','0:v','-map','[mix]','-ac','2','-c:a','aac','-b:a','192k']
    else:args+=['-an']
    args+=['-c:v','libx264','-threads','5','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart']
    target.parent.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        tmp=Path(folder)/'out.mp4'
        with sp.Popen(args+[str(tmp)],stdin=sp.PIPE) as proc:
            try:
                for frame in stream:proc.stdin.write(frame.tobytes())
            finally:proc.stdin.close()
            require(proc.wait()==0,'编码失败')
        with tmp.open('rb') as src, target.open('xb') as dst:
            import shutil
            shutil.copyfileobj(src,dst)

if __name__=='__main__':
    if len(sys.argv)!=3:raise SystemExit('python scripts/render.py plan.json final.mp4')
    main(*sys.argv[1:])
