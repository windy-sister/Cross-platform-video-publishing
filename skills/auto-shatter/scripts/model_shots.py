"""Model shot aliases shared by the storyboard compiler and the renderer."""
from pathlib import Path
import sys
SHOTS = {
    'rev.front': ('l', 4, '前轴双电机落位'),
    'rev.reverse': ('l', 5, '从半轴拉远，前轮倒转'),
    'rev.rear': ('l', 7, '后电机与横置变速箱特写'),
    'rev.awd': ('l', 8, '四轮向后，俯视全车传动'),
    'g580.body': ('g', 2, '从车头绕到正上方'),
    'g580.top': ('g', 3, '固定俯视，车头朝上'),
    'g580.left': ('g', 4, '车身左旋，橙色向后、绿色向前'),
    'g580.force': ('g', 5, '侧俯视跟随底盘旋转'),
    'g580.motors': ('g', 6, '四台电机沿安装方向落位'),
    'g580.turn': ('g', 7, '车身转动一周示意'),
    'g580.right': ('g', 9, '右转时两侧反向'),
    'mx5.open': ('m', 1, '硬顶连杆展开、折叠、复位'),
    'mx5.detail': ('m', 2, '近景复看收篷机构'),
    'mx5.trunk': ('m', 3, '收纳区和行李厢剖面'),
}
def frames(sc, w, h, fps, n):
    import numpy as np
    import cv2 as cv
    sys.path.insert(0,str(Path(__file__).resolve().parent/'models'))
    from motion import render3
    key,idx,_=SHOTS[sc['src'].removeprefix('model:')]
    start,end=sc.get('progress',[0,1])
    if not (0<=start<=1 and 0<=end<=1):
        raise ValueError('progress must lie within 0..1')
    side=min(w,round(h*sc.get('window',.52)))
    top=(h-side)//2
    left=(w-side)//2
    for j in range(n):
        v=start+(end-start)*j/max(1,n-1)
        p=1 if key=='m' and idx==3 else v
        frame=render3(key,idx,v if key=='m' else j/fps,p)
        canvas=np.full((h,w,3),(16,14,13),np.uint8)
        canvas[top:top+side,left:left+side]=cv.resize(frame,(side,side),interpolation=cv.INTER_AREA)
        yield canvas

