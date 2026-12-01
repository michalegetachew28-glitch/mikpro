/**
 * useWebRTC — Manages a single WebRTC PeerConnection for voice/video calls.
 *
 * Signaling is sent over the real-time WebSocket server with BroadcastChannel
 * and localStorage fallbacks for same-device multi-tab testing.
 */

import { useEffect, useRef, useState, useCallback } from 'react';

const BC_NAME = 'garage_call_signals';
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BC_NAME) : null;

const buildIceServers = () => {
  const servers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  const turnUrl = import.meta.env.VITE_TURN_URL;
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: import.meta.env.VITE_TURN_USERNAME || undefined,
      credential: import.meta.env.VITE_TURN_CREDENTIAL || undefined,
    });
  }
  return {
    iceServers: servers,
    iceCandidatePoolSize: 10,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  };
};

const ICE_CONFIG = buildIceServers();

export function useWebRTC({ localStream, mediaReady = false, callState, activeCall, currentUser, sendCallWS }) {
  const pcRef = useRef(null);
  const pendingCandidates = useRef([]);
  const pendingOfferRef = useRef(null);
  const remoteStreamRef = useRef(new MediaStream());
  const [remoteStream, setRemoteStream] = useState(() => remoteStreamRef.current);
  const [videoState, setVideoState] = useState('idle'); // idle | connecting | waiting | live | camera-off
  const [connectionQuality, setConnectionQuality] = useState('good'); // good | fair | poor
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [remoteMediaState, setRemoteMediaState] = useState({ audio: true, video: true });

  const statsInterval = useRef(null);
  const retryCount = useRef(0);
  const MAX_RETRIES = 4;

  // Perfect Negotiation & anti-reentrancy refs
  const makingOffer = useRef(false);
  const ignoreOffer = useRef(false);
  const isSettingRemoteDescription = useRef(false);
  const suppressNegotiation = useRef(false);
  const processedSignals = useRef(new Set());

  // Latest-value refs so callbacks & listeners never go stale or tear down mid-call
  const localStreamRef = useRef(localStream);
  const mediaReadyRef = useRef(mediaReady);
  const callStateRef = useRef(callState);
  const activeCallRef = useRef(activeCall);
  const currentUserRef = useRef(currentUser);
  const sendCallWSRef = useRef(sendCallWS);

  localStreamRef.current = localStream;
  mediaReadyRef.current = mediaReady;
  callStateRef.current = callState;
  activeCallRef.current = activeCall;
  currentUserRef.current = currentUser;
  sendCallWSRef.current = sendCallWS;

  // ── Helper: send a WebRTC signal ─────────────────────────────────────────
  const sendSignal = useCallback((payload) => {
    const user = currentUserRef.current;
    const call = activeCallRef.current;
    if (!user?.id || !call?.contact?.id) return;

    const signal = {
      ...payload,
      id: `sig_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      callId: call.id,
      from: user.id,
      to: call.contact.id,
      timestamp: Date.now(),
    };

    try {
      if (typeof sendCallWSRef.current === 'function') {
        const typeMap = {
          WEBRTC_OFFER: 'call_webrtc_offer',
          WEBRTC_ANSWER: 'call_webrtc_answer',
          WEBRTC_ICE: 'call_webrtc_ice',
          WEBRTC_MEDIA_STATE: 'call_webrtc_media_state',
        };
        const wsType = typeMap[payload.signalType] || payload.signalType;
        sendCallWSRef.current({ ...signal, type: wsType });
      }

      if (bc) {
        bc.postMessage(signal);
      }

      const queueKey = 'garage_signal_queue';
      const existingQueue = JSON.parse(localStorage.getItem(queueKey) || '[]');
      localStorage.setItem(queueKey, JSON.stringify([...existingQueue, signal].slice(-20)));
      localStorage.setItem('garage_webrtc_signal', JSON.stringify(signal));
    } catch (e) {
      console.error('[WebRTC] Signaling failed', e);
    }
  }, []);

  // ── Stats monitor ────────────────────────────────────────────────────────
  const startStatsMonitor = useCallback((pc) => {
    if (statsInterval.current) clearInterval(statsInterval.current);
    statsInterval.current = setInterval(async () => {
      if (!pc || pc.connectionState !== 'connected') return;
      try {
        const stats = await pc.getStats();
        stats.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.kind === 'audio') {
            if (report.jitter > 0.1) setConnectionQuality('poor');
            else if (report.jitter > 0.05) setConnectionQuality('fair');
            else setConnectionQuality('good');
          }
        });
      } catch (e) { /* ignore */ }
    }, 4000);
  }, []);

  // ── Create / retrieve PeerConnection ─────────────────────────────────────
  const createPC = useCallback(() => {
    if (pcRef.current && pcRef.current.signalingState !== 'closed') {
      return pcRef.current;
    }

    console.log('[WebRTC] Creating new RTCPeerConnection');
    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    pc.ontrack = (event) => {
      const track = event.track;
      console.log('[WebRTC] Remote track received:', track.kind, track.id, track.readyState);

      const stream = remoteStreamRef.current;
      stream.getTracks()
        .filter((t) => t.kind === track.kind && t.id !== track.id)
        .forEach((t) => {
          stream.removeTrack(t);
        });

      if (!stream.getTracks().some((t) => t.id === track.id)) {
        stream.addTrack(track);
      }

      // Emit fresh MediaStream reference so React effects re-check tracks
      setRemoteStream(new MediaStream(stream.getTracks()));

      if (track.kind === 'video') {
        setVideoState('live');
      }

      track.onended = () => {
        console.log(`[WebRTC] Remote track ended: ${track.kind}`);
        if (track.kind === 'video') setVideoState('camera-off');
      };
      track.onunmute = () => {
        console.log(`[WebRTC] Remote track unmuted: ${track.kind}`);
        if (track.kind === 'video') setVideoState('live');
        setRemoteStream(new MediaStream(remoteStreamRef.current.getTracks()));
      };
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          signalType: 'WEBRTC_ICE',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onnegotiationneeded = () => {
      if (
        suppressNegotiation.current ||
        makingOffer.current ||
        isSettingRemoteDescription.current ||
        pc.signalingState !== 'stable'
      ) {
        return;
      }
      // Only trigger automatic renegotiation when already connected; initial offer is driven explicitly
      if (callStateRef.current === 'connected') {
        negotiateRef.current?.();
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      console.log('[WebRTC] Connection state:', state);
      if (state === 'connecting') {
        setVideoState((prev) => (prev === 'live' ? 'live' : 'connecting'));
      } else if (state === 'connected') {
        setIsReconnecting(false);
        retryCount.current = 0;
        const receivers = pc.getReceivers();
        const hasVideo =
          remoteStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live') ||
          receivers.some((r) => r.track?.kind === 'video' && r.track.readyState === 'live');
        setVideoState((prev) => (hasVideo ? 'live' : prev === 'camera-off' ? 'camera-off' : 'waiting'));
        startStatsMonitor(pc);
      } else if (state === 'failed') {
        console.warn('[WebRTC] Connection failed, attempting ICE restart...');
        attemptIceRestart();
      } else if (state === 'disconnected') {
        setIsReconnecting(true);
        setTimeout(() => {
          if (pcRef.current === pc && (pc.connectionState === 'disconnected' || pc.connectionState === 'failed')) {
            attemptIceRestart();
          }
        }, 3000);
      }
    };

    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      console.log('[WebRTC] ICE state:', iceState);
      if (iceState === 'connected' || iceState === 'completed') {
        setIsReconnecting(false);
        retryCount.current = 0;
      } else if (iceState === 'failed') {
        attemptIceRestart();
      }
    };

    // Attach local tracks if already acquired
    const stream = localStreamRef.current;
    if (stream) {
      suppressNegotiation.current = true;
      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });
      suppressNegotiation.current = false;
    }

    return pc;
  }, [sendSignal, startStatsMonitor]);

  // ── Negotiate (Offer) ────────────────────────────────────────────────────
  const negotiate = useCallback(async (iceRestart = false) => {
    const pc = pcRef.current || createPC();
    if (!pc || pc.signalingState === 'closed') return;
    if (pc.signalingState !== 'stable' && !iceRestart) return;

    try {
      makingOffer.current = true;
      suppressNegotiation.current = true;
      if (!iceRestart) setVideoState((prev) => (prev === 'live' ? 'live' : 'connecting'));

      const stream = localStreamRef.current;
      if (stream) {
        const currentSenders = pc.getSenders();
        stream.getTracks().forEach((track) => {
          const existing = currentSenders.find((s) => s.track && s.track.kind === track.kind);
          if (!existing) {
            pc.addTrack(track, stream);
          } else if (existing.track !== track) {
            existing.replaceTrack(track).catch(() => {});
          }
        });
      }

      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: activeCallRef.current?.type === 'video',
        iceRestart,
      });

      if (pc.signalingState === 'closed') return;
      await pc.setLocalDescription(offer);

      sendSignal({
        signalType: 'WEBRTC_OFFER',
        sdp: pc.localDescription,
      });
      console.log(`[WebRTC] Sent ${iceRestart ? 'ICE-RESTART ' : ''}OFFER`);
    } catch (e) {
      console.error('[WebRTC] Negotiation failed', e);
    } finally {
      makingOffer.current = false;
      suppressNegotiation.current = false;
    }
  }, [createPC, sendSignal]);

  const negotiateRef = useRef(negotiate);
  negotiateRef.current = negotiate;

  const attemptIceRestart = useCallback(() => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState === 'closed') return;
    if (retryCount.current >= MAX_RETRIES) {
      setIsReconnecting(false);
      console.error('[WebRTC] Max ICE restart retries reached.');
      return;
    }
    retryCount.current += 1;
    setIsReconnecting(true);
    try {
      pc.restartIce?.();
    } catch (e) { /* ignore */ }
    setTimeout(() => {
      if (pcRef.current === pc && callStateRef.current === 'connected') {
        negotiateRef.current(true);
      }
    }, 1000);
  }, []);

  // ── Handle Incoming Offer ────────────────────────────────────────────────
  const handleOffer = useCallback(async (offerSdp) => {
    const pc = pcRef.current || createPC();
    if (!pc || pc.signalingState === 'closed') return;

    const isPolite = !activeCallRef.current?.isOutgoing;

    try {
      const offerCollision = makingOffer.current || pc.signalingState !== 'stable';
      ignoreOffer.current = !isPolite && offerCollision;

      if (ignoreOffer.current) {
        console.warn('[WebRTC] Ignoring offer due to collision (impolite peer)');
        return;
      }

      suppressNegotiation.current = true;
      if (offerCollision && isPolite) {
        console.log('[WebRTC] Offer collision on polite peer; rolling back');
        await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
      }

      isSettingRemoteDescription.current = true;
      await pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
      isSettingRemoteDescription.current = false;

      // Flush queued ICE candidates
      for (const c of pendingCandidates.current) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingCandidates.current = [];

      // Ensure local tracks are attached before creating answer
      const stream = localStreamRef.current;
      if (stream) {
        const currentSenders = pc.getSenders();
        stream.getTracks().forEach((track) => {
          const existing = currentSenders.find((s) => s.track && s.track.kind === track.kind);
          if (!existing) {
            pc.addTrack(track, stream);
          } else if (existing.track !== track) {
            existing.replaceTrack(track).catch(() => {});
          }
        });
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendSignal({
        signalType: 'WEBRTC_ANSWER',
        sdp: pc.localDescription,
      });
      console.log('[WebRTC] Sent ANSWER');
    } catch (e) {
      console.error('[WebRTC] Error handling offer:', e);
    } finally {
      isSettingRemoteDescription.current = false;
      suppressNegotiation.current = false;
    }
  }, [createPC, sendSignal]);

  // ── Handle Incoming Answer ───────────────────────────────────────────────
  const handleAnswer = useCallback(async (answerSdp) => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState === 'closed') return;
    try {
      isSettingRemoteDescription.current = true;
      await pc.setRemoteDescription(new RTCSessionDescription(answerSdp));
      isSettingRemoteDescription.current = false;

      for (const c of pendingCandidates.current) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingCandidates.current = [];
      console.log('[WebRTC] Answer applied');
    } catch (e) {
      console.error('[WebRTC] Failed to set remote answer:', e);
    } finally {
      isSettingRemoteDescription.current = false;
    }
  }, []);

  // ── Handle Incoming ICE Candidate ────────────────────────────────────────
  const handleIceCandidate = useCallback(async (candidate) => {
    if (!candidate) return;
    const pc = pcRef.current;
    try {
      if (pc && pc.remoteDescription && pc.remoteDescription.type) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      } else {
        pendingCandidates.current.push(candidate);
      }
    } catch (e) {
      if (!ignoreOffer.current) console.error('[WebRTC] ICE candidate error:', e);
    }
  }, []);

  // ── Media State Signaling ────────────────────────────────────────────────
  const sendMediaState = useCallback((states) => {
    sendSignal({
      signalType: 'WEBRTC_MEDIA_STATE',
      mediaStates: states,
    });
  }, [sendSignal]);

  // ── Replace video/audio track cleanly (e.g. switch camera) ───────────────
  const replaceTrack = useCallback(async (newTrack) => {
    const pc = pcRef.current;
    if (!pc || !newTrack) return false;
    const sender = pc.getSenders().find((s) => s.track && s.track.kind === newTrack.kind);
    if (sender) {
      await sender.replaceTrack(newTrack);
      return true;
    }
    if (localStreamRef.current) {
      pc.addTrack(newTrack, localStreamRef.current);
      if (pc.signalingState === 'stable') {
        negotiateRef.current(false);
      }
      return true;
    }
    return false;
  }, []);

  // ── Cleanup ──────────────────────────────────────────────────────────────
  const cleanup = useCallback(() => {
    if (pcRef.current) {
      try { pcRef.current.close(); } catch (e) { /* ignore */ }
      pcRef.current = null;
    }
    if (statsInterval.current) {
      clearInterval(statsInterval.current);
      statsInterval.current = null;
    }

    const stream = remoteStreamRef.current;
    stream.getTracks().forEach((t) => {
      try { t.stop(); } catch (e) { /* ignore */ }
      stream.removeTrack(t);
    });

    setRemoteStream(new MediaStream());
    setVideoState('idle');
    setConnectionQuality('good');
    setIsReconnecting(false);
    setRemoteMediaState({ audio: true, video: true });
    pendingCandidates.current = [];
    pendingOfferRef.current = null;
    makingOffer.current = false;
    ignoreOffer.current = false;
    isSettingRemoteDescription.current = false;
    suppressNegotiation.current = false;
    processedSignals.current.clear();
    retryCount.current = 0;
  }, []);

  // ── Signal Listener (stable across localStream/callState updates) ────────
  useEffect(() => {
    if (!currentUser?.id || !activeCall?.contact?.id) return;

    const handleIncomingSignal = (signal, fromStorageQueue = false) => {
      if (!signal) return;
      if (String(signal.to) !== String(currentUserRef.current?.id)) return;
      if (signal.from && String(signal.from) !== String(activeCallRef.current?.contact?.id)) return;
      if (signal.callId && activeCallRef.current?.id && String(signal.callId) !== String(activeCallRef.current.id)) {
        return;
      }

      const sigType =
        signal.signalType ||
        (signal.type === 'call_webrtc_offer'
          ? 'WEBRTC_OFFER'
          : signal.type === 'call_webrtc_answer'
            ? 'WEBRTC_ANSWER'
            : signal.type === 'call_webrtc_ice'
              ? 'WEBRTC_ICE'
              : signal.type === 'call_webrtc_media_state'
                ? 'WEBRTC_MEDIA_STATE'
                : null);

      if (!['WEBRTC_OFFER', 'WEBRTC_ANSWER', 'WEBRTC_ICE', 'WEBRTC_MEDIA_STATE'].includes(sigType)) {
        return;
      }

      if (fromStorageQueue && signal.timestamp && Date.now() - signal.timestamp > 60000) {
        if (signal.id) processedSignals.current.add(signal.id);
        return;
      }

      if (signal.id) {
        if (processedSignals.current.has(signal.id)) return;
        processedSignals.current.add(signal.id);
      }

      console.log('[WebRTC] Signal Received:', sigType);

      if (sigType === 'WEBRTC_OFFER') {
        if (callStateRef.current !== 'connected' || (!mediaReadyRef.current && !pcRef.current)) {
          console.log('[WebRTC] Queuing OFFER until call is connected & media ready');
          pendingOfferRef.current = signal.sdp;
          return;
        }
        handleOffer(signal.sdp);
      } else if (sigType === 'WEBRTC_ANSWER') {
        handleAnswer(signal.sdp);
      } else if (sigType === 'WEBRTC_ICE') {
        handleIceCandidate(signal.candidate);
      } else if (sigType === 'WEBRTC_MEDIA_STATE') {
        if (signal.mediaStates) {
          setRemoteMediaState(signal.mediaStates);
          if (signal.mediaStates.video === false) {
            setVideoState('camera-off');
          } else {
            const hasVideo = pcRef.current?.getReceivers().some((r) => r.track?.kind === 'video' && r.track.readyState === 'live');
            if (hasVideo) setVideoState('live');
          }
        }
      }
    };

    const handleBMessage = (event) => handleIncomingSignal(event.data);
    if (bc) bc.onmessage = handleBMessage;

    const handleWSEvent = (e) => {
      if (e.detail) handleIncomingSignal(e.detail);
    };
    window.addEventListener('garage:webrtc_signal', handleWSEvent);

    const pollSignalQueue = () => {
      try {
        const queueJSON = localStorage.getItem('garage_signal_queue');
        if (!queueJSON) return;
        const queue = JSON.parse(queueJSON);
        queue.forEach((sig) => handleIncomingSignal(sig, true));
      } catch (e) { /* ignore */ }
    };

    const handleStorageChange = (e) => {
      if (e.key === 'garage_signal_queue' || e.key === 'garage_webrtc_signal') {
        pollSignalQueue();
      }
    };
    window.addEventListener('storage', handleStorageChange);
    pollSignalQueue();

    return () => {
      if (bc && bc.onmessage === handleBMessage) bc.onmessage = null;
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('garage:webrtc_signal', handleWSEvent);
    };
  }, [currentUser?.id, activeCall?.id, activeCall?.contact?.id, handleOffer, handleAnswer, handleIceCandidate]);

  // ── Trigger initial offer / process queued offer once connected ──────────
  useEffect(() => {
    if (callState !== 'connected' || !activeCall) return;

    if (activeCall.isOutgoing && !pcRef.current) {
      if (mediaReady || localStream) {
        negotiate(false);
      } else {
        const timer = setTimeout(() => {
          if (!pcRef.current && callStateRef.current === 'connected') {
            negotiate(false);
          }
        }, 1500);
        return () => clearTimeout(timer);
      }
    }

    if (!activeCall.isOutgoing && pendingOfferRef.current) {
      if (mediaReady || localStream) {
        const offer = pendingOfferRef.current;
        pendingOfferRef.current = null;
        handleOffer(offer);
      } else {
        const timer = setTimeout(() => {
          if (pendingOfferRef.current && callStateRef.current === 'connected') {
            const offer = pendingOfferRef.current;
            pendingOfferRef.current = null;
            handleOffer(offer);
          }
        }, 1500);
        return () => clearTimeout(timer);
      }
    }
  }, [callState, activeCall, localStream, mediaReady, negotiate, handleOffer]);

  // ── Dynamic Track Attachment (when localStream arrives after PC creation) ─
  useEffect(() => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState === 'closed' || !localStream) return;

    let addedNew = false;
    const currentSenders = pc.getSenders();
    suppressNegotiation.current = true;
    localStream.getTracks().forEach((track) => {
      const existing = currentSenders.find((s) => s.track && s.track.kind === track.kind);
      if (!existing) {
        console.log(`[WebRTC] Attaching late local track: ${track.kind}`);
        pc.addTrack(track, localStream);
        addedNew = true;
      } else if (existing.track.id !== track.id) {
        console.log(`[WebRTC] Replacing local track: ${track.kind}`);
        existing.replaceTrack(track).catch(() => {});
      }
    });
    suppressNegotiation.current = false;

    if (addedNew && pc.signalingState === 'stable' && callStateRef.current === 'connected') {
      negotiate(false);
    }
  }, [localStream, negotiate]);

  // ── Cleanup when call ends ───────────────────────────────────────────────
  useEffect(() => {
    if (callState === 'idle') {
      cleanup();
    }
  }, [callState, cleanup]);

  return {
    remoteStream,
    videoState,
    connectionQuality,
    isReconnecting,
    remoteMediaState,
    sendMediaState,
    replaceTrack,
    reconnectMedia: attemptIceRestart,
  };
}
