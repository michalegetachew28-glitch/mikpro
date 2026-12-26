import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  MapContainer, Marker, Popup, Circle, Polyline, useMap
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
  MapPin, Navigation, Calendar, RefreshCw, Search,
  CheckCircle2, Clock, Compass
} from 'lucide-react';
import { SatelliteTileLayer, SatelliteMapControls } from './SatelliteMapControls';
import './AttendanceMap.css';

// Fix default Leaflet icon paths
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom Markers
const garageMarkerIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-violet.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [32, 50],
  iconAnchor: [16, 50],
  popupAnchor: [1, -42],
  shadowSize: [41, 41]
});

const verifiedClockInIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const flaggedClockInIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-orange.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const rejectedClockInIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const clockOutIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

function MapFlyTo({ center, zoom }) {
  const map = useMap();
  useEffect(() => {
    if (center && center[0] && center[1]) {
      map.flyTo(center, zoom || 16, { duration: 1.0 });
    }
  }, [center, zoom, map]);
  return null;
}

export default function AttendanceMap() {
  const { showToast, t } = useAppContext();
  const { currentUser } = useAuth();
  const cacheKey = `mechpro_garage_location_${currentUser?.garageId || currentUser?.ownerId || 'default'}`;

  const readCachedGarage = () => {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.latitude != null && parsed?.longitude != null) {
        return {
          name: parsed.garageName || currentUser?.garageName || 'Garage HQ',
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          geofenceRadius: parsed.geofenceRadius || 100,
          address: parsed.address || ''
        };
      }
    } catch {}
    return null;
  };

  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [loading, setLoading] = useState(true);
  const [mapData, setMapData] = useState(() => ({ garage: readCachedGarage(), points: [], totalRecords: 0 }));
  const [searchEmp, setSearchEmp] = useState('');
  const [filterType, setFilterType] = useState('all'); // 'all' | 'verified' | 'flagged' | 'clockOut'
  const [selectedPoint, setSelectedPoint] = useState(null);
  const [mapType, setMapType] = useState(() => {
    try { return localStorage.getItem('mechpro_map_layer') || 'street'; } catch { return 'street'; }
  });
  const mapWrapperRef = useRef(null);

  const handleMapTypeChange = useCallback((nextType) => {
    setMapType(nextType);
    try { localStorage.setItem('mechpro_map_layer', nextType); } catch {}
  }, []);

  useEffect(() => {
    loadMapData(selectedDate);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  const loadMapData = async (dateStr) => {
    setLoading(true);
    let lastErr = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const data = await api.getAttendanceMapData(dateStr);
        setMapData(data);
        setLoading(false);
        return;
      } catch (err) {
        lastErr = err;
        if (attempt < 2) await new Promise(r => setTimeout(r, 2000));
      }
    }
    setLoading(false);
    showToast(`${t('Error loading attendance map data')}: ${lastErr?.message || ''}`, 'error');
  };

  const filteredPoints = useMemo(() => {
    return (mapData.points || []).filter(p => {
      const matchSearch = !searchEmp ||
        p.employeeName.toLowerCase().includes(searchEmp.toLowerCase()) ||
        p.employeeNumber.toLowerCase().includes(searchEmp.toLowerCase());

      if (!matchSearch) return false;

      if (filterType === 'verified') return p.type === 'clockIn' && p.verificationStatus === 'verified';
      if (filterType === 'flagged') return p.status === 'outside' || p.verificationStatus === 'pending_review';
      if (filterType === 'clockOut') return p.type === 'clockOut';
      return true;
    });
  }, [mapData.points, searchEmp, filterType]);

  const garagePos = useMemo(() => {
    if (mapData.garage?.latitude && mapData.garage?.longitude) {
      return [mapData.garage.latitude, mapData.garage.longitude];
    }
    return [9.0227, 38.7469]; // Default Addis Ababa
  }, [mapData.garage]);

  const activeCenter = selectedPoint
    ? [selectedPoint.latitude, selectedPoint.longitude]
    : garagePos;

  // Pair clock-in and clock-out points per employee for route lines
  const employeePairs = useMemo(() => {
    const byEmp = {};
    filteredPoints.forEach((p) => {
      if (!byEmp[p.employeeId]) byEmp[p.employeeId] = {};
      byEmp[p.employeeId][p.type] = p;
    });
    return Object.values(byEmp)
      .filter((pair) => pair.clockIn && pair.clockOut)
      .map((pair) => ({
        id: `${pair.clockIn.id}-${pair.clockOut.id}`,
        positions: [
          [pair.clockIn.latitude, pair.clockIn.longitude],
          [pair.clockOut.latitude, pair.clockOut.longitude],
        ],
      }));
  }, [filteredPoints]);

  return (
    <div className="att-map-container">
      {/* Top Filter Bar */}
      <div className="att-map-toolbar">
        <div className="att-map-controls">
          <div className="att-map-date-picker">
            <Calendar size={16} />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>

          <div className="att-map-search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder={t('Search staff on map...')}
              value={searchEmp}
              onChange={(e) => setSearchEmp(e.target.value)}
            />
          </div>

          <div className="att-map-filter-pills">
            <button
              type="button"
              className={`filter-pill ${filterType === 'all' ? 'active' : ''}`}
              onClick={() => setFilterType('all')}
            >
              {t('All Pins')} ({mapData.points?.length || 0})
            </button>
            <button
              type="button"
              className={`filter-pill verified ${filterType === 'verified' ? 'active' : ''}`}
              onClick={() => setFilterType('verified')}
            >
              ● {t('Verified')}
            </button>
            <button
              type="button"
              className={`filter-pill flagged ${filterType === 'flagged' ? 'active' : ''}`}
              onClick={() => setFilterType('flagged')}
            >
              ● {t('Outside / Flagged')}
            </button>
            <button
              type="button"
              className={`filter-pill clockout ${filterType === 'clockOut' ? 'active' : ''}`}
              onClick={() => setFilterType('clockOut')}
            >
              ● {t('Clock-Out')}
            </button>
          </div>
        </div>

        <button
          type="button"
          className="att-map-btn-refresh"
          onClick={() => loadMapData(selectedDate)}
          disabled={loading}
          title={t('Reload Map Data')}
        >
          <RefreshCw size={16} className={loading ? 'att-spin' : ''} />
          <span>{t('Refresh')}</span>
        </button>
      </div>

      {/* Main Map View Area */}
      <div className="att-map-view-wrapper">
        {/* Interactive Map */}
        <div ref={mapWrapperRef} className="att-leaflet-wrapper" data-map-type={mapType}>
          <MapContainer
            center={garagePos}
            zoom={15}
            zoomControl={false}
            scrollWheelZoom={true}
            className="att-leaflet-map"
          >
            <SatelliteTileLayer mapType={mapType} />
            <SatelliteMapControls
              mapType={mapType}
              onMapTypeChange={handleMapTypeChange}
              containerRef={mapWrapperRef}
              defaultCenter={garagePos}
              defaultZoom={15}
              t={t}
            />
            <MapFlyTo center={activeCenter} zoom={selectedPoint ? 17 : 15} />

            {/* Garage Center Marker */}
            {mapData.garage?.latitude && mapData.garage?.longitude && (
              <>
                <Marker position={garagePos} icon={garageMarkerIcon}>
                  <Popup>
                    <div className="map-popup-card">
                      <strong>🏢 {mapData.garage.name}</strong>
                      <p>{mapData.garage.address || t('Official Garage Location')}</p>
                      <div className="popup-badge">{t('Geofence Radius')}: {mapData.garage.geofenceRadius}m</div>
                    </div>
                  </Popup>
                </Marker>

                {/* Geofence Boundary Circle */}
                <Circle
                  center={garagePos}
                  radius={mapData.garage.geofenceRadius || 100}
                  pathOptions={{
                    color: '#6366f1',
                    fillColor: '#818cf8',
                    fillOpacity: 0.18,
                    weight: 2,
                    dashArray: '5, 5'
                  }}
                />
              </>
            )}

            {/* Clock-In to Clock-Out connecting lines */}
            {employeePairs.map((pair) => (
              <Polyline
                key={pair.id}
                positions={pair.positions}
                color="#38bdf8"
                weight={2.5}
                dashArray="5, 8"
                opacity={0.75}
              />
            ))}

            {/* Selected point GPS accuracy radius */}
            {selectedPoint && selectedPoint.accuracy > 0 && (
              <Circle
                center={[selectedPoint.latitude, selectedPoint.longitude]}
                radius={selectedPoint.accuracy}
                pathOptions={{
                  color: '#0ea5e9',
                  fillColor: '#38bdf8',
                  fillOpacity: 0.14,
                  weight: 1.5,
                }}
              />
            )}

            {/* Employee Attendance Markers */}
            {filteredPoints.map(point => {
              let icon = verifiedClockInIcon;
              if (point.type === 'clockOut') {
                icon = clockOutIcon;
              } else if (point.verificationStatus === 'rejected') {
                icon = rejectedClockInIcon;
              } else if (point.status === 'outside' || point.verificationStatus === 'pending_review') {
                icon = flaggedClockInIcon;
              }

              return (
                <Marker
                  key={point.id}
                  position={[point.latitude, point.longitude]}
                  icon={icon}
                  eventHandlers={{
                    click: () => setSelectedPoint(point)
                  }}
                >
                  <Popup>
                    <div className="map-popup-card">
                      <div className="popup-header">
                        <strong>{point.employeeName}</strong>
                        <span className="popup-type-tag">{point.type === 'clockIn' ? t('Clock-In') : t('Clock-Out')}</span>
                      </div>
                      <div className="popup-id">{point.employeeNumber}</div>

                      <div className="popup-details">
                        <div className="popup-detail-row">
                          <Clock size={12} />
                          <span>
                            {point.timestamp
                              ? `${new Date(point.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} • ${new Date(point.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                              : '—'}
                          </span>
                        </div>
                        <div className="popup-detail-row">
                          <MapPin size={12} />
                          <span>{Number(point.latitude).toFixed(6)}, {Number(point.longitude).toFixed(6)}</span>
                        </div>
                        <div className="popup-detail-row">
                          <Navigation size={12} />
                          <span>{t('Distance')}: <strong>{point.distance !== null ? `${point.distance}m` : '—'}</strong></span>
                        </div>
                        {point.accuracy != null && (
                          <div className="popup-detail-row">
                            <Compass size={12} />
                            <span>{t('GPS Accuracy')}: ±{Math.round(point.accuracy)}m</span>
                          </div>
                        )}
                        <div className="popup-detail-row">
                          <CheckCircle2 size={12} />
                          <span>{t('Face Biometrics')}: {point.faceVerified ? `${t('Verified')} ✓` : t('Bypassed')}</span>
                        </div>
                      </div>

                      <div className={`popup-status-badge ${point.status === 'outside' ? 'outside' : 'inside'}`}>
                        {point.status === 'outside' ? `⚠️ ${t('Outside Permitted Geofence')}` : `✓ ${t('Verified Inside Geofence')}`}
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>

          {/* Map Legend */}
          <div className="att-map-legend">
            <div className="legend-item"><span className="legend-dot violet"></span> {t('Garage Pin')}</div>
            <div className="legend-item"><span className="legend-dot green"></span> {t('Verified Clock-In')}</div>
            <div className="legend-item"><span className="legend-dot orange"></span> {t('Outside Geofence')}</div>
            <div className="legend-item"><span className="legend-dot blue"></span> {t('Clock-Out')}</div>
          </div>
        </div>

        {/* Sidebar Point List */}
        <div className="att-map-sidebar-list">
          <div className="sidebar-list-header">
            <h4>{t('Attendance Activity')} ({filteredPoints.length})</h4>
            <span className="sidebar-date-sub">{new Date(selectedDate).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          </div>

          <div className="sidebar-point-items">
            {filteredPoints.length === 0 ? (
              <div className="sidebar-empty">
                <MapPin size={28} />
                <p>{t('No GPS attendance records found for this date & filter.')}</p>
              </div>
            ) : (
              filteredPoints.map(p => (
                <div
                  key={p.id}
                  className={`point-card ${selectedPoint?.id === p.id ? 'active' : ''}`}
                  onClick={() => setSelectedPoint(p)}
                >
                  <div className="point-card-top">
                    <strong>{p.employeeName}</strong>
                    <span className={`point-type-badge ${p.type}`}>
                      {p.type === 'clockIn' ? t('In') : t('Out')}
                    </span>
                  </div>
                  <div className="point-card-meta">
                    <span>{p.timestamp ? new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</span>
                    <span>•</span>
                    <span>{p.distance !== null ? `${p.distance}m ${t('away')}` : t('No dist')}</span>
                    {p.accuracy != null && (
                      <>
                        <span>•</span>
                        <span>±{Math.round(p.accuracy)}m</span>
                      </>
                    )}
                  </div>
                  <div className="point-card-coords" style={{ fontSize: '0.73rem', opacity: 0.78, marginTop: '2px' }}>
                    {Number(p.latitude).toFixed(5)}, {Number(p.longitude).toFixed(5)}
                  </div>
                  <div className="point-card-badges">
                    {p.status === 'outside' ? (
                      <span className="badge-warn">{t('Outside Geofence')}</span>
                    ) : (
                      <span className="badge-ok">{t('Inside')} ({p.distance}m)</span>
                    )}
                    {p.faceVerified && <span className="badge-face">{t('Face Verified')}</span>}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
