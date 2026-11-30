from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import require_operator
from app.db.models import Device, DiscoveryLog
from app.db.session import get_db
from app.schemas.discovery import DiscoveryLogOut, DiscoveryStartRequest, LocalSubnetOut
from app.services.arp_wmi_service import get_local_ipv4_subnets
from app.services.discovery_engine import (
    discovery_engine,
    get_authorized_subnets,
    is_cidr_authorized,
)

router = APIRouter(prefix="/api/discovery", tags=["Network Discovery"])


@router.get("/local-subnets", response_model=list[LocalSubnetOut])
async def list_local_subnets(db: Session = Depends(get_db)):
    interfaces = await get_local_ipv4_subnets()
    authorized = get_authorized_subnets(db)
    return [
        LocalSubnetOut(
            interface=item["interface"],
            ip_address=item["ip_address"],
            cidr=item["cidr"],
            authorized=is_cidr_authorized(item["cidr"], authorized),
        )
        for item in interfaces
    ]


@router.post("/start", response_model=DiscoveryLogOut)
async def start_discovery(
    payload: DiscoveryStartRequest,
    operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    try:
        log_entry = await discovery_engine.start_scan(db, payload, initiated_by=operator)
        return log_entry
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/stop")
async def stop_discovery(_operator: str = Depends(require_operator)):
    stopped_id = await discovery_engine.stop_scan()
    if not stopped_id:
        return {"stopped": False, "message": "No active discovery scan is currently running."}
    return {"stopped": True, "scan_id": stopped_id}


@router.get("/status")
def discovery_status():
    return {
        "running": discovery_engine.is_running,
        "active_scan_id": discovery_engine.active_scan_id,
    }


@router.get("/results", response_model=Optional[DiscoveryLogOut])
def get_discovery_results(
    scan_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    if scan_id:
        log_entry = db.query(DiscoveryLog).filter(DiscoveryLog.scan_id == scan_id).first()
        if not log_entry:
            raise HTTPException(status_code=404, detail="Discovery scan not found.")
    else:
        log_entry = (
            db.query(DiscoveryLog).order_by(DiscoveryLog.started_at.desc()).first()
        )
        if not log_entry:
            return None

    # Refresh duplicate status dynamically against current devices table
    if log_entry.results_json:
        devices = db.query(Device).all()
        ip_map = {d.ip_address: d.id for d in devices}
        mac_map = {d.mac_address: d.id for d in devices if d.mac_address}
        updated_results = []
        for host in log_entry.results_json:
            entry = dict(host)
            matched_id = ip_map.get(entry.get("ip_address")) or (
                mac_map.get(entry.get("mac_address")) if entry.get("mac_address") else None
            )
            entry["already_registered"] = matched_id is not None
            entry["registered_device_id"] = matched_id
            updated_results.append(entry)
        log_entry.results_json = updated_results

    return log_entry


@router.get("/logs", response_model=list[DiscoveryLogOut])
def list_discovery_logs(
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return (
        db.query(DiscoveryLog)
        .order_by(DiscoveryLog.started_at.desc())
        .limit(limit)
        .all()
    )
