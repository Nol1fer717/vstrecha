import json
import mimetypes
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from tests.helpers import SITE_DIR, free_port


class TestSiteHandler(BaseHTTPRequestHandler):
    api_base = ""
    site_dir = SITE_DIR

    def log_message(self, fmt, *args):
        # Keep pytest output readable.
        pass

    def _proxy(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length else None
        headers = {}
        for name in ("Content-Type", "X-Photo-Code", "Accept"):
            value = self.headers.get(name)
            if value:
                headers[name] = value
        request = urllib.request.Request(
            self.api_base + self.path, data=body, headers=headers, method=self.command
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                payload = response.read()
                self.send_response(response.status)
                self.send_header(
                    "Content-Type",
                    response.headers.get("Content-Type", "application/octet-stream"),
                )
                self.send_header(
                    "Cache-Control", response.headers.get("Cache-Control", "no-store")
                )
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(payload)
        except urllib.error.HTTPError as error:
            payload = error.read()
            self.send_response(error.code)
            self.send_header(
                "Content-Type",
                error.headers.get("Content-Type", "application/json"),
            )
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(payload)

    def _serve_static(self):
        parsed = urllib.parse.urlparse(self.path)
        relative = parsed.path.lstrip("/") or "v2-midnight.html"
        root = self.site_dir.resolve()
        file_path = (root / relative).resolve()
        try:
            file_path.relative_to(root)
        except ValueError:
            self.send_error(404)
            return
        if not file_path.is_file():
            self.send_error(404)
            return
        payload = file_path.read_bytes()
        content_type = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def _handle(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/time":
            payload = json.dumps({"epoch": time.time()}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(payload)
            return
        if path.startswith("/api/"):
            self._proxy()
            return
        if self.command in ("GET", "HEAD"):
            self._serve_static()
            return
        self.send_error(405)

    def do_GET(self):
        self._handle()

    def do_HEAD(self):
        self._handle()

    def do_POST(self):
        self._handle()

    def do_PUT(self):
        self._handle()

    def do_DELETE(self):
        self._handle()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()


@pytest.fixture
def live_server(api_factory):
    api_base = api_factory({"ALLOW_EARLY": "1", "STAGE_RESET_ENABLED": "1"})
    port = free_port()
    handler = type(
        "LiveSiteHandler",
        (TestSiteHandler,),
        {"api_base": api_base, "site_dir": SITE_DIR},
    )
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)


@pytest.fixture(scope="session")
def browser_type_launch_args():
    return {
        "headless": True,
        "args": [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
        ],
    }


@pytest.fixture(autouse=True)
def fail_on_page_errors(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    yield
    assert not errors, "JavaScript page errors: %s" % errors
