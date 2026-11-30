from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_operator
from app.db.models import Alert
from app.db.session import get_db
from app.schemas.alert import AlertOut, AlertSummaryOut

router = APIRouter(prefix="/api/alerts", tags=["Alerts"])


@router.get("", response_model=list[AlertOut])
def list_alerts(
    severity: Optional[str] = Query(default=None),
    active_only: bool = Query(default=False),
    acknowledged: Optional[bool] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(Alert).options(joinedload(Alert.device))
    if severity:
        query = query.filter(Alert.severity == severity)
    if active_only:
        query = query.filter(Alert.is_active.is_(True))
    if acknowledged is not None:
        query = query.filter(Alert.acknowledged.is_(acknowledged))

    alerts = query.order_by(Alert.created_at.desc()).limit(limit).all()
    return [
        AlertOut(
            id=a.id,
            device_id=a.device_id,
            device_name=a.device.device_name if a.device else None,
            ip_address=a.device.ip_address if a.device else None,
            alert_type=a.alert_type,
            severity=a.severity,
            title=a.title,
            description=a.description,
            is_active=a.is_active,
            acknowledged=a.acknowledged,
            acknowledged_by=a.acknowledged_by,
            acknowledged_at=a.acknowledged_at,
            resolved_at=a.resolved_at,
            created_at=a.created_at,
        )
        for a in alerts
    ]


@router.get("/summary", response_model=AlertSummaryOut)
def alerts_summary(db: Session = Depends(get_db)):
    total_active = db.query(Alert).filter(Alert.is_active.is_(True)).count()
    critical_active = (
        db.query(Alert)
        .filter(Alert.is_active.is_(True), Alert.severity == "critical")
        .count()
    )
    warning_active = (
        db.query(Alert)
        .filter(Alert.is_active.is_(True), Alert.severity == "warning")
        .count()
    )
    unacknowledged_count = (
        db.query(Alert).filter(Alert.acknowledged.is_(False)).count()
    )
    return AlertSummaryOut(
        total_active=total_active,
        critical_active=critical_active,
        warning_active=warning_active,
        unacknowledged_count=unacknowledged_count,
    )


@router.post("/{alert_id}/acknowledge", response_model=AlertOut)
def acknowledge_alert(
    alert_id: int,
    operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    alert = db.query(Alert).options(joinedload(Alert.device)).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")
    alert.acknowledged = True
    alert.acknowledged_by = operator
    alert.acknowledged_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(alert)
    return AlertOut(
        id=alert.id,
        device_id=alert.device_id,
        device_name=alert.device.device_name if alert.device else None,
        ip_address=alert.device.ip_address if alert.device else None,
        alert_type=alert.alert_type,
        severity=alert.severity,
        title=alert.title,
        description=alert.description,
        is_active=alert.is_active,
        acknowledged=alert.acknowledged,
        acknowledged_by=alert.acknowledged_by,
        acknowledged_at=alert.acknowledged_at,
        resolved_at=alert.resolved_at,
        created_at=alert.created_at,
    )


@router.post("/acknowledge-all")
def acknowledge_all_alerts(
    operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    open_alerts = db.query(Alert).filter(Alert.acknowledged.is_(False)).all()
    for a in open_alerts:
        a.acknowledged = True
        a.acknowledged_by = operator
        a.acknowledged_at = now
    db.commit()
    return {"acknowledged_count": len(open_alerts)}
