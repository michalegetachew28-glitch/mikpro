import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Phone, PhoneOff, Mic, MicOff, User, X, Volume2, VolumeX,
  Maximize2, Minimize2, Signal, RefreshCw, Settings, Lock,
  Wifi, Video, VideoOff, SwitchCamera
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { useWebRTC } from '../hooks/useWebRTC';
import GroupCallOverlay from './GroupCallOverlay';
import './CallOverlay.css';

const CallOverlay = () => {
  const { callState, activeCall, callSubStatus, acceptCall, endCall, sendCallWS } = useAppContext();
  const { currentUser } = useAuth();

  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isLoudMode, setIsLoudMode] = useState(false);
  const [isRemoteMuted, setIsRemoteMuted] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isControlsVisible, setIsControlsVisible] = useState(true);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [pipPosition, setPipPosition] = useState({ x: 0, y: 0 });
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [needsInteraction, setNeedsInteraction] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [facingMode, setFacingMode] = useState('user');

  // Audio/Video device selection
  const [audioInputs, setAudioInputs] = useState([]);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('');

  const [localStream, setLocalStream] = useState(null);
  const mediaRequestingRef = useRef(false);
  const localVideoRef = useRef(null);
  const localVideoFullRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const controlsTimer = useRef(null);
  const audioCtxRef = useRef(null);
  const audioSourceRef = useRef(null);
  const gainNodeRef = useRef(null);
  const audioDestRef = useRef(null);
  const sourceTrackIdRef = useRef(null);

  const {
    remoteStream,
    videoState,
    connectionQuality,
    isReconnecting,
    remoteMediaState,
    sendMediaState,
    replaceTrack,
    reconnectMedia,
  } = useWebRTC({
    localStream,
    mediaReady: Boolean(localStream || mediaError),
    callState,
    activeCall,
    currentUser,
    sendCallWS,
  });

  // Enumerate audio input/output devices when available
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
      setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
    } catch (e) { /* ignore */ }
  }, []);

  // Build or update Web Audio gain pipeline for Loud Sound Mode
  const applyLoudAudioPipeline = useCallback(async (stream, loud) => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl || !stream) return;

    const audioTracks = stream.getAudioTracks();
    if (!loud || audioTracks.length === 0) {
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = 1.0;
      }
      if (audioEl.srcObject !== stream) {
        audioEl.srcObject = stream;
        audioEl.play().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
        sourceTrackIdRef.current = null;
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const trackId = audioTracks[0].id;
      if (sourceTrackIdRef.current !== trackId || !audioDestRef.current) {
        try { audioSourceRef.current?.disconnect(); } catch (e) { /* ignore */ }
        const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-18, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.25, ctx.currentTime);

        const gainNode = ctx.createGain();
        gainNode.gain.setValueAtTime(2.6, ctx.currentTime);

        const dest = ctx.createMediaStreamDestination();
        source.connect(compressor);
        compressor.connect(gainNode);
        gainNode.connect(dest);

        audioSourceRef.current = source;
        gainNodeRef.current = gainNode;
        audioDestRef.current = dest;
        sourceTrackIdRef.current = trackId;
      } else if (gainNodeRef.current) {
        gainNodeRef.current.gain.setValueAtTime(2.6, ctx.currentTime);
      }

      if (audioDestRef.current && audioEl.srcObject !== audioDestRef.current.stream) {
        audioEl.srcObject = audioDestRef.current.stream;
        await audioEl.play().catch(() => {});
      }
    } catch (err) {
      console.warn('[CallOverlay] Loud audio pipeline fallback:', err);
      if (audioEl.srcObject !== stream) {
        audioEl.srcObject = stream;
        audioEl.play().catch(() => {});
      }
    }
  }, []);

  // Attach remote stream to <video> and <audio> elements
  useEffect(() => {
    const attachStream = async (stream, element) => {
      if (!stream || !element) return;

      if (element.tagName === 'AUDIO') {
        element.muted = isRemoteMuted;
        element.volume = 1.0;
        if (isLoudMode && stream.getAudioTracks().length > 0) {
          await applyLoudAudioPipeline(stream, true);
          return;
        }
      }

      const currentTracksIds = (element.srcObject?.getTracks() || [])
        .map((t) => t.id)
        .sort()
        .join(',');
      const newTracksIds = stream
        .getTracks()
        .map((t) => t.id)
        .sort()
        .join(',');

      if (element.srcObject && currentTracksIds === newTracksIds) {
        if (stream.getTracks().length > 0 && element.paused) {
          try {
            await element.play();
            setNeedsInteraction(false);
          } catch (e) {
            if (e.name === 'NotAllowedError') setNeedsInteraction(true);
          }
        }
        return;
      }

      element.srcObject = stream;
      if (stream.getTracks().length > 0) {
        try {
          await element.play();
          setNeedsInteraction(false);
        } catch (e) {
          if (e.name === 'NotAllowedError') setNeedsInteraction(true);
        }
      }
    };

    if (remoteStream) {
      attachStream(remoteStream, remoteVideoRef.current);
      attachStream(remoteStream, remoteAudioRef.current);
    }
  }, [remoteStream, callState, videoState, isMinimized, isLoudMode, isRemoteMuted, applyLoudAudioPipeline]);

  // Attach local stream to local preview video elements
  useEffect(() => {
    if (!localStream) return;
    if (localVideoRef.current && localVideoRef.current.srcObject !== localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch(() => {});
    }
    if (localVideoFullRef.current && localVideoFullRef.current.srcObject !== localStream) {
      localVideoFullRef.current.srcObject = localStream;
      localVideoFullRef.current.play().catch(() => {});
    }
  }, [localStream, callState, isMinimized, isCameraOff]);

  // Auto-hide video controls after inactivity
  const resetControlsTimer = useCallback(() => {
    setIsControlsVisible(true);
    if (controlsTimer.current) clearTimeout(controlsTimer.current);
    if (callState === 'connected' && activeCall?.type === 'video') {
      controlsTimer.current = setTimeout(() => {
        setIsControlsVisible(false);
      }, 5000);
    }
  }, [callState, activeCall?.type]);

  useEffect(() => {
    resetControlsTimer();
    return () => {
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
    };
  }, [resetControlsTimer]);

  // PiP Dragging (Mouse & Touch)
  const handlePipPointerDown = (e) => {
    e.stopPropagation();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    setIsDraggingPip(true);
    setDragStart({ x: clientX - pipPosition.x, y: clientY - pipPosition.y });
  };

  const handleGlobalPointerMove = useCallback(
    (e) => {
      if (!isDraggingPip) return;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      setPipPosition({
        x: Math.max(-240, Math.min(240, clientX - dragStart.x)),
        y: Math.max(-320, Math.min(320, clientY - dragStart.y)),
      });
    },
    [isDraggingPip, dragStart]
  );

  const handleGlobalPointerUp = useCallback(() => setIsDraggingPip(false), []);

  useEffect(() => {
    if (!isDraggingPip) return;
    window.addEventListener('mousemove', handleGlobalPointerMove);
    window.addEventListener('mouseup', handleGlobalPointerUp);
    window.addEventListener('touchmove', handleGlobalPointerMove, { passive: true });
    window.addEventListener('touchend', handleGlobalPointerUp);
    return () => {
      window.removeEventListener('mousemove', handleGlobalPointerMove);
      window.removeEventListener('mouseup', handleGlobalPointerUp);
      window.removeEventListener('touchmove', handleGlobalPointerMove);
      window.removeEventListener('touchend', handleGlobalPointerUp);
    };
  }, [isDraggingPip, handleGlobalPointerMove, handleGlobalPointerUp]);

  // Call duration timer
  useEffect(() => {
    if (callState !== 'connected') {
      setDuration(0);
      return;
    }
    const interval = setInterval(() => setDuration((prev) => prev + 1), 1000);
    return () => clearInterval(interval);
  }, [callState]);

  // Acquire local camera/microphone stream
  useEffect(() => {
    const startStreaming = async () => {
      const shouldStream =
        callState === 'connected' || (callState === 'calling' && activeCall?.isOutgoing);

      if (!shouldStream || localStream || mediaRequestingRef.current) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera/microphone requires a secure HTTPS connection.');
        return;
      }

      mediaRequestingRef.current = true;
      setMediaError(null);
      const audioConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(selectedMicId ? { deviceId: { exact: selectedMicId } } : {}),
      };

      try {
        const constraints = {
          video:
            activeCall.type === 'video'
              ? { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
              : false,
          audio: audioConstraints,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        setLocalStream(stream);
        refreshDevices();
      } catch (err) {
        console.warn('[CallOverlay] Primary media failed, trying audio fallback:', err);
        if (activeCall.type === 'video') {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: audioConstraints,
            });
            setLocalStream(audioOnly);
            setIsCameraOff(true);
            setMediaError('Camera unavailable — audio only');
            refreshDevices();
          } catch (audioErr) {
            setMediaError('Microphone permission denied');
          }
        } else {
          setMediaError('Microphone permission denied');
        }
      } finally {
        mediaRequestingRef.current = false;
      }
    };
    startStreaming();
  }, [callState, activeCall?.isOutgoing, activeCall?.type, localStream, facingMode, selectedMicId, refreshDevices]);

  // Teardown when call ends
  useEffect(() => {
    if (callState !== 'idle') return;
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      setLocalStream(null);
    }
    mediaRequestingRef.current = false;
    setIsMuted(false);
    setIsLoudMode(false);
    setIsRemoteMuted(false);
    setIsCameraOff(false);
    setIsSwitchingCamera(false);
    setIsMinimized(false);
    setShowSettings(false);
    setMediaError(null);
    setNeedsInteraction(false);
    setFacingMode('user');
    setPipPosition({ x: 0, y: 0 });
    try { audioSourceRef.current?.disconnect(); } catch (e) { /* ignore */ }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    audioSourceRef.current = null;
    gainNodeRef.current = null;
    audioDestRef.current = null;
    sourceTrackIdRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (localVideoFullRef.current) localVideoFullRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, [callState, localStream]);

  // Switch Camera without interrupting audio (stop active video track first for mobile hardware release)
  const handleSwitchCamera = useCallback(async () => {
    if (!localStream || activeCall?.type !== 'video' || isSwitchingCamera) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    const currentVideoTrack = localStream.getVideoTracks()[0];
    const currentDeviceId = currentVideoTrack?.getSettings?.()?.deviceId;

    setIsSwitchingCamera(true);
    setMediaError(null);

    // Release active camera hardware before requesting the other camera (critical on Android/iOS)
    localStream.getVideoTracks().forEach((t) => t.stop());

    let newVideoStream = null;
    try {
      try {
        newVideoStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (exactErr) {
        // Fallback: enumerate videoinput devices and pick the opposite/next camera by deviceId
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const videoDevices = devices.filter((d) => d.kind === 'videoinput');
        const pattern = nextMode === 'environment' ? /back|rear|environment/i : /front|user|selfie|facetime/i;
        const targetDevice =
          videoDevices.find((d) => d.deviceId !== currentDeviceId && pattern.test(d.label || '')) ||
          videoDevices.find((d) => d.deviceId !== currentDeviceId);

        if (targetDevice?.deviceId) {
          newVideoStream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: targetDevice.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } else {
          newVideoStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: nextMode, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        }
      }

      const newVideoTrack = newVideoStream?.getVideoTracks()[0];
      if (newVideoTrack) {
        newVideoTrack.enabled = !isCameraOff;
        await replaceTrack(newVideoTrack);
        const combined = new MediaStream([...localStream.getAudioTracks(), newVideoTrack]);
        const actualFacing = newVideoTrack.getSettings?.()?.facingMode;
        setFacingMode(actualFacing === 'user' || actualFacing === 'environment' ? actualFacing : nextMode);
        setLocalStream(combined);
        if (localVideoRef.current) localVideoRef.current.srcObject = combined;
        if (localVideoFullRef.current) localVideoFullRef.current.srcObject = combined;
      }
    } catch (err) {
      console.warn('[CallOverlay] Failed to switch camera, restoring previous:', err);
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        const fallbackTrack = fallbackStream.getVideoTracks()[0];
        if (fallbackTrack) {
          fallbackTrack.enabled = !isCameraOff;
          await replaceTrack(fallbackTrack);
          const combined = new MediaStream([...localStream.getAudioTracks(), fallbackTrack]);
          setLocalStream(combined);
        }
      } catch (restoreErr) {
        setMediaError('Unable to switch camera on this device');
      }
    } finally {
      setIsSwitchingCamera(false);
    }
  }, [localStream, activeCall?.type, facingMode, isCameraOff, isSwitchingCamera, replaceTrack]);

  // Toggle Loud Sound / Speakerphone mode
  const handleToggleLoudMode = useCallback(async () => {
    const nextLoud = !isLoudMode;
    setIsLoudMode(nextLoud);
    if (nextLoud && isRemoteMuted) {
      setIsRemoteMuted(false);
    }

    const audioEl = remoteAudioRef.current;
    if (audioEl) {
      audioEl.muted = false;
      audioEl.volume = 1.0;
    }

    if (remoteStream) {
      await applyLoudAudioPipeline(remoteStream, nextLoud);
    }

    // If setSinkId is supported and user hasn't manually picked a speaker, prefer loudspeaker when Loud Mode is ON
    if (audioEl && typeof audioEl.setSinkId === 'function' && !selectedSpeakerId) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        setAudioOutputs(outputs);
        if (nextLoud) {
          const speakerDev = outputs.find((d) => /speaker|loud|built-in/i.test(d.label || ''));
          if (speakerDev?.deviceId) {
            await audioEl.setSinkId(speakerDev.deviceId).catch(() => {});
          }
        } else {
          await audioEl.setSinkId('').catch(() => {});
        }
      } catch (e) { /* ignore */ }
    }
  }, [isLoudMode, isRemoteMuted, remoteStream, selectedSpeakerId, applyLoudAudioPipeline]);

  // Switch Microphone device cleanly
  const handleSelectMic = useCallback(
    async (deviceId) => {
      setSelectedMicId(deviceId);
      if (!localStream) return;
      try {
        const newAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: deviceId ? { exact: deviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        const newAudioTrack = newAudioStream.getAudioTracks()[0];
        if (newAudioTrack) {
          newAudioTrack.enabled = !isMuted;
          await replaceTrack(newAudioTrack);
          localStream.getAudioTracks().forEach((t) => t.stop());
          const combined = new MediaStream([newAudioTrack, ...localStream.getVideoTracks()]);
          setLocalStream(combined);
        }
      } catch (err) {
        console.warn('[CallOverlay] Failed to switch microphone:', err);
      }
    },
    [localStream, isMuted, replaceTrack]
  );

  // Switch Speaker Output device where supported
  const handleSelectSpeaker = useCallback(async (deviceId) => {
    setSelectedSpeakerId(deviceId);
    const el = remoteAudioRef.current;
    if (el && typeof el.setSinkId === 'function') {
      try {
        await el.setSinkId(deviceId);
      } catch (err) {
        console.warn('[CallOverlay] setSinkId failed:', err);
      }
    }
  }, []);

  // Sync mute & camera state to tracks and remote peer
  useEffect(() => {
    if (!localStream) return;
    const audioActive = !isMuted;
    const videoActive = !isCameraOff;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = audioActive;
    });
    localStream.getVideoTracks().forEach((t) => {
      t.enabled = videoActive;
    });
    if (callState === 'connected') {
      sendMediaState({ audio: audioActive, video: videoActive });
    }
  }, [isMuted, isCameraOff, localStream, callState, sendMediaState]);

  const handleUnlockAudio = () => {
    setNeedsInteraction(false);
    remoteAudioRef.current?.play().catch(() => {});
    remoteVideoRef.current?.play().catch(() => {});
  };

  const handleAccept = (e) => {
    e.stopPropagation();
    // Prime audio playback on user gesture (critical for iOS/Android autoplay)
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.play().catch(() => {});
    }
    acceptCall();
  };

  const formatTime = (s) => {
    const m = Math.floor(s / 60);
    const rs = s % 60;
    return `${m}:${rs < 10 ? '0' : ''}${rs}`;
  };

  if (!currentUser || !activeCall || callState === 'idle') return null;

  const isConnected = callState === 'connected';
  const isIncoming = callState === 'incoming';
  const isVideo = activeCall?.type === 'video';

  if (activeCall?.groupId && isConnected) {
    return <GroupCallOverlay groupId={activeCall.groupId} />;
  }

  const contactName = activeCall.contact?.name || 'Participant';
  const contactPic = activeCall.contact?.profilePic || activeCall.contact?.image;
  const contactInitial = contactName.charAt(0).toUpperCase();

  const statusText = isReconnecting
    ? 'Reconnecting...'
    : isConnected
      ? formatTime(duration)
      : callSubStatus === 'ringing'
        ? 'Ringing...'
        : callSubStatus === 'delivered'
          ? 'Delivered'
          : callSubStatus === 'offline'
            ? 'User Offline'
            : 'Calling...';

  const hasLiveRemoteVideo =
    Boolean(remoteStream?.getVideoTracks().some((t) => t.readyState === 'live')) &&
    remoteMediaState.video !== false;
  const showRemoteVideo = isVideo && isConnected && (videoState === 'live' || hasLiveRemoteVideo);

  return (
    <div
      className={`mco-overlay ${callState} ${isVideo ? 'is-video' : 'is-voice'} ${isMinimized ? 'is-minimized' : ''}`}
      onMouseMove={resetControlsTimer}
      onTouchStart={resetControlsTimer}
    >
      {/* Persistent Remote Audio Element */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: 1, height: 1 }}
      />

      {/* Ambient Animated Background */}
      <div className="mco-backdrop">
        <div className="mco-orb mco-orb-1" />
        <div className="mco-orb mco-orb-2" />
        {contactPic && (
          <div className="mco-blur-avatar" style={{ backgroundImage: `url(${contactPic})` }} />
        )}
      </div>

      {/* ── INCOMING CALL SCREEN ─────────────────────────────────────────── */}
      {isIncoming ? (
        <div className="mco-incoming-stage">
          <div className="mco-incoming-badge">
            {isVideo ? <Video size={15} /> : <Phone size={15} />}
            <span>Incoming {isVideo ? 'Video' : 'Voice'} Call</span>
          </div>

          <div className="mco-avatar-wrap large">
            <span className="mco-pulse-ring r1" />
            <span className="mco-pulse-ring r2" />
            <span className="mco-pulse-ring r3" />
            <div className="mco-avatar-circle">
              {contactPic ? <img src={contactPic} alt={contactName} /> : <span>{contactInitial}</span>}
            </div>
          </div>

          <div className="mco-identity">
            <h2>{contactName}</h2>
            <p>MechPro Encrypted Call</p>
          </div>

          <div className="mco-incoming-actions">
            <button
              type="button"
              className="mco-action-pill decline"
              onClick={(e) => {
                e.stopPropagation();
                endCall('declined');
              }}
              aria-label="Decline call"
            >
              <span className="mco-action-circle">
                <PhoneOff size={26} />
              </span>
              <span className="mco-action-label">Decline</span>
            </button>

            <button
              type="button"
              className="mco-action-pill accept"
              onClick={handleAccept}
              aria-label="Accept call"
            >
              <span className="mco-action-circle">
                {isVideo ? <Video size={26} /> : <Phone size={26} />}
              </span>
              <span className="mco-action-label">Accept</span>
            </button>
          </div>
        </div>
      ) : (
        /* ── ACTIVE / OUTGOING CALL STAGE ───────────────────────────────── */
        <div className="mco-active-stage">
          {/* Video Stage */}
          {isVideo && (
            <div className="mco-video-stage">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className={`mco-remote-video ${showRemoteVideo ? 'visible' : 'hidden'}`}
              />

              {/* Outgoing local fullscreen preview while waiting for answer */}
              {!isConnected && !isCameraOff && (
                <video
                  ref={localVideoFullRef}
                  autoPlay
                  playsInline
                  muted
                  className={`mco-local-full-preview ${facingMode === 'environment' ? 'is-back-camera' : ''}`}
                />
              )}

              {/* Connecting / Camera-off state over video */}
              {!showRemoteVideo && isConnected && (
                <div className="mco-video-placeholder">
                  <div className="mco-avatar-circle medium">
                    {contactPic ? <img src={contactPic} alt={contactName} /> : <span>{contactInitial}</span>}
                  </div>
                  <h3>{contactName}</h3>
                  <p>
                    {videoState === 'camera-off'
                      ? 'Camera is turned off'
                      : isReconnecting
                        ? 'Reconnecting video...'
                        : 'Connecting video stream...'}
                  </p>
                </div>
              )}

              {/* Draggable Floating Local Preview (PiP) */}
              {isConnected && (
                <div
                  className={`mco-local-pip ${isDraggingPip ? 'dragging' : ''} ${isCameraOff ? 'cam-off' : ''}`}
                  onMouseDown={handlePipPointerDown}
                  onTouchStart={handlePipPointerDown}
                  style={{ transform: `translate(${pipPosition.x}px, ${pipPosition.y}px)` }}
                >
                  {isCameraOff ? (
                    <div className="mco-pip-off">
                      <VideoOff size={20} />
                      <span>Cam Off</span>
                    </div>
                  ) : (
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`mco-pip-video ${facingMode === 'environment' ? 'is-back-camera' : ''}`}
                    />
                  )}
                  <span className="mco-pip-tag">You</span>
                </div>
              )}
            </div>
          )}

          {/* Top Bar */}
          <header className={`mco-topbar ${!isControlsVisible && isConnected && isVideo ? 'fade-out' : ''}`}>
            <div className="mco-enc-chip">
              <Lock size={12} />
              <span>Encrypted</span>
            </div>

            <div className="mco-status-cluster">
              <span className={`mco-quality-dot ${connectionQuality}`} title={`Connection: ${connectionQuality}`} />
              <span className="mco-topbar-status">{statusText}</span>
            </div>

            <button
              type="button"
              className="mco-icon-btn"
              onClick={() => setIsMinimized(!isMinimized)}
              title={isMinimized ? 'Expand' : 'Minimize'}
              aria-label={isMinimized ? 'Expand call' : 'Minimize call'}
            >
              {isMinimized ? <Maximize2 size={18} /> : <Minimize2 size={18} />}
            </button>
          </header>

          {/* Center Voice UI (or Video Connecting Header) */}
          {!isVideo ? (
            <div className="mco-voice-center">
              <div className={`mco-avatar-wrap ${isConnected ? 'connected' : ''}`}>
                <span className="mco-pulse-ring r1" />
                <span className="mco-pulse-ring r2" />
                <div className="mco-avatar-circle large">
                  {contactPic ? <img src={contactPic} alt={contactName} /> : <span>{contactInitial}</span>}
                </div>
              </div>

              <div className="mco-identity">
                <h2>{contactName}</h2>
                <p className="mco-voice-substatus">
                  {isReconnecting ? (
                    <span className="mco-reconnecting-pill">
                      <RefreshCw size={13} className="spin" /> Reconnecting audio...
                    </span>
                  ) : isConnected ? (
                    <>
                      <span>{formatTime(duration)}</span>
                      {remoteMediaState.audio === false && <span className="mco-remote-muted"> • Muted</span>}
                    </>
                  ) : (
                    statusText
                  )}
                </p>
                {isLoudMode && (
                  <div className="mco-loud-pill">
                    <Volume2 size={13} />
                    <span>Loud Sound ON</span>
                  </div>
                )}
              </div>

              {isConnected && (
                <div className="mco-voice-wave" aria-hidden="true">
                  {[18, 30, 22, 36, 26, 38, 20, 32, 24, 16].map((h, i) => (
                    <span
                      key={i}
                      className="mco-wave-bar"
                      style={{ height: `${h}px`, animationDelay: `${i * 0.09}s` }}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            !isConnected && (
              <div className="mco-video-connecting-card">
                <div className="mco-avatar-circle medium">
                  {contactPic ? <img src={contactPic} alt={contactName} /> : <span>{contactInitial}</span>}
                </div>
                <h2>{contactName}</h2>
                <p>{statusText}</p>
              </div>
            )
          )}

          {/* Alerts / Autoplay Unlock / Reconnect */}
          <div className="mco-banners">
            {mediaError && (
              <div className="mco-banner warn">
                <MicOff size={14} />
                <span>{mediaError}</span>
              </div>
            )}
            {isReconnecting && (
              <button type="button" className="mco-banner info" onClick={reconnectMedia}>
                <RefreshCw size={14} className="spin" />
                <span>Reconnecting... Tap to retry</span>
              </button>
            )}
            {isConnected && needsInteraction && (
              <button type="button" className="mco-banner unlock" onClick={handleUnlockAudio}>
                <Volume2 size={16} />
                <span>Tap to enable call audio</span>
              </button>
            )}
          </div>

          {/* Floating Control Dock */}
          <footer className={`mco-dock-wrap ${!isControlsVisible && isConnected && isVideo ? 'fade-out' : ''}`}>
            <div className="mco-dock">
              <button
                type="button"
                className={`mco-dock-btn ${isMuted ? 'is-active' : ''}`}
                onClick={() => setIsMuted(!isMuted)}
                title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              >
                {isMuted ? <MicOff size={20} /> : <Mic size={20} />}
              </button>

              {isVideo && (
                <button
                  type="button"
                  className={`mco-dock-btn ${isCameraOff ? 'is-active' : ''}`}
                  onClick={() => setIsCameraOff(!isCameraOff)}
                  title={isCameraOff ? 'Turn Camera On' : 'Turn Camera Off'}
                  aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                >
                  {isCameraOff ? <VideoOff size={20} /> : <Video size={20} />}
                </button>
              )}

              {isVideo && (
                <button
                  type="button"
                  className={`mco-dock-btn ${facingMode === 'environment' ? 'is-active' : ''}`}
                  onClick={handleSwitchCamera}
                  disabled={isSwitchingCamera}
                  title={facingMode === 'user' ? 'Switch to Back Camera' : 'Switch to Selfie Camera'}
                  aria-label="Switch camera"
                >
                  <SwitchCamera size={20} className={isSwitchingCamera ? 'spin' : ''} />
                </button>
              )}

              <button
                type="button"
                className={`mco-dock-btn mco-loud-btn ${isLoudMode ? 'is-loud' : ''} ${isRemoteMuted ? 'is-muted-audio' : ''}`}
                onClick={handleToggleLoudMode}
                title={isLoudMode ? 'Loud Sound ON (Tap for Normal)' : 'Loud Sound OFF (Tap for Loud)'}
                aria-label={isLoudMode ? 'Turn off loud sound' : 'Turn on loud sound'}
              >
                {isRemoteMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                <span className="mco-loud-label">Loud</span>
              </button>

              <button
                type="button"
                className={`mco-dock-btn ${showSettings ? 'is-active' : ''}`}
                onClick={() => {
                  if (!showSettings) refreshDevices();
                  setShowSettings(!showSettings);
                }}
                title="Audio & Call Settings"
                aria-label="Audio and call settings"
              >
                <Settings size={20} />
              </button>

              <button
                type="button"
                className="mco-dock-btn end"
                onClick={() => endCall('ended')}
                title="End Call"
                aria-label="End call"
              >
                <PhoneOff size={22} />
              </button>
            </div>
          </footer>

          {/* Device & Audio Settings Popover */}
          {showSettings && (
            <div className="mco-settings-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="mco-settings-head">
                <h3>{isVideo ? 'Call & Device Settings' : 'Audio Settings'}</h3>
                <button type="button" onClick={() => setShowSettings(false)} aria-label="Close settings">
                  <X size={16} />
                </button>
              </div>
              <div className="mco-settings-body">
                {audioInputs.length > 0 && (
                  <label className="mco-setting-field">
                    <span>Microphone</span>
                    <select
                      value={selectedMicId}
                      onChange={(e) => handleSelectMic(e.target.value)}
                    >
                      <option value="">Default Microphone</option>
                      {audioInputs.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {audioOutputs.length > 0 && typeof remoteAudioRef.current?.setSinkId === 'function' && (
                  <label className="mco-setting-field">
                    <span>Speaker Output</span>
                    <select
                      value={selectedSpeakerId}
                      onChange={(e) => handleSelectSpeaker(e.target.value)}
                    >
                      <option value="">Default Speaker</option>
                      {audioOutputs.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Speaker ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="mco-setting-row">
                  <span>Loud Sound Mode (Boost)</span>
                  <button
                    type="button"
                    className={`mco-toggle-chip ${isLoudMode ? 'on' : ''}`}
                    onClick={handleToggleLoudMode}
                  >
                    {isLoudMode ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="mco-setting-row">
                  <span>Mute Incoming Audio</span>
                  <button
                    type="button"
                    className={`mco-toggle-chip ${isRemoteMuted ? 'on warn' : ''}`}
                    onClick={() => setIsRemoteMuted(!isRemoteMuted)}
                  >
                    {isRemoteMuted ? 'Muted' : 'Active'}
                  </button>
                </div>
                <div className="mco-setting-row">
                  <span>Echo Cancellation & Noise Suppression</span>
                  <Wifi size={14} className="mco-ok-icon" />
                </div>
                <div className="mco-setting-row">
                  <span>Connection Quality</span>
                  <span className={`mco-quality-pill ${connectionQuality}`}>
                    <Signal size={12} /> {connectionQuality}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CallOverlay;
