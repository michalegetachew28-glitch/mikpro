import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Search, MapPin, ArrowRight, ShieldCheck, LogOut, Wrench } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import './GarageSelection.css';

const GarageSelection = () => {
  const { currentUser, memberships, switchGarage, refreshMemberships, logout, setNeedsGarageSelection } = useAuth();
  const navigate = useNavigate();

  const [garages, setGarages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectingId, setSelectingId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadJoinedGarages = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await refreshMemberships();
        if (!active) return;
        const activeList = (res?.memberships || memberships || [])
          .filter(m => m.status === 'active' && m.garage && m.garage.id && m.garage.displayId && String(m.garage.name || '').trim().length > 0)
          .map(m => m.garage);
        setGarages(activeList);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to load your joined garages.');
        setGarages([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadJoinedGarages();
    return () => { active = false; };
  }, [refreshMemberships]);

  const filteredGarages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return garages;
    return garages.filter(g =>
      (g.name || '').toLowerCase().includes(q) ||
      (g.address || '').toLowerCase().includes(q) ||
      (g.displayId || '').toLowerCase().includes(q)
    );
  }, [garages, searchQuery]);

  const handleSelectGarage = async (garage) => {
    setError('');
    setSelectingId(garage.id);
    try {
      const res = await switchGarage(garage.id);
      if (res?.success) {
        setNeedsGarageSelection(false);
        navigate('/dashboard', { replace: true });
      } else {
        setError(res?.message || 'Failed to select garage.');
      }
    } catch (err) {
      setError(err.message || 'Failed to select garage.');
    } finally {
      setSelectingId(null);
    }
  };

  return (
    <div className="garage-selection-page">
      <div className="garage-selection-container">
        <div className="garage-selection-topbar">
          <div className="garage-selection-brand">
            <div className="garage-selection-brand-icon">
              <Wrench size={22} />
            </div>
            <div>
              <h1>Select Your Garage</h1>
              <p>Choose one of your joined Mech Pro garages to access its services</p>
            </div>
          </div>

          <div className="garage-selection-user-actions">
            {currentUser?.name && (
              <span className="garage-selection-user-pill">{currentUser.name}</span>
            )}
            <button
              type="button"
              className="btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              onClick={logout}
            >
              <LogOut size={16} /> Sign Out
            </button>
          </div>
        </div>

        <div className="garage-selection-search-row">
          <div className="garage-selection-search-box">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search by garage name, location, or garage ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="garage-selection-count">
            {loading ? 'Loading garages...' : `${filteredGarages.length} joined garage${filteredGarages.length === 1 ? '' : 's'}`}
          </div>
        </div>

        {error && (
          <div style={{
            padding: '12px 14px',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.12)',
            color: '#ef4444',
            marginBottom: '18px',
            fontSize: '0.9rem'
          }}>
            {error}
          </div>
        )}

        {loading ? (
          <div className="garage-selection-empty">
            <div className="loader-spinner" style={{ margin: '0 auto 12px' }} />
            <p>Loading officially registered garages...</p>
          </div>
        ) : filteredGarages.length === 0 ? (
          <div className="garage-selection-empty">
            <Building2 size={36} style={{ opacity: 0.4, marginBottom: '10px' }} />
            <h3 style={{ margin: '0 0 6px' }}>No Joined Garages Found</h3>
            <p style={{ margin: 0 }}>
              {searchQuery.trim()
                ? 'Try adjusting your search query.'
                : 'You have not joined any registered garages yet.'}
            </p>
          </div>
        ) : (
          <div className="garage-selection-grid">
            {filteredGarages.map(garage => {
              const isBusy = selectingId === garage.id;
              return (
                <div key={garage.id} className="garage-selection-card">
                  <div>
                    <div className="garage-card-top">
                      {garage.logoUrl ? (
                        <img
                          src={garage.logoUrl}
                          alt={`${garage.name} logo`}
                          className="garage-card-logo"
                        />
                      ) : (
                        <div className="garage-card-logo">
                          <Building2 size={26} />
                        </div>
                      )}
                      <div className="garage-card-info">
                        <div className="garage-card-title-row">
                          <h3 className="garage-card-title" title={garage.name}>{garage.name}</h3>
                          <span className="garage-card-badge">
                            <ShieldCheck size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                            Joined
                          </span>
                        </div>
                        <div className="garage-card-id">ID: {garage.displayId}</div>
                        <div className="garage-card-location">
                          <MapPin size={14} style={{ flexShrink: 0 }} />
                          <span>{garage.address || 'Location not specified'}</span>
                        </div>
                      </div>
                    </div>

                    {garage.description && (
                      <p className="garage-card-desc" style={{ marginTop: '12px' }}>
                        {garage.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    className="garage-card-select-btn"
                    disabled={Boolean(selectingId)}
                    onClick={() => handleSelectGarage(garage)}
                  >
                    <span>{isBusy ? 'Connecting...' : 'Select Garage & Access Services'}</span>
                    {!isBusy && <ArrowRight size={16} />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default GarageSelection;
