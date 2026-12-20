"""Side tracking projected from the same signed distance as wheel rotation."""
from functools import lru_cache
from math import isfinite, pi
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

def planes(s):
    ground=s.get('ground',1130 if s['kind']=='wind' else 1370)
    near=s.get('road_y',round(ground*.89))
    middle=s.get('rail_y',round(near*.87))
    far=s.get('far_factor',.12)
    rail=s.get('rail_factor',.68)
    if not (type(near)==type(middle)==int and 16<middle<near-16 and near<ground<=1920):
        raise ValueError('正侧跟拍应满足 16 < rail_y < road_y - 16 且 road_y < ground ≤ 1920，请按空景标定')
    if not (all(type(k) in (int,float) and isfinite(k) for k in (far,rail)) and 0<far<rail<=1):
        raise ValueError('跟拍视差比例应为 0 < far_factor < rail_factor ≤ 1')
    return middle,near,far,rail

def cruise(s):
    """Projected motion for ordinary side tracking. Preserve explicit speeds and road tests."""
    if s.get('kind') not in ('drive','wind') or 'speed' in s or s.get('road_test') or s.get('track',1)!=1:
        return
    if not s.get('wheels'):return
    view=str(s.get('car_view',''))
    facing=s.get('facing','left' if view=='side_left' or '朝左' in view or '向左' in view else 'right')
    if facing not in ('left','right'):raise ValueError('facing 应为 left 或 right')
    r=s['wheels'][0][2]*s.get('width',890)
    s['speed']=round((-1 if facing=='left' else 1)*(2*pi)*r*6.6)
    s.setdefault('far_factor',.008)
    s.setdefault('bounce',0)
    s.setdefault('cruise_blur',True)

def validate(s):
    if s['kind'] not in ('wind','drive'):return
    cruise(s)
    planes(s)
    if s.get('moving_road') is False and s.get('track',1) and s.get('speed',0):
        raise ValueError('跟拍必须联动背景，固定机位使用 track=0，停车使用 speed=0')
    if s.get('scene_push') and s.get('track',1) and s.get('speed',0):
        raise ValueError('跟拍时不要只推近背景，请关闭 scene_push')

def camera(s,distance):
    start=s.get('distance_start',0)
    track=s.get('track',1)
    return s.get('_camera0',track*start)+track*(distance-start)

@lru_cache(3)
def strip(path,image):
    # 18% 余弦权重无缝羽化环接（零镜像折角，保留 2160×1920 双周期宽度以兼容 road_show 与 follow）
    plate=image(path,False)
    arr=np.asarray(plate,dtype=np.float32)
    w=arr.shape[1]
    ov=int(round(w*0.18))
    pw=w-ov
    theta=np.linspace(0.0,pi,ov,dtype=np.float32)
    w_ramp=(0.5-0.5*np.cos(theta))[None,:,None]
    ring=arr[:,:pw,:].copy()
    ring[:,:ov,:]=arr[:,pw:w,:]*(1.0-w_ramp)+arr[:,:ov,:]*w_ramp
    tile=Image.fromarray(np.clip(ring,0,255).astype(np.uint8),'RGB').resize((1080,1920),Image.Resampling.LANCZOS)
    band=Image.new('RGB',(2160,1920))
    band.paste(tile,(0,0))
    band.paste(tile,(1080,0))
    return band

def follow(s,path,image,travel):
    middle,near,far,rail=planes(s)
    band=strip(path,image)
    bg=Image.new('RGB',(1080,1920))
    for y,end,ratio in ((0,middle,far),(middle,near,rail),(near,1920,1)):
        offset=round(travel*ratio)%2160
        width=min(1080,2160-offset)
        bg.paste(band.crop((offset,y,offset+width,end)),(0,y))
        if width<1080:
            bg.paste(band.crop((0,y,1080-width,end)),(width,y))
    if s.get('bokeh',True) and abs(travel)>1e-3:
        sw,sh=270,480
        ov_bk=Image.new('RGBA',(sw,sh),(0,0,0,0))
        dbk=ImageDraw.Draw(ov_bk)
        hor_y=max(220,middle-40)
        for k in range(5):
            bx=int(((k*290+120)-(travel*0.32))%(1080+240)-120)//4
            by=(hor_y-80+(k%3)*36)//4
            br=(24+(k%3)*12)//4
            dbk.ellipse((bx-br,by-br,bx+br,by+br),fill=(195,228,236,24))
        ov_bk=ov_bk.filter(ImageFilter.GaussianBlur(4)).resize((1080,1920),Image.Resampling.BILINEAR)
        bg=Image.alpha_composite(bg.convert('RGBA'),ov_bk).convert('RGB')
    if s.get('fg_pole',False):
        px=int(1650-(travel*1.65)%2600)
        if -120<px<1200:
            ov_fg=Image.new('RGBA',(1080,1920),(0,0,0,0))
            ImageDraw.Draw(ov_fg).polygon([(px,1180),(px+40,1180),(px+12,1920),(px-34,1920)],fill=(4,10,14,98))
            ov_fg=ov_fg.filter(ImageFilter.GaussianBlur(14))
            bg=Image.alpha_composite(bg.convert('RGBA'),ov_fg).convert('RGB')
    return bg
