"""Comprehensive unit and end-to-end tests for Delta V1/V2."""

from __future__ import annotations

import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from delta.core.auth import AuthStore
from delta.core.data_store import load_data, save_data
from delta.core.server import create_server
from delta.services.bucket_list import (
    add_bucket_item,
    delete_bucket_item,
    list_bucket_items,
    update_bucket_item,
)
from delta.services.goals import (
    add_goal,
    get_active_goals,
    list_goals,
    reset_goal_start_date,
    update_goal_deadline,
    update_goal_status,
)
from delta.services.logs import get_history_logs, upsert_daily_log
from delta.services.mindmap import normalize_mind_map
from delta.services.reports import build_monthly_report, build_weekly_report
from delta.services.resources import (
    add_goal_section,
    add_goal_source,
    classify_attachment,
    delete_goal_attachment,
    delete_goal_section,
    delete_goal_source,
    find_attachment,
    get_goal_resources,
    get_notes_tree,
    rename_goal_section,
    save_goal_attachment,
    update_goal_mind_map,
    update_goal_notes,
)
from delta.services.schedules import (
    add_schedule,
    delete_schedule,
    export_schedules_ics,
    list_schedules,
    update_schedule,
)
from delta.services.sync import apply_operations
from delta.services.time_tracking import (
    add_time_log,
    delete_time_log,
    get_time_summary,
    list_time_logs,
)


class TestDataStore(unittest.TestCase):
    def test_load_creates_default_file_when_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_file = Path(tmp) / "delta_data.json"
            loaded = load_data(data_file)
            self.assertEqual(loaded["goals"], [])
            self.assertEqual(loaded["daily_logs"], [])
            self.assertEqual(loaded["goal_notes"], {})
            self.assertEqual(loaded["schedules"], [])
            self.assertEqual(loaded["time_logs"], [])
            self.assertTrue(data_file.exists())

    def test_legacy_v1_json_upgrades_without_data_loss(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_file = Path(tmp) / "delta_data.json"
            legacy = {
                "goals": [
                    {
                        "id": "g1",
                        "title": "Python Practice",
                        "start_date": "2026-12-21",
                        "deadline": None,
                        "status": "active",
                    }
                ],
                "daily_logs": [],
            }
            data_file.write_text(json.dumps(legacy, indent=2), encoding="utf-8")

            loaded = load_data(data_file)
            self.assertEqual(loaded["goals"], legacy["goals"])
            self.assertEqual(loaded["goal_notes"], {})
            self.assertEqual(loaded["schedules"], [])
            self.assertEqual(loaded["time_logs"], [])

    def test_save_is_atomic_utf8_and_two_space_indented(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_file = Path(tmp) / "delta_data.json"
            sample = {
                "goals": [
                    {
                        "id": "g1",
                        "title": "Café Study — Python",
                        "start_date": "2026-12-21",
                        "deadline": None,
                        "status": "active",
                    }
                ],
                "daily_logs": [],
                "goal_notes": {},
                "schedules": [],
                "time_logs": [],
                "bucket_list": [],
            }
            save_data(sample, data_file)
            self.assertEqual(list(Path(tmp).glob("*.tmp")), [])
            raw = data_file.read_text(encoding="utf-8")
            self.assertIn("Café Study — Python", raw)
            self.assertIn('\n  "goals": [\n    {\n', raw)
            self.assertIn('"deadline": null', raw)
            self.assertEqual(load_data(data_file), sample)

    def test_corrupt_json_raises_without_wiping_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_file = Path(tmp) / "delta_data.json"
            data_file.write_text("{broken json", encoding="utf-8")
            with self.assertRaises(ValueError):
                load_data(data_file)
            self.assertEqual(data_file.read_text(encoding="utf-8"), "{broken json")


class TestAuthStore(unittest.TestCase):
    def test_register_migrates_legacy_data_and_isolates_users(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            legacy_file = base / "delta_data.json"
            save_data(
                {
                    "goals": [
                        {
                            "id": "g1",
                            "title": "Legacy Goal",
                            "start_date": "2026-12-20",
                            "deadline": None,
                            "status": "active",
                        }
                    ],
                    "daily_logs": [],
                },
                legacy_file,
            )

            store = AuthStore(base, legacy_data_path=legacy_file)
            self.assertFalse(store.has_users())
            self.assertTrue(store.has_legacy_data())

            u1, t1, migrated1 = store.register(
                username="alice",
                password="password123",
                display_name="Alice",
            )
            self.assertTrue(migrated1)
            self.assertTrue(legacy_file.exists())
            u1_data = load_data(store.get_user_data_path(u1["id"]))
            self.assertEqual(u1_data["goals"][0]["title"], "Legacy Goal")

            with self.assertRaises(ValueError):
                store.register(username="Alice", password="password456")

            u2, t2, migrated2 = store.register(username="alex", password="password456")
            self.assertFalse(migrated2)
            u2_data = load_data(store.get_user_data_path(u2["id"]))
            self.assertEqual(u2_data["goals"], [])

            with self.assertRaises(ValueError):
                store.login(username="alice", password="wrong")
            logged_in, t3 = store.login(username="alice", password="password123")
            self.assertEqual(logged_in["id"], u1["id"])
            self.assertEqual(store.get_user_by_token(t3)["username"], "alice")

            store.logout(t1)
            self.assertIsNone(store.get_user_by_token(t1))
            self.assertIsNotNone(store.get_user_by_token(t2))


class TestGoalsAndLogs(unittest.TestCase):
    def test_goal_lifecycle_and_active_only_upsert(self) -> None:
        data = {"goals": [], "daily_logs": []}
        g1 = add_goal(data, title="Python Practice", deadline="2027-01-20", today="2026-12-21")
        g2 = add_goal(data, title="Flute Practice", deadline="", today="2026-12-21")
        add_goal(data, title="Reading", status="paused", today="2026-12-21")

        self.assertIsNone(g2["deadline"])
        self.assertEqual([g["id"] for g in get_active_goals(data)], ["g1", "g2"])
        self.assertEqual([g["id"] for g in list_goals(data, "paused")], ["g3"])

        _, created1 = upsert_daily_log(
            data,
            attendance={"g1": "present", "g2": "missed"},
            goods="Day 1",
            log_date="2026-12-21",
        )
        self.assertTrue(created1)

        updated, created2 = upsert_daily_log(
            data,
            attendance={"g1": "present", "g2": "present"},
            goods="Edited",
            log_date="2026-12-21",
        )
        self.assertFalse(created2)
        self.assertEqual(len(data["daily_logs"]), 1)
        self.assertEqual(updated["attendance"], {"g1": "present", "g2": "present"})

        update_goal_status(data, "g2", "paused")
        update_goal_deadline(data, "g1", None)
        reset_goal_start_date(data, "g1", today="2026-12-22")
        self.assertIsNone(g1["deadline"])
        self.assertEqual(g1["start_date"], "2026-12-22")
        self.assertEqual(len(data["daily_logs"]), 1)

        history = get_history_logs(data)
        self.assertEqual(history[0]["attendance_summary"]["label"], "2/2 Present")


class TestV2Modules(unittest.TestCase):
    def test_resources_notes_and_sources(self) -> None:
        data = {"goals": [], "daily_logs": []}
        add_goal(data, title="Python", today="2026-12-21")
        update_goal_notes(data, "g1", "Focus on decorators and generators.")

        src = add_goal_source(
            data,
            "g1",
            title="Python Docs",
            url="https://docs.python.org/3/",
            source_type="article",
            notes="Official reference",
            today="2026-12-21",
        )
        self.assertEqual(src["id"], "s1")

        with self.assertRaises(ValueError):
            add_goal_source(data, "g1", title="Bad Link", url="javascript:alert(1)")

        bundle = get_goal_resources(data, "g1")
        self.assertIn("decorators", bundle["notes"])
        self.assertEqual(len(bundle["sources"]), 1)

        delete_goal_source(data, "g1", "s1")
        self.assertEqual(get_goal_resources(data, "g1")["sources"], [])

    def test_subsections_and_file_attachments(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            files_dir = Path(tmp) / "files"
            data = {"goals": [], "daily_logs": []}
            add_goal(data, title="Data Science", today="2026-12-21")

            sec1 = add_goal_section(data, "g1", title="Linear Algebra")
            sec2 = add_goal_section(data, "g1", title="Eigenvalues", parent_section_id=sec1["id"])
            rename_goal_section(data, "g1", sec2["id"], title="Eigenvalues & Vectors")

            tree = get_notes_tree(data)
            self.assertEqual(tree[0]["sections"][0]["title"], "Linear Algebra")
            self.assertEqual(tree[0]["sections"][0]["children"][0]["title"], "Eigenvalues & Vectors")

            update_goal_notes(data, "g1", "Av = λv", section_id=sec2["id"])
            ppt = save_goal_attachment(
                data,
                "g1",
                filename="lecture 1.pptx",
                content=b"PK\x03\x04fake-pptx",
                files_dir=files_dir,
                section_id=sec2["id"],
                today="2026-12-21",
            )
            img = save_goal_attachment(
                data,
                "g1",
                filename="diagram.png",
                content=b"\x89PNG\r\n\x1a\nfake",
                files_dir=files_dir,
                section_id=sec2["id"],
                today="2026-12-21",
            )
            self.assertEqual(ppt["category"], "presentation")
            self.assertEqual(classify_attachment("paper.docx"), "document")
            self.assertEqual(img["category"], "image")
            self.assertEqual(find_attachment(data, ppt["id"])["filename"], "lecture_1.pptx")

            # Deleting single attachment removes disk file
            delete_goal_attachment(data, "g1", img["id"], files_dir=files_dir, section_id=sec2["id"])
            self.assertFalse((files_dir / img["stored_name"]).exists())

            # Deleting parent section cascades to nested attachment files
            ppt_path = files_dir / ppt["stored_name"]
            self.assertTrue(ppt_path.exists())
            delete_goal_section(data, "g1", sec1["id"], files_dir=files_dir)
            self.assertFalse(ppt_path.exists())
            self.assertEqual(get_notes_tree(data)[0]["sections"], [])

    def test_schedules_and_ics_export(self) -> None:
        data = {"goals": [], "daily_logs": []}
        add_goal(data, title="Flute", today="2026-12-21")
        item = add_schedule(
            data,
            title="Practice Flute",
            time="18:30",
            days=["mon", "wed", "fri"],
            goal_id="g1",
            notes="Long tones",
        )
        self.assertEqual(item["id"], "sch1")
        self.assertEqual(list_schedules(data)[0]["goal_title"], "Flute")

        update_schedule(data, "sch1", {"time": "19:00"})
        ics = export_schedules_ics(data, reference_date="2026-12-21")
        self.assertIn("BEGIN:VCALENDAR", ics)
        self.assertIn("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR", ics)
        self.assertIn("BEGIN:VALARM", ics)
        self.assertIn("190000", ics)

        delete_schedule(data, "sch1")
        self.assertEqual(list_schedules(data), [])

    def test_time_tracking_and_reports(self) -> None:
        data = {"goals": [], "daily_logs": []}
        add_goal(data, title="Python", today="2026-12-01")
        add_goal(data, title="Flute", today="2026-12-01")

        # 2026-12-21 is a Monday
        upsert_daily_log(data, attendance={"g1": "present", "g2": "missed"}, log_date="2026-12-21")
        upsert_daily_log(data, attendance={"g1": "present", "g2": "present"}, log_date="2026-12-22")

        add_time_log(data, goal_id="g1", duration_minutes=60, log_date="2026-12-21", note="Functions")
        t2 = add_time_log(data, goal_id="g2", duration_minutes=30, log_date="2026-12-22", note="Scales")
        add_time_log(data, goal_id="g1", duration_minutes=45, log_date="2026-12-05", note="Earlier in month")
        add_time_log(data, goal_id="g1", duration_minutes=90, log_date="2026-11-15", note="Last month")

        summary = get_time_summary(data, today="2026-12-22")
        self.assertEqual(summary["totals"]["daily_minutes"], 30)
        self.assertEqual(summary["totals"]["weekly_minutes"], 90)
        self.assertEqual(summary["totals"]["monthly_minutes"], 135)
        self.assertEqual(summary["totals"]["overall_minutes"], 225)
        self.assertEqual(len(list_time_logs(data)), 4)

        weekly = build_weekly_report(data, reference_date="2026-12-22")
        self.assertEqual(len(weekly["daily"]), 7)
        self.assertEqual(weekly["summary"]["present"], 3)
        self.assertEqual(weekly["summary"]["total_checks"], 4)
        self.assertEqual(weekly["summary"]["attendance_rate"], 75)
        self.assertEqual(weekly["summary"]["total_minutes"], 90)

        monthly = build_monthly_report(data, month="2026-12")
        self.assertEqual(len(monthly["daily"]), 31)
        self.assertEqual(monthly["summary"]["total_minutes"], 135)

        delete_time_log(data, t2["id"])
        self.assertEqual(len(list_time_logs(data)), 3)

    def test_sync_replay_v2_operations(self) -> None:
        data = {"goals": [], "daily_logs": []}
        result = apply_operations(
            data,
            [
                {
                    "type": "add_goal",
                    "temp_id": "g_tmp_1",
                    "payload": {"title": "Guitar", "start_date": "2026-12-21", "deadline": None, "status": "active"},
                },
                {"type": "update_goal_notes", "payload": {"goal_id": "g_tmp_1", "notes": "Chords"}},
                {
                    "type": "add_source",
                    "payload": {"goal_id": "g_tmp_1", "title": "JustinGuitar", "url": "https://justinguitar.com", "source_type": "course"},
                },
                {
                    "type": "add_schedule",
                    "payload": {"title": "Play Guitar", "time": "20:00", "days": ["mon", "thu"], "goal_id": "g_tmp_1"},
                },
                {
                    "type": "add_time_log",
                    "payload": {"goal_id": "g_tmp_1", "duration_minutes": 40, "date": "2026-12-21", "note": "Practice"},
                },
            ],
            today="2026-12-21",
        )
        self.assertEqual(result["applied_count"], 5)
        self.assertEqual(result["id_map"], {"g_tmp_1": "g1"})
        self.assertEqual(data["goal_notes"]["g1"]["notes"], "Chords")
        self.assertEqual(data["schedules"][0]["goal_id"], "g1")
        self.assertEqual(data["time_logs"][0]["goal_id"], "g1")


class TestServerEndToEnd(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.data_file = Path(self._tmp.name) / "delta_data.json"
        self.current_day = "2026-12-21"
        self.token: str | None = None
        self.server = create_server(
            host="127.0.0.1",
            port=0,
            data_path=self.data_file,
            today_provider=lambda: self.current_day,
        )
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._opener = build_opener(ProxyHandler({}))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self._tmp.cleanup()

    def _request(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        *,
        auth: bool = True,
    ) -> tuple[int, dict]:
        data = None
        headers = {}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if auth and self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        req = Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with self._opener.open(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def test_full_v2_authenticated_workflow(self) -> None:
        # 1. Protected routes require authentication
        status, _ = self._request("GET", "/api/today", auth=False)
        self.assertEqual(status, 401)

        # 2. Register first account
        status, auth_status = self._request("GET", "/api/auth/status", auth=False)
        self.assertEqual(status, 200)
        self.assertFalse(auth_status["has_users"])

        status, reg = self._request(
            "POST",
            "/api/auth/register",
            {"username": "tester", "password": "secretpassword", "display_name": "Tester"},
            auth=False,
        )
        self.assertEqual(status, 201)
        self.token = reg["token"]

        # 3. Goals + Notes/Sources + Check-in + Time + Schedule + Reports
        status, g1 = self._request("POST", "/api/goals", {"title": "Python Practice", "deadline": "2027-01-20"})
        self.assertEqual(status, 201)
        gid = g1["goal"]["id"]

        status, _ = self._request("PUT", f"/api/goals/{gid}/notes", {"notes": "Asyncio basics"})
        self.assertEqual(status, 200)
        status, src = self._request(
            "POST",
            f"/api/goals/{gid}/sources",
            {"title": "Docs", "url": "https://docs.python.org", "source_type": "article"},
        )
        self.assertEqual(status, 201)
        status, res_bundle = self._request("GET", f"/api/goals/{gid}/resources")
        self.assertEqual(status, 200)
        self.assertEqual(res_bundle["notes"], "Asyncio basics")
        self.assertEqual(len(res_bundle["sources"]), 1)

        status, _ = self._request(
            "POST",
            "/api/today",
            {"attendance": {gid: "present"}, "goods": "Great session", "bads": "", "notes": "Continue"},
        )
        self.assertEqual(status, 201)
        status, _ = self._request(
            "POST",
            "/api/today",
            {"attendance": {gid: "present"}, "goods": "Updated", "bads": "", "notes": "Updated"},
        )
        self.assertEqual(status, 200)

        status, _ = self._request("POST", "/api/time", {"goal_id": gid, "duration_minutes": 45, "note": "Focused"})
        self.assertEqual(status, 201)
        status, time_resp = self._request("GET", "/api/time")
        self.assertEqual(status, 200)
        self.assertEqual(time_resp["summary"]["totals"]["daily_minutes"], 45)

        status, _ = self._request(
            "POST",
            "/api/schedules",
            {"title": "Evening Python", "time": "19:30", "days": ["mon", "wed"], "goal_id": gid},
        )
        self.assertEqual(status, 201)

        ics_req = Request(
            f"{self.base_url}/api/schedules/export.ics",
            headers={"Authorization": f"Bearer {self.token}"},
        )
        with self._opener.open(ics_req, timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertIn("text/calendar", resp.headers.get("Content-Type", ""))
            self.assertIn("BEGIN:VCALENDAR", resp.read().decode("utf-8"))

        status, weekly = self._request("GET", "/api/reports/weekly?date=2026-12-21")
        self.assertEqual(status, 200)
        self.assertEqual(weekly["summary"]["attendance_rate"], 100)
        self.assertEqual(weekly["summary"]["total_minutes"], 45)

        status, monthly = self._request("GET", "/api/reports/monthly?month=2026-12")
        self.assertEqual(status, 200)
        self.assertEqual(monthly["summary"]["total_minutes"], 45)

        # CORS preflight allows Authorization header for Capacitor
        preflight = Request(
            f"{self.base_url}/api/sync",
            headers={"Origin": "https://localhost"},
            method="OPTIONS",
        )
        with self._opener.open(preflight, timeout=5) as resp:
            self.assertEqual(resp.status, 204)
            self.assertIn("Authorization", resp.headers.get("Access-Control-Allow-Headers", ""))

        # Delete source cleans up
        status, _ = self._request("DELETE", f"/api/goals/{gid}/sources/{src['source']['id']}")
        self.assertEqual(status, 200)

        # Sub-sections & binary file upload/download
        status, sec_resp = self._request("POST", f"/api/goals/{gid}/sections", {"title": "Slides"})
        self.assertEqual(status, 201)
        sec_id = sec_resp["section"]["id"]

        status, tree_resp = self._request("GET", "/api/notes/tree")
        self.assertEqual(status, 200)
        self.assertEqual(tree_resp["tree"][0]["sections"][0]["id"], sec_id)

        upload_req = Request(
            f"{self.base_url}/api/goals/{gid}/attachments?section_id={sec_id}",
            data=b"hello-slides",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                "X-Filename": "deck.pptx",
            },
            method="POST",
        )
        with self._opener.open(upload_req, timeout=5) as resp:
            self.assertEqual(resp.status, 201)
            att = json.loads(resp.read().decode("utf-8"))["attachment"]
            self.assertEqual(att["category"], "presentation")

        dl_req = Request(
            f"{self.base_url}/api/files/{att['id']}",
            headers={"Authorization": f"Bearer {self.token}"},
        )
        with self._opener.open(dl_req, timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(resp.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertIn("attachment", resp.headers.get("Content-Disposition", ""))
            self.assertEqual(resp.read(), b"hello-slides")

        # Cleanup attachment
        status, _ = self._request(
            "DELETE",
            f"/api/goals/{gid}/attachments/{att['id']}?section_id={sec_id}",
        )
        self.assertEqual(status, 200)

        # CORS preflight allows X-Filename header
        preflight_att = Request(
            f"{self.base_url}/api/goals/{gid}/attachments",
            headers={"Origin": "https://localhost"},
            method="OPTIONS",
        )
        with self._opener.open(preflight_att, timeout=5) as resp:
            self.assertEqual(resp.status, 204)
            self.assertIn("X-Filename", resp.headers.get("Access-Control-Allow-Headers", ""))

        # Bucket list CRUD + mind-map sync + goal notes mind-map
        status, b_resp = self._request(
            "POST",
            "/api/bucket-list",
            {"title": "Visit Kyoto", "category": "Travel"},
        )
        self.assertEqual(status, 201)
        bid = b_resp["item"]["id"]

        b_map = {
            "nodes": [
                {"id": "n1", "parent_id": None, "title": "Visit Kyoto", "done": False, "color": "accent", "x": 0, "y": 0},
                {"id": "n2", "parent_id": "n1", "title": "Book flights", "done": True, "color": "emerald", "x": 210, "y": 0},
                {"id": "n3", "parent_id": "n1", "title": "Plan shrines", "done": False, "color": "gold", "x": -210, "y": 0},
            ]
        }
        status, b_upd = self._request("PATCH", f"/api/bucket-list/{bid}", {"mind_map": b_map})
        self.assertEqual(status, 200)
        self.assertEqual(b_upd["item"]["sub_done_count"], 1)
        self.assertEqual(b_upd["item"]["sub_total_count"], 2)

        status, b_list = self._request("GET", "/api/bucket-list?status=todo")
        self.assertEqual(status, 200)
        self.assertEqual(len(b_list["items"]), 1)

        status, _ = self._request("DELETE", f"/api/bucket-list/{bid}")
        self.assertEqual(status, 200)

        status, gm_resp = self._request(
            "PUT",
            f"/api/goals/{gid}/mindmap?section_id={sec_id}",
            {"mind_map": b_map},
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(gm_resp["mind_map"]["nodes"]), 3)


class TestBucketListAndMindMap(unittest.TestCase):
    def test_mind_map_fixes_cycles_and_bucket_list_syncs_root_title(self) -> None:
        cycled = {
            "nodes": [
                {"id": "n1", "parent_id": None, "title": "Root", "x": 0, "y": 0},
                {"id": "n2", "parent_id": "n3", "title": "A", "x": 100, "y": 0},
                {"id": "n3", "parent_id": "n2", "title": "B", "x": -100, "y": 0},
            ]
        }
        normalized = normalize_mind_map(cycled, "Fallback")
        parents = {n["id"]: n["parent_id"] for n in normalized["nodes"]}
        self.assertIsNone(parents["n1"])
        # Cycle must be broken safely by attaching to root
        self.assertTrue(parents["n2"] == "n1" or parents["n3"] == "n1")

        data = {"goals": [], "daily_logs": []}
        item = add_bucket_item(data, title="Run Marathon", category="Health", today="2026-12-22")
        self.assertEqual(item["id"], "b1")
        updated = update_bucket_item(data, "b1", {"title": "Run Full Marathon", "done": True})
        self.assertEqual(updated["mind_map"]["nodes"][0]["title"], "Run Full Marathon")
        self.assertEqual(len(list_bucket_items(data, status="done")), 1)
        self.assertEqual(len(list_bucket_items(data, status="todo")), 0)

        # Notes mind-map helper
        add_goal(data, title="Python", today="2026-12-22")
        res = update_goal_mind_map(data, "g1", normalized)
        self.assertEqual(len(res["mind_map"]["nodes"]), 3)

        delete_bucket_item(data, "b1")
        self.assertEqual(list_bucket_items(data), [])


if __name__ == "__main__":
    unittest.main()
