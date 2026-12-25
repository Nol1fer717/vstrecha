import json
import time

from tests.helpers import PHOTO_CODE, PNG_BASE64, PNG_BYTES, http_request

PNG_DATA_URL = "data:image/png;base64," + PNG_BASE64


def json_body(raw):
    return json.loads(raw.decode("utf-8"))


def test_meeting_get_initially_null(api_factory):
    base = api_factory()
    status, raw = http_request(base, "/api/meeting")
    assert status == 200
    assert json_body(raw) == {"epoch": None}


def test_meeting_post_before_target_is_rejected(api_factory):
    base = api_factory({"TARGET_ISO": "2027-01-01T06:00:00+03:00", "ALLOW_EARLY": "0"})
    status, raw = http_request(base, "/api/meeting", method="POST")
    assert status == 403
    body = json_body(raw)
    assert body["error"] == "too_early"
    assert body["target"] > time.time()


def test_meeting_first_click_wins(api_factory):
    base = api_factory({"TARGET_ISO": "2020-01-01T00:00:00+03:00", "ALLOW_EARLY": "0"})
    status1, raw1 = http_request(base, "/api/meeting", method="POST")
    assert status1 == 201
    first = json_body(raw1)
    assert first["epoch"] > 0
    time.sleep(0.02)
    status2, raw2 = http_request(base, "/api/meeting", method="POST")
    assert status2 == 200
    second = json_body(raw2)
    assert second["epoch"] == first["epoch"]
    status3, raw3 = http_request(base, "/api/meeting")
    assert status3 == 200
    assert json_body(raw3)["epoch"] == first["epoch"]


def test_photos_available_without_code(api_factory):
    base = api_factory({"PHOTO_CODE": ""})
    status, raw = http_request(base, "/api/photos")
    assert status == 200
    assert json_body(raw)["photos"] == []
    status, raw = http_request(base, "/api/photos", method="POST", body={"image": PNG_DATA_URL})
    assert status == 201
    assert json_body(raw)["photo"]["mime"] == "image/png"


def test_photo_upload_list_fetch_delete(api_factory):
    base = api_factory()
    headers = {"X-Photo-Code": PHOTO_CODE}
    status, raw = http_request(
        base,
        "/api/photos",
        method="POST",
        headers=headers,
        body={"image": PNG_DATA_URL, "width": 1, "height": 1},
    )
    assert status == 201
    data = json_body(raw)
    photo = data["photo"]
    assert photo["mime"] == "image/png"
    assert photo["url"] == f"/api/photos/{photo['id']}"
    assert data["first_shot"]["iso"].endswith("+03:00")

    status, raw = http_request(base, "/api/photos", headers=headers)
    assert status == 200
    listing = json_body(raw)
    assert len(listing["photos"]) == 1
    assert listing["first_shot"] == data["first_shot"]

    status, image = http_request(base, photo["url"], headers=headers)
    assert status == 200
    assert image == PNG_BYTES

    status, raw = http_request(base, photo["url"], method="DELETE", headers=headers)
    assert status == 200
    assert json_body(raw) == {"deleted": photo["id"]}
    status, _ = http_request(base, photo["url"], headers=headers)
    assert status == 404
    status, _ = http_request(base, photo["url"], method="DELETE", headers=headers)
    assert status == 404


def test_first_shot_is_recorded_once_in_msk(api_factory):
    base = api_factory()
    headers = {"X-Photo-Code": PHOTO_CODE}
    status1, raw1 = http_request(
        base, "/api/photos", method="POST", headers=headers, body={"image": PNG_DATA_URL}
    )
    assert status1 == 201
    first = json_body(raw1)
    time.sleep(0.05)
    status2, raw2 = http_request(
        base, "/api/photos", method="POST", headers=headers, body={"image": PNG_DATA_URL}
    )
    assert status2 == 201
    second = json_body(raw2)
    assert second["first_shot"] == first["first_shot"]
    assert first["first_shot"]["iso"].endswith("+03:00")
    assert second["photo"]["created_epoch"] > first["photo"]["created_epoch"]
    status, raw = http_request(base, "/api/photos", headers=headers)
    assert status == 200
    listing = json_body(raw)
    assert len(listing["photos"]) == 2
    assert listing["first_shot"] == first["first_shot"]
    assert listing["photos"][0]["id"] == second["photo"]["id"]


def test_photo_validation_errors(api_factory):
    base = api_factory()
    headers = {"X-Photo-Code": PHOTO_CODE}
    status, _ = http_request(
        base,
        "/api/photos",
        method="POST",
        headers={**headers, "Content-Type": "application/json"},
        body=b"{not json",
    )
    assert status == 400
    status, _ = http_request(
        base,
        "/api/photos",
        method="POST",
        headers=headers,
        body={"image": "data:text/plain;base64,AAAA"},
    )
    assert status == 400
    status, _ = http_request(
        base,
        "/api/photos",
        method="POST",
        headers=headers,
        body={"image": "data:image/png;base64,AAAAA"},
    )
    assert status == 400
    status, _ = http_request(
        base,
        "/api/photos",
        method="POST",
        headers=headers,
        body={"image": "data:image/png;base64,AAAA"},
    )
    assert status == 400
    status, _ = http_request(
        base,
        "/api/photos",
        method="POST",
        headers=headers,
        body={"image": "data:image/jpeg;base64," + PNG_BASE64},
    )
    assert status == 400
    status, _ = http_request(base, "/api/photos", method="POST", headers=headers, body=b"")
    assert status == 400


def test_photo_size_limit(api_factory):
    base = api_factory({"MAX_PHOTO_BYTES": "32"})
    headers = {"X-Photo-Code": PHOTO_CODE}
    status, raw = http_request(
        base, "/api/photos", method="POST", headers=headers, body={"image": PNG_DATA_URL}
    )
    assert status == 413
    assert json_body(raw)["error"] == "too_large"


def test_stage_reset_disabled_by_default(api_factory):
    base = api_factory()
    status, raw = http_request(base, "/api/stage/reset-meeting", method="POST")
    assert status == 404
    assert json_body(raw)["error"] == "not_found"


def test_stage_reset_clears_meeting(api_factory):
    base = api_factory(
        {
            "TARGET_ISO": "2020-01-01T00:00:00+03:00",
            "ALLOW_EARLY": "1",
            "STAGE_RESET_ENABLED": "1",
        }
    )
    status, raw = http_request(base, "/api/meeting", method="POST")
    assert status == 201
    assert json_body(raw)["epoch"] > 0
    status, raw = http_request(base, "/api/stage/reset-meeting", method="POST")
    assert status == 200
    assert json_body(raw)["ok"] is True
    status, raw = http_request(base, "/api/meeting")
    assert status == 200
    assert json_body(raw) == {"epoch": None}


def test_photos_list_includes_meeting_time(api_factory):
    base = api_factory(
        {
            "TARGET_ISO": "2020-01-01T00:00:00+03:00",
            "ALLOW_EARLY": "1",
        }
    )
    status, raw = http_request(base, "/api/meeting", method="POST")
    assert status == 201
    meeting = json_body(raw)
    status, raw = http_request(
        base,
        "/api/photos",
        method="POST",
        headers={"X-Photo-Code": PHOTO_CODE},
        body={"image": PNG_DATA_URL, "width": 1080, "height": 1440},
    )
    assert status == 201
    status, raw = http_request(base, "/api/photos", headers={"X-Photo-Code": PHOTO_CODE})
    assert status == 200
    listing = json_body(raw)
    assert listing["meeting"] == meeting
    assert listing["photos"][0]["width"] == 1080
    assert listing["photos"][0]["height"] == 1440


def test_shared_plans_put_get_and_revision_conflict(api_factory):
    base = api_factory()
    status, raw = http_request(base, "/api/plans")
    assert status == 200
    initial = json_body(raw)
    assert initial["revision"] == 0
    assert initial["initialized"] is False

    state = {
        "baseRevision": 0,
        "favorites": ["dacquoise"],
        "custom": [{"id": "custom-1", "name": "Каток", "type": "fun", "note": "На ВДНХ"}],
        "deleted": ["sushi"],
        "spbCustom": [{"id": "spb-custom-1", "name": "Планетарий", "type": "fun", "note": ""}],
        "spbDeleted": ["spb-console"],
    }
    status, raw = http_request(base, "/api/plans", method="PUT", body=state)
    assert status == 200
    saved = json_body(raw)
    assert saved["revision"] == 1
    assert saved["initialized"] is True
    assert saved["favorites"] == ["dacquoise"]
    assert saved["custom"][0]["name"] == "Каток"

    status, raw = http_request(base, "/api/plans")
    assert status == 200
    assert json_body(raw)["custom"] == saved["custom"]

    status, raw = http_request(base, "/api/plans", method="PUT", body={**state, "favorites": []})
    assert status == 409
    conflict = json_body(raw)
    assert conflict["error"] == "revision_conflict"
    assert conflict["revision"] == 1
    assert conflict["favorites"] == ["dacquoise"]


def test_shared_plans_reject_invalid_custom_plan(api_factory):
    base = api_factory()
    payload = {
        "baseRevision": 0,
        "favorites": [],
        "custom": [{"id": "custom-1", "name": "Каток", "type": "invalid", "note": ""}],
        "deleted": [],
        "spbCustom": [],
        "spbDeleted": [],
    }
    status, raw = http_request(base, "/api/plans", method="PUT", body=payload)
    assert status == 400
    assert json_body(raw)["error"] == "invalid_plans"
