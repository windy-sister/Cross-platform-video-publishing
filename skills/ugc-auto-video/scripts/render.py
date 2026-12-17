"""Render a local UGC cut from a JSON timeline using FFmpeg."""

import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


ENCODE_VIDEO = ["-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p"]
AUDIO_FORMAT = "aformat=sample_rates=48000:channel_layouts=stereo"
LIMIT_AUDIO = "alimiter=limit=0.95:level=0:latency=1"


def tool_paths(directory):
    suffix = ".exe" if os.name == "nt" else ""
    names = ("ffmpeg" + suffix, "ffprobe" + suffix)
    if directory is None:
        paths = [shutil.which(name) for name in names]
        if all(paths):
            return tuple(paths)
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            directory = Path(local_app_data) / "Programs" / "ugc-auto-video-ffmpeg" / "bin"
    if directory is not None:
        paths = [directory.resolve() / name for name in names]
        if all(path.is_file() for path in paths):
            return tuple(paths)
    raise ValueError("FFmpeg and ffprobe are required. Add them to PATH or use --ffmpeg-dir.")


def probe(ffprobe, media):
    result = subprocess.run(
        [ffprobe, "-v", "error", "-show_streams", "-show_format", "-of", "json", media],
        capture_output=True, check=True,
    )
    return json.loads(result.stdout)


def file_path(base, value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label} must be a local file path")
    path = (base / value).resolve(strict=True)
    if not path.is_file():
        raise ValueError(f"{label} is not a file: {path}")
    return path


def number(value, label, lower, upper=math.inf):
    if type(value) not in (float, int) or not math.isfinite(value) or not lower <= value <= upper:
        raise ValueError(f"{label} must be a finite number from {lower} to {upper}")
    return value


def read_timeline(path, ffprobe):
    plan = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(plan, dict):
        raise ValueError("The timeline must be a JSON object")
    width, height, fps = (plan.get("width", 1080), plan.get("height", 1920), plan.get("fps", 30))
    if not all(type(value) is int and value > 0 and value % 2 == 0 for value in (width, height)):
        raise ValueError("width and height must be positive even integers")
    if type(fps) is not int or not 1 <= fps <= 120:
        raise ValueError("fps must be an integer from 1 to 120")
    if not isinstance(plan.get("clips"), list) or not plan["clips"]:
        raise ValueError("The timeline needs at least one clip")

    audio = {}
    for key, default_gain in (("voiceover", 1.0), ("music", 0.15)):
        if key in plan:
            entry = plan[key]
            if not isinstance(entry, dict):
                raise ValueError(f"{key} must be an object with a file path")
            source = file_path(path.parent, entry.get("file"), key)
            if not any(stream["codec_type"] == "audio" for stream in probe(ffprobe, source)["streams"]):
                raise ValueError(f"{key} does not contain an audio stream: {source}")
            audio[key] = (source, number(entry.get("gain", default_gain), f"{key}.gain", 0, 4))

    subtitles = None
    if "subtitles" in plan:
        subtitles = file_path(path.parent, plan["subtitles"], "subtitles")
        if subtitles.suffix.lower() not in (".srt", ".ass"):
            raise ValueError("subtitles must be a UTF-8 SRT or ASS file")

    metadata = {}
    clips = []
    elapsed = 0.0
    frames_so_far = 0
    for index, entry in enumerate(plan["clips"], start=1):
        label = f"Clip {index}"
        if not isinstance(entry, dict):
            raise ValueError(f"{label} must be an object")
        source = file_path(path.parent, entry.get("file"), label)
        start = number(entry.get("start"), f"{label} start", 0)
        end = number(entry.get("end"), f"{label} end", 0)
        if end <= start:
            raise ValueError(f"{label} end must be after its start")
        span = end - start
        elapsed += span
        cut_frame = math.floor(elapsed * fps + 0.5)
        frames = cut_frame - frames_so_far
        frames_so_far = cut_frame
        if frames < 1:
            raise ValueError(f"{label} is shorter than one frame at the output frame rate")

        if source not in metadata:
            metadata[source] = probe(ffprobe, source)
        media = metadata[source]
        video = next(
            (stream for stream in media["streams"] if stream["codec_type"] == "video"
             and not stream.get("disposition", {}).get("attached_pic")),
            None,
        )
        if video is None:
            raise ValueError(f"{label} has no video stream: {source}")
        duration = video.get("duration", "N/A")
        if duration == "N/A":
            duration = media.get("format", {}).get("duration", "N/A")
        if duration != "N/A" and (start >= float(duration) or end > float(duration) + 0.002):
            raise ValueError(f"{label} range {start}–{end} exceeds source duration {duration}: {source}")

        fit = entry.get("fit", "contain")
        if fit not in ("contain", "cover"):
            raise ValueError(f"{label} fit must be contain or cover")
        anchor = entry.get("anchor", [0.5, 0.5])
        if not isinstance(anchor, list) or len(anchor) != 2:
            raise ValueError(f"{label} anchor must be [x, y]")
        anchor = [number(component, f"{label} anchor", 0, 1) for component in anchor]
        default_gain = 0.0 if "voiceover" in audio else 1.0
        gain = number(entry.get("gain", default_gain), f"{label} gain", 0, 4)
        audio_stream = next((s["index"] for s in media["streams"] if s["codec_type"] == "audio"), None)
        clips.append({
            "file": source, "start": start, "span": span, "frames": frames, "fit": fit,
            "anchor": anchor, "video": video, "audio_stream": audio_stream if gain else None,
            "gain": gain,
        })

    return width, height, fps, clips, audio, subtitles


def video_filters(clip, width, height, fps):
    filters = [
        f"trim=duration={clip['span']:.9f}", "setpts=PTS-STARTPTS",
        f"fps={fps}:start_time=0",
        f"tpad=stop_mode=clone:stop_duration={2 / fps:.9f}",
        f"trim=end_frame={clip['frames']}",
    ]
    video = clip["video"]
    if video.get("color_transfer") in ("smpte2084", "arib-std-b67"):
        filters.extend((
            "zscale=t=linear:npl=100", "format=gbrpf32le", "zscale=p=bt709",
            "tonemap=tonemap=mobius:desat=2", "zscale=t=bt709:m=bt709:r=limited",
            "setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
        ))
    if video.get("sample_aspect_ratio") not in (None, "1:1", "N/A", "0:1"):
        filters.extend(("scale=ceil(iw*sar/2)*2:ih", "setsar=1"))
    if clip["fit"] == "cover":
        x, y = clip["anchor"]
        filters.extend((
            f"scale={width}:{height}:force_original_aspect_ratio=increase:force_divisible_by=2",
            f"crop={width}:{height}:(iw-ow)*{x}:(ih-oh)*{y}",
        ))
    else:
        filters.extend((
            f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2",
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2",
        ))
    return ",".join(filters + ["setsar=1", "format=yuv420p"])


def render_clip(ffmpeg, clip, width, height, fps, output):
    duration = clip["frames"] / fps
    args = [
        ffmpeg, "-hide_banner", "-v", "error", "-xerror", "-nostdin", "-filter_threads", "2",
        "-ss", f"{clip['start']:.9f}", "-i", clip["file"],
    ]
    audio_stream = clip["audio_stream"]
    if audio_stream is None:
        args.extend(("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-map", "1:a:0"))
    else:
        args.extend(("-map", f"0:{audio_stream}"))
    args.extend((
        "-map", f"0:{clip['video']['index']}", "-vf", video_filters(clip, width, height, fps),
        "-af", f"aresample=48000:async=1:first_pts=0,{AUDIO_FORMAT},"
        f"volume={clip['gain']},apad,atrim=duration={duration:.9f}",
        "-t", f"{duration:.9f}", "-map_metadata", "-1", "-map_chapters", "-1", *ENCODE_VIDEO,
        "-video_track_timescale", str(fps * 1000), "-c:a", "pcm_f32le", output,
    ))
    subprocess.run(args, check=True)


def assemble(ffmpeg, folder, audio, subtitles, duration):
    args = [
        ffmpeg, "-hide_banner", "-v", "error", "-xerror", "-nostdin", "-filter_complex_threads", "2",
        "-f", "concat", "-safe", "1", "-i", "segments.ffconcat",
    ]
    filters = []
    tracks = ["[0:a:0]"]
    for index, (kind, (source, gain)) in enumerate(audio.items(), start=1):
        music = kind == "music"
        if music:
            args.extend(("-stream_loop", "-1"))
        args.extend(("-i", source))
        fade = ""
        if music:
            fade_seconds = min(0.6, duration / 4)
            fade = f",afade=t=out:st={duration - fade_seconds:.9f}:d={fade_seconds:.9f}"
        filters.append(
            f"[{index}:a:0]aresample=48000,{AUDIO_FORMAT},asetpts=PTS-STARTPTS,"
            f"atrim=duration={duration:.9f},volume={gain}{fade}[{kind}]"
        )
        tracks.append(f"[{kind}]")
    if audio:
        filters.append(
            f"{''.join(tracks)}amix=inputs={len(tracks)}:duration=first:normalize=0,"
            f"{LIMIT_AUDIO}[mixed]"
        )

    args.extend(("-map", "0:v:0"))
    if subtitles is None:
        args.extend(("-c:v", "copy"))
    else:
        name = "subtitles" + subtitles.suffix.lower()
        shutil.copyfile(subtitles, folder / name)
        style = ""
        if subtitles.suffix.lower() == ".srt":
            font = "Microsoft YaHei" if os.name == "nt" else "sans-serif"
            style = f":force_style='FontName={font},FontSize=16,Bold=-1,Outline=1.2,Shadow=0,MarginV=64'"
        args.extend(("-vf", f"subtitles=filename={name}:charenc=UTF-8{style}", *ENCODE_VIDEO))
    if filters:
        args.extend(("-filter_complex", ";".join(filters), "-map", "[mixed]"))
    else:
        args.extend(("-map", "0:a:0", "-af", LIMIT_AUDIO))
    args.extend((
        "-t", f"{duration:.9f}", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "result.mp4",
    ))
    subprocess.run(args, cwd=folder, check=True)


def render(timeline, output, directory):
    output = output.absolute()
    if output.suffix.lower() != ".mp4":
        raise ValueError("The output must have an .mp4 extension")
    if os.path.lexists(output):
        raise FileExistsError(f"Output already exists: {output}")
    ffmpeg, ffprobe = tool_paths(directory)
    width, height, fps, clips, audio, subtitles = read_timeline(timeline.resolve(), ffprobe)
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".ugc-", dir=output.parent) as work:
        folder = Path(work)
        manifest = ["ffconcat version 1.0"]
        total_frames = 0
        for index, clip in enumerate(clips, start=1):
            name = f"segment-{index:04d}.mov"
            print(f"Rendering clip {index}/{len(clips)} ({clip['frames']} frames)", flush=True)
            render_clip(ffmpeg, clip, width, height, fps, folder / name)
            manifest.extend((f"file {name}", f"duration {clip['frames'] / fps:.9f}"))
            total_frames += clip["frames"]
        (folder / "segments.ffconcat").write_text("\n".join(manifest) + "\n", encoding="ascii")
        assemble(ffmpeg, folder, audio, subtitles, total_frames / fps)
        result = folder / "result.mp4"
        streams = probe(ffprobe, result)["streams"]
        video = next(stream for stream in streams if stream["codec_type"] == "video")
        if (int(video["nb_frames"]), video["width"], video["height"]) != (total_frames, width, height):
            raise ValueError(f"Unexpected output geometry or frame count: expected {width}×{height}, {total_frames} frames")
        if os.name == "nt":
            result.rename(output)
        else:
            os.link(result, output)
    print(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("timeline", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--ffmpeg-dir", type=Path, help="Directory containing FFmpeg and ffprobe")
    args = parser.parse_args()
    try:
        render(args.timeline, args.output, args.ffmpeg_dir)
    except subprocess.CalledProcessError as error:
        if error.stderr:
            print(error.stderr.decode("utf-8", errors="replace").strip(), file=sys.stderr)
        parser.exit(1, f"Media command failed ({error.returncode}): {error.cmd[0]}\n")
    except (ValueError, OSError, KeyError, StopIteration) as error:
        parser.exit(1, f"Render failed: {error}\n")


if __name__ == "__main__":
    main()
