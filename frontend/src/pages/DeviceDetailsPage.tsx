import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Edit2,
  Radio,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import { useMonitoring } from '../context/MonitoringContext';
import type { Device, DeviceCreatePayload, DeviceHistoryItem } from '../types';
import {
  StatusBadge,
  formatTimestamp,
  formatUptime,
  formatValueOrNA,
} from '../components/common/StatusBadge';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { DeviceForm } from '../components/devices/DeviceFormModal';

export const DeviceDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { refreshAll } = useMonitoring();

  const [device, setDevice] = useState<Device | null>(null);
  const [history, setHistory] = useState<DeviceHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [devRes, histRes] = await Promise.all([
        api.getDevice(Number(id)),
        api.getDeviceHistory(Number(id), 100),
      ]);
      setDevice(devRes);
      setHistory(histRes);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load device');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [id]);

  const handlePing = async () => {
    if (!device) return;
    const res = await api.pingDeviceNow(device.id);
    setActionMsg(
      res.reachable
        ? `ICMP echo reply: ${res.response_time_ms} ms`
        : `Ping failed: ${res.error_message || 'Timeout'}`
    );
    await loadDetail();
    await refreshAll();
  };

  const handleSnmp = async () => {
    if (!device) return;
    try {
      const res = await api.pollDeviceSnmp(device.id);
      setActionMsg(
        res.success
          ? `SNMPv3 updated (${res.sys_name || 'OK'})`
          : `SNMPv3 failed: ${res.error}`
      );
      await loadDetail();
      await refreshAll();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'SNMPv3 query failed');
    }
  };

  const handleRefreshMetadata = async () => {
    if (!device) return;
    try {
      const res = await api.discoverDeviceMetadata(device.id);
      setActionMsg(
        res.updated_fields.length > 0
          ? `Updated metadata: ${res.updated_fields.join(', ')}`
          : 'Discovery checked; device metadata is already up to date.'
      );
      await loadDetail();
      await refreshAll();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Metadata refresh failed');
    }
  };

  const handleUpdate = async (payload: DeviceCreatePayload) => {
    if (!device) return;
    await api.updateDevice(device.id, payload);
    setEditOpen(false);
    await loadDetail();
    await refreshAll();
  };

  const handleDelete = async () => {
    if (!device) return;
    await api.deleteDevice(device.id);
    await refreshAll();
    navigate('/inventory');
  };

  if (loading) {
    return <div className="p-8 text-sm text-[#A3A3A3]">Loading device telemetry...</div>;
  }

  if (error || !device) {
    return (
      <div className="industrial-card p-6 space-y-3">
        <p className="text-sm text-[#EF4444]">{error || 'Device not found'}</p>
        <Link to="/inventory" className="text-xs text-[#FFCC00] hover:underline">
          Back to Inventory
        </Link>
      </div>
    );
  }

  const st = device.status_record;
  const latencyChartData = [...history]
    .reverse()
    .filter((h) => h.response_time_ms != null)
    .map((h) => ({
      time: new Date(h.recorded_at).toLocaleTimeString(),
      latency: h.response_time_ms,
    }));

  const statusChanges = history.filter((h) => h.event_type !== 'ping_sample');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/inventory"
            className="p-2 rounded-lg bg-[#202020] border border-[#2E2E2E] text-[#A3A3A3] hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-white">{device.device_name}</h1>
              <StatusBadge status={st?.status} />
            </div>
            <p className="text-sm text-[#A3A3A3] mt-0.5">
              {device.device_type} • IP <span className="font-mono text-white">{device.ip_address}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handlePing()}
            className="industrial-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Radio className="w-3.5 h-3.5 text-[#FFCC00]" />
            Ping Now
          </button>
          <button
            onClick={() => void handleRefreshMetadata()}
            className="industrial-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#FFCC00]" />
            Refresh Metadata
          </button>
          {device.snmp_enabled && (
            <button
              onClick={() => void handleSnmp()}
              className="industrial-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#FFCC00]" />
              Poll SNMPv3
            </button>
          )}
          <button
            onClick={() => setEditOpen(true)}
            className="industrial-btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Edit2 className="w-3.5 h-3.5" />
            Edit
          </button>
          <button
            onClick={() => setDeleteOpen(true)}
            className="px-3 py-2 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/30 text-[#EF4444] hover:bg-[#EF4444]/25 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="p-3 rounded-lg bg-[#FFCC00]/10 border border-[#FFCC00]/30 text-xs text-[#FFCC00]">
          {actionMsg}
        </div>
      )}

      {/* Device Metadata Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="industrial-card p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white mb-4">
            Device Specifications & Network Identity
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs">
            {[
              ['Device Name', device.device_name],
              ['Asset ID', formatValueOrNA(device.asset_id)],
              ['Device Type', device.device_type],
              ['Manufacturer', formatValueOrNA(device.manufacturer)],
              ['Model Number', formatValueOrNA(device.model_number)],
              ['Serial Number', formatValueOrNA(device.serial_number)],
              ['IP Address', device.ip_address],
              ['MAC Address', formatValueOrNA(device.mac_address)],
              ['Hostname', formatValueOrNA(device.hostname || st?.sys_name)],
              ['Location', formatValueOrNA(device.location)],
              ['Department', formatValueOrNA(device.department)],
              ['Discovery Source', device.discovery_source],
              [
                'Ping Response Time',
                st?.response_time_ms != null ? `${st.response_time_ms} ms` : 'Not Available',
              ],
              ['Uptime (SNMPv3)', formatUptime(st?.uptime_seconds)],
              ['Last Seen', formatTimestamp(st?.last_seen)],
              ['Last Discovery Time', formatTimestamp(device.last_discovery_time)],
            ].map(([label, val]) => (
              <div key={label} className="p-3 rounded-lg bg-[#181818] border border-[#2A2A2A]">
                <dt className="text-[#737373] uppercase tracking-wider text-[10px]">
                  {label}
                </dt>
                <dd className="mt-1 font-medium text-white break-words font-mono">{val}</dd>
              </div>
            ))}
          </dl>
          {device.description && (
            <div className="mt-4 p-3 rounded-lg bg-[#181818] border border-[#2A2A2A] text-xs">
              <span className="text-[#737373] uppercase text-[10px] block mb-1">
                Description
              </span>
              <p className="text-[#D4D4D4]">{device.description}</p>
            </div>
          )}
          {st?.sys_descr && (
            <div className="mt-3 p-3 rounded-lg bg-[#181818] border border-[#2A2A2A] text-xs">
              <span className="text-[#737373] uppercase text-[10px] block mb-1">
                System / Hardware Description
              </span>
              <p className="text-[#D4D4D4] font-mono">{st.sys_descr}</p>
            </div>
          )}
        </div>

        {/* Recent Status Changes */}
        <div className="industrial-card p-5 flex flex-col">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white mb-4">
            Recent Status Changes
          </h2>
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {statusChanges.length === 0 ? (
              <p className="text-xs text-[#A3A3A3]">No status transitions recorded yet.</p>
            ) : (
              statusChanges.slice(0, 20).map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-lg bg-[#181818] border border-[#2A2A2A] text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="uppercase font-semibold text-[#FFCC00]">
                      {item.event_type.replace('_', ' ')}
                    </span>
                    <span className="text-[#737373]">
                      {new Date(item.recorded_at).toLocaleString()}
                    </span>
                  </div>
                  {item.new_status && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="text-[#A3A3A3]">
                        {item.previous_status || 'init'} →
                      </span>
                      <StatusBadge status={item.new_status} />
                    </div>
                  )}
                  {item.details && (
                    <p className="mt-1 text-[#A3A3A3]">{item.details}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Connectivity History Chart */}
      <div className="industrial-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-white mb-4">
          Connectivity & Ping Latency History
        </h2>
        <div className="h-64">
          {latencyChartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-[#A3A3A3]">
              No ping latency samples recorded yet for this device.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={latencyChartData}>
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
                <Line
                  type="monotone"
                  dataKey="latency"
                  name="Response (ms)"
                  stroke="#FFCC00"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#FFCC00' }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {editOpen && (
        <DeviceForm
          isModal
          initialDevice={device}
          submitLabel={`Update ${device.device_name}`}
          onSubmit={handleUpdate}
          onCancel={() => setEditOpen(false)}
        />
      )}

      <ConfirmDialog
        open={deleteOpen}
        title="Delete Device"
        message={`Permanently delete "${device.device_name}" (${device.ip_address}) and all history?`}
        confirmLabel="Delete"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
};
