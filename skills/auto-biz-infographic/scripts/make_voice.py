import argparse
import concurrent.futures
import json
import os
import re
import subprocess as sp
import time
import urllib.request
from pathlib import Path
import imageio_ffmpeg
import numpy as np

EXE = imageio_ffmpeg.get_ffmpeg_exe()
SR = 48000
DEFAULT_VOICE_ID = "605102f658e645bc94a918f83629a7a8"
DEFAULT_MODEL = "drama-3"
CALM_BASE = "warm, natural conversational storytelling, relaxed friendly chat with subtle smile and gentle emphasis, unhurried, clear Mandarin"


def gen_one(item, voice_dir: Path, ref_id: str, model: str, speed: float, force: bool):
    idx = int(item["index"])
    tts_text = item.get("tts") or item["subtitle"]
    direction = item.get("direction") or CALM_BASE
    wav_path = voice_dir / f"{idx:02d}.wav"
    if not force and wav_path.exists() and wav_path.stat().st_size > 2000:
        return idx

    key = os.getenv("FISH_API_KEY", "").strip()
    if not key:
        raise SystemExit("Missing environment variable: FISH_API_KEY")

    payload = json.dumps(
        {
            "text": f"[{direction}]{tts_text}",
            "reference_id": ref_id,
            "format": "wav",
            "sample_rate": 44100,
            "normalize": True,
            "temperature": 0.62,
            "top_p": 0.78,
            "prosody": {"speed": speed, "volume": 0},
        },
        ensure_ascii=False,
    ).encode("utf-8")

    req = urllib.request.Request(
        "https://api.fish.audio/v1/tts",
        data=payload,
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "model": model},
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                audio = resp.read()
            if not audio.startswith(b"RIFF") or len(audio) < 1000:
                raise RuntimeError("Invalid WAV response")
            wav_path.write_bytes(audio)
            print(f"[{model}] line {idx:02d} -> {wav_path.name} ({len(audio)} bytes)", flush=True)
            return idx
        except Exception as e:
            if attempt == 2:
                raise RuntimeError(f"TTS line {idx} failed: {e}") from None
            time.sleep(2 + attempt * 2)


def measure_trimmed_duration(wav_path: Path) -> float:
    raw = sp.check_output(
        [
            EXE,
            "-v",
            "error",
            "-i",
            str(wav_path),
            "-af",
            (
                "silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,"
                "areverse,silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse"
            ),
            "-ar",
            str(SR),
            "-ac",
            "2",
            "-f",
            "f32le",
            "-",
        ]
    )
    arr = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
    return len(arr) / float(SR)


def split_cues(text: str, st: float, en: float, max_chars: int = 18):
    parts = [p.strip() for p in re.split(r"(?<=[，。；？！：、])", text) if p.strip()]
    merged = []
    for p in parts:
        if merged and len(merged[-1]) + len(p) <= max_chars:
            merged[-1] += p
        else:
            merged.append(p)
    cleaned = [re.sub(r"[，。；：、]+$", "", m) for m in merged if m.strip()]
    if not cleaned:
        return [{"startSec": round(st, 3), "endSec": round(en, 3), "text": text}]
    tot_w = sum(max(2, len(c)) for c in cleaned)
    dur = en - st
    out = []
    cur = st
    for c in cleaned:
        seg = dur * (max(2, len(c)) / tot_w)
        out.append({"startSec": round(cur, 3), "endSec": round(cur + seg, 3), "text": c})
        cur += seg
    return out


def main():
    parser = argparse.ArgumentParser(
        description="Generate Fish Audio drama-3 calm analytical narration and timing.json."
    )
    parser.add_argument("project_dir", help="Project root directory")
    parser.add_argument("--script", default="script.json", help="Input script JSON path (relative to project_dir or absolute)")
    parser.add_argument("--voice-dir", default="voice", help="Directory for per-line WAVs")
    parser.add_argument("--reference-id", default=os.getenv("FISH_VOICE_ID", DEFAULT_VOICE_ID), help="Fish Audio reference_id")
    parser.add_argument("--model", default=DEFAULT_MODEL, help="Fish Audio model (default: drama-3)")
    parser.add_argument("--speed", type=float, default=0.98, help="Speech speed (default: 0.98)")
    parser.add_argument("--workers", type=int, default=4, help="Parallel TTS workers")
    parser.add_argument("--force", action="store_true", help="Regenerate existing WAV files")
    args = parser.parse_args()

    root = Path(args.project_dir).resolve()
    script_path = Path(args.script)
    if not script_path.is_absolute():
        script_path = root / script_path
    items = json.loads(script_path.read_text(encoding="utf-8"))

    voice_dir = root / args.voice_dir
    voice_dir.mkdir(parents=True, exist_ok=True)

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [
            ex.submit(gen_one, it, voice_dir, args.reference_id, args.model, args.speed, args.force)
            for it in items
        ]
        for f in concurrent.futures.as_completed(futs):
            f.result()

    cur = 0.0
    lines = []
    for it in sorted(items, key=lambda x: int(x["index"])):
        idx = int(it["index"])
        wav_path = voice_dir / f"{idx:02d}.wav"
        dur = measure_trimmed_duration(wav_path)
        pause = float(it.get("pause", 0.30))
        st = cur
        en = cur + dur
        cues = split_cues(it["subtitle"], st, en)
        lines.append(
            {
                "index": idx,
                "startSec": round(st, 3),
                "endSec": round(en, 3),
                "pauseAfter": pause,
                "subtitle": it["subtitle"],
                "cues": cues,
            }
        )
        cur = en + pause

    timing = {"totalSec": round(cur, 3), "voiceDir": args.voice_dir, "lines": lines}
    out_path = root / "timing.json"
    out_path.write_text(json.dumps(timing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Timing ready: {out_path} ({len(lines)} lines, total {timing['totalSec']:.2f}s)")


if __name__ == "__main__":
    main()
