"""后台采集只持有一个工作台任务。两个平台彼此独立，同平台按顺序操作。"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from threading import Event, Lock, Thread
import json
import os
import re
import subprocess
import time

TZ = timezone(timedelta(hours=8))
PLAN_LOCK = Lock()


def diagnostic_reason(line):
    """只提取已知错误和数字状态码，禁止将网页内容、账号、凭据写入诊断。"""
    stage = re.search(r"(留存曲线)：", line)
    codes = re.search(r"HTTP \d{3}(?:，平台码 -?\d{1,10})?", line)
    reasons = (
        ("连续三条明细异常", "连续三条明细异常，已暂停"),
        ("请求频繁|HTTP 429", "平台限制请求频率"),
        ("账号不匹配|作品归属不一致", "当前账号与目标账号不一致"),
        ("未确认抖音账号昵称", "未能核对账号昵称"),
        ("安全验证|身份验证|滑块|HTTP 403", "需核对验证或访问权限"),
        ("登录失败|登录/选号失败|登录状态失效|需要登录|未登录|请先登录|HTTP 401", "需确认登录状态"),
        ("留存曲线与作品不匹配", "作品与留存数据不匹配"),
        ("作品列表未加载完整|作品列表加载失败", "作品列表加载不完整"),
        ("作品标识不完整|作品标识无效", "作品标识不完整"),
        ("未识别到播放数据", "未识别到播放数据"),
        ("管理页已变化", "作品管理页已变化"),
        ("未正常返回", "平台响应异常"),
        ("未取得响应|net::ERR_", "网络请求未取得响应"),
        ("超时|Timeout", "等待超时"),
        ("Chrome 调试|未能打开抖音作品管理|browser has been closed|Browser closed|ECONNREFUSED", "浏览器连接异常"),
        ("SQLite|sqlite|database is locked|EACCES|ENOSPC", "本地存储异常"),
    )
    reason = next((text for pattern, text in reasons if re.search(pattern, line)), "采集脚本异常")
    return (stage[0] if stage else "") + reason + (" · " + codes[0] if codes else "")


def read_plan(directory):
    try:
        obj = json.loads((directory / "schedule.json").read_text(encoding="utf-8"))
        if isinstance(obj, dict) and isinstance(obj.get("next"), (float, int)) and isinstance(obj.get("accounts"), dict):
            return obj
    except (OSError, ValueError):
        pass
    return {}


def set_plan(directory, accounts):
    with PLAN_LOCK:
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / "schedule.json"
        if not accounts:
            path.unlink(missing_ok=True)
            return
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"accounts": accounts, "next": time.time()+1800}, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)


class Collection:
    def __init__(self, directory, rec, accounts, command, lock):
        self.directory, self.rec, self.command, self.lock = directory, rec, command, lock
        self.stop = Event()
        self.flag = directory / (rec["id"] + ".stop")
        self.accounts = accounts
        self.processes = {}
        self.diagnostics = directory / "diagnostics" / (rec["id"] + ".jsonl")
        self.rec["collection"] = {key: {"label": label, "state": "等待中", "progress": ""}
                                  for key, label in accounts.items()}

    def cancel(self):
        # 在工作台锁内调用。停止整个队列，下一次由用户主动恢复。
        self.stop.set()
        self.flag.touch()
        set_plan(self.directory, {})
        for proc in tuple(self.processes.values()):
            try:
                proc.terminate()
            except OSError:
                pass

    def record(self, key, **fields):
        with self.lock:
            item = self.rec["collection"][key]
            item.update(fields)
            event = {"time": datetime.now(TZ).isoformat(timespec="seconds"), "platform": key.split("/")[0],
                     "index": list(self.accounts).index(key)+1, **{k: v for k, v in item.items() if k != "label"}}
            try:
                self.diagnostics.parent.mkdir(exist_ok=True)
                with self.diagnostics.open("a", encoding="utf-8") as f:
                    f.write(json.dumps(event, ensure_ascii=False) + "\n")
            except OSError:
                item["logUnavailable"] = True

    def update(self, key, state, progress=None):
        self.record(key, state=state, **({"progress": progress} if progress is not None else {}))

    def run_account(self, key, label):
        args, cwd = self.command(key, label)
        env = {**os.environ, "WORKBENCH_STOP_FILE": str(self.flag)}
        with self.lock:
            if self.stop.is_set():
                return "已停止"
            proc = subprocess.Popen(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, encoding="utf-8", errors="replace",
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            self.processes[key] = proc
        needs_login = limited = partial = repeated = False
        try:
            with proc.stdout:
                for line in proc.stdout:
                    if self.stop.is_set():
                        break
                    info = re.search(r"读取留存 \d+ / \d+|已读取 \d+ 条作品(?: · 待读取 \d+ 条留存)?", line)
                    if info:
                        self.update(key, "采集中", info.group())
                    stage = re.search(r"采集阶段 · (连接浏览器|核验账号|作品列表|复核账号|本地存储)", line)
                    if stage:
                        self.record(key, progress=stage[1])
                    if "本条待补采" in line or "[ERROR]" in line or line.startswith("Error:"):
                        item = self.rec["collection"][key]
                        self.record(key, reason=diagnostic_reason(line), at=item["progress"])
                    missing = re.search(r"待补采明细 (\d+) 条", line)
                    if missing:
                        self.record(key, missing=int(missing[1]))
                    needs_login |= bool(re.search(r"安全验证|身份验证|需要登录|登录状态失效|登录失败|登录/选号失败|未登录|滑块|请先登录|账号不匹配", line))
                    limited |= "请求频繁" in line
                    repeated |= "连续三条明细异常" in line
                    partial |= "待补采明细" in line
            code = proc.wait()
            self.record(key, exitCode=code)
            if self.stop.is_set():
                return "已停止"
            if code == 0:
                return "待补采" if partial else "已更新"
            return "待验证" if needs_login or code == 3 else "稍后重试" if limited or repeated else "采集失败"
        finally:
            with self.lock:
                self.processes.pop(key, None)

    def lane(self, platform):
        blocked = False
        for key, label in self.accounts.items():
            if not key.startswith(platform + "/"):
                continue
            if blocked or self.stop.is_set():
                self.update(key, "已停止" if self.stop.is_set() else "已暂停")
                continue
            self.update(key, "采集中", "启动采集")
            try:
                state = self.run_account(key, label)
            except (OSError, RuntimeError, ValueError) as exc:
                cause = next((msg for msg in ("账号已变更", "未找到 Chrome 或 Node", "请在本机桌面启动工作台",
                              "请先关闭视频号发布页") if msg in str(exc)), "无法启动或读取采集进程")
                self.record(key, reason=cause)
                state = "采集失败"
            self.update(key, state)
            blocked = state in ("待验证", "稍后重试")

    def run(self):
        ok = False
        try:
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(self.lane, ("wechat", "douyin")))
            ok = all(item["state"] == "已更新" for item in self.rec["collection"].values())
        finally:
            with self.lock:
                try:
                    if not ok:
                        set_plan(self.directory, {})
                    elif read_plan(self.directory).get("accounts") == self.accounts:
                        set_plan(self.directory, self.accounts)
                except OSError:
                    pass
                partial = all(item["state"] in ("已更新", "待补采") for item in self.rec["collection"].values())
                self.rec.update(status="cancelled" if self.stop.is_set() else "completed" if ok else "partial" if partial else "failed",
                                exitCode=0 if ok else 1, endedAt=datetime.now(TZ).isoformat())
                self.rec.pop("worker", None)
            # 被终止的 PowerShell 可能尚有子进程，停止标记由下次启动清理。
            if not self.stop.is_set():
                self.flag.unlink(missing_ok=True)

    def start(self):
        self.directory.mkdir(parents=True, exist_ok=True)
        for log in self.diagnostics.parent.glob("sync-*.jsonl"):
            try:
                if re.fullmatch(r"sync-[0-9a-f]{16}\.jsonl", log.name) and log.stat().st_mtime < time.time()-30*86400:
                    log.unlink(missing_ok=True)
            except OSError:
                pass
        for flag in self.directory.glob("sync-*.stop"):
            if flag.stat().st_mtime < time.time()-86400:
                flag.unlink(missing_ok=True)
        Thread(target=self.run, daemon=True).start()
