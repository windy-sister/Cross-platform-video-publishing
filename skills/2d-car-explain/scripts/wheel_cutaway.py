"""Local wheel-arch cutaways for a registered RGBA shell and mechanical plate."""
from math import atan2, cos, sin, isfinite
from PIL import Image, ImageChops, ImageDraw, ImageFilter


def wheel_mask(size, windows, feather=6):
    """Union of local elliptical windows (cx, cy, rx, ry[, rotation_deg]).
    Use original plate pixels. Positive angles are clockwise in screen space.
    Cache this L mask for a fixed pose. Let the caller transform the composite.
    """
    if not isfinite(feather) or feather < 0:
        raise ValueError("feather must be nonnegative")
    m = Image.new("L", size)
    draw = ImageDraw.Draw(m)
    for window in windows:
        x, y, rx, ry, *angle = window
        if (len(angle) > 1 or not all(map(isfinite, window)) or
                min(rx, ry) <= 0 or not (0 <= x < size[0] and 0 <= y < size[1])):
            raise ValueError("invalid wheel window")
        if not angle or not angle[0]:
            draw.ellipse((x-rx, y-ry, x+rx, y+ry), fill=255)
        else:
            from math import radians, tau
            a = radians(angle[0])
            c, s = cos(a), sin(a)
            pts = [(rx*cos(n*tau/128), ry*sin(n*tau/128)) for n in range(128)]
            draw.polygon([(round(x+c*u-s*v), round(y+s*u+c*v)) for u,v in pts], fill=255)
    if m.getbbox() is None:
        raise ValueError("no wheel windows")
    return m.filter(ImageFilter.GaussianBlur(feather)) if feather else m


def wheel_cutaway(shell, mechanics, mask, reveal=1.0, retain=0.08):
    """Composite under the body only. Alpha and pixels outside the mask stay intact.
    Draw all moving parts in mechanics on clear RGBA at the size of the shell.
    Include stationary backing inside the opening when it is needed.
    """
    if (shell.mode, mechanics.mode, mask.mode) != ("RGBA","RGBA","L"):
        raise ValueError("expected two RGBA plates and an L mask")
    if not shell.size == mechanics.size == mask.size:
        raise ValueError("register all layers in shell coordinates")
    if not (0 <= reveal <= 1 and 0 <= retain <= 1):
        raise ValueError("reveal and retain must be in [0, 1]")
    strength = (1-retain)*reveal*reveal*(3-2*reveal)
    if not strength:
        return shell.copy()
    alpha = shell.getchannel("A")
    blend = ImageChops.multiply(mask, mechanics.getchannel("A"))
    blend = ImageChops.multiply(blend, alpha).point(lambda p: round(p*strength))
    out = Image.composite(mechanics, shell, blend)
    out.putalpha(alpha)
    return out


def wheel_phase(mark, center, radii, rotation_deg=0):
    """Angle in radians on an affinely projected rim. Unwrap before differencing.
    For a perspective camera rectify the plane first. Use the rim, not tread width.
    """
    from math import radians
    if not all(map(isfinite, (*mark, *center, *radii, rotation_deg))) or min(radii) <= 0:
        raise ValueError("invalid rim geometry")
    dx, dy = mark[0]-center[0], mark[1]-center[1]
    a = radians(rotation_deg)
    if not (dx or dy):
        raise ValueError("a hub cannot be a phase marker")
    return atan2((dy*cos(a)-dx*sin(a))/radii[1], (dx*cos(a)+dy*sin(a))/radii[0])

