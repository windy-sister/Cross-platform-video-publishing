"""Local Windows publishing pool dashboard with Media Workbench & Douyin Chrome automation."""

from argparse import ArgumentParser
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from hashlib import sha256
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
from threading import Lock, RLock, Thread, Timer
from time import monotonic, time
from urllib.parse import parse_qs, unquote, urlencode, urlsplit
from urllib.request import ProxyHandler, Request, build_opener
import webbrowser

from covers import import_cover, require_covers, scan_covers
from collection_queue import Collection, read_plan, set_plan
from panel_features import (
    detect_overdue_schedules,
    read_analytics_summary,
    read_account_videos,
    save_entry_copy,
    serve_analytics_asset,
    settle_overdue_entries,
)


HERE = Path(__file__).resolve().parent
BEIJING = timezone(timedelta(hours=8))
STATES = ("待发布", "发布中", "已经发布")
VIDEO_TYPES = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".webp"}
STATIC = {
    "/": "index.html",
    "/panel.css": "panel.css",
    "/panel.js": "panel.js",
    "/favicon.svg": "favicon.svg",
    "/favicon.ico": "favicon.ico",
    "/icon.png": "icon.png",
}
DATE = re.compile(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}")
SCHEDULE_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$")
MAX_TITLE_LEN = 29
UPLOAD_TITLE_MIN = 8
UPLOAD_TITLE_MAX = 16
UPLOAD_BODY_MAX = 55
BRAND_TAGS = ("3q", "3q智能")
POLICY = (
    "default-src 'self'; script-src 'self'; style-src 'self'; "
    "img-src 'self' data:; media-src 'self'; connect-src 'self'; "
    "object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
)

RUN_LOCK = Lock()
MODEL_LOCK = Lock()
LEDGER_LOCK = RLock()
CURRENT_RUN = None
CURRENT_PROC = None
WECHAT_LOGIN_PROC = None
WECHAT_PUBLISH_URL = "https://channels.weixin.qq.com/platform/post/create"

def read_account_config(config):
    labels = json.loads(config.read_text(encoding="utf-8-sig"))
    if not isinstance(labels, dict) or not labels:
        raise ValueError("请配置抖音账号")
    for key, label in labels.items():
        if (not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", key) or not isinstance(label, str)
                or not re.fullmatch(r"抖音 [^|\r\n]+", label) or label != label.strip()):
            raise ValueError("无效的抖音账号目录或名称")
    if len(set(map(str.casefold, labels))) != len(labels) or len(set(labels.values())) != len(labels):
        raise ValueError("抖音账号目录或名称不能重复")
    return {key: {"key": key, "label": label} for key, label in labels.items()}


ACCOUNT_FILE = HERE / "douyin-accounts.local.json"
DOUYIN_ACCOUNTS = read_account_config(ACCOUNT_FILE if ACCOUNT_FILE.exists() else HERE / "douyin-accounts.example.json")
ACCOUNTS = (*(info["label"] for info in DOUYIN_ACCOUNTS.values()), "微信视频号")

HEADER_PREFIX_MAP = (
    ("平台发布标题", "title"),
    ("发布标题", "title"),
    ("作品标题", "title"),
    ("微信视频号短标题", "short_title"),
    ("视频号短标题", "short_title"),
    ("短标题", "short_title"),
    ("发布简介", "body"),
    ("简介正文", "body"),
    ("视频简介", "body"),
    ("发布正文", "body"),
    ("文案正文", "body"),
    ("发布文案", "body"),
    ("简介", "body"),
    ("正文", "body"),
    ("抖音话题", "tags"),
    ("推荐话题", "tags"),
    ("话题标签", "tags"),
    ("5个话题", "tags"),
    ("5 个话题", "tags"),
    ("话题", "tags"),
    ("标签", "tags"),
    ("指定发布范围", "scope"),
    ("发布范围", "scope"),
    ("发布账号", "scope"),
    ("制作与合规核验记录", "ignore"),
    ("物料与合规核验备注", "ignore"),
    ("合规核验", "ignore"),
    ("物料备注", "ignore"),
    ("制作说明", "ignore"),
    ("发布提醒", "ignore"),
    ("封面标题", "ignore"),
    ("评论区问题", "comment"),
    ("视频号首评", "comment"),
    ("首评", "comment"),
    ("核验记录", "ignore"),
    ("内部备注", "ignore"),
    ("配乐说明", "ignore"),
    ("技术参数", "ignore"),
    ("备注", "ignore"),
    ("标题", "title"),
)

LEAKAGE_PATTERNS = (
    (re.compile(r"[A-Za-z]:\\"), "正文疑似包含本地文件路径"),
    (re.compile(r"指定发布范围|物料与合规核验|制作与合规核验|仅发布[：:]"), "正文疑似包含内部备注或范围说明"),
    (re.compile(r"\bLUFS\b|\bdBTP\b|RC-[0-9a-f]{12,}", re.IGNORECASE), "正文疑似包含内部混音/素材库编号"),
)


def read_text(path):
    return path.read_text(encoding="utf-8-sig")


def markdown_cells(line):
    if not line.strip().startswith("|"):
        return []
    cells = re.split(r"(?<!\\)\|", line.strip().strip("|"))
    return [cell.strip().replace(r"\|", "|") for cell in cells]


def clean_markdown_inline(text):
    text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    text = re.sub(r"__(.+?)__", r"\1", text)
    text = re.sub(r"`([^`\n]+)`", r"\1", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _classify_header_line(line):
    """Identify plain-text, Markdown (## ...), or bracketed (【...】) section headers."""
    stripped = line.strip()
    if not stripped:
        return None, ""
    if re.fullmatch(r"[-*_]{3,}", stripped):
        return "divider", ""

    md_match = re.match(r"^(#{1,6})\s+(.+)$", stripped)
    is_md = bool(md_match)
    md_level = len(md_match.group(1)) if md_match else 0
    candidate = md_match.group(2).strip() if md_match else stripped

    bracket_match = re.match(r"^[【\[]([^】\]]+)[】\]]\s*(.*)$", candidate)
    inline_after_bracket = ""
    if bracket_match:
        candidate = bracket_match.group(1).strip()
        inline_after_bracket = bracket_match.group(2).lstrip("：:").strip()

    # Separate optional inline value (e.g. "发布标题：xxx" or "话题: #a #b")
    head_part = candidate
    inline_val = inline_after_bracket
    colon_match = re.match(r"^([^：:]+?)[：:]\s*(.*)$", candidate)
    if colon_match and not inline_val:
        head_part = colon_match.group(1).strip()
        inline_val = colon_match.group(2).strip()

    # Strip trailing parenthetical annotations like （27字，含标点） or (抖音 / 视频号通用)
    normalized = re.sub(r"\s*[（(][^）)]*[）)]\s*$", "", head_part).strip()
    normalized_compact = re.sub(r"\s+", "", normalized)

    for key, sec in HEADER_PREFIX_MAP:
        key_compact = key.replace(" ", "")
        if normalized == key or normalized_compact == key_compact:
            return sec, inline_val
        if (is_md or bracket_match) and (normalized.startswith(key) or normalized_compact.startswith(key_compact)):
            return sec, inline_val
        if not is_md and not bracket_match and colon_match and normalized_compact == key_compact:
            return sec, inline_val

    # Treat single top-level Markdown heading (# Title) as document title, not body text
    if is_md and md_level == 1:
        return "doc_title", candidate
    # Any unrecognized Markdown subheading containing metadata keywords should be ignored
    if (is_md or bracket_match) and re.search(r"核验|合规|物料|制作|备注|提醒|范围|说明", normalized):
        return "ignore", ""
    return None, ""


def parse_copy(raw_copy, fallback_title=""):
    """Unified parser for plain-text, Markdown, and bracketed 发布文案 files."""
    lines = [line.rstrip() for line in raw_copy.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    sections = {}
    current = None
    doc_title = ""

    for line in lines:
        sec, inline_val = _classify_header_line(line)
        if sec == "divider":
            current = None
            continue
        if sec == "doc_title":
            if not doc_title:
                doc_title = inline_val
            current = None
            continue
        if sec is not None:
            current = sec
            sections.setdefault(current, [])
            if inline_val:
                sections[current].append(inline_val)
            continue

        if current == "ignore":
            continue
        if current is not None:
            sections[current].append(line)
        elif line.strip():
            sections.setdefault("body", []).append(line)

    # 简版原稿以“标题：…”开头，空行后直接写简介，末行只有话题。
    plain = sections.get("title", [])
    if (set(sections) == {"title"} and len(plain) >= 4 and plain[0].strip()
            and not plain[1].strip() and re.match(r"^标题[：:]", raw_copy.lstrip())):
        paragraphs = "\n".join(plain[2:]).strip().splitlines()
        if len(paragraphs) > 1 and re.fullmatch(r"(?:#[^\s#]+\s*)+", paragraphs[-1]):
            sections["body"] = paragraphs[:-1]
            sections["tags"] = paragraphs[-1:]
            sections["title"] = plain[:1]

    title_lines = [clean_markdown_inline(x) for x in sections.get("title", []) if x.strip()]
    title = title_lines[0] if title_lines else (clean_markdown_inline(doc_title) or fallback_title)

    short_lines = [clean_markdown_inline(x) for x in sections.get("short_title", []) if x.strip()]
    short_title = short_lines[0] if short_lines else ""

    body = clean_markdown_inline("\n".join(sections.get("body", [])))
    scope = clean_markdown_inline("\n".join(sections.get("scope", [])))

    tag_text = " ".join(sections.get("tags", []))
    tags = re.findall(r"#([^\s#]+)", tag_text)
    if not tags and body:
        tags = re.findall(r"#([^\s#]+)", body)
    tags = list(dict.fromkeys(tags))[:5]
    tags_text = " ".join(f"#{t}" for t in tags)

    warnings = []
    if not title:
        warnings.append("未识别到发布标题")
    elif len(title) > MAX_TITLE_LEN:
        warnings.append(f"发布标题必须小于 30 字（含字符标点，当前 {len(title)} 字）")
    if not body:
        warnings.append("未识别到简介正文")
    if len(tags) < 5:
        warnings.append(f"话题不足 5 个（当前 {len(tags)} 个）")
    if tags and not any(t.lower() in BRAND_TAGS for t in tags):
        warnings.append("话题中缺少必带标签 #3Q 或 #3Q智能")
    for pattern, msg in LEAKAGE_PATTERNS:
        if pattern.search(body):
            warnings.append(msg)

    return {
        "title": title,
        "shortTitle": short_title,
        "comment": clean_markdown_inline("\n".join(sections.get("comment", []))),
        "body": body,
        "tags": tags,
        "tagsText": tags_text,
        "scope": scope,
        "warnings": warnings,
    }


def format_copy_for_workbench(raw_copy, fallback_title, schedule=""):
    """Convert pool 发布文案 into Media Workbench read-copy.mjs format cleanly."""
    parsed = parse_copy(raw_copy, fallback_title)
    out = [f"标题：{parsed['title'] or fallback_title}"]
    if schedule:
        out.append(f"定时：{schedule}")
    out.append("发布正文：")
    if parsed["body"]:
        out.append(parsed["body"])
    if parsed["tagsText"] and parsed["tagsText"] not in parsed["body"]:
        out.append(parsed["tagsText"])
    return "\n".join(out).strip() + "\n"


def read_ledger(root):
    text = read_text(root / "发布管理.md")
    aliases = wechat_aliases(workbench_dir(root))
    table = text.split("## 发布台账", 1)[-1]
    header = []
    rows = {}
    for line in table.splitlines():
        cells = markdown_cells(line)
        if len(cells) < 2:
            continue
        if cells[:2] == ["作品", "素材目录"]:
            header = cells
        elif header and len(cells) == len(header) and not cells[0].startswith("---"):
            row = dict(zip(header, cells))
            if aliases and "微信视频号" in row:
                row["微信视频号"] = current_wechat_status(row["微信视频号"], aliases)
            name = row["素材目录"].strip(" \x60").replace("\\", "/").rstrip("/").split("/")[-1]
            if name:
                rows[name] = row
    timing = text.split("## 发布时间", 1)[-1].split("\n## ", 1)[0]
    priority = next((line for line in timing.splitlines() if "优先用" in line), "")
    slots = list(dict.fromkeys(re.findall(r"\b\d{2}:\d{2}\b", priority)))
    return rows, slots


def _escape_cell(value):
    return re.sub(r"\s+", " ", str(value or "").strip()).replace("|", r"\|")


def _format_table_row(cells):
    return "| " + " | ".join(_escape_cell(c) for c in cells) + " |"


def update_ledger_row(root, folder_name, updates=None, new_state=None, title=None):
    """Atomically update or insert a row in 发布管理.md."""
    updates = updates or {}
    ledger_path = root / "发布管理.md"
    with LEDGER_LOCK:
        raw = read_text(ledger_path)
        newline = "\r\n" if "\r\n" in raw else "\n"
        lines = raw.splitlines()

        in_ledger = False
        header = []
        header_idx = -1
        last_table_idx = -1
        found_idx = -1

        for idx, line in enumerate(lines):
            if line.strip().startswith("## 发布台账"):
                in_ledger = True
                continue
            if not in_ledger:
                continue
            if line.strip().startswith("## "):
                break
            cells = markdown_cells(line)
            if len(cells) < 2:
                continue
            if cells[:2] == ["作品", "素材目录"]:
                header = cells
                header_idx = idx
                last_table_idx = idx
            elif header and len(cells) == len(header):
                last_table_idx = idx
                if cells[0].startswith("---"):
                    continue
                row_map = dict(zip(header, cells))
                row_name = row_map["素材目录"].strip(" \x60").replace("\\", "/").rstrip("/").split("/")[-1]
                if row_name == folder_name:
                    found_idx = idx
                    break

        if not header or header_idx < 0:
            raise ValueError("发布管理.md 中未找到有效的「发布台账」表格")

        if found_idx >= 0:
            cur_cells = markdown_cells(lines[found_idx])
            row_map = dict(zip(header, cur_cells))
            if new_state:
                row_map["素材目录"] = f"{new_state}/{folder_name}"
            for k, v in updates.items():
                if k in row_map and v is not None:
                    row_map[k] = str(v)
            lines[found_idx] = _format_table_row([row_map.get(col, "") for col in header])
        else:
            row_map = {col: "" for col in header}
            row_map["作品"] = title or folder_name.replace("_", " ")
            row_map["素材目录"] = f"{new_state or '待发布'}/{folder_name}"
            for acct in ACCOUNTS:
                row_map[acct] = "未提交"
            for k, v in updates.items():
                if k in row_map and v is not None:
                    row_map[k] = str(v)
            insert_at = (last_table_idx + 1) if last_table_idx >= 0 else len(lines)
            lines.insert(insert_at, _format_table_row([row_map.get(col, "") for col in header]))

        out_text = newline.join(lines) + (newline if raw.endswith(("\n", "\r")) else "")
        tmp_path = ledger_path.with_suffix(".md.tmp")
        tmp_path.write_text(out_text, encoding="utf-8")
        os.replace(tmp_path, ledger_path)


def move_entry_state(root, entry_id, target_state, *, updates=None):
    """Move an entry directory to target_state and update 发布管理.md atomically."""
    with LEDGER_LOCK:
        return _move_entry_state(root, entry_id, target_state, updates)


def _move_entry_state(root, entry_id, target_state, updates):
    if target_state not in STATES:
        raise ValueError(f"不支持的目标状态：{target_state}")
    old_state, name, src = resolve_entry_folder(root, entry_id)
    if old_state == target_state:
        update_ledger_row(root, name, updates=updates, new_state=target_state)
        return f"{target_state}/{name}"
    dst_parent = root / target_state
    dst_parent.mkdir(parents=True, exist_ok=True)
    dst = (dst_parent / name).resolve()
    if not dst.is_relative_to(dst_parent.resolve()):
        raise ValueError("目标路径非法")
    if dst.exists():
        raise ValueError(f"目标目录「{target_state}/{name}」已存在")
    # 自动归档只做同盘重命名，文件被占用时等下次重试，避免复制半个目录。
    if updates:
        src.rename(dst)
    else:
        shutil.move(str(src), str(dst))
    try:
        update_ledger_row(root, name, updates=updates, new_state=target_state)
    except Exception:
        if not src.exists():
            dst.rename(src)
        raise
    return f"{target_state}/{name}"


def all_targets_published(row):
    """Return True if at least one target account is published and none remain unfinished."""
    has_published = False
    for acct in ACCOUNTS:
        status = str(row.get(acct) or "").strip()
        if "不发布" in status:
            continue
        if re.search(r"已发布|已发表", status) and not re.search(r"待核验|失败|异常|拒绝|取消|审核中|未提交|已排期", status):
            has_published = True
        else:
            return False
    return has_published


def due_account_updates(row, now):
    """仅转换工作台写出的明确排期，保留账号和时间，不推断异常或待核验结果。"""
    updates = {}
    for field in ACCOUNTS:
        status = row.get(field, "")
        prefix = r"(?:.+? )?" if field == "微信视频号" else ""
        match = re.fullmatch(prefix + r"(?P<state>已排期)\s*·?\s*(?P<at>" + DATE.pattern + r")(?:（北京时间）)?", status)
        if not match or re.search(r"待核验|异常|失败|取消|拒绝|不发布|审核中|未提交", status):
            continue
        try:
            at = datetime.fromisoformat(match["at"]).replace(tzinfo=BEIJING)
        except ValueError:
            continue
        if at <= now:
            updates[field] = status[:match.start("state")] + "已发布" + status[match.end("state"):] + "（按排期自动标记）"
    return updates


def auto_settle_schedules(root, now=None):
    """按台账时间更新到期任务，不扫描视频或访问发布平台。"""
    now = now or datetime.now(BEIJING)
    errors = []
    with RUN_LOCK, LEDGER_LOCK:
        rows, _ = read_ledger(root)
        for name, row in rows.items():
            entry_id = "发布中/" + name
            if row["素材目录"].strip(" \x60").replace("\\", "/").rstrip("/") != entry_id:
                continue
            if CURRENT_RUN and CURRENT_RUN.get("status") == "running" and CURRENT_RUN.get("entryId") == entry_id:
                continue
            updates = due_account_updates(row, now)
            if not updates:
                continue
            try:
                _, _, folder = resolve_entry_folder(root, entry_id)
                if folder != root / entry_id:
                    raise ValueError("素材目录指向其他路径")
                if any(submission_guard(root, name, field).exists() for field in ACCOUNTS):
                    continue
                if all_targets_published({**row, **updates}):
                    move_entry_state(root, entry_id, "已经发布", updates=updates)
                else:
                    update_ledger_row(root, name, updates=updates)
            except (OSError, ValueError) as exc:
                errors.append(f"「{name}」到点自动更新失败，将稍后重试：{exc}")
    return errors


def media_url(state, entry, name):
    return "/media?" + urlencode({"state": state, "entry": entry, "file": name})


def file_item(state, entry, path):
    return {
        "name": path.name,
        "size": path.stat().st_size,
        "url": media_url(state, entry, path.name),
    }


def extract_wechat_account(scope_text, ledger_status):
    for text in (scope_text or "", ledger_status or ""):
        quoted = re.search(r"视频号\s*[「『“\"'《]([^」』”\"'》\r\n]+)[」』”\"'》]", text)
        if quoted:
            return quoted.group(1).strip()
        m = re.search(r"视频号[「『\"'《]?([A-Za-z0-9_\-\u4e00-\u9fff]{2,32})[」』\"'》]?", text)
        if m and m.group(1) not in {"助手", "短标题", "未提交", "已发布", "不发布"}:
            return m.group(1)
    if ledger_status:
        m = re.match(r"^\s*(.+?)\s+(?:未提交|已排期|发布中|审核中|已发布|已提交)", ledger_status)
        if m and m.group(1) not in {"新视频号", "不发布", "未登记"}:
            return m.group(1)
    return ""


def upload_time(root, state, directory, videos):
    """入池时间独立于封面、文案和后续目录移动。旧作品优先取本机创建时间。"""
    folder = root / state / directory
    marker = folder / ".uploaded-at"
    if directory and marker.is_file() and not marker.is_symlink():
        try:
            stamp = float(marker.read_text(encoding="ascii"))
            if 0 < stamp < 253402300800:
                return stamp
        except (OSError, ValueError):
            pass
    source = folder if directory or not videos else videos[0]
    stat = source.stat()
    if hasattr(stat, "st_birthtime"):
        return stat.st_birthtime
    if os.name == "nt":
        return stat.st_ctime
    return min((v.stat().st_mtime for v in videos), default=stat.st_mtime)


def collect_entry(root, state, name, directory, files, row, aliases=None):
    files = [path for path in files if path.is_file() and path.resolve().is_relative_to(root)]
    videos = sorted(
        (p for p in files if p.suffix.lower() in VIDEO_TYPES),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    images = sorted((p for p in files if p.suffix.lower() in IMAGE_TYPES), key=lambda p: p.name)
    found, cover_problems, missing_covers = scan_covers(images)
    covers = {key: {**file_item(state, name if directory else "", path), **meta}
              for key, (path, meta) in found.items()}
    copy = next((p for p in files if "发布文案" in p.stem and p.suffix.lower() in {".txt", ".md"}), None)
    scope_file = next((p for p in files if "发布范围" in p.stem and p.suffix.lower() in {".txt", ".md"}), None)
    if not videos and not images and not copy and not row:
        return None
    caption = read_text(copy) if copy is not None else ""
    parsed = parse_copy(caption, name.replace("_", " ")) if caption else {
        "title": name.replace("_", " "),
        "shortTitle": "",
        "body": "",
        "tags": [],
        "tagsText": "",
        "scope": "",
        "warnings": ["缺少发布文案文件"],
    }
    parsed["scope"] = current_wechat_scope(parsed["scope"], aliases)
    scope = current_wechat_scope(read_text(scope_file).strip(), aliases) if scope_file is not None else parsed["scope"]
    title = row.get("作品") or parsed["title"] or name.replace("_", " ")
    accounts = [
        {"name": account, "status": row.get(account) or "未登记"}
        for account in ACCOUNTS
    ]
    wechat_status = row.get("微信视频号", "")
    suggested_wechat = extract_wechat_account(scope, wechat_status)
    missing = []
    if not videos:
        missing.append("视频成片")
    missing.extend(missing_covers)
    if not copy:
        missing.append("发布文案")
    return {
        "id": f"{state}/{name}",
        "name": name,
        "title": title,
        "directory": directory,
        "state": state,
        "cover": covers.get("34"),
        "cover34": covers.get("34"),
        "cover43": covers.get("43"),
        "coverProblems": cover_problems,
        "videos": [file_item(state, name if directory else "", path) for path in videos],
        "copy": caption,
        "parsedCopy": parsed,
        "scope": scope,
        "suggestedWechat": suggested_wechat,
        "ready": not missing,
        "missing": missing,
        "accounts": accounts,
        "note": row.get("备注", ""),
        "uploadedAt": upload_time(root, state, directory, videos),
        "modified": max((p.stat().st_mtime for p in files), default=0),
    }


def compute_schedule_intel(entries, slots, now, wechat_accounts=()):
    """与工作台的自动排期一致，按北京时间对每个账号独立计数。"""
    slots = slots or DEFAULT_SLOTS
    today_str = now.strftime("%Y-%m-%d")
    is_weekend = now.weekday() >= 5

    ready_pending = sum(
        1 for e in entries
        if e["state"] != "已经发布" and e["ready"]
        and any("未提交" in a["status"] and "不发布" not in a["status"] for a in e["accounts"])
    )
    douyin_times = {acct["label"]: [] for acct in DOUYIN_ACCOUNTS.values()}
    times = {**douyin_times, **{"视频号 · " + name: [] for name in wechat_accounts}}
    unknown = []
    for entry in entries:
        for acct in entry["accounts"]:
            st = acct["status"]
            m = DATE.search(st)
            if not m or "不发布" in st or not re.search("已排期|已发布|已发表|发布中|审核中|已提交|待核验|上传中", st):
                continue
            try:
                booked = datetime.fromisoformat(m.group()).replace(tzinfo=BEIJING)
            except ValueError:
                continue
            label = acct["name"]
            if label == "微信视频号":
                who = re.match(r"^(.+?)\s+(?:已排期|已发布|已发表|发布中|审核中|已提交|待核验|上传中)", st)
                name = who.group(1) if who else entry.get("suggestedWechat")
                if not name:
                    unknown.append(booked)
                    continue
                label = "视频号 · " + name
            if label in times:
                times[label].append(booked)
    for label in times:
        if label not in douyin_times:
            times[label].extend(unknown)
    usage = {label: sum(t.date().isoformat() == today_str for t in values) for label, values in times.items()}
    wd_names = ("周一", "周二", "周三", "周四", "周五", "周六", "周日")
    suggested = []
    for day_offset in range(0, 10):
        day = (now + timedelta(days=day_offset)).date()
        day_str = day.strftime("%Y-%m-%d")
        for hm in slots:
            dt = datetime.fromisoformat(f"{day_str} {hm}").replace(tzinfo=BEIJING)
            diff_min = (dt - now).total_seconds() / 60.0
            if diff_min < 10:
                continue
            conflicts = []
            for label, booked_times in times.items():
                if (sum(t.date() == day for t in booked_times) >= 3 or dt in booked_times or
                        (label in douyin_times and any(abs((dt - t).total_seconds()) <= 6 * 3600 for t in booked_times))):
                    conflicts.append(label)
            if day_offset == 0:
                prefix = "今天"
            elif day_offset == 1:
                prefix = "明天"
            else:
                prefix = f"{wd_names[day.weekday()]}({day.strftime('%m-%d')})"
            suggested.append({
                "value": f"{day_str} {hm}",
                "label": f"{prefix} {hm}",
                "douyinEligible": diff_min >= 125,
                "wechatEligible": diff_min >= 10,
                "conflicts": conflicts,
            })
            if len(suggested) >= 6:
                break
        if len(suggested) >= 6:
            break

    return {
        "isWeekend": is_weekend,
        "readyPending": ready_pending,
        "perAccountLimit": 3,
        "usedByAccount": usage,
        "dailyQuota": 3 * len(usage),
        "todayUsed": sum(usage.values()),
        "remainingQuota": sum(max(0, 3 - n) for n in usage.values()),
        "suggestedSlots": suggested,
    }


DEFAULT_SLOTS = ("08:00", "14:30", "21:00")


def get_snapshot(root):
    with LEDGER_LOCK:
        return _get_snapshot(root)


def _get_snapshot(root):
    issues = []
    aliases = wechat_aliases(workbench_dir(root))
    try:
        rows, _ = read_ledger(root)
    except (OSError, UnicodeError):
        rows = {}
        issues.append("发布管理.md 暂时无法读取，账号状态可能缺失。")
    entries = []
    discovered = set()
    for state in STATES:
        folder = root / state
        if not folder.is_dir() or not folder.resolve().is_relative_to(root):
            issues.append(f"未找到可读取的「{state}」目录。")
            continue
        children = list(folder.iterdir())
        for directory in children:
            if directory.name.startswith(".") or not directory.is_dir() or not directory.resolve().is_relative_to(root):
                continue
            entry = collect_entry(root, state, directory.name, directory.name, directory.iterdir(), rows.get(directory.name, {}), aliases)
            if entry:
                discovered.add(directory.name)
                entries.append(entry)
        direct = [path for path in children if path.is_file()]
        for video in (path for path in direct if path.suffix.lower() in VIDEO_TYPES):
            associated = [path for path in direct if path == video or path.stem.startswith(video.stem + "_")]
            entry = collect_entry(root, state, video.stem, "", associated, rows.get(video.stem, {}), aliases)
            if entry:
                discovered.add(video.stem)
                entries.append(entry)
    for name, row in rows.items():
        if name not in discovered:
            issues.append(f"台账里的「{row['作品']}」缺少对应素材目录。")
    entries.sort(key=lambda entry: (STATES.index(entry["state"]),
                                    -entry["modified"] if entry["state"] == "已经发布" else entry["uploadedAt"]))
    now = datetime.now(BEIJING)
    upcoming = []
    for entry in entries:
        for account in entry["accounts"]:
            status = account["status"]
            match = DATE.search(status)
            if "已排期" in status and "待核验" not in status and match:
                try:
                    at = datetime.fromisoformat(match.group()).replace(tzinfo=BEIJING)
                except ValueError:
                    continue
                if at >= now:
                    upcoming.append({"id": entry["id"], "title": entry["title"], "account": account["name"], "at": at.isoformat()})
    upcoming.sort(key=lambda event: event["at"])
    overdue = detect_overdue_schedules(entries, now, DATE)
    # 历史台账里的工作日推荐时间不再覆盖三档排期。
    slots = list(DEFAULT_SLOTS)
    intel = compute_schedule_intel(entries, slots, now, load_wechat_accounts(workbench_dir(root)))
    return {
        "now": now.isoformat(),
        "states": STATES,
        "requiredCovers": ["34"],
        "publishPageLogin": True,
        "wechatSwitch": True,
        "uploadSupported": True,
        "counts": {state: sum(entry["state"] == state for entry in entries) for state in STATES},
        "ready": sum(entry["state"] == "待发布" and entry["ready"] for entry in entries),
        "entries": entries,
        "slots": slots,
        "quota": intel,
        "upcoming": upcoming,
        "overdue": overdue,
        "issues": issues,
    }


def workbench_dir(root):
    return root / "媒体工作台"


def wechat_records(wb_dir, strict=False, include_removed=False):
    path = wb_dir / "workspace" / "wechat-accounts.json"
    if not path.is_file():
        return []
    try:
        data = json.loads(read_text(path))
        if isinstance(data, dict):
            data = data.get("accounts")
        if not isinstance(data, list):
            raise ValueError("无法识别视频号账号列表")
    except (OSError, ValueError):
        if strict:
            raise ValueError("视频号账号文件无法读取，未覆盖原文件")
        return []
    records = []
    for item in data:
        record = dict(item) if isinstance(item, dict) else {"name":item} if isinstance(item, str) else {}
        name = str(record.get("name") or record.get("nickname") or record.get("account") or "").strip()
        previous = record.get("previousNames", [])
        if not name or not isinstance(previous,list) or not all(isinstance(n,str) and n for n in previous):
            if strict:
                raise ValueError("视频号账号记录有误，未覆盖原文件")
            continue
        if include_removed or not record.get("removed"):
            records.append({**record, "name": name})
    return records


def load_wechat_accounts(wb_dir):
    return list(dict.fromkeys(r["name"] for r in wechat_records(wb_dir)))


def wechat_aliases(wb_dir):
    return {old:r["name"] for r in wechat_records(wb_dir, include_removed=True) for old in r.get("previousNames", [])}


def removed_wechat_names(wb_dir):
    return [r["name"] for r in wechat_records(wb_dir, include_removed=True) if r.get("removed")]


def current_wechat_status(status, aliases):
    m = re.match(r"^(.+?)(\s+(?:未提交|已排期|发布中|审核中|已发布|已发表|已提交|待核验|上传中|不发布).*)$",status)
    return aliases[m[1]] + m[2] if m and m[1] in aliases else status


def current_wechat_scope(text, aliases):
    # 仅解释发布范围内的完整账号名，保留原始文案、历史文件和同名前缀。
    if not aliases:
        return text
    names = "|".join(re.escape(n) for n in sorted(aliases,key=len,reverse=True))
    pattern = r'(视频号\s*)(?:[「『“"《\x27](' + names + r')[」』”"》\x27]|(' + names + r')(?=$|[、，,。；;\s和与）)]))'
    return re.sub(pattern,lambda m:m[1]+"「"+aliases[m[2] or m[3]]+"」",text)


def save_wechat_account(wb_dir, body):
    old, name, role = (body.get(k,"") for k in ("original", "name", "role"))
    remove = body.get("action") == "delete"
    if body.get("action", "save") not in ("save","delete") or (remove and (not old or name or role)):
        raise ValueError("请选择要删除的视频号")
    if not all(isinstance(s,str) for s in (old,name,role)) or role not in ("", "管理员", "运营者"):
        raise ValueError("请选择有效的视频号角色")
    name = name.strip()
    if not remove and (not name or len(name)>64 or name.startswith("-") or re.search(r'[\x00-\x1f<>:"/\\|?*「」『』“”《》\x27,，]',name)
            or name in ("未提交","不发布","已发布","未登记","已排期") or name.endswith(".")):
        raise ValueError("请填写有效的视频号名称，不能包含换行、引号、逗号或路径符号")
    with RUN_LOCK:
        if CURRENT_RUN and CURRENT_RUN["status"]=="running":
            raise RuntimeError("有任务正在运行，请稍后再修改账号")
        path = wb_dir / "workspace" / "wechat-accounts.json"
        if path.is_symlink() or not path.resolve().is_relative_to(wb_dir.resolve()):
            raise ValueError("视频号账号文件路径无效")
        records = wechat_records(wb_dir, strict=True, include_removed=True)
        found = [r for r in records if r["name"] == old and not r.get("removed")]
        if old and len(found)!=1:
            raise ValueError("账号已变更或存在同名视频号，请刷新后核对")
        # 仅在显式重新添加同名账号时解除删除标记，平台刷新不能自动恢复排期。
        record = found[0] if old else next((r for r in records if r.get("removed") and r["name"]==name), {})
        for other in records:
            if other is not record and (name in [other["name"],*other.get("previousNames",[])] or
                                        (old and old in other.get("previousNames",[]))):
                raise ValueError("该名称已被其他视频号使用，请核对账号或曾用名")
        if remove:
            previous = record.get("previousNames", [])
            record.clear()
            record.update(name=old, previousNames=previous, removed=True)
        else:
            if not record:
                records.append(record)
            elif old and name != old:
                record["previousNames"] = [n for n in record.get("previousNames",[]) if n != name] + [old]
            record.pop("removed",None)
            record.update(name=name, role=role, managed=True)
        data = json.loads(read_text(path)) if path.exists() else []
        result = {**data, "accounts":records} if isinstance(data,dict) else records
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix("."+secrets.token_hex(6)+".tmp")
        try:
            tmp.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
            os.replace(tmp,path)
        finally:
            tmp.unlink(missing_ok=True)
    return {"ok":True, "name":old if remove else name, "removed":remove}


def account_groups(root):
    """Local cross-platform pairs. Renames follow the existing WeChat alias list."""
    path = root / ".panel" / "account-groups.local.json"
    if not path.exists():
        return []
    groups = json.loads(read_text(path))
    aliases = wechat_aliases(workbench_dir(root))
    available = load_wechat_accounts(workbench_dir(root))
    result = []
    for item in groups:
        key = item["douyin"]
        name = aliases.get(item["wechat"], item["wechat"])
        result.append({"tier": item["tier"], "douyin": key, "wechat": name,
                       "available": key in DOUYIN_ACCOUNTS and name in available})
    return result


def save_account_groups(root, body):
    rows = body.get("groups") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise ValueError("请选择账号分组")
    with RUN_LOCK:
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError("发布任务正在运行，请稍后再修改分组")
        names = load_wechat_accounts(workbench_dir(root))
        groups = []
        for row in rows:
            if not isinstance(row, dict):
                raise ValueError("无效的分组")
            key, name, tier = (row.get(k) for k in ("douyin", "wechat", "tier"))
            if (not isinstance(key, str) or key not in DOUYIN_ACCOUNTS or name not in names
                    or tier not in ("一级号", "二级号")):
                raise ValueError("请选择有效的级别、抖音号和视频号")
            if any(g["douyin"] == key or g["wechat"] == name for g in groups):
                raise ValueError("同一账号不能重复配对")
            if any(g["tier"] == tier for g in groups):
                raise ValueError("每个级别只能配置一对账号")
            groups.append({"tier": tier, "douyin": key, "wechat": name})
        folder = root / ".panel"
        folder.mkdir(exist_ok=True)
        path = folder / "account-groups.local.json"
        tmp = path.with_suffix("." + secrets.token_hex(6) + ".tmp")
        try:
            tmp.write_text(json.dumps(groups, ensure_ascii=False, indent=2), encoding="utf-8")
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)
        return {"ok": True, "groups": account_groups(root)}


def tier_assignment(root, fields, scopes):
    groups = [g for g in account_groups(root) if g["tier"] == fields["accountTier"] and g["available"]]
    if len(groups) != 1:
        raise ValueError("该级别未配对或账号不可用，请先设置账号分级")
    group = groups[0]
    key, wx = group["douyin"], group["wechat"]
    label = DOUYIN_ACCOUNTS[key]["label"]
    if (fields.get("expectedDouyin", key) != key or fields.get("expectedWechat", wx) != wx
            or fields.get("expectedLabel", label) != label):
        raise ValueError("分组账号已变化，请刷新后重新选择")
    for scope in scopes:
        if not scope:
            continue
        # 明确指定平台的旧范围独立保留，不能通过改级别绕过。
        if re.search(r"视频号|抖音|禁止发布|暂不发布|暂停发布", scope) or (
                ("一级号" in scope or "二级号" in scope) and scope.strip() != group["tier"]):
            raise ValueError("文案或发布范围已指定账号或限制，请先核对原分配")
    return {**{a: "未提交" if a == label else "不发布" for a in ACCOUNTS[:-1]},
            "微信视频号": wx + " 未提交"}


def assign_entry_tier(root, body):
    with RUN_LOCK, LEDGER_LOCK:
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError("发布任务正在运行，请稍后再分配")
        state, name, folder = resolve_entry_folder(root, str(body.get("entryId", "")))
        rows, _ = read_ledger(root)
        row = rows.get(name, {})
        if state != "待发布" or not body.get("accountTier"):
            raise ValueError("仅可给待发布作品分配级别")
        for field in ACCOUNTS:
            status = row.get(field, "")
            if (status not in ("不发布", "未提交", "未登记", "") and not (
                    field == "微信视频号" and status.endswith(" 未提交")
                    and status[:-4] in load_wechat_accounts(workbench_dir(root)))):
                raise ValueError("已有排期或提交记录，不能重新分配")
            if submission_guard(root, name, field).exists():
                raise ValueError("已有提交记录待核验，不能重新分配")
        entry = collect_entry(root, state, name, name, folder.iterdir(), row)
        if not entry or entry["accounts"] != body.get("accounts"):
            raise ValueError("作品分配已变化，请刷新后重新选择")
        updates = tier_assignment(root, body, [entry["scope"], entry["parsedCopy"]["scope"]])
        update_ledger_row(root, name, updates, state, entry["title"])
        return {"ok": True, "entryId": entry["id"]}


def check_bridge_health():
    try:
        with build_opener(ProxyHandler({})).open("http://127.0.0.1:8796/health", timeout=0.6) as resp:
            data = json.load(resp)
            return bool(data.get("ok"))
    except (OSError, ValueError):
        return False


def link_or_copy(src, dst):
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def resolve_entry_folder(root, entry_id):
    parts = entry_id.split("/", 1)
    if len(parts) != 2:
        raise ValueError("无效的作品标识")
    state, name = parts
    if state not in STATES or not name or re.search(r"[/\\:]", name) or name in {".", ".."}:
        raise ValueError("无效的作品路径")
    folder = (root / state / name).resolve()
    if not folder.is_relative_to((root / state).resolve()) or not folder.is_dir():
        raise ValueError("未找到作品素材目录")
    return state, name, folder


def pick_video(videos, requested_name=""):
    if not videos:
        raise ValueError("该作品目录中缺少视频成片文件")
    if requested_name:
        matched = next((v for v in videos if v.name == requested_name), None)
        if not matched:
            raise ValueError(f"未找到指定的成片文件：{requested_name}")
        return matched
    return videos[0]


def prune_console_batches(wb_dir, keep=5):
    """Remove stale temporary staging folders in 媒体工作台/workspace/console-batches."""
    batches_dir = wb_dir / "workspace" / "console-batches"
    removed = 0
    if batches_dir.is_dir():
        dirs = sorted(
            (p for p in batches_dir.iterdir() if p.is_dir()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for stale in dirs[keep:]:
            try:
                shutil.rmtree(stale)
                removed += 1
            except OSError:
                pass
    tmp_removed = 0
    for tmp in HERE.glob("*.tmp"):
        try:
            tmp.unlink()
            tmp_removed += 1
        except OSError:
            pass
    return {"removedBatches": removed, "removedTempFiles": tmp_removed}


def prepare_workbench_batch(root, wb_dir, entry_id, account, schedule, run_id, video_file="", force_account=False):
    state, name, folder = resolve_entry_folder(root, entry_id)
    files = [p for p in folder.iterdir() if p.is_file() and p.resolve().is_relative_to(root)]
    videos = sorted((p for p in files if p.suffix.lower() in VIDEO_TYPES), key=lambda p: p.stat().st_mtime, reverse=True)
    chosen_video = pick_video(videos, video_file)
    covers = require_covers(files)
    copy_file = next((p for p in files if "发布文案" in p.stem and p.suffix.lower() in {".txt", ".md"}), None)
    scope_file = next((p for p in files if "发布范围" in p.stem and p.suffix.lower() in {".txt", ".md"}), None)
    if not copy_file:
        raise ValueError("该作品目录中缺少 发布文案.txt / .md")

    raw_copy = read_text(copy_file)
    parsed = parse_copy(raw_copy, name.replace("_", " "))
    scope_text = read_text(scope_file).strip() if scope_file else parsed["scope"]
    aliases = wechat_aliases(wb_dir)
    if account.strip() in removed_wechat_names(wb_dir):
        raise ValueError("该视频号已从工作台删除，请重新添加后再发布")
    if account.strip() in aliases:
        raise ValueError("视频号已改名，请刷新后选择最新账号")
    scope_text = current_wechat_scope(scope_text, aliases)
    rows, _ = read_ledger(root)
    row = rows.get(name, {})
    wechat_status = row.get("微信视频号", "")
    if "不发布" in wechat_status:
        raise ValueError("台账已标记该作品在「微信视频号」为不发布，已拦截防止误发")
    designated = extract_wechat_account(scope_text, wechat_status)
    if designated and account.strip() != designated and not force_account:
        raise ValueError(f"该作品限定发布至视频号「{designated}」，与当前所选「{account.strip()}」不一致，已拦截防串号")

    safe_account = re.sub(r'[<>:"/\\|?*]', "_", account.strip())
    if not safe_account:
        raise ValueError("请填写目标视频号昵称")
    batch_root = wb_dir / "workspace" / "console-batches" / run_id
    target_dir = batch_root / f"01_{safe_account}" / name
    target_dir.mkdir(parents=True, exist_ok=True)

    link_or_copy(chosen_video, target_dir / chosen_video.name)
    for key, (image, _) in covers.items():
        link_or_copy(image, target_dir / f"封面_{key[0]}比{key[1]}{image.suffix.lower()}")

    converted_copy = format_copy_for_workbench(raw_copy, name.replace("_", " "), schedule)
    (target_dir / "发布文案.txt").write_text(converted_copy, encoding="utf-8")
    prune_console_batches(wb_dir, keep=5)
    return batch_root, target_dir, chosen_video.name


def powershell_exe():
    sys_ps = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    return str(sys_ps) if sys_ps.is_file() else "powershell.exe"


def _sanitize_filename(name, fallback="file"):
    base = Path(str(name or "").replace("\\", "/")).name.strip()
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", base).strip(" .")
    if not cleaned or cleaned in {".", ".."} or cleaned.startswith("."):
        return fallback
    return cleaned[:120]


def _sanitize_folder_name(raw_name):
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f\r\n]+', "_", str(raw_name or "").strip())
    cleaned = re.sub(r"\s+", "_", cleaned).strip(" ._")
    if not cleaned or cleaned in {".", ".."}:
        raise ValueError("请填写有效的作品目录名或标题")
    return cleaned[:80]


def _parse_content_disposition(header_value):
    name = ""
    filename = None
    m_name = re.search(r'\bname="([^"]+)"', header_value)
    if m_name:
        name = m_name.group(1)
    m_star = re.search(r"\bfilename\*\s*=\s*([^;\r\n]+)", header_value, re.IGNORECASE)
    if m_star:
        val = m_star.group(1).strip().strip('"')
        if "''" in val:
            _, encoded = val.split("''", 1)
            filename = unquote(encoded)
        else:
            filename = unquote(val)
    else:
        m_file = re.search(r'\bfilename="([^"]*)"', header_value)
        if m_file:
            filename = m_file.group(1)
    return name, filename


def parse_multipart_stream(rfile, content_length, boundary, staging_dir):
    """Stream multipart/form-data to staging_dir without buffering large video uploads in RAM."""
    if not boundary or len(boundary) > 200:
        raise ValueError("无效的上传边界标识")
    max_total = 2 * 1024 * 1024 * 1024 + 64 * 1024 * 1024
    if not 0 < content_length <= max_total:
        raise ValueError("上传内容超出限制（最大 2 GB）")

    boundary_bytes = boundary.encode("latin-1")
    first_delim = b"--" + boundary_bytes
    next_delim = b"\r\n--" + boundary_bytes
    keep_tail = len(next_delim) + 4
    chunk_size = 256 * 1024

    remaining = content_length
    buf = bytearray()

    def read_more():
        nonlocal remaining
        if remaining <= 0:
            return False
        chunk = rfile.read(min(chunk_size, remaining))
        if not chunk:
            remaining = 0
            return False
        remaining -= len(chunk)
        buf.extend(chunk)
        return True

    # Locate opening boundary
    while len(buf) < len(first_delim) + 2 and read_more():
        pass
    start = buf.find(first_delim)
    if start < 0:
        raise ValueError("上传格式错误：未找到表单起始边界")
    del buf[:start + len(first_delim)]

    fields = {}
    files = {}
    file_limits = {
        "video": 2 * 1024 * 1024 * 1024,
        "cover34": 20 * 1024 * 1024,
        "cover43": 20 * 1024 * 1024,
        "copyFile": 512 * 1024,
        "scopeFile": 256 * 1024,
    }
    part_index = 0

    while True:
        while len(buf) < 4 and read_more():
            pass
        if bytes(buf[:2]) == b"--":
            break
        if bytes(buf[:2]) == b"\r\n":
            del buf[:2]
        elif bytes(buf[:1]) == b"\n":
            del buf[:1]
        else:
            raise ValueError("上传格式错误：边界分隔异常")

        # Read part headers
        while b"\r\n\r\n" not in buf:
            if len(buf) > 32768:
                raise ValueError("表单头部过长")
            if not read_more():
                raise ValueError("上传数据不完整")
        hdr_end = buf.index(b"\r\n\r\n")
        raw_hdr = bytes(buf[:hdr_end]).decode("utf-8", errors="replace")
        del buf[:hdr_end + 4]

        disp = ""
        for line in raw_hdr.split("\r\n"):
            if line.lower().startswith("content-disposition:"):
                disp = line.split(":", 1)[1].strip()
                break
        part_name, filename = _parse_content_disposition(disp)
        part_index += 1

        is_file = filename is not None and part_name in file_limits
        out_stream = None
        out_path = None
        mem_data = bytearray()
        written = 0
        limit = file_limits.get(part_name, 512 * 1024)

        if is_file and filename:
            safe_name = _sanitize_filename(filename, f"upload_{part_index}")
            out_path = staging_dir / f"part_{part_index}_{safe_name}"
            out_stream = out_path.open("wb")

        try:
            while True:
                idx = buf.find(next_delim)
                if idx >= 0:
                    piece = bytes(buf[:idx])
                    del buf[:idx + len(next_delim)]
                    written += len(piece)
                    if written > limit:
                        raise ValueError(f"字段「{part_name}」超出大小限制")
                    if out_stream is not None:
                        out_stream.write(piece)
                    elif filename is None:
                        mem_data.extend(piece)
                    break

                if len(buf) > keep_tail:
                    flush_len = len(buf) - keep_tail
                    piece = bytes(buf[:flush_len])
                    del buf[:flush_len]
                    written += len(piece)
                    if written > limit:
                        raise ValueError(f"字段「{part_name}」超出大小限制")
                    if out_stream is not None:
                        out_stream.write(piece)
                    elif filename is None:
                        mem_data.extend(piece)

                if not read_more():
                    raise ValueError("上传数据中断，未检测到结束边界")
        finally:
            if out_stream is not None:
                out_stream.close()

        if is_file and out_path is not None and written > 0:
            files[part_name] = {"path": out_path, "filename": filename, "size": written}
        elif filename is None and part_name:
            fields[part_name] = bytes(mem_data).decode("utf-8-sig", errors="replace")

    return fields, files


def _build_copy_text_from_fields(fields):
    raw_copy = (fields.get("copyText") or "").strip()
    if raw_copy:
        return raw_copy + "\n"
    title = (fields.get("title") or "").strip()
    short_title = (fields.get("shortTitle") or "").strip()
    body = (fields.get("body") or "").strip()
    comment = (fields.get("comment") or "").strip()
    tags = (fields.get("tags") or "").strip()
    if not any((title, short_title, body, comment, tags)):
        return ""
    blocks = []
    if title:
        blocks.append(f"发布标题\n{title}")
    if short_title:
        blocks.append(f"视频号短标题\n{short_title}")
    if body:
        blocks.append(f"简介\n{body}")
    if comment:
        blocks.append(f"评论区问题\n{comment}")
    if tags:
        formatted_tags = " ".join(t if t.startswith("#") else f"#{t}" for t in tags.split() if t.strip())
        blocks.append(f"话题\n{formatted_tags}")
    return "\n\n".join(blocks) + "\n"


def _decode_uploaded_text(path):
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "gb18030"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def create_entry_from_upload(root, fields, files, staging_dir):
    """Validate uploaded video/covers/copy and atomically commit into 待发布/ and 发布管理.md."""
    video_info = files.get("video")
    if not video_info:
        raise ValueError("请至少上传一个视频成片文件（mp4 / mov / m4v / webm / mkv）")
    video_name = _sanitize_filename(video_info["filename"], "成片.mp4")
    if Path(video_name).suffix.lower() not in VIDEO_TYPES:
        raise ValueError("视频格式不支持，请上传 mp4、mov、m4v、webm 或 mkv 文件")

    copy_text = ""
    copy_ext = ".txt"
    if "copyFile" in files:
        cf_name = files["copyFile"]["filename"]
        ext = Path(cf_name).suffix.lower()
        if ext not in {".txt", ".md"}:
            raise ValueError("发布文案仅支持 .txt 或 .md 文件")
        copy_ext = ext
        copy_text = _decode_uploaded_text(files["copyFile"]["path"]).strip()
        if copy_text:
            copy_text += "\n"
    else:
        copy_text = _build_copy_text_from_fields(fields)

    scope_text = ""
    if "scopeFile" in files:
        if Path(files["scopeFile"]["filename"]).suffix.lower() not in {".txt", ".md"}:
            raise ValueError("发布范围仅支持 .txt 或 .md 文件")
        scope_text = _decode_uploaded_text(files["scopeFile"]["path"]).strip()
    elif (fields.get("scope") or "").strip():
        scope_text = fields["scope"].strip()

    parsed = parse_copy(copy_text, Path(video_name).stem) if copy_text else None
    tier_updates = None
    if fields.get("accountTier"):
        if any(fields.get(k) for k in ("douyinAccounts", "wechatAccount", "skipWechat")):
            raise ValueError("按级别分配时请勿同时指定单个平台账号")
        tier_updates = tier_assignment(root, fields, [scope_text, (parsed or {}).get("scope")])
    raw_title = (fields.get("title") or "").strip() or (parsed["title"] if parsed else "") or Path(video_name).stem
    effective_title = (parsed["title"] if parsed and copy_text else (fields.get("title") or "").strip())
    effective_short = (parsed["shortTitle"] if parsed and copy_text else (fields.get("shortTitle") or "").strip())
    effective_body = (parsed["body"] if parsed and copy_text else (fields.get("body") or "").strip())

    if not effective_title or not (UPLOAD_TITLE_MIN <= len(effective_title) <= UPLOAD_TITLE_MAX):
        raise ValueError(
            f"发布标题必须控制在 {UPLOAD_TITLE_MIN}–{UPLOAD_TITLE_MAX} 个字符之间（含标点与字符，当前 {len(effective_title)} 字），请修改后再上传"
        )
    if effective_short and not (UPLOAD_TITLE_MIN <= len(effective_short) <= UPLOAD_TITLE_MAX):
        raise ValueError(
            f"视频号短标题必须控制在 {UPLOAD_TITLE_MIN}–{UPLOAD_TITLE_MAX} 个字符之间（含标点与字符，当前 {len(effective_short)} 字），请修改后再上传"
        )
    if not effective_body:
        raise ValueError(f"请填写发布文案（简介正文，{UPLOAD_BODY_MAX} 个字符以内），修改后再上传")
    if len(effective_body) > UPLOAD_BODY_MAX:
        raise ValueError(
            f"发布文案（简介正文）必须控制在 {UPLOAD_BODY_MAX} 个字符以内（含标点与字符，当前 {len(effective_body)} 字），请精简后再上传"
        )
    folder_name = _sanitize_folder_name((fields.get("folder") or "").strip() or raw_title)

    for state in STATES:
        if (root / state / folder_name).exists():
            raise ValueError(f"作品目录「{folder_name}」已存在于「{state}」，请更换目录名以免覆盖")

    target_stage = staging_dir / "ready"
    target_stage.mkdir(parents=True, exist_ok=True)

    shutil.move(str(video_info["path"]), str(target_stage / video_name))

    if "cover34" in files:
        import_cover(target_stage, "34", files["cover34"]["path"].read_bytes())
    if "cover43" in files:
        import_cover(target_stage, "43", files["cover43"]["path"].read_bytes())

    # 记录明确勾选的抖音号，避免“全部已选”和旧台账“默认全未提交”无法区分。
    dy_raw = (fields.get("douyinAccounts") or "").strip()
    selected_dy = set()
    if dy_raw:
        try:
            parsed_dy = json.loads(dy_raw)
            selected_dy = set(parsed_dy) if isinstance(parsed_dy, list) else {dy_raw}
        except ValueError:
            selected_dy = {x.strip() for x in dy_raw.split(",") if x.strip()}
        if not scope_text and not (parsed or {}).get("scope"):
            scope_text = "、".join(
                "抖音「" + info["label"].removeprefix("抖音 ") + "」"
                for key, info in DOUYIN_ACCOUNTS.items() if key in selected_dy or info["label"] in selected_dy
            )
    if copy_text:
        (target_stage / f"发布文案{copy_ext}").write_text(copy_text, encoding="utf-8")
    if scope_text:
        (target_stage / "发布范围.txt").write_text(scope_text + "\n", encoding="utf-8")

    pending_dir = root / "待发布"
    pending_dir.mkdir(parents=True, exist_ok=True)
    final_dir = (pending_dir / folder_name).resolve()
    if not final_dir.is_relative_to(pending_dir.resolve()):
        raise ValueError("无效的目标目录")
    if final_dir.exists():
        raise ValueError(f"待发布中已存在「{folder_name}」")
    (target_stage / ".uploaded-at").write_text(str(datetime.now(BEIJING).timestamp()), encoding="ascii")
    shutil.move(str(target_stage), str(final_dir))

    # Build initial ledger statuses
    updates = {}
    if dy_raw:
        for key, info in DOUYIN_ACCOUNTS.items():
            label = info["label"]
            updates[label] = "未提交" if (key in selected_dy or label in selected_dy) else "不发布"
    else:
        for info in DOUYIN_ACCOUNTS.values():
            label = info["label"]
            updates[label] = "不发布" if (scope_text and f"{label} 不发布" in scope_text) else "未提交"

    skip_wechat = (fields.get("skipWechat") or "").strip().lower() in {"1", "true", "yes", "on"}
    wechat_acct = (fields.get("wechatAccount") or "").strip() or extract_wechat_account(scope_text, "")
    if skip_wechat or (scope_text and "微信视频号 不发布" in scope_text):
        updates["微信视频号"] = "不发布"
    elif wechat_acct:
        updates["微信视频号"] = f"{wechat_acct} 未提交"
    else:
        updates["微信视频号"] = "未提交"

    if tier_updates:
        updates = tier_updates
    note = (fields.get("note") or "").strip()
    if note:
        updates["备注"] = note

    ledger_path = root / "发布管理.md"
    if ledger_path.is_file():
        update_ledger_row(root, folder_name, updates=updates, new_state="待发布", title=raw_title)

    rows, _ = read_ledger(root) if ledger_path.is_file() else ({}, [])
    entry = collect_entry(root, "待发布", folder_name, folder_name, final_dir.iterdir(), rows.get(folder_name, {}))
    return {
        "ok": True,
        "entryId": f"待发布/{folder_name}",
        "folder": folder_name,
        "title": raw_title,
        "ready": bool(entry and entry["ready"]),
        "missing": entry["missing"] if entry else [],
        "warnings": entry["parsedCopy"]["warnings"] if entry else [],
        "entry": entry,
    }


def submission_guard(root, name, field):
    key = sha256((name + "\0" + field).encode("utf-8")).hexdigest()
    return root / ".panel" / ".runtime" / "pending" / (key + ".json")


def check_publish_target(root, meta):
    """Re-read under the run lock, including launches from a stale browser tab."""
    if meta.get("dryRun") or meta.get("mode") == "draft" or meta.get("action") not in ("publish", "douyin-publish"):
        return
    state, name, _ = resolve_entry_folder(root, meta["entryId"])
    field = "微信视频号" if meta["action"] == "publish" else meta["account"]
    rows, _ = read_ledger(root)
    status = rows.get(name, {}).get(field, "").strip()
    if state == "已经发布" or "未提交" not in status or re.search(r"已排期|已发布|已提交|已发表|不发布|待核验|上传中|发布中|审核中", status):
        raise ValueError("该账号已有排期、提交记录或未明确标记未提交，已拦截重复发布，请刷新台账")
    if submission_guard(root, name, field).exists():
        raise ValueError("已有提交记录待核验，请先核对平台记录，禁止重复发布")


def _sync_ledger_after_run(root, rec, log_text):
    """Auto write-back to 发布管理.md and state folder after verified publish completion."""
    with LEDGER_LOCK:
        _sync_ledger_after_run_locked(root, rec, log_text)


def _sync_ledger_after_run_locked(root, rec, log_text):
    if rec.get("synced") or rec.get("dryRun"):
        return
    action = rec.get("action")
    entry_id = rec.get("entryId") or ""
    if action not in {"publish", "douyin-publish"} or "/" not in entry_id:
        return

    rec["synced"] = True
    state, name = entry_id.split("/", 1)
    now_hm = datetime.now(BEIJING).strftime("%Y-%m-%d %H:%M")
    schedule = rec.get("schedule") or ""

    try:
        if action == "publish":
            if rec.get("mode") == "draft":
                return
            m = re.search(r"RESULT:\s*(\{[^\n]+\})", log_text)
            res = json.loads(m.group(1)) if m else None
            existing_match = re.search(r"视频号助手中已有相同发布文案的已发表作品，作品\s*ID\s*(\S+)", log_text)
            already_published = bool((res and res.get("alreadyPublished")) or existing_match)
            if not already_published and (not res or not res.get("published")):
                return
            acct_name = rec.get("account") or (res.get("account") if res else "") or ""
            if already_published:
                status_text = f"{acct_name} 已发布（平台已有同文案作品）".strip()
                rec["alreadyPublished"] = True
            else:
                status_text = (
                    f"{acct_name} 已排期 · {schedule}（北京时间）"
                    if schedule
                    else f"{acct_name} 已发布 · {now_hm}（北京时间）"
                ).strip()
            update_ledger_row(root, name, updates={"微信视频号": status_text})
            rows, _ = read_ledger(root)
            row = rows.get(name, {})
            if all_targets_published(row) and state != "已经发布":
                move_entry_state(root, entry_id, "已经发布")
            elif state == "待发布":
                move_entry_state(root, entry_id, "发布中")
            rec["ledgerSynced"] = True

        elif action == "douyin-publish":
            m = re.search(r"RESULT_JSON:\s*(\{[^\n]+\})", log_text)
            if not m:
                return
            res = json.loads(m.group(1))
            acct_label = rec.get("account") or res.get("account") or ""
            if acct_label not in ACCOUNTS:
                return
            verified = int(res.get("verifiedCount") or 0)
            if res.get("ok") and verified > 0:
                status_text = (
                    f"已排期 · {schedule}（北京时间）"
                    if schedule
                    else f"已发布 · {now_hm}（北京时间）"
                )
                update_ledger_row(root, name, updates={acct_label: status_text})
                rows, _ = read_ledger(root)
                row = rows.get(name, {})
                if all_targets_published(row) and state != "已经发布":
                    move_entry_state(root, entry_id, "已经发布")
                elif state == "待发布":
                    move_entry_state(root, entry_id, "发布中")
                rec["ledgerSynced"] = True
            elif res.get("needsVerification") or res.get("submitted"):
                when = schedule or now_hm
                update_ledger_row(root, name, updates={acct_label: f"已提交待核验 · {when}（北京时间）"})
                rec["ledgerSynced"] = True
            if rec.get("ledgerSynced"):
                submission_guard(root, name, acct_label).unlink(missing_ok=True)
    except Exception:
        pass


def check_wechat_window():
    if WECHAT_LOGIN_PROC is not None and WECHAT_LOGIN_PROC.poll() is None:
        raise RuntimeError("请先关闭视频号发布页的 Chrome 窗口，登录状态会保留")


def retained_wechat_window(profile):
    # 手动选号可接管已保留的批量窗口，避免另开一个标签页后无法确认身份。
    try:
        port, endpoint = read_text(profile / "DevToolsActivePort").strip().splitlines()
        if not port.isdigit() or not 0 < int(port) < 65536 or read_text(profile / "workbench-session").strip() != endpoint:
            return False
        with build_opener(ProxyHandler({})).open(f"http://127.0.0.1:{int(port)}/json/version",timeout=1) as resp:
            return urlsplit(json.load(resp)["webSocketDebuggerUrl"]).path == endpoint
    except (OSError, ValueError, KeyError):
        return False


def open_wechat_publish_page(wb_dir, switching=False):
    """Use the normal persistent profile of auto-publish.ps1 -SwitchInSession."""
    global WECHAT_LOGIN_PROC
    chrome = find_chrome_exe()
    if not chrome:
        raise ValueError("未找到本机 Google Chrome")
    with RUN_LOCK:
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError("已有任务正在运行，请结束后再打开发布页")
        if switching and WECHAT_LOGIN_PROC is not None and WECHAT_LOGIN_PROC.poll() is None:
            return
        check_wechat_window()
        profile = wb_dir / ".browser" / "persist-sph-5"
        if switching and retained_wechat_window(profile):
            return
        WECHAT_LOGIN_PROC = subprocess.Popen([
            chrome, f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
            "--no-proxy-server",
            "--host-resolver-rules=MAP localhost.weixin.qq.com 127.0.0.1",
            "--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,PrivateNetworkAccessRespectPreflightResults",
            "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
            "--disable-background-mode", "--new-window",
            "https://channels.weixin.qq.com/platform" if switching else WECHAT_PUBLISH_URL,
        ], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def launch_workbench_run(root, wb_dir, meta, ps_args, log_file):
    global CURRENT_RUN, CURRENT_PROC
    with RUN_LOCK:
        check_wechat_window()
        check_publish_target(root, meta)
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError(f"已有任务正在运行：{CURRENT_RUN['title'] or CURRENT_RUN['action']}")
        rec = {
            **meta,
            "status": "running",
            "startedAt": datetime.now(BEIJING).isoformat(),
            "endedAt": None,
            "exitCode": None,
            "logFile": str(log_file),
            "output": [],
            "synced": False,
            "ledgerSynced": False,
        }
        CURRENT_RUN = rec

    def runner():
        global CURRENT_PROC
        try:
            proc = subprocess.Popen(
                [powershell_exe(), "-NoProfile", "-ExecutionPolicy", "Bypass", *ps_args],
                cwd=str(wb_dir),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            with RUN_LOCK:
                CURRENT_PROC = proc
            assert proc.stdout is not None
            for line in proc.stdout:
                with RUN_LOCK:
                    rec["output"].append(line)
                    if len(rec["output"]) > 400:
                        rec["output"] = rec["output"][-400:]
            code = proc.wait()
            log_text = ""
            if log_file.is_file():
                try:
                    log_text = log_file.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    pass
            if not log_text:
                log_text = "".join(rec["output"])
            with RUN_LOCK:
                if CURRENT_PROC is proc:
                    CURRENT_PROC = None
                rec["exitCode"] = code
                if rec["status"] != "cancelled":
                    rec["status"] = "completed" if code == 0 else "failed"
                rec["endedAt"] = datetime.now(BEIJING).isoformat()
            if code == 0:
                _sync_ledger_after_run(root, rec, log_text)
        except Exception as exc:
            with RUN_LOCK:
                CURRENT_PROC = None
                rec["output"].append(f"\n启动失败：{exc}\n")
                rec["exitCode"] = 1
                rec["status"] = "failed"
                rec["endedAt"] = datetime.now(BEIJING).isoformat()

    Thread(target=runner, daemon=True).start()
    return rec


def bridge_token(wb_dir):
    path = wb_dir / "workspace" / "bridge-token.txt"
    if not path.is_file():
        return ""
    try:
        return read_text(path).strip()
    except OSError:
        return ""


def bridge_request(wb_dir, method, path_suffix, payload=None, timeout=5):
    token = bridge_token(wb_dir)
    if not token:
        return None
    url = f"http://127.0.0.1:8796{path_suffix}"
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    req = Request(url, data=data, method=method)
    req.add_header("x-bridge-token", token)
    if data is not None:
        req.add_header("Content-Type", "application/json; charset=utf-8")
    with build_opener(ProxyHandler({})).open(req, timeout=timeout) as resp:
        return json.load(resp)


def launch_via_bridge(wb_dir, meta, bridge_payload):
    if not check_bridge_health() or not bridge_token(wb_dir):
        return None
    with RUN_LOCK:
        check_wechat_window()
        check_publish_target(wb_dir.parent, meta)
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError(f"已有任务正在运行：{CURRENT_RUN['title'] or CURRENT_RUN['action']}")
        return _start_bridge_run(wb_dir, meta, bridge_payload)


def _start_bridge_run(wb_dir, meta, bridge_payload):
    global CURRENT_RUN
    res = bridge_request(wb_dir, "POST", "/run", bridge_payload)
    if not res or not res.get("id"):
        return None
    rec = {
        **meta,
        "bridgeRunId": res["id"],
        "status": res.get("status", "running"),
        "startedAt": datetime.now(BEIJING).isoformat(),
        "endedAt": None,
        "exitCode": None,
        "logFile": str(res.get("logFile") or ""),
        "output": [],
        "synced": False,
        "ledgerSynced": False,
    }
    CURRENT_RUN = rec
    return rec


def check_desktop_session():
    """Check whether current process can see interactive desktop windows (e.g. Explorer/WeChat)."""
    if os.name != "nt":
        return True
    try:
        import ctypes
        hwnd = ctypes.windll.user32.GetShellWindow()
        return bool(hwnd)
    except Exception:
        return False


def find_chrome_exe():
    candidates = [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google" / "Chrome" / "Application" / "chrome.exe",
    ]
    for p in candidates:
        if p.is_file():
            return str(p)
    return shutil.which("chrome") or shutil.which("chrome.exe") or ""


def find_node_exe(root):
    bundled = workbench_dir(root) / "runtime" / "node" / "node.exe"
    if bundled.is_file():
        return str(bundled)
    return shutil.which("node") or ""


def douyin_profiles_dir():
    return HERE / ".douyin-profiles"


def load_douyin_accounts():
    meta_file = douyin_profiles_dir() / "accounts.json"
    saved = {}
    if meta_file.is_file():
        try:
            saved = json.loads(read_text(meta_file))
        except (OSError, ValueError):
            saved = {}
    result = []
    for key, info in DOUYIN_ACCOUNTS.items():
        prof = douyin_profiles_dir() / key
        rec = saved.get(key) if isinstance(saved, dict) else {}
        rec = rec if isinstance(rec, dict) else {}
        result.append({
            "key": key,
            "label": info["label"],
            "loggedIn": bool(rec.get("loggedIn") and prof.is_dir()),
            "nickname": rec.get("nickname") or "",
            "updatedAt": rec.get("updatedAt") or "",
        })
    return result


def read_interaction(root, job, script="interact.mjs"):
    node = find_node_exe(root)
    if not node:
        raise ValueError("未找到 Node.js 运行时")
    try:
        result = subprocess.run(
            [node, str(workbench_dir(root) / script)],
            input=json.dumps(job, ensure_ascii=False), capture_output=True, encoding="utf-8", errors="replace",
            timeout=40 if script == "comment-draft.mjs" else 23,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired as exc:
        raise ValueError("本地任务超时，请重试") from exc
    if result.returncode:
        raise ValueError(result.stderr.strip() or "无法完成本地任务")
    return json.loads(result.stdout)


def list_wechat_clients(root):
    clients = read_interaction(root, {"action": "clients"})
    if not isinstance(clients, list):
        raise ValueError("微信窗口列表异常")
    return clients


def generate_comment(root, body):
    if not isinstance(body, dict):
        raise ValueError("请提供视频信息")
    job = {}
    for field, limit in (("caption", 600), ("style", 10), ("focus", 100)):
        value = body.get(field, "")
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError("视频信息过长，请精简后再试")
        job[field] = value.strip()
    if not job["caption"] or job["style"] not in ("专业", "幽默", "简短", "提问", "讨论"):
        raise ValueError("请填写视频简介并选择评论风格")
    if not MODEL_LOCK.acquire(blocking=False):
        raise RuntimeError("本地模型正在生成草稿，请稍后重试")
    try:
        return read_interaction(root, job, "comment-draft.mjs")
    finally:
        MODEL_LOCK.release()


def prepare_interaction(root, body):
    if not isinstance(body, dict):
        raise ValueError("请提供互动设置")
    action = body.get("action")
    labels = {"open": "打开视频号", "inspect": "读取视频", "login": "登录视频号助手", "next": "下一条", "previous": "上一条",
              "search": "查找作者", "fill": "填写评论", "check": "核对作品", "send": "发表视频号评论"}
    if not isinstance(action, str) or action not in labels:
        raise ValueError("未知的互动操作")
    job = {"action": action}
    meta = {"action": "wechat-interact", "title": labels[action]}

    def field(key, limit, required=True):
        value = body.get(key, "")
        if not isinstance(value, str) or len(value) > limit or "\x00" in value:
            raise ValueError("互动参数格式错误或内容过长")
        if required and not value.strip():
            raise ValueError("请填写互动所需的信息")
        return value.strip()

    account = field("account", 80, required=False)
    if account and account not in load_wechat_accounts(workbench_dir(root)):
        raise ValueError("账号列表已变化，请重新读取微信账号并选择")
    if not account and (action in ("login", "check", "send") or body.get("identity") != "desktop"):
        raise ValueError("请先选择互动账号")
    job["account"] = account
    meta["account"] = account or "当前微信身份"
    client_key = field("clientKey", 80, required=False)
    if client_key:
        if account or not re.fullmatch(r"\d+-\d+-\-?\d+", client_key):
            raise ValueError("微信窗口与账号选择不一致，请重新选择")
        job["clientKey"] = client_key
        meta["account"] = "微信窗口 · " + client_key.split("-", 1)[0]
    meta["mode"] = action
    if action in ("fill", "send"):
        job["text"] = field("text", 1000)
    if action in ("search", "fill"):
        job["author"] = field("author", 80)
        meta["title"] += " · " + job["author"]
    if action in ("check", "send"):
        entry_id = field("entryId", 512)
        entry = next((e for e in get_snapshot(root)["entries"] if e["id"] == entry_id), None)
        if not entry:
            raise ValueError("作品已移动，请刷新后重新选择")
        status = next(a["status"] for a in entry["accounts"] if a["name"] == "微信视频号")
        if not re.match(r"^(?:.+?\s+)?已发布(?:\s|[（(]|$)", status) or "不发布" in status:
            raise ValueError("请先核实该作品的视频号发布状态")
        for expected in (entry["suggestedWechat"], extract_wechat_account("", status)):
            if expected and expected != account:
                raise ValueError(f"作品归属账号为「{expected}」，请重新选择")
        if action == "send" and body.get("confirmed") is not True:
            raise ValueError("请核对账号、作品和评论后确认发表")
        if not entry["parsedCopy"]["body"]:
            raise ValueError("缺少作品正文，无法自动核对")
        job.update(name=entry["name"], replyTo=field("replyTo", 1000, False),
                   copy=format_copy_for_workbench(entry["copy"], entry["title"]))
        meta.update(entryId=entry_id, title=labels[action] + " · " + entry["title"])
    return meta, job


def launch_node_run(root, meta, node_args, log_file, job=None):
    global CURRENT_RUN, CURRENT_PROC
    node_exe = find_node_exe(root)
    if not node_exe:
        raise ValueError("未找到 Node.js 运行时")
    with RUN_LOCK:
        check_publish_target(root, meta)
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError(f"已有任务正在运行：{CURRENT_RUN['title'] or CURRENT_RUN['action']}")
        rec = {
            **meta,
            "status": "running",
            "startedAt": datetime.now(BEIJING).isoformat(),
            "endedAt": None,
            "exitCode": None,
            "logFile": str(log_file),
            "output": [],
            "synced": False,
            "ledgerSynced": False,
        }
        CURRENT_RUN = rec

    def runner():
        global CURRENT_PROC
        try:
            log_file.parent.mkdir(parents=True, exist_ok=True)
            proc = subprocess.Popen(
                [node_exe, *node_args],
                cwd=str(HERE),
                stdin=subprocess.PIPE if job is not None else None,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            with RUN_LOCK:
                CURRENT_PROC = proc
            if job is not None:
                with proc.stdin:
                    proc.stdin.write(json.dumps(job, ensure_ascii=False))
            assert proc.stdout is not None
            with log_file.open("w", encoding="utf-8") as lf:
                for line in proc.stdout:
                    lf.write(line)
                    lf.flush()
                    with RUN_LOCK:
                        rec["output"].append(line)
                        if len(rec["output"]) > 400:
                            rec["output"] = rec["output"][-400:]
            code = proc.wait()
            log_text = "".join(rec["output"])
            with RUN_LOCK:
                if CURRENT_PROC is proc:
                    CURRENT_PROC = None
                rec["exitCode"] = code
                if rec["status"] != "cancelled":
                    if code == 2:
                        rec["status"] = "needs_verify"
                    else:
                        rec["status"] = "completed" if code == 0 else "failed"
                rec["endedAt"] = datetime.now(BEIJING).isoformat()
            if code in (0, 2):
                _sync_ledger_after_run(root, rec, log_text)
        except Exception as exc:
            with RUN_LOCK:
                CURRENT_PROC = None
                rec["output"].append(f"\n启动失败：{exc}\n")
                rec["exitCode"] = 1
                rec["status"] = "failed"
                rec["endedAt"] = datetime.now(BEIJING).isoformat()

    Thread(target=runner, daemon=True).start()
    return rec


def collection_accounts(root):
    accounts = {"wechat/" + name: name for name in load_wechat_accounts(workbench_dir(root)) if "," not in name}
    accounts.update({"douyin/" + key: config["label"] for key, config in DOUYIN_ACCOUNTS.items()})
    return accounts


def collection_dir(root):
    return workbench_dir(root) / "workspace" / ".data"


def start_collection(root, selected="", scheduled=False):
    global CURRENT_RUN
    wb = workbench_dir(root)
    directory = collection_dir(root)
    run_id = "sync-" + secrets.token_hex(8)

    def command(key, label):
        if collection_accounts(root).get(key) != label:
            raise ValueError("账号已变更")
        platform, account = key.split("/", 1)
        if platform == "douyin":
            chrome, node = find_chrome_exe(), find_node_exe(root)
            if not chrome or not node:
                raise ValueError("未找到 Chrome 或 Node")
            return [node, str(HERE / "douyin_chrome.mjs"), "collect", account,
                    str(douyin_profiles_dir() / account), chrome, label, str(directory / "douyin" / account)], wb
        check_wechat_window()
        if not check_desktop_session():
            raise RuntimeError("请在本机桌面启动工作台")
        log = wb / "logs" / (run_id + "-" + secrets.token_hex(3) + ".log")
        log.parent.mkdir(parents=True, exist_ok=True)
        return [powershell_exe(), "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(wb / "auto-publish.ps1"),
                "-NoPause", "-CollectOnly", "-Yes", "-Accounts", account, "-SwitchInSession", "-LogFile", str(log)], wb

    with RUN_LOCK:
        if CURRENT_RUN and CURRENT_RUN["status"] == "running":
            raise RuntimeError("已有任务在运行，请稍后更新")
        accounts = collection_accounts(root)
        if scheduled:
            plan = read_plan(directory)
            if not plan or plan["next"] > time():
                return
            if plan["accounts"] != accounts:
                set_plan(directory, {})
                return
            set_plan(directory, accounts)
        if not accounts or not isinstance(selected, str) or (selected and selected not in accounts):
            raise ValueError("请选择已配置的账号")
        if selected:
            accounts = {selected: accounts[selected]}
        rec = {"id": run_id, "title": "更新作品数据", "action": "collect", "mode": "incremental",
               "account": accounts[selected] if selected else "全部账号", "status": "running",
               "startedAt": datetime.now(BEIJING).isoformat(), "endedAt": None, "exitCode": None, "output": []}
        worker = Collection(directory, rec, accounts, command, RUN_LOCK)
        rec["worker"] = worker
        worker.start()
        CURRENT_RUN = rec
        return rec


def cancel_active_run():
    global CURRENT_PROC
    with RUN_LOCK:
        if not CURRENT_RUN or CURRENT_RUN["status"] != "running":
            return False
        if CURRENT_RUN.get("worker"):
            CURRENT_RUN["worker"].cancel()
            return True
        if CURRENT_PROC is None:
            raise RuntimeError("当前任务由外部桌面桥接托管，无法从面板直接中止")
        try:
            CURRENT_PROC.terminate()
        except OSError:
            pass
        CURRENT_RUN["status"] = "cancelled"
        CURRENT_RUN["output"].append("\n[INFO] 任务已被用户手动中止\n")
        CURRENT_RUN["endedAt"] = datetime.now(BEIJING).isoformat()
        return True


def get_workbench_status(root):
    wb_dir = workbench_dir(root)
    engine = wb_dir / "auto-publish.ps1"
    installed = engine.is_file()
    bridge_ok = check_bridge_health() if installed else False
    desktop_ok = bridge_ok or (check_desktop_session() if installed else False)
    sync_candidate = None
    with RUN_LOCK:
        run_view = None
        if CURRENT_RUN:
            bridge_id = CURRENT_RUN.get("bridgeRunId")
            if bridge_id and bridge_ok:
                try:
                    remote = bridge_request(wb_dir, "GET", f"/run/{bridge_id}", timeout=2)
                    if remote:
                        CURRENT_RUN["status"] = remote.get("status", CURRENT_RUN["status"])
                        CURRENT_RUN["endedAt"] = remote.get("endedAt")
                        CURRENT_RUN["exitCode"] = remote.get("exitCode")
                        log_tail = remote.get("logTail") or remote.get("output") or ""
                        if CURRENT_RUN["status"] == "completed" and not CURRENT_RUN.get("synced"):
                            sync_candidate = (CURRENT_RUN, log_tail)
                    else:
                        log_tail = ""
                except (OSError, ValueError):
                    log_tail = ""
            else:
                log_tail = ""
                log_path = Path(CURRENT_RUN["logFile"]) if CURRENT_RUN.get("logFile") else None
                if log_path and log_path.is_file():
                    try:
                        log_tail = log_path.read_text(encoding="utf-8", errors="replace")[-8000:]
                    except OSError:
                        pass
                live_out = "".join(CURRENT_RUN["output"])[-8000:]
                if len(live_out) > len(log_tail):
                    log_tail = live_out
            run_view = {
                "id": CURRENT_RUN["id"],
                "action": CURRENT_RUN["action"],
                "entryId": CURRENT_RUN.get("entryId", ""),
                "title": CURRENT_RUN.get("title", ""),
                "account": CURRENT_RUN.get("account", ""),
                "mode": CURRENT_RUN.get("mode", ""),
                "dryRun": CURRENT_RUN.get("dryRun", False),
                "schedule": CURRENT_RUN.get("schedule", ""),
                "status": CURRENT_RUN["status"],
                "startedAt": CURRENT_RUN["startedAt"],
                "endedAt": CURRENT_RUN["endedAt"],
                "exitCode": CURRENT_RUN["exitCode"],
                "viaBridge": bool(bridge_id),
                "canCancel": CURRENT_RUN["status"] == "running" and (CURRENT_PROC is not None or bool(CURRENT_RUN.get("worker"))),
                "collection": {k: dict(v) for k, v in CURRENT_RUN.get("collection", {}).items()},
                "ledgerSynced": bool(CURRENT_RUN.get("ledgerSynced")),
                "alreadyPublished": bool(CURRENT_RUN.get("alreadyPublished")),
                "logTail": log_tail,
            }
    if sync_candidate:
        _sync_ledger_after_run(root, sync_candidate[0], sync_candidate[1])
        if run_view:
            run_view["ledgerSynced"] = bool(sync_candidate[0].get("ledgerSynced"))
            run_view["alreadyPublished"] = bool(sync_candidate[0].get("alreadyPublished"))
    return {
        "installed": installed,
        "path": str(wb_dir) if installed else "",
        "bridgeReady": bridge_ok,
        "desktopReady": desktop_ok,
        "accounts": load_wechat_accounts(wb_dir) if installed else [],
        "wechatAccounts": [{"name":r["name"],"role":r.get("role","")} for r in wechat_records(wb_dir)] if installed else [],
        "removedWechat": removed_wechat_names(wb_dir) if installed else [],
        "accountGroups": account_groups(root),
        "douyin": {
            "ready": bool(find_chrome_exe() and find_node_exe(root) and (HERE / "douyin_chrome.mjs").is_file()),
            "accounts": load_douyin_accounts(),
        },
        "activeRun": run_view,
        "autoUpdate": bool(read_plan(collection_dir(root))),
    }


class Panel(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def reply(self, code, data, mime, csp=POLICY):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", csp)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def reply_json(self, code, payload):
        self.reply(code, json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def check_local_origin(self):
        if self.headers.get("Host") not in self.server.allowed_hosts:
            self.send_error(403)
            return False
        origin = self.headers.get("Origin")
        if origin:
            parsed = urlsplit(origin)
            if parsed.netloc not in self.server.allowed_hosts:
                self.send_error(403)
                return False
        return True

    def read_json_body(self):
        length = int(self.headers.get("Content-Length") or "0")
        if length > 65536:
            raise ValueError("请求体过大")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8")) if raw else {}

    def _require_workbench(self):
        wb_dir = workbench_dir(self.server.pool)
        engine = wb_dir / "auto-publish.ps1"
        if not engine.is_file():
            raise ValueError("未检测到媒体工作台安装目录（媒体工作台/auto-publish.ps1）")
        return wb_dir, engine

    def do_GET(self):
        if self.headers.get("Host") not in self.server.allowed_hosts:
            self.send_error(403)
            return
        url = urlsplit(self.path)
        try:
            if url.path in STATIC:
                path = HERE / STATIC[url.path]
                mime = mimetypes.guess_type(path)[0] or ("image/x-icon" if path.suffix == ".ico" else "application/octet-stream")
                if mime.startswith(("text/", "application/javascript", "image/svg+xml")):
                    mime += "; charset=utf-8"
                self.reply(200, path.read_bytes(), mime)
            elif url.path == "/api/pool":
                snapshot = get_snapshot(self.server.pool)
                snapshot["archiveErrors"] = getattr(self.server, "archive_errors", [])
                self.reply_json(200, snapshot)
            elif url.path == "/api/workbench/status":
                self.reply_json(200, get_workbench_status(self.server.pool))
            elif url.path == "/api/analytics/videos":
                wb_dir = workbench_dir(self.server.pool)
                self.reply_json(200, read_account_videos(wb_dir, load_wechat_accounts(wb_dir), DOUYIN_ACCOUNTS))
            elif url.path == "/api/analytics/summary":
                self.reply_json(200, read_analytics_summary(workbench_dir(self.server.pool)))
            elif url.path == "/analytics":
                self.send_response(302)
                self.send_header("Location", "/analytics/")
                self.end_headers()
            elif url.path.startswith("/analytics/"):
                asset = serve_analytics_asset(workbench_dir(self.server.pool), url.path)
                if not asset:
                    self.send_error(404)
                else:
                    data, mime, csp = asset
                    self.reply(200, data, mime, csp=csp)
            elif url.path == "/media":
                self.send_media(parse_qs(url.query, keep_blank_values=True))
            else:
                self.send_error(404)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass
        except (OSError, UnicodeError):
            self.reply(503, b"Publish pool could not be read.", "text/plain; charset=utf-8")

    def do_POST(self):
        if not self.check_local_origin():
            return
        url = urlsplit(self.path)
        try:
            if url.path == "/api/entry/upload":
                if self.headers.get_content_type() != "multipart/form-data":
                    raise ValueError("上传素材请使用 multipart/form-data 请求")
                boundary = self.headers.get_param("boundary")
                if isinstance(boundary, tuple):
                    boundary = boundary[2]
                length = int(self.headers.get("Content-Length") or "0")
                pending_dir = self.server.pool / "待发布"
                pending_dir.mkdir(parents=True, exist_ok=True)
                staging_dir = pending_dir / f".upload-{secrets.token_hex(6)}"
                staging_dir.mkdir(parents=True, exist_ok=True)
                try:
                    fields, files = parse_multipart_stream(self.rfile, length, boundary, staging_dir)
                    result = create_entry_from_upload(self.server.pool, fields, files, staging_dir)
                finally:
                    shutil.rmtree(staging_dir, ignore_errors=True)
                self.reply_json(201, result)
                return

            if url.path == "/api/entry/cover":
                if self.headers.get_content_type() not in ("image/png", "image/jpeg"):
                    raise ValueError("请选择 JPG 或 PNG 封面")
                params = parse_qs(url.query)
                _, _, folder = resolve_entry_folder(self.server.pool, params.get("entryId", [""])[0])
                if not folder.is_relative_to(self.server.pool):
                    raise ValueError("无效的作品路径")
                length = int(self.headers.get("Content-Length") or "0")
                if not 0 < length <= 20 * 1024 * 1024:
                    raise ValueError("请选择 20 MB 以内的封面")
                overwrite = params.get("overwrite", ["0"])[0] in ("1", "true")
                filename = import_cover(folder, params.get("slot", [""])[0], self.rfile.read(length), overwrite=overwrite)
                self.reply_json(200, {"name": filename, "overwritten": overwrite})
                return
            body = self.read_json_body()

            if url.path in ("/api/analytics/update", "/api/analytics/schedule"):
                if self.headers.get_content_type() != "application/json" or not isinstance(body, dict):
                    raise ValueError("请使用 JSON 请求")
                self._require_workbench()
                if url.path.endswith("/schedule"):
                    if type(body.get("enabled")) is not bool:
                        raise ValueError("请选择是否自动更新")
                    with RUN_LOCK:
                        accounts = collection_accounts(self.server.pool) if body["enabled"] else {}
                        set_plan(collection_dir(self.server.pool), accounts)
                    self.reply_json(200, {"enabled": bool(accounts)})
                else:
                    rec = start_collection(self.server.pool, body.get("account", ""))
                    self.reply_json(202, {"id": rec["id"], "status": rec["status"]})
            elif url.path in ("/api/workbench/clients", "/api/workbench/video", "/api/workbench/draft"):
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("请使用 JSON 请求")
                if url.path == "/api/workbench/clients":
                    data = {"clients": list_wechat_clients(self.server.pool)}
                elif url.path == "/api/workbench/draft":
                    data = generate_comment(self.server.pool, body)
                else:
                    if not isinstance(body, dict):
                        raise ValueError("请选择微信窗口")
                    _, job = prepare_interaction(self.server.pool, {**body, "action": "inspect"})
                    data = read_interaction(self.server.pool, job)
                self.reply_json(200, data)
            elif url.path == "/api/workbench/interact":
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("请使用 JSON 请求")
                wb_dir, _ = self._require_workbench()
                meta, job = prepare_interaction(self.server.pool, body)
                if job["action"] == "inspect":
                    raise ValueError("请使用视频读取接口")
                meta["id"] = "interaction-" + secrets.token_hex(8)
                script = wb_dir / "interact.mjs"
                if not script.is_file():
                    raise ValueError("缺少视频号互动脚本")
                if job["action"] in ("login", "check", "send"):
                    job["chrome"] = find_chrome_exe()
                    if not job["chrome"] or not (wb_dir / "node_modules/playwright-core/package.json").is_file():
                        raise ValueError("需要本机 Chrome 和媒体工作台中的 playwright-core")
                rec = launch_node_run(self.server.pool, meta, [str(script)],
                                      wb_dir / "logs" / (meta["id"] + ".log"), job)
                self.reply_json(202, {"id": rec["id"], "status": rec["status"]})

            elif url.path == "/api/workbench/account-groups":
                self.reply_json(200, save_account_groups(self.server.pool, body))
            elif url.path == "/api/workbench/wechat-account":
                if self.headers.get_content_type() != "application/json" or not isinstance(body,dict):
                    raise ValueError("请填写视频号账号")
                wb_dir, _ = self._require_workbench()
                self.reply_json(200,save_wechat_account(wb_dir,body))
            elif url.path == "/api/workbench/login":
                if self.headers.get_content_type() != "application/json" or body != {}:
                    raise ValueError("登录仅支持打开视频号发布页")
                wb_dir, _ = self._require_workbench()
                open_wechat_publish_page(wb_dir)
                self.reply_json(200, {"ok": True})

            elif url.path == "/api/workbench/switch-account":
                if self.headers.get_content_type() != "application/json" or not isinstance(body, dict):
                    raise ValueError("请选择目标视频号")
                wb_dir, _ = self._require_workbench()
                account = body.get("account")
                if not isinstance(account, str) or account not in load_wechat_accounts(wb_dir):
                    raise ValueError("请选择已登记的视频号")
                script = wb_dir / "tools" / "sph" / "select-account.mjs"
                if not script.is_file():
                    raise ValueError("缺少视频号换号工具")
                open_wechat_publish_page(wb_dir, switching=True)
                port_file = wb_dir / ".browser" / "persist-sph-5" / "DevToolsActivePort"
                run_id = "wx-switch-" + secrets.token_hex(8)
                meta = {"id": run_id, "action": "wechat-switch", "account": account, "title": "切换视频号"}
                rec = launch_node_run(self.server.pool, meta, [str(script), str(port_file), "--switch", account],
                                      wb_dir / "logs" / (run_id + ".log"))
                self.reply_json(202, {"id": rec["id"], "status": rec["status"]})

            elif url.path == "/api/workbench/read-accounts":
                check_wechat_window()
                wb_dir, engine = self._require_workbench()
                run_id = "acct-" + datetime.now(BEIJING).strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
                meta = {"id": run_id, "action": "read-accounts", "title": "从微信读取视频号账号"}
                rec = launch_via_bridge(wb_dir, meta, {"action": "read-accounts"})
                if not rec:
                    log_file = wb_dir / "logs" / f"console-{run_id}.log"
                    log_file.parent.mkdir(parents=True, exist_ok=True)
                    rec = launch_workbench_run(
                        self.server.pool,
                        wb_dir,
                        meta,
                        ["-File", str(engine), "-NoPause", "-ReadAccounts", "-LogFile", str(log_file)],
                        log_file,
                    )
                self.reply_json(202, {"id": rec["id"], "status": rec["status"], "viaBridge": bool(rec.get("bridgeRunId"))})

            elif url.path == "/api/workbench/publish":
                check_wechat_window()
                wb_dir, engine = self._require_workbench()
                entry_id = str(body.get("entryId") or "").strip()
                account = str(body.get("account") or "").strip()
                mode = str(body.get("mode") or "publish").strip()
                schedule = str(body.get("schedule") or "").strip()
                video_file = str(body.get("videoFile") or "").strip()
                dry_run = bool(body.get("dryRun"))
                force_account = bool(body.get("forceAccount"))
                declare_original = body.get("declareOriginal", True) is not False
                if mode not in {"publish", "draft"}:
                    raise ValueError("不支持的发布模式")
                if schedule and not SCHEDULE_RE.match(schedule):
                    raise ValueError("定时格式需为 YYYY-MM-DD HH:MM，例如 2026-12-14 09:00")
                if mode == "draft":
                    schedule = ""

                keep_wechat_open = bool(
                    body.get("keepWechatOpen") is True and schedule and mode == "publish" and not dry_run
                )
                run_id = "pub-" + datetime.now(BEIJING).strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
                batch_root, _, video_name = prepare_workbench_batch(
                    self.server.pool, wb_dir, entry_id, account, schedule, run_id, video_file, force_account
                )
                meta = {
                    "id": run_id,
                    "action": "publish",
                    "entryId": entry_id,
                    "title": f"{entry_id.split('/')[-1]} ({video_name})",
                    "account": account,
                    "mode": mode,
                    "schedule": schedule,
                    "dryRun": dry_run,
                }
                rec = launch_via_bridge(
                    wb_dir,
                    meta,
                    {
                        "action": "publish",
                        "batchRoot": str(batch_root),
                        "onlyAccounts": account,
                        "mode": mode,
                        "dryRun": dry_run,
                        "allPublish": mode != "draft",
                        "skipCollect": True,
                        "switchInSession": True,
                        "keepBrowser": keep_wechat_open,
                        "declareOriginal": declare_original,
                    },
                )
                if not rec:
                    log_file = wb_dir / "logs" / f"console-{run_id}.log"
                    log_file.parent.mkdir(parents=True, exist_ok=True)
                    ps_args = [
                        "-File", str(engine),
                        "-NoPause",
                        "-BatchRoot", str(batch_root),
                        "-OnlyAccounts", account,
                        "-SkipCollect",
                        "-SwitchInSession",
                        "-LogFile", str(log_file),
                    ]
                    if mode == "draft":
                        ps_args.extend(["-Mode", "draft"])
                    else:
                        ps_args.append("-AllPublish")
                    if dry_run:
                        ps_args.append("-DryRun")
                    else:
                        ps_args.append("-Yes")
                    if keep_wechat_open:
                        ps_args.append("-KeepBrowser")
                    if not declare_original:
                        ps_args.append("-NoOriginal")
                    rec = launch_workbench_run(self.server.pool, wb_dir, meta, ps_args, log_file)
                self.reply_json(202, {"id": rec["id"], "status": rec["status"], "viaBridge": bool(rec.get("bridgeRunId"))})

            elif url.path == "/api/workbench/open-gui":
                wb_dir, _ = self._require_workbench()
                exe = wb_dir / "启动控制台.exe"
                if not exe.is_file():
                    raise ValueError("未找到 媒体工作台/启动控制台.exe")
                os.startfile(str(exe))
                self.reply_json(200, {"ok": True})

            elif url.path in ("/api/douyin/login", "/api/douyin/collect"):
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("请使用 JSON 请求")
                account_key = str(body.get("accountKey") or "").strip()
                if account_key not in DOUYIN_ACCOUNTS:
                    raise ValueError("不支持的抖音账号标识")
                chrome_exe = find_chrome_exe()
                if not chrome_exe:
                    raise ValueError("未找到本机 Google Chrome")
                profile_dir = douyin_profiles_dir() / account_key
                collect = url.path.endswith("/collect")
                action = "collect" if collect else "login"
                label = DOUYIN_ACCOUNTS[account_key]["label"]
                args = [str(HERE / "douyin_chrome.mjs"), action, account_key, str(profile_dir), chrome_exe]
                if collect:
                    folder = workbench_dir(self.server.pool) / "workspace" / ".data" / "douyin" / account_key
                    args.extend([label, str(folder)])
                run_id = "dy-" + action + "-" + datetime.now(BEIJING).strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
                log_file = douyin_profiles_dir() / "logs" / f"{run_id}.log"
                rec = launch_node_run(
                    self.server.pool,
                    {
                        "id": run_id,
                        "action": "collect" if collect else "douyin-login",
                        "title": ("采集 " if collect else "登录 ") + label,
                        "account": label,
                    },
                    args,
                    log_file,
                )
                self.reply_json(202, {"id": rec["id"], "status": rec["status"]})

            elif url.path == "/api/douyin/publish":
                entry_id = str(body.get("entryId") or "").strip()
                account_key = str(body.get("accountKey") or "").strip()
                schedule = str(body.get("schedule") or "").strip()
                video_file = str(body.get("videoFile") or "").strip()
                ai_decl = bool(body.get("aiDeclaration", True))
                strict_ai = bool(body.get("strictAiDeclaration", True))
                dry_run = bool(body.get("dryRun"))
                if account_key not in DOUYIN_ACCOUNTS:
                    raise ValueError("请选择已配置的目标抖音账号")
                if schedule and not SCHEDULE_RE.match(schedule):
                    raise ValueError("定时格式需为 YYYY-MM-DD HH:MM，例如 2026-12-14 09:00")
                chrome_exe = find_chrome_exe()
                if not chrome_exe:
                    raise ValueError("未找到本机 Google Chrome")

                state, name, folder = resolve_entry_folder(self.server.pool, entry_id)
                rows, _ = read_ledger(self.server.pool)
                row = rows.get(name, {})
                acct_label = DOUYIN_ACCOUNTS[account_key]["label"]
                if "不发布" in (row.get(acct_label) or ""):
                    raise ValueError(f"台账已标记该作品在「{acct_label}」为不发布，已拦截防止误发")

                files = [p for p in folder.iterdir() if p.is_file() and p.resolve().is_relative_to(self.server.pool)]
                videos = sorted((p for p in files if p.suffix.lower() in VIDEO_TYPES), key=lambda p: p.stat().st_mtime, reverse=True)
                chosen_video = pick_video(videos, video_file)
                covers = require_covers(files)
                if "coverHashes" in body and body["coverHashes"] != {key: meta["sha256"] for key, (_, meta) in covers.items()}:
                    raise ValueError("封面与工作台预览不一致，请刷新后重新核对")
                copy_file = next((p for p in files if "发布文案" in p.stem and p.suffix.lower() in {".txt", ".md"}), None)
                if not copy_file:
                    raise ValueError("该作品目录缺少 发布文案.txt / .md")

                parsed = parse_copy(read_text(copy_file), name.replace("_", " "))
                if len(parsed["title"]) > MAX_TITLE_LEN:
                    raise ValueError(f"发布标题必须小于 30 字（含字符标点，当前 {len(parsed['title'])} 字），请精简文案后再发布")
                if parsed["scope"] and f"{acct_label} 不发布" in parsed["scope"]:
                    raise ValueError(f"文案范围说明已标记「{acct_label} 不发布」，已拦截防止误发")

                run_id = "dy-pub-" + datetime.now(BEIJING).strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
                jobs_dir = douyin_profiles_dir() / "jobs"
                jobs_dir.mkdir(parents=True, exist_ok=True)
                job_file = jobs_dir / f"{run_id}.json"
                job_payload = {
                    "accountKey": account_key,
                    "submissionGuard": str(submission_guard(self.server.pool, name, acct_label)),
                    "expectedLabel": acct_label,
                    "profileDir": str(douyin_profiles_dir() / account_key),
                    "chromeExe": chrome_exe,
                    "videoPath": str(chosen_video),
                    "cover34Path": str(covers["34"][0]),
                    "cover43Path": str(covers["43"][0]) if "43" in covers else None,
                    "coverHashes": {key: meta["sha256"] for key, (_, meta) in covers.items()},
                    "title": parsed["title"],
                    "desc": parsed["body"],
                    "tags": parsed["tags"],
                    "schedule": schedule,
                    "aiDeclaration": ai_decl,
                    "strictAiDeclaration": strict_ai,
                    "dryRun": dry_run,
                }
                job_file.write_text(json.dumps(job_payload, ensure_ascii=False, indent=2), encoding="utf-8")
                log_file = douyin_profiles_dir() / "logs" / f"{run_id}.log"
                rec = launch_node_run(
                    self.server.pool,
                    {
                        "id": run_id,
                        "action": "douyin-publish",
                        "entryId": entry_id,
                        "title": f"{name} ({chosen_video.name})",
                        "account": acct_label,
                        "mode": "schedule" if schedule else "publish",
                        "schedule": schedule,
                        "dryRun": dry_run,
                    },
                    [str(HERE / "douyin_chrome.mjs"), "publish", str(job_file)],
                    log_file,
                )
                self.reply_json(202, {"id": rec["id"], "status": rec["status"]})

            elif url.path == "/api/entry/tier":
                self.reply_json(200, assign_entry_tier(self.server.pool, body))
            elif url.path == "/api/entry/status":
                entry_id = str(body.get("entryId") or "").strip()
                updates = {}
                for col in (*ACCOUNTS, "备注"):
                    if col in body and body[col] is not None:
                        updates[col] = str(body[col]).strip()
                if not updates:
                    raise ValueError("未提供需要更新的台账字段")
                title = str(body.get("title") or "").strip() or None
                with LEDGER_LOCK:
                    state, name, _ = resolve_entry_folder(self.server.pool, entry_id)
                    update_ledger_row(self.server.pool, name, updates=updates, new_state=state, title=title)
                self.reply_json(200, {"ok": True, "entryId": entry_id})

            elif url.path == "/api/entry/copy":
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("请使用 JSON 请求")
                entry_id = str(body.get("entryId") or "").strip()
                result = save_entry_copy(
                    self.server.pool,
                    entry_id,
                    body,
                    resolve_folder_fn=resolve_entry_folder,
                    read_text_fn=read_text,
                    parse_copy_fn=parse_copy,
                    update_ledger_fn=update_ledger_row,
                    max_title_len=MAX_TITLE_LEN,
                )
                self.reply_json(200, result)

            elif url.path == "/api/entry/settle-overdue":
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("请使用 JSON 请求")
                with LEDGER_LOCK:
                    result = settle_overdue_entries(
                        self.server.pool,
                        body,
                        snapshot_fn=get_snapshot,
                        read_ledger_fn=read_ledger,
                        update_ledger_fn=update_ledger_row,
                        all_published_fn=all_targets_published,
                        move_state_fn=move_entry_state,
                    )
                self.reply_json(200, result)

            elif url.path == "/api/workbench/collect":
                check_wechat_window()
                wb_dir, engine = self._require_workbench()
                accounts_arg = str(body.get("accounts") or "").strip()
                configured = load_wechat_accounts(wb_dir)
                names = list(dict.fromkeys(n.strip() for n in accounts_arg.split(","))) if accounts_arg else configured
                if not names or any(n not in configured or "," in n or not n for n in names):
                    raise ValueError("请选择已配置的视频号账号")
                accounts_arg = ",".join(names)
                run_id = "collect-" + datetime.now(BEIJING).strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
                meta = {
                    "id": run_id,
                    "action": "collect",
                    "entryId": "",
                    "title": f"采集视频号复盘数据 ({accounts_arg})",
                    "account": accounts_arg,
                    "mode": "collect",
                    "schedule": "",
                    "dryRun": False,
                }
                rec = launch_via_bridge(
                    wb_dir,
                    meta,
                    {
                        "action": "collect",
                        "accounts": accounts_arg,
                        "switchInSession": True,
                    },
                )
                if not rec:
                    log_file = wb_dir / "logs" / f"console-{run_id}.log"
                    log_file.parent.mkdir(parents=True, exist_ok=True)
                    ps_args = [
                        "-File", str(engine),
                        "-NoPause",
                        "-CollectOnly",
                        "-Yes",
                        "-Accounts", accounts_arg,
                        "-SwitchInSession",
                        "-LogFile", str(log_file),
                    ]
                    rec = launch_workbench_run(self.server.pool, wb_dir, meta, ps_args, log_file)
                self.reply_json(202, {"id": rec["id"], "status": rec["status"], "viaBridge": bool(rec.get("bridgeRunId"))})

            elif url.path == "/api/entry/move":
                entry_id = str(body.get("entryId") or "").strip()
                target_state = str(body.get("targetState") or "").strip()
                new_id = move_entry_state(self.server.pool, entry_id, target_state)
                self.reply_json(200, {"ok": True, "entryId": new_id})

            elif url.path == "/api/run/cancel":
                cancelled = cancel_active_run()
                self.reply_json(200, {"ok": cancelled})

            elif url.path == "/api/maintenance/cleanup":
                wb_dir = workbench_dir(self.server.pool)
                result = prune_console_batches(wb_dir, keep=3)
                self.reply_json(200, {"ok": True, **result})

            else:
                self.send_error(404)
        except RuntimeError as exc:
            self.reply_json(409, {"error": str(exc)})
        except (ValueError, OSError) as exc:
            self.reply_json(400, {"error": str(exc)})

    def send_media(self, query):
        state, entry, name = (query.get(key, [""])[0] for key in ("state", "entry", "file"))
        if state not in STATES or not name or any(
            value in {".", ".."} or re.search(r"[/\\:]", value) for value in (entry, name)
        ):
            self.send_error(404)
            return
        base = (self.server.pool / state).resolve()
        path = (base / entry / name).resolve()
        if not path.is_relative_to(base) or not path.is_relative_to(self.server.pool) or not path.is_file() or path.suffix.lower() not in VIDEO_TYPES | IMAGE_TYPES:
            self.send_error(404)
            return
        total = path.stat().st_size
        low, high = 0, total - 1
        requested = self.headers.get("Range")
        if requested:
            match = re.fullmatch(r"bytes=(\d*)-(\d*)", requested)
            if not match or not any(match.groups()):
                self.send_error(416)
                return
            start, end = match.groups()
            low = int(start) if start else max(0, total - int(end))
            high = min(high, int(end)) if start and end else high
            if low > high:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{total}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        size = high - low + 1
        self.send_response(206 if requested else 200)
        self.send_header("Content-Type", mimetypes.guess_type(path)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(size))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        if requested:
            self.send_header("Content-Range", f"bytes {low}-{high}/{total}")
        self.end_headers()
        with path.open("rb") as video:
            if not requested:
                shutil.copyfileobj(video, self.wfile)
                return
            video.seek(low)
            while size:
                data = video.read(min(128 * 1024, size))
                if not data:
                    break
                self.wfile.write(data)
                size -= len(data)


class PanelServer(ThreadingHTTPServer):
    # Windows 上复用活动监听端口会导致两个进程争用同一地址。
    allow_reuse_address = False
    next_archive_check = 0

    def service_actions(self):
        # 独立于页面刷新。启动时补齐离线期间的排期，随后定期检查、重试。
        if monotonic() < self.next_archive_check:
            return
        self.next_archive_check = monotonic() + 10
        try:
            if read_plan(collection_dir(self.pool)).get("next", float("inf")) <= time():
                start_collection(self.pool, scheduled=True)
        except (OSError, RuntimeError, ValueError):
            pass
        try:
            self.archive_errors = auto_settle_schedules(self.pool)
        except (OSError, ValueError) as exc:
            self.archive_errors = [f"暂时无法处理到期排期，将稍后重试：{exc}"]


def main():
    parser = ArgumentParser()
    parser.add_argument("--pool", type=Path, default=HERE.parent)
    parser.add_argument("--port", type=int, default=38180)
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()
    # 保留旧服务的任务，只复用支持登录发布页的版本。
    ports = (38180, 38181, 38182) if args.open and args.port == 38180 else (args.port,)
    for port in ports:
        address = f"http://127.0.0.1:{port}"
        try:
            server = PanelServer(("127.0.0.1", port), Panel)
            break
        except OSError:
            if not args.open:
                return
            try:
                with build_opener(ProxyHandler({})).open(address + "/api/pool", timeout=5) as response:
                    existing = json.load(response)
                if "entries" in existing and existing.get("wechatSwitch") and existing.get("requiredCovers") == ["34"]:
                    webbrowser.open(address)
                    return
            except (OSError, ValueError):
                pass
    else:
        return
    server.pool = args.pool.resolve()
    server.allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    server.service_actions()
    if args.open:
        Timer(0.15, webbrowser.open, [address]).start()
    with server:
        server.serve_forever()


if __name__ == "__main__":
    main()
