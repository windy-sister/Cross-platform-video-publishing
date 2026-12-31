"""Modular feature extensions for the publishing workbench:
- Inline copy editing & atomic persistence
- Overdue scheduled-post detection & batch settlement/auto-archive
- Analytics summary & embedded dashboard asset serving
"""

from datetime import datetime, timedelta, timezone
import json
import mimetypes
import os
from pathlib import Path
import re
import sqlite3
from contextlib import closing

BEIJING = timezone(timedelta(hours=8))
ANALYTICS_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'sha256-lwax6d5KofPnrHCycL5syZMBU8BhE57gxCgBPiBgCiA='; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'"
)
ANALYTICS_ALLOWED_EXTS = {".html", ".css", ".js", ".mjs", ".json", ".svg", ".png", ".ico"}


def format_standard_copy(title, short_title="", body="", comment="", tags_text="", scope=""):
    blocks = [f"发布标题\n{title.strip()}"]
    if short_title and short_title.strip():
        blocks.append(f"视频号短标题\n{short_title.strip()}")
    blocks.append(f"简介\n{body.strip()}")
    if comment and comment.strip():
        blocks.append(f"评论区问题\n{comment.strip()}")
    if tags_text and tags_text.strip():
        tokens = [t if t.startswith("#") else f"#{t}" for t in re.split(r"[\s,，]+", tags_text.strip()) if t]
        if tokens:
            blocks.append("话题\n" + " ".join(tokens))
    if scope and scope.strip():
        blocks.append(f"指定发布范围\n{scope.strip()}")
    return "\n\n".join(blocks) + "\n"


def save_entry_copy(
    root: Path,
    entry_id: str,
    payload: dict,
    *,
    resolve_folder_fn,
    read_text_fn,
    parse_copy_fn,
    update_ledger_fn,
    max_title_len: int = 29,
):
    """Validate and atomically save 发布文案.txt for an existing pool entry."""
    state, name, folder = resolve_folder_fn(root, entry_id)
    files = [p for p in folder.iterdir() if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root)]
    existing_copy = next((p for p in files if "发布文案" in p.stem and p.suffix.lower() in {".txt", ".md"}), None)
    old_raw = read_text_fn(existing_copy) if existing_copy else ""
    old_parsed = parse_copy_fn(old_raw, name.replace("_", " ")) if old_raw else {}

    raw_override = str(payload.get("copyText") or "").strip()
    if raw_override:
        next_text = raw_override + "\n"
    else:
        title = str(payload.get("title") or "").strip()
        short_title = str(payload.get("shortTitle") or "").strip()
        body = str(payload.get("body") or "").strip()
        comment = str(payload.get("comment") if "comment" in payload else old_parsed.get("comment", "") or "").strip()
        tags = str(payload.get("tags") if "tags" in payload else old_parsed.get("tagsText", "") or "").strip()
        scope = str(payload.get("scope") if "scope" in payload else old_parsed.get("scope", "") or "").strip()

        if not title:
            raise ValueError("请填写发布标题")
        if len(title) > max_title_len:
            raise ValueError(f"发布标题必须小于 30 字（含标点，当前 {len(title)} 字）")
        if short_title and len(short_title) > 16:
            raise ValueError(f"视频号短标题请控制在 16 字以内（当前 {len(short_title)} 字）")
        if not body:
            raise ValueError("请填写发布文案（简介正文）")
        next_text = format_standard_copy(title, short_title, body, comment, tags, scope)

    parsed = parse_copy_fn(next_text, name.replace("_", " "))
    if not parsed.get("title"):
        raise ValueError("未识别到有效的发布标题")
    if len(parsed["title"]) > max_title_len:
        raise ValueError(f"发布标题必须小于 30 字（含标点，当前 {len(parsed['title'])} 字）")
    if not parsed.get("body"):
        raise ValueError("未识别到有效的简介正文")

    target = existing_copy if (existing_copy and existing_copy.suffix.lower() == ".txt") else (folder / "发布文案.txt")
    tmp = folder / f".copy-{os.getpid()}.tmp"
    try:
        tmp.write_text(next_text, encoding="utf-8")
        os.replace(tmp, target)
        if existing_copy and existing_copy != target and existing_copy.exists():
            existing_copy.unlink(missing_ok=True)
    finally:
        tmp.unlink(missing_ok=True)

    update_ledger_fn(root, name, updates={"作品": parsed["title"]}, new_state=state, title=parsed["title"])
    return {
        "ok": True,
        "entryId": f"{state}/{name}",
        "title": parsed["title"],
        "copy": next_text,
        "parsedCopy": parsed,
    }


def detect_overdue_schedules(entries, now: datetime, date_re, grace_minutes: int = 15):
    """Find scheduled accounts whose target Beijing timestamp has already passed."""
    cutoff = now - timedelta(minutes=grace_minutes)
    overdue = []
    for entry in entries:
        entry_overdue = []
        if entry.get("state") == "已经发布":
            entry["overdueAccounts"] = []
            continue
        for acct in entry.get("accounts", []):
            status = str(acct.get("status") or "")
            if "已排期" not in status or "待核验" in status or "不发布" in status:
                continue
            match = date_re.search(status)
            if not match:
                continue
            try:
                at = datetime.fromisoformat(match.group()).replace(tzinfo=BEIJING)
            except ValueError:
                continue
            if at <= cutoff:
                item = {
                    "id": entry["id"],
                    "name": entry["name"],
                    "state": entry["state"],
                    "title": entry["title"],
                    "account": acct["name"],
                    "at": match.group(),
                    "status": status,
                }
                entry_overdue.append({"name": acct["name"], "at": match.group()})
                overdue.append(item)
        entry["overdueAccounts"] = entry_overdue
    overdue.sort(key=lambda x: x["at"])
    return overdue


def settle_overdue_entries(
    root: Path,
    payload: dict,
    *,
    snapshot_fn,
    read_ledger_fn,
    update_ledger_fn,
    all_published_fn,
    move_state_fn,
):
    """Convert overdue 已排期 records into 已发布 and optionally auto-archive completed entries."""
    requested_ids = payload.get("entryIds")
    filter_ids = set(requested_ids) if isinstance(requested_ids, list) and requested_ids else None
    auto_archive = payload.get("autoArchive", True) is not False

    snap = snapshot_fn(root)
    overdue_items = snap.get("overdue") or []
    if filter_ids is not None:
        overdue_items = [item for item in overdue_items if item["id"] in filter_ids]

    by_entry = {}
    for item in overdue_items:
        by_entry.setdefault(item["id"], []).append(item)

    settled_accounts = 0
    updated_entries = []
    archived_entries = []

    for entry_id, items in by_entry.items():
        first = items[0]
        name = first["name"]
        state = first["state"]
        updates = {}
        for item in items:
            old_status = item["status"]
            new_status = old_status.replace("已排期", "已发布", 1)
            if "到点" not in new_status:
                new_status = f"{new_status}（定时已到点）"
            updates[item["account"]] = new_status
            settled_accounts += 1
        update_ledger_fn(root, name, updates=updates, new_state=state, title=first["title"])
        updated_entries.append(entry_id)

        if auto_archive and state != "已经发布":
            rows, _ = read_ledger_fn(root)
            row = rows.get(name, {})
            if row and all_published_fn(row):
                try:
                    new_id = move_state_fn(root, f"{state}/{name}", "已经发布")
                    archived_entries.append(new_id)
                except (OSError, ValueError):
                    pass

    return {
        "ok": True,
        "settled": settled_accounts,
        "updatedEntries": updated_entries,
        "archivedEntries": archived_entries,
    }


def _extract_dashboard_json(raw_js: str):
    start = raw_js.find("{")
    end = raw_js.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        return json.loads(raw_js[start : end + 1])
    except ValueError:
        return None


def _format_generated_at(raw_ts: str) -> str:
    s = str(raw_ts or "").strip()
    if not s:
        return ""
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is not None:
            dt = dt.astimezone(BEIJING)
        return dt.strftime("%Y-%m-%d %H:%M")
    except ValueError:
        return s


def insight_rows(root, platform, key, label):
    file = root / "insights.sqlite"
    if not file.is_file() or file.is_symlink():
        return None
    account = json.dumps([platform, key, label], ensure_ascii=False, separators=(",", ":"))
    try:
        with closing(sqlite3.connect(file.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
            db.execute("BEGIN")
            row = db.execute("SELECT updated,finished FROM accounts WHERE account=?", (account,)).fetchone()
            if not row:
                return None
            works = [json.loads(body) for body, in db.execute("SELECT body FROM works WHERE account=? ORDER BY rowid", (account,))]
            history = []
            previous = None
            for date, *values in reversed(db.execute(
                    "SELECT day,plays,interactions,follows FROM daily WHERE account=? ORDER BY day DESC LIMIT 32",
                    (account,)).fetchall()):
                day = datetime.fromisoformat(date)
                if previous and day - previous[0] == timedelta(days=1):
                    history.append({"date": date, **{name: value - before if value is not None and before is not None else None
                        for name, value, before in zip(("plays", "interactions", "follows"), values, previous[1])}})
                previous = (day, values)
            return {"account": {"finder": label, "label": label}, "insightsVersion": 2, "works": works,
                    "updated": row[0] / 1000, "incomplete": not row[1], "history": history}
    except (sqlite3.Error, ValueError, OSError, TypeError):
        return None


def read_account_videos(wb_dir, wechat, douyin):
    """每个已配置账号只读最近一次采集，不混入公开样本、历史快照或本地台账。"""
    root = wb_dir / "workspace" / ".data"
    now = datetime.now(BEIJING).strftime("%Y-%m-%d %H:%M")
    accounts = []
    for name in wechat:
        slug = re.sub(r'[\\/:*?"<>|\s]+', '_', name)[:60]
        if slug not in (".", "..", ""):
            accounts.append(("wechat", name, name, (root / "sph" / slug).glob("????-??-??/data.json")))
    for key, config in douyin.items():
        accounts.append(("douyin", key, config["label"], [root / "douyin" / key / "data.json"]))
    result = []
    for platform, key, label, files in accounts:
        record = {"platform": platform, "key": key, "name": label, "works": [], "updated": ""}
        result.append(record)
        saved = insight_rows(root, platform, key, label)
        if saved:
            record.update(history=saved["history"], incomplete=saved["incomplete"])
        sources = sorted(files, reverse=True)
        if saved:
            sources.insert(0, None)
        for file in sources:
            if file is not None and (not file.is_file() or not file.resolve().is_relative_to(root.resolve())):
                continue
            try:
                data = saved if file is None else json.loads(file.read_text(encoding="utf-8-sig"))
                if not isinstance(data, dict) or not isinstance(data.get("works"), list):
                    continue
                owner = data.get("account")
                if not isinstance(owner, dict) or owner.get("finder" if platform == "wechat" else "label") != label:
                    continue
                captured = set(data["capturedIds"]) if isinstance(data.get("capturedIds"), list) else None
                # 旧版快照把定时作品的上传时间当成了发布时间。
                scheduled = {}
                if file is not None and captured is None and platform == "wechat":
                    raw = file.with_name("post_list.raw.json")
                    if raw.is_file() and not raw.is_symlink():
                        try:
                            posts = json.loads(raw.read_text(encoding="utf-8")).get("data", {}).get("list", [])
                            for post in posts:
                                if post.get("handleStatus") == 2 and post.get("effectiveTime"):
                                    scheduled[str(post.get("exportId") or post.get("objectId"))] = datetime.fromtimestamp(
                                        int(post["effectiveTime"]), BEIJING).strftime("%Y-%m-%d %H:%M")
                        except (AttributeError, TypeError, ValueError, OverflowError, OSError):
                            pass
                works, seen = [], set()
                for item in data["works"]:
                    if not isinstance(item, dict):
                        continue
                    wid = str(item.get("id") or "")
                    if (wid and wid in seen) or (captured is not None and wid not in captured):
                        continue
                    seen.add(wid)
                    date = scheduled.get(wid) or str(item.get("date") or "")[:16]
                    status = "已定时" if item.get("scheduled") or wid in scheduled else str(item.get("status") or "未知")
                    work = {"title": str(item.get("desc") or item.get("title") or "未命名作品")[:300],
                            "date": date, "status": status,
                            "published": status in ("正常", "已发布", "已发表", "发布成功", "1", "仅自己可见") and (not date or date <= now)}
                    for metric in ("plays", "likes", "comments", "forwards", "favs", "completion", "avgTime",
                                   "followGain", "fastFlip", "play3s", "play5s", "bounce2s"):
                        value = item.get(metric)
                        valid = type(value) in (int, float) and 0 <= value < 1e16
                        if metric in ("completion", "play3s", "fastFlip", "play5s", "bounce2s") and valid:
                            valid = value <= 100
                        if platform == "wechat" and not data.get("insightsVersion") and value == 0 and metric in ("completion", "avgTime", "fastFlip"):
                            valid = False  # 早期采集器把未返回的指标写成了 0
                        work[metric] = value if valid else None
                    parts = [work[k] for k in ("likes", "comments", "forwards", "favs")]
                    work["interaction"] = (100 * sum(parts) / work["plays"]
                                           if work["plays"] and None not in parts else None)
                    work["play3sSource"] = "留存曲线" if item.get("play3sSource") == "retention" else "平台指标"
                    threads = item.get("threads")
                    work["threads"] = []
                    if isinstance(threads, list):
                        texts = {str(c["id"]): c["text"][:160] for c in threads
                                 if isinstance(c, dict) and c.get("id") and isinstance(c.get("text"), str)}
                        for comment in threads:
                            if not isinstance(comment, dict) or not isinstance(comment.get("text"), str):
                                continue
                            likes = comment.get("likes")
                            work["threads"].append({"text": comment["text"][:8000],
                                "mine": comment.get("mine") is True,
                                "author": str(comment.get("author") or "")[:100],
                                "replyText": texts.get(str(comment.get("replyTo") or ""), ""),
                                "date": str(comment.get("date") or "")[:16],
                                "likes": likes if type(likes) is int and likes >= 0 else None})
                    work["commentsComplete"] = item.get("commentsComplete") is True
                    works.append(work)
                record["commentState"] = "partial" if any(w["comments"] and not w["commentsComplete"] for w in works) else "complete"
                stamp = saved["updated"] if file is None else file.stat().st_mtime
                record.update(works=works, updated=datetime.fromtimestamp(stamp, BEIJING).strftime("%Y-%m-%d %H:%M"))
                break
            except (OSError, ValueError, TypeError):
                continue
    return {"accounts": result, "today": now[:10]}


def read_analytics_summary(wb_dir: Path):
    """Read summary KPIs from 媒体工作台/workspace/可视化看板/data.js if present."""
    board_dir = wb_dir / "workspace" / "可视化看板"
    data_js = board_dir / "data.js"
    index_html = board_dir / "index.html"
    installed = index_html.is_file()
    summary = {
        "installed": installed,
        "hasData": False,
        "dashboardUrl": "/analytics/" if installed else "",
        "generatedAt": "",
        "accountCount": 0,
        "workCount": 0,
        "douyinWorkCount": 0,
        "totalPlays": 0,
        "totalLikes": 0,
        "accounts": [],
    }
    if not data_js.is_file():
        return summary
    try:
        raw = data_js.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return summary
    parsed = _extract_dashboard_json(raw)
    if not isinstance(parsed, dict):
        return summary

    accounts = parsed.get("accounts") if isinstance(parsed.get("accounts"), list) else []
    flat_works = parsed.get("works") if isinstance(parsed.get("works"), list) else []
    nested_works = [w for a in accounts if isinstance(a, dict) for w in (a.get("works") or []) if isinstance(w, dict)]
    works = flat_works if flat_works else nested_works
    dy_works = (
        parsed.get("douyinWorks")
        if isinstance(parsed.get("douyinWorks"), list)
        else (parsed.get("douyin") if isinstance(parsed.get("douyin"), list) else [])
    )

    total_plays = 0
    total_likes = 0
    for w in works:
        if isinstance(w, dict):
            total_plays += int(w.get("play") or w.get("plays") or w.get("readCount") or 0)
            total_likes += int(w.get("like") or w.get("likes") or w.get("likeCount") or 0)

    summary.update(
        hasData=bool(accounts or works or dy_works),
        generatedAt=_format_generated_at(parsed.get("generatedAt") or parsed.get("updatedAt") or ""),
        accountCount=len(accounts),
        workCount=len(works),
        douyinWorkCount=len(dy_works),
        totalPlays=total_plays,
        totalLikes=total_likes,
        accounts=[
            {
                "name": str(a.get("name") or a.get("nickname") or ""),
                "works": int(a.get("workCount") or a.get("count") or len(a.get("works") or [])),
                "plays": int(
                    a.get("totalPlay")
                    or a.get("plays")
                    or sum(int(w.get("plays") or w.get("play") or 0) for w in (a.get("works") or []) if isinstance(w, dict))
                ),
            }
            for a in accounts
            if isinstance(a, dict)
        ][:12],
    )
    return summary


def serve_analytics_asset(wb_dir: Path, url_path: str):
    """Resolve and read a static asset from 媒体工作台/workspace/可视化看板/ safely."""
    board_dir = (wb_dir / "workspace" / "可视化看板").resolve()
    if not board_dir.is_dir():
        return None
    rel = url_path[len("/analytics") :].lstrip("/")
    if not rel:
        rel = "index.html"
    candidate = (board_dir / rel).resolve()
    if not candidate.is_relative_to(board_dir) or candidate.is_symlink():
        return None
    if not candidate.is_file():
        if rel == "data.js":
            empty_js = (
                b"window.DATA = {generatedAt:'', meta:{accountCount:0,workCount:0}, accounts:[], douyin:[]};\n"
                b"window.DASHBOARD_DATA = window.DATA;\n"
            )
            return empty_js, "application/javascript; charset=utf-8", ANALYTICS_CSP
        return None
    if candidate.suffix.lower() not in ANALYTICS_ALLOWED_EXTS:
        return None
    mime = mimetypes.guess_type(candidate)[0] or "application/octet-stream"
    if mime.startswith(("text/", "application/javascript", "image/svg+xml")) or candidate.suffix.lower() in {".js", ".mjs"}:
        if "charset=" not in mime:
            mime = ("application/javascript" if candidate.suffix.lower() in {".js", ".mjs"} else mime) + "; charset=utf-8"
    return candidate.read_bytes(), mime, ANALYTICS_CSP
