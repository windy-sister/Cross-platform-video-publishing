"""纯二维合成的可选计算函数。角度用度，正值逆时针，适配 Pillow。
参考坐标系中轴心固定。画面缩放、平移在计算后统一作用于各层。
"""
from math import cos, sin, radians, degrees, sqrt, isfinite, floor

def _finite(*args):
    if not all(isinstance(x,(int,float)) and not isinstance(x,bool) and isfinite(x) for x in args):
        raise ValueError("请提供有限数值")

def frame_at(seconds, fps=24):
    """把全片绝对秒数转换为最近帧。相邻片段使用同一个切点，左闭右开。"""
    _finite(seconds,fps)
    if seconds<0 or fps<=0:raise ValueError("时间不能为负，帧率须为正")
    return floor(seconds*fps+0.5)

def wheel_angle_deg(distance, radius, initial=0):
    """无滑动侧视图。相对路面的累计路程向右为正，半径与路程同单位。保留整圈以便插值。"""
    _finite(distance,radius,initial)
    if radius<=0:raise ValueError("有效滚动半径须为正")
    return initial-degrees(distance/radius)

def rotate_point(x,y,cx,cy,angle):
    """屏幕 y 向下。绕同一铰点求刚性部件的端点，使用初始坐标与累计角度。"""
    _finite(x,y,cx,cy,angle)
    a=radians(angle)
    dx,dy=x-cx,y-cy
    return cx+dx*cos(a)+dy*sin(a),cy-dx*sin(a)+dy*cos(a)

def driven_gear_deg(driver_delta, driver_teeth, driven_teeth, initial=0):
    """一对外啮合齿轮。initial 为已经对齿时的从动轮角度。"""
    _finite(driver_delta,initial)
    if not all(type(t) is int and t>0 for t in (driver_teeth,driven_teeth)):
        raise ValueError("齿数须为正整数")
    return initial-driver_delta*driver_teeth/driven_teeth

def crank_slider(cx,cy,throw,rod,angle):
    """无偏置竖直缸轴。返回曲柄销和上方活塞销的屏幕坐标。零度曲柄朝右。"""
    _finite(cx,cy,throw,rod,angle)
    if not rod>throw>0:raise ValueError("连杆应长于曲柄半径，且长度均为正")
    x,y=rotate_point(cx+throw,cy,cx,cy,angle)
    return (x,y),(cx,y-sqrt(rod*rod-(x-cx)**2))

