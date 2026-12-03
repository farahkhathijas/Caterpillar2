import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { api } from '../services/api';
import { useMonitoring } from '../context/MonitoringContext';
import type { DeviceHistoryItem } from '../types';
import { StatusBadge, formatTimestamp } from '../components/common/StatusBadge';

export const HistoryPage: React.FC = () => {
  const { devices } = useMonitoring();
  const [rows, setRows] = useState<DeviceHistoryItem[]>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [eventType, setEventType] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadHistory = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.getMonitoringHistory({
        device_id: deviceId ? Number(deviceId) : undefined,
        event_type: eventType || undefined,
        start_date: startDate ? new Date(`${startDate}T00:00:00`).toISOString() : undefined,
        end_date: endDate ? new Date(`${endDate}T23:59:59`).toISOString() : undefined,
        limit: 250,
      });
      setRows(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [deviceId, eventType, startDate, endDate]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Device Event & Connectivity History</h1>
        <p className="text-sm text-[#A3A3A3] mt-0.5">
          Audit log of state transitions, response time samples, registrations, and interruptions.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

      {/* Filters */}
      <div className="industrial-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] text-[#A3A3A3] mb-1">Device</label>
          <select
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            className="industrial-input w-full px-3 py-2 text-xs"
          >
            <option value="">All Devices</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.device_name} ({d.ip_address})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[#A3A3A3] mb-1">Event Type</label>
          <select
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            className="industrial-input w-full px-3 py-2 text-xs"
          >
            <option value="">All Events</option>
            <option value="status_change">Status Change</option>
            <option value="ping_sample">Ping Sample</option>
            <option value="registered">Registered</option>
            <option value="updated">Updated</option>
            <option value="discovery_sync">Discovery Sync</option>
            <option value="snmp_poll">SNMPv3 Poll</option>
            <option value="monitoring_error">Monitoring Error</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[#A3A3A3] mb-1">From Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="industrial-input w-full px-3 py-2 text-xs"
          />
        </div>

        <div>
          <label className="block text-[11px] text-[#A3A3A3] mb-1">To Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="industrial-input w-full px-3 py-2 text-xs"
          />
        </div>
      </div>

      {/* History Table */}
      <div className="industrial-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#181818] text-[#A3A3A3] uppercase tracking-wider border-b border-[#2E2E2E]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">Event Type</th>
                <th className="px-4 py-3">Transition</th>
                <th className="px-4 py-3">Response Time</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A2A2A]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#A3A3A3]">
                    Loading history...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#A3A3A3]">
                    <History className="w-8 h-8 text-[#404040] mx-auto mb-2" />
                    No history records match your filters.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#262626]">
                    <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                      {formatTimestamp(row.recorded_at)}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      <Link
                        to={`/devices/${row.device_id}`}
                        className="hover:text-[#FFCC00]"
                      >
                        {row.device_name || `Device #${row.device_id}`}
                      </Link>
                      {row.ip_address && (
                        <span className="ml-2 font-mono text-[#737373]">
                          {row.ip_address}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-[#292929] text-[#FFCC00] uppercase text-[10px] font-semibold">
                        {row.event_type.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {row.new_status ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[#737373]">
                            {row.previous_status || '—'} →
                          </span>
                          <StatusBadge status={row.new_status} />
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-white">
                      {row.response_time_ms != null ? `${row.response_time_ms} ms` : '—'}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3]">{row.details || '—'}</td>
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
