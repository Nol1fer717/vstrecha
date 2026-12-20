#!/usr/bin/env python3
"""Tiny API for the countdown site: meeting click time + private photo gallery.

GET  /api/meeting            -> stored click time or null
POST /api/meeting            -> store the first click after the target time
GET  /api/photos             -> list photos + first_shot (requires X-Photo-Code)
POST /api/photos             -> store a photo; sets first_shot once (requires code)
GET  /api/photos/<id>        -> photo bytes (requires code)
DELETE /api/photos/<id>      -> delete a photo (requires code)
"""

import base64
import binascii
import hmac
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
PHOTO_CODE = os.environ.get("PHOTO_CODE", "").strip()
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
    if not PHOTO_CODE:
        return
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
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def check_photo_code(self):
        if not PHOTO_CODE:
            self.send_json(503, {"error": "photo_gallery_disabled"})
            return False
        code = (self.headers.get("X-Photo-Code") or "").strip()
        if not code or not hmac.compare_digest(code, PHOTO_CODE):
            self.send_json(403, {"error": "forbidden"})
            return False
        return True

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
        if not self.check_photo_code():
            return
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
        if not self.check_photo_code():
            return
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
        if not self.check_photo_code():
            return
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
        if not self.check_photo_code():
            return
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

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/meeting":
            self.handle_meeting_get()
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

    def do_DELETE(self):
        path = urlparse(self.path).path
        if path.startswith("/api/photos/"):
            self.handle_photo_delete(path)
        else:
            self.send_json(404, {"error": "not_found"})

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Photo-Code")
        self.end_headers()

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


def main():
    init_photo_db()
    server = ThreadingHTTPServer((HOST, PORT), MeetingHandler)
    print(
        "listening on %s:%s, target %s, store %s, photo gallery %s"
        % (
            HOST,
            PORT,
            TARGET_ISO,
            STORE_PATH,
            "enabled" if PHOTO_CODE else "disabled (PHOTO_CODE is empty)",
        ),
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
