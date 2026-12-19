import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Send, Paperclip, Smile, Mic, MoreVertical, Check, CheckCheck,
  ArrowLeft, User, Users, Settings, MessageSquare, Pin, Trash2, Reply,
  ImageIcon, FileText, Phone, Video, X, Download, Clock,
  Shield, Lock, ChevronRight, Star, Bell, BellOff, Info,
  Camera, Edit3, Eye, Maximize, Play, Pause, Volume2, Square,
  MicOff, VideoOff, PhoneOff, ScreenShare, Maximize2, Minimize2, CornerUpLeft, UserPlus, Bluetooth,
  PhoneIncoming, PhoneCall, Slash
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import GroupCallBanner from './GroupCallBanner';
import { SkeletonMessaging } from './SkeletonLoader';
import './Messaging.css';

// ── helpers ──────────────────────────────────────────────────────────────────
const initial = (name) => (name || 'U').charAt(0).toUpperCase();
const roleColor = (role) => {
  const map = { admin: '#6c63ff', mechanic: '#0ea5e9', receptionist: '#f59e0b', cashier: '#10b981', storekeeper: '#3b82f6', customer: '#ec4899', coder: '#ef4444', manager: '#8b5cf6' };
  return map[role] || '#6c63ff';
};

const generateVideoThumbnail = (file) => {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timeoutId = setTimeout(() => finish(null), 3500);

    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    video.onloadeddata = () => {
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 180;
      const targetTime = (Number.isFinite(video.duration) && video.duration > 0)
        ? Math.min(1, video.duration / 2)
        : 0;
      try {
        video.currentTime = targetTime;
      } catch {
        finish(null);
      }
    };

    video.onseeked = () => {
      try {
        if (context && canvas.width > 0 && canvas.height > 0) {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          finish(canvas.toDataURL('image/jpeg', 0.7));
          return;
        }
      } catch {
        // ignore canvas taint/error
      }
      finish(null);
    };

    video.onerror = () => finish(null);
    video.src = objectUrl;
  });
};

const getMediaHost = () => {
  const defaultHost = typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? `${window.location.protocol}//${window.location.hostname}:5000`
    : 'http://localhost:5000';
  return (import.meta.env.VITE_API_URL || defaultHost).replace(/\/api\/?$/, '').replace(/\/+$/, '');
};

const resolveMediaUrl = (msg) => {
  if (!msg) return '';
  // Prefer persistent server URL over transient local fileData/blob URLs
  if (msg.fileUrl && !msg.fileUrl.startsWith('blob:')) {
    if (msg.fileUrl.startsWith('http') || msg.fileUrl.startsWith('data:')) return msg.fileUrl;
    const apiHost = getMediaHost();
    return `${apiHost}${msg.fileUrl.startsWith('/') ? '' : '/'}${msg.fileUrl}`;
  }
  if (msg.fileData) {
    // Only use blob: URLs while actively uploading/sending in the current tab
    if (msg.fileData.startsWith('blob:') && msg.status !== 'uploading' && msg.status !== 'sending' && msg.status !== 'failed') {
      return '';
    }
    return msg.fileData;
  }
  if (msg.text && (msg.text.startsWith('data:') || msg.text.startsWith('http') || msg.text.startsWith('/'))) {
    if (msg.text.startsWith('/')) {
      const apiHost = getMediaHost();
      return `${apiHost}${msg.text}`;
    }
    return msg.text;
  }
  return '';
};

// Track currently playing voice audio so only one plays at a time
let activeVoiceAudio = null;

// ── Voice Message Bubble ──────────────────────────────────────────────────
const VoiceMessageBubble = ({ msg, isOwn, onRetryUpload, onReloadMessages }) => {
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(msg.duration || 0);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const waveform = useMemo(() => (Array.isArray(msg.waveform) && msg.waveform.length > 0) ? msg.waveform : Array.from({ length: 40 }, () => Math.floor(Math.random() * 15 + 5)), [msg.waveform]);

  useEffect(() => {
    if (msg.duration && Number.isFinite(msg.duration) && msg.duration > 0) {
      setAudioDuration(msg.duration);
    }
  }, [msg.duration]);

  const audioSource = useMemo(() => resolveMediaUrl(msg), [msg.fileData, msg.fileUrl, msg.text, msg.status]);

  useEffect(() => {
    setLoadError(false);
    setIsBuffering(false);
  }, [audioSource]);

  const togglePlay = (e) => {
    e?.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !audioSource) return;
    if (!audio.paused) {
      audio.pause();
    } else {
      if (activeVoiceAudio && activeVoiceAudio !== audio) {
        try { activeVoiceAudio.pause(); } catch (err) { /* ignore */ }
      }
      activeVoiceAudio = audio;
      setLoadError(false);
      if (audio.readyState < 2) setIsBuffering(true);
      audio.play().catch(err => {
        console.warn("Audio play blocked", err);
        setIsPlaying(false);
        setIsBuffering(false);
        setLoadError(true);
      });
    }
  };

  const retryLoad = (e) => {
    e?.stopPropagation();
    setLoadError(false);
    setIsBuffering(true);
    setRetryKey(k => k + 1);
    if (!audioSource && onReloadMessages) {
      onReloadMessages();
    }
    setTimeout(() => {
      if (audioRef.current) {
        audioRef.current.load();
      } else {
        setIsBuffering(false);
      }
    }, 50);
  };

  const onTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
      const d = audioRef.current.duration;
      if (Number.isFinite(d) && d > 0 && !audioDuration) {
        setAudioDuration(d);
      }
    }
  };

  const onLoadedMetadata = () => {
    setIsBuffering(false);
    setLoadError(false);
    if (audioRef.current) {
      const d = audioRef.current.duration;
      if (Number.isFinite(d) && d > 0 && !msg.duration) {
        setAudioDuration(d);
      }
    }
  };

  const onEnded = () => {
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    if (activeVoiceAudio === audioRef.current) activeVoiceAudio = null;
  };

  const seek = (index, e) => {
    e.stopPropagation();
    if (!audioRef.current || !audioDuration || !Number.isFinite(audioDuration)) return;
    const seekTime = (index / waveform.length) * audioDuration;
    audioRef.current.currentTime = seekTime;
    setCurrentTime(seekTime);
  };

  const formatSeconds = (secs) => {
    if (!Number.isFinite(secs) || isNaN(secs) || secs < 0) return "0:00";
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isUploading = msg.status === 'uploading' || msg.status === 'sending';
  const isUploadFailed = msg.status === 'failed';

  return (
    <div className={`voice-bubble ${isOwn ? 'own' : ''}`}>
      <audio
        key={`${retryKey}:${audioSource}`}
        ref={audioRef}
        src={audioSource || undefined}
        onLoadStart={() => { if (audioSource) setIsBuffering(true); }}
        onCanPlay={() => { setIsBuffering(false); setLoadError(false); }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => { setIsBuffering(false); setIsPlaying(true); }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onLoadedMetadata}
        onEnded={onEnded}
        onError={() => { setIsPlaying(false); setIsBuffering(false); if (audioSource) setLoadError(true); }}
        preload="metadata"
      />
      <button
        className="voice-play-btn"
        onClick={isUploadFailed && onRetryUpload ? () => onRetryUpload(msg.id) : (loadError ? retryLoad : togglePlay)}
        type="button"
        disabled={!audioSource && !isUploadFailed}
        title={isUploadFailed ? 'Retry upload' : loadError ? 'Retry loading audio' : isPlaying ? 'Pause' : 'Play'}
      >
        {isUploading || isBuffering ? (
          <Clock size={18} className="spin" />
        ) : isPlaying ? (
          <Pause size={20} fill="currentColor" />
        ) : (
          <Play size={20} fill="currentColor" style={{ marginLeft: '2px' }} />
        )}
      </button>

      <div className="voice-content">
        <div className="voice-waveform">
          {waveform.map((h, i) => {
            const progress = audioDuration > 0 ? (currentTime / audioDuration) * waveform.length : 0;
            const active = i <= progress;
            return (
              <div
                key={i}
                className={`w-bar ${active ? 'active' : ''}`}
                style={{ height: `${h}px` }}
                onClick={(e) => seek(i, e)}
              />
            );
          })}
        </div>
        <div className="voice-info">
          <span className="voice-duration">
            {isUploadFailed ? (
              <span style={{ color: '#ef4444' }}>Upload failed · Tap play to retry</span>
            ) : isUploading ? (
              'Uploading...'
            ) : loadError ? (
              <span style={{ color: '#ef4444', cursor: 'pointer' }} onClick={retryLoad}>
                Audio unavailable · Retry
              </span>
            ) : isPlaying ? (
              formatSeconds(currentTime)
            ) : (
              formatSeconds(audioDuration)
            )}
          </span>
        </div>
      </div>
    </div>
  );
};

// ── Image Message Bubble ──────────────────────────────────────────────────
const ImageMessageBubble = ({ msg, uploadProgress, onOpenFullscreen, onRetryUpload, onImageLoad, onReloadMessages }) => {
  const imgRef = useRef(null);
  const imageUrl = useMemo(() => resolveMediaUrl(msg), [msg.fileData, msg.fileUrl, msg.text, msg.status]);
  const [imgLoading, setImgLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    setLoadError(false);
    if (!imageUrl) {
      setImgLoading(false);
      return;
    }
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setImgLoading(false);
      return;
    }
    // Only show loading indicator if image takes >250ms, and never spin forever
    const showTimer = setTimeout(() => {
      if (imgRef.current && (!imgRef.current.complete || imgRef.current.naturalWidth === 0)) {
        setImgLoading(true);
      }
    }, 250);
    const maxTimer = setTimeout(() => setImgLoading(false), 12000);
    return () => {
      clearTimeout(showTimer);
      clearTimeout(maxTimer);
    };
  }, [imageUrl, retryKey]);

  const handleRetry = (e) => {
    e.stopPropagation();
    setLoadError(false);
    setImgLoading(true);
    setRetryKey(k => k + 1);
    if (!imageUrl && onReloadMessages) onReloadMessages();
  };

  const isUploading = msg.status === 'uploading' || msg.status === 'processing' || msg.status === 'sending';

  return (
    <div className="msg-media image-container no-hover-effect" style={{ position: 'relative', minWidth: '160px', minHeight: '100px' }}>
      {!loadError && imageUrl ? (
        <img
          ref={imgRef}
          key={retryKey}
          src={imageUrl}
          alt={msg.fileName || 'Image'}
          onClick={() => onOpenFullscreen({ type: 'image', url: imageUrl, name: msg.fileName })}
          onLoad={() => {
            setImgLoading(false);
            setLoadError(false);
            if (onImageLoad) onImageLoad();
          }}
          onError={() => {
            setImgLoading(false);
            setLoadError(true);
          }}
          style={{
            opacity: isUploading ? 0.6 : 1,
            cursor: 'pointer'
          }}
        />
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '20px 16px',
            background: 'rgba(0,0,0,0.2)',
            borderRadius: '10px',
            color: '#94a3b8',
            fontSize: '0.82rem'
          }}
        >
          <ImageIcon size={24} />
          <span>Image unavailable</span>
          <button type="button" className="retry-btn small" onClick={handleRetry}>
            Retry
          </button>
        </div>
      )}

      {imgLoading && !loadError && !isUploading && msg.status !== 'failed' && (
        <div className="media-upload-overlay" style={{ background: 'rgba(15, 23, 42, 0.45)', pointerEvents: 'none' }}>
          <div className="upload-spinner" />
          <span className="status-label">Loading image...</span>
        </div>
      )}

      {msg.text && msg.fileName && msg.text !== msg.fileName && msg.text !== 'image' && !msg.text.startsWith('data:') && !msg.text.startsWith('blob:') && (
        <div className="msg-caption">{msg.text}</div>
      )}

      {isUploading && (
        <div className="media-upload-overlay">
          <div className="upload-spinner" />
          <span className="status-label">
            {msg.status === 'uploading' ? `Uploading ${uploadProgress || 0}%` : 'Sending...'}
          </span>
        </div>
      )}

      {msg.status === 'failed' && (
        <div className="media-upload-overlay failed">
          <X size={20} color="#ef4444" />
          <span>Upload failed</span>
          <button type="button" className="retry-btn" onClick={() => onRetryUpload(msg.id)}>Retry</button>
        </div>
      )}
    </div>
  );
};

// ── Video Message Bubble ──────────────────────────────────────────────────
const VideoMessageBubble = ({ msg, uploadProgress, onRetryUpload, onReloadMessages }) => {
  const videoRef = useRef(null);
  const videoUrl = useMemo(() => resolveMediaUrl(msg), [msg.fileData, msg.fileUrl, msg.text, msg.status]);
  const [isBuffering, setIsBuffering] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    setLoadError(false);
    setIsBuffering(false);
  }, [videoUrl]);

  const handleRetryLoad = (e) => {
    e.stopPropagation();
    setLoadError(false);
    setIsBuffering(true);
    setRetryKey(k => k + 1);
    if (!videoUrl && onReloadMessages) {
      onReloadMessages();
    }
    setTimeout(() => {
      if (videoRef.current) videoRef.current.load();
      else setIsBuffering(false);
    }, 50);
  };

  const isUploading = msg.status === 'uploading' || msg.status === 'processing' || msg.status === 'sending';
  const isUploadFailed = msg.status === 'failed';

  return (
    <div className="msg-media video-container" style={{ position: 'relative' }}>
      {isUploadFailed ? (
        <div
          style={{
            width: '100%',
            minWidth: '200px',
            height: '150px',
            borderRadius: '10px',
            background: msg.thumbnail ? `url(${msg.thumbnail}) center/cover no-repeat` : 'rgba(15, 23, 42, 0.7)'
          }}
        />
      ) : !loadError && videoUrl ? (
        <video
          key={retryKey}
          ref={videoRef}
          src={videoUrl}
          controls
          playsInline
          preload="metadata"
          poster={msg.thumbnail || undefined}
          onLoadStart={() => { if (!isUploading) setIsBuffering(true); }}
          onLoadedData={() => { setIsBuffering(false); setLoadError(false); }}
          onCanPlay={() => { setIsBuffering(false); setLoadError(false); }}
          onWaiting={() => { if (!isUploading) setIsBuffering(true); }}
          onPlaying={() => setIsBuffering(false)}
          onError={() => {
            setIsBuffering(false);
            if (!isUploading && !isUploadFailed) setLoadError(true);
          }}
          style={{ opacity: isUploading ? 0.35 : 1, width: '100%', maxHeight: '320px', borderRadius: '10px', background: '#000' }}
        >
          Your browser does not support video playback.
        </video>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '24px 16px',
            background: 'rgba(0,0,0,0.3)',
            borderRadius: '10px',
            color: '#cbd5e1',
            fontSize: '0.85rem',
            minWidth: '200px'
          }}
        >
          <Video size={26} />
          <span>Video could not be loaded</span>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button type="button" className="retry-btn small" onClick={handleRetryLoad}>
              Retry
            </button>
            {videoUrl && (
              <a
                href={videoUrl}
                download={msg.fileName || 'video.mp4'}
                className="retry-btn small"
                onClick={e => e.stopPropagation()}
                style={{ textDecoration: 'none' }}
              >
                Download
              </a>
            )}
          </div>
        </div>
      )}

      {isBuffering && !isUploading && !loadError && (
        <div className="media-upload-overlay" style={{ pointerEvents: 'none', background: 'rgba(15, 23, 42, 0.35)' }}>
          <div className="upload-spinner" />
          <span className="status-label">Loading video...</span>
        </div>
      )}

      {isUploading && (
        <div className="media-upload-overlay">
          <div className="upload-spinner" />
          <span className="status-label">
            {msg.status === 'uploading' ? `Uploading ${uploadProgress || 0}%` : 'Sending...'}
          </span>
        </div>
      )}

      {msg.status === 'failed' && (
        <div className="media-upload-overlay failed">
          <X size={20} color="#ef4444" />
          <span>Upload failed</span>
          <button type="button" className="retry-btn" onClick={() => onRetryUpload(msg.id)}>Retry</button>
        </div>
      )}
    </div>
  );
};

// ── Call Status Card ──────────────────────────────────────────────────────
const CallStatusCard = ({ msg, isOwn, initiateCall, formatDate, formatTime, currentUser }) => {
  const isVideo = msg.callType === 'video';
  const isDeclined = msg.type === 'declined_call';
  const isCanceled = msg.text?.toLowerCase().includes('canceled');
  
  return (
    <div className={`compact-call-card ${isOwn ? 'own' : 'other'} ${isDeclined ? 'declined' : (isCanceled ? 'canceled' : 'missed')}`}>
      <div className="ccc-main">
        <div className="ccc-icon">
          {isDeclined ? <PhoneOff size={16} /> : (isCanceled ? <Slash size={16} /> : (isVideo ? <Video size={16} /> : <PhoneIncoming size={16} />))}
        </div>
        <div className="ccc-details">
          <div className="ccc-text">
            {isDeclined ? 'Declined' : (isCanceled ? 'Canceled' : 'Missed')} {isVideo ? 'Video' : 'Voice'}
          </div>
          <div className="ccc-time">{formatTime(msg.time)}</div>
        </div>
      </div>
      <button 
        className="ccc-callback-btn" 
        onClick={() => initiateCall({id: msg.senderId === currentUser.id ? msg.recipientId : msg.senderId, name: msg.senderName}, isVideo ? 'video' : 'audio')}
      >
        Call Back
      </button>
    </div>
  );
};

const GroupCallInterface = ({ activeCall, onLeave, currentUser }) => {
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(activeCall.type !== 'video');
  const [isScreenSharing, setIsScreenSharing] = useState(false);

  return (
    <div className="group-call-overlay">
      <div className="gc-header">
        <div className="gc-info">
          <h3>Group Call - {activeCall.participants?.length || 0} participants</h3>
          <span className="gc-status">Live</span>
        </div>
        <button className="gc-minimize-btn"><Minimize2 size={20} /></button>
      </div>

      <div className={`gc-participants-grid ${activeCall.participants?.length > 4 ? 'compact' : ''}`}>
        {activeCall.participants?.map(p => (
          <div key={p.id} className="gc-participant-card">
            <div className="gc-avatar-xl">
              {initial(p.name)}
            </div>
            <div className="gc-p-info">
              <span className="gc-p-name">{p.name} {p.id === currentUser.id && '(You)'}</span>
              <div className="gc-p-status-icons">
                {!p.audio && <MicOff size={14} color="#ef4444" />}
                {!p.video && <VideoOff size={14} color="#ef4444" />}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="gc-controls">
        <button className={`gc-btn ${isMuted ? 'active' : ''}`} onClick={() => setIsMuted(!isMuted)}>
          {isMuted ? <MicOff size={24} /> : <Mic size={24} />}
        </button>
        <button className={`gc-btn ${isVideoOff ? 'active' : ''}`} onClick={() => setIsVideoOff(!isVideoOff)}>
          {isVideoOff ? <VideoOff size={24} /> : <Video size={24} />}
        </button>
        <button className={`gc-btn ${isScreenSharing ? 'active' : ''}`} onClick={() => setIsScreenSharing(!isScreenSharing)}>
          <ScreenShare size={24} />
        </button>
        <button className="gc-btn-end" onClick={onLeave}>
          <PhoneOff size={24} />
        </button>
      </div>
    </div>
  );
};

const ProfilePanel = ({
  contact, onClose, messages, currentUser, formatTime, formatDate, initiateCall,
  updateGroup, addMembersToGroup, removeMemberFromGroup, promoteMember, demoteAdmin,
  leaveGroup, deleteGroup, staff, customers, t, moderateGroupMember,
  startGroupCall, joinGroupCall, activeCall, callState, initialTab, clearMessages
}) => {
  const avatarColor = roleColor(contact.role);
  const isGroup = contact.type === 'group';
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(contact.name || '');
  const [editDesc, setEditDesc] = useState(contact.description || '');
  const [showAddMembers, setShowAddMembers] = useState(false);
  const [selectedToAdd, setSelectedToAdd] = useState([]);
  const [activeMemberMenu, setActiveMemberMenu] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab || 'overview');
  const [searchMember, setSearchMember] = useState('');
  const [addMemberSearch, setAddMemberSearch] = useState('');

  // Update tab when initialTab changes (e.g. from header menu click)
  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Permission helpers
  const isOwner = isGroup && (String(contact.ownerId) === String(currentUser?.id) || String(contact.createdBy) === String(currentUser?.id));
  const isAdmin = isGroup && (contact.admins || []).includes(String(currentUser?.id));
  const canManage = isOwner || isAdmin;

  const handleSaveInfo = () => {
    updateGroup(contact.id, { name: editName, description: editDesc });
    setIsEditing(false);
  };

  const getMemberDetails = (id) => {
    const all = [...staff, ...customers];
    const found = all.find(u => String(u.id) === String(id));
    if (found) return found;
    if (String(id) === String(currentUser?.id)) return currentUser;
    return { name: `User ${id}`, id };
  };

  const getUserRoleTag = (id) => {
    if (String(contact.ownerId || contact.createdBy) === String(id)) return <span className="role-tag owner">Owner</span>;
    if ((contact.admins || []).includes(String(id))) return <span className="role-tag admin">Admin</span>;
    return <span className="role-tag member">Member</span>;
  };

  const filteredMembers = (contact.members || []).filter(mId => {
    const m = getMemberDetails(mId);
    return m.name?.toLowerCase().includes(searchMember.toLowerCase());
  });

  return (
    <div className="profile-panel" onClick={e => e.stopPropagation()}>
      <div className="profile-panel-header">
        <button className="icon-btn" onClick={onClose}><X size={20} /></button>
        <span>{isGroup ? 'Group Management' : 'Profile'}</span>
        {canManage && isGroup && !isEditing && (
          <button className="icon-btn" onClick={() => setIsEditing(true)}>
            <Edit3 size={18} />
          </button>
        )}
      </div>

      {isGroup && (
        <div className="profile-tabs">
          <button className={activeTab === 'overview' ? 'active' : ''} onClick={() => setActiveTab('overview')}>Overview</button>
          <button className={activeTab === 'members' ? 'active' : ''} onClick={() => setActiveTab('members')}>Members</button>
          {canManage && <button className={activeTab === 'settings' ? 'active' : ''} onClick={() => setActiveTab('settings')}>Settings</button>}
          {canManage && <button className={activeTab === 'moderation' ? 'active' : ''} onClick={() => setActiveTab('moderation')}>Moderation</button>}
        </div>
      )}

      <div className="profile-scroll-content">
        {activeTab === 'overview' && (
          <>
            <div className="profile-cover-modern" style={{ background: `linear-gradient(135deg, ${avatarColor}44 0%, ${avatarColor}11 100%)` }}>
              <div className="profile-avatar-xl">
                {isGroup ? (
                  contact.image ? (
                    <img
                      src={contact.image}
                      alt=""
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        borderRadius: '50%',
                        border: '2px solid rgba(255,255,255,0.1)'
                      }}
                    />
                  ) : <Users size={48} color="white" />
                ) : contact.profilePic ? (
                  <img
                    src={contact.profilePic}
                    alt=""
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      borderRadius: '50%',
                      border: '2px solid rgba(255,255,255,0.1)'
                    }}
                  />
                ) : initial(contact.name)}

                {isEditing && isGroup && (
                  <div className="avatar-edit-overlay" onClick={() => document.getElementById('group-image-upload-panel').click()}>
                    <Camera size={24} />
                    <input id="group-image-upload-panel" type="file" accept="image/*" hidden onChange={(e) => {
                      const file = e.target.files[0];
                      if (file) {
                        const reader = new FileReader();
                        reader.onload = r => updateGroup(contact.id, { image: r.target.result });
                        reader.readAsDataURL(file);
                      }
                    }} />
                  </div>
                )}
              </div>
              <h2 className="profile-name-large">{contact.name}</h2>
              <p className="profile-sub">{isGroup ? `${contact.members?.length} members` : (contact.role || 'User')}</p>
            </div>

            <div className="profile-body-content">
              {isGroup ? (
                <div className="profile-info-section">
                  <div className="section-title">Description</div>
                  <div className="section-text">{contact.description || 'No description provided.'}</div>
                </div>
              ) : (
                <>
                  {contact.phone && (
                    <div className="info-item-modern">
                      <Phone size={18} />
                      <div className="info-texts">
                        <span className="label">Phone</span>
                        <span className="value">{contact.phone}</span>
                      </div>
                    </div>
                  )}
                  {contact.email && (
                    <div className="info-item-modern">
                      <MessageSquare size={18} />
                      <div className="info-texts">
                        <span className="label">Email</span>
                        <span className="value">{contact.email}</span>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="profile-quick-actions">
                {isGroup ? (
                  <>
                    <button className="qa-btn" onClick={() => startGroupCall(contact.id, 'video')}>
                      <Video size={18} /> Video Call
                    </button>
                    <button className="qa-btn" onClick={() => startGroupCall(contact.id, 'audio')}>
                      <Phone size={18} /> Voice Call
                    </button>
                  </>
                ) : (
                  <>
                    <button className="qa-btn" onClick={() => initiateCall(contact, 'video')}>
                      <Video size={18} /> Video
                    </button>
                    <button className="qa-btn" onClick={() => initiateCall(contact, 'audio')}>
                      <Phone size={18} /> Call
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}

        {activeTab === 'members' && isGroup && (
          <div className="members-tab-content">

            {/* Search + Add */}
            <div className="members-toolbar">
              <div className="members-search-bar">
                <Search size={15} className="msb-icon" />
                <input
                  placeholder="Search members..."
                  value={searchMember}
                  onChange={e => setSearchMember(e.target.value)}
                  className="msb-input"
                />
              </div>
              {canManage && (
                <button className="add-members-btn" onClick={() => setShowAddMembers(true)}>
                  <Users size={15} />
                  <span>Add</span>
                </button>
              )}
            </div>

            <div className="members-count-label">
              {filteredMembers.length} member{filteredMembers.length !== 1 ? 's' : ''}
            </div>

            <div className="members-list-modern">
              {filteredMembers.map(mId => {
                const m = getMemberDetails(mId);
                const mIsAdmin = (contact.admins || []).includes(String(mId));
                const mIsOwner = String(contact.ownerId || contact.createdBy) === String(mId);
                const isYou = String(mId) === String(currentUser?.id);

                return (
                  <div key={mId} className="member-row">
                    <div className="mr-avatar" style={{ background: roleColor(m.role) }}>
                      {initial(m.name)}
                    </div>
                    <div className="mr-info">
                      <div className="mr-top">
                        <span className="mr-name">{m.name}{isYou ? ' (You)' : ''}</span>
                        {mIsOwner
                          ? <span className="badge-owner">Owner</span>
                          : mIsAdmin
                            ? <span className="badge-admin">Admin</span>
                            : <span className="badge-member">Member</span>
                        }
                      </div>
                      <span className="mr-sub">{m.role || 'Member'}</span>
                    </div>
                    {canManage && !isYou && !mIsOwner && (
                      <div className="mr-menu-wrap">
                        <button
                          className="mr-menu-btn"
                          onClick={() => setActiveMemberMenu(activeMemberMenu === mId ? null : mId)}
                        >
                          <MoreVertical size={16} />
                        </button>
                        {activeMemberMenu === mId && (
                          <div className="mr-dropdown" onClick={e => e.stopPropagation()}>
                            {mIsAdmin ? (
                              <button onClick={() => { demoteAdmin(contact.id, mId); setActiveMemberMenu(null); }}>
                                <ArrowLeft size={13} /> Demote
                              </button>
                            ) : (
                              <button onClick={() => { promoteMember(contact.id, mId); setActiveMemberMenu(null); }}>
                                <Shield size={13} /> Promote to Admin
                              </button>
                            )}
                            <button onClick={() => { moderateGroupMember(contact.id, mId, 'mute'); setActiveMemberMenu(null); }}>
                              <BellOff size={13} /> Mute
                            </button>
                            <button className="danger" onClick={() => { removeMemberFromGroup(contact.id, mId); setActiveMemberMenu(null); }}>
                              <Trash2 size={13} /> Remove
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'settings' && isGroup && (
          <div className="settings-tab-content">
            <div className="setting-group">
              <div className="sg-title">Privacy & Type</div>
              <div className="setting-row">
                <div className="setting-info">
                  <span className="s-label">Public Group</span>
                  <span className="s-desc">Anyone can find and join via link</span>
                </div>
                <input type="checkbox" checked={contact.settings?.isPublic} onChange={e => updateGroup(contact.id, { settings: { ...contact.settings, isPublic: e.target.checked } })} />
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <span className="s-label">Join Approval</span>
                  <span className="s-desc">Owner must approve new members</span>
                </div>
                <input type="checkbox" checked={contact.settings?.requireJoinApproval} onChange={e => updateGroup(contact.id, { settings: { ...contact.settings, requireJoinApproval: e.target.checked } })} />
              </div>
            </div>

            <div className="setting-group">
              <div className="sg-title">Content Controls</div>
              <div className="setting-row">
                <div className="setting-info">
                  <span className="s-label">Slow Mode</span>
                  <span className="s-desc">Delay between messages (seconds)</span>
                </div>
                <select value={contact.settings?.slowMode || 0} onChange={e => updateGroup(contact.id, { settings: { ...contact.settings, slowMode: parseInt(e.target.value) } })}>
                  <option value={0}>Off</option>
                  <option value={10}>10s</option>
                  <option value={30}>30s</option>
                  <option value={60}>1m</option>
                </select>
              </div>
              <div className="setting-row">
                <div className="setting-info">
                  <span className="s-label">Read-Only Mode</span>
                  <span className="s-desc">Only admins can post messages</span>
                </div>
                <input type="checkbox" checked={contact.settings?.readOnly} onChange={e => updateGroup(contact.id, { settings: { ...contact.settings, readOnly: e.target.checked } })} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'moderation' && isGroup && (
          <div className="moderation-tab-content">
            <div className="section-header">Restricted Users</div>
            <div className="restricted-list">
              {(contact.mutedUsers || []).map(id => (
                <div key={id} className="restricted-item">
                  <span>{getMemberDetails(id).name} (Muted)</span>
                  <button className="link-btn" onClick={() => moderateGroupMember(contact.id, id, 'unmute')}>Unmute</button>
                </div>
              ))}
              {(contact.bannedUsers || []).map(id => (
                <div key={id} className="restricted-item">
                  <span className="danger">{getMemberDetails(id).name} (Banned)</span>
                  <button className="link-btn" onClick={() => moderateGroupMember(contact.id, id, 'unban')}>Unban</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="profile-panel-footer">
        {isGroup ? (
          isOwner ? (
            <button className="footer-btn danger" onClick={() => { if (confirm('Delete Group?')) { deleteGroup(contact.id); onClose(); } }}>Delete Group</button>
          ) : (
            <button className="footer-btn danger" onClick={() => { if (confirm('Leave Group?')) { leaveGroup(contact.id); onClose(); } }}>Leave Group</button>
          )
        ) : (
          <button className="footer-btn danger" onClick={() => { if (confirm('Clear Chat?')) { clearMessages(contact.id); onClose(); } }}>Clear History</button>
        )}
      </div>

      {showAddMembers && (
        <div className="modal-overlay" style={{ zIndex: 1100 }}>
          <div className="modal-content-sm add-members-modal">
            <div className="ms-header">
              <div className="ms-header-top">
                <h3>Add Members</h3>
                <button className="ms-close-btn" onClick={() => setShowAddMembers(false)}><X size={20} /></button>
              </div>

              {/* Modal Search Bar */}
              <div className="ms-search-container">
                <Search size={16} className="ms-search-icon" />
                <input
                  type="text"
                  placeholder="Search contacts..."
                  value={addMemberSearch}
                  onChange={e => setAddMemberSearch(e.target.value)}
                  className="ms-search-input"
                />
              </div>
            </div>

            <div className="ms-body">
              {[...staff, ...customers]
                .filter(u => !contact.members?.includes(String(u.id)))
                .filter(u => u.name?.toLowerCase().includes(addMemberSearch.toLowerCase()))
                .map(u => (
                  <label key={u.id} className="ms-member-row">
                    <div className="ms-avatar" style={{ background: roleColor(u.role) }}>{initial(u.name)}</div>
                    <div className="ms-info">
                      <span className="ms-name">{u.name}</span>
                      <span className="ms-role">{u.role || 'Member'}</span>
                    </div>
                    <div className="ms-checkbox-wrap">
                      <input
                        type="checkbox"
                        checked={selectedToAdd.includes(String(u.id))}
                        onChange={e => setSelectedToAdd(prev => e.target.checked ? [...prev, String(u.id)] : prev.filter(id => id !== String(u.id)))}
                      />
                    </div>
                  </label>
                ))}
              {([...staff, ...customers].filter(u => !contact.members?.includes(String(u.id))).filter(u => u.name?.toLowerCase().includes(addMemberSearch.toLowerCase())).length === 0) && (
                <div className="ms-empty">No contacts found</div>
              )}
            </div>

            <div className="ms-footer">
              <button className="btn-secondary" onClick={() => setShowAddMembers(false)}>Cancel</button>
              <button
                className={`btn-primary ${selectedToAdd.length > 0 ? 'active' : 'disabled'}`}
                disabled={selectedToAdd.length === 0}
                onClick={() => { addMembersToGroup(contact.id, selectedToAdd); setShowAddMembers(false); setSelectedToAdd([]); }}
              >
                Add {selectedToAdd.length > 0 ? `(${selectedToAdd.length})` : ''}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ── Media Fullscreen Viewer (Premium Image Lightbox) ─────────────────────
const MediaFullscreenViewer = ({ media, onClose }) => {
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  if (!media) return null;

  const handleZoomIn = (e) => { e.stopPropagation(); setZoom(prev => Math.min(prev + 0.5, 4)); };
  const handleZoomOut = (e) => { e.stopPropagation(); setZoom(prev => Math.max(prev - 0.5, 1)); };
  const resetZoom = (e) => { e.stopPropagation(); setZoom(1); setPosition({ x: 0, y: 0 }); };

  const handleMouseDown = (e) => {
    if (zoom <= 1) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    const newX = e.clientX - dragStart.x;
    const newY = e.clientY - dragStart.y;
    setPosition({ x: newX, y: newY });
  };

  const handleMouseUp = () => setIsDragging(false);

  return (
    <div className="premium-lightbox" onClick={onClose} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp}>
      <div className="lightbox-backdrop-blur" />
      <div className="lightbox-controls-top">
        <div className="zoom-controls">
          <button className="lb-icon-btn" onClick={handleZoomIn} title="Zoom In"><Maximize size={20} /></button>
          <button className="lb-icon-btn" onClick={handleZoomOut} title="Zoom Out"><Clock size={20} style={{ transform: 'rotate(45deg)' }} /></button>
          <button className="lb-icon-btn" onClick={resetZoom} title="Reset">Actual Size</button>
        </div>
        <button className="lightbox-close-btn-minimal" onClick={onClose}>
          <X size={28} />
        </button>
      </div>

      <div
        className="lightbox-main-content"
        onClick={e => e.stopPropagation()}
        onMouseDown={handleMouseDown}
        style={{ cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default' }}
      >
        <img
          src={media.url}
          alt={media.name || 'Fullscreen Media'}
          className="lightbox-img-premium"
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${zoom})`,
            transition: isDragging ? 'none' : 'transform 0.3s cubic-bezier(0.2, 0, 0.2, 1)'
          }}
          draggable="false"
        />

        <div className="lightbox-premium-footer">
          <div className="lightbox-meta">
            <span className="lb-filename">{media.name || 'Image'}</span>
          </div>
          <div className="lightbox-action-row">
            <a href={media.url} download={media.name || 'image.jpg'} className="lb-btn-action" onClick={e => e.stopPropagation()}>
              <Download size={20} />
              <span>Save to Device</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
const WaveformVisualizer = ({ analyser, isRecording, isPaused }) => {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!isRecording || !analyser || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    let animationId;
    const draw = () => {
      if (!isRecording) return;
      animationId = requestAnimationFrame(draw);

      if (!isPaused) {
        analyser.getByteFrequencyData(dataArray);
      }

      const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
      gradient.addColorStop(0, '#6366f1');
      gradient.addColorStop(0.5, '#8b5cf6');
      gradient.addColorStop(1, '#ec4899');

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const barCount = 28;
      const gap = 2;
      const barWidth = Math.max(2, (canvas.width - gap * (barCount - 1)) / barCount);
      let x = 0;

      for (let i = 0; i < barCount; i++) {
        const index = Math.floor((i / barCount) * bufferLength);
        const val = isPaused ? 24 : Math.max(18, dataArray[index]);
        const barHeight = Math.max(4, (val / 255) * (canvas.height - 4));

        ctx.fillStyle = isPaused ? 'rgba(148, 163, 184, 0.55)' : gradient;
        const y = (canvas.height - barHeight) / 2;

        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(x, y, barWidth, barHeight, 2);
        } else {
          ctx.rect(x, y, barWidth, barHeight);
        }
        ctx.fill();

        x += barWidth + gap;
      }
    };

    draw();
    return () => cancelAnimationFrame(animationId);
  }, [isRecording, isPaused, analyser]);

  return (
    <canvas
      ref={canvasRef}
      width={140}
      height={28}
      className="recording-canvas"
    />
  );
};

// ── Compact Voice Recording Bar ────────────────────────────────────────────
const RecordingOverlay = ({
  isRecording,
  isPaused,
  canPause,
  time,
  onCancel,
  onTogglePause,
  analyser,
  onStop
}) => {
  const formatTime = (s) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className={`rec-compact-bar ${isRecording ? 'active' : ''} ${isPaused ? 'paused' : ''}`}>
      <button
        type="button"
        className="rec-ctrl-btn danger"
        onClick={onCancel}
        title="Cancel & Delete Recording"
        aria-label="Cancel recording"
      >
        <Trash2 size={16} />
      </button>

      <div className="rec-status-pill">
        <span className={`rec-pulse-dot ${isPaused ? 'paused' : ''}`} />
        <span className="rec-timer-text">{formatTime(time)}</span>
      </div>

      <div className="rec-wave-box">
        <WaveformVisualizer analyser={analyser} isRecording={isRecording} isPaused={isPaused} />
      </div>

      <div className="rec-controls-right">
        {canPause && (
          <button
            type="button"
            className="rec-ctrl-btn neutral"
            onClick={onTogglePause}
            title={isPaused ? 'Resume Recording' : 'Pause Recording'}
            aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
          >
            {isPaused ? <Play size={15} /> : <Pause size={15} />}
          </button>
        )}
        <button
          type="button"
          className="rec-ctrl-btn neutral"
          onClick={() => onStop(false)}
          title="Stop & Preview"
          aria-label="Stop and preview recording"
        >
          <Square size={13} fill="currentColor" />
        </button>
        <button
          type="button"
          className="rec-ctrl-btn send"
          onClick={() => onStop(true)}
          title="Send Voice Message"
          aria-label="Send voice message"
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  );
};

// ── Compact Voice Preview Bar (Before Sending) ─────────────────────────────
const VoicePreviewBar = ({ preview, onDelete, onSend }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const audioRef = useRef(null);

  useEffect(() => {
    const audio = new Audio(preview.url);
    audioRef.current = audio;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
    };
  }, [preview.url]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const formatTime = (s) => {
    const sec = Math.max(0, Math.round(s || 0));
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  const bars = useMemo(() => {
    const src = Array.isArray(preview.waveform) && preview.waveform.length ? preview.waveform : [];
    const target = 24;
    if (!src.length) return Array.from({ length: target }, () => 10);
    const step = Math.max(1, Math.floor(src.length / target));
    return Array.from({ length: target }, (_, i) => src[Math.min(src.length - 1, i * step)] || 8);
  }, [preview.waveform]);

  const totalDur = preview.duration || 1;
  const progressRatio = Math.min(1, currentTime / totalDur);

  return (
    <div className="rec-compact-bar preview">
      <button
        type="button"
        className="rec-ctrl-btn danger"
        onClick={onDelete}
        title="Delete Recording"
        aria-label="Delete recording"
      >
        <Trash2 size={16} />
      </button>

      <button
        type="button"
        className="rec-ctrl-btn play"
        onClick={togglePlay}
        title={isPlaying ? 'Pause Preview' : 'Play Preview'}
        aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
      >
        {isPlaying ? <Pause size={15} /> : <Play size={15} />}
      </button>

      <div className="rec-preview-wave" aria-hidden="true">
        {bars.map((val, idx) => {
          const active = idx / bars.length <= progressRatio;
          const height = Math.max(22, Math.min(100, (val / 25) * 100));
          return (
            <span
              key={idx}
              className={`rec-preview-bar ${active ? 'played' : ''}`}
              style={{ height: `${height}%` }}
            />
          );
        })}
      </div>

      <span className="rec-timer-text">
        {isPlaying ? formatTime(currentTime) : formatTime(preview.duration)}
      </span>

      <button
        type="button"
        className="rec-ctrl-btn send"
        onClick={onSend}
        title="Send Voice Message"
        aria-label="Send voice message"
      >
        <Send size={16} />
      </button>
    </div>
  );
};

// ── Phone Confirm Modal ───────────────────────────────────────────────────────
const PhoneConfirmModal = ({ contact, onClose }) => {
  if (!contact) return null;
  const color = roleColor(contact.role);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="phone-confirm-modal" onClick={e => e.stopPropagation()}>
        <button className="modal-close-x" onClick={onClose}><X size={20} /></button>
        <div className="pcm-avatar" style={{ background: `linear-gradient(135deg, ${color}, ${color}88)` }}>
          {initial(contact.name)}
        </div>
        <h3>{contact.name}</h3>
        {contact.role && <span className="pcm-role" style={{ background: color }}>{contact.role}</span>}
        <p className="pcm-label">Phone Number</p>
        <div className="pcm-phone">{contact.phone || 'No phone number stored'}</div>
        {contact.phone ? (
          <a href={`tel:${contact.phone}`} className="pcm-dial-btn" onClick={onClose}>
            <Phone size={20} />
            Dial {contact.phone}
          </a>
        ) : (
          <div className="pcm-no-phone">No phone number available for this contact.</div>
        )}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
const Messaging = () => {
  const {
    staff, customers, messages, groups, sendMessage, markMessagesRead, vehicles,
    setTypingSignal, typingStatus, userPresence, activeChatContact,
    setActiveChatContact, t, formatDate, formatTime, blockedUsers, blockUser,
    unblockUser, privacySettings, setPrivacySettings, deleteMessage, editMessage,
    reactToMessage, initiateCall, acceptCall, endCall, callState, activeCall,
    createGroup, updateGroup, addMembersToGroup, removeMemberFromGroup, promoteMember, demoteAdmin,
    leaveGroup, deleteGroup, pinMessage, unpinMessage, moderateGroupMember,
    startGroupCall, joinGroupCall, leaveGroupCall,
    isChatOpen, setIsChatOpen, clearMessages, isSyncing, isInitialLoadComplete,
    repairs, garageUsers, loadMessagesForContact
  } = useAppContext();

  const { currentUser } = useAuth();
  const navigate = useNavigate();

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [messageInput, setMessageInput] = useState('');
  const [isMobileListOpen, setIsMobileListOpen] = useState(true);
  const [replyTo, setReplyTo] = useState(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [activeMenuMessage, setActiveMenuMessage] = useState(null);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const [profilePanelTab, setProfilePanelTab] = useState('overview');
  const [showPhoneConfirm, setShowPhoneConfirm] = useState(false);
  const [selectedGroupMembers, setSelectedGroupMembers] = useState([]);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupImage, setGroupImage] = useState(null);
  const [fullScreenMedia, setFullScreenMedia] = useState(null); // { type, url, name }

  // ── Voice Recording State ──
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [recorder, setRecorder] = useState(null);
  const [voicePreview, setVoicePreview] = useState(null); // { blob, url, waveform, duration }
  const recInterval = useRef(null);
  const timerInterval = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const autoSendRef = useRef(false);
  const recorderRef = useRef(null);
  const recordingStartRef = useRef(0);
  const accumulatedMsRef = useRef(0);
  const isPausedRef = useRef(false);
  const recordingTimeRef = useRef(0); // Use ref to avoid closure bugs with state
  const waveformDataRef = useRef([]);

  useEffect(() => {
    return () => {
      if (recInterval.current) clearInterval(recInterval.current);
      if (timerInterval.current) clearInterval(timerInterval.current);
      if (audioContextRef.current) audioContextRef.current.close();
    };
  }, []);

  const startRecording = async () => {
    if (isRecording) return;
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMediaError("Voice recording is not supported in this browser.");
      return;
    }
    try {
      if (navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({ name: 'microphone' });
          if (perm.state === 'denied') {
            setMediaError("Microphone permission is blocked. Please allow microphone access in your browser settings.");
            return;
          }
        } catch {
          // Some browsers (Safari/Firefox) don't support querying 'microphone'
        }
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const mimeType = candidates.find(t => MediaRecorder.isTypeSupported(t)) || '';
      const mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks = [];

      // Setup Visualizer (optional, non-fatal if AudioContext fails)
      try {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const analyser = audioContext.createAnalyser();
        const source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);
        analyser.fftSize = 64;
        audioContextRef.current = audioContext;
        analyserRef.current = analyser;
      } catch (ctxErr) {
        console.warn("AudioContext visualizer unavailable", ctxErr);
      }

      mediaRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        const runningMs = isPausedRef.current ? 0 : (Date.now() - (recordingStartRef.current || Date.now()));
        const elapsedMs = accumulatedMsRef.current + runningMs;
        const duration = Math.max(1, Math.round(elapsedMs / 1000));

        // Discard only if empty or accidental tap (< 300ms)
        if (chunks.length === 0 || (elapsedMs < 300 && !autoSendRef.current)) {
          console.warn("Recording too short or empty, discarding");
          cleanupRecording(stream);
          return;
        }

        const recordedType = chunks[0]?.type || mediaRecorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: recordedType });
        const url = URL.createObjectURL(blob);

        // Finalize waveform from collected data
        let waveform = Array.from({ length: 40 }, () => Math.floor(Math.random() * 15 + 5));
        if (waveformDataRef.current.length > 0) {
          const bucketSize = Math.max(1, Math.floor(waveformDataRef.current.length / 40));
          waveform = [];
          for (let i = 0; i < waveformDataRef.current.length; i += bucketSize) {
            const bucket = waveformDataRef.current.slice(i, i + bucketSize);
            const avg = bucket.reduce((a, b) => a + b, 0) / bucket.length;
            waveform.push(Math.max(5, Math.min(25, Math.floor(avg / 4))));
          }
          // Ensure exactly 40 bars for consistent UI
          while (waveform.length < 40) waveform.push(5);
          waveform = waveform.slice(0, 40);
        }

        const preview = { blob, url, waveform, duration };

        if (autoSendRef.current) {
          await sendVoiceMessage(preview);
        } else {
          setVoicePreview(preview);
        }

        cleanupRecording(stream);
      };

      recordingStartRef.current = Date.now();
      accumulatedMsRef.current = 0;
      isPausedRef.current = false;
      recorderRef.current = mediaRecorder;
      mediaRecorder.start(200); // Collect data every 200ms
      setRecorder(mediaRecorder);
      setIsRecording(true);
      setIsPaused(false);
      setRecordingTime(0);
      recordingTimeRef.current = 0;
      waveformDataRef.current = [];

      timerInterval.current = setInterval(() => {
        if (isPausedRef.current) return;
        setRecordingTime(prev => {
          const next = prev + 1;
          recordingTimeRef.current = next;
          return next;
        });
      }, 1000);

      recInterval.current = setInterval(() => {
        if (isPausedRef.current) return;
        if (analyserRef.current) {
          const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
          analyserRef.current.getByteFrequencyData(dataArray);
          const volume = Array.from(dataArray).reduce((a, b) => a + b, 0) / dataArray.length;
          waveformDataRef.current.push(volume);
        }
      }, 100);

    } catch (err) {
      console.error("Mic access denied", err);
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMediaError("Microphone access denied. Please allow microphone permissions in your browser.");
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setMediaError("No microphone found. Please connect a microphone and try again.");
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setMediaError("Microphone is currently in use by another app.");
      } else if (name === 'SecurityError') {
        setMediaError("Microphone requires a secure HTTPS connection.");
      } else {
        setMediaError("Could not access microphone. Please check your device permissions.");
      }
    }
  };

  const cleanupRecording = (stream) => {
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => { });
    }
    recorderRef.current = null;
    setRecorder(null);
    setIsRecording(false);
    setIsPaused(false);
    isPausedRef.current = false;
    accumulatedMsRef.current = 0;
    autoSendRef.current = false;
    clearInterval(timerInterval.current);
    clearInterval(recInterval.current);
  };

  const togglePauseRecording = () => {
    const activeRec = recorderRef.current || recorder;
    if (!activeRec || typeof activeRec.pause !== 'function') return;
    try {
      if (activeRec.state === 'recording') {
        activeRec.pause();
        accumulatedMsRef.current += Date.now() - (recordingStartRef.current || Date.now());
        isPausedRef.current = true;
        setIsPaused(true);
      } else if (activeRec.state === 'paused') {
        activeRec.resume();
        recordingStartRef.current = Date.now();
        isPausedRef.current = false;
        setIsPaused(false);
      }
    } catch (e) {
      console.warn('Pause/resume not supported:', e);
    }
  };

  const stopRecording = (autoSend = false) => {
    const activeRec = recorderRef.current || recorder;
    if (activeRec && activeRec.state !== 'inactive') {
      autoSendRef.current = autoSend;
      activeRec.stop();
    }
  };

  const cancelRecording = () => {
    const activeRec = recorderRef.current || recorder;
    if (activeRec) {
      autoSendRef.current = false;
      accumulatedMsRef.current = 0;
      recordingStartRef.current = Date.now() + 10000; // force discard onstop
      if (activeRec.state !== 'inactive') activeRec.stop();
      recorderRef.current = null;
      setRecorder(null);
      setIsRecording(false);
      setIsPaused(false);
      isPausedRef.current = false;
      setVoicePreview(null);
      clearInterval(timerInterval.current);
      clearInterval(recInterval.current);
    }
  };

  const sendVoiceMessage = async (previewOverride = null) => {
    const preview = previewOverride || voicePreview;
    if (!preview || !activeChatContact) return;

    if (preview.blob.size < 100) {
      setMediaError("Recording was too short or silent. Please try again.");
      if (!previewOverride) setVoicePreview(null);
      return;
    }

    const msgId = 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    setIsUploading(true);
    setMediaError(null);

    try {
      const mime = preview.blob.type || '';
      const ext = mime.includes('mp4') || mime.includes('m4a') ? 'm4a'
        : mime.includes('ogg') ? 'ogg'
        : 'webm';
      const voiceFileName = `voice_message.${ext}`;
      const meta = {
        waveform: preview.waveform,
        duration: preview.duration,
        fileBlob: preview.blob,
        onProgress: (pct) => setUploadProgress(prev => ({ ...prev, [msgId]: pct }))
      };

      pendingMediaRef.current.set(msgId, {
        recipientId: activeChatContact.id,
        previewUrl: preview.url,
        type: 'audio',
        fileName: voiceFileName,
        replyToId: replyTo?.id,
        thumbnail: null,
        metadata: { waveform: preview.waveform, duration: preview.duration, fileBlob: preview.blob }
      });

      if (!previewOverride) setVoicePreview(null);

      const ok = await sendMessage(
        activeChatContact.id,
        preview.url,
        'audio',
        voiceFileName,
        replyTo?.id,
        msgId,
        null,
        'sent',
        meta
      );

      if (ok) pendingMediaRef.current.delete(msgId);
      setReplyTo(null);
      setIsUploading(false);
      setUploadProgress(prev => { const n = { ...prev }; delete n[msgId]; return n; });
    } catch (err) {
      console.error("Voice upload failed", err);
      setMediaError("Voice message upload failed. Tap Retry on the message.");
      setIsUploading(false);
    }
  };

  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const groupImageInputRef = useRef(null);
  const messageRefs = useRef({});

  // ── Contacts ─────────────────────────────────────────────────────────────
  // O(M) lookup map for last message time per user/group ID to avoid O(N*M) array filter/sort
  const lastMessageMap = useMemo(() => {
    const map = {};
    if (!Array.isArray(messages)) return map;
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m || !m.time) continue;
      const t = new Date(m.time).getTime();
      if (m.recipientId) {
        map[m.recipientId] = Math.max(map[m.recipientId] || 0, t);
      }
      if (m.senderId) {
        map[m.senderId] = Math.max(map[m.senderId] || 0, t);
      }
    }
    return map;
  }, [messages]);

  // ── Contacts ─────────────────────────────────────────────────────────────
  const allContacts = useMemo(() => {
    // 1. Build staff/user list from garageUsers (backend API — cross-device visible)
    const apiUsers = (garageUsers && garageUsers.length > 0) ? garageUsers : [];
    const localStaff = (staff || []).filter(s => String(s.id) !== String(currentUser?.id));

    // Merge: prefer API data, fill in any local-only staff not yet in API response
    const apiIds = new Set(apiUsers.map(u => String(u.id)));
    const staffFallback = localStaff
      .filter(s => !apiIds.has(String(s.id)) && s.role !== 'coder')
      .map(s => ({ ...s, type: 'staff' }));

    const normalizedApiUsers = apiUsers
      .filter(u => u.role !== 'coder')
      .map(u => ({
        ...u,
        type: u.role === 'customer' ? 'customer' : 'staff'
      }));

    // 2. Customers from AppContext state
    const customerIds = new Set(normalizedApiUsers.map(u => String(u.id)));
    const extraCustomers = (customers || [])
      .filter(c => !customerIds.has(String(c.id)))
      .map(c => ({ ...c, type: 'customer' }));

    // 3. Groups
    const groupList = (groups || []).map(g => ({ ...g, type: 'group' }));

    // 4. Merge all (any user in the garage can view and message any other user in the garage)
    const merged = [...groupList, ...normalizedApiUsers, ...staffFallback, ...extraCustomers];

    // 5. Enrich with saved local account profile photos & attach lastMessageTime
    let savedAccounts = [];
    let savedPicsMap = {};
    try {
      savedAccounts = JSON.parse(localStorage.getItem('garage_accounts') || '[]');
    } catch {
      savedAccounts = [];
    }
    try {
      savedPicsMap = JSON.parse(localStorage.getItem('garage_profile_pics') || '{}');
    } catch {
      savedPicsMap = {};
    }

    return merged.map(c => {
      const savedAcc = savedAccounts.find(a => String(a.id) === String(c.id));
      const resolvedPic =
        (String(c.id) === String(currentUser?.id)
          ? (currentUser?.profilePic || currentUser?.profilePics?.[0])
          : null) ||
        savedPicsMap[String(c.id)] ||
        savedAcc?.profilePic ||
        savedAcc?.profilePics?.[0] ||
        c.profilePic ||
        c.profilePics?.[0] ||
        null;

      return {
        ...c,
        profilePic: c.type === 'group' ? c.profilePic : resolvedPic,
        lastMessageTime: lastMessageMap[c.id] || 0
      };
    }).sort((a, b) => {
      if (b.lastMessageTime !== a.lastMessageTime) return b.lastMessageTime - a.lastMessageTime;
      return (a.name || '').localeCompare(b.name || '');
    }).filter(c => {
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      if ((c.name || c.username || '').toLowerCase().includes(term)) return true;
      if (c.phone && c.phone.toLowerCase().includes(term)) return true;
      if (c.email && c.email.toLowerCase().includes(term)) return true;
      if (c.type === 'customer') {
        const plates = (c.vehiclePlates || []);
        if (plates.some(p => p && p.toLowerCase().includes(term))) return true;
        const custVehicles = (vehicles || []).filter(v => String(v.customerId) === String(c.id));
        if (custVehicles.some(v => (v.plateNumber || v.plate || '').toLowerCase().includes(term))) return true;
      }
      return false;
    });
  }, [garageUsers, staff, customers, groups, repairs, vehicles, currentUser?.id, currentUser?.role, currentUser?.profilePic, currentUser?.profilePics, searchTerm, lastMessageMap]);

  const filteredContacts = useMemo(() => {
    if (roleFilter === 'all') return allContacts;
    if (roleFilter === 'group') return allContacts.filter(c => c.type === 'group');
    if (roleFilter === 'admin') return allContacts.filter(c => c.role === 'admin' || c.role === 'manager' || c.role === 'coder');
    if (roleFilter === 'staff') return allContacts.filter(c => c.type === 'staff' && c.role !== 'admin' && c.role !== 'manager' && c.role !== 'coder');
    if (roleFilter === 'customer') return allContacts.filter(c => c.type === 'customer');
    return allContacts;
  }, [allContacts, roleFilter]);

  const activeMessages = useMemo(() => {
    if (!activeChatContact) return [];
    const myId = String(currentUser?.id || '');
    const contactId = String(activeChatContact.id || '');
    if (activeChatContact.type === 'group') {
      return messages.filter(m => String(m.recipientId) === contactId);
    }
    return messages.filter(m =>
      (String(m.senderId) === myId && String(m.recipientId) === contactId) ||
      (String(m.senderId) === contactId && String(m.recipientId) === myId)
    );
  }, [messages, activeChatContact, currentUser?.id]);

  useEffect(() => {
    setIsChatOpen(true);
    return () => setIsChatOpen(false);
  }, [setIsChatOpen]);

  // Load message history from backend when switching conversations or after WS reconnect
  useEffect(() => {
    if (!activeChatContact || activeChatContact.isGroup) return;
    loadMessagesForContact(activeChatContact.id, 1).catch(() => {});

    const handleWsReconnected = () => {
      loadMessagesForContact(activeChatContact.id, 1).catch(() => {});
    };
    window.addEventListener('garage:ws_reconnected', handleWsReconnected);
    return () => window.removeEventListener('garage:ws_reconnected', handleWsReconnected);
  }, [activeChatContact?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeChatContact) return;
    const hasUnread = messages.some(m =>
      String(m.senderId) === String(activeChatContact.id) &&
      String(m.recipientId) === String(currentUser?.id) &&
      !m.read && m.status !== 'read' && m.status !== 'seen'
    );
    if (hasUnread) {
      markMessagesRead(activeChatContact.id);
    }
  }, [activeChatContact, messages, currentUser?.id, markMessagesRead]);

  useEffect(() => {
    if (activeChatContact && scrollRef.current) {
      const scrollContainer = scrollRef.current;
      // Instant scroll
      scrollContainer.scrollTop = scrollContainer.scrollHeight;

      // Secondary checks to handle dynamic content like images loading
      const timer = setTimeout(() => {
        if (scrollContainer) {
          scrollContainer.scrollTop = scrollContainer.scrollHeight;
        }
      }, 50);

      const heavyTimer = setTimeout(() => {
        if (scrollContainer) {
          scrollContainer.scrollTop = scrollContainer.scrollHeight;
        }
      }, 250);

      return () => {
        clearTimeout(timer);
        clearTimeout(heavyTimer);
      };
    }
  }, [activeChatContact?.id, activeMessages.length]);

  const getUnreadCount = (contactId) =>
    messages.filter(m =>
      String(m.senderId) === String(contactId) &&
      String(m.recipientId) === String(currentUser?.id) &&
      !m.read && m.status !== 'read' && m.status !== 'seen'
    ).length;

  const getLastMessage = (contactId) => {
    const myId = String(currentUser?.id || '');
    const cId = String(contactId);
    const ms = messages.filter(m =>
      (String(m.senderId) === myId && String(m.recipientId) === cId) ||
      (String(m.senderId) === cId && String(m.recipientId) === myId)
    );
    return ms[ms.length - 1];
  };

  const lastMsgPreview = (msg) => {
    if (!msg) return 'No messages yet';
    if (msg.type === 'image') return '📷 Photo';
    if (msg.type === 'video') return '🎬 Video';
    if (msg.type === 'file') return `📎 ${msg.fileName || 'File'}`;
    if (msg.type === 'audio') return '🎤 Voice Message';
    return msg.text?.substring(0, 40) || '';
  };

  const handleSend = (e) => {
    e.preventDefault();
    if (!messageInput.trim() || !activeChatContact) return;
    sendMessage(activeChatContact.id, messageInput, 'text', null, replyTo?.id);
    setMessageInput('');
    setReplyTo(null);
    setTypingSignal(activeChatContact.id, false);
  };

  const [uploadProgress, setUploadProgress] = useState({}); // msgId -> progress
  const [failedUploads, setFailedUploads] = useState([]); // Array of msgIds
  const [mediaError, setMediaError] = useState(null);
  const pendingMediaRef = useRef(new Map());

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file || !activeChatContact) return;

    const MAX_BYTES = 50 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      setMediaError(`"${file.name}" is larger than the 50 MB limit.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const msgId = 'msg_' + Date.now() + Math.random().toString(36).substr(2, 5);
    setIsUploading(true);
    setMediaError(null);
    setUploadProgress(prev => ({ ...prev, [msgId]: 0 }));

    let type = 'file';
    if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|bmp|heic|heif)$/i.test(file.name)) type = 'image';
    else if (file.type.startsWith('video/') || /\.(mp4|m4v|mov|avi|webm|mkv|3gp)$/i.test(file.name)) type = 'video';
    else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|opus)$/i.test(file.name)) type = 'audio';

    try {
      const previewUrl = URL.createObjectURL(file);

      let thumbnail = null;
      if (type === 'video') {
        thumbnail = await Promise.race([
          generateVideoThumbnail(file),
          new Promise(resolve => setTimeout(() => resolve(null), 600))
        ]);
      }

      pendingMediaRef.current.set(msgId, {
        recipientId: activeChatContact.id,
        previewUrl,
        type,
        fileName: file.name,
        replyToId: replyTo?.id,
        thumbnail,
        metadata: { fileBlob: file }
      });

      const ok = await sendMessage(
        activeChatContact.id,
        previewUrl,
        type,
        file.name,
        replyTo?.id,
        msgId,
        thumbnail,
        'uploading',
        {
          fileBlob: file,
          onProgress: (pct) => setUploadProgress(prev => ({ ...prev, [msgId]: pct }))
        }
      );

      if (ok) {
        pendingMediaRef.current.delete(msgId);
        setTimeout(() => URL.revokeObjectURL(previewUrl), 2000);
      } else {
        setFailedUploads(prev => prev.includes(msgId) ? prev : [...prev, msgId]);
        setMediaError(`Failed to upload "${file.name}". Tap Retry to try again.`);
      }

      setIsUploading(false);
      setReplyTo(null);
      setUploadProgress(prev => { const n = { ...prev }; delete n[msgId]; return n; });
      if (fileInputRef.current) fileInputRef.current.value = '';

    } catch (err) {
      console.error("Upload failed", err);
      setIsUploading(false);
      setFailedUploads(prev => [...prev, msgId]);
      setMediaError(err?.message || "Failed to upload file. Please try again.");
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRetryUpload = async (msgId) => {
    const cached = pendingMediaRef.current.get(msgId);
    if (!cached) {
      setMediaError("Please re-select the file to retry.");
      setFailedUploads(prev => prev.filter(id => id !== msgId));
      if (fileInputRef.current) fileInputRef.current.click();
      return;
    }

    setMediaError(null);
    setFailedUploads(prev => prev.filter(id => id !== msgId));
    setUploadProgress(prev => ({ ...prev, [msgId]: 0 }));

    const ok = await sendMessage(
      cached.recipientId,
      cached.previewUrl,
      cached.type,
      cached.fileName,
      cached.replyToId,
      msgId,
      cached.thumbnail,
      'uploading',
      {
        ...cached.metadata,
        onProgress: (pct) => setUploadProgress(prev => ({ ...prev, [msgId]: pct }))
      }
    );

    if (ok) {
      pendingMediaRef.current.delete(msgId);
    } else {
      setFailedUploads(prev => prev.includes(msgId) ? prev : [...prev, msgId]);
      setMediaError("Retry failed. Please check your connection.");
    }
    setUploadProgress(prev => { const n = { ...prev }; delete n[msgId]; return n; });
  };

  const scrollToMessage = (msgId) => {
    const el = messageRefs.current[msgId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('highlight-flash');
      setTimeout(() => el.classList.remove('highlight-flash'), 2000);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) handleSend(e);
  };

  const handleInputChange = (e) => {
    setMessageInput(e.target.value);
    if (activeChatContact && activeChatContact.type !== 'group')
      setTypingSignal(activeChatContact.id, e.target.value.length > 0);
  };

  const addEmoji = (emoji) => {
    setMessageInput(prev => prev + emoji);
    setShowEmojiPicker(false);
  };

  const EMOJIS = ['😀', '😂', '😍', '🥰', '😎', '🤔', '👍', '❤️', '🔥', '🎉', '😢', '🙏'];

  // ── Render ────────────────────────────────────────────────────────────────
  if (isSyncing && !isInitialLoadComplete) {
    return <SkeletonMessaging />;
  }

  return (
    <div className={`messaging-container ${isRecording ? 'is-recording' : ''}`} onClick={() => { setActiveMenuMessage(null); setShowChatMenu(false); setShowEmojiPicker(false); }}>

      {/* ── Sidebar ─────────────────────────────────────────────── */}
      <div className={`messaging-sidebar ${activeChatContact ? 'mobile-hidden' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-title-row">
            <h2>Chats</h2>
          </div>
          <div className="search-wrapper">
            <input type="text" placeholder="Search conversations..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
          </div>
        </div>


        <div className="role-filters">
          {[['all', 'All'], ['group', 'Groups'], ['admin', 'Admin / Manager'], ['staff', 'Staff'], ['customer', 'Client']].map(([v, l]) => (
            <button key={v} className={roleFilter === v ? 'active' : ''} onClick={() => setRoleFilter(v)}>{l}</button>
          ))}
          <button className="create-group-chip" onClick={() => setShowGroupModal(true)}>
            <Users size={16} />
            <span>New Group</span>
          </button>
        </div>

        <div className="contacts-list">
          {filteredContacts.length === 0 ? (
            <div className="empty-contacts">
              <MessageSquare size={32} />
              <p>No conversations found</p>
            </div>
          ) : filteredContacts.map(contact => {
            const lastMsg = getLastMessage(contact.id);
            const unread = getUnreadCount(contact.id);
            const isTyping = typingStatus[contact.id]?.isTyping;
            const online = userPresence[contact.id]?.online;
            const color = roleColor(contact.role);

            return (
              <div
                key={contact.id}
                className={`contact-item ${activeChatContact?.id === contact.id ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''} ${blockedUsers.includes(String(contact.id)) ? 'contact-blocked' : ''}`}
                onClick={() => { setActiveChatContact(contact); setIsMobileListOpen(false); setShowProfilePanel(false); }}
              >
                <div className="contact-avatar-wrapper" onClick={(e) => { e.stopPropagation(); navigate(`/profile/${contact.id}`); }}>
                  <div className="contact-avatar" style={{ background: (contact.type === 'group' ? contact.image : contact.profilePic) ? 'none' : `linear-gradient(135deg, ${color}, ${color}88)` }}>
                    {contact.type === 'group' ? (
                      contact.image ? (
                        <img src={contact.image} alt="" className="avatar-img-small" />
                      ) : <Users size={20} color="white" />
                    ) : contact.profilePic ? (
                      <img src={contact.profilePic} alt="" className="avatar-img-small" />
                    ) : (
                      <span style={{ color: 'white' }}>{initial(contact.name)}</span>
                    )}
                  </div>
                  {online && !blockedUsers.includes(String(contact.id)) && <div className="online-dot" />}
                  {blockedUsers.includes(String(contact.id)) && <div className="blocked-mini-dot"><Shield size={8} /></div>}
                </div>
                <div className="contact-info">
                  <div className="contact-name-row">
                    <span className="contact-name">{contact.name || contact.username}</span>
                    {lastMsg && <span className="last-time">{formatTime(lastMsg.time)}</span>}
                  </div>
                  <div className="contact-message-row">
                    <span className={`last-message ${isTyping ? 'typing' : ''}`}>
                      {blockedUsers.includes(String(contact.id))
                        ? <span style={{ color: '#ef4444' }}>🚫 Blocked</span>
                        : isTyping ? '✍️ typing...' : lastMsgPreview(lastMsg)
                      }
                    </span>
                    {unread > 0 && !blockedUsers.includes(String(contact.id)) && <span className="unread-badge">{unread}</span>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Main Chat ───────────────────────────────────────────── */}
      <div className={`messaging-main ${!activeChatContact ? 'no-chat' : ''}`}>
        {activeChatContact ? (
          <>
            {/* Chat Header */}
            <div className="chat-header">
              <button className="back-btn icon-btn" onClick={() => { setActiveChatContact(null); setShowProfilePanel(false); }}>
                <ArrowLeft size={22} />
              </button>
              <div className="chat-contact-info" onClick={() => navigate(`/profile/${activeChatContact.id}`)} style={{ cursor: 'pointer' }}>
                <div className="compact-avatar" style={{ background: (activeChatContact.type === 'group' ? activeChatContact.image : activeChatContact.profilePic) ? 'none' : `linear-gradient(135deg, ${roleColor(activeChatContact.role)}, ${roleColor(activeChatContact.role)}88)` }}>
                  {activeChatContact.type === 'group' ? (
                    activeChatContact.image ? (
                      <img src={activeChatContact.image} alt="" className="avatar-img-small" />
                    ) : <Users size={16} color="white" />
                  ) : activeChatContact.profilePic ? (
                    <img src={activeChatContact.profilePic} alt="" className="avatar-img-small" />
                  ) : (
                    <span style={{ color: 'white' }}>{initial(activeChatContact.name)}</span>
                  )}
                </div>
                <div>
                  <div className="chat-name">{activeChatContact.name || activeChatContact.username}</div>
                  <div className="chat-status">
                    {activeChatContact.type === 'group'
                      ? `${activeChatContact.members?.length || 0} members`
                      : blockedUsers.includes(String(activeChatContact.id))
                        ? <span style={{ color: '#ef4444', fontWeight: 'bold' }}>🚫 Blocked</span>
                        : typingStatus[activeChatContact.id]?.isTyping
                          ? '✍️ typing...'
                          : userPresence[activeChatContact.id]?.online
                            ? '🟢 online'
                            : 'last seen recently'
                    }
                  </div>
                </div>
              </div>
              <div className="header-actions">
                {activeChatContact.type !== 'group' ? (
                  <>
                    <button className="icon-btn" onClick={() => setShowPhoneConfirm(true)} title="Phone Call">
                      <Phone size={20} />
                    </button>
                    <button className="icon-btn" onClick={() => initiateCall(activeChatContact, 'voice')} title="Voice Call">
                      <Mic size={20} />
                    </button>
                    <button className="icon-btn" onClick={() => initiateCall(activeChatContact, 'video')} title="Video Call">
                      <Video size={20} />
                    </button>
                  </>
                ) : (
                  <>
                    <button className="icon-btn" onClick={() => startGroupCall(activeChatContact.id, 'audio')} title="Start Audio Call">
                      <Phone size={20} />
                    </button>
                    <button className="icon-btn" onClick={() => startGroupCall(activeChatContact.id, 'video')} title="Start Video Call">
                      <Video size={20} />
                    </button>
                  </>
                )}
                <div className="menu-container" onClick={e => e.stopPropagation()}>
                  <button className="icon-btn" onClick={() => setShowChatMenu(!showChatMenu)}>
                    <MoreVertical size={20} />
                  </button>
                  {showChatMenu && (
                    <div className="dropdown-menu header-menu">
                      {activeChatContact.type === 'group' ? (
                        /* ── Group dropdown ── */
                        <>
                          <button onClick={() => { setProfilePanelTab('overview'); setShowProfilePanel(true); setShowChatMenu(false); }}>
                            <Users size={14} /> Manage Group
                          </button>
                          <button onClick={() => { setProfilePanelTab('members'); setShowProfilePanel(true); setShowChatMenu(false); }}>
                            <UserPlus size={14} /> Add Members
                          </button>
                          <button onClick={() => { setShowChatMenu(false); startGroupCall(activeChatContact.id, 'audio'); }}>
                            <Phone size={14} /> Voice Call
                          </button>
                          <button onClick={() => { setShowChatMenu(false); startGroupCall(activeChatContact.id, 'video'); }}>
                            <Video size={14} /> Video Call
                          </button>
                          <button className="danger" onClick={() => { if (confirm('Clear chat history?')) { clearMessages(activeChatContact.id); setShowChatMenu(false); } }}>
                            <Trash2 size={14} /> Clear Chat
                          </button>
                          <button className="danger" onClick={() => { if (confirm('Leave this group?')) { leaveGroup(activeChatContact.id); setActiveChatContact(null); setShowChatMenu(false); } }}>
                            <ArrowLeft size={14} /> Leave Group
                          </button>
                        </>
                      ) : (
                        /* ── DM dropdown ── */
                        <>
                          <button onClick={() => { setShowProfilePanel(true); setShowChatMenu(false); }}>
                            <Eye size={14} /> View Profile
                          </button>
                          <button onClick={() => {
                            if (blockedUsers.includes(String(activeChatContact.id))) unblockUser(activeChatContact.id);
                            else blockUser(activeChatContact.id);
                            setShowChatMenu(false);
                          }}>
                            <Shield size={14} /> {blockedUsers.includes(String(activeChatContact.id)) ? 'Unblock Contact' : 'Block Contact'}
                          </button>
                          <button onClick={() => { setShowPrivacyModal(true); setShowChatMenu(false); }}>
                            <Lock size={14} /> Privacy Settings
                          </button>
                          <button className="danger" onClick={() => { if (confirm('Clear chat history?')) { clearMessages(activeChatContact.id); setShowChatMenu(false); } }}>
                            <Trash2 size={14} /> Clear Chat
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Banners Area */}
            <div className="chat-banners">
              {/* Group Call Banner */}
              {activeChatContact.activeCall && (
                <div className="call-join-banner" onClick={() => joinGroupCall(activeChatContact.id)}>
                  <div className="cjb-icon"><Video size={16} color="white" /></div>
                  <div className="cjb-info">
                    <span className="cjb-title">Active Group Call</span>
                    <span className="cjb-sub">{activeChatContact.activeCall.participants?.length || 0} participants</span>
                  </div>
                  <button className="join-btn-pill">Join</button>
                </div>
              )}

              {/* Pinned Message Banner */}
              {activeChatContact.pins?.length > 0 && (
                <div className="pinned-banner" onClick={() => scrollToMessage(activeChatContact.pins[activeChatContact.pins.length - 1])}>
                  <Pin size={14} className="pin-icon-animated" />
                  <div className="pinned-info">
                    <span className="pinned-label">Pinned Message</span>
                    <span className="pinned-text">
                      {messages.find(m => m.id === activeChatContact.pins[activeChatContact.pins.length - 1])?.text || 'Media'}
                    </span>
                  </div>
                  <button className="pin-close-icon" onClick={(e) => { e.stopPropagation(); unpinMessage(activeChatContact.id, activeChatContact.pins[activeChatContact.pins.length - 1]); }}>
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Messages */}
            {activeChatContact.type === 'group' && <GroupCallBanner groupId={activeChatContact.id} />}
            <div className="chat-messages" ref={scrollRef}>
              <div className="messages-inner">
                {activeMessages.length === 0 ? (
                  <div className="chat-welcome">
                    <div className="welcome-icon">
                      <Lock size={28} />
                    </div>
                    <h3>Start messaging with {activeChatContact.name}</h3>
                    <p>Messages are end-to-end encrypted</p>
                  </div>
                ) : activeMessages.map((msg, idx) => {
                  const isOwn = String(msg.senderId) === String(currentUser?.id);
                  const prevMsg = activeMessages[idx - 1];
                  const showDate = !prevMsg || new Date(msg.time).toDateString() !== new Date(prevMsg.time).toDateString();
                  const isGroup = activeChatContact.type === 'group';

                  return (
                    <React.Fragment key={msg.id}>
                      {showDate && (
                        <div className="date-separator">
                          <span>{formatDate(msg.time)}</span>
                        </div>
                      )}

                      {isGroup && !isOwn && (
                        <div className="message-avatar-container" onClick={() => navigate(`/profile/${msg.senderId}`)}>
                          {(() => {
                            const sender = [...allContacts, currentUser].find(c => String(c.id) === String(msg.senderId));
                            return sender?.profilePic ? (
                              <img src={sender.profilePic} alt="" className="msg-avatar-img" />
                            ) : (
                              <div className="msg-avatar-placeholder" style={{ background: roleColor(sender?.role || 'member') }}>
                                {initial(sender?.name)}
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      <div className={`message-row ${isOwn ? 'own' : 'other'}`}>
                        <div className="message-bubble-wrapper" ref={el => messageRefs.current[msg.id] = el}>
                          <div
                            className={`message-bubble ${((msg.type === 'image' || msg.type === 'video') || (msg.type === 'text' && msg.text && (msg.text.match(/\.(jpeg|jpg|gif|png|webp|bmp)$|^data:image\//i) || msg.text.includes('image-medium.jpeg')))) ? 'media-bubble' : ''} ${isOwn ? 'own' : 'other'}`}
                            onContextMenu={(e) => { e.preventDefault(); setActiveMenuMessage(msg.id); scrollToMessage(msg.id); }}
                          >
                            {isGroup && !isOwn && (
                              <div
                                className="msg-sender-inside"
                                style={{
                                  color: roleColor([...staff, ...customers].find(u => String(u.id) === String(msg.senderId))?.role),
                                  fontWeight: '700',
                                  fontSize: '0.8rem',
                                  marginBottom: '3px',
                                  cursor: 'pointer'
                                }}
                                onClick={() => navigate(`/profile/${msg.senderId}`)}
                              >
                                {msg.senderName}
                              </div>
                            )}
                            {/* Reply Preview */}
                            {msg.replyTo && (
                              <div className="reply-preview" onClick={() => scrollToMessage(msg.replyTo)}>
                                <div className="reply-bar" />
                                <div className="reply-content">
                                  <strong>{messages.find(m => m.id === msg.replyTo)?.senderName || 'Original'}</strong>
                                  <p>{messages.find(m => m.id === msg.replyTo)?.text || 'Message deleted'}</p>
                                </div>
                              </div>
                            )}

                            {/* Media / Text */}
                            {msg.type === 'image' ? (
                              <ImageMessageBubble
                                msg={msg}
                                uploadProgress={uploadProgress[msg.id]}
                                onOpenFullscreen={setFullScreenMedia}
                                onRetryUpload={handleRetryUpload}
                                onReloadMessages={() => activeChatContact?.id && loadMessagesForContact(activeChatContact.id, 1)}
                                onImageLoad={() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }}
                              />
                            ) : msg.type === 'video' ? (
                              <VideoMessageBubble
                                msg={msg}
                                uploadProgress={uploadProgress[msg.id]}
                                onRetryUpload={handleRetryUpload}
                                onReloadMessages={() => activeChatContact?.id && loadMessagesForContact(activeChatContact.id, 1)}
                              />
                            ) : msg.type === 'file' ? (
                              <div className="msg-media file-attachment">
                                <div className="file-info">
                                  <div className="file-icon-wrap">
                                    {(msg.status === 'uploading' || msg.status === 'processing' || msg.status === 'sending') ? <Clock size={20} className="spin" /> :
                                      msg.status === 'failed' ? <X size={20} color="#ef4444" /> : <FileText size={20} />}
                                  </div>
                                  <div>
                                    <div className="file-name">{msg.fileName || 'Attachment'}</div>
                                    <div className="file-sub">
                                      {msg.status === 'uploading' ? `Uploading ${uploadProgress[msg.id] || 0}%` :
                                        (msg.status === 'processing' || msg.status === 'sending') ? 'Sending...' :
                                          msg.status === 'failed' ? 'Upload failed' : 'Tap to download'}
                                    </div>
                                  </div>
                                </div>
                                {msg.status === 'failed' && <button type="button" className="retry-btn small" onClick={() => handleRetryUpload(msg.id)}>Retry</button>}
                                {msg.status !== 'uploading' && msg.status !== 'processing' && msg.status !== 'sending' && msg.status !== 'failed' && resolveMediaUrl(msg) && (
                                  <a href={resolveMediaUrl(msg)} download={msg.fileName} target="_blank" rel="noopener noreferrer" className="file-download-btn" onClick={e => e.stopPropagation()}>
                                    <Download size={18} />
                                  </a>
                                )}
                              </div>
                            ) : (msg.type === 'voice' || msg.type === 'audio') ? (
                              <VoiceMessageBubble
                                msg={msg}
                                isOwn={isOwn}
                                onRetryUpload={handleRetryUpload}
                                onReloadMessages={() => activeChatContact?.id && loadMessagesForContact(activeChatContact.id, 1)}
                              />
                            ) : (msg.type === 'missed_call' || msg.type === 'declined_call') ? (
                              <CallStatusCard 
                                msg={msg} 
                                isOwn={isOwn} 
                                currentUser={currentUser}
                                initiateCall={(dummy, type) => {
                                  // Back-reference: identify who we are calling back
                                  const sid = msg.senderId;
                                  const targetId = String(sid) === String(currentUser.id) ? msg.recipientId : sid;
                                  const contact = allContacts.find(c => String(c.id) === String(targetId));
                                  if (contact) initiateCall(contact, type);
                                  else if (activeChatContact && String(activeChatContact.id) === String(targetId)) initiateCall(activeChatContact, type);
                                }}
                                formatDate={formatDate}
                                formatTime={formatTime}
                              />
                            ) : (
                              (() => {
                                // Simple image detection for text messages
                                const isImageUrl = msg.text && (msg.text.match(/\.(jpeg|jpg|gif|png|webp|bmp)$|^data:image\//i) || msg.text.includes('image-medium.jpeg'));
                                if (isImageUrl && msg.type === 'text') {
                                  return (
                                    <div className="msg-media image-container no-hover-effect">
                                      <img
                                        src={msg.text}
                                        alt="Image"
                                        onClick={() => setFullScreenMedia({ type: 'image', url: msg.text, name: 'Image' })}
                                        onLoad={() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }}
                                        style={{ cursor: 'pointer' }}
                                      />
                                    </div>
                                  );
                                }
                                return <div className="msg-text">{msg.text}</div>;
                              })()
                            )}

                            {/* Reactions */}
                            {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                              <div className="msg-reactions">
                                {(() => {
                                  const grouped = {};
                                  Object.values(msg.reactions).forEach(emoji => {
                                    grouped[emoji] = (grouped[emoji] || 0) + 1;
                                  });
                                  return Object.entries(grouped).map(([emoji, count]) => (
                                    <span key={emoji} className="reaction-badge">
                                      {emoji}
                                      {count > 1 && <span className="r-count">{count}</span>}
                                    </span>
                                  ));
                                })()}
                              </div>
                            )}

                            {/* Meta */}
                            <div className="msg-meta">
                              <span className="msg-time">{formatTime(msg.time)}</span>
                              {isOwn && (
                                <span className="msg-status-icon">
                                  {(msg.status === 'read' || msg.status === 'seen') ? (
                                    <CheckCheck size={14} className="status-seen" title="Read" />
                                  ) : msg.status === 'delivered' ? (
                                    <CheckCheck size={14} className="status-delivered" title="Delivered" />
                                  ) : msg.status === 'sent' ? (
                                    <Check size={14} className="status-sent" title="Sent" />
                                  ) : msg.status === 'failed' ? (
                                    <button
                                      type="button"
                                      className="retry-btn small"
                                      title="Failed to send — tap to retry"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (msg.type !== 'text' && pendingMediaRef.current.has(msg.id)) {
                                          handleRetryUpload(msg.id);
                                        } else {
                                          sendMessage(msg.recipientId, msg.fileData || msg.text, msg.type, msg.fileName, msg.replyToId, msg.id, msg.thumbnail, null, { waveform: msg.waveform, duration: msg.duration });
                                        }
                                      }}
                                      style={{ color: '#ef4444', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '11px', fontWeight: 600 }}
                                    >
                                      Retry
                                    </button>
                                  ) : (
                                    <Clock size={12} className="status-sending" title="Sending" />
                                  )}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Context Menu Trigger */}
                          <button
                            className="msg-menu-trigger icon-btn"
                            onClick={e => { e.stopPropagation(); setActiveMenuMessage(activeMenuMessage === msg.id ? null : msg.id); }}
                          >
                            <MoreVertical size={14} />
                          </button>

                          {/* Dropdown */}
                          {activeMenuMessage === msg.id && (
                            <div
                              className={`dropdown-menu message-menu ${messageRefs.current[msg.id]?.getBoundingClientRect().bottom > window.innerHeight * 0.7 ? 'up' : 'down'
                                }`}
                              onClick={e => e.stopPropagation()}
                            >
                              <div className="reaction-picker">
                                {['👍', '❤️', '😂', '🔥', '😢', '🙏'].map(emoji => (
                                  <button key={emoji} onClick={() => { reactToMessage(msg.id, emoji); setActiveMenuMessage(null); }}>{emoji}</button>
                                ))}
                              </div>
                              <hr />
                              <button onClick={() => { setReplyTo(msg); setActiveMenuMessage(null); }}><Reply size={14} /> Reply</button>
                              <button onClick={() => { navigator.clipboard.writeText(msg.text || ''); setActiveMenuMessage(null); }}><FileText size={14} /> Copy</button>
                              {isOwn && <button onClick={() => setActiveMenuMessage(null)}><Pin size={14} /> Pin</button>}
                              <button className="danger" onClick={() => { deleteMessage(msg.id); setActiveMenuMessage(null); }}><Trash2 size={14} /> Delete</button>
                            </div>
                          )}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            {/* Reply Banner */}
            {replyTo && (
              <div className="reply-context">
                <div className="reply-context-bar" />
                <div className="reply-context-info">
                  <Reply size={14} />
                  <div>
                    <strong>{replyTo.senderName}</strong>
                    <p>{replyTo.type !== 'text' ? `📎 ${replyTo.fileName || replyTo.type}` : replyTo.text}</p>
                  </div>
                </div>
                <button className="icon-btn close-reply" onClick={() => setReplyTo(null)}><X size={18} /></button>
              </div>
            )}

            {mediaError && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '8px 14px',
                  margin: '0 12px 6px',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#fca5a5',
                  fontSize: '0.82rem'
                }}
              >
                <span>{mediaError}</span>
                <button type="button" className="icon-btn" onClick={() => setMediaError(null)} style={{ padding: '2px' }}>
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Input */}
            <form className="chat-input-area" onSubmit={handleSend} onClick={e => e.stopPropagation()}>
              {isRecording ? (
                <RecordingOverlay
                  isRecording={isRecording}
                  isPaused={isPaused}
                  canPause={typeof recorderRef.current?.pause === 'function'}
                  time={recordingTime}
                  onCancel={cancelRecording}
                  onTogglePause={togglePauseRecording}
                  analyser={analyserRef.current}
                  onStop={stopRecording}
                />
              ) : voicePreview ? (
                <VoicePreviewBar
                  preview={voicePreview}
                  onDelete={() => {
                    if (voicePreview?.url) URL.revokeObjectURL(voicePreview.url);
                    setVoicePreview(null);
                  }}
                  onSend={() => sendVoiceMessage()}
                />
              ) : (
                <>
                  <div className="emoji-container">
                    <button type="button" className="icon-btn" onClick={() => setShowEmojiPicker(!showEmojiPicker)}>
                      <Smile size={22} />
                    </button>
                    {showEmojiPicker && (
                      <div className="emoji-picker">
                        {EMOJIS.map(e => <button key={e} type="button" onClick={() => addEmoji(e)}>{e}</button>)}
                      </div>
                    )}
                  </div>
                  <div className="input-wrapper">
                    <textarea
                      placeholder="Message..."
                      value={messageInput}
                      onChange={handleInputChange}
                      onKeyDown={handleKeyDown}
                      rows="1"
                    />
                  </div>
                  <button type="button" className="icon-btn attach-btn" onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
                    {isUploading ? <Clock size={22} className="spin" /> : <Paperclip size={22} />}
                  </button>
                  <input type="file" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileUpload} />

                  {messageInput.trim() ? (
                    <button type="submit" className="send-btn active">
                      <Send size={20} />
                    </button>
                  ) : (
                    <button type="button" className="icon-btn mic-btn" onClick={startRecording}>
                      <Mic size={22} color="var(--primary)" />
                    </button>
                  )}
                </>
              )}
            </form>
          </>
        ) : (
          <div className="no-chat-selected">
            <div className="ncs-logo">
              <div className="ncs-rings">
                <div className="ncs-ring r1" />
                <div className="ncs-ring r2" />
                <div className="ncs-ring r3" />
              </div>
              <MessageSquare size={48} />
            </div>
            <h2>MechPro Messenger</h2>
            <p>Select a conversation to start messaging your team</p>
            <div className="ncs-badges">
              <span><Lock size={12} /> Encrypted</span>
              <span><Shield size={12} /> Secure</span>
              <span><Star size={12} /> Premium</span>
            </div>
          </div>
        )}
      </div>

      {/* ── Profile Panel Overlay ────────────────────────────────── */}
      {showProfilePanel && activeChatContact && (
        <ProfilePanel
          contact={activeChatContact}
          onClose={() => setShowProfilePanel(false)}
          messages={messages}
          currentUser={currentUser}
          formatTime={formatTime}
          formatDate={formatDate}
          initiateCall={initiateCall}
          updateGroup={updateGroup}
          addMembersToGroup={addMembersToGroup}
          removeMemberFromGroup={removeMemberFromGroup}
          promoteMember={promoteMember}
          demoteAdmin={demoteAdmin}
          leaveGroup={leaveGroup}
          deleteGroup={deleteGroup}
          staff={staff}
          customers={customers}
          t={t}
          moderateGroupMember={moderateGroupMember}
          startGroupCall={startGroupCall}
          joinGroupCall={joinGroupCall}
          activeCall={activeCall}
          callState={callState}
          initialTab={profilePanelTab}
        />
      )}

      {/* ── Phone Confirm Modal ──────────────────────────────────── */}
      {showPhoneConfirm && activeChatContact && (
        <PhoneConfirmModal contact={activeChatContact} onClose={() => setShowPhoneConfirm(false)} />
      )}

      {/* ── Group Modal ──────────────────────────────────────────── */}
      {showGroupModal && (
        <div className="modal-overlay" onClick={() => { setShowGroupModal(false); setGroupName(''); setSelectedGroupMembers([]); setGroupImage(null); }}>
          <div className="modal-content group-creation-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Create New Group</h3>
              <button className="icon-btn" onClick={() => { setShowGroupModal(false); setGroupName(''); setSelectedGroupMembers([]); setGroupImage(null); }}><X size={20} /></button>
            </div>
            <div className="modal-body">
              <div className="group-image-section">
                <div
                  className="group-image-selector"
                  onClick={() => groupImageInputRef.current?.click()}
                  style={{ backgroundImage: groupImage ? `url(${groupImage})` : 'none' }}
                >
                  {!groupImage && <Camera size={32} />}
                  <div className="upload-overlay">
                    <Camera size={20} />
                  </div>
                </div>
                <input
                  type="file"
                  ref={groupImageInputRef}
                  style={{ display: 'none' }}
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => setGroupImage(reader.result);
                      reader.readAsDataURL(file);
                    }
                  }}
                />
                <p className="image-hint">Tap to set group icon</p>
              </div>

              <input
                type="text"
                placeholder="Group Name..."
                className="full-width-input"
                value={groupName}
                onChange={e => setGroupName(e.target.value)}
                style={{ marginBottom: '10px' }}
              />
              <textarea
                placeholder="Description (optional)..."
                className="full-width-input"
                value={groupDescription}
                onChange={e => setGroupDescription(e.target.value)}
                style={{ minHeight: '80px', marginBottom: '20px' }}
              />
              <div className="member-selection">
                <h4>Select Members ({selectedGroupMembers.length} selected)</h4>
                <div className="member-list">
                  {allContacts.filter(c => c.type !== 'group').map(c => {
                    const checked = selectedGroupMembers.includes(c.id);
                    return (
                      <label key={c.id} className={`member-item ${checked ? 'checked' : ''}`}>
                        <div className="member-avatar" style={{ background: roleColor(c.role) }}>{initial(c.name)}</div>
                        <div className="member-details">
                          <span className="member-name">{c.name}</span>
                          <span className="member-role">{c.role}</span>
                        </div>
                        <input type="checkbox" checked={checked} onChange={e => {
                          setSelectedGroupMembers(prev => e.target.checked ? [...prev, c.id] : prev.filter(id => id !== c.id));
                        }} style={{ marginLeft: 'auto' }} />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => { setShowGroupModal(false); setGroupName(''); setSelectedGroupMembers([]); setGroupImage(null); }}>Cancel</button>
              <button
                className={`btn-primary ${(groupName.trim() && selectedGroupMembers.length > 0) ? 'active' : 'disabled'}`}
                onClick={() => {
                  if (!groupName.trim() || selectedGroupMembers.length === 0) return;
                  const newGroup = createGroup(groupName, selectedGroupMembers, groupImage, groupDescription);
                  if (newGroup) {
                    setActiveChatContact({ ...newGroup, type: 'group' });
                  }
                  setShowGroupModal(false);
                  setGroupName('');
                  setGroupDescription('');
                  setSelectedGroupMembers([]);
                  setGroupImage(null);
                }}
                disabled={!groupName.trim() || selectedGroupMembers.length === 0}
              >
                Create Group
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Privacy Modal ────────────────────────────────────────── */}
      {showPrivacyModal && (
        <div className="modal-overlay" onClick={() => setShowPrivacyModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Privacy & Security</h3>
              <button className="icon-btn" onClick={() => setShowPrivacyModal(false)}><X size={20} /></button>
            </div>
            <div className="modal-body">
              <div className="setting-group">
                <label>Last Seen & Online</label>
                <select value={privacySettings.lastSeen} onChange={e => setPrivacySettings({ ...privacySettings, lastSeen: e.target.value })}>
                  <option value="everyone">Everyone</option>
                  <option value="contacts">My Contacts</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>
              <div className="setting-group">
                <label className="checkbox-label">
                  <input type="checkbox" checked={privacySettings.readReceipts} onChange={e => setPrivacySettings({ ...privacySettings, readReceipts: e.target.checked })} />
                  <span>Read Receipts</span>
                </label>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn-primary" onClick={() => setShowPrivacyModal(false)}>Done</button>
            </div>
          </div>
        </div>
      )}


      {/* ── Media Fullscreen Viewer (Lightbox) ──────────────────── */}
      <MediaFullscreenViewer
        media={fullScreenMedia}
        onClose={() => setFullScreenMedia(null)}
      />
    </div>
  );
};

export default Messaging;
