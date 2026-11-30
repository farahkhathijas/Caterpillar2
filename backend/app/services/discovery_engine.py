import asyncio
import ipaddress
import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
import app.db.session as db_session_module
from app.db.models import Alert, Device, DiscoveryLog, SystemSetting
from app.schemas.discovery import DiscoveryStartRequest
from app.services.arp_wmi_service import query_wmi_host, read_arp_table, resolve_hostname
from app.services.oui_lookup import lookup_mac_vendor
from app.services.ping_service import ping_host
from app.services.snmp_service import query_snmpv3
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
        if req.use_snmp:
            methods.append("SNMPv3")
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
            self._run_scan(scan_id, network, req, methods)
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
        methods: List[str],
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
                            discovered_map[ip_str] = {
                                "ip_address": ip_str,
                                "mac_address": None,
                                "hostname": None,
                                "manufacturer": None,
                                "model_number": None,
                                "serial_number": None,
                                "sys_descr": None,
                                "uptime_seconds": None,
                                "response_time_ms": res.response_time_ms,
                                "discovery_methods": ["ICMP"],
                                "snmp_status": None,
                                "discovered_at": datetime.now(timezone.utc).isoformat(),
                            }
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
                        discovered_map[ip_str] = {
                            "ip_address": ip_str,
                            "mac_address": mac,
                            "hostname": None,
                            "manufacturer": None,
                            "model_number": None,
                            "serial_number": None,
                            "sys_descr": None,
                            "uptime_seconds": None,
                            "response_time_ms": None,
                            "discovery_methods": ["ARP"],
                            "snmp_status": None,
                            "discovered_at": datetime.now(timezone.utc).isoformat(),
                        }
                    else:
                        discovered_map[ip_str]["mac_address"] = mac
                        if "ARP" not in discovered_map[ip_str]["discovery_methods"]:
                            discovered_map[ip_str]["discovery_methods"].append("ARP")

            # Step 3: Enrich discovered hosts with OUI manufacturer, DNS hostname, optional SNMPv3, optional WMI
            async def _enrich_host(host_entry: dict) -> None:
                if self._stop_event and self._stop_event.is_set():
                    return
                ip_str = host_entry["ip_address"]
                mac = host_entry.get("mac_address")
                if mac:
                    host_entry["manufacturer"] = lookup_mac_vendor(mac)

                hostname = await resolve_hostname(ip_str)
                if hostname:
                    host_entry["hostname"] = hostname

                if req.use_snmp and req.snmp_username:
                    snmp_res = await query_snmpv3(
                        ip_str,
                        port=req.snmp_port,
                        username=req.snmp_username,
                        auth_protocol=req.snmp_auth_protocol,
                        auth_password=req.snmp_auth_password,
                        priv_protocol=req.snmp_priv_protocol,
                        priv_password=req.snmp_priv_password,
                        timeout=1.5,
                    )
                    if snmp_res.success:
                        host_entry["discovery_methods"].append("SNMPv3")
                        host_entry["snmp_status"] = "ok"
                        host_entry["sys_descr"] = snmp_res.sys_descr
                        host_entry["uptime_seconds"] = snmp_res.uptime_seconds
                        if snmp_res.sys_name and not host_entry["hostname"]:
                            host_entry["hostname"] = snmp_res.sys_name
                        if snmp_res.manufacturer:
                            host_entry["manufacturer"] = snmp_res.manufacturer
                        if snmp_res.model_number:
                            host_entry["model_number"] = snmp_res.model_number
                        if snmp_res.serial_number:
                            host_entry["serial_number"] = snmp_res.serial_number
                    else:
                        host_entry["snmp_status"] = snmp_res.error

                if req.use_wmi and is_wmi_enabled(db):
                    wmi_info = await query_wmi_host(ip_str)
                    if wmi_info:
                        host_entry["discovery_methods"].append("WMI")
                        if wmi_info.get("manufacturer") and not host_entry["manufacturer"]:
                            host_entry["manufacturer"] = wmi_info["manufacturer"]
                        if wmi_info.get("model_number") and not host_entry["model_number"]:
                            host_entry["model_number"] = wmi_info["model_number"]
                        if wmi_info.get("serial_number") and not host_entry["serial_number"]:
                            host_entry["serial_number"] = wmi_info["serial_number"]
                        if wmi_info.get("hostname") and not host_entry["hostname"]:
                            host_entry["hostname"] = wmi_info["hostname"]

            if not stopped and discovered_map:
                await asyncio.gather(*[_enrich_host(entry) for entry in discovered_map.values()])

            # Step 4: Match against existing registered devices to avoid duplicates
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
                    matched.last_discovery_time = datetime.now(timezone.utc)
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
