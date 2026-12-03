"""IEEE MAC OUI vendor lookup table for industrial, networking, and compute hardware."""
import gzip
import json
from functools import lru_cache
from pathlib import Path
from typing import Optional

_IEEE_DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "ieee_oui.json.gz"

# Verified IEEE OUI prefixes (24-bit uppercase colon-separated).
# Checked first as curated industrial-friendly names; falls back to full IEEE MA-L/MA-M/MA-S table.
# Returns None when unknown so the application never fabricates vendor names.
OUI_VENDORS: dict[str, str] = {
    # Industrial Automation & Controls
    "00:0E:8C": "Siemens AG",
    "00:1B:1B": "Siemens AG",
    "00:1C:06": "Siemens Numerical Control",
    "28:63:36": "Siemens AG",
    "AC:64:17": "Siemens AG",
    "00:00:BC": "Rockwell Automation (Allen-Bradley)",
    "00:0E:7F": "Hewlett Packard Enterprise",
    "00:1D:9C": "Rockwell Automation",
    "5C:88:16": "Rockwell Automation",
    "E4:90:69": "Rockwell Automation",
    "00:80:F4": "Schneider Electric (Telemecanique)",
    "00:00:54": "Schneider Electric (Modicon)",
    "00:12:4D": "Schneider Electric",
    "00:90:E8": "Moxa Inc.",
    "00:1E:9A": "Phoenix Contact",
    "00:A0:45": "Phoenix Contact",
    "00:01:05": "Beckhoff Automation",
    "00:00:0A": "Omron Corporation",
    "00:0E:C6": "ASIX Electronics",
    "00:1F:F8": "ABB Automation",
    "00:24:9B": "Action Star Enterprise",
    "00:0C:6E": "ASUSTek Computer",
    "00:E0:4C": "Realtek Semiconductor",
    "00:0E:CF": "Profibus / Industrial Fieldbus",
    "00:02:A2": "HMS Industrial Networks",
    "00:30:11": "HMS Industrial Networks",
    "00:80:63": "Hirschmann (Belden)",
    "00:D0:26": "Hirschmann Automation",
    "00:0B:AB": "Advantech Co., Ltd.",
    "00:D0:C9": "Advantech Co., Ltd.",
    "74:FE:48": "Advantech Co., Ltd.",
    "00:03:91": "FANUC Corporation",
    "00:0E:8E": "SparkLAN Communications",
    "00:14:22": "Dell Inc.",
    "D4:BE:D9": "Dell Inc.",
    "F8:BC:12": "Dell Inc.",
    "00:1A:A0": "Dell Inc.",
    "B8:27:EB": "Raspberry Pi Foundation",
    "DC:A6:32": "Raspberry Pi Trading",
    "E4:5F:01": "Raspberry Pi Trading",
    "2C:CF:67": "Raspberry Pi Trading",
    "D8:3A:DD": "Raspberry Pi Trading",
    # Networking & Infrastructure
    "00:00:0C": "Cisco Systems",
    "00:1B:D5": "Cisco Systems",
    "00:26:CB": "Cisco Systems",
    "F4:CF:E2": "Cisco Systems",
    "00:05:85": "Juniper Networks",
    "00:09:0F": "Fortinet, Inc.",
    "90:6C:AC": "Fortinet, Inc.",
    "00:15:6D": "Ubiquiti Inc.",
    "24:5A:4C": "Ubiquiti Inc.",
    "74:83:C2": "Ubiquiti Inc.",
    "F0:9F:C2": "Ubiquiti Inc.",
    "FC:EC:DA": "Ubiquiti Inc.",
    "50:C7:BF": "TP-Link Technologies",
    "B0:BE:76": "TP-Link Corporation",
    "C0:06:C3": "TP-Link Corporation",
    "E8:48:B8": "TP-Link Corporation",
    "20:E5:2A": "NETGEAR",
    "A4:2B:8C": "NETGEAR",
    "C4:04:15": "NETGEAR",
    "00:14:6C": "NETGEAR",
    "00:0C:29": "VMware, Inc.",
    "00:50:56": "VMware, Inc.",
    "08:00:27": "Oracle VirtualBox",
    "00:15:5D": "Microsoft Hyper-V",
    # Compute & Endpoints
    "00:1B:21": "Intel Corporate",
    "3C:FD:FE": "Intel Corporate",
    "48:21:0B": "Intel Corporate",
    "A4:4C:C8": "Intel Corporate",
    "00:1E:C9": "Dell Inc.",
    "00:21:5A": "Hewlett Packard",
    "3C:D9:2B": "Hewlett Packard",
    "00:17:A4": "Hewlett Packard",
    "00:1F:29": "Hewlett Packard",
    "00:1C:B3": "Apple, Inc.",
    "3C:15:C2": "Apple, Inc.",
    "F0:18:98": "Apple, Inc.",
    "28:CF:E9": "Apple, Inc.",
    "AC:DE:48": "Private / Locally Administered",
    "00:1A:11": "Google, Inc.",
    "00:17:88": "Philips Lighting (Signify)",
    "00:24:E8": "Dell Inc.",
    "00:25:90": "Super Micro Computer",
    "0C:C4:7A": "Super Micro Computer",
    "00:13:72": "Dell Inc.",
    "00:23:24": "G-PRO / Industrial PC",
    "00:07:32": "AAEON Technology",
    "00:0D:B9": "PC Engines",
    "00:30:A7": "Schweitzer Engineering Laboratories (SEL)",
    "00:90:C2": "JK microsystems",
    "00:11:22": "Cimsys / Industrial",
    "00:0E:C4": "Iskraemeco",
    "00:04:A3": "Microchip Technology",
    "D8:80:39": "Microchip Technology",
    "24:0A:C4": "Espressif Systems",
    "30:AE:A4": "Espressif Systems",
    "A4:CF:12": "Espressif Systems",
    "EC:FA:BC": "Espressif Systems",
    "00:04:20": "Slim Devices",
    "00:18:0A": "Cisco Meraki",
    "E0:55:3D": "Cisco Meraki",
    "00:0B:82": "Grandstream Networks",
    "00:04:F2": "Polycom",
    "00:40:8C": "Axis Communications",
    "AC:CC:8E": "Axis Communications",
    "B8:A4:4F": "Axis Communications",
    "00:0F:7C": "ACTi Corporation",
    "C0:56:E3": "Hikvision",
    "44:19:B6": "Hangzhou Hikvision",
}


@lru_cache(maxsize=1)
def _load_ieee_oui_tables() -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    """Load offline IEEE MA-L (/24), MA-M (/28), and MA-S (/36) lookup tables."""
    if not _IEEE_DATA_PATH.exists():
        return {}, {}, {}
    try:
        with gzip.open(_IEEE_DATA_PATH, "rt", encoding="utf-8") as fh:
            data = json.load(fh)
        return (
            data.get("24", {}),
            data.get("28", {}),
            data.get("36", {}),
        )
    except Exception:
        return {}, {}, {}


def _extract_mac_hex(mac_address: Optional[str]) -> str:
    if not mac_address:
        return ""
    return "".join(ch for ch in mac_address.strip().upper() if ch in "0123456789ABCDEF")


def is_locally_administered_mac(mac_address: Optional[str]) -> bool:
    """Return True if the MAC address has the IEEE Locally Administered (LAA / randomized) bit set."""
    hex_str = _extract_mac_hex(mac_address)
    if len(hex_str) < 2:
        return False
    first_octet = int(hex_str[:2], 16)
    return bool(first_octet & 0x02) and not bool(first_octet & 0x01)


def lookup_mac_vendor(mac_address: Optional[str]) -> Optional[str]:
    """Resolve IEEE OUI manufacturer from a normalized MAC address. Returns None if unknown."""
    hex_str = _extract_mac_hex(mac_address)
    if len(hex_str) < 6:
        return None

    prefix24 = f"{hex_str[0:2]}:{hex_str[2:4]}:{hex_str[4:6]}"
    if prefix24 in OUI_VENDORS:
        return OUI_VENDORS[prefix24]

    oui24, oui28, oui36 = _load_ieee_oui_tables()
    if len(hex_str) >= 9 and hex_str[:9] in oui36:
        return oui36[hex_str[:9]]
    if len(hex_str) >= 7 and hex_str[:7] in oui28:
        return oui28[hex_str[:7]]
    return oui24.get(hex_str[:6])
