"""Comprehensive unit and end-to-end tests for Delta V1 MVP."""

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

from data_store import load_data, save_data
from goals import (
    add_goal,
    get_active_goals,
    list_goals,
    reset_goal_start_date,
    update_goal_deadline,
    update_goal_status,
)
from logs import get_history_logs, upsert_daily_log
from server import create_server
from sync import apply_operations


class TestDataStore(unittest.TestCase):
    def test_load_creates_default_file_when_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_file = Path(tmp) / "delta_data.json"
            self.assertFalse(data_file.exists())

            loaded = load_data(data_file)
            self.assertEqual(loaded, {"goals": [], "daily_logs": []})
            self.assertTrue(data_file.exists())

            raw = data_file.read_text(encoding="utf-8")
            self.assertEqual(
                raw,
                '{\n  "goals": [],\n  "daily_logs": []\n}\n',
            )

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
            }
            save_data(sample, data_file)

            leftover_tmp = list(Path(tmp).glob("*.tmp"))
            self.assertEqual(leftover_tmp, [])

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


class TestGoalsLogic(unittest.TestCase):
    def test_add_goal_defaults_and_null_deadline(self) -> None:
        data = {"goals": [], "daily_logs": []}
        g1 = add_goal(data, title="Python Practice", deadline="2027-01-20", today="2026-12-21")
        g2 = add_goal(data, title="Flute Practice", deadline="", today="2026-12-21")
        g3 = add_goal(data, title="Reading", deadline=None, status="paused", today="2026-12-21")

        self.assertEqual(g1["id"], "g1")
        self.assertEqual(g1["start_date"], "2026-12-21")
        self.assertEqual(g1["deadline"], "2027-01-20")
        self.assertEqual(g1["status"], "active")

        self.assertEqual(g2["id"], "g2")
        self.assertIsNone(g2["deadline"])

        self.assertEqual(g3["id"], "g3")
        self.assertIsNone(g3["deadline"])
        self.assertEqual(g3["status"], "paused")

        self.assertEqual([g["id"] for g in get_active_goals(data)], ["g1", "g2"])
        self.assertEqual([g["id"] for g in list_goals(data, "paused")], ["g3"])

    def test_validation_rejects_bad_inputs(self) -> None:
        data = {"goals": [], "daily_logs": []}
        with self.assertRaises(ValueError):
            add_goal(data, title="   ", today="2026-12-21")
        with self.assertRaises(ValueError):
            add_goal(data, title="Test", deadline="2026-02-30", today="2026-12-21")
        with self.assertRaises(ValueError):
            add_goal(data, title="Test", status="archived", today="2026-12-21")

    def test_status_deadline_and_reset_preserve_history(self) -> None:
        data = {"goals": [], "daily_logs": []}
        goal = add_goal(data, title="Python Practice", deadline="2027-01-20", today="2026-12-10")
        upsert_daily_log(
            data,
            attendance={goal["id"]: "present"},
            goods="Solved two exercises.",
            log_date="2026-12-10",
        )

        update_goal_status(data, "g1", "paused")
        self.assertEqual(goal["status"], "paused")
        update_goal_status(data, "g1", "completed")
        self.assertEqual(goal["status"], "completed")
        update_goal_status(data, "g1", "active")
        self.assertEqual(goal["status"], "active")

        update_goal_deadline(data, "g1", None)
        self.assertIsNone(goal["deadline"])
        update_goal_deadline(data, "g1", "2027-02-15")
        self.assertEqual(goal["deadline"], "2027-02-15")

        reset_goal_start_date(data, "g1", today="2026-12-21")
        self.assertEqual(goal["start_date"], "2026-12-21")
        self.assertEqual(len(data["daily_logs"]), 1)
        self.assertEqual(data["daily_logs"][0]["attendance"], {"g1": "present"})


class TestLogsAndHistory(unittest.TestCase):
    def test_empty_goals_checkin(self) -> None:
        data = {"goals": [], "daily_logs": []}
        entry, created = upsert_daily_log(
            data,
            attendance={},
            goods="Planned my goals.",
            bads="",
            notes="Start tomorrow.",
            log_date="2026-12-21",
        )
        self.assertTrue(created)
        self.assertEqual(entry["attendance"], {})

        history = get_history_logs(data)
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["attendance_summary"]["label"], "0/0 Present")

    def test_upsert_overwrites_same_date_without_duplicate(self) -> None:
        data = {"goals": [], "daily_logs": []}
        add_goal(data, title="Python Practice", today="2026-12-21")
        add_goal(data, title="Flute Practice", today="2026-12-21")

        _, created_first = upsert_daily_log(
            data,
            attendance={"g1": "present", "g2": "missed"},
            goods="First draft",
            bads="Tired",
            notes="Note 1",
            log_date="2026-12-21",
        )
        self.assertTrue(created_first)

        updated, created_second = upsert_daily_log(
            data,
            attendance={"g1": "present", "g2": "present"},
            goods="Updated reflection",
            bads="None",
            notes="Note 2",
            log_date="2026-12-21",
        )
        self.assertFalse(created_second)
        self.assertEqual(len(data["daily_logs"]), 1)
        self.assertEqual(updated["attendance"], {"g1": "present", "g2": "present"})
        self.assertEqual(updated["goods"], "Updated reflection")

    def test_active_only_enforcement_and_preserving_paused_history_on_update(self) -> None:
        data = {"goals": [], "daily_logs": []}
        add_goal(data, title="Python Practice", today="2026-12-21")
        add_goal(data, title="Flute Practice", today="2026-12-21")

        # Missing active goal rejected
        with self.assertRaises(ValueError):
            upsert_daily_log(data, attendance={"g1": "present"}, log_date="2026-12-21")

        # Initial full check-in
        upsert_daily_log(
            data,
            attendance={"g1": "present", "g2": "missed"},
            goods="Started.",
            log_date="2026-12-21",
        )

        # Pause g2; direct submission for paused goal is rejected
        update_goal_status(data, "g2", "paused")
        with self.assertRaises(ValueError):
            upsert_daily_log(
                data,
                attendance={"g1": "present", "g2": "present"},
                log_date="2026-12-21",
            )

        # Updating today's log with only active goal g1 preserves g2's historical entry
        updated, created = upsert_daily_log(
            data,
            attendance={"g1": "missed"},
            goods="Edited.",
            log_date="2026-12-21",
        )
        self.assertFalse(created)
        self.assertEqual(updated["attendance"], {"g1": "missed", "g2": "missed"})

    def test_history_sorting_resolution_and_filters(self) -> None:
        data = {"goals": [], "daily_logs": []}
        add_goal(data, title="Python Practice", today="2026-12-19")
        add_goal(data, title="Flute Practice", today="2026-12-19")

        upsert_daily_log(
            data,
            attendance={"g1": "present", "g2": "missed"},
            goods="Day 1",
            log_date="2026-12-19",
        )
        update_goal_status(data, "g2", "paused")
        upsert_daily_log(
            data,
            attendance={"g1": "present"},
            goods="Day 2",
            log_date="2026-12-21",
        )

        # Verify reverse-chronological order & title resolution
        all_logs = get_history_logs(data)
        self.assertEqual([item["date"] for item in all_logs], ["2026-12-21", "2026-12-19"])
        self.assertEqual(all_logs[0]["attendance_summary"]["label"], "1/1 Present")
        self.assertEqual(all_logs[1]["attendance_summary"]["label"], "1/2 Present")
        self.assertEqual(
            [e["display"] for e in all_logs[1]["attendance_entries"]],
            ["Python Practice: Present", "Flute Practice: Missed"],
        )

        # Filter by date
        by_date = get_history_logs(data, filter_date="2026-12-19")
        self.assertEqual([item["date"] for item in by_date], ["2026-12-19"])

        # Filter by goal_id
        by_goal = get_history_logs(data, filter_goal_id="g2")
        self.assertEqual([item["date"] for item in by_goal], ["2026-12-19"])


class TestServerEndToEnd(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.data_file = Path(self._tmp.name) / "delta_data.json"
        self.current_day = "2026-12-21"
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

    def _request(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        data = None
        headers = {}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with self._opener.open(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def test_full_v1_workflow(self) -> None:
        # 1. Fresh empty initial state
        self.assertTrue(self.data_file.exists())
        status, today = self._request("GET", "/api/today")
        self.assertEqual(status, 200)
        self.assertEqual(today["date"], "2026-12-21")
        self.assertEqual(today["active_goals"], [])
        self.assertIsNone(today["log"])

        # Index HTML served cleanly
        with self._opener.open(f"{self.base_url}/", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            html = resp.read().decode("utf-8")
            self.assertIn("Delta", html)

        # Path traversal blocked
        status, _ = self._request("GET", "/../data_store.py")
        self.assertEqual(status, 403)

        # 2. Add goals (with deadline, null deadline, and paused)
        status, g1_resp = self._request(
            "POST",
            "/api/goals",
            {"title": "Python Practice", "deadline": "2027-01-20"},
        )
        self.assertEqual(status, 201)
        self.assertEqual(g1_resp["goal"]["id"], "g1")

        status, g2_resp = self._request(
            "POST",
            "/api/goals",
            {"title": "Flute Practice", "deadline": None},
        )
        self.assertEqual(status, 201)
        self.assertIsNone(g2_resp["goal"]["deadline"])

        status, _ = self._request(
            "POST",
            "/api/goals",
            {"title": "Old Habit", "status": "paused"},
        )
        self.assertEqual(status, 201)

        # Today view lists only active goals
        _, today = self._request("GET", "/api/today")
        self.assertEqual([g["id"] for g in today["active_goals"]], ["g1", "g2"])

        # 3. Save today's log (create)
        status, save_resp = self._request(
            "POST",
            "/api/today",
            {
                "attendance": {"g1": "present", "g2": "missed"},
                "goods": "Finished setting up Delta.",
                "bads": "Skipped evening practice.",
                "notes": "Keep tomorrow short.",
            },
        )
        self.assertEqual(status, 201)
        self.assertTrue(save_resp["created"])

        # 4. Re-submit today's log (overwrite safely in place)
        status, overwrite_resp = self._request(
            "POST",
            "/api/today",
            {
                "attendance": {"g1": "present", "g2": "present"},
                "goods": "Practiced flute late too!",
                "bads": "Started a bit late.",
                "notes": "Start earlier tomorrow.",
            },
        )
        self.assertEqual(status, 200)
        self.assertFalse(overwrite_resp["created"])

        # 5. Advance day, reset start date, clear g1 deadline
        self.current_day = "2026-12-22"
        status, reset_resp = self._request("POST", "/api/goals/g1/reset-start", {})
        self.assertEqual(status, 200)
        self.assertEqual(reset_resp["goal"]["start_date"], "2026-12-22")

        status, dl_resp = self._request("PATCH", "/api/goals/g1/deadline", {"deadline": None})
        self.assertEqual(status, 200)
        self.assertIsNone(dl_resp["goal"]["deadline"])

        # Verify raw JSON on disk
        persisted_raw = self.data_file.read_text(encoding="utf-8")
        self.assertIn('"deadline": null', persisted_raw)
        persisted = json.loads(persisted_raw)
        self.assertEqual(len(persisted["daily_logs"]), 1)
        self.assertEqual(
            persisted["daily_logs"][0]["attendance"],
            {"g1": "present", "g2": "present"},
        )

        # Verify History resolves goal titles & shows 2/2 Present
        status, history_resp = self._request("GET", "/api/history")
        self.assertEqual(status, 200)
        self.assertEqual(len(history_resp["logs"]), 1)
        self.assertEqual(history_resp["logs"][0]["attendance_summary"]["label"], "2/2 Present")
        self.assertEqual(
            [e["display"] for e in history_resp["logs"][0]["attendance_entries"]],
            ["Python Practice: Present", "Flute Practice: Present"],
        )

    def test_pwa_assets_and_offline_sync(self) -> None:
        # 1. Verify PWA assets & headers
        for path, expected_type in [
            ("/manifest.webmanifest", "application/manifest+json"),
            ("/sw.js", "text/javascript"),
            ("/offline_store.js", "text/javascript"),
            ("/icons/icon-192.png", "image/png"),
            ("/icons/icon-512.png", "image/png"),
            ("/icons/icon.svg", "image/svg+xml"),
        ]:
            with self._opener.open(f"{self.base_url}{path}", timeout=5) as resp:
                self.assertEqual(resp.status, 200, path)
                self.assertIn(expected_type, resp.headers.get("Content-Type", ""))
                if path == "/sw.js":
                    self.assertEqual(resp.headers.get("Service-Worker-Allowed"), "/")

        # 2. Health and full data snapshot endpoints
        status, health = self._request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(health["ok"])

        # PC adds g1 online before phone reconnects
        self._request("POST", "/api/goals", {"title": "PC Goal"})

        # 3. Phone replays offline mutations including a new goal + log referencing temp_id
        status, sync_resp = self._request(
            "POST",
            "/api/sync",
            {
                "operations": [
                    {
                        "type": "add_goal",
                        "temp_id": "g_tmp_phone1",
                        "payload": {
                            "title": "Mobile Goal",
                            "start_date": "2026-12-21",
                            "deadline": None,
                            "status": "active",
                        },
                    },
                    {
                        "type": "update_deadline",
                        "payload": {"goal_id": "g_tmp_phone1", "deadline": "2027-02-01"},
                    },
                    {
                        "type": "upsert_log",
                        "payload": {
                            "date": "2026-12-21",
                            "attendance": {"g_tmp_phone1": "present"},
                            "goods": "Logged offline from phone.",
                            "bads": "",
                            "notes": "Merged safely.",
                        },
                    },
                ]
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(sync_resp["applied_count"], 3)
        self.assertEqual(sync_resp["id_map"], {"g_tmp_phone1": "g2"})

        # Both PC's g1 and phone's g2 exist with remapped attendance ID
        self.assertEqual([g["id"] for g in sync_resp["goals"]], ["g1", "g2"])
        self.assertEqual(sync_resp["goals"][1]["deadline"], "2027-02-01")
        self.assertEqual(sync_resp["daily_logs"][0]["attendance"], {"g2": "present"})

        # Verify raw /api/data matches persisted delta_data.json
        status, raw_data = self._request("GET", "/api/data")
        self.assertEqual(status, 200)
        self.assertEqual(len(raw_data["goals"]), 2)
        self.assertEqual(len(raw_data["daily_logs"]), 1)

        # Verify CORS headers for Capacitor Android origin
        cors_req = Request(
            f"{self.base_url}/api/health",
            headers={"Origin": "https://localhost"},
            method="GET",
        )
        with self._opener.open(cors_req, timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(resp.headers.get("Access-Control-Allow-Origin"), "https://localhost")

        preflight_req = Request(
            f"{self.base_url}/api/sync",
            headers={"Origin": "https://localhost"},
            method="OPTIONS",
        )
        with self._opener.open(preflight_req, timeout=5) as resp:
            self.assertEqual(resp.status, 204)
            self.assertEqual(resp.headers.get("Access-Control-Allow-Origin"), "https://localhost")


class TestOfflineSyncReplay(unittest.TestCase):
    def test_sync_merges_log_when_new_active_goal_exists_on_server(self) -> None:
        data = {
            "goals": [
                {"id": "g1", "title": "Existing", "start_date": "2026-12-20", "deadline": None, "status": "active"},
                {"id": "g2", "title": "Added on PC", "start_date": "2026-12-21", "deadline": None, "status": "active"},
            ],
            "daily_logs": [
                {
                    "date": "2026-12-21",
                    "attendance": {"g2": "present"},
                    "goods": "PC note",
                    "bads": "",
                    "notes": "",
                }
            ],
        }
        result = apply_operations(
            data,
            [
                {
                    "type": "upsert_log",
                    "payload": {
                        "date": "2026-12-21",
                        "attendance": {"g1": "missed"},
                        "goods": "Offline phone update",
                        "bads": "No Wi-Fi",
                        "notes": "",
                    },
                },
                {
                    "type": "reset_start",
                    "payload": {"goal_id": "g1", "date": "2026-12-21"},
                },
            ],
            today="2026-12-21",
        )
        self.assertEqual(result["applied_count"], 2)
        self.assertEqual(data["daily_logs"][0]["attendance"], {"g2": "present", "g1": "missed"})
        self.assertEqual(data["goals"][0]["start_date"], "2026-12-21")


if __name__ == "__main__":
    unittest.main()
