import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  Cpu,
  History,
  LayoutDashboard,
  PlusCircle,
  Radar,
  Settings,
  X,
} from 'lucide-react';
import { useMonitoring } from '../../context/MonitoringContext';

export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/inventory', label: 'Device Inventory', icon: Cpu },
  { to: '/add-device', label: 'Add Device', icon: PlusCircle },
  { to: '/discovery', label: 'Network Discovery', icon: Radar },
  { to: '/live-monitoring', label: 'Live Monitoring', icon: Activity },
  { to: '/alerts', label: 'Alerts', icon: AlertOctagon },
  { to: '/history', label: 'Device History', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { alerts, monitoringRunning } = useMonitoring();
  const activeAlertsCount = alerts.filter((a) => a.is_active).length;

  const content = (
    <div className="flex flex-col h-full bg-[#171717] border-r border-[#2A2A2A] w-64 select-none">
      {/* Brand Placeholder (Original geometric industrial emblem - no official CAT logo) */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#2A2A2A]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#FFCC00] flex items-center justify-center shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="w-5 h-5 text-[#101010]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
            >
              <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-sm font-extrabold tracking-wider text-white">
              TITAN<span className="text-[#FFCC00]">GRID</span>
            </div>
            <div className="text-[10px] font-medium uppercase tracking-widest text-[#A3A3A3]">
              Industrial Monitor
            </div>
          </div>
        </div>
        <button
          onClick={onCloseMobile}
          className="lg:hidden text-[#A3A3A3] hover:text-white p-1"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isAlerts = item.to === '/alerts';
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={onCloseMobile}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#FFCC00] text-[#101010] font-semibold'
                    : 'text-[#A3A3A3] hover:text-white hover:bg-[#242424]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {isAlerts && activeAlertsCount > 0 && (
                    <span
                      className={`px-2 py-0.5 text-[11px] font-bold rounded-full ${
                        isActive
                          ? 'bg-[#101010] text-[#FFCC00]'
                          : 'bg-[#EF4444]/20 text-[#EF4444]'
                      }`}
                    >
                      {activeAlertsCount}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Engine Status Footer */}
      <div className="p-4 border-t border-[#2A2A2A]">
        <div className="rounded-lg bg-[#202020] border border-[#2E2E2E] p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#A3A3A3] font-medium">ICMP Engine</span>
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                monitoringRunning ? 'text-[#22C55E]' : 'text-[#F59E0B]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  monitoringRunning ? 'bg-[#22C55E] animate-pulse' : 'bg-[#F59E0B]'
                }`}
              />
              {monitoringRunning ? 'ACTIVE' : 'PAUSED'}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-[#A3A3A3] leading-snug">
            Agentless network reachability monitor. Ping confirms connectivity only.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0">{content}</aside>

      {/* Mobile / Tablet Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
