"""List tagged recordings and source-time segments in the company BGM library."""
import argparse
import json
from pathlib import Path

SHARE = Path(__import__("os").environ.get("VIDEO_BGM_DIR", "./bgm"))

def read(root, name):
    return json.loads((root / "_catalog" / name).read_text(encoding="utf-8-sig"))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=SHARE)
    parser.add_argument("--query", default="", help="曲名、艺人或情绪标签")
    args = parser.parse_args()
    try:
        tracks = read(args.root, "tracks.json")
        segments = read(args.root, "segments.json")
    except OSError as error:
        parser.exit(1, f"公司新 BGM 库无法读取，请检查公司网络、共享读取权限或 --root。{error}\n")
    by_id = {}
    for seg in segments:
        by_id.setdefault(seg["recording_id"], []).append({
            k: seg.get(k) for k in ("segment_id", "timing", "verified", "local_traits")
        })
    for t in tracks:
        if "抖音热门" not in t.get("editorial_tags", []) or t.get("retrieval_status") != "formal_selectable":
            continue
        who = t["identity"]
        title, artist = who["title"], who["artist_display"]
        if args.query.casefold() not in (title + " " + artist + " " + json.dumps(t.get("tags", {}), ensure_ascii=False)).casefold():
            continue
        path = (args.root / t["audio_path"]).resolve()
        if path.is_relative_to(args.root.resolve()) and path.is_file():
            print(json.dumps(dict(id=t["recording_id"], title=title, artist=artist,
                                  editorial_tags=t["editorial_tags"], path=str(path), rights=t.get("rights"), duration=who.get("duration_sec"),
                                  segments=by_id.get(t["recording_id"], [])), ensure_ascii=False))

if __name__ == "__main__":
    main()
