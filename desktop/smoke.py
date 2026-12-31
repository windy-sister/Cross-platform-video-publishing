"""Exercise a fresh staging copy only, without opening platform windows."""
import json
from pathlib import Path
import subprocess
import sys
from urllib.request import build_opener, ProxyHandler


def verify(stage):
    ledger = stage / "发布管理.md"
    private = {".douyin-profiles", ".browser", ".runtime", ".data", "accounts.txt",
               "wechat-accounts.json", "发布管理.md", "待发布", "发布中", "已经发布", "logs"}
    for path in stage.rglob("*"):
        if path.name in private or path.name.endswith((".local.json", ".gguf", ".mp4", ".log")):
            raise RuntimeError(f"发现非程序文件 {path.relative_to(stage)}")
    opener = build_opener(ProxyHandler({}))
    for attempt in range(2):
        with subprocess.Popen([stage / "python/python.exe", "-B", "-X", "utf8", "-u", ".panel/desktop.py"],
                              cwd=stage, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              text=True, encoding="utf-8") as service:
            try:
                url = service.stdout.readline().strip()
                assert url.startswith("http://127.0.0.1:"), url
                for resource in ("", "panel.js", "panel.css", "api/pool", "api/workbench/status", "api/analytics/videos"):
                    with opener.open(url + resource, timeout=10) as response:
                        data = response.read()
                        assert data, resource
                        if resource == "api/pool":
                            assert json.loads(data)["entries"] == []
                        if resource == "api/workbench/status":
                            assert json.loads(data)["installed"]
            finally:
                service.stdin.close()
                if service.wait(timeout=10):
                    raise RuntimeError("工作台未正常退出")
        if attempt == 0:
            with ledger.open("a", encoding="utf-8") as stream:
                stream.write("\n<!-- 保留记录 -->\n")
        else:
            assert "保留记录" in ledger.read_text(encoding="utf-8")
    print("已检查安装内容、首次启动、页面资源、发布池、数据看板和重启保留台账。")


if __name__ == "__main__":
    verify(Path(sys.argv[1]).resolve())
