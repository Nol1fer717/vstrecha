import os
import subprocess
import sys

import pytest

from tests.helpers import API_SCRIPT, PNG_BYTES, PHOTO_CODE, ROOT, free_port, wait_for_http


@pytest.fixture
def api_factory(tmp_path):
    """Start isolated API servers on free ports, with temp SQLite/files per server."""
    processes = []

    def start(overrides=None):
        port = free_port()
        server_dir = tmp_path / f"api-{len(processes)}"
        server_dir.mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        env.update(
            {
                "HOST": "127.0.0.1",
                "PORT": str(port),
                "MEETING_STORE": str(server_dir / "meeting.json"),
                "PHOTO_DIR": str(server_dir / "photos"),
                "PHOTO_DB": str(server_dir / "photos.db"),
                "PLANS_STORE": str(server_dir / "plans.json"),
                "PHOTO_CODE": PHOTO_CODE,
                "TARGET_ISO": "2027-01-01T06:00:00+03:00",
                "ALLOW_EARLY": "0",
            }
        )
        if overrides:
            env.update({str(key): str(value) for key, value in overrides.items()})
        log_path = server_dir / "server.log"
        log_handle = open(log_path, "w", encoding="utf-8")
        process = subprocess.Popen(
            [sys.executable, str(API_SCRIPT)],
            env=env,
            stdout=log_handle,
            stderr=subprocess.STDOUT,
            cwd=str(ROOT),
        )
        processes.append((process, log_handle))
        base_url = f"http://127.0.0.1:{port}"
        try:
            wait_for_http(base_url + "/api/meeting")
        except Exception as error:  # noqa: BLE001
            process.terminate()
            log_handle.close()
            log_text = log_path.read_text(encoding="utf-8", errors="replace")
            raise RuntimeError(f"API failed to start: {error}\n{log_text}") from error
        return base_url

    yield start

    for process, log_handle in processes:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
        log_handle.close()


@pytest.fixture
def test_png(tmp_path):
    path = tmp_path / "test-photo.png"
    path.write_bytes(PNG_BYTES)
    return path
