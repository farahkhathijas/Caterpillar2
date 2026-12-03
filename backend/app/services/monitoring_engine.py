import asyncio
import logging
from datetime import datetime, timezone
from typing import Dict, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_secret
import app.db.session as db_session_module
from app.db.models import Alert, Device, DeviceHistory, DeviceStatus, SystemSetting
from app.services.ping_service import ping_host
from app.services.snmp_service import query_snmpv3
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)


class MonitoringEngine:
    """Real-time background ICMP & SNMPv3 monitoring engine with alert deduplication."""

    def __init__(self) -> None:
        self._task: Optional[asyncio.Task] = None
        self._running: bool = False
        self._last_sample_time: Dict[int, datetime] = {}
        self._last_snmp_time: Dict[int, datetime] = {}
        self._last_cycle_at: Optional[datetime] = None

    @property
    def is_running(self) -> bool:
        return self._running and self._task is not None and not self._task.done()

    @property
    def last_cycle_at(self) -> Optional[datetime]:
        return self._last_cycle_at

    def _get_runtime_config(self, db: Session) -> tuple[int, float, float]:
        defaults = get_settings()

        def _get_num(key: str, fallback: float) -> float:
            row = db.get(SystemSetting, key)
            if row:
                try:
                    return float(row.value)
                except ValueError:
                    pass
            return fallback

        interval = max(2, int(_get_num("monitoring_interval_seconds", defaults.MONITORING_INTERVAL_SECONDS)))
        timeout = max(0.5, _get_num("ping_timeout_seconds", defaults.PING_TIMEOUT_SECONDS))
        warning_ms = max(10.0, _get_num("warning_latency_ms", defaults.WARNING_LATENCY_MS))
        return interval, timeout, warning_ms

    async def start(self) -> None:
        if self.is_running:
            return
        self._running = True
        self._task = asyncio.create_task(self._loop())
        logger.info("Monitoring engine started.")
        await ws_manager.broadcast("monitoring_status", {"running": True})

    async def stop(self) -> None:
        self._running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        logger.info("Monitoring engine stopped.")
        await ws_manager.broadcast("monitoring_status", {"running": False})

    async def _loop(self) -> None:
        while self._running:
            interval = get_settings().MONITORING_INTERVAL_SECONDS
            try:
                interval = await self.run_single_cycle()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.exception("Error in monitoring cycle: %s", exc)
            await asyncio.sleep(interval)

    async def run_single_cycle(self) -> int:
        """Execute one full ICMP check cycle across all monitoring-enabled devices."""
        summary = await self.run_cycle_with_summary(force_sample=False)
        return int(summary["interval_seconds"])

    async def run_cycle_with_summary(self, force_sample: bool = False) -> dict:
        """Execute a monitoring cycle across all monitoring-enabled devices and return cycle metrics."""
        db = db_session_module.SessionLocal()
        try:
            interval, timeout_sec, warning_ms = self._get_runtime_config(db)
            devices = (
                db.query(Device)
                .filter(Device.monitoring_enabled.is_(True))
                .all()
            )
            if not devices:
                self._last_cycle_at = datetime.now(timezone.utc)
                return {
                    "interval_seconds": interval,
                    "checked_devices": 0,
                    "online_devices": 0,
                    "offline_devices": 0,
                    "warning_devices": 0,
                    "unknown_devices": 0,
                    "avg_ping_ms": None,
                    "last_cycle_at": self._last_cycle_at.isoformat(),
                }

            sem = asyncio.Semaphore(32)

            async def _check(dev: Device):
                async with sem:
                    ping_res = await ping_host(dev.ip_address, timeout_seconds=timeout_sec)
                    snmp_res = None
                    now = datetime.now(timezone.utc)
                    last_snmp = self._last_snmp_time.get(dev.id)
                    if (
                        ping_res.reachable
                        and dev.snmp_enabled
                        and dev.snmp_username
                        and (last_snmp is None or (now - last_snmp).total_seconds() >= 30)
                    ):
                        auth_pw = decrypt_secret(dev.snmp_auth_password_enc)
                        priv_pw = decrypt_secret(dev.snmp_priv_password_enc)
                        snmp_res = await query_snmpv3(
                            dev.ip_address,
                            port=dev.snmp_port or 161,
                            username=dev.snmp_username,
                            auth_protocol=dev.snmp_auth_protocol,
                            auth_password=auth_pw,
                            priv_protocol=dev.snmp_priv_protocol,
                            priv_password=priv_pw,
                            timeout=min(2.0, timeout_sec),
                        )
                        self._last_snmp_time[dev.id] = now
                    return dev.id, ping_res, snmp_res

            results = await asyncio.gather(*[_check(d) for d in devices])
            updates = []
            counts = {"online": 0, "offline": 0, "warning": 0, "unknown": 0}
            latencies: list[float] = []
            for dev_id, ping_res, snmp_res in results:
                payload = self.apply_check_result(
                    db=db,
                    device_id=dev_id,
                    ping_res=ping_res,
                    snmp_res=snmp_res,
                    warning_latency_ms=warning_ms,
                    force_sample=force_sample,
                )
                if payload:
                    updates.append(payload)
                    st = payload["status"]
                    if st in counts:
                        counts[st] += 1
                    if payload.get("response_time_ms") is not None and st in ("online", "warning"):
                        latencies.append(float(payload["response_time_ms"]))

            db.commit()
            self._last_cycle_at = datetime.now(timezone.utc)
            avg_ping = round(sum(latencies) / len(latencies), 2) if latencies else None

            if updates:
                await ws_manager.broadcast(
                    "device_updates",
                    {
                        "timestamp": self._last_cycle_at.isoformat(),
                        "interval_seconds": interval,
                        "devices": updates,
                    },
                )
            return {
                "interval_seconds": interval,
                "checked_devices": len(updates),
                "online_devices": counts["online"],
                "offline_devices": counts["offline"],
                "warning_devices": counts["warning"],
                "unknown_devices": counts["unknown"],
                "avg_ping_ms": avg_ping,
                "last_cycle_at": self._last_cycle_at.isoformat(),
            }
        finally:
            db.close()

    def _raise_deduplicated_alert(
        self,
        db: Session,
        device: Device,
        alert_type: str,
        severity: str,
        title: str,
        description: str,
    ) -> Optional[Alert]:
        """Create an alert only if there is no already-active alert of the same type for this device."""
        existing_active = (
            db.query(Alert)
            .filter(
                Alert.device_id == device.id,
                Alert.alert_type == alert_type,
                Alert.is_active.is_(True),
            )
            .first()
        )
        if existing_active:
            return None

        alert = Alert(
            device_id=device.id,
            alert_type=alert_type,
            severity=severity,
            title=title,
            description=description,
            is_active=True,
        )
        db.add(alert)
        db.flush()
        return alert

    def _resolve_active_alerts(
        self, db: Session, device_id: int, alert_types: list[str], now: datetime
    ) -> int:
        active_alerts = (
            db.query(Alert)
            .filter(
                Alert.device_id == device_id,
                Alert.alert_type.in_(alert_types),
                Alert.is_active.is_(True),
            )
            .all()
        )
        for alert in active_alerts:
            alert.is_active = False
            alert.resolved_at = now
        return len(active_alerts)

    def apply_check_result(
        self,
        db: Session,
        device_id: int,
        ping_res,
        snmp_res=None,
        warning_latency_ms: float = 150.0,
        force_sample: bool = False,
    ) -> Optional[dict]:
        """Update device_status, record history, and manage deduplicated alerts."""
        device = db.get(Device, device_id)
        if not device:
            return None

        now = datetime.now(timezone.utc)
        status_rec = (
            db.query(DeviceStatus).filter(DeviceStatus.device_id == device.id).first()
        )
        if not status_rec:
            status_rec = DeviceStatus(device_id=device.id, status="unknown")
            db.add(status_rec)
            db.flush()

        prev_status = status_rec.status or "unknown"
        status_rec.last_checked = now
        status_rec.packet_loss_pct = ping_res.packet_loss_pct

        if ping_res.is_monitoring_error:
            new_status = "unknown"
            status_rec.response_time_ms = None
            status_rec.monitoring_error = ping_res.error_message
            self._raise_deduplicated_alert(
                db=db,
                device=device,
                alert_type="monitoring_error",
                severity="warning",
                title=f"Monitoring error on {device.device_name}",
                description=ping_res.error_message or "Unknown monitoring engine failure.",
            )
        elif not ping_res.reachable:
            new_status = "offline"
            status_rec.response_time_ms = None
            status_rec.monitoring_error = None
            status_rec.consecutive_failures = (status_rec.consecutive_failures or 0) + 1
            self._raise_deduplicated_alert(
                db=db,
                device=device,
                alert_type="device_offline",
                severity="critical",
                title=f"{device.device_name} is offline",
                description=(
                    f"ICMP ping timeout to {device.ip_address}. "
                    f"{ping_res.error_message or 'No echo reply received.'}"
                ),
            )
        else:
            status_rec.monitoring_error = None
            status_rec.consecutive_failures = 0
            status_rec.last_seen = now
            status_rec.response_time_ms = ping_res.response_time_ms

            high_latency = (
                ping_res.response_time_ms is not None
                and ping_res.response_time_ms > warning_latency_ms
            )
            snmp_failed = (snmp_res is not None and not snmp_res.success) or (
                snmp_res is None and device.snmp_enabled and bool(status_rec.snmp_error)
            )
            new_status = "warning" if (high_latency or snmp_failed) else "online"

            if high_latency:
                self._raise_deduplicated_alert(
                    db=db,
                    device=device,
                    alert_type="high_latency",
                    severity="warning",
                    title=f"High ping latency on {device.device_name}",
                    description=(
                        f"ICMP response time {ping_res.response_time_ms:.1f} ms exceeded "
                        f"threshold ({warning_latency_ms:.0f} ms)."
                    ),
                )
            else:
                self._resolve_active_alerts(db, device.id, ["high_latency"], now)

            resolved_outages = self._resolve_active_alerts(
                db, device.id, ["device_offline", "ping_timeout", "monitoring_error"], now
            )
            if resolved_outages > 0 and prev_status in ("offline", "unknown"):
                db.add(
                    Alert(
                        device_id=device.id,
                        alert_type="device_reconnected",
                        severity="info",
                        title=f"{device.device_name} reconnected",
                        description=(
                            f"ICMP connectivity restored to {device.ip_address} "
                            f"({ping_res.response_time_ms} ms)."
                        ),
                        is_active=False,
                        resolved_at=now,
                    )
                )

        # Apply SNMPv3 updates if polled
        if snmp_res is not None:
            if snmp_res.success:
                status_rec.snmp_error = None
                status_rec.uptime_seconds = snmp_res.uptime_seconds
                status_rec.sys_descr = snmp_res.sys_descr
                status_rec.sys_name = snmp_res.sys_name
                if snmp_res.manufacturer and not device.manufacturer:
                    device.manufacturer = snmp_res.manufacturer
                if snmp_res.model_number and not device.model_number:
                    device.model_number = snmp_res.model_number
                if snmp_res.serial_number and not device.serial_number:
                    device.serial_number = snmp_res.serial_number
                self._resolve_active_alerts(db, device.id, ["snmp_failure"], now)
            else:
                status_rec.snmp_error = snmp_res.error
                self._raise_deduplicated_alert(
                    db=db,
                    device=device,
                    alert_type="snmp_failure",
                    severity="warning",
                    title=f"SNMPv3 retrieval failed for {device.device_name}",
                    description=snmp_res.error or "SNMPv3 request failed.",
                )

        status_rec.status = new_status
        if new_status != prev_status:
            status_rec.last_status_change = now
            db.add(
                DeviceHistory(
                    device_id=device.id,
                    event_type="monitoring_error" if new_status == "unknown" else "status_change",
                    previous_status=prev_status,
                    new_status=new_status,
                    response_time_ms=status_rec.response_time_ms,
                    details=ping_res.error_message
                    if new_status in ("offline", "unknown")
                    else f"Latency {status_rec.response_time_ms} ms",
                )
            )
        else:
            last_sample = self._last_sample_time.get(device.id)
            sample_interval = get_settings().HISTORY_SAMPLE_INTERVAL_SECONDS
            if force_sample or last_sample is None or (now - last_sample).total_seconds() >= sample_interval:
                self._last_sample_time[device.id] = now
                db.add(
                    DeviceHistory(
                        device_id=device.id,
                        event_type="ping_sample",
                        previous_status=prev_status,
                        new_status=new_status,
                        response_time_ms=status_rec.response_time_ms,
                        details="Manual ICMP check" if force_sample else "Periodic ICMP check",
                    )
                )

        return {
            "device_id": device.id,
            "device_name": device.device_name,
            "ip_address": device.ip_address,
            "status": status_rec.status,
            "response_time_ms": status_rec.response_time_ms,
            "monitoring_error": status_rec.monitoring_error,
            "snmp_error": status_rec.snmp_error,
            "uptime_seconds": status_rec.uptime_seconds,
            "last_seen": status_rec.last_seen.isoformat() if status_rec.last_seen else None,
            "last_checked": status_rec.last_checked.isoformat() if status_rec.last_checked else None,
        }


monitoring_engine = MonitoringEngine()
