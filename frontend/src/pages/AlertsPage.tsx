import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, Check, CheckCheck } from 'lucide-react';
import { useMonitoring } from '../context/MonitoringContext';
import { api } from '../services/api';
import { formatTimestamp } from '../components/common/StatusBadge';

export const AlertsPage: React.FC = () => {
  const { alerts, refreshAll } = useMonitoring();
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [activeOnly, setActiveOnly] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = alerts.filter((a) => {
    if (activeOnly && !a.is_active) return false;
    if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
    return true;
  });

  const handleAcknowledge = async (id: number) => {
    setErrorMsg(null);
    try {
      await api.acknowledgeAlert(id);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to acknowledge alert.');
    }
  };

  const handleAcknowledgeAll = async () => {
    setErrorMsg(null);
    try {
      await api.acknowledgeAllAlerts();
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to acknowledge alerts.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">System & Connectivity Alerts</h1>
          <p className="text-sm text-[#A3A3A3] mt-0.5">
            Deduplicated alerts for device outages, reconnections, timeouts, discovery errors, and SNMPv3 failures.
          </p>
        </div>

        <button
          onClick={() => void handleAcknowledgeAll()}
          className="industrial-btn-secondary px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 self-start sm:self-auto"
        >
          <CheckCheck className="w-4 h-4 text-[#FFCC00]" />
          Acknowledge All
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

      <div className="industrial-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {['all', 'critical', 'warning', 'info'].map((sev) => (
            <button
              key={sev}
              onClick={() => setSeverityFilter(sev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border ${
                severityFilter === sev
                  ? 'bg-[#FFCC00] border-[#FFCC00] text-[#101010]'
                  : 'bg-[#292929] border-[#383838] text-[#A3A3A3] hover:text-white'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-[#A3A3A3] cursor-pointer">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(e) => setActiveOnly(e.target.checked)}
            className="accent-[#FFCC00]"
          />
          Show active ongoing incidents only
        </label>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="industrial-card p-10 text-center">
            <AlertOctagon className="w-10 h-10 text-[#404040] mx-auto mb-2" />
            <p className="text-sm text-[#A3A3A3]">No alerts match the selected filters.</p>
          </div>
        ) : (
          filtered.map((alert) => (
            <div
              key={alert.id}
              className="industrial-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                      alert.severity === 'critical'
                        ? 'bg-[#EF4444]/20 text-[#EF4444]'
                        : alert.severity === 'warning'
                        ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                        : 'bg-[#22C55E]/20 text-[#22C55E]'
                    }`}
                  >
                    {alert.severity}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-[#292929] text-[#A3A3A3] font-mono">
                    {alert.alert_type}
                  </span>
                  {alert.is_active ? (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-[#EF4444]/15 text-[#FCA5A5] font-semibold">
                      ACTIVE
                    </span>
                  ) : (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-[#22C55E]/15 text-[#22C55E] font-semibold">
                      RESOLVED
                    </span>
                  )}
                  <span className="text-xs text-[#737373]">
                    {formatTimestamp(alert.created_at)}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-white">{alert.title}</h3>
                <p className="text-xs text-[#A3A3A3]">{alert.description}</p>

                {alert.device_id && (
                  <Link
                    to={`/devices/${alert.device_id}`}
                    className="inline-block text-xs text-[#FFCC00] hover:underline pt-0.5"
                  >
                    Device: {alert.device_name} ({alert.ip_address})
                  </Link>
                )}
              </div>

              <div className="shrink-0">
                {alert.acknowledged ? (
                  <span className="text-xs text-[#22C55E] inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Ack by {alert.acknowledged_by || 'operator'}
                  </span>
                ) : (
                  <button
                    onClick={() => void handleAcknowledge(alert.id)}
                    className="industrial-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Acknowledge
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
