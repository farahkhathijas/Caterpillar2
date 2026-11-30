import time
from app.core.security import hash_password, verify_password
from app.db.models import SystemSetting, User
from app.services.oui_lookup import lookup_mac_vendor


def test_oui_lookup_returns_none_when_unknown():
    assert lookup_mac_vendor("00:0E:8C:11:22:33") == "Siemens AG"
    assert lookup_mac_vendor("DE:AD:BE:EF:00:01") is None
    assert lookup_mac_vendor(None) is None


def test_discovery_requires_authorization_and_allowed_subnet(client):
    # Missing confirmation
    r1 = client.post(
        "/api/discovery/start",
        json={"cidr": "192.168.0.0/24", "authorized_confirmed": False},
    )
    assert r1.status_code == 400

    # Unauthorized subnet rejected with 403
    r2 = client.post(
        "/api/discovery/start",
        json={"cidr": "172.31.50.0/24", "authorized_confirmed": True},
    )
    assert r2.status_code == 403


def test_discovery_engine_scans_authorized_loopback_host(client, db_session):
    # Authorize loopback /32 for real ICMP discovery test
    sub = db_session.get(SystemSetting, "authorized_subnets")
    sub.value = "127.0.0.1/32,192.168.0.0/24"
    db_session.commit()

    start_resp = client.post(
        "/api/discovery/start",
        json={
            "cidr": "127.0.0.1/32",
            "authorized_confirmed": True,
            "use_arp": False,
            "use_icmp": True,
            "use_snmp": False,
            "use_wmi": False,
        },
    )
    assert start_resp.status_code == 200, start_resp.text
    scan_id = start_resp.json()["scan_id"]

    result = None
    for _ in range(30):
        res_resp = client.get(f"/api/discovery/results?scan_id={scan_id}")
        assert res_resp.status_code == 200
        result = res_resp.json()
        if result["status"] in ("completed", "failed", "stopped"):
            break
        time.sleep(0.2)

    assert result is not None
    assert result["status"] == "completed", result
    assert result["hosts_discovered"] == 1
    host = result["results_json"][0]
    assert host["ip_address"] == "127.0.0.1"
    assert host["response_time_ms"] is not None
    assert "ICMP" in host["discovery_methods"]
    assert host["already_registered"] is False


def test_user_password_hashing_and_login(client, db_session):
    pw = "IndustrialSecure!2026"
    user = User(
        username="ops_lead",
        full_name="Operations Lead",
        role="admin",
        password_hash=hash_password(pw),
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()

    assert user.password_hash != pw
    assert verify_password(pw, user.password_hash)

    bad_login = client.post("/api/auth/login", json={"username": "ops_lead", "password": "wrong"})
    assert bad_login.status_code == 401

    ok_login = client.post("/api/auth/login", json={"username": "ops_lead", "password": pw})
    assert ok_login.status_code == 200
    body = ok_login.json()
    assert "access_token" in body
    assert body["user"]["username"] == "ops_lead"
