import logging
import re
from dataclasses import dataclass
from typing import Optional

from pysnmp.hlapi.v3arch.asyncio import (
    CommunityData,
    ContextData,
    ObjectIdentity,
    ObjectType,
    SnmpEngine,
    UdpTransportTarget,
    UsmUserData,
    get_cmd,
    next_cmd,
    usmAesCfb128Protocol,
    usmAesCfb256Protocol,
    usmDESPrivProtocol,
    usmHMAC192SHA256AuthProtocol,
    usmHMACMD5AuthProtocol,
    usmHMACSHAAuthProtocol,
    usmNoAuthProtocol,
    usmNoPrivProtocol,
)

logger = logging.getLogger(__name__)

AUTH_PROTOCOLS = {
    "NONE": usmNoAuthProtocol,
    "MD5": usmHMACMD5AuthProtocol,
    "SHA": usmHMACSHAAuthProtocol,
    "SHA256": usmHMAC192SHA256AuthProtocol,
}

PRIV_PROTOCOLS = {
    "NONE": usmNoPrivProtocol,
    "DES": usmDESPrivProtocol,
    "AES": usmAesCfb128Protocol,
    "AES128": usmAesCfb128Protocol,
    "AES256": usmAesCfb256Protocol,
}

# Standard MIB-II and Entity-MIB OIDs
OID_SYS_DESCR = "1.3.6.1.2.1.1.1.0"
OID_SYS_OBJECT_ID = "1.3.6.1.2.1.1.2.0"
OID_SYS_UPTIME = "1.3.6.1.2.1.1.3.0"
OID_SYS_NAME = "1.3.6.1.2.1.1.5.0"
OID_ENT_SERIAL_PREFIX = "1.3.6.1.2.1.47.1.1.1.1.11"
OID_ENT_MFG_PREFIX = "1.3.6.1.2.1.47.1.1.1.1.12"
OID_ENT_MODEL_PREFIX = "1.3.6.1.2.1.47.1.1.1.1.13"
OID_ENT_SERIAL = f"{OID_ENT_SERIAL_PREFIX}.1"
OID_ENT_MFG = f"{OID_ENT_MFG_PREFIX}.1"
OID_ENT_MODEL = f"{OID_ENT_MODEL_PREFIX}.1"

# IANA Private Enterprise Numbers (1.3.6.1.4.1.<PEN>) for verified vendor attribution
ENTERPRISE_OID_VENDORS: dict[str, str] = {
    "9": "Cisco Systems",
    "11": "Hewlett Packard Enterprise",
    "95": "Rockwell Automation",
    "248": "Hirschmann (Belden)",
    "276": "Omron Corporation",
    "311": "Microsoft",
    "368": "Axis Communications",
    "674": "Dell Inc.",
    "2011": "Huawei Technologies",
    "2636": "Juniper Networks",
    "3833": "Schneider Electric",
    "4196": "Siemens AG",
    "4329": "Siemens AG",
    "4346": "Phoenix Contact",
    "4526": "NETGEAR",
    "6574": "Synology",
    "8072": "Net-SNMP / Linux",
    "8691": "Moxa Inc.",
    "10297": "Advantech Co., Ltd.",
    "11863": "TP-Link",
    "12356": "Fortinet, Inc.",
    "14823": "Aruba Networks (HPE)",
    "14988": "MikroTik",
    "17440": "Beckhoff Automation",
    "24681": "QNAP Systems",
    "39165": "Hikvision",
    "41112": "Ubiquiti Inc.",
}

ENTERPRISE_OID_RE = re.compile(r"^1\.3\.6\.1\.4\.1\.(\d+)")


@dataclass
class SnmpV3Result:
    success: bool
    sys_descr: Optional[str] = None
    sys_name: Optional[str] = None
    uptime_seconds: Optional[int] = None
    manufacturer: Optional[str] = None
    model_number: Optional[str] = None
    serial_number: Optional[str] = None
    error: Optional[str] = None


def _clean_snmp_val(val) -> Optional[str]:
    if val is None:
        return None
    text = str(val).strip()
    lower = text.lower()
    if (
        not text
        or "no such instance" in lower
        or "no such object" in lower
        or "end of mib" in lower
    ):
        return None
    return text


def _vendor_from_object_id(sys_object_id: Optional[str]) -> Optional[str]:
    if not sys_object_id:
        return None
    match = ENTERPRISE_OID_RE.match(sys_object_id.strip())
    if not match:
        return None
    return ENTERPRISE_OID_VENDORS.get(match.group(1))


async def _find_first_entity_value(
    engine: SnmpEngine,
    auth_data,
    transport: UdpTransportTarget,
    prefix_oid: str,
    max_rows: int = 5,
) -> Optional[str]:
    """Walk up to `max_rows` under an Entity-MIB column OID when row `.1` is absent."""
    current_oid = prefix_oid
    for _ in range(max_rows):
        err_ind, err_stat, _err_idx, var_binds = await next_cmd(
            engine,
            auth_data,
            transport,
            ContextData(),
            ObjectType(ObjectIdentity(current_oid)),
        )
        if err_ind or err_stat or not var_binds:
            return None
        oid_obj, val_obj = var_binds[0]
        oid_str = str(oid_obj)
        if not oid_str.startswith(prefix_oid + "."):
            return None
        cleaned = _clean_snmp_val(val_obj)
        if cleaned:
            return cleaned
        current_oid = oid_str
    return None


async def _execute_snmp_query(
    auth_data,
    ip_address: str,
    port: int,
    timeout: float,
    label: str,
) -> SnmpV3Result:
    engine = SnmpEngine()
    try:
        transport = await UdpTransportTarget.create(
            (ip_address, port), timeout=timeout, retries=1
        )
        error_indication, error_status, error_index, var_binds = await get_cmd(
            engine,
            auth_data,
            transport,
            ContextData(),
            ObjectType(ObjectIdentity(OID_SYS_DESCR)),
            ObjectType(ObjectIdentity(OID_SYS_OBJECT_ID)),
            ObjectType(ObjectIdentity(OID_SYS_UPTIME)),
            ObjectType(ObjectIdentity(OID_SYS_NAME)),
            ObjectType(ObjectIdentity(OID_ENT_MFG)),
            ObjectType(ObjectIdentity(OID_ENT_MODEL)),
            ObjectType(ObjectIdentity(OID_ENT_SERIAL)),
        )

        if error_indication:
            return SnmpV3Result(success=False, error=str(error_indication))
        if error_status:
            return SnmpV3Result(
                success=False,
                error=f"{error_status.prettyPrint()} at index {error_index}",
            )

        values: dict[str, object] = {}
        for oid, val in var_binds:
            values[str(oid)] = val

        uptime_sec: Optional[int] = None
        raw_uptime = values.get(OID_SYS_UPTIME)
        if raw_uptime is not None:
            try:
                # TimeTicks are in hundredths of a second
                uptime_sec = int(int(raw_uptime) / 100)
            except Exception:
                uptime_sec = None

        sys_descr = _clean_snmp_val(values.get(OID_SYS_DESCR))
        sys_name = _clean_snmp_val(values.get(OID_SYS_NAME))
        sys_oid = _clean_snmp_val(values.get(OID_SYS_OBJECT_ID))
        manufacturer = _clean_snmp_val(values.get(OID_ENT_MFG))
        model_number = _clean_snmp_val(values.get(OID_ENT_MODEL))
        serial_number = _clean_snmp_val(values.get(OID_ENT_SERIAL))

        # Walk Entity-MIB columns if row `.1` was empty (common on switches/PLCs with chassis index > 1)
        if not manufacturer:
            manufacturer = await _find_first_entity_value(
                engine, auth_data, transport, OID_ENT_MFG_PREFIX
            )
        if not model_number:
            model_number = await _find_first_entity_value(
                engine, auth_data, transport, OID_ENT_MODEL_PREFIX
            )
        if not serial_number:
            serial_number = await _find_first_entity_value(
                engine, auth_data, transport, OID_ENT_SERIAL_PREFIX
            )

        if not manufacturer:
            manufacturer = _vendor_from_object_id(sys_oid)

        return SnmpV3Result(
            success=True,
            sys_descr=sys_descr,
            sys_name=sys_name,
            uptime_seconds=uptime_sec,
            manufacturer=manufacturer,
            model_number=model_number,
            serial_number=serial_number,
        )
    except Exception as exc:
        logger.debug("%s query failed for %s:%d - %s", label, ip_address, port, exc)
        return SnmpV3Result(success=False, error=f"{label} error: {exc}")
    finally:
        engine.close_dispatcher()


async def query_snmpv3(
    ip_address: str,
    port: int = 161,
    username: Optional[str] = None,
    auth_protocol: Optional[str] = "SHA",
    auth_password: Optional[str] = None,
    priv_protocol: Optional[str] = "AES",
    priv_password: Optional[str] = None,
    timeout: float = 2.0,
) -> SnmpV3Result:
    """Query standard MIB-II and Entity-MIB system details over SNMPv3 USM."""
    if not username:
        return SnmpV3Result(success=False, error="SNMPv3 username not configured.")

    auth_proto = AUTH_PROTOCOLS.get((auth_protocol or "NONE").upper(), usmNoAuthProtocol)
    priv_proto = PRIV_PROTOCOLS.get((priv_protocol or "NONE").upper(), usmNoPrivProtocol)

    if not auth_password:
        auth_proto = usmNoAuthProtocol
        priv_proto = usmNoPrivProtocol
    elif not priv_password:
        priv_proto = usmNoPrivProtocol

    user_data = UsmUserData(
        username,
        authKey=auth_password if auth_proto != usmNoAuthProtocol else None,
        privKey=priv_password if priv_proto != usmNoPrivProtocol else None,
        authProtocol=auth_proto,
        privProtocol=priv_proto,
    )
    return await _execute_snmp_query(user_data, ip_address, port, timeout, "SNMPv3")


async def query_snmp_v2c(
    ip_address: str,
    port: int = 161,
    community: str = "public",
    timeout: float = 1.5,
) -> SnmpV3Result:
    """Query MIB-II and Entity-MIB system details over read-only SNMPv2c."""
    if not community:
        return SnmpV3Result(success=False, error="SNMPv2c community string not provided.")
    return await _execute_snmp_query(
        CommunityData(community, mpModel=1), ip_address, port, timeout, "SNMPv2c"
    )
