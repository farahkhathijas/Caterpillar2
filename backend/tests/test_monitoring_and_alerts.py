from datetime import datetime, timezone
from app.db.models import Alert, Device, DeviceHistory, DeviceStatus, DiscoveryLog
from app.services.monitoring_engine import monitoring_engine
from app.services.ping_service import PingResult


def test_monitoring_status_transitions_and_alert_deduplication(client, db_session):
    dev = Device(
        device_name="Torque Controller T1",
        device_type="Torque Tool",
        ip_address="192.168.0.88",
        monitoring_enabled=True,
    )
    db_session.add(dev)
    db_session.flush()
    db_session.add(DeviceStatus(device_id=dev.id, status="unknown"))
    db_session.commit()

    # 1. Simulate 3 consecutive ping failures -> should generate ONLY ONE active offline alert
    timeout_res = PingResult(
        reachable=False,
        response_time_ms=None,
        packet_loss_pct=100.0,
        error_message="No ICMP echo reply received within timeout.",
        is_monitoring_error=False,
    )
    for _ in range(3):
        monitoring_engine.apply_check_result(db_session, dev.id, timeout_res)
    db_session.commit()

    offline_alerts = (
        db_session.query(Alert)
        .filter(Alert.device_id == dev.id, Alert.alert_type == "device_offline")
        .all()
    )
    assert len(offline_alerts) == 1
    assert offline_alerts[0].is_active is True

    # 2. Simulate recovery -> resolves offline alert & creates reconnected alert
    ok_res = PingResult(reachable=True, response_time_ms=12.4, packet_loss_pct=0.0)
    monitoring_engine.apply_check_result(db_session, dev.id, ok_res)
    db_session.commit()

    db_session.refresh(offline_alerts[0])
    assert offline_alerts[0].is_active is False
    assert offline_alerts[0].resolved_at is not None

    reconnected = (
        db_session.query(Alert)
        .filter(Alert.device_id == dev.id, Alert.alert_type == "device_reconnected")
        .all()
    )
    assert len(reconnected) == 1

    # 3. Simulate monitoring error (separate from confirmed outage)
    err_res = PingResult(
        reachable=False,
        response_time_ms=None,
        packet_loss_pct=100.0,
        error_message="Address resolution failed",
        is_monitoring_error=True,
    )
    monitoring_engine.apply_check_result(db_session, dev.id, err_res)
    db_session.commit()

    status_row = db_session.query(DeviceStatus).filter(DeviceStatus.device_id == dev.id).first()
    assert status_row.status == "unknown"
    assert "Address resolution failed" in status_row.monitoring_error

    # Dashboard endpoint reflects real counts
    dash = client.get("/api/monitoring/dashboard")
    assert dash.status_code == 200
    assert dash.json()["stats"]["total_devices"] == 1


def test_run_once_and_bulk_register_discovered_hosts(client, db_session):
    scan = DiscoveryLog(
        scan_id="scan-test-bulk",
        target_cidr="127.0.0.1/32",
        methods_used="ICMP,Local",
        status="completed",
        hosts_scanned=1,
        hosts_discovered=1,
        newly_discovered_count=1,
        results_json=[
            {
                "ip_address": "127.0.0.1",
                "mac_address": "A8:E2:91:94:A5:C8",
                "mac_type": "ieee",
                "hostname": "TEST-HOST",
                "manufacturer": "HP",
                "model_number": "Victus 15",
                "serial_number": "SN999",
                "sys_descr": "Windows 11 Pro",
                "network_role": "Local Host",
                "discovery_methods": ["ICMP", "Local"],
                "discovered_at": datetime.now(timezone.utc).isoformat(),
            }
        ],
    )
    db_session.add(scan)
    db_session.commit()

    reg_resp = client.post("/api/discovery/register-hosts", json={"scan_id": "scan-test-bulk"})
    assert reg_resp.status_code == 200, reg_resp.text
    reg_data = reg_resp.json()
    assert reg_data["registered_count"] == 1
    assert reg_data["devices"][0]["manufacturer"] == "HP"
    assert reg_data["devices"][0]["model_number"] == "Victus 15"
    assert reg_data["devices"][0]["hostname"] == "TEST-HOST"
    assert reg_data["devices"][0]["status_record"]["status"] in ("online", "warning")
    assert reg_data["cycle_summary"]["checked_devices"] == 1

    # Manual run-once should force-record a ping_sample and update dashboard trends
    run_resp = client.post("/api/monitoring/run-once")
    assert run_resp.status_code == 200, run_resp.text
    run_data = run_resp.json()
    assert run_data["completed"] is True
    assert run_data["checked_devices"] == 1
    assert run_data["online_devices"] + run_data["warning_devices"] == 1
    assert run_data["last_cycle_at"].endswith("+00:00")

    samples = db_session.query(DeviceHistory).filter(DeviceHistory.event_type == "ping_sample").all()
    assert len(samples) >= 1

    dash_resp = client.get("/api/monitoring/dashboard")
    assert dash_resp.status_code == 200
    dash = dash_resp.json()
    assert dash["stats"]["total_devices"] == 1
    assert dash["stats"]["newly_discovered_devices"] == 0
    assert len(dash["trends"]) >= 1
    assert dash["trends"][0]["recorded_at"].endswith("+00:00")
