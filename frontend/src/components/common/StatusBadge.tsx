import React from 'react';
import type { DeviceStatusType } from '../../types';

const STATUS_STYLES: Record<
  DeviceStatusType,
  { dot: string; bg: string; text: string; label: string }
> = {
  online: {
    dot: 'bg-[#22C55E]',
    bg: 'bg-[#22C55E]/15 border-[#22C55E]/30',
    text: 'text-[#22C55E]',
    label: 'Online',
  },
  offline: {
    dot: 'bg-[#EF4444]',
    bg: 'bg-[#EF4444]/15 border-[#EF4444]/30',
    text: 'text-[#EF4444]',
    label: 'Offline',
  },
  warning: {
    dot: 'bg-[#F59E0B]',
    bg: 'bg-[#F59E0B]/15 border-[#F59E0B]/30',
    text: 'text-[#F59E0B]',
    label: 'Warning',
  },
  unknown: {
    dot: 'bg-[#A3A3A3]',
    bg: 'bg-[#A3A3A3]/15 border-[#A3A3A3]/30',
    text: 'text-[#A3A3A3]',
    label: 'Unknown',
  },
};

export const StatusBadge: React.FC<{ status?: string | null }> = ({ status }) => {
  const key = (status as DeviceStatusType) || 'unknown';
  const style = STATUS_STYLES[key] ?? STATUS_STYLES.unknown;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${style.bg} ${style.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
};

export function formatValueOrNA(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return 'Not Available';
  }
  return String(value);
}

export function formatTimestamp(ts: string | null | undefined): string {
  if (!ts) return 'Not Available';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Not Available';
  return d.toLocaleString();
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return 'Not Available';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${seconds % 60}s`;
}
