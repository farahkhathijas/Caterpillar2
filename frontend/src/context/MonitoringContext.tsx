import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import { monitoringWs, WsMessage } from '../services/websocket';
import { setAuthToken } from '../config/apiConfig';
import type { AlertItem, DashboardSummary, Device, UserProfile } from '../types';

export interface DiscoveryProgressState {
  scan_id: string;
  status: string;
  target_cidr: string;
  scanned: number;
  total: number;
  discovered: number;
  newly_discovered?: number;
  error?: string;
}

interface MonitoringContextValue {
  devices: Device[];
  dashboard: DashboardSummary | null;
  alerts: AlertItem[];
  wsConnected: boolean;
  monitoringRunning: boolean;
  lastCycleAt: string | null;
  globalSearch: string;
  setGlobalSearch: (q: string) => void;
  discoveryProgress: DiscoveryProgressState | null;
  user: UserProfile | null;
  authenticated: boolean;
  requireAuth: boolean;
  backendError: string | null;
  refreshAll: () => Promise<void>;
  toggleMonitoring: () => Promise<void>;
  loginUser: (username: string, password: string) => Promise<void>;
  logoutUser: () => void;
}

const MonitoringContext = createContext<MonitoringContextValue | undefined>(undefined);

export const MonitoringProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [monitoringRunning, setMonitoringRunning] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [discoveryProgress, setDiscoveryProgress] = useState<DiscoveryProgressState | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [requireAuth, setRequireAuth] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [meRes, devList, dashRes, alertList] = await Promise.all([
        api.getMe(),
        api.listDevices(),
        api.getDashboard(),
        api.listAlerts({}),
      ]);
      setUser(meRes.user);
      setAuthenticated(meRes.authenticated);
      setRequireAuth(meRes.require_auth);
      setDevices(devList);
      setDashboard(dashRes);
      setMonitoringRunning(dashRes.monitoring.running);
      setAlerts(alertList);
      setBackendError(null);
    } catch (err) {
      setBackendError(err instanceof Error ? err.message : 'Unable to reach monitoring server');
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    monitoringWs.connect();

    const unsubscribe = monitoringWs.subscribe((msg: WsMessage) => {
      if (msg.type === 'ws_state') {
        const data = msg.data as { connected: boolean };
        setWsConnected(data.connected);
      } else if (msg.type === 'connected') {
        const data = msg.data as { monitoring_running?: boolean };
        setWsConnected(true);
        if (typeof data.monitoring_running === 'boolean') {
          setMonitoringRunning(data.monitoring_running);
        }
      } else if (msg.type === 'monitoring_status') {
        const data = msg.data as { running: boolean };
        setMonitoringRunning(data.running);
      } else if (msg.type === 'discovery_progress') {
        const prog = msg.data as DiscoveryProgressState;
        setDiscoveryProgress(prog);
        if (['completed', 'stopped', 'failed'].includes(prog.status)) {
          void refreshAll();
        }
      } else if (msg.type === 'device_updates') {
        // Refresh full dashboard & devices cleanly on live monitoring tick
        void refreshAll();
      }
    });

    const fallbackInterval = window.setInterval(() => {
      void refreshAll();
    }, 15000);

    return () => {
      unsubscribe();
      monitoringWs.disconnect();
      window.clearInterval(fallbackInterval);
    };
  }, [refreshAll]);

  const toggleMonitoring = useCallback(async () => {
    if (monitoringRunning) {
      const res = await api.stopMonitoring();
      setMonitoringRunning(res.running);
    } else {
      const res = await api.startMonitoring();
      setMonitoringRunning(res.running);
    }
    await refreshAll();
  }, [monitoringRunning, refreshAll]);

  const loginUser = useCallback(
    async (username: string, password: string) => {
      const res = await api.login(username, password);
      setAuthToken(res.access_token);
      setUser(res.user);
      setAuthenticated(true);
      await refreshAll();
    },
    [refreshAll]
  );

  const logoutUser = useCallback(() => {
    setAuthToken(null);
    setAuthenticated(false);
    void refreshAll();
  }, [refreshAll]);

  return (
    <MonitoringContext.Provider
      value={{
        devices,
        dashboard,
        alerts,
        wsConnected,
        monitoringRunning,
        lastCycleAt: dashboard?.monitoring?.last_cycle_at ?? null,
        globalSearch,
        setGlobalSearch,
        discoveryProgress,
        user,
        authenticated,
        requireAuth,
        backendError,
        refreshAll,
        toggleMonitoring,
        loginUser,
        logoutUser,
      }}
    >
      {children}
    </MonitoringContext.Provider>
  );
};

export function useMonitoring(): MonitoringContextValue {
  const ctx = useContext(MonitoringContext);
  if (!ctx) {
    throw new Error('useMonitoring must be used within MonitoringProvider');
  }
  return ctx;
}
