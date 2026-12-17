"""
3Q FX 音频工具

    python audio_kit.py speak <工程>  [--force 3,7]   Fish drama-3 逐句配音 → voice/NN.wav
    python audio_kit.py track <工程>  [--fps 30]      对齐 → dialogue.wav / track.json / 字幕.srt
    python audio_kit.py mix   <工程>                  BGM 闪避 + 卡点音效 + 响度归一 → sound.m4a / mix_report.txt

密钥只从环境变量 FISH_API_KEY 读取。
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
DEFAULT_VOICE = "041fa06be79d429d88496bb304d9ded9"  # 3Q 指定声线
PUNCT = "，。；？！：、,.;?!:"


def load_script(root: Path):
    return json.loads((root / "script.json").read_text(encoding="utf-8"))


def _resolve_fish_key() -> str:
    """按优先级解析 Fish 密钥：进程环境变量 -> Windows 用户/系统注册表环境变量 -> 3Q 本机用户态配置（绝不在源码明文硬编码密钥）。"""
    k = os.getenv("FISH_API_KEY", "").strip()
    if k:
        return k
    if sys.platform == "win32":
        import winreg
        for root_hive, subkey in (
            (winreg.HKEY_CURRENT_USER, "Environment"),
            (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
        ):
            try:
                with winreg.OpenKey(root_hive, subkey) as reg_k:
                    val, _ = winreg.QueryValueEx(reg_k, "FISH_API_KEY")
                    if str(val).strip():
                        return str(val).strip()
            except OSError:
                pass
    dsh_home = Path(os.environ.get("DSH_HOME", str(Path.home() / ".local/state/deepseek-harness-source/dsh")))
    cfg_path = dsh_home / "3q-video" / "fish-config.json"
    if cfg_path.is_file():
        try:
            val = json.loads(cfg_path.read_text(encoding="utf-8-sig")).get("api_key", "")
            if str(val).strip():
                return str(val).strip()
        except Exception:
            pass
    return ""


_PRONOUNCE: dict[str, str] = {}


def _normalize_auto_pronunciation(s: str) -> str:
    """只作用于送入 TTS 的发音文本（字幕保留原文）。
    通用：百分号、常见缩写逐字母；单期读音写在 script.json 的 meta.pronounce（如 {"岚图": "蓝图"}），禁止硬编码到本文件。"""
    for src, dst in _PRONOUNCE.items():
        s = s.replace(src, dst)
    s = re.sub(r"(\d+(?:\.\d+)?)%", r"百分之\1", s)
    s = re.sub(r"(?<![A-Za-z])(EDC|MRC|CDC|IMU|ESP|ABS)(?![A-Za-z])", lambda m: " ".join(m.group(1)), s)
    s = re.sub(r"(?<![A-Za-z])SU7(?![0-9])", "苏七", s)
    return s


def tts_text(line: dict) -> str:
    s = line.get("tts") or line["text"]
    s = s.replace("|", "")
    return _normalize_auto_pronunciation(s)


CALM_FIRST = "calm, measured engineering explanation"


def build_drama_prompt(line: dict) -> str:
    """
    drama-3 语气提示（rules §28：默认沉稳工程讲解）：
    1. 脚本显式提供 `drama_tts`（含方括号标签）时原样采用；
    2. 否则按 `direction` + 分拍自动加克制标签：问句轻提问、叹号只做克制加重，不喂“爆发 / 高潮”类标签。
    """
    if line.get("drama_tts"):
        raw = str(line["drama_tts"]).replace("|", "")
        return _normalize_auto_pronunciation(raw)

    base_dir = (line.get("direction") or CALM_FIRST).strip()
    raw_beats = [b.strip() for b in (line.get("tts") or line["text"]).split("|") if b.strip()]
    if not raw_beats:
        return f"[{base_dir}]{tts_text(line)}"

    tagged_parts = []
    for idx, beat in enumerate(raw_beats):
        b_norm = _normalize_auto_pronunciation(beat)
        if idx == 0:
            tagged_parts.append(f"[{base_dir}]{b_norm}")
        elif "？" in b_norm or "?" in b_norm:
            tagged_parts.append(f"[calm, thoughtful question]{b_norm}")
        elif "！" in b_norm or "!" in b_norm:
            tagged_parts.append(f"[firm but restrained emphasis]{b_norm}")
        elif "——" in b_norm:
            tagged_parts.append(f"[brief pause, measured]{b_norm}")
        else:
            tagged_parts.append(b_norm)
    return "".join(tagged_parts)


# ------------------------------------------------------------ speak
def cmd_speak(root: Path, force: set[int]):
    key = _resolve_fish_key()
    if not key:
        sys.exit("请先设置环境变量 FISH_API_KEY（不要写进任何源码文件）")
    S = load_script(root)
    meta = S.get("meta", {})
    _PRONOUNCE.clear()
    _PRONOUNCE.update(meta.get("pronounce") or {})
    ref = meta.get("voice_ref", DEFAULT_VOICE)
    raw_model = str(meta.get("model", "drama-3")).strip()
    model = "drama-3" if raw_model in ("", "drama", "drama-3") else raw_model
    speed = float(meta.get("speed", 1.0))
    temp = float(meta.get("temperature", 0.6))
    top_p = float(meta.get("top_p", 0.72))
    out = root / "voice"
    out.mkdir(exist_ok=True)

    def one(item):
        i, line = item
        prompt_text = build_drama_prompt(line) if model.startswith("drama") else tts_text(line)
        body = json.dumps({
            "text": prompt_text, "reference_id": ref, "format": "wav", "sample_rate": 44100,
            "normalize": True, "temperature": temp, "top_p": top_p,
            "latency": "normal",
            "prosody": {"speed": speed, "volume": 0},
        }, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request("https://api.fish.audio/v1/tts", data=body,
                                     headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "model": model})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    audio = r.read()
                if not audio.startswith(b"RIFF") or len(audio) < 1000:
                    raise RuntimeError("返回的不是 WAV")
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

    todo = [(i, l) for i, l in enumerate(S["lines"]) if i in force or not (out / f"{i:02d}.wav").exists()]
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        done = list(pool.map(one, todo))
    print(f"完成 {len(done)} 句，跳过 {len(S['lines']) - len(done)} 句已有干声")


# ------------------------------------------------------------ track
def decode(path: Path) -> np.ndarray:
    af = "silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse," \
         "silenceremove=start_periods=1:start_threshold=-42dB:detection=peak,areverse," \
         "equalizer=f=3200:t=q:w=1.2:g=1.8"
    raw = sp.check_output([EXE, "-v", "error", "-i", str(path), "-af", af, "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"])
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def split_pages(text: str, max_len=17):
    """字幕分页：先按 | 分拍，过长的再按标点切，去掉句末标点。"""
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


def srt_time(t):
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def cmd_track(root: Path, fps: int):
    S = load_script(root)
    lead = 0.25
    chunks = [np.zeros((int(lead * SR), 2), np.float32)]
    t = lead
    lines, cues = [], []
    for i, line in enumerate(S["lines"]):
        src = root / "voice" / f"{i:02d}.wav"
        if not src.exists():
            sys.exit(f"缺少干声 {src}，先运行 speak")
        a = decode(src)
        dur = len(a) / SR
        st, en = t, t + dur
        # 分拍点：按每拍字数比例估算
        beats = [b for b in line["text"].split("|")]
        w = [max(1, len(re.sub(f"[{PUNCT}\\s]", "", b))) for b in beats]
        marks, acc = [], 0
        for k in range(len(beats)):
            marks.append(round(st + dur * acc / sum(w), 3))
            acc += w[k]
        # 字幕页：按字数比例分时
        pages = split_pages(line["text"])
        pw = [max(2, len(p)) for p in pages]
        acc = 0
        for p, k in zip(pages, pw):
            cs = st + dur * acc / sum(pw)
            acc += k
            ce = st + dur * acc / sum(pw)
            cues.append({"start_sec": round(cs, 3), "end_sec": round(ce, 3), "text": p})
        lines.append({"index": i, "act": line.get("act", 0), "text": line["text"].replace("|", ""),
                      "start_sec": round(st, 3), "end_sec": round(en, 3), "marks_sec": marks})
        pause = float(line.get("pause", 0.45 if line["text"].rstrip().endswith(("？", "?")) else 0.3))
        chunks += [a, np.zeros((int(pause * SR), 2), np.float32)]
        t = en + pause
    full = np.concatenate(chunks)
    act = full[np.abs(full[:, 0]) > 0.01]
    rms = float(np.sqrt(np.mean(act ** 2))) if len(act) else 1e-3
    full = np.clip(full * (10 ** (-18.5 / 20) / rms), -0.89, 0.89)
    with wave.open(str(root / "dialogue.wav"), "wb") as wf:
        wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR)
        wf.writeframes((full * 32767).astype(np.int16).tobytes())
    dur = len(full) / SR
    meta = S.get("meta", {})
    track = {"fps": fps, "total": int(round(dur * fps)), "duration_sec": round(dur, 3),
             "voice": f"Fish {meta.get('model', 'drama-3')} ref={meta.get('voice_ref', DEFAULT_VOICE)}",
             "lines": lines, "cues": cues}
    (root / "track.json").write_text(json.dumps(track, ensure_ascii=False, indent=2), encoding="utf-8")
    srt = "\n".join(f"{k}\n{srt_time(c['start_sec'])} --> {srt_time(c['end_sec'])}\n{c['text']}\n" for k, c in enumerate(cues, 1))
    (root / "字幕.srt").write_text(srt, encoding="utf-8-sig")
    print(f"时长 {dur:.2f}s，{len(lines)} 句，{len(cues)} 条字幕")
    budget = S.get("meta", {}).get("duration_budget_sec")
    if not budget:
        chars = sum(len(re.sub(rf"[{PUNCT}|\s“”—]", "", l["text"])) for l in S["lines"])
        budget = chars / 4.2 + sum(float(l.get("pause", 0.3)) for l in S["lines"])
    dev = (dur - budget) / max(1.0, budget)
    flag = "⚠ 超出 ±20%，须告知用户是否删稿" if abs(dev) > 0.2 else "在 ±20% 内"
    print(f"时长预算 {budget:.1f}s，实际偏差 {dev * 100:+.0f}%（{flag}）")


# ------------------------------------------------------------ mix
def _env_hann(n):
    return np.sin(np.pi * np.arange(n) / max(1, n - 1)) ** 1.5


def sfx_thud(n, rng):
    """卡片落位 / 数字定格的轻低频落点。"""
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(70 * np.exp(-t * 7) + 42) / SR
    return np.sin(ph) * np.minimum(1, t / 0.006) * np.exp(-t * 9) * 0.035


def sfx_road(n, rng):
    """行驶路噪床：低通噪声，首尾渐变（车辆驶入、公路镜头）。"""
    noise = np.convolve(rng.normal(size=n), np.ones(64) / 64, mode="same")
    t = np.arange(n) / SR
    env = np.minimum(1, np.minimum(t / 0.5, (t[-1] - t) / 0.6)).clip(0, 1)
    return noise * env * 0.012


def sfx_motor(n, rng):
    """电机起步的低沉波纹（动力路径、车轮开始转）。"""
    t = np.arange(n) / SR
    b = 2 * np.pi * (68 * t + 3 * np.sin(3 * t))
    w = .55 * np.sin(b) + .24 * np.sin(2 * b) + .14 * np.sin(4 * b)
    return w * np.minimum(1, np.minimum(t / 0.14, (t[-1] - t) / 0.22)).clip(0, 1) * 0.02


def sfx_whoosh(n, rng):
    noise = np.convolve(rng.normal(size=n), np.ones(20) / 20, mode="same")
    return noise * _env_hann(n) ** 1.2 * 0.026


def sfx_rise(n, rng):
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(220 * (1 + 1.5 * t / max(t[-1], 1e-6))) / SR
    return np.sin(ph) * (t / max(t[-1], 1e-6)) ** 2 * 0.014


def sfx_detent(n, rng):
    """重锤大数字 / 机械卡位的短促低中频阻尼闷击（像高端旋钮或挡把卡到位）。"""
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(145 * np.exp(-t * 32) + 56) / SR
    body = np.sin(ph) * np.minimum(1, t / 0.004) * np.exp(-t * 22) * 0.048
    click = np.convolve(rng.normal(size=n), np.ones(12) / 12, mode="same") * np.exp(-t * 90) * 0.022
    return body + click


def sfx_air_swipe(n, rng):
    """标题裁切滑出 / 引出线展开的轻柔空气拂过质感（克制不抢人声）。"""
    n1 = np.convolve(rng.normal(size=n), np.ones(14) / 14, mode="same")
    n2 = np.convolve(rng.normal(size=n), np.ones(42) / 42, mode="same")
    return (n1 - n2) * (_env_hann(n) ** 1.4) * 0.032


def sfx_ratchet(n, rng):
    """里程表数字翻滚时的 4 声极轻物理机械棘轮（非刺耳电子滴答，滚动一停即收声）。"""
    out = np.zeros(n, dtype=np.float64)
    t_all = np.arange(n) / SR
    dur = max(0.08, n / SR)
    for k in range(4):
        t0 = dur * (0.06 + k * 0.22)
        dt = t_all - t0
        m = (dt >= 0.0) & (dt < 0.035)
        if np.any(m):
            dtm = dt[m]
            tick = np.sin(2 * np.pi * (380 * np.exp(-dtm * 45) + 140) * dtm) * np.exp(-dtm * 95) * (0.024 + k * 0.004)
            out[m] += tick
    return out


def sfx_sub_drop(n, rng):
    """全片 2-3 处核心反转点的克制低频下潜（拉出情绪落差，不轰头）。"""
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
    T = json.loads((root / "track.json").read_text(encoding="utf-8"))
    with wave.open(str(root / "dialogue.wav"), "rb") as wf:
        voice = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).reshape(-1, 2).astype(np.float32) / 32768
    n = len(voice)
    dur = n / SR
    report = []
    bgm = np.zeros_like(voice)
    b = S.get("meta", {}).get("bgm") or {}
    if b.get("path"):
        path = Path(b["path"])
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        raw = sp.check_output([EXE, "-v", "error", "-ss", f"{float(b.get('offset', 0)):.3f}", "-i", str(path), "-t", f"{dur + 1:.3f}",
                               "-af", "highpass=f=75,equalizer=f=2350:t=q:w=0.85:g=-6.5,lowpass=f=12000",
                               "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"])
        m_raw = np.frombuffer(raw, np.float32).reshape(-1, 2).copy()
        if len(m_raw) >= n:
            bgm[:] = m_raw[:n]
        elif len(m_raw) > SR * 12:
            # BGM 短于成片时长时执行 2.5s 等功率交叉淡化循环（裁掉原曲尾奏渐弱 3.5s，无缝接回中段主律动）
            trim_tail = int(3.5 * SR)
            body_start = int(6.0 * SR)
            xf = int(2.5 * SR)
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

        def smooth(x, w):
            h = np.hanning(w); h /= h.sum()
            return np.convolve(np.pad(x, w // 2, mode="edge"), h, mode="valid")[:len(x)]

        va = smooth(np.clip(env(voice) / 0.06, 0, 1), 25)
        me = np.maximum(smooth(env(bgm), 81), 0.35 * float(np.std(bgm)) + 1e-6)
        mask = np.abs(voice[:, 0]) > 0.015
        vr = float(np.sqrt(np.mean(voice[mask] ** 2))) if mask.any() else 0.05
        duck_db = float(b.get("duck_db", 17.5))
        want = vr * (10 ** (-14.5 / 20)) * (1 - va) + vr * (10 ** (-duck_db / 20)) * va
        tg = np.arange(len(want)) * hop / SR
        tf = np.arange(n) / SR
        bgm *= np.interp(tf, tg, want / me[:len(want)])[:, None]
        bgm *= (np.sin(np.pi / 2 * np.clip(tf / 0.6, 0, 1)) * np.sin(np.pi / 2 * np.clip((dur - tf) / 2.2, 0, 1)))[:, None]
        diff = 20 * np.log10(vr / (float(np.sqrt(np.mean(bgm[mask] ** 2))) + 1e-9))
        report += [f"BGM: {b.get('title', '')} {b.get('id', '')}", f"路径: {path}", f"SHA256: {sha}",
                   f"入点: {float(b.get('offset', 0)):.3f}s", f"口播段人声/BGM RMS 差: {diff:.1f} dB（目标 16–18）",
                   "授权: " + str(b.get("license_note") or "商用许可需单独核验")]
    else:
        report.append("BGM: 未配置（meta.bgm.path 为空）")

    fx = np.zeros_like(voice)
    rng = np.random.default_rng(2026)
    ev_path = root / "sfx.json"
    events = json.loads(ev_path.read_text(encoding="utf-8")) if ev_path.exists() else []
    for e in events:
        kind = e["type"]
        fn, d = SFX[kind]
        d = float(e.get("dur", d))
        line_obj = T["lines"][int(e["line"])]
        if "mark" in e and int(e["mark"]) < len(line_obj.get("marks_sec", [])):
            at = line_obj["marks_sec"][int(e["mark"])] + float(e.get("at", 0.0))
        else:
            at = line_obj["start_sec"] + float(e.get("at", 0.0))
        if kind in ("whoosh", "air_swipe"):
            at -= d * 0.40
        s = max(0, int(at * SR))
        k = min(n, s + int(d * SR)) - s
        if k <= 0:
            continue
        sig = fn(k, rng) * float(e.get("gain", 1.0))
        pan = float(e.get("pan", 0.0))
        fx[s:s + k, 0] += sig * (1 - pan)
        fx[s:s + k, 1] += sig * (1 + pan)
    report.append(f"音效事件: {len(events)} 个")

    mixed = np.clip(voice + bgm + fx, -0.96, 0.96)
    with wave.open(str(root / "mix_raw.wav"), "wb") as wf:
        wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR)
        wf.writeframes((mixed * 32767).astype(np.int16).tobytes())
    r = sp.run([EXE, "-v", "info", "-y", "-i", str(root / "mix_raw.wav"), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=summary",
                "-c:a", "aac", "-b:a", "256k", str(root / "sound.m4a")], capture_output=True, text=True, encoding="utf-8", errors="replace", check=True)
    report += [l.strip() for l in r.stderr.splitlines() if "Output Integrated" in l or "Output True Peak" in l]
    (root / "mix_report.txt").write_text("\n".join(report), encoding="utf-8")
    print("\n".join(report))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["speak", "track", "mix"])
    ap.add_argument("root")
    ap.add_argument("--force", default="", help="speak：重配的句号，逗号分隔")
    ap.add_argument("--fps", type=int, default=24)
    a = ap.parse_args()
    root = Path(a.root)
    if a.cmd == "speak":
        cmd_speak(root, {int(x) for x in a.force.split(",") if x.strip()})
    elif a.cmd == "track":
        cmd_track(root, a.fps)
    else:
        cmd_mix(root)


if __name__ == "__main__":
    main()
