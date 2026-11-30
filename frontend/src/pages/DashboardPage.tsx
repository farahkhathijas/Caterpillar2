import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Plus,
  Radar,
  RefreshCw,
  Server,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useMonitoring } from '../context/MonitoringContext';
import { api } from '../services/api';
import { StatCard } from '../components/common/StatCard';
import {
  StatusBadge,
  formatTimestamp,
  formatValueOrNA,
} from '../components/common/StatusBadge';

const PIE_COLORS = {
  Online: '#22C55E',
  Offline: '#EF4444',
  Warning: '#F59E0B',
  Unknown: '#525252',
};

export const DashboardPage: React.FC = () => {
  const { dashboard, devices, monitoringRunning, toggleMonitoring, refreshAll } =
    useMonitoring();
  const [runningOnce, setRunningOnce] = useState(false);

  const stats = dashboard?.stats ?? {
    total_devices: devices.length,
    online_devices: 0,
    offline_devices: 0,
    warning_devices: 0,
    unknown_devices: devices.length,
    newly_discovered_devices: 0,
    network_availability_pct: 0,
    avg_ping_ms: null,
    last_discovery_time: null,
  };

  const pieData = [
    { name: 'Online', value: stats.online_devices },
    { name: 'Offline', value: stats.offline_devices },
    { name: 'Warning', value: stats.warning_devices },
    { name: 'Unknown', value: stats.unknown_devices },
  ].filter((d) => d.value > 0);

  const handleCheckNow = async () => {
    setRunningOnce(true);
    try {
      await api.runMonitoringOnce();
      await refreshAll();
    } finally {
      setRunningOnce(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Control Room Dashboard
          </h1>
          <p className="text-sm text-[#A3A3A3] mt-0.5">
            Real-time agentless connectivity & telemetry overview across registered industrial assets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => void handleCheckNow()}
            disabled={runningOnce}
            className="industrial-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningOnce ? 'animate-spin' : ''}`} />
            Run Ping Cycle
          </button>
          <button
            onClick={() => void toggleMonitoring()}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              monitoringRunning
                ? 'bg-[#22C55E]/15 border-[#22C55E]/40 text-[#22C55E] hover:bg-[#22C55E]/25'
                : 'bg-[#FFCC00] border-[#FFCC00] text-[#101010] hover:bg-[#E6B800]'
            }`}
          >
            {monitoringRunning ? 'Pause Monitoring' : 'Start Monitoring'}
          </button>
          <Link
            to="/add-device"
            className="industrial-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add Device
          </Link>
        </div>
      </div>

      {/* 6 KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard
          title="Registered Devices"
          value={stats.total_devices}
          subtitle="Total monitored inventory"
          icon={Server}
          accent="yellow"
        />
        <StatCard
          title="Online Devices"
          value={stats.online_devices}
          subtitle="ICMP echo responding"
          icon={CheckCircle2}
          accent="green"
        />
        <StatCard
          title="Offline Devices"
          value={stats.offline_devices}
          subtitle="Confirmed unreachable"
          icon={WifiOff}
          accent="red"
        />
        <StatCard
          title="Newly Discovered"
          value={stats.newly_discovered_devices}
          subtitle="Unregistered hosts"
          icon={Radar}
          accent="yellow"
        />
        <StatCard
          title="With Warnings"
          value={stats.warning_devices}
          subtitle="High latency / SNMP issue"
          icon={AlertTriangle}
          accent="amber"
        />
        <StatCard
          title="Availability"
          value={`${stats.network_availability_pct}%`}
          subtitle={
            stats.avg_ping_ms !== null ? `Avg ${stats.avg_ping_ms} ms` : 'No ping samples yet'
          }
          icon={Activity}
          accent={stats.network_availability_pct >= 90 ? 'green' : 'amber'}
        />
      </div>

      {/* Middle Row: Status Overview + Network Health Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Device Status Overview */}
        <div className="industrial-card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Device Status Overview
            </h2>
            <span className="text-xs text-[#A3A3A3]">{stats.total_devices} Total</span>
          </div>
          {pieData.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
              <Cpu className="w-10 h-10 text-[#404040] mb-2" />
              <p className="text-sm text-[#A3A3A3]">No devices registered yet.</p>
              <Link to="/discovery" className="mt-2 text-xs text-[#FFCC00] hover:underline">
                Run Network Discovery
              </Link>
            </div>
          ) : (
            <div className="flex-1 flex flex-col sm:flex-row lg:flex-col items-center gap-4">
              <div className="w-full h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {pieData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={PIE_COLORS[entry.name as keyof typeof PIE_COLORS]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#171717',
                        border: '1px solid #333',
                        borderRadius: '8px',
                        color: '#fff',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="w-full grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: 'Online', count: stats.online_devices, color: '#22C55E' },
                  { label: 'Offline', count: stats.offline_devices, color: '#EF4444' },
                  { label: 'Warning', count: stats.warning_devices, color: '#F59E0B' },
                  { label: 'Unknown', count: stats.unknown_devices, color: '#737373' },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#181818] border border-[#2A2A2A]"
                  >
                    <span className="flex items-center gap-2 text-[#A3A3A3]">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.label}
                    </span>
                    <span className="font-bold text-white tabular-nums">{item.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Network Health & Trends */}
        <div className="industrial-card p-5 lg:col-span-2 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
                Network Health & Latency Trend
              </h2>
              <p className="text-xs text-[#A3A3A3] mt-0.5">
                Last discovery:{' '}
                <span className="text-white">
                  {formatTimestamp(stats.last_discovery_time)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div className="px-3 py-1.5 rounded-lg bg-[#181818] border border-[#2A2A2A]">
                <span className="text-[#A3A3A3]">Avg Ping: </span>
                <span className="font-bold text-[#FFCC00]">
                  {stats.avg_ping_ms !== null ? `${stats.avg_ping_ms} ms` : 'Not Available'}
                </span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-[#181818] border border-[#2A2A2A]">
                <span className="text-[#A3A3A3]">Availability: </span>
                <span className="font-bold text-[#22C55E]">
                  {stats.network_availability_pct}%
                </span>
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-[220px]">
            {!dashboard?.trends || dashboard.trends.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A3A3A3]">
                Connectivity trends will appear once ICMP monitoring samples are recorded.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dashboard.trends}>
                  <defs>
                    <linearGradient id="catYellowGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#FFCC00" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#FFCC00" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                  <XAxis dataKey="time" stroke="#737373" fontSize={11} />
                  <YAxis stroke="#737373" fontSize={11} unit=" ms" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#171717',
                      border: '1px solid #333',
                      borderRadius: '8px',
                      color: '#fff',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="avg_latency_ms"
                    name="Avg Latency (ms)"
                    stroke="#FFCC00"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#catYellowGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Recent Device Activity & Recent Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="industrial-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Recent Device Activity
            </h2>
            <Link to="/history" className="text-xs text-[#FFCC00] hover:underline">
              Full History
            </Link>
          </div>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {!dashboard?.recent_activity || dashboard.recent_activity.length === 0 ? (
              <p className="text-xs text-[#A3A3A3] py-6 text-center">
                No device activity recorded yet.
              </p>
            ) : (
              dashboard.recent_activity.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#181818] border border-[#2A2A2A]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/devices/${item.device_id}`}
                        className="text-sm font-medium text-white hover:text-[#FFCC00] truncate"
                      >
                        {item.device_name}
                      </Link>
                      <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-[#292929] text-[#A3A3A3]">
                        {item.event_type.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-[#A3A3A3] mt-0.5 truncate">
                      {item.details || 'Status updated'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {item.new_status && <StatusBadge status={item.new_status} />}
                    <p className="text-[11px] text-[#737373] mt-1">
                      {new Date(item.recorded_at).toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="industrial-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Recent Alerts
            </h2>
            <Link to="/alerts" className="text-xs text-[#FFCC00] hover:underline">
              Manage Alerts
            </Link>
          </div>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {!dashboard?.recent_alerts || dashboard.recent_alerts.length === 0 ? (
              <p className="text-xs text-[#A3A3A3] py-6 text-center">
                No system or connectivity alerts triggered.
              </p>
            ) : (
              dashboard.recent_alerts.slice(0, 8).map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[#181818] border border-[#2A2A2A]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                          alert.severity === 'critical'
                            ? 'bg-[#EF4444]/20 text-[#EF4444]'
                            : alert.severity === 'warning'
                            ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                            : 'bg-[#22C55E]/20 text-[#22C55E]'
                        }`}
                      >
                        {alert.severity}
                      </span>
                      <span className="text-sm font-medium text-white truncate">
                        {alert.title}
                      </span>
                    </div>
                    <p className="text-xs text-[#A3A3A3] mt-1 line-clamp-1">
                      {alert.description}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#737373] shrink-0">
                    {new Date(alert.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Device Inventory Preview Table */}
      <div className="industrial-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2E2E2E] flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
            Device Inventory Preview
          </h2>
          <Link to="/inventory" className="text-xs font-semibold text-[#FFCC00] hover:underline">
            View Full Inventory ({devices.length})
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#181818] text-[#A3A3A3] uppercase tracking-wider border-b border-[#2E2E2E]">
              <tr>
                <th className="px-4 py-3">Device Name</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">MAC Address</th>
                <th className="px-4 py-3">Manufacturer</th>
                <th className="px-4 py-3">Model</th>
                <th className="px-4 py-3">Ping</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Seen</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A2A2A]">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#A3A3A3]">
                    No registered devices. Add a device manually or run Network Discovery.
                  </td>
                </tr>
              ) : (
                devices.slice(0, 8).map((dev) => (
                  <tr key={dev.id} className="hover:bg-[#262626] transition-colors">
                    <td className="px-4 py-3 font-medium text-white">
                      <Link
                        to={`/devices/${dev.id}`}
                        className="hover:text-[#FFCC00] transition-colors"
                      >
                        {dev.device_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">{dev.device_type}</td>
                    <td className="px-4 py-3 font-mono text-white">{dev.ip_address}</td>
                    <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                      {formatValueOrNA(dev.mac_address)}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">
                      {formatValueOrNA(dev.manufacturer)}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">
                      {formatValueOrNA(dev.model_number)}
                    </td>
                    <td className="px-4 py-3 font-mono text-white">
                      {dev.status_record?.response_time_ms != null
                        ? `${dev.status_record.response_time_ms} ms`
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={dev.status_record?.status} />
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">
                      {formatTimestamp(dev.status_record?.last_seen)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/devices/${dev.id}`}
                        className="text-[#FFCC00] hover:underline font-medium"
                      >
                        Details
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
