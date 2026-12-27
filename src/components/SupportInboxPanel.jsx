import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { api, resolveMediaUrl } from '../services/api';
import {
  Search, Send, Paperclip, Mic, Smile, Download, X, Trash2,
  MessageSquare, FileText, Check, CheckCheck, Bell, BellRing, Square
} from 'lucide-react';

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open', className: 'sap-sup-status-open' },
  { value: 'in_progress', label: 'In Progress', className: 'sap-sup-status-progress' },
  { value: 'waiting_for_garage', label: 'Waiting for Garage', className: 'sap-sup-status-progress' },
  { value: 'resolved', label: 'Resolved', className: 'sap-sup-status-resolved' },
  { value: 'closed', label: 'Closed', className: 'sap-sup-status-resolved' }
];

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'waiting_for_garage', label: 'Waiting' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' }
];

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

const SupportInboxPanel = () => {
  const {
    formatDate, formatTime, showToast, wsRef,
    refreshSupportUnreadCount, requestSupportNotificationPermission
  } = useAppContext();
  const { currentUser } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [msgSearchQuery, setMsgSearchQuery] = useState('');

  const [messageInput, setMessageInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [fullscreenImage, setFullscreenImage] = useState(null);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [notifPerm, setNotifPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  // Voice recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const otherTypingTimerRef = useRef(null);

  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);

  const activeConv = useMemo(
    () => conversations.find(c => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const loadConversations = useCallback(async () => {
    try {
      const res = await api.getSupportConversations();
      setConversations(res?.conversations || []);
    } catch (err) {
      console.error('[Support Inbox] Failed to load conversations:', err);
    } finally {
      setLoadingConvs(false);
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
      console.error('[Support Inbox] Failed to load messages:', err);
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
    const id = setTimeout(() => {
      setIsOtherTyping(false);
      loadMessages(activeConvId);
    }, 0);
    return () => clearTimeout(id);
  }, [activeConvId, loadMessages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOtherTyping]);

  // Real-time WebSocket updates
  useEffect(() => {
    const onSupportEvent = (e) => {
      const evt = e.detail;
      if (!evt) return;

      if (evt.type === 'support_conversation_created' && evt.conversation) {
        setConversations(prev => {
          if (prev.some(c => c.id === evt.conversation.id)) return prev;
          return [evt.conversation, ...prev];
        });
      } else if (evt.type === 'support_new_message' && evt.message) {
        const incoming = evt.message;
        const isSelf = String(incoming.senderId) === String(currentUser?.id);

        setConversations(prev => {
          const exists = prev.some(c => c.id === evt.conversationId);
          const updatedList = exists
            ? prev.map(c => {
                if (c.id !== evt.conversationId) return c;
                const incUnread = (!isSelf && evt.conversationId !== activeConvId) ? 1 : 0;
                return {
                  ...c,
                  ...(evt.conversation || {}),
                  unreadCount: evt.conversationId === activeConvId ? 0 : (c.unreadCount || 0) + incUnread
                };
              })
            : [{ ...(evt.conversation || {}), unreadCount: isSelf ? 0 : 1 }, ...prev];

          return [...updatedList].sort((a, b) => {
            const ta = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
            const tb = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
            return tb - ta;
          });
        });

        if (evt.conversationId === activeConvId) {
          setMessages(prev => (prev.some(m => m.id === incoming.id) ? prev : [...prev, incoming]));
          setIsOtherTyping(false);
          if (!isSelf) {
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
          isSuperAdminRole(m.senderRole, m.senderId) && m.status !== 'read'
            ? { ...m, status: 'read', readAt: evt.readAt || new Date().toISOString() }
            : m
        ));
      } else if (evt.type === 'support_status_updated') {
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
      loadConversations();
      if (activeConvId) loadMessages(activeConvId);
    };

    window.addEventListener('garage:support_event', onSupportEvent);
    window.addEventListener('garage:ws_reconnected', onWsReconnect);
    return () => {
      window.removeEventListener('garage:support_event', onSupportEvent);
      window.removeEventListener('garage:ws_reconnected', onWsReconnect);
    };
  }, [activeConvId, currentUser?.id, loadConversations, loadMessages, refreshSupportUnreadCount]);

  const emitTyping = useCallback((isTyping) => {
    if (!wsRef?.current || wsRef.current.readyState !== WebSocket.OPEN || !activeConv) return;
    try {
      wsRef.current.send(JSON.stringify({
        type: isTyping ? 'support_typing_start' : 'support_typing_stop',
        conversationId: activeConv.id,
        toUserId: activeConv.userId
      }));
    } catch {
      // ignore
    }
  }, [wsRef, activeConv]);

  const handleInputChange = (e) => {
    setMessageInput(e.target.value);
    emitTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => emitTyping(false), 2000);
  };

  const handleStatusChange = async (newStatus) => {
    if (!activeConvId) return;
    try {
      const res = await api.updateSupportConversationStatus(activeConvId, newStatus);
      if (res?.conversation) {
        setConversations(prev => prev.map(c => c.id === activeConvId ? { ...c, status: res.conversation.status } : c));
        showToast(`Status updated to ${STATUS_OPTIONS.find(s => s.value === newStatus)?.label || newStatus}`, 'success');
      }
    } catch (err) {
      showToast(err.message || 'Failed to update status', 'danger');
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
      showToast(err.message || 'Failed to send reply', 'danger');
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
      showToast(err.message || 'Failed to upload attachment', 'danger');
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
            fileName: uploaded.fileName || 'voice_reply.webm',
            fileSize: uploaded.fileSize || audioBlob.size,
            mimeType: uploaded.mimeType || 'audio/webm',
            duration
          });
          if (res?.message) {
            setMessages(prev => (prev.some(m => m.id === res.message.id) ? prev : [...prev, res.message]));
          }
        } catch (err) {
          showToast(err.message || 'Failed to send voice note', 'danger');
        } finally {
          setIsUploading(false);
          setUploadProgress(0);
        }
      };

      mediaRecorder.start(500);
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = setInterval(() => setRecordingTime(prev => prev + 1), 1000);
    } catch {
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

  const handleEnableNotifications = async () => {
    const res = await requestSupportNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') showToast('Background notifications enabled!', 'success');
  };

  const filteredConversations = useMemo(() => {
    return conversations.filter(c => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (c.userName && c.userName.toLowerCase().includes(q)) ||
        (c.garageName && c.garageName.toLowerCase().includes(q)) ||
        (c.userRole && c.userRole.toLowerCase().includes(q)) ||
        (c.subject && c.subject.toLowerCase().includes(q)) ||
        (c.lastMessageText && c.lastMessageText.toLowerCase().includes(q))
      );
    });
  }, [conversations, statusFilter, searchQuery]);

  const filteredMessages = useMemo(() => {
    if (!msgSearchQuery.trim()) return messages;
    const q = msgSearchQuery.toLowerCase();
    return messages.filter(m =>
      (m.text && m.text.toLowerCase().includes(q)) ||
      (m.fileName && m.fileName.toLowerCase().includes(q))
    );
  }, [messages, msgSearchQuery]);

  const statusCounts = useMemo(() => {
    const counts = { all: conversations.length, open: 0, in_progress: 0, resolved: 0 };
    conversations.forEach(c => {
      if (counts[c.status] !== undefined) counts[c.status]++;
    });
    return counts;
  }, [conversations]);

  const emojis = ['👍', '🙏', '🔧', '✅', '⚠️', '📄', '😊', '🎉'];

  return (
    <div className="sap-panel sap-messages-panel">
      <div className="sap-messages-layout">
        {/* Left: Support Conversations Sidebar */}
        <div className="sap-messages-sidebar">
          <div className="sap-messages-sidebar-hdr">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Support Inbox</h3>
              {notifPerm !== 'granted' && notifPerm !== 'unsupported' ? (
                <button
                  type="button"
                  className="sap-btn-xs sap-btn-primary"
                  onClick={handleEnableNotifications}
                  title="Enable background desktop notifications"
                >
                  <Bell size={12} /> Alerts
                </button>
              ) : notifPerm === 'granted' ? (
                <span title="Background alerts active" style={{ color: '#10b981', display: 'inline-flex' }}>
                  <BellRing size={15} />
                </span>
              ) : null}
            </div>

            <div className="sap-search-box" style={{ marginBottom: 10 }}>
              <Search size={14} />
              <input
                type="text"
                placeholder="Search sender, garage, role..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="sap-sup-filter-tabs">
              {STATUS_FILTERS.map(f => (
                <button
                  key={f.value}
                  type="button"
                  className={`sap-sup-filter-tab ${statusFilter === f.value ? 'active' : ''}`}
                  onClick={() => setStatusFilter(f.value)}
                >
                  {f.label} ({statusCounts[f.value] ?? 0})
                </button>
              ))}
            </div>
          </div>

          <div className="sap-conv-list">
            {loadingConvs ? (
              <div style={{ padding: 20, textAlign: 'center', opacity: 0.7 }}>Loading conversations...</div>
            ) : filteredConversations.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', opacity: 0.7 }}>No support conversations found.</div>
            ) : (
              filteredConversations.map(conv => {
                const isActive = activeConvId === conv.id;
                const stMeta = STATUS_OPTIONS.find(s => s.value === conv.status) || STATUS_OPTIONS[0];
                return (
                  <div
                    key={conv.id}
                    className={`sap-conv-item ${isActive ? 'active' : ''} ${conv.unreadCount > 0 ? 'unread' : ''}`}
                    onClick={() => setActiveConvId(conv.id)}
                  >
                    <div className="sap-conv-avatar">
                      {(conv.userName || conv.garageName || 'U').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="sap-conv-info">
                      <div className="sap-conv-top">
                        <span className="sap-conv-name">{conv.userName}</span>
                        {conv.lastMessageAt && (
                          <span className="sap-conv-time">{formatTime ? formatTime(conv.lastMessageAt) : ''}</span>
                        )}
                      </div>
                      <div className="sap-sup-conv-sub">
                        <span className="sap-sup-garage">{conv.garageName || 'Garage'}</span>
                        <span className="sap-sup-role">{conv.userRole}</span>
                        <span className={`sap-sup-status-pill ${stMeta.className}`}>{stMeta.label}</span>
                      </div>
                      <div className="sap-conv-bottom">
                        <span className="sap-conv-preview">
                          {conv.lastMessageText || 'No messages yet'}
                        </span>
                        {conv.unreadCount > 0 && (
                          <span className="sap-conv-badge">{conv.unreadCount}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Conversation Thread */}
        <div className="sap-messages-main">
          {activeConv ? (
            <>
              <div className="sap-chat-hdr">
                <div className="sap-chat-user">
                  <div className="sap-conv-avatar">
                    {(activeConv.userName || 'U').slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div className="sap-chat-name">{activeConv.userName}</div>
                      <span className="sap-sup-role">{activeConv.userRole}</span>
                    </div>
                    <div className="sap-chat-sub">
                      {isOtherTyping
                        ? 'Typing...'
                        : `${activeConv.garageName || 'Garage'} • ${formatDate ? formatDate(activeConv.createdAt) : ''}`}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div className="sap-search-box" style={{ width: 170 }}>
                    <Search size={13} />
                    <input
                      type="text"
                      placeholder="Filter history..."
                      value={msgSearchQuery}
                      onChange={e => setMsgSearchQuery(e.target.value)}
                    />
                  </div>
                  <select
                    className="sap-sup-status-select"
                    value={activeConv.status}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    title="Update conversation status"
                  >
                    {STATUS_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="sap-chat-body" ref={scrollRef}>
                {loadingMsgs ? (
                  <div className="sap-chat-empty">Loading message history...</div>
                ) : filteredMessages.length === 0 ? (
                  <div className="sap-chat-empty">No messages in this conversation yet.</div>
                ) : (
                  filteredMessages.map((msg, idx) => {
                    const isMe = isSuperAdminRole(msg.senderRole, msg.senderId);
                    const prevMsg = filteredMessages[idx - 1];
                    const dateStr = formatDate ? formatDate(msg.createdAt) : new Date(msg.createdAt).toLocaleDateString();
                    const prevDateStr = prevMsg
                      ? (formatDate ? formatDate(prevMsg.createdAt) : new Date(prevMsg.createdAt).toLocaleDateString())
                      : null;
                    const showDate = !prevMsg || dateStr !== prevDateStr;
                    const mediaUrl = resolveMediaUrl(msg.fileUrl);

                    return (
                      <React.Fragment key={msg.id}>
                        {showDate && <div className="sap-chat-date">{dateStr}</div>}
                        <div className={`sap-msg-row ${isMe ? 'me' : 'them'}`}>
                          <div className="sap-msg-bubble">
                            <div className="sap-sup-msg-sender">
                              <strong>{isMe ? 'Platform Owner' : msg.senderName}</strong>
                              <span>{isMe ? 'Super Admin' : msg.senderRole}</span>
                              {!isMe && msg.garageName && <span>• {msg.garageName}</span>}
                            </div>

                            {msg.type === 'text' && <p>{msg.text}</p>}

                            {msg.type === 'image' && (
                              <div className="sap-msg-media">
                                <img
                                  src={mediaUrl}
                                  alt={msg.fileName || 'Attachment'}
                                  onClick={() => setFullscreenImage({ fileData: mediaUrl, fileName: msg.fileName })}
                                />
                              </div>
                            )}

                            {msg.type === 'file' && (
                              <div className="sap-msg-file">
                                <FileText size={20} />
                                <div>
                                  <span>{msg.fileName || 'Document'}</span>
                                  {msg.fileSize && <small style={{ display: 'block', opacity: 0.7 }}>{formatBytes(msg.fileSize)}</small>}
                                </div>
                                <a href={mediaUrl} download={msg.fileName || 'document'} target="_blank" rel="noreferrer">
                                  <Download size={16} />
                                </a>
                              </div>
                            )}

                            {msg.type === 'audio' && (
                              <div className="sap-msg-audio">
                                <audio controls src={mediaUrl} preload="metadata" />
                                {msg.duration ? <span style={{ fontSize: '0.72rem', opacity: 0.75 }}>{formatDuration(msg.duration)}</span> : null}
                              </div>
                            )}

                            <div className="sap-msg-meta">
                              <span>
                                {formatTime ? formatTime(msg.createdAt) : new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {isMe && (
                                <span title={msg.status} style={{ display: 'inline-flex', alignItems: 'center' }}>
                                  {msg.status === 'read' ? (
                                    <CheckCheck size={14} style={{ color: '#38bdf8' }} />
                                  ) : msg.status === 'delivered' ? (
                                    <CheckCheck size={14} style={{ opacity: 0.75 }} />
                                  ) : (
                                    <Check size={14} style={{ opacity: 0.6 }} />
                                  )}
                                </span>
                              )}
                              <button
                                type="button"
                                className="sap-sup-del-btn"
                                onClick={() => handleDeleteMessage(msg.id)}
                                title="Delete message"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
              </div>

              {isUploading && (
                <div style={{ padding: '4px 16px', fontSize: '0.75rem', background: 'rgba(67,97,238,0.1)' }}>
                  Uploading attachment... {uploadProgress}%
                </div>
              )}

              <div className="sap-chat-footer">
                <form className="sap-chat-form" onSubmit={handleSend}>
                  <button
                    type="button"
                    className="sap-chat-tool"
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    title="Emoji"
                  >
                    <Smile size={18} />
                  </button>
                  <button
                    type="button"
                    className="sap-chat-tool"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading || isRecording}
                    title="Attach image or document"
                  >
                    <Paperclip size={18} />
                  </button>
                  <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    onChange={handleFileUpload}
                    accept="image/*,audio/*,.pdf,.doc,.docx,.txt,.xls,.xlsx,.csv,.zip"
                  />

                  {showEmojiPicker && (
                    <div className="sap-sup-emoji-popover">
                      {emojis.map(em => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            setMessageInput(prev => prev + em);
                            setShowEmojiPicker(false);
                          }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  {isRecording ? (
                    <div className="sap-recording-pill" style={{ flex: 1 }}>
                      <div className="recording-dot"></div>
                      <span>Recording... {formatDuration(recordingTime)}</span>
                      <button type="button" className="sap-btn-xs sap-btn-primary" onClick={stopRecording}>
                        <Square size={12} /> Stop & Send
                      </button>
                    </div>
                  ) : (
                    <input
                      type="text"
                      placeholder={`Reply to ${activeConv.userName}...`}
                      value={messageInput}
                      onChange={handleInputChange}
                      disabled={isUploading}
                    />
                  )}

                  <button
                    type={messageInput.trim() ? 'submit' : 'button'}
                    className={`sap-chat-send ${isRecording ? 'recording' : ''}`}
                    onClick={!messageInput.trim() ? (isRecording ? stopRecording : startRecording) : undefined}
                    disabled={isUploading || isSending}
                    title={messageInput.trim() ? 'Send reply' : (isRecording ? 'Stop & send' : 'Record voice message')}
                  >
                    {messageInput.trim() ? <Send size={18} /> : <Mic size={18} />}
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="sap-chat-placeholder">
              <MessageSquare size={64} />
              <h3>Support Inbox</h3>
              <p>Select a support conversation from the left to view history and reply.</p>
            </div>
          )}
        </div>
      </div>

      {fullscreenImage && (
        <div className="sap-lightbox" onClick={() => setFullscreenImage(null)}>
          <button type="button" className="sap-lightbox-close" onClick={() => setFullscreenImage(null)}>
            <X size={28} />
          </button>
          <div className="sap-lightbox-content" onClick={e => e.stopPropagation()}>
            <img src={fullscreenImage.fileData} alt="Fullscreen View" />
            <div className="sap-lightbox-footer">
              <a href={fullscreenImage.fileData} download={fullscreenImage.fileName || 'image'} className="sap-lightbox-download">
                <Download size={20} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SupportInboxPanel;
