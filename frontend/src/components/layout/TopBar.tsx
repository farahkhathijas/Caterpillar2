import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Clock,
  LogIn,
  LogOut,
  Menu,
  Radio,
  Search,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useMonitoring } from '../../context/MonitoringContext';

interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobileMenu }) => {
  const navigate = useNavigate();
  const {
    alerts,
    wsConnected,
    monitoringRunning,
    globalSearch,
    setGlobalSearch,
    user,
    authenticated,
    loginUser,
    logoutUser,
  } = useMonitoring();

  const [now, setNow] = useState(() => new Date());
  const [notifOpen, setNotifOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginErr, setLoginErr] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const unackAlerts = alerts.filter((a) => !a.acknowledged).slice(0, 6);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigate('/inventory');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr(null);
    try {
      await loginUser(username, password);
      setLoginOpen(false);
      setUsername('');
      setPassword('');
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Sign-in failed');
    }
  };

  return (
    <header className="h-16 bg-[#171717] border-b border-[#2A2A2A] px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
      {/* Left: Mobile menu + Global Search */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-lg bg-[#202020] border border-[#2E2E2E] text-white hover:border-[#FFCC00]"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#A3A3A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search devices by name, IP, MAC, asset ID..."
            className="industrial-input w-full pl-9 pr-3 py-1.5 text-sm placeholder:text-[#737373]"
          />
        </form>
      </div>

      {/* Right: Status, Clock, Notifications, Profile */}
      <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
        {/* Monitoring & WebSocket Status */}
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#202020] border border-[#2E2E2E] text-xs">
          <Radio
            className={`w-3.5 h-3.5 ${
              monitoringRunning ? 'text-[#22C55E] animate-pulse' : 'text-[#F59E0B]'
            }`}
          />
          <span className="font-semibold text-white">
            {monitoringRunning ? 'Monitoring Active' : 'Monitoring Paused'}
          </span>
          <span className="text-[#404040]">|</span>
          {wsConnected ? (
            <span className="inline-flex items-center gap-1 text-[#22C55E]">
              <Wifi className="w-3.5 h-3.5" />
              Live
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#F59E0B]">
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </span>
          )}
        </div>

        {/* Date & Time */}
        <div className="hidden xl:flex items-center gap-2 text-xs text-[#A3A3A3] font-mono bg-[#202020] border border-[#2E2E2E] px-3 py-1.5 rounded-lg">
          <Clock className="w-3.5 h-3.5 text-[#FFCC00]" />
          <span>{now.toLocaleDateString()} {now.toLocaleTimeString()}</span>
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => setNotifOpen((v) => !v)}
            className="relative p-2 rounded-lg bg-[#202020] border border-[#2E2E2E] text-[#A3A3A3] hover:text-white hover:border-[#3D3D3D]"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unackAlerts.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#FFCC00] text-[#101010] text-[10px] font-bold flex items-center justify-center">
                {unackAlerts.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 industrial-card shadow-xl z-50 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#2E2E2E] flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-white">
                  Recent Alerts
                </span>
                <button
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('/alerts');
                  }}
                  className="text-xs text-[#FFCC00] hover:underline"
                >
                  View All
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#2A2A2A]">
                {unackAlerts.length === 0 ? (
                  <p className="p-4 text-xs text-[#A3A3A3] text-center">
                    No unacknowledged alerts.
                  </p>
                ) : (
                  unackAlerts.map((alert) => (
                    <div key={alert.id} className="p-3 hover:bg-[#262626]">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[11px] font-semibold uppercase ${
                            alert.severity === 'critical'
                              ? 'text-[#EF4444]'
                              : alert.severity === 'warning'
                              ? 'text-[#F59E0B]'
                              : 'text-[#22C55E]'
                          }`}
                        >
                          {alert.severity}
                        </span>
                        <span className="text-[11px] text-[#A3A3A3]">
                          {new Date(alert.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-white truncate">
                        {alert.title}
                      </p>
                      <p className="text-[11px] text-[#A3A3A3] line-clamp-2">
                        {alert.description}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile */}
        <div className="flex items-center gap-2">
          <div className="hidden sm:flex flex-col items-end leading-tight">
            <span className="text-xs font-semibold text-white">
              {user?.full_name || 'Control Room Operator'}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#FFCC00]">
              {user?.role || 'operator'}
            </span>
          </div>
          {authenticated ? (
            <button
              onClick={logoutUser}
              title="Sign out"
              className="p-2 rounded-lg bg-[#202020] border border-[#2E2E2E] text-[#A3A3A3] hover:text-white hover:border-[#3D3D3D]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={() => setLoginOpen(true)}
              title="Operator Sign In"
              className="p-2 rounded-lg bg-[#202020] border border-[#2E2E2E] text-[#FFCC00] hover:border-[#FFCC00]"
            >
              <User className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Operator Login Modal (never prefilled with hardcoded credentials) */}
      {loginOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="industrial-card w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <LogIn className="w-4 h-4 text-[#FFCC00]" />
                <h3 className="text-base font-semibold text-white">Operator Sign In</h3>
              </div>
              <button
                onClick={() => setLoginOpen(false)}
                className="text-[#A3A3A3] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#A3A3A3] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="industrial-input w-full px-3 py-2 text-sm"
                  placeholder="Enter operator username"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A3A3A3] mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="industrial-input w-full px-3 py-2 text-sm"
                  placeholder="Enter password"
                />
              </div>
              {loginErr && <p className="text-xs text-[#EF4444]">{loginErr}</p>}
              <button type="submit" className="industrial-btn-primary w-full py-2 text-sm">
                Authenticate
              </button>
            </form>
          </div>
        </div>
      )}
    </header>
  );
};
