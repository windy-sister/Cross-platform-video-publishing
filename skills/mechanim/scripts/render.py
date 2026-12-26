"""MechAnim: convert an approved part/camera timeline to a vertical film."""
from pathlib import Path
import argparse, json, math, os, shutil, subprocess, tempfile
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont
from brand3q import brand

def fps_for(p):
    # Unversioned 1.0 plans expressed their frame numbers at 30 fps.
    return p.get("fps",30)

def glide(p,a):
    return a[0] in p.get("glide_starts",[])

def camera_at(p,f):
    ks=p["camera"]
    if "fps" not in p: return value(ks,f,None)
    if f<=ks[0][0]: return ks[0][1:]
    for i,(a,b) in enumerate(zip(ks,ks[1:])):
        if f>b[0]: continue
        dt=b[0]-a[0]
        u=(f-a[0])/dt
        if glide(p,a):return [x+(y-x)*u for x,y in zip(a[1:],b[1:])]
        v=.5*(u+u**3+4*u**4-4*u**5) if i==0 and a[0]==0 else .5-.5*math.cos(math.pi*u)
        left,right=list(a[1:]),list(b[1:])
        # Extend adjacent tracking segments through the blend for matching end velocities.
        if i and glide(p,ks[i-1]):
            prev=ks[i-1]
            left=[x+(x-y)*u*dt/(a[0]-prev[0]) for x,y in zip(a[1:],prev[1:])]
        if i+2<len(ks) and glide(p,b):
            nxt=ks[i+2]
            right=[x+(y-x)*(u-1)*dt/(nxt[0]-b[0]) for x,y in zip(b[1:],nxt[1:])]
        result=[x+(y-x)*v for x,y in zip(left,right)]
        result[3]=a[4]*math.exp(math.log(b[4]/a[4])*v)
        return result
    return ks[-1][1:]

def validate(p):
    if type(fps_for(p))!=int or fps_for(p) not in (30,60): raise ValueError("fps 仅支持 30 或 60")
    if p.get("aspect_ratio","9:16") != "9:16":
        raise ValueError("仅支持 9:16")
    n=p["frames"]
    if type(n)!=int or not 1<=n<=108000 or not p["parts"] or not p["camera"]:
        raise ValueError("检查帧数、零件和相机")
    ids=set()
    def keys(rows,size):
        prev=-1
        for k in rows:
            if len(k)!=size or type(k[0])!=int or not prev<k[0]<=n or not all(math.isfinite(a) for a in k):
                raise ValueError("关键帧须严格递增，且在时间轴内")
            prev=k[0]
    keys(p["camera"],7)
    if any(k[4]<=0 for k in p["camera"]): raise ValueError("机位宽度应为正")
    if p.get("glide_starts") and ("fps" not in p or not set(p["glide_starts"])<={k[0] for k in p["camera"][:-1]}):
        raise ValueError("连续跟拍需指定 fps 和有效的相机段起帧")
    for a,b in zip(p["camera"],p["camera"][1:]):
        if glide(p,a) and (a[4]!=b[4] or math.dist(a[1:4],b[1:4])>.18*a[4] or math.dist(a[5:],b[5:])>24):
            raise ValueError("同景别跟拍应保持宽度，仅小幅移动")
    for item in p["parts"]:
        if item["id"] in ids or ("parent" in item and item["parent"] not in ids):
            raise ValueError("零件重名或父件未先定义")
        ids.add(item["id"])
        keys(item.get("motion",[]),7)
        keys(item.get("glow",[]),2)
    for field in ("titles","subtitles","notes"):
        last=0
        for a,b,s in p.get(field,[]):
            if not last<=a<b<=n or not s.strip() or "\n" in s: raise ValueError(field+" 时段或文字无效")
            last=b
    for f in p.get("events",[]):
        if not 0<=f<n: raise ValueError("动作超出片长")
        for a,b in zip(p["camera"],p["camera"][1:]):
            if a[0]<f<b[0] and a[1:]!=b[1:] and not glide(p,a): raise ValueError("移镜压住关键动作 "+str(f))
    if not p.get("voice") and not p.get("silent"): raise ValueError("请指定定稿音频 voice，或显式启用 silent 技术预览")

def value(keys,f,default,linear=False):
    if not keys: return default
    if f<=keys[0][0]: return keys[0][1:]
    for a,b in zip(keys,keys[1:]):
        if f<=b[0]:
            u=(f-a[0])/(b[0]-a[0])
            if not linear: u=u*u*(3-2*u)
            return [x+(y-x)*u for x,y in zip(a[1:],b[1:])]
    return keys[-1][1:]

def make(item,folder):
    import engine as e
    g=e.Mesh()
    palette={k:getattr(e,k) for k in ("steel","shine","gun","black","rubber","red","copper","bronze","orange","white","dark")}
    palette.update(air=(.2,.6,1,5),fuel=(1,.43,.03,4))
    c=palette[item.get("material","steel")]
    k=item["shape"]
    r=item.get("r",.3)
    if k=="sphere":
        g.lathe([(r*math.cos(t),r*math.sin(t)) for t in e.np.linspace(math.pi,0,49)],c)
    elif k=="cylinder":
        d=item["length"]/2
        ri=item.get("inner",0)
        if not 0<=ri<r or d<=0: raise ValueError("管径或长度无效")
        g.cyl(-d,d,r,c,ri)
    elif k=="box": g.box(0,0,0,*item["size"],c)
    elif k=="lathe":
        g.lathe(item["profile"],c,arc=tuple(math.radians(v) for v in item.get("arc",[0,360])))
    elif k=="obj":
        verts=[];faces=[]
        for line in (folder/item["file"]).read_text("utf-8-sig").splitlines():
            row=line.partition("#")[0].split()
            if not row: continue
            if row[0]=="v": verts.append(list(map(float,row[1:4])))
            if row[0]=="f":
                idx=[int(v.split("/")[0]) for v in row[1:]]
                if any(i==0 or not -len(verts)<=i<=len(verts) for i in idx): raise ValueError("OBJ 索引无效")
                pts=[verts[i-1 if i>0 else i] for i in idx]
                faces.extend([[pts[0],a,b] for a,b in zip(pts[1:],pts[2:])])
        if not faces: raise ValueError("OBJ 无面")
        v=e.np.asarray(faces)
        normals=e.unit(e.np.cross(v[:,1]-v[:,0],v[:,2]-v[:,0]))
        g.add(v,e.np.repeat(normals[:,None,:],3,axis=1),c,e.I)
    else: raise ValueError("未知几何类型 "+str(k))
    return g

@lru_cache(None)
def font(size):
    for name in (os.getenv("MECHANIM_FONT"),os.getenv("N70_FONT"),"msyhbd.ttc","NotoSansCJK-Bold.ttc","NotoSansSC-Bold.ttf","PingFang.ttc"):
        if not name: continue
        try: return ImageFont.truetype(name,size,index=2 if name=="NotoSansCJK-Bold.ttc" else 0)
        except OSError: pass
    raise RuntimeError("用 MECHANIM_FONT 指定已授权的中文粗体字体")

def layer(p,f):
    im=Image.new("RGBA",(1080,1920))
    d=ImageDraw.Draw(im)
    def text(x,y,s,size,width,anchor="mm",fill="#f8fafc",edge=2):
        if not s: return
        while font(size).getlength(s)>width and size>24: size-=2
        if font(size).getlength(s)>width: raise ValueError("文字过长，请分句")
        d.text((x,y),s,font=font(size),anchor=anchor,fill=fill,stroke_width=edge,stroke_fill="#090b0f")
    def line(k):return next((s for a,b,s in p.get(k,[]) if a<=f<b),"")
    text(540,242,line("titles"),92,946)
    if os.getenv("THREEQ_SUBTITLES")!="0": text(540,1554,line("subtitles"),56,930,edge=5)
    first=p.get("first_ai",0)
    note=line("notes")
    if first is not None and first<=f<first+round(4.7*fps_for(p)):
        note=" · ".join(dict.fromkeys(filter(None,["画面为AI示意",note])))
    text(1016,1710,note,29,910,"rm","#b0bcc9",1)
    brand(im)
    return im

def render(path,out):
    p=json.loads(path.read_text("utf-8-sig"))
    validate(p)
    fps=fps_for(p)
    if out.exists():raise FileExistsError(out)
    if os.getenv("THREEQ_ASPECT","9:16")!="9:16":raise ValueError("宿主画幅必须为 9:16")
    n=p["frames"]
    cmd=[os.getenv("FFMPEG_EXE") or shutil.which("ffmpeg") or __import__("imageio_ffmpeg").get_ffmpeg_exe(),"-v","error","-nostdin","-f","rawvideo","-pix_fmt","rgb24","-s","1080x1920","-r",str(fps),"-i","pipe:0"]
    audio=[]
    for key in ["voice","bgm"]:
        if key=="bgm" and os.getenv("THREEQ_BGM")=="0": continue
        if p.get(key):
            target=(path.parent/p[key]).resolve(strict=True)
            cmd.extend(["-i",str(target)])
            audio.append(key)
    if audio:
        mix=[]
        for j,key in enumerate(audio,1):
            gain=1 if key=="voice" else float(p.get("bgm_gain",.07))
            mix.append(f"[{j}:a]aresample=48000,volume={gain},apad,atrim=end_sample={48000*n//fps}[a{j}]")
        mix.append("".join(f"[a{i+1}]" for i in range(len(audio)))+f"amix=inputs={len(audio)}:normalize=0,alimiter=limit=0.94:level=0:latency=1[a]")
        cmd+=["-filter_complex",";".join(mix),"-map","0:v","-map","[a]","-c:a","aac","-ar","48000","-ac","2","-b:a","192k"]
    cmd+=["-c:v","libx264","-crf","15","-preset","fast","-pix_fmt","yuv420p","-vf","scale=out_color_matrix=bt709","-colorspace","bt709","-color_primaries","bt709","-color_trc","bt709","-metadata","keywords=3Q智能,机械联动动画","-movflags","+faststart+use_metadata_tags"]
    import engine as e
    models=[(part,make(part,path.parent)) for part in p["parts"]]
    def draw(f):
        x,y,z,w,az,el=camera_at(p,f)
        e.camera((x,y,z),math.radians(az),math.radians(el),w)
        e.pr["time"].value=f/fps
        e.pr["flow"].value=1
        e.pr["breath"].value=1
        transforms={}
        for ob,mesh in models:
            x,y,z,i,j,k=value(ob.get("motion"),f,ob.get("pose",[0]*6),ob.get("linear",False))
            m=transforms.get(ob.get("parent"),e.I)@e.T(x,y,z)@e.rz(math.radians(k))@e.ry(math.radians(j))@e.rx(math.radians(i))
            transforms[ob["id"]]=m
            a,b=ob.get("visible",[0,n])
            if a<=f<b: mesh.draw(m,value(ob.get("glow"),f,[0])[0])
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        dst=Path(tmp)/"result.mp4"
        with subprocess.Popen(cmd+[str(dst)],stdin=subprocess.PIPE) as proc:
            try:
                for f in range(n):
                    fast=any(a[0]<=f<=b[0] and a[1:]!=b[1:] and not glide(p,a) for a,b in zip(p["camera"],p["camera"][1:]))
                    samples=8 if fast else 3
                    times=[min(n-1,max(0,f+(.499 if fast else .36)*((i+.5)/samples-.5))) for i in range(samples)]
                    proc.stdin.write(e.accumulate(layer(p,f),times,draw,f))
            finally: proc.stdin.close()
            if proc.wait(): raise RuntimeError("FFmpeg 编码失败")
        if out.exists(): raise FileExistsError(out)
        dst.rename(out)

if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("plan",type=Path)
    cli.add_argument("output",type=Path)
    args=cli.parse_args()
    render(args.plan.resolve(),args.output.resolve())

