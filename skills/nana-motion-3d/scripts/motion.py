"""Camera-space projection, pivot timing and contact audit. Standard Python only."""
import argparse, json, math
from collections import Counter
from pathlib import Path

def project(x, y, z, focal, cx, cy):
    if z <= 0 or focal <= 0:
        raise ValueError("positive depth and focal length required")
    scale = focal / z
    return cx + x*scale, cy - y*scale, scale

def swing(dt, amplitude, fps=24):
    t = dt*24/fps
    if t <= -9 or t >= 11:
        return 0.
    if -4 <= t <= 3:
        return amplitude*t/(4 if t < 0 else 3)
    u = (t+9)/5 if t < -4 else (11-t)/8
    return math.copysign(1, t)*amplitude*u*u*(3-2*u)

def audit(data, events, tol=1):
    hits = data["hits"]
    if not hits or not math.isfinite(tol) or tol < 0:
        raise ValueError("missing hits or invalid tolerance")
    sounds = Counter(e[0] for e in events if e[1]=="hit")
    if Counter(hits) != sounds:
        raise ValueError(f"missing {Counter(hits)-sounds}, extra {sounds-Counter(hits)}")
    errors = []
    for k in hits:
        row = data["frames"][str(k)]
        a = row["ball"]
        b = row[a[5]]
        err = math.hypot(a[0]-b[0], a[1]-b[1])
        if not math.isfinite(err) or err > tol:
            raise ValueError(f"frame {k}: gap {err}")
        errors.append(err)
    return {"contacts":len(hits), "max_gap":max(errors)}

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("audit",type=Path)
    p.add_argument("sfx",type=Path)
    p.add_argument("--tol",type=float,default=1.)
    args=p.parse_args()
    print(audit(*(json.loads(x.read_text("utf-8-sig")) for x in (args.audit,args.sfx)),args.tol))
