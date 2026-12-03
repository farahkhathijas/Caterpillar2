import asyncio
import ipaddress
import json
import logging
import platform
import re
import socket
import ssl
import struct
import subprocess
import xml.etree.ElementTree as ET
from typing import Dict, List, Optional
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

ARP_LINE_RE = re.compile(
    r"(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})",
)
HTML_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
GENERIC_TITLES = {
    "",
    "index",
    "home",
    "login",
    "sign in",
    "welcome",
    "error",
    "404 not found",
    "403 forbidden",
    "401 unauthorized",
    "502 bad gateway",
    "document",
    "untitled",
}
GENERIC_TLS_VALUES = {
    "localhost",
    "127.0.0.1",
    "default",
    "example.com",
    "self-signed",
    "localdomain",
}


def _normalize_mac(raw: str) -> str:
    return raw.replace("-", ":").upper()


def _clean_text(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    cleaned = " ".join(str(value).split()).strip()
    if not cleaned or cleaned.lower() in ("to be filled by o.e.m.", "default string", "none", "n/a"):
        return None
    return cleaned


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


def _build_dns_ptr_packet(ip_address: str, qid: int = 0) -> bytes:
    reversed_ip = ".".join(reversed(ip_address.split("."))) + ".in-addr.arpa"
    header = struct.pack("!HHHHHH", qid, 0x0000, 1, 0, 0, 0)
    qname = b"".join(bytes([len(p)]) + p.encode("ascii") for p in reversed_ip.split(".")) + b"\x00"
    return header + qname + struct.pack("!HH", 12, 1)


def _parse_dns_name(buf: bytes, offset: int) -> tuple[Optional[str], int]:
    labels: List[str] = []
    visited: set[int] = set()
    cur = offset
    jumped = False
    end_offset = offset

    while cur < len(buf):
        if cur in visited:
            return None, len(buf)
        visited.add(cur)
        length = buf[cur]
        if length == 0:
            if not jumped:
                end_offset = cur + 1
            break
        if (length & 0xC0) == 0xC0:
            if cur + 1 >= len(buf):
                return None, len(buf)
            ptr = ((length & 0x3F) << 8) | buf[cur + 1]
            if not jumped:
                end_offset = cur + 2
            cur = ptr
            jumped = True
            continue
        cur += 1
        if cur + length > len(buf):
            return None, len(buf)
        labels.append(buf[cur : cur + length].decode("utf-8", errors="ignore"))
        cur += length
        if not jumped:
            end_offset = cur

    name = ".".join(lbl for lbl in labels if lbl).rstrip(".")
    return (name or None), end_offset


def _parse_dns_ptr_response(buf: bytes) -> Optional[str]:
    if len(buf) < 12:
        return None
    _qid, flags, qdcount, ancount, _nscount, _arcount = struct.unpack("!HHHHHH", buf[:12])
    if (flags & 0x8000) == 0 or ancount == 0:
        return None
    offset = 12
    for _ in range(qdcount):
        _, offset = _parse_dns_name(buf, offset)
        offset += 4
        if offset > len(buf):
            return None
    for _ in range(ancount):
        _, offset = _parse_dns_name(buf, offset)
        if offset + 10 > len(buf):
            return None
        rtype, _rclass, _ttl, rdlength = struct.unpack("!HHIH", buf[offset : offset + 10])
        offset += 10
        if offset + rdlength > len(buf):
            return None
        if rtype == 12:  # PTR
            target_name, _ = _parse_dns_name(buf, offset)
            if target_name:
                return target_name
        offset += rdlength
    return None


def _query_udp_dns_ptr(ip_address: str, port: int, timeout: float = 0.8) -> Optional[str]:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(timeout)
    try:
        sock.sendto(_build_dns_ptr_packet(ip_address, qid=0x1234 if port == 5355 else 0x0000), (ip_address, port))
        data, _ = sock.recvfrom(2048)
        name = _parse_dns_ptr_response(data)
        return _clean_text(name)
    except Exception:
        return None
    finally:
        sock.close()


def _query_netbios_name(ip_address: str, timeout: float = 0.8) -> Optional[str]:
    """Send a UDP/137 NetBIOS NBSTAT query and extract the primary workstation/server name."""
    nbstat_packet = (
        b"\x82\x28\x00\x00\x00\x01\x00\x00\x00\x00\x00\x00"
        b"\x20CKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\x00"
        b"\x00\x21\x00\x01"
    )
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(timeout)
    try:
        sock.sendto(nbstat_packet, (ip_address, 137))
        data, _ = sock.recvfrom(2048)
        if len(data) < 57:
            return None
        # Header (12) + encoded query (34) + type/class/ttl/rdlen (10) = 56 bytes, then NUM_NAMES
        num_names = data[56]
        offset = 57
        candidates: List[tuple[int, str]] = []
        for _ in range(num_names):
            if offset + 18 > len(data):
                break
            raw_name = data[offset : offset + 15].decode("ascii", errors="ignore").strip()
            suffix = data[offset + 15]
            flags = struct.unpack("!H", data[offset + 16 : offset + 18])[0]
            offset += 18
            is_group = bool(flags & 0x8000)
            if not is_group and raw_name and not raw_name.startswith(("IS~", "__MSBROWSE__")):
                if suffix in (0x00, 0x20):
                    candidates.append((0 if suffix == 0x00 else 1, raw_name))
        if not candidates:
            return None
        candidates.sort(key=lambda item: item[0])
        return _clean_text(candidates[0][1])
    except Exception:
        return None
    finally:
        sock.close()


def _reverse_dns_lookup(ip_address: str) -> Optional[str]:
    try:
        host, _, _ = socket.gethostbyaddr(ip_address)
        cleaned = _clean_text(host)
        if cleaned and cleaned != ip_address:
            return cleaned
        return None
    except Exception:
        return None


async def resolve_host_identity(ip_address: str, timeout: float = 1.5) -> dict:
    """Resolve hostname using Reverse DNS, mDNS (5353), LLMNR (5355), and NetBIOS (137)."""
    async def _safe(fn, *args) -> Optional[str]:
        try:
            return await asyncio.wait_for(asyncio.to_thread(fn, *args), timeout=timeout)
        except Exception:
            return None

    rdns_name, mdns_name, llmnr_name, nb_name = await asyncio.gather(
        _safe(_reverse_dns_lookup, ip_address),
        _safe(_query_udp_dns_ptr, ip_address, 5353, min(0.9, timeout)),
        _safe(_query_udp_dns_ptr, ip_address, 5355, min(0.9, timeout)),
        _safe(_query_netbios_name, ip_address, min(0.9, timeout)),
    )

    methods: List[str] = []
    if rdns_name:
        methods.append("DNS")
    if mdns_name:
        methods.append("mDNS")
    if llmnr_name:
        methods.append("LLMNR")
    if nb_name:
        methods.append("NetBIOS")

    # Prefer human-readable DNS/mDNS/LLMNR/NetBIOS hostname
    primary = rdns_name or llmnr_name or nb_name or mdns_name
    aliases = [n for n in (rdns_name, mdns_name, llmnr_name, nb_name) if n and n != primary]
    return {
        "hostname": primary,
        "aliases": aliases,
        "methods": methods,
    }


async def resolve_hostname(ip_address: str, timeout: float = 1.5) -> Optional[str]:
    """Attempt multi-protocol hostname resolution (rDNS, mDNS, LLMNR, NetBIOS)."""
    info = await resolve_host_identity(ip_address, timeout=timeout)
    return info["hostname"]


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


_CACHED_BIOS_SERIAL: Optional[str] = None
_BIOS_SERIAL_CHECKED: bool = False
IPV4_IN_TEXT_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")


def _read_windows_bios_serial() -> Optional[str]:
    global _CACHED_BIOS_SERIAL, _BIOS_SERIAL_CHECKED
    if _BIOS_SERIAL_CHECKED:
        return _CACHED_BIOS_SERIAL
    _BIOS_SERIAL_CHECKED = True
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_BIOS).SerialNumber"],
            capture_output=True,
            text=True,
            timeout=3.0,
            check=False,
        )
        if proc.returncode == 0:
            _CACHED_BIOS_SERIAL = _clean_text(proc.stdout)
    except Exception:
        _CACHED_BIOS_SERIAL = None
    return _CACHED_BIOS_SERIAL


def _read_windows_registry_hardware() -> dict:
    import winreg

    info = {"manufacturer": None, "model_number": None, "os_descr": None}
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\BIOS") as k:
            for reg_key, out_key in (
                ("SystemManufacturer", "manufacturer"),
                ("SystemProductName", "model_number"),
            ):
                try:
                    info[out_key] = _clean_text(winreg.QueryValueEx(k, reg_key)[0])
                except FileNotFoundError:
                    pass
    except Exception:
        pass

    try:
        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion"
        ) as k:
            def _reg(name: str) -> Optional[str]:
                try:
                    return _clean_text(str(winreg.QueryValueEx(k, name)[0]))
                except FileNotFoundError:
                    return None

            prod = _reg("ProductName")
            disp = _reg("DisplayVersion")
            build = _reg("CurrentBuildNumber")
            if prod and build and build.isdigit() and int(build) >= 22000:
                prod = prod.replace("Windows 10", "Windows 11")
            parts = [p for p in (prod, disp, f"Build {build}" if build else None) if p]
            if parts:
                info["os_descr"] = " | ".join(parts)
    except Exception:
        pass
    return info


async def get_local_host_context() -> dict:
    """
    Collect local machine IP->MAC mappings, hardware metadata (manufacturer, model, serial),
    default gateways, and DNS server IPs so local host & gateway roles are accurately identified.
    """
    def _run_windows() -> dict:
        ctx = {"local_ips": {}, "gateways": set(), "dns_servers": set()}
        try:
            hw = _read_windows_registry_hardware()
            serial = _read_windows_bios_serial()
            dns_host = _clean_text(socket.gethostname())
            comp_name = _clean_text(__import__("os").environ.get("COMPUTERNAME"))

            proc = subprocess.run(
                ["ipconfig", "/all"],
                capture_output=True,
                text=True,
                timeout=3.0,
                check=False,
            )
            current_adapter: Optional[str] = None
            current_desc: Optional[str] = None
            current_mac: Optional[str] = None
            current_ips: List[str] = []
            active_list_field: Optional[str] = None

            def _flush_adapter() -> None:
                if not current_adapter or not current_ips:
                    return
                sys_descr = " | ".join(p for p in (hw.get("os_descr"), current_desc) if p) or None
                for ip_str in current_ips:
                    if ip_str.startswith("127.") or ip_str.startswith("169.254."):
                        continue
                    ctx["local_ips"][ip_str] = {
                        "mac_address": current_mac,
                        "interface": current_adapter,
                        "interface_description": current_desc,
                        "hostname": dns_host or comp_name,
                        "computer_name": comp_name,
                        "manufacturer": hw.get("manufacturer"),
                        "model_number": hw.get("model_number"),
                        "serial_number": serial,
                        "sys_descr": sys_descr,
                    }

            for raw_line in (proc.stdout or "").splitlines():
                if not raw_line.strip():
                    continue
                if not raw_line.startswith(" ") and raw_line.rstrip().endswith(":"):
                    _flush_adapter()
                    current_adapter = raw_line.rstrip()[:-1].strip()
                    current_desc = None
                    current_mac = None
                    current_ips = []
                    active_list_field = None
                    continue

                if ":" in raw_line and "." in raw_line.split(":", 1)[0]:
                    key_part, val_part = raw_line.split(":", 1)
                    key_clean = key_part.replace(".", "").strip().lower()
                    val_clean = val_part.strip()
                    active_list_field = None

                    if key_clean == "description":
                        current_desc = _clean_text(val_clean)
                    elif key_clean == "physical address":
                        mac_norm = _normalize_mac(val_clean) if val_clean else None
                        if mac_norm and len(mac_norm) == 17 and mac_norm not in ("00:00:00:00:00:00", "FF:FF:FF:FF:FF:FF"):
                            current_mac = mac_norm
                    elif key_clean == "ipv4 address":
                        m = IPV4_IN_TEXT_RE.search(val_clean)
                        if m:
                            current_ips.append(m.group(1))
                    elif key_clean == "default gateway":
                        active_list_field = "gateway"
                        for m in IPV4_IN_TEXT_RE.findall(val_clean):
                            if m != "0.0.0.0":
                                ctx["gateways"].add(m)
                    elif key_clean == "dns servers":
                        active_list_field = "dns"
                        for m in IPV4_IN_TEXT_RE.findall(val_clean):
                            if not m.startswith("127."):
                                ctx["dns_servers"].add(m)
                elif active_list_field:
                    for m in IPV4_IN_TEXT_RE.findall(raw_line):
                        if active_list_field == "gateway" and m != "0.0.0.0":
                            ctx["gateways"].add(m)
                        elif active_list_field == "dns" and not m.startswith("127."):
                            ctx["dns_servers"].add(m)

            _flush_adapter()
        except Exception as exc:
            logger.warning("Failed to query local host context: %s", exc)
        return ctx

    if platform.system().lower() == "windows":
        return await asyncio.to_thread(_run_windows)

    return {"local_ips": {}, "gateways": set(), "dns_servers": set()}


def _ssdp_msearch(timeout: float = 1.6) -> List[tuple[str, str]]:
    """Send SSDP M-SEARCH and return list of (source_ip, location_url)."""
    msg = (
        "M-SEARCH * HTTP/1.1\r\n"
        "HOST: 239.255.255.250:1900\r\n"
        'MAN: "ssdp:discover"\r\n'
        "MX: 1\r\n"
        "ST: ssdp:all\r\n\r\n"
    ).encode("ascii")
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.settimeout(0.4)
    found: List[tuple[str, str]] = []
    seen_locations: set[str] = set()
    try:
        sock.sendto(msg, ("239.255.255.250", 1900))
        import time

        end_at = time.monotonic() + timeout
        while time.monotonic() < end_at:
            try:
                data, addr = sock.recvfrom(4096)
            except socket.timeout:
                continue
            text = data.decode("utf-8", errors="ignore")
            loc = None
            for line in text.splitlines():
                if line.lower().startswith("location:"):
                    loc = line.split(":", 1)[1].strip()
                    break
            if loc and loc not in seen_locations:
                seen_locations.add(loc)
                found.append((addr[0], loc))
    except Exception:
        pass
    finally:
        sock.close()
    return found


def _parse_upnp_xml(xml_text: str) -> dict:
    info: dict = {}
    try:
        root = ET.fromstring(xml_text)
    except Exception:
        return info

    def _find_first(tag_name: str) -> Optional[str]:
        for elem in root.iter():
            local = elem.tag.split("}", 1)[-1]
            if local == tag_name and elem.text:
                cleaned = _clean_text(elem.text)
                if cleaned:
                    return cleaned
        return None

    info["manufacturer"] = _find_first("manufacturer")
    model_name = _find_first("modelName")
    model_num = _find_first("modelNumber")
    if model_name and model_num and model_num.lower() not in model_name.lower():
        info["model_number"] = f"{model_name} ({model_num})"
    else:
        info["model_number"] = model_name or model_num
    info["serial_number"] = _find_first("serialNumber")
    info["friendly_name"] = _find_first("friendlyName")
    info["device_type"] = _find_first("deviceType")
    return info


async def discover_ssdp_hosts(network: ipaddress.IPv4Network, timeout: float = 1.6) -> Dict[str, dict]:
    """Discover UPnP/SSDP device hardware metadata strictly for hosts within target network."""
    responses = await asyncio.to_thread(_ssdp_msearch, timeout)
    if not responses:
        return {}

    results: Dict[str, dict] = {}
    async with httpx.AsyncClient(timeout=1.5, verify=False, follow_redirects=False) as client:
        for src_ip, location in responses:
            try:
                parsed = urlparse(location)
                if parsed.scheme not in ("http", "https") or not parsed.hostname:
                    continue
                target_ip = ipaddress.ip_address(parsed.hostname)
                if target_ip not in network:
                    continue
                ip_str = str(target_ip)
                if ip_str in results:
                    continue
                resp = await client.get(location)
                if resp.status_code == 200 and len(resp.content) <= 131072:
                    parsed_info = _parse_upnp_xml(resp.text)
                    if any(parsed_info.values()):
                        results[ip_str] = parsed_info
            except Exception:
                continue
    return results


def _probe_tls_cert_sync(ip_address: str, port: int = 443, timeout: float = 0.7) -> Optional[dict]:
    from cryptography import x509
    from cryptography.x509.oid import NameOID

    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    try:
        with socket.create_connection((ip_address, port), timeout=timeout) as raw_sock:
            with ctx.wrap_socket(raw_sock, server_hostname=ip_address) as tls_sock:
                der_bytes = tls_sock.getpeercert(binary_form=True)
                if not der_bytes:
                    return None
                cert = x509.load_der_x509_certificate(der_bytes)
                orgs = cert.subject.get_attributes_for_oid(NameOID.ORGANIZATION_NAME)
                cns = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
                org = _clean_text(orgs[0].value if orgs else None)
                cn = _clean_text(cns[0].value if cns else None)
                if org and org.lower() in GENERIC_TLS_VALUES:
                    org = None
                if cn and (cn.lower() in GENERIC_TLS_VALUES or cn == ip_address or "*" in cn):
                    cn = None
                if org or cn:
                    return {"organization": org, "common_name": cn}
    except Exception:
        return None
    return None


async def probe_http_tls_metadata(ip_address: str, timeout: float = 0.7) -> Optional[dict]:
    """
    Lightweight non-intrusive metadata probe on standard web management ports (80/443/8080)
    for hosts already discovered on the authorized subnet.
    """
    tls_info = await asyncio.to_thread(_probe_tls_cert_sync, ip_address, 443, timeout)
    http_server = None
    http_title = None

    async with httpx.AsyncClient(timeout=timeout, verify=False, follow_redirects=False) as client:
        for scheme, port in (("http", 80), ("https", 443), ("http", 8080)):
            try:
                url = f"{scheme}://{ip_address}:{port}/"
                resp = await client.get(url)
                srv = _clean_text(resp.headers.get("Server"))
                if srv:
                    http_server = srv
                content_type = (resp.headers.get("content-type") or "").lower()
                if "html" in content_type and resp.text:
                    match = HTML_TITLE_RE.search(resp.text[:16384])
                    if match:
                        cand = _clean_text(match.group(1))
                        if cand and cand.lower() not in GENERIC_TITLES:
                            http_title = cand[:120]
                if http_server or http_title:
                    break
            except Exception:
                continue

    if not any((tls_info, http_server, http_title)):
        return None

    parts: List[str] = []
    if http_title:
        parts.append(http_title)
    if http_server:
        parts.append(f"HTTP: {http_server}")
    if tls_info and tls_info.get("common_name"):
        parts.append(f"TLS CN: {tls_info['common_name']}")

    return {
        "manufacturer": tls_info.get("organization") if tls_info else None,
        "hostname": (
            tls_info.get("common_name")
            if tls_info and tls_info.get("common_name") and "." in str(tls_info.get("common_name"))
            else None
        ),
        "sys_descr": " | ".join(parts) if parts else None,
    }


async def query_wmi_host(ip_address: str, local_ips: Optional[set[str]] = None) -> Optional[dict]:
    """
    Optional Windows WMI/CIM discovery for authorized Windows endpoints.
    Uses direct local CIM when targeting a local IP; otherwise tries WSMan then DCOM.
    Returns manufacturer, model_number, hostname, serial_number, mac_address, sys_descr if accessible.
    """
    if platform.system().lower() != "windows":
        return None
    try:
        validated_ip = str(ipaddress.ip_address(ip_address))
    except ValueError:
        return None

    is_local = local_ips is not None and validated_ip in local_ips

    def _run() -> Optional[dict]:
        if is_local:
            session_block = "$sess = $null;"
            target_arg = ""
        else:
            session_block = (
                f"$sess = New-CimSession -ComputerName '{validated_ip}' -OperationTimeoutSec 3 -ErrorAction SilentlyContinue; "
                "if (-not $sess) { "
                "  $opt = New-CimSessionOption -Protocol Dcom; "
                f"  $sess = New-CimSession -ComputerName '{validated_ip}' -SessionOption $opt -OperationTimeoutSec 3 -ErrorAction Stop "
                "}; "
            )
            target_arg = "-CimSession $sess "

        ps_script = (
            f"{session_block}"
            f"$cs = Get-CimInstance -ClassName Win32_ComputerSystem {target_arg}-ErrorAction Stop; "
            f"$bios = Get-CimInstance -ClassName Win32_BIOS {target_arg}-ErrorAction SilentlyContinue; "
            f"$os = Get-CimInstance -ClassName Win32_OperatingSystem {target_arg}-ErrorAction SilentlyContinue; "
            f"$nic = Get-CimInstance -ClassName Win32_NetworkAdapterConfiguration {target_arg}-Filter 'IPEnabled=True' -ErrorAction SilentlyContinue | Select-Object -First 1; "
            "$obj = [PSCustomObject]@{ "
            "Manufacturer = $cs.Manufacturer; "
            "Model = $cs.Model; "
            "Name = if ($cs.DNSHostName) { $cs.DNSHostName } else { $cs.Name }; "
            "SerialNumber = if ($bios) { $bios.SerialNumber } else { $null }; "
            "OsCaption = if ($os) { $os.Caption } else { $null }; "
            "OsVersion = if ($os) { $os.Version } else { $null }; "
            "MacAddress = if ($nic) { $nic.MACAddress } else { $null } "
            "}; "
            "if ($sess) { Remove-CimSession $sess -ErrorAction SilentlyContinue }; "
            "$obj | ConvertTo-Json -Compress"
        )
        try:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_script],
                capture_output=True,
                text=True,
                timeout=6.0,
                check=False,
            )
            raw = (proc.stdout or "").strip()
            if proc.returncode != 0 or not raw:
                return None
            data = json.loads(raw)
            os_parts = [p for p in (_clean_text(data.get("OsCaption")), _clean_text(data.get("OsVersion"))) if p]
            mac_raw = _clean_text(data.get("MacAddress"))
            return {
                "manufacturer": _clean_text(data.get("Manufacturer")),
                "model_number": _clean_text(data.get("Model")),
                "hostname": _clean_text(data.get("Name")),
                "serial_number": _clean_text(data.get("SerialNumber")),
                "mac_address": _normalize_mac(mac_raw) if mac_raw else None,
                "sys_descr": " | ".join(os_parts) if os_parts else None,
            }
        except Exception:
            return None

    return await asyncio.to_thread(_run)
