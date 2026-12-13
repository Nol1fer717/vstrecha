#!/usr/bin/env python3
"""Tiny single-record API for the countdown site.

GET  /api/meeting  -> stored click time or null
POST /api/meeting  -> store the first click after the target time
"""

import json
import os
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8090"))
STORE_PATH = os.environ.get("MEETING_STORE", "/var/lib/countdown/meeting.json")
TARGET_ISO = os.environ.get("TARGET_ISO", "2027-01-01T06:00:00+03:00")
ALLOW_EARLY = os.environ.get("ALLOW_EARLY", "0") == "1"

try:
    TARGET_EPOCH = datetime.fromisoformat(TARGET_ISO).timestamp()
except ValueError:
    TARGET_EPOCH = datetime(2027, 1, 1, 6, 0, tzinfo=timezone.utc).timestamp()

LOCK = threading.Lock()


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


class MeetingHandler(BaseHTTPRequestHandler):
    server_version = "CountdownMeeting/1.0"

    def send_json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != "/api/meeting":
            self.send_json(404, {"error": "not_found"})
            return
        with LOCK:
            stored = read_store()
        self.send_json(200, stored if stored else {"epoch": None})

    def do_POST(self):
        if self.path != "/api/meeting":
            self.send_json(404, {"error": "not_found"})
            return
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

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


def main():
    server = ThreadingHTTPServer((HOST, PORT), MeetingHandler)
    print("listening on %s:%s, target %s, store %s" % (HOST, PORT, TARGET_ISO, STORE_PATH), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
