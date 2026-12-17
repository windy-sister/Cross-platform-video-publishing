"""初始化源码版发布池，只新增缺少的目录和台账。"""
from pathlib import Path

from server import ACCOUNTS, STATES, _format_table_row, read_ledger, markdown_cells


def initialize(root):
    ledger = root / "发布管理.md"
    columns = ["作品", "素材目录", *ACCOUNTS, "备注"]
    if ledger.exists():
        lines = ledger.read_text(encoding="utf-8-sig").splitlines()
        if not any(markdown_cells(line) == columns for line in lines):
            raise ValueError("已有台账的账号列与配置不同，请检查账号配置。未修改台账。")
        read_ledger(root)
    else:
        with ledger.open("x", encoding="utf-8") as stream:
            stream.write("# 个人视频发布管理\n\n## 发布时间\n\n优先用 08:00、14:30、21:00\n\n## 发布台账\n\n")
            stream.write(_format_table_row(columns) + "\n")
            stream.write(_format_table_row(["---"] * len(columns)) + "\n")
    for state in STATES:
        (root / state).mkdir(exist_ok=True)
    for folder in ("logs", ".tmp", "workspace/.data/sph", "workspace/publish-history"):
        (root / "媒体工作台" / folder).mkdir(exist_ok=True, parents=True)


if __name__ == "__main__":
    initialize(Path(__file__).resolve().parents[1])
    print("发布池已就绪，已有台账和素材保持原样。")
