import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { api } from '../services/api';
import InstallPWA from './InstallPWA';
import './InstallPWA.css';
import {
  LayoutDashboard, Building2, Users, BarChart3, Settings2,
  Radio, ShieldAlert, Trash2, RefreshCw, Download, Search,
  ChevronDown, ChevronRight, X, Check, AlertTriangle, Bell,
  Database, HardDrive, Activity, UserCircle, Zap, Globe,
  Power, Edit3, Eye, EyeOff, Plus, Send, Filter,
  TrendingUp, Wrench, Car, DollarSign, Clock, CheckCircle2,
  LogOut, Shield, LayoutGrid, Landmark, CreditCard, MessageSquare,
  Paperclip, Image as ImageIcon, FileText, Mic, Archive
} from 'lucide-react';
import './SuperAdminPortal.css';
import PasswordStrengthIndicator from './PasswordStrengthIndicator';
import { evaluatePasswordStrength, ADMIN_PASSWORD_ERROR } from '../utils/passwordPolicy';
import SupportInboxPanel from './SupportInboxPanel';
import PlatformOwnerSecurityPanel from './PlatformOwnerSecurityPanel';

/* ─── helpers ─────────────────────────────────────── */
const fmt = (n) => Number(n || 0).toLocaleString();
const fmtKB = (bytes) => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(2)} MB`;
const storageSize = (key) => { try { const v = localStorage.getItem(key); return v ? new Blob([v]).size : 0; } catch { return 0; } };
const totalStorageSize = () => { let s = 0; try { for (let k of Object.keys(localStorage)) s += storageSize(k); } catch { } return s; };

const ROLE_COLORS = {
  admin: '#6366f1', mechanic: '#f59e0b', receptionist: '#10b981',
  cashier: '#3b82f6', storekeeper: '#8b5cf6', manager: '#ec4899',
  customer: '#64748b', inventoryManager: '#06b6d4', coder: '#f43f5e'
};

const ETHIOPIAN_BANKS = [
  "Commercial Bank of Ethiopia (CBE)", "Awash Bank", "Dashen Bank", "Bank of Abyssinia",
  "Wegagen Bank", "Hibret Bank", "Nib International Bank", "Cooperative Bank of Oromia",
  "Oromia Bank", "Abay Bank", "Addis International Bank", "Bunna Bank", "ZamZam Bank",
  "Hijra Bank", "Shabelle Bank", "Siinqee Bank", "Tsehay Bank", "Enat Bank",
  "Global Bank Ethiopia", "Ahadu Bank", "Goh Betoch Bank", "Amhara Bank",
  "Lion International Bank", "Berhan Bank"
];

const MOBILE_PROVIDERS = [
  "Telebirr", "CBE Birr", "M-Pesa Ethiopia", "Amole", "HelloCash"
];

/* ─── STATUS BADGE ────────────────────────────────── */
const StatusBadge = ({ status }) => {
  const map = {
    active: { label: 'Active', cls: 'badge-active' },
    inactive: { label: 'Suspended', cls: 'badge-suspended' },
    deleted: { label: 'Purged', cls: 'badge-purged' },
  };
  const { label, cls } = map[status] || { label: status || 'Unknown', cls: 'badge-suspended' };
  return <span className={`sap-badge ${cls}`}>{label}</span>;
};

/* ─── ROLE CHIP ───────────────────────────────────── */
const RoleChip = ({ role }) => (
  <span className="sap-role-chip" style={{ background: ROLE_COLORS[role] + '22', color: ROLE_COLORS[role], border: `1px solid ${ROLE_COLORS[role]}44` }}>
    {role}
  </span>
);

/* ════════════════════════════════════════════════════
   1.  OVERVIEW PANEL
════════════════════════════════════════════════════ */
const OverviewPanel = ({ accounts, garages, requests, onNavigate, stats }) => {
  const { t } = useAppContext();
  
  const subscriptionStats = useMemo(() => {
    // All values sourced directly from the backend platform-stats endpoint
    const ss = stats?.subscriptionStats || {};
    return {
      totalClients:          stats?.garages               ?? garages.length,
      active:                ss.active                    ?? 0,
      suspended:             ss.suspended                 ?? 0,
      expired:               ss.expired                   ?? 0,
      trial:                 ss.trial                     ?? 0,
      unlimited:             ss.unlimited                 ?? 0,
      pending:               ss.pending                   ?? 0,
      rejected:              ss.rejected                  ?? 0,
      totalRevenue:          stats?.totalRevenue           ?? 0,
      approvedRevenue:       stats?.approvedRevenue        ?? 0,
      pendingRevenue:        stats?.pendingRevenue         ?? 0,
      pendingSubscriptions:  stats?.pendingSubscriptions   ?? 0,
      approvedSubscriptions: stats?.approvedSubscriptions  ?? 0,
      unreadMessages:        stats?.unreadMessages         ?? 0,
      openSupportTickets:    stats?.openSupportTickets     ?? 0,
      suspendedGarages:      stats?.suspendedGarages       ?? 0,
      archivedGarages:       stats?.archivedGarages        ?? 0,
    };
  }, [accounts, requests, stats, garages]);

  const kpis = [
    { label: 'Total Clients',           value: subscriptionStats.totalClients,                          icon: <Building2 size={22} />,    color: '#6366f1', nav: { tab: 'clients',       filter: 'all'      } },
    { label: 'Active Clients',           value: subscriptionStats.active,                                icon: <CheckCircle2 size={22} />, color: '#10b981', nav: { tab: 'clients',       filter: 'active'   } },
    { label: 'Pending Clients',          value: subscriptionStats.pending,                               icon: <Clock size={22} />,        color: '#f59e0b', nav: { tab: 'clients',       filter: 'pending'  } },
    { label: 'Suspended Clients',        value: subscriptionStats.suspendedGarages || subscriptionStats.suspended, icon: <Activity size={22} />, color: '#ef4444', nav: { tab: 'clients', filter: 'suspended'} },
    { label: 'Archived / Deleted',       value: subscriptionStats.archivedGarages,                       icon: <Trash2 size={22} />,       color: '#64748b', nav: { tab: 'clients',       filter: 'archived' } },
    { label: 'Unread Messages',          value: subscriptionStats.unreadMessages,                        icon: <MessageSquare size={22} />,color: '#06b6d4', nav: { tab: 'messages',      filter: 'all'      } },
    { label: 'Open Support Tickets',     value: subscriptionStats.openSupportTickets,                    icon: <AlertTriangle size={22} />,color: '#f97316', nav: { tab: 'messages',      filter: 'all'      } },
    { label: 'Pending Subscriptions',    value: subscriptionStats.pendingSubscriptions,                  icon: <FileText size={22} />,     color: '#f87171', nav: { tab: 'subscriptions', filter: 'pending'  } },
    { label: 'Approved Subscriptions',   value: subscriptionStats.approvedSubscriptions,                 icon: <Check size={22} />,        color: '#34d399', nav: { tab: 'subscriptions', filter: 'approved' } },
    { label: 'Total Revenue',            value: `${fmt(subscriptionStats.totalRevenue)} ETB`,            icon: <Landmark size={22} />,     color: '#8b5cf6', nav: { tab: 'revenue',       filter: 'all'      } },
    { label: 'Pending Revenue',          value: `${fmt(subscriptionStats.pendingRevenue)} ETB`,          icon: <CreditCard size={22} />,   color: '#f59e0b', nav: { tab: 'subscriptions', filter: 'pending'  } },
    { label: 'Approved Revenue',         value: `${fmt(subscriptionStats.approvedRevenue)} ETB`,         icon: <DollarSign size={22} />,   color: '#ec4899', nav: { tab: 'revenue',       filter: 'approved' } },
  ];

  const healthData = [
    { key: 'Repairs', count: stats?.repairs || 0 },
    { key: 'Customers', count: stats?.customers || 0 },
    { key: 'Vehicles', count: stats?.vehicles || 0 },
    { key: 'Inventory Items', count: stats?.inventory || 0 },
    { key: 'Users', count: stats?.users || 0 }
  ];
  const maxCount = Math.max(...healthData.map(d => d.count), 1);
  const storage = totalStorageSize();
  const maxStorage = 5 * 1024 * 1024; // 5MB limit approximation

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">{t("Platform Overview")}</h2>
          <p className="sap-panel-sub">{t("Your MechPro SaaS platform at a glance")}</p>
        </div>
        <div className="sap-online-pill"><span className="sap-dot-green" />{t("System Online")}</div>
      </div>

      <div className="sap-kpi-grid">
        {kpis.map((k, i) => (
          <div key={i} className="sap-kpi-card clickable" style={{ '--accent': k.color, cursor: 'pointer' }} onClick={() => onNavigate(k.nav.tab, k.nav.filter)}>
            <div className="sap-kpi-icon" style={{ background: k.color + '22', color: k.color }}>{k.icon}</div>
            <div className="sap-kpi-body">
              <div className="sap-kpi-value">{k.value}</div>
              <div className="sap-kpi-label">{k.label}</div>
              <div className="sap-kpi-delta" style={{ color: k.color, opacity: 0.8, fontSize: '0.75rem', fontWeight: 600 }}>Manage platform analytics</div>
            </div>
          </div>
        ))}
      </div>

      <div className="sap-health-section">
        <div className="sap-section-label"><Activity size={16} /> {t("Platform Data Health")}</div>
        <div className="sap-health-grid">
          {healthData.map(({ key, count }) => (
            <div key={key} className="sap-health-row">
              <span className="sap-health-key">{key}</span>
              <div className="sap-health-bar-wrap">
                <div className="sap-health-bar" style={{ width: `${Math.max((count / maxCount) * 100, 2)}%` }} />
              </div>
              <span className="sap-health-count">{fmt(count)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="sap-storage-card">
        <div className="sap-section-label"><HardDrive size={16} /> Storage Usage</div>
        <div className="sap-storage-bar-wrap">
          <div className="sap-storage-bar" style={{ width: `${Math.min((storage / maxStorage) * 100, 100)}%` }} />
        </div>
        <div className="sap-storage-info">
          <span>{fmtKB(storage)} used</span>
          <span>~5 MB limit</span>
        </div>
      </div>
    </div>
  );
};

/* ════════════════════════════════════════════════════
   2.  CLIENTS PANEL
════════════════════════════════════════════════════ */
const ClientsPanel = ({ accounts, garages, onRefresh, filterStatus, setFilterStatus, requests, deleteClientAsync }) => {
  const { t } = useAppContext();
  const { 
    registerAsync, reinstateUserAsync, suspendUserAsync,
    grantUnlimitedAsync, revokeUnlimitedAsync
  } = useAuth();
  const { addNotification, showToast } = useAppContext();
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [showOnboard, setShowOnboard] = useState(false);
  const [onboardForm, setOnboardForm] = useState({ name: '', garageName: '', email: '', phone: '', password: '' });
  const [onboardErr, setOnboardErr] = useState('');
  const [confirmPurge, setConfirmPurge] = useState(null);
  const [permanentConfirmText, setPermanentConfirmText] = useState('');
  const [editGarage, setEditGarage] = useState(null);
  const [editGarageForm, setEditGarageForm] = useState({ name: '', address: '', phone: '', email: '', ownerName: '' });
  const [savingGarage, setSavingGarage] = useState(false);
  const [garageLogs, setGarageLogs] = useState({});

  const enrichedGarages = garages;

  const filtered = enrichedGarages.filter(g => {
    const q = search.trim().toLowerCase();
    if (q) {
      const matchName = (g.name || '').toLowerCase().includes(q);
      const matchId = (g.id || '').toLowerCase().includes(q) || (g.displayId || '').toLowerCase().includes(q);
      const matchAdmin = (g.admin || '').toLowerCase().includes(q) || (g.ownerName || '').toLowerCase().includes(q);
      const matchPhone = (g.phone || '').toLowerCase().includes(q) || (g.adminUser?.phone || '').toLowerCase().includes(q);
      if (!matchName && !matchId && !matchAdmin && !matchPhone) return false;
    }

    if (filterStatus === 'all') return !g.isDeleted && g.status !== 'archived' && g.status !== 'deleted';
    if (filterStatus === 'active') return !g.isDeleted && g.status === 'active';
    if (filterStatus === 'suspended') return !g.isDeleted && g.status === 'suspended';
    if (filterStatus === 'archived') return !g.isDeleted && g.status === 'archived';
    if (filterStatus === 'deleted') return Boolean(g.isDeleted || g.status === 'deleted');
    return true;
  });

  const handleExpandGarage = async (garageId) => {
    const next = expandedId === garageId ? null : garageId;
    setExpandedId(next);
    if (next && !garageLogs[next]) {
      try {
        const logs = await api.getClientActivity(next);
        setGarageLogs(prev => ({ ...prev, [next]: Array.isArray(logs) ? logs : [] }));
      } catch {
        setGarageLogs(prev => ({ ...prev, [next]: [] }));
      }
    }
  };

  const handleSaveGarageEdit = async () => {
    if (!editGarage) return;
    setSavingGarage(true);
    try {
      await api.updateClientGarage(editGarage.id, editGarageForm);
      showToast(`Updated "${editGarageForm.name || editGarage.name}" successfully.`, 'success');
      setEditGarage(null);
      onRefresh();
    } catch (err) {
      showToast(err.message || 'Failed to update garage.', 'danger');
    } finally {
      setSavingGarage(false);
    }
  };

  const handleGarageStatusChange = async (g, nextStatus) => {
    const label = nextStatus === 'active' ? 'Activate' : nextStatus === 'suspended' ? 'Suspend' : 'Archive';
    if (!window.confirm(`${label} garage "${g.name}"?`)) return;
    try {
      await api.updateClientStatus(g.id, nextStatus);
      showToast(`Garage "${g.name}" is now ${nextStatus}.`, 'success');
      onRefresh();
    } catch (err) {
      showToast(err.message || 'Failed to update garage status.', 'danger');
    }
  };

  const handleRestoreGarage = async (g) => {
    if (!window.confirm(`Restore garage "${g.name}" and reactivate its access?`)) return;
    try {
      const res = await api.restoreClient(g.id);
      showToast(res?.message || `Garage "${g.name}" restored.`, 'success');
      onRefresh();
    } catch (err) {
      showToast(err.message || 'Failed to restore garage.', 'danger');
    }
  };

  const handleOnboard = async () => {
    setOnboardErr('');
    if (!onboardForm.name || !onboardForm.garageName || (!onboardForm.email && !onboardForm.phone) || !onboardForm.password) {
      setOnboardErr('Please fill all required fields.');
      return;
    }
    if (!evaluatePasswordStrength(onboardForm.password).isValid) {
      setOnboardErr(ADMIN_PASSWORD_ERROR);
      return;
    }
    const result = await registerAsync(onboardForm.name, onboardForm.email, onboardForm.phone, onboardForm.password, 'admin', onboardForm.garageName);
    if (result.success) {
      showToast(`New client "${onboardForm.garageName}" onboarded successfully!`, 'success');
      setShowOnboard(false);
      setOnboardForm({ name: '', garageName: '', email: '', phone: '', password: '' });
      onRefresh();
    } else {
      setOnboardErr(result.message);
    }
  };

  const handlePurge = async (garageId, permanent = false) => {
    try {
      const res = await api.deleteClient(garageId, permanent);
      if (res.success) {
        showToast(res.message || (permanent ? 'Garage permanently deleted.' : 'Garage safely deleted & archived.'), 'success');
        setConfirmPurge(null);
        setPermanentConfirmText('');
        onRefresh();
      } else {
        showToast(res.message || 'Failed to delete garage.', 'danger');
      }
    } catch (err) {
      showToast(err.message || 'Failed to delete garage.', 'danger');
    }
  };

  const handleSuspendToggle = async (acct) => {
    if (acct.status === 'inactive' || acct.status === 'suspended') {
      if (!window.confirm(`Reinstate full access for ${acct.name || acct.id}?`)) return;
      const res = await reinstateUserAsync(acct.id);
      if (res.success) {
        showToast(`Access reinstated for ${acct.name || acct.id}`, 'success');
        onRefresh();
      } else {
        showToast(res.message || "Failed to reinstate.", "danger");
      }
    } else {
      if (!window.confirm(`Suspend access for ${acct.name || acct.id}? They will be locked out immediately.`)) return;
      const res = await suspendUserAsync(acct.id);
      if (res.success) {
        showToast(`Access suspended for ${acct.name || acct.id}`, 'success');
        onRefresh();
      } else {
        showToast(res.message || "Failed to suspend.", "danger");
      }
    }
  };

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">{t("Client Garages")}</h2>
          <p className="sap-panel-sub">{garages.length} {t("registered businesses on your platform")}</p>
        </div>
        <button className="sap-btn-primary" onClick={() => setShowOnboard(true)}>
          <Plus size={16} /> Onboard New Client
        </button>
      </div>

      <div className="sap-search-row" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="sap-search-wrap" style={{ flex: 1, minWidth: 220 }}>
          <Search size={16} className="sap-search-icon" />
          <input className="sap-search" placeholder="Search by name, ID, owner, or phone…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="sap-filter-row" style={{ margin: 0 }}>
          {[
            ['all', 'Active & Suspended'],
            ['active', 'Active'],
            ['suspended', 'Suspended'],
            ['archived', 'Archived'],
            ['deleted', 'Deleted'],
          ].map(([k, label]) => (
            <button
              key={k}
              className={`sap-btn-ghost ${filterStatus === k ? 'active' : ''}`}
              onClick={() => setFilterStatus(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="sap-table-wrap">
        <table className="sap-table">
          <thead>
            <tr>
              <th>{t("Client ID")}</th>
              <th>{t("Business Name")}</th>
              <th>{t("Owner / Admin")}</th>
              <th>{t("Staff")}</th>
              <th>{t("Repairs")}</th>
              <th>{t("Status")}</th>
              <th>{t("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(g => {
              const adminAcct = (g.accounts || []).find(a => a.role === 'admin');
              const isExpanded = expandedId === g.id;
              return (
                <React.Fragment key={g.id}>
                  <tr className={isExpanded ? 'sap-row-expanded' : ''}>
                    <td className="sap-mono">{g.displayId || g.id}</td>
                    <td className="sap-fw600">
                      {g.name}
                      {(g.accounts || []).some(a => a.role === 'admin' && a.subscription?.type === 'unlimited') && (
                        <span className="sap-badge badge-unlimited" style={{ marginLeft: 8 }}>
                          <Shield size={10} fill="currentColor" /> Lifetime
                        </span>
                      )}
                    </td>
                    <td>{g.admin}</td>
                    <td>{(g.accounts || []).filter(a => a.role !== 'customer').length}</td>
                    <td>{g._count?.repairs || 0}</td>
                    <td>
                      <StatusBadge status={g.isDeleted ? 'deleted' : (g.status || 'active')} />
                      {!g.isDeleted && g.status !== 'suspended' && g.status !== 'archived' && g.subscriptionType === 'trial' && (
                        <span className="sap-badge badge-pending" style={{ marginLeft: 6 }}>Free Trial</span>
                      )}
                    </td>
                    <td>
                      <div className="sap-action-row">
                        <button className="sap-icon-btn sap-icon-btn--blue" title="View details & activity" onClick={() => handleExpandGarage(g.id)}>
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                        <button
                          className="sap-icon-btn sap-icon-btn--blue"
                          title="Edit garage info"
                          onClick={() => {
                            setEditGarage(g);
                            setEditGarageForm({
                              name: g.name || '',
                              address: g.address || '',
                              phone: g.phone || '',
                              email: g.email || '',
                              ownerName: g.ownerName || g.admin || '',
                            });
                          }}
                        >
                          <Edit3 size={15} />
                        </button>
                        {g.isDeleted || g.status === 'archived' || g.status === 'deleted' ? (
                          <button className="sap-icon-btn sap-icon-btn--green" title="Restore garage" onClick={() => handleRestoreGarage(g)}>
                            <RefreshCw size={15} />
                          </button>
                        ) : (
                          <>
                            <button
                              className="sap-icon-btn sap-icon-btn--amber"
                              title={g.status === 'suspended' ? 'Activate garage' : 'Suspend garage'}
                              onClick={() => handleGarageStatusChange(g, g.status === 'suspended' ? 'active' : 'suspended')}
                            >
                              <Power size={15} />
                            </button>
                            <button
                              className="sap-icon-btn sap-icon-btn--blue"
                              title="Archive garage (preserve data)"
                              onClick={() => handleGarageStatusChange(g, 'archived')}
                            >
                              <Archive size={15} />
                            </button>
                          </>
                        )}
                        <button className="sap-icon-btn sap-icon-btn--red" title={g.isDeleted ? 'Permanently delete garage' : 'Delete / Permanently delete garage'} onClick={() => { setPermanentConfirmText(''); setConfirmPurge(g); }}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="sap-expand-row">
                      <td colSpan={7}>
                        <div className="sap-expand-body">
                          <div className="sap-expand-label">{t("Team Members")}</div>
                          <div className="sap-member-list">
                            {(g.accounts || []).map(a => (
                              <div key={a.id} className="sap-member-pill">
                                <div className="sap-member-avatar" style={{ background: ROLE_COLORS[a.role] + '22', color: ROLE_COLORS[a.role] }}>
                                  {(a.name || '?').charAt(0).toUpperCase()}
                                </div>
                                <div>
                                  <div className="sap-member-name">{a.name}</div>
                                  <RoleChip role={a.role} />
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="sap-sys-grid" style={{ marginTop: 24 }}>
                            <div className="sap-storage-card" style={{ flex: 1, border: '1px solid rgba(99, 102, 241, 0.2)', background: 'rgba(99, 102, 241, 0.03)' }}>
                              <div className="sap-section-label" style={{ color: '#6366f1' }}><Zap size={14} /> Subscription Control</div>
                              {adminAcct?.subscription ? (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <div>
                                    <div className="sap-fw600" style={{ fontSize: '1rem' }}>{adminAcct.subscription.type.toUpperCase()} PLAN</div>
                                    <div className="sap-text-sm">Expires: {new Date(adminAcct.subscription.expiryDate).toLocaleDateString()}</div>
                                    <div className="sap-text-sm" style={{ color: adminAcct.subscription.status === 'active' ? '#10b981' : '#f43f5e' }}> Status: {adminAcct.subscription.status}</div>
                                  </div>
                                  <div style={{ textAlign: 'right' }}>
                                    <button
                                      className={`sap-btn-xs ${adminAcct.subscription.type === 'unlimited' ? 'sap-btn-danger' : 'sap-btn-primary'}`}
                                      onClick={async () => {
                                        const isCurrentlyUnlimited = adminAcct.subscription.type === 'unlimited';
                                        const action = isCurrentlyUnlimited ? 'Revoke' : 'Grant';
                                        if (!window.confirm(`${action} Unlimited Lifetime Access for ${g.name}?`)) return;

                                        const res = isCurrentlyUnlimited 
                                          ? await revokeUnlimitedAsync(adminAcct.id)
                                          : await grantUnlimitedAsync(adminAcct.id);
                                        
                                        if (res.success) {
                                          showToast(`Unlimited access ${isCurrentlyUnlimited ? 'revoked' : 'granted'} successfully.`, "success");
                                          onRefresh();
                                        } else {
                                          showToast(res.message || "Operation failed", "danger");
                                        }
                                      }}
                                    >
                                      {adminAcct.subscription.type === 'unlimited' ? 'Revoke Lifetime Access' : 'Grant Lifetime Access'}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="sap-text-sm sap-opacity-70">No subscription data found for this admin.</div>
                              )}
                            </div>
                            <div className="sap-storage-card" style={{ flex: 1 }}>
                              <div className="sap-section-label"><BarChart3 size={14} /> Usage Overview</div>
                              <div className="sap-health-grid">
                                <div className="sap-health-row">
                                  <div className="sap-health-key">Inventory Items</div>
                                  <div className="sap-health-bar-wrap"><div className="sap-health-bar" style={{ width: '45%' }} /></div>
                                  <div className="sap-health-count">124</div>
                                </div>
                                <div className="sap-health-row">
                                  <div className="sap-health-key">Staff Accounts</div>
                                  <div className="sap-health-bar-wrap"><div className="sap-health-bar" style={{ width: '30%' }} /></div>
                                  <div className="sap-health-count">{g.accounts.length}</div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={7} className="sap-empty">No clients match your search</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Onboard Modal */}
      {showOnboard && (
        <div className="sap-modal-overlay" onClick={() => setShowOnboard(false)}>
          <div className="sap-modal" onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <h3>Onboard New Client</h3>
              <button className="sap-modal-close" onClick={() => setShowOnboard(false)}><X size={18} /></button>
            </div>
            <div className="sap-modal-body">
              {onboardErr && <div className="sap-error-box">{onboardErr}</div>}
              {[
                { label: 'Owner Name *', key: 'name', type: 'text', placeholder: 'E.g. Abebe Girma' },
                { label: 'Garage / Business Name *', key: 'garageName', type: 'text', placeholder: 'E.g. Abebe Auto Center' },
                { label: 'Email', key: 'email', type: 'email', placeholder: 'owner@garage.com' },
                { label: 'Phone', key: 'phone', type: 'text', placeholder: '0911000000' },
                { label: 'Password *', key: 'password', type: 'password', placeholder: 'Strong password' },
              ].map(f => (
                <div key={f.key} className="sap-form-group">
                  <label className="sap-form-label">{f.label}</label>
                  <input className="sap-form-input" type={f.type} placeholder={f.placeholder}
                    value={onboardForm[f.key]} onChange={e => setOnboardForm(p => ({ ...p, [f.key]: e.target.value }))} />
                  {f.key === 'password' && (
                    <PasswordStrengthIndicator password={onboardForm.password} showWhenEmpty={true} />
                  )}
                </div>
              ))}
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setShowOnboard(false)}>Cancel</button>
              <button
                className="sap-btn-primary"
                onClick={handleOnboard}
                disabled={!evaluatePasswordStrength(onboardForm.password).isValid}
              >
                <Check size={16} /> Onboard Client
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Garage Modal */}
      {editGarage && (
        <div className="sap-modal-overlay" onClick={() => setEditGarage(null)}>
          <div className="sap-modal" onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <h3>Edit Garage: {editGarage.name}</h3>
              <button className="sap-modal-close" onClick={() => setEditGarage(null)}><X size={18} /></button>
            </div>
            <div className="sap-modal-body">
              {[
                { label: 'Garage Name *', key: 'name', type: 'text' },
                { label: 'Owner Name', key: 'ownerName', type: 'text' },
                { label: 'Phone', key: 'phone', type: 'text' },
                { label: 'Email', key: 'email', type: 'email' },
                { label: 'Address', key: 'address', type: 'text' },
              ].map(f => (
                <div key={f.key} className="sap-form-group">
                  <label className="sap-form-label">{f.label}</label>
                  <input
                    className="sap-form-input"
                    type={f.type}
                    value={editGarageForm[f.key] || ''}
                    onChange={e => setEditGarageForm(p => ({ ...p, [f.key]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setEditGarage(null)} disabled={savingGarage}>Cancel</button>
              <button className="sap-btn-primary" onClick={handleSaveGarageEdit} disabled={savingGarage || !editGarageForm.name?.trim()}>
                <Check size={16} /> {savingGarage ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Soft-Delete / Permanent Delete Confirm Modal */}
      {confirmPurge && (
        <div className="sap-modal-overlay" onClick={() => { setConfirmPurge(null); setPermanentConfirmText(''); }}>
          <div className="sap-modal sap-modal--danger" onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <h3>
                <AlertTriangle size={18} style={{ color: '#f43f5e' }} />{' '}
                {confirmPurge.isDeleted ? 'Permanent Garage Deletion' : 'Delete Garage'}
              </h3>
              <button className="sap-modal-close" onClick={() => { setConfirmPurge(null); setPermanentConfirmText(''); }}><X size={18} /></button>
            </div>
            <div className="sap-modal-body">
              <div className="sap-danger-name">{confirmPurge.name} <span className="sap-mono">({confirmPurge.displayId || confirmPurge.id})</span></div>
              {!confirmPurge.isDeleted && (
                <p style={{ marginTop: 10 }}>
                  <strong>Delete (Soft Delete):</strong> Marks <strong>{confirmPurge.name}</strong> as deleted, blocks login/access, hides it from active lists, and preserves financial &amp; audit history.
                </p>
              )}
              <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: 'rgba(244, 63, 94, 0.08)', border: '1px solid rgba(244, 63, 94, 0.25)' }}>
                <p style={{ margin: 0, color: '#f43f5e', fontWeight: 600, fontSize: '0.86rem' }}>
                  Permanent Deletion (Irreversible): Completely removes this garage and all eligible related records from PostgreSQL.
                </p>
                <div className="sap-form-group" style={{ marginTop: 10, marginBottom: 0 }}>
                  <label className="sap-form-label">Type <strong>DELETE</strong> to enable permanent deletion:</label>
                  <input
                    type="text"
                    className="sap-form-input"
                    value={permanentConfirmText}
                    onChange={e => setPermanentConfirmText(e.target.value)}
                    placeholder="DELETE"
                  />
                </div>
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => { setConfirmPurge(null); setPermanentConfirmText(''); }}>Cancel</button>
              {!confirmPurge.isDeleted && (
                <button className="sap-btn-ghost" style={{ borderColor: '#f59e0b', color: '#fbbf24' }} onClick={() => handlePurge(confirmPurge.id, false)}>
                  <Trash2 size={16} /> Delete (Soft)
                </button>
              )}
              <button
                className="sap-btn-danger"
                disabled={permanentConfirmText !== 'DELETE'}
                onClick={() => handlePurge(confirmPurge.id, true)}
              >
                <Trash2 size={16} /> Permanently Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ════════════════════════════════════════════════════
   3.  USERS PANEL
════════════════════════════════════════════════════ */
const UsersPanel = ({ accounts, garages, onRefresh }) => {
  const { t, showToast } = useAppContext();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [garageFilter, setGarageFilter] = useState('all');
  const [editUser, setEditUser] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [showPw, setShowPw] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const { currentUser, suspendUserAsync } = useAuth();

  const allRoles = [...new Set(accounts.map(a => a.role))].sort();

  const filtered = accounts.filter(a => {
    if (a.id === 'devroot' || a.role === 'coder') return false;
    const matchSearch = !search ||
      (a.name || '').toLowerCase().includes(search.toLowerCase()) ||
      (a.email || '').toLowerCase().includes(search.toLowerCase()) ||
      (a.phone || '').includes(search) ||
      (a.id || '').includes(search);
    const matchRole = roleFilter === 'all' || a.role === roleFilter;
    const matchStatus = statusFilter === 'all' || a.status === statusFilter;
    const matchGarage = garageFilter === 'all' || a.ownerId === garageFilter;
    return matchSearch && matchRole && matchStatus && matchGarage;
  });

  const openEdit = (u) => {
    setEditUser(u);
    setEditForm({ name: u.name, role: u.role, status: u.status || 'active', password: '' });
  };

  const saveEdit = async () => {
    // Note: Need a general User Update endpoint on backend for name/role changes
    showToast("Server-side user updates not yet implemented in API.", "info");
    setEditUser(null);
  };

  const deleteUser = async (userId) => {
    if (!window.confirm("Are you sure you want to suspend this user?")) return;
    const res = await suspendUserAsync(userId);
    if (res.success) {
      showToast("User suspended successfully.", "success");
      onRefresh();
    } else {
      showToast(res.message || "Failed to suspend user.", "danger");
    }
  };

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">Platform Users</h2>
          <p className="sap-panel-sub">{filtered.length} users shown</p>
        </div>
      </div>

      <div className="sap-filter-row">
        <div className="sap-search-wrap">
          <Search size={15} className="sap-search-icon" />
          <input className="sap-search" placeholder="Name, email, phone, ID…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select className="sap-select" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
          <option value="all">All Roles</option>
          {allRoles.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        <select className="sap-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Suspended</option>
          <option value="deleted">Deleted</option>
        </select>
        <select className="sap-select" value={garageFilter} onChange={e => setGarageFilter(e.target.value)}>
          <option value="all">All Clients</option>
          {garages.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </div>

      <div className="sap-table-wrap">
        <table className="sap-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Contact</th>
              <th>Role</th>
              <th>Client</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(u => {
              const garage = garages.find(g => g.id === u.ownerId);
              return (
                <tr key={u.id}>
                  <td>
                    <div className="sap-user-cell">
                      <div className="sap-avatar-sm" style={{ background: ROLE_COLORS[u.role] + '22', color: ROLE_COLORS[u.role] }}>
                        {(u.name || '?').charAt(0).toUpperCase()}
                      </div>
                      <span className="sap-fw600">{u.name}</span>
                    </div>
                  </td>
                  <td className="sap-text-sm">{u.email || u.phone || '—'}</td>
                  <td><RoleChip role={u.role} /></td>
                  <td className="sap-text-sm">{garage?.name || u.ownerId}</td>
                  <td><StatusBadge status={u.status || 'active'} /></td>
                  <td>
                    <div className="sap-action-row">
                      <button className="sap-icon-btn sap-icon-btn--blue" title="Edit" onClick={() => openEdit(u)}><Edit3 size={15} /></button>
                      {u.id !== currentUser?.id && (
                        <button className="sap-icon-btn sap-icon-btn--red" title="Delete" onClick={() => setConfirmDelete(u)}><Trash2 size={15} /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && <tr><td colSpan={6} className="sap-empty">No users match your filters</td></tr>}
          </tbody>
        </table>
      </div>

      {/* Edit Modal */}
      {editUser && (
        <div className="sap-modal-overlay" onClick={() => setEditUser(null)}>
          <div className="sap-modal" onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <h3><Edit3 size={16} /> Edit User</h3>
              <button className="sap-modal-close" onClick={() => setEditUser(null)}><X size={18} /></button>
            </div>
            <div className="sap-modal-body">
              <div className="sap-form-group">
                <label className="sap-form-label">Full Name</label>
                <input className="sap-form-input" value={editForm.name} onChange={e => setEditForm(p => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Role</label>
                <select className="sap-form-input" value={editForm.role} onChange={e => setEditForm(p => ({ ...p, role: e.target.value }))}>
                  {['admin', 'manager', 'mechanic', 'receptionist', 'cashier', 'storekeeper', 'inventoryManager', 'customer'].map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Status</label>
                <select className="sap-form-input" value={editForm.status} onChange={e => setEditForm(p => ({ ...p, status: e.target.value }))}>
                  <option value="active">Active</option>
                  <option value="inactive">Suspended</option>
                  <option value="deleted">Deleted</option>
                </select>
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">New Password <span style={{ opacity: 0.5 }}>(leave blank to keep)</span></label>
                <div className="sap-pw-wrap">
                  <input className="sap-form-input" type={showPw ? 'text' : 'password'} placeholder="••••••••"
                    value={editForm.password} onChange={e => setEditForm(p => ({ ...p, password: e.target.value }))} />
                  <button className="sap-pw-toggle" onClick={() => setShowPw(p => !p)}>
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {editForm.role === 'admin' && (
                  <PasswordStrengthIndicator password={editForm.password} showWhenEmpty={false} />
                )}
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setEditUser(null)}>Cancel</button>
              <button
                className="sap-btn-primary"
                onClick={saveEdit}
                disabled={Boolean(editForm.role === 'admin' && editForm.password && !evaluatePasswordStrength(editForm.password).isValid)}
              >
                <Check size={16} /> Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {confirmDelete && (
        <div className="sap-modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="sap-modal sap-modal--danger" onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <h3><AlertTriangle size={18} style={{ color: '#f43f5e' }} /> Confirm Deletion</h3>
              <button className="sap-modal-close" onClick={() => setConfirmDelete(null)}><X size={18} /></button>
            </div>
            <div className="sap-modal-body">
              <p>Permanently remove <strong>{confirmDelete.name}</strong> from the platform?</p>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="sap-btn-danger" onClick={() => deleteUser(confirmDelete.id)}><Trash2 size={16} /> Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ════════════════════════════════════════════════════
   4.  ANALYTICS PANEL
════════════════════════════════════════════════════ */
const AnalyticsPanel = ({ garages, accounts, requests = [], stats }) => {
  const [timeRange, setTimeRange] = useState('all');

  const cutoffDate = useMemo(() => {
    const now = new Date();
    if (timeRange === '7d') return new Date(now.getTime() - 7 * 86400000);
    if (timeRange === '30d') return new Date(now.getTime() - 30 * 86400000);
    if (timeRange === '90d') return new Date(now.getTime() - 90 * 86400000);
    if (timeRange === 'year') return new Date(now.getFullYear(), 0, 1);
    return null;
  }, [timeRange]);

  const scopedRequests = useMemo(() => {
    if (!cutoffDate) return requests;
    return requests.filter(r => r.createdAt && new Date(r.createdAt) >= cutoffDate);
  }, [requests, cutoffDate]);

  const approvedRequests = useMemo(
    () => scopedRequests.filter(r => r.status === 'approved'),
    [scopedRequests]
  );

  const totalApprovedRevenue = useMemo(
    () => approvedRequests.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    [approvedRequests]
  );

  const garageStats = useMemo(() => {
    const revByGarage = {};
    approvedRequests.forEach(r => {
      const key = r.garageId || r.adminId;
      if (!key) return;
      revByGarage[key] = (revByGarage[key] || 0) + (Number(r.amount) || 0);
    });
    return garages
      .map(g => {
        const rev = (revByGarage[g.id] || 0) + (g.ownerUserId ? (revByGarage[g.ownerUserId] || 0) : 0);
        return {
          ...g,
          revenue: rev,
          repairCount: g._count?.repairs || 0,
          customerCount: g._count?.customers || 0,
          vehicleCount: g._count?.vehicles || 0,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.repairCount - a.repairCount)
      .slice(0, 6);
  }, [garages, approvedRequests]);

  const maxRevenue = Math.max(...garageStats.map(g => g.revenue), 1);

  const topOperationalGarages = useMemo(() => {
    return [...garages]
      .map(g => ({
        ...g,
        repairs: g._count?.repairs || 0,
        customers: g._count?.customers || 0,
        vehicles: g._count?.vehicles || 0,
        users: g._count?.users || 0,
      }))
      .sort((a, b) => b.repairs - a.repairs || b.vehicles - a.vehicles)
      .slice(0, 5);
  }, [garages]);

  const monthlyTrend = useMemo(() => {
    const buckets = {};
    scopedRequests.forEach(r => {
      if (!r.createdAt) return;
      const d = new Date(r.createdAt);
      if (Number.isNaN(d.getTime())) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!buckets[key]) {
        buckets[key] = {
          key,
          label: d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
          approved: 0,
          pending: 0,
        };
      }
      if (r.status === 'approved') buckets[key].approved += Number(r.amount) || 0;
      else if (r.status === 'pending') buckets[key].pending += Number(r.amount) || 0;
    });
    return Object.values(buckets).sort((a, b) => a.key.localeCompare(b.key)).slice(-6);
  }, [scopedRequests]);

  const maxMonthlyRev = Math.max(...monthlyTrend.map(m => m.approved + m.pending), 1);

  const planMix = useMemo(() => {
    const map = {};
    scopedRequests.forEach(r => {
      const plan = r.planName || r.planId || 'other';
      if (!map[plan]) map[plan] = { plan, count: 0, amount: 0 };
      map[plan].count += 1;
      if (r.status === 'approved') map[plan].amount += Number(r.amount) || 0;
    });
    const totalCount = scopedRequests.length || 1;
    return Object.values(map)
      .map(p => ({ ...p, pct: Math.round((p.count / totalCount) * 100) }))
      .sort((a, b) => b.count - a.count);
  }, [scopedRequests]);

  const statusCounts = useMemo(() => {
    const raw = Array.isArray(stats?.repairStatusBreakdown) ? stats.repairStatusBreakdown : [];
    const totalRepairs = raw.reduce((s, r) => s + (r.count || 0), 0);
    if (totalRepairs === 0) {
      return [
        { label: 'Completed', count: 0, pct: 0, color: '#10b981' },
        { label: 'In Progress', count: 0, pct: 0, color: '#f59e0b' },
        { label: 'Pending', count: 0, pct: 0, color: '#6366f1' },
      ];
    }
    const grouped = { completed: 0, in_progress: 0, pending: 0, other: 0 };
    raw.forEach(item => {
      const st = String(item.status || '').toLowerCase();
      if (st === 'completed' || st === 'done' || st === 'delivered') grouped.completed += item.count;
      else if (st === 'in_progress' || st === 'in-progress' || st === 'working' || st === 'assigned') grouped.in_progress += item.count;
      else if (st === 'pending' || st === 'waiting') grouped.pending += item.count;
      else grouped.other += item.count;
    });
    const rows = [
      { label: 'Completed', count: grouped.completed, pct: (grouped.completed / totalRepairs) * 100, color: '#10b981' },
      { label: 'In Progress', count: grouped.in_progress, pct: (grouped.in_progress / totalRepairs) * 100, color: '#f59e0b' },
      { label: 'Pending', count: grouped.pending, pct: (grouped.pending / totalRepairs) * 100, color: '#6366f1' },
    ];
    if (grouped.other > 0) {
      rows.push({ label: 'Other', count: grouped.other, pct: (grouped.other / totalRepairs) * 100, color: '#94a3b8' });
    }
    return rows;
  }, [stats]);

  const roleCounts = useMemo(() => {
    const backendRoles = Array.isArray(stats?.userRoleBreakdown) ? stats.userRoleBreakdown : [];
    if (backendRoles.length > 0) {
      const total = backendRoles.reduce((s, r) => s + (r.count || 0), 0) || 1;
      return backendRoles
        .map(r => ({ role: r.role, count: r.count, pct: (r.count / total) * 100 }))
        .sort((a, b) => b.count - a.count);
    }
    const map = {};
    accounts.forEach(a => { if (a.role !== 'coder') map[a.role] = (map[a.role] || 0) + 1; });
    const total = Object.values(map).reduce((s, v) => s + v, 0) || 1;
    return Object.entries(map).map(([role, count]) => ({ role, count, pct: (count / total) * 100 }))
      .sort((a, b) => b.count - a.count);
  }, [accounts, stats]);

  const activeClientPct = garages.length > 0
    ? Math.round((garages.filter(g => !g.isDeleted && g.status === 'active').length / garages.length) * 100)
    : 0;

  // Donut
  const total = statusCounts.reduce((s, c) => s + c.count, 0);
  let cumPct = 0;
  const donutSegments = statusCounts.map(s => {
    const stroke = (s.pct / 100) * (2 * Math.PI * 36);
    const offset = (cumPct / 100) * (2 * Math.PI * 36);
    cumPct += s.pct;
    return { ...s, stroke, offset };
  });

  return (
    <div className="sap-panel">
      <div className="sap-panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="sap-panel-title">Platform Analytics</h2>
          <p className="sap-panel-sub">Real-time subscription revenue, repair operations, plan mix, and user insights</p>
        </div>
        <div className="sap-filter-row" style={{ marginBottom: 0 }}>
          {[
            { id: 'all', label: 'All Time' },
            { id: '7d', label: '7 Days' },
            { id: '30d', label: '30 Days' },
            { id: '90d', label: '90 Days' },
            { id: 'year', label: 'This Year' },
          ].map(opt => (
            <button
              key={opt.id}
              type="button"
              className={`sap-btn-ghost ${timeRange === opt.id ? 'active' : ''}`}
              onClick={() => setTimeRange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="sap-stats-grid" style={{ marginBottom: 18 }}>
        <div className="sap-stat-card accent-emerald">
          <div className="sap-stat-icon"><DollarSign size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{fmt(totalApprovedRevenue)} ETB</div>
            <div className="sap-stat-label">Approved Revenue ({approvedRequests.length} payments)</div>
          </div>
        </div>
        <div className="sap-stat-card accent-indigo">
          <div className="sap-stat-icon"><Building2 size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{activeClientPct}%</div>
            <div className="sap-stat-label">Active Garage Retention ({garages.filter(g => !g.isDeleted && g.status === 'active').length}/{garages.length})</div>
          </div>
        </div>
        <div className="sap-stat-card accent-amber">
          <div className="sap-stat-icon"><Wrench size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{fmt(stats?.repairs || total)}</div>
            <div className="sap-stat-label">Total Platform Repairs</div>
          </div>
        </div>
        <div className="sap-stat-card accent-cyan">
          <div className="sap-stat-icon"><Car size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{fmt(stats?.vehicles || 0)}</div>
            <div className="sap-stat-label">Vehicles &bull; {fmt(stats?.customers || 0)} Customers</div>
          </div>
        </div>
      </div>

      <div className="sap-analytics-grid">
        {/* Real Subscription Revenue by Client */}
        <div className="sap-chart-card">
          <div className="sap-chart-title"><DollarSign size={16} /> Subscription Revenue by Client</div>
          <div className="sap-bar-chart">
            {garageStats.map((g, i) => (
              <div key={g.id} className="sap-bar-row">
                <span className="sap-bar-label" title={g.name}>{g.name.length > 14 ? g.name.slice(0, 14) + '…' : g.name}</span>
                <div className="sap-bar-track">
                  <div className="sap-bar-fill" style={{ width: `${(g.revenue / maxRevenue) * 100}%`, background: `hsl(${i * 47 + 230}, 70%, 65%)` }} />
                </div>
                <span className="sap-bar-val">{fmt(Math.round(g.revenue))} ETB</span>
              </div>
            ))}
            {garageStats.length === 0 && <div className="sap-empty">No client revenue data yet</div>}
          </div>
        </div>

        {/* Real Repair Status Donut */}
        <div className="sap-chart-card">
          <div className="sap-chart-title"><Wrench size={16} /> Repair Status Breakdown</div>
          <div className="sap-donut-wrap">
            <svg width="130" height="130" viewBox="0 0 80 80">
              <circle cx="40" cy="40" r="36" fill="none" stroke="#1e293b" strokeWidth="8" />
              {donutSegments.map((s, i) => (
                <circle key={i} cx="40" cy="40" r="36" fill="none"
                  stroke={s.color} strokeWidth="8"
                  strokeDasharray={`${s.stroke} ${2 * Math.PI * 36 - s.stroke}`}
                  strokeDashoffset={-(s.offset - (2 * Math.PI * 36 * 0.25))}
                  style={{ transition: 'stroke-dasharray 0.5s ease' }} />
              ))}
              <text x="40" y="38" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="700">{total}</text>
              <text x="40" y="50" textAnchor="middle" fill="#94a3b8" fontSize="7">repairs</text>
            </svg>
            <div className="sap-donut-legend">
              {statusCounts.map(s => (
                <div key={s.label} className="sap-legend-item">
                  <span className="sap-legend-dot" style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <span className="sap-legend-val">{s.count} ({Math.round(s.pct)}%)</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Monthly Subscription Revenue Trend */}
        <div className="sap-chart-card">
          <div className="sap-chart-title"><TrendingUp size={16} /> Monthly Subscription Trend</div>
          <div className="sap-bar-chart">
            {monthlyTrend.map(m => (
              <div key={m.key} className="sap-bar-row">
                <span className="sap-bar-label">{m.label}</span>
                <div className="sap-bar-track">
                  <div
                    className="sap-bar-fill"
                    style={{ width: `${(m.approved / maxMonthlyRev) * 100}%`, background: '#10b981' }}
                    title={`Approved: ${fmt(m.approved)} ETB`}
                  />
                </div>
                <span className="sap-bar-val">{fmt(m.approved)} ETB</span>
              </div>
            ))}
            {monthlyTrend.length === 0 && <div className="sap-empty">No subscription requests in this period</div>}
          </div>
        </div>

        {/* Subscription Plan Mix */}
        <div className="sap-chart-card">
          <div className="sap-chart-title"><CreditCard size={16} /> Subscription Plan Mix</div>
          <div className="sap-bar-chart">
            {planMix.map((p, i) => (
              <div key={p.plan} className="sap-bar-row">
                <span className="sap-bar-label" style={{ textTransform: 'capitalize' }}>{p.plan}</span>
                <div className="sap-bar-track">
                  <div className="sap-bar-fill" style={{ width: `${p.pct}%`, background: `hsl(${i * 55 + 195}, 72%, 58%)` }} />
                </div>
                <span className="sap-bar-val">{p.count} ({p.pct}%)</span>
              </div>
            ))}
            {planMix.length === 0 && <div className="sap-empty">No plan requests yet</div>}
          </div>
        </div>

        {/* Top Active Garages by Operations */}
        <div className="sap-chart-card sap-chart-card--wide">
          <div className="sap-chart-title"><Activity size={16} /> Top Garages by Operational Volume</div>
          <div className="sap-table-wrap">
            <table className="sap-table">
              <thead>
                <tr>
                  <th>Garage</th>
                  <th>Status</th>
                  <th>Repairs</th>
                  <th>Vehicles</th>
                  <th>Customers</th>
                  <th>Staff Accounts</th>
                </tr>
              </thead>
              <tbody>
                {topOperationalGarages.length === 0 ? (
                  <tr><td colSpan="6" className="sap-empty">No garages registered yet</td></tr>
                ) : (
                  topOperationalGarages.map(g => (
                    <tr key={g.id}>
                      <td className="sap-fw600">{g.name}</td>
                      <td>
                        <span className={`sap-badge ${g.status === 'active' ? 'badge-active' : 'badge-suspended'}`}>{g.status}</span>
                      </td>
                      <td>{fmt(g.repairs)}</td>
                      <td>{fmt(g.vehicles)}</td>
                      <td>{fmt(g.customers)}</td>
                      <td>{fmt(g.users)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Role Distribution */}
        <div className="sap-chart-card sap-chart-card--wide">
          <div className="sap-chart-title"><Users size={16} /> User Role Distribution</div>
          <div className="sap-role-chart">
            {roleCounts.map(({ role, count, pct }) => (
              <div key={role} className="sap-role-row">
                <RoleChip role={role} />
                <div className="sap-role-bar-track">
                  <div className="sap-role-bar-fill" style={{ width: `${pct}%`, background: ROLE_COLORS[role] || '#6366f1' }} />
                </div>
                <span className="sap-role-count">{count} ({Math.round(pct)}%)</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ════════════════════════════════════════════════════
   5.  SYSTEM PANEL
════════════════════════════════════════════════════ */
const SystemPanel = ({ onRefresh, platformPurgeAsync }) => {
  const { t, showToast } = useAppContext();
  const [logs, setLogs] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [storageKeys, setStorageKeys] = useState([]);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [purgeInput, setPurgeInput] = useState('');
  const [controls, setControls] = useState({
    maintenanceMode: false,
    maintenanceMessage: 'MechPro is currently undergoing scheduled maintenance. Please check back shortly.',
    maintenanceEta: '',
    registrationOpen: true,
    registrationClosedMessage: 'Garage registration is temporarily closed. Please try again later.',
    updatedBy: '',
    updatedAt: null,
  });
  const [savingControls, setSavingControls] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLogs(JSON.parse(localStorage.getItem('garage_debug_logs') || '[]'));
    } catch { setLogs([]); }

    const keys = [];
    try {
      for (const k of Object.keys(localStorage)) {
        const size = storageSize(k);
        if (size > 0) keys.push({ key: k, size });
      }
    } catch { }
    keys.sort((a, b) => b.size - a.size);
    setStorageKeys(keys);

    try {
      const [s, al] = await Promise.allSettled([
        api.getSettings(),
        api.getPlatformAuditLogs(),
      ]);
      if (s.status === 'fulfilled' && s.value) {
        setControls({
          maintenanceMode: Boolean(s.value.maintenanceMode),
          maintenanceMessage: s.value.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance. Please check back shortly.',
          maintenanceEta: s.value.maintenanceEta || '',
          registrationOpen: s.value.registrationOpen !== false,
          registrationClosedMessage: s.value.registrationClosedMessage || 'Garage registration is temporarily closed. Please try again later.',
          updatedBy: s.value.updatedBy || '',
          updatedAt: s.value.updatedAt || null,
        });
      }
      if (al.status === 'fulfilled' && Array.isArray(al.value)) {
        setAuditLogs(al.value);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSavePlatformControls = async (override = {}) => {
    const next = { ...controls, ...override };
    if (override.maintenanceMode !== undefined && override.maintenanceMode !== controls.maintenanceMode) {
      const msg = override.maintenanceMode
        ? 'Enable Maintenance Mode? Normal garage users will be temporarily blocked while Platform Owner retains full access.'
        : 'Disable Maintenance Mode and restore normal garage access?';
      if (!window.confirm(msg)) return;
    }
    if (override.registrationOpen !== undefined && override.registrationOpen !== controls.registrationOpen) {
      const msg = override.registrationOpen
        ? 'Reopen new garage registration?'
        : 'Close new garage registration? Existing garages will continue operating normally.';
      if (!window.confirm(msg)) return;
    }
    setSavingControls(true);
    try {
      const updated = await api.updatePlatformControls({
        maintenanceMode: next.maintenanceMode,
        maintenanceMessage: next.maintenanceMessage,
        maintenanceEta: next.maintenanceEta,
        registrationOpen: next.registrationOpen,
        registrationClosedMessage: next.registrationClosedMessage,
      });
      setControls({
        maintenanceMode: Boolean(updated.maintenanceMode),
        maintenanceMessage: updated.maintenanceMessage || '',
        maintenanceEta: updated.maintenanceEta || '',
        registrationOpen: updated.registrationOpen !== false,
        registrationClosedMessage: updated.registrationClosedMessage || '',
        updatedBy: updated.updatedBy || '',
        updatedAt: updated.updatedAt || null,
      });
      showToast('Platform controls updated successfully.', 'success');
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to update platform controls.', 'danger');
    } finally {
      setSavingControls(false);
    }
  };

  useEffect(() => { loadData(); }, [loadData]);

  const clearLogs = () => { localStorage.removeItem('garage_debug_logs'); loadData(); };

  const exportAll = () => {
    try {
      const dump = {};
      for (const k of Object.keys(localStorage)) { try { dump[k] = JSON.parse(localStorage.getItem(k)); } catch { dump[k] = localStorage.getItem(k); } }
      const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `mechpro_export_${Date.now()}.json`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { alert('Export failed: ' + e.message); }
  };

  const globalWipe = async () => {
    if (purgeInput !== 'PURGE ALL') {
      showToast("Please type PURGE ALL to confirm platform purge.", "warning");
      return;
    }
    setConfirmWipe(false);
    try {
      const res = await platformPurgeAsync();
      if (res.success) {
        showToast("Platform data purged successfully. All client garages removed.", "success");
        setPurgeInput('');
        // Preserve Platform Owner session & token while clearing cached garage data
        const keepKeys = ['garage_token', 'garage_current_user', 'garage_remembered_id', 'garage_remembered_method'];
        const preserved = {};
        keepKeys.forEach(k => {
          const val = localStorage.getItem(k);
          if (val !== null) preserved[k] = val;
        });
        localStorage.clear();
        Object.entries(preserved).forEach(([k, v]) => localStorage.setItem(k, v));
        if (onRefresh) onRefresh();
      } else {
        showToast(res.message || "Failed to purge database.", "danger");
      }
    } catch (err) {
      showToast(err.message || "Failed to purge database.", "danger");
    }
  };

  const LOG_COLORS = {
    SAVE_SUCCESS: '#10b981', LOAD_MISSING: '#94a3b8', SAVE_ERROR: '#f43f5e',
    LOAD_ERROR: '#f43f5e', RECOVERY_SUCCESS: '#f59e0b', SAVE_REJECTED: '#f59e0b',
    INIT_LOAD_COMPLETE: '#6366f1', INIT_LOAD_START: '#6366f1',
  };

  const maxKeySize = Math.max(...storageKeys.map(k => k.size), 1);

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">Platform Control Center</h2>
          <p className="sap-panel-sub">Maintenance mode, independent garage registration controls, audit logs, and system operations</p>
        </div>
        <div className="sap-action-row">
          <button className="sap-btn-ghost" onClick={loadData}><RefreshCw size={15} /> Refresh</button>
          <button className="sap-btn-ghost" onClick={exportAll}><Download size={15} /> Export All</button>
        </div>
      </div>

      {/* Independent Platform Controls: Maintenance Mode & Registration */}
      <div className="sap-sys-grid" style={{ marginBottom: 20 }}>
        <div className="sap-chart-card">
          <div className="sap-chart-title" style={{ justifyContent: 'space-between' }}>
            <span><ShieldAlert size={16} /> Maintenance Mode</span>
            <span className={`sap-badge ${controls.maintenanceMode ? 'badge-suspended' : 'badge-active'}`}>
              {controls.maintenanceMode ? 'ON (Active)' : 'OFF (Normal)'}
            </span>
          </div>
          <p style={{ fontSize: '0.82rem', opacity: 0.72, marginBottom: 12 }}>
            Temporarily restricts normal garage users and APIs while keeping Platform Owner access active.
          </p>
          <div className="sap-form-group">
            <label className="sap-form-label">Maintenance Message</label>
            <textarea
              className="sap-form-input sap-textarea"
              rows={2}
              value={controls.maintenanceMessage}
              onChange={e => setControls(c => ({ ...c, maintenanceMessage: e.target.value }))}
            />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Estimated Restoration Time (Optional)</label>
            <input
              type="text"
              className="sap-form-input"
              placeholder="e.g. 2:00 PM EAT or 30 minutes"
              value={controls.maintenanceEta}
              onChange={e => setControls(c => ({ ...c, maintenanceEta: e.target.value }))}
            />
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            <button
              type="button"
              className={controls.maintenanceMode ? 'sap-btn-primary' : 'sap-btn-danger'}
              disabled={savingControls}
              onClick={() => handleSavePlatformControls({ maintenanceMode: !controls.maintenanceMode })}
            >
              <Power size={15} /> {controls.maintenanceMode ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}
            </button>
            <button
              type="button"
              className="sap-btn-ghost"
              disabled={savingControls}
              onClick={() => handleSavePlatformControls()}
            >
              <Check size={15} /> Save Message &amp; ETA
            </button>
          </div>
        </div>

        <div className="sap-chart-card">
          <div className="sap-chart-title" style={{ justifyContent: 'space-between' }}>
            <span><Building2 size={16} /> Garage Registration Control</span>
            <span className={`sap-badge ${controls.registrationOpen ? 'badge-active' : 'badge-suspended'}`}>
              {controls.registrationOpen ? 'OPEN' : 'CLOSED'}
            </span>
          </div>
          <p style={{ fontSize: '0.82rem', opacity: 0.72, marginBottom: 12 }}>
            Operates independently from Maintenance Mode. Closing registration only blocks new garage signups; existing garages continue operating normally.
          </p>
          <div className="sap-form-group">
            <label className="sap-form-label">Registration Closure Message</label>
            <textarea
              className="sap-form-input sap-textarea"
              rows={2}
              value={controls.registrationClosedMessage}
              onChange={e => setControls(c => ({ ...c, registrationClosedMessage: e.target.value }))}
            />
          </div>
          {controls.updatedAt && (
            <div style={{ fontSize: '0.76rem', opacity: 0.65, marginBottom: 12 }}>
              Last updated by <strong>{controls.updatedBy || 'Platform Owner'}</strong> on {new Date(controls.updatedAt).toLocaleString()}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            <button
              type="button"
              className={controls.registrationOpen ? 'sap-btn-danger' : 'sap-btn-primary'}
              disabled={savingControls}
              onClick={() => handleSavePlatformControls({ registrationOpen: !controls.registrationOpen })}
            >
              <Power size={15} /> {controls.registrationOpen ? 'Close New Registration' : 'Reopen Registration'}
            </button>
            <button
              type="button"
              className="sap-btn-ghost"
              disabled={savingControls}
              onClick={() => handleSavePlatformControls()}
            >
              <Check size={15} /> Save Closure Message
            </button>
          </div>
        </div>
      </div>

      {/* Platform Audit Logs */}
      <div className="sap-chart-card" style={{ marginBottom: 20 }}>
        <div className="sap-chart-title"><Activity size={16} /> Recent Platform Audit Logs</div>
        <div className="sap-log-scroll" style={{ maxHeight: 220 }}>
          {auditLogs.length === 0 ? (
            <div className="sap-empty">No audit logs recorded yet</div>
          ) : auditLogs.map((al) => (
            <div key={al.id} className="sap-log-entry">
              <span className="sap-log-time">{new Date(al.timestamp).toLocaleString()}</span>
              <span className="sap-log-op" style={{ color: '#60a5fa' }}>{al.action}</span>
              <span className="sap-log-msg">{al.details || '—'}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="sap-sys-grid">
        {/* Storage Breakdown */}
        <div className="sap-chart-card">
          <div className="sap-chart-title"><HardDrive size={16} /> Storage Breakdown</div>
          <div className="sap-storage-table">
            {storageKeys.slice(0, 15).map(({ key, size }) => (
              <div key={key} className="sap-storage-row">
                <span className="sap-storage-key" title={key}>{key.length > 32 ? '…' + key.slice(-30) : key}</span>
                <div className="sap-storage-mini-bar-track">
                  <div className="sap-storage-mini-bar" style={{ width: `${(size / maxKeySize) * 100}%` }} />
                </div>
                <span className="sap-storage-sz">{fmtKB(size)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Debug Logs */}
        <div className="sap-chart-card">
          <div className="sap-chart-title" style={{ justifyContent: 'space-between' }}>
            <span><Activity size={16} /> Debug Logs</span>
            <button className="sap-btn-ghost sap-btn-xs" onClick={clearLogs}>Clear</button>
          </div>
          <div className="sap-log-scroll">
            {logs.length === 0 ? (
              <div className="sap-empty">No debug logs</div>
            ) : logs.map((log, i) => (
              <div key={i} className="sap-log-entry">
                <span className="sap-log-time">{new Date(log.time).toLocaleTimeString()}</span>
                <span className="sap-log-op" style={{ color: LOG_COLORS[log.op] || '#94a3b8' }}>{log.op}</span>
                <span className="sap-log-msg">[{log.key}] {log.details}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Danger Zone */}
      <div className="sap-danger-zone">
        <div className="sap-danger-header"><AlertTriangle size={18} /> Danger Zone</div>
        <p className="sap-danger-desc">Irreversible destructive actions. Proceed with extreme caution.</p>
        <div className="sap-danger-actions">
          <button className="sap-btn-danger sap-btn-outline" onClick={clearLogs}><Activity size={15} /> Clear All Logs</button>
          <button className="sap-btn-danger" onClick={() => setConfirmWipe(true)}><Trash2 size={15} /> Global Platform Purge</button>
        </div>
      </div>

      {confirmWipe && (
        <div className="sap-modal-overlay" onClick={() => { setConfirmWipe(false); setPurgeInput(''); }}>
          <div className="sap-modal sap-modal--danger" onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <h3><AlertTriangle size={18} style={{ color: '#f43f5e' }} /> GLOBAL PURGE</h3>
              <button className="sap-modal-close" onClick={() => { setConfirmWipe(false); setPurgeInput(''); }}><X size={18} /></button>
            </div>
            <div className="sap-modal-body">
              <p>This will erase <strong>ALL data</strong> across the entire platform — all clients, users, repairs, messages, and logs.</p>
              <p style={{ color: '#f43f5e', marginTop: 8, fontWeight: 600 }}>This action is terminal and cannot be undone.</p>
              <div className="sap-form-group" style={{ marginTop: 15 }}>
                <label className="sap-form-label" style={{ color: '#e2e8f0' }}>Type <strong>PURGE ALL</strong> to confirm:</label>
                <input
                  type="text"
                  className="sap-form-input"
                  style={{ borderColor: '#f43f5e', background: 'rgba(244, 63, 94, 0.05)' }}
                  placeholder="PURGE ALL"
                  value={purgeInput}
                  onChange={e => setPurgeInput(e.target.value)}
                />
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => { setConfirmWipe(false); setPurgeInput(''); }}>Cancel</button>
              <button className="sap-btn-danger" onClick={globalWipe} disabled={purgeInput !== 'PURGE ALL'}><Trash2 size={16} /> Confirm Purge Everything</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ════════════════════════════════════════════════════
   6.  BROADCAST PANEL
════════════════════════════════════════════════════ */
// ... (existing BroadcastPanel code)

/* ════════════════════════════════════════════════════
   7.  SUBSCRIPTIONS PANEL
════════════════════════════════════════════════════ */
const SubscriptionsPanel = ({ accounts, garages, requests, onApprove, onReject, revenueFilter, setRevenueFilter }) => {
  const { t } = useAppContext();
  const filter = revenueFilter || 'pending';
  const setFilter = setRevenueFilter || (() => {});
  const [viewingReceipt, setViewingReceipt] = useState(null);
  const [approvingId, setApprovingId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [datePreset, setDatePreset] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const handleDatePreset = (preset) => {
    setDatePreset(preset);
    const now = new Date();
    const toIso = (d) => d.toISOString().slice(0, 10);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      const today = toIso(now);
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7d') {
      setDateFrom(toIso(new Date(now.getTime() - 6 * 86400000)));
      setDateTo(toIso(now));
    } else if (preset === 'month') {
      setDateFrom(toIso(new Date(now.getFullYear(), now.getMonth(), 1)));
      setDateTo(toIso(now));
    } else if (preset === '30d') {
      setDateFrom(toIso(new Date(now.getTime() - 29 * 86400000)));
      setDateTo(toIso(now));
    }
  };

  const uniquePlans = useMemo(() => {
    const set = new Set();
    requests.forEach(r => { if (r.planId) set.add(r.planId); });
    return Array.from(set);
  }, [requests]);

  const statusCounts = useMemo(() => ({
    all: requests.length,
    pending: requests.filter(r => r.status === 'pending').length,
    approved: requests.filter(r => r.status === 'approved').length,
    rejected: requests.filter(r => r.status === 'rejected').length,
  }), [requests]);

  const filteredRequests = useMemo(() => {
    return requests.filter(r => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (planFilter !== 'all' && r.planId !== planFilter) return false;

      if (dateFrom) {
        const fromDt = new Date(`${dateFrom}T00:00:00`);
        if (!r.createdAt || new Date(r.createdAt) < fromDt) return false;
      }
      if (dateTo) {
        const toDt = new Date(`${dateTo}T23:59:59.999`);
        if (!r.createdAt || new Date(r.createdAt) > toDt) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const garageName = (garages.find(g => g.id === r.garageId)?.name || r.admin?.garageName || '').toLowerCase();
        const adminName = (r.admin?.name || '').toLowerCase();
        const ref = (r.referenceNumber || '').toLowerCase();
        const gid = (r.garageId || '').toLowerCase();
        if (!garageName.includes(q) && !adminName.includes(q) && !ref.includes(q) && !gid.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [requests, garages, filter, planFilter, dateFrom, dateTo, searchQuery]);

  const filteredSummary = useMemo(() => {
    const totalAmount = filteredRequests.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const approvedAmount = filteredRequests.filter(r => r.status === 'approved').reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const pendingAmount = filteredRequests.filter(r => r.status === 'pending').reduce((s, r) => s + (Number(r.amount) || 0), 0);
    return { totalAmount, approvedAmount, pendingAmount };
  }, [filteredRequests]);

  const handleExportCsv = () => {
    const header = ['Date', 'Garage', 'Admin', 'Plan', 'Amount (ETB)', 'Status', 'Reference'];
    const rows = filteredRequests.map(r => [
      r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '',
      garages.find(g => g.id === r.garageId)?.name || r.admin?.garageName || 'Unknown',
      r.admin?.name || '',
      r.planName || r.planId || '',
      Number(r.amount) || 0,
      r.status || '',
      r.referenceNumber || ''
    ]);
    const csv = [header, ...rows]
      .map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mechpro_subscriptions_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setPlanFilter('all');
    handleDatePreset('all');
  };

  const handleApproveWithIndicator = (r) => {
    setApprovingId(r.id);
    setTimeout(() => {
      onApprove(r);
      setApprovingId(null);
    }, 800);
  };

  return (
    <div className="sap-panel">
      <div className="sap-panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="sap-panel-title">Subscription Requests</h2>
          <p className="sap-panel-sub">Verify payments, filter by date range &amp; plan, and activate client accounts</p>
        </div>
        <button type="button" className="sap-btn-ghost" onClick={handleExportCsv} disabled={filteredRequests.length === 0}>
          <Download size={15} /> Export CSV
        </button>
      </div>

      {/* Status Tabs */}
      <div className="sap-filter-row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button className={`sap-btn-ghost ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>All ({statusCounts.all})</button>
        <button className={`sap-btn-ghost ${filter === 'pending' ? 'active' : ''}`} onClick={() => setFilter('pending')}>Pending ({statusCounts.pending})</button>
        <button className={`sap-btn-ghost ${filter === 'approved' ? 'active' : ''}`} onClick={() => setFilter('approved')}>Approved ({statusCounts.approved})</button>
        <button className={`sap-btn-ghost ${filter === 'rejected' ? 'active' : ''}`} onClick={() => setFilter('rejected')}>Rejected ({statusCounts.rejected})</button>
      </div>

      {/* Date Range, Plan & Search Filters */}
      <div className="sap-filter-row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 10, alignItems: 'center' }}>
        <div className="sap-search-box" style={{ minWidth: 220, flex: '1 1 220px' }}>
          <Search size={14} />
          <input
            type="text"
            placeholder="Search garage, owner, ID, or reference..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>

        <select className="sap-sup-status-select" value={planFilter} onChange={e => setPlanFilter(e.target.value)}>
          <option value="all">All Plans</option>
          {uniquePlans.map(p => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>

        <select className="sap-sup-status-select" value={datePreset} onChange={e => handleDatePreset(e.target.value)}>
          <option value="all">All Dates</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 Days</option>
          <option value="month">This Month</option>
          <option value="30d">Last 30 Days</option>
          <option value="custom">Custom Range</option>
        </select>

        <input
          type="date"
          className="sap-sup-status-select"
          value={dateFrom}
          onChange={e => { setDateFrom(e.target.value); setDatePreset('custom'); }}
          title="From date"
        />
        <span style={{ color: 'var(--sap-text-muted)', fontSize: '0.8rem' }}>to</span>
        <input
          type="date"
          className="sap-sup-status-select"
          value={dateTo}
          onChange={e => { setDateTo(e.target.value); setDatePreset('custom'); }}
          title="To date"
        />

        {(searchQuery || planFilter !== 'all' || dateFrom || dateTo) && (
          <button type="button" className="sap-btn-xs sap-btn-ghost" onClick={clearFilters}>
            <X size={13} /> Clear
          </button>
        )}
      </div>

      {/* Filtered Summary Strip */}
      <div className="sap-stats-grid" style={{ margin: '14px 0' }}>
        <div className="sap-stat-card accent-indigo">
          <div className="sap-stat-icon"><FileText size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{filteredRequests.length}</div>
            <div className="sap-stat-label">Matching Requests</div>
          </div>
        </div>
        <div className="sap-stat-card accent-cyan">
          <div className="sap-stat-icon"><DollarSign size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{fmt(filteredSummary.totalAmount)} ETB</div>
            <div className="sap-stat-label">Filtered Total</div>
          </div>
        </div>
        <div className="sap-stat-card accent-emerald">
          <div className="sap-stat-icon"><CheckCircle2 size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{fmt(filteredSummary.approvedAmount)} ETB</div>
            <div className="sap-stat-label">Approved in Filter</div>
          </div>
        </div>
        <div className="sap-stat-card accent-amber">
          <div className="sap-stat-icon"><Clock size={20} /></div>
          <div className="sap-stat-body">
            <div className="sap-stat-val">{fmt(filteredSummary.pendingAmount)} ETB</div>
            <div className="sap-stat-label">Pending in Filter</div>
          </div>
        </div>
      </div>

      <div className="sap-table-wrap">
        <table className="sap-table">
          <thead>
            <tr>
              <th>Client / Garage</th>
              <th>Plan</th>
              <th>Amount</th>
              <th>Date</th>
              <th>Receipt</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredRequests.length === 0 ? (
              <tr><td colSpan="6" className="sap-empty">No subscription requests match the selected filters.</td></tr>
            ) : (
              filteredRequests.map(r => (
                <tr key={r.id}>
                  <td>
                    <div className="sap-user-cell">
                      <div>
                        <div className="sap-fw600">{garages.find(g => g.id === r.garageId)?.name || r.admin?.garageName || 'Unknown Garage'}</div>
                        <div className="sap-text-sm">{r.admin?.name || ''} &bull; ID: {r.garageId?.slice(0, 12) || '-'}</div>
                      </div>
                    </div>
                  </td>
                  <td><RoleChip role={r.planId} /></td>
                  <td className="sap-fw600">{r.amount} ETB</td>
                  <td className="sap-text-sm">{new Date(r.createdAt).toLocaleDateString()}</td>
                  <td>
                    <button
                      className="sap-icon-btn sap-icon-btn--blue"
                      title="View Receipt"
                      onClick={() => setViewingReceipt(r)}
                    >
                      <Eye size={14} />
                    </button>
                  </td>
                  <td>
                    <div className="sap-action-row">
                      {approvingId === r.id ? (
                        <div className="sap-success-indicator">
                          <CheckCircle2 size={18} color="#10b981" />
                          <span style={{ color: '#10b981', fontSize: '12px', fontWeight: 600 }}>Approved</span>
                        </div>
                      ) : (
                        <>
                          {(r.status === 'pending' || r.status === 'rejected') && (
                            <button className="sap-btn-xs sap-btn-primary" onClick={() => handleApproveWithIndicator(r)}>
                              {r.status === 'rejected' ? 'Approve Again' : 'Approve'}
                            </button>
                          )}
                          {(r.status === 'pending' || r.status === 'approved') && (
                            <button className="sap-btn-xs sap-btn-danger sap-btn-outline" onClick={() => onReject(r)}>
                              {r.status === 'approved' ? 'Reject & Suspend' : 'Reject'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* RECEIPT VIEWER MODAL */}
      {viewingReceipt && (
        <div className="sap-modal-overlay" onClick={() => setViewingReceipt(null)}>
          <div className="sap-modal" style={{ maxWidth: 600 }} onClick={e => e.stopPropagation()}>
            <div className="sap-modal-header">
              <div>
                <h3 className="sap-modal-title">Payment Verification</h3>
                <p className="sap-modal-sub">Submitted by {garages.find(g => g.id === viewingReceipt.garageId)?.name || viewingReceipt.admin?.garageName || 'Unknown Garage'}</p>
              </div>
              <button className="sap-modal-close" onClick={() => setViewingReceipt(null)}><X size={20} /></button>
            </div>
            <div className="sap-modal-body" style={{ background: '#0a0f18' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
                <div className="sap-chart-card" style={{ padding: 15 }}>
                  <div className="sap-text-xs sap-opacity-60">Plan Selected</div>
                  <div className="sap-fw600" style={{ color: '#6366f1' }}>{viewingReceipt.planName || viewingReceipt.planId}</div>
                </div>
                <div className="sap-chart-card" style={{ padding: 15 }}>
                  <div className="sap-text-xs sap-opacity-60">Amount Paid</div>
                  <div className="sap-fw600" style={{ color: '#10b981' }}>{viewingReceipt.amount} ETB</div>
                </div>
              </div>

              {viewingReceipt.referenceNumber && (
                <div className="sap-chart-card" style={{ padding: 15, marginBottom: 20 }}>
                  <div className="sap-text-xs sap-opacity-60">Reference Number</div>
                  <div className="sap-fw600" style={{ fontFamily: 'monospace' }}>{viewingReceipt.referenceNumber}</div>
                </div>
              )}

              {viewingReceipt.notes && (
                <div className="sap-chart-card" style={{ padding: 15, marginBottom: 20 }}>
                  <div className="sap-text-xs sap-opacity-60">Client Notes</div>
                  <div className="sap-text-sm">{viewingReceipt.notes}</div>
                </div>
              )}

              <div className="sap-section-label" style={{ marginBottom: 10 }}>Evidence Screenshot</div>
              <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.1)', background: '#000' }}>
                <img
                  src={viewingReceipt.receipt}
                  alt="Receipt"
                  style={{ width: '100%', maxHeight: 400, objectFit: 'contain', display: 'block' }}
                />
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setViewingReceipt(null)}>Close</button>
              {viewingReceipt && (
                <>
                  {(viewingReceipt.status === 'pending' || viewingReceipt.status === 'approved') && (
                    <button className="sap-btn-danger sap-btn-outline" onClick={() => { onReject(viewingReceipt); setViewingReceipt(null); }}>
                      {viewingReceipt.status === 'approved' ? 'Reject (Override)' : 'Reject'}
                    </button>
                  )}
                  {(viewingReceipt.status === 'pending' || viewingReceipt.status === 'rejected') && (
                    <button className="sap-btn-primary" onClick={() => { handleApproveWithIndicator(viewingReceipt); setViewingReceipt(null); }}>
                      {viewingReceipt.status === 'rejected' ? 'Approve (Override)' : 'Approve & Activate'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ════════════════════════════════════════════════════
   8.  FINANCE PANEL
════════════════════════════════════════════════════ */
/* ════════════════════════════════════════════════════
   8.  FINANCE PANEL
════════════════════════════════════════════════════ */
const FinancePanel = () => {
  const { t } = useAppContext();
  const { getPlatformSettingsAsync, updatePlatformSettingsAsync, showToast } = useAuth();
  const [settings, setSettings] = useState(null);
  const [success, setSuccess] = useState(false);
  const [showAddAcc, setShowAddAcc] = useState(false);
  const [editingAcc, setEditingAcc] = useState(null);
  const [accForm, setAccForm] = useState({
    type: 'bank', provider: ETHIOPIAN_BANKS[0], accountName: '', accountNumber: '',
    branchName: '', mobileNumber: '', instructions: '', status: 'active'
  });

  // Plans Management States
  const [showAddPlan, setShowAddPlan] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [planForm, setPlanForm] = useState({
    name: '', duration: 30, price: 0, status: 'active'
  });

  const loadData = useCallback(async () => {
    const s = await getPlatformSettingsAsync();
    setSettings(s);
  }, [getPlatformSettingsAsync]);

  useEffect(() => { loadData(); }, [loadData]);

  const saveSettings = async (newSettings) => {
    const s = newSettings || settings;
    const res = await updatePlatformSettingsAsync(s);
    if (res.success) {
      setSettings({ ...s });
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } else {
      showToast(res.message || "Failed to save settings.", "danger");
    }
  };

  // Plans Handlers
  const handleAddPlan = () => {
    if (!planForm.name || planForm.duration <= 0 || planForm.price < 0) {
      showToast("Please fill all plan fields correctly.", "warning");
      return;
    }
    const newId = planForm.name.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now();
    const newPlan = {
      id: newId,
      name: planForm.name,
      duration: Number(planForm.duration),
      price: Number(planForm.price),
      status: planForm.status
    };
    const updated = {
      ...settings,
      plans: [...(settings.plans || []), newPlan]
    };
    saveSettings(updated);
    setShowAddPlan(false);
    setPlanForm({ name: '', duration: 30, price: 0, status: 'active' });
  };

  const handleEditPlan = () => {
    if (!editingPlan.name || editingPlan.duration <= 0 || editingPlan.price < 0) {
      showToast("Please fill all plan fields correctly.", "warning");
      return;
    }
    const updated = {
      ...settings,
      plans: (settings?.plans || []).map(p => p.id === editingPlan.id ? { ...editingPlan, price: Number(editingPlan.price), duration: Number(editingPlan.duration) } : p)
    };
    saveSettings(updated);
    setEditingPlan(null);
  };

  const togglePlanStatus = (id) => {
    const updated = {
      ...settings,
      plans: (settings?.plans || []).map(p =>
        p.id === id ? { ...p, status: p.status === 'active' ? 'inactive' : 'active' } : p
      )
    };
    saveSettings(updated);
  };

  const deletePlan = (id) => {
    if (!confirm("Are you sure you want to delete this subscription plan?")) return;
    const updated = {
      ...settings,
      plans: (settings?.plans || []).filter(p => p.id !== id)
    };
    saveSettings(updated);
  };

  // Payment Methods Handlers
  const toggleAccountStatus = (id) => {
    const updated = {
      ...settings,
      paymentMethods: (settings?.paymentMethods || []).map(m =>
        m.id === id ? { ...m, status: m.status === 'active' ? 'inactive' : 'active' } : m
      )
    };
    saveSettings(updated);
  };

  const deleteAccount = (id) => {
    if (!confirm("Are you sure you want to delete this payment account?")) return;
    const updated = {
      ...settings,
      paymentMethods: (settings?.paymentMethods || []).filter(m => m.id !== id)
    };
    saveSettings(updated);
  };

  const handleAddAccount = () => {
    const newAcc = {
      ...accForm,
      id: `acc_${Date.now()}`
    };
    const updated = {
      ...settings,
      paymentMethods: [...(settings?.paymentMethods || []), newAcc]
    };
    saveSettings(updated);
    setShowAddAcc(false);
    setAccForm({ type: 'bank', provider: ETHIOPIAN_BANKS[0], accountName: '', accountNumber: '', branchName: '', mobileNumber: '', instructions: '', status: 'active' });
  };

  const handleEditAccountSubmit = () => {
    const updated = {
      ...settings,
      paymentMethods: (settings?.paymentMethods || []).map(m => m.id === editingAcc.id ? { ...editingAcc } : m)
    };
    saveSettings(updated);
    setEditingAcc(null);
  };

  if (!settings) return null;

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">Finance Configuration</h2>
          <p className="sap-panel-sub">Manage subscription plans, pricing, and bank accounts</p>
        </div>
        {success && <div className="sap-badge badge-active">Settings Saved Successfully!</div>}
      </div>

      <div className="sap-sys-grid" style={{ gap: 24 }}>
        {/* SUBSCRIPTION PLANS SECTION */}
        <div className="sap-chart-card">
          <div className="sap-section-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><DollarSign size={14} /> Subscription Plans</div>
            <button className="sap-btn-ghost sap-btn-xs" onClick={() => setShowAddPlan(true)}><Plus size={14} /> Add Plan</button>
          </div>
          
          <div className="sap-member-list" style={{ marginTop: 15, maxHeight: 310, overflowY: 'auto', paddingRight: 5 }}>
            {(settings?.plans || []).length === 0 ? (
              <div className="sap-empty" style={{ padding: 20 }}>No subscription plans configured</div>
            ) : (
              (settings?.plans || []).map(p => (
                <div key={p.id} className="sap-member-pill" style={{ width: '100%', justifyContent: 'space-between', padding: 12, background: p.status === 'inactive' ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.04)', opacity: p.status === 'inactive' ? 0.6 : 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div className="sap-member-avatar" style={{ background: p.status === 'inactive' ? '#475569' : 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}>
                      <Zap size={15} />
                    </div>
                    <div>
                      <div className="sap-member-name" style={{ fontSize: '0.95rem' }}>{p.name}</div>
                      <div className="sap-text-sm" style={{ fontWeight: 700, color: '#10b981' }}>{p.price} ETB <span style={{ fontWeight: 400, color: 'rgba(255,255,255,0.5)', fontSize: '0.8rem' }}>({p.duration} days)</span></div>
                    </div>
                  </div>
                  <div className="sap-action-row">
                    <button className="sap-icon-btn sap-icon-btn--blue" title="Edit Plan" onClick={() => setEditingPlan(p)}>
                      <Edit3 size={13} />
                    </button>
                    <button className={`sap-icon-btn ${p.status === 'active' ? 'sap-icon-btn--amber' : 'sap-icon-btn--green'}`} title={p.status === 'active' ? 'Disable' : 'Enable'} onClick={() => togglePlanStatus(p.id)}>
                      <Power size={13} />
                    </button>
                    <button className="sap-icon-btn sap-icon-btn--red" title="Delete Plan" onClick={() => deletePlan(p.id)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* PAYMENT ACCOUNTS SECTION */}
        <div className="sap-chart-card">
          <div className="sap-section-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Landmark size={14} /> Payment Accounts</div>
            <button className="sap-btn-ghost sap-btn-xs" onClick={() => setShowAddAcc(true)}><Plus size={14} /> Add Account</button>
          </div>
          
          <div className="sap-member-list" style={{ marginTop: 15, maxHeight: 310, overflowY: 'auto', paddingRight: 5 }}>
            {(settings?.paymentMethods || []).length === 0 ? (
              <div className="sap-empty" style={{ padding: 20 }}>No payment accounts configured</div>
            ) : (
              (settings?.paymentMethods || []).map(m => (
                <div key={m.id} className="sap-member-pill" style={{ width: '100%', justifyContent: 'space-between', padding: 12, background: m.status === 'inactive' ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.04)', opacity: m.status === 'inactive' ? 0.6 : 1, flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div className="sap-member-avatar" style={{ background: m.type === 'bank' ? '#6366f1' : '#10b981' }}>
                        {m.type === 'bank' ? <Landmark size={15} /> : <Radio size={15} />}
                      </div>
                      <div>
                        <div className="sap-member-name" style={{ fontSize: '0.95rem' }}>{m.provider}</div>
                        <div className="sap-text-sm" style={{ fontFamily: 'monospace', color: '#6366f1', fontWeight: 600 }}>{m.type === 'bank' ? m.accountNumber : m.mobileNumber}</div>
                        <div className="sap-text-xs sap-opacity-60">{m.accountName}</div>
                      </div>
                    </div>
                    <div className="sap-action-row">
                      <button className="sap-icon-btn sap-icon-btn--blue" title="Edit Account" onClick={() => setEditingAcc(m)}>
                        <Edit3 size={13} />
                      </button>
                      <button className={`sap-icon-btn ${m.status === 'active' ? 'sap-icon-btn--amber' : 'sap-icon-btn--green'}`} title={m.status === 'active' ? 'Deactivate' : 'Activate'} onClick={() => toggleAccountStatus(m.id)}>
                        <Power size={13} />
                      </button>
                      <button className="sap-icon-btn sap-icon-btn--red" title="Delete Account" onClick={() => deleteAccount(m.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  {m.instructions && (
                    <div className="sap-text-xs sap-opacity-70" style={{ padding: '6px 10px', borderRadius: 6, background: 'rgba(255,255,255,0.03)', borderLeft: '3px solid #6366f1' }}>
                      <strong>Instructions:</strong> {m.instructions}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* POLICY SECTION */}
      <div className="sap-storage-card" style={{ marginTop: 24 }}>
        <div className="sap-section-label" style={{ marginBottom: 15 }}><Zap size={14} /> Global Subscription Policy</div>
        <div className="sap-form-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 20 }}>
          <div className="sap-form-group">
            <label className="sap-form-label">Default Free Trial (Days)</label>
            <input
              type="number"
              className="sap-form-input"
              value={settings?.trialDays ?? ''}
              onChange={(e) => setSettings({ ...settings, trialDays: Number(e.target.value) })}
            />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Global Tax Rate (%)</label>
            <input
              type="number"
              className="sap-form-input"
              value={settings?.taxRate ?? ''}
              onChange={(e) => setSettings({ ...settings, taxRate: parseFloat(e.target.value) })}
            />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Platform Service Fee (ETB)</label>
            <input
              type="number"
              className="sap-form-input"
              value={settings?.platformFees ?? ''}
              onChange={(e) => setSettings({ ...settings, platformFees: parseFloat(e.target.value) })}
            />
          </div>
        </div>
        <div className="sap-form-group" style={{ marginTop: 20 }}>
          <label className="sap-form-label">System Enforcement Status</label>
          <div style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'center' }}>
            <StatusBadge status="active" />
            <span className="sap-text-sm sap-opacity-70">Monitors all garage accounts every 5 minutes. Suspends access instantly upon expiry.</span>
          </div>
        </div>
        <button className="sap-btn-primary" style={{ marginTop: 24, padding: '10px 24px' }} onClick={() => saveSettings()}>
          Update Platform Policy
        </button>
      </div>

      {/* ADD PLAN MODAL */}
      {showAddPlan && (
        <div className="sap-modal-overlay">
          <div className="sap-modal" style={{ maxWidth: 460 }}>
            <div className="sap-modal-header">
              <h3 className="sap-modal-title">Add Subscription Plan</h3>
              <button className="sap-modal-close" onClick={() => setShowAddPlan(false)}><X size={20} /></button>
            </div>
            <div className="sap-modal-body">
              <div className="sap-form-group">
                <label className="sap-form-label">Plan Name</label>
                <input
                  type="text" className="sap-form-input"
                  placeholder="e.g. 3-Month Plan"
                  value={planForm.name}
                  onChange={e => setPlanForm({ ...planForm, name: e.target.value })}
                />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Duration (Days)</label>
                <input
                  type="number" className="sap-form-input"
                  placeholder="e.g. 90"
                  value={planForm.duration}
                  onChange={e => setPlanForm({ ...planForm, duration: Number(e.target.value) })}
                />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Price (ETB)</label>
                <input
                  type="number" className="sap-form-input"
                  placeholder="e.g. 4000"
                  value={planForm.price}
                  onChange={e => setPlanForm({ ...planForm, price: Number(e.target.value) })}
                />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Status</label>
                <select className="sap-select" value={planForm.status} onChange={e => setPlanForm({ ...planForm, status: e.target.value })} style={{ width: '100%', height: 42 }}>
                  <option value="active">Active (Visible to Admins)</option>
                  <option value="inactive">Disabled (Hidden)</option>
                </select>
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setShowAddPlan(false)}>Cancel</button>
              <button className="sap-btn-primary" onClick={handleAddPlan} disabled={!planForm.name}>
                <Check size={16} /> Confirm & Add Plan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PLAN MODAL */}
      {editingPlan && (
        <div className="sap-modal-overlay">
          <div className="sap-modal" style={{ maxWidth: 460 }}>
            <div className="sap-modal-header">
              <h3 className="sap-modal-title">Edit Subscription Plan</h3>
              <button className="sap-modal-close" onClick={() => setEditingPlan(null)}><X size={20} /></button>
            </div>
            <div className="sap-modal-body">
              <div className="sap-form-group">
                <label className="sap-form-label">Plan Name</label>
                <input
                  type="text" className="sap-form-input"
                  value={editingPlan.name}
                  onChange={e => setEditingPlan({ ...editingPlan, name: e.target.value })}
                />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Duration (Days)</label>
                <input
                  type="number" className="sap-form-input"
                  value={editingPlan.duration}
                  onChange={e => setEditingPlan({ ...editingPlan, duration: Number(e.target.value) })}
                />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Price (ETB)</label>
                <input
                  type="number" className="sap-form-input"
                  value={editingPlan.price}
                  onChange={e => setEditingPlan({ ...editingPlan, price: Number(e.target.value) })}
                />
              </div>
              <div className="sap-form-group">
                <label className="sap-form-label">Status</label>
                <select className="sap-select" value={editingPlan.status} onChange={e => setEditingPlan({ ...editingPlan, status: e.target.value })} style={{ width: '100%', height: 42 }}>
                  <option value="active">Active (Visible to Admins)</option>
                  <option value="inactive">Disabled (Hidden)</option>
                </select>
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setEditingPlan(null)}>Cancel</button>
              <button className="sap-btn-primary" onClick={handleEditPlan}>
                <Check size={16} /> Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD ACCOUNT MODAL */}
      {showAddAcc && (
        <div className="sap-modal-overlay">
          <div className="sap-modal" style={{ maxWidth: 460 }}>
            <div className="sap-modal-header">
              <h3 className="sap-modal-title">Add Payment Account</h3>
              <button className="sap-modal-close" onClick={() => setShowAddAcc(false)}><X size={20} /></button>
            </div>
            <div className="sap-modal-body">
              <div className="sap-form-group">
                <label className="sap-form-label">Payment Type</label>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    className={`sap-btn-ghost sap-btn-sm ${accForm.type === 'bank' ? 'active' : ''}`}
                    style={{ flex: 1, padding: '10px' }}
                    onClick={() => setAccForm({ ...accForm, type: 'bank', provider: ETHIOPIAN_BANKS[0] })}
                  >
                    <Landmark size={14} /> Bank Account
                  </button>
                  <button
                    className={`sap-btn-ghost sap-btn-sm ${accForm.type === 'mobile' ? 'active' : ''}`}
                    style={{ flex: 1, padding: '10px' }}
                    onClick={() => setAccForm({ ...accForm, type: 'mobile', provider: MOBILE_PROVIDERS[0] })}
                  >
                    <Radio size={14} /> Mobile Banking
                  </button>
                </div>
              </div>

              <div className="sap-form-group">
                <label className="sap-form-label">{accForm.type === 'bank' ? 'Select Bank' : 'Select Provider'}</label>
                <select
                  className="sap-select"
                  style={{ width: '100%', height: 42 }}
                  value={accForm.provider}
                  onChange={(e) => setAccForm({ ...accForm, provider: e.target.value })}
                >
                  {(accForm.type === 'bank' ? ETHIOPIAN_BANKS : MOBILE_PROVIDERS).map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div className="sap-form-group">
                <label className="sap-form-label">Account Holder Name</label>
                <input
                  type="text" className="sap-form-input"
                  placeholder="e.g. MECHPRO TECHNOLOGY PLC"
                  value={accForm.accountName}
                  onChange={e => setAccForm({ ...accForm, accountName: e.target.value })}
                />
              </div>

              {accForm.type === 'bank' ? (
                <>
                  <div className="sap-form-group">
                    <label className="sap-form-label">Account Number</label>
                    <input
                      type="text" className="sap-form-input"
                      placeholder="Enter bank account number"
                      value={accForm.accountNumber}
                      onChange={e => setAccForm({ ...accForm, accountNumber: e.target.value })}
                    />
                  </div>
                  <div className="sap-form-group">
                    <label className="sap-form-label">Branch Name (Optional)</label>
                    <input
                      type="text" className="sap-form-input"
                      placeholder="e.g. Bole Branch"
                      value={accForm.branchName}
                      onChange={e => setAccForm({ ...accForm, branchName: e.target.value })}
                    />
                  </div>
                </>
              ) : (
                <div className="sap-form-group">
                  <label className="sap-form-label">Mobile Number</label>
                  <input
                    type="text" className="sap-form-input"
                    placeholder="e.g. 0911001122"
                    value={accForm.mobileNumber}
                    onChange={e => setAccForm({ ...accForm, mobileNumber: e.target.value })}
                  />
                </div>
              )}

              <div className="sap-form-group">
                <label className="sap-form-label">Payment Instructions (Optional)</label>
                <textarea
                  className="sap-form-input"
                  placeholder="e.g. Please transfer to this account and upload transfer confirmation screenshot."
                  rows={2}
                  value={accForm.instructions}
                  onChange={e => setAccForm({ ...accForm, instructions: e.target.value })}
                />
              </div>

              <div className="sap-form-group">
                <label className="sap-form-label">Initial Status</label>
                <select className="sap-select" value={accForm.status} onChange={e => setAccForm({ ...accForm, status: e.target.value })} style={{ width: '100%', height: 42 }}>
                  <option value="active">Active (Visible to Clients)</option>
                  <option value="inactive">Inactive (Hidden)</option>
                </select>
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setShowAddAcc(false)}>Cancel</button>
              <button className="sap-btn-primary" onClick={handleAddAccount} disabled={!accForm.accountName || (!accForm.accountNumber && !accForm.mobileNumber)}>
                <Check size={16} /> Confirm & Add Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT ACCOUNT MODAL */}
      {editingAcc && (
        <div className="sap-modal-overlay">
          <div className="sap-modal" style={{ maxWidth: 460 }}>
            <div className="sap-modal-header">
              <h3 className="sap-modal-title">Edit Payment Account</h3>
              <button className="sap-modal-close" onClick={() => setEditingAcc(null)}><X size={20} /></button>
            </div>
            <div className="sap-modal-body">
              <div className="sap-form-group">
                <label className="sap-form-label">Payment Type</label>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    className={`sap-btn-ghost sap-btn-sm ${editingAcc.type === 'bank' ? 'active' : ''}`}
                    style={{ flex: 1, padding: '10px' }}
                    onClick={() => setEditingAcc({ ...editingAcc, type: 'bank', provider: ETHIOPIAN_BANKS[0], mobileNumber: '' })}
                  >
                    <Landmark size={14} /> Bank Account
                  </button>
                  <button
                    className={`sap-btn-ghost sap-btn-sm ${editingAcc.type === 'mobile' ? 'active' : ''}`}
                    style={{ flex: 1, padding: '10px' }}
                    onClick={() => setEditingAcc({ ...editingAcc, type: 'mobile', provider: MOBILE_PROVIDERS[0], accountNumber: '', branchName: '' })}
                  >
                    <Radio size={14} /> Mobile Banking
                  </button>
                </div>
              </div>

              <div className="sap-form-group">
                <label className="sap-form-label">{editingAcc.type === 'bank' ? 'Select Bank' : 'Select Provider'}</label>
                <select
                  className="sap-select"
                  style={{ width: '100%', height: 42 }}
                  value={editingAcc.provider}
                  onChange={(e) => setEditingAcc({ ...editingAcc, provider: e.target.value })}
                >
                  {(editingAcc.type === 'bank' ? ETHIOPIAN_BANKS : MOBILE_PROVIDERS).map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div className="sap-form-group">
                <label className="sap-form-label">Account Holder Name</label>
                <input
                  type="text" className="sap-form-input"
                  value={editingAcc.accountName}
                  onChange={e => setEditingAcc({ ...editingAcc, accountName: e.target.value })}
                />
              </div>

              {editingAcc.type === 'bank' ? (
                <>
                  <div className="sap-form-group">
                    <label className="sap-form-label">Account Number</label>
                    <input
                      type="text" className="sap-form-input"
                      value={editingAcc.accountNumber || ''}
                      onChange={e => setEditingAcc({ ...editingAcc, accountNumber: e.target.value })}
                    />
                  </div>
                  <div className="sap-form-group">
                    <label className="sap-form-label">Branch Name (Optional)</label>
                    <input
                      type="text" className="sap-form-input"
                      value={editingAcc.branchName || ''}
                      onChange={e => setEditingAcc({ ...editingAcc, branchName: e.target.value })}
                    />
                  </div>
                </>
              ) : (
                <div className="sap-form-group">
                  <label className="sap-form-label">Mobile Number</label>
                  <input
                    type="text" className="sap-form-input"
                    value={editingAcc.mobileNumber || ''}
                    onChange={e => setEditingAcc({ ...editingAcc, mobileNumber: e.target.value })}
                  />
                </div>
              )}

              <div className="sap-form-group">
                <label className="sap-form-label">Payment Instructions (Optional)</label>
                <textarea
                  className="sap-form-input"
                  rows={2}
                  value={editingAcc.instructions || ''}
                  onChange={e => setEditingAcc({ ...editingAcc, instructions: e.target.value })}
                />
              </div>

              <div className="sap-form-group">
                <label className="sap-form-label">Status</label>
                <select className="sap-select" value={editingAcc.status} onChange={e => setEditingAcc({ ...editingAcc, status: e.target.value })} style={{ width: '100%', height: 42 }}>
                  <option value="active">Active (Visible to Clients)</option>
                  <option value="inactive">Inactive (Hidden)</option>
                </select>
              </div>
            </div>
            <div className="sap-modal-footer">
              <button className="sap-btn-ghost" onClick={() => setEditingAcc(null)}>Cancel</button>
              <button className="sap-btn-primary" onClick={handleEditAccountSubmit} disabled={!editingAcc.accountName || (!editingAcc.accountNumber && !editingAcc.mobileNumber)}>
                <Check size={16} /> Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
const BroadcastPanel = ({ garages }) => {
  const { t } = useAppContext();
  const [form, setForm] = useState({ subject: '', body: '', severity: 'info', target: 'ALL' });
  const [sent, setSent] = useState(false);
  const { addNotification, showToast } = useAppContext();
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!form.body.trim() || sending) return;
    setSending(true);
    try {
      const targetIds = form.target === 'ALL' ? [] : [form.target];
      const res = await api.sendPlatformBroadcast({
        title: form.subject?.trim() || 'MechPro Platform Announcement',
        message: form.body.trim(),
        garageIds: targetIds,
      });
      const msg = form.subject ? `${form.subject}: ${form.body}` : form.body;
      addNotification(msg, form.severity, form.target === 'ALL' ? 'ALL' : form.target);
      showToast(`Announcement sent to ${res?.garagesCount || 0} garage(s).`, 'success');
      setSent(true);
      setTimeout(() => setSent(false), 3000);
      setForm({ subject: '', body: '', severity: 'info', target: 'ALL' });
    } catch (err) {
      showToast(err.message || 'Failed to send broadcast.', 'danger');
    } finally {
      setSending(false);
    }
  };

  const severityOpts = [
    { value: 'info', label: 'ℹ Info', color: '#6366f1' },
    { value: 'warning', label: '⚠ Warning', color: '#f59e0b' },
    { value: 'danger', label: '🚨 Critical', color: '#f43f5e' },
    { value: 'success', label: '✅ Success', color: '#10b981' },
  ];

  const previewColor = severityOpts.find(s => s.value === form.severity)?.color || '#6366f1';

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">Broadcast</h2>
          <p className="sap-panel-sub">Send announcements to clients and platform users</p>
        </div>
      </div>

      <div className="sap-broadcast-grid">
        <div className="sap-chart-card sap-broadcast-form">
          <div className="sap-chart-title"><Send size={16} /> Compose Message</div>
          <div className="sap-form-group">
            <label className="sap-form-label">Subject <span style={{ opacity: 0.5 }}>(optional)</span></label>
            <input className="sap-form-input" placeholder="E.g. Scheduled maintenance tonight"
              value={form.subject} onChange={e => setForm(p => ({ ...p, subject: e.target.value }))} />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Message *</label>
            <textarea className="sap-form-input sap-textarea" rows={4} placeholder="Type your platform announcement…"
              value={form.body} onChange={e => setForm(p => ({ ...p, body: e.target.value }))} />
          </div>
          <div className="sap-form-row">
            <div className="sap-form-group" style={{ flex: 1 }}>
              <label className="sap-form-label">Severity</label>
              <select className="sap-form-input" value={form.severity} onChange={e => setForm(p => ({ ...p, severity: e.target.value }))}>
                {severityOpts.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div className="sap-form-group" style={{ flex: 1 }}>
              <label className="sap-form-label">Audience</label>
              <select className="sap-form-input" value={form.target} onChange={e => setForm(p => ({ ...p, target: e.target.value }))}>
                <option value="ALL">All Clients</option>
                {garages.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
          </div>
          {sent
            ? <div className="sap-sent-success"><CheckCircle2 size={18} /> Broadcast sent successfully!</div>
            : <button className="sap-btn-primary sap-btn-full" onClick={handleSend} disabled={!form.body.trim()}><Send size={16} /> Send Broadcast</button>
          }
        </div>

        <div className="sap-chart-card">
          <div className="sap-chart-title"><Bell size={16} /> Preview</div>
          {form.body ? (
            <div className="sap-broadcast-preview" style={{ borderColor: previewColor + '44', background: previewColor + '11' }}>
              <div className="sap-preview-badge" style={{ background: previewColor }}>{form.severity.toUpperCase()}</div>
              {form.subject && <div className="sap-preview-subject">{form.subject}</div>}
              <div className="sap-preview-body">{form.body}</div>
              <div className="sap-preview-meta">
                To: {form.target === 'ALL' ? 'All Clients' : garages.find(g => g.id === form.target)?.name || form.target}
              </div>
            </div>
          ) : (
            <div className="sap-empty">Your preview will appear here</div>
          )}
        </div>
      </div>
    </div>
  );
};

const MessagesPanel = ({ garages, requests, onApprove, onReject }) => {
  const { internalMessages, sendInternalMessage, t, language, formatDate, formatTime, markInternalMessagesRead } = useAppContext();
  const { currentUser } = useAuth();

  const [activeGarageId, setActiveGarageId] = useState(null);
  const [messageInput, setMessageInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [fullscreenImage, setFullscreenImage] = useState(null);
  const [approvingId, setApprovingId] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);

  // Group messages by garageId
  const conversationStats = useMemo(() => {
    const stats = {};

    // Initialize with all garages
    garages.forEach(g => {
      stats[g.id] = {
        garageId: g.id,
        garageName: g.name,
        adminName: g.admin,
        lastMessage: null,
        unreadCount: 0
      };
    });

    // Populate with messages
    internalMessages.forEach(m => {
      const gId = m.garageId;
      if (stats[gId]) {
        if (!stats[gId].lastMessage || new Date(m.time) > new Date(stats[gId].lastMessage.time)) {
          stats[gId].lastMessage = m;
        }
        if (m.recipientId === currentUser.id && !m.read) {
          stats[gId].unreadCount++;
        }
      }
    });

    return Object.values(stats).sort((a, b) => {
      if (!a.lastMessage && !b.lastMessage) return a.garageName.localeCompare(b.garageName);
      if (!a.lastMessage) return 1;
      if (!b.lastMessage) return -1;
      return new Date(b.lastMessage.time) - new Date(a.lastMessage.time);
    });
  }, [internalMessages, garages, currentUser.id]);

  const handleApproveWithIndicator = (r) => {
    setApprovingId(r.id);
    setTimeout(() => {
      onApprove(r);
      setApprovingId(null);
    }, 800);
  };

  const activeRequest = useMemo(() => {
    if (!activeGarageId || !requests) return null;
    return requests.find(r => (r.id === activeGarageId || r.garageId === activeGarageId));
  }, [activeGarageId, requests]);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64Audio = reader.result;
          await sendInternalMessage(activeGarageId, base64Audio, 'audio', 'voice_note.webm');
        };
        reader.readAsDataURL(audioBlob);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start(1000);
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (err) {
      console.error("Error accessing microphone:", err);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(timerRef.current);
      if (mediaRecorderRef.current.stream) {
        mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      }
    }
  };

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const activeGarage = garages.find(g => g.id === activeGarageId);
  const activeMessages = internalMessages.filter(m => m.garageId === activeGarageId);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    // Mark messages from the active garage's admin as read
    if (activeGarageId) {
      // Use the garageId as the senderId since admin messages originate from that ID
      markInternalMessagesRead(activeGarageId);
    }
  }, [activeMessages, activeGarageId, markInternalMessagesRead]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!messageInput.trim() || !activeGarageId) return;

    // Recipient is the Admin of the active garage
    // We need to find the admin user ID for this garage. 
    // In our system, the Admin ID is often the same as the garageId or we can look it up.
    // For this simulation, we'll assume the Admin ID is the garageId.
    const success = await sendInternalMessage(activeGarageId, messageInput, 'text', null, activeGarageId);
    if (success) setMessageInput('');
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file || !activeGarageId) return;
    setIsUploading(true);
    try {
      let fileData;
      let type = file.type.startsWith('image/') ? 'image' : 'file';
      try {
        const { uploadAttachment } = await import('../services/supabase');
        fileData = await uploadAttachment(file, 'chat');
      } catch {
        fileData = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve(ev.target.result);
          reader.readAsDataURL(file);
        });
      }
      await sendInternalMessage(activeGarageId, fileData, type, file.name, activeGarageId);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredConversations = conversationStats.filter(c =>
    c.garageName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    c.adminName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="sap-panel sap-messages-panel">
      <div className="sap-messages-layout">

        {/* Left: Conversation List */}
        <div className="sap-messages-sidebar">
          <div className="sap-sidebar-header">
            <h3>Conversations</h3>
            <div className="sap-search-compact">
              <Search size={14} />
              <input
                type="text"
                placeholder="Search clients..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="sap-conversation-list">
            {filteredConversations.length === 0 ? (
              <div className="sap-empty-state">No conversations found</div>
            ) : (
              filteredConversations.map(conv => (
                <div
                  key={conv.garageId}
                  className={`sap-conv-item ${activeGarageId === conv.garageId ? 'active' : ''}`}
                  onClick={() => setActiveGarageId(conv.garageId)}
                >
                  <div className="sap-conv-avatar">
                    {conv.garageName.charAt(0)}
                    {conv.unreadCount > 0 && <div className="sap-unread-dot"></div>}
                  </div>
                  <div className="sap-conv-info">
                    <div className="sap-conv-name-row">
                      <span className="sap-conv-name">{conv.garageName}</span>
                      {conv.lastMessage && <span className="sap-conv-time">{formatTime(conv.lastMessage.time)}</span>}
                    </div>
                    <div className="sap-conv-last-msg">
                      {!conv.lastMessage ? 'No messages yet' : (
                        <>
                          {conv.lastMessage.senderId === currentUser.id ? 'You: ' : ''}
                          {conv.lastMessage.type === 'text' ? conv.lastMessage.text : `[${conv.lastMessage.type}]`}
                        </>
                      )}
                    </div>
                  </div>
                  {conv.unreadCount > 0 && (
                    <div className="sap-unread-badge">{conv.unreadCount}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Message Area */}
        <div className="sap-messages-main">
          {activeGarageId ? (
            <>
              <div className="sap-chat-header">
                <div className="sap-chat-title-info">
                  <h4>{activeGarage?.name}</h4>
                  <span>Admin: {activeGarage?.admin}</span>
                </div>
                <div className="sap-chat-actions">
                  <button className="sap-icon-btn"><Clock size={18} /></button>
                </div>
              </div>

              <div className="sap-chat-body" ref={scrollRef}>
                {activeMessages.map((msg, idx) => {
                  const isMe = msg.senderId === currentUser.id;
                  const prevMsg = activeMessages[idx - 1];
                  const showDate = !prevMsg || msg.time.split('T')[0] !== prevMsg.time.split('T')[0];

                  return (
                    <React.Fragment key={msg.id}>
                      {showDate && (
                        <div className="sap-date-sep">
                          <span>{formatDate(msg.time)}</span>
                        </div>
                      )}
                      <div className={`sap-msg-row ${isMe ? 'msg-me' : 'msg-them'}`}>
                        <div className={`sap-msg-bubble ${msg.type === 'image' ? 'sap-msg-bubble-image' : ''}`}>
                          {msg.type === 'text' && <div className="sap-msg-text">{msg.text}</div>}
                          {msg.type === 'image' && (
                            <div className="sap-msg-image" onClick={() => setFullscreenImage(msg)}>
                              <img src={msg.fileData} alt="Platform Media" />
                            </div>
                          )}
                          {msg.type === 'file' && (
                            <div className="sap-msg-file">
                              <FileText size={20} />
                              <div className="sap-file-details">
                                <span>{msg.fileName}</span>
                                <a href={msg.fileData} download={msg.fileName}><Download size={16} /></a>
                              </div>
                            </div>
                          )}
                          {msg.type === 'audio' && (
                            <div className="sap-msg-audio">
                              <audio src={msg.fileData} controls style={{ width: '100%', height: 32 }} />
                            </div>
                          )}
                          <div className="sap-msg-meta">
                            <span>{formatTime(msg.time)}</span>
                            {isMe && (
                              <span className="sap-msg-status">
                                {msg.read ? '✓✓' : '✓'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              <div className="sap-chat-footer">
                <form onSubmit={handleSend} className="sap-input-row">
                  <button type="button" className="sap-action-btn" onClick={() => fileInputRef.current?.click()}>
                    <Paperclip size={20} />
                  </button>
                  <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    onChange={handleFileUpload}
                  />
                  <input
                    type="text"
                    className="sap-msg-input"
                    placeholder="Reply to admin..."
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="sap-send-btn"
                    disabled={(!messageInput.trim() && !isRecording) || isUploading}
                  >
                    {messageInput.trim() ? <Send size={20} /> : (
                      isRecording ? (
                        <div className="stop-btn" onClick={stopRecording}>
                          <div className="stop-icon"></div>
                        </div>
                      ) : (
                        <div className="mic-btn" onClick={startRecording}>
                          <Mic size={20} />
                        </div>
                      )
                    )}
                  </button>
                </form>
                {isRecording && (
                  <div className="sap-recording-status">
                    <div className="recording-dot"></div>
                    <span>Recording... {formatDuration(recordingTime)}</span>
                    <button className="sap-btn-xs sap-btn-danger" onClick={() => {
                      if (mediaRecorderRef.current) mediaRecorderRef.current.stop();
                      setIsRecording(false);
                      clearInterval(timerRef.current);
                      audioChunksRef.current = [];
                    }}>Cancel</button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="sap-chat-placeholder">
              <MessageSquare size={64} />
              <h3>Select a conversation</h3>
              <p>Choose an admin from the left to start chatting</p>
            </div>
          )}
        </div>
      </div>

      {fullscreenImage && (
        <div className="sap-lightbox" onClick={() => setFullscreenImage(null)}>
          <button className="sap-lightbox-close" onClick={() => setFullscreenImage(null)}>
            <X size={28} />
          </button>
          <div className="sap-lightbox-content" onClick={e => e.stopPropagation()}>
            <img src={fullscreenImage.fileData} alt="Fullscreen View" />
            <div className="sap-lightbox-footer">
              <div className="sap-lightbox-actions">
                {activeRequest && (
                  approvingId === activeRequest.id ? (
                    <div className="sap-success-indicator">
                      <CheckCircle2 size={24} color="#10b981" />
                      <span style={{ color: '#10b981', fontSize: '14px', fontWeight: 600 }}>Action Completed</span>
                    </div>
                  ) : (
                    <>
                      {(activeRequest.status === 'pending' || activeRequest.status === 'approved') && (
                        <button className="sap-btn-danger" onClick={() => { onReject(activeRequest); setFullscreenImage(null); }}>
                          {activeRequest.status === 'approved' ? 'Reject & Suspend' : 'Reject'}
                        </button>
                      )}
                      {(activeRequest.status === 'pending' || activeRequest.status === 'rejected') && (
                        <button className="sap-btn-primary" onClick={() => { handleApproveWithIndicator(activeRequest); setFullscreenImage(null); }}>
                          {activeRequest.status === 'rejected' ? 'Approve Again' : 'Approve & Activate'}
                        </button>
                      )}
                    </>
                  )
                )}
              </div>
              <a href={fullscreenImage.fileData} download={fullscreenImage.fileName} className="sap-lightbox-download">
                <Download size={20} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ════════════════════════════════════════════════════
   9.  REVENUE HISTORY & ANALYTICS PANEL
════════════════════════════════════════════════════ */
const RevenuePanel = ({ requests, garages, accounts, settings, initialStatus = 'all', initialTime = 'all' }) => {
  const [statusFilter, setStatusFilter] = useState(initialStatus || 'all');
  const [timeFilter, setTimeFilter] = useState(initialTime || 'all');
  const [bankFilter, setBankFilter] = useState('all');
  const [chartPeriod, setChartPeriod] = useState('month'); // day, month, year
  const [customRange, setCustomRange] = useState({ start: '', end: '' });

  const { t } = useAppContext();

  useEffect(() => {
    if (initialStatus) setStatusFilter(initialStatus);
    if (initialTime) setTimeFilter(initialTime);
  }, [initialStatus, initialTime]);

  const filtered = useMemo(() => {
    return requests.filter(r => {
      // History view shows only concluded records (Approved, Rejected)
      if (r.status === 'pending') return false;

      if (statusFilter !== 'all') {
        if (statusFilter === 'expired') {
          if (r.status !== 'approved') return false;
          const admin = accounts.find(a => a.id === r.adminId);
          const isExpired = admin?.subscription?.expiryDate && new Date(admin.subscription.expiryDate) < new Date();
          if (!isExpired) return false;
        } else if (r.status !== statusFilter) {
          return false;
        }
      }

      if (bankFilter !== 'all' && (r.bankId || 'unknown') !== bankFilter) return false;

      const date = new Date(r.approvedAt || r.rejectedAt || r.createdAt);
      const now = new Date();
      if (timeFilter === 'today') return date.toDateString() === now.toDateString();
      if (timeFilter === 'week') {
        const d = new Date(); d.setDate(d.getDate() - 7);
        return date >= d;
      }
      if (timeFilter === 'month') return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
      if (timeFilter === '3months') {
        const d = new Date(); d.setMonth(d.getMonth() - 3);
        return date >= d;
      }
      if (timeFilter === '6months') {
        const d = new Date(); d.setMonth(d.getMonth() - 6);
        return date >= d;
      }
      if (timeFilter === 'year') return date.getFullYear() === now.getFullYear();
      if (timeFilter === 'custom' && customRange.start && customRange.end) {
        return date >= new Date(customRange.start) && date <= new Date(customRange.end);
      }
      return true;
    });
  }, [requests, statusFilter, timeFilter, customRange, bankFilter, accounts]);

  const approvedOnly = useMemo(() => filtered.filter(r => r.status === 'approved'), [filtered]);

  const stats = useMemo(() => {
    const totalRev = approvedOnly.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const planCounts = {};
    approvedOnly.forEach(r => {
      const p = r.planName || r.planId || 'Standard';
      planCounts[p] = (planCounts[p] || 0) + 1;
    });
    const popular = Object.entries(planCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'N/A';

    let active = 0, expired = 0;
    accounts.forEach(a => {
      if (a.role === 'admin' && a.subscription) {
        if (a.subscription.status === 'active' || a.subscription.type === 'unlimited') active++;
        else if (a.subscription.status === 'suspended') expired++;
      }
    });

    const uniqueClients = new Set(approvedOnly.map(r => r.garageId)).size || 1;

    return {
      totalTransactions: approvedOnly.length,
      totalRevenue: totalRev,
      avgRevenue: totalRev / uniqueClients,
      popularPlan: popular,
      activeSubscribers: active,
      expiredSubscribers: expired
    };
  }, [approvedOnly, accounts]);

  const bankStats = useMemo(() => {
    const statsMap = {};

    // Get all unique banks from settings or requests
    const bankMethods = settings?.paymentMethods?.filter(m => m.status === 'active') || [];
    bankMethods.forEach(b => {
      statsMap[b.id] = {
        id: b.id,
        name: b.provider,
        account: b.accountNumber || b.mobileNumber,
        total: 0, pending: 0, approved: 0, rejected: 0, count: 0
      };
    });

    // Aggregate from filtered requests
    filtered.forEach(r => {
      const bid = r.bankId || 'unknown';
      if (!statsMap[bid]) {
        statsMap[bid] = {
          id: bid,
          name: r.bankName || 'Unknown Bank',
          account: r.bankAccount || 'N/A',
          total: 0, pending: 0, approved: 0, rejected: 0, count: 0
        };
      }
      statsMap[bid].count++;
      const amt = Number(r.amount) || 0;
      if (r.status === 'approved') {
        statsMap[bid].approved += amt;
        statsMap[bid].total += amt;
      } else if (r.status === 'pending') {
        statsMap[bid].pending += amt;
      } else if (r.status === 'rejected') {
        statsMap[bid].rejected += amt;
      }
    });

    return Object.values(statsMap);
  }, [filtered, settings]);

  const chartData = useMemo(() => {
    const map = {};
    filtered.slice(-30).forEach(r => {
      const date = new Date(r.approvedAt || r.createdAt);
      let key = '';
      if (chartPeriod === 'day') key = date.toLocaleDateString(undefined, { weekday: 'short' });
      else if (chartPeriod === 'month') key = date.toLocaleString('default', { month: 'short' });
      else if (chartPeriod === 'year') key = date.getFullYear().toString();
      map[key] = (map[key] || 0) + (Number(r.amount) || 0);
    });
    return Object.entries(map).map(([label, value]) => ({ label, value }));
  }, [requests, chartPeriod]);

  const maxVal = Math.max(...chartData.map(d => d.value), 1);

  return (
    <div className="sap-panel">
      <div className="sap-panel-header">
        <div>
          <h2 className="sap-panel-title">Revenue History & Analytics</h2>
          <p className="sap-panel-sub">Financial performance and transaction audit</p>
        </div>
      </div>

      <div className="sap-kpi-grid">
        <div className="sap-kpi-card" style={{ '--accent': '#6366f1' }}>
          <div className="sap-kpi-icon" style={{ background: '#6366f122', color: '#6366f1' }}><DollarSign size={20} /></div>
          <div className="sap-kpi-body">
            <div className="sap-kpi-value">{fmt(Math.round(stats.totalRevenue))} ETB</div>
            <div className="sap-kpi-label">Total Revenue</div>
          </div>
        </div>
        <div className="sap-kpi-card" style={{ '--accent': '#10b981' }}>
          <div className="sap-kpi-icon" style={{ background: '#10b98122', color: '#10b981' }}><TrendingUp size={20} /></div>
          <div className="sap-kpi-body">
            <div className="sap-kpi-value">{fmt(Math.round(stats.avgRevenue))} ETB</div>
            <div className="sap-kpi-label">Avg. Revenue / Client</div>
          </div>
        </div>
        <div className="sap-kpi-card" style={{ '--accent': '#f59e0b' }}>
          <div className="sap-kpi-icon" style={{ background: '#f59e0b22', color: '#f59e0b' }}><Zap size={20} /></div>
          <div className="sap-kpi-body">
            <div className="sap-kpi-value">{stats.popularPlan}</div>
            <div className="sap-kpi-label">Most Popular Plan</div>
          </div>
        </div>
        <div className="sap-kpi-card" style={{ '--accent': '#3b82f6' }}>
          <div className="sap-kpi-icon" style={{ background: '#3b82f622', color: '#3b82f6' }}><Users size={20} /></div>
          <div className="sap-kpi-body">
            <div className="sap-kpi-value">{stats.activeSubscribers}</div>
            <div className="sap-kpi-label">Active Subscribers</div>
          </div>
        </div>
      </div>

      <div className="sap-section-label" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Landmark size={14} /> Revenue by Bank</div>
        {bankFilter !== 'all' && (
          <button className="sap-btn-xs sap-btn-ghost" onClick={() => setBankFilter('all')} style={{ color: '#f43f5e' }}>
            Clear Bank Filter
          </button>
        )}
      </div>
      <div className="sap-bank-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16, marginBottom: 28 }}>
        {bankStats.map(b => (
          <div
            key={b.id}
            className={`sap-bank-card ${bankFilter === b.id ? 'active' : ''}`}
            onClick={() => setBankFilter(b.id === bankFilter ? 'all' : b.id)}
            style={{ cursor: 'pointer' }}
          >
            <div className="sap-bank-header">
              <div className="sap-bank-info">
                <div className="sap-bank-name">{b.name}</div>
                <div className="sap-bank-acc">{b.account}</div>
              </div>
              <div className="sap-bank-total">{fmt(Math.round(b.approved))} ETB</div>
            </div>
            <div className="sap-bank-metrics">
              <div
                className={`sap-bm-item hover-effect ${bankFilter === b.id && statusFilter === 'all' ? 'active' : ''}`}
                onClick={(e) => { e.stopPropagation(); setBankFilter(b.id); setStatusFilter('all'); }}
                title="View All Transactions"
              >
                <div className="sap-bm-val">{b.count}</div>
                <div className="sap-bm-label">Trx</div>
              </div>
              <div
                className={`sap-bm-item warning hover-effect ${bankFilter === b.id && statusFilter === 'pending' ? 'active' : ''}`}
                onClick={(e) => { e.stopPropagation(); setBankFilter(b.id); setStatusFilter('pending'); }}
                title="View Pending Revenue"
              >
                <div className="sap-bm-val">{fmt(Math.round(b.pending))} ETB</div>
                <div className="sap-bm-label">Pending</div>
              </div>
              <div
                className={`sap-bm-item danger hover-effect ${bankFilter === b.id && statusFilter === 'rejected' ? 'active' : ''}`}
                onClick={(e) => { e.stopPropagation(); setBankFilter(b.id); setStatusFilter('rejected'); }}
                title="View Rejected Revenue"
              >
                <div className="sap-bm-val">{fmt(Math.round(b.rejected))} ETB</div>
                <div className="sap-bm-label">Rejected</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="sap-chart-card" style={{ marginBottom: 24, padding: '24px' }}>
        <div className="sap-chart-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div className="sap-chart-title"><BarChart3 size={16} /> Revenue Trends</div>
          <div className="sap-filter-row" style={{ margin: 0 }}>
            {['day', 'month', 'year'].map(p => (
              <button key={p} className={`sap-btn-xs sap-btn-ghost ${chartPeriod === p ? 'active' : ''}`} onClick={() => setChartPeriod(p)}>
                {p.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="sap-rev-chart">
          {chartData.length === 0 ? (
            <div className="sap-empty">No data for selected period</div>
          ) : chartData.map((d, i) => (
            <div key={i} className="sap-rev-bar-wrap">
              <div className="sap-rev-bar" style={{ height: `${(d.value / maxVal) * 100}%` }}>
                <div className="sap-rev-tooltip">{fmt(d.value)} ETB</div>
              </div>
              <span className="sap-rev-label">{d.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="sap-panel-header" style={{ marginBottom: 15 }}>
        <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Subscription History</h3>
        <div className="sap-filter-row" style={{ margin: 0 }}>
          <select className="sap-select sap-select-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="all">All History</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
          </select>
          <select className="sap-select sap-select-sm" value={timeFilter} onChange={e => setTimeFilter(e.target.value)}>
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
            <option value="3months">Last Quarter</option>
            <option value="year">This Year</option>
            <option value="custom">Custom</option>
          </select>
          {timeFilter === 'custom' && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="date"
                className="sap-select sap-select-sm"
                style={{ width: 'auto' }}
                value={customRange.start}
                onChange={e => setCustomRange({ ...customRange, start: e.target.value })}
              />
              <span className="sap-text-xs sap-opacity-60">to</span>
              <input
                type="date"
                className="sap-select sap-select-sm"
                style={{ width: 'auto' }}
                value={customRange.end}
                onChange={e => setCustomRange({ ...customRange, end: e.target.value })}
              />
            </div>
          )}
        </div>
      </div>

      <div className="sap-table-wrap">
        <table className="sap-table">
          <thead>
            <tr>
              <th>Client / Business</th>
              <th>Plan Type</th>
              <th>Amount</th>
              <th>Bank Used</th>
              <th>Submitted</th>
              <th>Action Date</th>
              <th>Status</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(r => {
              const garage = garages.find(g => g.id === r.garageId);
              const admin = accounts.find(a => a.id === r.adminId);
              return (
                <tr key={r.id}>
                  <td>
                    <div className="sap-user-cell">
                      <div>
                        <div className="sap-fw600">{garage?.name || r.garageId}</div>
                        <div className="sap-text-xs sap-opacity-60">{admin?.name || 'Admin'}</div>
                      </div>
                    </div>
                  </td>
                  <td><RoleChip role={r.planId} /></td>
                  <td className="sap-fw600">{fmt(r.amount)} ETB</td>
                  <td>
                    <div className="sap-fw600" style={{ fontSize: '0.8rem' }}>{r.bankName || 'N/A'}</div>
                    <div className="sap-text-xs sap-opacity-60">{r.bankAccount || '—'}</div>
                  </td>
                  <td className="sap-text-sm">{new Date(r.createdAt).toLocaleDateString()}</td>
                  <td className="sap-text-sm">{r.approvedAt || r.rejectedAt ? new Date(r.approvedAt || r.rejectedAt).toLocaleDateString() : '—'}</td>
                  <td>
                    {r.status === 'approved' ? (
                       admin?.subscription?.expiryDate && new Date(admin.subscription.expiryDate) < new Date() ? (
                         <span className="sap-badge badge-expired">expired</span>
                       ) : (
                         <span className="sap-badge badge-active">approved</span>
                       )
                    ) : (
                       <span className="sap-badge badge-suspended">rejected</span>
                    )}
                  </td>
                  <td>
                    {r.status === 'rejected' && r.rejectionReason ? (
                      <div className="sap-text-xs" style={{ color: '#f43f5e', maxWidth: '120px', fontStyle: 'italic' }}>
                        {r.rejectionReason}
                      </div>
                    ) : (
                      <span className="sap-opacity-40">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ════════════════════════════════════════════════════
   ROOT — PLATFORM OWNER PORTAL
════════════════════════════════════════════════════ */
const NAV = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={18} /> },
  { id: 'clients', label: 'Clients', icon: <Building2 size={18} /> },
  { id: 'users', label: 'Users', icon: <Users size={18} /> },
  { id: 'subscriptions', label: 'Subscriptions', icon: <CreditCard size={18} /> },
  { id: 'revenue', label: 'Revenue History', icon: <Landmark size={18} /> },
  { id: 'finance', label: 'Finance', icon: <DollarSign size={18} /> },
  { id: 'analytics', label: 'Analytics', icon: <BarChart3 size={18} /> },
  { id: 'system', label: 'System', icon: <Settings2 size={18} /> },
  { id: 'security', label: 'Security & Settings', icon: <Shield size={18} /> },
  { id: 'broadcast', label: 'Broadcast', icon: <Radio size={18} /> },
  { id: 'messages', label: 'Support Inbox', icon: <MessageSquare size={18} /> },
];

const SuperAdminPortal = () => {
  const { 
    currentUser, logout, getPlatformSettings,
    approvePaymentRequestAsync, rejectPaymentRequestAsync,
    getAllUsersAsync, suspendUserAsync, reinstateUserAsync, registerAsync,
    getClientsAsync, getPlatformStatsAsync, deleteClientAsync, platformPurgeAsync,
    getAllPaymentRequestsAsync
  } = useAuth();
  const { internalMessages, supportUnreadCount, showToast, sendInternalMessage, t } = useAppContext();
  const [activeTab, setActiveTab] = useState('overview');
  const [clientFilter, setClientFilter] = useState('all');
  const [revenueFilter, setRevenueFilter] = useState('all');
  const [revenueTime, setRevenueTime] = useState('all');

  const handleNavigate = (tab, filter = null, time = 'all') => {
    setActiveTab(tab);
    if (tab === 'clients' && filter) setClientFilter(filter);
    if (tab === 'subscriptions' && filter) setRevenueFilter(filter);
    if (tab === 'revenue') {
      setRevenueFilter(filter || 'all');
      setRevenueTime(time);
    }
  };

  const [accounts, setAccounts] = useState([]);
  const [garages, setGarages] = useState([]);
  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [rejectionForm, setRejectionForm] = useState({ show: false, req: null, reason: '', type: 'reject' });
  const menuRef = useRef(null);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const token = localStorage.getItem('garage_token');
      if (!token) {
        setLoadError('Your Platform Owner session does not have an active backend token (offline fallback login). Please sign out and sign in again to load live database records.');
        setLoading(false);
        return;
      }

      const [usersRes, reqsRes, clientsRes, statsRes] = await Promise.allSettled([
        api.getAllUsers(),
        api.getAllPaymentRequests(),
        api.getClients(),
        api.getPlatformStats()
      ]);

      const errors = [usersRes, reqsRes, clientsRes, statsRes]
        .filter(r => r.status === 'rejected')
        .map(r => r.reason?.message || 'Request failed');

      if (usersRes.status === 'fulfilled') setAccounts(Array.isArray(usersRes.value) ? usersRes.value : []);
      if (reqsRes.status === 'fulfilled') setRequests(Array.isArray(reqsRes.value) ? reqsRes.value : []);
      if (clientsRes.status === 'fulfilled') setGarages(Array.isArray(clientsRes.value) ? clientsRes.value : []);
      if (statsRes.status === 'fulfilled') setStats(statsRes.value || null);

      if (errors.length > 0) {
        setLoadError(errors[0]);
      }
    } catch (err) {
      console.error("Load failed", err);
      setLoadError(err.message || 'Failed to load platform data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const handleApprove = async (req) => {
    const res = await approvePaymentRequestAsync(req.id);
    if (res.success) {
      showToast(`Subscription for client ${req.admin?.garageName || req.garageId} activated successfully.`, 'success');
      loadInitialData();
    } else {
      showToast(res.message || "Failed to approve payment.", "danger");
    }
  };

  const handleReject = (req) => {
    const isApproved = req.status === 'approved';
    setRejectionForm({ show: true, req, reason: '', type: isApproved ? 'suspend' : 'reject' });
  };

  const confirmReject = async () => {
    const { req, reason } = rejectionForm;
    if (!reason.trim()) return showToast("Please provide a rejection reason.", "info");
    if (!req) return showToast("No request selected.", "danger");

    const res = await rejectPaymentRequestAsync(req.id, reason);
    if (res.success) {
      if (rejectionForm.type === 'suspend') {
        await suspendUserAsync(req.adminId);
      }

      setRejectionForm({ show: false, req: null, reason: '' });
      loadInitialData();
      showToast(`Payment request rejected for ${req.admin?.garageName || req.garageId}.`, 'info');
    } else {
      showToast(res.message || "Failed to reject payment.", "danger");
    }
  };

  // Close menu on click outside
  useEffect(() => {
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setShowUserMenu(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const refresh = loadInitialData;

  useEffect(() => { refresh(); }, [refresh]);

  if (currentUser?.role !== 'coder') {
    return (
      <div className="sap-access-denied">
        <Shield size={64} />
        <h2>Access Denied</h2>
        <p>This area is restricted to the MechPro platform owner only.</p>
      </div>
    );
  }

  const panels = {
    overview: <OverviewPanel accounts={accounts} garages={garages} requests={requests} onNavigate={handleNavigate} stats={stats} />,
    clients: <ClientsPanel accounts={accounts} garages={garages} onRefresh={refresh} filterStatus={clientFilter} setFilterStatus={setClientFilter} requests={requests} deleteClientAsync={deleteClientAsync} />,
    users: <UsersPanel accounts={accounts} garages={garages} onRefresh={refresh} />,
    analytics: <AnalyticsPanel accounts={accounts} garages={garages} requests={requests} stats={stats} />,
    system: <SystemPanel onRefresh={refresh} platformPurgeAsync={platformPurgeAsync} />,
    security: <PlatformOwnerSecurityPanel />,
    broadcast: <BroadcastPanel garages={garages} />,
    subscriptions: <SubscriptionsPanel
      accounts={accounts}
      garages={garages}
      requests={requests}
      onApprove={handleApprove}
      onReject={handleReject}
      revenueFilter={revenueFilter}
      setRevenueFilter={setRevenueFilter}
    />,
    finance: <FinancePanel />,
    revenue: <RevenuePanel
      requests={requests}
      garages={garages}
      accounts={accounts}
      settings={getPlatformSettings()}
      initialStatus={revenueFilter}
      initialTime={revenueTime}
    />,
    messages: <SupportInboxPanel />
  };

  return (
    <div className="sap-root">
      {/* Top Header */}
      <header className="sap-header">
        <div className="sap-header-left">
          <div className="sap-header-logo"><LayoutGrid size={24} /></div>
          <div>
            <div className="sap-header-title">MECHPRO PLATFORM</div>
            <div className="sap-header-sub">Super-Admin Operations Center</div>
          </div>
          <div style={{ marginLeft: 20 }}>
            <InstallPWA />
          </div>
        </div>
        <div className="sap-header-right" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            className="sap-btn-ghost"
            onClick={refresh}
            disabled={loading}
            title="Refresh platform data"
          >
            <RefreshCw size={15} className={loading ? 'att-spin' : ''} />
            <span>{loading ? 'Loading...' : 'Refresh'}</span>
          </button>
          <div className="sap-user-container" ref={menuRef}>
            <div className={`sap-header-user ${showUserMenu ? 'active' : ''}`} onClick={() => setShowUserMenu(!showUserMenu)}>
              <div className="sap-header-avatar">{(currentUser?.name || 'S').charAt(0)}</div>
              <div className="sap-header-user-text">
                <div className="sap-header-uname">{currentUser?.name || 'System Developer'}</div>
                <div className="sap-header-urole">Platform Owner</div>
              </div>
              <ChevronDown size={14} className={`sap-menu-arrow ${showUserMenu ? 'open' : ''}`} />
            </div>

            {showUserMenu && (
              <div className="sap-user-dropdown">
                <div className="sap-dropdown-header">
                  <div className="sap-dropdown-avatar">{(currentUser?.name || 'S').charAt(0)}</div>
                  <div>
                    <div className="sap-dropdown-name">{currentUser?.name || 'System Developer'}</div>
                    <div className="sap-dropdown-email">{currentUser?.email || 'coder@mechpro.com'}</div>
                  </div>
                </div>
                <div className="sap-dropdown-divider" />
                <button
                  className="sap-dropdown-item"
                  onClick={() => { setActiveTab('security'); setShowUserMenu(false); }}
                >
                  <Shield size={16} />
                  <span>Security &amp; Settings</span>
                </button>
                <button className="sap-dropdown-item sap-logout-btn" onClick={handleLogout}>
                  <LogOut size={16} />
                  <span>Log Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="sap-body">
        {/* Left Sidebar Nav */}
        <nav className="sap-nav">
          <div className="sap-nav-section-label">NAVIGATION</div>
          {NAV.map(n => {
            let badge = null;
            if (n.id === 'messages') {
              const count = supportUnreadCount || 0;
              if (count > 0) badge = count;
            }

            return (
              <button key={n.id} className={`sap-nav-item ${activeTab === n.id ? 'active' : ''}`} onClick={() => setActiveTab(n.id)}>
                {n.icon}
                <span>{n.label}</span>
                {badge !== null && <div className="sap-nav-badge">{badge}</div>}
              </button>
            );
          })}
          <div className="sap-nav-stats">
            <div className="sap-nav-stat"><Building2 size={13} />{garages.length} Clients</div>
            <div className="sap-nav-stat"><Users size={13} />{accounts.filter(a => a.role !== 'coder').length} Users</div>
          </div>
        </nav>

        {/* Main Content */}
        <main className="sap-main">
          {loadError && (
            <div style={{
              marginBottom: 16,
              padding: '12px 16px',
              borderRadius: 12,
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: '#fca5a5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertTriangle size={18} color="#f87171" />
                <span>{loadError}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="sap-btn-ghost" onClick={refresh}>Retry</button>
                <button type="button" className="sap-btn-danger" onClick={handleLogout}>Sign Out &amp; Re-login</button>
              </div>
            </div>
          )}
          {panels[activeTab]}
        </main>

        {/* REJECTION / SUSPENSION MODAL */}
        {rejectionForm.show && (
          <div className="sap-modal-overlay">
            <div className="sap-modal" style={{ maxWidth: '450px' }}>
              <div className="sap-modal-header">
                <h3 className="sap-modal-title">
                  {rejectionForm.type === 'suspend' ? 'Reject & Suspend Account' : 'Reject Payment Request'}
                </h3>
                <button className="sap-modal-close" onClick={() => setRejectionForm(p => ({ ...p, show: false }))}>
                  <X size={20} />
                </button>
              </div>
              <div className="sap-modal-body">
                <p className="sap-modal-sub">
                  {rejectionForm.type === 'suspend'
                    ? 'You are about to reject a previously approved payment and suspend the client\'s access. Please provide a reason.'
                    : 'Please describe why you are rejecting this payment request. The client will see this feedback.'}
                </p>
                <div className="sap-form-group" style={{ marginTop: '16px' }}>
                  <label className="sap-form-label">Rejection / Suspension Reason</label>
                  <textarea
                    className="sap-form-input sap-textarea"
                    placeholder={rejectionForm.type === 'suspend' ? "e.g., Chargeback detected, policy violation..." : "e.g., Transfer ID mismatch, blurred receipt image..."}
                    value={rejectionForm.reason}
                    onChange={e => setRejectionForm(p => ({ ...p, reason: e.target.value }))}
                    autoFocus
                  />
                </div>
              </div>
              <div className="sap-modal-footer">
                <button className="sap-btn-ghost" onClick={() => setRejectionForm(p => ({ ...p, show: false }))}>Cancel</button>
                <button
                  className="sap-btn-danger"
                  onClick={confirmReject}
                >
                  {rejectionForm.type === 'suspend' ? 'Confirm Suspension' : 'Confirm Rejection'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SuperAdminPortal;
