#!/usr/bin/env python3
"""Tiny API for the countdown site: meeting, shared plans and photo gallery.

GET  /api/meeting            -> stored click time or null
POST /api/meeting            -> store the first click after the target time
GET  /api/plans              -> shared plan state and revision
PUT  /api/plans              -> atomically save state with baseRevision
GET  /api/photos             -> list photos + first_shot
POST /api/photos             -> store a photo; sets first_shot once
GET  /api/photos/<id>        -> photo bytes
DELETE /api/photos/<id>      -> delete a photo
"""

import base64
import binascii
import json
import os
import re
import sqlite3
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8090"))
STORE_PATH = os.environ.get("MEETING_STORE", "/var/lib/countdown/meeting.json")
TARGET_ISO = os.environ.get("TARGET_ISO", "2027-01-01T06:00:00+03:00")
ALLOW_EARLY = os.environ.get("ALLOW_EARLY", "0") == "1"
STAGE_RESET_ENABLED = os.environ.get("STAGE_RESET_ENABLED", "0") == "1"

PHOTO_DIR = os.environ.get("PHOTO_DIR", "/var/lib/countdown/photos")
PHOTO_DB = os.environ.get("PHOTO_DB", "/var/lib/countdown/photos.db")
PLANS_STORE = os.environ.get("PLANS_STORE", "/var/lib/countdown/plans.json")
MAX_PHOTO_BYTES = int(os.environ.get("MAX_PHOTO_BYTES", str(4 * 1024 * 1024)))
MAX_REQUEST_BYTES = 8 * 1024 * 1024
MSK = timezone(timedelta(hours=3))
PHOTO_DATA_RE = re.compile(r"^data:(image/(?:jpeg|jpg|png));base64,([A-Za-z0-9+/=\s]+)$", re.DOTALL)
PHOTO_SELECT = (
    "SELECT id, filename, mime, bytes, width, height, caption, created_at, created_epoch "
    "FROM photos"
)

try:
    TARGET_EPOCH = datetime.fromisoformat(TARGET_ISO).timestamp()
except ValueError:
    TARGET_EPOCH = datetime(2027, 1, 1, 6, 0, tzinfo=timezone.utc).timestamp()

LOCK = threading.Lock()
PHOTO_LOCK = threading.Lock()
PLANS_LOCK = threading.Lock()


def read_store():
    try:
        with open(STORE_PATH, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        epoch = float(data.get("epoch"))
        if epoch <= 0:
            return None
        return {"epoch": epoch, "iso": data.get("iso")}
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        return None


def write_store(epoch):
    os.makedirs(os.path.dirname(STORE_PATH), exist_ok=True)
    temp_path = STORE_PATH + ".tmp"
    payload = {
        "epoch": round(epoch, 3),
        "iso": datetime.fromtimestamp(epoch, timezone.utc).isoformat(),
    }
    with open(temp_path, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp_path, STORE_PATH)
    return payload


def empty_plans():
    return {
        "revision": 0,
        "initialized": False,
        "favorites": [],
        "custom": [],
        "deleted": [],
        "spbCustom": [],
        "spbDeleted": [],
    }


def read_plans():
    try:
        with open(PLANS_STORE, "r", encoding="utf-8") as handle:
            stored = json.load(handle)
        state = empty_plans()
        state.update({key: stored[key] for key in state if key in stored})
        state["updated_at"] = stored.get("updated_at")
        return state
    except (OSError, ValueError, TypeError, json.JSONDecodeError):
        return empty_plans()


def valid_id_list(value):
    if not isinstance(value, list) or len(value) > 500:
        return None
    if any(not isinstance(item, str) or not item or len(item) > 160 for item in value):
        return None
    return list(dict.fromkeys(value))


def valid_custom_plans(value):
    if not isinstance(value, list) or len(value) > 300:
        return None
    result = []
    ids = set()
    for plan in value:
        if not isinstance(plan, dict):
            return None
        plan_id = plan.get("id")
        name = plan.get("name")
        plan_type = plan.get("type")
        note = plan.get("note", "")
        if (not isinstance(plan_id, str) or not plan_id or len(plan_id) > 160 or plan_id in ids or
                not isinstance(name, str) or not name.strip() or len(name) > 80 or
                plan_type not in ("food", "fun") or not isinstance(note, str) or len(note) > 200):
            return None
        ids.add(plan_id)
        result.append({"id": plan_id, "name": name.strip(), "type": plan_type, "note": note})
    return result


def validated_plans(payload):
    result = {}
    for key in ("favorites", "deleted", "spbDeleted"):
        value = valid_id_list(payload.get(key))
        if value is None:
            return None
        result[key] = value
    for key in ("custom", "spbCustom"):
        value = valid_custom_plans(payload.get(key))
        if value is None:
            return None
        result[key] = value
    return result


def write_plans(state):
    directory = os.path.dirname(PLANS_STORE)
    if directory:
        os.makedirs(directory, exist_ok=True)
    temp_path = PLANS_STORE + ".tmp"
    with open(temp_path, "w", encoding="utf-8") as handle:
        json.dump(state, handle, ensure_ascii=False)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp_path, PLANS_STORE)


# ---------------------------------------------------------------------------
# Photo gallery storage (SQLite metadata + files on disk)
# ---------------------------------------------------------------------------

def msk_iso(epoch):
    return datetime.fromtimestamp(epoch, MSK).isoformat(timespec="seconds")


def photo_db():
    con = sqlite3.connect(PHOTO_DB, timeout=10)
    con.row_factory = sqlite3.Row
    return con


def init_photo_db():
    os.makedirs(PHOTO_DIR, exist_ok=True)
    db_dir = os.path.dirname(PHOTO_DB)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    con = photo_db()
    try:
        con.execute("PRAGMA journal_mode=WAL")
        con.execute(
            """
            CREATE TABLE IF NOT EXISTS photos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL UNIQUE,
                mime TEXT NOT NULL,
                bytes INTEGER NOT NULL,
                width INTEGER,
                height INTEGER,
                caption TEXT,
                created_at TEXT NOT NULL,
                created_epoch REAL NOT NULL
            )
            """
        )
        con.execute(
            """
            CREATE TABLE IF NOT EXISTS photo_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        con.commit()
    finally:
        con.close()


def photo_public(row):
    return {
        "id": row["id"],
        "mime": row["mime"],
        "bytes": row["bytes"],
        "width": row["width"],
        "height": row["height"],
        "caption": row["caption"],
        "created_at": row["created_at"],
        "created_epoch": row["created_epoch"],
        "url": "/api/photos/%d" % row["id"],
    }


def first_shot_payload(con):
    epoch_row = con.execute(
        "SELECT value FROM photo_meta WHERE key = 'first_shot_epoch'"
    ).fetchone()
    if not epoch_row:
        return None
    try:
        epoch = float(epoch_row["value"])
    except (TypeError, ValueError):
        return None
    iso_row = con.execute(
        "SELECT value FROM photo_meta WHERE key = 'first_shot_at'"
    ).fetchone()
    return {
        "epoch": epoch,
        "iso": iso_row["value"] if iso_row else msk_iso(epoch),
    }


def set_first_shot_if_missing(con, now):
    con.execute(
        "INSERT OR IGNORE INTO photo_meta (key, value) VALUES ('first_shot_epoch', ?)",
        ("%.3f" % now,),
    )
    con.execute(
        "INSERT OR IGNORE INTO photo_meta (key, value) VALUES ('first_shot_at', ?)",
        (msk_iso(now),),
    )


def safe_int(value, maximum=20000):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    if number <= 0 or number > maximum:
        return None
    return number


class MeetingHandler(BaseHTTPRequestHandler):
    server_version = "CountdownMeeting/2.0"

    def send_json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Photo-Code")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_photo(self, row):
        path = os.path.join(PHOTO_DIR, os.path.basename(row["filename"]))
        try:
            with open(path, "rb") as handle:
                data = handle.read()
        except OSError:
            self.send_json(404, {"error": "photo_file_missing"})
            return
        self.send_response(200)
        self.send_header("Content-Type", row["mime"])
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, max-age=3600")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def handle_meeting_get(self):
        with LOCK:
            stored = read_store()
        self.send_json(200, stored if stored else {"epoch": None})

    def handle_meeting_post(self):
        with LOCK:
            stored = read_store()
            if stored:
                self.send_json(200, stored)
                return
            now = time.time()
            if not ALLOW_EARLY and now < TARGET_EPOCH:
                self.send_json(403, {"error": "too_early", "target": TARGET_EPOCH})
                return
            stored = write_store(now)
        self.send_json(201, stored)

    def handle_stage_reset(self):
        if not STAGE_RESET_ENABLED:
            self.send_json(404, {"error": "not_found"})
            return
        removed = False
        with LOCK:
            for candidate in (STORE_PATH, STORE_PATH + ".tmp"):
                try:
                    os.remove(candidate)
                    removed = True
                except FileNotFoundError:
                    pass
                except OSError:
                    self.send_json(500, {"error": "storage_error"})
                    return
        self.send_json(200, {"ok": True, "reset": removed})

    def handle_photos_list(self):
        with LOCK:
            meeting = read_store()
        with PHOTO_LOCK:
            con = photo_db()
            try:
                rows = con.execute(
                    PHOTO_SELECT + " ORDER BY created_epoch DESC, id DESC"
                ).fetchall()
                first_shot = first_shot_payload(con)
            finally:
                con.close()
        self.send_json(
            200,
            {
                "photos": [photo_public(row) for row in rows],
                "first_shot": first_shot,
                "meeting": meeting,
            },
        )

    def handle_photo_upload(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0:
            self.send_json(400, {"error": "empty_body"})
            return
        if length > MAX_REQUEST_BYTES:
            self.send_json(413, {"error": "too_large"})
            return

        raw = self.rfile.read(length)
        if len(raw) != length:
            self.send_json(400, {"error": "incomplete_body"})
            return
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"error": "invalid_json"})
            return
        if not isinstance(payload, dict):
            self.send_json(400, {"error": "invalid_payload"})
            return

        image = payload.get("image")
        if not isinstance(image, str):
            self.send_json(400, {"error": "invalid_image"})
            return
        match = PHOTO_DATA_RE.match(image.strip())
        if not match:
            self.send_json(400, {"error": "unsupported_image"})
            return

        mime = match.group(1).lower()
        if mime == "image/jpg":
            mime = "image/jpeg"
        base64_part = re.sub(r"\s+", "", match.group(2))
        try:
            data = base64.b64decode(base64_part, validate=True)
        except (binascii.Error, ValueError):
            self.send_json(400, {"error": "invalid_base64"})
            return

        if len(data) > MAX_PHOTO_BYTES:
            self.send_json(413, {"error": "too_large"})
            return
        if mime == "image/jpeg" and not data.startswith(b"\xff\xd8\xff"):
            self.send_json(400, {"error": "invalid_image"})
            return
        if mime == "image/png" and not data.startswith(b"\x89PNG\r\n\x1a\n"):
            self.send_json(400, {"error": "invalid_image"})
            return

        extension = ".jpg" if mime == "image/jpeg" else ".png"
        filename = uuid.uuid4().hex + extension
        final_path = os.path.join(PHOTO_DIR, filename)
        temp_path = final_path + ".tmp"

        try:
            os.makedirs(PHOTO_DIR, exist_ok=True)
            with open(temp_path, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_path, final_path)
            os.chmod(final_path, 0o640)
        except OSError:
            try:
                os.remove(temp_path)
            except OSError:
                pass
            self.send_json(500, {"error": "storage_error"})
            return

        now = time.time()
        created_at = msk_iso(now)
        width = safe_int(payload.get("width"))
        height = safe_int(payload.get("height"))
        caption = payload.get("caption")
        if caption is not None:
            caption = str(caption)[:200]

        try:
            with PHOTO_LOCK:
                con = photo_db()
                try:
                    set_first_shot_if_missing(con, now)
                    cursor = con.execute(
                        "INSERT INTO photos "
                        "(filename, mime, bytes, width, height, caption, created_at, created_epoch) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (filename, mime, len(data), width, height, caption, created_at, now),
                    )
                    photo_id = cursor.lastrowid
                    con.commit()
                    row = con.execute(
                        PHOTO_SELECT + " WHERE id = ?", (photo_id,)
                    ).fetchone()
                    first_shot = first_shot_payload(con)
                except Exception:
                    con.rollback()
                    raise
                finally:
                    con.close()
        except Exception:
            try:
                os.remove(final_path)
            except OSError:
                pass
            self.send_json(500, {"error": "storage_error"})
            return

        self.send_json(201, {"photo": photo_public(row), "first_shot": first_shot})

    def handle_photo_get(self, path):
        photo_id = path.rsplit("/", 1)[-1]
        if not photo_id.isdigit():
            self.send_json(404, {"error": "not_found"})
            return
        with PHOTO_LOCK:
            con = photo_db()
            try:
                row = con.execute(
                    PHOTO_SELECT + " WHERE id = ?", (int(photo_id),)
                ).fetchone()
            finally:
                con.close()
        if not row:
            self.send_json(404, {"error": "not_found"})
            return
        self.send_photo(row)

    def handle_photo_delete(self, path):
        photo_id = path.rsplit("/", 1)[-1]
        if not photo_id.isdigit():
            self.send_json(404, {"error": "not_found"})
            return
        with PHOTO_LOCK:
            con = photo_db()
            try:
                row = con.execute(
                    "SELECT filename FROM photos WHERE id = ?", (int(photo_id),)
                ).fetchone()
                if not row:
                    self.send_json(404, {"error": "not_found"})
                    return
                con.execute("DELETE FROM photos WHERE id = ?", (int(photo_id),))
                con.commit()
            finally:
                con.close()
        try:
            os.remove(os.path.join(PHOTO_DIR, os.path.basename(row["filename"])))
        except OSError:
            pass
        self.send_json(200, {"deleted": int(photo_id)})

    def handle_plans_get(self):
        with PLANS_LOCK:
            state = read_plans()
        self.send_json(200, state)

    def handle_plans_put(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > 262144:
            self.send_json(400, {"error": "invalid_payload"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"error": "invalid_json"})
            return
        if not isinstance(payload, dict):
            self.send_json(400, {"error": "invalid_payload"})
            return
        base_revision = payload.get("baseRevision")
        if isinstance(base_revision, bool) or not isinstance(base_revision, int) or base_revision < 0:
            self.send_json(400, {"error": "invalid_revision"})
            return
        validated = validated_plans(payload)
        if validated is None:
            self.send_json(400, {"error": "invalid_plans"})
            return
        with PLANS_LOCK:
            current = read_plans()
            if current["revision"] != base_revision:
                self.send_json(409, dict(current, error="revision_conflict"))
                return
            state = dict(current)
            state.update(validated)
            state["revision"] = current["revision"] + 1
            state["initialized"] = True
            state["updated_at"] = datetime.now(timezone.utc).isoformat()
            try:
                write_plans(state)
            except OSError:
                self.send_json(500, {"error": "storage_error"})
                return
        self.send_json(200, state)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/meeting":
            self.handle_meeting_get()
        elif path == "/api/plans":
            self.handle_plans_get()
        elif path == "/api/photos":
            self.handle_photos_list()
        elif path.startswith("/api/photos/"):
            self.handle_photo_get(path)
        else:
            self.send_json(404, {"error": "not_found"})

    def do_POST(self):
        path = urlparse(self.path).path
        if path == "/api/meeting":
            self.handle_meeting_post()
        elif path == "/api/stage/reset-meeting":
            self.handle_stage_reset()
        elif path == "/api/photos":
            self.handle_photo_upload()
        else:
            self.send_json(404, {"error": "not_found"})

    def do_PUT(self):
        path = urlparse(self.path).path
        if path == "/api/plans":
            self.handle_plans_put()
        else:
            self.send_json(404, {"error": "not_found"})

    def do_DELETE(self):
        path = urlparse(self.path).path
        if path.startswith("/api/photos/"):
            self.handle_photo_delete(path)
        else:
            self.send_json(404, {"error": "not_found"})

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Photo-Code")
        self.end_headers()

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


def main():
    init_photo_db()
    server = ThreadingHTTPServer((HOST, PORT), MeetingHandler)
    print(
        "listening on %s:%s, target %s, store %s, photo gallery enabled"
        % (
            HOST,
            PORT,
            TARGET_ISO,
            STORE_PATH,
        ),
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
