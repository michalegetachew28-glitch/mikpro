import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  Users, CheckCircle, XCircle, Clock, CalendarCheck, BarChart2,
  Plus, Edit2, Trash2, RefreshCw, ChevronDown, Download, Search, Filter,
  Check, MapPin, Camera, Navigation, AlertTriangle, ShieldCheck, ShieldAlert,
  Sliders, UserCheck, Eye, Compass
} from 'lucide-react';
import { SkeletonStatsGrid, SkeletonListPage, SkeletonCardGrid } from './SkeletonLoader';
import ErrorState from './ErrorState';
import StaffAttendancePortal from './StaffAttendancePortal';
import AttendanceMap from './AttendanceMap';
import './Attendance.css';

const STATUS_COLORS = {
  Present: '#22c55e', Absent: '#ef4444', 'Half Day': '#f59e0b',
  Leave: '#6366f1', Holiday: '#06b6d4', Weekend: '#8b5cf6', Excused: '#3b82f6',
  Late: '#f59e0b'
};

const STATUS_LIST = ['Present', 'Absent', 'Excused', 'Half Day', 'Leave', 'Holiday', 'Weekend'];

export default function Attendance() {
  const { showToast, isSyncing, isInitialLoadComplete, t } = useAppContext();
  const { currentUser } = useAuth();

  const isStaffOnly = !['admin', 'manager', 'coder'].includes(currentUser?.role);
  const [activeTab, setActiveTab] = useState('live'); // 'live' | 'map' | 'portal' | 'records' | 'mark' | 'leaves'

  // Admin Live State
  const [liveDate, setLiveDate] = useState(new Date().toISOString().split('T')[0]);
  const [liveData, setLiveData] = useState({ stats: {}, employees: [], settings: {} });
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveSearch, setLiveSearch] = useState('');
  const [liveDeptFilter, setLiveDeptFilter] = useState('');
  const [liveStatusFilter, setLiveStatusFilter] = useState('');

  // Historical Records State
  const [summary, setSummary] = useState({ total: 0, present: 0, absent: 0, late: 0, onLeave: 0, excused: 0, attendanceRate: 0 });
  const [trend, setTrend] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [attendances, setAttendances] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filterMonth, setFilterMonth] = useState(new Date().getMonth() + 1);
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  const [filterEmp, setFilterEmp] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [search, setSearch] = useState('');

  // Modals
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState('single');
  const [form, setForm] = useState({ employeeId: '', attendanceDate: new Date().toISOString().split('T')[0], checkIn: '', checkOut: '', status: 'Present', remarks: '' });
  const [bulkDate, setBulkDate] = useState(new Date().toISOString().split('T')[0]);
  const [bulkRecords, setBulkRecords] = useState([]);
  const [saving, setSaving] = useState(false);
  const [markDate, setMarkDate] = useState(new Date().toISOString().split('T')[0]);
  const [syncingStaff, setSyncingStaff] = useState(false);
  const [draftAttendances, setDraftAttendances] = useState({});
  const [savingDaily, setSavingDaily] = useState(false);

  // Correction / Adjustment Modal (with Mandatory Audit Reason)
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({ checkIn: '', checkOut: '', status: 'Present', reason: '', remarks: '' });
  const [adjusting, setAdjusting] = useState(false);

  // Review Flagged Attendance Modal
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);

  // Leave Modal
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ employeeId: '', leaveType: 'Annual', startDate: '', endDate: '', reason: '' });

  // Load Live Data
  const loadLiveData = useCallback(async (dateStr) => {
    try {
      setLiveLoading(true);
      const data = await api.getAdminLiveAttendance(dateStr);
      setLiveData(data);
    } catch (err) {
      showToast('Error loading live attendance: ' + err.message, 'error');
    } finally {
      setLiveLoading(false);
    }
  }, [showToast]);

  // Load Historical / Background Data
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [sRes, tRes, eRes, aRes, lRes] = await Promise.allSettled([
        api.getAttendanceSummary(),
        api.getAttendanceTrend(30),
        api.getEmployees(),
        api.getAttendances({ month: filterMonth, year: filterYear, ...(filterEmp ? { employeeId: filterEmp } : {}), ...(filterStatus ? { status: filterStatus } : {}) }),
        api.getLeaveRequests()
      ]);

      if (sRes.status === 'fulfilled') setSummary(sRes.value);
      if (tRes.status === 'fulfilled') setTrend(Array.isArray(tRes.value) ? tRes.value : []);
      if (eRes.status === 'fulfilled') setEmployees(Array.isArray(eRes.value) ? eRes.value : []);
      if (aRes.status === 'fulfilled') setAttendances(Array.isArray(aRes.value) ? aRes.value : []);
      if (lRes.status === 'fulfilled') setLeaves(Array.isArray(lRes.value) ? lRes.value : []);

      // If all failed, show error toast
      const failed = [sRes, tRes, eRes, aRes, lRes].filter(r => r.status === 'rejected');
      if (failed.length === 5) {
        showToast('Failed to load attendance data: ' + (failed[0].reason?.message || 'Network timeout'), 'error');
      }
    } catch (err) {
      showToast('Failed to load attendance data: ' + err.message, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [filterMonth, filterYear, filterEmp, filterStatus, showToast]);

  useEffect(() => {
    if (!isStaffOnly) {
      loadLiveData(liveDate);
      load();
    }
  }, [isStaffOnly, liveDate, loadLiveData, load]);

  // Sync Staff
  const handleSyncStaff = async () => {
    setSyncingStaff(true);
    try {
      const result = await api.syncEmployeesFromStaff();
      showToast(result.message || 'Staff synced as employees!', 'success');
      await Promise.all([loadLiveData(liveDate), load(true)]);
    } catch (err) {
      showToast('Sync failed: ' + err.message, 'error');
    } finally {
      setSyncingStaff(false);
    }
  };

  // Open Adjustment Modal
  const openAdjustModal = (attendanceRecord, employee) => {
    setAdjustTarget({ attendance: attendanceRecord, employee });
    const cIn = attendanceRecord?.checkIn
      ? new Date(attendanceRecord.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
      : '';
    const cOut = attendanceRecord?.checkOut
      ? new Date(attendanceRecord.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
      : '';
    setAdjustForm({
      checkIn: cIn,
      checkOut: cOut,
      status: attendanceRecord?.status || 'Present',
      reason: '',
      remarks: attendanceRecord?.remarks || ''
    });
    setShowAdjustModal(true);
  };

  // Submit Adjustment (Mandatory Reason)
  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustForm.reason.trim() || adjustForm.reason.trim().length < 3) {
      showToast('A mandatory explanation reason (min 3 characters) is required for attendance correction', 'error');
      return;
    }
    if (!adjustTarget?.attendance?.id) {
      showToast('Cannot adjust: No attendance record found for this employee on this date.', 'error');
      return;
    }

    setAdjusting(true);
    try {
      // Build ISO timestamps
      const baseDate = adjustTarget.attendance.attendanceDate.split('T')[0];
      const checkInISO = adjustForm.checkIn ? `${baseDate}T${adjustForm.checkIn}:00.000Z` : null;
      const checkOutISO = adjustForm.checkOut ? `${baseDate}T${adjustForm.checkOut}:00.000Z` : null;

      await api.adjustAttendanceRecord(adjustTarget.attendance.id, {
        checkIn: checkInISO,
        checkOut: checkOutISO,
        status: adjustForm.status,
        reason: adjustForm.reason.trim(),
        remarks: adjustForm.remarks
      });

      showToast('Attendance corrected and audit log recorded successfully!', 'success');
      setShowAdjustModal(false);
      await Promise.all([loadLiveData(liveDate), load(true)]);
    } catch (err) {
      showToast('Correction failed: ' + err.message, 'error');
    } finally {
      setAdjusting(false);
    }
  };

  // Review Flagged Attempt
  const openReviewModal = (attendanceRecord, employee) => {
    setReviewTarget({ attendance: attendanceRecord, employee });
    setReviewNotes('');
    setShowReviewModal(true);
  };

  const handleReviewAction = async (status) => {
    if (!reviewTarget?.attendance?.id || reviewing) return;
    setReviewing(true);
    try {
      await api.reviewAttendanceRecord(reviewTarget.attendance.id, {
        status, // 'verified' | 'rejected'
        notes: reviewNotes.trim()
      });
      showToast(`Attendance attempt marked as ${status}!`, 'success');
      setShowReviewModal(false);
      await Promise.all([loadLiveData(liveDate), load(true)]);
    } catch (err) {
      showToast('Review action failed: ' + err.message, 'error');
    } finally {
      setReviewing(false);
    }
  };

  // Filtered Live Employees
  const filteredLiveEmployees = useMemo(() => {
    return (liveData.employees || []).filter(item => {
      const name = item.employee?.fullName?.toLowerCase() || '';
      const num = item.employee?.employeeNumber?.toLowerCase() || '';
      const q = liveSearch.toLowerCase();
      const matchSearch = !q || name.includes(q) || num.includes(q);

      const matchDept = !liveDeptFilter || item.employee?.department === liveDeptFilter;
      const matchStatus = !liveStatusFilter ||
        (liveStatusFilter === 'Present' && item.attendance?.checkIn) ||
        (liveStatusFilter === 'Absent' && !item.attendance?.checkIn) ||
        (liveStatusFilter === 'Late' && item.isLate) ||
        (liveStatusFilter === 'Working' && item.isWorking) ||
        (liveStatusFilter === 'Pending' && item.isPendingReview);

      return matchSearch && matchDept && matchStatus;
    });
  }, [liveData.employees, liveSearch, liveDeptFilter, liveStatusFilter]);

  // Export CSV
  const exportCSV = () => {
    const header = 'Employee,Number,Department,Date,Status,CheckIn,CheckOut,Distance,FaceVerified,VerificationStatus,WorkingHrs\n';
    const rows = (liveData.employees || []).map(i => {
      const a = i.attendance;
      const emp = i.employee;
      return `"${emp.fullName}","${emp.employeeNumber}","${emp.department}","${liveDate}","${i.status}","${a?.checkIn ? new Date(a.checkIn).toLocaleTimeString() : ''}","${a?.checkOut ? new Date(a.checkOut).toLocaleTimeString() : ''}","${a?.clockInDistance !== null ? a?.clockInDistance + 'm' : ''}","${a?.clockInFaceVerified ? 'Yes' : 'No'}","${a?.verificationStatus || 'verified'}","${a?.workingHours || 0}"`;
    }).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mechpro_attendance_${liveDate}.csv`;
    link.click();
  };

  // If role is mechanic, cashier, storekeeper, receptionist, inventoryManager:
  // Render Staff Biometric & GPS Portal directly!
  if (isStaffOnly) {
    return <StaffAttendancePortal />;
  }

  const stats = liveData.stats || {};

  return (
    <div className="attendance-page">
      {/* Top Header */}
      <div className="attendance-header">
        <div>
          <div className="att-title-row">
            <h1 className="attendance-title">Biometric & GPS Attendance</h1>
            <span className="att-tag-pro">ENTERPRISE</span>
          </div>
          <p className="attendance-sub">Real-time Face Recognition, GPS Geofencing, and Audit-Compliant Shift Management.</p>
        </div>

        <div className="att-header-actions">
          <a
            href="/settings#attendance-location"
            className="att-btn att-btn-outline"
            title="Configure garage location & geofence radius on interactive map"
          >
            <MapPin size={16} />
            <span>Garage Location & Geofence</span>
          </a>

          <button className="att-btn att-btn-outline" onClick={() => loadLiveData(liveDate)} disabled={liveLoading}>
            <RefreshCw size={16} className={liveLoading ? 'att-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button className="att-btn att-btn-outline" onClick={handleSyncStaff} disabled={syncingStaff}>
            {syncingStaff ? 'Syncing...' : '⟳ Sync Staff'}
          </button>

          <button className="att-btn att-btn-secondary" onClick={exportCSV}>
            <Download size={16} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="att-tabs">
        <button
          className={`att-tab ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => setActiveTab('live')}
        >
          <BarChart2 size={16} /> Live Dashboard
        </button>

        <button
          className={`att-tab ${activeTab === 'map' ? 'active' : ''}`}
          onClick={() => setActiveTab('map')}
        >
          <Compass size={16} /> Attendance Map
        </button>

        <button
          className={`att-tab ${activeTab === 'portal' ? 'active' : ''}`}
          onClick={() => setActiveTab('portal')}
        >
          <Camera size={16} /> Staff Clock In / Portal
        </button>

        <button
          className={`att-tab ${activeTab === 'records' ? 'active' : ''}`}
          onClick={() => setActiveTab('records')}
        >
          <Clock size={16} /> Historical Records
        </button>

        <button
          className={`att-tab ${activeTab === 'mark' ? 'active' : ''}`}
          onClick={() => setActiveTab('mark')}
        >
          <CheckCircle size={16} /> Manual Cards
        </button>

        <button
          className={`att-tab ${activeTab === 'leaves' ? 'active' : ''}`}
          onClick={() => setActiveTab('leaves')}
        >
          <CalendarCheck size={16} /> Leave Requests
        </button>
      </div>

      {/* ── 1. LIVE DASHBOARD TAB ── */}
      {activeTab === 'live' && (
        <div className="att-tab-content">
          {/* 7 Counter Stat Cards */}
          <div className="att-stats-row-7">
            <div className="att-stat-metric total">
              <div className="metric-val">{stats.total ?? 0}</div>
              <div className="metric-label">Total Employees</div>
            </div>
            <div className="att-stat-metric present">
              <div className="metric-val">{stats.present ?? 0}</div>
              <div className="metric-label">Present</div>
            </div>
            <div className="att-stat-metric absent">
              <div className="metric-val">{stats.absent ?? 0}</div>
              <div className="metric-label">Absent</div>
            </div>
            <div className="att-stat-metric late">
              <div className="metric-val">{stats.late ?? 0}</div>
              <div className="metric-label">Late</div>
            </div>
            <div className="att-stat-metric working">
              <div className="metric-val">{stats.currentlyWorking ?? 0}</div>
              <div className="metric-label">Working Now</div>
            </div>
            <div className="att-stat-metric clockedout">
              <div className="metric-val">{stats.clockedOut ?? 0}</div>
              <div className="metric-label">Clocked Out</div>
            </div>
            <div className="att-stat-metric pending">
              <div className="metric-val">{stats.pendingReviews ?? 0}</div>
              <div className="metric-label">Pending Reviews</div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="att-filters-bar">
            <div className="att-filter-left">
              <div className="att-date-input-wrap">
                <CalendarCheck size={16} />
                <input
                  type="date"
                  value={liveDate}
                  onChange={(e) => setLiveDate(e.target.value)}
                />
              </div>

              <div className="att-search-wrap">
                <Search size={16} />
                <input
                  type="text"
                  placeholder="Search staff name or ID..."
                  value={liveSearch}
                  onChange={(e) => setLiveSearch(e.target.value)}
                />
              </div>

              <select
                className="att-select"
                value={liveDeptFilter}
                onChange={(e) => setLiveDeptFilter(e.target.value)}
              >
                <option value="">All Roles / Depts</option>
                {Array.from(new Set((liveData.employees || []).map(i => i.employee?.department).filter(Boolean))).map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select
                className="att-select"
                value={liveStatusFilter}
                onChange={(e) => setLiveStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="Present">Present</option>
                <option value="Absent">Absent</option>
                <option value="Working">Working Now</option>
                <option value="Late">Late Arrivals</option>
                <option value="Pending">Pending Review</option>
              </select>
            </div>
          </div>

          {/* Live Employees Table */}
          <div className="att-table-wrap">
            <table className="att-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Attendance Status</th>
                  <th>Clock In</th>
                  <th>Clock Out</th>
                  <th>GPS Distance</th>
                  <th>Face Biometrics</th>
                  <th>Review Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {liveLoading ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 40 }}>
                      <RefreshCw className="att-spin" size={24} style={{ display: 'inline-block' }} />
                      <div style={{ marginTop: 8, color: 'var(--text-secondary)' }}>Loading real-time attendance...</div>
                    </td>
                  </tr>
                ) : filteredLiveEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 40, color: 'var(--text-secondary)' }}>
                      No employee attendance records match the selected filters for {liveDate}.
                    </td>
                  </tr>
                ) : (
                  filteredLiveEmployees.map(item => {
                    const emp = item.employee;
                    const a = item.attendance;
                    const isInside = a?.clockInDistance !== null && a?.clockInDistance !== undefined &&
                      a?.clockInDistance <= (liveData.settings?.geofenceRadius || 100);

                    return (
                      <tr key={emp.id}>
                        <td>
                          <div className="att-emp-cell">
                            <div className="att-emp-avatar">
                              {emp.facePhoto ? (
                                <img src={emp.facePhoto} alt={emp.fullName} />
                              ) : (
                                emp.fullName?.charAt(0) || 'U'
                              )}
                            </div>
                            <div>
                              <strong className="att-emp-name">{emp.fullName}</strong>
                              <span className="att-emp-id">{emp.employeeNumber}</span>
                            </div>
                          </div>
                        </td>

                        <td>
                          <span className="att-dept-tag">{emp.department || 'Staff'}</span>
                        </td>

                        <td>
                          <span className={`att-status-badge ${item.status.toLowerCase().replace(' ', '-')}`}>
                            {item.isWorking ? '● Working Now' : item.status}
                          </span>
                        </td>

                        <td>
                          {a?.checkIn ? (
                            <div className="att-time-cell">
                              <strong>{new Date(a.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                              {a.lateMinutes > 0 && (
                                <span className="att-late-badge">+{a.lateMinutes}m late</span>
                              )}
                            </div>
                          ) : (
                            <span className="att-dim">—</span>
                          )}
                        </td>

                        <td>
                          {a?.checkOut ? (
                            <div className="att-time-cell">
                              <strong>{new Date(a.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                              <small>{a.workingHours} hrs</small>
                            </div>
                          ) : a?.checkIn ? (
                            <span className="att-live-dot">● In Progress</span>
                          ) : (
                            <span className="att-dim">—</span>
                          )}
                        </td>

                        <td>
                          {a?.clockInDistance !== null && a?.clockInDistance !== undefined ? (
                            <div className="att-gps-cell">
                              <span className={`att-gps-pill ${isInside ? 'inside' : 'outside'}`}>
                                <MapPin size={12} />
                                {a.clockInDistance}m {isInside ? 'Inside' : 'Outside'}
                              </span>
                              {a.clockInAccuracy && (
                                <small>±{a.clockInAccuracy}m</small>
                              )}
                            </div>
                          ) : (
                            <span className="att-dim">No GPS</span>
                          )}
                        </td>

                        <td>
                          {a?.clockInFaceVerified ? (
                            <span className="att-face-verified">
                              <ShieldCheck size={14} /> Verified
                            </span>
                          ) : emp.faceEnrolled ? (
                            <span className="att-face-enrolled">Enrolled</span>
                          ) : (
                            <span className="att-face-missing">Not Enrolled</span>
                          )}
                        </td>

                        <td>
                          {a?.verificationStatus === 'pending_review' ? (
                            <span className="att-review-pending">Pending Review</span>
                          ) : a?.verificationStatus === 'rejected' ? (
                            <span className="att-review-rejected">Rejected</span>
                          ) : a ? (
                            <span className="att-review-ok">Verified ✓</span>
                          ) : (
                            <span className="att-dim">—</span>
                          )}
                        </td>

                        <td style={{ textAlign: 'right' }}>
                          <div className="att-row-actions">
                            {a?.verificationStatus === 'pending_review' && (
                              <button
                                type="button"
                                className="att-btn-action review"
                                onClick={() => openReviewModal(a, emp)}
                                title="Review flagged attendance attempt"
                              >
                                Review
                              </button>
                            )}
                            <button
                              type="button"
                              className="att-btn-action adjust"
                              onClick={() => openAdjustModal(a, emp)}
                              title="Audit-compliant manual adjustment"
                            >
                              <Edit2 size={13} /> Correct
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── 2. ATTENDANCE MAP TAB ── */}
      {activeTab === 'map' && (
        <div className="att-tab-content">
          <AttendanceMap />
        </div>
      )}

      {/* ── 3. STAFF CLOCK IN / PORTAL TAB ── */}
      {activeTab === 'portal' && (
        <div className="att-tab-content">
          <StaffAttendancePortal
            onRefreshAdminData={() => loadLiveData(liveDate)}
          />
        </div>
      )}

      {/* ── 4. HISTORICAL RECORDS TAB ── */}
      {activeTab === 'records' && (
        <div className="att-tab-content">
          <div className="att-filters">
            <select className="att-select" value={filterMonth} onChange={e => setFilterMonth(Number(e.target.value))}>
              {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </select>
            <select className="att-select" value={filterYear} onChange={e => setFilterYear(Number(e.target.value))}>
              {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <select className="att-select" value={filterEmp} onChange={e => setFilterEmp(e.target.value)}>
              <option value="">All Employees</option>
              {employees.map(e => <option key={e.id} value={e.id}>{e.fullName}</option>)}
            </select>
            <select className="att-select" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
              <option value="">All Statuses</option>
              {STATUS_LIST.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="att-search">
              <Search size={15} />
              <input placeholder="Search employee..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <button className="att-btn att-btn-outline" onClick={exportCSV}><Download size={15} /> CSV</button>
          </div>

          <div className="att-table-wrap">
            <table className="att-table">
              <thead>
                <tr>
                  <th>Employee</th><th>Date</th><th>Status</th>
                  <th>Check In</th><th>Check Out</th>
                  <th>GPS Dist</th><th>Face Verified</th><th>Working Hrs</th><th>Late Min</th><th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={10} style={{ textAlign: 'center', padding: 32 }}>Loading records...</td></tr>
                ) : attendances.length === 0 ? (
                  <tr><td colSpan={10} style={{ textAlign: 'center', padding: 32, opacity: 0.6 }}>No records found for this period.</td></tr>
                ) : (
                  attendances.map(a => (
                    <tr key={a.id}>
                      <td><strong>{a.employee?.fullName}</strong><div style={{ fontSize: '0.75rem', opacity: 0.6 }}>{a.employee?.employeeNumber}</div></td>
                      <td>{a.attendanceDate?.split('T')[0]}</td>
                      <td><span className={`att-badge ${a.status.toLowerCase().replace(' ', '-')}`}>{a.status}</span></td>
                      <td>{a.checkIn ? new Date(a.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td>{a.checkOut ? new Date(a.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td>{a.clockInDistance !== null && a.clockInDistance !== undefined ? `${a.clockInDistance}m` : '—'}</td>
                      <td>{a.clockInFaceVerified ? '✓ Verified' : '—'}</td>
                      <td><strong>{a.workingHours || 0} hrs</strong></td>
                      <td>{a.lateMinutes > 0 ? <span style={{ color: '#f59e0b', fontWeight: 600 }}>{a.lateMinutes} min</span> : '0'}</td>
                      <td style={{ maxWidth: 180, fontSize: '0.8rem', opacity: 0.75 }}>{a.remarks || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── 5. MANUAL CARDS TAB ── */}
      {activeTab === 'mark' && (
        <div className="att-section">
          <div className="att-filters" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 600 }}>Select Date:</span>
              <input
                type="date"
                className="att-input"
                value={markDate}
                onChange={e => {
                  const dateVal = e.target.value;
                  setMarkDate(dateVal);
                  const d = new Date(dateVal);
                  setFilterMonth(d.getMonth() + 1);
                  setFilterYear(d.getFullYear());
                }}
              />
            </div>
            <div>
              <button className="att-btn att-btn-outline" onClick={() => load(true)}>
                <RefreshCw size={15} /> Sync Cards
              </button>
            </div>
          </div>

          <div className="staff-grid">
            {employees.map(emp => {
              const draft = draftAttendances[emp.id] || { status: '', checkIn: '', checkOut: '', remarks: '', isDirty: false };
              const currentStatus = draft.status || '';

              const handleStatusClickLocal = (statusVal) => {
                setDraftAttendances(prev => {
                  let cIn = prev[emp.id]?.checkIn || '';
                  let cOut = prev[emp.id]?.checkOut || '';
                  if (statusVal === 'Present') {
                    cIn = '08:00';
                    cOut = '17:00';
                  } else if (statusVal === 'Half Day') {
                    cIn = '08:00';
                    cOut = '12:30';
                  } else {
                    cIn = '';
                    cOut = '';
                  }
                  return {
                    ...prev,
                    [emp.id]: {
                      ...prev[emp.id],
                      status: statusVal,
                      checkIn: cIn,
                      checkOut: cOut,
                      isDirty: true
                    }
                  };
                });
              };

              return (
                <div key={emp.id} className="attendance-card" style={{ borderLeft: `4px solid ${STATUS_COLORS[currentStatus] || '#cbd5e1'}` }}>
                  <div className="card-top">
                    <div className="staff-avatar">
                      {emp.fullName?.split(' ').map(n=>n[0]).join('').toUpperCase().slice(0, 2)}
                    </div>
                    <div className="staff-info">
                      <h3>{emp.fullName}</h3>
                      <span>{emp.employeeNumber} · {emp.department}</span>
                    </div>
                  </div>

                  <div className="status-buttons">
                    {['Present', 'Absent', 'Excused', 'Late'].map(s => {
                      const isActive = currentStatus === s;
                      return (
                        <button
                          key={s}
                          className={`btn-status-chip ${s.toLowerCase().replace(' ', '-')} ${isActive ? 'active' : ''}`}
                          onClick={() => handleStatusClickLocal(s)}
                          disabled={savingDaily}
                        >
                          {s}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 6. LEAVES TAB ── */}
      {activeTab === 'leaves' && (
        <div className="att-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
            <h3>Leave Requests</h3>
            <button className="att-btn att-btn-primary" onClick={() => setShowLeaveModal(true)}>
              <Plus size={16} /> New Leave Request
            </button>
          </div>

          <div className="att-table-wrap">
            <table className="att-table">
              <thead>
                <tr>
                  <th>Employee</th><th>Leave Type</th><th>Start Date</th><th>End Date</th><th>Total Days</th><th>Reason</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {leaves.length === 0 ? (
                  <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, opacity: 0.6 }}>No leave requests found.</td></tr>
                ) : (
                  leaves.map(l => (
                    <tr key={l.id}>
                      <td><strong>{l.employee?.fullName}</strong></td>
                      <td>{l.leaveType}</td>
                      <td>{l.startDate?.split('T')[0]}</td>
                      <td>{l.endDate?.split('T')[0]}</td>
                      <td>{l.totalDays}</td>
                      <td>{l.reason || '—'}</td>
                      <td><span className={`att-badge ${l.status}`}>{l.status}</span></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── MODAL: ADMIN ATTENDANCE ADJUSTMENT (WITH MANDATORY REASON) ── */}
      {showAdjustModal && (
        <div className="att-modal-overlay">
          <div className="att-modal" style={{ maxWidth: 480 }}>
            <div className="att-modal-header">
              <h3>Correct Attendance: {adjustTarget?.employee?.fullName}</h3>
              <button className="att-modal-close" onClick={() => setShowAdjustModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveAdjustment} className="att-modal-body">
              <div className="att-audit-notice">
                <ShieldCheck size={16} />
                <span>Attendance correction requires a mandatory reason. This adjustment is logged in the permanent audit trail.</span>
              </div>

              <div className="att-form-row">
                <label>Status</label>
                <select
                  className="att-select"
                  value={adjustForm.status}
                  onChange={e => setAdjustForm({ ...adjustForm, status: e.target.value })}
                >
                  {STATUS_LIST.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="att-form-row">
                  <label>Check In Time</label>
                  <input
                    type="time"
                    className="att-input"
                    value={adjustForm.checkIn}
                    onChange={e => setAdjustForm({ ...adjustForm, checkIn: e.target.value })}
                  />
                </div>
                <div className="att-form-row">
                  <label>Check Out Time</label>
                  <input
                    type="time"
                    className="att-input"
                    value={adjustForm.checkOut}
                    onChange={e => setAdjustForm({ ...adjustForm, checkOut: e.target.value })}
                  />
                </div>
              </div>

              <div className="att-form-row">
                <label><strong>Mandatory Reason for Correction *</strong></label>
                <textarea
                  className="att-input"
                  rows={2}
                  placeholder="e.g. Employee device GPS failed; verified presence at garage"
                  value={adjustForm.reason}
                  onChange={e => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                  required
                />
              </div>

              <div className="att-form-row">
                <label>Additional Notes (Optional)</label>
                <input
                  type="text"
                  className="att-input"
                  placeholder="Optional remarks"
                  value={adjustForm.remarks}
                  onChange={e => setAdjustForm({ ...adjustForm, remarks: e.target.value })}
                />
              </div>

              <div className="att-modal-footer">
                <button type="button" className="att-btn att-btn-outline" onClick={() => setShowAdjustModal(false)}>Cancel</button>
                <button type="submit" className="att-btn att-btn-primary" disabled={adjusting || !adjustForm.reason.trim()}>
                  {adjusting ? 'Saving Correction...' : 'Save & Log Correction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: REVIEW FLAGGED ATTENDANCE ── */}
      {showReviewModal && (
        <div className="att-modal-overlay">
          <div className="att-modal" style={{ maxWidth: 440 }}>
            <div className="att-modal-header">
              <h3>Review Flagged Attendance</h3>
              <button className="att-modal-close" onClick={() => setShowReviewModal(false)}>✕</button>
            </div>
            <div className="att-modal-body">
              <div className="att-review-summary-card">
                <div><strong>Employee:</strong> {reviewTarget?.employee?.fullName}</div>
                <div><strong>Flag Reason:</strong> {reviewTarget?.attendance?.flagReason || 'Recorded outside geofence boundary'}</div>
                <div><strong>GPS Distance:</strong> {reviewTarget?.attendance?.clockInDistance}m from garage pin</div>
                <div><strong>Face Biometrics:</strong> {reviewTarget?.attendance?.clockInFaceVerified ? 'Verified ✓' : 'Unverified'}</div>
              </div>

              <div className="att-form-row" style={{ marginTop: 14 }}>
                <label>Review Notes (Optional)</label>
                <textarea
                  className="att-input"
                  rows={2}
                  placeholder="e.g. Approved due to off-site vehicle recovery assignment"
                  value={reviewNotes}
                  onChange={e => setReviewNotes(e.target.value)}
                />
              </div>

              <div className="att-modal-footer" style={{ gap: 10, marginTop: 16 }}>
                <button
                  type="button"
                  className="att-btn att-btn-outline"
                  onClick={() => setShowReviewModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="att-btn att-btn-danger"
                  onClick={() => handleReviewAction('rejected')}
                  disabled={reviewing}
                >
                  Reject Attempt
                </button>
                <button
                  type="button"
                  className="att-btn att-btn-primary"
                  onClick={() => handleReviewAction('verified')}
                  disabled={reviewing}
                >
                  Approve Attendance
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: LEAVE REQUEST ── */}
      {showLeaveModal && (
        <div className="att-modal-overlay">
          <div className="att-modal" style={{ maxWidth: 440 }}>
            <div className="att-modal-header">
              <h3>Submit Leave Request</h3>
              <button className="att-modal-close" onClick={() => setShowLeaveModal(false)}>✕</button>
            </div>
            <div className="att-modal-body">
              <div className="att-form-row">
                <label>Employee</label>
                <select className="att-select" value={leaveForm.employeeId} onChange={e => setLeaveForm(f => ({ ...f, employeeId: e.target.value }))}>
                  <option value="">Select Employee</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{e.fullName}</option>)}
                </select>
              </div>
              <div className="att-form-row">
                <label>Leave Type</label>
                <select className="att-select" value={leaveForm.leaveType} onChange={e => setLeaveForm(f => ({ ...f, leaveType: e.target.value }))}>
                  {['Annual', 'Sick', 'Emergency', 'Unpaid'].map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="att-form-row"><label>Start Date</label><input type="date" className="att-input" value={leaveForm.startDate} onChange={e => setLeaveForm(f => ({ ...f, startDate: e.target.value }))} /></div>
              <div className="att-form-row"><label>End Date</label><input type="date" className="att-input" value={leaveForm.endDate} onChange={e => setLeaveForm(f => ({ ...f, endDate: e.target.value }))} /></div>
              <div className="att-form-row"><label>Reason</label><input className="att-input" placeholder="Optional reason..." value={leaveForm.reason} onChange={e => setLeaveForm(f => ({ ...f, reason: e.target.value }))} /></div>
            </div>
            <div className="att-modal-footer">
              <button className="att-btn att-btn-outline" onClick={() => setShowLeaveModal(false)}>Cancel</button>
              <button className="att-btn att-btn-primary" disabled={saving || !leaveForm.employeeId || !leaveForm.startDate || !leaveForm.endDate} onClick={async () => {
                setSaving(true);
                try {
                  await api.createLeaveRequest(leaveForm);
                  showToast('Leave request submitted', 'success');
                  setShowLeaveModal(false);
                  load(true);
                } catch (err) { showToast(err.message, 'error'); } finally { setSaving(false); }
              }}>{saving ? 'Submitting...' : 'Submit Request'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
