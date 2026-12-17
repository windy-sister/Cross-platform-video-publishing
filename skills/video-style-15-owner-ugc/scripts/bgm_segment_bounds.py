from argparse import ArgumentParser
import json
import os
from decimal import Decimal
from pathlib import Path

SHARE = __import__("os").environ.get("VIDEO_BGM_DIR", "./bgm")

def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"), parse_float=Decimal)

def resolve(root, recording, segment):
    if any(x in recording for x in "/\\:*?[]") or not recording.startswith("RC-"):
        raise ValueError("无效录音 ID")
    catalog = root / "_catalog" / "segments.json"
    records = read(catalog)
    def match(rows):
        return next((x for x in rows if x.get("recording_id")==recording and x.get("segment_id")==segment), None)
    found = match(records)
    if found is None:
        for path in (root/"inbox").glob("*/meta/"+recording+".json"):
            found = match(read(path).get("segments", []))
            if found is not None:
                break
    if found is None:
        raise ValueError("未找到这条录音的库内片段")
    timing = found["timing"]
    return Decimal(str(timing["start_sec"])), Decimal(str(timing["end_sec"]))

if __name__ == "__main__":
    parser = ArgumentParser(description="核对实际混音计划与新BGM库原段边界")
    parser.add_argument("recording"); parser.add_argument("segment")
    for key in ("source_in","source_out","used_seconds"):
        parser.add_argument(key,type=Decimal)
    parser.add_argument("--root",type=Path,default=Path(os.environ.get("COMPANY_BGM_ROOT", SHARE)))
    args = parser.parse_args()
    try:
        a,b = resolve(args.root,args.recording,args.segment)
        if (args.source_in,args.source_out)!=(a,b) or abs(args.used_seconds-(b-a))>Decimal("0.001"):
            raise ValueError(f"须整段使用 {a}–{b} 秒，实际占用时长应为 {b-a} 秒")
    except (OSError,ValueError,ArithmeticError) as exc:
        parser.exit(1,str(exc)+"\n")
    print(f"OK {args.recording} {args.segment} {a}–{b}")
