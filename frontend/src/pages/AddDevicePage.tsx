import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PlusCircle } from 'lucide-react';
import { DeviceForm } from '../components/devices/DeviceFormModal';
import { api } from '../services/api';
import { useMonitoring } from '../context/MonitoringContext';
import type { DeviceCreatePayload } from '../types';

export const AddDevicePage: React.FC = () => {
  const navigate = useNavigate();
  const { refreshAll } = useMonitoring();

  const handleSubmit = async (payload: DeviceCreatePayload) => {
    const created = await api.registerDevice(payload);
    await refreshAll();
    navigate(`/devices/${created.id}`);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#FFCC00]/15 border border-[#FFCC00]/30 flex items-center justify-center text-[#FFCC00]">
          <PlusCircle className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Register Industrial Device</h1>
          <p className="text-sm text-[#A3A3A3]">
            Add a controller, tool, gateway, or workstation to PostgreSQL and begin live ICMP monitoring.
          </p>
        </div>
      </div>

      <div className="industrial-card p-6">
        <DeviceForm
          submitLabel="Register & Start Monitoring"
          onSubmit={handleSubmit}
          onCancel={() => navigate('/inventory')}
        />
      </div>
    </div>
  );
};
