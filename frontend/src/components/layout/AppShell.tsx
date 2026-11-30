import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Activity, AlertOctagon, Cpu, LayoutDashboard, Radar } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useMonitoring } from '../../context/MonitoringContext';

const MOBILE_TABS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/inventory', label: 'Devices', icon: Cpu },
  { to: '/discovery', label: 'Discover', icon: Radar },
  { to: '/live-monitoring', label: 'Live', icon: Activity },
  { to: '/alerts', label: 'Alerts', icon: AlertOctagon },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { backendError, refreshAll } = useMonitoring();

  return (
    <div className="min-h-screen flex bg-[#101010] text-white">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar onOpenMobileMenu={() => setMobileOpen(true)} />

        {backendError && (
          <div className="bg-[#EF4444]/15 border-b border-[#EF4444]/30 px-4 py-2 text-xs text-[#FCA5A5] flex items-center justify-between gap-3">
            <span>
              Backend connection error: {backendError}. Verify server URL in Settings.
            </span>
            <button
              onClick={() => void refreshAll()}
              className="px-2.5 py-1 rounded bg-[#EF4444]/25 hover:bg-[#EF4444]/40 text-white font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-4 lg:p-6 pb-20 lg:pb-6">
          <div className="max-w-[1600px] mx-auto">{children}</div>
        </main>

        {/* Touch-friendly Mobile Bottom Navigation (Capacitor Android ready) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#171717] border-t border-[#2A2A2A] flex items-center justify-around h-16 px-1">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium ${
                    isActive ? 'text-[#FFCC00]' : 'text-[#A3A3A3]'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span>{tab.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
