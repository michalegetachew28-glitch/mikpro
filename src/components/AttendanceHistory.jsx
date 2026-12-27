import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { MapContainer, Marker, Popup, Polyline } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  History, Search, Download, FileText, MapPin, Eye, X, Users,
  CheckCircle2, XCircle, Clock, CalendarOff, ArrowUpDown, RotateCcw,
  RefreshCw, Compass, ShieldCheck
} from 'lucide-react';
import { SatelliteTileLayer, SatelliteMapControls } from './SatelliteMapControls';
import './AttendanceHistory.css';

const clockInPin = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const clockOutPin = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

function getInitials(name) {
  const parts = String(name || 'E').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'E';
}

function getDisplayStatus(rec) {
  const raw = rec?.status || 'Present';
  if ((raw === 'Present' || raw === 'Late') && (rec?.lateMinutes || 0) > 0) return 'Late';
  if (raw === 'Leave' || raw === 'On Leave') return 'On Leave';
  return raw;
}

function getStatusClass(displayStatus) {
  switch (displayStatus) {
    case 'Present':
      return 'present';
    case 'Late':
      return 'late';
    case 'Absent':
      return 'absent';
    case 'On Leave':
      return 'leave';
    case 'Half Day':
      return 'half-day';
    default:
      return 'neutral';
  }
}

function formatTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function AttendanceHistory() {
  const { showToast, t } = useAppContext();
  const { currentUser } = useAuth();
  const isPrivileged = ['admin', 'manager', 'hr', 'coder'].includes((currentUser?.role || '').toLowerCase());

  const todayStr = new Date().toISOString().split('T')[0];
  const monthStartStr = useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0];
  }, []);

  // Filters
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [checkType, setCheckType] = useState('');
  const [dateMode, setDateMode] = useState('month'); // 'all' | 'today' | 'week' | 'month' | 'date' | 'range'
  const [singleDate, setSingleDate] = useState(todayStr);
  const [startDate, setStartDate] = useState(monthStartStr);
  const [endDate, setEndDate] = useState(todayStr);

  // Data
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({ total: 0, present: 0, absent: 0, late: 0, onLeave: 0 });
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);

  // Sorting & Pagination
  const [sortBy, setSortBy] = useState('date'); // 'name' | 'date' | 'status'
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Details + Satellite Map Modal
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [mapType, setMapType] = useState(() => {
    try { return localStorage.getItem('mechpro_map_layer') || 'satellite'; } catch { return 'satellite'; }
  });
  const modalMapRef = useRef(null);

  const handleMapTypeChange = useCallback((nextType) => {
    setMapType(nextType);
    try {
      localStorage.setItem('mechpro_map_layer', nextType);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const buildDateParams = useCallback(() => {
    const now = new Date();
    if (dateMode === 'today') {
      return { date: todayStr };
    }
    if (dateMode === 'week') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const start = new Date(now);
      start.setDate(diff);
      return {
        startDate: start.toISOString().split('T')[0],
        endDate: todayStr,
      };
    }
    if (dateMode === 'month') {
      return {
        startDate: monthStartStr,
        endDate: todayStr,
      };
    }
    if (dateMode === 'date' && singleDate) {
      return { date: singleDate };
    }
    if (dateMode === 'range') {
      return {
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
      };
    }
    return {};
  }, [dateMode, todayStr, monthStartStr, singleDate, startDate, endDate]);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        ...buildDateParams(),
        ...(department ? { department } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(checkType ? { checkType } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      };

      const reqs = [
        api.getAttendances(params),
        api.getAttendanceSummary(),
        ...(isPrivileged ? [api.getEmployees()] : []),
      ];

      const [attRes, sumRes, empRes] = await Promise.allSettled(reqs);
      if (attRes.status === 'fulfilled') {
        setRecords(Array.isArray(attRes.value) ? attRes.value : []);
      }
      if (sumRes.status === 'fulfilled' && sumRes.value) {
        setSummary(sumRes.value);
      }
      if (empRes && empRes.status === 'fulfilled') {
        setEmployees(Array.isArray(empRes.value) ? empRes.value : []);
      }
    } catch (err) {
      showToast(`${t('Failed to load attendance history')}: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [buildDateParams, department, statusFilter, checkType, search, isPrivileged, showToast, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      loadHistory();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadHistory]);

  const departments = useMemo(() => {
    const set = new Set();
    employees.forEach((e) => e.department && set.add(e.department));
    records.forEach((r) => r.employee?.department && set.add(r.employee.department));
    return Array.from(set).sort();
  }, [employees, records]);

  // Dynamic filtered stats + Today's summary fallback
  const statsCards = useMemo(() => {
    const hasCustomFilter = Boolean(search || department || statusFilter || checkType || dateMode !== 'today');
    const presentCount = records.filter((r) => getDisplayStatus(r) === 'Present').length;
    const lateCount = records.filter((r) => getDisplayStatus(r) === 'Late').length;
    const absentCount = records.filter((r) => getDisplayStatus(r) === 'Absent').length;
    const leaveCount = records.filter((r) => getDisplayStatus(r) === 'On Leave').length;

    return {
      totalEmployees: summary.total || employees.length || 0,
      present: hasCustomFilter ? presentCount : (summary.present ?? presentCount),
      absent: hasCustomFilter ? absentCount : (summary.absent ?? absentCount),
      late: hasCustomFilter ? lateCount : (summary.late ?? lateCount),
      onLeave: hasCustomFilter ? leaveCount : (summary.onLeave ?? leaveCount),
      isFiltered: hasCustomFilter,
    };
  }, [records, summary, employees.length, search, department, statusFilter, checkType, dateMode]);

  const sortedRecords = useMemo(() => {
    const list = [...records];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') {
        cmp = (a.employee?.fullName || '').localeCompare(b.employee?.fullName || '');
      } else if (sortBy === 'status') {
        cmp = getDisplayStatus(a).localeCompare(getDisplayStatus(b));
      } else {
        cmp = new Date(a.attendanceDate || 0) - new Date(b.attendanceDate || 0);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [records, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / rowsPerPage));
  const paginatedRecords = useMemo(() => {
    const start = (page - 1) * rowsPerPage;
    return sortedRecords.slice(start, start + rowsPerPage);
  }, [sortedRecords, page, rowsPerPage]);

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'date' ? 'desc' : 'asc');
    }
  };

  const clearAllFilters = () => {
    setSearch('');
    setDepartment('');
    setStatusFilter('');
    setCheckType('');
    setDateMode('month');
    setSingleDate(todayStr);
    setStartDate(monthStartStr);
    setEndDate(todayStr);
    setPage(1);
  };

  const exportExcelCSV = () => {
    const header = [
      'Employee Name',
      'Employee ID',
      'Department',
      'Date',
      'Check-In',
      'Check-Out',
      'Working Hours',
      'Status',
      'Late Minutes',
      'GPS Distance (m)',
      'Clock-In Coordinates',
      'Remarks',
    ].join(',');

    const rows = sortedRecords.map((r) => {
      const coords =
        r.clockInLat != null && r.clockInLng != null
          ? `${r.clockInLat.toFixed(6)} ${r.clockInLng.toFixed(6)}`
          : '';
      return [
        `"${(r.employee?.fullName || '').replace(/"/g, '""')}"`,
        `"${r.employee?.employeeNumber || ''}"`,
        `"${r.employee?.department || ''}"`,
        r.attendanceDate ? r.attendanceDate.split('T')[0] : '',
        formatTime(r.checkIn),
        formatTime(r.checkOut),
        r.workingHours || 0,
        `"${getDisplayStatus(r)}"`,
        r.lateMinutes || 0,
        r.clockInDistance != null ? r.clockInDistance : '',
        `"${coords}"`,
        `"${(r.remarks || '').replace(/"/g, '""')}"`,
      ].join(',');
    });

    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mechpro_attendance_history_${todayStr}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportPDF = () => {
    if (!window.jspdf) {
      showToast(t('PDF library is still loading. Please try again.'), 'warning');
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(16);
    doc.text('MechPro — Staff Attendance History', 14, 16);
    doc.setFontSize(9);
    doc.text(`Generated: ${new Date().toLocaleString()} | Records: ${sortedRecords.length}`, 14, 22);

    doc.autoTable({
      startY: 28,
      head: [[
        'Employee',
        'ID',
        'Department',
        'Date',
        'Check-In',
        'Check-Out',
        'Hours',
        'Status',
        'GPS Dist',
      ]],
      body: sortedRecords.map((r) => [
        r.employee?.fullName || '—',
        r.employee?.employeeNumber || '—',
        r.employee?.department || '—',
        r.attendanceDate ? r.attendanceDate.split('T')[0] : '—',
        formatTime(r.checkIn),
        formatTime(r.checkOut),
        `${r.workingHours || 0} hrs`,
        getDisplayStatus(r),
        r.clockInDistance != null ? `${r.clockInDistance}m` : '—',
      ]),
      styles: { fontSize: 8 },
    });
    doc.save(`mechpro_attendance_history_${todayStr}.pdf`);
  };

  const modalCenter = useMemo(() => {
    if (!selectedRecord) return [9.0227, 38.7469];
    if (selectedRecord.clockInLat != null && selectedRecord.clockInLng != null) {
      return [selectedRecord.clockInLat, selectedRecord.clockInLng];
    }
    if (selectedRecord.clockOutLat != null && selectedRecord.clockOutLng != null) {
      return [selectedRecord.clockOutLat, selectedRecord.clockOutLng];
    }
    return [9.0227, 38.7469];
  }, [selectedRecord]);

  const hasModalGps = Boolean(
    selectedRecord &&
      ((selectedRecord.clockInLat != null && selectedRecord.clockInLng != null) ||
        (selectedRecord.clockOutLat != null && selectedRecord.clockOutLng != null))
  );

  return (
    <div className="ah-container">
      {/* Header & Exports */}
      <div className="ah-header-bar">
        <div className="ah-title-group">
          <h2>
            <History size={22} color="#4361ee" />
            <span>{t('Attendance History')}</span>
          </h2>
          <p>{t('Complete staff attendance records, status indicators, and GPS verification logs.')}</p>
        </div>

        <div className="ah-export-actions">
          <button type="button" className="ah-btn" onClick={loadHistory} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'att-spin' : ''} />
            <span>{t('Refresh')}</span>
          </button>
          <button
            type="button"
            className="ah-btn ah-btn-excel"
            onClick={exportExcelCSV}
            disabled={sortedRecords.length === 0}
          >
            <Download size={15} />
            <span>{t('Export Excel')}</span>
          </button>
          <button
            type="button"
            className="ah-btn ah-btn-pdf"
            onClick={exportPDF}
            disabled={sortedRecords.length === 0}
          >
            <FileText size={15} />
            <span>{t('Export PDF')}</span>
          </button>
        </div>
      </div>

      {/* 5 Summary Stat Cards */}
      <div className="ah-stats-grid">
        <div className="ah-stat-card total">
          <div className="ah-stat-icon"><Users size={20} /></div>
          <div>
            <div className="ah-stat-val">{loading && records.length === 0 ? '—' : statsCards.totalEmployees}</div>
            <div className="ah-stat-label">{t('Total Employees')}</div>
          </div>
        </div>
        <div className="ah-stat-card present">
          <div className="ah-stat-icon"><CheckCircle2 size={20} /></div>
          <div>
            <div className="ah-stat-val">{loading && records.length === 0 ? '—' : statsCards.present}</div>
            <div className="ah-stat-label">{t('Present Today')}</div>
            {statsCards.isFiltered && <div className="ah-stat-sub">{t('Filtered view')}</div>}
          </div>
        </div>
        <div className="ah-stat-card absent">
          <div className="ah-stat-icon"><XCircle size={20} /></div>
          <div>
            <div className="ah-stat-val">{loading && records.length === 0 ? '—' : statsCards.absent}</div>
            <div className="ah-stat-label">{t('Absent Today')}</div>
            {statsCards.isFiltered && <div className="ah-stat-sub">{t('Filtered view')}</div>}
          </div>
        </div>
        <div className="ah-stat-card late">
          <div className="ah-stat-icon"><Clock size={20} /></div>
          <div>
            <div className="ah-stat-val">{loading && records.length === 0 ? '—' : statsCards.late}</div>
            <div className="ah-stat-label">{t('Late Today')}</div>
            {statsCards.isFiltered && <div className="ah-stat-sub">{t('Filtered view')}</div>}
          </div>
        </div>
        <div className="ah-stat-card leave">
          <div className="ah-stat-icon"><CalendarOff size={20} /></div>
          <div>
            <div className="ah-stat-val">{loading && records.length === 0 ? '—' : statsCards.onLeave}</div>
            <div className="ah-stat-label">{t('On Leave')}</div>
            {statsCards.isFiltered && <div className="ah-stat-sub">{t('Filtered view')}</div>}
          </div>
        </div>
      </div>

      {/* Advanced Filters */}
      <div className="ah-filters-card">
        <div className="ah-filters-row">
          <div className="ah-search-input">
            <Search size={16} />
            <input
              type="text"
              placeholder={t('Search employee name or ID...')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="ah-select"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            aria-label={t('Filter by department')}
          >
            <option value="">{t('All Departments')}</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            className="ah-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label={t('Filter by status')}
          >
            <option value="">{t('All Statuses')}</option>
            <option value="Present">{t('Present')}</option>
            <option value="Late">{t('Late')}</option>
            <option value="Absent">{t('Absent')}</option>
            <option value="On Leave">{t('On Leave')}</option>
            <option value="Half Day">{t('Half Day')}</option>
            <option value="Excused">{t('Excused')}</option>
          </select>

          <select
            className="ah-select"
            value={checkType}
            onChange={(e) => setCheckType(e.target.value)}
            aria-label={t('Filter check-in/out')}
          >
            <option value="">{t('All Check-In / Out')}</option>
            <option value="hasCheckIn">{t('Has Check-In')}</option>
            <option value="hasCheckOut">{t('Checked Out')}</option>
            <option value="missingCheckOut">{t('Missing Check-Out')}</option>
          </select>

          <select
            className="ah-select"
            value={dateMode}
            onChange={(e) => setDateMode(e.target.value)}
            aria-label={t('Filter by date')}
          >
            <option value="today">{t('Today')}</option>
            <option value="week">{t('This Week')}</option>
            <option value="month">{t('This Month')}</option>
            <option value="date">{t('Specific Date')}</option>
            <option value="range">{t('Date Range')}</option>
            <option value="all">{t('All Dates')}</option>
          </select>

          <button type="button" className="ah-btn ah-btn-clear" onClick={clearAllFilters}>
            <RotateCcw size={14} />
            <span>{t('Clear All Filters')}</span>
          </button>
        </div>

        {(dateMode === 'date' || dateMode === 'range') && (
          <div className="ah-date-range-row">
            {dateMode === 'date' ? (
              <label className="ah-date-field">
                <span>{t('Date')}:</span>
                <input
                  type="date"
                  className="ah-date-input"
                  value={singleDate}
                  onChange={(e) => setSingleDate(e.target.value)}
                />
              </label>
            ) : (
              <>
                <label className="ah-date-field">
                  <span>{t('From')}:</span>
                  <input
                    type="date"
                    className="ah-date-input"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </label>
                <label className="ah-date-field">
                  <span>{t('To')}:</span>
                  <input
                    type="date"
                    className="ah-date-input"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
        )}
      </div>

      {/* Horizontal Table */}
      <div className="ah-table-card">
        <div className="ah-table-scroll">
          <table className="ah-table">
            <thead>
              <tr>
                <th>{t('Photo')}</th>
                <th>
                  <button type="button" className="ah-sort-btn" onClick={() => toggleSort('name')}>
                    <span>{t('Employee Name')}</span>
                    <ArrowUpDown size={13} />
                  </button>
                </th>
                <th>{t('Employee ID')}</th>
                <th>{t('Department')}</th>
                <th>
                  <button type="button" className="ah-sort-btn" onClick={() => toggleSort('date')}>
                    <span>{t('Date')}</span>
                    <ArrowUpDown size={13} />
                  </button>
                </th>
                <th>{t('Check-in Time')}</th>
                <th>{t('Check-out Time')}</th>
                <th>{t('Working Hours')}</th>
                <th>
                  <button type="button" className="ah-sort-btn" onClick={() => toggleSort('status')}>
                    <span>{t('Attendance Status')}</span>
                    <ArrowUpDown size={13} />
                  </button>
                </th>
                <th>{t('GPS Location')}</th>
                <th>{t('Action')}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: 40 }}>
                    {t('Loading attendance history...')}
                  </td>
                </tr>
              ) : paginatedRecords.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: 44, color: 'var(--text-secondary)' }}>
                    {t('No attendance records match your selected filters.')}
                  </td>
                </tr>
              ) : (
                paginatedRecords.map((rec) => {
                  const displayStatus = getDisplayStatus(rec);
                  const statusClass = getStatusClass(displayStatus);
                  const hasGps = rec.clockInLat != null && rec.clockInLng != null;

                  return (
                    <tr key={rec.id}>
                      <td>
                        {rec.clockInPhoto ? (
                          <img
                            src={rec.clockInPhoto}
                            alt={rec.employee?.fullName || 'Employee'}
                            className="ah-avatar"
                          />
                        ) : (
                          <div className="ah-avatar">{getInitials(rec.employee?.fullName)}</div>
                        )}
                      </td>
                      <td>
                        <span className="ah-emp-name">{rec.employee?.fullName || '—'}</span>
                      </td>
                      <td>
                        <span className="ah-emp-id">{rec.employee?.employeeNumber || '—'}</span>
                      </td>
                      <td>{rec.employee?.department || '—'}</td>
                      <td>{rec.attendanceDate ? rec.attendanceDate.split('T')[0] : '—'}</td>
                      <td>{formatTime(rec.checkIn)}</td>
                      <td>{formatTime(rec.checkOut)}</td>
                      <td>
                        <strong>{rec.workingHours || 0} {t('hrs')}</strong>
                      </td>
                      <td>
                        <span className={`ah-status-badge ${statusClass}`}>
                          <span className="ah-status-dot" />
                          <span>{t(displayStatus)}</span>
                          {rec.lateMinutes > 0 && <small>({rec.lateMinutes}m)</small>}
                        </span>
                      </td>
                      <td>
                        {hasGps ? (
                          <button
                            type="button"
                            className="ah-gps-btn"
                            onClick={() => setSelectedRecord(rec)}
                            title={t('View GPS location on satellite map')}
                          >
                            <MapPin size={13} />
                            <span>
                              {rec.clockInDistance != null ? `${rec.clockInDistance}m` : `${rec.clockInLat.toFixed(4)}, ${rec.clockInLng.toFixed(4)}`}
                            </span>
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>—</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ah-details-btn"
                          onClick={() => setSelectedRecord(rec)}
                        >
                          <Eye size={14} />
                          <span>{t('View Details')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="ah-pagination-bar">
          <div>
            {t('Showing')}{' '}
            <strong>
              {sortedRecords.length === 0 ? 0 : (page - 1) * rowsPerPage + 1}–
              {Math.min(page * rowsPerPage, sortedRecords.length)}
            </strong>{' '}
            {t('of')} <strong>{sortedRecords.length}</strong> {t('records')}
          </div>

          <div className="ah-page-controls">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span>{t('Rows')}:</span>
              <select
                className="ah-select"
                style={{ height: 32, padding: '0 8px' }}
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value));
                  setPage(1);
                }}
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="ah-page-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {t('Prev')}
            </button>
            <span>
              {page} / {totalPages}
            </span>
            <button
              type="button"
              className="ah-page-btn"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              {t('Next')}
            </button>
          </div>
        </div>
      </div>

      {/* Individual Attendance Detail & Satellite Map Modal */}
      {selectedRecord && (
        <div className="ah-modal-overlay" onClick={() => setSelectedRecord(null)}>
          <div className="ah-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="ah-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {selectedRecord.clockInPhoto ? (
                  <img
                    src={selectedRecord.clockInPhoto}
                    alt={selectedRecord.employee?.fullName}
                    className="ah-avatar"
                    style={{ width: 48, height: 48 }}
                  />
                ) : (
                  <div className="ah-avatar" style={{ width: 48, height: 48 }}>
                    {getInitials(selectedRecord.employee?.fullName)}
                  </div>
                )}
                <div>
                  <h3 style={{ margin: 0 }}>{selectedRecord.employee?.fullName || '—'}</h3>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {selectedRecord.employee?.employeeNumber} • {selectedRecord.employee?.department || t('General')} •{' '}
                    {selectedRecord.attendanceDate?.split('T')[0]}
                  </div>
                </div>
              </div>
              <button type="button" className="ah-btn" onClick={() => setSelectedRecord(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="ah-modal-grid">
              <div className="ah-modal-item">
                <span>{t('Status')}</span>
                <strong className={`ah-status-badge ${getStatusClass(getDisplayStatus(selectedRecord))}`}>
                  <span className="ah-status-dot" />
                  <span>{t(getDisplayStatus(selectedRecord))}</span>
                </strong>
              </div>
              <div className="ah-modal-item">
                <span>{t('Check-In / Check-Out')}</span>
                <strong>{formatTime(selectedRecord.checkIn)} → {formatTime(selectedRecord.checkOut)}</strong>
              </div>
              <div className="ah-modal-item">
                <span>{t('Working Hours')}</span>
                <strong>{selectedRecord.workingHours || 0} {t('hrs')}</strong>
              </div>
              <div className="ah-modal-item">
                <span>{t('Face Verification')}</span>
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ShieldCheck size={15} color={selectedRecord.clockInFaceVerified ? '#22c55e' : '#94a3b8'} />
                  {selectedRecord.clockInFaceVerified ? t('Verified') : t('Not Verified')}
                </strong>
              </div>
              <div className="ah-modal-item">
                <span>{t('GPS Distance & Accuracy')}</span>
                <strong>
                  {selectedRecord.clockInDistance != null ? `${selectedRecord.clockInDistance}m` : '—'}
                  {selectedRecord.clockInAccuracy != null ? ` (±${Math.round(selectedRecord.clockInAccuracy)}m)` : ''}
                </strong>
              </div>
              <div className="ah-modal-item">
                <span>{t('GPS Coordinates')}</span>
                <strong style={{ fontSize: '0.8rem' }}>
                  {selectedRecord.clockInLat != null
                    ? `${selectedRecord.clockInLat.toFixed(6)}, ${selectedRecord.clockInLng.toFixed(6)}`
                    : '—'}
                </strong>
              </div>
            </div>

            {hasModalGps ? (
              <div ref={modalMapRef} className="ah-modal-map-wrap" data-map-type={mapType}>
                <MapContainer
                  center={modalCenter}
                  zoom={17}
                  zoomControl={false}
                  scrollWheelZoom={true}
                  className="ah-modal-leaflet"
                >
                  <SatelliteTileLayer mapType={mapType} />
                  <SatelliteMapControls
                    mapType={mapType}
                    onMapTypeChange={handleMapTypeChange}
                    containerRef={modalMapRef}
                    defaultCenter={modalCenter}
                    defaultZoom={17}
                    t={t}
                  />
                  {selectedRecord.clockInLat != null && selectedRecord.clockInLng != null && (
                    <Marker position={[selectedRecord.clockInLat, selectedRecord.clockInLng]} icon={clockInPin}>
                      <Popup>
                        <strong>{t('Clock-In')}</strong><br />
                        {formatTime(selectedRecord.checkIn)}<br />
                        <small>{selectedRecord.clockInLat.toFixed(6)}, {selectedRecord.clockInLng.toFixed(6)}</small>
                      </Popup>
                    </Marker>
                  )}
                  {selectedRecord.clockOutLat != null && selectedRecord.clockOutLng != null && (
                    <Marker position={[selectedRecord.clockOutLat, selectedRecord.clockOutLng]} icon={clockOutPin}>
                      <Popup>
                        <strong>{t('Clock-Out')}</strong><br />
                        {formatTime(selectedRecord.checkOut)}<br />
                        <small>{selectedRecord.clockOutLat.toFixed(6)}, {selectedRecord.clockOutLng.toFixed(6)}</small>
                      </Popup>
                    </Marker>
                  )}
                  {selectedRecord.clockInLat != null &&
                    selectedRecord.clockOutLat != null && (
                      <Polyline
                        positions={[
                          [selectedRecord.clockInLat, selectedRecord.clockInLng],
                          [selectedRecord.clockOutLat, selectedRecord.clockOutLng],
                        ]}
                        color="#38bdf8"
                        dashArray="5, 8"
                        weight={3}
                      />
                    )}
                </MapContainer>
              </div>
            ) : (
              <div style={{ padding: '1rem', borderRadius: 10, border: '1px dashed var(--border)', textAlign: 'center', color: 'var(--text-secondary)' }}>
                <Compass size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                {t('No GPS coordinates recorded for this attendance entry.')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
