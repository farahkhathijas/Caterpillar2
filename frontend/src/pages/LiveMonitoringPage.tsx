import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertCircle, Play, Radio, Square, Wifi } from 'lucide-react';
import { useMonitoring } from '../context/MonitoringContext';
import { api } from '../services/api';
import { StatusBadge, formatTimestamp, formatValueOrNA } from '../components/common/StatusBadge';

export const LiveMonitoringPage: React.FC = () => {
  const { devices, monitoringRunning, wsConnected, lastCycleAt, toggleMonitoring, refreshAll } =
    useMonitoring();
  const [pingingId, setPingingId] = useState<number | null>(null);
  const [runningOnce, setRunningOnce] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCycleNow = async () => {
    setRunningOnce(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const summary = await api.runMonitoringOnce();
      await refreshAll();
      if (summary.checked_devices === 0) {
        setFeedback('No monitoring-enabled devices registered yet.');
      } else {
        const avgText =
          summary.avg_ping_ms !== null ? ` • Avg ${summary.avg_ping_ms} ms` : '';
        setFeedback(
          `Checked ${summary.checked_devices} device(s): ${summary.online_devices} online, ${summary.warning_devices} warning, ${summary.offline_devices} offline${avgText}.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to run monitoring cycle.');
    } finally {
      setRunningOnce(false);
    }
  };

  const handleToggleEngine = async () => {
    setErrorMsg(null);
    try {
      await toggleMonitoring();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle monitoring engine.');
    }
  };

  const handlePingSingle = async (id: number) => {
    setPingingId(id);
    setErrorMsg(null);
    try {
      const res = await api.pingDeviceNow(id);
      await refreshAll();
      setFeedback(
        res.reachable
          ? `Ping reply from device #${id}: ${res.response_time_ms} ms`
          : `Device #${id} unreachable: ${res.error_message || 'Timeout'}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ping request failed.');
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
            Real-time server-side ICMP echo monitoring streamed via WebSockets.{' '}
            <span className="text-xs font-mono text-[#737373]">
              Last cycle: {formatTimestamp(lastCycleAt)}
            </span>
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
            className="industrial-btn-secondary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Radio className={`w-3.5 h-3.5 ${runningOnce ? 'animate-spin' : ''}`} />
            {runningOnce ? 'Checking...' : 'Check All Now'}
          </button>

          <button
            onClick={() => void handleToggleEngine()}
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

      {feedback && (
        <div className="p-3 rounded-lg bg-[#FFCC00]/10 border border-[#FFCC00]/30 text-xs text-[#FDE68A]">
          {feedback}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

      {/* Live Status Grid */}
      {devices.length === 0 ? (
        <div className="industrial-card p-10 text-center">
          <Activity className="w-10 h-10 text-[#404040] mx-auto mb-3" />
          <p className="text-sm text-[#A3A3A3]">
            No registered devices to monitor yet.
          </p>
          <div className="mt-3 flex items-center justify-center gap-4 text-xs font-semibold">
            <Link to="/discovery" className="text-[#FFCC00] hover:underline">
              Discover & Register Network Hosts
            </Link>
            <span className="text-[#404040]">•</span>
            <Link to="/add-device" className="text-white hover:text-[#FFCC00]">
              Add Device Manually
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {devices.map((dev) => {
            const st = dev.status_record;
            return (
              <div
                key={dev.id}
                className="industrial-card p-4 flex flex-col justify-between gap-3.5 hover:border-[#3D3D3D] transition-colors"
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
                      {dev.hostname ? ` (${dev.hostname})` : ''}
                    </p>
                  </div>
                  <StatusBadge status={st?.status} />
                </div>

                {/* Hardware & Identity Summary */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#A3A3A3] bg-[#141414] border border-[#262626] rounded-lg px-3 py-2">
                  <div className="truncate">
                    <span className="text-[#737373]">Mfg:</span>{' '}
                    <span className="text-[#D4D4D4]">{formatValueOrNA(dev.manufacturer)}</span>
                  </div>
                  <div className="truncate">
                    <span className="text-[#737373]">Model:</span>{' '}
                    <span className="text-[#D4D4D4]">{formatValueOrNA(dev.model_number)}</span>
                  </div>
                  <div className="truncate font-mono">
                    <span className="text-[#737373] font-sans">MAC:</span>{' '}
                    {formatValueOrNA(dev.mac_address)}
                  </div>
                  <div className="truncate font-mono">
                    <span className="text-[#737373] font-sans">S/N:</span>{' '}
                    {formatValueOrNA(dev.serial_number)}
                  </div>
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
