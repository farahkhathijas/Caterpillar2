import asyncio
import ipaddress
import json
import logging
import platform
import re
import socket
import subprocess
from typing import Dict, List, Optional

logger = logging.getLogger(__name__)

ARP_LINE_RE = re.compile(
    r"(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})",
)


def _normalize_mac(raw: str) -> str:
    return raw.replace("-", ":").upper()


async def read_arp_table() -> Dict[str, str]:
    """Read the OS ARP cache (`arp -a`) and return a mapping of IP -> normalized MAC."""
    def _run() -> Dict[str, str]:
        mapping: Dict[str, str] = {}
        try:
            proc = subprocess.run(
                ["arp", "-a"],
                capture_output=True,
                text=True,
                timeout=5.0,
                check=False,
            )
            for line in (proc.stdout or "").splitlines():
                match = ARP_LINE_RE.search(line)
                if not match:
                    continue
                ip_str, mac_str = match.group(1), _normalize_mac(match.group(2))
                if mac_str in ("FF:FF:FF:FF:FF:FF", "00:00:00:00:00:00"):
                    continue
                if ip_str.startswith("224.") or ip_str.startswith("239.") or ip_str.endswith(".255"):
                    continue
                mapping[ip_str] = mac_str
        except Exception as exc:
            logger.warning("Failed to read OS ARP table: %s", exc)
        return mapping

    return await asyncio.to_thread(_run)


async def resolve_hostname(ip_address: str, timeout: float = 1.5) -> Optional[str]:
    """Attempt reverse DNS lookup for an IP address. Returns None if unavailable."""
    def _lookup() -> Optional[str]:
        try:
            host, _, _ = socket.gethostbyaddr(ip_address)
            return host.strip() if host else None
        except Exception:
            return None

    try:
        return await asyncio.wait_for(asyncio.to_thread(_lookup), timeout=timeout)
    except Exception:
        return None


async def get_local_ipv4_subnets() -> List[dict]:
    """Discover local machine IPv4 interfaces and their CIDR subnets."""
    def _run() -> List[dict]:
        results: List[dict] = []
        if platform.system().lower() == "windows":
            ps_cmd = (
                "Get-NetIPAddress -AddressFamily IPv4 | "
                "Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } | "
                "Select-Object InterfaceAlias, IPAddress, PrefixLength | ConvertTo-Json -Compress"
            )
            try:
                proc = subprocess.run(
                    ["powershell", "-NoProfile", "-Command", ps_cmd],
                    capture_output=True,
                    text=True,
                    timeout=5.0,
                    check=False,
                )
                raw = (proc.stdout or "").strip()
                if raw:
                    parsed = json.loads(raw)
                    items = parsed if isinstance(parsed, list) else [parsed]
                    for item in items:
                        ip_str = item.get("IPAddress")
                        prefix = item.get("PrefixLength")
                        alias = item.get("InterfaceAlias") or "Network"
                        if ip_str and prefix:
                            net = ipaddress.ip_network(f"{ip_str}/{prefix}", strict=False)
                            results.append(
                                {
                                    "interface": str(alias),
                                    "ip_address": str(ip_str),
                                    "cidr": str(net),
                                }
                            )
            except Exception as exc:
                logger.warning("Failed to query local Windows interfaces: %s", exc)

        if not results:
            try:
                hostname = socket.gethostname()
                local_ip = socket.gethostbyname(hostname)
                if local_ip and not local_ip.startswith("127."):
                    net = ipaddress.ip_network(f"{local_ip}/24", strict=False)
                    results.append(
                        {
                            "interface": "Primary",
                            "ip_address": local_ip,
                            "cidr": str(net),
                        }
                    )
            except Exception:
                pass
        return results

    return await asyncio.to_thread(_run)


async def query_wmi_host(ip_address: str) -> Optional[dict]:
    """
    Optional Windows WMI/CIM discovery for authorized Windows endpoints.
    Returns manufacturer, model, serial_number, hostname if accessible; otherwise None.
    """
    if platform.system().lower() != "windows":
        return None

    def _run() -> Optional[dict]:
        ps_script = (
            f"$cs = Get-CimInstance -ClassName Win32_ComputerSystem -ComputerName '{ip_address}' -ErrorAction Stop; "
            f"$bios = Get-CimInstance -ClassName Win32_BIOS -ComputerName '{ip_address}' -ErrorAction SilentlyContinue; "
            "$obj = [PSCustomObject]@{ "
            "Manufacturer = $cs.Manufacturer; "
            "Model = $cs.Model; "
            "Name = $cs.Name; "
            "SerialNumber = if ($bios) { $bios.SerialNumber } else { $null } "
            "}; "
            "$obj | ConvertTo-Json -Compress"
        )
        try:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_script],
                capture_output=True,
                text=True,
                timeout=4.0,
                check=False,
            )
            raw = (proc.stdout or "").strip()
            if proc.returncode != 0 or not raw:
                return None
            data = json.loads(raw)
            return {
                "manufacturer": (data.get("Manufacturer") or "").strip() or None,
                "model_number": (data.get("Model") or "").strip() or None,
                "hostname": (data.get("Name") or "").strip() or None,
                "serial_number": (data.get("SerialNumber") or "").strip() or None,
            }
        except Exception:
            return None

    return await asyncio.to_thread(_run)
