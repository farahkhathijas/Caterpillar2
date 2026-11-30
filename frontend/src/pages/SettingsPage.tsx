import React, { useEffect, useState } from 'react';
import { Save, Server, Smartphone } from 'lucide-react';
import { api } from '../services/api';
import {
  getBackendBaseUrl,
  setBackendBaseUrl,
} from '../config/apiConfig';
import { monitoringWs } from '../services/websocket';
import { useMonitoring } from '../context/MonitoringContext';

export const SettingsPage: React.FC = () => {
  const { refreshAll } = useMonitoring();

  const [serverUrl, setServerUrl] = useState(() => getBackendBaseUrl());
  const [intervalSec, setIntervalSec] = useState(5);
  const [timeoutSec, setTimeoutSec] = useState(2.0);
  const [warningMs, setWarningMs] = useState(150.0);
  const [subnetsText, setSubnetsText] = useState('192.168.0.0/24');
  const [wmiEnabled, setWmiEnabled] = useState(false);
  const [dbDialect, setDbDialect] = useState('—');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    void api
      .getSettings()
      .then((s) => {
        setIntervalSec(s.monitoring_interval_seconds);
        setTimeoutSec(s.ping_timeout_seconds);
        setWarningMs(s.warning_latency_ms);
        setSubnetsText(s.authorized_subnets.join(', '));
        setWmiEnabled(s.enable_wmi_discovery);
        setDbDialect(s.database_dialect);
      })
      .catch(() => {});
  }, []);

  const handleSaveServerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setBackendBaseUrl(serverUrl);
    monitoringWs.reconnect();
    setSavedMsg('Backend server URL updated. Reconnecting to API & WebSocket...');
    setTimeout(() => setSavedMsg(null), 4000);
    void refreshAll();
  };

  const handleSaveEngineSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setSavedMsg(null);
    try {
      const parsedSubnets = subnetsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const updated = await api.updateSettings({
        monitoring_interval_seconds: intervalSec,
        ping_timeout_seconds: timeoutSec,
        warning_latency_ms: warningMs,
        authorized_subnets: parsedSubnets,
        enable_wmi_discovery: wmiEnabled,
      });
      setSubnetsText(updated.authorized_subnets.join(', '));
      setSavedMsg('Monitoring and authorized subnet settings saved.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update settings');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">System & Mobile Connection Settings</h1>
        <p className="text-sm text-[#A3A3A3] mt-0.5">
          Configure monitoring cadence, authorized discovery subnets, and Android Capacitor backend server URL.
        </p>
      </div>

      {savedMsg && (
        <div className="p-3 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/40 text-xs text-[#86EFAC]">
          {savedMsg}
        </div>
      )}
      {errMsg && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {errMsg}
        </div>
      )}

      {/* Backend Server URL for Capacitor Android APK & Remote Clients */}
      <form onSubmit={handleSaveServerUrl} className="industrial-card p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Smartphone className="w-5 h-5 text-[#FFCC00]" />
          <div>
            <h2 className="text-base font-semibold text-white">
              API Server Endpoint (Desktop & Android APK)
            </h2>
            <p className="text-xs text-[#A3A3A3]">
              The FastAPI engine runs on a reachable host machine. Leave blank on local Vite dev server, or set e.g.{' '}
              <span className="font-mono text-white">http://192.168.0.102:8000</span> for Android APK.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="http://192.168.0.102:8000 (blank for local proxy)"
            className="industrial-input flex-1 px-3 py-2 text-sm font-mono"
          />
          <button type="submit" className="industrial-btn-primary px-4 py-2 text-sm">
            Apply Server URL
          </button>
        </div>
      </form>

      {/* Engine & Authorized Subnets */}
      <form onSubmit={handleSaveEngineSettings} className="industrial-card p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 text-[#FFCC00]" />
            <h2 className="text-base font-semibold text-white">
              Monitoring Engine & Subnet Authorization
            </h2>
          </div>
          <span className="text-xs font-mono px-2.5 py-1 rounded bg-[#292929] text-[#A3A3A3]">
            DB: {dbDialect}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
              ICMP Monitoring Interval (seconds)
            </label>
            <input
              type="number"
              min={2}
              max={300}
              value={intervalSec}
              onChange={(e) => setIntervalSec(Number(e.target.value))}
              className="industrial-input w-full px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
              Ping Timeout (seconds)
            </label>
            <input
              type="number"
              step="0.5"
              min={0.5}
              max={10}
              value={timeoutSec}
              onChange={(e) => setTimeoutSec(Number(e.target.value))}
              className="industrial-input w-full px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
              High Latency Warning Threshold (ms)
            </label>
            <input
              type="number"
              min={10}
              max={5000}
              value={warningMs}
              onChange={(e) => setWarningMs(Number(e.target.value))}
              className="industrial-input w-full px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Authorized Subnets (comma-separated IPv4 CIDRs)
          </label>
          <textarea
            rows={2}
            value={subnetsText}
            onChange={(e) => setSubnetsText(e.target.value)}
            className="industrial-input w-full px-3 py-2 text-sm font-mono"
            placeholder="192.168.0.0/24, 192.168.1.0/24, 10.0.0.0/24"
          />
          <p className="mt-1 text-[11px] text-[#737373]">
            The discovery engine rejects any scan outside these explicitly authorized subnets.
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 text-sm text-white cursor-pointer">
          <input
            type="checkbox"
            checked={wmiEnabled}
            onChange={(e) => setWmiEnabled(e.target.checked)}
            className="w-4 h-4 accent-[#FFCC00]"
          />
          Allow optional Windows WMI discovery when requested in scans
        </label>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            className="industrial-btn-primary px-5 py-2 text-sm inline-flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            Save Engine Settings
          </button>
        </div>
      </form>
    </div>
  );
};
