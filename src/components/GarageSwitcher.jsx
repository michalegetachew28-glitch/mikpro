import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Building2, ChevronDown, Check, PlusCircle, UserPlus, LogOut, X, KeyRound, Clock, Compass, Search, MapPin } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { api } from '../services/api';
import './GarageSwitcher.css';

const GarageSwitcher = () => {
  const {
    currentUser,
    memberships,
    garageInvites,
    switchGarage,
    registerNewGarage,
    joinGarage,
    leaveGarage,
    respondToGarageInvite,
    refreshMemberships
  } = useAuth();
  const { t, requestConfirmation } = useAppContext();
  const navigate = useNavigate();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalMode, setModalMode] = useState(null); // 'join' | 'register' | null
  const [joinTab, setJoinTab] = useState('browse'); // 'browse' | 'invite'
  const [availableGarages, setAvailableGarages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Join form
  const [selectedGarageId, setSelectedGarageId] = useState('');
  const [garageSearch, setGarageSearch] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  // Register garage form
  const [newGarageName, setNewGarageName] = useState('');
  const [newGarageAddress, setNewGarageAddress] = useState('');
  const [newGaragePhone, setNewGaragePhone] = useState('');
  const [newGarageDesc, setNewGarageDesc] = useState('');

  const wrapperRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  if (!currentUser || currentUser.role?.toLowerCase() !== 'customer') return null;

  const activeMemberships = (memberships || []).filter(m => m.status === 'active');
  const pendingMemberships = (memberships || []).filter(m => m.status === 'pending');
  const currentGarageName =
    currentUser?.garage?.name ||
    currentUser?.garageName ||
    activeMemberships.find(m => m.garageId === currentUser?.garageId)?.garage?.name ||
    t('Select Garage') ||
    'Select Garage';

  const openJoinModal = async () => {
    setDropdownOpen(false);
    setFeedback({ type: '', text: '' });
    setGarageSearch('');
    setModalMode('join');
    try {
      const list = await api.getActiveGarages();
      setAvailableGarages(Array.isArray(list) ? list : []);
      if (Array.isArray(list) && list.length > 0) {
        setSelectedGarageId(list[0].id);
      }
    } catch {
      setAvailableGarages([]);
    }
  };

  const openRegisterModal = () => {
    setDropdownOpen(false);
    setFeedback({ type: '', text: '' });
    setNewGarageName('');
    setNewGarageAddress('');
    setNewGaragePhone(currentUser?.phone || '');
    setNewGarageDesc('');
    setModalMode('register');
  };

  const handleSwitch = async (garageId) => {
    if (garageId === currentUser?.garageId) {
      setDropdownOpen(false);
      return;
    }
    setFeedback({ type: '', text: '' });
    setBusy(true);
    const res = await switchGarage(garageId);
    setBusy(false);
    if (res.success) {
      setDropdownOpen(false);
    } else {
      setFeedback({ type: 'error', text: res.message || 'Failed to switch garage.' });
    }
  };

  const handleLeave = (membership) => {
    const gName = membership.garage?.name || 'this garage';
    setDropdownOpen(false);
    requestConfirmation(
      t('Leave Garage') || 'Leave Garage',
      `${t('Are you sure you want to leave')} "${gName}"? Your user account, other garages, and all historical records will remain preserved.`,
      async () => {
        const res = await leaveGarage(membership.garageId);
        if (!res.success) {
          alert(res.message || 'Could not leave garage.');
        }
      },
      'danger'
    );
  };

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    setBusy(true);
    const payload = joinTab === 'invite'
      ? { inviteCode: inviteCode.trim() }
      : { garageId: selectedGarageId, role: 'customer' };
    const res = await joinGarage(payload);
    setBusy(false);
    if (res.success) {
      setFeedback({ type: 'success', text: res.message || 'Successfully joined garage!' });
      setTimeout(() => {
        setModalMode(null);
        setInviteCode('');
      }, 1000);
    } else {
      setFeedback({ type: 'error', text: res.message || 'Failed to join garage.' });
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    if (!newGarageName.trim() || !newGarageAddress.trim()) {
      setFeedback({ type: 'error', text: 'Garage name and address are required.' });
      return;
    }
    setBusy(true);
    const res = await registerNewGarage({
      name: newGarageName.trim(),
      address: newGarageAddress.trim(),
      phone: newGaragePhone.trim(),
      description: newGarageDesc.trim()
    });
    setBusy(false);
    if (res.success) {
      setFeedback({ type: 'success', text: `Registered "${res.garage?.name}"!` });
      setTimeout(() => setModalMode(null), 900);
    } else {
      setFeedback({ type: 'error', text: res.message || 'Failed to register garage.' });
    }
  };

  const handleInviteResponse = async (inviteId, action) => {
    setBusy(true);
    await respondToGarageInvite(inviteId, action);
    setBusy(false);
  };

  return (
    <div className="garage-switcher-wrapper" ref={wrapperRef}>
      <button
        type="button"
        className="garage-switcher-trigger"
        onClick={() => {
          const next = !dropdownOpen;
          setDropdownOpen(next);
          if (next) refreshMemberships();
        }}
        title={t('Switch or manage garages') || 'Switch or manage garages'}
      >
        <Building2 size={16} className="garage-switcher-icon" />
        <div className="garage-switcher-info">
          <span className="garage-switcher-name">{currentGarageName}</span>
          <span className="garage-switcher-role">
            {currentUser?.role || 'member'}
            {activeMemberships.length > 1 ? ` · ${activeMemberships.length} garages` : ''}
          </span>
        </div>
        {(garageInvites?.length > 0) && <span className="garage-invite-dot" title="Pending invitation" />}
        <ChevronDown size={14} />
      </button>

      {dropdownOpen && (
        <div className="garage-switcher-dropdown">
          {feedback.text && !modalMode && (
            <div className={`garage-feedback ${feedback.type}`} style={{ margin: '8px 10px 4px' }}>
              {feedback.text}
            </div>
          )}
          <div className="garage-dropdown-section">
            <div className="garage-dropdown-label">{t('My Garages') || 'My Garages'}</div>
            {activeMemberships.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', padding: '6px 4px' }}>
                No active garage memberships yet.
              </div>
            ) : (
              activeMemberships.map((m) => {
                const isCurrent = m.garageId === currentUser?.garageId;
                return (
                  <div
                    key={m.id || m.garageId}
                    className={`garage-list-item ${isCurrent ? 'active' : ''}`}
                    onClick={() => !busy && handleSwitch(m.garageId)}
                  >
                    <div className="garage-list-item-meta">
                      <span className="garage-list-item-title">{m.garage?.name || 'Garage'}</span>
                      <span className="garage-list-item-sub">
                        {m.role}{m.garage?.displayId ? ` · ${m.garage.displayId}` : ''}
                      </span>
                    </div>
                    <div className="garage-list-actions">
                      {isCurrent && <Check size={15} color="#3b82f6" />}
                      <button
                        type="button"
                        className="garage-leave-icon-btn"
                        title={`Leave ${m.garage?.name || 'garage'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleLeave(m);
                        }}
                      >
                        <LogOut size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {pendingMemberships.length > 0 && (
            <div className="garage-dropdown-section">
              <div className="garage-dropdown-label">{t('Pending Requests') || 'Pending Requests'}</div>
              {pendingMemberships.map(m => (
                <div key={m.id} className="garage-list-item" style={{ cursor: 'default', opacity: 0.8 }}>
                  <div className="garage-list-item-meta">
                    <span className="garage-list-item-title">{m.garage?.name}</span>
                    <span className="garage-list-item-sub">Requested as {m.role}</span>
                  </div>
                  <Clock size={14} color="#f59e0b" />
                </div>
              ))}
            </div>
          )}

          {garageInvites && garageInvites.length > 0 && (
            <div className="garage-dropdown-section">
              <div className="garage-dropdown-label">{t('Invitations') || 'Invitations'}</div>
              {garageInvites.map(inv => (
                <div key={inv.id} className="garage-invite-card">
                  <div className="garage-list-item-title">{inv.garage?.name}</div>
                  <div className="garage-list-item-sub">Invited as {inv.role}</div>
                  <div className="garage-invite-btns">
                    <button
                      type="button"
                      className="garage-invite-accept"
                      disabled={busy}
                      onClick={() => handleInviteResponse(inv.id, 'accept')}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className="garage-invite-decline"
                      disabled={busy}
                      onClick={() => handleInviteResponse(inv.id, 'decline')}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="garage-dropdown-divider" />

          <div className="garage-dropdown-actions">
            {currentUser?.role === 'customer' && (
              <button
                type="button"
                className="garage-action-btn"
                onClick={() => {
                  setDropdownOpen(false);
                  navigate('/select-garage');
                }}
              >
                <Compass size={15} />
                <span>{t('Browse Registered Garages') || 'Browse Registered Garages'}</span>
              </button>
            )}
            <button type="button" className="garage-action-btn" onClick={openJoinModal}>
              <UserPlus size={15} />
              <span>{t('Join Garage') || 'Join Garage'}</span>
            </button>
            {currentUser?.role !== 'customer' && (
              <button type="button" className="garage-action-btn" onClick={openRegisterModal}>
                <PlusCircle size={15} />
                <span>{t('Register New Garage') || 'Register New Garage'}</span>
              </button>
            )}
            {currentUser?.garageId && activeMemberships.find(m => m.garageId === currentUser.garageId) && (
              <button
                type="button"
                className="garage-action-btn danger"
                onClick={() => handleLeave(activeMemberships.find(m => m.garageId === currentUser.garageId))}
              >
                <LogOut size={15} />
                <span>{t('Leave Current Garage') || 'Leave Current Garage'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {modalMode === 'join' && createPortal(
        <div className="garage-modal-backdrop" onClick={() => setModalMode(null)}>
          <div className="garage-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="garage-modal-header">
              <h3><UserPlus size={18} /> {t('Join a Garage') || 'Join a Garage'}</h3>
              <button type="button" className="icon-btn" onClick={() => setModalMode(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="garage-modal-tabs">
              <button
                type="button"
                className={`garage-modal-tab ${joinTab === 'browse' ? 'active' : ''}`}
                onClick={() => setJoinTab('browse')}
              >
                Select Garage
              </button>
              <button
                type="button"
                className={`garage-modal-tab ${joinTab === 'invite' ? 'active' : ''}`}
                onClick={() => setJoinTab('invite')}
              >
                <KeyRound size={13} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                Invite Code
              </button>
            </div>

            {feedback.text && (
              <div className={`garage-feedback ${feedback.type}`}>{feedback.text}</div>
            )}

            <form onSubmit={handleJoinSubmit}>
              {joinTab === 'browse' ? (
                <>
                  <div className="garage-form-group">
                    <label>{t('Search Garage by Name or Address') || 'Search Garage by Name or Address'}</label>
                    <div className="garage-search-input-wrap">
                      <Search size={15} className="garage-search-icon" />
                      <input
                        type="text"
                        placeholder={t('Type garage name or address...') || 'Type garage name or address...'}
                        value={garageSearch}
                        onChange={(e) => setGarageSearch(e.target.value)}
                      />
                    </div>
                    <div className="garage-search-results">
                      {(() => {
                        const q = garageSearch.trim().toLowerCase();
                        const filtered = availableGarages.filter(g =>
                          !q ||
                          (g.name && g.name.toLowerCase().includes(q)) ||
                          (g.address && g.address.toLowerCase().includes(q)) ||
                          (g.displayId && g.displayId.toLowerCase().includes(q))
                        );
                        if (filtered.length === 0) {
                          return (
                            <div className="garage-search-empty">
                              {t('No garages match your search.') || 'No garages match your search.'}
                            </div>
                          );
                        }
                        return filtered.map(g => {
                          const isSelected = selectedGarageId === g.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={`garage-search-option ${isSelected ? 'selected' : ''}`}
                              onClick={() => setSelectedGarageId(g.id)}
                            >
                              <div className="garage-search-option-main">
                                <span className="garage-search-option-name">{g.name}</span>
                                {g.address && (
                                  <span className="garage-search-option-addr">
                                    <MapPin size={12} /> {g.address}
                                  </span>
                                )}
                              </div>
                              {isSelected && <Check size={16} className="garage-search-check" />}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>
                </>
              ) : (
                <div className="garage-form-group">
                  <label>Employee Invitation Code</label>
                  <input
                    type="text"
                    placeholder="e.g. MECH-A1B2C3"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    required
                  />
                </div>
              )}

              <button
                type="submit"
                className="btn-primary"
                style={{ width: '100%' }}
                disabled={busy || (joinTab === 'browse' && !selectedGarageId)}
              >
                {busy ? 'Processing...' : (joinTab === 'invite' ? 'Join with Code' : 'Join Garage')}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}

      {modalMode === 'register' && createPortal(
        <div className="garage-modal-backdrop" onClick={() => setModalMode(null)}>
          <div className="garage-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="garage-modal-header">
              <h3><Building2 size={18} /> {t('Register New Garage') || 'Register New Garage'}</h3>
              <button type="button" className="icon-btn" onClick={() => setModalMode(null)}>
                <X size={18} />
              </button>
            </div>

            {feedback.text && (
              <div className={`garage-feedback ${feedback.type}`}>{feedback.text}</div>
            )}

            <form onSubmit={handleRegisterSubmit}>
              <div className="garage-form-group">
                <label>Garage Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Bole Auto Care"
                  value={newGarageName}
                  onChange={(e) => setNewGarageName(e.target.value)}
                  required
                />
              </div>
              <div className="garage-form-group">
                <label>Garage Address *</label>
                <input
                  type="text"
                  placeholder="e.g. Bole, Addis Ababa"
                  value={newGarageAddress}
                  onChange={(e) => setNewGarageAddress(e.target.value)}
                  required
                />
              </div>
              <div className="garage-form-group">
                <label>Garage Phone</label>
                <input
                  type="text"
                  placeholder="e.g. 251911223344"
                  value={newGaragePhone}
                  onChange={(e) => setNewGaragePhone(e.target.value)}
                />
              </div>
              <div className="garage-form-group">
                <label>Services / Description</label>
                <textarea
                  rows={2}
                  placeholder="Engine diagnostics, brake service, oil change..."
                  value={newGarageDesc}
                  onChange={(e) => setNewGarageDesc(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="btn-primary"
                style={{ width: '100%' }}
                disabled={busy || (joinTab === 'browse' && !selectedGarageId)}
              >
                {busy ? 'Creating Garage...' : 'Register Garage'}
              </button>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default GarageSwitcher;
