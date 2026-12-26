import React, { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  detectFace, evaluateLiveness, compareFaceDescriptors, captureFrameSnapshot
} from '../utils/faceRecognition';
import {
  Camera, ShieldCheck, MapPin, Navigation, Clock, CheckCircle2,
  XCircle, AlertTriangle, RefreshCw, UserCheck, Calendar, ArrowRight,
  User, Check, Lock, ChevronRight, Eye, Smile, Crosshair
} from 'lucide-react';
import './StaffAttendancePortal.css';

// Haversine formula on client for instant live radar feedback
function calcDistanceMeters(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return null;
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export default function StaffAttendancePortal({ selectedEmployeeId, onRefreshAdminData }) {
  const { showToast, t } = useAppContext();
  const { currentUser } = useAuth();
  const isAdminOrManager = ['admin', 'coder', 'manager'].includes(currentUser?.role);

  // Core State
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [todayData, setTodayData] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  // GPS State
  const [gpsLoading, setGpsLoading] = useState(true);
  const [gpsCoords, setGpsCoords] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [gpsError, setGpsError] = useState(null);
  const [distanceToGarage, setDistanceToGarage] = useState(null);

  // Camera & Face Verification State
  const videoRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const enrolledDescriptorRef = useRef(null);
  const baselineEarRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [faceModelsLoaded, setFaceModelsLoaded] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceDescriptor, setFaceDescriptor] = useState(null);
  const [faceVerified, setFaceVerified] = useState(false);
  const [matchScore, setMatchScore] = useState(null);
  const [verificationError, setVerificationError] = useState(null);

  // Liveness Detection State
  const [livenessStage, setLivenessStage] = useState('blink'); // 'blink' | 'smile' | 'passed'
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [livenessMessage, setLivenessMessage] = useState('Look straight and blink your eyes naturally');

  // Face Registration Modal State
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const enrollVideoRef = useRef(null);
  const enrollStreamRef = useRef(null);
  const [enrollCameraActive, setEnrollCameraActive] = useState(false);
  const [enrollCameraError, setEnrollCameraError] = useState(null);

  // Live Digital Clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch status on load
  const loadTodayStatus = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setLoadError(null);
      const data = await api.getAttendanceTodayStatus(selectedEmployeeId);
      setTodayData(data);
    } catch (err) {
      setLoadError(err.message || t('Unable to load attendance profile.'));
      showToast(`${t('Error loading attendance status')}: ${err.message}`, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedEmployeeId, showToast, t]);

  useEffect(() => {
    loadTodayStatus();
  }, [loadTodayStatus]);

  // Request GPS Location when component mounts
  const acquireGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError(t('Geolocation is not supported by your browser'));
      setGpsLoading(false);
      return;
    }
    setGpsLoading(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        setGpsCoords({ latitude, longitude });
        setGpsAccuracy(Math.round(accuracy));
        setGpsLoading(false);

        if (todayData?.garageSettings?.latitude && todayData?.garageSettings?.longitude) {
          const dist = calcDistanceMeters(
            latitude, longitude,
            todayData.garageSettings.latitude, todayData.garageSettings.longitude
          );
          setDistanceToGarage(dist);
        }
      },
      (err) => {
        let msg = t('Location access denied or unavailable.');
        if (err.code === 1) msg = t('Location permission denied. Please allow location access to verify attendance.');
        else if (err.code === 2) msg = t('GPS position unavailable. Check device settings.');
        else if (err.code === 3) msg = t('GPS request timed out.');
        setGpsError(msg);
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [todayData?.garageSettings, t]);

  useEffect(() => {
    if (todayData) {
      acquireGps();
    }
  }, [todayData, acquireGps]);

  // Start Camera Feed
  const startCamera = async () => {
    if (startingCamera) return;
    setStartingCamera(true);
    setCameraError(null);
    setVerificationError(null);
    setFaceVerified(false);
    setFaceDetected(false);
    setFaceDescriptor(null);
    setMatchScore(null);
    setLivenessPassed(false);
    setLivenessStage('blink');
    baselineEarRef.current = null;
    setLivenessMessage(t('Look straight and blink both eyes (close briefly)'));

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(t('Camera API is not supported in this browser or requires HTTPS/localhost.'));
      setStartingCamera(false);
      return;
    }

    try {
      // Ensure any previous stream is closed before opening a new one
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach(tr => tr.stop());
        cameraStreamRef.current = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
      });
      cameraStreamRef.current = stream;
      setCameraActive(true);
    } catch (err) {
      setCameraError(t('Camera access denied or unavailable. Please enable camera permission and try again.'));
      setCameraActive(false);
    } finally {
      setStartingCamera(false);
    }
  };

  // Attach MediaStream once <video ref={videoRef}> is mounted
  useEffect(() => {
    if (cameraActive && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  // Stop Camera Feed
  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach(t => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject.getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setFaceVerified(false);
    setFaceDetected(false);
    setLivenessPassed(false);
    setLivenessStage('blink');
  };

  // Clean up camera on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      stopEnrollCamera();
    };
  }, []);

  // Biometric Detection & Liveness Loop (throttled to ~350ms so main thread never freezes)
  useEffect(() => {
    if (!cameraActive) return;

    let cancelled = false;
    let timerId = null;

    const runDetection = async () => {
      if (cancelled) return;

      const video = videoRef.current;
      if (!video || video.paused || video.ended || video.readyState < 2 || video.videoWidth === 0) {
        timerId = setTimeout(runDetection, 250);
        return;
      }

      try {
        const detection = await detectFace(video);
        if (cancelled) return;
        setFaceModelsLoaded(true);

        if (detection) {
          setFaceDetected(true);
          setFaceDescriptor(Array.from(detection.descriptor));

          // Evaluate Liveness Challenge
          let currentLivenessPassed = livenessPassed;
          if (!currentLivenessPassed) {
            if (!todayData?.garageSettings?.requireLiveness) {
              currentLivenessPassed = true;
              setLivenessPassed(true);
              setLivenessStage('passed');
            } else {
              const check = evaluateLiveness(detection, livenessStage);
              let passed = check.passed;
              if (livenessStage === 'blink' && typeof check.ear === 'number') {
                // Track highest open-eye EAR as baseline and detect relative >=15% drop too
                if (!baselineEarRef.current || check.ear > baselineEarRef.current) {
                  baselineEarRef.current = check.ear;
                }
                if (baselineEarRef.current && check.ear < baselineEarRef.current * 0.84) {
                  passed = true;
                }
              }

              if (passed) {
                if (livenessStage === 'blink') {
                  setLivenessStage('smile');
                  setLivenessMessage(t('Blink detected! Now please smile for the camera'));
                } else if (livenessStage === 'smile') {
                  setLivenessStage('passed');
                  setLivenessPassed(true);
                  currentLivenessPassed = true;
                  setLivenessMessage(t('Liveness verified! Real person confirmed.'));
                }
              } else {
                setLivenessMessage(t(check.message));
              }
            }
          }

          // If liveness passed and employee has enrolled face, verify match (cache descriptor)
          if (currentLivenessPassed && !faceVerified && todayData?.employee?.id) {
            try {
              if (!enrolledDescriptorRef.current) {
                const enrolled = await api.getFaceDescriptor(todayData.employee.id);
                if (enrolled && enrolled.descriptor) {
                  enrolledDescriptorRef.current = enrolled.descriptor;
                }
              }
              if (enrolledDescriptorRef.current && !cancelled) {
                const comparison = compareFaceDescriptors(detection.descriptor, enrolledDescriptorRef.current);
                if (comparison.match) {
                  setFaceVerified(true);
                  setMatchScore(comparison.confidence);
                  setVerificationError(null);
                } else {
                  setFaceVerified(false);
                  setMatchScore(comparison.confidence);
                  setVerificationError(`${t('Face mismatch')} (${comparison.confidence}% ${t('Match')}). ${t('Must match registered profile.')}`);
                }
              }
            } catch (e) {
              if (!cancelled) setVerificationError(e.message);
            }
          }
        } else {
          setFaceDetected(false);
        }
      } catch (err) {
        if (!cancelled) {
          setVerificationError(err.message || t('Face detection error'));
        }
      } finally {
        if (!cancelled) {
          timerId = setTimeout(runDetection, livenessPassed ? 350 : 120);
        }
      }
    };

    timerId = setTimeout(runDetection, 350);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [cameraActive, livenessPassed, livenessStage, faceVerified, todayData?.employee?.id, todayData?.garageSettings?.requireLiveness]);

  // Handle Clock-In
  const handleClockIn = async () => {
    if (submitting) return;

    if (!gpsCoords) {
      showToast(t('Cannot clock in: GPS location coordinates not detected yet.'), 'error');
      return;
    }

    if (todayData?.garageSettings?.requireFaceVerification && !faceVerified) {
      showToast(t('Cannot clock in: Live face identity verification required.'), 'error');
      return;
    }

    setSubmitting(true);
    try {
      const photo = captureFrameSnapshot(videoRef.current, 320);
      const res = await api.clockInAttendance({
        employeeId: todayData.employee.id,
        latitude: gpsCoords.latitude,
        longitude: gpsCoords.longitude,
        accuracy: gpsAccuracy,
        faceDescriptor,
        livePhoto: photo,
        livenessVerified: livenessPassed || !todayData?.garageSettings?.requireLiveness
      });

      showToast(res.message || t('Clocked in successfully!'), 'success');
      stopCamera();
      await loadTodayStatus();
      if (onRefreshAdminData) onRefreshAdminData();
    } catch (err) {
      showToast(`${t('Clock-in failed')}: ${err.message}`, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Clock-Out
  const handleClockOut = async () => {
    if (submitting) return;

    if (!gpsCoords) {
      showToast(t('Cannot clock out: GPS location coordinates not detected yet.'), 'error');
      return;
    }

    if (todayData?.garageSettings?.requireFaceVerification && !faceVerified) {
      showToast(t('Cannot clock out: Live face identity verification required.'), 'error');
      return;
    }

    setSubmitting(true);
    try {
      const photo = captureFrameSnapshot(videoRef.current, 320);
      const res = await api.clockOutAttendance({
        employeeId: todayData.employee.id,
        latitude: gpsCoords.latitude,
        longitude: gpsCoords.longitude,
        accuracy: gpsAccuracy,
        faceDescriptor,
        livePhoto: photo,
        livenessVerified: livenessPassed || !todayData?.garageSettings?.requireLiveness
      });

      showToast(res.message || t('Clocked out successfully!'), 'success');
      stopCamera();
      await loadTodayStatus();
      if (onRefreshAdminData) onRefreshAdminData();
    } catch (err) {
      showToast(`${t('Clock-out failed')}: ${err.message}`, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Face Enrollment Modal
  const startEnrollCamera = async () => {
    setEnrollCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = t('Camera API is not supported in this browser or requires HTTPS/localhost.');
      setEnrollCameraError(msg);
      showToast(msg, 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 480, height: 480, facingMode: 'user' }
      });
      enrollStreamRef.current = stream;
      setEnrollCameraActive(true);
    } catch (err) {
      const msg = `${t('Cannot access camera for enrollment')}: ${err.message}`;
      setEnrollCameraError(msg);
      showToast(msg, 'error');
    }
  };

  useEffect(() => {
    if (showEnrollModal && enrollCameraActive && enrollVideoRef.current && enrollStreamRef.current) {
      enrollVideoRef.current.srcObject = enrollStreamRef.current;
      enrollVideoRef.current.play().catch(() => {});
    }
  }, [showEnrollModal, enrollCameraActive]);

  const stopEnrollCamera = () => {
    if (enrollStreamRef.current) {
      enrollStreamRef.current.getTracks().forEach(t => t.stop());
      enrollStreamRef.current = null;
    }
    if (enrollVideoRef.current && enrollVideoRef.current.srcObject) {
      enrollVideoRef.current.srcObject.getTracks().forEach(t => t.stop());
      enrollVideoRef.current.srcObject = null;
    }
    setEnrollCameraActive(false);
    setEnrollCameraError(null);
  };

  const handleCaptureAndEnroll = async () => {
    if (!enrollVideoRef.current || enrolling) return;
    setEnrolling(true);
    try {
      const detection = await detectFace(enrollVideoRef.current);
      if (!detection) {
        showToast(t('No clear face detected. Please face the camera in good lighting.'), 'error');
        setEnrolling(false);
        return;
      }

      const descriptorArr = Array.from(detection.descriptor);
      const photo = captureFrameSnapshot(enrollVideoRef.current, 320);
      const res = await api.enrollFaceBiometrics({
        employeeId: todayData.employee.id,
        descriptor: descriptorArr,
        photoUrl: photo,
        reason: 'Self-service biometric face registration'
      });

      if (res?.status === 'pending_approval') {
        showToast(t('Face registration submitted! Waiting for Admin approval.'), 'info');
      } else {
        enrolledDescriptorRef.current = descriptorArr;
        showToast(`${t('Face enrolled successfully for')} ${todayData.employee.fullName}!`, 'success');
      }
      stopEnrollCamera();
      setShowEnrollModal(false);
      await loadTodayStatus(true);
    } catch (err) {
      showToast(`${t('Enrollment failed')}: ${err.message}`, 'error');
    } finally {
      setEnrolling(false);
    }
  };

  if (loading) {
    return (
      <div className="staff-loading-card">
        <RefreshCw className="staff-spin" size={32} />
        <p>{t('Loading biometric attendance profile...')}</p>
      </div>
    );
  }

  if (loadError && !todayData) {
    return (
      <div className="staff-loading-card">
        <AlertTriangle size={36} style={{ color: '#ef4444' }} />
        <p style={{ color: '#ef4444', fontWeight: 600 }}>{t('Unable to load attendance profile')}</p>
        <p style={{ fontSize: '0.85rem', opacity: 0.8 }}>{loadError}</p>
        <button type="button" className="staff-btn-camera-start" onClick={loadTodayStatus}>
          <RefreshCw size={16} />
          <span>{t('Retry')}</span>
        </button>
      </div>
    );
  }

  const emp = todayData?.employee;
  const rec = todayData?.todayRecord;
  const garageSettings = todayData?.garageSettings;
  const requireFace = garageSettings?.requireFaceVerification !== false;

  const isGeofenceConfigured = Boolean(garageSettings?.latitude && garageSettings?.longitude);
  const isInsideGeofence = isGeofenceConfigured && distanceToGarage !== null &&
    distanceToGarage <= (garageSettings?.geofenceRadius || 100) + Math.min(gpsAccuracy || 0, 30);

  const hasClockedIn = Boolean(rec?.checkIn);
  const hasClockedOut = Boolean(rec?.checkOut);

  return (
    <div className="staff-portal-container">
      {/* Top Banner / Welcome Card */}
      <div className="staff-hero-card">
        <div className="staff-user-info">
          <div className="staff-avatar-wrapper">
            {emp?.facePhoto ? (
              <img src={emp.facePhoto} alt={emp.fullName} className="staff-avatar-img" />
            ) : (
              <div className="staff-avatar-placeholder">
                <User size={32} />
              </div>
            )}
            {emp?.faceEnrolled ? (
              <span className="staff-enrolled-badge" title={t('Face Biometrics Registered')}>
                <ShieldCheck size={14} />
              </span>
            ) : (
              <span className="staff-unenrolled-badge" title={t('Face Not Enrolled')}>
                <AlertTriangle size={14} />
              </span>
            )}
          </div>
          <div>
            <div className="staff-greeting">{t('Welcome')},</div>
            <h2>{emp?.fullName || currentUser?.name}</h2>
            <div className="staff-meta-row">
              <span className="staff-badge">{emp?.employeeNumber || t('STAFF')}</span>
              <span className="staff-badge-dept">{t(emp?.department || currentUser?.role)}</span>
              {emp?.faceEnrolled ? (
                <span className="staff-badge-success"><CheckCircle2 size={12} /> {t('Biometrics Active')}</span>
              ) : emp?.faceStatus === 'pending_approval' ? (
                <span className="staff-badge-warning"><Clock size={12} /> {t('Pending Admin Approval')}</span>
              ) : emp?.faceStatus === 'rejected' ? (
                <span className="staff-badge-warning" style={{ color: '#ef4444' }}><XCircle size={12} /> {t('Face Rejected')}</span>
              ) : (
                <span className="staff-badge-warning"><AlertTriangle size={12} /> {t('Biometrics Not Enrolled')}</span>
              )}
            </div>
          </div>
        </div>

        {/* Live Digital Clock & Shift Status */}
        <div className="staff-clock-card">
          <div className="staff-digital-clock">
            {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
          <div className="staff-clock-date">
            <Calendar size={14} />
            <span>{currentTime.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</span>
          </div>

          <div className="staff-shift-status">
            {!hasClockedIn ? (
              <span className="shift-pill not-started">{t('Shift Not Started')}</span>
            ) : !hasClockedOut ? (
              <span className="shift-pill working">● {t('Active on Shift')}</span>
            ) : (
              <span className="shift-pill completed">✓ {t('Shift Completed')}</span>
            )}
          </div>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="staff-portal-grid">
        {/* Left Column: Verification Camera & Actions */}
        <div className="staff-action-card">
          <div className="staff-card-header">
            <h3><Camera size={18} /> {t('Biometric Identity Verification')}</h3>
            {emp?.faceEnrolled ? (
              (isAdminOrManager || garageSettings?.allowSelfRegistration) && (
                <button
                  type="button"
                  className="staff-btn-text"
                  onClick={() => { setShowEnrollModal(true); startEnrollCamera(); }}
                >
                  {t('Re-enroll Face')}
                </button>
              )
            ) : (
              <button
                type="button"
                className="staff-btn-enroll-prompt"
                onClick={() => { setShowEnrollModal(true); startEnrollCamera(); }}
              >
                + {t('Enroll Face Now')}
              </button>
            )}
          </div>

          {/* Camera Stage */}
          <div className="staff-camera-box">
            {!cameraActive ? (
              <div className="staff-camera-placeholder">
                <Camera size={48} className="staff-camera-idle-icon" />
                {!emp?.faceEnrolled ? (
                  emp?.faceStatus === 'pending_approval' ? (
                    <>
                      <p style={{ fontWeight: 600, color: '#fbbf24', margin: 0 }}>
                        {t('Face Registration Pending Admin Approval')}
                      </p>
                      <p style={{ fontSize: '0.85rem', margin: 0 }}>
                        {t('Your face photo has been submitted. An administrator will view and approve it before you can clock in.')}
                      </p>
                      <button
                        type="button"
                        className="staff-btn-secondary"
                        onClick={() => { setShowEnrollModal(true); startEnrollCamera(); }}
                      >
                        <Camera size={16} />
                        <span>{t('Re-capture Face')}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <p style={{ fontWeight: 600, color: '#f8fafc', margin: 0 }}>
                        {emp?.faceStatus === 'rejected'
                          ? t('Face Registration Rejected — Please Re-register')
                          : t('Step 1: Save Your Face Profile First')}
                      </p>
                      <p style={{ fontSize: '0.85rem', margin: 0 }}>
                        {t('Register your face once before clocking in or out.')}
                      </p>
                      <button
                        type="button"
                        className="staff-btn-camera-start"
                        onClick={() => { setShowEnrollModal(true); startEnrollCamera(); }}
                      >
                        <Camera size={16} />
                        <span>{t('Start Camera & Save Face')}</span>
                      </button>
                    </>
                  )
                ) : (
                  <>
                    <p>{t('Start live camera verification to clock in or out.')}</p>
                    <button
                      type="button"
                      className="staff-btn-camera-start"
                      onClick={startCamera}
                      disabled={startingCamera}
                    >
                      <Camera size={16} />
                      <span>{startingCamera ? t('Starting Camera...') : t('Start Camera')}</span>
                    </button>
                  </>
                )}
                {cameraError && (
                  <p className="staff-enroll-note" style={{ color: '#f87171', marginTop: 4 }}>
                    {cameraError}
                  </p>
                )}
              </div>
            ) : (
              <div className="staff-video-wrapper">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="staff-video-feed"
                />

                {/* Oval Face Guide Overlay */}
                <div className={`staff-face-oval ${faceDetected ? 'detected' : ''} ${faceVerified ? 'verified' : ''}`}>
                  <div className="staff-scan-line"></div>
                </div>

                {/* Real-time Feedback Pill Overlay */}
                <div className="staff-video-overlay-pill">
                  {faceVerified ? (
                    <span className="pill-success">
                      <CheckCircle2 size={16} /> {t('Verified')} ({matchScore}% {t('Match')})
                    </span>
                  ) : faceDetected ? (
                    <span className="pill-action">
                      {livenessStage === 'blink' ? <Eye size={16} /> : <Smile size={16} />}
                      {livenessMessage}
                    </span>
                  ) : (
                    <span className="pill-waiting">
                      <Crosshair size={16} /> {t('Align face inside frame')}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="staff-btn-stop-camera"
                  onClick={stopCamera}
                  title={t('Close Camera')}
                >
                  ✕
                </button>
              </div>
            )}
          </div>

          {/* Verification Status Banner */}
          {verificationError && (
            <div className="staff-alert-danger">
              <XCircle size={18} />
              <span>{verificationError}</span>
            </div>
          )}

          {/* Clock In / Out Action Buttons */}
          <div className="staff-action-buttons">
            <button
              type="button"
              className="staff-btn-clockin"
              onClick={handleClockIn}
              disabled={submitting || hasClockedIn || (requireFace && (!emp?.faceEnrolled || !cameraActive || !faceVerified)) || (!isInsideGeofence && garageSettings?.requireGps)}
            >
              <UserCheck size={20} />
              <div>
                <strong>{submitting ? t('Verifying...') : t('Clock In')}</strong>
                <small>{hasClockedIn ? `${t('Clocked in at')} ${new Date(rec.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : !emp?.faceEnrolled && requireFace ? t('Save Face First') : t('Start Work Shift')}</small>
              </div>
            </button>

            <button
              type="button"
              className="staff-btn-clockout"
              onClick={handleClockOut}
              disabled={submitting || !hasClockedIn || hasClockedOut || (requireFace && (!emp?.faceEnrolled || !cameraActive || !faceVerified)) || (!isInsideGeofence && garageSettings?.requireGps)}
            >
              <CheckCircle2 size={20} />
              <div>
                <strong>{submitting ? t('Verifying...') : t('Clock Out')}</strong>
                <small>{hasClockedOut ? `${t('Clocked out at')} ${new Date(rec.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : !emp?.faceEnrolled && requireFace ? t('Save Face First') : t('End Work Shift')}</small>
              </div>
            </button>
          </div>
        </div>

        {/* Right Column: GPS Geofence Radar & Shift Summary */}
        <div className="staff-info-column">
          {/* GPS Radar Card */}
          <div className="staff-card">
            <div className="staff-card-header">
              <h3><Navigation size={18} /> {t('GPS Geofence Radar')}</h3>
              <button type="button" className="staff-btn-refresh" onClick={acquireGps} disabled={gpsLoading} title={t('Refresh GPS')}>
                <RefreshCw size={14} className={gpsLoading ? 'staff-spin' : ''} />
              </button>
            </div>

            <div className="staff-gps-radar-box">
              {gpsLoading ? (
                <div className="gps-state-loading">
                  <RefreshCw className="staff-spin" size={24} />
                  <span>{t('Acquiring high-accuracy GPS coordinates...')}</span>
                </div>
              ) : gpsError ? (
                <div className="gps-state-error">
                  <AlertTriangle size={24} />
                  <span>{gpsError}</span>
                  <button type="button" className="staff-btn-secondary" onClick={acquireGps}>
                    {t('Retry GPS Access')}
                  </button>
                </div>
              ) : (
                <div className="gps-radar-details">
                  <div className="gps-indicator-row">
                    <div className="gps-distance-big">
                      {distanceToGarage !== null ? (
                        <>
                          <strong>{distanceToGarage}</strong>
                          <span>{t('meters from garage')}</span>
                        </>
                      ) : (
                        <span>{t('Garage location pending setup')}</span>
                      )}
                    </div>
                    <div>
                      {isInsideGeofence ? (
                        <span className="geofence-badge-inside">
                          <CheckCircle2 size={16} /> {t('Inside Geofence')}
                        </span>
                      ) : (
                        <span className="geofence-badge-outside">
                          <AlertTriangle size={16} /> {t('Outside Geofence')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="gps-stats-list">
                    <div className="gps-stat-item">
                      <span>{t('Accuracy')}</span>
                      <strong>±{gpsAccuracy}m</strong>
                    </div>
                    <div className="gps-stat-item">
                      <span>{t('Allowed Radius')}</span>
                      <strong>{garageSettings?.geofenceRadius || 100}m</strong>
                    </div>
                    <div className="gps-stat-item">
                      <span>{t('Coordinates')}</span>
                      <strong>{gpsCoords?.latitude?.toFixed(4)}, {gpsCoords?.longitude?.toFixed(4)}</strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Today's Log Card */}
          <div className="staff-card">
            <h3><Clock size={18} /> {t("Today's Attendance Timeline")}</h3>
            <div className="staff-timeline">
              <div className={`timeline-item ${hasClockedIn ? 'done' : 'pending'}`}>
                <div className="timeline-icon">
                  {hasClockedIn ? <Check size={14} /> : '1'}
                </div>
                <div className="timeline-content">
                  <div className="timeline-title">{t('Clock-In')}</div>
                  <div className="timeline-time">
                    {hasClockedIn ? new Date(rec.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('Not recorded')}
                  </div>
                  {rec?.clockInDistance !== null && rec?.clockInDistance !== undefined && (
                    <div className="timeline-sub">
                      {t('Distance')}: {rec.clockInDistance}m | {t('Face Verified')}: {rec.clockInFaceVerified ? t('Yes') : t('No')}
                    </div>
                  )}
                </div>
              </div>

              <div className={`timeline-item ${hasClockedOut ? 'done' : hasClockedIn ? 'active' : 'pending'}`}>
                <div className="timeline-icon">
                  {hasClockedOut ? <Check size={14} /> : '2'}
                </div>
                <div className="timeline-content">
                  <div className="timeline-title">{t('Clock-Out')}</div>
                  <div className="timeline-time">
                    {hasClockedOut ? new Date(rec.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t('Pending shift completion')}
                  </div>
                  {rec?.workingHours > 0 && (
                    <div className="timeline-sub">
                      {t('Total Shift')}: {rec.workingHours} {t('hrs')} {rec.overtimeHours > 0 ? `(${rec.overtimeHours}h OT)` : ''}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Past History Table */}
          {todayData?.history && todayData.history.length > 0 && (
            <div className="staff-card">
              <h3><Calendar size={18} /> {t('Recent Attendance History')}</h3>
              <div className="staff-history-list">
                {todayData.history.slice(0, 5).map(h => (
                  <div key={h.id} className="history-row">
                    <div>
                      <strong>{new Date(h.attendanceDate).toLocaleDateString([], { month: 'short', day: 'numeric' })}</strong>
                      <span className="history-times">
                        {h.checkIn ? new Date(h.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'} - {h.checkOut ? new Date(h.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                      </span>
                    </div>
                    <div className="history-right">
                      <span className={`status-pill ${h.status.toLowerCase().replace(' ', '-')}`}>
                        {t(h.status)}
                      </span>
                      <small>{h.workingHours || 0} {t('hrs')}</small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Face Registration Modal */}
      {showEnrollModal && (
        <div className="staff-modal-overlay">
          <div className="staff-modal-content">
            <div className="staff-modal-header">
              <h3>{t('Enroll Face Biometrics')}: {emp?.fullName}</h3>
              <button
                type="button"
                className="staff-modal-close"
                onClick={() => { stopEnrollCamera(); setShowEnrollModal(false); }}
              >
                ✕
              </button>
            </div>

            <div className="staff-modal-body">
              <p className="staff-modal-desc">
                {t('Look directly into the camera in a well-lit area without sunglasses or hats. The system will extract your unique 128-d face descriptor vector.')}
              </p>

              <div className="staff-enroll-camera-box">
                <video
                  ref={enrollVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="staff-enroll-video"
                />
                <div className="staff-enroll-face-guide"></div>
              </div>
              {enrollCameraError && (
                <div className="staff-alert-danger" style={{ marginTop: 10 }}>
                  <XCircle size={18} />
                  <span>{enrollCameraError}</span>
                </div>
              )}

              <div className="staff-modal-actions">
                <button
                  type="button"
                  className="staff-btn-secondary"
                  onClick={() => { stopEnrollCamera(); setShowEnrollModal(false); }}
                  disabled={enrolling}
                >
                  {t('Cancel')}
                </button>
                {!enrollCameraActive && (
                  <button
                    type="button"
                    className="staff-btn-secondary"
                    onClick={startEnrollCamera}
                    disabled={enrolling}
                  >
                    <Camera size={16} />
                    <span>{t('Retry Camera')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="staff-btn-primary"
                  onClick={handleCaptureAndEnroll}
                  disabled={enrolling || !enrollCameraActive}
                >
                  {enrolling ? <RefreshCw className="staff-spin" size={16} /> : <Camera size={16} />}
                  <span>{enrolling ? t('Saving Face...') : t('Capture & Save Face')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
