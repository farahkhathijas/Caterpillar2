import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { MonitoringProvider } from './context/MonitoringContext';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { AddDevicePage } from './pages/AddDevicePage';
import { DiscoveryPage } from './pages/DiscoveryPage';
import { LiveMonitoringPage } from './pages/LiveMonitoringPage';
import { DeviceDetailsPage } from './pages/DeviceDetailsPage';
import { AlertsPage } from './pages/AlertsPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  return (
    <BrowserRouter>
      <MonitoringProvider>
        <AppShell>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/add-device" element={<AddDevicePage />} />
            <Route path="/discovery" element={<DiscoveryPage />} />
            <Route path="/live-monitoring" element={<LiveMonitoringPage />} />
            <Route path="/devices/:id" element={<DeviceDetailsPage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </AppShell>
      </MonitoringProvider>
    </BrowserRouter>
  );
}

export default App;
