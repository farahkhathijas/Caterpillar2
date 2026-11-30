import ipaddress

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import require_operator
from app.core.config import get_settings
from app.db.models import SystemSetting
from app.db.session import engine, get_db
from app.schemas.settings import SystemSettingsOut, SystemSettingsUpdate
from app.services.monitoring_engine import monitoring_engine

router = APIRouter(prefix="/api/settings", tags=["Settings"])


def _get_setting(db: Session, key: str, default: str) -> str:
    row = db.get(SystemSetting, key)
    return row.value if row else default


def _set_setting(db: Session, key: str, value: str) -> None:
    row = db.get(SystemSetting, key)
    if row:
        row.value = value
    else:
        db.add(SystemSetting(key=key, value=value))


@router.get("", response_model=SystemSettingsOut)
def get_system_settings(db: Session = Depends(get_db)):
    cfg = get_settings()
    subnets_str = _get_setting(db, "authorized_subnets", cfg.AUTHORIZED_SUBNETS)
    return SystemSettingsOut(
        monitoring_interval_seconds=int(
            _get_setting(db, "monitoring_interval_seconds", str(cfg.MONITORING_INTERVAL_SECONDS))
        ),
        ping_timeout_seconds=float(
            _get_setting(db, "ping_timeout_seconds", str(cfg.PING_TIMEOUT_SECONDS))
        ),
        warning_latency_ms=float(
            _get_setting(db, "warning_latency_ms", str(cfg.WARNING_LATENCY_MS))
        ),
        authorized_subnets=[s.strip() for s in subnets_str.split(",") if s.strip()],
        enable_wmi_discovery=_get_setting(
            db, "enable_wmi_discovery", "true" if cfg.ENABLE_WMI_DISCOVERY else "false"
        ).lower()
        == "true",
        monitoring_running=monitoring_engine.is_running,
        require_auth=cfg.REQUIRE_AUTH,
        database_dialect=engine.dialect.name,
    )


@router.put("", response_model=SystemSettingsOut)
def update_system_settings(
    payload: SystemSettingsUpdate,
    _operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    validated_subnets: list[str] = []
    for raw in payload.authorized_subnets:
        cleaned = raw.strip()
        if not cleaned:
            continue
        try:
            net = ipaddress.ip_network(cleaned, strict=False)
            if net.version != 4:
                raise ValueError("Only IPv4 CIDRs are supported.")
            validated_subnets.append(str(net))
        except ValueError as exc:
            raise HTTPException(
                status_code=400, detail=f"Invalid CIDR in authorized_subnets: {cleaned}"
            ) from exc

    _set_setting(db, "monitoring_interval_seconds", str(payload.monitoring_interval_seconds))
    _set_setting(db, "ping_timeout_seconds", str(payload.ping_timeout_seconds))
    _set_setting(db, "warning_latency_ms", str(payload.warning_latency_ms))
    _set_setting(db, "authorized_subnets", ",".join(validated_subnets))
    _set_setting(
        db, "enable_wmi_discovery", "true" if payload.enable_wmi_discovery else "false"
    )
    db.commit()
    return get_system_settings(db)
