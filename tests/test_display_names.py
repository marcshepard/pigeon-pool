"""Voluntary identity sharing and prompt preferences must stay within one membership."""

import pytest


@pytest.fixture(autouse=True)
def reset_display_names(db_conn, test_data):
    def reset():
        db_conn.rollback()
        with db_conn.cursor() as cur:
            cur.execute(
                "UPDATE tenant_members SET display_name = NULL, display_name_prompt_dismissed = false "
                "WHERE tenant_id IN (%s, %s)",
                (test_data["tenant_a_id"], test_data["tenant_b_id"]),
            )
            cur.execute(
                "UPDATE tenants SET display_name_prompt_enabled = false WHERE tenant_id IN (%s, %s)",
                (test_data["tenant_a_id"], test_data["tenant_b_id"]),
            )
        db_conn.commit()

    reset()
    yield
    reset()


def test_defaults_are_private_and_prompt_is_off(client, comm_headers):
    me = client.get("/auth/me", headers=comm_headers).json()
    assert me["display_name"] is None
    assert me["display_name_prompt_dismissed"] is False
    assert all(not t["display_name_prompt_enabled"] for t in me["available_tenants"])
    assert client.get("/players/display-names", headers=comm_headers).json() == []


def test_names_are_trimmed_shared_for_managed_pigeons_and_clearable(client, member_headers):
    response = client.put("/me/display-name", json={"display_name": " \tChris M.\u2003"}, headers=member_headers)
    assert response.status_code == 204
    me = client.get("/auth/me", headers=member_headers).json()
    assert me["display_name"] == "Chris M."
    assert me["display_name_prompt_dismissed"] is True
    # Owner and additional manager have the same member-facing behavior. No IDs or email fallback.
    assert client.get("/players/display-names", headers=member_headers).json() == [
        {"pigeon_number": 2, "display_names": ["Chris M."]},
        {"pigeon_number": 3, "display_names": ["Chris M."]},
    ]
    response = client.put("/me/display-name", json={"display_name": " \t\u2003 "}, headers=member_headers)
    assert response.status_code == 204
    assert client.get("/players/display-names", headers=member_headers).json() == []
    me = client.get("/auth/me", headers=member_headers).json()
    assert me["display_name"] is None
    assert me["display_name_prompt_dismissed"] is True


def test_same_user_names_and_dismissals_are_independent_per_pool(client, comm_headers, tenant_b_headers):
    assert client.post("/me/display-name-prompt/dismiss", headers=comm_headers).status_code == 204
    assert client.get("/auth/me", headers=comm_headers).json()["display_name_prompt_dismissed"] is True
    assert client.get("/auth/me", headers=tenant_b_headers).json()["display_name_prompt_dismissed"] is False
    for headers, name in [(comm_headers, "Jamie R."), (tenant_b_headers, "Jamie")]:
        assert client.put("/me/display-name", json={"display_name": name}, headers=headers).status_code == 204
    assert client.get("/players/display-names", headers=comm_headers).json() == [
        {"pigeon_number": 1, "display_names": ["Jamie R."]},
    ]
    assert client.get("/players/display-names", headers=tenant_b_headers).json() == [
        {"pigeon_number": 1, "display_names": ["Jamie"]},
    ]


def test_only_named_owners_and_managers_are_listed(client, comm_headers, member_headers, db_conn, test_data):
    client.put("/me/display-name", json={"display_name": "Jamie R."}, headers=comm_headers)
    client.put("/me/display-name", json={"display_name": "Sam T."}, headers=member_headers)
    with db_conn.cursor() as cur:
        cur.execute("INSERT INTO user_players (user_id, player_id, role) VALUES (%s, %s, 'manager')",
                    (test_data["comm_uid"], test_data["alt_pid"]))
    db_conn.commit()
    try:
        shared = client.get("/players/display-names", headers=member_headers).json()
        assert shared[-1] == {"pigeon_number": 3, "display_names": ["Jamie R.", "Sam T."]}
        with db_conn.cursor() as cur:
            cur.execute("UPDATE user_players SET role = 'viewer' WHERE user_id = %s AND player_id = %s",
                        (test_data["comm_uid"], test_data["alt_pid"]))
        db_conn.commit()
        shared = client.get("/players/display-names", headers=member_headers).json()
        assert shared[-1] == {"pigeon_number": 3, "display_names": ["Sam T."]}
    finally:
        with db_conn.cursor() as cur:
            cur.execute("DELETE FROM user_players WHERE user_id = %s AND player_id = %s",
                        (test_data["comm_uid"], test_data["alt_pid"]))
        db_conn.commit()


def test_prompt_toggle_is_commissioner_only_and_tenant_scoped(client, comm_headers, member_headers, tenant_b_headers):
    patch = {"display_name_prompt_enabled": True}
    assert client.patch("/admin/league", json=patch, headers=member_headers).status_code == 403
    assert client.patch("/admin/league", json=patch, headers=comm_headers).status_code == 204
    me = client.get("/auth/me", headers=tenant_b_headers).json()
    assert [t["display_name_prompt_enabled"] for t in me["available_tenants"]].count(True) == 1
    assert next(t for t in me["available_tenants"] if t["tenant_id"] == me["tenant_id"])["display_name_prompt_enabled"] is False
    # Turning off encouragement must never hide names already shared.
    client.put("/me/display-name", json={"display_name": "Chris"}, headers=member_headers)
    client.patch("/admin/league", json={"display_name_prompt_enabled": False}, headers=comm_headers)
    assert client.get("/players/display-names", headers=comm_headers).json()[0]["display_names"] == ["Chris"]


@pytest.mark.parametrize("name", ["x" * 41, "Bad\nName", "Bad\tName", "Bad\x00Name"])
def test_invalid_name_rejected(client, member_headers, name):
    assert client.put("/me/display-name", json={"display_name": name}, headers=member_headers).status_code == 422


def test_cannot_edit_another_person_even_as_commissioner(client, comm_headers, member_headers, test_data):
    response = client.put("/me/display-name", json={"display_name": "Impersonated", "user_id": test_data["member_uid"]}, headers=comm_headers)
    assert response.status_code == 422
    assert client.get("/auth/me", headers=member_headers).json()["display_name"] is None


def test_display_name_endpoints_require_auth(client):
    assert client.get("/players/display-names").status_code == 401
    assert client.put("/me/display-name", json={"display_name": "No auth"}).status_code == 401
    assert client.post("/me/display-name-prompt/dismiss").status_code == 401
