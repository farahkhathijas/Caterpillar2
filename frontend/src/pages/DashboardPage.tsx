import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Plus,
  PlusCircle,
  Radar,
  Radio,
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
import type { DiscoveryLog } from '../types';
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
  const { dashboard, devices, monitoringRunning, lastCycleAt, toggleMonitoring, refreshAll } =
    useMonitoring();
  const [runningOnce, setRunningOnce] = useState(false);
  const [registeringBulk, setRegisteringBulk] = useState(false);
  const [registeringIp, setRegisteringIp] = useState<string | null>(null);
  const [pingingId, setPingingId] = useState<number | null>(null);
  const [latestScan, setLatestScan] = useState<DiscoveryLog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .getDiscoveryResults()
      .then((res) => {
        if (active) setLatestScan(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [devices.length, dashboard?.stats.last_discovery_time]);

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

  const trendData = useMemo(
    () =>
      (dashboard?.trends || []).map((t) => ({
        ...t,
        localTime: t.recorded_at ? new Date(t.recorded_at).toLocaleTimeString() : t.time,
      })),
    [dashboard?.trends]
  );

  const unregisteredHosts = useMemo(
    () => (latestScan?.results_json || []).filter((h) => !h.already_registered),
    [latestScan]
  );

  const handleCheckNow = async () => {
    setRunningOnce(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const summary = await api.runMonitoringOnce();
      await refreshAll();
      if (summary.checked_devices === 0) {
        setNotice(
          'Ping cycle ran, but 0 monitoring-enabled devices are registered yet. Register discovered hosts below or add a device to monitor.'
        );
      } else {
        const avgText =
          summary.avg_ping_ms !== null ? ` • Avg ${summary.avg_ping_ms} ms` : '';
        setNotice(
          `Ping cycle completed (${summary.checked_devices} device${
            summary.checked_devices === 1 ? '' : 's'
          }): ${summary.online_devices} online, ${summary.warning_devices} warning, ${summary.offline_devices} offline${avgText}.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to run ping cycle.');
    } finally {
      setRunningOnce(false);
    }
  };

  const handleToggleMonitoring = async () => {
    setErrorMsg(null);
    try {
      await toggleMonitoring();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle monitoring engine.');
    }
  };

  const handleRegisterDiscovered = async (ips?: string[]) => {
    if (!latestScan) return;
    setErrorMsg(null);
    setNotice(null);
    if (ips && ips.length === 1) {
      setRegisteringIp(ips[0]);
    } else {
      setRegisteringBulk(true);
    }
    try {
      const res = await api.registerDiscoveredHosts({
        scan_id: latestScan.scan_id,
        ip_addresses: ips,
      });
      const updatedScan = await api.getDiscoveryResults(latestScan.scan_id);
      setLatestScan(updatedScan);
      await refreshAll();
      if (res.registered_count > 0) {
        const summary = res.cycle_summary;
        const statusMsg = summary
          ? ` Initial ping cycle: ${summary.online_devices} online, ${summary.warning_devices} warning, ${summary.offline_devices} offline.`
          : '';
        setNotice(
          `Registered ${res.registered_count} discovered host${
            res.registered_count === 1 ? '' : 's'
          } into live monitoring.${statusMsg}`
        );
      } else {
        setNotice('All selected hosts are already registered in inventory.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register discovered hosts.');
    } finally {
      setRegisteringBulk(false);
      setRegisteringIp(null);
    }
  };

  const handlePingSingle = async (id: number) => {
    setPingingId(id);
    setErrorMsg(null);
    try {
      const res = await api.pingDeviceNow(id);
      await refreshAll();
      setNotice(
        res.reachable
          ? `Ping reply received: ${res.response_time_ms} ms.`
          : `Ping failed: ${res.error_message || 'Host unreachable'}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ping request failed.');
    } finally {
      setPingingId(null);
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
            Real-time agentless connectivity & telemetry overview across registered industrial assets.{' '}
            <span className="text-xs font-mono text-[#737373]">
              Last cycle: {formatTimestamp(lastCycleAt)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => void handleCheckNow()}
            disabled={runningOnce}
            className="industrial-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningOnce ? 'animate-spin' : ''}`} />
            {runningOnce ? 'Pinging...' : 'Run Ping Cycle'}
          </button>
          <button
            onClick={() => void handleToggleMonitoring()}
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

      {notice && (
        <div className="p-3 rounded-lg bg-[#FFCC00]/10 border border-[#FFCC00]/30 text-xs text-[#FDE68A] flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="text-[#FFCC00] hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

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

      {/* Discovered Hosts Pending Registration (surfaces scan details directly on Dashboard) */}
      {unregisteredHosts.length > 0 && (
        <div className="industrial-card overflow-hidden border-[#FFCC00]/30">
          <div className="px-5 py-4 border-b border-[#2E2E2E] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
                <Radar className="w-4 h-4 text-[#FFCC00]" />
                Discovered Network Hosts Ready for Monitoring ({unregisteredHosts.length})
              </h2>
              <p className="text-xs text-[#A3A3A3] mt-0.5">
                From latest scan ({latestScan?.target_cidr}). Register hosts to start live ICMP monitoring and trend tracking.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/discovery"
                className="industrial-btn-secondary px-3 py-1.5 text-xs"
              >
                Open Discovery
              </Link>
              <button
                onClick={() => void handleRegisterDiscovered()}
                disabled={registeringBulk}
                className="industrial-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                {registeringBulk
                  ? 'Registering...'
                  : `Register & Monitor All (${unregisteredHosts.length})`}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#181818] text-[#A3A3A3] uppercase tracking-wider border-b border-[#2E2E2E]">
                <tr>
                  <th className="px-4 py-2.5">IP & Role</th>
                  <th className="px-4 py-2.5">Hostname</th>
                  <th className="px-4 py-2.5">MAC Address</th>
                  <th className="px-4 py-2.5">Manufacturer</th>
                  <th className="px-4 py-2.5">Model & Serial</th>
                  <th className="px-4 py-2.5">Ping</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A2A2A]">
                {unregisteredHosts.map((host) => (
                  <tr key={host.ip_address} className="hover:bg-[#262626]">
                    <td className="px-4 py-2.5 font-mono text-white">
                      <div>{host.ip_address}</div>
                      {host.network_role && (
                        <span className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-[#FFCC00]/15 text-[10px] font-sans text-[#FFCC00]">
                          {host.network_role}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-white">
                      {formatValueOrNA(host.hostname)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#A3A3A3]">
                      <div>{formatValueOrNA(host.mac_address)}</div>
                      {host.mac_type === 'randomized' && (
                        <div className="text-[10px] font-sans text-[#F59E0B]">
                          Randomized MAC
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[#D4D4D4]">
                      {formatValueOrNA(host.manufacturer)}
                    </td>
                    <td className="px-4 py-2.5 text-[#D4D4D4]">
                      <div>{formatValueOrNA(host.model_number)}</div>
                      {host.serial_number && (
                        <div className="text-[10px] font-mono text-[#A3A3A3]">
                          S/N: {host.serial_number}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-white">
                      {host.response_time_ms != null ? `${host.response_time_ms} ms` : 'Not Available'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => void handleRegisterDiscovered([host.ip_address])}
                        disabled={registeringIp === host.ip_address || registeringBulk}
                        className="industrial-btn-secondary px-2.5 py-1 text-xs inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <PlusCircle className="w-3 h-3 text-[#FFCC00]" />
                        {registeringIp === host.ip_address ? 'Adding...' : 'Register'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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

          <div className="w-full h-64">
            {trendData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A3A3A3]">
                Connectivity trends will appear once ICMP monitoring samples are recorded.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData}>
                  <defs>
                    <linearGradient id="catYellowGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#FFCC00" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#FFCC00" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2A2A2A" />
                  <XAxis dataKey="localTime" stroke="#737373" fontSize={11} />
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
                <th className="px-4 py-3">IP & Hostname</th>
                <th className="px-4 py-3">MAC Address</th>
                <th className="px-4 py-3">Manufacturer</th>
                <th className="px-4 py-3">Model & Serial</th>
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
                    No registered devices yet. Register discovered hosts above or{' '}
                    <Link to="/add-device" className="text-[#FFCC00] hover:underline">
                      add a device manually
                    </Link>
                    .
                  </td>
                </tr>
              ) : (
                devices.slice(0, 10).map((dev) => (
                  <tr key={dev.id} className="hover:bg-[#262626] transition-colors">
                    <td className="px-4 py-3 font-medium text-white">
                      <Link
                        to={`/devices/${dev.id}`}
                        className="hover:text-[#FFCC00] transition-colors"
                      >
                        {dev.device_name}
                      </Link>
                      {dev.status_record?.sys_descr && (
                        <div
                          className="text-[11px] font-normal text-[#737373] max-w-xs truncate"
                          title={dev.status_record.sys_descr}
                        >
                          {dev.status_record.sys_descr}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">{dev.device_type}</td>
                    <td className="px-4 py-3 font-mono text-white">
                      <div>{dev.ip_address}</div>
                      {dev.hostname && (
                        <div className="text-[11px] text-[#A3A3A3]">{dev.hostname}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                      {formatValueOrNA(dev.mac_address)}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">
                      {formatValueOrNA(dev.manufacturer)}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">
                      <div>{formatValueOrNA(dev.model_number)}</div>
                      {dev.serial_number && (
                        <div className="text-[10px] font-mono text-[#737373]">
                          S/N: {dev.serial_number}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-white whitespace-nowrap">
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
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => void handlePingSingle(dev.id)}
                          disabled={pingingId === dev.id}
                          title="Ping Now"
                          className="p-1 rounded bg-[#292929] hover:bg-[#333] text-[#FFCC00] disabled:opacity-50"
                        >
                          <Radio
                            className={`w-3.5 h-3.5 ${
                              pingingId === dev.id ? 'animate-spin' : ''
                            }`}
                          />
                        </button>
                        <Link
                          to={`/devices/${dev.id}`}
                          className="text-[#FFCC00] hover:underline font-medium"
                        >
                          Details
                        </Link>
                      </div>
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
