"""Side tracking projected from the same signed distance as wheel rotation."""
from functools import lru_cache
from math import isfinite, tau
from PIL import Image, ImageOps

def planes(s):
    ground=s.get('ground',1130 if s['kind']=='wind' else 1370)
    near=s.get('road_y',round(ground*.89))
    middle=s.get('rail_y',round(near*.87))
    far=s.get('far_factor',.045)
    rail=s.get('rail_factor',.6)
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
    s['speed']=round((-1 if facing=='left' else 1)*tau*r*6.6)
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
    # Only empty scenery is tiled. Vehicle, captions and indicators remain separate.
    plate=image(path,False)
    band=Image.new('RGB',(2160,1920))
    band.paste(plate)
    band.paste(ImageOps.mirror(plate),(1080,0))
    return band

@lru_cache(3)
def moving_strip(path,image,middle,near,rail,travel_px):
    import numpy as np
    import cv2
    a=np.array(strip(path,image))
    for start,stop,factor in ((middle,near,rail),(near,1920,1)):
        kernel=max(1,round(travel_px*factor*.58))|1
        a[start:stop]=cv2.blur(a[start:stop],(kernel,1))
    return Image.fromarray(a)

def follow(s,path,image,travel):
    middle,near,far,rail=planes(s)
    speed=s.get('speed',0)
    band=(moving_strip(path,image,middle,near,rail,round(abs(speed)/24))
          if s.get('cruise_blur') and isinstance(speed,(int,float)) else strip(path,image))
    bg=Image.new('RGB',(1080,1920))
    for y,end,ratio in ((0,middle,far),(middle,near,rail),(near,1920,1)):
        offset=round(travel*ratio)%2160
        width=min(1080,2160-offset)
        bg.paste(band.crop((offset,y,offset+width,end)),(0,y))
        if width<1080:
            bg.paste(band.crop((0,y,1080-width,end)),(width,y))
    return bg
