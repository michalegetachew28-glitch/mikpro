import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { detectFace, captureFrameSnapshot } from '../utils/faceRecognition';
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
import AttendanceHistory from './AttendanceHistory';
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

  const isStaffOnly = !['admin', 'manager', 'coder', 'hr'].includes((currentUser?.role || '').toLowerCase());
  const isAdminRole = ['admin', 'coder', 'superadmin'].includes((currentUser?.role || '').toLowerCase());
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

  const dirtyCount = useMemo(
    () => Object.values(draftAttendances).filter(d => d?.isDirty && d?.status).length,
    [draftAttendances]
  );

  const handleSaveManualCards = async () => {
    const entries = Object.entries(draftAttendances).filter(([, d]) => d?.isDirty && d?.status);
    if (entries.length === 0) {
      showToast(t('Please select a status on at least one card before saving.'), 'warning');
      return;
    }
    setSavingDaily(true);
    try {
      const payload = entries.map(([employeeId, d]) => ({
        employeeId,
        attendanceDate: markDate,
        status: d.status,
        checkIn: d.checkIn ? `${markDate}T${d.checkIn}:00.000Z` : null,
        checkOut: d.checkOut ? `${markDate}T${d.checkOut}:00.000Z` : null,
        remarks: d.remarks || 'Manual card attendance'
      }));
      const res = await api.bulkAttendance(payload);
      showToast(res?.message || `${t('Saved attendance for')} ${entries.length} ${t('employees!')}`, 'success');
      setDraftAttendances({});
      await Promise.all([loadLiveData(liveDate), load(true)]);
    } catch (err) {
      showToast(`${t('Failed to save attendance')}: ${err.message}`, 'error');
    } finally {
      setSavingDaily(false);
    }
  };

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

  // Admin Face Registration & Approval Modals
  const [faceReviewTarget, setFaceReviewTarget] = useState(null);
  const [faceRejectReason, setFaceRejectReason] = useState('');
  const [faceActionLoading, setFaceActionLoading] = useState(false);
  const [adminEnrollTarget, setAdminEnrollTarget] = useState(null);
  const [adminEnrollCamActive, setAdminEnrollCamActive] = useState(false);
  const [adminEnrollSaving, setAdminEnrollSaving] = useState(false);
  const adminEnrollVideoRef = useRef(null);
  const adminEnrollStreamRef = useRef(null);

  const stopAdminEnrollCamera = useCallback(() => {
    if (adminEnrollStreamRef.current) {
      adminEnrollStreamRef.current.getTracks().forEach(tr => tr.stop());
      adminEnrollStreamRef.current = null;
    }
    if (adminEnrollVideoRef.current && adminEnrollVideoRef.current.srcObject) {
      adminEnrollVideoRef.current.srcObject.getTracks().forEach(tr => tr.stop());
      adminEnrollVideoRef.current.srcObject = null;
    }
    setAdminEnrollCamActive(false);
  }, []);

  const openAdminFaceEnroll = async (emp) => {
    setAdminEnrollTarget(emp);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 480, facingMode: 'user' } });
      adminEnrollStreamRef.current = stream;
      setAdminEnrollCamActive(true);
    } catch (err) {
      showToast(`${t('Cannot access camera')}: ${err.message}`, 'error');
    }
  };

  useEffect(() => {
    if (adminEnrollTarget && adminEnrollCamActive && adminEnrollVideoRef.current && adminEnrollStreamRef.current) {
      adminEnrollVideoRef.current.srcObject = adminEnrollStreamRef.current;
      adminEnrollVideoRef.current.play().catch(() => {});
    }
  }, [adminEnrollTarget, adminEnrollCamActive]);

  useEffect(() => {
    return () => stopAdminEnrollCamera();
  }, [stopAdminEnrollCamera]);

  const handleAdminSaveFace = async () => {
    if (!adminEnrollVideoRef.current || !adminEnrollTarget || adminEnrollSaving) return;
    setAdminEnrollSaving(true);
    try {
      const detection = await detectFace(adminEnrollVideoRef.current);
      if (!detection) {
        showToast(t('No clear face detected. Ensure good lighting and face the camera.'), 'error');
        setAdminEnrollSaving(false);
        return;
      }
      const descriptorArr = Array.from(detection.descriptor);
      const photo = captureFrameSnapshot(adminEnrollVideoRef.current, 320);
      const res = await api.enrollFaceBiometrics({
        employeeId: adminEnrollTarget.id,
        descriptor: descriptorArr,
        photoUrl: photo,
        reason: 'Admin biometric face registration'
      });
      showToast(res?.message || t('Face registered and approved!'), 'success');
      stopAdminEnrollCamera();
      setAdminEnrollTarget(null);
      await loadLiveData(liveDate);
    } catch (err) {
      showToast(`${t('Face registration failed')}: ${err.message}`, 'error');
    } finally {
      setAdminEnrollSaving(false);
    }
  };

  const handleFaceApprovalAction = async (action) => {
    if (!faceReviewTarget || faceActionLoading) return;
    setFaceActionLoading(true);
    try {
      const res = await api.reviewFaceEnrollment(faceReviewTarget.id, {
        action,
        reason: faceRejectReason.trim() || undefined
      });
      showToast(res?.message || (action === 'approve' ? t('Face approved!') : t('Face rejected.')), 'success');
      setFaceReviewTarget(null);
      setFaceRejectReason('');
      await loadLiveData(liveDate);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setFaceActionLoading(false);
    }
  };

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
            <h1 className="attendance-title">{t('Biometric & GPS Attendance')}</h1>
            <span className="att-tag-pro">{t('ENTERPRISE')}</span>
          </div>
          <p className="attendance-sub">{t('Real-time Face Recognition, GPS Geofencing, and Audit-Compliant Shift Management.')}</p>
        </div>

        <div className="att-header-actions">
          <a
            href="/settings#attendance-location"
            className="att-btn att-btn-outline"
            title={t('Configure garage location & geofence radius on interactive map')}
          >
            <MapPin size={16} />
            <span>{t('Garage Location & Geofence')}</span>
          </a>

          <button className="att-btn att-btn-outline" onClick={() => loadLiveData(liveDate)} disabled={liveLoading}>
            <RefreshCw size={16} className={liveLoading ? 'att-spin' : ''} />
            <span>{t('Refresh')}</span>
          </button>

          <button className="att-btn att-btn-outline" onClick={handleSyncStaff} disabled={syncingStaff}>
            {syncingStaff ? t('Syncing...') : `⟳ ${t('Sync Staff')}`}
          </button>

          <button className="att-btn att-btn-secondary" onClick={exportCSV}>
            <Download size={16} />
            <span>{t('Export CSV')}</span>
          </button>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="att-tabs">
        <button
          className={`att-tab ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => setActiveTab('live')}
        >
          <BarChart2 size={16} /> {t('Live Dashboard')}
        </button>

        <button
          className={`att-tab ${activeTab === 'map' ? 'active' : ''}`}
          onClick={() => setActiveTab('map')}
        >
          <Compass size={16} /> {t('Attendance Map')}
        </button>

        {!isAdminRole && (
          <button
            className={`att-tab ${activeTab === 'portal' ? 'active' : ''}`}
            onClick={() => setActiveTab('portal')}
          >
            <Camera size={16} /> {t('Staff Clock In / Portal')}
          </button>
        )}

        <button
          className={`att-tab ${activeTab === 'records' ? 'active' : ''}`}
          onClick={() => setActiveTab('records')}
        >
          <Clock size={16} /> {t('Historical Records')}
        </button>

        <button
          className={`att-tab ${activeTab === 'mark' ? 'active' : ''}`}
          onClick={() => setActiveTab('mark')}
        >
          <CheckCircle size={16} /> {t('Manual Cards')}
        </button>

        <button
          className={`att-tab ${activeTab === 'leaves' ? 'active' : ''}`}
          onClick={() => setActiveTab('leaves')}
        >
          <CalendarCheck size={16} /> {t('Leave Requests')}
        </button>
      </div>

      {/* ── 1. LIVE DASHBOARD TAB ── */}
      {activeTab === 'live' && (
        <div className="att-tab-content">
          {/* 7 Counter Stat Cards */}
          <div className="att-stats-row-7">
            <div className="att-stat-metric total">
              <div className="metric-val">{liveLoading && stats.total == null ? '—' : (stats.total ?? 0)}</div>
              <div className="metric-label">{t('Total Employees')}</div>
            </div>
            <div className="att-stat-metric present">
              <div className="metric-val">{liveLoading && stats.present == null ? '—' : (stats.present ?? 0)}</div>
              <div className="metric-label">{t('Present')}</div>
            </div>
            <div className="att-stat-metric absent">
              <div className="metric-val">{liveLoading && stats.absent == null ? '—' : (stats.absent ?? 0)}</div>
              <div className="metric-label">{t('Absent')}</div>
            </div>
            <div className="att-stat-metric late">
              <div className="metric-val">{liveLoading && stats.late == null ? '—' : (stats.late ?? 0)}</div>
              <div className="metric-label">{t('Late')}</div>
            </div>
            <div className="att-stat-metric working">
              <div className="metric-val">{liveLoading && stats.currentlyWorking == null ? '—' : (stats.currentlyWorking ?? 0)}</div>
              <div className="metric-label">{t('Working Now')}</div>
            </div>
            <div className="att-stat-metric clockedout">
              <div className="metric-val">{liveLoading && stats.clockedOut == null ? '—' : (stats.clockedOut ?? 0)}</div>
              <div className="metric-label">{t('Clocked Out')}</div>
            </div>
            <div className="att-stat-metric pending">
              <div className="metric-val">{liveLoading && stats.pendingReviews == null ? '—' : (stats.pendingReviews ?? 0)}</div>
              <div className="metric-label">{t('Pending Reviews')}</div>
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
                  placeholder={t('Search staff name or ID...')}
                  value={liveSearch}
                  onChange={(e) => setLiveSearch(e.target.value)}
                />
              </div>

              <select
                className="att-select"
                value={liveDeptFilter}
                onChange={(e) => setLiveDeptFilter(e.target.value)}
              >
                <option value="">{t('All Roles / Depts')}</option>
                {Array.from(new Set((liveData.employees || []).map(i => i.employee?.department).filter(Boolean))).map(d => (
                  <option key={d} value={d}>{t(d)}</option>
                ))}
              </select>

              <select
                className="att-select"
                value={liveStatusFilter}
                onChange={(e) => setLiveStatusFilter(e.target.value)}
              >
                <option value="">{t('All Statuses')}</option>
                <option value="Present">{t('Present')}</option>
                <option value="Absent">{t('Absent')}</option>
                <option value="Working">{t('Working Now')}</option>
                <option value="Late">{t('Late Arrivals')}</option>
                <option value="Pending">{t('Pending Review')}</option>
              </select>
            </div>
          </div>

          {/* Live Employees Table */}
          <div className="att-table-wrap">
            <table className="att-table">
              <thead>
                <tr>
                  <th>{t('Employee')}</th>
                  <th>{t('Department')}</th>
                  <th>{t('Attendance Status')}</th>
                  <th>{t('Clock In')}</th>
                  <th>{t('Clock Out')}</th>
                  <th>{t('GPS Distance')}</th>
                  <th>{t('Face Biometrics')}</th>
                  <th>{t('Review Status')}</th>
                  <th style={{ textAlign: 'right' }}>{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {liveLoading ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 40 }}>
                      <RefreshCw className="att-spin" size={24} style={{ display: 'inline-block' }} />
                      <div style={{ marginTop: 8, color: 'var(--text-secondary)' }}>{t('Loading real-time attendance...')}</div>
                    </td>
                  </tr>
                ) : filteredLiveEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 40, color: 'var(--text-secondary)' }}>
                      {t('No employee attendance records match the selected filters for')} {liveDate}.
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
                          <span className="att-dept-tag">{t(emp.department || 'Staff')}</span>
                        </td>

                        <td>
                          <span className={`att-status-badge ${item.status.toLowerCase().replace(' ', '-')}`}>
                            {item.isWorking ? `● ${t('Working Now')}` : t(item.status)}
                          </span>
                        </td>

                        <td>
                          {a?.checkIn ? (
                            <div className="att-time-cell">
                              <strong>{new Date(a.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                              {a.lateMinutes > 0 && (
                                <span className="att-late-badge">+{a.lateMinutes}{t('m late')}</span>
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
                              <small>{a.workingHours} {t('hrs')}</small>
                            </div>
                          ) : a?.checkIn ? (
                            <span className="att-live-dot">● {t('In Progress')}</span>
                          ) : (
                            <span className="att-dim">—</span>
                          )}
                        </td>

                        <td>
                          {a?.clockInDistance !== null && a?.clockInDistance !== undefined ? (
                            <div className="att-gps-cell">
                              <span className={`att-gps-pill ${isInside ? 'inside' : 'outside'}`}>
                                <MapPin size={12} />
                                {a.clockInDistance}m {isInside ? t('Inside') : t('Outside')}
                              </span>
                              {a.clockInAccuracy && (
                                <small>±{a.clockInAccuracy}m</small>
                              )}
                            </div>
                          ) : (
                            <span className="att-dim">{t('No GPS')}</span>
                          )}
                        </td>

                        <td>
                          {a?.clockInFaceVerified ? (
                            <span className="att-face-verified">
                              <ShieldCheck size={14} /> {t('Verified')}
                            </span>
                          ) : emp.faceEnrolled ? (
                            <span className="att-face-enrolled">{t('Enrolled')}</span>
                          ) : emp.faceStatus === 'pending_approval' ? (
                            <span className="att-review-pending">{t('Pending Approval')}</span>
                          ) : emp.faceStatus === 'rejected' ? (
                            <span className="att-review-rejected">{t('Rejected')}</span>
                          ) : (
                            <span className="att-face-missing">{t('Not Enrolled')}</span>
                          )}
                        </td>

                        <td>
                          {a?.verificationStatus === 'pending_review' ? (
                            <span className="att-review-pending">{t('Pending Review')}</span>
                          ) : a?.verificationStatus === 'rejected' ? (
                            <span className="att-review-rejected">{t('Rejected')}</span>
                          ) : a ? (
                            <span className="att-review-ok">{t('Verified')} ✓</span>
                          ) : (
                            <span className="att-dim">—</span>
                          )}
                        </td>

                        <td style={{ textAlign: 'right' }}>
                          <div className="att-row-actions">
                            {isAdminRole && emp.faceStatus === 'pending_approval' && (
                              <button
                                type="button"
                                className="att-btn-action review"
                                onClick={() => { setFaceReviewTarget(emp); setFaceRejectReason(''); }}
                                title={t('View and approve employee face registration')}
                              >
                                <Eye size={13} /> {t('Approve Face')}
                              </button>
                            )}
                            {isAdminRole && (
                              <button
                                type="button"
                                className="att-btn-action adjust"
                                onClick={() => openAdminFaceEnroll(emp)}
                                title={t('Register or update face biometrics for this employee')}
                              >
                                <Camera size={13} /> {emp.faceEnrolled ? t('Update Face') : t('Register Face')}
                              </button>
                            )}
                            {a?.verificationStatus === 'pending_review' && (
                              <button
                                type="button"
                                className="att-btn-action review"
                                onClick={() => openReviewModal(a, emp)}
                                title={t('Review flagged attendance attempt')}
                              >
                                {t('Review')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="att-btn-action adjust"
                              onClick={() => openAdjustModal(a, emp)}
                              title={t('Audit-compliant manual adjustment')}
                            >
                              <Edit2 size={13} /> {t('Correct')}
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

      {/* ── 3. STAFF CLOCK IN / PORTAL TAB (Excluded for Admin) ── */}
      {activeTab === 'portal' && !isAdminRole && (
        <div className="att-tab-content">
          <StaffAttendancePortal
            onRefreshAdminData={() => loadLiveData(liveDate)}
          />
        </div>
      )}

      {/* ── 4. HISTORICAL RECORDS TAB ── */}
      {activeTab === 'records' && (
        <div className="att-tab-content">
          <AttendanceHistory />
        </div>
      )}

      {/* ── 5. MANUAL CARDS TAB ── */}
      {activeTab === 'mark' && (
        <div className="att-section">
          <div className="att-filters" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 600 }}>{t('Select Date')}:</span>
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button className="att-btn att-btn-outline" onClick={() => load(true)} disabled={savingDaily}>
                <RefreshCw size={15} /> {t('Sync Cards')}
              </button>
              <button
                type="button"
                className="att-btn att-btn-primary"
                onClick={handleSaveManualCards}
                disabled={savingDaily || dirtyCount === 0}
              >
                <Check size={15} />
                <span>
                  {savingDaily
                    ? t('Saving...')
                    : `${t('Save Attendance')}${dirtyCount > 0 ? ` (${dirtyCount})` : ''}`}
                </span>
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
                      <span>{emp.employeeNumber} · {t(emp.department)}</span>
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
                          {t(s)}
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
            <h3>{t('Leave Requests')}</h3>
            <button className="att-btn att-btn-primary" onClick={() => setShowLeaveModal(true)}>
              <Plus size={16} /> {t('New Leave Request')}
            </button>
          </div>

          <div className="att-table-wrap">
            <table className="att-table">
              <thead>
                <tr>
                  <th>{t('Employee')}</th><th>{t('Leave Type')}</th><th>{t('Start Date')}</th><th>{t('End Date')}</th><th>{t('Total Days')}</th><th>{t('Reason')}</th><th>{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {leaves.length === 0 ? (
                  <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, opacity: 0.6 }}>{t('No leave requests found.')}</td></tr>
                ) : (
                  leaves.map(l => (
                    <tr key={l.id}>
                      <td><strong>{l.employee?.fullName}</strong></td>
                      <td>{t(l.leaveType)}</td>
                      <td>{l.startDate?.split('T')[0]}</td>
                      <td>{l.endDate?.split('T')[0]}</td>
                      <td>{l.totalDays}</td>
                      <td>{l.reason || '—'}</td>
                      <td><span className={`att-badge ${l.status}`}>{t(l.status)}</span></td>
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
              <h3>{t('Correct Attendance')}: {adjustTarget?.employee?.fullName}</h3>
              <button className="att-modal-close" onClick={() => setShowAdjustModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveAdjustment} className="att-modal-body">
              <div className="att-audit-notice">
                <ShieldCheck size={16} />
                <span>{t('Attendance correction requires a mandatory reason. This adjustment is logged in the permanent audit trail.')}</span>
              </div>

              <div className="att-form-row">
                <label>{t('Status')}</label>
                <select
                  className="att-select"
                  value={adjustForm.status}
                  onChange={e => setAdjustForm({ ...adjustForm, status: e.target.value })}
                >
                  {STATUS_LIST.map(s => <option key={s} value={s}>{t(s)}</option>)}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="att-form-row">
                  <label>{t('Check In Time')}</label>
                  <input
                    type="time"
                    className="att-input"
                    value={adjustForm.checkIn}
                    onChange={e => setAdjustForm({ ...adjustForm, checkIn: e.target.value })}
                  />
                </div>
                <div className="att-form-row">
                  <label>{t('Check Out Time')}</label>
                  <input
                    type="time"
                    className="att-input"
                    value={adjustForm.checkOut}
                    onChange={e => setAdjustForm({ ...adjustForm, checkOut: e.target.value })}
                  />
                </div>
              </div>

              <div className="att-form-row">
                <label><strong>{t('Mandatory Reason for Correction *')}</strong></label>
                <textarea
                  className="att-input"
                  rows={2}
                  placeholder={t('e.g. Employee device GPS failed; verified presence at garage')}
                  value={adjustForm.reason}
                  onChange={e => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                  required
                />
              </div>

              <div className="att-form-row">
                <label>{t('Additional Notes (Optional)')}</label>
                <input
                  type="text"
                  className="att-input"
                  placeholder={t('Optional remarks')}
                  value={adjustForm.remarks}
                  onChange={e => setAdjustForm({ ...adjustForm, remarks: e.target.value })}
                />
              </div>

              <div className="att-modal-footer">
                <button type="button" className="att-btn att-btn-outline" onClick={() => setShowAdjustModal(false)}>{t('Cancel')}</button>
                <button type="submit" className="att-btn att-btn-primary" disabled={adjusting || !adjustForm.reason.trim()}>
                  {adjusting ? t('Saving Correction...') : t('Save & Log Correction')}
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
              <h3>{t('Review Flagged Attendance')}</h3>
              <button className="att-modal-close" onClick={() => setShowReviewModal(false)}>✕</button>
            </div>
            <div className="att-modal-body">
              <div className="att-review-summary-card">
                <div><strong>{t('Employee')}:</strong> {reviewTarget?.employee?.fullName}</div>
                <div><strong>{t('Flag Reason')}:</strong> {reviewTarget?.attendance?.flagReason || t('Recorded outside geofence boundary')}</div>
                <div><strong>{t('GPS Distance')}:</strong> {reviewTarget?.attendance?.clockInDistance}m {t('from garage pin')}</div>
                <div><strong>{t('Face Biometrics')}:</strong> {reviewTarget?.attendance?.clockInFaceVerified ? `${t('Verified')} ✓` : t('Unverified')}</div>
              </div>

              <div className="att-form-row" style={{ marginTop: 14 }}>
                <label>{t('Review Notes (Optional)')}</label>
                <textarea
                  className="att-input"
                  rows={2}
                  placeholder={t('e.g. Approved due to off-site vehicle recovery assignment')}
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
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  className="att-btn att-btn-danger"
                  onClick={() => handleReviewAction('rejected')}
                  disabled={reviewing}
                >
                  {t('Reject Attempt')}
                </button>
                <button
                  type="button"
                  className="att-btn att-btn-primary"
                  onClick={() => handleReviewAction('verified')}
                  disabled={reviewing}
                >
                  {t('Approve Attendance')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: ADMIN FACE REVIEW & APPROVAL ── */}
      {faceReviewTarget && (
        <div className="att-modal-overlay" onClick={() => setFaceReviewTarget(null)}>
          <div className="att-modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="att-modal-header">
              <h3>{t('Review Employee Face Registration')}</h3>
              <button className="att-modal-close" onClick={() => setFaceReviewTarget(null)}>✕</button>
            </div>
            <div className="att-modal-body" style={{ textAlign: 'center' }}>
              {faceReviewTarget.facePhoto ? (
                <img
                  src={faceReviewTarget.facePhoto}
                  alt={faceReviewTarget.fullName}
                  style={{ width: 180, height: 180, borderRadius: '50%', objectFit: 'cover', border: '3px solid #f59e0b', marginBottom: 14 }}
                />
              ) : (
                <div style={{ padding: 24, border: '1px dashed var(--border)', borderRadius: 12, marginBottom: 14 }}>
                  {t('No face preview photo available.')}
                </div>
              )}
              <h4 style={{ margin: '0 0 4px' }}>{faceReviewTarget.fullName}</h4>
              <p style={{ margin: '0 0 14px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                {faceReviewTarget.employeeNumber} • {faceReviewTarget.department}
              </p>
              <div className="att-form-row" style={{ textAlign: 'left' }}>
                <label>{t('Rejection Reason (if rejecting)')}</label>
                <input
                  className="att-input"
                  placeholder={t('e.g., Blurry photo, poor lighting, wrong person...')}
                  value={faceRejectReason}
                  onChange={e => setFaceRejectReason(e.target.value)}
                />
              </div>
            </div>
            <div className="att-modal-footer">
              <button
                type="button"
                className="att-btn att-btn-danger"
                onClick={() => handleFaceApprovalAction('reject')}
                disabled={faceActionLoading}
              >
                {t('Reject')}
              </button>
              <button
                type="button"
                className="att-btn att-btn-primary"
                onClick={() => handleFaceApprovalAction('approve')}
                disabled={faceActionLoading}
              >
                {faceActionLoading ? t('Saving...') : t('Approve Face')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: ADMIN DIRECT FACE REGISTRATION ── */}
      {adminEnrollTarget && (
        <div className="att-modal-overlay" onClick={() => { stopAdminEnrollCamera(); setAdminEnrollTarget(null); }}>
          <div className="att-modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="att-modal-header">
              <h3>{t('Register Face')}: {adminEnrollTarget.fullName}</h3>
              <button className="att-modal-close" onClick={() => { stopAdminEnrollCamera(); setAdminEnrollTarget(null); }}>✕</button>
            </div>
            <div className="att-modal-body" style={{ textAlign: 'center' }}>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
                {t('Position the employee face in the camera frame. Admin registrations are activated immediately.')}
              </p>
              <div style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', background: '#0f172a', aspectRatio: '1 / 1', maxHeight: 320, margin: '0 auto' }}>
                <video
                  ref={adminEnrollVideoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>
            </div>
            <div className="att-modal-footer">
              <button
                type="button"
                className="att-btn att-btn-outline"
                onClick={() => { stopAdminEnrollCamera(); setAdminEnrollTarget(null); }}
                disabled={adminEnrollSaving}
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                className="att-btn att-btn-primary"
                onClick={handleAdminSaveFace}
                disabled={!adminEnrollCamActive || adminEnrollSaving}
              >
                <Camera size={15} />
                <span>{adminEnrollSaving ? t('Saving...') : t('Capture & Activate Face')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: LEAVE REQUEST ── */}
      {showLeaveModal && (
        <div className="att-modal-overlay">
          <div className="att-modal" style={{ maxWidth: 440 }}>
            <div className="att-modal-header">
              <h3>{t('Submit Leave Request')}</h3>
              <button className="att-modal-close" onClick={() => setShowLeaveModal(false)}>✕</button>
            </div>
            <div className="att-modal-body">
              <div className="att-form-row">
                <label>{t('Employee')}</label>
                <select className="att-select" value={leaveForm.employeeId} onChange={e => setLeaveForm(f => ({ ...f, employeeId: e.target.value }))}>
                  <option value="">{t('Select Employee')}</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{e.fullName}</option>)}
                </select>
              </div>
              <div className="att-form-row">
                <label>{t('Leave Type')}</label>
                <select className="att-select" value={leaveForm.leaveType} onChange={e => setLeaveForm(f => ({ ...f, leaveType: e.target.value }))}>
                  {['Annual', 'Sick', 'Emergency', 'Unpaid'].map(lt => <option key={lt} value={lt}>{t(lt)}</option>)}
                </select>
              </div>
              <div className="att-form-row"><label>{t('Start Date')}</label><input type="date" className="att-input" value={leaveForm.startDate} onChange={e => setLeaveForm(f => ({ ...f, startDate: e.target.value }))} /></div>
              <div className="att-form-row"><label>{t('End Date')}</label><input type="date" className="att-input" value={leaveForm.endDate} onChange={e => setLeaveForm(f => ({ ...f, endDate: e.target.value }))} /></div>
              <div className="att-form-row"><label>{t('Reason')}</label><input className="att-input" placeholder={t('Optional reason...')} value={leaveForm.reason} onChange={e => setLeaveForm(f => ({ ...f, reason: e.target.value }))} /></div>
            </div>
            <div className="att-modal-footer">
              <button className="att-btn att-btn-outline" onClick={() => setShowLeaveModal(false)}>{t('Cancel')}</button>
              <button className="att-btn att-btn-primary" disabled={saving || !leaveForm.employeeId || !leaveForm.startDate || !leaveForm.endDate} onClick={async () => {
                setSaving(true);
                try {
                  await api.createLeaveRequest(leaveForm);
                  showToast(t('Leave request submitted'), 'success');
                  setShowLeaveModal(false);
                  load(true);
                } catch (err) { showToast(err.message, 'error'); } finally { setSaving(false); }
              }}>{saving ? t('Submitting...') : t('Submit Request')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
