from app.core.security import decrypt_secret
from app.db.models import Device


def test_register_list_update_delete_device(client, db_session):
    payload = {
        "device_name": "Bay 4 CNC Mill",
        "device_type": "CNC Controller",
        "asset_id": "CAT-CNC-004",
        "manufacturer": "FANUC Corporation",
        "model_number": "31i-B5",
        "serial_number": "SN-99210",
        "ip_address": "192.168.0.50",
        "mac_address": "00-03-91-11-22-33",
        "location": "Plant A - Bay 4",
        "department": "Machining",
        "description": "5-axis milling controller",
        "monitoring_enabled": False,
        "snmp_enabled": True,
        "snmp_port": 161,
        "snmp_username": "snmp_ops",
        "snmp_auth_protocol": "SHA",
        "snmp_auth_password": "SuperSecretAuthPassword!",
        "snmp_priv_protocol": "AES",
        "snmp_priv_password": "SuperSecretPrivPassword!",
    }
    resp = client.post("/api/devices", json=payload)
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["device_name"] == "Bay 4 CNC Mill"
    assert data["mac_address"] == "00:03:91:11:22:33"
    assert data["has_snmp_credentials"] is True
    assert "snmp_auth_password" not in data
    assert "snmp_auth_password_enc" not in data

    # Verify secret is encrypted in DB, not plaintext
    dev_row = db_session.get(Device, data["id"])
    assert dev_row.snmp_auth_password_enc != "SuperSecretAuthPassword!"
    assert decrypt_secret(dev_row.snmp_auth_password_enc) == "SuperSecretAuthPassword!"

    # Duplicate IP rejected
    dup = dict(payload, asset_id="CAT-CNC-999", mac_address="00:03:91:11:22:44")
    dup_resp = client.post("/api/devices", json=dup)
    assert dup_resp.status_code == 409

    # Invalid IP rejected
    bad_ip = dict(payload, ip_address="999.999.1.1", asset_id="CAT-BAD-1", mac_address=None)
    assert client.post("/api/devices", json=bad_ip).status_code == 422

    # List & filter
    list_resp = client.get("/api/devices?search=Bay%204")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1

    # Update
    upd_resp = client.put(f"/api/devices/{data['id']}", json={"location": "Plant B - Bay 1"})
    assert upd_resp.status_code == 200
    assert upd_resp.json()["location"] == "Plant B - Bay 1"

    # History created for registration & update
    hist_resp = client.get(f"/api/devices/{data['id']}/history")
    assert hist_resp.status_code == 200
    event_types = {h["event_type"] for h in hist_resp.json()}
    assert {"registered", "updated"}.issubset(event_types)

    # Delete
    del_resp = client.delete(f"/api/devices/{data['id']}")
    assert del_resp.status_code == 200
    assert client.get(f"/api/devices/{data['id']}").status_code == 404
