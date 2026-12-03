import ipaddress
import re
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field, field_validator

MAC_REGEX = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^[0-9A-Fa-f]{12}$")


def normalize_mac(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if not MAC_REGEX.match(cleaned):
        raise ValueError("Invalid MAC address format. Expected AA:BB:CC:DD:EE:FF.")
    hex_only = re.sub(r"[^0-9A-Fa-f]", "", cleaned).upper()
    return ":".join(hex_only[i : i + 2] for i in range(0, 12, 2))


def clean_optional_str(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped or stripped.lower() == "not available":
        return None
    return stripped


class DeviceBase(BaseModel):
    device_name: str = Field(..., min_length=1, max_length=120)
    device_type: str = Field(..., min_length=1, max_length=80)
    asset_id: Optional[str] = Field(default=None, max_length=80)
    manufacturer: Optional[str] = Field(default=None, max_length=120)
    model_number: Optional[str] = Field(default=None, max_length=120)
    serial_number: Optional[str] = Field(default=None, max_length=120)
    ip_address: str = Field(..., min_length=1, max_length=45)
    mac_address: Optional[str] = Field(default=None, max_length=17)
    hostname: Optional[str] = Field(default=None, max_length=255)
    location: Optional[str] = Field(default=None, max_length=150)
    department: Optional[str] = Field(default=None, max_length=120)
    description: Optional[str] = Field(default=None, max_length=2000)
    monitoring_enabled: bool = True
    discovery_source: str = Field(default="manual", max_length=40)

    # SNMPv3 settings (write-only passphrases; never returned in responses)
    snmp_enabled: bool = False
    snmp_port: int = Field(default=161, ge=1, le=65535)
    snmp_username: Optional[str] = Field(default=None, max_length=100)
    snmp_auth_protocol: Optional[str] = Field(default="SHA", max_length=20)
    snmp_priv_protocol: Optional[str] = Field(default="AES", max_length=20)

    @field_validator("device_name", "device_type")
    @classmethod
    def validate_required_text(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ValueError("Field cannot be empty.")
        return stripped

    @field_validator("ip_address")
    @classmethod
    def validate_ip(cls, v: str) -> str:
        stripped = v.strip()
        try:
            addr = ipaddress.ip_address(stripped)
            return str(addr)
        except ValueError as exc:
            raise ValueError(f"Invalid IP address: {stripped}") from exc

    @field_validator("mac_address")
    @classmethod
    def validate_mac(cls, v: Optional[str]) -> Optional[str]:
        return normalize_mac(v)

    @field_validator(
        "asset_id",
        "manufacturer",
        "model_number",
        "serial_number",
        "hostname",
        "location",
        "department",
        "description",
        "snmp_username",
    )
    @classmethod
    def sanitize_optional(cls, v: Optional[str]) -> Optional[str]:
        return clean_optional_str(v)


class DeviceCreate(DeviceBase):
    snmp_auth_password: Optional[str] = Field(default=None, max_length=128)
    snmp_priv_password: Optional[str] = Field(default=None, max_length=128)
    sys_descr: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("sys_descr")
    @classmethod
    def sanitize_sys_descr(cls, v: Optional[str]) -> Optional[str]:
        return clean_optional_str(v)


class DeviceUpdate(BaseModel):
    device_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    device_type: Optional[str] = Field(default=None, min_length=1, max_length=80)
    asset_id: Optional[str] = Field(default=None, max_length=80)
    manufacturer: Optional[str] = Field(default=None, max_length=120)
    model_number: Optional[str] = Field(default=None, max_length=120)
    serial_number: Optional[str] = Field(default=None, max_length=120)
    ip_address: Optional[str] = Field(default=None, min_length=1, max_length=45)
    mac_address: Optional[str] = Field(default=None, max_length=17)
    hostname: Optional[str] = Field(default=None, max_length=255)
    location: Optional[str] = Field(default=None, max_length=150)
    department: Optional[str] = Field(default=None, max_length=120)
    description: Optional[str] = Field(default=None, max_length=2000)
    monitoring_enabled: Optional[bool] = None
    snmp_enabled: Optional[bool] = None
    snmp_port: Optional[int] = Field(default=None, ge=1, le=65535)
    snmp_username: Optional[str] = Field(default=None, max_length=100)
    snmp_auth_protocol: Optional[str] = Field(default=None, max_length=20)
    snmp_auth_password: Optional[str] = Field(default=None, max_length=128)
    snmp_priv_protocol: Optional[str] = Field(default=None, max_length=20)
    snmp_priv_password: Optional[str] = Field(default=None, max_length=128)

    @field_validator("ip_address")
    @classmethod
    def validate_ip(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        stripped = v.strip()
        try:
            return str(ipaddress.ip_address(stripped))
        except ValueError as exc:
            raise ValueError(f"Invalid IP address: {stripped}") from exc

    @field_validator("mac_address")
    @classmethod
    def validate_mac(cls, v: Optional[str]) -> Optional[str]:
        return normalize_mac(v)

    @field_validator(
        "asset_id",
        "manufacturer",
        "model_number",
        "serial_number",
        "hostname",
        "location",
        "department",
        "description",
        "snmp_username",
    )
    @classmethod
    def sanitize_optional(cls, v: Optional[str]) -> Optional[str]:
        return clean_optional_str(v)


class DeviceStatusOut(BaseModel):
    status: str = "unknown"
    response_time_ms: Optional[float] = None
    packet_loss_pct: Optional[float] = None
    uptime_seconds: Optional[int] = None
    sys_descr: Optional[str] = None
    sys_name: Optional[str] = None
    monitoring_error: Optional[str] = None
    snmp_error: Optional[str] = None
    consecutive_failures: int = 0
    last_seen: Optional[datetime] = None
    last_checked: Optional[datetime] = None
    last_status_change: Optional[datetime] = None

    model_config = {"from_attributes": True}


class DeviceOut(BaseModel):
    id: int
    device_name: str
    device_type: str
    asset_id: Optional[str] = None
    manufacturer: Optional[str] = None
    model_number: Optional[str] = None
    serial_number: Optional[str] = None
    ip_address: str
    mac_address: Optional[str] = None
    hostname: Optional[str] = None
    location: Optional[str] = None
    department: Optional[str] = None
    description: Optional[str] = None
    monitoring_enabled: bool
    discovery_source: str
    snmp_enabled: bool
    snmp_port: int
    snmp_username: Optional[str] = None
    snmp_auth_protocol: Optional[str] = None
    snmp_priv_protocol: Optional[str] = None
    has_snmp_credentials: bool = False
    last_discovery_time: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    status_record: Optional[DeviceStatusOut] = None

    model_config = {"from_attributes": True}


class DeviceHistoryOut(BaseModel):
    id: int
    device_id: int
    device_name: Optional[str] = None
    ip_address: Optional[str] = None
    event_type: str
    previous_status: Optional[str] = None
    new_status: Optional[str] = None
    response_time_ms: Optional[float] = None
    details: Optional[str] = None
    recorded_at: datetime

    model_config = {"from_attributes": True}
