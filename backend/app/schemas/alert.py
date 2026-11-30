from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class AlertOut(BaseModel):
    id: int
    device_id: Optional[int] = None
    device_name: Optional[str] = None
    ip_address: Optional[str] = None
    alert_type: str
    severity: str
    title: str
    description: str
    is_active: bool
    acknowledged: bool
    acknowledged_by: Optional[str] = None
    acknowledged_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class AlertSummaryOut(BaseModel):
    total_active: int
    critical_active: int
    warning_active: int
    unacknowledged_count: int
