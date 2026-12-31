"""Automated unit and integration tests for the publishing pool panel."""

from datetime import datetime
from io import BytesIO
import json
from threading import Thread, Barrier, Event
import time
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from PIL import Image
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

PANEL_DIR = Path(__file__).resolve().parent
POOL_ROOT = PANEL_DIR.parent
sys.path.insert(0, str(PANEL_DIR))

import server  # noqa: E402


def png(width, height):
    stream = BytesIO()
    Image.new("RGB", (width, height), "#315a9b").save(stream, "PNG")
    return stream.getvalue()


class CollectionTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.wb = server.workbench_dir(self.root)
        (self.wb / "workspace").mkdir(parents=True)
        (self.wb / "auto-publish.ps1").touch()
        (self.wb / "workspace" / "wechat-accounts.json").write_text('["甲","乙"]', encoding="utf-8")
        for name, value in (("CURRENT_RUN", None), ("CURRENT_PROC", None),
                            ("DOUYIN_ACCOUNTS", {"test": {"label": "抖音 示例"}})):
            p = patch.object(server, name, value)
            p.start()
            self.addCleanup(p.stop)

    def wait_done(self, rec):
        for _ in range(250):
            if rec["status"] != "running":
                return
            time.sleep(.02)
        self.fail("任务未结束")

    def test_queue_independent_lanes_and_pause(self):
        barrier = Barrier(2)
        called = []
        def simulate(worker, key, label):
            called.append(key)
            barrier.wait(3)
            return "待验证" if key.startswith("wechat/") else "已更新"
        with patch.object(server.Collection, "run_account", simulate):
            rec = server.start_collection(self.root)
            self.wait_done(rec)
        self.assertCountEqual(called, ["wechat/甲", "douyin/test"])
        self.assertEqual(rec["collection"]["wechat/乙"]["state"], "已暂停")
        self.assertEqual(rec["status"], "failed")
        with self.assertRaises(ValueError):
            server.start_collection(self.root, "douyin/../unknown")

    def test_queue_schedule_duplicate_and_cancel(self):
        directory = server.collection_dir(self.root)
        self.assertFalse(server.read_plan(directory))
        server.set_plan(directory, server.collection_accounts(self.root))
        self.assertIsNone(server.start_collection(self.root, scheduled=True))
        entered = Event()
        def simulate(worker, key, label):
            entered.set()
            worker.stop.wait(3)
            return "已停止"
        with patch.object(server.Collection, "run_account", simulate):
            with patch("server.time", return_value=time.time()+3600):
                rec = server.start_collection(self.root, scheduled=True)
            self.assertTrue(entered.wait(2))
            with self.assertRaises(RuntimeError):
                server.start_collection(self.root)
            self.assertTrue(server.cancel_active_run())
            self.wait_done(rec)
        self.assertFalse(server.read_plan(directory))
        self.assertEqual(rec["status"], "cancelled")

    def test_worker_real_child_and_sqlite_history(self):
        directory = server.collection_dir(self.root)
        source = (POOL_ROOT / "媒体工作台/insight-store.mjs").as_uri()
        fixture = """
        const {syncDetails}=await import(process.argv[1]);
        for (const day of [5,7,8]) {
          const works=[{id:'a',desc:'示例',date:'2026-01-01',status:'已发布',plays:day*5,likes:day,
             forwards:0,comments:0,favs:0,followGain:day*2}];
          await syncDetails({directory:process.argv[2],platform:'douyin',key:'test',label:'抖音 示例',
            works,targets:[],verify:async()=>{},now:()=>Date.UTC(2026,2,day)});
        }
        """
        rec = {"id": "sync-test", "status": "running"}
        command = [server.find_node_exe(POOL_ROOT), "--input-type=module", "-e", fixture, source, str(directory)]
        worker = server.Collection(directory, rec, {"douyin/test": "抖音 示例"},
                                   lambda *_: (command, self.root), server.RUN_LOCK)
        worker.start()
        self.wait_done(rec)
        self.assertEqual(rec["status"], "completed")
        account = server.read_account_videos(self.wb, [], server.DOUYIN_ACCOUNTS)["accounts"][0]
        self.assertEqual(account["works"][0]["plays"], 40)
        self.assertEqual(account["history"], [{"date": "2026-03-08", "plays": 5, "interactions": 1, "follows": 2}])
        self.assertEqual(server.read_account_videos(self.wb, [], {"test": {"label":"其他"}})["accounts"][0]["works"], [])

    def test_queue_safe_diagnostics_and_partial(self):
        directory = server.collection_dir(self.root)
        def simulate(run_id, lines, exit_code):
            accounts = {"douyin/example": "仅供测试"}
            rec = {"id": run_id, "status": "running"}
            command = [sys.executable, "-X", "utf8", "-c", f"print({lines!r});raise SystemExit({exit_code})"]
            worker = server.Collection(directory, rec, accounts, lambda *_: (command, self.root), server.RUN_LOCK)
            worker.start()
            self.wait_done(rec)
            trace = worker.diagnostics.read_text(encoding="utf-8")
            self.assertNotIn("仅供测试", trace)
            self.assertNotIn("private-response", trace)
            self.assertNotIn("private-response", str(rec))
            return rec["status"], rec["collection"]["douyin/example"]

        status, result = simulate("sync-test1", "[INFO] 读取留存 1 / 52\n"
                "[WARN] 本条待补采 · 留存曲线：等待超时 private-response\n"
                "[INFO] 采集阶段 · 本地存储\n[INFO] 待补采明细 1 条", 0)
        self.assertEqual((status, result["state"], result["missing"]), ("partial", "待补采", 1))
        self.assertEqual(result["reason"], "留存曲线：等待超时")
        self.assertEqual(result["at"], "读取留存 1 / 52")
        status, result = simulate("sync-test2", "[INFO] 采集阶段 · 核验账号\n"
                "[ERROR] 需要安全验证 HTTP 403 private-response", 1)
        self.assertEqual((status, result["state"], result["at"]), ("failed", "待验证", "核验账号"))
        self.assertIn("HTTP 403", result["reason"])
        _, result = simulate("sync-test3", "[ERROR] 留存曲线：抖音请求频繁 · HTTP 429，平台码 1001", 1)
        self.assertEqual(result["state"], "稍后重试")
        self.assertIn("留存曲线", result["reason"])
        self.assertIn("平台码 1001", result["reason"])


class CopyParserTests(unittest.TestCase):
    def test_markdown_copy_zero_leakage(self):
        raw = ("## 发布标题\n示例车型的激光雷达如何工作？\n## 视频号短标题\n激光雷达原理\n"
               "## 简介\n**光束**可以测距。\n## 抖音话题\n#汽车 #知识 #科普 #技术 #3Q智能\n"
               "## 制作与合规核验记录\nZ:\\test\n-16 LUFS")
        parsed = server.parse_copy(raw, "零跑B10")

        self.assertEqual(parsed["title"], "示例车型的激光雷达如何工作？")
        self.assertEqual(parsed["shortTitle"], "激光雷达原理")
        self.assertEqual(len(parsed["tags"]), 5)
        self.assertIn("3Q智能", parsed["tags"])
        self.assertEqual(parsed["warnings"], [])
        self.assertNotIn("制作与合规核验记录", parsed["body"])
        self.assertNotIn("Z:\\", parsed["body"])
        self.assertNotIn("LUFS", parsed["body"])
        self.assertNotIn("##", parsed["body"])
        self.assertNotIn("**", parsed["body"])

        wb_text = server.format_copy_for_workbench(raw, "零跑B10", "2026-12-14 09:00")
        self.assertTrue(wb_text.startswith("标题：示例车型的激光雷达如何工作？"))
        self.assertIn("定时：2026-12-14 09:00", wb_text)
        self.assertIn("发布正文：\n", wb_text)
        self.assertNotIn("Z:\\", wb_text)
        self.assertNotIn("制作与合规核验记录", wb_text)

    def test_bracketed_copy_zero_leakage_and_scope(self):
        raw = ("【发布标题】小车安全测试\n【视频号短标题】安全测试\n【简介】测试流程。\n"
               "【话题】#汽车 #安全 #测试 #科普 #3Q智能\n【指定发布范围】视频号「示例频道」\n"
               "【物料与合规核验备注】RC-3507")
        parsed = server.parse_copy(raw, "星愿")

        self.assertEqual(parsed["title"], "小车安全测试")
        self.assertEqual(parsed["shortTitle"], "安全测试")
        self.assertEqual(len(parsed["tags"]), 5)
        self.assertIn("3Q智能", parsed["tags"])
        self.assertIn("示例频道", parsed["scope"])
        self.assertEqual(server.extract_wechat_account(parsed["scope"], ""), "示例频道")
        self.assertEqual(parsed["warnings"], [])
        self.assertNotIn("指定发布范围", parsed["body"])
        self.assertNotIn("物料与合规核验备注", parsed["body"])
        self.assertNotIn("RC-3507", parsed["body"])

    def test_plain_copy_with_inline_title_and_final_tags(self):
        parsed = server.parse_copy("标题：往返电耗\n\n同一路段，来回各跑一次。\n#高速电耗 #3Q智能\n")
        self.assertEqual(parsed["title"], "往返电耗")
        self.assertEqual(parsed["body"], "同一路段，来回各跑一次。")
        self.assertEqual(parsed["tags"], ["高速电耗", "3Q智能"])

    def test_title_must_be_strictly_under_30_chars(self):
        ok_title = "a" * 29
        bad_title = "a" * 30
        ok = server.parse_copy(f"发布标题\n{ok_title}\n\n简介\n正文。\n\n话题\n#1 #2 #3 #4 #3Q智能\n")
        self.assertEqual(ok["warnings"], [])
        bad = server.parse_copy(f"发布标题\n{bad_title}\n\n简介\n正文。\n\n话题\n#1 #2 #3 #4 #3Q智能\n")
        self.assertTrue(any("小于 30 字" in w for w in bad["warnings"]))

    def test_brand_tag_accepts_3q_or_3q_zhineng(self):
        for brand in ("#3Q", "#3q", "#3Q智能"):
            parsed = server.parse_copy(f"发布标题\n合规测试标题\n\n简介\n正文。\n\n话题\n#汽车 #科普 #实测 #新能源 {brand}\n")
            self.assertEqual(parsed["warnings"], [], f"{brand} should satisfy brand tag check")
        missing = server.parse_copy("发布标题\n合规测试标题\n\n简介\n正文。\n\n话题\n#汽车 #科普 #实测 #新能源 #评测\n")
        self.assertTrue(any("#3Q 或 #3Q智能" in w for w in missing["warnings"]))

    def test_all_pool_copy_files_parse_cleanly(self):
        checked = 0
        for state in server.STATES:
            state_dir = POOL_ROOT / state
            if not state_dir.is_dir():
                continue
            for copy_file in state_dir.rglob("*发布文案*"):
                if copy_file.suffix.lower() not in {".txt", ".md"}:
                    continue
                checked += 1
                parsed = server.parse_copy(server.read_text(copy_file), copy_file.parent.name)
                self.assertTrue(parsed["title"], f"{copy_file} missing title")
                self.assertTrue(parsed["body"], f"{copy_file} missing body")
                for forbidden in ("Z:\\", "制作与合规核验记录", "物料与合规核验备注", "【指定发布范围】"):
                    self.assertNotIn(forbidden, parsed["body"], f"{copy_file} leaked {forbidden}")
        if not checked:
            self.skipTest("本机没有发布池文案")


class ExampleAccountTests(unittest.TestCase):
    def setUp(self):
        config = server.read_account_config(PANEL_DIR / "douyin-accounts.example.json")
        labels = tuple(row["label"] for row in config.values()) + ("微信视频号",)
        self.enterContext(patch.multiple(server, DOUYIN_ACCOUNTS=config, ACCOUNTS=labels))


class ScheduleIntelTests(ExampleAccountTests):
    def test_includes_weekends_and_detects_per_account_conflicts(self):
        # 2026-12-11 is Friday 15:00 Beijing time
        friday_now = datetime(2026, 12, 11, 15, 0, tzinfo=server.BEIJING)
        entries = [
            {
                "state": "待发布",
                "ready": True,
                "accounts": [
                    {"name": "抖音 @demoA", "status": "未提交"},
                    {"name": "抖音 示例乙", "status": "未提交"},
                    {"name": "微信视频号", "status": "未提交"},
                ],
            },
            {
                "state": "发布中",
                "ready": True,
                "accounts": [
                    {"name": "抖音 @demoA", "status": "已排期 · 2026-12-11 18:00"},
                    {"name": "抖音 示例乙", "status": "不发布"},
                    {"name": "微信视频号", "status": "未提交"},
                ],
            },
        ]
        intel = server.compute_schedule_intel(entries, [], friday_now, ["甲号", "乙号"])
        self.assertFalse(intel["isWeekend"])
        self.assertEqual(intel["dailyQuota"], 12)
        self.assertEqual(intel["perAccountLimit"], 3)
        self.assertEqual(intel["todayUsed"], 1)
        self.assertEqual(intel["remainingQuota"], 11)

        values = [s["value"] for s in intel["suggestedSlots"]]
        self.assertEqual(values[0], "2026-12-11 21:00")
        self.assertIn("抖音 @demoA", intel["suggestedSlots"][0]["conflicts"])
        self.assertEqual(values[1], "2026-12-12 08:00")
        self.assertEqual(values[4], "2026-12-13 08:00")
        entries[1]["accounts"][2]["status"] = "甲号 已排期 · 2026-12-12 08:00"
        saturday = server.compute_schedule_intel(entries, [], friday_now.replace(day=12, hour=5), ["甲号", "乙号"])
        self.assertEqual(saturday["usedByAccount"]["视频号 · 甲号"], 1)
        self.assertEqual(saturday["suggestedSlots"][0]["conflicts"], ["视频号 · 甲号"])


class LedgerAndGuardTests(ExampleAccountTests):
    def setUp(self):
        super().setUp()
        self.tmp = Path(tempfile.mkdtemp(prefix="pool_test_"))
        for st in server.STATES:
            (self.tmp / st).mkdir()
        (self.tmp / "发布管理.md").write_text(
            "# 个人视频发布管理\n\n## 发布时间\n- 优先用 **09:00、14:00、20:00**\n\n## 发布台账\n\n"
            "| 作品 | 素材目录 | 抖音 @demoA | 抖音 示例乙 | 微信视频号 | 备注 |\n"
            "| --- | --- | --- | --- | --- | --- |\n"
            "| 测试作品 | 待发布/测试作品 | 未提交 | 不发布 | 示例频道 未提交 | 仅限示例频道 |\n",
            encoding="utf-8",
        )
        entry_dir = self.tmp / "待发布" / "测试作品"
        entry_dir.mkdir()
        (entry_dir / "video.mp4").write_bytes(b"fake-mp4")
        self.folder = entry_dir
        (entry_dir / "封面3比4.png").write_bytes(png(108, 144))
        (entry_dir / "测试作品_封面_4x3.png").write_bytes(png(144, 108))
        (entry_dir / "发布文案.txt").write_text(
            "发布标题\n测试标题\n\n简介\n测试正文内容。\n\n话题\n#测试 #3Q智能 #汽车 #科普 #新能源\n",
            encoding="utf-8",
        )

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def make_groups(self):
        wb = server.workbench_dir(self.tmp)
        server.save_wechat_account(wb, {"name": "示例频道"})
        server.save_wechat_account(wb, {"name": "其他号"})
        groups = [{"tier": "一级号", "douyin": "demoA", "wechat": "示例频道"},
                  {"tier": "二级号", "douyin": "demoB", "wechat": "其他号"}]
        server.save_account_groups(self.tmp, {"groups": groups})
        return groups

    def test_groups_follow_rename_reject_conflicts_and_disable_removed(self):
        groups = self.make_groups()
        wb = server.workbench_dir(self.tmp)
        before = server.account_groups(self.tmp)
        for key in ("wechat", "douyin", "tier"):
            with self.assertRaises(ValueError):
                server.save_account_groups(self.tmp, {"groups": [groups[0], {**groups[1], key: groups[0][key]}]})
        self.assertEqual(server.account_groups(self.tmp), before)
        server.save_wechat_account(wb, {"original": "示例频道", "name": "新名字"})
        self.assertEqual(server.account_groups(self.tmp)[0]["wechat"], "新名字")
        with self.assertRaisesRegex(ValueError, "已变化"):
            server.tier_assignment(self.tmp, {"accountTier": "一级号", "expectedWechat": "示例频道"}, [])
        server.save_wechat_account(wb, {"original": "新名字", "action": "delete"})
        with self.assertRaisesRegex(ValueError, "不可用"):
            server.tier_assignment(self.tmp, {"accountTier": "一级号"}, [])
        self.assertTrue(server.account_groups(self.tmp)[1]["available"])

    def test_tier_assignment_rechecks_ledger_scope_and_receipts(self):
        self.make_groups()
        def request():
            entry = server.get_snapshot(self.tmp)["entries"][0]
            return {"entryId": entry["id"], "accounts": entry["accounts"], "accountTier": "二级号"}
        old = request()
        server.assign_entry_tier(self.tmp, old)
        self.assertEqual([a["status"] for a in request()["accounts"]], ["不发布", "未提交", "其他号 未提交"])
        with self.assertRaisesRegex(ValueError, "已变化"):
            server.assign_entry_tier(self.tmp, old)
        scope = self.folder / "发布范围.txt"
        scope.write_text("仅限视频号「其他号」", encoding="utf8")
        with self.assertRaisesRegex(ValueError, "原分配"):
            server.assign_entry_tier(self.tmp, {**request(), "accountTier": "一级号"})
        scope.unlink()
        guard = server.submission_guard(self.tmp, "测试作品", "抖音 示例乙")
        guard.parent.mkdir(parents=True)
        guard.touch()
        with self.assertRaisesRegex(ValueError, "待核验"):
            server.assign_entry_tier(self.tmp, request())
        guard.unlink()
        server.update_ledger_row(self.tmp, "测试作品", {"抖音 示例乙": "已排期 · 2027-01-01 08:00"})
        with self.assertRaisesRegex(ValueError, "已有排期"):
            server.assign_entry_tier(self.tmp, request())

    def test_video_account_rename_preserves_scope_ledger_and_roles(self):
        wb = server.workbench_dir(self.tmp)
        cache = wb / "workspace" / "wechat-accounts.json"
        cache.parent.mkdir(parents=True)
        cache.write_text('{"version":2,"accounts":["示例频道",{"name":"其他号","role":"管理员"}]}', encoding="utf8")
        scope = self.folder / "发布范围.txt"
        scope.write_text("仅限视频号「示例频道」，抖音「示例频道」不发布。", encoding="utf8")
        ledger = self.tmp / "发布管理.md"
        before = (scope.read_bytes(), ledger.read_bytes())
        server.save_wechat_account(wb, {"original":"示例频道","name":"新频道","role":"运营者"})
        server.save_wechat_account(wb, {"original":"新频道","name":"新频道二","role":"管理员"})
        data = json.loads(cache.read_text(encoding="utf8"))
        self.assertEqual(data["version"],2)
        self.assertEqual(data["accounts"][0]["role"],"管理员")
        self.assertEqual(server.load_wechat_accounts(wb), ["新频道二","其他号"])
        entry = server.get_snapshot(self.tmp)["entries"][0]
        self.assertEqual(entry["suggestedWechat"],"新频道二")
        self.assertEqual(entry["accounts"][-1]["status"],"新频道二 未提交")
        self.assertEqual(entry["scope"],"仅限视频号「新频道二」，抖音「示例频道」不发布。")
        self.assertEqual(server.current_wechat_scope("视频号「新频道日报」",server.wechat_aliases(wb)),"视频号「新频道日报」")
        self.assertEqual((scope.read_bytes(),ledger.read_bytes()),before)
        server.prepare_workbench_batch(self.tmp,wb,entry["id"],"新频道二","","local-test")
        with self.assertRaises(ValueError):
            server.prepare_workbench_batch(self.tmp,wb,entry["id"],"示例频道","","stale-test")
        for value in ["示例频道","其他号","","--list","a/b"]:
            with self.assertRaises(ValueError):
                server.save_wechat_account(wb,{"name":value})
        server.update_ledger_row(self.tmp,"测试作品",updates={"微信视频号":"示例频道 已排期 · 2030-03-01 08:00"})
        self.assertEqual(server.read_ledger(self.tmp)[0]["测试作品"]["微信视频号"],"新频道二 已排期 · 2030-03-01 08:00")
        server.save_wechat_account(wb,{"original":"新频道二","name":"示例频道"})
        self.assertEqual(server.get_snapshot(self.tmp)["entries"][0]["suggestedWechat"],"示例频道")

    def test_remove_wechat_preserves_history_and_disables_stale_jobs(self):
        wb = server.workbench_dir(self.tmp)
        server.save_wechat_account(wb, {"name":"示例频道","role":"运营者"})
        server.save_wechat_account(wb, {"original":"示例频道","name":"频道新名"})
        ledger = self.tmp / "发布管理.md"
        before = ledger.read_bytes()
        remove = {"action":"delete","original":"频道新名"}
        with patch.object(server,"CURRENT_RUN",{"status":"running"}), self.assertRaises(RuntimeError):
            server.save_wechat_account(wb,remove)
        self.assertEqual(server.load_wechat_accounts(wb),["频道新名"])
        self.assertTrue(server.save_wechat_account(wb,remove)["removed"])
        self.assertEqual(server.load_wechat_accounts(wb),[])
        self.assertEqual(server.wechat_records(wb),[])
        self.assertEqual(server.removed_wechat_names(wb),["频道新名"])
        self.assertEqual(server.get_snapshot(self.tmp)["entries"][0]["suggestedWechat"],"频道新名")
        self.assertEqual(before,ledger.read_bytes())
        for name in ("示例频道","频道新名"):
            with self.assertRaises(ValueError):
                server.prepare_workbench_batch(self.tmp,wb,"待发布/测试作品",name,"","old-job")
        for invalid in [remove,{"action":"delete"},{"action":"delete","original":"频道新名","name":"其他"}]:
            with self.assertRaises(ValueError):
                server.save_wechat_account(wb,invalid)
        server.save_wechat_account(wb,{"name":"频道新名","role":"管理员"})
        self.assertEqual(server.load_wechat_accounts(wb),["频道新名"])
        self.assertEqual(server.removed_wechat_names(wb),[])
        self.assertEqual(server.wechat_aliases(wb),{"示例频道":"频道新名"})
        self.assertEqual(before,ledger.read_bytes())

    def test_upload_order_survives_edit_and_move(self):
        older = self.folder.parent / "更早入池"
        shutil.copytree(self.folder, older)
        (older / ".uploaded-at").write_text("1000.125", encoding="ascii")
        (self.folder / ".uploaded-at").write_text("1001", encoding="ascii")
        (older / "发布文案.txt").touch()
        items = server.get_snapshot(self.tmp)["entries"]
        self.assertEqual([item["uploadedAt"] for item in items], [1000.125, 1001])
        server.move_entry_state(self.tmp, "待发布/测试作品", "发布中")
        moved = next(e for e in server.get_snapshot(self.tmp)["entries"] if e["name"] == "测试作品")
        self.assertEqual(moved["uploadedAt"], 1001)

    def test_ledger_update_and_state_move(self):
        server.update_ledger_row(self.tmp, "测试作品", updates={"抖音 @demoA": "已发布 · 2026-12-11 10:00"})
        new_id = server.move_entry_state(self.tmp, "待发布/测试作品", "发布中")
        self.assertEqual(new_id, "发布中/测试作品")
        self.assertTrue((self.tmp / "发布中" / "测试作品" / "video.mp4").is_file())
        self.assertFalse((self.tmp / "待发布" / "测试作品").exists())

        rows, slots = server.read_ledger(self.tmp)
        self.assertEqual(slots, ["09:00", "14:00", "20:00"])
        self.assertEqual(rows["测试作品"]["素材目录"], "发布中/测试作品")
        self.assertEqual(rows["测试作品"]["抖音 @demoA"], "已发布 · 2026-12-11 10:00")

    def test_receipts_skip_previews_and_drafts_and_track_pending(self):
        entry = "待发布/测试作品"
        ledger = self.tmp / "发布管理.md"
        initial = ledger.read_bytes()
        wx = dict(action="publish", entryId=entry, account="示例频道", mode="publish")
        dy = dict(action="douyin-publish", entryId=entry, account="抖音 @demoA")
        success = 'RESULT: {"published":true,"account":"示例频道"}'
        for rec, output in [
            ({**wx, "mode":"draft"}, success),
            ({**wx, "dryRun":True}, success),
            (wx.copy(), 'RESULT: {"published":false}'),
            (dy.copy(), 'RESULT_JSON: {"ok":true,"verifiedCount":0}'),
            (dy.copy(), '无回执'),
        ]:
            server._sync_ledger_after_run(self.tmp, rec, output)
            self.assertEqual(ledger.read_bytes(), initial)
            self.assertTrue(self.folder.is_dir())
        pending = dy.copy()
        server._sync_ledger_after_run(self.tmp, pending,
            'RESULT_JSON: {"ok":false,"submitted":true,"needsVerification":true}')
        self.assertTrue(pending["ledgerSynced"])
        self.assertIn("待核验",server.read_ledger(self.tmp)[0]["测试作品"]["抖音 @demoA"])
        self.assertTrue(self.folder.is_dir())
        schedule = "2027-01-01 20:00"
        server._sync_ledger_after_run(self.tmp, {**dy, "schedule":schedule},
            'RESULT_JSON: {"ok":true,"submitted":true,"verifiedCount":1}')
        row = server.read_ledger(self.tmp)[0]["测试作品"]
        self.assertIn("已排期",row["抖音 @demoA"])
        self.assertIn(schedule,row["抖音 @demoA"])
        self.assertEqual(row["素材目录"],"发布中/测试作品")
        server._sync_ledger_after_run(self.tmp, {**wx,"entryId":row["素材目录"]}, success)
        row = server.read_ledger(self.tmp)[0]["测试作品"]
        self.assertIn("示例频道 已发布",row["微信视频号"])
        self.assertEqual(row["素材目录"],"发布中/测试作品")

    def test_confirmed_receipts_move_only_after_both_platforms(self):
        wx = dict(action="publish", entryId="待发布/测试作品", account="示例频道")
        server._sync_ledger_after_run(self.tmp,wx,'RESULT: {"account":"示例频道","published":true}')
        self.assertTrue(wx["ledgerSynced"])
        self.assertTrue((self.tmp/"发布中"/"测试作品").is_dir())
        dy = dict(action="douyin-publish", entryId="发布中/测试作品", account="抖音 @demoA")
        log = 'RESULT_JSON: {"ok":true,"verifiedCount":1,"account":"抖音 @demoA"}'
        server._sync_ledger_after_run(self.tmp,dy,log)
        server._sync_ledger_after_run(self.tmp,dy,log)
        self.assertTrue(dy["ledgerSynced"])
        self.assertTrue((self.tmp/"已经发布"/"测试作品"/"video.mp4").is_file())
        self.assertEqual(server.read_ledger(self.tmp)[0]["测试作品"]["素材目录"], "已经发布/测试作品")

    def test_already_published_skip_syncs_ledger_and_advances_state(self):
        wx = dict(action="publish", entryId="待发布/测试作品", account="示例频道", mode="publish", schedule="2027-01-01 08:00")
        skip_log = (
            "[9.2s] 已跳过 video.mp4：视频号助手中已有相同发布文案的已发表作品，作品 ID export/TestPostId123\n"
            "RESULT: {\"account\":\"示例频道\",\"published\":true,\"alreadyPublished\":true,\"postId\":\"export/TestPostId123\"}\n"
        )
        server._sync_ledger_after_run(self.tmp, wx, skip_log)
        self.assertTrue(wx["ledgerSynced"])
        self.assertTrue(wx["alreadyPublished"])
        row = server.read_ledger(self.tmp)[0]["测试作品"]
        self.assertEqual(row["微信视频号"], "示例频道 已发布（平台已有同文案作品）")
        self.assertEqual(row["素材目录"], "发布中/测试作品")
        self.assertTrue((self.tmp / "发布中" / "测试作品" / "video.mp4").is_file())

    def test_legacy_skip_log_without_result_json_also_syncs_ledger(self):
        wx = dict(action="publish", entryId="待发布/测试作品", account="示例频道", mode="publish")
        legacy_log = "[9.2s] 已跳过 video.mp4：视频号助手中已有相同发布文案的已发表作品，作品 ID export/LegacyId999\n"
        server._sync_ledger_after_run(self.tmp, wx, legacy_log)
        self.assertTrue(wx["ledgerSynced"])
        self.assertTrue(wx["alreadyPublished"])
        row = server.read_ledger(self.tmp)[0]["测试作品"]
        self.assertEqual(row["微信视频号"], "示例频道 已发布（平台已有同文案作品）")
        self.assertEqual(row["素材目录"], "发布中/测试作品")

    def test_interaction_identity(self):
        folder = self.tmp / "媒体工作台" / "workspace"
        folder.mkdir(parents=True)
        (folder / "wechat-accounts.json").write_text('["示例频道"]', encoding="utf-8")
        for action in ("open", "previous", "next", "search", "fill"):
            body = dict(action=action, author="测试作者", text="文字", identity="desktop", clientKey="32-1234-55")
            meta, payload = server.prepare_interaction(self.tmp, body)
            self.assertEqual(meta["account"], "微信窗口 · 32")
            self.assertEqual(payload["clientKey"], body["clientKey"])
            self.assertEqual(payload["account"], "")
            with self.assertRaises(ValueError):
                server.prepare_interaction(self.tmp, dict(body, account="示例频道"))
        with self.assertRaises(ValueError):
            server.prepare_interaction(self.tmp, dict(action="login", identity="desktop"))
        with self.assertRaises(ValueError):
            server.prepare_interaction(self.tmp, dict(action="open", account="已移除的账号"))
        for action in ("login", "open"):
            meta, payload = server.prepare_interaction(self.tmp, dict(action=action, account="示例频道"))
            self.assertEqual(payload["account"], "示例频道")
            self.assertEqual(meta["mode"], action)

    def test_cover_integrity_and_no_overwrite(self):
        def entry():
            return server.get_snapshot(self.tmp)["entries"][0]

        self.assertTrue(entry()["ready"])
        self.assertEqual(entry()["cover"]["width"], 108)
        self.assertEqual(entry()["cover43"]["width"], 144)
        horizontal = self.folder / "测试作品_封面_4x3.png"
        for bad in (b"broken", png(144,144), png(108,144), png(144,108)[:-20]):
            horizontal.write_bytes(bad)
            self.assertFalse(entry()["ready"])
            self.assertIn("4:3 横封面", entry()["missing"])
            with self.assertRaisesRegex(ValueError, "4:3"):
                server.prepare_workbench_batch(self.tmp, self.tmp, "待发布/测试作品", "示例频道", "", "bad")
        horizontal.unlink()
        self.assertTrue(entry()["ready"])
        self.assertEqual(entry()["missing"], [])
        _, target, _ = server.prepare_workbench_batch(self.tmp, self.tmp, "待发布/测试作品", "示例频道", "", "vertical")
        self.assertTrue((target / "封面_3比4.png").exists())
        self.assertFalse((target / "封面_4比3.png").exists())
        with self.assertRaisesRegex(ValueError, "4:3"):
            server.import_cover(self.folder, "43", png(108,144))
        server.import_cover(self.folder, "43", png(144,108))
        self.assertTrue(entry()["ready"])
        with self.assertRaisesRegex(ValueError, "已存在"):
            server.import_cover(self.folder, "43", png(400,300))
        self.assertEqual(entry()["cover43"]["width"], 144)
        horizontal.write_bytes(png(400,300))
        self.assertFalse(entry()["ready"])
        self.assertIn("多张", entry()["coverProblems"][0])
        (self.folder / "封面3比4.png").unlink()
        self.assertIsNone(entry()["cover34"])
        self.assertFalse(entry()["ready"])

    def test_publish_login_only_opens_fixed_page(self):
        wb = server.workbench_dir(self.tmp)
        wb.mkdir()
        (wb / "auto-publish.ps1").touch()
        httpd = server.PanelServer(("127.0.0.1", 0), server.Panel)
        host = "127.0.0.1:" + str(httpd.server_port)
        httpd.allowed_hosts = {host}
        httpd.pool = self.tmp
        Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

        def post(path, body, origin=None):
            req = Request("http://" + host + path, data=json.dumps(body).encode(),
                          headers={"Content-Type": "application/json", "Origin": origin or "http://" + host})
            with urlopen(req, timeout=5) as resp:
                return json.load(resp)

        with patch.object(server, "WECHAT_LOGIN_PROC", None), patch.object(server, "CURRENT_RUN", None), \
             patch.object(server, "find_chrome_exe", return_value="chrome"), \
             patch.object(server.subprocess, "Popen") as launch, \
             patch.object(server, "launch_node_run", return_value={"id":"login","status":"running"}) as node:
            launch.return_value.poll.return_value = None
            path = "/api/workbench/login"
            with self.assertRaises(HTTPError):
                post(path, {"url":"https://invalid.test/"})
            with self.assertRaises(HTTPError):
                post(path, {}, "https://invalid.test")
            launch.assert_not_called()
            self.assertTrue(post(path, {})["ok"])
            args = launch.call_args.args[0]
            self.assertEqual(args[-1], "https://channels.weixin.qq.com/platform/post/create")
            self.assertIn("--user-data-dir=" + str(wb / ".browser" / "persist-sph-5"), args)
            self.assertIn("--no-proxy-server", args)
            self.assertIn("--host-resolver-rules=MAP localhost.weixin.qq.com 127.0.0.1", args)
            for url in (path, "/api/workbench/publish"):
                with self.assertRaises(HTTPError) as caught:
                    post(url, {})
                self.assertEqual(caught.exception.code, 409)
            launch.assert_called_once()
            launch.return_value.poll.return_value = 0
            server.check_wechat_window()
            with self.assertRaises(HTTPError):
                post("/api/douyin/login", {"accountKey":"unknown"})
            node.assert_not_called()
            post("/api/douyin/login", {"accountKey":"demoA"})
            self.assertEqual(node.call_args.args[2][1:3], ["login", "demoA"])
            with self.assertRaises(HTTPError):
                post("/api/douyin/collect", {"accountKey": "../unknown"})
            post("/api/douyin/collect", {"accountKey":"demoA"})
            self.assertEqual(node.call_args.args[1]["action"], "collect")
            self.assertEqual(node.call_args.args[2][1:3], ["collect", "demoA"])
            self.assertEqual(node.call_args.args[2][-1], str(wb / "workspace" / ".data" / "douyin" / "demoA"))
            switch = "/api/workbench/switch-account"
            (wb / "workspace").mkdir()
            (wb / "workspace" / "wechat-accounts.json").write_text('["示例频道"]',encoding="utf8")
            with self.assertRaises(HTTPError):
                post("/api/analytics/update", {"account":"douyin/../unknown"})
            with self.assertRaises(HTTPError):
                post("/api/analytics/schedule", {"enabled":"false"})
            self.assertTrue(post("/api/analytics/schedule", {"enabled":True})["enabled"])
            self.assertFalse(post("/api/analytics/schedule", {"enabled":False})["enabled"])
            with patch.object(server, "start_collection", return_value={"id":"sync-test","status":"running"}) as queue:
                self.assertEqual(post("/api/analytics/update", {"account":""})["id"], "sync-test")
                queue.assert_called_once_with(self.tmp, "")
            with patch.object(server, "launch_via_bridge", return_value={"id":"collect","status":"running"}) as bridge:
                with self.assertRaises(HTTPError):
                    post("/api/workbench/collect", {"accounts":"未登记"})
                bridge.assert_not_called()
                post("/api/workbench/collect", {"accounts":"示例频道"})
                self.assertEqual(bridge.call_args.args[2], {"action":"collect","accounts":"示例频道","switchInSession":True})
            script = wb / "tools" / "sph" / "select-account.mjs"
            script.parent.mkdir(parents=True)
            script.touch()
            with self.assertRaises(HTTPError):
                post(switch, {"account":"未登记"})
            launch.return_value.poll.return_value = None
            post(switch, {"account":"示例频道"})
            self.assertEqual(node.call_args.args[1]["action"], "wechat-switch")
            self.assertEqual(node.call_args.args[2][-2:], ["--switch","示例频道"])
            launch.assert_called_once()
            edit = "/api/workbench/wechat-account"
            self.assertTrue(post(edit,{"name":"新账号","role":"运营者"})["ok"])
            self.assertTrue(post(edit,{"name":"改名后","original":"新账号","role":"管理员"})["ok"])
            with self.assertRaises(HTTPError):
                post(switch,{"account":"新账号"})
            post(switch,{"account":"改名后"})
            self.assertEqual(node.call_args.args[2][-2:],["--switch","改名后"])
            self.assertTrue(post(edit,{"action":"delete","original":"改名后"})["removed"])
            self.assertEqual(server.load_wechat_accounts(wb),["示例频道"])
            with self.assertRaises(HTTPError):
                post(switch,{"account":"改名后"})

    def test_publish_guard_is_per_target_and_blocks_pending_or_stale_jobs(self):
        dy = dict(action="douyin-publish", entryId="待发布/测试作品", account="抖音 @demoA")
        wx = dict(action="publish", entryId=dy["entryId"], account="示例频道")
        server.check_publish_target(self.tmp, dy)
        guard = server.submission_guard(self.tmp, "测试作品", dy["account"])
        guard.parent.mkdir(parents=True)
        guard.write_text("{}", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "提交记录待核验"):
            server.check_publish_target(self.tmp, dy)
        server.check_publish_target(self.tmp, wx)
        server._sync_ledger_after_run(self.tmp, dy, 'RESULT_JSON: {"submitted":true,"needsVerification":true}')
        self.assertFalse(guard.exists())
        for status in ("已提交待核验", "已排期", "已发布", "不发布", "审核中", "未登记"):
            server.update_ledger_row(self.tmp, "测试作品", updates={dy["account"]:status})
            with self.assertRaisesRegex(ValueError, "重复发布"):
                server.check_publish_target(self.tmp, dy)
            server.check_publish_target(self.tmp, {**dy,"dryRun":True})
            server.check_publish_target(self.tmp, wx)
        server.update_ledger_row(self.tmp, "测试作品", updates={"微信视频号":"示例频道 已排期"})
        with self.assertRaisesRegex(ValueError, "重复发布"):
            server.check_publish_target(self.tmp, wx)

    def test_wechat_batch_window_options(self):
        wb = server.workbench_dir(self.tmp)
        wb.mkdir()
        (wb / "auto-publish.ps1").touch()
        httpd = server.PanelServer(("127.0.0.1", 0), server.Panel)
        host = "127.0.0.1:" + str(httpd.server_port)
        httpd.allowed_hosts = {host}
        httpd.pool = self.tmp
        Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        with patch.object(server, "launch_via_bridge", return_value=None) as bridge, \
             patch.object(server, "launch_workbench_run", return_value={"id":"test","status":"running"}) as direct:
            for options, keep in [
                ({"keepWechatOpen":True}, True), ({"keepWechatOpen":False}, False), ({}, False),
                ({"keepWechatOpen":True,"mode":"draft"}, False),
                ({"keepWechatOpen":True,"dryRun":True}, False),
                ({"keepWechatOpen":True,"schedule":""}, False),
            ]:
                data = {"entryId":"待发布/测试作品","account":"示例频道","schedule":"2030-01-01 08:00",**options}
                req = Request("http://"+host+"/api/workbench/publish", data=json.dumps(data).encode(),
                              headers={"Content-Type":"application/json","Origin":"http://"+host})
                with urlopen(req, timeout=5) as response:
                    self.assertEqual(response.status, 202)
                self.assertEqual(bridge.call_args.args[2]["keepBrowser"], keep)
                self.assertTrue(bridge.call_args.args[2]["switchInSession"])
                self.assertEqual("-KeepBrowser" in direct.call_args.args[3], keep)
                self.assertIn("-SwitchInSession", direct.call_args.args[3])

    def test_double_cover_http_import_and_job(self):
        (self.folder / "测试作品_封面_4x3.png").unlink()
        httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Panel)
        host = "127.0.0.1:" + str(httpd.server_port)
        httpd.allowed_hosts = {host}
        httpd.pool = self.tmp
        Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

        def post(path, data, mime="application/json"):
            req = Request("http://" + host + path, data=data, headers={"Content-Type": mime})
            with urlopen(req, timeout=5) as resp:
                return json.load(resp)

        entry_id = "待发布/测试作品"
        job = dict(entryId=entry_id, accountKey="demoA", dryRun=True)
        def send():
            return post("/api/douyin/publish", json.dumps(job).encode())
        with patch.object(server, "launch_node_run", return_value={"id":"test","status":"running"}) as launch, \
             patch.object(server, "douyin_profiles_dir", return_value=self.tmp), \
             patch.object(server, "find_chrome_exe", return_value="chrome"):
            self.assertEqual(send()["id"], "test")
            vertical = json.loads(Path(launch.call_args.args[2][-1]).read_text(encoding="utf-8"))
            self.assertIsNone(vertical["cover43Path"])
            self.assertEqual(set(vertical["coverHashes"]), {"34"})
            launch.reset_mock()
            query = server.urlencode({"entryId":entry_id, "slot":"43"})
            post("/api/entry/cover?" + query, png(144,108), "image/png")
            self.assertEqual(send()["id"], "test")
            payload = json.loads(Path(launch.call_args.args[2][-1]).read_text(encoding="utf-8"))
            self.assertEqual(Path(payload["cover34Path"]).name, "封面3比4.png")
            self.assertEqual(Path(payload["cover43Path"]).name, "封面_4比3.png")
            self.assertEqual(set(payload["coverHashes"]), {"34","43"})
            job["coverHashes"] = payload["coverHashes"]
            Path(payload["cover43Path"]).write_bytes(png(400,300))
            with self.assertRaises(HTTPError):
                send()
            launch.assert_called_once()

    def test_comment_guard_and_copy_separation(self):
        raw = "发布正文：正文\n评论区问题：你怎么看？\n话题：#汽车"
        self.assertEqual(server.parse_copy(raw)["comment"], "你怎么看？")
        self.assertNotIn("你怎么看", server.format_copy_for_workbench(raw, "测试"))
        folder = self.tmp / "媒体工作台" / "workspace"
        folder.mkdir(parents=True)
        (folder / "wechat-accounts.json").write_text('["示例频道","其他账户"]', encoding="utf-8")
        job = dict(action="send", account="示例频道", entryId="待发布/测试作品", text="你怎么看？")
        with self.assertRaisesRegex(ValueError, "发布状态"):
            server.prepare_interaction(self.tmp, job)
        server.update_ledger_row(self.tmp, "测试作品", updates={"微信视频号": "示例频道 已发布"})
        with self.assertRaisesRegex(ValueError, "确认发表"):
            server.prepare_interaction(self.tmp, job)
        job["confirmed"] = True
        with self.assertRaisesRegex(ValueError, "归属账号"):
            server.prepare_interaction(self.tmp, dict(job, account="其他账户"))
        meta, payload = server.prepare_interaction(self.tmp, job)
        self.assertEqual(payload["text"], "你怎么看？")
        self.assertEqual(meta["action"], "wechat-interact")
        self.assertNotIn("text", meta)
        with self.assertRaises(ValueError):
            server.prepare_interaction(self.tmp, dict(job, action="unlisted"))

    def test_wechat_scope_guard_blocks_wrong_account(self):
        wb_dir = self.tmp / "媒体工作台"
        (wb_dir / "workspace" / "console-batches").mkdir(parents=True)
        with self.assertRaises(ValueError) as ctx:
            server.prepare_workbench_batch(self.tmp, wb_dir, "待发布/测试作品", "示例其他频道", "", "run-1")
        self.assertIn("示例频道", str(ctx.exception))

        # Matching designated account succeeds
        batch_root, target_dir, vid_name = server.prepare_workbench_batch(
            self.tmp, wb_dir, "待发布/测试作品", "示例频道", "", "run-2"
        )
        self.assertEqual(vid_name, "video.mp4")
        self.assertTrue((target_dir / "发布文案.txt").is_file())
        self.assertEqual((target_dir / "封面_3比4.png").read_bytes(), png(108,144))
        self.assertEqual((target_dir / "封面_4比3.png").read_bytes(), png(144,108))

    def test_multipart_upload_end_to_end_and_guards(self):
        httpd = server.PanelServer(("127.0.0.1", 0), server.Panel)
        host = "127.0.0.1:" + str(httpd.server_port)
        httpd.allowed_hosts = {host}
        httpd.pool = self.tmp
        Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

        def encode_multipart(fields, file_parts):
            boundary = "----TestUploadBoundary987654"
            chunks = []
            for k, v in fields.items():
                chunks.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode("utf-8"))
            for k, (fname, mime, raw_bytes) in file_parts.items():
                chunks.append(
                    f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{fname}\"\r\n"
                    f"Content-Type: {mime}\r\n\r\n".encode("utf-8") + raw_bytes + b"\r\n"
                )
            chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
            return boundary, b"".join(chunks)

        def post_upload(fields, file_parts):
            boundary, payload = encode_multipart(fields, file_parts)
            req = Request(
                f"http://{host}/api/entry/upload",
                data=payload,
                headers={
                    "Content-Type": f"multipart/form-data; boundary={boundary}",
                    "Origin": f"http://{host}",
                },
            )
            with urlopen(req, timeout=10) as resp:
                return resp.status, json.load(resp)

        self.make_groups()
        for tier, expected in [("一级号", ["未提交", "不发布", "示例频道 未提交"]),
                               ("二级号", ["不发布", "未提交", "其他号 未提交"])]:
            code, result = post_upload(
                {"accountTier": tier, "folder": tier, "title": "测试账号配对上传视频", "body": "同一份文案"},
                {"video": ("test.mp4", "video/mp4", b"sample")})
            self.assertEqual(code, 201)
            self.assertEqual([a["status"] for a in result["entry"]["accounts"]], expected)
        with self.assertRaises(HTTPError):
            post_upload({"accountTier": "一级号", "wechatAccount": "其他号", "title": "测试账号配对上传视频", "body": "示例"},
                        {"video": ("test.mp4", "video/mp4", b"sample")})

        # 1. Full upload with video (>256KB to exercise multi-chunk streaming), 3:4 & 4:3 covers, structured fields
        video_bytes = b"\x00\x00\x00\x18ftypmp42" + (b"ABCD1234" * 40000)
        status, res = post_upload(
            {
                "folder": "新车_上传测试",
                "title": "新车上传测试标题！",
                "shortTitle": "新车上传短标题！",
                "body": "这是通过上传接口提交的精简正文，控制在55个字符以内。",
                "tags": "#新车 #3Q智能 #评测 #科普 #实测",
                "comment": "你怎么看这款车？",
                "wechatAccount": "示例频道",
                "douyinAccounts": json.dumps(["demoA"]),
                "note": "接口上传测试",
            },
            {
                "video": ("新车成片.mp4", "video/mp4", video_bytes),
                "cover34": ("竖图.png", "image/png", png(108, 144)),
                "cover43": ("横图.png", "image/png", png(144, 108)),
            },
        )
        self.assertEqual(status, 201)
        self.assertTrue(res["ok"])
        self.assertTrue(res["ready"])
        self.assertEqual(res["entryId"], "待发布/新车_上传测试")
        self.assertEqual(res["warnings"], [])
        self.assertEqual(res["entry"]["scope"], "抖音「@demoA」")
        uploaded_dir = self.tmp / "待发布" / "新车_上传测试"
        self.assertGreater(res["entry"]["uploadedAt"], 0)
        self.assertEqual(float((uploaded_dir / ".uploaded-at").read_text()), res["entry"]["uploadedAt"])
        self.assertEqual((uploaded_dir / "新车成片.mp4").read_bytes(), video_bytes)
        self.assertTrue((uploaded_dir / "封面_3比4.png").is_file())
        self.assertTrue((uploaded_dir / "封面_4比3.png").is_file())
        self.assertTrue((uploaded_dir / "发布文案.txt").is_file())
        rows, _ = server.read_ledger(self.tmp)
        row = rows["新车_上传测试"]
        self.assertEqual(row["抖音 @demoA"], "未提交")
        self.assertEqual(row["抖音 示例乙"], "不发布")
        self.assertEqual(row["微信视频号"], "示例频道 未提交")
        self.assertEqual(row["备注"], "接口上传测试")

        # 2. Duplicate folder rejected without overwriting
        with self.assertRaises(HTTPError) as dup_err:
            post_upload(
                {"folder": "新车_上传测试", "title": "重复目录测试标题", "body": "重复测试正文内容。"},
                {"video": ("dup.mp4", "video/mp4", b"short")},
            )
        self.assertEqual(dup_err.exception.code, 400)
        self.assertEqual((uploaded_dir / "新车成片.mp4").read_bytes(), video_bytes)

        # 3. Invalid cover ratio rejected & staging dir cleaned up
        with self.assertRaises(HTTPError) as bad_cov:
            post_upload(
                {"folder": "坏封面测试", "title": "坏封面测试标题！", "body": "坏封面测试正文内容。"},
                {
                    "video": ("v.mp4", "video/mp4", b"data"),
                    "cover34": ("square.png", "image/png", png(120, 120)),
                },
            )
        self.assertEqual(bad_cov.exception.code, 400)
        self.assertFalse((self.tmp / "待发布" / "坏封面测试").exists())
        self.assertEqual(list((self.tmp / "待发布").glob(".upload-*")), [])

        # 4. Missing video rejected
        with self.assertRaises(HTTPError) as no_vid:
            post_upload({"folder": "缺视频", "title": "缺视频测试标题！", "body": "正文内容"}, {})
        self.assertEqual(no_vid.exception.code, 400)

        # 5. Bad video extension rejected
        with self.assertRaises(HTTPError) as bad_ext:
            post_upload({"folder": "坏格式", "title": "坏格式测试标题！", "body": "正文内容"}, {"video": ("bad.exe", "application/octet-stream", b"MZ")})
        self.assertEqual(bad_ext.exception.code, 400)

        # 6. Upload title must be 8-16 chars (including punctuation), shortTitle 8-16, body 1-55 chars
        for idx, bad_fields in enumerate([
            {"title": "七个字标题！！", "body": "合格正文内容。"},                            # 7 chars
            {"title": "一二三四五六七八九十一二三四五六？", "body": "合格正文内容。"},            # 17 chars
            {"title": "合格八字标题！！", "shortTitle": "短标六字！！", "body": "合格正文内容。"},  # short 6 chars
            {"title": "合格八字标题！！", "shortTitle": "一二三四五六七八九十一二三四五六！", "body": "合格正文内容。"},  # short 17 chars
            {"title": "合格八字标题！！", "body": ""},                                        # empty body
            {"title": "合格八字标题！！", "body": "正" * 56},                                  # 56 chars
        ]):
            fields = {"folder": f"字数超限测试_{idx}", **bad_fields}
            with self.assertRaises(HTTPError, msg=f"Should reject {fields}") as err:
                post_upload(fields, {"video": ("ok.mp4", "video/mp4", b"data")})
            self.assertEqual(err.exception.code, 400)

        # 7. Exact boundary lengths (16-char title with punctuation, 55-char body with punctuation) accepted
        b_status, b_res = post_upload(
            {"folder": "边界测试作品", "title": "新车到底值不值得买？一分钟看懂！", "body": "字" * 54 + "。"},
            {"video": ("ok.mp4", "video/mp4", b"data")},
        )
        self.assertEqual(b_status, 201)
        self.assertTrue(b_res["ok"])

    def schedule_fixture(self, dy, wx):
        server.move_entry_state(self.tmp, "待发布/测试作品", "发布中")
        server.update_ledger_row(self.tmp, "测试作品", {"抖音 @demoA": dy, "微信视频号": wx})

    def test_due_at_beijing_minute_only_after_last_platform_and_idempotent(self):
        self.schedule_fixture("已排期 · 2026-12-31 21:00（北京时间）",
                              "示例频道 已排期 · 2027-01-01 08:00（北京时间）")
        def tick(instant):
            self.assertEqual(server.auto_settle_schedules(self.tmp, datetime.fromisoformat(instant)), [])
            return server.read_ledger(self.tmp)[0]["测试作品"]
        before = tick("2026-12-31T20:59:59+08:00")
        self.assertIn("已排期", before["抖音 @demoA"])
        partial = tick("2026-12-31T13:00:00+00:00")
        self.assertIn("已发布 · 2026-12-31 21:00", partial["抖音 @demoA"])
        self.assertEqual(partial["微信视频号"], before["微信视频号"])
        self.assertEqual(partial["素材目录"], "发布中/测试作品")
        done = tick("2027-01-01T08:00:00+08:00")
        self.assertIn("示例频道 已发布 · 2027-01-01 08:00", done["微信视频号"])
        self.assertIn("按排期自动标记", done["微信视频号"])
        self.assertEqual(done["素材目录"], "已经发布/测试作品")
        self.assertEqual(done["备注"], before["备注"])
        self.assertEqual((self.tmp / done["素材目录"] / "video.mp4").read_bytes(), b"fake-mp4")
        self.assertEqual(tick("2027-01-03T23:59:00+08:00"), done)
        snap = server.get_snapshot(self.tmp)
        self.assertEqual(snap["counts"]["已经发布"], 1)
        self.assertEqual(snap["overdue"], [])
        self.assertEqual(snap["issues"], [])

    def test_server_catches_up_without_open_page_and_retries_locked_directory(self):
        self.schedule_fixture("已排期 · 2020-01-01 08:00", "不发布")
        with server.PanelServer(("127.0.0.1", 0), server.Panel) as httpd:
            httpd.pool = self.tmp
            with patch.object(Path, "rename", side_effect=PermissionError("文件占用")):
                httpd.service_actions()
            self.assertIn("文件占用", httpd.archive_errors[0])
            self.assertIn("已排期", server.read_ledger(self.tmp)[0]["测试作品"]["抖音 @demoA"])
            httpd.next_archive_check = 0
            httpd.service_actions()
            self.assertEqual(httpd.archive_errors, [])
            self.assertTrue((self.tmp / "已经发布" / "测试作品").is_dir())

    def test_schedule_does_not_infer_failure_pending_or_unsubmitted(self):
        self.schedule_fixture("已排期 · 2020-01-01 08:00", "示例频道 未提交")
        self.assertEqual(server.auto_settle_schedules(self.tmp), [])
        for status in ("未提交", "已提交待核验 · 2020-01-01 08:00", "已排期 · 2020-01-01 08:00（待核验）",
                       "已排期 · 2020-01-01 08:00 失败", "已排期 · 2020-02-31 21:00", "审核中"):
            wx = "示例频道 " + status
            server.update_ledger_row(self.tmp, "测试作品", {"微信视频号": wx})
            self.assertEqual(server.auto_settle_schedules(self.tmp), [])
            row = server.read_ledger(self.tmp)[0]["测试作品"]
            self.assertEqual(row["微信视频号"], wx)
            self.assertEqual(row["素材目录"], "发布中/测试作品")
            self.assertEqual(server.get_snapshot(self.tmp)["counts"]["发布中"], 1)

    def test_schedule_respects_state_task_guard_and_ledger_write_failure(self):
        server.update_ledger_row(self.tmp, "测试作品", {"抖音 @demoA":"已排期 · 2020-01-01 08:00", "微信视频号":"不发布"})
        self.assertEqual(server.auto_settle_schedules(self.tmp), [])
        self.assertTrue(self.folder.is_dir())
        entry_id = server.move_entry_state(self.tmp, "待发布/测试作品", "发布中")
        with patch.object(server, "CURRENT_RUN", {"status": "running", "entryId": entry_id}):
            self.assertEqual(server.auto_settle_schedules(self.tmp), [])
        guard = server.submission_guard(self.tmp, "测试作品", "抖音 @demoA")
        guard.parent.mkdir(parents=True)
        guard.touch()
        self.assertEqual(server.auto_settle_schedules(self.tmp), [])
        guard.unlink()
        with patch.object(server, "update_ledger_row", side_effect=OSError("台账占用")):
            self.assertIn("台账占用", server.auto_settle_schedules(self.tmp)[0])
        self.assertTrue((self.tmp / entry_id).is_dir())
        self.assertIn("已排期", server.read_ledger(self.tmp)[0]["测试作品"]["抖音 @demoA"])
        self.assertEqual(server.auto_settle_schedules(self.tmp), [])
        self.assertTrue((self.tmp / "已经发布" / "测试作品").is_dir())

    def test_copy_edit_cover_overwrite_overdue_settle_and_analytics(self):
        # 1. Inline copy editing updates 发布文案.txt, preserves scope, and syncs ledger title
        folder = self.tmp / "待发布" / "测试作品"
        (folder / "发布文案.txt").write_text(
            "发布标题\n旧标题测试内容！\n\n简介\n旧正文内容。\n\n话题\n#测试 #3Q\n\n指定发布范围\n仅视频号「示例频道」\n",
            encoding="utf-8",
        )
        res = server.save_entry_copy(
            self.tmp,
            "待发布/测试作品",
            {
                "title": "新标题已在线修改！",
                "shortTitle": "在线短标题测试！",
                "body": "在线修改后的精简正文。",
                "tags": "#新车 #3Q智能 #机械 #科普 #实测",
                "comment": "评论区互动问题？",
            },
            resolve_folder_fn=server.resolve_entry_folder,
            read_text_fn=server.read_text,
            parse_copy_fn=server.parse_copy,
            update_ledger_fn=server.update_ledger_row,
            max_title_len=server.MAX_TITLE_LEN,
        )
        self.assertTrue(res["ok"])
        self.assertEqual(res["title"], "新标题已在线修改！")
        self.assertEqual(res["parsedCopy"]["scope"], "仅视频号「示例频道」")
        self.assertEqual(res["parsedCopy"]["warnings"], [])
        rows, _ = server.read_ledger(self.tmp)
        self.assertEqual(rows["测试作品"]["作品"], "新标题已在线修改！")
        with self.assertRaises(ValueError):
            server.save_entry_copy(
                self.tmp,
                "待发布/测试作品",
                {"title": "超" * 30, "body": "正文"},
                resolve_folder_fn=server.resolve_entry_folder,
                read_text_fn=server.read_text,
                parse_copy_fn=server.parse_copy,
                update_ledger_fn=server.update_ledger_row,
            )

        # 2. Cover overwrite replaces existing slot atomically (even changing PNG -> JPEG), while default refuses
        first_png = png(90, 120)
        with self.assertRaises(ValueError):
            server.import_cover(folder, "34", first_png, overwrite=False)
        buf = BytesIO()
        Image.new("RGB", (90, 120), (10, 90, 200)).save(buf, format="JPEG")
        new_jpg = buf.getvalue()
        replaced_name = server.import_cover(folder, "34", new_jpg, overwrite=True)
        self.assertEqual(replaced_name, "封面_3比4.jpg")
        self.assertTrue((folder / "封面_3比4.jpg").is_file())
        self.assertEqual(len([p for p in folder.iterdir() if "3比4" in p.name or "竖" in p.name]), 1)

        # 3. Overdue schedule detection & settlement with auto-archive
        server.move_entry_state(self.tmp, "待发布/测试作品", "发布中")
        server.update_ledger_row(
            self.tmp,
            "测试作品",
            updates={
                "抖音 @demoA": "不发布",
                "抖音 示例乙": "不发布",
                "微信视频号": "示例频道 已排期 · 2026-01-02 08:00（北京时间）",
            },
            new_state="发布中",
        )
        snap = server.get_snapshot(self.tmp)
        self.assertEqual(len(snap["overdue"]), 1)
        self.assertEqual(snap["overdue"][0]["account"], "微信视频号")
        settled = server.settle_overdue_entries(
            self.tmp,
            {"autoArchive": True},
            snapshot_fn=server.get_snapshot,
            read_ledger_fn=server.read_ledger,
            update_ledger_fn=server.update_ledger_row,
            all_published_fn=server.all_targets_published,
            move_state_fn=server.move_entry_state,
        )
        self.assertEqual(settled["settled"], 1)
        self.assertEqual(settled["archivedEntries"], ["已经发布/测试作品"])
        self.assertTrue((self.tmp / "已经发布" / "测试作品").is_dir())
        rows_after, _ = server.read_ledger(self.tmp)
        self.assertIn("示例频道 已发布 · 2026-01-02 08:00", rows_after["测试作品"]["微信视频号"])

        # 4. Analytics summary & path-traversal safety
        board_dir = self.tmp / "媒体工作台" / "workspace" / "可视化看板"
        board_dir.mkdir(parents=True, exist_ok=True)
        (board_dir / "index.html").write_text("<!doctype html><title>board</title>", encoding="utf-8")
        (board_dir / "data.js").write_text(
            'window.DASHBOARD_DATA = {"generatedAt":"2026-12-29 16:00","accounts":[{"name":"示例频道","workCount":2,"totalPlay":1500}],"works":[{"play":1000,"like":50},{"play":500,"like":30}],"douyinWorks":[]};',
            encoding="utf-8",
        )
        summary = server.read_analytics_summary(self.tmp / "媒体工作台")
        self.assertTrue(summary["installed"])
        self.assertTrue(summary["hasData"])
        self.assertEqual(summary["accountCount"], 1)
        self.assertEqual(summary["workCount"], 2)
        self.assertEqual(summary["totalPlays"], 1500)
        self.assertEqual(summary["totalLikes"], 80)
        # Nested build-data.mjs window.DATA schema + ISO timestamp -> Beijing time
        (board_dir / "data.js").write_text(
            'window.DATA = {"generatedAt":"2026-12-29T01:59:06.976Z","accounts":[{"name":"视频号甲","works":[{"plays":2400,"likes":90}]}],"douyin":[{}]};',
            encoding="utf-8",
        )
        nested = server.read_analytics_summary(self.tmp / "媒体工作台")
        self.assertEqual(nested["generatedAt"], "2026-12-29 09:59")
        self.assertEqual(nested["workCount"], 1)
        self.assertEqual(nested["douyinWorkCount"], 1)
        self.assertEqual(nested["totalPlays"], 2400)
        self.assertEqual(nested["totalLikes"], 90)
        self.assertIsNotNone(server.serve_analytics_asset(self.tmp / "媒体工作台", "/analytics/"))
        self.assertIsNone(server.serve_analytics_asset(self.tmp / "媒体工作台", "/analytics/../../secret.txt"))


    def test_account_dashboard_latest_owned_snapshot_only(self):
        base = self.tmp / "workspace" / ".data"
        wx = base / "sph" / "频道" / "2026-12-10"
        dy = base / "douyin" / "demo"
        wx.mkdir(parents=True)
        dy.mkdir(parents=True)
        data = {"account": {"finder": "频道", "user": "隐私字段"}, "works": [
            {"id": "a", "desc": "站外作品", "status": "正常", "plays": 100, "play3s": 60.5,
             "likes": 4, "comments": 1, "forwards": 2, "favs": 1, "threads": [
                 {"author": "访客", "text": "测试", "mine": False, "secret": "隐私字段"}]},
            {"id": "b", "status": "正常", "scheduled": True},
            {"id": "c", "status": "正常", "date": "2099-01-01 12:00"},
            {"id": "d", "status": "正常"}], "capturedIds": ["a", "b", "c"]}
        (wx / "data.json").write_text(json.dumps(data), encoding="utf8")
        (dy / "data.json").write_text(json.dumps({"account": {"label": "抖音 其他"}, "works": data["works"]}), encoding="utf8")
        result = server.read_account_videos(self.tmp, ["频道"], {"demo": {"label": "抖音 示例"}})
        self.assertNotIn("隐私字段", str(result))
        a, b = result["accounts"]
        self.assertEqual([w["published"] for w in a["works"]], [True, False, False])
        self.assertEqual(a["works"][0]["interaction"], 8)
        self.assertEqual(a["works"][0]["play3s"], 60.5)
        self.assertNotIn("threads", a["works"][0])
        self.assertNotIn("commentState", a)
        self.assertEqual(a["works"][0]["comments"], 1)
        self.assertIsNone(a["works"][1]["interaction"])
        self.assertIsNone(a["works"][1]["likes"])
        self.assertEqual(b["works"], [])
        self.assertFalse(b["updated"])


class LiveSnapshotTests(unittest.TestCase):
    @unittest.skipUnless((POOL_ROOT / "发布管理.md").exists(), "尚未初始化发布池")
    def test_real_pool_snapshot_has_zero_issues(self):
        snap = server.get_snapshot(POOL_ROOT)
        self.assertEqual(snap["issues"], [])
        for state in server.STATES:
            folders = {p.name for p in (POOL_ROOT / state).iterdir() if p.is_dir() and not p.name.startswith(".")}
            entries = [e for e in snap["entries"] if e["state"] == state]
            self.assertEqual(snap["counts"][state], len(entries))
            self.assertEqual(folders, {e["directory"] for e in entries if e["directory"]})
        self.assertIn("quota", snap)
        self.assertTrue(len(snap["quota"]["suggestedSlots"]) >= 4)


if __name__ == "__main__":
    unittest.main(verbosity=2)
