import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Phone, PhoneOff, Mic, MicOff, User, X, Volume2,
  Maximize, Minimize, Users, UserPlus, Signal, RefreshCw,
  Settings, Lock, Wifi, WifiOff, Plus, Video, VideoOff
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
  const [isSpeaker, setIsSpeaker] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isControlsVisible, setIsControlsVisible] = useState(true);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [pipPosition, setPipPosition] = useState({ x: 0, y: 0 });
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [participants, setParticipants] = useState([]); // Array of participant objects
  const [needsInteraction, setNeedsInteraction] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [facingMode, setFacingMode] = useState('user');

  const [localStream, setLocalStream] = useState(null);
  const mediaRequestingRef = useRef(false);
  const localVideoRef = useRef(null);
  const localVideoFullRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const controlsTimer = useRef(null);

  // ── WebRTC peer connection ─────────────────────────────────────────────────
  const { remoteStream, videoState, remoteMediaState, sendMediaState } = useWebRTC({
    localStream,
    mediaReady: Boolean(localStream || mediaError),
    callState,
    activeCall,
    currentUser,
    sendCallWS,
  });

  // Attach streams to video/audio elements with track-aware stability
  useEffect(() => {
    const attachStream = async (stream, element) => {
      if (!stream || !element) return;

      // Compare tracks to see if we actually need a re-attach
      const currentTracksIds = (element.srcObject?.getTracks() || [])
        .map(t => t.id).sort().join(',');
      const newTracksIds = stream.getTracks()
        .map(t => t.id).sort().join(',');

      // If tracks are the same, don't re-attach srcObject (prevents flickering)
      // BUT always try to call play() in case it was suspended
      if (element.srcObject && currentTracksIds === newTracksIds) {
        try {
          await element.play();
          console.log(`[CallOverlay] <${element.tagName}> playback confirmed`);
        } catch (e) {
          console.warn(`[CallOverlay] <${element.tagName}> play() failed on re-check`, e);
          setNeedsInteraction(true);
        }
        return;
      }

      console.log(`[CallOverlay] New tracks detected. Attaching to <${element.tagName}>...`);
      if (element.tagName === 'AUDIO') {
        element.muted = false;
        element.volume = 1.0;
      }
      element.srcObject = stream;

      try {
        await element.play();
        console.log(`[CallOverlay] <${element.tagName}> started successfully`);
        setNeedsInteraction(false);
      } catch (e) {
        console.warn(`[CallOverlay] ${element.tagName} play() failed initial attempt:`, e);
        setNeedsInteraction(true);
      }
    };

    if (remoteStream) {
      attachStream(remoteStream, remoteVideoRef.current);
      attachStream(remoteStream, remoteAudioRef.current);
    }
  }, [remoteStream, callState, videoState, isMinimized]);

  useEffect(() => {
    if (localStream) {
      if (localVideoRef.current && localVideoRef.current.srcObject !== localStream) {
        localVideoRef.current.srcObject = localStream;
        localVideoRef.current.play().catch(() => { });
      }
      if (localVideoFullRef.current && localVideoFullRef.current.srcObject !== localStream) {
        localVideoFullRef.current.srcObject = localStream;
        localVideoFullRef.current.play().catch(() => { });
      }
    }
  }, [localStream, callState, isMinimized, isCameraOff]);

  // Auto-hide controls during video calls
  const resetControlsTimer = useCallback(() => {
    setIsControlsVisible(true);
    if (controlsTimer.current) clearTimeout(controlsTimer.current);
    if (callState === 'connected') {
      controlsTimer.current = setTimeout(() => {
        setIsControlsVisible(false);
      }, 5000);
    }
  }, [callState]);

  useEffect(() => {
    resetControlsTimer();
    return () => {
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
    };
  }, [resetControlsTimer]);

  // ── PiP Dragging Logic (Mouse & Touch) ───────────────────────────────────
  const handlePipMouseDown = (e) => {
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    setIsDraggingPip(true);
    setDragStart({
      x: clientX - pipPosition.x,
      y: clientY - pipPosition.y,
    });
  };

  const handleGlobalMouseMove = useCallback((e) => {
    if (!isDraggingPip) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    setPipPosition({
      x: clientX - dragStart.x,
      y: clientY - dragStart.y,
    });
  }, [isDraggingPip, dragStart]);

  const handleGlobalMouseUp = useCallback(() => {
    setIsDraggingPip(false);
  }, []);

  useEffect(() => {
    if (isDraggingPip) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
      window.addEventListener('touchmove', handleGlobalMouseMove, { passive: true });
      window.addEventListener('touchend', handleGlobalMouseUp);
    } else {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      window.removeEventListener('touchmove', handleGlobalMouseMove);
      window.removeEventListener('touchend', handleGlobalMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      window.removeEventListener('touchmove', handleGlobalMouseMove);
      window.removeEventListener('touchend', handleGlobalMouseUp);
    };
  }, [isDraggingPip, handleGlobalMouseMove, handleGlobalMouseUp]);


  // Duration timer
  useEffect(() => {
    let interval;
    if (callState === 'connected') {
      interval = setInterval(() => {
        setDuration(prev => prev + 1);
      }, 1000);
    } else {
      setDuration(0);
    }
    return () => clearInterval(interval);
  }, [callState]);

  // Media stream management
  useEffect(() => {
    const startStreaming = async () => {
      const shouldStream =
        callState === 'connected' ||
        (callState === 'calling' && activeCall?.isOutgoing);

      if (!shouldStream || localStream || mediaRequestingRef.current) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera/microphone not supported in this browser (HTTPS required).');
        return;
      }

      mediaRequestingRef.current = true;
      setMediaError(null);
      const audioConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      };

      try {
        console.log('[CallOverlay] Acquiring local media...');
        const constraints = {
          video: activeCall.type === 'video'
            ? { facingMode, width: { ideal: 640 }, height: { ideal: 480 } }
            : false,
          audio: audioConstraints
        };
        const currentStream = await navigator.mediaDevices.getUserMedia(constraints);
        setLocalStream(currentStream);
      } catch (err) {
        console.warn('[CallOverlay] Primary media access failed, trying fallback:', err);
        if (activeCall.type === 'video') {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraints });
            setLocalStream(audioOnly);
            setIsCameraOff(true);
            setMediaError('Camera unavailable — continuing with audio only');
          } catch (audioErr) {
            console.error('[CallOverlay] Audio fallback failed:', audioErr);
            setMediaError('Microphone/camera permission denied');
          }
        } else {
          setMediaError('Microphone permission denied');
        }
      } finally {
        mediaRequestingRef.current = false;
      }
    };
    startStreaming();
  }, [callState, activeCall?.isOutgoing, activeCall?.type, localStream, facingMode]);

  // Clean teardown when call ends
  useEffect(() => {
    if (callState === 'idle') {
      if (localStream) {
        console.log('[CallOverlay] Stopping local stream tracks...');
        localStream.getTracks().forEach(t => t.stop());
        setLocalStream(null);
      }
      mediaRequestingRef.current = false;
      setIsMuted(false);
      setIsCameraOff(false);
      setMediaError(null);
      setNeedsInteraction(false);
      setFacingMode('user');
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      if (localVideoFullRef.current) localVideoFullRef.current.srcObject = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    }
  }, [callState, localStream]);

  const handleSwitchCamera = useCallback(async () => {
    if (!localStream || activeCall?.type !== 'video') return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      localStream.getVideoTracks().forEach(t => t.stop());
      const newVideoStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      const newVideoTrack = newVideoStream.getVideoTracks()[0];
      if (newVideoTrack) {
        const combined = new MediaStream([...localStream.getAudioTracks(), newVideoTrack]);
        setFacingMode(nextMode);
        setLocalStream(combined);
      }
    } catch (err) {
      console.warn('[CallOverlay] Failed to switch camera:', err);
    }
  }, [localStream, activeCall?.type, facingMode]);

  useEffect(() => {
    if (localStream) {
      const audioActive = !isMuted;
      const videoActive = !isCameraOff;

      localStream.getAudioTracks().forEach(t => {
        t.enabled = audioActive;
      });
      localStream.getVideoTracks().forEach(t => {
        t.enabled = videoActive;
      });

      // Signal the new state to the remote peer
      if (callState === 'connected') {
        sendMediaState({ audio: audioActive, video: videoActive });
      }
    }
  }, [isMuted, isCameraOff, localStream, callState, sendMediaState]);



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

  // Specific render for Receiver Side (Incoming Call Page)
  if (isIncoming) {
    return (
      <div className={`flagship-call-overlay incoming-receiver ${isVideo ? 'video-mode' : 'voice-mode'}`}>
        <div className="fco-background">
          <div className="fco-glass-bg">
            <div className="fco-blob blob-1" />
            <div className="fco-blob blob-2" />
            <div className="fco-bg-image-blur" style={{ backgroundImage: `url(${activeCall.contact?.profilePic})` }} />
          </div>
        </div>

        <div className="fco-incoming-overlay clean-receiver">
          <div className="incoming-card">
            <div className="fco-avatar-ring large">
              <div className="ring ring-1" />
              <div className="ring ring-2" />
              <div className="avatar-box">
                {activeCall.contact?.profilePic ? (
                  <img src={activeCall.contact.profilePic} alt="" />
                ) : (
                  <div className="avatar-placeholder">{(activeCall.contact?.name || '?').charAt(0)}</div>
                )}
              </div>
            </div>
            <h1 className="fco-user-name">{activeCall.contact?.name}</h1>
            <p className="fco-incoming-label">Incoming Call...</p>
            <div className="fco-incoming-actions">
              <button className="ctrl-btn decline" onClick={(e) => { e.stopPropagation(); endCall('declined'); }} title="Decline"><PhoneOff size={28} /></button>
              <button className="ctrl-btn accept pulse-green" onClick={(e) => { e.stopPropagation(); acceptCall(); }} title="Answer">
                {isVideo ? <Video size={28} /> : <Phone size={28} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flagship-call-overlay ${callState} ${isVideo ? 'video-mode' : 'voice-mode'} ${isFullscreen ? 'fullscreen' : ''} ${isMinimized ? 'minimized' : ''}`}>

      {/* Background Layer */}
      <div className="fco-background">
        {/* Always show glass/blur background as the base layer */}
        <div className="fco-glass-bg">
          <div className="fco-blob blob-1" />
          <div className="fco-blob blob-2" />
          {activeCall.contact?.profilePic ? (
            <div className="fco-bg-image-blur" style={{ backgroundImage: `url(${activeCall.contact.profilePic})` }} />
          ) : (
            <div className="fco-bg-image-blur dark" />
          )}
        </div>

        {isVideo && (
          <div className="fco-video-container">
            {/* Remote video - Main View */}
            {(() => {
              const hasLiveRemoteVideo = Boolean(remoteStream?.getVideoTracks().some(t => t.readyState === 'live')) && remoteMediaState.video !== false;
              const showRemoteVideo = videoState === 'live' || hasLiveRemoteVideo;
              return (
                <>
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`remote-view ${showRemoteVideo ? 'show' : 'fade'}`}
                    style={{
                      opacity: showRemoteVideo ? 1 : 0,
                      transition: 'opacity 0.5s ease-in-out'
                    }}
                  />

                  {/* Status Overlays over video area */}
                  <div className={`fco-video-status-overlay ${!showRemoteVideo ? 'visible' : 'hidden'}`}>
                    {videoState === 'connecting' && (
                      <>
                        <RefreshCw size={48} className="spin-anim" />
                        <span className="fco-video-status-label">Connecting...</span>
                      </>
                    )}
                    {isConnected && videoState === 'waiting' && (
                      <>
                        <User size={48} />
                        <span className="fco-video-status-label">Waiting for remote video...</span>
                      </>
                    )}
                    {isConnected && videoState === 'camera-off' && (
                      <>
                        <VideoOff size={48} />
                        <span className="fco-video-status-label">Remote camera is off</span>
                      </>
                    )}
                    {isConnected && needsInteraction && (
                      <button className="fco-interaction-overlay-btn" onClick={() => {
                        setNeedsInteraction(false);
                        remoteVideoRef.current?.play();
                        remoteAudioRef.current?.play();
                      }}>
                        <Volume2 size={24} />
                        <span>Click to enable sound/video</span>
                      </button>
                    )}
                  </div>
                </>
              );
            })()}

            {/* Self-preview during outgoing phase - Fullscreen mirror */}
            {!isConnected && (
              <video ref={localVideoFullRef} autoPlay playsInline muted className="remote-view local-view-mirror outgoing-preview" />
            )}

            <div className="fco-video-overlay" />
          </div>
        )}
      </div>

      {/* Call UI Content */}
      <div className="fco-main" onMouseMove={resetControlsTimer}>
        {/* Header - shown only when connected or calling */}
        <div className="fco-header">
          <div className="fco-enc-badge">
            <Lock size={14} />
            <span>End-to-End Encrypted</span>
          </div>
          <div className="fco-call-info">
            <Signal size={16} className="quality-icon" />
            <span className="duration">
              {isConnected ? formatTime(duration) : (
                callSubStatus === 'ringing' ? 'Ringing...' :
                  callSubStatus === 'delivered' ? 'Delivered' :
                    callSubStatus === 'offline' ? 'User Offline' : 'Calling...'
              )}
            </span>
          </div>
          <button className="fco-mini-btn" onClick={() => setIsMinimized(!isMinimized)} title={isMinimized ? 'Maximize' : 'Minimize'}>
            {isMinimized ? <Maximize size={20} /> : <Minimize size={20} />}
          </button>
        </div>

        {/* Center - Participants Area */}
        <div className="fco-center-wrap">
          {isVideo ? (
            <div className="fco-video-ui-wrap">
              {!isConnected && (
                <div className="fco-video-connecting-status">
                  <h1 className="fco-user-name">{activeCall.contact?.name}</h1>
                  <p className="fco-status-badge">Connecting Video...</p>
                </div>
              )}

              {/* Small Local Preview Window (Draggable) */}
              <div
                className={`fco-local-preview-mini ${isDraggingPip ? 'dragging' : ''}`}
                onMouseDown={handlePipMouseDown}
                onTouchStart={handlePipMouseDown}
                style={{
                  transform: `translate(${pipPosition.x}px, ${pipPosition.y}px)`,
                  cursor: isDraggingPip ? 'grabbing' : 'grab'
                }}
              >
                <video ref={localVideoRef} autoPlay playsInline muted className="local-view-mirror" />
                <span className="preview-label">You</span>
              </div>
              {mediaError && (
                <div className="perm-warning" style={{ marginTop: 8 }}>
                  <MicOff size={14} /> <span>{mediaError}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="fco-voice-content">
              <div className="fco-participants-grid">
                {/* Main Participant */}
                <div className="fco-participant-item active-speaker">
                  <div className="fco-avatar-ring">
                    <div className="ring ring-1" />
                    <div className="ring ring-2" />
                    <div className="avatar-box">
                      {activeCall.contact?.profilePic ? (
                        <img src={activeCall.contact.profilePic} alt="" />
                      ) : (
                        <div className="avatar-placeholder">{(activeCall.contact?.name || '?').charAt(0)}</div>
                      )}
                    </div>
                  </div>
                  {localStream && localStream.getAudioTracks().length === 0 && (
                    <div className="perm-warning">
                      <MicOff size={14} /> <span>Microphone not detected or blocked</span>
                    </div>
                  )}
                  <p className="fco-status-badge">
                    {isConnected ? (
                      <>
                        Connected {remoteMediaState.audio === false && <span className="muted-notif"> (Muted)</span>}
                      </>
                    ) : (
                      callSubStatus === 'ringing' ? 'Ringing...' :
                        callSubStatus === 'delivered' ? 'Delivered' : 'Connecting...'
                    )}
                  </p>
                </div>
              </div>

              {isConnected && (
                <div className="fco-waveform-wrap">
                  {[1, 2, 3, 4, 5, 2, 1, 3, 5, 2].map((h, i) => (
                    <div key={i} className="wave-bar" style={{ height: `${h * 8}px`, animationDelay: `${i * 0.1}s` }} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Controls */}
        <div className={`fco-controls-wrapper ${!isControlsVisible && isConnected ? 'hide' : ''}`}>
          <div className="fco-control-bar">
            <div className="fco-actions-secondary">
              <button className={`ctrl-btn-round ${isMuted ? 'active' : ''}`} onClick={() => setIsMuted(!isMuted)} title="Mute Microphone">
                {isMuted ? <MicOff size={22} /> : <Mic size={22} />}
              </button>
              {isVideo && (
                <button className={`ctrl-btn-round ${isCameraOff ? 'active' : ''}`} onClick={() => setIsCameraOff(!isCameraOff)} title={isCameraOff ? 'Turn Camera On' : 'Turn Camera Off'}>
                  {isCameraOff ? <VideoOff size={22} /> : <Video size={22} />}
                </button>
              )}
              {isVideo && (
                <button className="ctrl-btn-round" onClick={handleSwitchCamera} title="Switch Camera">
                  <RefreshCw size={22} />
                </button>
              )}
              <button className={`ctrl-btn-round ${isSpeaker ? 'active' : ''}`} onClick={() => setIsSpeaker(!isSpeaker)} title="Speaker">
                <Volume2 size={22} />
              </button>
              {!isVideo && (
                <button className="ctrl-btn-round" title="Add Participant">
                  <Plus size={22} />
                </button>
              )}
            </div>

            <button className="ctrl-btn end-call" onClick={() => endCall('ended')} title="End Call">
              <PhoneOff size={28} />
            </button>

            <div className="fco-actions-secondary">
              <button className="ctrl-btn-round" onClick={() => setShowSettings(!showSettings)} title="Settings">
                <Settings size={22} />
              </button>
            </div>
          </div>
        </div>

        {/* Settings Panel */}
        {showSettings && (
          <div className="fco-quick-settings">
            <div className="settings-header">
              <h3>{isVideo ? 'Call Settings' : 'Audio Settings'}</h3>
              <button onClick={() => setShowSettings(false)}><X size={16} /></button>
            </div>
            <div className="settings-list">
              <div className="s-item"><span>Noise Suppression</span><RefreshCw size={14} /></div>
              <div className="s-item"><span>Echo Cancellation</span><Wifi size={14} /></div>
              {isVideo && <div className="s-item"><span>Low Bandwidth Mode</span><Signal size={14} /></div>}
            </div>
          </div>
        )}
      </div>

      {/* Audio element for consistent remote audio playback */}
      <audio ref={remoteAudioRef} autoPlay playsInline style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: '1px', height: '1px' }} />
    </div>
  );
};


export default CallOverlay;
