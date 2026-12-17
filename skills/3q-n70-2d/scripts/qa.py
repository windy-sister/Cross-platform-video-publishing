"""用法 python scripts/qa.py plan.json report.json [final.mp4]。不修改成片。"""
from pathlib import Path
import sys, json, subprocess, re, tempfile
from math import hypot, radians, sin, cos, pi
import numpy as np
from PIL import Image,ImageDraw
import imageio_ffmpeg
import film, layout, director
from motion import validate,scene_frame,gear_state,steering_state,wheel_angle,MECH
from render import flag,check_plan
OK,BAD,WAIT,NA='通过','失败','待核验','不适用'
def cross(a,b):
    return min(a[2],b[2])-max(a[0],b[0])>3 and min(a[3],b[3])-max(a[1],b[1])>3

def preflight(plan,root):
    _,_,engine=check_plan(plan,root)
    if engine=='n70-reference':
        return {'案例模式':NA,'原因':'固定时间轴用原片复核，通用镜头预检不适用'}
    validate(plan)
    problems=[];warn=[];metrics={};index=0;qty=0
    from visual_intent import review
    warn.extend(review(plan['shots']))
    import vehicle_link
    warn.extend(vehicle_link.validate(plan,root))
    total_frames=sum(s['frames'] for s in plan['shots'])
    bg_frames={}
    prev_bg=None
    for i,s in enumerate(plan['shots']):
        n=s['frames'];k=s['kind']
        if type(n)!=int or n<1:raise ValueError('镜头帧数错误')
        sec_text=(s.get('section') or plan.get('section') or plan.get('topic') or '').strip()
        if not sec_text:problems.append([i+1,'缺少左上角 N70 眉题 section（请在镜内或 plan 顶层填写 section）'])
        if s.get('typography',{}).get('align')=='center':warn.append([i+1,'标题使用了居中对齐，036 N70 标准应为左对齐'])
        bg=s.get('background')
        if bg and not s.get('continue_drive'):
            if prev_bg==bg and len(plan['shots'])>=3:problems.append([i+1,'相邻镜头复用了同一静帧背景，易触发构图重复拦截，请更换背景或改用不同视角/原生 2D 组件',bg])
            bg_frames[bg]=bg_frames.get(bg,0)+n
        prev_bg=bg if not s.get('continue_drive') else None
        samples={0,n-1,n//2,n//4,3*n//4}
        if s.get('transition','cut')!='cut':
            w=s.get('transition_frames',10);samples.update([w//4,w//2,3*w//4,w-1,w])
        if i+1<len(plan['shots']):
            nxt=plan['shots'][i+1]
            if nxt.get('transition','cut')!='cut':
                samples.update([n-1,n-nxt.get('transition_frames',10)//2])
        end=0
        for c in s.get('cues',[]):
            if not end<=c['start']<c['end']<=n:raise ValueError('字幕越界或重叠')
            end=c['end'];samples.update([c['start'],end-1])
        samples.update(s.get('beats',[]))
        if k in ('wind','compare','interval','years','bill','charging','weekly','energy') and not (k=='wind' and s.get('wind_layout','flow')=='flow'):
            hold=n-(s['beats'][2] if s.get('beats') else round(n*2/3))
            if hold<19:warn.append([i+1,'结果停留可能不足 0.8 秒',hold])
        if k in MECH and not s.get('note'):warn.append([i+1,'检查右下原理示意说明'])
        if k=='hero' and not s.get('background') and s.get('stage')!='lake':problems.append([i+1,'缺少整车背景'])
        if k in ('engine','electric','awd'):
            for u in range(n):
                if abs(director.spin(s,u)-director.spin(s,u+1)-s.get('wheel_dps',96)/24)>1e-6:raise ValueError('轮速断点')
            metrics[f'第{i+1}镜示意轮速°/秒']=s.get('wheel_dps',96)
        if not s.get('background') and s.get('background_mode') not in ('diagram','studio'):warn.append([i+1,'未指定空景，当前仅显示程序棚景。正式交付前生成本期背景或明确选择其他背景'])
        if k in ('drive','wind'):
            metrics[f'第{i+1}镜行驶距离px']=director.ramp(s,n)-director.ramp(s,0)
            warn.append([i+1,'检查侧视轮心、轮拱与地面接触，跟拍时核对路面标线'])
        if 'car' in s:warn.append([i+1,'核对实拍、生成回执、机位、配置及车牌'])
        for z in s.get('layers',[]):
            a=z.get('start',0);b=z.get('end',n)
            samples.update([a,(a+b)//2,b-1,min(b-1,a+z.get('duration',b-a))])
        if k in ('engine','electric'):
            film.scene_angle=director.spin(s,0)
            err=0
            for f in range(n):
                for j in (0,pi):
                    px,py,sy=film.piston(0,0,(film.v.S[5 if k=='engine' else 6]+f)*.211+j,1)
                    err=max(err,abs(hypot(px,py-sy)-99))
            metrics['连杆长度最大误差']=err
            if err>1e-6:raise ValueError('连杆长度漂移')
        if k=='gears':
            a,b=s['teeth']
            for u in range(n):
                x,y=gear_state((a,b),index+u,s.get('speed_deg',36))
                if abs(a*x+b*(y-pi)-pi)>1e-6:raise ValueError('啮合相位偏移')
            metrics['齿轮相位']=OK
        if k in ('steering','overhead'):
            l,t=s['wheelbase'],s['track']
            for u in range(1,n+1):
                front_fixed=s.get('front_fixed')
                center,angles=steering_state(s['front_deg'],s['rear_deg']*director.smooth((u/n-s.get('rear_at',.25))/.24) if front_fixed else s['rear_deg'],l,t,1 if front_fixed else u/n)
                if center is None:continue
                for j,angle in enumerate(angles):
                    dx=center[0]-(t/2 if j%2==0 else -t/2);dy=center[1]-(l if j<2 else 0)
                    if abs(dx*sin(radians(angle))+dy*cos(radians(angle)))>1e-6:raise ValueError('左右轮瞬心不一致')
            metrics['几何瞬心']=OK
        for u in sorted(samples):
            boxes=[]
            def trace(text,box):
                if not text:return
                if box[0]<56 or box[2]>1024 or box[1]<112 or box[3]>1740:problems.append([index+u,'文字越界',text])
                if box[1]<194 and box[2]>850:problems.append([index+u,'文字进入商标区',text])
                for old,rect in boxes:
                    if cross(box,rect):problems.append([index+u,'文字区域相交',old,text])
                boxes.append((text,box))
            layout.TRACE=trace
            try:scene_frame(plan,root,flag(plan,'subtitles'),i,index,u)
            finally:layout.TRACE=None
            qty+=1
        index+=n
    if len(plan['shots'])>=4 and total_frames>0:
        for bg,used in bg_frames.items():
            if used/total_frames>0.38:
                problems.append([0,f'同一静帧背景 {bg} 占全片 {used/total_frames:.0%}，超过 38% 上限，易触发构图重复拦截'])
        if total_frames>=24*25 and not any(s.get('kind') in ('hero','drive','wind','overhead','cutaway') and s.get('car') for s in plan['shots']):
            problems.append([0,'036 正式成片必须围绕具体汽车车型，至少包含 1 个目标车型的实车镜头（hero/drive/wind/overhead/cutaway + car），不能只做无车纯原理图解'])
        if len(plan['shots'])>=5:
            flat_count=sum(1 for s in plan['shots'] if not s.get('background'))
            if flat_count/len(plan['shots'])>0.5:
                problems.append([0,f'有 {flat_count}/{len(plan["shots"])} 个镜头使用纯色程序底板（无实景背景），易呈 PPT 感；请为主要镜头配置带纵深与冷暖光影的暗调实景/工业空间 AI 空景'])
            flow_count=sum(1 for s in plan['shots'] if s.get('kind')=='flow')
            if flow_count>1:
                problems.append([0,f'全片使用了 {flow_count} 个纯文字框流程图（flow），易呈 PPT 感；请改用实车动态、custom 自定义 2D 物理动效或场景化部件演示'])
    return {'状态':BAD if problems else OK,'版面抽帧数':qty,'几何模型':metrics,'问题':problems[:40],'复核提示':warn}

def inspect(plan,path):
    ff=imageio_ffmpeg.get_ffmpeg_exe()
    args=[ff,'-hide_banner','-threads','3','-i',str(path),'-vf','scale=180:320:flags=area,showinfo','-pix_fmt','rgb24','-f','rawvideo','-']
    last=None;starts=[];span=0;f=0;logos=[];black=[];wheel=[];lookup={}
    if plan.get('engine')=='n70-reference':
        for a,b,x,y in ((417,683,265,1212),(683,950,296,1272),(2417,2555,217,702),(2683,2736,217,702)):
            for n in range(a,b):lookup[n]=(x//6,y//6,a)
    else:
        off=0
        for s in plan['shots']:
            if s['kind'] in ('engine','electric','awd') and s.get('wheel_dps',96)==96:
                for n in range(off+s.get('transition_frames',10),off+s['frames']):
                    lookup[n]=(36,117,off) if s['kind']=='awd' else (44,202,off)
            off+=s['frames']
    rois={}
    with tempfile.TemporaryFile() as log,subprocess.Popen(args,stdout=subprocess.PIPE,stderr=log) as p:
        while True:
            raw=p.stdout.read(180*320*3)
            if not raw:break
            img=np.frombuffer(raw,np.uint8).reshape(320,180,3)
            crop=img[19:31,145:159]
            if ((crop[:,:,1]>135)&(crop[:,:,0]<180)&(crop[:,:,2]<140)).sum()<3:logos.append(f)
            if img.mean()<7:black.append(f)
            cur=img[92:243,15:165].astype(np.int16)
            if last is not None and np.abs(cur-last).mean()<.48:span+=1
            else:
                if span>=48:starts.append([f-1-span,f-1])
                span=0
            last=cur
            if f in lookup:
                x,y,a=lookup[f];roi=img[y-10:y+10,x-10:x+10,1].astype(np.int16)
                rois[f]=roi
                if f-90>=a and f-90 in rois and f-1 in rois:
                    wheel.append([np.abs(roi-rois[f-1]).mean(),np.abs(roi-rois[f-90]).mean()])
            f+=1
        if span>=48:starts.append([f-1-span,f-1])
        if p.wait()!=0:raise ValueError('视频解码失败')
        log.seek(0);raw=log.read().decode('utf8','replace')
    pts=[float(x) for x in re.findall(r'n[:]\s*\d+\s+pts:\s*-?\d+\s+pts_time:([0-9.]+)',raw)]
    streams=raw.split('Stream mapping:')[0]
    audio='Audio:' in streams
    synced=len(pts)==f and all(abs(x-i/24)<.001 for i,x in enumerate(pts))
    errors=[]
    if not synced or f!=plan['frames'] or '1080x1920' not in streams:errors.append('分辨率、帧数或时间戳不匹配')
    if audio!=(flag(plan,'narration') or flag(plan,'bgm')):errors.append('声轨开关与实际输出不符')
    if black:errors.append('疑似黑帧')
    if len(logos)>=max(2,f//10):errors.append('连续或大量帧疑似缺少商标，请抽帧复核')
    rotations=NA if not lookup else WAIT
    if wheel:
        first,cycle=np.mean(wheel,axis=0)
        rotations={'状态':OK if first>2 and cycle<first*.35 else WAIT,'相邻帧差':round(float(first),3),'90帧差':round(float(cycle),3),'样本':len(wheel)}
    return {'状态':BAD if errors else OK,'解码帧':f,'时间戳连续':synced,'声轨存在':audio,'错误':errors,'低变化区间':starts,'疑似缺标帧':logos[:24],'疑似黑帧':black[:24],'左轮周期抽检':rotations}
def main(src,dst,video=None):
    p=Path(src);plan=json.loads(p.read_text(encoding='utf-8-sig'))
    report={'人工连续听看、口播同步与素材授权':WAIT,'车型与真实机位':WAIT if any('car' in s for s in plan.get('shots',[])) else NA,'自动识别词与干声复听':WAIT if plan.get('alignment') else NA}
    fail=False
    try:
        report['计划']=preflight(plan,p.parent)
        if plan.get('alignment'):
            report['识别与定稿差异，须复听']=plan['alignment'].get('transcript_check')
            report['关键词落帧']=plan['alignment'].get('matches')
        fail=report['计划'].get('状态')==BAD
        if video:
            report['输出']=inspect(plan,video)
            fail|=report['输出']['状态']==BAD
    except Exception as e:
        report['校验错误']=str(e);fail=True
    report['自动检查']=BAD if fail else OK
    with Path(dst).open('x',encoding='utf8') as h:json.dump(report,h,ensure_ascii=False,indent=2)
    if fail:raise SystemExit(1)
if __name__=='__main__':main(*sys.argv[1:])
