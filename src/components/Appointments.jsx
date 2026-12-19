import React, { useState, useMemo } from 'react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { CalendarClock, Plus, Search, Calendar as CalendarIcon, Clock, Car, Check, X, Trash2, AlertCircle, Loader2 } from 'lucide-react';
import { formatEthiopianDate } from '../utils/ethiopianDate';
import { isCustomerVehicle } from '../utils/customerScope';
import EthiopianSelector from './EthiopianSelector';
import SearchSelect from './SearchSelect';
import './Appointments.css';

const Appointments = () => {
  const {
    appointments,
    customers,
    vehicles,
    staff,
    deleteItem,
    addItem,
    updateItem,
    addNotification,
    showToast,
    t,
    language,
    formatDate,
    formatTime,
    requestConfirmation
  } = useAppContext();
  const { currentUser } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [viewDate, setViewDate] = useState(new Date().toISOString().split('T')[0]);
  const [showAllDates, setShowAllDates] = useState(true);
  const [calendarMode, setCalendarMode] = useState(language === 'am' ? 'ec' : 'gc');

  const permissions = currentUser?.permissions || [];
  const isCustomer = currentUser?.role === 'customer';
  const canManage = isCustomer || permissions.includes('all') || permissions.includes('appointments_manage');

  const [formData, setFormData] = useState({
    customerId: '',
    customerName: '',
    vehicleId: '',
    date: '',
    time: '09:00',
    reason: '',
    status: 'scheduled'
  });
  const [customerSearch, setCustomerSearch] = useState('');
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const [activeTab, setActiveTab] = useState('schedule'); // 'schedule' or 'requests'
  const [reschedulingId, setReschedulingId] = useState(null);

  // Filtered customers for SearchSelect (matches name, phone, or email)
  const filteredCustomerOptions = useMemo(() => {
    const list = customers || [];
    const q = customerSearch.trim().toLowerCase();
    const mapped = list.map(c => ({
      ...c,
      displayLabel: c.phone ? `${c.name} (${c.phone})` : c.name
    }));
    if (!q) return mapped;
    return mapped.filter(c =>
      (c.name || '').toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  // Vehicles available for selection based on role, selected customer, and search term
  const availableVehicles = useMemo(() => {
    const allVehicles = vehicles || [];
    let scoped = allVehicles;

    if (isCustomer) {
      scoped = allVehicles.filter(v => isCustomerVehicle(v, currentUser?.id));
    } else if (formData.customerId) {
      scoped = allVehicles.filter(v => String(v.customerId) === String(formData.customerId));
    }

    const q = vehicleSearch.trim().toLowerCase();
    if (!q) return scoped;

    return scoped.filter(v => {
      const plate = (v.plateNumber || v.plate || '').toLowerCase();
      const model = (v.model || '').toLowerCase();
      const make = (v.make || '').toLowerCase();
      const regNum = (v.vehicleNumber || '').toLowerCase();
      const vin = (v.vin || '').toLowerCase();
      const year = String(v.year || '').toLowerCase();
      return (
        plate.includes(q) ||
        model.includes(q) ||
        make.includes(q) ||
        regNum.includes(q) ||
        vin.includes(q) ||
        year.includes(q)
      );
    });
  }, [vehicles, isCustomer, currentUser?.id, formData.customerId, vehicleSearch]);

  const getFilteredAppointments = () => {
    return (appointments || []).filter(apt => {
      if (isCustomer) {
        return String(apt.customerId) === String(currentUser?.id);
      }

      if (activeTab === 'requests') {
        return apt.status === 'requested';
      }

      const isVisibleStatus = ['scheduled', 'arrived', 'rescheduled'].includes(apt.status);
      if (!isVisibleStatus) return false;

      const aptDateObj = new Date(apt.date);
      const aptLocalDate = !isNaN(aptDateObj.getTime())
        ? `${aptDateObj.getFullYear()}-${String(aptDateObj.getMonth() + 1).padStart(2, '0')}-${String(aptDateObj.getDate()).padStart(2, '0')}`
        : (apt.date || '').split('T')[0];
      const matchesDate = showAllDates ? true : aptLocalDate === viewDate;

      const q = searchTerm.trim().toLowerCase();
      if (!q) return matchesDate;

      const cust = apt.customer || (customers || []).find(c => String(c.id) === String(apt.customerId));
      const veh = apt.vehicle || (vehicles || []).find(v => String(v.id) === String(apt.vehicleId));
      const cName = (apt.customerName || cust?.name || '').toLowerCase();
      const cPhone = (cust?.phone || '').toLowerCase();
      const vPlate = (veh?.plateNumber || veh?.plate || '').toLowerCase();
      const vModel = `${veh?.make || ''} ${veh?.model || ''}`.toLowerCase();

      return matchesDate && (cName.includes(q) || cPhone.includes(q) || vPlate.includes(q) || vModel.includes(q));
    }).sort((a, b) => new Date(a.date) - new Date(b.date));
  };

  const filteredAppointments = getFilteredAppointments();

  const handleOpenModal = () => {
    setFormError('');
    setCustomerSearch('');
    setVehicleSearch('');
    setFormData({
      customerId: isCustomer ? currentUser?.id || '' : '',
      customerName: isCustomer ? currentUser?.name || '' : '',
      vehicleId: '',
      date: viewDate,
      time: '09:00',
      reason: '',
      status: isCustomer ? 'requested' : 'scheduled'
    });
    setShowModal(true);
  };

  const handleCloseModal = () => {
    if (isSubmitting) return;
    setShowModal(false);
    setFormError('');
    setCustomerSearch('');
    setVehicleSearch('');
    setFormData({
      customerId: '',
      customerName: '',
      vehicleId: '',
      date: '',
      time: '09:00',
      reason: '',
      status: 'scheduled'
    });
  };

  const handleCustomerSelect = (selectedId, option) => {
    setFormError('');
    setFormData(prev => {
      const currentVeh = (vehicles || []).find(v => String(v.id) === String(prev.vehicleId));
      const keepVehicle = currentVeh && String(currentVeh.customerId) === String(selectedId);
      return {
        ...prev,
        customerId: selectedId || '',
        customerName: option?.name || '',
        vehicleId: keepVehicle ? prev.vehicleId : ''
      };
    });
  };

  const handleVehicleSelect = (selectedVehicleId) => {
    setFormError('');
    const chosenVehicle = (vehicles || []).find(v => String(v.id) === String(selectedVehicleId));
    if (chosenVehicle && !isCustomer && !formData.customerId) {
      const owner = (customers || []).find(c => String(c.id) === String(chosenVehicle.customerId));
      setFormData(prev => ({
        ...prev,
        vehicleId: selectedVehicleId,
        customerId: chosenVehicle.customerId || '',
        customerName: owner?.name || ''
      }));
      return;
    }
    setFormData(prev => ({ ...prev, vehicleId: selectedVehicleId }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!formData.date) {
      setFormError(t('Please select an appointment date.'));
      return;
    }
    if (!formData.time) {
      setFormError(t('Please select an appointment time.'));
      return;
    }

    let cId = isCustomer ? currentUser?.id : formData.customerId;
    let cName = isCustomer ? currentUser?.name : formData.customerName;

    if (!isCustomer && !cId && formData.vehicleId) {
      const veh = (vehicles || []).find(v => String(v.id) === String(formData.vehicleId));
      if (veh?.customerId) {
        cId = veh.customerId;
        const owner = (customers || []).find(c => String(c.id) === String(cId));
        cName = owner?.name || '';
      }
    }

    if (!cId) {
      setFormError(t('Please search and select a registered customer.'));
      return;
    }
    if (!formData.vehicleId) {
      setFormError(t('Please select a vehicle for this appointment.'));
      return;
    }
    if (!formData.reason || !formData.reason.trim()) {
      setFormError(t('Please enter the reason for the appointment.'));
      return;
    }

    const newApt = {
      customerId: cId,
      customerName: cName,
      vehicleId: formData.vehicleId,
      date: `${formData.date}T${formData.time}:00`,
      time: formData.time,
      reason: formData.reason.trim(),
      status: isCustomer ? 'requested' : 'scheduled'
    };

    setIsSubmitting(true);
    try {
      const saved = await addItem('appointments', newApt);
      if (!saved) {
        setFormError(t('Failed to save appointment to database. Please check your connection and try again.'));
        return;
      }

      if (isCustomer) {
        (staff || [])
          .filter(s => s.role === 'admin' || s.role === 'receptionist' || s.role === 'manager')
          .forEach(s => {
            addNotification(
              t('appReqNotify', { name: currentUser.name, date: formatDate(formData.date), time: formData.time }),
              'info',
              s.id,
              '/appointments',
              currentUser.id
            );
          });
      }

      if (showToast) {
        showToast(t('Appointment booked successfully!'), 'success');
      }
      setShowModal(false);
      setFormData({
        customerId: '',
        customerName: '',
        vehicleId: '',
        date: '',
        time: '09:00',
        reason: '',
        status: 'scheduled'
      });
    } catch (err) {
      setFormError(err?.message || t('Failed to save appointment.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    const apt = appointments.find(a => String(a.id) === String(id));
    if (!apt) return;
    setBusyId(id);
    try {
      const updated = await updateItem('appointments', id, { status: newStatus });
      if (updated && apt.customerId) {
        const statusMessages = {
          scheduled: t('appointmentApproved'),
          rejected: t('appointmentRejected'),
          rescheduled: t('appointmentRescheduled'),
          arrived: t('Vehicle Arrived: Service is starting!')
        };
        if (statusMessages[newStatus]) {
          addNotification(
            statusMessages[newStatus],
            newStatus === 'rejected' ? 'warning' : 'success',
            apt.customerId,
            '/appointments',
            currentUser.id
          );
        }
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (apt) => {
    setBusyId(apt.id);
    try {
      await deleteItem('appointments', apt.id);
      (staff || [])
        .filter(s => s.role === 'admin' || s.role === 'receptionist' || s.role === 'manager')
        .forEach(s => {
          addNotification(
            t('appCancelNotify', { name: currentUser.name, date: formatDate(apt.date) }),
            'warning',
            s.id,
            '/appointments',
            currentUser.id
          );
        });
    } finally {
      setBusyId(null);
    }
  };

  const handleRescheduleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const apt = appointments.find(a => String(a.id) === String(reschedulingId));
    if (!apt) return;

    if (!formData.date || !formData.time) {
      setFormError(t('Please select both date and time.'));
      return;
    }

    setIsSubmitting(true);
    try {
      const newDate = `${formData.date}T${formData.time}:00`;
      const updated = await updateItem('appointments', reschedulingId, {
        date: newDate,
        time: formData.time,
        status: 'rescheduled'
      });
      if (!updated) {
        setFormError(t('Failed to reschedule appointment.'));
        return;
      }

      if (apt.customerId) {
        addNotification(
          `${t('appointmentRescheduled')} (${formatDate(formData.date)} @ ${formData.time})`,
          'info',
          apt.customerId,
          '/appointments',
          currentUser.id
        );
      }
      setReschedulingId(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDateChange = (days) => {
    setShowAllDates(false);
    const [y, m, d] = viewDate.split('-').map(Number);
    const current = new Date(y, m - 1, d);
    current.setDate(current.getDate() + days);
    const ny = current.getFullYear();
    const nm = String(current.getMonth() + 1).padStart(2, '0');
    const nd = String(current.getDate()).padStart(2, '0');
    setViewDate(`${ny}-${nm}-${nd}`);
  };

  const extractTimeFromApt = (apt) => {
    if (apt.time && /^\d{2}:\d{2}/.test(apt.time)) return apt.time.slice(0, 5);
    if (apt.date && apt.date.includes('T')) return apt.date.split('T')[1].substring(0, 5);
    return '09:00';
  };

  const renderCalendarToggle = () => (
    <div className="calendar-mode-toggle" role="group" aria-label="Calendar system">
      <button
        type="button"
        className={`cal-toggle-btn ${calendarMode === 'ec' ? 'active' : ''}`}
        onClick={() => setCalendarMode('ec')}
      >
        EC (ኢትዮጵያ)
      </button>
      <button
        type="button"
        className={`cal-toggle-btn ${calendarMode === 'gc' ? 'active' : ''}`}
        onClick={() => setCalendarMode('gc')}
      >
        GC
      </button>
    </div>
  );

  return (
    <div className="page-content appointments-page">
      <div className="page-header">
        <div className="header-title">
          <div className="icon-wrapper"><CalendarClock size={28} /></div>
          <div>
            <h1>{t('appointments')}</h1>
            <p className="subtitle">{t('Book service appointments and manage the daily schedule.')}</p>
          </div>
        </div>
        {canManage && (
          <button className="btn-primary" onClick={handleOpenModal}>
            <Plus size={18} /> {t('bookAppointment')}
          </button>
        )}
      </div>

      {!isCustomer && (
        <div className="tab-switcher">
          <button
            className={`tab-btn ${activeTab === 'schedule' ? 'active' : ''}`}
            onClick={() => setActiveTab('schedule')}
          >
            {t('scheduled')}
          </button>
          <button
            className={`tab-btn ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            {t('requested')}
            {(appointments || []).filter(a => a.status === 'requested').length > 0 && (
              <span className="count-badge">
                {(appointments || []).filter(a => a.status === 'requested').length}
              </span>
            )}
          </button>
        </div>
      )}

      <div className="date-nav-wrapper">
        <div className="date-nav">
          <button className="btn-outline-small" onClick={() => handleDateChange(-1)}>{t('prevDay')}</button>
          <div className="current-date-display">
            <CalendarIcon size={20} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontWeight: '700' }}>
                {showAllDates ? t('All Scheduled Dates') : formatDate(viewDate)}
              </span>
              <span style={{ fontSize: '0.78rem', color: 'var(--primary)', opacity: 0.85 }}>
                {showAllDates ? `${t('Showing all dates')} • ${formatEthiopianDate(viewDate, language)}` : formatEthiopianDate(viewDate, language)}
              </span>
            </div>
          </div>
          <button className="btn-outline-small" onClick={() => handleDateChange(1)}>{t('nextDay')}</button>
        </div>

        <div className="date-nav-actions">
          {renderCalendarToggle()}
          {calendarMode === 'ec' ? (
            <div className="date-picker-ec-compact">
              <EthiopianSelector
                value={viewDate}
                language={language}
                size="small"
                onChange={(val) => {
                  setShowAllDates(false);
                  setViewDate(val);
                }}
              />
            </div>
          ) : (
            <div className="date-picker-compact">
              <input
                type="date"
                value={viewDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setShowAllDates(false);
                    setViewDate(e.target.value);
                  }
                }}
                style={{ cursor: 'pointer' }}
              />
            </div>
          )}
          <button
            className={`btn-text today-btn ${!showAllDates && viewDate === new Date().toISOString().split('T')[0] ? 'active' : ''}`}
            onClick={() => {
              setShowAllDates(false);
              setViewDate(new Date().toISOString().split('T')[0]);
            }}
          >
            {t('today')}
          </button>
          <button
            className={`btn-outline-small ${showAllDates ? 'active' : ''}`}
            style={showAllDates ? { background: 'var(--primary)', color: '#fff', borderColor: 'var(--primary)' } : undefined}
            onClick={() => setShowAllDates(prev => !prev)}
          >
            {t('All')}
          </button>
        </div>
      </div>

      <div className="search-box">
        <Search size={18} className="search-icon" />
        <input
          type="text"
          placeholder={t('search') + ' (customer, plate, vehicle...)'}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      <div className="schedule-timeline">
        {filteredAppointments.length === 0 ? (
          <div className="empty-schedule">
            <CalendarClock size={48} className="text-muted" />
            <h3>{t('noAppointments')}</h3>
            <p>{t('There are no bookings scheduled for this date.')}</p>
          </div>
        ) : (
          filteredAppointments.map(apt => {
            const cust = apt.customer || (customers || []).find(c => String(c.id) === String(apt.customerId));
            const customerName = apt.customerName || cust?.name;
            const vehicle = apt.vehicle || (vehicles || []).find(v => String(v.id) === String(apt.vehicleId));
            const plate = vehicle?.plateNumber || vehicle?.plate || '';
            const timeString = apt.time || formatTime(apt.date);
            const reasonText = apt.reason || apt.type || '';
            const isBusy = String(busyId) === String(apt.id);

            return (
              <div className={`appointment-card status-${apt.status}`} key={apt.id}>
                <div className="apt-time">
                  <Clock size={18} />
                  <span>{timeString}</span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)', textAlign: 'center' }}>
                    {formatDate(apt.date)}
                  </span>
                  <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--primary)', textAlign: 'center' }}>
                    {formatEthiopianDate(apt.date, language)}
                  </span>
                </div>

                <div className="apt-details-wrapper">
                  <div className="apt-main">
                    <h4>{customerName || (isCustomer ? currentUser?.name : t('Unknown Customer'))}</h4>
                    <span className="vehicle-info">
                      <Car size={14} />{' '}
                      {vehicle
                        ? `${vehicle.year ? vehicle.year + ' ' : ''}${vehicle.make || ''} ${vehicle.model}${plate ? ` (${plate})` : ''}`
                        : t('No Vehicle Selected')}
                    </span>
                    {reasonText && <p className="apt-reason">{reasonText}</p>}
                  </div>

                  <div className="apt-actions">
                    <span className={`apt-status-badge ${apt.status}`}>{t(apt.status)}</span>

                    {!isCustomer && apt.status === 'requested' && (
                      <div className="action-buttons">
                        <button
                          className="btn-success-small"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(apt.id, 'scheduled')}
                        >
                          <Check size={14} /> {t('approve')}
                        </button>
                        <button
                          className="btn-outline-danger-small"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(apt.id, 'rejected')}
                        >
                          <X size={14} /> {t('reject')}
                        </button>
                        <button
                          className="btn-outline-small"
                          disabled={isBusy}
                          onClick={() => {
                            setFormError('');
                            setReschedulingId(apt.id);
                            setFormData(prev => ({
                              ...prev,
                              date: (apt.date || '').split('T')[0] || viewDate,
                              time: extractTimeFromApt(apt)
                            }));
                          }}
                        >
                          <Clock size={14} /> {t('reschedule')}
                        </button>
                      </div>
                    )}

                    {(apt.status === 'scheduled' || apt.status === 'rescheduled') && !isCustomer && canManage && (
                      <div className="action-buttons">
                        <button
                          className="icon-btn-small check-btn"
                          title={t('arrived')}
                          disabled={isBusy}
                          onClick={() => handleStatusChange(apt.id, 'arrived')}
                        >
                          <Check size={16} />
                        </button>
                        <button
                          className="btn-outline-small"
                          title={t('reschedule')}
                          disabled={isBusy}
                          onClick={() => {
                            setFormError('');
                            setReschedulingId(apt.id);
                            setFormData(prev => ({
                              ...prev,
                              date: (apt.date || '').split('T')[0] || viewDate,
                              time: extractTimeFromApt(apt)
                            }));
                          }}
                        >
                          <Clock size={14} />
                        </button>
                        <button
                          className="icon-btn-small delete-btn"
                          title={t('deleteBtn')}
                          disabled={isBusy}
                          onClick={() => requestConfirmation(t('confirmDeleteAppointment'), () => deleteItem('appointments', apt.id))}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    )}

                    {(apt.status === 'scheduled' || apt.status === 'requested') && isCustomer && (
                      <button
                        className="btn-text-danger"
                        style={{ fontSize: '0.8rem' }}
                        disabled={isBusy}
                        onClick={() => requestConfirmation(t('confirmDeleteAppointment'), () => handleCancel(apt))}
                      >
                        {t('cancel')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showModal && (
        <div className="modal-overlay">
          <div className="modal-content appointment-modal">
            <div className="modal-header">
              <h2>{t('bookAppointment')}</h2>
              <button className="close-btn" onClick={handleCloseModal} disabled={isSubmitting}>&times;</button>
            </div>
            <form onSubmit={handleSubmit} className="modal-form">
              {formError && (
                <div className="apt-form-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{formError}</span>
                </div>
              )}

              <div className="form-group grid-2-col">
                <div>
                  <div className="apt-label-row">
                    <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('date')} *</label>
                    {renderCalendarToggle()}
                  </div>

                  {calendarMode === 'ec' ? (
                    <>
                      <EthiopianSelector
                        value={formData.date}
                        language={language}
                        fullWidth
                        onChange={(val) => setFormData(prev => ({ ...prev, date: val }))}
                      />
                      {formData.date && (
                        <div className="converted-date-hint">
                          <CalendarIcon size={12} />
                          <span>GC: {formData.date}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <input
                        type="date"
                        name="date"
                        value={formData.date}
                        onChange={(e) => setFormData(prev => ({ ...prev, date: e.target.value }))}
                        required
                        className="auth-input"
                      />
                      {formData.date && (
                        <div className="converted-date-hint">
                          <CalendarIcon size={12} />
                          <span>EC: {formatEthiopianDate(formData.date, language)}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div>
                  <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('time')} *</label>
                  <input
                    type="time"
                    name="time"
                    value={formData.time}
                    onChange={(e) => setFormData(prev => ({ ...prev, time: e.target.value }))}
                    required
                    className="auth-input"
                  />
                </div>
              </div>

              <div className="form-group">
                <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('customer')} *</label>
                {isCustomer ? (
                  <input
                    type="text"
                    className="auth-input"
                    value={formData.customerName}
                    disabled
                  />
                ) : (
                  <SearchSelect
                    options={filteredCustomerOptions}
                    value={formData.customerId}
                    onChange={handleCustomerSelect}
                    onSearchChange={setCustomerSearch}
                    labelKey="displayLabel"
                    valueKey="id"
                    placeholder={t('Search customer by name, phone, or email...')}
                    emptyMessage={t('No matching customers found')}
                    renderOption={(c) => (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: 600 }}>{c.name}</span>
                        <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>{c.phone || c.email || ''}</span>
                      </div>
                    )}
                  />
                )}
              </div>

              <div className="form-group">
                <div className="apt-label-row">
                  <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('vehicle')} *</label>
                  <span className="vehicle-count-hint">
                    {availableVehicles.length} {availableVehicles.length === 1 ? 'vehicle' : 'vehicles'}
                  </span>
                </div>

                <div className="vehicle-search-input-wrap">
                  <Search size={16} className="vehicle-search-icon" />
                  <input
                    type="text"
                    className="auth-input vehicle-search-input"
                    placeholder={t('Search by plate number, model, brand, or reg. number...')}
                    value={vehicleSearch}
                    onChange={(e) => setVehicleSearch(e.target.value)}
                    aria-label="Search vehicles"
                  />
                  {vehicleSearch && (
                    <button
                      type="button"
                      className="vehicle-search-clear"
                      onClick={() => setVehicleSearch('')}
                      aria-label="Clear vehicle search"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <select
                  name="vehicleId"
                  value={formData.vehicleId}
                  className="auth-input"
                  onChange={(e) => handleVehicleSelect(e.target.value)}
                  required
                >
                  <option value="">
                    {availableVehicles.length === 0
                      ? t('No matching vehicles found')
                      : t('selectVehicle')}
                  </option>
                  {availableVehicles.map(v => {
                    const plate = v.plateNumber || v.plate || '';
                    const owner = !isCustomer && !formData.customerId
                      ? ((customers || []).find(c => String(c.id) === String(v.customerId))?.name || '')
                      : '';
                    return (
                      <option key={v.id} value={v.id}>
                        {[v.year, v.make, v.model].filter(Boolean).join(' ')}
                        {plate ? ` — ${plate}` : ''}
                        {v.vehicleNumber && !plate.includes(v.vehicleNumber) ? ` (#${v.vehicleNumber})` : ''}
                        {owner ? ` [${owner}]` : ''}
                      </option>
                    );
                  })}
                </select>

                {vehicleSearch.trim() !== '' && availableVehicles.length > 0 && (
                  <div className="vehicle-quick-results">
                    {availableVehicles.slice(0, 6).map(v => {
                      const plate = v.plateNumber || v.plate || '';
                      const isSelected = String(formData.vehicleId) === String(v.id);
                      return (
                        <button
                          type="button"
                          key={v.id}
                          className={`vehicle-quick-item ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleVehicleSelect(v.id)}
                        >
                          <Car size={14} />
                          <span className="v-title">{[v.year, v.make, v.model].filter(Boolean).join(' ')}</span>
                          {plate && <span className="v-plate">{plate}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('reason')} *</label>
                <textarea
                  name="reason"
                  className="auth-input"
                  value={formData.reason}
                  onChange={(e) => setFormData(prev => ({ ...prev, reason: e.target.value }))}
                  required
                  placeholder={t('e.g. Oil change and tire rotation')}
                  style={{ minHeight: 80, padding: 12 }}
                ></textarea>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn-text" onClick={handleCloseModal} disabled={isSubmitting}>
                  {t('cancel')}
                </button>
                <button type="submit" className="btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 size={16} className="spin-icon" /> {t('Saving...')}
                    </span>
                  ) : (
                    t('bookAppointment')
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reschedulingId && (
        <div className="modal-overlay">
          <div className="modal-content appointment-modal">
            <div className="modal-header">
              <h2>{t('reschedule')}</h2>
              <button className="close-btn" onClick={() => !isSubmitting && setReschedulingId(null)}>&times;</button>
            </div>
            <form onSubmit={handleRescheduleSubmit} className="modal-form">
              {formError && (
                <div className="apt-form-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{formError}</span>
                </div>
              )}
              <div className="form-group grid-2-col">
                <div>
                  <div className="apt-label-row">
                    <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('date')} *</label>
                    {renderCalendarToggle()}
                  </div>
                  {calendarMode === 'ec' ? (
                    <>
                      <EthiopianSelector
                        value={formData.date}
                        language={language}
                        fullWidth
                        onChange={(val) => setFormData(prev => ({ ...prev, date: val }))}
                      />
                      {formData.date && (
                        <div className="converted-date-hint">
                          <CalendarIcon size={12} />
                          <span>GC: {formData.date}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <input
                        type="date"
                        name="date"
                        value={formData.date}
                        onChange={(e) => setFormData(prev => ({ ...prev, date: e.target.value }))}
                        required
                        className="auth-input"
                      />
                      {formData.date && (
                        <div className="converted-date-hint">
                          <CalendarIcon size={12} />
                          <span>EC: {formatEthiopianDate(formData.date, language)}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div>
                  <label style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{t('time')} *</label>
                  <input
                    type="time"
                    name="time"
                    value={formData.time}
                    onChange={(e) => setFormData(prev => ({ ...prev, time: e.target.value }))}
                    required
                    className="auth-input"
                  />
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-text" onClick={() => setReschedulingId(null)} disabled={isSubmitting}>
                  {t('cancel')}
                </button>
                <button type="submit" className="btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? t('Saving...') : t('reschedule')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Appointments;
