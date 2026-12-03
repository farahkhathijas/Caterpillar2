import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit2, Eye, Plus, Radio, Trash2 } from 'lucide-react';
import { useMonitoring } from '../context/MonitoringContext';
import { api } from '../services/api';
import type { Device, DeviceCreatePayload } from '../types';
import {
  StatusBadge,
  formatTimestamp,
  formatValueOrNA,
} from '../components/common/StatusBadge';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { DeviceForm } from '../components/devices/DeviceFormModal';

export const InventoryPage: React.FC = () => {
  const { devices, globalSearch, setGlobalSearch, refreshAll } = useMonitoring();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [deletingDevice, setDeletingDevice] = useState<Device | null>(null);
  const [pingingId, setPingingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return devices.filter((d) => {
      const st = d.status_record?.status || 'unknown';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        d.device_name.toLowerCase().includes(q) ||
        d.ip_address.toLowerCase().includes(q) ||
        (d.hostname || '').toLowerCase().includes(q) ||
        (d.mac_address || '').toLowerCase().includes(q) ||
        (d.asset_id || '').toLowerCase().includes(q) ||
        (d.manufacturer || '').toLowerCase().includes(q) ||
        (d.model_number || '').toLowerCase().includes(q) ||
        (d.location || '').toLowerCase().includes(q)
      );
    });
  }, [devices, globalSearch, statusFilter]);

  const handleEditSubmit = async (payload: DeviceCreatePayload) => {
    if (!editingDevice) return;
    await api.updateDevice(editingDevice.id, payload);
    setEditingDevice(null);
    await refreshAll();
  };

  const handleDeleteConfirm = async () => {
    if (!deletingDevice) return;
    await api.deleteDevice(deletingDevice.id);
    setDeletingDevice(null);
    await refreshAll();
  };

  const handlePingNow = async (id: number) => {
    setPingingId(id);
    setActionError(null);
    try {
      await api.pingDeviceNow(id);
      await refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ping request failed.');
    } finally {
      setPingingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Device Inventory</h1>
          <p className="text-sm text-[#A3A3A3] mt-0.5">
            Manage registered industrial controllers, tools, gateways, and workstations.
          </p>
        </div>
        <Link
          to="/add-device"
          className="industrial-btn-primary px-4 py-2 text-sm inline-flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Register Device
        </Link>
      </div>

      {/* Filters */}
      {actionError && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {actionError}
        </div>
      )}
      <div className="industrial-card p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <input
          type="text"
          value={globalSearch}
          onChange={(e) => setGlobalSearch(e.target.value)}
          placeholder="Filter by name, IP, MAC, Asset ID, manufacturer, location..."
          className="industrial-input px-3 py-2 text-sm flex-1 max-w-lg"
        />
        <div className="flex flex-wrap items-center gap-2">
          {['all', 'online', 'offline', 'warning', 'unknown'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border transition-colors ${
                statusFilter === st
                  ? 'bg-[#FFCC00] border-[#FFCC00] text-[#101010]'
                  : 'bg-[#292929] border-[#383838] text-[#A3A3A3] hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block industrial-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#181818] text-[#A3A3A3] uppercase tracking-wider border-b border-[#2E2E2E]">
              <tr>
                <th className="px-4 py-3">Device Name</th>
                <th className="px-4 py-3">Asset ID</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">MAC Address</th>
                <th className="px-4 py-3">Manufacturer / Model</th>
                <th className="px-4 py-3">Ping</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Seen</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A2A2A]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-[#A3A3A3]">
                    No matching devices found.
                  </td>
                </tr>
              ) : (
                filtered.map((dev) => (
                  <tr key={dev.id} className="hover:bg-[#262626] transition-colors">
                    <td className="px-4 py-3 font-semibold text-white">
                      <Link to={`/devices/${dev.id}`} className="hover:text-[#FFCC00]">
                        {dev.device_name}
                      </Link>
                      {dev.location && (
                        <div className="text-[11px] font-normal text-[#A3A3A3]">
                          {dev.location}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                      {formatValueOrNA(dev.asset_id)}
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
                      <div>{formatValueOrNA(dev.manufacturer)}</div>
                      <div className="text-[11px] text-[#737373]">
                        {formatValueOrNA(dev.model_number)}
                      </div>
                      {dev.serial_number && (
                        <div className="text-[10px] font-mono text-[#737373]">
                          S/N: {dev.serial_number}
                        </div>
                      )}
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
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => void handlePingNow(dev.id)}
                          disabled={pingingId === dev.id}
                          title="Ping Now"
                          className="p-1.5 rounded bg-[#292929] hover:bg-[#333] text-[#FFCC00]"
                        >
                          <Radio
                            className={`w-3.5 h-3.5 ${
                              pingingId === dev.id ? 'animate-spin' : ''
                            }`}
                          />
                        </button>
                        <Link
                          to={`/devices/${dev.id}`}
                          title="View Details"
                          className="p-1.5 rounded bg-[#292929] hover:bg-[#333] text-white"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          onClick={() => setEditingDevice(dev)}
                          title="Edit Device"
                          className="p-1.5 rounded bg-[#292929] hover:bg-[#333] text-[#A3A3A3] hover:text-white"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingDevice(dev)}
                          title="Delete Device"
                          className="p-1.5 rounded bg-[#292929] hover:bg-[#EF4444]/20 text-[#EF4444]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Touch-Friendly Card View (Capacitor APK Ready) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="industrial-card p-6 text-center text-sm text-[#A3A3A3]">
            No matching devices found.
          </div>
        ) : (
          filtered.map((dev) => (
            <div key={dev.id} className="industrial-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Link
                    to={`/devices/${dev.id}`}
                    className="text-base font-semibold text-white hover:text-[#FFCC00]"
                  >
                    {dev.device_name}
                  </Link>
                  <p className="text-xs text-[#A3A3A3]">{dev.device_type}</p>
                </div>
                <StatusBadge status={dev.status_record?.status} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[#737373]">IP:</span>{' '}
                  <span className="font-mono text-white">{dev.ip_address}</span>
                </div>
                <div>
                  <span className="text-[#737373]">Ping:</span>{' '}
                  <span className="font-mono text-white">
                    {dev.status_record?.response_time_ms != null
                      ? `${dev.status_record.response_time_ms} ms`
                      : '—'}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[#737373]">MAC:</span>{' '}
                  <span className="font-mono text-[#A3A3A3]">
                    {formatValueOrNA(dev.mac_address)}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#2A2A2A]">
                <Link
                  to={`/devices/${dev.id}`}
                  className="text-xs font-semibold text-[#FFCC00]"
                >
                  Open Details
                </Link>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handlePingNow(dev.id)}
                    className="industrial-btn-secondary px-2.5 py-1 text-xs"
                  >
                    Ping
                  </button>
                  <button
                    onClick={() => setEditingDevice(dev)}
                    className="industrial-btn-secondary px-2.5 py-1 text-xs"
                  >
                    Edit
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {editingDevice && (
        <DeviceForm
          isModal
          initialDevice={editingDevice}
          submitLabel={`Update ${editingDevice.device_name}`}
          onSubmit={handleEditSubmit}
          onCancel={() => setEditingDevice(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingDevice)}
        title="Delete Registered Device"
        message={`Are you sure you want to remove "${deletingDevice?.device_name}" (${deletingDevice?.ip_address})? All associated status history and alerts for this device will be permanently deleted.`}
        confirmLabel="Delete Device"
        onConfirm={() => void handleDeleteConfirm()}
        onCancel={() => setDeletingDevice(null)}
      />
    </div>
  );
};
