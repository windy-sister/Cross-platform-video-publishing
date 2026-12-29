"""036 纯二维汽车图文解说音频工具（吸收自 035 声音工程闭环）：
- speak: MOSS 汽车机械图文解说，支持 --first 试读首句和 meta.pronounce 发音隔离字典
- track: 先剪气口再直接以实际干声决定全片时长（片尾保留 ≥0.35s 自然余量，不硬插静音垫片），输出 dialogue.wav / track.json / 字幕.srt
- mix:   长窗平滑闪避（口播段人声稳压 BGM 16–18 dB）+ 短曲 2.5s 等功率交叉淡化循环 + sfx.json 物理微音效 + -16 LUFS / ≤-1.5 dBTP 归一 -> sound.m4a / mix_report.txt

用法：
    python scripts/audio_kit.py speak <工程目录> [--force 0,3]
    python scripts/audio_kit.py track <工程目录> [--fps 24]
    python scripts/audio_kit.py mix   <工程目录>
"""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import subprocess as sp
import sys
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np

EXE = imageio_ffmpeg.get_ffmpeg_exe()
SR = 48000
LEGACY_FISH_VOICE = "041fa06be79d429d88496bb304d9ded9"
PROFILE = json.loads((Path(__file__).resolve().parents[1] / "references" / "voice-profile.json")
                     .read_text(encoding="utf-8-sig"))["video-style-36-n70-2d"]
PUNCT = "，。；？！：、,.;?!:"
CALM_FIRST = "calm, measured engineering explanation"


def load_script(root: Path) -> dict:
    return json.loads((root / "script.json").read_text(encoding="utf-8-sig"))


def _resolve_fish_key() -> str:
    return os.getenv("FISH_API_KEY", "").strip()




def normalize_pronunciation(s: str, pronounce_map: dict[str, str] | None = None) -> str:
    """发音隔离转换：仅作用于送入 TTS 的语音文本，字幕始终保留原文拼写。"""
    out = str(s)
    for src, dst in (pronounce_map or {}).items():
        out = out.replace(src, dst)
    out = re.sub(r"(\d+(?:\.\d+)?)%", r"百分之\1", out)
    out = re.sub(r"(?<![A-Za-z])(EDC|MRC|CDC|IMU|ESP|ABS|NVH)(?![A-Za-z])", lambda m: " ".join(m.group(1)), out)
    out = re.sub(r"(?<![A-Za-z])SU7(?![0-9])", "苏七", out)
    return out


def build_drama_prompt(line: dict, pronounce_map: dict[str, str] | None = None) -> str:
    if line.get("drama_tts"):
        return normalize_pronunciation(str(line["drama_tts"]).replace("|", ""), pronounce_map)
    base_dir = (line.get("direction") or CALM_FIRST).strip()
    raw_beats = [b.strip() for b in (line.get("tts") or line["text"]).split("|") if b.strip()]
    if not raw_beats:
        return f"[{base_dir}]{normalize_pronunciation(line.get('tts') or line['text'], pronounce_map)}"
    parts = []
    for idx, beat in enumerate(raw_beats):
        bn = normalize_pronunciation(beat, pronounce_map)
        if idx == 0:
            parts.append(f"[{base_dir}]{bn}")
        elif "？" in bn or "?" in bn:
            parts.append(f"[calm, thoughtful question]{bn}")
        elif "！" in bn or "!" in bn:
            parts.append(f"[firm but restrained emphasis]{bn}")
        else:
            parts.append(bn)
    return "".join(parts)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _voice(meta):
    provider = meta.get("provider", PROFILE["provider"]).lower()
    if provider == "fish":
        return provider, meta.get("model", "drama-3"), meta.get("voice_ref", LEGACY_FISH_VOICE)
    model = meta.get("model", PROFILE["model"])
    ref = meta.get("voice_ref") or meta.get("reference_id") or os.getenv("MOSS_VOICE_ID") or PROFILE["reference_id"]
    if ref == "YOUR_MOSS_VOICE_ID":
        raise SystemExit("请配置 MOSS_VOICE_ID 或 meta.voice_ref")
    if provider != "moss" or not model.startswith("moss-") or ref == LEGACY_FISH_VOICE:
        raise SystemExit("服务、模型或音色不匹配，请核对 meta.provider、model、voice_ref。")
    if float(meta.get("speed", PROFILE["speed"])) != 1.0:
        raise SystemExit("036 的 MOSS 配置按原速合成。请核对 speed。")
    return provider, model, ref


def cmd_speak(root: Path, force: set[int], first=False):
    script = load_script(root)
    meta = script.get("meta", {})
    provider, model, ref = _voice(meta)
    if provider == "fish":
        if first:
            raise SystemExit("--first 仅用于 MOSS 试读。")
        return _speak_fish(root, force)
    out = root / "voice"
    out.mkdir(parents=True, exist_ok=True)
    opener = urllib.request.build_opener(_NoRedirect())
    lines = script["lines"][:1] if first else script["lines"]
    todo = []
    for i, line in enumerate(lines):
        spoken = (line.get("tts") or line["text"]).replace("|", "").strip()
        for src, dst in (meta.get("pronounce") or {}).items():
            spoken = spoken.replace(src, dst)
        if not spoken or re.search(r"\[[^\]]+\]", spoken):
            raise SystemExit(f"请核对第 {i} 句，MOSS 输入仅保留朗读文字。")
        body = json.dumps(dict(voice_id=ref, model=model, input=spoken,
                               response_format="wav", language="Chinese"), ensure_ascii=False).encode()
        wav = out / f"{i:02d}.wav"
        info = wav.with_suffix(".moss.json")
        record = dict(provider=provider, model=model, voice_id=ref,
                      request_sha256=hashlib.sha256(body).hexdigest())
        if wav.exists() and i not in force:
            cached = json.loads(info.read_text("utf-8")) if info.exists() else {}
            if cached == dict(record, audio_sha256=hashlib.sha256(wav.read_bytes()).hexdigest()):
                continue
            raise SystemExit(f"{wav.name} 的旧干声与请求不匹配，先另存工程再用 --force {i}。")
        todo.append((i, body, wav, info, record))
    key = os.getenv("MOSS", "").strip() or os.getenv("MOSS_API_KEY", "").strip()
    if todo and not key:
        raise SystemExit("未读取到 MOSS 或 MOSS_API_KEY 环境变量，配音已暂停。")
    for i, body, wav, info, record in todo:
        req = urllib.request.Request("https://api.mosi.cn/v1/audio/speech", data=body,
              headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
        try:
            with opener.open(req, timeout=120) as r:
                audio = r.read()
        except urllib.error.HTTPError as e:
            raise SystemExit(f"MOSS 第 {i} 句 HTTP {e.code}，未切换音色。") from None
        except (OSError, ValueError):
            raise SystemExit(f"MOSS 第 {i} 句请求失败，请核对网络和凭据配置。") from None
        if len(audio) < 1000 or audio[:4] != b"RIFF" or audio[8:12] != b"WAVE":
            raise SystemExit(f"MOSS 第 {i} 句返回的 WAV 无效。")
        record["audio_sha256"] = hashlib.sha256(audio).hexdigest()
        wav.write_bytes(audio)
        info.write_text(json.dumps(record, indent=2), encoding="utf-8")
    print(f"MOSS 完成 {len(todo)} 句，复用 {len(lines)-len(todo)} 句")


def _speak_fish(root: Path, force: set[int]):
    key = _resolve_fish_key()
    if not key:
        raise SystemExit("请先在系统环境变量设置 FISH_API_KEY（禁止写进源码或项目文件）")
    S = load_script(root)
    meta = S.get("meta", {})
    pronounce_map = dict(meta.get("pronounce") or {})
    ref = meta.get("voice_ref", LEGACY_FISH_VOICE)
    raw_model = str(meta.get("model", "drama-3")).strip()
    model = "drama-3" if raw_model in ("", "drama", "drama-3") else raw_model
    speed = float(meta.get("speed", 1.0))
    temp = float(meta.get("temperature", 0.6))
    top_p = float(meta.get("top_p", 0.72))
    out = root / "voice"
    out.mkdir(parents=True, exist_ok=True)

    def one(item):
        i, line = item
        prompt_text = (
            build_drama_prompt(line, pronounce_map)
            if model.startswith("drama")
            else normalize_pronunciation((line.get("tts") or line["text"]).replace("|", ""), pronounce_map)
        )
        body = json.dumps({
            "text": prompt_text,
            "reference_id": ref,
            "format": "wav",
            "sample_rate": 44100,
            "normalize": True,
            "temperature": temp,
            "top_p": top_p,
            "latency": "normal",
            "prosody": {"speed": speed, "volume": 0},
        }, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            "https://api.fish.audio/v1/tts",
            data=body,
            headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "model": model},
        )
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    audio = r.read()
                if not audio.startswith(b"RIFF") or len(audio) < 1000:
                    raise RuntimeError("返回音频格式异常")
                (out / f"{i:02d}.wav").write_bytes(audio)
                print(f"{model} {i:02d} ok", flush=True)
                return i
            except urllib.error.HTTPError as e:
                msg = e.read().decode("utf-8", "replace")[:160]
                if e.code not in (429, 500, 502, 503, 504) or attempt == 2:
                    raise RuntimeError(f"Fish HTTP {e.code}: {msg}") from None
            except (urllib.error.URLError, TimeoutError):
                if attempt == 2:
                    raise RuntimeError("Fish 网络请求失败") from None
            time.sleep(2 + attempt * 2)

    if any(out.glob("*.moss.json")):
        raise SystemExit("该目录已有 MOSS 干声，请为旧版 Fish 工程单独建目录。")
    todo = [(i, l) for i, l in enumerate(S["lines"]) if i in force or not (out / f"{i:02d}.wav").exists()]
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        done = list(pool.map(one, todo))
    print(f"完成 {len(done)} 句，复用已有干声 {len(S['lines']) - len(done)} 句")


def decode_trim(path: Path, preserve_pauses=False) -> np.ndarray:
    af = (
        "silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse,"
        "silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse,"
        "equalizer=f=3200:t=q:w=1.2:g=1.6"
    )
    raw = sp.check_output([EXE, "-v", "error", "-i", str(path), "-af", af, "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"])
    arr = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
    if preserve_pauses:
        return arr
    # 压紧句内超过 0.22s 的多余长气口，保留自然呼吸（遵守 036 先剪气口再以实际干声定时长硬规则）
    win = int(0.01 * SR)
    n_w = len(arr) // win
    if n_w <= 4:
        return arr
    rms_w = np.sqrt(np.mean(arr[:n_w * win].reshape(n_w, win, 2) ** 2, axis=(1, 2)))
    thr = max(0.004, float(np.percentile(rms_w, 65)) * 0.08)
    keep_chunks = []
    sil_run = 0
    max_sil = 18  # 0.18s max internal breath gap
    for k in range(n_w):
        if rms_w[k] < thr:
            sil_run += 1
            if sil_run <= max_sil:
                keep_chunks.append(arr[k * win:(k + 1) * win])
        else:
            sil_run = 0
            keep_chunks.append(arr[k * win:(k + 1) * win])
    if len(arr) > n_w * win:
        keep_chunks.append(arr[n_w * win:])
    return np.concatenate(keep_chunks, axis=0) if keep_chunks else arr


def split_pages(text: str, max_len: int = 17) -> list[str]:
    pages = []
    for beat in text.split("|"):
        parts = [p for p in re.split(r"(?<=[，。；？！：、])", beat) if p.strip()]
        cur = ""
        for p in parts:
            if cur and len(cur) + len(p) > max_len:
                pages.append(cur)
                cur = p
            else:
                cur += p
        if cur:
            pages.append(cur)
    return [re.sub(f"[{PUNCT}]+$", "", p.strip()) for p in pages if re.sub(f"[{PUNCT}]", "", p).strip()]


def srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def cmd_track(root: Path, fps: int):
    S = load_script(root)
    meta = S.get("meta", {})
    provider, model, ref = _voice(meta)
    shaped = any(line.get("opening_marks") for line in S["lines"])
    if shaped and meta.get("opening_processed"):
        raise SystemExit("开场已处理，不能重复添加 opening_marks。")
    if provider == "moss" and not shaped and not meta.get("opening_processed"):
        print("提示：当前为原声预听。正式合轨前请按实际开场标注 opening_marks。")
    lead = 0.20
    chunks = [np.zeros((int(lead * SR), 2), np.float32)]
    t = lead
    lines, cues = [], []
    n_lines = len(S["lines"])
    for i, line in enumerate(S["lines"]):
        src = root / "voice" / f"{i:02d}.wav"
        if not src.exists():
            raise SystemExit(f"缺少干声 {src}，请先运行 speak")
        opening = line.get("opening_marks") or []
        a = decode_trim(src, preserve_pauses=bool(opening or meta.get("opening_processed")))
        if opening:
            if __package__:
                from .opening_voice import shape
            else:
                from opening_voice import shape
            mono = shape(a.mean(axis=1), SR, opening)
            a = np.repeat(mono[:, None], 2, axis=1)
        dur = len(a) / SR
        st, en = t, t + dur
        beats = [b for b in line["text"].split("|")]
        w = [max(1, len(re.sub(f"[{PUNCT}\\s]", "", b))) for b in beats]
        marks, acc = [], 0
        for k in range(len(beats)):
            marks.append(round(st + dur * acc / sum(w), 3))
            acc += w[k]
        pages = split_pages(line["text"])
        pw = [max(2, len(p)) for p in pages]
        acc = 0
        for p, k in zip(pages, pw):
            cs = st + dur * acc / sum(pw)
            acc += k
            ce = st + dur * acc / sum(pw)
            cues.append({"start_sec": round(cs, 3), "end_sec": round(ce, 3), "text": p})
        lines.append({
            "index": i,
            "text": line["text"].replace("|", ""),
            "start_sec": round(st, 3),
            "end_sec": round(en, 3),
            "marks_sec": marks,
            "opening_marks": opening,
        })
        default_pause = 0.40 if i == n_lines - 1 else (0.28 if line["text"].rstrip().endswith(("？", "?")) else 0.20)
        pause = max(0.35, float(line.get("pause", default_pause))) if i == n_lines - 1 else float(line.get("pause", default_pause))
        chunks += [a, np.zeros((int(pause * SR), 2), np.float32)]
        t = en + pause

    full = np.concatenate(chunks)
    act = full[np.abs(full[:, 0]) > 0.01]
    rms = float(np.sqrt(np.mean(act ** 2))) if len(act) else 1e-3
    full = np.clip(full * (10 ** (-18.5 / 20) / rms), -0.89, 0.89)
    with wave.open(str(root / "dialogue.wav"), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((full * 32767).astype(np.int16).tobytes())
    dur = len(full) / SR
    track = {
        "fps": fps,
        "total": int(round(dur * fps)),
        "duration_sec": round(dur, 3),
        "voice": f"{provider} {model} ref={ref}",
        "opening_style": PROFILE["opening_style"] if shaped else ("已处理" if meta.get("opening_processed") else "原声"),
        "lines": lines,
        "cues": cues,
    }
    (root / "track.json").write_text(json.dumps(track, ensure_ascii=False, indent=2), encoding="utf-8")
    srt = "\n".join(f"{k}\n{srt_time(c['start_sec'])} --> {srt_time(c['end_sec'])}\n{c['text']}\n" for k, c in enumerate(cues, 1))
    (root / "字幕.srt").write_text(srt, encoding="utf-8-sig")
    print(f"剪完气口成片时长 {dur:.2f}s（{track['total']} 帧 @ {fps}fps），{len(lines)} 句，{len(cues)} 条字幕")


def _env_hann(n: int) -> np.ndarray:
    return np.sin(np.pi * np.arange(n) / max(1, n - 1)) ** 1.5


def sfx_thud(n, rng):
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(70 * np.exp(-t * 7) + 42) / SR
    return np.sin(ph) * np.minimum(1, t / 0.006) * np.exp(-t * 9) * 0.035


def sfx_road(n, rng):
    noise = np.convolve(rng.normal(size=n), np.ones(64) / 64, mode="same")
    t = np.arange(n) / SR
    env = np.minimum(1, np.minimum(t / 0.5, (t[-1] - t) / 0.6)).clip(0, 1)
    return noise * env * 0.012


def sfx_motor(n, rng):
    t = np.arange(n) / SR
    b = 2 * np.pi * (68 * t + 3 * np.sin(3 * t))
    w = 0.55 * np.sin(b) + 0.24 * np.sin(2 * b) + 0.14 * np.sin(4 * b)
    return w * np.minimum(1, np.minimum(t / 0.14, (t[-1] - t) / 0.22)).clip(0, 1) * 0.02


def sfx_whoosh(n, rng):
    noise = np.convolve(rng.normal(size=n), np.ones(20) / 20, mode="same")
    return noise * _env_hann(n) ** 1.2 * 0.026


def sfx_rise(n, rng):
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(220 * (1 + 1.5 * t / max(t[-1], 1e-6))) / SR
    return np.sin(ph) * (t / max(t[-1], 1e-6)) ** 2 * 0.014


def sfx_detent(n, rng):
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(145 * np.exp(-t * 32) + 56) / SR
    body = np.sin(ph) * np.minimum(1, t / 0.004) * np.exp(-t * 22) * 0.048
    click = np.convolve(rng.normal(size=n), np.ones(12) / 12, mode="same") * np.exp(-t * 90) * 0.022
    return body + click


def sfx_air_swipe(n, rng):
    n1 = np.convolve(rng.normal(size=n), np.ones(14) / 14, mode="same")
    n2 = np.convolve(rng.normal(size=n), np.ones(42) / 42, mode="same")
    return (n1 - n2) * (_env_hann(n) ** 1.4) * 0.032


def sfx_ratchet(n, rng):
    out = np.zeros(n, dtype=np.float64)
    t_all = np.arange(n) / SR
    dur = max(0.08, n / SR)
    for k in range(4):
        t0 = dur * (0.06 + k * 0.22)
        dt = t_all - t0
        m = (dt >= 0.0) & (dt < 0.035)
        if np.any(m):
            dtm = dt[m]
            out[m] += np.sin(2 * np.pi * (380 * np.exp(-dtm * 45) + 140) * dtm) * np.exp(-dtm * 95) * (0.024 + k * 0.004)
    return out


def sfx_sub_drop(n, rng):
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(92 * np.exp(-t * 5.5) + 36) / SR
    return np.sin(ph) * np.minimum(1, t / 0.012) * np.exp(-t * 4.8) * 0.052


SFX = {
    "whoosh": (sfx_whoosh, 0.28),
    "thud": (sfx_thud, 0.35),
    "road": (sfx_road, 3.0),
    "motor": (sfx_motor, 1.2),
    "rise": (sfx_rise, 0.9),
    "detent": (sfx_detent, 0.14),
    "air_swipe": (sfx_air_swipe, 0.16),
    "ratchet": (sfx_ratchet, 0.34),
    "sub_drop": (sfx_sub_drop, 0.55),
}


def cmd_mix(root: Path):
    S = load_script(root)
    T = json.loads((root / "track.json").read_text(encoding="utf-8-sig"))
    with wave.open(str(root / "dialogue.wav"), "rb") as wf:
        voice = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).reshape(-1, 2).astype(np.float32) / 32768.0
    n = len(voice)
    dur = n / SR
    report = []
    bgm = np.zeros_like(voice)
    b = S.get("meta", {}).get("bgm") or {}
    if b.get("path"):
        path = Path(b["path"])
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        raw = sp.check_output([
            EXE, "-v", "error", "-ss", f"{float(b.get('offset', 0)):.3f}", "-i", str(path), "-t", f"{dur + 1:.3f}",
            "-af", "highpass=f=75,equalizer=f=2350:t=q:w=0.85:g=-6.5,lowpass=f=12000",
            "-ar", str(SR), "-ac", "2", "-f", "f32le", "-",
        ])
        m_raw = np.frombuffer(raw, np.float32).reshape(-1, 2).copy()
        if len(m_raw) >= n:
            bgm[:] = m_raw[:n]
        elif len(m_raw) > SR * 12:
            trim_tail, body_start, xf = int(3.5 * SR), int(6.0 * SR), int(2.5 * SR)
            base = m_raw[:-trim_tail] if len(m_raw) > trim_tail + body_start + xf * 2 else m_raw
            loop_seg = base[body_start:] if len(base) > body_start + xf * 2 else base
            acc = base.copy()
            fade_out = np.cos(np.linspace(0, np.pi / 2, xf, dtype=np.float32))[:, None]
            fade_in = np.sin(np.linspace(0, np.pi / 2, xf, dtype=np.float32))[:, None]
            while len(acc) < n:
                ov = acc[-xf:] * fade_out + loop_seg[:xf] * fade_in
                acc = np.concatenate([acc[:-xf], ov, loop_seg[xf:]], axis=0)
            bgm[:] = acc[:n]
        else:
            bgm[:len(m_raw)] = m_raw

        hop = 2400

        def env(sig):
            k = len(sig) // hop
            return np.sqrt(np.mean(sig[:k * hop].reshape(k, hop, 2) ** 2, axis=(1, 2)) + 1e-9)

        def smooth_w(x, w):
            h_win = np.hanning(w)
            h_win /= h_win.sum()
            return np.convolve(np.pad(x, w // 2, mode="edge"), h_win, mode="valid")[:len(x)]

        va = smooth_w(np.clip(env(voice) / 0.06, 0, 1), 25)
        me = np.maximum(smooth_w(env(bgm), 81), 0.35 * float(np.std(bgm)) + 1e-6)
        mask = np.abs(voice[:, 0]) > 0.015
        vr = float(np.sqrt(np.mean(voice[mask] ** 2))) if mask.any() else 0.05
        duck_db = float(b.get("duck_db", 17.5))
        want = vr * (10 ** (-14.5 / 20)) * (1 - va) + vr * (10 ** (-duck_db / 20)) * va
        tg = np.arange(len(want)) * hop / SR
        tf = np.arange(n) / SR
        bgm *= np.interp(tf, tg, want / me[:len(want)])[:, None]
        bgm *= (np.sin(np.pi / 2 * np.clip(tf / 0.6, 0, 1)) * np.sin(np.pi / 2 * np.clip((dur - tf) / 2.2, 0, 1)))[:, None]
        diff = 20 * np.log10(vr / (float(np.sqrt(np.mean(bgm[mask] ** 2))) + 1e-9))
        report += [
            f"BGM: {b.get('title', '')} {b.get('id', '')}",
            f"SHA256: {sha}",
            f"入点: {float(b.get('offset', 0)):.3f}s",
            f"口播段人声/BGM RMS 差: {diff:.1f} dB（目标 16–18）",
            "授权: " + str(b.get("license_note") or "待核验（共享库收录不等于商用授权，公开发布前须单独核验）"),
        ]
    else:
        report.append("BGM: 未配置（仅人声与物理微音效）")

    fx_track = np.zeros_like(voice)
    rng = np.random.default_rng(2026)
    ev_path = root / "sfx.json"
    events = json.loads(ev_path.read_text(encoding="utf-8-sig")) if ev_path.exists() else []
    for e in events:
        kind = e["type"]
        fn, d_def = SFX[kind]
        d_ev = float(e.get("dur", d_def))
        if "sec" in e:
            at = float(e["sec"])
        else:
            line_obj = T["lines"][int(e["line"])]
            if "mark" in e and int(e["mark"]) < len(line_obj.get("marks_sec", [])):
                at = line_obj["marks_sec"][int(e["mark"])] + float(e.get("at", 0.0))
            else:
                at = line_obj["start_sec"] + float(e.get("at", 0.0))
        if kind in ("whoosh", "air_swipe"):
            at -= d_ev * 0.40
        s_idx = max(0, int(at * SR))
        k_len = min(n, s_idx + int(d_ev * SR)) - s_idx
        if k_len <= 0:
            continue
        sig = fn(k_len, rng) * float(e.get("gain", 1.0))
        pan = float(e.get("pan", 0.0))
        fx_track[s_idx:s_idx + k_len, 0] += sig * (1 - pan)
        fx_track[s_idx:s_idx + k_len, 1] += sig * (1 + pan)
    report.append(f"音效事件: {len(events)} 个")

    mixed = np.clip(voice + bgm + fx_track, -0.96, 0.96)
    raw_wav = root / "mix_raw.wav"
    with wave.open(str(raw_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((mixed * 32767).astype(np.int16).tobytes())
    r = sp.run(
        [EXE, "-v", "info", "-y", "-i", str(raw_wav), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=summary", "-c:a", "aac", "-b:a", "256k", str(root / "sound.m4a")],
        capture_output=True, text=True, encoding="utf-8", errors="replace", check=True,
    )
    raw_wav.unlink(missing_ok=True)
    report += [l.strip() for l in r.stderr.splitlines() if "Output Integrated" in l or "Output True Peak" in l]
    (root / "mix_report.txt").write_text("\n".join(report), encoding="utf-8")
    print("\n".join(report))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["speak", "track", "mix"])
    ap.add_argument("root")
    ap.add_argument("--force", default="")
    ap.add_argument("--first", action="store_true", help="仅试读 MOSS 首句")
    ap.add_argument("--fps", type=int, default=24)
    a = ap.parse_args()
    root = Path(a.root)
    if a.cmd == "speak":
        cmd_speak(root, {int(x) for x in a.force.split(",") if x.strip()}, first=a.first)
    elif a.cmd == "track":
        cmd_track(root, a.fps)
    else:
        cmd_mix(root)


if __name__ == "__main__":
    main()
