// Normalize API_BASE URL so it always ends cleanly with /api (without double slashes)
const getApiBase = () => {
  let url = (import.meta.env.VITE_API_URL || '').trim();
  if (!url) {
    if (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return `${window.location.protocol}//${window.location.hostname}:5000/api`;
    }
    return 'http://localhost:5000/api';
  }
  // Remove trailing slash
  url = url.replace(/\/+$/, '');
  // If the user provided backend host without /api suffix, append /api
  if (!url.endsWith('/api')) {
    url = `${url}/api`;
  }
  return url;
};

const API_BASE = getApiBase();
const BACKEND_ORIGIN = API_BASE.replace(/\/api\/?$/, '');

export const resolveMediaUrl = (url) => {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith('/')) return `${BACKEND_ORIGIN}${url}`;
  return `${BACKEND_ORIGIN}/${url}`;
};

const getToken = () => localStorage.getItem('garage_token');
const getActiveGarageId = () => localStorage.getItem('garage_active_id');

let activeRequests = 0;
let onRequestStart = null;
let onRequestEnd = null;

const request = async (method, path, body = null, options = {}) => {
  const isBackground = options.silent || (method === 'GET' && !options.showLoader);
  if (!isBackground) {
    activeRequests++;
    if (onRequestStart) onRequestStart(activeRequests);
  }

  try {
    const token = getToken();
    const activeGarageId = getActiveGarageId();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (activeGarageId) headers['X-Garage-Id'] = activeGarageId;

    // Support an external AbortController signal (e.g., for fast-timeout init validation).
    // If provided, we still set our own internal timeout but link both signals together.
    const internalController = new AbortController();
    const timeoutMs = options.timeout || 45000;
    const timeoutId = setTimeout(() => internalController.abort(), timeoutMs);

    // If caller passed their own signal, abort us when it fires too
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timeoutId);
        throw new Error('Request timed out. Please check your connection and try again.');
      }
      options.signal.addEventListener('abort', () => internalController.abort(), { once: true });
    }

    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: internalController.signal
      });
    } catch (fetchErr) {
      if (fetchErr?.name === 'AbortError' || internalController.signal.aborted) {
        const err = new Error('Request timed out. Please check your connection and try again.');
        err.name = 'AbortError';
        throw err;
      }
      throw fetchErr;
    } finally {
      clearTimeout(timeoutId);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      if (text.trim().startsWith('<')) {
        throw new Error(`API Configuration Error: Received HTML instead of JSON from ${API_BASE}${path}. Please verify VITE_API_URL in your deployment settings.`);
      }
      throw new Error(text || 'Invalid server response');
    }

    const data = await res.json();
    if (res.status === 503 && data?.maintenanceMode && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mechpro:maintenance', { detail: data }));
    }
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  } finally {
    if (!isBackground) {
      activeRequests--;
      if (onRequestEnd) onRequestEnd(activeRequests);
    }
  }
};

export const api = {
  registerLoadingHandlers: (startCb, endCb) => {
    onRequestStart = startCb;
    onRequestEnd = endCb;
  },
  // MULTI-GARAGE MEMBERSHIPS & SWITCHING
  getMyGarages: () => request('GET', '/garages/my', null, { silent: true }),
  switchGarage: (garageId) => request('POST', '/garages/switch', { garageId }),
  registerNewGarage: (data) => request('POST', '/garages/register', data),
  joinGarage: (data) => request('POST', '/garages/join', data),
  leaveGarage: (garageId) => request('POST', `/garages/${garageId}/leave`),
  respondToGarageInvite: (inviteId, action) => request('POST', `/garages/invites/${inviteId}/respond`, { action }),
  getGarageRequests: (garageId) => request('GET', `/garages/${garageId}/requests`),
  createGarageInvite: (garageId, data) => request('POST', `/garages/${garageId}/invites`, data),
  handleGarageRequest: (garageId, membershipId, data) => request('PATCH', `/garages/${garageId}/requests/${membershipId}`, data),
  removeGarageMember: (garageId, userId) => request('DELETE', `/garages/${garageId}/members/${userId}`),

  // AUTH
  register: (payload) => request('POST', '/auth/register', payload, { silent: true }),
  login: (payload) => request('POST', '/auth/login', payload, { silent: true }),
  getMe: (opts = {}) => request('GET', '/auth/me', null, { silent: true, timeout: 8000, ...opts }),
  getActiveGarages: () => request('GET', '/auth/garages'),

  // SUBSCRIPTIONS
  getMySubscription: () => request('GET', '/subscriptions/my', null, { silent: true, timeout: 8000 }),
  submitPayment: (payload) => request('POST', '/subscriptions/submit', payload),

  // SETTINGS (platform plans, bank accounts & platform controls)
  getSettings: () => request('GET', '/settings', null, { silent: true, timeout: 8000 }),
  updateSettings: (data) => request('PATCH', '/settings', data),
  updatePlatformControls: (data) => request('PATCH', '/settings/platform-controls', data),

  // NOTIFICATIONS (centralized database-backed notifications)
  getPlatformNotifications: (limit = 40) => request('GET', `/notifications?limit=${limit}`, null, { silent: true }),
  markPlatformNotificationRead: (id) => request('PATCH', `/notifications/${id}/read`, null, { silent: true }),
  markAllPlatformNotificationsRead: () => request('PATCH', '/notifications/read-all', null, { silent: true }),
  deletePlatformNotification: (id) => request('DELETE', `/notifications/${id}`, null, { silent: true }),

  // GARAGE PROFILE (admin)
  getGarageProfile: () => request('GET', '/settings/garage'),
  updateGarageProfile: (data) => request('PATCH', '/settings/garage', data),

  // SUPER ADMIN
  getAllPaymentRequests: () => request('GET', '/super-admin/payment-requests'),
  approvePayment: (id) => request('PATCH', `/super-admin/payment-requests/${id}/approve`),
  rejectPayment: (id, rejectionReason) => request('PATCH', `/super-admin/payment-requests/${id}/reject`, { rejectionReason }),
  getAllUsers: () => request('GET', '/super-admin/users'),
  suspendUser: (id) => request('PATCH', `/super-admin/users/${id}/suspend`),
  reinstateUser: (id) => request('PATCH', `/super-admin/users/${id}/reinstate`),
  getClients: () => request('GET', '/super-admin/clients'),
  getPlatformStats: () => request('GET', '/super-admin/platform-stats'),
  grantUnlimited: (id) => request('PATCH', `/super-admin/users/${id}/grant-unlimited`),
  revokeUnlimited: (id) => request('PATCH', `/super-admin/users/${id}/revoke-unlimited`),
  deleteClient: (garageId, permanent = false) =>
    request('DELETE', `/super-admin/clients/${garageId}${permanent ? '?permanent=true&confirm=PERMANENTLY_DELETE' : ''}`),
  restoreClient: (garageId) => request('PATCH', `/super-admin/clients/${garageId}/restore`),
  updateClientGarage: (garageId, data) => request('PATCH', `/super-admin/clients/${garageId}`, data),
  updateClientStatus: (garageId, status, reason) => request('PATCH', `/super-admin/clients/${garageId}/status`, { status, reason }),
  getClientActivity: (garageId) => request('GET', `/super-admin/clients/${garageId}/activity`),
  getPlatformAuditLogs: () => request('GET', '/super-admin/audit-logs'),
  sendPlatformBroadcast: (data) => request('POST', '/super-admin/broadcast', data),
  platformPurge: () => request('DELETE', '/super-admin/platform-purge'),

  // CORE DATA (per garage)
  getVehicles: () => request('GET', '/vehicles'),
  createVehicle: (data) => request('POST', '/vehicles', data),
  updateVehicle: (id, data) => request('PUT', `/vehicles/${id}`, data),
  deleteVehicle: (id) => request('DELETE', `/vehicles/${id}`),

  getCustomers: () => request('GET', '/customers'),
  createCustomer: (data) => request('POST', '/customers', data),
  updateCustomer: (id, data) => request('PUT', `/customers/${id}`, data),
  deleteCustomer: (id) => request('DELETE', `/customers/${id}`),

  getRepairs: () => request('GET', '/repairs'),
  createRepair: (data) => request('POST', '/repairs', data),
  updateRepair: (id, data) => request('PUT', `/repairs/${id}`, data),
  deleteRepair: (id) => request('DELETE', `/repairs/${id}`),

  getInventory: () => request('GET', '/inventory'),
  createInventoryItem: (data) => request('POST', '/inventory', data),
  updateInventoryItem: (id, data) => request('PUT', `/inventory/${id}`, data),
  deleteInventoryItem: (id) => request('DELETE', `/inventory/${id}`),

  getStaff: () => request('GET', '/staff'),
  createStaff: (data) => request('POST', '/staff', data),
  updateStaff: (id, data) => request('PUT', `/staff/${id}`, data),
  deleteStaff: (id) => request('DELETE', `/staff/${id}`),
  updateStaffStatus: (id, status) => request('PATCH', `/staff/${id}/status`, { status }),
  updateStaffPermissions: (id, permissions) => request('PATCH', `/staff/${id}/permissions`, { permissions }),

  getAppointments: () => request('GET', '/appointments'),
  createAppointment: (data) => request('POST', '/appointments', data),
  updateAppointment: (id, data) => request('PUT', `/appointments/${id}`, data),
  deleteAppointment: (id) => request('DELETE', `/appointments/${id}`),

  getMaterialRequests: () => request('GET', '/material-requests'),
  createMaterialRequest: (data) => request('POST', '/material-requests', data),
  updateMaterialRequest: (id, data) => request('PUT', `/material-requests/${id}`, data),
  deleteMaterialRequest: (id) => request('DELETE', `/material-requests/${id}`),

  // CUSTOMER PORTAL
  getCustomerRepairs: () => request('GET', '/repairs/customer'),

  getTrackers: () => request('GET', '/trackers/active'),
  getTrackerHistory: () => request('GET', '/trackers/history'),
  createTracker: (data) => request('POST', '/trackers', data),
  updateTracker: (id, data) => request('PUT', `/trackers/${id}`, data),
  deleteTracker: (id) => request('DELETE', `/trackers/${id}`),

  // EMPLOYEES
  getEmployees: () => request('GET', '/employees'),
  getEmployee: (id) => request('GET', `/employees/${id}`),
  createEmployee: (data) => request('POST', '/employees', data),
  updateEmployee: (id, data) => request('PUT', `/employees/${id}`, data),
  deleteEmployee: (id) => request('DELETE', `/employees/${id}`),
  syncEmployeesFromStaff: () => request('POST', '/employees/sync-from-staff'),
  getPersonalSalaryDashboard: () => request('GET', '/employees/me/salary-dashboard'),
  updatePersonalBankInfo: (data) => request('PUT', '/employees/me/bank-info', data),

  // ATTENDANCE
  getAttendances: (params = {}) => request('GET', `/attendances?${new URLSearchParams(params)}`),
  getAttendanceSummary: () => request('GET', '/attendances/today-summary'),
  getAttendanceTrend: (days = 30) => request('GET', `/attendances/trend?days=${days}`),
  createAttendance: (data) => request('POST', '/attendances', data),
  bulkAttendance: (records) => request('POST', '/attendances/bulk', { records }),
  updateAttendance: (id, data) => request('PUT', `/attendances/${id}`, data),
  deleteAttendance: (id) => request('DELETE', `/attendances/${id}`),

  // ADVANCED BIOMETRIC & GPS ATTENDANCE
  getAttendanceSettings: () => request('GET', '/attendances/settings'),
  updateAttendanceSettings: (data) => request('PATCH', '/attendances/settings', data),
  getAttendanceTodayStatus: (employeeId) => request('GET', `/attendances/today-status${employeeId ? `?employeeId=${employeeId}` : ''}`),
  clockInAttendance: (data) => request('POST', '/attendances/clock-in', data),
  clockOutAttendance: (data) => request('POST', '/attendances/clock-out', data),
  enrollFaceBiometrics: (data) => request('POST', '/attendances/face/enroll', data),
  getPendingFaceEnrollments: () => request('GET', '/attendances/face/pending'),
  reviewFaceEnrollment: (employeeId, data) => request('PUT', `/attendances/face/${employeeId}/approve`, data),
  getFaceEnrollmentStatus: (employeeId) => request('GET', `/attendances/face/status/${employeeId}`),
  getFaceDescriptor: (employeeId) => request('GET', `/attendances/face/descriptor/${employeeId}`),
  deleteFaceEnrollment: (employeeId) => request('DELETE', `/attendances/face/${employeeId}`),
  getAdminLiveAttendance: (date) => request('GET', `/attendances/admin/live${date ? `?date=${date}` : ''}`),
  getAttendanceMapData: (date) => request('GET', `/attendances/map-data${date ? `?date=${date}` : ''}`),
  reviewAttendanceRecord: (id, data) => request('PUT', `/attendances/${id}/review`, data),
  adjustAttendanceRecord: (id, data) => request('PUT', `/attendances/${id}/adjust`, data),

  // LEAVE REQUESTS
  getLeaveRequests: (params = {}) => request('GET', `/leave-requests?${new URLSearchParams(params)}`),
  createLeaveRequest: (data) => request('POST', '/leave-requests', data),
  approveLeave: (id) => request('PATCH', `/leave-requests/${id}/approve`),
  rejectLeave: (id) => request('PATCH', `/leave-requests/${id}/reject`),

  // SALARY STRUCTURES
  getSalaryStructures: (params = {}) => request('GET', `/salary-structures?${new URLSearchParams(params)}`),
  createSalaryStructure: (data) => request('POST', '/salary-structures', data),
  updateSalaryStructure: (id, data) => request('PUT', `/salary-structures/${id}`, data),
  deleteSalaryStructure: (id) => request('DELETE', `/salary-structures/${id}`),

  // SALARY PERIODS
  getSalaryPeriods: () => request('GET', '/salary-periods'),
  createSalaryPeriod: (data) => request('POST', '/salary-periods', data),
  lockSalaryPeriod: (id) => request('PATCH', `/salary-periods/${id}/lock`),
  unlockSalaryPeriod: (id) => request('PATCH', `/salary-periods/${id}/unlock`),
  markSalaryPeriodPaid: (id) => request('PATCH', `/salary-periods/${id}/mark-paid`),

  // SALARY CALCULATIONS
  getSalaryCalculations: (params = {}) => request('GET', `/salary-calculations?${new URLSearchParams(params)}`),
  generatePayroll: (periodId) => request('POST', '/salary-calculations/generate', { periodId }),
  approveSalaryCalc: (id) => request('PATCH', `/salary-calculations/${id}/approve`),
  rejectSalaryCalc: (id, reason) => request('PATCH', `/salary-calculations/${id}/reject`, { reason }),
  getSalarySlip: (id) => request('GET', `/salary-calculations/${id}/slip`),

  // SALARY PAYMENTS
  getSalaryPayments: (params = {}) => request('GET', `/salary-payments?${new URLSearchParams(params)}`),
  createSalaryPayment: (data) => request('POST', '/salary-payments', data),
  getPayableEmployees: () => request('GET', '/salary-payments/payable'),
  approveSalaryPayment: (id) => request('PATCH', `/salary-payments/${id}/approve`),
  reportSalaryPaymentIssue: (id, reason) => request('PATCH', `/salary-payments/${id}/report-issue`, { reason }),
  transitionSalaryPaymentStatus: (id, status) => request('PATCH', `/salary-payments/${id}/transition-status`, { status }),

  // PAYROLL ANALYTICS
  getPayrollDashboard: () => request('GET', '/payroll-analytics/dashboard'),
  getPayrollTrend: (months = 6) => request('GET', `/payroll-analytics/payroll-trend?months=${months}`),
  getDepartmentCosts: (params = {}) => request('GET', `/payroll-analytics/department-costs?${new URLSearchParams(params)}`),
  getPayrollReports: (params = {}) => request('GET', `/payroll-analytics/reports?${new URLSearchParams(params)}`),

  // REVENUE
  getRevenueSummary: () => request('GET', '/revenue/summary'),
  getRevenueList: (params = {}) => request('GET', `/revenue/list?${new URLSearchParams(params)}`),
  getRevenueAnalytics: () => request('GET', '/revenue/analytics'),

  // BILLING & INVOICES
  getInvoices: () => request('GET', '/invoices'),
  createInvoice: (data) => request('POST', '/invoices', data),
  updateInvoiceStatus: (id, status, paymentMethod) => request('PATCH', `/invoices/${id}/status`, { status, paymentMethod }),
  submitInvoiceProof: (id, data) => request('POST', `/invoices/${id}/proof`, data),
  deleteInvoice: (id) => request('DELETE', `/invoices/${id}`),

  // PAYMENT ACCOUNTS
  getPaymentAccounts: () => request('GET', '/payment-accounts'),
  createPaymentAccount: (data) => request('POST', '/payment-accounts', data),
  updatePaymentAccount: (id, data) => request('PUT', `/payment-accounts/${id}`, data),
  deletePaymentAccount: (id) => request('DELETE', `/payment-accounts/${id}`),

  // BILLING SETTINGS
  getBillingSettings: () => request('GET', '/settings/billing'),
  updateBillingSettings: (data) => request('PATCH', '/settings/billing', data),

  // BONUSES
  getBonuses: () => request('GET', '/bonuses'),
  createBonus: (data) => request('POST', '/bonuses', data),

  // FINANCIAL REPORTS
  getFinancialReportSummary: (params = {}) => request('GET', `/financial-reports/summary?${new URLSearchParams(params)}`),

  // MESSAGING CONTACTS
  getGarageContacts: () => request('GET', '/users/garage-contacts'),

  // MESSAGES — persistent PostgreSQL-backed messaging
  getConversations: () => request('GET', '/messages/conversations', null, { silent: true }),
  getMessages: (contactId, page = 1, limit = 50) =>
    request('GET', `/messages/${contactId}?page=${page}&limit=${limit}`, null, { silent: true }),
  sendMessage: (data) => request('POST', '/messages', data, { silent: true }),
  updateMessageStatus: (id, status) => request('PATCH', `/messages/${id}/status`, { status }, { silent: true }),
  markMessagesRead: (contactId) => request('PATCH', `/messages/mark-read/${contactId}`, null, { silent: true }),
  deleteMessage: (id) => request('DELETE', `/messages/${id}`, null, { silent: true }),
  uploadMessageFile: (formData, onProgress) => {
    // XHR upload so we can report real upload progress for images, videos, and voice notes
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/messages/upload`);
      const token = localStorage.getItem('garage_token');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && e.total > 0) {
            onProgress(Math.round((e.loaded / e.total) * 100));
          }
        };
      }

      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          // ignore non-JSON response
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data.error || `Upload failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during file upload'));
      xhr.ontimeout = () => reject(new Error('Upload timed out'));
      xhr.timeout = 120000;
      xhr.send(formData);
    });
  },

  // SUPPORT MESSAGING — persistent PostgreSQL-backed support conversations
  getSupportUnreadCount: () => request('GET', '/support/unread-count', null, { silent: true }),
  getSupportConversations: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request('GET', `/support/conversations${suffix}`, null, { silent: true });
  },
  createOrGetSupportConversation: (data = {}) =>
    request('POST', '/support/conversations', data, { silent: true }),
  getSupportMessages: (conversationId, page = 1, limit = 100) =>
    request('GET', `/support/conversations/${conversationId}/messages?page=${page}&limit=${limit}`, null, { silent: true }),
  sendSupportMessage: (conversationId, data) =>
    request('POST', `/support/conversations/${conversationId}/messages`, data, { silent: true }),
  updateSupportConversationStatus: (conversationId, status) =>
    request('PATCH', `/support/conversations/${conversationId}/status`, { status }),
  markSupportConversationRead: (conversationId) =>
    request('PATCH', `/support/conversations/${conversationId}/read`, null, { silent: true }),
  deleteSupportMessage: (messageId) =>
    request('DELETE', `/support/messages/${messageId}`),

  // PLATFORM OWNER 2FA, RECOVERY & SECURITY CENTER
  verifyOwner2FA: (challengeToken, code) =>
    request('POST', '/auth/owner-2fa/verify', { challengeToken, code }),
  resendOwner2FA: (challengeToken) =>
    request('POST', '/auth/owner-2fa/resend', { challengeToken }),
  initOwnerRecovery: (emailOrPhone) =>
    request('POST', '/auth/owner-recovery/init', { emailOrPhone }),
  sendOwnerRecoveryOtp: (emailOrPhone) =>
    request('POST', '/auth/owner-recovery/send-otp', { emailOrPhone }),
  resetOwnerPassword: (payload) =>
    request('POST', '/auth/owner-recovery/reset', payload),

  getOwnerSecurityOverview: () =>
    request('GET', '/super-admin/security/overview'),
  updateOwnerProfile: (payload) =>
    request('PUT', '/super-admin/security/profile', payload),
  changeOwnerPassword: (payload) =>
    request('POST', '/super-admin/security/change-password', payload),
  updateOwnerSecurityQuestions: (payload) =>
    request('PUT', '/super-admin/security/security-questions', payload),
  sendOwnerEmailOtp: (purpose = 'verify_email') =>
    request('POST', '/super-admin/security/email-otp/send', { purpose }),
  verifyOwnerEmailOtp: (code) =>
    request('POST', '/super-admin/security/email-otp/verify', { code }),
  setupOwner2FA: (payload) =>
    request('POST', '/super-admin/security/2fa/setup', payload),
  verifyOwner2FASetup: (payload) =>
    request('POST', '/super-admin/security/2fa/verify-setup', payload),
  disableOwner2FA: (payload) =>
    request('POST', '/super-admin/security/2fa/disable', payload),
  getOwnerSessions: () =>
    request('GET', '/super-admin/security/sessions'),
  revokeOwnerSession: (sessionId) =>
    request('DELETE', `/super-admin/security/sessions/${sessionId}`),
  revokeOtherOwnerSessions: (currentPassword) =>
    request('POST', '/super-admin/security/sessions/revoke-others', { currentPassword }),
  updateOwnerPreferences: (payload) =>
    request('PUT', '/super-admin/security/preferences', payload),

  // GARAGE EXPENSES
  getExpenses: () => request('GET', '/expenses'),
  createExpense: (data) => request('POST', '/expenses', data),
  deleteExpense: (id) => request('DELETE', `/expenses/${id}`)
};

