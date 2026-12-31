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

    def update(self, key, state, progress=""):
        with self.lock:
            self.rec["collection"][key].update(state=state, progress=progress)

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
        needs_login = limited = partial = False
        try:
            with proc.stdout:
                for line in proc.stdout:
                    if self.stop.is_set():
                        break
                    info = re.search(r"(?:读取评论与留存|读取视频号评论) \d+ / \d+(?: · 本条已读 \d+ 条评论)?|已读取 \d+ 条作品(?: · 复用 \d+ 条明细)?", line)
                    if info:
                        self.update(key, "采集中", info.group())
                    added = re.search(r"新增收到的评论 (\d+) 条", line)
                    if added:
                        with self.lock:
                            self.rec["collection"][key]["added"] = int(added[1])
                    needs_login |= bool(re.search(r"安全验证|身份验证|需要登录|登录状态失效|登录失败|登录/选号失败|未登录|滑块|请先登录|账号不匹配", line))
                    limited |= "请求频繁" in line
                    partial |= "待补采明细" in line
            code = proc.wait()
            if self.stop.is_set():
                return "已停止"
            if code == 0:
                return "待补采" if partial else "已更新"
            return "待验证" if needs_login or code == 3 else "稍后重试" if limited else "采集失败"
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
            self.update(key, "采集中")
            try:
                state = self.run_account(key, label)
            except (OSError, RuntimeError, ValueError):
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
                self.rec.update(status="cancelled" if self.stop.is_set() else "completed" if ok else "failed",
                                exitCode=0 if ok else 1, endedAt=datetime.now(TZ).isoformat())
                self.rec.pop("worker", None)
            # 被终止的 PowerShell 可能尚有子进程，停止标记由下次启动清理。
            if not self.stop.is_set():
                self.flag.unlink(missing_ok=True)

    def start(self):
        self.directory.mkdir(parents=True, exist_ok=True)
        for flag in self.directory.glob("sync-*.stop"):
            if flag.stat().st_mtime < time.time()-86400:
                flag.unlink(missing_ok=True)
        Thread(target=self.run, daemon=True).start()
