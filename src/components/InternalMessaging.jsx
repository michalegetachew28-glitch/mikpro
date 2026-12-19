import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { api, resolveMediaUrl } from '../services/api';
import {
  Send, Paperclip, Smile, Mic, Check, CheckCheck,
  Download, X, Shield, MessageSquare, FileText,
  Bell, BellRing, Plus, Trash2, Search, Square
} from 'lucide-react';
import './InternalMessaging.css';

const STATUS_META = {
  open: { label: 'Open', className: 'status-open' },
  in_progress: { label: 'In Progress', className: 'status-in-progress' },
  resolved: { label: 'Resolved', className: 'status-resolved' }
};

const formatBytes = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDuration = (sec) => {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
};

const isSuperAdminRole = (role, senderId) =>
  String(senderId) === 'devroot' || ['coder', 'superadmin'].includes(String(role || '').toLowerCase());

const InternalMessaging = () => {
  const {
    t, formatDate, formatTime, showToast, wsRef,
    refreshSupportUnreadCount, requestSupportNotificationPermission
  } = useAppContext();
  const { currentUser } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [messageInput, setMessageInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [fullscreenImage, setFullscreenImage] = useState(null);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [notifPerm, setNotifPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  // Voice Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const otherTypingTimerRef = useRef(null);

  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);

  const activeConversation = useMemo(
    () => conversations.find(c => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  // Load or initialize user's support conversations
  const loadConversations = useCallback(async (selectId = null) => {
    try {
      const res = await api.getSupportConversations();
      let list = res?.conversations || [];

      if (list.length === 0) {
        const created = await api.createOrGetSupportConversation({ subject: 'Platform Support' });
        if (created?.conversation) {
          list = [created.conversation];
        }
      }

      setConversations(list);
      if (selectId && list.some(c => c.id === selectId)) {
        setActiveConvId(selectId);
      } else if (list.length > 0) {
        setActiveConvId(prev => (prev && list.some(c => c.id === prev) ? prev : list[0].id));
      }
    } catch (err) {
      console.error('[Support Center] Failed to load conversations:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (convId) => {
    if (!convId) return;
    setLoadingMsgs(true);
    try {
      const res = await api.getSupportMessages(convId, 1, 150);
      setMessages(res?.messages || []);
      if (res?.conversation) {
        setConversations(prev => prev.map(c => c.id === convId ? { ...c, ...res.conversation } : c));
      }
      await api.markSupportConversationRead(convId).catch(() => {});
      setConversations(prev => prev.map(c => c.id === convId ? { ...c, unreadCount: 0 } : c));
      refreshSupportUnreadCount();
    } catch (err) {
      console.error('[Support Center] Failed to load messages:', err);
    } finally {
      setLoadingMsgs(false);
    }
  }, [refreshSupportUnreadCount]);

  useEffect(() => {
    const id = setTimeout(() => { loadConversations(); }, 0);
    return () => clearTimeout(id);
  }, [loadConversations]);

  useEffect(() => {
    if (!activeConvId) return;
    const id = setTimeout(() => { loadMessages(activeConvId); }, 0);
    return () => clearTimeout(id);
  }, [activeConvId, loadMessages]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOtherTyping]);

  // Real-time WebSocket event listener
  useEffect(() => {
    const onSupportEvent = (e) => {
      const evt = e.detail;
      if (!evt) return;

      if (evt.type === 'support_new_message' && evt.message) {
        const incoming = evt.message;
        if (evt.conversation) {
          setConversations(prev => {
            const exists = prev.some(c => c.id === evt.conversationId);
            if (!exists) return [evt.conversation, ...prev];
            return prev.map(c => c.id === evt.conversationId ? { ...c, ...evt.conversation } : c);
          });
        }

        if (evt.conversationId === activeConvId) {
          setMessages(prev => {
            if (prev.some(m => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          setIsOtherTyping(false);

          if (String(incoming.senderId) !== String(currentUser?.id)) {
            api.markSupportConversationRead(activeConvId).catch(() => {});
            refreshSupportUnreadCount();
          }
        }
      } else if (evt.type === 'support_message_status' && evt.conversationId === activeConvId) {
        setMessages(prev => prev.map(m =>
          m.id === evt.messageId
            ? { ...m, status: evt.status, deliveredAt: evt.deliveredAt || m.deliveredAt }
            : m
        ));
      } else if (evt.type === 'support_messages_delivered' && evt.conversationId === activeConvId) {
        const idSet = new Set(evt.messageIds || []);
        setMessages(prev => prev.map(m =>
          idSet.has(m.id) && m.status === 'sent'
            ? { ...m, status: 'delivered', deliveredAt: evt.deliveredAt || m.deliveredAt }
            : m
        ));
      } else if (evt.type === 'support_messages_read' && evt.conversationId === activeConvId) {
        setMessages(prev => prev.map(m =>
          String(m.senderId) === String(currentUser?.id) && m.status !== 'read'
            ? { ...m, status: 'read', readAt: evt.readAt || new Date().toISOString() }
            : m
        ));
      } else if (evt.type === 'support_status_updated' && evt.conversation) {
        setConversations(prev => prev.map(c =>
          c.id === evt.conversationId ? { ...c, status: evt.status } : c
        ));
      } else if (evt.type === 'support_message_deleted' && evt.conversationId === activeConvId) {
        setMessages(prev => prev.filter(m => m.id !== evt.messageId));
      } else if (evt.type === 'support_typing_start' && evt.conversationId === activeConvId) {
        if (String(evt.from) !== String(currentUser?.id)) {
          setIsOtherTyping(true);
          if (otherTypingTimerRef.current) clearTimeout(otherTypingTimerRef.current);
          otherTypingTimerRef.current = setTimeout(() => setIsOtherTyping(false), 3500);
        }
      } else if (evt.type === 'support_typing_stop' && evt.conversationId === activeConvId) {
        if (String(evt.from) !== String(currentUser?.id)) {
          setIsOtherTyping(false);
        }
      }
    };

    const onWsReconnect = () => {
      if (activeConvId) loadMessages(activeConvId);
    };

    window.addEventListener('garage:support_event', onSupportEvent);
    window.addEventListener('garage:ws_reconnected', onWsReconnect);
    return () => {
      window.removeEventListener('garage:support_event', onSupportEvent);
      window.removeEventListener('garage:ws_reconnected', onWsReconnect);
    };
  }, [activeConvId, currentUser?.id, loadMessages, refreshSupportUnreadCount]);

  const emitTyping = useCallback((isTyping) => {
    if (!wsRef?.current || wsRef.current.readyState !== WebSocket.OPEN || !activeConvId) return;
    try {
      wsRef.current.send(JSON.stringify({
        type: isTyping ? 'support_typing_start' : 'support_typing_stop',
        conversationId: activeConvId
      }));
    } catch {
      // ignore
    }
  }, [wsRef, activeConvId]);

  const handleInputChange = (e) => {
    setMessageInput(e.target.value);
    emitTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => emitTyping(false), 2000);
  };

  const handleNewTicket = async () => {
    try {
      const res = await api.createOrGetSupportConversation({
        subject: `Support Ticket #${conversations.length + 1}`,
        forceNew: true
      });
      if (res?.conversation) {
        setConversations(prev => [res.conversation, ...prev]);
        setActiveConvId(res.conversation.id);
        setMessages([]);
      }
    } catch (err) {
      showToast(err.message || 'Could not create new support ticket', 'danger');
    }
  };

  const handleEnableNotifications = async () => {
    const res = await requestSupportNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      showToast('Background notifications enabled!', 'success');
    } else if (res === 'denied') {
      showToast('Notifications are blocked in your browser settings.', 'warning');
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const text = messageInput.trim();
    if (!text || !activeConvId || isSending) return;

    setIsSending(true);
    emitTyping(false);
    setMessageInput('');

    try {
      const res = await api.sendSupportMessage(activeConvId, { type: 'text', text });
      if (res?.message) {
        setMessages(prev => (prev.some(m => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
      if (res?.conversation) {
        setConversations(prev => prev.map(c => c.id === activeConvId ? { ...c, ...res.conversation } : c));
      }
    } catch (err) {
      setMessageInput(text);
      showToast(err.message || 'Failed to send message', 'danger');
    } finally {
      setIsSending(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;

    setIsUploading(true);
    setUploadProgress(0);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const uploaded = await api.uploadMessageFile(fd, (pct) => setUploadProgress(pct));
      const msgType = file.type.startsWith('image/') ? 'image' : 'file';

      const res = await api.sendSupportMessage(activeConvId, {
        type: msgType,
        fileUrl: uploaded.fileUrl,
        fileName: uploaded.fileName || file.name,
        fileSize: uploaded.fileSize || file.size,
        mimeType: uploaded.mimeType || file.type
      });

      if (res?.message) {
        setMessages(prev => (prev.some(m => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
      if (res?.conversation) {
        setConversations(prev => prev.map(c => c.id === activeConvId ? { ...c, ...res.conversation } : c));
      }
    } catch (err) {
      showToast(err.message || 'Failed to upload file', 'danger');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const startRecording = async () => {
    if (!activeConvId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const mediaRecorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      const startedAt = Date.now();

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const duration = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (audioBlob.size < 100) return;

        setIsUploading(true);
        try {
          const fd = new FormData();
          fd.append('file', audioBlob, `voice_${Date.now()}.webm`);
          const uploaded = await api.uploadMessageFile(fd, (pct) => setUploadProgress(pct));
          const res = await api.sendSupportMessage(activeConvId, {
            type: 'audio',
            fileUrl: uploaded.fileUrl,
            fileName: uploaded.fileName || 'voice_message.webm',
            fileSize: uploaded.fileSize || audioBlob.size,
            mimeType: uploaded.mimeType || 'audio/webm',
            duration
          });
          if (res?.message) {
            setMessages(prev => (prev.some(m => m.id === res.message.id) ? prev : [...prev, res.message]));
          }
        } catch (err) {
          showToast(err.message || 'Failed to send voice message', 'danger');
        } finally {
          setIsUploading(false);
          setUploadProgress(0);
        }
      };

      mediaRecorder.start(500);
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = setInterval(() => setRecordingTime(prev => prev + 1), 1000);
    } catch (err) {
      console.error('Microphone error:', err);
      showToast('Could not access microphone', 'danger');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const handleDeleteMessage = async (msgId) => {
    try {
      await api.deleteSupportMessage(msgId);
      setMessages(prev => prev.filter(m => m.id !== msgId));
    } catch (err) {
      showToast(err.message || 'Failed to delete message', 'danger');
    }
  };

  const filteredMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase();
    return messages.filter(m =>
      (m.text && m.text.toLowerCase().includes(q)) ||
      (m.fileName && m.fileName.toLowerCase().includes(q)) ||
      (m.senderName && m.senderName.toLowerCase().includes(q))
    );
  }, [messages, searchQuery]);

  const emojis = ['👍', '🙏', '🔧', '🚗', '✅', '⚠️', '📄', '😊'];
  const statusInfo = STATUS_META[activeConversation?.status] || STATUS_META.open;

  return (
    <div className="internal-msg-root animate-fade-in">
      <div className="internal-msg-container">
        {/* Header */}
        <header className="internal-msg-header">
          <div className="support-info">
            <div className="support-avatar">
              <Shield size={24} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3>{t('Mech Pro Support Center')}</h3>
                {activeConversation && (
                  <span className={`support-status-badge ${statusInfo.className}`}>
                    {statusInfo.label}
                  </span>
                )}
              </div>
              <div className="support-status">
                <span className="status-dot"></span>
                <span>
                  {isOtherTyping
                    ? t('Platform Owner is typing...')
                    : `${t('Platform Owner Support')} • ${currentUser?.garageName || 'Garage'}`}
                </span>
              </div>
            </div>
          </div>

          <div className="header-actions">
            {conversations.length > 1 && (
              <select
                className="support-ticket-select"
                value={activeConvId || ''}
                onChange={(e) => setActiveConvId(e.target.value)}
                title="Switch support conversation"
              >
                {conversations.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {c.subject || `Ticket #${conversations.length - i}`} ({STATUS_META[c.status]?.label || c.status})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              className="support-hdr-btn"
              onClick={handleNewTicket}
              title="Start a new support conversation"
            >
              <Plus size={16} />
              <span>{t('New Ticket')}</span>
            </button>

            {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
              <button
                type="button"
                className="support-hdr-btn notif-btn"
                onClick={handleEnableNotifications}
                title="Enable background notifications"
              >
                <Bell size={16} />
                <span>{t('Enable Alerts')}</span>
              </button>
            )}
            {notifPerm === 'granted' && (
              <span className="support-notif-active" title="Background notifications enabled">
                <BellRing size={15} />
              </span>
            )}

            <div className="search-box">
              <Search size={14} className="search-icon-inline" />
              <input
                type="text"
                placeholder={t('Search messages...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </header>

        {/* Chat Area */}
        <div className="internal-msg-body" ref={scrollRef}>
          {loading || loadingMsgs ? (
            <div className="internal-msg-empty">
              <p>{t('Loading support conversation...')}</p>
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="internal-msg-empty">
              <MessageSquare size={56} className="empty-icon" />
              <h4>{t('Direct Channel with Platform Owner')}</h4>
              <p>
                {t('Send text messages, images, documents, or voice notes for billing, technical help, or feedback.')}
              </p>
            </div>
          ) : (
            filteredMessages.map((msg, idx) => {
              const isMe = String(msg.senderId) === String(currentUser?.id);
              const fromAdmin = isSuperAdminRole(msg.senderRole, msg.senderId);
              const prevMsg = filteredMessages[idx - 1];
              const msgDateStr = formatDate ? formatDate(msg.createdAt) : new Date(msg.createdAt).toLocaleDateString();
              const prevDateStr = prevMsg
                ? (formatDate ? formatDate(prevMsg.createdAt) : new Date(prevMsg.createdAt).toLocaleDateString())
                : null;
              const showDate = !prevMsg || msgDateStr !== prevDateStr;
              const mediaUrl = resolveMediaUrl(msg.fileUrl);

              return (
                <React.Fragment key={msg.id}>
                  {showDate && (
                    <div className="date-divider">
                      <span>{msgDateStr}</span>
                    </div>
                  )}
                  <div className={`msg-wrapper ${isMe ? 'msg-me' : 'msg-them'}`}>
                    <div className={`msg-bubble ${msg.type === 'image' ? 'msg-bubble-image' : ''}`}>
                      <div className="msg-sender-meta">
                        <span className="msg-sender-name">
                          {fromAdmin ? 'Platform Owner' : msg.senderName}
                        </span>
                        <span className="msg-role-pill">
                          {fromAdmin ? 'Super Admin' : msg.senderRole}
                        </span>
                        {msg.garageName && !fromAdmin && (
                          <span className="msg-garage-tag">• {msg.garageName}</span>
                        )}
                      </div>

                      {msg.type === 'text' && <p className="msg-text">{msg.text}</p>}

                      {msg.type === 'image' && (
                        <div className="msg-image">
                          <img
                            src={mediaUrl}
                            alt={msg.fileName || 'Attachment'}
                            onClick={() => setFullscreenImage(mediaUrl)}
                          />
                        </div>
                      )}

                      {msg.type === 'file' && (
                        <div className="msg-file">
                          <div className="file-icon">
                            <FileText size={20} />
                          </div>
                          <div className="file-info">
                            <span className="file-name">{msg.fileName || 'Document'}</span>
                            {msg.fileSize && <span className="file-size">{formatBytes(msg.fileSize)}</span>}
                          </div>
                          <a href={mediaUrl} download={msg.fileName || 'document'} target="_blank" rel="noreferrer" className="file-download">
                            <Download size={18} />
                          </a>
                        </div>
                      )}

                      {msg.type === 'audio' && (
                        <div className="msg-audio">
                          <audio controls src={mediaUrl} preload="metadata" />
                          {msg.duration ? <span className="audio-duration">{formatDuration(msg.duration)}</span> : null}
                        </div>
                      )}

                      <div className="msg-meta">
                        <span className="msg-time">
                          {formatTime ? formatTime(msg.createdAt) : new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {isMe && (
                          <span className="msg-status" title={msg.status}>
                            {msg.status === 'read' ? (
                              <CheckCheck size={14} className="read-icon" />
                            ) : msg.status === 'delivered' ? (
                              <CheckCheck size={14} className="delivered-icon" />
                            ) : (
                              <Check size={14} className="sent-icon" />
                            )}
                          </span>
                        )}
                        {isMe && (
                          <button
                            type="button"
                            className="msg-delete-btn"
                            onClick={() => handleDeleteMessage(msg.id)}
                            title="Delete message"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Upload Progress Bar */}
        {isUploading && (
          <div className="support-upload-bar">
            <div className="support-upload-fill" style={{ width: `${uploadProgress}%` }} />
            <span>Uploading attachment... {uploadProgress}%</span>
          </div>
        )}

        {/* Footer / Input */}
        <footer className="internal-msg-footer">
          {isRecording && (
            <div className="recording-status">
              <span className="recording-dot"></span>
              <span>Recording voice message... {formatDuration(recordingTime)}</span>
              <button type="button" className="cancel-record" onClick={stopRecording}>
                <Square size={12} style={{ marginRight: 4 }} /> Stop &amp; Send
              </button>
            </div>
          )}

          <form onSubmit={handleSend} className="input-form">
            <button
              type="button"
              className="action-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || isRecording || !activeConvId}
              title="Attach image or document"
            >
              <Paperclip size={18} />
            </button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              style={{ display: 'none' }}
              accept="image/*,audio/*,.pdf,.doc,.docx,.txt,.xls,.xlsx,.csv,.zip"
            />

            <div className="input-wrapper">
              <input
                type="text"
                placeholder={isRecording ? t('Recording voice message...') : t('Type your message to Platform Owner...')}
                value={messageInput}
                onChange={handleInputChange}
                disabled={isUploading || isRecording || !activeConvId}
              />
              <button
                type="button"
                className="emoji-btn"
                onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                title="Emoji"
              >
                <Smile size={20} />
              </button>

              {showEmojiPicker && (
                <div className="emoji-picker">
                  {emojis.map(em => (
                    <span
                      key={em}
                      onClick={() => {
                        setMessageInput(prev => prev + em);
                        setShowEmojiPicker(false);
                      }}
                    >
                      {em}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              type={messageInput.trim() ? 'submit' : 'button'}
              className="send-btn"
              onClick={!messageInput.trim() ? (isRecording ? stopRecording : startRecording) : undefined}
              disabled={isUploading || isSending || !activeConvId}
              title={messageInput.trim() ? 'Send message' : (isRecording ? 'Stop & send' : 'Record voice message')}
            >
              {messageInput.trim() ? (
                <Send size={19} />
              ) : isRecording ? (
                <div className="stop-btn"><div className="stop-icon"></div></div>
              ) : (
                <div className="mic-btn"><Mic size={19} className="mic-icon" /></div>
              )}
            </button>
          </form>
        </footer>
      </div>

      {/* Fullscreen Image Lightbox */}
      {fullscreenImage && (
        <div className="msg-lightbox" onClick={() => setFullscreenImage(null)}>
          <button type="button" className="lightbox-close" onClick={() => setFullscreenImage(null)}>
            <X size={28} />
          </button>
          <div className="lightbox-content" onClick={e => e.stopPropagation()}>
            <img src={fullscreenImage} alt="Preview" />
          </div>
        </div>
      )}
    </div>
  );
};

export default InternalMessaging;
