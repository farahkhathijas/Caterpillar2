from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_operator
from app.db.models import Alert, Device, DeviceHistory, DeviceStatus, DiscoveryLog, SystemSetting
from app.db.session import get_db
from app.schemas.device import DeviceHistoryOut
from app.services.monitoring_engine import monitoring_engine

router = APIRouter(prefix="/api/monitoring", tags=["Live Monitoring"])


@router.get("/status")
def get_monitoring_status(db: Session = Depends(get_db)):
    interval_row = db.get(SystemSetting, "monitoring_interval_seconds")
    interval = int(interval_row.value) if interval_row else 5
    return {
        "running": monitoring_engine.is_running,
        "interval_seconds": interval,
        "last_cycle_at": (
            monitoring_engine.last_cycle_at.isoformat()
            if monitoring_engine.last_cycle_at
            else None
        ),
    }


@router.post("/start")
async def start_monitoring(_operator: str = Depends(require_operator)):
    await monitoring_engine.start()
    return {"running": monitoring_engine.is_running}


@router.post("/stop")
async def stop_monitoring(_operator: str = Depends(require_operator)):
    await monitoring_engine.stop()
    return {"running": monitoring_engine.is_running}


@router.post("/run-once")
async def trigger_single_cycle(_operator: str = Depends(require_operator)):
    summary = await monitoring_engine.run_cycle_with_summary(force_sample=True)
    return {
        "completed": True,
        **summary,
    }


@router.get("/history", response_model=list[DeviceHistoryOut])
def get_monitoring_history(
    device_id: Optional[int] = Query(default=None),
    event_type: Optional[str] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    query = db.query(DeviceHistory).options(joinedload(DeviceHistory.device))

    if device_id is not None:
        query = query.filter(DeviceHistory.device_id == device_id)
    if event_type:
        query = query.filter(DeviceHistory.event_type == event_type)
    if start_date:
        try:
            start_dt = datetime.fromisoformat(start_date.replace("Z", "+00:00"))
            query = query.filter(DeviceHistory.recorded_at >= start_dt)
        except ValueError:
            pass
    if end_date:
        try:
            end_dt = datetime.fromisoformat(end_date.replace("Z", "+00:00"))
            query = query.filter(DeviceHistory.recorded_at <= end_dt)
        except ValueError:
            pass

    rows = query.order_by(DeviceHistory.recorded_at.desc()).limit(limit).all()
    return [
        DeviceHistoryOut(
            id=r.id,
            device_id=r.device_id,
            device_name=r.device.device_name if r.device else None,
            ip_address=r.device.ip_address if r.device else None,
            event_type=r.event_type,
            previous_status=r.previous_status,
            new_status=r.new_status,
            response_time_ms=r.response_time_ms,
            details=r.details,
            recorded_at=r.recorded_at,
        )
        for r in rows
    ]


@router.get("/dashboard")
def get_dashboard_summary(db: Session = Depends(get_db)):
    devices = db.query(Device).options(joinedload(Device.status_record)).all()
    total = len(devices)
    online = 0
    offline = 0
    warning = 0
    unknown = 0
    latencies: list[float] = []

    for dev in devices:
        st = dev.status_record.status if dev.status_record else "unknown"
        if st == "online":
            online += 1
        elif st == "offline":
            offline += 1
        elif st == "warning":
            warning += 1
        else:
            unknown += 1

        if (
            dev.status_record
            and dev.status_record.response_time_ms is not None
            and st in ("online", "warning")
        ):
            latencies.append(dev.status_record.response_time_ms)

    availability_pct = round(((online + warning) / total) * 100.0, 1) if total > 0 else 0.0
    avg_ping = round(sum(latencies) / len(latencies), 2) if latencies else None

    latest_scan = (
        db.query(DiscoveryLog).order_by(DiscoveryLog.started_at.desc()).first()
    )
    newly_discovered = 0
    last_discovery_time = None
    if latest_scan:
        last_discovery_time = latest_scan.completed_at or latest_scan.started_at
        if latest_scan.results_json:
            registered_ips = {d.ip_address for d in devices}
            registered_macs = {d.mac_address for d in devices if d.mac_address}
            newly_discovered = sum(
                1
                for host in latest_scan.results_json
                if host.get("ip_address") not in registered_ips
                and (not host.get("mac_address") or host.get("mac_address") not in registered_macs)
            )
        else:
            newly_discovered = latest_scan.newly_discovered_count

    recent_history = (
        db.query(DeviceHistory)
        .options(joinedload(DeviceHistory.device))
        .order_by(DeviceHistory.recorded_at.desc())
        .limit(15)
        .all()
    )

    recent_alerts = (
        db.query(Alert)
        .options(joinedload(Alert.device))
        .order_by(Alert.created_at.desc())
        .limit(10)
        .all()
    )

    # Connectivity trend series from recent history ping/status samples
    trend_rows = (
        db.query(DeviceHistory)
        .filter(DeviceHistory.event_type.in_(["ping_sample", "status_change"]))
        .order_by(DeviceHistory.recorded_at.desc())
        .limit(80)
        .all()
    )
    buckets: dict[str, dict] = {}
    for row in reversed(trend_rows):
        ts = row.recorded_at.strftime("%H:%M:%S")
        if ts not in buckets:
            buckets[ts] = {
                "time": ts,
                "recorded_at": row.recorded_at.isoformat(),
                "online": 0,
                "offline": 0,
                "rtts": [],
            }
        if row.new_status in ("online", "warning"):
            buckets[ts]["online"] += 1
        elif row.new_status == "offline":
            buckets[ts]["offline"] += 1
        if row.response_time_ms is not None:
            buckets[ts]["rtts"].append(row.response_time_ms)

    trends = [
        {
            "time": b["time"],
            "recorded_at": b["recorded_at"],
            "online": b["online"],
            "offline": b["offline"],
            "avg_latency_ms": round(sum(b["rtts"]) / len(b["rtts"]), 2) if b["rtts"] else 0,
        }
        for b in list(buckets.values())[-20:]
    ]

    return {
        "stats": {
            "total_devices": total,
            "online_devices": online,
            "offline_devices": offline,
            "warning_devices": warning,
            "unknown_devices": unknown,
            "newly_discovered_devices": newly_discovered,
            "network_availability_pct": availability_pct,
            "avg_ping_ms": avg_ping,
            "last_discovery_time": last_discovery_time.isoformat() if last_discovery_time else None,
        },
        "monitoring": {
            "running": monitoring_engine.is_running,
            "last_cycle_at": (
                monitoring_engine.last_cycle_at.isoformat()
                if monitoring_engine.last_cycle_at
                else None
            ),
        },
        "trends": trends,
        "recent_activity": [
            {
                "id": h.id,
                "device_id": h.device_id,
                "device_name": h.device.device_name if h.device else "Unknown",
                "ip_address": h.device.ip_address if h.device else None,
                "event_type": h.event_type,
                "previous_status": h.previous_status,
                "new_status": h.new_status,
                "response_time_ms": h.response_time_ms,
                "details": h.details,
                "recorded_at": h.recorded_at.isoformat(),
            }
            for h in recent_history
        ],
        "recent_alerts": [
            {
                "id": a.id,
                "device_id": a.device_id,
                "device_name": a.device.device_name if a.device else "Network Discovery",
                "ip_address": a.device.ip_address if a.device else None,
                "alert_type": a.alert_type,
                "severity": a.severity,
                "title": a.title,
                "description": a.description,
                "is_active": a.is_active,
                "acknowledged": a.acknowledged,
                "acknowledged_by": a.acknowledged_by,
                "acknowledged_at": a.acknowledged_at.isoformat() if a.acknowledged_at else None,
                "resolved_at": a.resolved_at.isoformat() if a.resolved_at else None,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_alerts
        ],
        "server_time": datetime.now(timezone.utc).isoformat(),
    }
