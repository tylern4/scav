import io

import piexif
import pytest
from PIL import Image

from src.exif_utils import decode_heic_to_jpeg, is_heic, parse_exif
from src.geo import dms_to_decimal, haversine_m


def _jpeg_with_exif(lat_ref="N", lat=(37, 46, 30), lon_ref="W", lon=(122, 25, 10), dt="2026:01:02 03:04:05"):
    def dms(t):
        return tuple((int(v), 1) for v in t)

    exif_dict = {
        "0th": {},
        "Exif": {piexif.ExifIFD.DateTimeOriginal: dt},
        "GPS": {
            piexif.GPSIFD.GPSLatitudeRef: lat_ref,
            piexif.GPSIFD.GPSLatitude: dms(lat),
            piexif.GPSIFD.GPSLongitudeRef: lon_ref,
            piexif.GPSIFD.GPSLongitude: dms(lon),
        },
    }
    exif_bytes = piexif.dump(exif_dict)
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (10, 20, 30)).save(buf, format="JPEG", exif=exif_bytes)
    return buf.getvalue()


def _plain_jpeg():
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (1, 2, 3)).save(buf, format="JPEG")
    return buf.getvalue()


def test_haversine_and_dms():
    assert haversine_m(0, 0, 0, 0) == 0
    assert 100_000 < haversine_m(0, 0, 0, 1) < 112_000  # ~111 km per degree
    assert abs(dms_to_decimal(37, 46, 30, "N") - 37.775) < 1e-9
    assert abs(dms_to_decimal(122, 25, 10, "W") + 122.419444444) < 1e-6


def test_heic_detection_and_jpeg_passthrough():
    jpeg = _plain_jpeg()
    assert is_heic(jpeg) is False
    assert decode_heic_to_jpeg(jpeg) == jpeg
    # Minimal ftyp header with an HEIC brand is detected as HEIC.
    assert is_heic(b"\x00\x00\x00\x18ftypheic" + b"\x00" * 8) is True


def test_parse_exif():
    result = parse_exif(_jpeg_with_exif())
    assert result.latitude is not None and abs(result.latitude - 37.775) < 1e-6
    assert result.longitude is not None and abs(result.longitude + 122.419444) < 1e-6
    assert result.taken_at is not None and result.taken_at.year == 2026
    plain = parse_exif(_plain_jpeg())
    assert plain.latitude is None and plain.taken_at is None


def _make_task(client, gm, game, **over):
    _, headers = gm
    payload = {
        "title": "Find the statue",
        "description": "At the park",
        "category": "Outdoors",
        "tags": ["Park", " statue "],
        "location_name": "Central Park",
        "latitude": 37.775,
        "longitude": -122.419444,
        "points": 150,
        "radius_meters": 500,
    }
    payload.update(over)
    res = client.post(f"/api/games/{game['id']}/tasks", json=payload, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def test_gm_creates_task_and_hunter_searches(client, gm, game, hunter):
    task = _make_task(client, gm, game)
    assert task["tags"] == ["park", "statue"]
    assert task["category"] == "outdoors"
    _make_task(client, gm, game, title="Far away", description="Elsewhere", tags=[], latitude=40.0, longitude=-122.0)
    _, h_headers = hunter

    res = client.get(f"/api/games/{game['id']}/tasks?search=statue", headers=h_headers)
    assert [t["id"] for t in res.json()] == [task["id"]]

    res = client.get(f"/api/games/{game['id']}/tasks?tag=park", headers=h_headers)
    assert len(res.json()) == 1

    # nearest-first from a point close to the first task
    res = client.get(
        f"/api/games/{game['id']}/tasks?sort=nearest&lat=37.776&lng=-122.42", headers=h_headers
    )
    tasks = res.json()
    assert tasks[0]["id"] == task["id"]
    assert tasks[0]["distance_meters"] is not None and tasks[0]["distance_meters"] < 1000


def test_hunter_cannot_create_task(client, game, hunter):
    _, headers = hunter
    res = client.post(f"/api/games/{game['id']}/tasks", json={"title": "X"}, headers=headers)
    assert res.status_code == 403


def test_submit_photo_extracts_exif_and_marks_complete(client, gm, game, hunter):
    task = _make_task(client, gm, game)
    _, h_headers = hunter
    res = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(), "image/jpeg")},
        data={"note": "found it"},
    )
    assert res.status_code == 201, res.text
    sub = res.json()
    assert abs(sub["exif_latitude"] - 37.775) < 1e-6
    assert sub["distance_meters"] is not None and sub["distance_meters"] < 1
    assert sub["within_geofence"] is True
    assert sub["exif_taken_at"] is not None

    listed = client.get(f"/api/games/{game['id']}/tasks?completed=true", headers=h_headers).json()
    assert [t["id"] for t in listed] == [task["id"]]
    assert listed[0]["completed"] is True

    # GM sees the submission and can stream the photo
    _, gm_headers = gm
    gm_subs = client.get(f"/api/games/{game['id']}/submissions", headers=gm_headers).json()
    assert len(gm_subs) == 1 and gm_subs[0]["user_name"] == "Hannah Hunter"
    photo = client.get(f"/api/submissions/{sub['id']}/photo", headers=gm_headers)
    assert photo.status_code == 200 and photo.headers["content-type"].startswith("image/")

    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=gm_headers).json()
    assert lb[0]["completed_count"] == 1 and lb[0]["points"] == 150


def test_submit_photo_without_exif_still_works(client, gm, game, hunter):
    task = _make_task(client, gm, game)
    _, headers = hunter
    res = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=headers,
        files={"photo": ("p.jpg", _plain_jpeg(), "image/jpeg")},
    )
    assert res.status_code == 201, res.text
    assert res.json()["exif_latitude"] is None
    assert res.json()["distance_meters"] is None


def test_auto_approve_awards_points_immediately(client, gm, game, hunter):
    # Default game setting is auto-approve: verified/points right away.
    task = _make_task(client, gm, game, points=150)
    _, h_headers = hunter
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(), "image/jpeg")},
    ).json()
    assert sub["verified_at"] is not None
    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=h_headers).json()
    assert lb[0]["points"] == 150


def test_auto_approve_requires_photo_inside_circle(client, gm, game, hunter):
    gm_user, gm_headers = gm
    _, h_headers = hunter
    # Game defaults to auto-approve, but this photo is ~25 km from task.
    task = _make_task(client, gm, game, points=150, radius_meters=100)
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(lat=(38, 0, 0)), "image/jpeg")},
    ).json()
    assert sub["within_geofence"] is False
    assert sub["verified_at"] is None  # NOT auto-approved outside the circle
    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=gm_headers).json()
    assert lb[0]["points"] == 0

    # GM can still manually verify it, which awards the points.
    res = client.post(f"/api/submissions/{sub['id']}/verify", headers=gm_headers)
    assert res.status_code == 200 and res.json()["verified_at"] is not None
    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=gm_headers).json()
    assert lb[0]["points"] == 150


def test_client_gps_fallback_when_exif_missing(client, gm, game, hunter):
    # iOS strips EXIF GPS from camera captures; client sends lat/lng instead.
    task = _make_task(client, gm, game, points=150, radius_meters=500)
    _, h_headers = hunter
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("p.jpg", _plain_jpeg(), "image/jpeg")},
        data={"latitude": "37.775", "longitude": "-122.419444"},
    ).json()
    assert sub["exif_latitude"] == pytest.approx(37.775)
    assert sub["distance_meters"] is not None and sub["distance_meters"] < 1
    assert sub["verified_at"] is not None  # inside circle -> auto-approved

    bad = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("p.jpg", _plain_jpeg(), "image/jpeg")},
        data={"latitude": "999"},
    )
    assert bad.status_code == 400


def test_auto_approve_no_exif_location_stays_pending(client, gm, game, hunter):
    # Circle configured but photo carries no EXIF GPS: can't prove inside.
    task = _make_task(client, gm, game, radius_meters=500)
    _, h_headers = hunter
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("p.jpg", _plain_jpeg(), "image/jpeg")},
    ).json()
    assert sub["verified_at"] is None


def test_auto_approve_without_circle_approves_anywhere(client, gm, game, hunter):
    task = _make_task(client, gm, game, radius_meters=None)
    _, h_headers = hunter
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(lat=(38, 0, 0)), "image/jpeg")},
    ).json()
    assert sub["verified_at"] is not None


def test_enabling_auto_approve_skips_outside_circle(client, gm, game, hunter):
    gm_user, gm_headers = gm
    _, h_headers = hunter
    client.patch(f"/api/games/{game['id']}", json={"auto_approve_points": False}, headers=gm_headers)
    task = _make_task(client, gm, game, points=150, radius_meters=100)
    client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(lat=(38, 0, 0)), "image/jpeg")},
    )
    client.patch(f"/api/games/{game['id']}", json={"auto_approve_points": True}, headers=gm_headers)
    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=gm_headers).json()
    assert lb[0]["points"] == 0  # still pending: outside the circle


def test_manual_approval_holds_points_until_verified(client, gm, game, hunter):
    gm_user, gm_headers = gm
    _, h_headers = hunter
    # GM turns auto-approve off: points are held until verification.
    res = client.patch(
        f"/api/games/{game['id']}", json={"auto_approve_points": False}, headers=gm_headers
    )
    assert res.status_code == 200 and res.json()["auto_approve_points"] is False

    task = _make_task(client, gm, game, points=150)
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(), "image/jpeg")},
    ).json()
    assert sub["verified_at"] is None
    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=gm_headers).json()
    assert lb[0]["completed_count"] == 1 and lb[0]["points"] == 0

    # Turning auto-approve back on approves the pending submission.
    client.patch(f"/api/games/{game['id']}", json={"auto_approve_points": True}, headers=gm_headers)
    lb = client.get(f"/api/games/{game['id']}/leaderboard", headers=gm_headers).json()
    assert lb[0]["points"] == 150


def test_gm_verifies_submission(client, gm, game, hunter):
    gm_user, gm_headers = gm
    # Manual approval mode so the submission starts unverified.
    client.patch(f"/api/games/{game['id']}", json={"auto_approve_points": False}, headers=gm_headers)
    task = _make_task(client, gm, game)
    _, h_headers = hunter
    sub = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=h_headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(), "image/jpeg")},
    ).json()
    assert sub["verified_at"] is None

    # Hunters cannot verify, even their own submission.
    assert client.post(f"/api/submissions/{sub['id']}/verify", headers=h_headers).status_code == 403

    res = client.post(f"/api/submissions/{sub['id']}/verify", headers=gm_headers)
    assert res.status_code == 200, res.text
    assert res.json()["verified_at"] is not None
    assert res.json()["verified_by"] == gm_user["id"]

    res = client.delete(f"/api/submissions/{sub['id']}/verify", headers=gm_headers)
    assert res.status_code == 200
    assert res.json()["verified_at"] is None


def test_submission_outside_geofence_flagged(client, gm, game, hunter):
    task = _make_task(client, gm, game, radius_meters=100)
    _, headers = hunter
    # EXIF photo taken ~25 km from the task point, outside the 100 m circle.
    res = client.post(
        f"/api/tasks/{task['id']}/submissions",
        headers=headers,
        files={"photo": ("s.jpg", _jpeg_with_exif(lat=(38, 0, 0)), "image/jpeg")},
    )
    assert res.status_code == 201, res.text
    sub = res.json()
    assert sub["task_radius_meters"] == 100
    assert sub["distance_meters"] > 1000
    assert sub["within_geofence"] is False


def test_resubmit_replaces_photo(client, gm, game, hunter):
    task = _make_task(client, gm, game)
    _, headers = hunter
    for _ in range(2):
        res = client.post(
            f"/api/tasks/{task['id']}/submissions",
            headers=headers,
            files={"photo": ("p.jpg", _plain_jpeg(), "image/jpeg")},
        )
        assert res.status_code == 201
    subs = client.get(f"/api/submissions/mine?game_id={game['id']}", headers=headers).json()
    assert len(subs) == 1
