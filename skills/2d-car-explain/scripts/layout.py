"""3Q 纯平面合成。依赖 Pillow，字库可用环境变量指定。坐标以 1080×1920 为基准。"""
import os
import re
from functools import lru_cache
from math import ceil, isfinite
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageColor

INK, DEEP, LINE = '#071C28', '#103747', '#30606A'
WHITE, SOFT, MINT, GOLD = '#FFF8E9', '#AFCDCE', '#68E7CF', '#FFB56E'
LOGO = Path(__file__).resolve().parents[1] / 'assets/logo_3q.png'


@lru_cache(128)
def font(px, num=False):
    file = os.getenv('N70_NUM_FONT', 'arialbd.ttf') if num else os.getenv('N70_FONT', 'msyhbd.ttc')
    for path in [file, 'DejaVuSans-Bold.ttf' if num else 'NotoSansCJK-Bold.ttc', 'NotoSansSC-Bold.ttf']:
        try:
            return ImageFont.truetype(path, px, index=2 if path=='NotoSansCJK-Bold.ttc' else 0)
        except OSError:
            pass
    raise RuntimeError('请用 N70_FONT 和 N70_NUM_FONT 指定已获授权的中文与数字字体')


TRACE=None

_SUB_HI_RE = re.compile(
    r'(\d+(?:\.\d+)?(?:\s*(?:万元|万|度电|度|千瓦|kW|kWh|km/h|km|公里|毫米|厘米|米|升|L|毫秒|秒|次/秒|牛米|N·m|匹|马力|%|％|倍|挡|V|A))'
    r'|圆规掉头|全主动|无B柱|隐藏B柱|功率分流|差速锁|线控|零百)'
)


def _is_cjk(ch: str) -> bool:
    cp = ord(ch)
    return (0x4E00 <= cp <= 0x9FFF) or (0x3400 <= cp <= 0x4DBF) or (0x3000 <= cp <= 0x303F) or (0xFF00 <= cp <= 0xFFEF)


def split_mixed(s: str):
    """拆分中英数词块：消除中文与数字/字母交界处手打空格造成的空洞，保留纯英文词间空格。"""
    s_clean = re.sub(r'([\u4e00-\u9fff])\s+([A-Za-z0-9+\-·%])', r'\1\2', str(s))
    s_clean = re.sub(r'([A-Za-z0-9%])\s+([\u4e00-\u9fff])', r'\1\2', s_clean)
    tokens, buf, kind = [], '', None
    for ch in s_clean:
        k = 'cjk' if _is_cjk(ch) else 'lat'
        if kind is not None and k != kind:
            tokens.append((kind, buf))
            buf, kind = ch, k
        else:
            buf += ch
            kind = k
    if buf:
        tokens.append((kind, buf))
    return tokens


def measure_mixed(tokens, size: int, cjk_track: int = 1):
    f_zh = font(size, False)
    f_en = font(max(12, round(size * 1.02)), True)
    gap = max(3, round(size * 0.18))
    total, parts = 0.0, []
    for i, (kind, txt_s) in enumerate(tokens):
        if i > 0:
            total += gap
        if kind == 'lat':
            w = f_en.getlength(txt_s)
            parts.append((kind, txt_s, f_en, w))
            total += w
        else:
            cws = [f_zh.getlength(ch) for ch in txt_s]
            w = sum(cws) + cjk_track * max(0, len(txt_s) - 1)
            parts.append((kind, txt_s, f_zh, cws))
            total += w
    return total, parts, gap


def draw_mixed(d, x, y, text, px, width, color=WHITE, anchor='lm', cjk_track=1, floor=22, stroke_fill=None, stroke_width=0):
    """智能中英数混排绘制：汉字紧致、英文数字采用 Arial Bold 且基线对齐，自动注册 TRACE 边界框。"""
    if getattr(d, '_hide_labels', False):
        return (x, y, x, y)
    text = str(text)
    if not text:
        return (x, y, x, y)
    tokens = split_mixed(text)
    chosen = None
    for sz in range(px, floor - 1, -1):
        tot, parts, gap = measure_mixed(tokens, sz, cjk_track)
        cx0 = float(x) if anchor[0] == 'l' else (float(x) - tot / 2.0 if anchor[0] == 'm' else float(x) - tot)
        cx1 = cx0 + tot
        if tot <= width and cx0 >= 58 and cx1 <= 1022:
            chosen = (sz, tot, parts, gap, cx0, cx1)
            break
    if chosen is None:
        return label(d, x, y, text, px, width, color=color, anchor=anchor, num=False, floor=floor)
    sz, tot, parts, gap, cx0, cx1 = chosen
    v_anc = anchor[1] if len(anchor) > 1 else 'm'
    if v_anc == 'm':
        y_top, y_bot = y - sz * 0.56, y + sz * 0.56
    elif v_anc == 't':
        y_top, y_bot = y, y + sz * 1.12
    else:
        y_top, y_bot = y - sz * 1.12, y
    box = (round(cx0), round(y_top), round(cx1), round(y_bot))
    if TRACE:
        TRACE(text, box)
    cx = cx0
    lat_dy = max(1, round(sz * 0.025))
    kw = {'stroke_width': stroke_width, 'stroke_fill': stroke_fill} if stroke_width and stroke_fill else {}
    for i, item in enumerate(parts):
        if i > 0:
            cx += gap
        if item[0] == 'lat':
            _, seg, f_en, w = item
            d.text((cx, y + lat_dy), seg, fill=color, font=f_en, anchor='l' + v_anc, **kw)
            cx += w
        else:
            _, seg, f_zh, cws = item
            for ch, cw in zip(seg, cws):
                d.text((cx, y), ch, fill=color, font=f_zh, anchor='l' + v_anc, **kw)
                cx += cw + cjk_track
    return box


def label(d, x, y, text, px, width, color=WHITE, anchor='lm', num=False, floor=28):
    if getattr(d, "_hide_labels", False):return
    text = str(text)
    has_non_ascii = any(ord(ch) > 127 for ch in text)
    has_alnum_ascii = any(ch.isascii() and ch.isalnum() for ch in text)
    if has_non_ascii and has_alnum_ascii and not num:
        draw_mixed(d, x, y, text, px, width, color=color, anchor=anchor, cjk_track=1, floor=floor)
        return
    if num and has_non_ascii:
        num = False
    for size in range(px, floor-1, -1):
        face = font(size, num)
        box = d.textbbox((x, y), text, font=face, anchor=anchor)
        if box[2]-box[0] <= width and box[0] >= 60 and box[2] <= 1020:
            if TRACE:TRACE(text,box)
            d.text((x, y), text, fill=color, font=face, anchor=anchor)
            return
    raise ValueError(f'文字超宽，请在原稿停顿处分拍或缩短图注：{text}')


@lru_cache(4)
def wash(top=INK, middle=DEEP, bottom=INK):
    ramp = Image.new('RGB', (1, 3))
    ramp.putdata([ImageColor.getrgb(c) for c in (top, middle, bottom)])
    return ramp.resize((1080, 1920), Image.Resampling.BILINEAR)


@lru_cache(8)
def mark(size):
    with Image.open(LOGO) as im:
        return im.convert('RGBA').resize((size, size), Image.Resampling.LANCZOS)


def brand(im, y=148, right=64, size=52):
    """最后单独叠加。可在封面复用。"""
    face = font(round(size*.86), True)
    edge = im.width-right
    x = edge-round(face.getlength('3Q'))-size-12
    logo = mark(size)
    im.paste(logo, (x, y-size//2), logo)
    ImageDraw.Draw(im).text((edge, y), '3Q', font=face, anchor='rm', fill=WHITE,
                            stroke_width=2, stroke_fill=INK)


def wheel_angle(frame, fps=24):
    """Pillow 旋转角。原理图使用全片绝对帧，禁止按句子归零。"""
    if not isfinite(fps) or fps <= 0 or not isfinite(frame) or frame < 0:
        raise ValueError('请检查绝对帧号与帧率')
    return (-96 * frame / fps) % 360


def progress(p):
    if not isfinite(p) or not 0 <= p <= 1:
        raise ValueError('进度须在 0 到 1 之间')
    return p*p*(3-2*p)


class Page:
    def __init__(self, section, bg=None):
        self.im = (wash() if bg is None else bg).copy()
        if self.im.size != (1080, 1920) or self.im.mode != 'RGB':
            raise ValueError('背景应为 1080×1920 RGB')
        self.d = ImageDraw.Draw(self.im)
        self.section = section

    def _draw_rich_subtitle(self, d, subtitle, y_base, cue_age=None, highlight=True):
        s = str(subtitle).strip()
        if not s:
            return
        dy = 0
        if cue_age is not None and cue_age >= 0:
            u_in = min(1.0, max(0.0, cue_age / 3.5))
            dy = round((1.0 - progress(u_in)) * 10)
        yy = y_base + dy
        for sz in range(50, 39, -1):
            face = font(sz, False)
            tw = face.getlength(s)
            if tw <= 940:
                break
        else:
            from director import multiline
            multiline(d, 540, yy, s, 50, 40, 940, WHITE, gap=8)
            return
        parts = [p for p in _SUB_HI_RE.split(s) if p] if highlight else [s]
        widths = [face.getlength(p) for p in parts]
        tot_w = sum(widths)
        cx = 540.0 - tot_w / 2.0
        box = (round(cx), round(yy - sz * 0.6), round(cx + tot_w), round(yy + sz * 0.6))
        if TRACE:
            TRACE(s, box)
        for p, pw in zip(parts, widths):
            is_hi = highlight and bool(_SUB_HI_RE.fullmatch(p))
            col = GOLD if is_hi else WHITE
            d.text((cx, yy + 3), p, font=face, fill='#020A10', anchor='lm', stroke_width=3, stroke_fill='#020A10')
            d.text((cx, yy), p, font=face, fill=col, anchor='lm', stroke_width=2, stroke_fill=INK)
            cx += pw

    def finish(self, subtitle='', note='', *, first_ai=False,adaptive=False,subtitle_y=1590,cue_age=None,highlight_sub=True):
        out = self.im.copy()
        d = ImageDraw.Draw(out)
        if self.section and '3Q' not in self.section.upper():
            d.ellipse((65, 140, 81, 156), GOLD)
            label(d, 101, 148, self.section, 34, 730, SOFT)
        if subtitle:
            if adaptive and font(40, False).getlength(str(subtitle)) > 940:
                from director import multiline
                multiline(d,540,subtitle_y,subtitle,50,40,940,WHITE,gap=8)
            else:
                self._draw_rich_subtitle(d, subtitle, subtitle_y if adaptive else 1607, cue_age=cue_age, highlight=highlight_sub)
        if '画面为AI示意' in note:
            raise ValueError('AI 声明请使用 first_ai 参数')
        msg = ' · '.join(v for v in (note, '画面为AI示意' if first_ai else '') if v)
        label(d, 1016, 1710, msg, 29, 944, SOFT, 'rm', floor=25)
        brand(out)
        return out

    def heading(self, title, detail=''):
        label(self.d, 64, 345, title, 86, 952)
        label(self.d, 66, 460, detail, 43, 948, SOFT)

    def feature(self, lead, focus):
        """首尾共用，背景中部留给当期平面场景或车图。"""
        label(self.d, 64, 347, lead, 93, 950)
        label(self.d, 64, 499, focus, 121, 950, GOLD)

    def compare(self, rows, unit, delta_label='差值', reveal=(1, 1), cells=20):
        """同零点同尺度，末格只填实际比例。两行分别传入进度。"""
        (a, av), (b, bv) = rows
        limit = max(av, bv)
        if not all(isfinite(n) and n >= 0 for n in (av, bv)) or limit == 0 or not 1 <= cells <= 48:
            raise ValueError('请检查比较值和格数')
        d = self.d
        for (name, value), c, y, p in zip(rows, (MINT, GOLD), (670, 1000), reveal, strict=True):
            if progress(p) == 0:
                continue
            label(d, 68, y, name, 52, 340, c)
            label(d, 1012, y-9, f'{value:g} {unit}', 78, 580, WHITE, 'rm')
            end = 68 + 944*value/limit*progress(p)
            for i in range(cells):
                x0, x1 = 68+round(i*944/cells), 68+round((i+1)*944/cells)-6
                d.rectangle((x0, y+72, x1, y+176), LINE)
                if x0 < end:
                    d.rectangle((x0, y+72, min(x1, int(end)), y+176), c)
        if min(reveal) == 1:
            d.line((68, 1290, 1012, 1290), LINE, 3)
            label(d, 68, 1375, delta_label, 42, 360, SOFT)
            label(d, 1012, 1375, f'{bv-av:+g} {unit}', 65, 570, GOLD, 'rm')

    def flow(self, nodes, reveal=1):
        """三个平面图标依次连接，图标函数接收 draw、中心 x/y、色值。"""
        d = self.d
        p = progress(reveal)*2
        for i, (name, detail, icon) in enumerate(nodes):
            if i > 2:
                raise ValueError('每页最多展示三处节点')
            if p < i:
                break
            y = 675+320*i
            c = (GOLD, MINT, WHITE)[i]
            if i < len(nodes)-1:
                end = y+104+round(min(1, p-i)*112)
                d.line((200, y+104, 200, end), c, 6)
                d.polygon([(184, end-16), (216, end-16), (200, end+3)], c)
            d.ellipse((98,y-102,302,y+102), INK, c, width=4)
            icon(d, 200, y, c)
            label(d, 375, y-37, name, 60, 630, c)
            label(d, 375, y+45, detail, 39, 630, SOFT)

    def interval(self, distance, base, upgrade, scale, reveal=1):
        """一次满电出发的理想化区间。对比不同区间时固定 scale。"""
        if (not all(isfinite(v) for v in (distance, base, upgrade, scale))
                or not 0 <= base <= upgrade <= scale or not 0 <= distance <= scale or scale <= 0):
            raise ValueError('请检查里程与共用标尺')
        d = self.d
        x = lambda km: 74+round(km/scale*932)
        travelled = distance*progress(reveal)
        extra = min(travelled, upgrade)-min(travelled, base)
        label(d, 68, 645, '本次行程', 43, 340, SOFT)
        label(d, 1012, 640, f'{distance:g} km', 70, 570, WHITE, 'rm')
        for y, name, capacity in [(850,'基础版',base), (1120,'升级版',upgrade)]:
            label(d, 68, y-66, name, 44, 325)
            label(d, 1012, y-66, f'可用纯电里程 {capacity:g} km', 38, 595, SOFT, 'rm')
            d.line((74,y,1006,y), LINE, 8)
            for start, end, c in [(0, min(capacity, base), MINT),
                                  (base, capacity, GOLD), (capacity, travelled, SOFT)]:
                stop = min(travelled, end)
                if start < stop:
                    d.rectangle((x(start),y-21,x(stop),y+21),c)
            d.line((x(capacity), y-34, x(capacity), y+34), WHITE, 4)
            d.ellipse((x(travelled)-9,y-9,x(travelled)+9,y+9),INK,WHITE,3)
        for i,(name, c) in enumerate([('共同用电',MINT),('新增用电',GOLD),('用油',SOFT)]):
            left = 68+i*332
            d.rectangle((left,1226,left+24,1250),c)
            label(d,left+40,1238,name,34,240,SOFT)
        if reveal == 1:
            label(d,68,1380,'新增替代里程',45,390)
            label(d,1012,1372,f'{extra:g} km',72,530,GOLD,'rm')
        return extra

    def bill(self, rows, total, caption, step=3):
        """两项账单分拍显示，传入已核算文本，不解析口播数字。"""
        if len(rows) != 2 or step not in (0,1,2,3):
            raise ValueError('需要两行明细，step 为 0–3')
        d = self.d
        d.rectangle((84, 590, 996, 1420), WHITE)
        for x in range(84, 996, 24):
            d.polygon([(x,1420),(x+12,1432),(x+24,1420)], WHITE)
        label(d, 142, 676, caption, 41, 800, DEEP)
        for y in [752, 1128]:
            for x in range(142, 935, 26):
                d.line((x,y,x+13,y), '#719291', 3)
        for i, (item, amount) in enumerate(rows):
            if step > i:
                y = 858+160*i
                label(d, 142, y, item, 43, 435, DEEP)
                label(d, 938, y, amount, 61, 342, INK, 'rm')
        if step == 3:
            label(d, 142, 1260, total[0], 48, 355, INK)
            label(d, 938, 1250, total[1], 85, 423, '#007869', 'rm')

    def years(self, price, annual, reveal=1):
        if not all(isfinite(n) for n in (price, annual)) or price <= 0:
            raise ValueError('回收期只适用于有正差价的比较')
        d = self.d
        if annual <= 0:
            label(d, 64, 845, '仅靠这项节省无法回收差价', 72, 950, GOLD)
            return
        years = price/annual
        label(d, 64, 672, f'{price:,g} 元 ÷ {annual:,g} 元/年', 61, 950, MINT)
        if years <= 30:
            for i in range(ceil(years)):
                x, y = 141+159*(i%6), 840+116*(i//6)
                d.ellipse((x-46,y-46,x+46,y+46), LINE)
                part = min(1, max(0, years*progress(reveal)-i))
                if part:
                    d.pieslice((x-46,y-46,x+46,y+46), -90, -90+360*part, GOLD)
                if 0 < part < 1:
                    d.ellipse((x-30,y-30,x+30,y+30), INK)
                label(d, x, y, str(i+1), 36, 88, INK if part == 1 else WHITE, 'mm', True)
        if progress(reveal) == 1:
            answer = f'约 {years:,.1f} 年' if years >= .1 else '不到 0.1 年'
            label(d, 64, 1440 if years <= 30 else 990, answer, 108, 950, GOLD)
