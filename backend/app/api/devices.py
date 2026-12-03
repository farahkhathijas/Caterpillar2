import ipaddress
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_operator
from app.core.security import decrypt_secret, encrypt_secret
import app.db.session as db_session_module
from app.db.models import Device, DeviceHistory, DeviceStatus
from app.db.session import get_db
from app.schemas.device import (
    DeviceCreate,
    DeviceHistoryOut,
    DeviceOut,
    DeviceStatusOut,
    DeviceUpdate,
)
from app.services.arp_wmi_service import get_local_host_context, read_arp_table
from app.services.discovery_engine import (
    _build_host_entry,
    enrich_host_entry,
    is_wmi_enabled,
    sync_discovered_metadata_to_device,
)
from app.services.monitoring_engine import monitoring_engine
from app.services.oui_lookup import lookup_mac_vendor
from app.services.ping_service import ping_host
from app.services.snmp_service import query_snmpv3
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/api/devices", tags=["Devices"])


def _serialize_device(device: Device) -> DeviceOut:
    status_out = (
        DeviceStatusOut.model_validate(device.status_record)
        if device.status_record
        else DeviceStatusOut(status="unknown")
    )
    return DeviceOut(
        id=device.id,
        device_name=device.device_name,
        device_type=device.device_type,
        asset_id=device.asset_id,
        manufacturer=device.manufacturer,
        model_number=device.model_number,
        serial_number=device.serial_number,
        ip_address=device.ip_address,
        mac_address=device.mac_address,
        hostname=device.hostname,
        location=device.location,
        department=device.department,
        description=device.description,
        monitoring_enabled=device.monitoring_enabled,
        discovery_source=device.discovery_source,
        snmp_enabled=device.snmp_enabled,
        snmp_port=device.snmp_port,
        snmp_username=device.snmp_username,
        snmp_auth_protocol=device.snmp_auth_protocol,
        snmp_priv_protocol=device.snmp_priv_protocol,
        has_snmp_credentials=bool(
            device.snmp_auth_password_enc or device.snmp_priv_password_enc
        ),
        last_discovery_time=device.last_discovery_time,
        created_at=device.created_at,
        updated_at=device.updated_at,
        status_record=status_out,
    )


async def _immediate_probe_device(device_id: int) -> None:
    db = db_session_module.SessionLocal()
    try:
        dev = db.get(Device, device_id)
        if not dev or not dev.monitoring_enabled:
            return
        ping_res = await ping_host(dev.ip_address, timeout_seconds=2.0)
        snmp_res = None
        if ping_res.reachable and dev.snmp_enabled and dev.snmp_username:
            snmp_res = await query_snmpv3(
                dev.ip_address,
                port=dev.snmp_port or 161,
                username=dev.snmp_username,
                auth_protocol=dev.snmp_auth_protocol,
                auth_password=decrypt_secret(dev.snmp_auth_password_enc),
                priv_protocol=dev.snmp_priv_protocol,
                priv_password=decrypt_secret(dev.snmp_priv_password_enc),
            )
        payload = monitoring_engine.apply_check_result(
            db=db, device_id=device_id, ping_res=ping_res, snmp_res=snmp_res
        )
        db.commit()
        if payload:
            await ws_manager.broadcast(
                "device_updates",
                {"timestamp": datetime.now(timezone.utc).isoformat(), "devices": [payload]},
            )
    finally:
        db.close()


def _check_duplicates(
    db: Session,
    ip_address: Optional[str],
    mac_address: Optional[str],
    asset_id: Optional[str],
    exclude_id: Optional[int] = None,
) -> None:
    if ip_address:
        q = db.query(Device).filter(Device.ip_address == ip_address)
        if exclude_id is not None:
            q = q.filter(Device.id != exclude_id)
        if q.first():
            raise HTTPException(
                status_code=409,
                detail=f"A device with IP address {ip_address} is already registered.",
            )
    if mac_address:
        q = db.query(Device).filter(Device.mac_address == mac_address)
        if exclude_id is not None:
            q = q.filter(Device.id != exclude_id)
        if q.first():
            raise HTTPException(
                status_code=409,
                detail=f"A device with MAC address {mac_address} is already registered.",
            )
    if asset_id:
        q = db.query(Device).filter(Device.asset_id == asset_id)
        if exclude_id is not None:
            q = q.filter(Device.id != exclude_id)
        if q.first():
            raise HTTPException(
                status_code=409,
                detail=f"A device with Asset ID {asset_id} is already registered.",
            )


@router.get("", response_model=list[DeviceOut])
def list_devices(
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    device_type: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Device).options(joinedload(Device.status_record))
    if search:
        like = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Device.device_name.ilike(like),
                Device.ip_address.ilike(like),
                Device.mac_address.ilike(like),
                Device.asset_id.ilike(like),
                Device.manufacturer.ilike(like),
                Device.model_number.ilike(like),
                Device.location.ilike(like),
                Device.department.ilike(like),
            )
        )
    if device_type:
        query = query.filter(Device.device_type == device_type)

    devices = query.order_by(Device.created_at.desc()).all()
    serialized = [_serialize_device(d) for d in devices]
    if status_filter:
        serialized = [
            d
            for d in serialized
            if (d.status_record and d.status_record.status == status_filter)
        ]
    return serialized


def create_device_record(
    db: Session,
    payload: DeviceCreate,
    operator: str = "operator",
) -> Device:
    """Validate uniqueness, resolve OUI fallback, and create Device + initial Status/History rows."""
    _check_duplicates(db, payload.ip_address, payload.mac_address, payload.asset_id)

    manufacturer = payload.manufacturer
    if not manufacturer and payload.mac_address:
        manufacturer = lookup_mac_vendor(payload.mac_address)

    device = Device(
        device_name=payload.device_name,
        device_type=payload.device_type,
        asset_id=payload.asset_id,
        manufacturer=manufacturer,
        model_number=payload.model_number,
        serial_number=payload.serial_number,
        ip_address=payload.ip_address,
        mac_address=payload.mac_address,
        hostname=payload.hostname,
        location=payload.location,
        department=payload.department,
        description=payload.description,
        monitoring_enabled=payload.monitoring_enabled,
        discovery_source=payload.discovery_source,
        snmp_enabled=payload.snmp_enabled,
        snmp_port=payload.snmp_port,
        snmp_username=payload.snmp_username,
        snmp_auth_protocol=payload.snmp_auth_protocol,
        snmp_auth_password_enc=encrypt_secret(payload.snmp_auth_password),
        snmp_priv_protocol=payload.snmp_priv_protocol,
        snmp_priv_password_enc=encrypt_secret(payload.snmp_priv_password),
        last_discovery_time=(
            datetime.now(timezone.utc)
            if payload.discovery_source == "network_discovery"
            else None
        ),
    )
    db.add(device)
    db.flush()

    db.add(
        DeviceStatus(
            device_id=device.id,
            status="unknown",
            sys_descr=payload.sys_descr or payload.description,
            sys_name=payload.hostname,
        )
    )
    db.add(
        DeviceHistory(
            device_id=device.id,
            event_type="registered",
            previous_status=None,
            new_status="unknown",
            details=f"Registered via {payload.discovery_source} by {operator}",
        )
    )
    return device


@router.post("", response_model=DeviceOut, status_code=status.HTTP_201_CREATED)
def register_device(
    payload: DeviceCreate,
    background_tasks: BackgroundTasks,
    operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    device = create_device_record(db, payload, operator=operator)
    db.commit()
    db.refresh(device)

    if device.monitoring_enabled:
        background_tasks.add_task(_immediate_probe_device, device.id)

    return _serialize_device(device)


@router.get("/{device_id}", response_model=DeviceOut)
def get_device(device_id: int, db: Session = Depends(get_db)):
    device = (
        db.query(Device)
        .options(joinedload(Device.status_record))
        .filter(Device.id == device_id)
        .first()
    )
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    return _serialize_device(device)


@router.put("/{device_id}", response_model=DeviceOut)
def update_device(
    device_id: int,
    payload: DeviceUpdate,
    operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    device = (
        db.query(Device)
        .options(joinedload(Device.status_record))
        .filter(Device.id == device_id)
        .first()
    )
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")

    update_data = payload.model_dump(exclude_unset=True)
    _check_duplicates(
        db,
        update_data.get("ip_address"),
        update_data.get("mac_address"),
        update_data.get("asset_id"),
        exclude_id=device.id,
    )

    auth_pw = update_data.pop("snmp_auth_password", None)
    priv_pw = update_data.pop("snmp_priv_password", None)

    for key, value in update_data.items():
        setattr(device, key, value)

    if auth_pw is not None:
        device.snmp_auth_password_enc = encrypt_secret(auth_pw) if auth_pw else None
    if priv_pw is not None:
        device.snmp_priv_password_enc = encrypt_secret(priv_pw) if priv_pw else None

    if not device.snmp_enabled and device.status_record:
        device.status_record.snmp_error = None

    db.add(
        DeviceHistory(
            device_id=device.id,
            event_type="updated",
            details=f"Device configuration updated by {operator}",
        )
    )
    db.commit()
    db.refresh(device)
    return _serialize_device(device)


@router.delete("/{device_id}", status_code=status.HTTP_200_OK)
def delete_device(
    device_id: int,
    _operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    name = device.device_name
    db.delete(device)
    db.commit()
    return {"deleted": True, "device_id": device_id, "device_name": name}


@router.post("/{device_id}/ping")
async def ping_device_now(
    device_id: int,
    _operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    ping_res = await ping_host(device.ip_address, timeout_seconds=2.0)
    payload = monitoring_engine.apply_check_result(
        db=db, device_id=device.id, ping_res=ping_res, force_sample=True
    )
    db.commit()
    if payload:
        await ws_manager.broadcast(
            "device_updates",
            {"timestamp": datetime.now(timezone.utc).isoformat(), "devices": [payload]},
        )
    return {
        "device_id": device.id,
        "reachable": ping_res.reachable,
        "response_time_ms": ping_res.response_time_ms,
        "error_message": ping_res.error_message,
        "is_monitoring_error": ping_res.is_monitoring_error,
        "status_update": payload,
    }


@router.post("/{device_id}/snmp")
async def poll_device_snmp(
    device_id: int,
    _operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    if not device.snmp_enabled or not device.snmp_username:
        raise HTTPException(
            status_code=400,
            detail="SNMPv3 is not enabled or username is missing on this device.",
        )

    snmp_res = await query_snmpv3(
        device.ip_address,
        port=device.snmp_port or 161,
        username=device.snmp_username,
        auth_protocol=device.snmp_auth_protocol,
        auth_password=decrypt_secret(device.snmp_auth_password_enc),
        priv_protocol=device.snmp_priv_protocol,
        priv_password=decrypt_secret(device.snmp_priv_password_enc),
    )

    status_rec = db.query(DeviceStatus).filter(DeviceStatus.device_id == device.id).first()
    if status_rec:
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
        else:
            status_rec.snmp_error = snmp_res.error

    db.add(
        DeviceHistory(
            device_id=device.id,
            event_type="snmp_poll",
            details="SNMPv3 query succeeded" if snmp_res.success else f"SNMPv3 failed: {snmp_res.error}",
        )
    )
    db.commit()
    return {
        "success": snmp_res.success,
        "sys_descr": snmp_res.sys_descr,
        "sys_name": snmp_res.sys_name,
        "uptime_seconds": snmp_res.uptime_seconds,
        "manufacturer": snmp_res.manufacturer,
        "model_number": snmp_res.model_number,
        "serial_number": snmp_res.serial_number,
        "error": snmp_res.error,
    }


@router.post("/{device_id}/discover")
async def refresh_device_metadata(
    device_id: int,
    _operator: str = Depends(require_operator),
    db: Session = Depends(get_db),
):
    """Run live agentless enrichment on a registered device and update missing metadata."""
    device = (
        db.query(Device)
        .options(joinedload(Device.status_record))
        .filter(Device.id == device_id)
        .first()
    )
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")

    ping_res = await ping_host(device.ip_address, timeout_seconds=1.5)
    arp_table = await read_arp_table()
    local_ctx = await get_local_host_context()
    mac = device.mac_address or arp_table.get(device.ip_address)
    entry = _build_host_entry(
        device.ip_address,
        method="ICMP" if ping_res.reachable else "ARP",
        mac_address=mac,
        response_time_ms=ping_res.response_time_ms,
    )
    try:
        is_lb = ipaddress.ip_address(device.ip_address).is_loopback
    except ValueError:
        is_lb = False

    snmp_cfg = {
        "snmp_port": device.snmp_port or 161,
        "snmp_username": device.snmp_username if device.snmp_enabled else None,
        "snmp_auth_protocol": device.snmp_auth_protocol,
        "snmp_auth_password": decrypt_secret(device.snmp_auth_password_enc) if device.snmp_enabled else None,
        "snmp_priv_protocol": device.snmp_priv_protocol,
        "snmp_priv_password": decrypt_secret(device.snmp_priv_password_enc) if device.snmp_enabled else None,
    }
    wmi_allowed = is_wmi_enabled(db)
    await enrich_host_entry(
        entry,
        local_ctx,
        {},
        use_snmp=device.snmp_enabled,
        use_wmi=wmi_allowed,
        wmi_allowed=wmi_allowed,
        use_http_probe=not is_lb,
        is_loopback=is_lb,
        snmp_config=snmp_cfg,
    )
    updated_fields = sync_discovered_metadata_to_device(db, device, entry, overwrite=False)
    db.commit()
    db.refresh(device)
    return {
        "device": _serialize_device(device),
        "updated_fields": updated_fields,
        "discovered": entry,
    }


@router.get("/{device_id}/history", response_model=list[DeviceHistoryOut])
def get_device_history(
    device_id: int,
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    rows = (
        db.query(DeviceHistory)
        .filter(DeviceHistory.device_id == device_id)
        .order_by(DeviceHistory.recorded_at.desc())
        .limit(limit)
        .all()
    )
    return [
        DeviceHistoryOut(
            id=r.id,
            device_id=r.device_id,
            device_name=device.device_name,
            ip_address=device.ip_address,
            event_type=r.event_type,
            previous_status=r.previous_status,
            new_status=r.new_status,
            response_time_ms=r.response_time_ms,
            details=r.details,
            recorded_at=r.recorded_at,
        )
        for r in rows
    ]
