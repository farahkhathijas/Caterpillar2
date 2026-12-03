export type DeviceStatusType = 'online' | 'offline' | 'warning' | 'unknown';

export interface DeviceStatus {
  status: DeviceStatusType;
  response_time_ms: number | null;
  packet_loss_pct: number | null;
  uptime_seconds: number | null;
  sys_descr: string | null;
  sys_name: string | null;
  monitoring_error: string | null;
  snmp_error: string | null;
  consecutive_failures: number;
  last_seen: string | null;
  last_checked: string | null;
  last_status_change: string | null;
}

export interface Device {
  id: number;
  device_name: string;
  device_type: string;
  asset_id: string | null;
  manufacturer: string | null;
  model_number: string | null;
  serial_number: string | null;
  ip_address: string;
  mac_address: string | null;
  hostname: string | null;
  location: string | null;
  department: string | null;
  description: string | null;
  monitoring_enabled: boolean;
  discovery_source: string;
  snmp_enabled: boolean;
  snmp_port: number;
  snmp_username: string | null;
  snmp_auth_protocol: string | null;
  snmp_priv_protocol: string | null;
  has_snmp_credentials: boolean;
  last_discovery_time: string | null;
  created_at: string;
  updated_at: string;
  status_record: DeviceStatus | null;
}

export interface DeviceCreatePayload {
  device_name: string;
  device_type: string;
  asset_id?: string | null;
  manufacturer?: string | null;
  model_number?: string | null;
  serial_number?: string | null;
  ip_address: string;
  mac_address?: string | null;
  hostname?: string | null;
  location?: string | null;
  department?: string | null;
  description?: string | null;
  sys_descr?: string | null;
  monitoring_enabled: boolean;
  discovery_source?: string;
  snmp_enabled: boolean;
  snmp_port?: number;
  snmp_username?: string | null;
  snmp_auth_protocol?: string | null;
  snmp_auth_password?: string | null;
  snmp_priv_protocol?: string | null;
  snmp_priv_password?: string | null;
}

export interface DeviceHistoryItem {
  id: number;
  device_id: number;
  device_name: string | null;
  ip_address: string | null;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  response_time_ms: number | null;
  details: string | null;
  recorded_at: string;
}

export interface AlertItem {
  id: number;
  device_id: number | null;
  device_name: string | null;
  ip_address: string | null;
  alert_type: string;
  severity: 'critical' | 'warning' | 'info' | string;
  title: string;
  description: string;
  is_active: boolean;
  acknowledged: boolean;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface DiscoveredHost {
  ip_address: string;
  mac_address: string | null;
  mac_type?: 'ieee' | 'randomized' | 'unknown' | string | null;
  hostname: string | null;
  manufacturer: string | null;
  model_number: string | null;
  serial_number: string | null;
  sys_descr: string | null;
  network_role?: string | null;
  uptime_seconds: number | null;
  response_time_ms: number | null;
  discovery_methods: string[];
  snmp_status: string | null;
  wmi_status?: string | null;
  already_registered: boolean;
  registered_device_id: number | null;
  discovered_at: string;
}

export interface DiscoveryLog {
  id: number;
  scan_id: string;
  target_cidr: string;
  methods_used: string;
  status: string;
  hosts_scanned: number;
  hosts_discovered: number;
  newly_discovered_count: number;
  results_json: DiscoveredHost[] | null;
  error_message: string | null;
  initiated_by: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface LocalSubnet {
  interface: string;
  ip_address: string;
  cidr: string;
  authorized: boolean;
}

export interface DashboardSummary {
  stats: {
    total_devices: number;
    online_devices: number;
    offline_devices: number;
    warning_devices: number;
    unknown_devices: number;
    newly_discovered_devices: number;
    network_availability_pct: number;
    avg_ping_ms: number | null;
    last_discovery_time: string | null;
  };
  monitoring: {
    running: boolean;
    last_cycle_at: string | null;
  };
  trends: Array<{
    time: string;
    recorded_at?: string;
    online: number;
    offline: number;
    avg_latency_ms: number;
  }>;
  recent_activity: Array<{
    id: number;
    device_id: number;
    device_name: string;
    ip_address: string | null;
    event_type: string;
    previous_status: string | null;
    new_status: string | null;
    response_time_ms: number | null;
    details: string | null;
    recorded_at: string;
  }>;
  recent_alerts: AlertItem[];
  server_time: string;
}

export interface PingCycleSummary {
  completed: boolean;
  interval_seconds: number;
  checked_devices: number;
  online_devices: number;
  offline_devices: number;
  warning_devices: number;
  unknown_devices: number;
  avg_ping_ms: number | null;
  last_cycle_at: string | null;
}

export interface SystemSettings {
  monitoring_interval_seconds: number;
  ping_timeout_seconds: number;
  warning_latency_ms: number;
  authorized_subnets: string[];
  enable_wmi_discovery: boolean;
  monitoring_running: boolean;
  require_auth: boolean;
  database_dialect: string;
}

export interface UserProfile {
  id: number;
  username: string;
  full_name: string;
  email?: string | null;
  role: string;
  is_active: boolean;
}
