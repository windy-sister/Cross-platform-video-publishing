"""MechAnim 右上角标识。取自 036 的 layout.brand。依赖 Pillow，字库可用环境变量指定。坐标以 1080×1920 为基准。"""
import os
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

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


@lru_cache(8)
def mark(size):
    with Image.open(LOGO) as im:
        return im.convert('RGBA').resize((size, size), Image.Resampling.LANCZOS)


def brand(im, cover=False, y=None, right=None, size=None):
    """最后单独叠加。可在封面复用。"""
    factor = im.width / 1080
    if y is None:
        y = round((72 if cover else 148) * factor)
    if right is None:
        right = round(64 * factor)
    if size is None:
        size = round(52 * factor)
    face = font(round(size*.86), True)
    edge = im.width-right
    x = edge-round(face.getlength('3Q'))-size-12
    logo = mark(size)
    im.paste(logo, (x, y-size//2), logo)
    ImageDraw.Draw(im).text((edge, y), '3Q', font=face, anchor='rm', fill=WHITE,
                            stroke_width=2, stroke_fill=INK)
