from app.db.models import Alert, Device, DeviceStatus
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
