import { getAuthToken, getBackendBaseUrl } from '../config/apiConfig';
import type {
  AlertItem,
  DashboardSummary,
  Device,
  DeviceCreatePayload,
  DeviceHistoryItem,
  DiscoveredHost,
  DiscoveryLog,
  LocalSubnet,
  PingCycleSummary,
  SystemSettings,
  UserProfile,
} from '../types';

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const base = getBackendBaseUrl();
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (typeof body.detail === 'string') {
        detail = body.detail;
      } else if (Array.isArray(body.detail) && body.detail[0]?.msg) {
        detail = body.detail.map((d: { msg: string }) => d.msg).join('; ');
      }
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(res.status, detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () =>
    request<{
      status: string;
      app: string;
      database_dialect: string;
      monitoring_running: boolean;
    }>('/api/health'),

  getMe: () =>
    request<{ authenticated: boolean; require_auth: boolean; user: UserProfile }>(
      '/api/auth/me'
    ),

  login: (username: string, password: string) =>
    request<{ access_token: string; token_type: string; user: UserProfile }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      }
    ),

  getDashboard: () => request<DashboardSummary>('/api/monitoring/dashboard'),

  listDevices: (params?: { search?: string; status?: string; device_type?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status) qs.set('status', params.status);
    if (params?.device_type) qs.set('device_type', params.device_type);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<Device[]>(`/api/devices${suffix}`);
  },

  getDevice: (id: number) => request<Device>(`/api/devices/${id}`),

  registerDevice: (payload: DeviceCreatePayload) =>
    request<Device>('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDevice: (id: number, payload: Partial<DeviceCreatePayload>) =>
    request<Device>(`/api/devices/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteDevice: (id: number) =>
    request<{ deleted: boolean; device_id: number }>(`/api/devices/${id}`, {
      method: 'DELETE',
    }),

  pingDeviceNow: (id: number) =>
    request<{
      device_id: number;
      reachable: boolean;
      response_time_ms: number | null;
      error_message: string | null;
    }>(`/api/devices/${id}/ping`, { method: 'POST' }),

  pollDeviceSnmp: (id: number) =>
    request<{
      success: boolean;
      sys_descr: string | null;
      sys_name: string | null;
      uptime_seconds: number | null;
      manufacturer: string | null;
      model_number: string | null;
      serial_number: string | null;
      error: string | null;
    }>(`/api/devices/${id}/snmp`, { method: 'POST' }),

  discoverDeviceMetadata: (id: number) =>
    request<{
      device: Device;
      updated_fields: string[];
      discovered: DiscoveredHost;
    }>(`/api/devices/${id}/discover`, { method: 'POST' }),

  getDeviceHistory: (id: number, limit = 100) =>
    request<DeviceHistoryItem[]>(`/api/devices/${id}/history?limit=${limit}`),

  getMonitoringHistory: (params?: {
    device_id?: number;
    event_type?: string;
    start_date?: string;
    end_date?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.device_id) qs.set('device_id', String(params.device_id));
    if (params?.event_type) qs.set('event_type', params.event_type);
    if (params?.start_date) qs.set('start_date', params.start_date);
    if (params?.end_date) qs.set('end_date', params.end_date);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<DeviceHistoryItem[]>(`/api/monitoring/history${suffix}`);
  },

  startMonitoring: () =>
    request<{ running: boolean }>('/api/monitoring/start', { method: 'POST' }),

  stopMonitoring: () =>
    request<{ running: boolean }>('/api/monitoring/stop', { method: 'POST' }),

  runMonitoringOnce: () =>
    request<PingCycleSummary>('/api/monitoring/run-once', { method: 'POST' }),

  registerDiscoveredHosts: (payload?: { scan_id?: string; ip_addresses?: string[] }) =>
    request<{
      registered_count: number;
      skipped_count: number;
      devices: Device[];
      cycle_summary: PingCycleSummary | null;
    }>('/api/discovery/register-hosts', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  getLocalSubnets: () => request<LocalSubnet[]>('/api/discovery/local-subnets'),

  startDiscovery: (payload: {
    cidr: string;
    authorized_confirmed: boolean;
    use_arp: boolean;
    use_icmp: boolean;
    use_snmp: boolean;
    use_wmi: boolean;
    use_ssdp?: boolean;
    use_http_probe?: boolean;
    snmp_port?: number;
    snmp_username?: string;
    snmp_community?: string;
    snmp_auth_protocol?: string;
    snmp_auth_password?: string;
    snmp_priv_protocol?: string;
    snmp_priv_password?: string;
  }) =>
    request<DiscoveryLog>('/api/discovery/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  stopDiscovery: () =>
    request<{ stopped: boolean; scan_id?: string }>('/api/discovery/stop', {
      method: 'POST',
    }),

  getDiscoveryResults: (scanId?: string) =>
    request<DiscoveryLog | null>(
      scanId ? `/api/discovery/results?scan_id=${encodeURIComponent(scanId)}` : '/api/discovery/results'
    ),

  getDiscoveryLogs: () => request<DiscoveryLog[]>('/api/discovery/logs'),

  listAlerts: (params?: { severity?: string; active_only?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.severity) qs.set('severity', params.severity);
    if (params?.active_only) qs.set('active_only', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AlertItem[]>(`/api/alerts${suffix}`);
  },

  acknowledgeAlert: (id: number) =>
    request<AlertItem>(`/api/alerts/${id}/acknowledge`, { method: 'POST' }),

  acknowledgeAllAlerts: () =>
    request<{ acknowledged_count: number }>('/api/alerts/acknowledge-all', {
      method: 'POST',
    }),

  getSettings: () => request<SystemSettings>('/api/settings'),

  updateSettings: (payload: {
    monitoring_interval_seconds: number;
    ping_timeout_seconds: number;
    warning_latency_ms: number;
    authorized_subnets: string[];
    enable_wmi_discovery: boolean;
  }) =>
    request<SystemSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
