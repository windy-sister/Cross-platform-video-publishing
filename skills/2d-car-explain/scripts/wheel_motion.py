"""One projection and wheel compositor for side tracking, road tests and wind shots."""
from functools import lru_cache
from collections import namedtuple
from math import ceil, pi, radians
import cv2
import numpy as np
from PIL import Image
from detect_wheels import measure
from motion_math import wheel_angle_deg


Wheel=namedtuple('Wheel','left top axis radius rotor brake mask cache')


@lru_cache(12)
def calibration(path):
    with Image.open(path) as im:
        return im.size, measure(im)


def prepare(s, root):
    """Measure the original cutout before deriving camera position or screen scale."""
    (w,h),fits=calibration(root/s['car'])
    if len(s.get('wheels',[]))>2:
        raise ValueError('036 双轴跟拍只支持两个可见轮心，多轴车辆请用独立动效')
    fixed=[]
    for cx,cy,r,rim,score in fits:
        if not (.48*r<rim<.94*r and .022*w<r<.11*w and score>=12):
            raise ValueError('轮辋或轮胎轮廓不清，请更换无遮挡、无投影的透明正侧车图')
        fixed.append([cx/w,cy/h,min(r,w-cx,h-cy)/w])
    if abs(fixed[0][2]/fixed[1][2]-1)>.18:
        raise ValueError('前后轮尺度差异过大，请检查正侧角度及轮胎透明轮廓')
    s['wheels']=fixed
    s['_wheel_fit']=fits


def separate(rgb, radius, rim, explicit=None):
    """Separate fixed brake pixels from wheel pixels using neighbouring spoke sectors."""
    n=rgb.shape[0]
    c=(n-1)/2
    y,x=np.mgrid[:n,:n].astype('f')-c
    rho=np.hypot(x,y)
    ring=(rho>.28*radius)&(rho<min(.71*radius,.87*rim))
    data=rgb.astype('f')
    red,green,blue=data.transpose(2,0,1)
    paint=(red>green*1.18)&(red>blue*1.2)&(red-blue>12)&(red>38)
    paint|=(green>red*1.3)&(green>blue*1.3)&(green>75)
    paint|=(red>blue*1.45)&(green>blue*1.4)&(red>90)
    paint|=(blue>red*1.45)&(blue>green*1.22)&(blue>65)
    paint &= ring
    if explicit is not None:
        paint=(explicit>128)&ring
    if paint.sum()<max(5,radius**2*.0008):
        return rgb,None
    # Estimate the pitch of repeated spokes and sample matching gaps away from the caliper.
    def rotate(angle):
        matrix=cv2.getRotationMatrix2D((c,c),angle,1)
        return cv2.warpAffine(rgb,matrix,(n,n),flags=cv2.INTER_LINEAR)
    spoke=(rho>rim*.66)&(rho<rim*.94)&~paint
    def loss(k):
        diff=cv2.absdiff(rotate(360/k),rgb)
        return np.minimum(diff[spoke],48).mean()
    period=min(range(3,17),key=loss)
    copies=[rotate(360*i/period) for i in range(1,period)]
    clean=np.median(copies,axis=0).astype('uint8')
    delta=cv2.absdiff(clean,rgb).max(axis=2)
    if explicit is None:
        grow=max(3,int(radius*.20))
        nearby=cv2.dilate(paint.astype('uint8'),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(grow*2+1,)*2))
        paint|=ring&(nearby>0)&(delta>15)
    alpha=cv2.GaussianBlur(paint.astype('f'),(3,3),.75)[:,:,None]
    erase=np.maximum(alpha,paint[:,:,None].astype('f'))
    clean[paint & (np.ptp(clean.astype('f'),axis=2)>35)]=[34,34,35]
    spinning=np.round(data*(1-erase)+clean*erase).astype('uint8')
    if explicit is None:
        # Remove residual colour fringing from anti-aliased edges in the moving layer.
        faint=ring & (np.ptp(spinning.astype('f'),axis=2)>9)
        spinning[faint]=np.median(spinning[faint],axis=1)[:,None]
    # Bright radial edges mark the spoke face that covers the fixed caliper as it passes.
    grey=cv2.cvtColor(spinning,cv2.COLOR_RGB2GRAY)
    visibility=np.clip((grey.astype('f')-40)/43,0,1)
    return spinning,(data,alpha,visibility)


@lru_cache(16)
def parts(path,width,wheels,texture,caliper):
    with Image.open(path) as f:
        raw=f.convert('RGBA')
    scale=width/raw.width
    height=round(raw.height*scale)
    car=raw.resize((width,height),Image.Resampling.LANCZOS)
    (_,fits)=calibration(path)
    rgb=np.array(raw.convert('RGB'))
    rgb[np.asarray(raw)[:,:,3]<128]=[18,20,22]
    override=None
    if caliper:
        with Image.open(caliper) as f:
            if f.size!=raw.size:raise ValueError('caliper_mask 必须与原车图同尺寸，白色区域为固定卡钳')
            override=np.array(f.convert('L'))
    result=[]
    for (wx,wy,wr),fit in zip(wheels,fits):
        # Map source pixel centres to destination pixel centres, retaining fractional axes.
        cx,cy=wx*raw.width,wy*raw.height
        radius=wr*raw.width
        rim=fit[3]
        extent=ceil(radius)+3
        size=2*extent+1
        tile=cv2.getRectSubPix(rgb,(size,size),(cx,cy))
        manual=None if override is None else cv2.getRectSubPix(override,(size,size),(cx,cy))
        spinning,brake=separate(tile,radius,rim,manual)
        if texture:
            with Image.open(texture) as f:
                logo=f.convert('RGBA').resize((round(2*radius)+1,)*2,Image.Resampling.LANCZOS)
            layer=Image.fromarray(spinning)
            k=(size-logo.width)//2
            layer.paste(logo,(k,k),logo)
            spinning=np.asarray(layer)
        sx=(cx+.5)*scale-.5
        sy=(cy+.5)*height/raw.height-.5
        half=ceil(radius*scale)+2
        left,top=round(sx)-half,round(sy)-half
        side=2*half+1
        # Resample once around the measured axis. Keep the contact patch, arch and shadow static.
        anchor=(sx-left,sy-top)
        transform=np.float32([[scale,0,anchor[0]-extent*scale],[0,scale,anchor[1]-extent*scale]])
        def project(array):
            return cv2.warpAffine(array,transform,(side,side),flags=cv2.INTER_CUBIC)
        rotating=project(spinning)
        y,x=np.mgrid[:side,:side].astype('f')
        radial=np.hypot(x-anchor[0],y-anchor[1])/scale
        edge=min(radius*.935,max(radius*.86,rim+radius*.048))
        mask=np.clip((edge-radial)/max(1.5,radius*.032),0,1)
        if brake is not None:
            color,alpha,visibility=brake
            brake=project(color),project(alpha)[:,:,None].clip(0,1),project(visibility).clip(0,1)
        result.append(Wheel(left,top,anchor,radius*scale,rotating,brake,Image.fromarray(np.uint8(mask*255)),{}))
    return car,result


def setup(s,root,width):
    return parts(root/s['car'],width,tuple(map(tuple,s['wheels'])),
                 root/s['wheel_texture'] if s.get('wheel_texture') else None,
                 root/s['caliper_mask'] if s.get('caliper_mask') else None)


def tile_at(part,dist,speed,blur):
    left,top,axis,r,src,brake,mask,cache=part
    angle=wheel_angle_deg(dist,r)%360
    step=abs(wheel_angle_deg(speed/24,r))
    exposure=min(80,step*(.35+.48*min(1,step/45))) if blur else 0
    # A centred exposure depends on instantaneous speed, never on the peak of the shot.
    key=round(exposure*2)/2
    if key not in cache:
        if len(cache)>=4:cache.clear()
        count=min(95,max(1,ceil(radians(key)*r/1.15)))
        if count==1:
            cache[key]=(src,brake[2] if brake else None)
        else:
            acc=np.zeros_like(src,dtype='f')
            cover=np.zeros(src.shape[:2],dtype='f') if brake else None
            w_sum=0.0
            sgn=1.0 if speed>=0 else -1.0
            for j in range(count):
                u_j=j/max(1,count-1)
                # 单向顺旋转轨迹渐进衰减权重（前缘实、拖尾柔），消除高速等权对称模糊的频闪倒转感
                wj=1.0-0.62*u_j
                offset=sgn*key*u_j*0.85
                matrix=cv2.getRotationMatrix2D(axis,offset,1)
                acc+=wj*cv2.warpAffine(src,matrix,mask.size,flags=cv2.INTER_LINEAR)
                if brake:
                    cover+=wj*cv2.warpAffine(brake[2],matrix,mask.size)
                w_sum+=wj
            cache[key]=(np.uint8(acc/max(1e-6,w_sum)),cover/max(1e-6,w_sum) if brake else None)
    plate,coverage=cache[key]
    m=cv2.getRotationMatrix2D(axis,angle,1)
    moving=cv2.warpAffine(plate,m,mask.size,flags=cv2.INTER_CUBIC)
    if brake:
        color,alpha,_=brake
        cover=cv2.warpAffine(coverage,m,mask.size)
        moving=moving+(color-moving)*alpha*(1-cover[:,:,None])
    return Image.fromarray(np.clip(moving,0,255).astype('uint8'))


def paint(im,parts,x,y,dist,speed,blur=True):
    for part in parts:
        im.paste(tile_at(part,dist,speed,blur),(x+part.left,y+part.top),part.mask)


def audit(s,root):
    """Check four quarter turns against the hub and stationary contact zone."""
    car,wheels=setup(s,root,s.get('width',760))
    details=[]
    for part,fit in zip(wheels,s['_wheel_fit']):
        x,y,axis,r,src,brake,mask,_=part
        c=(round(axis[0]),round(axis[1]))
        extent=max(4,round(r*.16))
        probe=cv2.getRectSubPix(src,(extent*2+1,)*2,axis)
        errors=[]
        for k in range(4):
            tile=np.asarray(tile_at(part,r*k*pi/2,0,False))
            patch=cv2.getRectSubPix(tile,(extent*2+1,)*2,axis)
            errors.append(float(cv2.absdiff(np.rot90(patch,k),probe).mean()))
        if max(errors)>24 or np.asarray(mask)[int(ceil(axis[1]+.96*r)):].any():
            raise ValueError('车轮旋转测试未通过，请核对轮心及遮罩')
        details.append(dict(center=fit[:2],radius=round(r,2),rim_score=fit[4],
                            fixed_caliper=brake is not None,hub_error=round(max(errors),2)))
    return details
