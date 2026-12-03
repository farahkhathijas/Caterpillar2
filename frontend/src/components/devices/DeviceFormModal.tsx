import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { Device, DeviceCreatePayload } from '../../types';

const DEVICE_TYPES = [
  'CNC Controller',
  'PLC',
  'Torque Tool',
  'Weld Controller',
  'Industrial Gateway',
  'Sensor Node',
  'Network Switch',
  'Workstation',
  'Diagnostic Interface',
  'Other',
];

interface DeviceFormProps {
  initialDevice?: Device | null;
  prefill?: Partial<DeviceCreatePayload>;
  submitLabel: string;
  onSubmit: (payload: DeviceCreatePayload) => Promise<void>;
  onCancel?: () => void;
  isModal?: boolean;
}

export const DeviceForm: React.FC<DeviceFormProps> = ({
  initialDevice,
  prefill,
  submitLabel,
  onSubmit,
  onCancel,
  isModal = false,
}) => {
  const [form, setForm] = useState<DeviceCreatePayload>({
    device_name: '',
    device_type: 'PLC',
    asset_id: '',
    manufacturer: '',
    model_number: '',
    serial_number: '',
    ip_address: '',
    mac_address: '',
    hostname: '',
    location: '',
    department: '',
    description: '',
    monitoring_enabled: true,
    discovery_source: 'manual',
    snmp_enabled: false,
    snmp_port: 161,
    snmp_username: '',
    snmp_auth_protocol: 'SHA',
    snmp_auth_password: '',
    snmp_priv_protocol: 'AES',
    snmp_priv_password: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prefillKey = prefill ? JSON.stringify(prefill) : '';

  useEffect(() => {
    if (initialDevice) {
      setForm({
        device_name: initialDevice.device_name,
        device_type: initialDevice.device_type,
        asset_id: initialDevice.asset_id || '',
        manufacturer: initialDevice.manufacturer || '',
        model_number: initialDevice.model_number || '',
        serial_number: initialDevice.serial_number || '',
        ip_address: initialDevice.ip_address,
        mac_address: initialDevice.mac_address || '',
        hostname: initialDevice.hostname || '',
        location: initialDevice.location || '',
        department: initialDevice.department || '',
        description: initialDevice.description || '',
        monitoring_enabled: initialDevice.monitoring_enabled,
        discovery_source: initialDevice.discovery_source,
        snmp_enabled: initialDevice.snmp_enabled,
        snmp_port: initialDevice.snmp_port || 161,
        snmp_username: initialDevice.snmp_username || '',
        snmp_auth_protocol: initialDevice.snmp_auth_protocol || 'SHA',
        snmp_auth_password: '',
        snmp_priv_protocol: initialDevice.snmp_priv_protocol || 'AES',
        snmp_priv_password: '',
      });
    } else if (prefill) {
      setForm((prev) => ({
        ...prev,
        ...prefill,
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDevice, prefillKey]);

  const validateClientSide = (): string | null => {
    if (!form.device_name.trim()) return 'Device Name is required.';
    if (!form.device_type.trim()) return 'Device Type is required.';
    const ip = form.ip_address.trim();
    const ipv4Regex =
      /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
    if (!ipv4Regex.test(ip) && !ip.includes(':')) {
      return 'Please enter a valid IPv4 or IPv6 address.';
    }
    if (form.mac_address && form.mac_address.trim()) {
      const macRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^[0-9A-Fa-f]{12}$/;
      if (!macRegex.test(form.mac_address.trim())) {
        return 'Invalid MAC address format (expected AA:BB:CC:DD:EE:FF).';
      }
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateClientSide();
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload: DeviceCreatePayload = {
        ...form,
        asset_id: form.asset_id?.trim() || null,
        manufacturer: form.manufacturer?.trim() || null,
        model_number: form.model_number?.trim() || null,
        serial_number: form.serial_number?.trim() || null,
        mac_address: form.mac_address?.trim() || null,
        hostname: form.hostname?.trim() || null,
        location: form.location?.trim() || null,
        department: form.department?.trim() || null,
        description: form.description?.trim() || null,
        snmp_username: form.snmp_username?.trim() || null,
        snmp_auth_password: form.snmp_auth_password || undefined,
        snmp_priv_password: form.snmp_priv_password || undefined,
      };
      await onSubmit(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save device.');
    } finally {
      setSubmitting(false);
    }
  };

  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Device Name <span className="text-[#FFCC00]">*</span>
          </label>
          <input
            type="text"
            required
            value={form.device_name}
            onChange={(e) => setForm({ ...form, device_name: e.target.value })}
            placeholder="e.g., Bay 4 Torque Controller"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Device Type <span className="text-[#FFCC00]">*</span>
          </label>
          <select
            value={form.device_type}
            onChange={(e) => setForm({ ...form, device_type: e.target.value })}
            className="industrial-input w-full px-3 py-2 text-sm"
          >
            {DEVICE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Asset ID
          </label>
          <input
            type="text"
            value={form.asset_id || ''}
            onChange={(e) => setForm({ ...form, asset_id: e.target.value })}
            placeholder="e.g., ASSET-CNC-014"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            IP Address <span className="text-[#FFCC00]">*</span>
          </label>
          <input
            type="text"
            required
            value={form.ip_address}
            onChange={(e) => setForm({ ...form, ip_address: e.target.value })}
            placeholder="e.g., 192.168.0.50"
            className="industrial-input w-full px-3 py-2 text-sm font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            MAC Address
          </label>
          <input
            type="text"
            value={form.mac_address || ''}
            onChange={(e) => setForm({ ...form, mac_address: e.target.value })}
            placeholder="AA:BB:CC:DD:EE:FF"
            className="industrial-input w-full px-3 py-2 text-sm font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Hostname
          </label>
          <input
            type="text"
            value={form.hostname || ''}
            onChange={(e) => setForm({ ...form, hostname: e.target.value })}
            placeholder="Optional DNS/NetBIOS name"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Manufacturer
          </label>
          <input
            type="text"
            value={form.manufacturer || ''}
            onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
            placeholder="Leave blank if unknown"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Model Number
          </label>
          <input
            type="text"
            value={form.model_number || ''}
            onChange={(e) => setForm({ ...form, model_number: e.target.value })}
            placeholder="e.g., S7-1500"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Serial Number
          </label>
          <input
            type="text"
            value={form.serial_number || ''}
            onChange={(e) => setForm({ ...form, serial_number: e.target.value })}
            placeholder="Hardware serial"
            className="industrial-input w-full px-3 py-2 text-sm font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Location
          </label>
          <input
            type="text"
            value={form.location || ''}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="e.g., Plant A - Assembly Line 2"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
            Department
          </label>
          <input
            type="text"
            value={form.department || ''}
            onChange={(e) => setForm({ ...form, department: e.target.value })}
            placeholder="e.g., Powertrain Assembly"
            className="industrial-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div className="flex items-end pb-1">
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.monitoring_enabled}
              onChange={(e) =>
                setForm({ ...form, monitoring_enabled: e.target.checked })
              }
              className="w-4 h-4 accent-[#FFCC00] rounded"
            />
            <span className="text-sm font-medium text-white">
              Enable Live ICMP Monitoring
            </span>
          </label>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#A3A3A3] mb-1.5">
          Description / Operational Notes
        </label>
        <textarea
          rows={2}
          value={form.description || ''}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Notes on machine connectivity, network port, or maintenance contact..."
          className="industrial-input w-full px-3 py-2 text-sm"
        />
      </div>

      {/* SNMPv3 Configuration Section */}
      <div className="rounded-lg bg-[#181818] border border-[#2E2E2E] p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#FFCC00]" />
            <span className="text-sm font-semibold text-white">
              SNMPv3 Telemetry (Optional)
            </span>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-[#A3A3A3]">
            <input
              type="checkbox"
              checked={form.snmp_enabled}
              onChange={(e) => setForm({ ...form, snmp_enabled: e.target.checked })}
              className="w-4 h-4 accent-[#FFCC00]"
            />
            Enable SNMPv3 Retrieval
          </label>
        </div>

        {form.snmp_enabled && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">SNMPv3 Username</label>
              <input
                type="text"
                value={form.snmp_username || ''}
                onChange={(e) => setForm({ ...form, snmp_username: e.target.value })}
                className="industrial-input w-full px-3 py-1.5 text-sm"
                placeholder="usm_monitor"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">Auth Protocol</label>
              <select
                value={form.snmp_auth_protocol || 'SHA'}
                onChange={(e) => setForm({ ...form, snmp_auth_protocol: e.target.value })}
                className="industrial-input w-full px-3 py-1.5 text-sm"
              >
                <option value="SHA">SHA</option>
                <option value="SHA256">SHA256</option>
                <option value="MD5">MD5</option>
                <option value="NONE">NONE</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">
                Auth Passphrase {initialDevice?.has_snmp_credentials ? '(unchanged if blank)' : ''}
              </label>
              <input
                type="password"
                value={form.snmp_auth_password || ''}
                onChange={(e) => setForm({ ...form, snmp_auth_password: e.target.value })}
                className="industrial-input w-full px-3 py-1.5 text-sm"
                placeholder="Encrypted at rest"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">Privacy Protocol</label>
              <select
                value={form.snmp_priv_protocol || 'AES'}
                onChange={(e) => setForm({ ...form, snmp_priv_protocol: e.target.value })}
                className="industrial-input w-full px-3 py-1.5 text-sm"
              >
                <option value="AES">AES-128</option>
                <option value="AES256">AES-256</option>
                <option value="DES">DES</option>
                <option value="NONE">NONE</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">
                Privacy Passphrase {initialDevice?.has_snmp_credentials ? '(unchanged if blank)' : ''}
              </label>
              <input
                type="password"
                value={form.snmp_priv_password || ''}
                onChange={(e) => setForm({ ...form, snmp_priv_password: e.target.value })}
                className="industrial-input w-full px-3 py-1.5 text-sm"
                placeholder="Encrypted at rest"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">UDP Port</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={form.snmp_port || 161}
                onChange={(e) =>
                  setForm({ ...form, snmp_port: Number(e.target.value) || 161 })
                }
                className="industrial-input w-full px-3 py-1.5 text-sm font-mono"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 pt-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="industrial-btn-secondary px-4 py-2 text-sm"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="industrial-btn-primary px-5 py-2 text-sm disabled:opacity-50"
        >
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );

  if (!isModal) return formContent;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
      <div className="industrial-card w-full max-w-4xl p-6 my-8 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#2E2E2E]">
          <h3 className="text-lg font-bold text-white">{submitLabel}</h3>
          {onCancel && (
            <button onClick={onCancel} className="text-[#A3A3A3] hover:text-white p-1">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        {formContent}
      </div>
    </div>
  );
};
