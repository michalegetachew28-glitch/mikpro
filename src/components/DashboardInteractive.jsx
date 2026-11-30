import React, { useState, useMemo } from 'react';
import {
  Search, X, Wrench, Car, Users, Clock, CheckCircle2,
  Package, Receipt, CalendarClock, Navigation, MessageSquare,
  ClipboardList, Sparkles, ArrowUpRight, Filter
} from 'lucide-react';

/**
 * Interactive Quick-Search & Role Quick-Action Dock shown on the Dashboard for all roles.
 */
export const InteractiveCommandDock = ({ role, navigate, context, user }) => {
  const { repairs = [], vehicles = [], customers = [], inventory = [], t } = context;
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);

  const normalizedRole = (role || 'admin').toLowerCase();

  const quickActions = useMemo(() => {
    const map = {
      admin: [
        { label: t('newRepairOrder') || 'New Repair', icon: <Wrench size={16} />, path: '/repairs', color: '#4361ee' },
        { label: t('Add New Customer') || 'Add Customer', icon: <Users size={16} />, path: '/customers', color: '#38bdf8' },
        { label: t('Add Vehicle') || 'Add Vehicle', icon: <Car size={16} />, path: '/vehicles', color: '#4cc9f0' },
        { label: t('Take Attendance') || 'Attendance', icon: <ClipboardList size={16} />, path: '/attendance', color: '#4361ee' },
        { label: t('Live Map') || 'Live Map', icon: <Navigation size={16} />, path: '/tracker', color: '#38bdf8' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#4cc9f0' },
      ],
      manager: [
        { label: t('newRepairOrder') || 'New Repair', icon: <Wrench size={16} />, path: '/repairs', color: '#4361ee' },
        { label: t('appointments') || 'Appointments', icon: <CalendarClock size={16} />, path: '/appointments', color: '#38bdf8' },
        { label: t('Live Map') || 'Live Map', icon: <Navigation size={16} />, path: '/tracker', color: '#4cc9f0' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#4361ee' },
      ],
      mechanic: [
        { label: t('Assigned Jobs') || 'My Jobs', icon: <Wrench size={16} />, path: '/repairs', color: '#4361ee' },
        { label: t('Part Requests') || 'Part Requests', icon: <Package size={16} />, path: '/material-requests', color: '#38bdf8' },
        { label: t('Live Map') || 'Live Map', icon: <Navigation size={16} />, path: '/tracker', color: '#4cc9f0' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#4361ee' },
      ],
      customer: [
        { label: t('Active Repairs') || 'My Repairs', icon: <Wrench size={16} />, path: '/my-repairs', color: '#4361ee' },
        { label: t('My Bills') || 'My Bills', icon: <Receipt size={16} />, path: '/billing', color: '#38bdf8' },
        { label: t('appointments') || 'Appointments', icon: <CalendarClock size={16} />, path: '/appointments', color: '#4cc9f0' },
        { label: t('Live Tracking') || 'Live Map', icon: <Navigation size={16} />, path: '/tracker', color: '#4361ee' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#38bdf8' },
      ],
      receptionist: [
        { label: t('appointments') || 'Appointments', icon: <CalendarClock size={16} />, path: '/appointments', color: '#4361ee' },
        { label: t('Add New Customer') || 'Customers', icon: <Users size={16} />, path: '/customers', color: '#38bdf8' },
        { label: t('Add Vehicle') || 'Vehicles', icon: <Car size={16} />, path: '/vehicles', color: '#4cc9f0' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#4361ee' },
      ],
      cashier: [
        { label: t('Billing') || 'Billing', icon: <Receipt size={16} />, path: '/billing', color: '#4361ee' },
        { label: t('Revenue') || 'Revenue', icon: <Sparkles size={16} />, path: '/revenue', color: '#38bdf8' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#4cc9f0' },
      ],
      storekeeper: [
        { label: t('Inventory') || 'Inventory', icon: <Package size={16} />, path: '/inventory', color: '#4361ee' },
        { label: t('Part Requests') || 'Requests', icon: <ClipboardList size={16} />, path: '/material-requests', color: '#38bdf8' },
        { label: t('Messages') || 'Messages', icon: <MessageSquare size={16} />, path: '/messages', color: '#4cc9f0' },
      ],
    };
    if (normalizedRole === 'inventorymanager') return map.storekeeper;
    if (normalizedRole === 'coder') return map.admin;
    return map[normalizedRole] || map.admin;
  }, [normalizedRole, t]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const results = [];
    const isCustomer = normalizedRole === 'customer';

    // Vehicles
    const visibleVehicles = isCustomer
      ? vehicles.filter(v => String(v.customerId) === String(user?.id))
      : vehicles;
    visibleVehicles.forEach(v => {
      const label = `${v.year || ''} ${v.make || ''} ${v.model || ''}`.trim();
      if (label.toLowerCase().includes(q) || (v.plate || '').toLowerCase().includes(q)) {
        results.push({
          id: `v-${v.id}`,
          type: t('vehicle') || 'Vehicle',
          title: label || 'Vehicle',
          sub: v.plate || '',
          path: isCustomer ? '/my-repairs' : '/vehicles',
          icon: <Car size={15} />,
        });
      }
    });

    // Customers (staff only)
    if (!isCustomer) {
      customers.forEach(c => {
        if ((c.name || '').toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q)) {
          results.push({
            id: `c-${c.id}`,
            type: t('customer') || 'Customer',
            title: c.name,
            sub: c.phone || c.email || '',
            path: '/customers',
            icon: <Users size={15} />,
          });
        }
      });
    }

    // Repairs
    const visibleRepairs = isCustomer
      ? repairs.filter(r => visibleVehicles.some(v => v.id === r.vehicleId))
      : repairs;
    visibleRepairs.forEach(r => {
      const desc = r.description || r.issue || '';
      if (desc.toLowerCase().includes(q) || (r.status || '').toLowerCase().includes(q)) {
        results.push({
          id: `r-${r.id}`,
          type: t('Repairs') || 'Repair',
          title: desc || `Repair #${r.id}`,
          sub: r.status,
          path: isCustomer ? '/my-repairs' : '/repairs',
          icon: <Wrench size={15} />,
        });
      }
    });

    // Inventory (staff only)
    if (!isCustomer) {
      inventory.forEach(item => {
        if ((item.name || '').toLowerCase().includes(q) || (item.sku || '').toLowerCase().includes(q)) {
          results.push({
            id: `i-${item.id}`,
            type: t('Inventory') || 'Part',
            title: item.name,
            sub: `Qty: ${item.quantity}`,
            path: '/inventory',
            icon: <Package size={15} />,
          });
        }
      });
    }

    return results.slice(0, 7);
  }, [query, normalizedRole, vehicles, customers, repairs, inventory, user?.id, t]);

  return (
    <div className="interactive-command-dock">
      <div className="interactive-search-wrap">
        <Search size={17} className="interactive-search-icon" />
        <input
          type="text"
          className="interactive-search-input"
          placeholder={t('Search') ? `${t('Search')}...` : 'Quick search vehicles, repairs, parts...'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 180)}
        />
        {query && (
          <button type="button" className="interactive-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
            <X size={15} />
          </button>
        )}

        {focused && query.trim() && (
          <div className="interactive-search-dropdown">
            {searchResults.length === 0 ? (
              <div className="interactive-search-empty">{t('No results found') || 'No matching items found'}</div>
            ) : (
              searchResults.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="interactive-search-item"
                  onMouseDown={() => navigate(item.path)}
                >
                  <span className="isi-icon">{item.icon}</span>
                  <span className="isi-main">
                    <strong>{item.title}</strong>
                    {item.sub && <small>{item.sub}</small>}
                  </span>
                  <span className="isi-type">{item.type}</span>
                  <ArrowUpRight size={14} className="isi-arrow" />
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="interactive-pills-row">
        {quickActions.map((act, idx) => (
          <button
            key={idx}
            type="button"
            className="interactive-qa-pill"
            onClick={() => navigate(act.path)}
          >
            <span className="iqa-dot" style={{ background: act.color }}>{act.icon}</span>
            <span>{act.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

/**
 * Interactive Repair Status Breakdown & Filterable Live Pipeline Widget.
 */
export const InteractiveRepairPipeline = ({
  repairs = [],
  vehicles = [],
  customers = [],
  navigate,
  context,
  canUpdateStatus = false,
  title,
  emptyLabel,
}) => {
  const { t, formatDate, updateItem } = context;
  const [statusFilter, setStatusFilter] = useState('all');
  const [hoveredSeg, setHoveredSeg] = useState(null);
  const [selectedRepair, setSelectedRepair] = useState(null);

  const counts = useMemo(() => {
    const pending = repairs.filter(r => r.status === 'pending' || r.status === 'assigned').length;
    const inProgress = repairs.filter(r => r.status === 'in-progress').length;
    const completed = repairs.filter(r => r.status === 'completed').length;
    const total = repairs.length || 1;
    return {
      all: repairs.length,
      pending,
      'in-progress': inProgress,
      completed,
      completionPct: Math.round((completed / total) * 100),
    };
  }, [repairs]);

  const filtered = useMemo(() => {
    const ordered = [...repairs].reverse();
    if (statusFilter === 'all') return ordered.slice(0, 6);
    if (statusFilter === 'pending') return ordered.filter(r => r.status === 'pending' || r.status === 'assigned').slice(0, 6);
    return ordered.filter(r => r.status === statusFilter).slice(0, 6);
  }, [repairs, statusFilter]);

  // SVG Donut segments
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const total = counts.all || 1;
  const inProgressCount = counts['in-progress'];
  const segs = [
    { key: 'completed', label: t('completed') || 'Completed', count: counts.completed, color: '#4cc9f0' },
    { key: 'in-progress', label: t('inProgress') || 'In Progress', count: inProgressCount, color: '#38bdf8' },
    { key: 'pending', label: t('pending') || 'Pending', count: counts.pending, color: '#4361ee' },
  ];

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const segmentsWithOffsets = useMemo(() => {
    let acc = 0;
    return segs.map(s => {
      const len = (s.count / total) * circumference;
      const offset = -acc;
      acc += len;
      return { ...s, len, offset };
    });
  }, [counts.completed, inProgressCount, counts.pending, total, circumference]);

  const statusMeta = {
    pending: { icon: <Clock size={14} />, cls: 'status-pending' },
    assigned: { icon: <Clock size={14} />, cls: 'status-pending' },
    'in-progress': { icon: <Wrench size={14} />, cls: 'status-progress' },
    completed: { icon: <CheckCircle2 size={14} />, cls: 'status-completed' },
  };

  return (
    <div className="content-card interactive-pipeline-card">
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Filter size={18} color="#4cc9f0" />
          <h3>{title || t('recentRepairs') || 'Live Repair Pipeline'}</h3>
        </div>
        <button className="btn-text" onClick={() => navigate('/repairs')}>{t('viewAll')}</button>
      </div>

      {/* Interactive Donut + Filter Chips */}
      <div className="pipeline-overview-row">
        <div className="pipeline-donut-wrap">
          <svg width="88" height="88" viewBox="0 0 88 88" className="pipeline-donut-svg">
            <circle cx="44" cy="44" r={radius} fill="none" stroke="var(--border)" strokeWidth="9" opacity="0.4" />
            {counts.all > 0 && segmentsWithOffsets.map(seg => (
              <circle
                key={seg.key}
                cx="44"
                cy="44"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={hoveredSeg === seg.key || statusFilter === seg.key ? 11 : 9}
                strokeDasharray={`${seg.len} ${circumference}`}
                strokeDashoffset={seg.offset}
                transform="rotate(-90 44 44)"
                style={{ cursor: 'pointer', transition: 'all 0.25s ease' }}
                onMouseEnter={() => setHoveredSeg(seg.key)}
                onMouseLeave={() => setHoveredSeg(null)}
                onClick={() => setStatusFilter(prev => prev === seg.key ? 'all' : seg.key)}
              />
            ))}
          </svg>
          <div className="pipeline-donut-center">
            <strong>{counts.completionPct}%</strong>
            <span>{t('Done') || 'Done'}</span>
          </div>
        </div>

        <div className="pipeline-filter-chips">
          {[
            { key: 'all', label: t('All') || 'All', count: counts.all },
            { key: 'pending', label: t('pending') || 'Pending', count: counts.pending },
            { key: 'in-progress', label: t('inProgress') || 'In Progress', count: counts['in-progress'] },
            { key: 'completed', label: t('completed') || 'Completed', count: counts.completed },
          ].map(chip => (
            <button
              key={chip.key}
              type="button"
              className={`pipeline-chip ${statusFilter === chip.key ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(chip.key)}
            >
              <span>{chip.label}</span>
              <span className="pipeline-chip-count">{chip.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Filterable Repairs Table */}
      <div className="table-responsive">
        <table className="modern-table">
          <thead>
            <tr>
              <th>{t('vehicle')}</th>
              <th>{t('customer')}</th>
              <th>{t('dateIn')}</th>
              <th>{t('status')}</th>
              {canUpdateStatus && <th>{t('actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={canUpdateStatus ? 5 : 4} style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-secondary)' }}>
                  {emptyLabel || t('No repairs match this filter') || 'No repairs match this filter.'}
                </td>
              </tr>
            ) : (
              filtered.map(repair => {
                const vehicle = repair.vehicle || vehicles.find(v => v.id === repair.vehicleId);
                const customer = vehicle?.customer || customers.find(c => c.id === vehicle?.customerId);
                const s = statusMeta[repair.status] || statusMeta.pending;
                const isSelected = selectedRepair?.id === repair.id;
                return (
                  <tr
                    key={repair.id}
                    className={`clickable-row ${isSelected ? 'is-selected-row' : ''}`}
                    onClick={() => setSelectedRepair(isSelected ? null : repair)}
                  >
                    <td>
                      <div className="td-content">
                        <Car size={16} className="td-icon" />
                        {vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : t('Unknown')}
                      </div>
                    </td>
                    <td>{customer?.name || t('Unknown')}</td>
                    <td>{formatDate ? formatDate(repair.dateIn) : repair.dateIn}</td>
                    <td>
                      <span className={`status-badge ${s.cls}`}>
                        {s.icon}
                        {t(repair.status === 'in-progress' ? 'inProgress' : repair.status)}
                      </span>
                    </td>
                    {canUpdateStatus && (
                      <td onClick={(e) => e.stopPropagation()}>
                        {(repair.status === 'pending' || repair.status === 'assigned') && (
                          <button
                            type="button"
                            className="btn-outline-small"
                            onClick={() => updateItem('repairs', repair.id, { status: 'in-progress', assignmentStatus: 'accepted' })}
                          >
                            {t('Start') || 'Start'}
                          </button>
                        )}
                        {repair.status === 'in-progress' && (
                          <button
                            type="button"
                            className="btn-outline-small"
                            onClick={() => updateItem('repairs', repair.id, { status: 'completed' })}
                          >
                            {t('Complete') || 'Complete'}
                          </button>
                        )}
                        {repair.status === 'completed' && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>✓</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Inline Interactive Detail Drawer when a row is clicked */}
      {selectedRepair && (
        <div className="repair-inline-drawer">
          <div className="rid-top">
            <strong>{selectedRepair.description || selectedRepair.issue || `Repair #${selectedRepair.id}`}</strong>
            <button type="button" className="btn-text" onClick={() => navigate('/repairs')}>
              {t('Open Details') || 'Open Details'} →
            </button>
          </div>
          <div className="rid-steps">
            {['pending', 'in-progress', 'completed'].map((step, idx) => {
              const stepOrder = { pending: 0, assigned: 0, 'in-progress': 1, completed: 2 };
              const currentIdx = stepOrder[selectedRepair.status] ?? 0;
              const done = idx <= currentIdx;
              return (
                <div key={step} className={`rid-step ${done ? 'is-done' : ''}`}>
                  <span className="rid-dot" />
                  <span>{t(step === 'in-progress' ? 'inProgress' : step)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
