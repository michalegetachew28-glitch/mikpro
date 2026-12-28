import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  CreditCard, FileText, CheckCircle, CheckCircle2, Search, Download, Printer,
  Settings, BarChart3, Plus, Trash2, Building, Smartphone, Edit2,
  DollarSign, Landmark, Wallet, History, AlertCircle, Share2,
  FilePlus, Save, ArrowLeft, X, Image as ImageIcon, Package, Copy, TrendingUp
} from 'lucide-react';
import { api } from '../services/api';
import InvoiceForm from './InvoiceForm';
import { generateInvoicePDF } from '../utils/pdfUtils';
import { toEthiopian, toGregorian, formatEthiopianDate, ETHIOPIAN_MONTHS, getDaysInMonth } from '../utils/ethiopianDate';
import EthiopianSelector from './EthiopianSelector';
import './Billing.css';

const Billing = () => {
  const {
    invoices, setInvoices,
    adminPaymentDetails, setAdminPaymentDetails,
    billingSettings, setBillingSettings,
    customers, materialRequests, setMaterialRequests,
    repairs, staff, mechanicPaymentDetails, bonuses, setBonuses,
    t, language, formatDate, requestConfirmation,
    addNotification, logActivity,
    isBillingLoading, refreshBillingData
  } = useAppContext();
  const { currentUser } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('invoices'); // invoices, settings
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [currency, setCurrency] = useState(billingSettings.currency || 'ETB');
  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [prefillInvoice, setPrefillInvoice] = useState(null);
  const [showProofModal, setShowProofModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(null); // 'bank' or 'phone' or null
  const [editingAccountId, setEditingAccountId] = useState(null);
  const [showMobileDetail, setShowMobileDetail] = useState(false);
  const [proofData, setProofData] = useState({ txId: '', note: '', screenshot: null });
  const [isSubmittingProof, setIsSubmittingProof] = useState(false);
  const [newAccount, setNewAccount] = useState({ provider: '', accountName: '', accountNumber: '', branch: '' });
  const [showBonusModal, setShowBonusModal] = useState(false);
  const [bonusAmount, setBonusAmount] = useState('');
  const [bonusScreenshot, setBonusScreenshot] = useState(null);
  const [showImageModal, setShowImageModal] = useState(null);
  const userRole = String(currentUser?.role || '').toLowerCase();
  const isInventoryRole = ['inventorymanager', 'storekeeper'].includes(userRole);
  const [invoiceTypeFilter, setInvoiceTypeFilter] = useState(isInventoryRole ? 'material' : 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState({ from: '', to: '', exact: '' }); // URL of image to zoom or null

  // Expenses state (persisted via /api/expenses)
  const [expenses, setExpenses] = useState([]);
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    title: '', category: 'Operations', amount: '', paymentMethod: 'Cash', reference: '', notes: ''
  });

  const canManageFinanceTabs = ['admin', 'manager', 'cashier', 'coder'].includes(userRole) || currentUser?.permissions?.includes('all');

  const loadExpenses = useCallback(async () => {
    if (!canManageFinanceTabs) return;
    setExpensesLoading(true);
    try {
      const data = await api.getExpenses();
      setExpenses(Array.isArray(data) ? data : []);
    } catch {
      // Non-blocking
    } finally {
      setExpensesLoading(false);
    }
  }, [canManageFinanceTabs]);

  useEffect(() => {
    if (activeTab === 'expenses') loadExpenses();
  }, [activeTab, loadExpenses]);

  useEffect(() => {
    const hash = location.hash.replace('#', '');
    if (hash === 'settings' && userRole === 'cashier') {
      setActiveTab('invoices');
    } else if (['invoices', 'payments', 'expenses', 'sales', 'settings'].includes(hash)) {
      setActiveTab(hash);
    }

    // Auto-select invoice if ID is in query params
    const params = new URLSearchParams(location.search);
    const invId = params.get('id');
    if (invId) {
      const inv = invoices.find(i => String(i.id) === String(invId));
      if (inv) {
        setSelectedInvoice(inv);
        setShowMobileDetail(true);
      }
    }
  }, [location.hash, location.search, invoices]);

  useEffect(() => {
    // Auto-open InvoiceForm if prefill data was passed from Repairs page
    if (location.state?.prefillInvoice) {
      setPrefillInvoice(location.state.prefillInvoice);
      setShowInvoiceForm(true);
      // Clear React Router location state so saving/refreshing doesn't re-open the form
      navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
    }
  }, [location.state, location.pathname, location.search, location.hash, navigate]);

  useEffect(() => {
    refreshBillingData();
  }, [refreshBillingData]);

  const [billingForm, setBillingForm] = useState({
    taxRate: billingSettings.taxRate || 15,
    currency: billingSettings.currency || 'ETB'
  });

  const isMaterialBill = (inv) => inv?.invoice_type === 'inventory' || !!inv?.materialRequestId;
  const isOwnMaterialBill = (inv) => {
    if (!isMaterialBill(inv)) return false;
    const myId = String(currentUser?.id || '');
    if (inv.managerId && String(inv.managerId) === myId) return true;
    if (inv.owner_id && String(inv.owner_id) === myId) return true;
    if (inv.materialRequestId) {
      const mr = (materialRequests || []).find(m => String(m.id) === String(inv.materialRequestId));
      if (mr && mr.managerId) return String(mr.managerId) === myId;
    }
    return false;
  };

  // Role-based invoice filtering
  const visibleInvoices = useMemo(() => {
    const invs = invoices || [];
    return invs.filter(inv => {
      // 0. Invoice type filtering (Spare Parts / Storekeeper only see their own material requested bills)
      if (isInventoryRole) {
        if (!isOwnMaterialBill(inv)) return false;
      } else if (invoiceTypeFilter === 'material') {
        if (!isMaterialBill(inv)) return false;
      } else if (invoiceTypeFilter === 'repair') {
        if (isMaterialBill(inv)) return false;
      }

      // 1. Status filtering
      if (statusFilter !== 'all') {
        if (statusFilter === 'unpaid') {
          if (inv.status === 'paid') return false;
        } else if (inv.status !== statusFilter) {
          return false;
        }
      }

      // 2. Search term filtering
      const searchLower = searchTerm.trim().toLowerCase();
      if (searchLower) {
        const matchesSearch =
          String(inv.id || '').toLowerCase().includes(searchLower) ||
          String(inv.customerName || '').toLowerCase().includes(searchLower) ||
          String(inv.vehiclePlate || '').toLowerCase().includes(searchLower) ||
          String(inv.managerName || '').toLowerCase().includes(searchLower);
        if (!matchesSearch) return false;
      }

      // 3. Date filtering (Normalize ISO timestamps to YYYY-MM-DD)
      if (dateFilter.exact || dateFilter.from || dateFilter.to) {
        const rawDate = String(inv.date || inv.createdAt || '');
        const invDay = rawDate.includes('T')
          ? (() => {
              const d = new Date(rawDate);
              if (Number.isNaN(d.getTime())) return rawDate.slice(0, 10);
              const yyyy = d.getFullYear();
              const mm = String(d.getMonth() + 1).padStart(2, '0');
              const dd = String(d.getDate()).padStart(2, '0');
              return `${yyyy}-${mm}-${dd}`;
            })()
          : rawDate.slice(0, 10);

        if (dateFilter.exact) {
          if (invDay !== dateFilter.exact) return false;
        } else {
          if (dateFilter.from && invDay < dateFilter.from) return false;
          if (dateFilter.to && invDay > dateFilter.to) return false;
        }
      }

      return true;
    }).sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [invoices, currentUser, searchTerm, dateFilter, isInventoryRole, invoiceTypeFilter, statusFilter, materialRequests]);

  // Derived state for reports (reflects active filters)
  const stats = useMemo(() => {
    return {
      total: visibleInvoices.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0),
      paid: visibleInvoices.filter(i => i.status === 'paid').reduce((sum, inv) => sum + (Number(inv.total) || 0), 0),
      unpaid: visibleInvoices.filter(i => i.status !== 'paid').reduce((sum, inv) => sum + (Number(inv.total) || 0), 0),
    };
  }, [visibleInvoices]);

  useEffect(() => {
    if (visibleInvoices.length > 0 && (!selectedInvoice || !visibleInvoices.some(i => String(i.id) === String(selectedInvoice.id)))) {
      setSelectedInvoice(visibleInvoices[0]);
    } else if (visibleInvoices.length === 0 && selectedInvoice) {
      setSelectedInvoice(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleInvoices, selectedInvoice]);

  // DATA FLOW FIX: Keep selectedInvoice synced with global invoices array
  useEffect(() => {
    if (selectedInvoice) {
      const latest = invoices.find(i => String(i.id) === String(selectedInvoice.id));
      if (latest && (
        latest.status !== selectedInvoice.status ||
        latest.hasProof !== selectedInvoice.hasProof ||
        JSON.stringify(latest.proofDetails) !== JSON.stringify(selectedInvoice.proofDetails)
      )) {
        setSelectedInvoice(latest);
      }
    }
  }, [invoices, selectedInvoice]);

  const convertAmount = (amount, toCurrency) => {
    if (toCurrency === 'ETB') return amount;
    // Static mock rates relative to ETB
    const rates = { USD: 0.018, EUR: 0.017, GBP: 0.014, AED: 0.066, SAR: 0.068 };
    const rate = rates[toCurrency] || 1;
    return amount * rate;
  };

  const getCurrencySymbol = (curr) => {
    const symbols = { ETB: 'Br', USD: '$', EUR: '€', GBP: '£', AED: 'د.إ', SAR: 'ر.س' };
    return symbols[curr] || curr;
  };

  const formatCurrency = (amount) => {
    return `${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('ETB')}`;
  };

  const handleSaveInvoice = (newInvoice) => {
    setInvoices(prev => [newInvoice, ...prev]);
    setShowInvoiceForm(false);
    setPrefillInvoice(null);
    setSelectedInvoice(newInvoice);
    
    // Auto-display and scroll to invoice detail viewer.
    if (window.innerWidth <= 1100) {
      setShowMobileDetail(true);
      setTimeout(() => {
        document.getElementById('top-of-billing')?.scrollIntoView({ behavior: 'smooth' });
      }, 10);
    } else {
      setTimeout(() => {
        document.getElementById('invoice-detail-view')?.scrollIntoView({ behavior: 'smooth' });
      }, 10);
    }

    // Notify customer
    addNotification(
      `${t('newInvoice')} #${newInvoice.id}: ${formatCurrency(newInvoice.total)}`,
      'info',
      newInvoice.customerId,
      '/billing'
    );
  };



  const updateInvoiceStatus = (id, newStatus, paymentMethod = 'transfer') => {
    // 1. Update Invoices
    setInvoices(prev => prev.map(inv => {
      if (inv.id === id) {
        const updated = { ...inv, status: newStatus };
        if (newStatus === 'paid') {
          updated.hasProof = false;
          updated.paymentMethod = paymentMethod;
          updated.verifiedAt = new Date().toISOString();
          updated.verifiedBy = currentUser?.name;
          addNotification(`${t('paymentConfirmed')} : ${inv.id}`, 'success', inv.customerId, '/billing');

          if (paymentMethod === 'cash') {
            logActivity('Cash Payment Received', `Invoice ${inv.id} marked as paid in cash by ${currentUser?.name} (${formatCurrency(inv.total)})`);
          } else {
            logActivity('Payment Verified', `Invoice ${inv.id} verified by ${currentUser?.name}`);
          }
        } else if (newStatus === 'rejected') {
          updated.hasProof = false; // Allow re-upload
          addNotification(`${t('paymentRejected')} : ${inv.id}. Please re-upload proof.`, 'warning', inv.customerId, '/billing');
        } else if (newStatus === 'unpaid') {
          updated.hasProof = false;
        }
        return updated;
      }
      return inv;
    }));

    // SYNC LOCAL STATE: Update selectedInvoice immediately
    if (selectedInvoice?.id === id) {
      setSelectedInvoice(prev => ({
        ...prev,
        status: newStatus,
        hasProof: (newStatus === 'paid' || newStatus === 'rejected' || newStatus === 'unpaid') ? false : prev.hasProof,
        paymentMethod: newStatus === 'paid' ? paymentMethod : prev.paymentMethod,
        verifiedAt: newStatus === 'paid' ? new Date().toISOString() : prev.verifiedAt,
        verifiedBy: newStatus === 'paid' ? currentUser?.name : prev.verifiedBy
      }));
    }

    // 2. Sync Payment Status to Material Requests
    const targetInvoice = invoices.find(inv => inv.id === id);
    if (targetInvoice && targetInvoice.materialRequestId) {
      setMaterialRequests(prev => prev.map(req =>
        req.id === targetInvoice.materialRequestId
          ? { ...req, paymentStatus: newStatus }
          : req
      ));
    }
  };

  const handleSubmitProof = async (e) => {
    e.preventDefault();
    if (!selectedInvoice || isSubmittingProof) return;

    if (!proofData.screenshot && !(proofData.txId || '').trim()) {
      alert(t('Please upload a payment screenshot or enter a transaction ID.'));
      return;
    }

    const updatedProof = {
      ...proofData,
      txId: (proofData.txId || '').trim(),
      date: new Date().toISOString()
    };
    setIsSubmittingProof(true);
    try {
      await setInvoices(prev => prev.map(inv =>
        inv.id === selectedInvoice.id ? {
          ...inv,
          hasProof: true,
          status: 'payment-submitted',
          proofDetails: updatedProof
        } : inv
      ));

      // SYNC LOCAL STATE: Update selectedInvoice immediately
      setSelectedInvoice(prev => ({
        ...prev,
        hasProof: true,
        status: 'payment-submitted',
        proofDetails: updatedProof
      }));

      // Notify Inventory Manager/Admin specifically
      const managerId = selectedInvoice.managerId || null;
      addNotification(
        `${t("Payment Proof Submitted")} - ${selectedInvoice.id}`,
        'payment',
        managerId,
        `/billing?id=${selectedInvoice.id}`
      );

      setShowProofModal(false);
      setProofData({ txId: '', note: '', screenshot: null });
      alert(t('Payment proof submitted for review!') || 'Payment proof submitted for review!');
    } catch (err) {
      alert(err?.message || t('Failed to upload payment proof. Please try again.'));
    } finally {
      setIsSubmittingProof(false);
    }
  };

  const handleSendBonus = (e) => {
    e.preventDefault();
    if (!selectedInvoice || !bonusAmount || !bonusScreenshot) return;

    // Find the mechanic for this job
    let mechanicId = selectedInvoice.mechanicId;
    if (!mechanicId && selectedInvoice.repairId) {
      const repair = repairs.find(r => String(r.id) === String(selectedInvoice.repairId));
      mechanicId = repair?.mechanicId;
    }

    if (!mechanicId) {
      alert("No mechanic assigned to this job.");
      return;
    }

    const newBonus = {
      id: `b${Date.now()}`,
      jobId: selectedInvoice.repairId || selectedInvoice.id,
      invoiceId: selectedInvoice.id,
      customerId: currentUser?.id,
      mechanicId: mechanicId,
      amount: Number(bonusAmount),
      status: 'Submitted',
      screenshot: bonusScreenshot,
      timestamp: new Date().toISOString()
    };

    setBonuses(prev => [...prev, newBonus]);
    addNotification(
      `🎉 New Bonus Received: ${bonusAmount} ETB from ${currentUser?.name}`,
      'success',
      mechanicId,
      '/bonus'
    );

    setShowBonusModal(false);
    setBonusAmount('');
    setBonusScreenshot(null);
    alert('Thank you! Your bonus has been submitted to the mechanic.');
  };

  const deletePaymentDetail = (id) => {
    requestConfirmation(t('confirmDelete'), () => {
      setAdminPaymentDetails(prev => prev.filter(d => d.id !== id));
    });
  };

  const handleEditAccount = (account) => {
    setNewAccount({
      provider: account.provider,
      accountName: account.accountName,
      accountNumber: account.accountNumber,
      branch: account.branch || ''
    });
    setEditingAccountId(account.id);
    setShowAccountModal(account.type);
  };

  const handleSaveGlobalSettings = (e) => {
    e.preventDefault();
    setBillingSettings({
      ...billingSettings,
      taxRate: parseFloat(billingForm.taxRate),
      currency: billingForm.currency
    });
    alert(t("Global billing settings saved!"));
  };

  const handleAddAccount = (e) => {
    e.preventDefault();
    if (editingAccountId) {
      setAdminPaymentDetails(prev => prev.map(d =>
        d.id === editingAccountId
          ? { ...d, ...newAccount }
          : d
      ));
    } else {
      const detail = {
        id: `acc_${Date.now()}`,
        type: showAccountModal,
        ...newAccount,
        isDefault: adminPaymentDetails.length === 0,
        managerId: currentUser?.id,
        managerRole: currentUser?.role // Store role directly for reliable filtering
      };
      setAdminPaymentDetails(prev => [...prev, detail]);
    }
    setShowAccountModal(null);
    setEditingAccountId(null);
    setNewAccount({ provider: '', accountName: '', accountNumber: '', branch: '' });
  };

  const renderTabs = () => (
    <div className="billing-tabs">
      <button className={`billing-tab ${activeTab === 'invoices' ? 'active' : ''}`} onClick={() => setActiveTab('invoices')}>
        <FileText size={18} /> {t('invoices')}
      </button>
      {canManageFinanceTabs && (
        <>
          <button className={`billing-tab ${activeTab === 'payments' ? 'active' : ''}`} onClick={() => setActiveTab('payments')}>
            <Wallet size={18} /> {t('Payments')}
          </button>
          <button className={`billing-tab ${activeTab === 'expenses' ? 'active' : ''}`} onClick={() => setActiveTab('expenses')}>
            <DollarSign size={18} /> {t('Expenses')}
          </button>
          <button className={`billing-tab ${activeTab === 'sales' ? 'active' : ''}`} onClick={() => setActiveTab('sales')}>
            <TrendingUp size={18} /> {t('Sales')}
          </button>
        </>
      )}
      {(currentUser?.permissions?.includes('all') || (currentUser?.permissions?.includes('billing_manage') && userRole !== 'cashier') || isInventoryRole) && (
        <button className={`billing-tab ${activeTab === 'settings' ? 'active' : ''}`} onClick={() => setActiveTab('settings')}>
          <Settings size={18} /> {t('paymentSettings')}
        </button>
      )}
    </div>
  );



  const renderInvoiceList = () => (
    <div className="invoice-list-section">
      <div className="controls-bar" style={{ padding: '16px', borderBottom: '1px solid var(--border)', background: 'var(--bg-card)' }}>
        <div className="search-box">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            placeholder={t("Search Invoice ID, Name...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div style={{ marginTop: 10 }}>
          <select
            className="auth-input"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', fontSize: '0.85rem', height: '38px' }}
          >
            <option value="all">{t('allStatuses') || 'All Statuses'}</option>
            <option value="unpaid">{t('unpaid')}</option>
            <option value="payment-submitted">{t('Payment Submitted')}</option>
            <option value="paid">{t('paid')}</option>
            <option value="rejected">{t('rejected')}</option>
          </select>
        </div>

        <div className="date-filters" style={{ marginTop: 12 }}>
          <div style={{ marginBottom: 12 }}>
            {language === 'am' ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <EthiopianSelector
                  label="በተወሰነ ቀን ብቻ ፈልግ"
                  value={dateFilter.exact}
                  language={language}
                  onChange={(val) => setDateFilter({ ...dateFilter, exact: val, from: '', to: '' })}
                />
                {dateFilter.exact && (
                  <button
                    className="icon-btn"
                    onClick={() => setDateFilter({ ...dateFilter, exact: '' })}
                    style={{ height: '38px', color: 'var(--danger)', background: 'rgba(230,57,70,0.1)', flexShrink: 0, alignSelf: 'flex-end' }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            ) : (
              <>
                <label style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                  {t('FILTER BY SPECIFIC DAY')}
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="date"
                    className="auth-input"
                    style={{ padding: '8px', fontSize: '0.85rem', height: '38px', flex: 1 }}
                    value={dateFilter.exact}
                    onChange={(e) => setDateFilter({ ...dateFilter, exact: e.target.value, from: '', to: '' })}
                  />
                  {dateFilter.exact && (
                    <button
                      className="icon-btn"
                      onClick={() => setDateFilter({ ...dateFilter, exact: '' })}
                      style={{ height: '38px', color: 'var(--danger)', background: 'rgba(230,57,70,0.1)' }}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          <div style={{ margin: '8px 0', height: '1px', background: 'var(--border)', opacity: 0.2 }}></div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
            gap: 8,
            marginBottom: 4,
            opacity: dateFilter.exact ? 0.3 : 1,
            pointerEvents: dateFilter.exact ? 'none' : 'auto'
          }}>
            {language === 'am' ? (
              <>
                <EthiopianSelector
                  label="ከ"
                  size="small"
                  value={dateFilter.from}
                  language={language}
                  onChange={(val) => setDateFilter({ ...dateFilter, from: val, exact: '' })}
                />
                <EthiopianSelector
                  label="እስከ"
                  size="small"
                  value={dateFilter.to}
                  language={language}
                  onChange={(val) => setDateFilter({ ...dateFilter, to: val, exact: '' })}
                />
              </>
            ) : (
              <>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>{t('From').toUpperCase()}</label>
                  <input
                    type="date"
                    className="auth-input"
                    style={{ padding: '8px', fontSize: '0.8rem', height: '36px' }}
                    value={dateFilter.from}
                    onChange={(e) => setDateFilter({ ...dateFilter, from: e.target.value, exact: '' })}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>{t('To').toUpperCase()}</label>
                  <input
                    type="date"
                    className="auth-input"
                    style={{ padding: '8px', fontSize: '0.8rem', height: '36px' }}
                    value={dateFilter.to}
                    onChange={(e) => setDateFilter({ ...dateFilter, to: e.target.value, exact: '' })}
                  />
                </div>
              </>
            )}
          </div>
          {(dateFilter.from || dateFilter.to) && (
            <button
              className="icon-btn"
              onClick={() => setDateFilter({ ...dateFilter, from: '', to: '' })}
              style={{ alignSelf: 'flex-end', height: '36px', color: 'var(--danger)', background: 'rgba(230,57,70,0.1)' }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="invoice-list">
        {isBillingLoading ? (
          <div className="billing-loading-row">
            <div className="billing-spinner" />
            <p>Loading invoices…</p>
          </div>
        ) : visibleInvoices.length === 0 ? (
          <div className="empty-state">
            <AlertCircle size={40} style={{ opacity: 0.3, marginBottom: 12 }} />
            <p>{t('No invoices found.') || 'No invoices found.'}</p>
            {(searchTerm || statusFilter !== 'all' || dateFilter.exact || dateFilter.from || dateFilter.to || (!isInventoryRole && invoiceTypeFilter !== 'all')) && (
              <button
                type="button"
                className="btn-outline-small"
                style={{ marginTop: 8 }}
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('all');
                  setDateFilter({ from: '', to: '', exact: '' });
                  if (!isInventoryRole) setInvoiceTypeFilter('all');
                }}
              >
                {t('Clear Filters') || 'Clear Filters'}
              </button>
            )}
          </div>
        ) : (
          visibleInvoices.map(inv => (
            <div
              key={inv.id}
              className={`invoice-card ${selectedInvoice?.id === inv.id ? 'active' : ''}`}
              onClick={() => {
                setSelectedInvoice(inv);
                if (window.innerWidth <= 1100) {
                  setShowMobileDetail(true);
                  setTimeout(() => {
                    document.getElementById('top-of-billing')?.scrollIntoView({ behavior: 'smooth' });
                  }, 10);
                }
              }}
            >
              <div className="invoice-card-header">
                <span className="invoice-id">{inv.id}</span>
                <span className={`status-badge status-${inv.status}`}>
                  {inv.status === 'paid'
                    ? (inv.paymentMethod === 'cash' ? (t("Paid (Cash)")) : t('paidStatus'))
                    : t(inv.status === 'payment-submitted' ? 'Payment Submitted' : 'unpaid')}
                </span>
              </div>
              <div style={{ marginTop: 6 }}>
                <span style={{
                  display: 'inline-block',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: isMaterialBill(inv) ? 'rgba(139, 92, 246, 0.12)' : 'rgba(67, 97, 238, 0.1)',
                  color: isMaterialBill(inv) ? '#7c3aed' : 'var(--primary)'
                }}>
                  {isMaterialBill(inv) ? (t('Spare Part Invoice') || 'Spare Part Invoice') : (t('Repair Invoice') || 'Repair Invoice')}
                </span>
              </div>
              <div className="invoice-card-body">
                <h4>{inv.customerName}</h4>
                <p className="date-text">{formatDate(inv.date)}</p>
              </div>
              <div className="invoice-card-footer">
                <span className="invoice-total-small">{inv.total?.toLocaleString()} {t('ETB')}</span>
                {inv.hasProof && <div className="proof-indicator" title="Payment proof uploaded"><Smartphone size={14} /></div>}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const renderInvoiceDetail = () => {
    if (!selectedInvoice) return (
      <div className="invoice-detail-section empty-viewer">
        <FileText size={64} style={{ opacity: 0.1, marginBottom: 20 }} />
        <h3>{t('noInvoiceSelected')}</h3>
      </div>
    );

    return (
      <div className="invoice-detail-section" id="invoice-detail-view">
        <div className="viewer-header">
          <div className="mobile-only-back" style={{ display: 'none' }}>
            <button className="btn-text" onClick={() => setShowMobileDetail(false)}>
              <ArrowLeft size={16} /> {t('back')}
            </button>
          </div>
          <div className="currency-selector" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{t('currency')}:</span>
            <select 
              value={currency} 
              onChange={(e) => setCurrency(e.target.value)} 
              className="btn-outline-small"
              style={{ backgroundColor: '#ffffff', color: '#000000', border: '1px solid var(--border)' }}
            >
              <option value="ETB">{t('etb')}</option>
            </select>
          </div>
          <div className="viewer-actions">
            <button className="btn-outline-small" onClick={() => window.print()}><Printer size={16} /> {t('print')}</button>
            <button
              className="btn-primary"
              onClick={() => {
                const customer = customers.find(c => c.id === selectedInvoice?.customerId);
                generateInvoicePDF(selectedInvoice, customer, currentUser?.garageName);
              }}
            >
              <Download size={16} /> {t('downloadPDF')}
            </button>
            {(currentUser?.role === 'admin' || currentUser?.role === 'coder' || selectedInvoice.managerId === currentUser?.id) && (
              <button
                className="btn-outline-small"
                style={{ color: 'var(--danger)', borderColor: 'rgba(230,57,70,0.3)' }}
                onClick={() => requestConfirmation(t("Delete this invoice permanently?"), () => {
                  setInvoices(prev => prev.filter(inv => inv.id !== selectedInvoice.id));
                  setSelectedInvoice(null);
                  setShowMobileDetail(false);
                })}
              >
                <Trash2 size={16} /> {t('deleteBtn')}
              </button>
            )}
          </div>
        </div>

        <div className="invoice-paper-wrapper">
          <div className="invoice-paper">
            <div className="invoice-header-grid">
              <div className="invoice-logo-section">
                <h1>{currentUser?.garageName || 'MechPro Garage'}</h1>
                <p>
                  Addis Ababa, Ethiopia<br />
                  Phone: {currentUser?.phone || '+251 911 001122'}<br />
                  Email: {currentUser?.email || 'contact@garage.com'}
                </p>
              </div>
              <div className="invoice-info-section">
                <div className="invoice-title-big">{selectedInvoice.status === 'paid' ? t('receipt') : t('invoice')}</div>
                {isMaterialBill(selectedInvoice) && (
                  <div style={{
                    display: 'inline-block',
                    marginBottom: 8,
                    padding: '3px 10px',
                    borderRadius: 6,
                    background: 'rgba(139, 92, 246, 0.12)',
                    color: '#7c3aed',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    letterSpacing: '0.03em'
                  }}>
                    {t('Spare Part Invoice') || 'Spare Part Invoice'}
                  </div>
                )}
                <div className="info-item"><label>{t('invoiceId')}:</label> {selectedInvoice.id}</div>
                <div className="info-item"><label>{t('invoiceDate')}:</label> {formatDate(selectedInvoice.date)}</div>
                <div className="info-item"><label>{t('dueDate')}:</label> {formatDate(selectedInvoice.dueDate)}</div>
                {selectedInvoice.managerName && (
                  <div className="info-item"><label>{t("Issued By")}:</label> {selectedInvoice.managerName}</div>
                )}
                {(() => {
                  const isMaterialInvoice = isMaterialBill(selectedInvoice);
                  const isRepairInvoice = !isMaterialInvoice;

                  if (!isRepairInvoice) return null;

                  let mechanicId = selectedInvoice.mechanicId;
                  if (!mechanicId && selectedInvoice.repairId) {
                    const repair = repairs.find(r => String(r.id) === String(selectedInvoice.repairId));
                    if (repair) mechanicId = repair.mechanicId;
                  }

                  let mechanic = staff.find(s => String(s.id) === String(mechanicId));
                  if (!mechanic && selectedInvoice.mechanicName) {
                    mechanic = staff.find(s => s.name?.toLowerCase() === selectedInvoice.mechanicName?.toLowerCase());
                  }
                  if (!mechanic && selectedInvoice.mechanicName) {
                    mechanic = { id: mechanicId, name: selectedInvoice.mechanicName };
                  }

                  if (!mechanic) return null;
                  return (
                    <div className="info-item">
                      <label>{t("Assigned Mechanic")}:</label> {mechanic.name}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="invoice-billing-grid">
              <div className="bill-to">
                <h3>{t('billTo')}</h3>
                <p><strong>{selectedInvoice.customerName}</strong></p>
                <p>{selectedInvoice.customerPhone}</p>
                <p>{selectedInvoice.customerAddress}</p>
              </div>
              <div className="vehicle-details">
                <h3>{t('vehicle')}</h3>
                <p><strong>{selectedInvoice.vehicleInfo}</strong></p>
                <p>{t('plate')}: {selectedInvoice.vehiclePlate}</p>
              </div>
            </div>

            <table className="invoice-table">
              <thead>
                <tr>
                  <th>{t("Item Description")}</th>
                  <th className="text-right">{t("Cost")}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>{t('labor')}</strong><br />
                    <small style={{ color: '#64748b' }}>Technical service and diagnostics</small>
                  </td>
                  <td className="text-right">{formatCurrency(selectedInvoice.laborCost || 0)}</td>
                </tr>
                {/* Show material items on material invoices */}
                {isMaterialBill(selectedInvoice) && (selectedInvoice.items || selectedInvoice.partsList || []).map((item, idx) => (
                  <tr key={idx}>
                    <td>
                      <strong>{item.description}</strong><br />
                      <small style={{ color: '#64748b' }}>{item.quantity} unit(s) x {item.price}</small>
                    </td>
                    <td className="text-right">{formatCurrency(item.quantity * item.price)}</td>
                  </tr>
                ))}
                {(selectedInvoice.additionalCharges || 0) > 0 && (
                  <tr>
                    <td><strong>{t('additionalCharges')}</strong></td>
                    <td className="text-right">{formatCurrency(selectedInvoice.additionalCharges)}</td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className="invoice-summary">
              <div className="summary-row">
                <span>{t('subtotal')}</span>
                <span>{formatCurrency(selectedInvoice.subtotal || 0)}</span>
              </div>
              <div className="summary-row">
                <span>{t('tax')} (15%)</span>
                <span>{formatCurrency(selectedInvoice.tax || 0)}</span>
              </div>
              <div className="summary-row">
                <span>{t('discount')}</span>
                <span className="text-success">-{formatCurrency(selectedInvoice.discount || 0)}</span>
              </div>
              <div className="summary-row grand-total">
                <span>{t('total')}</span>
                <span>{formatCurrency(selectedInvoice.total || 0)}</span>
              </div>
            </div>

            <div className="payment-section">
              {(() => {
                const isMaterialInvoice = isMaterialBill(selectedInvoice);
                const isRepairInvoice = !isMaterialInvoice; // More inclusive

                // ROLE SECURITY: Hide payment account details from Admins/Staff. Only Customer should see them to pay.
                if (currentUser?.role !== 'customer' && currentUser?.role !== 'coder') return null;

                // 1. Identify which accounts to show based on invoice type
                let displayAdminAccounts = [];
                if (isMaterialInvoice) {
                  const invManagerId = selectedInvoice.managerId || selectedInvoice.owner_id;
                  const ownManagerAccounts = invManagerId
                    ? adminPaymentDetails.filter(d => String(d.managerId) === String(invManagerId))
                    : [];
                  if (ownManagerAccounts.length > 0) {
                    displayAdminAccounts = ownManagerAccounts;
                  } else {
                    displayAdminAccounts = adminPaymentDetails.filter(detail => {
                      let role = detail.managerRole;
                      if (!role) {
                        const staffMember = staff.find(s => String(s.id) === String(detail.managerId));
                        role = staffMember?.role;
                      }
                      const r = String(role || '').toLowerCase();
                      return r === 'inventorymanager' || r === 'storekeeper';
                    });
                  }
                } else {
                  displayAdminAccounts = adminPaymentDetails.filter(detail => {
                    let role = detail.managerRole;
                    if (!role) {
                      const staffMember = staff.find(s => String(s.id) === String(detail.managerId));
                      role = staffMember?.role;
                      if (!role && currentUser && String(detail.managerId) === String(currentUser.id)) {
                        role = currentUser.role;
                      }
                    }
                    const r = String(role || '').toLowerCase();
                    return r !== 'inventorymanager' && r !== 'storekeeper';
                  });
                }

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
                    {/* Partition 1: Official Payment Target */}
                    {displayAdminAccounts.length > 0 ? (
                      <div className="payment-partition-group">
                        <div style={{
                          padding: '12px 20px',
                          background: isMaterialInvoice ? 'var(--secondary)' : 'var(--primary)',
                          color: 'white',
                          borderRadius: '12px 12px 0 0',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          fontWeight: '700',
                          fontSize: '0.95rem',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
                        }}>
                          {isMaterialInvoice ? <Package size={20} /> : <Building size={20} />}
                          {isMaterialInvoice
                            ? (selectedInvoice.managerName ? `${t("Pay to")}: ${selectedInvoice.managerName}` : t("Pay to: Spare Parts"))
                            : (t("Pay to: Admin"))}
                        </div>
                        <div style={{
                          padding: '20px',
                          background: 'white',
                          borderRadius: '0 0 12px 12px',
                          border: `2px solid ${isMaterialInvoice ? 'var(--secondary)' : 'var(--primary)'}`,
                          borderTop: 'none',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                          gap: '16px'
                        }}>
                          {displayAdminAccounts.map(detail => (
                            <div key={detail.id} style={{ padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                                {detail.type === 'bank' ? <Landmark size={14} color={isMaterialInvoice ? 'var(--secondary)' : 'var(--primary)'} /> : <Smartphone size={14} color={isMaterialInvoice ? 'var(--secondary)' : 'var(--primary)'} />}
                                <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', color: '#64748b' }}>{detail.provider}</span>
                              </div>
                              <div style={{ fontWeight: '600', fontSize: '0.9rem', marginBottom: '4px' }}>{detail.accountName}</div>
                              <div style={{
                                fontFamily: 'monospace',
                                fontSize: '1.15rem',
                                fontWeight: '800',
                                color: isMaterialInvoice ? 'var(--secondary)' : 'var(--primary)',
                                letterSpacing: '0.5px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between'
                              }}>
                                <span>
                                  {currentUser?.role === 'admin'
                                    ? `****${detail.accountNumber?.slice(-4)}`
                                    : detail.accountNumber}
                                </span>
                                {currentUser?.role !== 'admin' && (
                                  <button
                                    type="button"
                                    className="btn-icon"
                                    style={{ padding: '4px', background: 'transparent' }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      navigator.clipboard.writeText(detail.accountNumber);
                                      addNotification(t("Account number copied!"), 'success', currentUser?.id);
                                    }}
                                    title={t("Copy Account Number")}
                                  >
                                    <Copy size={16} />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p style={{ opacity: 0.5, fontStyle: 'italic', padding: '10px', textAlign: 'center', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                        {t("Please add payment accounts in settings.")}
                      </p>
                    )}

                    {/* Partition 2: Mechanic Bonus (Explicitly separated and strictly for customers) */}
                    {isRepairInvoice && (currentUser?.role === 'customer' || currentUser?.role === 'coder') && (() => {
                      let mechanicId = selectedInvoice.mechanicId;
                      if (!mechanicId && selectedInvoice.repairId) {
                        const repair = repairs.find(r => String(r.id) === String(selectedInvoice.repairId));
                        if (repair) mechanicId = repair.mechanicId;
                      }

                      let mechanic = staff.find(s => String(s.id) === String(mechanicId));
                      if (!mechanic && selectedInvoice.mechanicName) {
                        mechanic = staff.find(s => s.name?.toLowerCase() === selectedInvoice.mechanicName?.toLowerCase());
                      }
                      if (!mechanic && selectedInvoice.mechanicName) {
                        mechanic = { id: mechanicId, name: selectedInvoice.mechanicName };
                      }

                      if (!mechanic) return null;

                      const mechanicAccounts = mechanicPaymentDetails.filter(d => String(d.mechanicId) === String(mechanic.id));
                      if (mechanicAccounts.length === 0) return null;

                      return (
                        <div className="payment-partition-group">
                          <div style={{
                            padding: '10px 20px',
                            background: '#10b981',
                            color: 'white',
                            borderRadius: '12px 12px 0 0',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            fontWeight: '700',
                            fontSize: '0.9rem'
                          }}>
                            <DollarSign size={18} />
                            {t("Optional: Tip for Mechanic", { name: mechanic.name })}
                          </div>
                          <div style={{
                            padding: '16px',
                            background: 'rgba(16, 185, 129, 0.04)',
                            borderRadius: '0 0 12px 12px',
                            border: '2px solid #10b981',
                            borderTop: 'none',
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                            gap: '12px'
                          }}>
                            {mechanicAccounts.map(acc => (
                              <div key={acc.id} style={{ padding: '10px', background: 'white', borderRadius: '8px', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                                  {acc.type === 'bank' ? <Landmark size={12} color="#059669" /> : <Smartphone size={12} color="#059669" />}
                                  <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#059669' }}>{acc.provider}</span>
                                </div>
                                <div style={{ fontWeight: '600', fontSize: '0.85rem' }}>{acc.accountName}</div>
                                <div style={{ fontFamily: 'monospace', fontSize: '1rem', fontWeight: '700', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                  <span>{acc.accountNumber}</span>
                                  <button
                                    type="button"
                                    className="btn-icon"
                                    style={{ padding: '4px', background: 'transparent' }}
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      navigator.clipboard.writeText(acc.accountNumber);
                                      addNotification(t("Account number copied!"), 'success', currentUser?.id);
                                    }}
                                    title={t("Copy Account Number")}
                                  >
                                    <Copy size={14} color="#059669" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {displayAdminAccounts.length === 0 && (
                      <p style={{ opacity: 0.5, fontStyle: 'italic', padding: '10px', textAlign: 'center' }}>
                        {t("Please contact us for payment details.")}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {selectedInvoice.status === 'paid' && (
              <div className="payment-confirmation" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%) rotate(-15deg)', zIndex: 10, border: '5px solid var(--success)', padding: '20px 40px', background: 'rgba(255,255,255,0.9)', opacity: 0.8 }}>
                <h1 style={{ color: 'var(--success)', fontSize: '4rem', fontWeight: 900, margin: 0 }}>
                  {selectedInvoice.paymentMethod === 'cash' ? (t("PAID (CASH)")) : t('paid').toUpperCase()}
                </h1>
                <p style={{ fontWeight: 800 }}>{t("Verified on")} {formatDate(selectedInvoice.verifiedAt || new Date())}</p>
                {selectedInvoice.verifiedBy && <p style={{ fontWeight: 600, fontSize: '0.9rem', color: '#64748b', marginTop: 4, textAlign: 'center' }}>{t("By:")} {selectedInvoice.verifiedBy}</p>}
              </div>
            )}

            {selectedInvoice.hasProof && selectedInvoice.status !== 'paid' && (
              <div style={{ marginTop: 40, padding: 20, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                <h4 style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--primary)', marginBottom: 12 }}>
                  <Smartphone size={18} /> {t('pendingApproval')}
                </h4>
                <div style={{ fontSize: '0.9rem', color: '#475569' }}>
                  <p><strong>{t('transactionId')}:</strong> {selectedInvoice.proofDetails?.txId || '-'}</p>
                  <p><strong>{t('notes')}:</strong> {selectedInvoice.proofDetails?.note || '-'}</p>
                  <p><strong>Date:</strong> {formatDate(selectedInvoice.proofDetails?.date)}</p>
                  {selectedInvoice.proofDetails?.screenshot && (
                    <div style={{ marginTop: 12 }}>
                      <p style={{ fontWeight: 600, marginBottom: 8 }}>{t("Attached Photo:")}</p>
                      <img src={selectedInvoice.proofDetails.screenshot} alt="Payment Proof" style={{ maxWidth: '100%', maxHeight: '200px', borderRadius: 8, border: '1px solid var(--border)' }} />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Action Buttons (Strictly for Customer only) */}
            {['customer', 'coder'].includes(currentUser?.role) && (
              <div className="paper-actions" style={{ marginTop: '10px', padding: '10px', borderTop: '1px dashed #e2e8f0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'payment-submitted' && (
                  <button className="btn-primary" style={{ width: '100%', padding: '14px' }} onClick={() => setShowProofModal(true)}>
                    <Smartphone size={18} /> {t("Upload Payment Screenshot")}
                  </button>
                )}

                {/* STRICT: Only show Bonus button for repair invoices, NEVER for material/spare part invoices */}
                {(!isMaterialBill(selectedInvoice)) && (
                  (() => {
                    const hasSentBonus = bonuses.some(b => String(b.invoiceId) === String(selectedInvoice.id));

                    if (hasSentBonus) {
                      return (
                        <div style={{ textAlign: 'center', padding: 12, background: 'rgba(187, 247, 208, 0.2)', borderRadius: 8, color: '#166534', fontWeight: 600, border: '1px solid #86efac' }}>
                          <CheckCircle2 size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                          {t("Bonus already sent for this job")}
                        </div>
                      );
                    }

                    return (
                      <button
                        className="give-bonus-btn"
                        style={{ width: '100%', padding: '14px' }}
                        onClick={() => setShowBonusModal(true)}
                      >
                        <DollarSign size={18} />
                        {(() => {
                          let mechanicId = selectedInvoice.mechanicId;
                          if (!mechanicId && selectedInvoice.repairId) {
                            const repair = repairs.find(r => String(r.id) === String(selectedInvoice.repairId));
                            if (repair) mechanicId = repair.mechanicId;
                          }
                          const mechanic = staff.find(s => String(s.id) === String(mechanicId));
                          if (mechanic) {
                            return language === 'en' ? `Give ${mechanic.name} a Bonus` : `ለ${mechanic.name} ጉርሻ ይስጡ`;
                          }
                          return t("Give Mechanic Bonus (Optional)");
                        })()}
                      </button>
                    );
                  })()
                )}

                {selectedInvoice.status === 'payment-submitted' && (
                  <div style={{ textAlign: 'center', padding: 12, background: '#f0fdf4', borderRadius: 8, color: '#16a34a', fontWeight: 600, border: '1px solid #bbf7d0' }}>
                    {t("Payment submitted. Awaiting verification.")}
                  </div>
                )}
              </div>
            )}
            {(selectedInvoice.hasProof || selectedInvoice.status === 'payment-submitted' || !!selectedInvoice.proofDetails?.screenshot) &&
              (['admin', 'cashier', 'coder', 'manager', 'inventorymanager', 'storekeeper'].includes(userRole) || currentUser?.permissions?.includes('all') || currentUser?.permissions?.includes('billing_manage')) && (
                <div className="verification-panel glass-panel" style={{
                  width: '100%',
                  maxWidth: '800px',
                  padding: 20,
                  border: '2px solid var(--primary)',
                  borderRadius: 16,
                  background: 'white',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.05)',
                  marginTop: '10px'
                }}>
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--primary)', marginBottom: 15, fontSize: '1.1rem' }}>
                    <CheckCircle size={20} /> {t("Payment Verification")}
                  </h4>

                  <div style={{ marginBottom: 15, fontSize: '0.95rem', background: 'var(--bg-main)', padding: '15px', borderRadius: '12px', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: 12 }}>
                      <p style={{ margin: 0 }}><strong>TX ID:</strong> {selectedInvoice.proofDetails?.txId || 'N/A'}</p>
                      <p style={{ margin: 0, textAlign: 'right' }}><strong>Time:</strong> {formatDate(selectedInvoice.proofDetails?.date)}</p>
                    </div>

                    {selectedInvoice.proofDetails?.screenshot ? (
                      <div style={{ marginTop: 12 }}>
                        <p style={{ fontWeight: 700, marginBottom: 10, color: 'var(--text-main)', fontSize: '0.85rem', textTransform: 'uppercase', opacity: 0.7 }}>
                          {t("Payment Screenshot (Click to View)")}
                        </p>
                        <div
                          onClick={() => setShowImageModal(selectedInvoice.proofDetails.screenshot)}
                          style={{
                            position: 'relative',
                            borderRadius: 12,
                            cursor: 'zoom-in',
                            width: 'fit-content',
                            margin: '0 auto',
                            padding: '4px',
                            background: 'white',
                            border: '2px solid var(--primary)',
                            transition: 'transform 0.2s ease'
                          }}
                          onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.05)'}
                          onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
                        >
                          <img
                            src={selectedInvoice.proofDetails.screenshot}
                            alt="Payment Proof"
                            style={{ width: '150px', height: '150px', borderRadius: 8, objectFit: 'cover' }}
                          />
                          <div style={{
                            position: 'absolute',
                            top: -10,
                            right: -10,
                            background: 'var(--primary)',
                            color: 'white',
                            width: 32,
                            height: 32,
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                          }}>
                            <Search size={18} />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div style={{ padding: '20px', textAlign: 'center', background: '#fef2f2', borderRadius: '12px', border: '1px dashed #ef4444', color: '#b91c1c' }}>
                        <AlertCircle size={24} style={{ marginBottom: 8 }} />
                        <p style={{ fontWeight: 700, margin: 0 }}>{t("No screenshot uploaded!")}</p>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 12 }}>
                    {selectedInvoice.status === 'paid' ? (
                      <button
                        type="button"
                        disabled
                        className="btn-primary flex-1"
                        style={{
                          padding: '14px',
                          borderRadius: '12px',
                          fontWeight: 800,
                          background: '#16a34a',
                          color: '#ffffff',
                          border: 'none',
                          fontSize: '1rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          cursor: 'default',
                          opacity: 0.95
                        }}
                      >
                        <CheckCircle2 size={20} /> {t("Verified") || "Verified"}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn-primary flex-1"
                          style={{ padding: '14px', borderRadius: '12px', fontWeight: 800, background: 'var(--success)', border: 'none', fontSize: '1rem' }}
                          onClick={() => updateInvoiceStatus(selectedInvoice.id, 'paid')}
                        >
                          {t("Verify")}
                        </button>
                        <button
                          type="button"
                          className="btn-outline-danger"
                          style={{ padding: '14px', borderRadius: '12px', fontWeight: 800, fontSize: '1rem' }}
                          onClick={() => updateInvoiceStatus(selectedInvoice.id, 'rejected')}
                        >
                          {t("Reject")}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

            {selectedInvoice.status !== 'paid' && (() => {
              const isRepairInv = selectedInvoice.invoice_type === 'repair' || (!selectedInvoice.materialRequestId && selectedInvoice.invoice_type !== 'inventory');
              const isInventoryInv = selectedInvoice.invoice_type === 'inventory' || !!selectedInvoice.materialRequestId;
              const role = currentUser?.role;

              const canProcessCash = (isRepairInv && ['admin', 'cashier', 'coder'].includes(role)) ||
                (isInventoryInv && ['inventoryManager', 'storekeeper', 'manager'].includes(role));

              if (!canProcessCash) return null;

              return (
                <div className="cash-payment-panel glass-panel" style={{
                  marginTop: '20px',
                  padding: '20px',
                  border: '2px dashed #10b981',
                  borderRadius: '16px',
                  background: '#f0fdf4',
                  width: '100%',
                  maxWidth: '800px',
                }}>
                  <h4 style={{ color: '#059669', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1.1rem' }}>
                    <Wallet size={20} /> {t("Direct Cash Payment")}
                  </h4>
                  <p style={{ fontSize: '0.9rem', color: '#166534', marginBottom: '15px' }}>
                    {t("Mark this invoice as paid immediately via cash. No screenshot required.")}
                  </p>
                  <button
                    className="btn-primary"
                    style={{ width: '100%', padding: '14px', background: '#10b981', border: 'none', fontWeight: 'bold', fontSize: '1.05rem', color: 'white', borderRadius: '10px' }}
                    onClick={() => requestConfirmation(t("Confirm cash payment?"), () => updateInvoiceStatus(selectedInvoice.id, 'paid', 'cash'))}
                  >
                    <CheckCircle size={18} style={{ marginRight: '8px' }} />
                    {language === 'en' ? `Mark as Paid (Cash) - ${getCurrencySymbol(currency)} ${selectedInvoice.total?.toLocaleString()}` : `በጥሬ ገንዘብ ተከፍሏል - ${getCurrencySymbol(currency)} ${selectedInvoice.total?.toLocaleString()}`}
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    );
  };

  const renderSettings = () => (
    <div className="settings-grid">
      {!isInventoryRole && (
      <div className="settings-card" style={{ gridColumn: '1 / -1' }}>
        <h2><Settings size={24} /> {t("Global Billing Preferences")}</h2>
        <form onSubmit={handleSaveGlobalSettings} className="glass-panel billing-preferences-form">
          <div className="form-group">
            <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('tax')} (%)</label>
            <input
              type="number"
              className="auth-input"
              value={billingForm.taxRate || ''}
              onChange={(e) => setBillingForm({ ...billingForm, taxRate: e.target.value })}
              required
            />
          </div>
          <div className="form-group">
            <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('currency')}</label>
            <select
              className="auth-input"
              value={billingForm.currency}
              onChange={(e) => setBillingForm({ ...billingForm, currency: e.target.value })}
              style={{ backgroundColor: '#ffffff', color: '#000000' }}
            >
              <option value="ETB">ETB (Birr)</option>
            </select>
          </div>
          <button type="submit" className="btn-primary" style={{ padding: '12px' }}>
            <Save size={18} /> {t('saveChanges')}
          </button>
        </form>
      </div>
      )}

      <div className="settings-card settings-card-bank">
        <div className="settings-card-banner bank-banner">
          <div className="banner-icon"><Landmark size={22} /></div>
          <div>
            <h2>{t('bankTransfer')}</h2>
            <p>{isInventoryRole ? (t('Your spare parts bank accounts') || 'Your spare parts bank accounts') : (t('Official garage bank accounts') || 'Official garage bank accounts')}</p>
          </div>
        </div>
        <div className="payment-details-list">
          {isBillingLoading ? (
            <div style={{ padding: '24px', display: 'flex', alignItems: 'center', gap: 12, color: 'var(--text-secondary)' }}>
              <div className="billing-spinner" style={{ width: 24, height: 24 }} />
              <span style={{ fontSize: '0.9rem' }}>Loading bank accounts…</span>
            </div>
          ) : adminPaymentDetails.filter(d => d.type === 'bank' && (currentUser.role === 'admin' || currentUser.role === 'coder' || String(d.managerId) === String(currentUser.id))).map(detail => (
            <div key={detail.id} className="detail-item payment-account-item bank-item">
              <div className="account-info">
                <span className="provider-pill bank-pill">{detail.provider}</span>
                <p className="account-holder">{detail.accountName}</p>
                <p className="account-number">{currentUser?.role === 'admin' && String(detail.managerId) !== String(currentUser.id) ? `****${detail.accountNumber?.slice(-4)}` : detail.accountNumber}</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {(currentUser.role === 'coder' || String(detail.managerId) === String(currentUser.id)) && (
                  <button className="billing-action-btn" onClick={() => handleEditAccount(detail)}><Edit2 size={16} /></button>
                )}
                <button className="billing-action-btn delete-btn" onClick={() => deletePaymentDetail(detail.id)}><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
          <button className="add-account-btn bank-add-btn" onClick={() => { setEditingAccountId(null); setShowAccountModal('bank'); }}><Plus size={16} /> {t('addAccount')}</button>
        </div>
      </div>
      <div className="settings-card settings-card-phone">
        <div className="settings-card-banner phone-banner">
          <div className="banner-icon"><Smartphone size={22} /></div>
          <div>
            <h2>{t('phonePayment')}</h2>
            <p>{isInventoryRole ? (t('Your spare parts mobile banking') || 'Your spare parts mobile banking') : (t('Mobile money & wallet accounts') || 'Mobile money & wallet accounts')}</p>
          </div>
        </div>
        <div className="payment-details-list">
          {isBillingLoading ? (
            <div style={{ padding: '24px', display: 'flex', alignItems: 'center', gap: 12, color: 'var(--text-secondary)' }}>
              <div className="billing-spinner" style={{ width: 24, height: 24 }} />
              <span style={{ fontSize: '0.9rem' }}>Loading mobile accounts…</span>
            </div>
          ) : adminPaymentDetails.filter(d => d.type === 'phone' && (currentUser.role === 'admin' || currentUser.role === 'coder' || String(d.managerId) === String(currentUser.id))).map(detail => (
            <div key={detail.id} className="detail-item payment-account-item phone-item">
              <div className="account-info">
                <span className="provider-pill phone-pill">{detail.provider}</span>
                <p className="account-holder">{detail.accountName}</p>
                <p className="account-number">{detail.accountNumber}</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="billing-action-btn" onClick={() => handleEditAccount(detail)}><Edit2 size={16} /></button>
                <button className="billing-action-btn delete-btn" onClick={() => deletePaymentDetail(detail.id)}><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
          <button className="add-account-btn phone-add-btn" onClick={() => { setEditingAccountId(null); setShowAccountModal('phone'); }}><Plus size={16} /> {t('addAccount')}</button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="page-content billing-page" id="top-of-billing">
      <div className="page-header">
        <div className="header-title">
          <div className="icon-wrapper"><CreditCard size={28} /></div>
          <div>
            <h1>{t('billing')}</h1>
            <p className="subtitle">{t("Manage invoices and multi-currency payments.")}</p>
          </div>
        </div>
        {renderTabs()}
      </div>

      <div className="billing-content">
        {activeTab === 'invoices' && (
          <div className={`billing-layout ${showMobileDetail ? 'viewing-detail' : ''}`}>
            <div className="invoice-list-section">
              <div style={{ padding: 16, borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(currentUser?.permissions?.includes('all') || (currentUser?.permissions?.includes('billing_manage') && !['inventoryManager', 'storekeeper'].includes(currentUser?.role))) && (
                    <button className="btn-primary" style={{ width: '100%', padding: '12px' }} onClick={() => { setPrefillInvoice(null); setShowInvoiceForm(true); }}>
                      <FilePlus size={20} /> {t("Create New Invoice")}
                    </button>
                )}
                {isInventoryRole ? (
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary)', background: 'rgba(67, 97, 238, 0.08)', padding: '8px 12px', borderRadius: 8, textAlign: 'center' }}>
                    {t("Material Request Bills Only")}
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[
                      { key: 'all', label: t('All') },
                      { key: 'material', label: t('Material Bills') || 'Material Bills' },
                      { key: 'repair', label: t('Repair Bills') || 'Repair Bills' }
                    ].map(tab => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setInvoiceTypeFilter(tab.key)}
                        style={{
                          flex: 1,
                          padding: '7px 8px',
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          background: invoiceTypeFilter === tab.key ? 'var(--primary)' : 'var(--bg-main)',
                          color: invoiceTypeFilter === tab.key ? '#fff' : 'var(--text-secondary)',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="invoice-list">
                {renderInvoiceList()}
              </div>
            </div>
            {renderInvoiceDetail()}
          </div>
        )}

        {/* --- Full Image Zoom Modal --- */}
        {showImageModal && (
          <div style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.9)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}>
            <button
              onClick={() => setShowImageModal(null)}
              style={{
                position: 'absolute',
                top: 20, right: 20,
                background: 'white',
                border: 'none',
                borderRadius: '50%',
                width: 40, height: 40,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
              }}
            >
              <X size={24} />
            </button>
            <div style={{
              flex: 1,
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden'
            }}>
              <img
                src={showImageModal}
                alt="Zoomed"
                style={{
                  maxWidth: '95vw',
                  maxHeight: '85vh',
                  objectFit: 'contain',
                  borderRadius: 8,
                  boxShadow: '0 10px 40px rgba(0,0,0,0.5)'
                }}
              />
            </div>
            <div style={{ marginTop: 20, display: 'flex', gap: 15 }}>
              <a
                href={showImageModal}
                download="payment_proof.png"
                className="btn-primary"
                style={{ padding: '10px 24px', display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none' }}
              >
                <Download size={18} /> {t("Download Full Image")}
              </a>
            </div>
          </div>
        )}

        {showInvoiceForm && (
          <InvoiceForm
            prefill={prefillInvoice}
            onClose={() => { setShowInvoiceForm(false); setPrefillInvoice(null); }}
            onSave={handleSaveInvoice}
          />
        )}

        {showProofModal && (
          <div className="modal-overlay" onClick={() => setShowProofModal(false)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{
              maxWidth: '400px',
              width: '92%',
              height: '500px',
              display: 'flex',
              flexDirection: 'column',
              padding: 0,
              backgroundColor: 'var(--bg-card)',
              borderRadius: '20px',
              overflow: 'hidden',
              boxShadow: '0 25px 50px rgba(0,0,0,0.5)',
              margin: 'auto'
            }}>

              <div className="modal-header" style={{
                flexShrink: 0,
                padding: '16px 20px',
                borderBottom: '1px solid var(--border)',
                background: 'var(--primary)',
                color: 'white',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                zIndex: 10
              }}>
                <h2 style={{ fontSize: '1.1rem', margin: 0, fontWeight: 700, color: 'white' }}>{t('uploadProof')}</h2>
                <button type="button" className="close-modal-btn" style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: '50%', width: '36px', height: '36px', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} onClick={() => setShowProofModal(false)}>
                  <X size={20} />
                </button>
              </div>

              {/* Scrollable Body container with minHeight: 0 to force flexbox shrinking */}
              <div className="modal-body" style={{
                flex: 1,
                overflowY: 'auto',
                minHeight: 0,
                padding: '20px',
                WebkitOverflowScrolling: 'touch'
              }}>
                <form id="perfect-proof-form" onSubmit={handleSubmitProof}>
                  <div className="form-group" style={{ marginBottom: 20 }}>
                    <label style={{ fontWeight: 600, display: 'block', marginBottom: 8 }}>{t('transactionId')}</label>
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="e.g. TXN1000200"
                      value={proofData.txId}
                      onChange={(e) => setProofData({ ...proofData, txId: e.target.value })}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 20 }}>
                    <label style={{ fontWeight: 600, display: 'block', marginBottom: 8 }}>{t('notes')}</label>
                    <textarea
                      className="auth-input"
                      rows="2"
                      placeholder={t("Sender name, details...")}
                      value={proofData.note}
                      onChange={(e) => setProofData({ ...proofData, note: e.target.value })}
                    ></textarea>
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 600, display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      {t('screenshot')} *
                      {proofData.screenshot && (
                        <button type="button" onClick={() => setProofData({ ...proofData, screenshot: null })} style={{ color: 'var(--danger)', fontSize: '0.8rem', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>
                          {t("Remove")}
                        </button>
                      )}
                    </label>

                    <label
                      htmlFor="perfect-file-input"
                      style={{
                        border: '2px dashed var(--primary)',
                        borderRadius: '12px',
                        padding: '16px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        background: proofData.screenshot ? 'rgba(67, 97, 238, 0.05)' : 'var(--bg-main)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        minHeight: '120px',
                        overflow: 'hidden'
                      }}
                    >
                      <input
                        id="perfect-file-input"
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onloadend = () => {
                              const img = new Image();
                              img.onload = () => {
                                const canvas = document.createElement('canvas');
                                const targetWidth = Math.min(800, img.width || 800);
                                const scaleSize = targetWidth / (img.width || targetWidth);
                                canvas.width = targetWidth;
                                canvas.height = Math.round((img.height || 600) * scaleSize);
                                const ctx = canvas.getContext('2d');
                                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                                const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
                                setProofData(prev => ({ ...prev, screenshot: dataUrl }));
                              };
                              img.onerror = () => {
                                setProofData(prev => ({ ...prev, screenshot: reader.result }));
                              };
                              img.src = reader.result;
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                      {proofData.screenshot ? (
                        <div style={{ textAlign: 'center', width: '100%' }}>
                          <img src={proofData.screenshot} style={{ maxWidth: '100%', maxHeight: '160px', borderRadius: '8px', objectFit: 'contain' }} alt="Receipt" />
                          <p style={{ marginTop: 8, color: 'var(--success)', fontWeight: 700, fontSize: '0.85rem' }}>✓ {t("Ready to Send")}</p>
                        </div>
                      ) : (
                        <div style={{ opacity: 0.6, textAlign: 'center' }}>
                          <Smartphone size={36} style={{ marginBottom: 8, color: 'var(--primary)' }} />
                          <p style={{ fontWeight: 600, fontSize: '0.9rem', margin: 0 }}>{t("Tap to pick receipt photo")}</p>
                        </div>
                      )}
                    </label>
                  </div>
                </form>
              </div>

              {/* Fixed Footer */}
              <div className="modal-footer" style={{
                flexShrink: 0,
                padding: '16px 20px',
                borderTop: '1px solid var(--border)',
                background: 'var(--bg-card)',
                display: 'flex',
                zIndex: 10
              }}>
                <button
                  type="submit"
                  form="perfect-proof-form"
                  className="btn-primary"
                  disabled={isSubmittingProof}
                  style={{
                    width: '100%',
                    padding: '14px',
                    borderRadius: '12px',
                    fontSize: '1.05rem',
                    fontWeight: 700,
                    boxShadow: '0 4px 12px rgba(67, 97, 238, 0.2)'
                  }}
                >
                  {isSubmittingProof ? (t('Submitting...') || 'Submitting...') : t('submitConfirmation')}
                </button>
              </div>

            </div>
          </div>
        )}

        {showAccountModal && (
          <div className="modal-overlay" onClick={() => { setShowAccountModal(null); setEditingAccountId(null); }}>
            <div className="modal-content account-modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440, width: '92%', padding: 0, overflow: 'hidden', borderRadius: 18 }}>
              <div
                className="modal-header"
                style={{
                  flexShrink: 0,
                  padding: '18px 22px',
                  background: showAccountModal === 'bank'
                    ? 'linear-gradient(135deg, #4361ee, #3a0ca3)'
                    : 'linear-gradient(135deg, #059669, #0d9488)',
                  color: 'white',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}
              >
                <h2 style={{ margin: 0, color: 'white', display: 'flex', alignItems: 'center', gap: 10, fontSize: '1.15rem' }}>
                  {showAccountModal === 'bank' ? <Landmark size={20} /> : <Smartphone size={20} />}
                  {editingAccountId ? (t("Edit Account")) : (showAccountModal === 'bank' ? t('addAccount') : t('phonePayment'))}
                </h2>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ background: 'rgba(255,255,255,0.2)', color: 'white', border: 'none', borderRadius: '50%', width: 34, height: 34 }}
                  onClick={() => { setShowAccountModal(null); setEditingAccountId(null); }}
                >
                  <X size={18} />
                </button>
              </div>
              <form className="modal-body" onSubmit={handleAddAccount} style={{ padding: '22px' }}>
                <div className="form-group" style={{ marginBottom: 16 }}>
                  <label>{showAccountModal === 'bank' ? t('bankName') : t('appType')}</label>
                  <select
                    className="auth-input"
                    required
                    value={newAccount.provider}
                    onChange={(e) => setNewAccount({ ...newAccount, provider: e.target.value })}
                  >
                    <option value="">-- {t('select')} --</option>
                    {showAccountModal === 'bank' ? (
                      <>
                        <option value="Commercial Bank of Ethiopia (CBE)">Commercial Bank of Ethiopia (CBE)</option>
                        <option value="Awash Bank">Awash Bank</option>
                        <option value="Dashen Bank">Dashen Bank</option>
                        <option value="Bank of Abyssinia">Bank of Abyssinia</option>
                        <option value="Hibret Bank">Hibret Bank</option>
                        <option value="Zemen Bank">Zemen Bank</option>
                        <option value="Wegagen Bank">Wegagen Bank</option>
                        <option value="Cooperative Bank of Oromia">Cooperative Bank of Oromia</option>
                        <option value="Nib International Bank">Nib International Bank</option>
                        <option value="Other Bank">Other</option>
                      </>
                    ) : (
                      <>
                        <option value="Telebirr">Telebirr</option>
                        <option value="CBE Birr">CBE Birr</option>
                        <option value="M-Pesa">M-Pesa</option>
                        <option value="Awash Birr">Awash Birr</option>
                        <option value="HelloCash">HelloCash</option>
                        <option value="Other Mobile Money">Other</option>
                      </>
                    )}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 16 }}>
                  <label>{showAccountModal === 'bank' ? t('accountHolder') : t('receiverName')}</label>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder="Name"
                    required
                    value={newAccount.accountName}
                    onChange={(e) => setNewAccount({ ...newAccount, accountName: e.target.value })}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 16 }}>
                  <label>{t('accountNumber')} / {t('phone')}</label>
                  <input
                    type="text"
                    className="auth-input"
                    placeholder={showAccountModal === 'bank' ? "1000..." : "09..."}
                    required
                    value={newAccount.accountNumber}
                    onChange={(e) => setNewAccount({ ...newAccount, accountNumber: e.target.value })}
                  />
                </div>
                {showAccountModal === 'bank' && (
                  <div className="form-group" style={{ marginBottom: 24 }}>
                    <label>{t('branch')} ({t("Opt.")})</label>
                    <input
                      type="text"
                      className="auth-input"
                      placeholder="e.g. Bole Branch"
                      value={newAccount.branch}
                      onChange={(e) => setNewAccount({ ...newAccount, branch: e.target.value })}
                    />
                  </div>
                )}
                <button type="submit" className="btn-primary" style={{ width: '100%', padding: '12px' }}>
                  {editingAccountId ? t('saveChanges') : t('add')}
                </button>
              </form>
            </div>
          </div>
        )}

        {showBonusModal && (
          <div className="modal-overlay" onClick={() => setShowBonusModal(false)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{
              maxWidth: '400px',
              width: '92%',
              height: '500px',
              display: 'flex',
              flexDirection: 'column',
              padding: 0,
              backgroundColor: 'var(--bg-card)',
              borderRadius: '20px',
              overflow: 'hidden',
              boxShadow: '0 25px 50px rgba(0,0,0,0.5)',
              margin: 'auto'
            }}>

              <div className="modal-header" style={{
                flexShrink: 0,
                padding: '16px 20px',
                borderBottom: '1px solid var(--border)',
                background: '#10b981',
                color: 'white',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                zIndex: 10
              }}>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, margin: 0, fontSize: '1.1rem', color: 'white' }}>
                  <DollarSign size={20} />
                  {t("Pay to Mechanic")}
                </h2>
                <button type="button" className="close-modal-btn" style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: '50%', width: '36px', height: '36px', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} onClick={() => setShowBonusModal(false)}>
                  <X size={20} />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="modal-body" style={{
                flex: 1,
                overflowY: 'auto',
                minHeight: 0,
                padding: '20px',
                WebkitOverflowScrolling: 'touch'
              }}>
                {(() => {
                  let mechanicId = selectedInvoice.mechanicId;
                  if (!mechanicId && selectedInvoice.repairId) {
                    const repair = repairs.find(r => String(r.id) === String(selectedInvoice.repairId));
                    if (repair) mechanicId = repair.mechanicId;
                  }

                  let mechanic = staff.find(s => String(s.id) === String(mechanicId));

                  // New Robust Fallback: Search by name if ID fails
                  if (!mechanic && selectedInvoice.mechanicName) {
                    mechanic = staff.find(s => s.name?.toLowerCase() === selectedInvoice.mechanicName?.toLowerCase());
                  }

                  // Final Fallback: Fake object for old invoices/missing staff
                  if (!mechanic && selectedInvoice.mechanicName) {
                    mechanic = { id: mechanicId, name: selectedInvoice.mechanicName };
                  }

                  if (!mechanic) return (
                    <div style={{ textAlign: 'center', padding: '60px 20px' }}>
                      <AlertCircle size={64} style={{ opacity: 0.1, marginBottom: 20, color: 'var(--danger)' }} />
                      <h3 style={{ margin: '0 0 10px 0', color: 'var(--text-primary)' }}>
                        {t("Mechanic Not Found")}
                      </h3>
                      <p style={{ fontWeight: 500, color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.5 }}>
                        {t("We couldn\'t find the assigned mechanic for this job. Please contact the front desk to give a bonus.")}
                      </p>
                      <button
                        className="btn-text"
                        onClick={() => setShowBonusModal(false)}
                        style={{ marginTop: 24, fontWeight: 700, color: 'var(--primary)' }}
                      >
                        {t("← Back to Invoice")}
                      </button>
                    </div>
                  );

                  // PERFECT FIX: Hybrid lookup (ID + Name) to catch all edge cases
                  const accounts = mechanicPaymentDetails.filter(d => {
                    // 1. Primary: Direct ID match
                    const idMatch = d.mechanicId && mechanic.id && String(d.mechanicId) === String(mechanic.id);
                    if (idMatch) return true;

                    // 2. Secondary: Name match (if name is stored on account)
                    const nameOnAccountMatch = d.mechanicName && mechanic.name && d.mechanicName.toLowerCase() === mechanic.name.toLowerCase();
                    if (nameOnAccountMatch) return true;

                    // 3. Tertiary: Cross-reference (if ID points to a staff member with the same name)
                    if (d.mechanicId && mechanic.name) {
                      const staffMember = staff.find(s => String(s.id) === String(d.mechanicId));
                      if (staffMember && staffMember.name?.toLowerCase() === mechanic.name.toLowerCase()) return true;
                    }

                    return false;
                  });

                  return (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', padding: '12px', background: '#f0fdf4', borderRadius: '12px', border: '1px solid #bbf7d0' }}>
                        <div style={{ width: '40px', height: '40px', background: '#10b981', color: 'white', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '1.2rem', flexShrink: 0 }}>
                          {mechanic.name?.charAt(0)}
                        </div>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '1.1rem', color: 'black' }}>{mechanic.name}</div>
                          <div style={{ fontSize: '0.8rem', color: '#059669' }}>{t("Assigned Mechanic")}</div>
                        </div>
                      </div>

                      {accounts.length > 0 ? (
                        <div style={{ display: 'grid', gap: '16px', marginBottom: '20px' }}>
                          {accounts.map(acc => (
                            <div key={acc.id} className="glass-panel" style={{
                              padding: '20px',
                              background: 'white',
                              borderRadius: '16px',
                              border: '2px solid #e2e8f0',
                              position: 'relative',
                              boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                            }}>
                              <div style={{
                                position: 'absolute',
                                top: 0,
                                right: 0,
                                padding: '6px 12px',
                                background: acc.type === 'bank' ? 'linear-gradient(135deg, #3b82f6, #2563eb)' : 'linear-gradient(135deg, #10b981, #059669)',
                                color: 'white',
                                fontSize: '0.75rem',
                                fontWeight: 800,
                                borderRadius: '0 0 0 12px'
                              }}>
                                {acc.type === 'bank' ? (t("BANK")) : (t("MOBILE"))}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                                <div style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '8px',
                                  background: '#f1f5f9',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center'
                                }}>
                                  {acc.type === 'bank' ? <Landmark size={18} color="#3b82f6" /> : <Smartphone size={18} color="#10b981" />}
                                </div>
                                <span style={{ fontWeight: 800, color: '#475569', fontSize: '1rem' }}>{acc.provider}</span>
                              </div>

                              <div style={{
                                background: '#f8fafc',
                                padding: '12px 16px',
                                borderRadius: '12px',
                                border: '1px solid #e2e8f0',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginBottom: '10px'
                              }}>
                                <div style={{ fontSize: '1.3rem', fontWeight: 800, fontFamily: 'monospace', color: '#1e293b', letterSpacing: '1px' }}>
                                  {currentUser?.role === 'admin'
                                    ? `****${acc.accountNumber?.slice(-4)}`
                                    : acc.accountNumber}
                                </div>
                                {currentUser?.role !== 'admin' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(acc.accountNumber);
                                      addNotification(t("Account number copied!"), 'success');
                                    }}
                                    style={{
                                      background: 'var(--primary)',
                                      color: 'white',
                                      border: 'none',
                                      padding: '6px 10px',
                                      borderRadius: '6px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {t("COPY")}
                                  </button>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#64748b' }}>
                                  {acc.accountName}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ textAlign: 'center', padding: '30px 20px', background: '#fff1f2', borderRadius: '12px', border: '1px solid #fecaca', marginBottom: '20px' }}>
                          <AlertCircle size={32} color="#e11d48" style={{ marginBottom: 12 }} />
                          <p style={{ fontWeight: 600, color: '#9f1239' }}>{t("Mechanic has not added payment details yet.")}</p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <form id="perfect-bonus-form" onSubmit={handleSendBonus}>
                  <div className="form-group" style={{ marginBottom: 16 }}>
                    <label style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 8, display: 'block' }}>{t('Bonus Amount (ETB)')}</label>
                    <input
                      type="number"
                      className="auth-input"
                      placeholder={t("Enter amount")}
                      value={bonusAmount}
                      onChange={(e) => setBonusAmount(e.target.value)}
                      required
                      style={{ background: 'var(--bg-main)' }}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      {t('Payment Screenshot')}
                      {bonusScreenshot && (
                        <button type="button" onClick={() => setBonusScreenshot(null)} style={{ color: 'var(--danger)', fontSize: '0.8rem', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>
                          {t('Remove')}
                        </button>
                      )}
                    </label>
                    <label
                      style={{
                        border: '2px dashed var(--primary)',
                        borderRadius: 12,
                        padding: 16,
                        textAlign: 'center',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        minHeight: '120px',
                        background: bonusScreenshot ? 'rgba(67, 97, 238, 0.05)' : 'var(--bg-main)'
                      }}
                    >
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        required={!bonusScreenshot}
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onloadend = () => setBonusScreenshot(reader.result);
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                      {bonusScreenshot ? (
                        <div style={{ position: 'relative', width: '100%' }}>
                          <img src={bonusScreenshot} style={{ maxWidth: '100%', maxHeight: '160px', borderRadius: 8, objectFit: 'contain' }} alt="Bonus Proof" />
                          <div style={{ marginTop: 8, color: 'var(--success)', fontWeight: 700, fontSize: '0.8rem' }}>✓ {t('Image Selected')}</div>
                        </div>
                      ) : (
                        <div style={{ opacity: 0.6 }}>
                          <ImageIcon size={32} style={{ marginBottom: 8, color: 'var(--primary)' }} />
                          <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{t('Tap to upload proof of transfer')}</div>
                        </div>
                      )}
                    </label>
                  </div>
                </form>
              </div>

              {/* Fixed Footer */}
              <div className="modal-footer" style={{
                flexShrink: 0,
                padding: '16px 20px',
                borderTop: '1px solid var(--border)',
                background: 'var(--bg-card)',
                display: 'flex',
                zIndex: 10
              }}>
                <button
                  type="submit"
                  form="perfect-bonus-form"
                  className="btn-primary"
                  style={{
                    width: '100%',
                    padding: '14px',
                    borderRadius: '12px',
                    fontSize: '1.05rem',
                    fontWeight: 700,
                    background: '#10b981',
                    border: 'none',
                    color: 'white',
                    boxShadow: '0 4px 12px rgba(16, 185, 129, 0.2)'
                  }}
                >
                  {t("Send Bonus")}
                </button>
              </div>
            </div>
          </div>
        )}
        {activeTab === 'payments' && canManageFinanceTabs && (
          <div className="glass-card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
              <div>
                <h2 style={{ margin: 0 }}>{t('Payments Collection')}</h2>
                <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                  {t('Collect customer payments, verify transfers, and review paid transactions')}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ padding: '8px 14px', borderRadius: 10, background: 'rgba(16,185,129,0.12)', color: '#10b981', fontWeight: 700 }}>
                  {t('Collected')}: {Number(stats.paid || 0).toLocaleString()} {billingSettings.currency || 'ETB'}
                </div>
                <div style={{ padding: '8px 14px', borderRadius: 10, background: 'rgba(245,158,11,0.12)', color: '#f59e0b', fontWeight: 700 }}>
                  {t('Pending')}: {Number(stats.unpaid || 0).toLocaleString()} {billingSettings.currency || 'ETB'}
                </div>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>{t('Invoice #')}</th>
                    <th>{t('Customer')}</th>
                    <th>{t('Amount')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('Method')}</th>
                    <th>{t('Date')}</th>
                    <th>{t('Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleInvoices.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24 }}>{t('No payment records found')}</td></tr>
                  ) : (
                    visibleInvoices.map(inv => (
                      <tr key={inv.id}>
                        <td style={{ fontWeight: 700 }}>{inv.id}</td>
                        <td>{inv.customerName || '—'}</td>
                        <td style={{ fontWeight: 600 }}>{Number(inv.total || 0).toLocaleString()} {billingSettings.currency || 'ETB'}</td>
                        <td>
                          <span className={`status-badge ${inv.status === 'paid' ? 'status-completed' : 'status-pending'}`}>
                            {inv.status}
                          </span>
                        </td>
                        <td>{inv.paymentMethod || '—'}</td>
                        <td>{formatDate ? formatDate(inv.date) : new Date(inv.date).toLocaleDateString()}</td>
                        <td style={{ display: 'flex', gap: 6 }}>
                          {inv.status !== 'paid' && (
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                              onClick={() => updateInvoiceStatus(inv.id, 'paid', 'Cash')}
                            >
                              {t('Receive Cash')}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                            onClick={() => { setSelectedInvoice(inv); setActiveTab('invoices'); setShowMobileDetail(true); }}
                          >
                            {t('View')}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'expenses' && canManageFinanceTabs && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
            <form
              className="glass-card"
              style={{ padding: 20 }}
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.createExpense(expenseForm);
                  setExpenseForm({ title: '', category: 'Operations', amount: '', paymentMethod: 'Cash', reference: '', notes: '' });
                  loadExpenses();
                } catch (err) {
                  alert(err.message || 'Failed to record expense');
                }
              }}
            >
              <h3 style={{ marginTop: 0 }}>{t('Record Garage Expense')}</h3>
              <div className="form-group">
                <label>{t('Expense Title')} *</label>
                <input className="auth-input" required value={expenseForm.title} onChange={e => setExpenseForm({ ...expenseForm, title: e.target.value })} placeholder="e.g. Workshop Supplies" />
              </div>
              <div className="form-group">
                <label>{t('Category')}</label>
                <select className="auth-input" value={expenseForm.category} onChange={e => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                  <option value="Operations">Operations</option>
                  <option value="Utilities">Utilities</option>
                  <option value="Parts Purchase">Parts Purchase</option>
                  <option value="Maintenance">Maintenance</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="form-group">
                <label>{t('Amount')} ({billingSettings.currency || 'ETB'}) *</label>
                <input type="number" step="0.01" min="1" className="auth-input" required value={expenseForm.amount} onChange={e => setExpenseForm({ ...expenseForm, amount: e.target.value })} />
              </div>
              <div className="form-group">
                <label>{t('Payment Method')}</label>
                <select className="auth-input" value={expenseForm.paymentMethod} onChange={e => setExpenseForm({ ...expenseForm, paymentMethod: e.target.value })}>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Mobile Banking">Mobile Banking</option>
                </select>
              </div>
              <div className="form-group">
                <label>{t('Reference / Receipt #')}</label>
                <input className="auth-input" value={expenseForm.reference} onChange={e => setExpenseForm({ ...expenseForm, reference: e.target.value })} />
              </div>
              <div className="form-group">
                <label>{t('Notes')}</label>
                <textarea className="auth-input" rows={2} value={expenseForm.notes} onChange={e => setExpenseForm({ ...expenseForm, notes: e.target.value })} />
              </div>
              <button type="submit" className="btn-primary" style={{ width: '100%' }}>
                <Plus size={16} /> {t('Save Expense')}
              </button>
            </form>

            <div className="glass-card" style={{ padding: 20, gridColumn: 'span 1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                <h3 style={{ margin: 0 }}>{t('Recorded Expenses')}</h3>
                <div style={{ fontWeight: 700, color: '#f43f5e' }}>
                  {t('Total')}: {expenses.reduce((s, x) => s + (Number(x.amount) || 0), 0).toLocaleString()} {billingSettings.currency || 'ETB'}
                </div>
              </div>
              {expensesLoading ? (
                <div style={{ padding: 20, textAlign: 'center' }}>{t('Loading expenses...')}</div>
              ) : expenses.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>{t('No expenses recorded yet.')}</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table" style={{ width: '100%' }}>
                    <thead>
                      <tr>
                        <th>{t('Title')}</th>
                        <th>{t('Category')}</th>
                        <th>{t('Amount')}</th>
                        <th>{t('Method')}</th>
                        <th>{t('Date')}</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.map(exp => (
                        <tr key={exp.id}>
                          <td style={{ fontWeight: 600 }}>{exp.title}</td>
                          <td>{exp.category}</td>
                          <td style={{ fontWeight: 700, color: '#f43f5e' }}>{Number(exp.amount || 0).toLocaleString()}</td>
                          <td>{exp.paymentMethod}</td>
                          <td>{new Date(exp.expenseDate || exp.createdAt).toLocaleDateString()}</td>
                          <td>
                            <button
                              type="button"
                              className="billing-action-btn delete-btn"
                              onClick={async () => {
                                await api.deleteExpense(exp.id);
                                loadExpenses();
                              }}
                              title={t('Delete')}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'sales' && canManageFinanceTabs && (
          <div className="glass-card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
              <div>
                <h2 style={{ margin: 0 }}>{t('Sales Ledger')}</h2>
                <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                  {t('Record new customer sales and track completed sales invoices')}
                </p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => { setPrefillInvoice(null); setShowInvoiceForm(true); }}
              >
                <Plus size={16} /> {t('Record New Sale')}
              </button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>{t('Sale / Invoice #')}</th>
                    <th>{t('Customer')}</th>
                    <th>{t('Vehicle')}</th>
                    <th>{t('Total')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('Date')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleInvoices.filter(i => i.status === 'paid' || i.invoice_type === 'inventory').length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: 24 }}>{t('No sales recorded yet.')}</td></tr>
                  ) : (
                    visibleInvoices
                      .filter(i => i.status === 'paid' || i.invoice_type === 'inventory')
                      .map(inv => (
                        <tr key={inv.id} style={{ cursor: 'pointer' }} onClick={() => { setSelectedInvoice(inv); setActiveTab('invoices'); setShowMobileDetail(true); }}>
                          <td style={{ fontWeight: 700 }}>{inv.id}</td>
                          <td>{inv.customerName || '—'}</td>
                          <td>{inv.vehiclePlate || inv.vehicleInfo || '—'}</td>
                          <td style={{ fontWeight: 700, color: '#10b981' }}>{Number(inv.total || 0).toLocaleString()} {billingSettings.currency || 'ETB'}</td>
                          <td><span className={`status-badge ${inv.status === 'paid' ? 'status-completed' : 'status-pending'}`}>{inv.status}</span></td>
                          <td>{formatDate ? formatDate(inv.date) : new Date(inv.date).toLocaleDateString()}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'settings' && userRole !== 'cashier' && renderSettings()}
      </div>
    </div>
  );
};

export default Billing;
