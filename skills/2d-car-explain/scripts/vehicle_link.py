"""Geometry shared by the primary side-view compositor, project overlays & transitions."""
from math import sin,hypot,isfinite
from motion_math import wheel_angle_deg
from pathlib import Path
import hashlib
def pose(s,u,size):
    from director import ramp
    w=s.get('width',890); h=round(size[1]*w/size[0])
    dist=ramp(s,u)
    x=round(s.get('_start_x',s.get('x',540))+(1-s.get('track',1))*(dist-s.get('distance_start',0)))
    base=s.get('ground',1370)-h
    top=base+round(s.get('bounce',0)*sin(dist/52))
    left=x-w//2
    wheels=[]
    for a,b,r in s['wheels']:
        wheels.append(dict(x=left+round(a*w),y=base+round(b*h),r=round(r*w),
                           angle=wheel_angle_deg(dist,r*w)))
    pins={k:[left+round(w*a),top+round(h*b)] for k,(a,b) in s.get('pins',{}).items()}
    return dict(left=left,top=top,base=base,width=w,height=h,distance=dist,wheels=wheels,pins=pins)

def reveal(old,new,offset,root):
    from PIL import Image
    idx=new.get('hub_wheel')
    if idx is None:return new.get('hub_xy',[540,1110])
    with Image.open(root/old['car']) as im:
        w=pose(old,old['frames']+offset,im.size)['wheels'][idx]
    return w['x'],w['y']

def validate(plan,root):
    """Keep legacy plans readable. Check declared bindings even on legacy jobs."""
    seen={};alerts=[];previous=None
    strict=plan.get('vehicle_link') is True
    for i,s in enumerate(plan['shots'],1):
        def require(ok,m):
            if not ok:raise ValueError(f'第 {i} 镜 {m}')
        def pair(v,x,y):
            return isinstance(v,(list,tuple)) and len(v)==2 and all(type(a) in (float,int) and isfinite(a) and 0<=a<=b for a,b in zip(v,[x,y]))
        if strict:
            for key in ('purpose','fixed','action','next_subject'):
                require(isinstance(s.get(key),str) and s[key].strip(),f'缺少 {key}，先核对口播的可见变化')
        if 'pins' in s:
            require(s['kind'] in ('drive','wind') and isinstance(s['pins'],dict) and all(pair(v,1,1) for v in s['pins'].values()),'车身锚点须为正侧车图上的归一化坐标')
        if s.get('bind') is not None:
            require(s['kind'] in ('drive','wind') and s.get('overlay_module'),'联动需要行驶镜头和叠加模块')
            pts=set(s.get('pins',{}))|{'wheel'+str(j) for j in range(len(s['wheels']))}
            require(isinstance(s['bind'],list) and s['bind'] and set(s['bind'])<=pts,'动效绑定部件不存在')
        if s.get('transition')=='hub':
            if 'hub_wheel' in s:
                j=s['hub_wheel']
                require(previous and previous['kind'] in ('drive','wind') and type(j)==int and 0<=j<len(previous['wheels']),'转场必须指向上一镜的有效车轮')
            elif 'hub_xy' in s:require(pair(s['hub_xy'],1079,1919),'转场锚点超出画幅')
            elif strict:require(False,'指定 hub_wheel 或已实测的 hub_xy，不能默认以屏幕中心代替轮心')
            else:alerts.append([i,'旧版圆形转场未提供锚点，复查轮心'])
        if s.get('kind')=='hero':
            key=hashlib.sha256((root/s['car']).read_bytes()).digest()
            if key in seen:
                msg=f"复用第 {seen[key]} 镜外观，说明新增信息或改用正在讲的部件"
                if strict:require(str(s.get('new_information') or '').strip(),msg)
                alerts.append([i,msg])
            else:seen[key]=i
        if strict and s.get('continue_drive'):
            for key in ('ground','background','rail_y','road_y','track'):
                require(previous.get(key)==s.get(key),f'连续跟拍的 {key} 跳变')
            def velocity(o,k):
                v=o.get('speed',0)
                return v[k][1] if isinstance(v,list) else v
            require(abs(velocity(previous,-1)-velocity(s,0))<.01,'连续镜头轮速跳变')
        previous=s
    return alerts
