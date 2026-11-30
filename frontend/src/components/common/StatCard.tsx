import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  accent?: 'yellow' | 'green' | 'red' | 'amber' | 'neutral';
}

const ACCENT_CLASSES = {
  yellow: 'text-[#FFCC00] bg-[#FFCC00]/10 border-[#FFCC00]/25',
  green: 'text-[#22C55E] bg-[#22C55E]/10 border-[#22C55E]/25',
  red: 'text-[#EF4444] bg-[#EF4444]/10 border-[#EF4444]/25',
  amber: 'text-[#F59E0B] bg-[#F59E0B]/10 border-[#F59E0B]/25',
  neutral: 'text-white bg-[#292929] border-[#383838]',
};

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  accent = 'yellow',
}) => {
  return (
    <div className="industrial-card p-4 flex items-start justify-between gap-3 hover:border-[#3D3D3D] transition-colors">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wider text-[#A3A3A3] truncate">
          {title}
        </p>
        <p className="mt-2 text-2xl font-bold tracking-tight text-white tabular-nums">
          {value}
        </p>
        {subtitle && (
          <p className="mt-1 text-xs text-[#A3A3A3] truncate">{subtitle}</p>
        )}
      </div>
      <div
        className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${ACCENT_CLASSES[accent]}`}
      >
        <Icon className="w-5 h-5" />
      </div>
    </div>
  );
};
