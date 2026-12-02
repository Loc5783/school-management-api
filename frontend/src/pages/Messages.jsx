/**
 * Hộp thư Tin nhắn trực tiếp Giáo viên – Phụ huynh:
 * - Tối ưu độ tương phản chữ lớn (15px+) và nút bấm phân màu rõ ràng cho giáo viên lớn tuổi / mắt cận.
 * - Khi chưa có hội thoại, hiển thị ngay nút màu lớn "+ Chọn Phụ huynh để Nhắn tin" để nhìn vào biết cách dùng ngay.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import {
  deleteChatMessage,
  getChatContacts,
  getChatMessages,
  getConversationById,
  getConversations,
  markChatRead,
  openConversation,
  sendChatMessage,
  setChatArchived,
  updateChatMessage
} from '../api/chat';
import { getStoredUser } from '../utils/storage';

const timeLabel = (value) =>
  value
    ? new Date(value).toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit'
      })
    : '';

const errorText = (error, fallback) => error.response?.data?.message || fallback;

const QUICK_TEACHER_REPLIES = [
  'Dạ cô đã nhận được thông tin của gia đình ạ. Cô sẽ chú ý theo dõi bé hôm nay ạ!',
  'Hôm nay ở lớp con ăn ngoan, ngủ tốt và vui chơi hòa đồng cùng các bạn ạ.',
  'Nhờ bố/mẹ kiểm tra thêm Sổ chăm sóc hôm nay cô vừa cập nhật cho lớp nhé ạ.'
];

export default function Messages() {
  const [searchParams, setSearchParams] = useSearchParams();
  const conversationParam = searchParams.get('conversation');
  const currentUser = getStoredUser();
  const isTeacher = currentUser.role === 'teacher';

  const [threads, setThreads] = useState([]);
  const [threadPage, setThreadPage] = useState(1);
  const [threadTotalPages, setThreadTotalPages] = useState(0);
  const [contacts, setContacts] = useState([]);
  const [contactPage, setContactPage] = useState(1);
  const [contactTotalPages, setContactTotalPages] = useState(0);
  const [contactSearch, setContactSearch] = useState('');
  const [activeTab, setActiveTab] = useState('conversations');
  const [selectedId, setSelectedId] = useState('');
  const [selectedContact, setSelectedContact] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [editingMessage, setEditingMessage] = useState(null);

  const messagePaneRef = useRef(null);
  const contactSearchInputRef = useRef(null);
  const selectionRef = useRef('');

  const selected = threads.find((item) => item._id === selectedId) || selectedContact;

  const switchTab = (tab) => {
    setActiveTab(tab);
    setSelectedId('');
    setSelectedContact(null);
    setMessages([]);
    setEditingMessage(null);
    setDraft('');
    setSearchParams({});
    setNotice('');
    if (tab === 'contacts') {
      window.setTimeout(() => contactSearchInputRef.current?.focus(), 60);
    }
  };

  const loadThreads = useCallback(
    async (page = 1) => {
      const response = await getConversations({
        page,
        limit: 20,
        archived: activeTab === 'archived'
      });
      setThreads(response.data.data || []);
      setThreadPage(page);
      setThreadTotalPages(response.data.pagination?.totalPages || 0);
    },
    [activeTab]
  );

  const loadContacts = useCallback(async (page = 1, search = '') => {
    const response = await getChatContacts({ page, limit: 20, search });
    setContacts(response.data.data || []);
    setContactPage(page);
    setContactTotalPages(response.data.pagination?.totalPages || 0);
  }, []);

  const loadLatest = useCallback(async (id, initial = false) => {
    const pane = messagePaneRef.current;
    const nearBottom = !pane || pane.scrollHeight - pane.scrollTop - pane.clientHeight < 90;
    if (initial) setMessagesLoading(true);
    try {
      const response = await getChatMessages(id, { limit: 40 });
      if (selectionRef.current !== id) return;
      const recent = response.data.data || [];
      setMessages((old) => {
        if (initial) return recent;
        const merged = new Map([...old, ...recent].map((item) => [item._id, item]));
        return [...merged.values()].sort((a, b) => a._id.localeCompare(b._id));
      });
      if (initial) setHasMore(Boolean(response.data.hasMore));
      if (recent.length) {
        const readResponse = await markChatRead(id, recent[recent.length - 1]._id);
        setThreads((old) =>
          old.map((item) =>
            item._id === id ? { ...item, unreadCount: readResponse.data.unreadCount || 0 } : item
          )
        );
        window.dispatchEvent(new Event('chat:updated'));
      }
      if (initial || nearBottom) {
        window.requestAnimationFrame(() => {
          if (messagePaneRef.current) {
            messagePaneRef.current.scrollTop = messagePaneRef.current.scrollHeight;
          }
        });
      }
    } catch (error) {
      if (selectionRef.current === id) {
        if ([403, 404].includes(error.response?.status)) {
          setSelectedId('');
          setSelectedContact(null);
          setMessages([]);
        }
        setNotice(errorText(error, 'Không thể tải tin nhắn.'));
      }
    } finally {
      if (initial && selectionRef.current === id) setMessagesLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        await Promise.all([loadThreads(), loadContacts()]);
      } catch (error) {
        setNotice(errorText(error, 'Không thể tải hộp thư.'));
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadThreads, loadContacts]);

  useEffect(() => {
    if (!conversationParam) return undefined;
    let cancelled = false;
    getConversationById(conversationParam)
      .then((response) => {
        if (cancelled) return;
        setSelectedContact(response.data.data);
        setSelectedId(conversationParam);
        setNotice('');
      })
      .catch((error) => {
        if (cancelled) return;
        setSelectedId('');
        setSelectedContact(null);
        setNotice(errorText(error, 'Không thể mở cuộc trò chuyện.'));
      });
    return () => {
      cancelled = true;
    };
  }, [conversationParam]);

  useEffect(() => {
    if (!selectedId) return undefined;
    selectionRef.current = selectedId;
    const timer = window.setTimeout(() => loadLatest(selectedId, true), 0);
    return () => {
      window.clearTimeout(timer);
      selectionRef.current = '';
    };
  }, [selectedId, loadLatest]);

  useEffect(() => {
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        await loadThreads(threadPage);
        if (selectionRef.current) await loadLatest(selectionRef.current);
      } catch {
        // Lỗi mạng tạm thời sẽ hiện ở lần thao tác tiếp theo
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadThreads, loadLatest, threadPage]);

  const chooseThread = (item) => {
    setSelectedContact(item);
    setNotice('');
    setMessages([]);
    setEditingMessage(null);
    setDraft('');
    setSelectedId(item._id);
    setSearchParams({ conversation: item._id });
  };

  const chooseContact = async (item) => {
    setNotice('');
    try {
      const response = await openConversation({ userId: item.userId, studentId: item.studentId });
      const id = response.data.data._id;
      setSelectedContact({
        _id: id,
        otherUser: { _id: item.userId, profile: { fullName: item.fullName } },
        student: { _id: item.studentId, fullName: item.studentName, className: item.className }
      });
      setMessages([]);
      setEditingMessage(null);
      setDraft('');
      setSelectedId(id);
      setActiveTab('conversations');
      setSearchParams({ conversation: id });
      await loadThreads();
    } catch (error) {
      setNotice(errorText(error, 'Không thể mở cuộc trò chuyện.'));
    }
  };

  const loadOlder = async () => {
    if (!selectedId || !messages.length) return;
    try {
      const response = await getChatMessages(selectedId, { before: messages[0]._id, limit: 40 });
      setMessages((old) => [...(response.data.data || []), ...old]);
      setHasMore(Boolean(response.data.hasMore));
    } catch (error) {
      setNotice(errorText(error, 'Không thể tải tin nhắn cũ.'));
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!selectedId || !draft.trim() || sending) return;
    setSending(true);
    setNotice('');
    try {
      const response = editingMessage
        ? await updateChatMessage(selectedId, editingMessage._id, draft.trim())
        : await sendChatMessage(selectedId, draft.trim());
      setMessages((old) =>
        editingMessage
          ? old.map((item) => (item._id === editingMessage._id ? response.data.data : item))
          : [...old, response.data.data]
      );
      setDraft('');
      setEditingMessage(null);
      await loadThreads();
      window.requestAnimationFrame(() => {
        if (messagePaneRef.current) {
          messagePaneRef.current.scrollTop = messagePaneRef.current.scrollHeight;
        }
      });
    } catch (error) {
      setNotice(errorText(error, 'Không thể gửi tin nhắn.'));
    } finally {
      setSending(false);
    }
  };

  const beginEdit = (message) => {
    setEditingMessage(message);
    setDraft(message.body);
    setNotice('');
  };
  const cancelEdit = () => {
    setEditingMessage(null);
    setDraft('');
  };

  const removeMessage = async (message) => {
    if (!window.confirm('Xóa tin nhắn này? Nội dung sẽ không còn hiển thị với cả hai bên.')) return;
    try {
      const response = await deleteChatMessage(selectedId, message._id);
      setMessages((old) => old.map((item) => (item._id === message._id ? response.data.data : item)));
      if (editingMessage?._id === message._id) cancelEdit();
      await loadThreads(threadPage);
    } catch (error) {
      setNotice(errorText(error, 'Không thể xóa tin nhắn.'));
    }
  };

  const toggleArchive = async () => {
    if (!selectedId) return;
    const archived = activeTab !== 'archived';
    try {
      await setChatArchived(selectedId, archived);
      setSelectedId('');
      setSelectedContact(null);
      setMessages([]);
      setSearchParams({});
      await loadThreads(1);
      setNotice(archived ? 'Đã lưu trữ cuộc trò chuyện.' : 'Đã khôi phục cuộc trò chuyện.');
      window.dispatchEvent(new Event('chat:updated'));
    } catch (error) {
      setNotice(errorText(error, 'Không thể thay đổi trạng thái lưu trữ.'));
    }
  };

  const showThreadPagination = activeTab !== 'contacts' && threadTotalPages > 1;
  const showContactPagination = activeTab === 'contacts' && contactTotalPages > 1;

  return (
    <AppShell
      title={isTeacher ? 'Tin nhắn Phụ huynh Lớp' : 'Tin nhắn với Giáo viên'}
      subtitle={
        isTeacher
          ? 'Trao đổi riêng 1-1 với Phụ huynh theo từng bé trong lớp phụ trách.'
          : 'Trao đổi trực tiếp giữa Phụ huynh và Giáo viên phụ trách lớp của con.'
      }
      actions={
        <button
          type="button"
          className="button button-emerald"
          onClick={() => switchTab('contacts')}
        >
          <Icon name="plus" size={17} />
          {isTeacher
            ? `Chọn Phụ huynh để Nhắn tin (${contacts.length})`
            : `Chọn Giáo viên để Nhắn tin (${contacts.length})`}
        </button>
      }
    >
      <section className="chat-layout">
        <aside className="content-card chat-sidebar">
          <div className="chat-sidebar-heading">
            <span className="chat-icon">
              <Icon name="chat" size={21} />
            </span>
            <div>
              <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>
                LIÊN LẠC LỚP HỌC
              </p>
              <h2 style={{ fontSize: '18px', color: '#0f172a' }}>
                {activeTab === 'contacts'
                  ? `Danh bạ (${contacts.length})`
                  : activeTab === 'archived'
                    ? 'Hội thoại lưu trữ'
                    : `Hộp thư (${threads.length})`}
              </h2>
            </div>
          </div>

          {/* 3 Tab phân màu trực quan */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1.15fr 0.85fr',
              gap: 6,
              marginBottom: 12
            }}
          >
            <button
              type="button"
              onClick={() => switchTab('conversations')}
              style={{
                minHeight: 40,
                borderRadius: 9,
                border: activeTab === 'conversations' ? '1.5px solid #1B6B32' : '1px solid #cbd5e1',
                background: activeTab === 'conversations' ? '#237B3D' : '#FAF3DF',
                color: activeTab === 'conversations' ? '#ffffff' : '#0f172a',
                fontWeight: 800,
                fontSize: '13.5px',
                cursor: 'pointer'
              }}
            >
              Hộp thư
            </button>
            <button
              type="button"
              onClick={() => switchTab('contacts')}
              style={{
                minHeight: 40,
                borderRadius: 9,
                border: activeTab === 'contacts' ? '1.5px solid #047857' : '1px solid #cbd5e1',
                background: activeTab === 'contacts' ? '#059669' : '#ecfdf5',
                color: activeTab === 'contacts' ? '#ffffff' : '#065f46',
                fontWeight: 800,
                fontSize: '13.5px',
                cursor: 'pointer'
              }}
            >
              Danh bạ ({contacts.length})
            </button>
            <button
              type="button"
              onClick={() => switchTab('archived')}
              style={{
                minHeight: 40,
                borderRadius: 9,
                border: activeTab === 'archived' ? '1.5px solid #b45309' : '1px solid #cbd5e1',
                background: activeTab === 'archived' ? '#d97706' : '#FAF3DF',
                color: activeTab === 'archived' ? '#ffffff' : '#334155',
                fontWeight: 700,
                fontSize: '13.5px',
                cursor: 'pointer'
              }}
            >
              Lưu trữ
            </button>
          </div>

          {activeTab === 'contacts' && (
            <form
              className="chat-search"
              onSubmit={(event) => {
                event.preventDefault();
                loadContacts(1, contactSearch).catch((error) =>
                  setNotice(errorText(error, 'Không thể tìm danh bạ.'))
                );
              }}
              style={{ marginBottom: 10 }}
            >
              <Icon name="search" size={17} />
              <input
                ref={contactSearchInputRef}
                value={contactSearch}
                onChange={(event) => setContactSearch(event.target.value)}
                placeholder="Gõ tên phụ huynh hoặc tên bé..."
                aria-label="Tìm danh bạ"
                style={{ fontSize: '14.5px', color: '#0f172a' }}
              />
              <button type="submit" style={{ fontWeight: 800 }}>
                Tìm
              </button>
            </form>
          )}

          <div className="chat-list">
            {loading ? (
              <div className="inline-loader" style={{ fontSize: '14.5px', color: '#334155' }}>
                Đang tải hộp thư...
              </div>
            ) : activeTab !== 'contacts' ? (
              threads.length ? (
                threads.map((item) => (
                  <button
                    key={item._id}
                    type="button"
                    className={`chat-list-item ${selectedId === item._id ? 'active' : ''} ${
                      item.unreadCount > 0 ? 'unread' : ''
                    }`}
                    onClick={() => chooseThread(item)}
                  >
                    <span className="chat-avatar">
                      {item.otherUser?.profile?.fullName?.charAt(0) || 'N'}
                    </span>
                    <span>
                      <strong style={{ fontSize: '15px', color: '#0f172a' }}>
                        {item.otherUser?.profile?.fullName || 'Người dùng'}
                      </strong>
                      <small style={{ fontSize: '13px', color: '#1B6B32', fontWeight: 700 }}>
                        Bé: {item.student?.fullName || 'Học sinh'}
                        {item.student?.className ? ` (${item.student.className})` : ''}
                      </small>
                      <em style={{ fontSize: '13.5px', color: '#334155', fontStyle: 'normal' }}>
                        {item.lastMessageText || 'Bấm để bắt đầu nhắn tin'}
                      </em>
                    </span>
                    {item.unreadCount > 0 && (
                      <span
                        className="chat-unread-dot"
                        aria-label={`${item.unreadCount} tin nhắn chưa đọc`}
                      />
                    )}
                  </button>
                ))
              ) : (
                <div
                  style={{
                    padding: '18px 14px',
                    borderRadius: 12,
                    background: '#FAF3DF',
                    border: '1px dashed #94a3b8',
                    textAlign: 'center',
                    color: '#1e293b'
                  }}
                >
                  <p style={{ margin: '0 0 10px', fontSize: '14.5px', fontWeight: 700 }}>
                    {activeTab === 'archived'
                      ? 'Chưa có cuộc trò chuyện nào trong mục Lưu trữ.'
                      : 'Chưa có cuộc trò chuyện nào.'}
                  </p>
                  {activeTab !== 'archived' && (
                    <button
                      type="button"
                      className="button button-soft-emerald"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={() => switchTab('contacts')}
                    >
                      <Icon name="users" size={16} />
                      Mở Danh bạ ({contacts.length}) để gửi tin
                    </button>
                  )}
                </div>
              )
            ) : contacts.length ? (
              contacts.map((item) => (
                <button
                  key={`${item.userId}-${item.studentId}`}
                  type="button"
                  className="chat-list-item"
                  onClick={() => chooseContact(item)}
                >
                  <span className="chat-avatar">{item.fullName.charAt(0)}</span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>{item.fullName}</strong>
                    <small style={{ fontSize: '13.5px', color: '#047857', fontWeight: 700 }}>
                      Bé: {item.studentName}
                    </small>
                    <em style={{ fontSize: '13px', color: '#334155', fontStyle: 'normal', fontWeight: 600 }}>
                      Lớp {item.className}
                    </em>
                  </span>
                  <Icon name="chevronRight" size={17} />
                </button>
              ))
            ) : (
              <div
                style={{
                  padding: '18px 14px',
                  borderRadius: 12,
                  background: '#fffbeb',
                  border: '1px solid #fcd34d',
                  color: '#0f172a',
                  fontSize: '14px',
                  lineHeight: 1.5
                }}
              >
                <strong style={{ display: 'block', color: '#92400e', marginBottom: 4 }}>
                  Chưa có Phụ huynh nào trong Danh bạ lớp
                </strong>
                Danh bạ tự động hiển thị khi giáo viên đã được phân công lớp và học sinh trong lớp đã có tài khoản Phụ huynh liên kết.
              </div>
            )}
          </div>

          {showThreadPagination && (
            <div className="chat-pagination">
              <button
                type="button"
                disabled={threadPage <= 1}
                onClick={() =>
                  loadThreads(threadPage - 1).catch((error) =>
                    setNotice(errorText(error, 'Không thể tải trang.'))
                  )
                }
              >
                ‹ Trước
              </button>
              <span style={{ fontWeight: 700, color: '#0f172a' }}>
                Trang {threadPage}/{threadTotalPages}
              </span>
              <button
                type="button"
                disabled={threadPage >= threadTotalPages}
                onClick={() =>
                  loadThreads(threadPage + 1).catch((error) =>
                    setNotice(errorText(error, 'Không thể tải trang.'))
                  )
                }
              >
                Sau ›
              </button>
            </div>
          )}

          {showContactPagination && (
            <div className="chat-pagination">
              <button
                type="button"
                disabled={contactPage <= 1}
                onClick={() =>
                  loadContacts(contactPage - 1, contactSearch).catch((error) =>
                    setNotice(errorText(error, 'Không thể tải trang.'))
                  )
                }
              >
                ‹ Trước
              </button>
              <span style={{ fontWeight: 700, color: '#0f172a' }}>
                Trang {contactPage}/{contactTotalPages}
              </span>
              <button
                type="button"
                disabled={contactPage >= contactTotalPages}
                onClick={() =>
                  loadContacts(contactPage + 1, contactSearch).catch((error) =>
                    setNotice(errorText(error, 'Không thể tải trang.'))
                  )
                }
              >
                Sau ›
              </button>
            </div>
          )}
        </aside>

        <section className="content-card chat-room">
          {selected ? (
            <>
              <div className="chat-room-heading">
                <span className="chat-avatar large">
                  {selected.otherUser?.profile?.fullName?.charAt(0) || 'N'}
                </span>
                <div>
                  <h2 style={{ fontSize: '19px', color: '#0f172a' }}>
                    {selected.otherUser?.profile?.fullName || 'Người dùng'}
                  </h2>
                  <p style={{ fontSize: '14px', color: '#334155', fontWeight: 600 }}>
                    {currentUser.role === 'parent' ? 'Giáo viên lớp' : 'Phụ huynh'} · Trao đổi về bé{' '}
                    <strong style={{ color: '#1B6B32' }}>{selected.student?.fullName}</strong>
                    {selected.student?.className ? ` · Lớp ${selected.student.className}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-soft-amber"
                  onClick={toggleArchive}
                >
                  {activeTab === 'archived' ? 'Khôi phục hộp thư' : 'Đưa vào Lưu trữ'}
                </button>
              </div>

              {notice && (
                <div className="chat-notice" role="alert" style={{ fontSize: '14px', fontWeight: 700 }}>
                  {notice}
                </div>
              )}

              <div className="chat-messages" ref={messagePaneRef} aria-live="polite">
                {hasMore && (
                  <button type="button" className="button button-soft-blue" style={{ margin: '0 auto 10px' }} onClick={loadOlder}>
                    Xem tin nhắn cũ hơn
                  </button>
                )}

                {messagesLoading ? (
                  <div className="chat-placeholder" style={{ fontSize: '15px', color: '#334155' }}>
                    Đang tải nội dung trò chuyện...
                  </div>
                ) : messages.length ? (
                  messages.map((item) => {
                    const mine = String(item.senderId) === String(currentUser._id);
                    return (
                      <article
                        key={item._id}
                        className={`chat-bubble ${mine ? 'mine' : ''} ${item.deleted ? 'deleted' : ''}`}
                      >
                        {item.deleted ? (
                          <p className="chat-deleted-text">Tin nhắn đã được thu hồi</p>
                        ) : (
                          <p style={{ fontSize: '15px', lineHeight: 1.5 }}>{item.body}</p>
                        )}
                        <div className="chat-message-meta">
                          <time dateTime={item.createdAt} style={{ fontSize: '12.5px' }}>
                            {timeLabel(item.createdAt)}
                            {item.edited ? ' · Đã sửa' : ''}
                          </time>
                          {mine && !item.deleted && (
                            <span className="chat-message-actions">
                              <button type="button" style={{ fontWeight: 700 }} onClick={() => beginEdit(item)}>
                                Sửa
                              </button>
                              <button
                                type="button"
                                style={{ fontWeight: 700, color: '#fecdd3' }}
                                onClick={() => removeMessage(item)}
                              >
                                Xóa
                              </button>
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="chat-placeholder">
                    <Icon name="chat" size={38} />
                    <strong style={{ fontSize: '17px', color: '#0f172a' }}>
                      Bắt đầu trao đổi về bé {selected.student?.fullName}
                    </strong>
                    <span style={{ fontSize: '14.5px', color: '#334155' }}>
                      Nhập nội dung bên dưới hoặc chọn câu mẫu nhanh để gửi tin đầu tiên.
                    </span>
                  </div>
                )}
              </div>

              {isTeacher && !editingMessage && (
                <div style={{ padding: '6px 16px 0', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {QUICK_TEACHER_REPLIES.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      className="teacher-quick-chip"
                      onClick={() => setDraft(sample)}
                    >
                      + {sample.slice(0, 46)}...
                    </button>
                  ))}
                </div>
              )}

              <form className={`chat-composer ${editingMessage ? 'is-editing' : ''}`} onSubmit={submit}>
                {editingMessage && (
                  <div className="chat-editing-banner">
                    <span>
                      <b>Đang chỉnh sửa tin nhắn</b>
                      <small>Nội dung lưu lại sẽ hiển thị nhãn “Đã sửa”</small>
                    </span>
                    <button type="button" className="button button-secondary" onClick={cancelEdit}>
                      Hủy sửa
                    </button>
                  </div>
                )}
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Nhập tin nhắn rõ ràng gửi Phụ huynh / Giáo viên (nhấn Enter để gửi)..."
                  aria-label="Nội dung tin nhắn"
                  maxLength={2000}
                  rows={2}
                  style={{ fontSize: '15px', color: '#0f172a' }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <button
                  className="button button-emerald"
                  type="submit"
                  disabled={sending || !draft.trim()}
                >
                  <Icon name={editingMessage ? 'check' : 'send'} size={18} />
                  {sending ? 'Đang gửi...' : editingMessage ? 'Lưu chỉnh sửa' : 'Gửi tin nhắn'}
                </button>
              </form>
            </>
          ) : (
            <div className="chat-placeholder chat-welcome" style={{ padding: '32px 24px' }}>
              <Icon name="chat" size={48} />
              <h2 style={{ fontSize: '21px', color: '#0f172a', margin: '8px 0 6px' }}>
                {isTeacher ? 'Trao đổi trực tiếp với Phụ huynh học sinh' : 'Liên lạc cùng Giáo viên phụ trách lớp'}
              </h2>
              <p style={{ fontSize: '15px', color: '#334155', maxWidth: 480, lineHeight: 1.55, marginBottom: 16 }}>
                Chọn một cuộc trò chuyện ở cột bên trái, hoặc bấm nút màu xanh bên dưới để mở{' '}
                <strong>Danh bạ lớp</strong> và gửi tin nhắn ngay.
              </p>
              <button
                type="button"
                className="button button-emerald"
                onClick={() => switchTab('contacts')}
              >
                <Icon name="users" size={18} />
                {isTeacher
                  ? `Mở Danh bạ Phụ huynh Lớp (${contacts.length} liên hệ)`
                  : `Mở Danh bạ Giáo viên (${contacts.length} liên hệ)`}
              </button>
              {notice && (
                <span className="chat-notice" role="alert" style={{ marginTop: 12, fontSize: '14px' }}>
                  {notice}
                </span>
              )}
            </div>
          )}
        </section>
      </section>
    </AppShell>
  );
}
