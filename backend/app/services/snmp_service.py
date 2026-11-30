import logging
from dataclasses import dataclass
from typing import Optional

from pysnmp.hlapi.v3arch.asyncio import (
    ContextData,
    ObjectIdentity,
    ObjectType,
    SnmpEngine,
    UdpTransportTarget,
    UsmUserData,
    get_cmd,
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
OID_SYS_UPTIME = "1.3.6.1.2.1.1.3.0"
OID_SYS_NAME = "1.3.6.1.2.1.1.5.0"
OID_ENT_MODEL = "1.3.6.1.2.1.47.1.1.1.1.13.1"
OID_ENT_SERIAL = "1.3.6.1.2.1.47.1.1.1.1.11.1"
OID_ENT_MFG = "1.3.6.1.2.1.47.1.1.1.1.12.1"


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
    if not text or "no such instance" in lower or "no such object" in lower:
        return None
    return text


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

    engine = SnmpEngine()
    try:
        user_data = UsmUserData(
            username,
            authKey=auth_password if auth_proto != usmNoAuthProtocol else None,
            privKey=priv_password if priv_proto != usmNoPrivProtocol else None,
            authProtocol=auth_proto,
            privProtocol=priv_proto,
        )
        transport = await UdpTransportTarget.create(
            (ip_address, port), timeout=timeout, retries=1
        )
        error_indication, error_status, error_index, var_binds = await get_cmd(
            engine,
            user_data,
            transport,
            ContextData(),
            ObjectType(ObjectIdentity(OID_SYS_DESCR)),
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

        return SnmpV3Result(
            success=True,
            sys_descr=_clean_snmp_val(values.get(OID_SYS_DESCR)),
            sys_name=_clean_snmp_val(values.get(OID_SYS_NAME)),
            uptime_seconds=uptime_sec,
            manufacturer=_clean_snmp_val(values.get(OID_ENT_MFG)),
            model_number=_clean_snmp_val(values.get(OID_ENT_MODEL)),
            serial_number=_clean_snmp_val(values.get(OID_ENT_SERIAL)),
        )
    except Exception as exc:
        logger.debug("SNMPv3 query failed for %s:%d - %s", ip_address, port, exc)
        return SnmpV3Result(success=False, error=f"SNMPv3 error: {exc}")
    finally:
        engine.close_dispatcher()
