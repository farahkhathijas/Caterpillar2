from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_operator
from app.api.devices import _serialize_device, create_device_record
from app.db.models import Device, DiscoveryLog
from app.db.session import get_db
from app.schemas.device import DeviceCreate
from app.schemas.discovery import (
    DiscoveryLogOut,
    DiscoveryStartRequest,
    LocalSubnetOut,
    RegisterDiscoveredRequest,
)
from app.services.arp_wmi_service import get_local_ipv4_subnets
from app.services.discovery_engine import (
    discovery_engine,
    get_authorized_subnets,
    is_cidr_authorized,
)
from app.services.monitoring_engine import monitoring_engine
from app.services.oui_lookup import is_locally_administered_mac, lookup_mac_vendor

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
            mac = entry.get("mac_address")
            if mac:
                if not entry.get("mac_type"):
                    entry["mac_type"] = "randomized" if is_locally_administered_mac(mac) else "ieee"
                if not entry.get("manufacturer"):
                    entry["manufacturer"] = lookup_mac_vendor(mac)
            matched_id = ip_map.get(entry.get("ip_address")) or (
                mac_map.get(mac) if mac else None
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


def _infer_device_type_from_host(host: dict) -> str:
    role = (host.get("network_role") or "").lower()
    sys_descr = (host.get("sys_descr") or "").lower()
    methods = host.get("discovery_methods") or []
    if "gateway" in role:
        return "Industrial Gateway"
    if "switch" in sys_descr:
        return "Network Switch"
    if "windows" in sys_descr or "local host" in role or "WMI" in methods:
        return "Workstation"
    return "Other"


def _build_default_device_name(host: dict) -> str:
    ip = host.get("ip_address") or "Unknown"
    hostname = host.get("hostname")
    mfg = host.get("manufacturer")
    model = host.get("model_number")
    role = host.get("network_role")
    if hostname:
        return hostname[:120]
    if mfg and model:
        return f"{mfg} {model}"[:120]
    if mfg:
        return f"{mfg} ({ip})"[:120]
    if role:
        return f"{role} ({ip})"[:120]
    return f"Network Host ({ip})"[:120]


@router.post("/register-hosts")
async def register_discovered_hosts(
    payload: RegisterDiscoveredRequest,
    operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    """Register discovered hosts from a scan into inventory and run an immediate ping cycle."""
    if payload.scan_id:
        log_entry = db.query(DiscoveryLog).filter(DiscoveryLog.scan_id == payload.scan_id).first()
    else:
        log_entry = db.query(DiscoveryLog).order_by(DiscoveryLog.started_at.desc()).first()

    if not log_entry or not log_entry.results_json:
        raise HTTPException(status_code=404, detail="No discovery results available to register.")

    target_ips = set(payload.ip_addresses) if payload.ip_addresses else None
    existing_devices = db.query(Device).all()
    existing_ips = {d.ip_address for d in existing_devices}
    existing_macs = {d.mac_address for d in existing_devices if d.mac_address}

    created_ids: list[int] = []
    skipped_count = 0

    for host in log_entry.results_json:
        ip_str = host.get("ip_address")
        if not ip_str:
            continue
        if target_ips is not None and ip_str not in target_ips:
            continue
        mac = host.get("mac_address")
        if ip_str in existing_ips or (mac and mac in existing_macs):
            skipped_count += 1
            continue

        device_payload = DeviceCreate(
            device_name=_build_default_device_name(host),
            device_type=_infer_device_type_from_host(host),
            manufacturer=host.get("manufacturer"),
            model_number=host.get("model_number"),
            serial_number=host.get("serial_number"),
            ip_address=ip_str,
            mac_address=mac,
            hostname=host.get("hostname"),
            description=host.get("sys_descr"),
            sys_descr=host.get("sys_descr"),
            monitoring_enabled=True,
            discovery_source="network_discovery",
        )
        dev = create_device_record(db, device_payload, operator=operator)
        created_ids.append(dev.id)
        existing_ips.add(ip_str)
        if mac:
            existing_macs.add(mac)

    db.commit()

    cycle_summary = None
    if created_ids:
        cycle_summary = await monitoring_engine.run_cycle_with_summary(force_sample=True)
        db.expire_all()

    registered_devices = (
        db.query(Device)
        .options(joinedload(Device.status_record))
        .filter(Device.id.in_(created_ids))
        .all()
        if created_ids
        else []
    )
    return {
        "registered_count": len(created_ids),
        "skipped_count": skipped_count,
        "devices": [_serialize_device(d) for d in registered_devices],
        "cycle_summary": cycle_summary,
    }
