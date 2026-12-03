import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Play,
  PlusCircle,
  Radar,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { api } from '../services/api';
import { useMonitoring } from '../context/MonitoringContext';
import type {
  DeviceCreatePayload,
  DiscoveredHost,
  DiscoveryLog,
  LocalSubnet,
} from '../types';
import { formatTimestamp, formatValueOrNA } from '../components/common/StatusBadge';
import { DeviceForm } from '../components/devices/DeviceFormModal';

function inferDeviceType(host: DiscoveredHost): string {
  const role = (host.network_role || '').toLowerCase();
  const sys = (host.sys_descr || '').toLowerCase();
  if (role.includes('gateway')) return 'Industrial Gateway';
  if (sys.includes('switch')) return 'Network Switch';
  if (
    sys.includes('windows') ||
    role.includes('local host') ||
    host.discovery_methods.includes('WMI')
  ) {
    return 'Workstation';
  }
  return 'Other';
}

export const DiscoveryPage: React.FC = () => {
  const { discoveryProgress, refreshAll } = useMonitoring();
  const [subnets, setSubnets] = useState<LocalSubnet[]>([]);
  const [cidr, setCidr] = useState('192.168.0.0/24');
  const [authorizedConfirmed, setAuthorizedConfirmed] = useState(false);
  const [useArp, setUseArp] = useState(true);
  const [useIcmp, setUseIcmp] = useState(true);
  const [useSsdp, setUseSsdp] = useState(true);
  const [useHttpProbe, setUseHttpProbe] = useState(true);
  const [useSnmp, setUseSnmp] = useState(false);
  const [useWmi, setUseWmi] = useState(false);
  const [wmiEnabledInSettings, setWmiEnabledInSettings] = useState<boolean | null>(null);
  const [snmpCommunity, setSnmpCommunity] = useState('public');
  const [snmpUsername, setSnmpUsername] = useState('');
  const [snmpAuthProto, setSnmpAuthProto] = useState('SHA');
  const [snmpAuthPw, setSnmpAuthPw] = useState('');
  const [snmpPrivProto, setSnmpPrivProto] = useState('AES');
  const [snmpPrivPw, setSnmpPrivPw] = useState('');
  const [latestScan, setLatestScan] = useState<DiscoveryLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [registeringAll, setRegisteringAll] = useState(false);
  const [registerHost, setRegisterHost] = useState<DiscoveredHost | null>(null);

  const loadDiscoveryState = async () => {
    try {
      const [localList, results, settings] = await Promise.all([
        api.getLocalSubnets(),
        api.getDiscoveryResults(),
        api.getSettings().catch(() => null),
      ]);
      setSubnets(localList);
      if (localList.length > 0 && !latestScan) {
        const firstAuth = localList.find((s) => s.authorized) || localList[0];
        setCidr(firstAuth.cidr);
      }
      if (settings) {
        setWmiEnabledInSettings(settings.enable_wmi_discovery);
      }
      setLatestScan(results);
    } catch {
      // handled by context banner
    }
  };

  useEffect(() => {
    void loadDiscoveryState();
  }, []);

  useEffect(() => {
    if (
      discoveryProgress &&
      ['completed', 'stopped', 'failed'].includes(discoveryProgress.status)
    ) {
      void api.getDiscoveryResults(discoveryProgress.scan_id).then(setLatestScan);
      void refreshAll();
    }
  }, [discoveryProgress?.status, discoveryProgress?.scan_id]);

  useEffect(() => {
    if (latestScan?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void api.getDiscoveryResults(latestScan.scan_id).then((res) => {
        if (res) {
          setLatestScan(res);
          if (res.status !== 'running') {
            void refreshAll();
          }
        }
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [latestScan?.status, latestScan?.scan_id]);

  const isRunning =
    discoveryProgress?.status === 'running' || latestScan?.status === 'running';

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStarting(true);
    try {
      const res = await api.startDiscovery({
        cidr,
        authorized_confirmed: authorizedConfirmed,
        use_arp: useArp,
        use_icmp: useIcmp,
        use_ssdp: useSsdp,
        use_http_probe: useHttpProbe,
        use_snmp: useSnmp,
        use_wmi: useWmi,
        snmp_community: useSnmp && !snmpUsername.trim() ? snmpCommunity.trim() || 'public' : undefined,
        snmp_username: useSnmp && snmpUsername.trim() ? snmpUsername.trim() : undefined,
        snmp_auth_protocol: useSnmp && snmpUsername.trim() ? snmpAuthProto : undefined,
        snmp_auth_password: useSnmp && snmpUsername.trim() ? snmpAuthPw : undefined,
        snmp_priv_protocol: useSnmp && snmpUsername.trim() ? snmpPrivProto : undefined,
        snmp_priv_password: useSnmp && snmpUsername.trim() ? snmpPrivPw : undefined,
      });
      setLatestScan(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start discovery scan');
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    await api.stopDiscovery();
    const res = await api.getDiscoveryResults();
    setLatestScan(res);
  };

  const handleRegisterDiscovered = async (payload: DeviceCreatePayload) => {
    await api.registerDevice({
      ...payload,
      discovery_source: 'network_discovery',
    });
    setRegisterHost(null);
    await loadDiscoveryState();
    await refreshAll();
  };

  const handleRegisterAllUnregistered = async () => {
    if (!latestScan) return;
    setError(null);
    setNotice(null);
    setRegisteringAll(true);
    try {
      const res = await api.registerDiscoveredHosts({ scan_id: latestScan.scan_id });
      await loadDiscoveryState();
      await refreshAll();
      setNotice(
        res.registered_count > 0
          ? `Registered ${res.registered_count} host${
              res.registered_count === 1 ? '' : 's'
            } and completed initial live ping check.`
          : 'All discovered hosts are already registered.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register discovered hosts.');
    } finally {
      setRegisteringAll(false);
    }
  };

  const registerPrefill = useMemo<Partial<DeviceCreatePayload> | undefined>(() => {
    if (!registerHost) return undefined;
    return {
      device_name:
        registerHost.hostname ||
        (registerHost.manufacturer && registerHost.model_number
          ? `${registerHost.manufacturer} ${registerHost.model_number}`
          : `${registerHost.manufacturer || registerHost.network_role || 'Network Host'} (${registerHost.ip_address})`),
      device_type: inferDeviceType(registerHost),
      ip_address: registerHost.ip_address,
      mac_address: registerHost.mac_address || '',
      hostname: registerHost.hostname || '',
      manufacturer: registerHost.manufacturer || '',
      model_number: registerHost.model_number || '',
      serial_number: registerHost.serial_number || '',
      description: registerHost.sys_descr || '',
      sys_descr: registerHost.sys_descr || '',
      discovery_source: 'network_discovery',
      monitoring_enabled: true,
    };
  }, [registerHost]);

  const hosts = latestScan?.results_json || [];
  const unregisteredCount = hosts.filter((h) => !h.already_registered).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Agentless Network Discovery</h1>
        <p className="text-sm text-[#A3A3A3] mt-0.5">
          Scan explicitly authorized local subnets using ARP, ICMP, DNS/mDNS/LLMNR/NetBIOS, UPnP/SSDP,
          SNMPv2c/v3, HTTP/TLS, and optional Windows WMI. Missing metadata is reported as Not Available.
        </p>
      </div>

      {/* Discovery Configuration Card */}
      <form onSubmit={handleStart} className="industrial-card p-5 space-y-5">
        <div className="flex items-start gap-3 p-3 rounded-lg bg-[#FFCC00]/10 border border-[#FFCC00]/25 text-xs text-[#FDE68A]">
          <ShieldAlert className="w-4 h-4 text-[#FFCC00] shrink-0 mt-0.5" />
          <div>
            <strong>Authorization & Accuracy Notice:</strong> Only scan networks explicitly
            authorized by the facility operator. Discovered IP hosts are not assumed to be
            industrial tools until reviewed and classified by an operator.
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="space-y-3">
            <label className="block text-xs font-medium text-[#A3A3A3]">
              Target Authorized Subnet (CIDR)
            </label>
            <input
              type="text"
              required
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              placeholder="192.168.0.0/24"
              className="industrial-input w-full px-3 py-2 text-sm font-mono"
            />
            {subnets.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] text-[#A3A3A3]">Detected Local Interfaces:</p>
                <div className="flex flex-wrap gap-1.5">
                  {subnets.map((sub) => (
                    <button
                      key={`${sub.interface}-${sub.cidr}`}
                      type="button"
                      onClick={() => setCidr(sub.cidr)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                        cidr === sub.cidr
                          ? 'bg-[#FFCC00]/20 border-[#FFCC00] text-[#FFCC00]'
                          : 'bg-[#292929] border-[#383838] text-[#A3A3A3] hover:text-white'
                      }`}
                    >
                      {sub.interface}: {sub.cidr} {sub.authorized ? '' : '(Unauthorized)'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-[#A3A3A3]">
              Discovery Protocols
            </span>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useArp}
                  onChange={(e) => setUseArp(e.target.checked)}
                  className="accent-[#FFCC00]"
                />
                <span>ARP + Local NIC</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useIcmp}
                  onChange={(e) => setUseIcmp(e.target.checked)}
                  className="accent-[#FFCC00]"
                />
                <span>ICMP + Names</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useSsdp}
                  onChange={(e) => setUseSsdp(e.target.checked)}
                  className="accent-[#FFCC00]"
                />
                <span>UPnP / SSDP</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useHttpProbe}
                  onChange={(e) => setUseHttpProbe(e.target.checked)}
                  className="accent-[#FFCC00]"
                />
                <span>HTTP / TLS Info</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useSnmp}
                  onChange={(e) => setUseSnmp(e.target.checked)}
                  className="accent-[#FFCC00]"
                />
                <span>SNMP Probe</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWmi}
                  onChange={(e) => setUseWmi(e.target.checked)}
                  className="accent-[#FFCC00]"
                />
                <span>Windows WMI</span>
              </label>
            </div>
            {useWmi && wmiEnabledInSettings === false && (
              <p className="text-[11px] text-[#F59E0B]">
                Remote Windows WMI is disabled in{' '}
                <Link to="/settings" className="underline text-[#FFCC00]">
                  Settings
                </Link>
                . Local host hardware details are still collected automatically.
              </p>
            )}
          </div>

          <div className="flex flex-col justify-between gap-4">
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#181818] border border-[#2E2E2E] cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={authorizedConfirmed}
                onChange={(e) => setAuthorizedConfirmed(e.target.checked)}
                className="mt-0.5 accent-[#FFCC00]"
              />
              <span className="text-[#D4D4D4]">
                I confirm that <span className="font-mono text-[#FFCC00]">{cidr}</span> is an
                authorized local network permitted for agentless discovery.
              </span>
            </label>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={isRunning || starting}
                className="industrial-btn-primary flex-1 py-2.5 px-4 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Play className="w-4 h-4" />
                {isRunning ? 'Scan Running...' : 'Start Discovery'}
              </button>
              {isRunning && (
                <button
                  type="button"
                  onClick={() => void handleStop()}
                  className="px-4 py-2.5 rounded-lg bg-[#EF4444] hover:bg-[#DC2626] text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Square className="w-4 h-4" />
                  Stop
                </button>
              )}
            </div>
          </div>
        </div>

        {useSnmp && (
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 pt-3 border-t border-[#2E2E2E]">
            <input
              type="text"
              value={snmpCommunity}
              onChange={(e) => setSnmpCommunity(e.target.value)}
              placeholder="SNMPv2c Community (default: public)"
              className="industrial-input px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={snmpUsername}
              onChange={(e) => setSnmpUsername(e.target.value)}
              placeholder="SNMPv3 Username (optional)"
              className="industrial-input px-3 py-1.5 text-xs"
            />
            <select
              value={snmpAuthProto}
              onChange={(e) => setSnmpAuthProto(e.target.value)}
              className="industrial-input px-3 py-1.5 text-xs"
            >
              <option value="SHA">Auth: SHA</option>
              <option value="SHA256">Auth: SHA256</option>
              <option value="MD5">Auth: MD5</option>
              <option value="NONE">Auth: NONE</option>
            </select>
            <input
              type="password"
              value={snmpAuthPw}
              onChange={(e) => setSnmpAuthPw(e.target.value)}
              placeholder="Auth Passphrase"
              className="industrial-input px-3 py-1.5 text-xs"
            />
            <select
              value={snmpPrivProto}
              onChange={(e) => setSnmpPrivProto(e.target.value)}
              className="industrial-input px-3 py-1.5 text-xs"
            >
              <option value="AES">Priv: AES-128</option>
              <option value="AES256">Priv: AES-256</option>
              <option value="DES">Priv: DES</option>
              <option value="NONE">Priv: NONE</option>
            </select>
            <input
              type="password"
              value={snmpPrivPw}
              onChange={(e) => setSnmpPrivPw(e.target.value)}
              placeholder="Privacy Passphrase"
              className="industrial-input px-3 py-1.5 text-xs"
            />
          </div>
        )}
      </form>

      {/* Progress Banner */}
      {(discoveryProgress || latestScan) && (
        <div className="industrial-card p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Radar
                className={`w-5 h-5 text-[#FFCC00] ${isRunning ? 'animate-spin' : ''}`}
              />
              <div>
                <p className="font-semibold text-white">
                  Scan {discoveryProgress?.scan_id || latestScan?.scan_id} —{' '}
                  <span className="uppercase text-[#FFCC00]">
                    {discoveryProgress?.status || latestScan?.status}
                  </span>
                </p>
                <p className="text-[#A3A3A3]">
                  Target: {discoveryProgress?.target_cidr || latestScan?.target_cidr} • Methods:{' '}
                  {latestScan?.methods_used || 'ARP,ICMP'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-6 font-mono">
              <div>
                <span className="text-[#A3A3A3]">Scanned: </span>
                <span className="text-white font-bold">
                  {discoveryProgress?.scanned ?? latestScan?.hosts_scanned ?? 0}
                  {discoveryProgress?.total ? ` / ${discoveryProgress.total}` : ''}
                </span>
              </div>
              <div>
                <span className="text-[#A3A3A3]">Discovered: </span>
                <span className="text-[#22C55E] font-bold">
                  {discoveryProgress?.discovered ?? latestScan?.hosts_discovered ?? 0}
                </span>
              </div>
              <div className="hidden sm:block text-[#A3A3A3]">
                Started: {formatTimestamp(latestScan?.started_at)}
              </div>
            </div>
          </div>
          {(discoveryProgress?.error || latestScan?.error_message) && (
            <div className="p-2.5 rounded bg-[#EF4444]/15 border border-[#EF4444]/30 text-[#FCA5A5]">
              Scan error: {discoveryProgress?.error || latestScan?.error_message}
            </div>
          )}
        </div>
      )}

      {/* Discovered Hosts Table */}
      <div className="industrial-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2E2E2E] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Discovered Network Hosts ({hosts.length})
            </h2>
            <span className="text-xs text-[#A3A3A3]">
              Registered devices are synced automatically on scan completion
            </span>
          </div>
          {unregisteredCount > 0 && (
            <button
              onClick={() => void handleRegisterAllUnregistered()}
              disabled={registeringAll}
              className="industrial-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              {registeringAll
                ? 'Registering...'
                : `Register & Monitor All (${unregisteredCount})`}
            </button>
          )}
        </div>
        {notice && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/35 text-xs text-[#86EFAC] flex items-center justify-between gap-3">
            <span>{notice}</span>
            <Link to="/" className="text-[#FFCC00] font-semibold hover:underline shrink-0">
              View Dashboard →
            </Link>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#181818] text-[#A3A3A3] uppercase tracking-wider border-b border-[#2E2E2E]">
              <tr>
                <th className="px-4 py-3">IP Address</th>
                <th className="px-4 py-3">MAC Address</th>
                <th className="px-4 py-3">Hostname</th>
                <th className="px-4 py-3">Manufacturer</th>
                <th className="px-4 py-3">Model & Serial</th>
                <th className="px-4 py-3">System / OS Details</th>
                <th className="px-4 py-3">Methods</th>
                <th className="px-4 py-3">Ping</th>
                <th className="px-4 py-3 text-right">Registration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A2A2A]">
              {hosts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#A3A3A3]">
                    No discovered hosts in the latest scan. Enter an authorized subnet above and click Start Discovery.
                  </td>
                </tr>
              ) : (
                hosts.map((host) => (
                  <tr key={host.ip_address} className="hover:bg-[#262626] align-top">
                    <td className="px-4 py-3 font-mono font-semibold text-white">
                      <div>{host.ip_address}</div>
                      {host.network_role && (
                        <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-[#FFCC00]/15 border border-[#FFCC00]/30 text-[10px] font-sans text-[#FFCC00]">
                          {host.network_role}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                      <div>{formatValueOrNA(host.mac_address)}</div>
                      {host.mac_type === 'randomized' && (
                        <div className="text-[10px] font-sans text-[#F59E0B] mt-0.5">
                          Randomized / Private MAC
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-white font-mono">
                      {formatValueOrNA(host.hostname)}
                    </td>
                    <td className="px-4 py-3 text-[#D4D4D4]">
                      <div>{formatValueOrNA(host.manufacturer)}</div>
                      {!host.manufacturer && host.mac_type === 'randomized' && (
                        <div className="text-[10px] text-[#737373] mt-0.5">
                          No IEEE OUI (privacy MAC)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[#D4D4D4]">
                      <div>{formatValueOrNA(host.model_number)}</div>
                      {host.serial_number && (
                        <div className="text-[10px] font-mono text-[#A3A3A3] mt-0.5">
                          S/N: {host.serial_number}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[#A3A3A3] max-w-xs">
                      <div className="line-clamp-2" title={host.sys_descr || undefined}>
                        {formatValueOrNA(host.sys_descr)}
                      </div>
                      {host.wmi_status === 'disabled_in_settings' && (
                        <div className="text-[10px] text-[#F59E0B] mt-0.5">
                          WMI disabled in Settings
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1 max-w-[170px]">
                        {host.discovery_methods.map((m) => (
                          <span
                            key={m}
                            className="px-1.5 py-0.5 rounded bg-[#292929] border border-[#383838] text-[10px] text-[#FFCC00]"
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-white whitespace-nowrap">
                      {host.response_time_ms != null ? `${host.response_time_ms} ms` : 'Not Available'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {host.already_registered ? (
                        <Link
                          to={`/devices/${host.registered_device_id}`}
                          className="inline-flex items-center gap-1 text-[#22C55E] font-semibold hover:underline"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Registered
                        </Link>
                      ) : (
                        <button
                          onClick={() => setRegisterHost(host)}
                          className="industrial-btn-primary px-3 py-1 text-xs inline-flex items-center gap-1"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          Register
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {registerHost && (
        <DeviceForm
          isModal
          submitLabel={`Register ${registerHost.ip_address}`}
          prefill={registerPrefill}
          onSubmit={handleRegisterDiscovered}
          onCancel={() => setRegisterHost(null)}
        />
      )}
    </div>
  );
};
