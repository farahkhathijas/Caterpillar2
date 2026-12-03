import asyncio
import ipaddress
import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
import app.db.session as db_session_module
from app.db.models import Alert, Device, DeviceHistory, DeviceStatus, DiscoveryLog, SystemSetting
from app.schemas.discovery import DiscoveryStartRequest
from app.services.arp_wmi_service import (
    discover_ssdp_hosts,
    get_local_host_context,
    probe_http_tls_metadata,
    query_wmi_host,
    read_arp_table,
    resolve_host_identity,
)
from app.services.oui_lookup import is_locally_administered_mac, lookup_mac_vendor
from app.services.ping_service import ping_host
from app.services.snmp_service import query_snmp_v2c, query_snmpv3
from app.services.ws_manager import ws_manager

logger = logging.getLogger(__name__)


def get_authorized_subnets(db: Session) -> List[str]:
    setting = db.get(SystemSetting, "authorized_subnets")
    if setting and setting.value:
        return [s.strip() for s in setting.value.split(",") if s.strip()]
    return get_settings().authorized_subnet_list


def is_wmi_enabled(db: Session) -> bool:
    setting = db.get(SystemSetting, "enable_wmi_discovery")
    if setting is not None:
        return setting.value.strip().lower() == "true"
    return get_settings().ENABLE_WMI_DISCOVERY


def is_cidr_authorized(target_cidr: str, authorized_cidrs: List[str]) -> bool:
    """Verify target_cidr is a valid IPv4 network and is wholly contained within an authorized subnet."""
    try:
        target_net = ipaddress.ip_network(target_cidr.strip(), strict=False)
    except ValueError:
        return False
    if target_net.version != 4:
        return False
    for auth in authorized_cidrs:
        try:
            auth_net = ipaddress.ip_network(auth.strip(), strict=False)
            if target_net.subnet_of(auth_net):
                return True
        except ValueError:
            continue
    return False


def _append_method(entry: dict, method: str) -> None:
    if method and method not in entry["discovery_methods"]:
        entry["discovery_methods"].append(method)


def _set_if_missing(entry: dict, key: str, value: Optional[str]) -> None:
    if value and not entry.get(key):
        entry[key] = value


def _build_host_entry(
    ip_str: str,
    method: str,
    mac_address: Optional[str] = None,
    response_time_ms: Optional[float] = None,
) -> dict:
    return {
        "ip_address": ip_str,
        "mac_address": mac_address,
        "mac_type": None,
        "hostname": None,
        "manufacturer": None,
        "model_number": None,
        "serial_number": None,
        "sys_descr": None,
        "network_role": None,
        "uptime_seconds": None,
        "response_time_ms": response_time_ms,
        "discovery_methods": [method],
        "snmp_status": None,
        "wmi_status": None,
        "discovered_at": datetime.now(timezone.utc).isoformat(),
    }


def _classify_mac(entry: dict) -> None:
    mac = entry.get("mac_address")
    if not mac:
        entry["mac_type"] = "unknown"
        return
    if is_locally_administered_mac(mac):
        entry["mac_type"] = "randomized"
    else:
        entry["mac_type"] = "ieee"
    if not entry.get("manufacturer"):
        vendor = lookup_mac_vendor(mac)
        if vendor:
            entry["manufacturer"] = vendor


async def enrich_host_entry(
    entry: dict,
    local_ctx: dict,
    ssdp_map: dict,
    *,
    use_snmp: bool = False,
    use_wmi: bool = False,
    wmi_allowed: bool = False,
    use_http_probe: bool = True,
    is_loopback: bool = False,
    snmp_config: Optional[dict] = None,
) -> dict:
    """Enrich a discovered host dict with local interface/CIM, OUI, DNS/mDNS/LLMNR/NetBIOS, UPnP, SNMP, WMI, and HTTP/TLS metadata."""
    ip_str = entry["ip_address"]
    local_ips_map = local_ctx.get("local_ips", {})
    gateways = local_ctx.get("gateways", set())
    dns_servers = local_ctx.get("dns_servers", set())

    # 1. Local host identification (for the machine running this server)
    local_info = local_ips_map.get(ip_str)
    if local_info:
        _append_method(entry, "Local")
        entry["network_role"] = "Local Host"
        _set_if_missing(entry, "mac_address", local_info.get("mac_address"))
        _set_if_missing(entry, "hostname", local_info.get("hostname"))
        _set_if_missing(entry, "manufacturer", local_info.get("manufacturer"))
        _set_if_missing(entry, "model_number", local_info.get("model_number"))
        _set_if_missing(entry, "serial_number", local_info.get("serial_number"))
        _set_if_missing(entry, "sys_descr", local_info.get("sys_descr"))

    # 2. Gateway / DNS server role tagging
    if not entry.get("network_role"):
        is_gw = ip_str in gateways
        is_dns = ip_str in dns_servers
        if is_gw and is_dns:
            entry["network_role"] = "Default Gateway / DNS"
        elif is_gw:
            entry["network_role"] = "Default Gateway"
        elif is_dns:
            entry["network_role"] = "DNS Server"

    # 3. Classify MAC and resolve IEEE OUI manufacturer
    _classify_mac(entry)

    # 4. Multi-protocol hostname resolution (Reverse DNS, mDNS, LLMNR, NetBIOS)
    if not entry.get("hostname"):
        id_info = await resolve_host_identity(ip_str)
        if id_info.get("hostname"):
            entry["hostname"] = id_info["hostname"]
        for m in id_info.get("methods", []):
            _append_method(entry, m)

    # 5. UPnP / SSDP metadata
    ssdp_info = ssdp_map.get(ip_str)
    if ssdp_info:
        _append_method(entry, "UPnP")
        _set_if_missing(entry, "manufacturer", ssdp_info.get("manufacturer"))
        _set_if_missing(entry, "model_number", ssdp_info.get("model_number"))
        _set_if_missing(entry, "serial_number", ssdp_info.get("serial_number"))
        _set_if_missing(entry, "hostname", ssdp_info.get("friendly_name"))
        _set_if_missing(entry, "sys_descr", ssdp_info.get("device_type"))

    # 6. SNMP (v3 when username is provided, or read-only v2c community fallback)
    if use_snmp:
        cfg = snmp_config or {}
        if cfg.get("snmp_username"):
            snmp_res = await query_snmpv3(
                ip_str,
                port=cfg.get("snmp_port", 161),
                username=cfg["snmp_username"],
                auth_protocol=cfg.get("snmp_auth_protocol", "SHA"),
                auth_password=cfg.get("snmp_auth_password"),
                priv_protocol=cfg.get("snmp_priv_protocol", "AES"),
                priv_password=cfg.get("snmp_priv_password"),
                timeout=1.5,
            )
            snmp_label = "SNMPv3"
        else:
            snmp_res = await query_snmp_v2c(
                ip_str,
                port=cfg.get("snmp_port", 161),
                community=cfg.get("snmp_community") or "public",
                timeout=1.5,
            )
            snmp_label = "SNMPv2c"

        if snmp_res.success:
            _append_method(entry, snmp_label)
            entry["snmp_status"] = "ok"
            _set_if_missing(entry, "sys_descr", snmp_res.sys_descr)
            if snmp_res.uptime_seconds is not None and entry.get("uptime_seconds") is None:
                entry["uptime_seconds"] = snmp_res.uptime_seconds
            _set_if_missing(entry, "hostname", snmp_res.sys_name)
            if snmp_res.manufacturer:
                entry["manufacturer"] = snmp_res.manufacturer
            if snmp_res.model_number:
                entry["model_number"] = snmp_res.model_number
            if snmp_res.serial_number:
                entry["serial_number"] = snmp_res.serial_number
        else:
            entry["snmp_status"] = snmp_res.error

    # 7. Windows WMI/CIM discovery
    if use_wmi:
        if wmi_allowed:
            wmi_info = await query_wmi_host(ip_str, local_ips=set(local_ips_map.keys()))
            if wmi_info:
                _append_method(entry, "WMI")
                entry["wmi_status"] = "ok"
                _set_if_missing(entry, "mac_address", wmi_info.get("mac_address"))
                _set_if_missing(entry, "manufacturer", wmi_info.get("manufacturer"))
                _set_if_missing(entry, "model_number", wmi_info.get("model_number"))
                _set_if_missing(entry, "serial_number", wmi_info.get("serial_number"))
                _set_if_missing(entry, "hostname", wmi_info.get("hostname"))
                _set_if_missing(entry, "sys_descr", wmi_info.get("sys_descr"))
            else:
                entry["wmi_status"] = "unavailable"
        else:
            entry["wmi_status"] = "disabled_in_settings"

    # 8. Non-intrusive HTTP/TLS management banner probe (skipped on loopback tests)
    if use_http_probe and not is_loopback:
        http_info = await probe_http_tls_metadata(ip_str, timeout=0.7)
        if http_info:
            _append_method(entry, "HTTP/TLS")
            _set_if_missing(entry, "manufacturer", http_info.get("manufacturer"))
            _set_if_missing(entry, "hostname", http_info.get("hostname"))
            _set_if_missing(entry, "sys_descr", http_info.get("sys_descr"))

    # Re-classify MAC in case WMI supplied a previously missing MAC address
    _classify_mac(entry)
    return entry


def sync_discovered_metadata_to_device(
    db: Session,
    device: Device,
    entry: dict,
    *,
    overwrite: bool = False,
) -> list[str]:
    """
    Update a registered Device and its DeviceStatus with discovered host metadata.
    Returns list of updated field names.
    """
    updated_fields: list[str] = []
    device.last_discovery_time = datetime.now(timezone.utc)

    # Check MAC uniqueness before assigning if missing or overwritten
    new_mac = entry.get("mac_address")
    if new_mac and (overwrite or not device.mac_address) and device.mac_address != new_mac:
        conflict = (
            db.query(Device)
            .filter(Device.mac_address == new_mac, Device.id != device.id)
            .first()
        )
        if not conflict:
            device.mac_address = new_mac
            updated_fields.append("mac_address")

    for field in ("hostname", "manufacturer", "model_number", "serial_number"):
        val = entry.get(field)
        if val and (overwrite or not getattr(device, field)) and getattr(device, field) != val:
            setattr(device, field, val)
            updated_fields.append(field)

    status_rec = device.status_record or (
        db.query(DeviceStatus).filter(DeviceStatus.device_id == device.id).first()
    )
    if status_rec:
        if entry.get("sys_descr") and (overwrite or not status_rec.sys_descr):
            if status_rec.sys_descr != entry["sys_descr"]:
                status_rec.sys_descr = entry["sys_descr"]
                updated_fields.append("sys_descr")
        if entry.get("hostname") and (overwrite or not status_rec.sys_name):
            if status_rec.sys_name != entry["hostname"]:
                status_rec.sys_name = entry["hostname"]
                updated_fields.append("sys_name")
        if entry.get("uptime_seconds") is not None:
            status_rec.uptime_seconds = entry["uptime_seconds"]

    if updated_fields:
        db.add(
            DeviceHistory(
                device_id=device.id,
                event_type="discovery_sync",
                details=f"Discovery updated fields: {', '.join(updated_fields)}",
            )
        )
    return updated_fields


class DiscoveryEngine:
    """Agentless, operator-authorized local network discovery engine."""

    def __init__(self) -> None:
        self._current_task: Optional[asyncio.Task] = None
        self._stop_event: Optional[asyncio.Event] = None
        self._active_scan_id: Optional[str] = None

    @property
    def is_running(self) -> bool:
        return self._current_task is not None and not self._current_task.done()

    @property
    def active_scan_id(self) -> Optional[str]:
        return self._active_scan_id if self.is_running else None

    def validate_request(self, db: Session, req: DiscoveryStartRequest) -> ipaddress.IPv4Network:
        if not req.authorized_confirmed:
            raise ValueError(
                "Operator authorization confirmation is required before scanning any subnet."
            )
        try:
            network = ipaddress.ip_network(req.cidr.strip(), strict=False)
        except ValueError as exc:
            raise ValueError(f"Invalid CIDR notation: {req.cidr}") from exc

        if network.version != 4:
            raise ValueError("Only IPv4 subnets are supported for discovery.")

        max_hosts = get_settings().MAX_DISCOVERY_PREFIX_HOSTS
        if network.num_addresses > max_hosts:
            raise ValueError(
                f"Subnet size ({network.num_addresses} addresses) exceeds maximum authorized scan size ({max_hosts})."
            )

        authorized = get_authorized_subnets(db)
        if not is_cidr_authorized(str(network), authorized):
            raise PermissionError(
                f"Subnet {network} is not in the authorized subnets list ({', '.join(authorized)}). "
                "Add it in Settings before scanning."
            )
        return network

    async def start_scan(
        self, db: Session, req: DiscoveryStartRequest, initiated_by: str = "operator"
    ) -> DiscoveryLog:
        if self.is_running:
            raise RuntimeError(
                f"A network discovery scan ({self._active_scan_id}) is already in progress."
            )

        network = self.validate_request(db, req)
        scan_id = f"scan-{uuid.uuid4().hex[:12]}"
        methods: List[str] = []
        if req.use_arp:
            methods.append("ARP")
        if req.use_icmp:
            methods.append("ICMP")
        if req.use_ssdp and not network.is_loopback:
            methods.append("UPnP")
        if req.use_snmp:
            methods.append("SNMPv3" if req.snmp_username else "SNMPv2c")
        wmi_allowed = is_wmi_enabled(db)
        if req.use_wmi and wmi_allowed:
            methods.append("WMI")
        if not methods:
            methods.append("ARP")

        log_entry = DiscoveryLog(
            scan_id=scan_id,
            target_cidr=str(network),
            methods_used=",".join(methods),
            status="running",
            hosts_scanned=0,
            hosts_discovered=0,
            newly_discovered_count=0,
            results_json=[],
            initiated_by=initiated_by,
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)

        self._stop_event = asyncio.Event()
        self._active_scan_id = scan_id
        self._current_task = asyncio.create_task(
            self._run_scan(scan_id, network, req, wmi_allowed)
        )
        return log_entry

    async def stop_scan(self) -> Optional[str]:
        if not self.is_running or not self._stop_event:
            return None
        self._stop_event.set()
        return self._active_scan_id

    async def _run_scan(
        self,
        scan_id: str,
        network: ipaddress.IPv4Network,
        req: DiscoveryStartRequest,
        wmi_allowed: bool,
    ) -> None:
        db = db_session_module.SessionLocal()
        try:
            hosts = list(network.hosts()) if network.num_addresses > 2 else [network.network_address]
            total_hosts = len(hosts)
            discovered_map: Dict[str, dict] = {}
            scanned_count = 0
            sem = asyncio.Semaphore(32)

            await ws_manager.broadcast(
                "discovery_progress",
                {
                    "scan_id": scan_id,
                    "status": "running",
                    "target_cidr": str(network),
                    "scanned": 0,
                    "total": total_hosts,
                    "discovered": 0,
                },
            )

            # Gather local interface context & UPnP/SSDP in parallel with ICMP sweep
            local_ctx_task = (
                asyncio.create_task(get_local_host_context())
                if not network.is_loopback
                else None
            )
            ssdp_task = (
                asyncio.create_task(discover_ssdp_hosts(network, timeout=1.6))
                if (req.use_ssdp and not network.is_loopback)
                else None
            )

            # Step 1: ICMP sweep (also populates local OS ARP cache for reachable local-link hosts)
            if req.use_icmp:
                async def _probe_icmp(ip_obj: ipaddress.IPv4Address) -> None:
                    nonlocal scanned_count
                    if self._stop_event and self._stop_event.is_set():
                        return
                    ip_str = str(ip_obj)
                    async with sem:
                        if self._stop_event and self._stop_event.is_set():
                            return
                        res = await ping_host(ip_str, timeout_seconds=1.2)
                        scanned_count += 1
                        if res.reachable:
                            discovered_map[ip_str] = _build_host_entry(
                                ip_str,
                                method="ICMP",
                                response_time_ms=res.response_time_ms,
                            )
                        if scanned_count % 16 == 0 or scanned_count == total_hosts:
                            await ws_manager.broadcast(
                                "discovery_progress",
                                {
                                    "scan_id": scan_id,
                                    "status": "running",
                                    "target_cidr": str(network),
                                    "scanned": scanned_count,
                                    "total": total_hosts,
                                    "discovered": len(discovered_map),
                                },
                            )

                await asyncio.gather(*[_probe_icmp(h) for h in hosts])
            else:
                scanned_count = total_hosts

            stopped = bool(self._stop_event and self._stop_event.is_set())
            local_ctx = (
                (await local_ctx_task)
                if local_ctx_task
                else {"local_ips": {}, "gateways": set(), "dns_servers": set()}
            )
            ssdp_map = (await ssdp_task) if ssdp_task else {}

            # Step 2: ARP cache correlation
            if req.use_arp and not stopped:
                arp_table = await read_arp_table()
                for ip_str, mac in arp_table.items():
                    try:
                        if ipaddress.ip_address(ip_str) not in network:
                            continue
                    except ValueError:
                        continue
                    if ip_str not in discovered_map:
                        discovered_map[ip_str] = _build_host_entry(
                            ip_str, method="ARP", mac_address=mac
                        )
                    else:
                        discovered_map[ip_str]["mac_address"] = mac
                        _append_method(discovered_map[ip_str], "ARP")

            # Also include any SSDP respondents on the subnet that did not reply to ICMP/ARP
            if ssdp_map and not stopped:
                for ip_str in ssdp_map:
                    if ip_str not in discovered_map:
                        discovered_map[ip_str] = _build_host_entry(ip_str, method="UPnP")

            # Step 3: Enrich discovered hosts with local NIC/CIM, OUI, DNS/mDNS/LLMNR/NetBIOS, UPnP, SNMP, WMI, HTTP/TLS
            enrich_sem = asyncio.Semaphore(16)
            snmp_cfg = {
                "snmp_port": req.snmp_port,
                "snmp_username": req.snmp_username,
                "snmp_community": req.snmp_community,
                "snmp_auth_protocol": req.snmp_auth_protocol,
                "snmp_auth_password": req.snmp_auth_password,
                "snmp_priv_protocol": req.snmp_priv_protocol,
                "snmp_priv_password": req.snmp_priv_password,
            }

            async def _enrich(entry: dict) -> None:
                if self._stop_event and self._stop_event.is_set():
                    return
                async with enrich_sem:
                    if self._stop_event and self._stop_event.is_set():
                        return
                    await enrich_host_entry(
                        entry,
                        local_ctx,
                        ssdp_map,
                        use_snmp=req.use_snmp,
                        use_wmi=req.use_wmi,
                        wmi_allowed=wmi_allowed,
                        use_http_probe=req.use_http_probe,
                        is_loopback=network.is_loopback,
                        snmp_config=snmp_cfg,
                    )

            if not stopped and discovered_map:
                await asyncio.gather(*[_enrich(entry) for entry in discovered_map.values()])

            # Step 4: Match against registered devices and sync discovered metadata
            registered_devices = db.query(Device).all()
            ip_to_dev = {d.ip_address: d for d in registered_devices}
            mac_to_dev = {d.mac_address: d for d in registered_devices if d.mac_address}

            ordered_results: List[dict] = []
            new_count = 0
            for ip_str in sorted(
                discovered_map.keys(), key=lambda x: ipaddress.ip_address(x)
            ):
                entry = discovered_map[ip_str]
                matched = ip_to_dev.get(ip_str) or (
                    mac_to_dev.get(entry["mac_address"]) if entry.get("mac_address") else None
                )
                entry["already_registered"] = matched is not None
                entry["registered_device_id"] = matched.id if matched else None
                if matched:
                    sync_discovered_metadata_to_device(db, matched, entry, overwrite=False)
                else:
                    new_count += 1
                ordered_results.append(entry)

            final_status = "stopped" if (self._stop_event and self._stop_event.is_set()) else "completed"
            log_row = db.query(DiscoveryLog).filter(DiscoveryLog.scan_id == scan_id).first()
            if log_row:
                log_row.status = final_status
                log_row.hosts_scanned = scanned_count
                log_row.hosts_discovered = len(ordered_results)
                log_row.newly_discovered_count = new_count
                log_row.results_json = ordered_results
                log_row.completed_at = datetime.now(timezone.utc)
            db.commit()

            await ws_manager.broadcast(
                "discovery_progress",
                {
                    "scan_id": scan_id,
                    "status": final_status,
                    "target_cidr": str(network),
                    "scanned": scanned_count,
                    "total": total_hosts,
                    "discovered": len(ordered_results),
                    "newly_discovered": new_count,
                },
            )
        except Exception as exc:
            logger.exception("Discovery scan %s failed: %s", scan_id, exc)
            log_row = db.query(DiscoveryLog).filter(DiscoveryLog.scan_id == scan_id).first()
            if log_row:
                log_row.status = "failed"
                log_row.error_message = str(exc)
                log_row.completed_at = datetime.now(timezone.utc)
            alert = Alert(
                device_id=None,
                alert_type="discovery_failure",
                severity="warning",
                title=f"Network discovery failed for {network}",
                description=f"Scan {scan_id} failed: {exc}",
                is_active=True,
            )
            db.add(alert)
            db.commit()
            await ws_manager.broadcast(
                "discovery_progress",
                {
                    "scan_id": scan_id,
                    "status": "failed",
                    "target_cidr": str(network),
                    "error": str(exc),
                },
            )
        finally:
            db.close()
            self._active_scan_id = None


discovery_engine = DiscoveryEngine()
