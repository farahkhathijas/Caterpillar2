from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field


class DiscoveryStartRequest(BaseModel):
    cidr: str = Field(..., min_length=3, max_length=64)
    authorized_confirmed: bool = Field(
        default=False,
        description="Operator must confirm this subnet is explicitly authorized for scanning.",
    )
    use_arp: bool = True
    use_icmp: bool = True
    use_snmp: bool = False
    use_wmi: bool = False
    use_ssdp: bool = True
    use_http_probe: bool = True
    snmp_port: int = Field(default=161, ge=1, le=65535)
    snmp_username: Optional[str] = Field(default=None, max_length=100)
    snmp_community: Optional[str] = Field(default=None, max_length=100)
    snmp_auth_protocol: Optional[str] = Field(default="SHA", max_length=20)
    snmp_auth_password: Optional[str] = Field(default=None, max_length=128)
    snmp_priv_protocol: Optional[str] = Field(default="AES", max_length=20)
    snmp_priv_password: Optional[str] = Field(default=None, max_length=128)


class DiscoveredHostOut(BaseModel):
    ip_address: str
    mac_address: Optional[str] = None
    mac_type: Optional[str] = None
    hostname: Optional[str] = None
    manufacturer: Optional[str] = None
    model_number: Optional[str] = None
    serial_number: Optional[str] = None
    sys_descr: Optional[str] = None
    network_role: Optional[str] = None
    uptime_seconds: Optional[int] = None
    response_time_ms: Optional[float] = None
    discovery_methods: List[str] = []
    snmp_status: Optional[str] = None
    wmi_status: Optional[str] = None
    already_registered: bool = False
    registered_device_id: Optional[int] = None
    discovered_at: datetime


class DiscoveryLogOut(BaseModel):
    id: int
    scan_id: str
    target_cidr: str
    methods_used: str
    status: str
    hosts_scanned: int
    hosts_discovered: int
    newly_discovered_count: int
    results_json: Optional[List[DiscoveredHostOut]] = None
    error_message: Optional[str] = None
    initiated_by: Optional[str] = None
    started_at: datetime
    completed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class LocalSubnetOut(BaseModel):
    interface: str
    ip_address: str
    cidr: str
    authorized: bool


class RegisterDiscoveredRequest(BaseModel):
    scan_id: Optional[str] = None
    ip_addresses: Optional[List[str]] = None
