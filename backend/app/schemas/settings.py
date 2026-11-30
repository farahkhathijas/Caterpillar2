from typing import List
from pydantic import BaseModel, Field


class SystemSettingsOut(BaseModel):
    monitoring_interval_seconds: int
    ping_timeout_seconds: float
    warning_latency_ms: float
    authorized_subnets: List[str]
    enable_wmi_discovery: bool
    monitoring_running: bool
    require_auth: bool
    database_dialect: str


class SystemSettingsUpdate(BaseModel):
    monitoring_interval_seconds: int = Field(ge=2, le=300)
    ping_timeout_seconds: float = Field(ge=0.5, le=10.0)
    warning_latency_ms: float = Field(ge=10.0, le=5000.0)
    authorized_subnets: List[str]
    enable_wmi_discovery: bool = False
