import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertCircle, Play, Radio, Square, Wifi } from 'lucide-react';
import { useMonitoring } from '../context/MonitoringContext';
import { api } from '../services/api';
import { StatusBadge, formatTimestamp } from '../components/common/StatusBadge';

export const LiveMonitoringPage: React.FC = () => {
  const { devices, monitoringRunning, wsConnected, toggleMonitoring, refreshAll } =
    useMonitoring();
  const [pingingId, setPingingId] = useState<number | null>(null);
  const [runningOnce, setRunningOnce] = useState(false);

  const handleCycleNow = async () => {
    setRunningOnce(true);
    try {
      await api.runMonitoringOnce();
      await refreshAll();
    } finally {
      setRunningOnce(false);
    }
  };

  const handlePingSingle = async (id: number) => {
    setPingingId(id);
    try {
      await api.pingDeviceNow(id);
      await refreshAll();
    } finally {
      setPingingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Live Device Monitoring</h1>
          <p className="text-sm text-[#A3A3A3] mt-0.5">
            Real-time server-side ICMP echo monitoring streamed via WebSockets. Monitoring errors are tracked separately from confirmed outages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 ${
              wsConnected
                ? 'bg-[#22C55E]/10 border-[#22C55E]/30 text-[#22C55E]'
                : 'bg-[#F59E0B]/10 border-[#F59E0B]/30 text-[#F59E0B]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            {wsConnected ? 'WebSocket Connected' : 'Reconnecting...'}
          </span>

          <button
            onClick={() => void handleCycleNow()}
            disabled={runningOnce}
            className="industrial-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Radio className={`w-3.5 h-3.5 ${runningOnce ? 'animate-spin' : ''}`} />
            Check All Now
          </button>

          <button
            onClick={() => void toggleMonitoring()}
            className={`px-4 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 ${
              monitoringRunning
                ? 'bg-[#EF4444] hover:bg-[#DC2626] text-white'
                : 'industrial-btn-primary'
            }`}
          >
            {monitoringRunning ? (
              <>
                <Square className="w-3.5 h-3.5" /> Stop Engine
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" /> Start Engine
              </>
            )}
          </button>
        </div>
      </div>

      {/* Live Status Grid */}
      {devices.length === 0 ? (
        <div className="industrial-card p-10 text-center">
          <Activity className="w-10 h-10 text-[#404040] mx-auto mb-3" />
          <p className="text-sm text-[#A3A3A3]">
            No registered devices to monitor yet.
          </p>
          <Link
            to="/add-device"
            className="inline-block mt-3 text-xs font-semibold text-[#FFCC00] hover:underline"
          >
            Register a device
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {devices.map((dev) => {
            const st = dev.status_record;
            return (
              <div
                key={dev.id}
                className="industrial-card p-4 flex flex-col justify-between gap-4 hover:border-[#3D3D3D] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={`/devices/${dev.id}`}
                      className="text-base font-semibold text-white hover:text-[#FFCC00] truncate block"
                    >
                      {dev.device_name}
                    </Link>
                    <p className="text-xs text-[#A3A3A3]">
                      {dev.device_type} • <span className="font-mono text-white">{dev.ip_address}</span>
                    </p>
                  </div>
                  <StatusBadge status={st?.status} />
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs bg-[#181818] border border-[#2A2A2A] rounded-lg p-3">
                  <div>
                    <span className="text-[#737373] block">Ping RTT</span>
                    <span className="font-mono font-bold text-[#FFCC00]">
                      {st?.response_time_ms != null ? `${st.response_time_ms} ms` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737373] block">Packet Loss</span>
                    <span className="font-mono font-semibold text-white">
                      {st?.packet_loss_pct != null ? `${st.packet_loss_pct}%` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737373] block">Failures</span>
                    <span className="font-mono font-semibold text-white">
                      {st?.consecutive_failures ?? 0}
                    </span>
                  </div>
                </div>

                {(st?.monitoring_error || st?.snmp_error) && (
                  <div className="p-2.5 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-[11px] text-[#FCD34D] flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      {st.monitoring_error && (
                        <div>Monitoring error: {st.monitoring_error}</div>
                      )}
                      {st.snmp_error && <div>SNMPv3 error: {st.snmp_error}</div>}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-[#A3A3A3] pt-1 border-t border-[#2A2A2A]">
                  <span>Last seen: {formatTimestamp(st?.last_seen)}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void handlePingSingle(dev.id)}
                      disabled={pingingId === dev.id}
                      className="text-[#FFCC00] hover:underline font-semibold"
                    >
                      {pingingId === dev.id ? 'Pinging...' : 'Ping'}
                    </button>
                    <span>•</span>
                    <Link to={`/devices/${dev.id}`} className="text-white hover:text-[#FFCC00]">
                      Details
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
