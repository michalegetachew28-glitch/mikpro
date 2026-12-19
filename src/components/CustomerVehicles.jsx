import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Car, Wrench, CheckCircle2, Clock, Search, Calendar, Hash, Palette, Gauge } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { isCustomerVehicle } from '../utils/customerScope';
import { EthiopianPlate, getVehicleTypeLabel } from './EthiopianPlate';
import './SkeletonLoader.css';
import './CustomerVehicles.css';

const CustomerVehicles = () => {
  const { vehicles, repairs, t, isSyncing, isInitialLoadComplete } = useAppContext();
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const isLoading = !isInitialLoadComplete || isSyncing;

  const myVehicles = useMemo(() => {
    if (!currentUser?.id) return [];
    return (vehicles || []).filter(v => isCustomerVehicle(v, currentUser.id));
  }, [vehicles, currentUser]);

  const filteredVehicles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return myVehicles;
    return myVehicles.filter(v =>
      (v.make && v.make.toLowerCase().includes(q)) ||
      (v.model && v.model.toLowerCase().includes(q)) ||
      (v.plate && v.plate.toLowerCase().includes(q)) ||
      (v.plateNumber && v.plateNumber.toLowerCase().includes(q)) ||
      (v.vin && v.vin.toLowerCase().includes(q))
    );
  }, [myVehicles, searchQuery]);

  return (
    <div className="cv-root animate-fade-in">
      <div className="cv-header">
        <div>
          <h1>{t('My Vehicles') || 'My Vehicles'}</h1>
          <p className="cv-subtitle">
            {currentUser?.garage?.name || currentUser?.garageName
              ? `${currentUser.garage?.name || currentUser.garageName} · ${t('View your registered vehicles and service status') || 'View your registered vehicles and service status'}`
              : t('View your registered vehicles and service status') || 'View your registered vehicles and service status'}
          </p>
        </div>

        <div className="cv-search-box">
          <Search size={16} className="cv-search-icon" />
          <input
            type="text"
            placeholder={t('Search by plate, make, or model...') || 'Search by plate, make, or model...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="cv-grid" aria-label={t('Loading...') || 'Loading...'}>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="cv-card">
              <div className="cv-card-top">
                <div className="cv-card-title-row" style={{ flex: 1 }}>
                  <div className="skeleton" style={{ width: 42, height: 42, borderRadius: 12 }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="skeleton skeleton-text" style={{ width: '65%', height: 16 }} />
                    <div className="skeleton skeleton-text sm" style={{ width: '40%' }} />
                  </div>
                </div>
                <div className="skeleton" style={{ width: 78, height: 24, borderRadius: 999 }} />
              </div>
              <div className="skeleton" style={{ width: 190, height: 42, borderRadius: 8 }} />
              <div className="skeleton" style={{ width: '100%', height: 64, borderRadius: 10 }} />
              <div className="cv-card-footer">
                <div className="skeleton skeleton-text sm" style={{ width: 95 }} />
                <div className="skeleton" style={{ width: 112, height: 32, borderRadius: 8 }} />
              </div>
            </div>
          ))}
        </div>
      ) : filteredVehicles.length === 0 ? (
        <div className="cv-empty">
          <Car size={48} style={{ opacity: 0.25, marginBottom: 12 }} />
          <h3>{t('No Vehicles Found') || 'No Vehicles Found'}</h3>
          <p>
            {myVehicles.length === 0
              ? (t('No vehicles registered under your account yet.') || 'No vehicles registered under your account yet.')
              : (t('No vehicles match your search.') || 'No vehicles match your search.')}
          </p>
        </div>
      ) : (
        <div className="cv-grid">
          {filteredVehicles.map((v) => {
            const plateText = v.plate || v.plateNumber || '—';
            const vehicleRepairs = (repairs || []).filter(r => r.vehicleId === v.id);
            const activeRepair = vehicleRepairs.find(r => r.status !== 'completed' && r.status !== 'delivered' && r.status !== 'cancelled');
            const completedCount = vehicleRepairs.filter(r => r.status === 'completed' || r.status === 'delivered').length;

            return (
              <div key={v.id} className="cv-card">
                <div className="cv-card-top">
                  <div className="cv-card-title-row">
                    <div className="cv-car-badge">
                      <Car size={20} />
                    </div>
                    <div>
                      <h3 className="cv-vehicle-name">
                        {[v.year, v.make, v.model].filter(Boolean).join(' ') || t('Vehicle')}
                      </h3>
                      <span className="cv-vehicle-type">
                        {t(getVehicleTypeLabel(v.vehicleType || v.type))}
                      </span>
                    </div>
                  </div>

                  {activeRepair ? (
                    <span className={`cv-status-badge ${activeRepair.status === 'in-progress' ? 'progress' : 'pending'}`}>
                      {activeRepair.status === 'in-progress' ? <Wrench size={13} /> : <Clock size={13} />}
                      <span>{t(activeRepair.status) || activeRepair.status}</span>
                    </span>
                  ) : completedCount > 0 ? (
                    <span className="cv-status-badge completed">
                      <CheckCircle2 size={13} />
                      <span>{t('Serviced') || 'Serviced'}</span>
                    </span>
                  ) : (
                    <span className="cv-status-badge idle">
                      <span>{t('Registered') || 'Registered'}</span>
                    </span>
                  )}
                </div>

                <div className="cv-plate-wrap">
                  <EthiopianPlate
                    plate={v.plate}
                    plateNumber={v.plateNumber}
                    plateFormat={v.plateFormat}
                    regionAbbreviation={v.regionAbbreviation}
                    regionCode={v.regionCode}
                    amharicLetters={v.amharicLetters}
                    plateLetters={v.plateLetters}
                    vehicleNumber={v.vehicleNumber}
                    color={v.color || v.plateColor}
                  />
                </div>

                <div className="cv-specs-grid">
                  <div className="cv-spec-item">
                    <Hash size={14} />
                    <span>{t('Plate') || 'Plate'}: <strong>{plateText}</strong></span>
                  </div>
                  {v.year && (
                    <div className="cv-spec-item">
                      <Calendar size={14} />
                      <span>{t('Year') || 'Year'}: <strong>{v.year}</strong></span>
                    </div>
                  )}
                  {v.color && (
                    <div className="cv-spec-item">
                      <Palette size={14} />
                      <span>{t('Color') || 'Color'}: <strong>{t(v.color) || v.color}</strong></span>
                    </div>
                  )}
                  {v.mileage != null && v.mileage !== '' && (
                    <div className="cv-spec-item">
                      <Gauge size={14} />
                      <span>{t('Mileage') || 'Mileage'}: <strong>{Number(v.mileage).toLocaleString()} {t('km') || 'km'}</strong></span>
                    </div>
                  )}
                  {v.vin && (
                    <div className="cv-spec-item cv-spec-full">
                      <span>VIN: <strong>{v.vin}</strong></span>
                    </div>
                  )}
                </div>

                <div className="cv-card-footer">
                  <span className="cv-repair-count">
                    {vehicleRepairs.length} {vehicleRepairs.length === 1 ? (t('repair record') || 'repair record') : (t('repair records') || 'repair records')}
                  </span>
                  <button
                    type="button"
                    className="cv-view-repairs-btn"
                    onClick={() => navigate(`/my-repairs?vehicleId=${encodeURIComponent(v.id)}`, { state: { vehicleId: v.id } })}
                  >
                    <Wrench size={14} />
                    <span>{t('View Repairs') || 'View Repairs'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default CustomerVehicles;
