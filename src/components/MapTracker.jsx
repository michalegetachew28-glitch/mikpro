import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { rtdb } from '../services/firebase';
import { ref, set, update } from 'firebase/database';
import { MapContainer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Navigation, MapPin, Truck, AlertTriangle, CheckCircle2, User, Wrench, Clock, Check, Trash2, Edit2 } from 'lucide-react';
import { SatelliteTileLayer, SatelliteMapControls } from './SatelliteMapControls';
import './MapTracker.css';

// Fix for default Leaflet icons in Webpack/Vite
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom Icons
const customerIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [30, 46],
  iconAnchor: [15, 46],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const garageIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [30, 46],
  iconAnchor: [15, 46],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

// Coordinate helpers (handle both [lat, lng] arrays and lat/lng fields)
const getCustomerCoords = (tracker) => {
  if (!tracker) return null;
  if (Array.isArray(tracker.customerLocation) && tracker.customerLocation.length >= 2) {
    const lat = parseFloat(tracker.customerLocation[0]);
    const lng = parseFloat(tracker.customerLocation[1]);
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) return [lat, lng];
  }
  if (tracker.customerLat != null && tracker.customerLng != null) {
    const lat = parseFloat(tracker.customerLat);
    const lng = parseFloat(tracker.customerLng);
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) return [lat, lng];
  }
  return null;
};

const getMechanicCoords = (tracker) => {
  if (!tracker) return null;
  if (Array.isArray(tracker.mechanicLocation) && tracker.mechanicLocation.length >= 2) {
    const lat = parseFloat(tracker.mechanicLocation[0]);
    const lng = parseFloat(tracker.mechanicLocation[1]);
    if (!Number.isNaN(lat) && !Number.isNaN(lng)) return [lat, lng];
  }
  const lat = tracker.mechanicLat != null ? parseFloat(tracker.mechanicLat) : null;
  const lng = tracker.mechanicLng != null ? parseFloat(tracker.mechanicLng) : null;
  if (lat != null && lng != null && !Number.isNaN(lat) && !Number.isNaN(lng)) {
    return [lat, lng];
  }
  return null;
};

const startPointIcon = new L.DivIcon({
  className: 'sat-start-pin-wrap',
  html: '<div class="sat-start-pin"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const getInitials = (name) => {
  const parts = String(name || 'M').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'M';
};

const createEmployeeAvatarIcon = (employee, status) => {
  const photo = employee?.photo || employee?.avatar || employee?.profilePhoto || '';
  const safeStatus = String(status || 'assigned').replace(/[^a-z-]/gi, '').toLowerCase();
  const safeName = String(employee?.name || 'Mechanic').replace(/["'<>&]/g, '');
  const initials = getInitials(safeName);

  const inner = photo
    ? `<img src="${String(photo).replace(/"/g, '&quot;')}" alt="${safeName}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" /><span style="display:none">${initials}</span>`
    : `<span>${initials}</span>`;

  return new L.DivIcon({
    className: 'sat-emp-marker-wrap',
    html: `<div class="sat-emp-avatar-pin status-${safeStatus}">${inner}</div>`,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -22],
  });
};

// Auto-center map component
const MapUpdater = ({ center, zoom, focusRequest, routeBounds }) => {
  const map = useMap();
  useEffect(() => {
    if (focusRequest?.bounds && Array.isArray(focusRequest.bounds) && focusRequest.bounds.length === 2) {
      map.fitBounds(focusRequest.bounds, { padding: [60, 60], maxZoom: 16 });
      return;
    }
    if (focusRequest?.coords) {
      map.flyTo(focusRequest.coords, focusRequest.zoom || 15);
    }
  }, [focusRequest, map]);

  useEffect(() => {
    if (routeBounds && Array.isArray(routeBounds) && routeBounds.length === 2 && !focusRequest) {
      map.fitBounds(routeBounds, { padding: [60, 60], maxZoom: 16 });
      return;
    }
    if (center && !focusRequest) {
      map.flyTo(center, zoom || map.getZoom());
    }
  }, [center, zoom, routeBounds, focusRequest, map]);
  return null;
};

// Location Picker Component
const LocationPicker = ({ onLocationSelect }) => {
  const map = useMap();
  useEffect(() => {
    const handleClick = (e) => {
      onLocationSelect([e.latlng.lat, e.latlng.lng]);
    };
    map.on('click', handleClick);
    return () => map.off('click', handleClick);
  }, [map, onLocationSelect]);
  return null;
};

// Main Component
const MapTracker = () => {
  const { activeTrackers, setActiveTrackers, setRepairs, addItem, updateItem, deleteItem, customers, staff, t, addNotification, wsRef, isInitialLoadComplete } = useAppContext();
  const { currentUser } = useAuth();
  const navigate = useNavigate();

  const [selectedTrackerId, setSelectedTrackerId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [isLoadingTrackers, setIsLoadingTrackers] = useState(true);
  const [mechanicCurrentPos, setMechanicCurrentPos] = useState(null);
  const mapContainerRef = useRef(null);
  const [simulating, setSimulating] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [viewMode, setViewMode] = useState('list');
  const [isSelectingLocation, setIsSelectingLocation] = useState(false);
  const [pinningLocation, setPinningLocation] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingTrackerId, setEditingTrackerId] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [mapType, setMapType] = useState(() => {
    try { return localStorage.getItem('mechpro_map_layer') || 'street'; } catch { return 'street'; }
  });
  const [routeHistory, setRouteHistory] = useState({});
  const gpsWatchId = useRef(null);

  const handleMapTypeChange = useCallback((nextType) => {
    setMapType(nextType);
    try { localStorage.setItem('mechpro_map_layer', nextType); } catch {}
  }, []);

  // Fetch latest active trackers on mount so loading state & assigned jobs are always fresh
  useEffect(() => {
    let cancelled = false;
    setIsLoadingTrackers(true);
    api.getTrackers()
      .then((tr) => {
        if (!cancelled && Array.isArray(tr)) {
          setActiveTrackers(tr.map(item => ({
            ...item,
            customerLocation: item.customerLat != null ? [item.customerLat, item.customerLng] : null,
            mechanicLocation: item.mechanicLat != null ? [item.mechanicLat, item.mechanicLng] : null,
          })));
        }
      })
      .catch((err) => console.warn('[MapTracker] getTrackers failed', err))
      .finally(() => {
        if (!cancelled) setIsLoadingTrackers(false);
      });
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.garageId, setActiveTrackers]);

  // Allow map click to refine location
  const handleLocationSelect = useCallback((coords) => {
    setPinningLocation(coords);
  }, []);

  // Start continuous GPS watch when customer opens the request panel
  useEffect(() => {
    if (!isSelectingLocation) {
      // Stop watching when panel is closed
      if (gpsWatchId.current != null) {
        navigator.geolocation.clearWatch(gpsWatchId.current);
        gpsWatchId.current = null;
      }
      return;
    }

    setIsLocating(true);
    setPinningLocation(null);
    setGpsAccuracy(null);

    if (!('geolocation' in navigator)) {
      setIsLocating(false);
      setPinningLocation([9.03, 38.74]);
      addNotification(t('Geolocation not supported. Tap the map to set your location.'), 'warning');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const coords = [position.coords.latitude, position.coords.longitude];
        setPinningLocation(coords);
        setGpsAccuracy(Math.round(position.coords.accuracy));
        setIsLocating(false);
      },
      (error) => {
        console.warn('[GPS] watchPosition error:', error);
        setIsLocating(false);
        if (!pinningLocation) {
          setPinningLocation([9.03, 38.74]);
          addNotification(t('GPS unavailable. Default location set — tap map to adjust.'), 'warning');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    gpsWatchId.current = watchId;
    return () => {
      navigator.geolocation.clearWatch(watchId);
      gpsWatchId.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelectingLocation]);

  const stopGpsWatch = () => {
    if (gpsWatchId.current != null) {
      navigator.geolocation.clearWatch(gpsWatchId.current);
      gpsWatchId.current = null;
    }
  };

  // Helper to get coordinates from address using Nominatim (OSM)
  const geocodeAddress = async (address) => {
    if (!address) return null;
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}`);
      const data = await response.json();
      if (data && data.length > 0) return [parseFloat(data[0].lat), parseFloat(data[0].lon)];
    } catch (error) {
      console.error('Geocoding failed:', error);
    }
    return null;
  };

  // Filter trackers based on role - Memoized to prevent effect re-runs
  const myTrackers = useMemo(() => {
    console.log("[DEBUG Live Tracking] Computing myTrackers. Total activeTrackers:", activeTrackers?.length || 0);
    console.log("[DEBUG Live Tracking] Current User:", currentUser?.id, "Role:", currentUser?.role);

    return (activeTrackers || []).filter(t => {
      const role = currentUser?.role?.toLowerCase();

      if (role !== 'coder' && currentUser?.garageId && t.garageId && String(t.garageId) !== String(currentUser.garageId)) {
        return false;
      }

      // Allow ALL garage staff roles to see the active jobs list
      const isStaff = ['admin', 'manager', 'coder', 'receptionist', 'cashier', 'storekeeper', 'inventorymanager'].includes(role);

      const isVisible = isStaff ? true
        : (role === 'mechanic') ? String(t.mechanicId) === String(currentUser?.id)
          : String(t.customerId) === String(currentUser?.id);

      return isVisible;
    });
  }, [activeTrackers, currentUser?.role, currentUser?.id, currentUser?.garageId]);

  const selectedTracker = useMemo(() => {
    return myTrackers.find(t => t.id === selectedTrackerId) || myTrackers[0];
  }, [myTrackers, selectedTrackerId]);

  // Record real GPS movement breadcrumbs per tracker for route polylines
  useEffect(() => {
    const timer = setTimeout(() => {
      setRouteHistory(prev => {
        let changed = false;
        const next = { ...prev };
        myTrackers.forEach(tr => {
          const coords = getMechanicCoords(tr);
          if (!coords) return;
          const existing = next[tr.id] || [];
          const last = existing[existing.length - 1];
          if (!last || Math.abs(coords[0] - last[0]) > 0.00004 || Math.abs(coords[1] - last[1]) > 0.00004) {
            next[tr.id] = [...existing.slice(-200), coords];
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [myTrackers]);

  const handleSelectTracker = useCallback((tracker) => {
    setSelectedTrackerId(tracker.id);
    const custCoords = getCustomerCoords(tracker);
    const isMech = currentUser?.role?.toLowerCase() === 'mechanic' && String(tracker.mechanicId) === String(currentUser?.id);
    const mechCoords = (isMech && mechanicCurrentPos) ? mechanicCurrentPos : getMechanicCoords(tracker);
    if (custCoords && mechCoords) {
      setFocusRequest({ bounds: [mechCoords, custCoords], ts: Date.now() });
    } else {
      const target = custCoords || mechCoords;
      if (target) {
        setFocusRequest({ coords: target, zoom: 15, ts: Date.now() });
      }
    }
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      mapContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [currentUser?.id, currentUser?.role, mechanicCurrentPos]);

  const handleRequestAssistance = async () => {
    if (!pinningLocation) return;

    if (editingTrackerId) {
      // UPDATE existing tracker location
      try {
        await api.updateTracker(editingTrackerId, { customerLocation: pinningLocation });
        updateItem('trackers', editingTrackerId, { customerLocation: pinningLocation, timestamp: new Date().toISOString() });
        addNotification(t('Location updated successfully!'), 'success');
      } catch (e) {
        addNotification(t('Failed to update location. Please try again.'), 'danger');
        console.error('[MapTracker] updateTracker failed', e);
      }
    } else {
      // CREATE new tracker — backend persists to PostgreSQL, Firebase delivers in real time
      try {
        const savedTracker = await api.createTracker({
          customerId: currentUser?.id,
          customerLocation: pinningLocation,
          status: 'pending'
        });

        if (savedTracker?.id) {
          const normalized = {
            ...savedTracker,
            customerLocation: pinningLocation,
            mechanicLocation: savedTracker.mechanicLat != null
              ? [savedTracker.mechanicLat, savedTracker.mechanicLng]
              : [9.03, 38.74],
          };

          // 1. Add to local state immediately (customer sees it right away)
          setActiveTrackers(prev => {
            const exists = prev.find(t => t.id === normalized.id);
            return exists ? prev : [...prev, normalized];
          });
          setSelectedTrackerId(savedTracker.id);

          // 2. Write to Firebase RTDB so Admin/Mechanic gets it instantly
          const trackerRTDBRef = ref(rtdb, `liveTrackers/${savedTracker.id}`);
          await set(trackerRTDBRef, {
            lat: pinningLocation[0],
            lng: pinningLocation[1],
            status: 'pending',
            customerId: currentUser?.id,
            timestamp: new Date().toISOString(),
            // Include full tracker so AppContext can add it to the list
            fullTracker: savedTracker
          });

          addNotification(t('Roadside assistance request sent! Help is on the way.'), 'success');
        }
      } catch (e) {
        addNotification(t('Failed to send request. Please try again.'), 'danger');
        console.error('[MapTracker] createTracker failed', e);
      }
    }

    stopGpsWatch();
    setIsSelectingLocation(false);
    setPinningLocation(null);
    setEditingTrackerId(null);
    setViewMode('list');
  };

  const handleEditLocation = (trackerId) => {
    const tracker = activeTrackers.find(t => t.id === trackerId);
    if (!tracker) return;

    setEditingTrackerId(trackerId);
    setPinningLocation(tracker.customerLocation);
    setIsSelectingLocation(true);
    addNotification(t("Click on map to update your location."), 'info');
  };

  const handleCancelRequest = async (trackerId) => {
    const tracker = activeTrackers.find(t => t.id === trackerId);
    if (!tracker) return;

    if (window.confirm(t('Are you sure you want to cancel this assistance request?'))) {
      try {
        await api.updateTracker(trackerId, { status: 'cancelled' });
        // Update RTDB status
        const trackerRTDBRef = ref(rtdb, `liveTrackers/${trackerId}`);
        await update(trackerRTDBRef, { status: 'cancelled', timestamp: new Date().toISOString() });
      } catch (e) {
        console.warn('[MapTracker] API cancel tracker failed', e);
      }
      deleteItem('trackers', trackerId);
      addNotification(t('Request cancelled.'), 'info');
    }
  };

  const getCurrentPositionAsync = () =>
    new Promise((resolve) => {
      if (!('geolocation' in navigator)) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve([pos.coords.latitude, pos.coords.longitude]),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 5000 }
      );
    });

  const handleStartJourney = async (trackerId) => {
    const tracker = activeTrackers.find(t => t.id === trackerId);
    const detectedPos = mechanicCurrentPos || (await getCurrentPositionAsync());
    const startCoords = detectedPos || tracker?.mechanicLocation || [9.02, 38.75];
    if (detectedPos) setMechanicCurrentPos(detectedPos);
    try {
      await api.updateTracker(trackerId, { status: 'started', mechanicLocation: startCoords });
      // Update RTDB status & coords
      const trackerRTDBRef = ref(rtdb, `liveTrackers/${trackerId}`);
      await update(trackerRTDBRef, { 
        status: 'started', 
        mechanicLat: startCoords[0],
        mechanicLng: startCoords[1],
        timestamp: new Date().toISOString() 
      });
    } catch (e) {
      console.warn('[MapTracker] API handleStartJourney failed', e);
    }
    updateItem('trackers', trackerId, {
      status: 'started',
      mechanicLocation: startCoords,
      journeyStartTime: new Date().toISOString()
    });
    const custCoords = getCustomerCoords(tracker);
    if (custCoords && startCoords) {
      setFocusRequest({ bounds: [startCoords, custCoords], ts: Date.now() });
    }
    addNotification(t('Journey started! Tracking is live.'), 'info');
    setSimulating(true);
  };

  const handleArrived = async (trackerId) => {
    const tracker = activeTrackers.find(t => t.id === trackerId);
    if (!tracker) return;

    try {
      await api.updateTracker(trackerId, { status: 'arrived', mechanicLocation: tracker.customerLocation });
      // Update RTDB status & coords
      if (tracker.customerLocation) {
        const trackerRTDBRef = ref(rtdb, `liveTrackers/${trackerId}`);
        await update(trackerRTDBRef, { 
          status: 'arrived', 
          mechanicLat: tracker.customerLocation[0],
          mechanicLng: tracker.customerLocation[1],
          timestamp: new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn('[MapTracker] API handleArrived failed', e);
    }
    updateItem('trackers', trackerId, {
      status: 'arrived',
      mechanicLocation: tracker.customerLocation
    });
    if (tracker.repairId) {
      updateItem('repairs', tracker.repairId, { status: 'in-progress' });
    }
    addNotification(t('Mechanic has arrived at your location!'), 'success', tracker.customerId);
    setSimulating(false);
  };

  const handleCompleteRepair = async (trackerId) => {
    const tracker = activeTrackers.find(t => t.id === trackerId);
    const assignedMechId = tracker?.mechanicId || currentUser?.id;
    try {
      await api.updateTracker(trackerId, { status: 'completed' });
      // Update RTDB status
      const trackerRTDBRef = ref(rtdb, `liveTrackers/${trackerId}`);
      await update(trackerRTDBRef, { status: 'completed', timestamp: new Date().toISOString() });
    } catch (e) {
      console.warn('[MapTracker] API completeRepair failed', e);
    }
    if (tracker?.repairId) {
      await api.updateRepair(tracker.repairId, {
        status: 'completed',
        ...(assignedMechId ? { mechanicId: assignedMechId } : {})
      }).catch(() => {});
    }
    updateItem('trackers', trackerId, { status: 'completed' });
    // Refresh repairs so any auto-created roadside repair order appears immediately on Repairs & Dashboard
    const repairsList = await api.getRepairs().catch(() => null);
    if (Array.isArray(repairsList)) {
      setRepairs(repairsList.map(item => ({
        ...item,
        dateIn: item.entryDate ? item.entryDate.split('T')[0] : item.dateIn
      })));
    } else if (tracker?.repairId) {
      setRepairs(prev => {
        const exists = (prev || []).some(r => r.id === tracker.repairId);
        if (exists) {
          return prev.map(r => r.id === tracker.repairId ? { ...r, status: 'completed', mechanicId: assignedMechId || r.mechanicId } : r);
        }
        return [{
          id: tracker.repairId,
          mechanicId: assignedMechId || null,
          status: 'completed',
          dateIn: new Date().toISOString().split('T')[0],
          notes: 'Roadside Assistance Request',
          isRoadside: true
        }, ...(prev || [])];
      });
    }
    addNotification(t('Repair completed successfully.'), 'success');
    navigate('/repairs');
  };

  const handleAssignMechanic = async (trackerId, mechanicId) => {
    const mechanicStart = [9.03, 38.74];
    const existingTracker = activeTrackers.find(t => t.id === trackerId);
    try {
      const updatedTracker = await api.updateTracker(trackerId, { mechanicId, status: 'assigned', mechanicLocation: mechanicStart });
      // Update RTDB status, mechanicId & fullTracker so the assigned mechanic sees it immediately
      const trackerRTDBRef = ref(rtdb, `liveTrackers/${trackerId}`);
      const rtdbPayload = {
        status: 'assigned',
        mechanicId,
        mechanicLat: mechanicStart[0],
        mechanicLng: mechanicStart[1],
        timestamp: new Date().toISOString(),
      };
      if (updatedTracker || existingTracker) {
        rtdbPayload.fullTracker = {
          ...(existingTracker || {}),
          ...(updatedTracker || {}),
          mechanicId,
          status: 'assigned',
        };
      }
      await update(trackerRTDBRef, rtdbPayload);
    } catch (e) {
      console.warn('[MapTracker] API assignMechanic failed', e);
    }
    updateItem('trackers', trackerId, {
      mechanicId,
      status: 'assigned',
      mechanicLocation: mechanicStart
    });
    if (existingTracker?.repairId) {
      api.updateRepair(existingTracker.repairId, { mechanicId }).catch(() => {});
      updateItem('repairs', existingTracker.repairId, { mechanicId });
    }
    addNotification(t('Mechanic assigned to roadside job.'), 'success');
  };

  // ── Mechanic real-time GPS: auto-detect before accept & follow location changes on map ──
  const activeTrackersRef = useRef(activeTrackers);
  useEffect(() => {
    activeTrackersRef.current = activeTrackers;
  }, [activeTrackers]);

  useEffect(() => {
    if (currentUser?.role?.toLowerCase() !== 'mechanic') return;
    if (!('geolocation' in navigator)) return;

    const myJobs = activeTrackers.filter(
      t => String(t.mechanicId) === String(currentUser.id) && !['completed', 'cancelled'].includes(t.status)
    );
    const hasStartedJob = myJobs.some(t => t.status === 'started');
    setSimulating(hasStartedJob);

    if (myJobs.length === 0) return;

    const lastSentRef = { time: 0 };

    const pushMechanicPosition = (coords) => {
      setMechanicCurrentPos(coords);

      const currentJobs = activeTrackersRef.current.filter(
        t => String(t.mechanicId) === String(currentUser.id) && ['assigned', 'started'].includes(t.status)
      );

      currentJobs.forEach((job) => {
        updateItem('trackers', job.id, { mechanicLocation: coords });

        // Stream live location updates to RTDB & WS when journey has started (or throttle updates)
        if (job.status === 'started' || Date.now() - lastSentRef.time > 4000) {
          lastSentRef.time = Date.now();
          try {
            const trackerRTDBRef = ref(rtdb, `liveTrackers/${job.id}`);
            update(trackerRTDBRef, {
              mechanicLat: coords[0],
              mechanicLng: coords[1],
              timestamp: new Date().toISOString()
            });
          } catch (e) {
            console.warn('[MapTracker] Firebase mechanic location update failed', e);
          }

          try {
            const ws = wsRef?.current;
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({
                type: 'mechanic_location_update',
                trackerId: job.id,
                lat: coords[0],
                lng: coords[1]
              }));
            } else {
              api.updateTracker(job.id, { mechanicLocation: coords }).catch(() => {});
            }
          } catch (e) {
            console.warn('[MapTracker] mechanic_location_update failed', e);
          }
        }
      });
    };

    // Auto-detect current location immediately (before accept)
    navigator.geolocation.getCurrentPosition(
      (pos) => pushMechanicPosition([pos.coords.latitude, pos.coords.longitude]),
      (err) => console.warn('[Mechanic GPS] initial detect failed', err),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 }
    );

    // Follow mechanic location changes continuously on the map
    const watchId = navigator.geolocation.watchPosition(
      (pos) => pushMechanicPosition([pos.coords.latitude, pos.coords.longitude]),
      (err) => console.warn('[Mechanic GPS] watchPosition error', err),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [currentUser?.id, currentUser?.role, activeTrackers.length, updateItem, wsRef]);

  // ── Customer GPS heartbeat: continuously stream live position to all watchers ──
  useEffect(() => {
    if (currentUser?.role !== 'customer') return;

    const myActiveTracker = myTrackers.find(t =>
      String(t.customerId) === String(currentUser.id) &&
      !['completed', 'cancelled'].includes(t.status)
    );
    if (!myActiveTracker) return;

    const interval = setInterval(() => {
      if (!('geolocation' in navigator)) return;
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;

          // Write to Firebase RTDB so Admin/Mechanic gets it instantly
          try {
            const trackerRTDBRef = ref(rtdb, `liveTrackers/${myActiveTracker.id}`);
            update(trackerRTDBRef, {
              lat,
              lng,
              timestamp: new Date().toISOString()
            });
          } catch (e) {
            console.warn('[MapTracker] Firebase customer location update failed', e);
          }

          // Send via WebSocket first (fastest)
          const ws = wsRef?.current;
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'location_update',
              trackerId: myActiveTracker.id,
              lat, lng,
              speed: position.coords.speed || 0,
              heading: position.coords.heading || 0
            }));
          } else {
            // Fallback to REST if WS not connected
            api.updateTracker(myActiveTracker.id, { customerLocation: [lat, lng] }).catch(() => {});
          }

          // Also update local state so the customer sees their own dot move
          updateItem('trackers', myActiveTracker.id, { customerLocation: [lat, lng] });
        },
        (err) => console.warn('[GPS Heartbeat]', err),
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 2000 }
      );
    }, 3000); // every 3 seconds

    return () => clearInterval(interval);
  }, [myTrackers, currentUser?.id, currentUser?.role, updateItem, wsRef]);

  // Calculate ETA mock purely based on distance
  const calculateETA = (tracker) => {
    if (!tracker || !tracker.customerLocation || !tracker.mechanicLocation) return '--';
    if (tracker.status === 'arrived') return '0 mins';

    const latDiff = tracker.customerLocation[0] - tracker.mechanicLocation[0];
    const lngDiff = tracker.customerLocation[1] - tracker.mechanicLocation[1];
    const distance = Math.sqrt(latDiff * latDiff + lngDiff * lngDiff);

    // Completely mocked time (distance * huge multiplier for minutes)
    const mins = Math.max(1, Math.round(distance * 500));
    return `${mins} mins`;
  };

  const mechanics = staff.filter(s => s.role === 'mechanic');

  const getStatusStep = (status) => {
    const steps = ['pending', 'assigned', 'started', 'arrived', 'in-progress', 'completed'];
    return steps.indexOf(status);
  };

  return (
    <div className="page-content map-tracker-container">
      <div className="map-header">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Navigation size={28} className="text-primary" /> {t("Live Ethiopia Tracking")}
          </h1>
          <p className="subtitle">
            {t("Monitor real-time repair progress across Ethiopia.")}
          </p>
        </div>

        <div className="map-actions">
          {currentUser.role === 'customer' && !isSelectingLocation && (
            <button
              className="btn-primary danger-btn"
              onClick={() => setIsSelectingLocation(true)}
              disabled={isLocating}
            >
              <AlertTriangle size={18} /> {t("Request Roadside Assistance")}
            </button>
          )}

          {isSelectingLocation && (
            <div className="pinning-controls" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {isLocating ? (
                <span className="pinning-label" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{
                    width: 10, height: 10, borderRadius: '50%',
                    background: '#f59e0b', display: 'inline-block',
                    animation: 'pulse 1s infinite'
                  }} />
                  {t('Detecting your GPS location...')}
                </span>
              ) : (
                <span className="pinning-label" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{
                    width: 10, height: 10, borderRadius: '50%',
                    background: '#22c55e', display: 'inline-block',
                    animation: 'pulse 1.5s infinite'
                  }} />
                  <MapPin size={15} />
                  {pinningLocation
                    ? `${t('Location ready')}${gpsAccuracy ? ` (±${gpsAccuracy}m)` : ''} — ${t('tap map to adjust')}`
                    : t('Tap map to pick manually')}
                </span>
              )}
              <button
                className="btn-primary"
                onClick={handleRequestAssistance}
                disabled={!pinningLocation || isLocating}
                style={{ minWidth: 150 }}
              >
                <CheckCircle2 size={16} /> {t('Confirm Location')}
              </button>
              <button className="btn-outline" onClick={() => { stopGpsWatch(); setIsSelectingLocation(false); setPinningLocation(null); }}>
                {t('Cancel')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="map-layout">
        <aside className="tracker-sidebar glass-panel">
          <div className="sidebar-header">
            <h3>{t("Active Jobs")}</h3>
            <div className="tracker-stats" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                className="btn-icon small"
                onClick={() => window.location.reload()}
                title={t("Refresh Page")}
                style={{ padding: '4px', background: 'transparent', border: 'none', color: 'var(--text-secondary)' }}
              >
                <Clock size={14} />
              </button>
              <span>{myTrackers.length} {t("Active")}</span>
            </div>
          </div>

          <div className="tracker-list">
            {(isLoadingTrackers || !isInitialLoadComplete) ? (
              <div className="empty-tracker">
                <div className="loader-spinner" style={{ margin: '0 auto 12px' }} />
                <p>{t("Loading active jobs...")}</p>
              </div>
            ) : myTrackers.length === 0 ? (
              <div className="empty-tracker">
                <Truck size={32} style={{ opacity: 0.2 }} />
                <p>{t("No active tracking sessions.")}</p>
              </div>
            ) : (
              myTrackers.map(tracker => {
                const customer = customers.find(c => c.id === tracker.customerId);
                const isSelected = selectedTrackerId === tracker.id;
                const step = getStatusStep(tracker.status);

                return (
                  <div
                    key={tracker.id}
                    className={`tracker-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleSelectTracker(tracker)}
                  >
                    <div className="tracker-card-header">
                      <div className="user-info">
                        <div className="avatar-small">{customer?.name?.charAt(0) || 'C'}</div>
                        <div>
                          <strong>{customer?.name || 'Customer'}</strong>
                          <span className="tracker-id">#{tracker.id.slice(-4)}</span>
                        </div>
                      </div>
                      <span className={`status-dot ${tracker.status}`}></span>
                    </div>

                    <div className="status-progress">
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${(step / 5) * 100}%` }}></div>
                      </div>
                      <div className="progress-labels">
                        <span>{t("Assigned")}</span>
                        <span>{t("Arrived")}</span>
                        <span>{t("Done")}</span>
                      </div>
                    </div>

                    {['admin', 'coder', 'manager', 'receptionist'].includes(currentUser?.role?.toLowerCase()) && (tracker.status === 'pending' || (tracker.status === 'assigned' && !tracker.mechanicId)) && (
                      <div className="assignment-box">
                        <select
                          className="auth-input small"
                          onChange={(e) => handleAssignMechanic(tracker.id, e.target.value)}
                          value=""
                        >
                          <option value="" disabled>{t("Assign Mechanic")}</option>
                          {mechanics.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>
                    )}

                    {currentUser.role?.toLowerCase() === 'mechanic' && String(tracker.mechanicId) === String(currentUser.id) && (
                      <div className="mechanic-actions">
                        {tracker.status === 'assigned' && (
                          <button className="btn-primary w-100" onClick={() => handleStartJourney(tracker.id)}>
                            <Navigation size={14} /> {t("Start Journey")}
                          </button>
                        )}
                        {tracker.status === 'started' && (
                          <button className="btn-success w-100" onClick={() => handleArrived(tracker.id)}>
                            <CheckCircle2 size={14} /> {t("I Have Arrived")}
                          </button>
                        )}
                        {tracker.status === 'arrived' && (
                          <button className="btn-primary w-100" onClick={() => updateItem('trackers', tracker.id, { status: 'in-progress' })}>
                            <Wrench size={14} /> {t("Start Repair")}
                          </button>
                        )}
                        {tracker.status === 'in-progress' && (
                          <button className="btn-success w-100" onClick={() => handleCompleteRepair(tracker.id)}>
                            <Check size={14} /> {t("Complete Job")}
                          </button>
                        )}
                      </div>
                    )}

                    {currentUser.role === 'customer' && tracker.status === 'pending' && (
                      <div className="customer-actions" style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                        <button className="btn-outline w-100" style={{ padding: '8px', fontSize: '0.8rem' }} onClick={(e) => { e.stopPropagation(); handleEditLocation(tracker.id); }}>
                          <Navigation size={14} /> {t("Edit Location")}
                        </button>
                        <button className="btn-outline-danger w-100" style={{ padding: '8px', fontSize: '0.8rem' }} onClick={(e) => { e.stopPropagation(); handleCancelRequest(tracker.id); }}>
                          <Trash2 size={14} /> {t("Cancel")}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <main ref={mapContainerRef} className="map-container-main glass-panel">
          <div className="map-overlay-info">
            {selectedTracker && selectedTracker.status !== 'assigned' && (
              <div className="eta-card">
                <Clock size={16} />
                <span>{t("ETA")}: <strong>{calculateETA(selectedTracker)}</strong></span>
              </div>
            )}
            <div className="region-badge">
              <MapPin size={14} />
              <span>Ethiopia, Addis Ababa</span>
            </div>
          </div>

          <MapContainer
            center={[9.03, 38.74]}
            zoom={12}
            zoomControl={false}
            scrollWheelZoom={true}
            className="leaflet-main-map"
          >
            <SatelliteTileLayer mapType={mapType} />
            <SatelliteMapControls
              mapType={mapType}
              onMapTypeChange={handleMapTypeChange}
              containerRef={mapContainerRef}
              defaultCenter={[9.03, 38.74]}
              defaultZoom={12}
              onLocationDetected={(lat, lng) => {
                const coords = [lat, lng];
                if (currentUser?.role?.toLowerCase() === 'mechanic') {
                  setMechanicCurrentPos(coords);
                  const activeJob = selectedTracker || myTrackers.find(tr => String(tr.mechanicId) === String(currentUser?.id) && ['assigned', 'started'].includes(tr.status));
                  if (activeJob) {
                    updateItem('trackers', activeJob.id, { mechanicLocation: coords });
                    const custCoords = getCustomerCoords(activeJob);
                    if (custCoords) {
                      setFocusRequest({ bounds: [coords, custCoords], ts: Date.now() });
                    }
                  }
                }
              }}
              t={t}
            />

            {isSelectingLocation && (
              <LocationPicker onLocationSelect={handleLocationSelect} />
            )}

            <MapUpdater
              focusRequest={focusRequest}
              routeBounds={
                !pinningLocation && selectedTracker && getCustomerCoords(selectedTracker) && ((currentUser?.role?.toLowerCase() === 'mechanic' ? mechanicCurrentPos : null) || getMechanicCoords(selectedTracker))
                  ? [
                      (currentUser?.role?.toLowerCase() === 'mechanic' ? mechanicCurrentPos : null) || getMechanicCoords(selectedTracker),
                      getCustomerCoords(selectedTracker)
                    ]
                  : null
              }
              center={
                pinningLocation ||
                (currentUser?.role?.toLowerCase() === 'mechanic'
                  ? (mechanicCurrentPos || getMechanicCoords(selectedTracker))
                  : getCustomerCoords(selectedTracker) || getMechanicCoords(selectedTracker))
              }
            />

            {pinningLocation && (
              <Marker position={pinningLocation} icon={customerIcon}>
                <Popup>{t("New Request Location")}</Popup>
              </Marker>
            )}

            {/* Render trackers without duplicating the same mechanic marker on the map */}
            {(() => {
              const prioritized = [...myTrackers].sort((a, b) => {
                if (a.id === selectedTracker?.id) return -1;
                if (b.id === selectedTracker?.id) return 1;
                if (a.status === 'started' && b.status !== 'started') return -1;
                if (b.status === 'started' && a.status !== 'started') return 1;
                return 0;
              });
              const seenMechanics = new Set();

              return prioritized.map(tracker => {
                const custCoords = getCustomerCoords(tracker);
                const isSelfMech = currentUser?.role?.toLowerCase() === 'mechanic' && String(tracker.mechanicId) === String(currentUser?.id);
                const mechCoords = (isSelfMech && mechanicCurrentPos) ? mechanicCurrentPos : getMechanicCoords(tracker);
                const assignedMech = staff.find(s => String(s.id) === String(tracker.mechanicId));
                const mechKey = tracker.mechanicId ? String(tracker.mechanicId) : null;
                const shouldRenderMech = Boolean(
                  mechCoords &&
                  mechKey &&
                  !['completed', 'cancelled'].includes(tracker.status) &&
                  !seenMechanics.has(mechKey)
                );
                if (shouldRenderMech) seenMechanics.add(mechKey);

                const trail = routeHistory[tracker.id] || (mechCoords ? [mechCoords] : []);
                const startCoords = trail[0] || mechCoords;
                const mechAvatarIcon = createEmployeeAvatarIcon(assignedMech, tracker.status);
                return (
                <React.Fragment key={tracker.id}>
                  {shouldRenderMech && startCoords && trail.length > 1 && (
                    <Marker position={startCoords} icon={startPointIcon}>
                      <Popup>
                        <div className="popup-info">
                          <strong>{t("Start Location")}</strong><br />
                          <small>{startCoords[0].toFixed(5)}, {startCoords[1].toFixed(5)}</small>
                        </div>
                      </Popup>
                    </Marker>
                  )}

                  {shouldRenderMech && trail.length > 1 && (
                    <Polyline
                      positions={trail}
                      color="#10b981"
                      weight={4}
                      opacity={0.9}
                    />
                  )}

                  {custCoords && (
                    <Marker
                      position={custCoords}
                      icon={customerIcon}
                    >
                      <Popup>
                        <div className="popup-info">
                          <strong>{t("Destination")}: {customers.find(c => String(c.id) === String(tracker.customerId))?.name || t("Guest")}</strong><br />
                          <span>{t("Status")}: <span className={`badge-${tracker.status}`}>{t(tracker.status)}</span></span><br />
                          <small>{custCoords[0].toFixed(5)}, {custCoords[1].toFixed(5)}</small><br />
                          <small>{new Date(tracker.timestamp).toLocaleString()}</small>
                        </div>
                      </Popup>
                    </Marker>
                  )}

                  {shouldRenderMech && (
                    <Marker position={mechCoords} icon={mechAvatarIcon}>
                      <Popup>
                        <div className="popup-info">
                          <strong>{assignedMech?.name || t("Mechanic")}</strong><br />
                          <span>{t("Status")}: <span className={`badge-${tracker.status}`}>{t(tracker.status)}</span></span><br />
                          <small>{t("Current Location")}: {mechCoords[0].toFixed(5)}, {mechCoords[1].toFixed(5)}</small><br />
                          <small>{t("Live Tracking Active")}</small>
                        </div>
                      </Popup>
                    </Marker>
                  )}

                  {custCoords && shouldRenderMech && (
                    <Polyline
                      positions={[mechCoords, custCoords]}
                      color={tracker.id === selectedTracker?.id ? "#4361ee" : "rgba(67, 97, 238, 0.45)"}
                      dashArray="6, 10"
                      weight={tracker.id === selectedTracker?.id ? 4 : 2}
                    />
                  )}
                </React.Fragment>
                );
              });
            })()}
          </MapContainer>
        </main>
      </div>
    </div>
  );
};

export default MapTracker;
