import io

from PIL import Image


def _jpeg():
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (200, 100, 50)).save(buf, format="JPEG")
    return buf.getvalue()


def test_first_user_becomes_gm(client):
    res = client.post(
        "/api/auth/register",
        json={"name": "First", "email": "first@example.com", "password": "password123"},
    )
    assert res.status_code == 201, res.text
    assert res.json()["user"]["role"] == "gm"


def test_register_without_invite_forbidden(client, gm):
    res = client.post(
        "/api/auth/register",
        json={"name": "Nope", "email": "nope@example.com", "password": "password123"},
    )
    assert res.status_code == 403


def test_gm_with_setup_code(client, gm):
    # invite_code path tested via make_gm fixture already; bad code rejected
    res = client.post(
        "/api/auth/register",
        json={"name": "X", "email": "x@example.com", "password": "password123", "invite_code": "wrong"},
    )
    assert res.status_code == 403


def test_hunter_joins_via_signup_link(client, game, hunter):
    user, headers = hunter
    res = client.get(f"/api/games/{game['id']}", headers=headers)
    assert res.status_code == 200
    assert res.json()["is_owner"] is False
    info = client.get(f"/api/auth/invite/{game['invite_token']}")
    assert info.status_code == 200
    assert info.json()["game_title"] == "City Hunt"


def test_hunter_cannot_create_game(client, hunter):
    _, headers = hunter
    res = client.post("/api/games", json={"title": "Nope"}, headers=headers)
    assert res.status_code == 403


def test_login(client, gm):
    res = client.post("/api/auth/login", json={"email": "gm@example.com", "password": "password123"})
    assert res.status_code == 200
    assert res.json()["user"]["role"] == "gm"


def test_outsider_cannot_view_game(client, gm, game, make_gm):
    # second GM is not a member/owner of first game
    _, other_headers = make_gm(email="other@example.com")
    res = client.get(f"/api/games/{game['id']}", headers=other_headers)
    assert res.status_code == 403


def test_regenerate_invite_invalidates_old(client, gm, game):
    _, headers = gm
    res = client.post(f"/api/games/{game['id']}/invite", headers=headers)
    new_token = res.json()["signup_token"]
    assert new_token != game["invite_token"]
    assert client.get(f"/api/auth/invite/{game['invite_token']}").status_code == 404
    assert client.get(f"/api/auth/invite/{new_token}").status_code == 200
