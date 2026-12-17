"""组件效果预览：按 N70 / 理想 i8 的关键帧逐类复刻，同时是 fxkit 的调用示例。"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fxkit as fx
from PIL import Image, ImageDraw, ImageFont

A = Path(r"d:\skill开发\01_3Q机械解说\Zeekr7X_Winter\assets")
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "assets"
MAP = Path(r"d:\skill开发\01_3Q机械解说\N70\v4\map.png")

# 用极氪 7X 素材临时拼一张 2×2 场景图
cells = [A / "bg_winter_charger.jpg", A / "bg_studio.jpg", A / "bg_night_service.jpg", A / "bg_top_highway.jpg"]
SETS = fx.SceneSheet(cells)
CAR = fx.VehicleKit(side=A / "car_side_white.png",
                    front={"a": A / "car_front_white.png", "b": A / "car_front_dark.png"},
                    top={"a": A / "car_top_white.png", "b": A / "car_top_dark.png"})
PANO = fx.prep_pano(A / "bg_winter_charger.jpg")
f = 120
M = "极氪 7X"
shots = []


def sub(im, s):
    fx.subtitle(im, [{"start_sec": 0, "end_sec": 9, "text": s}], 1)


# N70 · 开场亮车
im = SETS.view(0, f)
CAR.side(im, 540, 1405, 960, sweep=True)
fx.head(im, M, "后驱 MAX")
fx.title(im, "能多充两万块，", "冬天值不值？")
fx.subline(im, "75 kWh   /   103 kWh")
fx.ai_tag(im)
sub(im, "多花两万块把75度换成103度")
shots.append(("N70 开场亮车", im))

# N70 · 价格 + 分格电池
im = SETS.view(1, f)
fx.head(im, M, "官方指导价")
fx.title(im, "75 度对比 103 度", "差价 2 万元")
for k, (name, val, col, w, n) in enumerate([("75 度    22.98 万元", "75 度", fx.MINT, 574, 13), ("103 度    24.98 万元", "103 度", fx.AMBER, 840, 19)]):
    y = 630 + k * 399
    fx.txt(im, 95, y, name, 53, col, "lm", 630)
    fx.txt(im, 976, y, val, 61, col, "rm", 320)
    fx.bat(im, 99, y + 90, w, 179, .9, col, n, f)
fx.note(im, "电池容量差 28 kWh   ·   电芯材料也不同")
sub(im, "它买的不只是多出来的28度电")
shots.append(("N70 分格电池", im))

# N70 · 动力路径：节点 + 能量流 + 旋转车轮
im = fx.teal_bg(0)
fx.head(im, M, "动力路径  /  原理示意")
fx.title(im, "冬天电去哪了？", "一部分拿去取暖")
for x, col, s in [(258, fx.AMBER, "暖风 · 保温"), (822, fx.MINT, "动力电池")]:
    fx.flow(im, [(x, 746), (x, 919), (540, 919)], col, f)
    ImageDraw.Draw(im).ellipse((x - 122, 528, x + 122, 772), fill=fx.INK, outline=col, width=4)
    (fx.drop if x < 500 else fx.bolt)(im, x, 650, 72, col)
    fx.card(im, x - 167, 793, 334, 77, fx.INK, None, 19)
    fx.txt(im, x, 829, s, 43, col)
fx.flow(im, [(540, 918), (540, 1204), (265, 1204)], fx.MINT, f)
fx.flow(im, [(540, 1204), (815, 1204)], fx.MINT, f)
d = ImageDraw.Draw(im)
d.ellipse((423, 907, 657, 1141), fill=fx.INK, outline=fx.MINT, width=5)
d.arc((437, 921, 643, 1127), f * 6, f * 6 + 131, fill=fx.MINT, width=12)
fx.txt(im, 540, 1020, "电机", 57)
for x in (265, 815):
    CAR.rim(im, x, 1212, 144, -f * 4)
fx.note(im, "电能进入电机，再带动车轮  ·  简化示意")
sub(im, "同时整车还要分出一大块电")
shots.append(("N70 动力路径", im))

# N70 · 通勤地图 + 日历 + 数字卡
im = fx.teal_bg(0)
mp = Image.open(MAP).convert("RGB") if MAP.exists() else None
pts = [(190 + 143 * k, 1290 - 143 * k) for k in range(6)]
fx.route_map(im, mp, pts, .55, fx.MINT, [(0, "家"), (5, "公司")], f)   # 先铺地图，再压标题
fx.head(im, M, "补能习惯")
fx.title(im, "每天往返 40 公里", "到家就充电")
fx.stat_card(im, 73, 566, 415, 197, "40 km", "每日往返")
fx.calendar(im, 308, 1211, "all")
fx.note(im, "日常出行示意")
sub(im, "有家充桩冬天只在城里代步")
shots.append(("N70 通勤地图", im))

# N70 · 50 格续航条 + 差值括号
im = SETS.view(2, f)
fx.head(im, M, "CLTC 续航")
fx.title(im, "多出 182 公里", "冬天还剩多少？", fx.AMBER)
for k, (s, n, col) in enumerate([("75 度", 620, fx.MINT), ("103 度", 802, fx.AMBER)]):
    y = 640 + 343 * k
    fx.txt(im, 85, y, s, 63, col, "lm", 360)
    fx.txt(im, 992, y, f"{n} km", 78, col, "rm", 490, latin=True)
    fx.slot_bar(im, 86, y + 84, 907, n / 802, col, marker=.6 if k == 0 else None)
fx.bracket(im, 762, 985, 1175, "182 km")
fx.note(im, "CLTC 纯电续航   /   非实测里程")
sub(im, "CLTC续航涨到802公里")
shots.append(("N70 50格续航", im))

# N70 · 单价页：油箱卡 + 流管 + 算式
im = SETS.view(2, f)
fx.head(im, M, "能耗差价  /  假设算例")
fx.title(im, "同样跑 100 公里", "冬天要多少度电？")
fx.price_tank(im, 267, 643, "22 kWh", fx.MINT, "bolt", 1, f)
fx.txt(im, 757, 713, "冬季高速", 47)
fx.txt(im, 757, 857, "22 度", 112, fx.MINT)
fx.txt(im, 757, 1013, "假设电耗", 45)
fx.txt(im, 757, 1099, "22 kWh / 100 km", 39, fx.MINT, latin=True)
fx.formula(im, 1320, "75 × 0.85 ÷ 22 ≈ 290 km", fx.MINT)
fx.note(im, "电耗为假设值   ·   未计低温容量损失")
sub(im, "假设综合电耗都在百公里22度")
shots.append(("N70 单价算式", im))

# N70 · 可计数格子
im = fx.teal_bg(2)
fx.head(im, M, "能耗差价  /  假设算例")
fx.title(im, "一个冬天", "少排几次队？", fx.AMBER)
fx.txt(im, 540, 617, "每周跑一次长途", 64)
fx.txt(im, 540, 803, "少进 1 次服务区", 92, fx.MINT)
fx.count_grid(im, 93, 963, 10, 20, 13)
fx.formula(im, 1325, "一个冬天少排 13 次队")
fx.note(im, "每格代表一周   ·   示意估算")
sub(im, "这多出的一百公里")
shots.append(("N70 计数格子", im))

# N70 · 编号圆点
im = fx.teal_bg(0)
fx.head(im, M, "能耗差价  /  假设算例")
fx.title(im, "只靠省下的时间", "多久值回两万？")
fx.txt(im, 540, 606, "20,000  ÷  每年价值", 70)
fx.number_dots(im, 142, 778, 6, 24, 9)
fx.formula(im, 1335, "看你多常跑长途", fx.AMBER, 91)
fx.note(im, "仅为示意，不同用户差异很大")
sub(im, "怎么选才不踩坑")
shots.append(("N70 编号圆点", im))

# N70 · 双表盘
im = SETS.view(1, f)
fx.head(im, M, "官方标称  /  快充")
fx.title(im, "10% 充到 80%", "几乎同时充满")
fx.dial(im, 287, 864, 218, .62, fx.MINT, "75 度 (5.5C)", "10.5", "分钟")
fx.dial(im, 792, 864, 218, .66, fx.AMBER, "103 度 (6C)", "10.0", "分钟")
fx.formula(im, 1240, "只差约 0.5 分钟", fx.AMBER)
fx.note(im, "官方标称   ·   需匹配大功率超充桩")
sub(im, "在自家超充桩上等待时间几乎拉不开")
shots.append(("N70 双表盘", im))

# i8 · 测试台 + 履带 + 仪表
im = fx.lab("bench")
fx.head(im, M, "假设算例  /  冬季高速", mark="slash")
fx.title(im, "同样跑 100 公里", "", align="center")
fx.txt(im, 540, 410, "-10°C   ·   120 km/h   ·   空调 22°C", 38, fx.SKY)
fx.meter(im, 283, 726, .79, fx.ORANGE, "75 度", "22.0")
fx.meter(im, 797, 726, .79, fx.SKY, "103 度", "22.0")
fx.txt(im, 540, 960, "同一刻度   0–28 kWh", 38)
fx.belt(im, 1354, f * 28)
CAR.side(im, 540, 1354, 760, dist=f * 28)
fx.label(im, 540, 1466, "电耗相同，差的是电池底子", fx.LIME, 41)
sub(im, "75度版扣完低温损耗")
shots.append(("i8 测试台仪表", im))

# i8 · 公路视差 + 车轮运动模糊 + 车窗扫光
dist = f * 48
im = fx.road(PANO, dist, f)
CAR.side(im, 540, 1325, 975, dist=dist, blur=6, sweep=True)
fx.head(im, M, "冬季高速", mark="slash")
fx.title(im, "再跑 100 公里", "", align="center")
sub(im, "放到寒冬跑长途")
shots.append(("i8 公路行驶", im))

# i8 · 尾流室 + 气流飘带 + 压力箭头
im = fx.lab("wake")
fx.head(im, M, "低温实验  /  原理示意", mark="slash")
fx.title(im, "电池也怕冷", "原理示意", align="center")
x0, y0, bw, bh = CAR.side(im, 600, 1318, 900)
roof = lambda x: y0 + 40 + 0.00045 * (x - (x0 + bw * .45)) ** 2
fx.airflow(im, roof, 7, fx.SKY, f)
fx.label(im, 260, 560, "低温空气", fx.SKY, 42)
fx.label(im, 830, 560, "电池保温", fx.ORANGE, 42)
fx.pressure(im, 966, 700, -1, fx.ORANGE, f)
fx.pressure(im, 339, 700, -1, fx.SKY, f)
fx.note(im, "流线为原理示意", fx.SKY)
sub(im, "电芯里锂离子迁移变慢")
shots.append(("i8 尾流飘带", im))

# i8 · 投影室 + 正面迎风网格
im = fx.lab("bay")
fx.head(im, M, "车宽  /  正面", mark="slash")
fx.title(im, "车宽 1.93 米", "同一车位比较", align="center")
CAR.front(im, 540, 1400, 860, "a", area=.62)
fx.dimension(im, 120, 960, 1440, "1930 mm")
sub(im, "103度版底子厚了28度")
shots.append(("i8 正面网格", im))

# i8 · 曲线图
im = fx.lab("bench")
fx.head(im, M, "同一辆车  /  温度变化", mark="slash")
for x, name, col, val in [(198, "气温", fx.IVORY, "-10°"), (540, "可用容量", fx.SKY, "↓"), (882, "取暖耗电", fx.ORANGE, "↑")]:
    fx.txt(im, x, 223 + 40, name, 44, col, "mm", 300)
    fx.txt(im, x, 342 + 40, val, 100, col, "mm", 280)
xs = [i / 40 for i in range(41)]
fx.graph(im, 124, 640, 963, 900, [(xs, [1 - .35 * x * x for x in xs], fx.SKY), (xs, [.15 + .7 * x ** 1.5 for x in xs], fx.ORANGE)],
         ("25°C", "-10°C"), [(0, "0"), (.5, "50%"), (1, "100%")])
fx.label(im, 540, 1456, "温度越低，两头一起扣", fx.LIME, 44)
sub(im, "两头一扣整车续航缩水更明显")
shots.append(("i8 曲线图", im))

# 其它案例 · 票据 + 波形
im = fx.teal_bg(1)
fx.head(im, M, "购车账本")
fx.title(im, "两万块拆开看", "买到了什么？", fx.AMBER)
fx.ticket(im, 140, 620, 940, 1180, "103 度版多出的部分", [("电池容量", "+28 kWh"), ("CLTC 续航", "+182 km"), ("充电倍率", "5.5C → 6C"), ("零百加速", "快 0.3 秒")])
fx.waveform(im, 140, 1300, 800, 90, f, fx.MIST)
sub(im, "先把这两万块拆明白")
shots.append(("SU7 票据", im))

for name, im in shots:
    assert im.size == (1080, 1920), name

cols, w, h = 5, 216, 384
rows = (len(shots) + cols - 1) // cols
sheet = Image.new("RGB", (cols * w, rows * (h + 26)), (0, 0, 0))
dr = ImageDraw.Draw(sheet)
fnt = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 16)
for k, (name, im) in enumerate(shots):
    r, c = divmod(k, cols)
    dr.text((c * w + 6, r * (h + 26) + 3), name, font=fnt, fill=(255, 220, 120))
    sheet.paste(im.resize((w, h)), (c * w, r * (h + 26) + 26))
OUT.mkdir(parents=True, exist_ok=True)
sheet.save(OUT / "components_preview.jpg", quality=90)
for k in (0, 2, 10, 11):
    shots[k][1].save(OUT / f"preview_{k:02d}.jpg", quality=90)
print("ok", len(shots), OUT / "components_preview.jpg")
