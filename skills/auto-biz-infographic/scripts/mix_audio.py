import argparse
import json
import subprocess as sp
import wave
from pathlib import Path
import imageio_ffmpeg
import numpy as np

EXE = imageio_ffmpeg.get_ffmpeg_exe()
SR = 48000


def make_whoosh(dur=0.16, gain=0.065):
    n = int(dur * SR)
    rng = np.random.default_rng(108)
    noise = rng.standard_normal(n).astype(np.float32)
    k = np.ones(26, dtype=np.float32) / 26.0
    for _ in range(3):
        noise = np.convolve(noise, k, mode="same")
    t = np.linspace(0, 1, n, dtype=np.float32)
    env = np.maximum(0.0, np.sin(np.pi * t)) ** 1.8
    sig = noise / (np.max(np.abs(noise)) + 1e-6) * env * gain
    return np.stack([sig, sig], axis=1)


def make_detent(dur=0.075, gain=0.08):
    n = int(dur * SR)
    t = np.linspace(0, dur, n, dtype=np.float32)
    freq = 132.0 * np.exp(-t * 15.0) + 48.0
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    env = np.exp(-t * 40.0) * np.minimum(1.0, t / 0.004)
    sig = np.sin(phase) * env * gain
    return np.stack([sig, sig], axis=1)


def make_sub_impact(dur=0.32, gain=0.115):
    n = int(dur * SR)
    t = np.linspace(0, dur, n, dtype=np.float32)
    freq = 82.0 * np.exp(-t * 4.8) + 38.0
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    env = np.exp(-t * 9.0) * np.minimum(1.0, t / 0.006)
    sig = np.sin(phase) * env * gain
    return np.stack([sig, sig], axis=1)


def mix_in(buf, sfx, sec):
    st = int(round(sec * SR))
    en = min(len(buf), st + len(sfx))
    if st < 0 or st >= len(buf) or en <= st:
        return
    buf[st:en] += sfx[: en - st]


def main():
    parser = argparse.ArgumentParser(
        description="Broadcast-grade voice compression + cue-synced micro-SFX + BGM mix (-16 LUFS)."
    )
    parser.add_argument("project_dir", help="Project root directory")
    parser.add_argument("--bgm", default=None, help="Optional BGM audio file path")
    parser.add_argument("--bgm-offset", type=float, default=2.0, help="BGM start offset seconds (default: 2.0)")
    parser.add_argument("--climax-scenes", default="", help="Comma-separated scene indices for sub-impact (e.g. 2,5,15)")
    parser.add_argument("--voice-dir", default=None, help="Override voice WAV directory")
    parser.add_argument("--out", default="public/audio/sound.m4a", help="Output audio path (relative to project_dir)")
    args = parser.parse_args()

    root = Path(args.project_dir).resolve()
    timing = json.loads((root / "timing.json").read_text(encoding="utf-8"))
    scenes = json.loads((root / "src" / "scenes.json").read_text(encoding="utf-8"))
    voice_dir = root / (args.voice_dir or timing.get("voiceDir", "voice"))

    total_n = int(round(timing["totalSec"] * SR))
    voice = np.zeros((total_n, 2), dtype=np.float32)

    for rec in timing["lines"]:
        idx = int(rec["index"])
        wav_path = voice_dir / f"{idx:02d}.wav"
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
                    "areverse,silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse,"
                    "acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2dB"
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
        mix_in(voice, arr, rec["startSec"])

    sfx_buf = np.zeros((total_n, 2), dtype=np.float32)
    whoosh = make_whoosh()
    detent = make_detent()
    sub_imp = make_sub_impact()

    climax_scenes = {int(x.strip()) for x in args.climax_scenes.split(",") if x.strip().isdigit()}
    for si, sc in enumerate(scenes):
        st = float(sc["startSec"])
        if si > 0:
            mix_in(sfx_buf, whoosh, max(0.0, st - 0.04))
        for ci, rel_sec in enumerate(sc.get("cuesSec", [])):
            t_abs = st + float(rel_sec)
            if si in climax_scenes and ci == 0:
                mix_in(sfx_buf, sub_imp, t_abs)
            else:
                mix_in(sfx_buf, detent, t_abs)

    v_rms = float(np.sqrt(np.mean(voice ** 2)) + 1e-9)
    voice_norm = voice * (0.13 / v_rms)

    bgm_bed = np.zeros((total_n, 2), dtype=np.float32)
    if args.bgm and Path(args.bgm).exists():
        bgm_raw = sp.check_output(
            [
                EXE,
                "-v",
                "error",
                "-ss",
                f"{args.bgm_offset:.3f}",
                "-i",
                str(args.bgm),
                "-t",
                f"{timing['totalSec']:.3f}",
                "-ar",
                str(SR),
                "-ac",
                "2",
                "-f",
                "f32le",
                "-",
            ]
        )
        bgm = np.frombuffer(bgm_raw, dtype=np.float32).reshape(-1, 2).copy()
        if len(bgm) < total_n:
            bgm = np.pad(bgm, ((0, total_n - len(bgm)), (0, 0)))
        bgm = bgm[:total_n]
        fi = min(int(1.2 * SR), total_n)
        fo = min(int(2.2 * SR), total_n)
        bgm[:fi] *= np.linspace(0, 1, fi, dtype=np.float32)[:, None]
        bgm[-fo:] *= np.linspace(1, 0, fo, dtype=np.float32)[:, None]
        b_rms = float(np.sqrt(np.mean(bgm ** 2)) + 1e-9)
        bgm_bed = bgm * (0.0115 / b_rms)

    mixed = np.clip(voice_norm + bgm_bed + sfx_buf, -0.95, 0.95)
    tmp_wav = root / "_tmp_mix.wav"
    pcm = (mixed * 32767.0).astype(np.int16)
    with wave.open(str(tmp_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())

    out_m4a = root / args.out
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    proc = sp.run(
        [
            EXE,
            "-y",
            "-i",
            str(tmp_wav),
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=7:print_format=summary",
            "-c:a",
            "aac",
            "-b:a",
            "320k",
            "-ar",
            str(SR),
            str(out_m4a),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    tmp_wav.unlink(missing_ok=True)
    for line in proc.stderr.splitlines():
        if "Output Integrated:" in line or "Output True Peak:" in line or "Output LRA:" in line:
            print(line.strip())
    print(f"Broadcast mix ready -> {out_m4a}")


if __name__ == "__main__":
    main()
