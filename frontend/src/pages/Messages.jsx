/**
 * @fileoverview Trung tâm Tin nhắn Thông minh Giáo viên – Phụ huynh (`Messages.jsx`).
 *
 * Thiết kế đặt trải nghiệm người dùng lên hàng đầu:
 * - Hỗ trợ đầy đủ Giáo viên Chủ nhiệm, Giáo viên Phụ lớp / Bảo mẫu và Giáo viên Dạy thay.
 * - Tích hợp Tìm kiếm tức thời (Live Search), Bộ lọc Lớp học thông minh, Thẻ ngữ cảnh nhanh của bé
 *   (Dị ứng, Lớp, SĐT, Lối tắt Sổ chăm sóc / Điểm danh) và Bộ câu mẫu phân nhóm theo chủ đề mầm non
 *   cho cả Giáo viên lẫn Phụ huynh.
 * - Khi chưa chọn cuộc trò chuyện, hiển thị ngay Danh bạ gợi ý 1 chạm ngay giữa màn hình để nhắn tin tức thì.
 * - Khoảng đệm thoáng đãng (18px–24px), không có phần tử nào bị dính sát viền thẻ, đồng bộ 100% tông Hoa Nắng.
 */
import { confirmAction } from '../utils/confirmDialog';
import { isNegativeHealthValue } from '../utils/healthDeclarationNormalizer';

const filterRealAllergyLabels = (list) =>
  Array.isArray(list) ? list.filter((label) => label && !isNegativeHealthValue(label)) : [];
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
    ? new Date(value).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit'
    })
    : '';

const dateGroupLabel = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) return 'Hôm nay';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();
  if (isYesterday) return 'Hôm qua';

  return d.toLocaleDateString('vi-VN', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

const shortRelativeTime = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
};

const errorText = (error, fallback) => error?.response?.data?.message || fallback;

const TEACHER_SMART_TEMPLATES = {
  care: {
    label: 'Ăn ngủ',
    items: [
      'Hôm nay ở lớp con ăn hết suất, ngủ trưa sâu giấc và chơi rất ngoan cùng các bạn ạ.',
      'Trưa nay con ăn hơi chậm hơn mọi ngày một chút, cô đã động viên con uống thêm sữa chiều rồi ạ.',
      'Cô vừa cập nhật Sổ chăm sóc hôm nay của con, nhờ bố/mẹ mở xem thêm chi tiết nhé ạ.'
    ]
  },
  health: {
    label: 'Sức khỏe & Thuốc',
    items: [
      'Dạ cô đã nhận được thuốc và lời dặn của gia đình, cô sẽ cho con uống đúng giờ và theo dõi sát ạ.',
      'Hôm nay thời tiết chuyển lạnh, ngày mai nhờ bố/mẹ chuẩn bị thêm áo ấm trong ba lô cho con nhé ạ.',
      'Ở lớp con hơi húng hắng ho nhẹ nhưng vẫn chơi ngoan, tối về bố/mẹ theo dõi thêm giúp cô nhé ạ.'
    ]
  },
  pickup: {
    label: 'Đón trả trẻ',
    items: [
      'Dạ cô đã ghi nhận thông tin người đón hộ hôm nay. Nhờ gia đình nhắc người đón mang theo CCCD để đối chiếu tại cổng ạ.',
      'Dạ không sao ạ, chiều nay cô sẽ trông con ở lớp chờ bố/mẹ tới đón ạ.',
      'Cô vừa bàn giao bé cho gia đình đón về an toàn lúc chiều nay rồi ạ.'
    ]
  },
  general: {
    label: 'Phối hợp lớp',
    items: [
      'Dạ cô đã nhận được thông tin của gia đình ạ. Cô sẽ chú ý theo dõi bé hôm nay ạ!',
      'Hôm nay con tham gia hoạt động tạo hình và vận động rất hào hứng, cô khen con nhiều lắm ạ.',
      'Nhờ bố/mẹ kiểm tra thông báo hoạt động tuần này của lớp để chuẩn bị đồ dùng cho con nhé ạ.'
    ]
  }
};

const PARENT_SMART_TEMPLATES = {
  care: {
    label: 'Ăn ngủ',
    items: [
      'Nhờ các cô hôm nay động viên con ăn thêm rau và uống đủ nước ấm giúp gia đình với ạ.',
      'Tối qua ở nhà con ngủ hơi muộn, trưa nay nhờ các cô để ý giấc ngủ của con giúp mẹ nhé ạ.',
      'Cho gia đình hỏi hôm nay ở lớp con ăn trưa và ngủ có ngoan không ạ?'
    ]
  },
  health: {
    label: 'Sức khỏe & Dặn thuốc',
    items: [
      'Sáng nay con hơi sổ mũi nhẹ, gia đình có gửi kèm nước muối sinh lý trong ba lô nhờ các cô nhỏ giúp con ạ.',
      'Nhờ các cô lưu ý thực đơn hôm nay giúp con tránh các món con bị dị ứng nhé ạ. Gia đình cảm ơn cô!',
      'Hôm nay con mới đi học lại sau đợt ốm, nhờ các cô theo dõi thêm sức khỏe của con giúp gia đình ạ.'
    ]
  },
  pickup: {
    label: 'Đón trả trẻ',
    items: [
      'Chiều nay bố/mẹ kẹt xe nên xin phép đón con muộn khoảng 15–20 phút, nhờ các cô trông giúp con nhé ạ.',
      'Hôm nay ông/bà sẽ tới trường đón con thay bố mẹ, gia đình đã đăng ký người đón trên ứng dụng rồi ạ.',
      'Gia đình đã đón bé về tới nhà an toàn rồi ạ, cảm ơn các cô rất nhiều!'
    ]
  },
  general: {
    label: 'Trao đổi chung',
    items: [
      'Dạ gia đình đã nhận được tin nhắn của cô rồi ạ. Cảm ơn các cô đã chăm sóc con chu đáo!',
      'Gia đình vừa hoàn tất thanh toán học phí tháng này cho bé, nhờ nhà trường kiểm tra giúp ạ.',
      'Nhờ cô hướng dẫn thêm giúp gia đình hoạt động tuần này để bố mẹ ôn bài cùng con ở nhà nhé ạ.'
    ]
  }
};

export default function Messages() {
  const [searchParams, setSearchParams] = useSearchParams();
  const conversationParam = searchParams.get('conversation');
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const myUserId = String(currentUser?._id || currentUser?.id || '');
  const isTeacher = currentUser?.role === 'teacher';

  useEffect(() => {
    const syncUser = () => setCurrentUser(getStoredUser());
    window.addEventListener('user-updated', syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('user-updated', syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, []);

  const [threads, setThreads] = useState([]);
  const [threadPage, setThreadPage] = useState(1);
  const [threadTotalPages, setThreadTotalPages] = useState(0);
  const [contacts, setContacts] = useState([]);
  const [contactMeta, setContactMeta] = useState({
    classrooms: [],
    totalStudentsInScope: 0,
    unlinkedStudentsCount: 0
  });
  const [contactPage, setContactPage] = useState(1);
  const [contactTotalPages, setContactTotalPages] = useState(0);
  const [contactTotalCount, setContactTotalCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClassroomFilter, setSelectedClassroomFilter] = useState('ALL');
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
  const [recallingMessageId, setRecallingMessageId] = useState('');
  const [archivingChat, setArchivingChat] = useState(false);
  const [editingMessage, setEditingMessage] = useState(null);
  const [templateCategory, setTemplateCategory] = useState('care');
  const [showTemplates, setShowTemplates] = useState(false);
  const [mobileListHidden, setMobileListHidden] = useState(Boolean(conversationParam));

  const messagePaneRef = useRef(null);
  const searchInputRef = useRef(null);
  const composerInputRef = useRef(null);
  const selectionRef = useRef('');

  const templateGroups = isTeacher ? TEACHER_SMART_TEMPLATES : PARENT_SMART_TEMPLATES;
  const selected = threads.find((item) => item._id === selectedId) || selectedContact;

  const switchTab = (tab) => {
    setActiveTab(tab);
    setNotice('');
    setMobileListHidden(false);
    if (tab === 'contacts') {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  };

  const loadThreads = useCallback(
    async (page = 1) => {
      const response = await getConversations({
        page,
        limit: 30,
        archived: activeTab === 'archived'
      });
      setThreads(response.data.data || []);
      setThreadPage(page);
      setThreadTotalPages(response.data.pagination?.totalPages || 0);
      return response.data.data || [];
    },
    [activeTab]
  );

  const loadContacts = useCallback(
    async (page = 1, search = '', classroomId = 'ALL') => {
      const response = await getChatContacts({
        page,
        limit: 30,
        search: search.trim() || undefined,
        classroomId: classroomId !== 'ALL' ? classroomId : undefined
      });
      const list = response.data.data || [];
      setContacts(list);
      setContactPage(page);
      setContactTotalPages(response.data.pagination?.totalPages || 0);
      setContactTotalCount(response.data.pagination?.total ?? list.length);
      if (response.data.meta) {
        setContactMeta(response.data.meta);
      }
      return list;
    },
    []
  );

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

  // Tải lần đầu: nếu chưa có hội thoại nào mà có Danh bạ lớp -> tự mở sẵn tab Danh bạ để nhắn ngay không cần bấm thêm
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const [loadedThreads, loadedContacts] = await Promise.all([
          loadThreads(1),
          loadContacts(1, '', 'ALL')
        ]);
        if (
          !cancelled &&
          !conversationParam &&
          activeTab === 'conversations' &&
          loadedThreads.length === 0 &&
          loadedContacts.length > 0
        ) {
          setActiveTab('contacts');
        }
      } catch (error) {
        if (!cancelled) {
          setNotice(errorText(error, 'Không thể tải hộp thư.'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tự tải lại khi đổi giữa Hộp thư <-> Lưu trữ
  useEffect(() => {
    if (activeTab === 'contacts') return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      loadThreads(1).catch((error) => {
        if (!cancelled) setNotice(errorText(error, 'Không thể tải danh sách hội thoại.'));
      });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, loadThreads]);

  // Tìm kiếm tức thời (Live Search) có debounce 220ms cho Danh bạ & Bộ lọc Lớp
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      loadContacts(1, searchQuery, selectedClassroomFilter).catch((error) => {
        if (!cancelled) setNotice(errorText(error, 'Không thể lọc danh bạ liên hệ.'));
      });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, selectedClassroomFilter, loadContacts]);

  useEffect(() => {
    if (!conversationParam) return undefined;
    let cancelled = false;
    getConversationById(conversationParam)
      .then((response) => {
        if (cancelled) return;
        setSelectedContact(response.data.data);
        setSelectedId(conversationParam);
        setMobileListHidden(true);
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
        if (activeTab !== 'contacts') {
          await loadThreads(threadPage);
        }
        if (selectionRef.current) await loadLatest(selectionRef.current);
      } catch {
        // Lỗi mạng tạm thời sẽ tự đồng bộ ở nhịp tiếp theo
      }
    }, 7000);
    return () => window.clearInterval(timer);
  }, [activeTab, loadThreads, loadLatest, threadPage]);

  // Lọc tức thời danh sách Hộp thư / Lưu trữ trên giao diện theo từ khóa & lớp học
  const visibleThreads = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('vi');
    return threads.filter((item) => {
      if (
        selectedClassroomFilter !== 'ALL' &&
        String(item.student?.classroomId || '') !== selectedClassroomFilter
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.otherUser?.profile?.fullName,
        item.otherUser?.relationLabel,
        item.student?.fullName,
        item.student?.studentCode,
        item.student?.className,
        item.lastMessageText
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('vi');
      return hay.includes(q);
    });
  }, [threads, searchQuery, selectedClassroomFilter]);

  const totalUnreadThreads = useMemo(
    () => threads.reduce((acc, item) => acc + (item.unreadCount > 0 ? 1 : 0), 0),
    [threads]
  );

  // Gom tin nhắn kèm dải phân cách ngày ("Hôm nay", "Hôm qua", ...)
  const groupedMessages = useMemo(() => {
    const rows = [];
    let lastDateKey = '';
    for (const msg of messages) {
      const label = dateGroupLabel(msg.createdAt);
      if (label && label !== lastDateKey) {
        lastDateKey = label;
        rows.push({ type: 'divider', id: `div-${label}-${msg._id}`, label });
      }
      rows.push({ type: 'message', id: msg._id, item: msg });
    }
    return rows;
  }, [messages]);

  const chooseThread = (item) => {
    setSelectedContact(item);
    setNotice('');
    setMessages([]);
    setEditingMessage(null);
    setDraft('');
    setSelectedId(item._id);
    setMobileListHidden(true);
    setSearchParams({ conversation: item._id });
  };

  const chooseContact = async (item) => {
    setNotice('');
    try {
      const response = await openConversation({ userId: item.userId, studentId: item.studentId });
      const id = response.data.data._id;
      setSelectedContact({
        _id: id,
        otherUser: {
          _id: item.userId,
          profile: { fullName: item.fullName, phone: item.phone || '' },
          relationLabel: item.roleBadge || (isTeacher ? 'Phụ huynh' : 'Giáo viên lớp')
        },
        student: {
          _id: item.studentId,
          fullName: item.studentName,
          studentCode: item.studentCode || '',
          classroomId: item.classroomId || '',
          className: item.className || '',
          allergies: item.allergies || []
        }
      });
      setMessages([]);
      setEditingMessage(null);
      setDraft('');
      setSelectedId(id);
      setActiveTab('conversations');
      setMobileListHidden(true);
      setSearchParams({ conversation: id });
      await loadThreads(1);
      window.setTimeout(() => composerInputRef.current?.focus(), 80);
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
      await loadThreads(1);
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

  const handleInsertTemplate = (text) => {
    setDraft((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return text;
      if (trimmed.includes(text)) return prev;
      return `${trimmed} ${text}`;
    });
    window.setTimeout(() => composerInputRef.current?.focus(), 30);
  };

  const beginEdit = (message) => {
    setEditingMessage(message);
    setDraft(message.body);
    setNotice('');
    window.setTimeout(() => composerInputRef.current?.focus(), 30);
  };

  const cancelEdit = () => {
    setEditingMessage(null);
    setDraft('');
  };

  const removeMessage = async (message) => {
    if (!selectedId || !message?._id || recallingMessageId) return;
    if (!(await confirmAction('Thu hồi tin nhắn này? Nội dung sẽ không còn hiển thị với cả hai bên.'))) return;
    setRecallingMessageId(String(message._id));
    try {
      const response = await deleteChatMessage(selectedId, message._id);
      setMessages((old) => old.map((item) => (item._id === message._id ? response.data.data : item)));
      if (editingMessage?._id === message._id) cancelEdit();
      await loadThreads(threadPage);
    } catch (error) {
      setNotice(errorText(error, 'Không thể thu hồi tin nhắn.'));
    } finally {
      setRecallingMessageId('');
    }
  };

  const toggleArchive = async () => {
    if (!selectedId || archivingChat) return;
    const archived = activeTab !== 'archived';
    const peerLabel = selected?.otherUser?.profile?.fullName || 'người dùng này';
    const confirmMsg = archived
      ? `Xác nhận lưu trữ cuộc trò chuyện với ${peerLabel}? Bạn vẫn có thể mở lại bất kỳ lúc nào tại tab Lưu trữ.`
      : `Xác nhận khôi phục cuộc trò chuyện với ${peerLabel} về Hộp thư chính?`;
    if (!(await confirmAction(confirmMsg))) return;
    setArchivingChat(true);
    try {
      await setChatArchived(selectedId, archived);
      setSelectedId('');
      setSelectedContact(null);
      setMessages([]);
      setMobileListHidden(false);
      setSearchParams({});
      await loadThreads(1);
      setNotice(archived ? 'Đã chuyển cuộc trò chuyện vào mục Lưu trữ.' : 'Đã khôi phục cuộc trò chuyện về Hộp thư.');
      window.dispatchEvent(new Event('chat:updated'));
    } catch (error) {
      setNotice(errorText(error, 'Không thể thay đổi trạng thái lưu trữ.'));
    } finally {
      setArchivingChat(false);
    }
  };

  const showThreadPagination = activeTab !== 'contacts' && threadTotalPages > 1;
  const showContactPagination = activeTab === 'contacts' && contactTotalPages > 1;
  const assignedClassNames = contactMeta.classrooms.map((c) => c.name).join(', ');
  const activeAllergies = filterRealAllergyLabels(selected?.student?.allergies);
  const otherPhone = selected?.otherUser?.profile?.phone || '';

  return (
    <AppShell
      title={isTeacher ? 'Tin nhắn Phụ huynh' : 'Tin nhắn Giáo viên'}
      subtitle=""
      actions={
        <button
          type="button"
          className="button button-primary"
          onClick={() => switchTab('contacts')}
        >
          <Icon name="plus" size={16} />
          <span>{isTeacher ? `Danh bạ (${contactTotalCount})` : `Chọn Giáo viên (${contactTotalCount})`}</span>
        </button>
      }
    >
      <section className={`chat-layout hn-smart-chat-layout ${mobileListHidden && selected ? 'is-mobile-room-open' : ''}`}>
        {/* ================= CỘT TRÁI: HỘP THƯ & DANH BẠ THÔNG MINH ================= */}
        <aside className="content-card chat-sidebar hn-smart-chat-sidebar">
          <div className="hn-chat-sidebar-top">
            <div className="hn-chat-sidebar-title-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                <span className="chat-icon">
                  <Icon name="chat" size={20} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="card-kicker" style={{ margin: 0, color: '#1B6B32', fontWeight: 800 }}>
                    {isTeacher ? 'LIÊN LẠC LỚP HỌC' : 'KẾT NỐI NHÀ TRƯỜNG'}
                  </p>
                  <h2 style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 800, color: '#1B2A38' }}>
                    {activeTab === 'contacts'
                      ? `Danh bạ (${contactTotalCount})`
                      : activeTab === 'archived'
                        ? `Lưu trữ (${visibleThreads.length})`
                        : `Hộp thư (${visibleThreads.length})`}
                  </h2>
                </div>
              </div>
              {assignedClassNames && (
                <span className="hn-chat-class-pill" title={`Lớp phụ trách: ${assignedClassNames}`}>
                  {contactMeta.classrooms.length === 1
                    ? `Lớp ${assignedClassNames}`
                    : `${contactMeta.classrooms.length} lớp`}
                </span>
              )}
            </div>

            {/* Thanh 3 Tab đồng bộ 100% tông xanh lá Hoa Nắng, có khoảng đệm chuẩn không sát lề */}
            <div className="hn-chat-segmented-tabs" role="tablist" aria-label="Chế độ xem tin nhắn">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'conversations'}
                className={activeTab === 'conversations' ? 'active' : ''}
                onClick={() => switchTab('conversations')}
              >
                <span>Hộp thư</span>
                {totalUnreadThreads > 0 && <b className="hn-chat-tab-badge">{totalUnreadThreads}</b>}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'contacts'}
                className={activeTab === 'contacts' ? 'active' : ''}
                onClick={() => switchTab('contacts')}
              >
                <span>Danh bạ ({contactTotalCount})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'archived'}
                className={activeTab === 'archived' ? 'active' : ''}
                onClick={() => switchTab('archived')}
              >
                <span>Lưu trữ</span>
              </button>
            </div>

            {/* Ô Tìm kiếm tức thời (Live Search) dùng chung cho mọi Tab */}
            <div className="hn-chat-live-search">
              <Icon name="search" size={16} />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={
                  isTeacher
                    ? 'Tìm tức thời theo tên bé, phụ huynh, SĐT...'
                    : 'Tìm theo tên cô giáo hoặc tên bé...'
                }
                aria-label="Tìm kiếm tin nhắn và danh bạ"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="hn-chat-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Bộ lọc nhanh theo Lớp học (khi phụ trách nhiều lớp hoặc có nhiều bé) */}
            {contactMeta.classrooms.length > 1 && (
              <div className="hn-chat-class-filter-row" role="group" aria-label="Lọc theo lớp học">
                <button
                  type="button"
                  className={selectedClassroomFilter === 'ALL' ? 'active' : ''}
                  onClick={() => setSelectedClassroomFilter('ALL')}
                >
                  Tất cả lớp
                </button>
                {contactMeta.classrooms.map((cls) => (
                  <button
                    key={cls._id}
                    type="button"
                    className={selectedClassroomFilter === cls._id ? 'active' : ''}
                    onClick={() => setSelectedClassroomFilter(cls._id)}
                  >
                    {cls.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Danh sách Hội thoại / Danh bạ có khoảng thở hai bên (không bao giờ chạm viền) */}
          <div className="chat-list hn-chat-card-list">
            {loading ? (
              <div className="hn-chat-empty-card">
                <span className="loading-orb" style={{ margin: '0 auto 8px' }} />
                <strong>Đang đồng bộ hộp thư lớp học...</strong>
              </div>
            ) : activeTab !== 'contacts' ? (
              visibleThreads.length ? (
                visibleThreads.map((item) => {
                  const isActive = selectedId === item._id;
                  const relation = item.otherUser?.relationLabel;
                  return (
                    <button
                      key={item._id}
                      type="button"
                      className={`hn-chat-thread-card ${isActive ? 'active' : ''} ${item.unreadCount > 0 ? 'unread' : ''
                        }`}
                      onClick={() => chooseThread(item)}
                    >
                      <span className="chat-avatar">
                        {(item.otherUser?.profile?.fullName || 'N').charAt(0).toUpperCase()}
                      </span>
                      <span className="hn-chat-thread-body">
                        <span className="hn-chat-thread-top">
                          <strong>{item.otherUser?.profile?.fullName || 'Người dùng'}</strong>
                          <time>{shortRelativeTime(item.lastMessageAt)}</time>
                        </span>
                        <span className="hn-chat-thread-sub">
                          {relation ? `${relation} · ` : ''}Bé {item.student?.fullName || 'Học sinh'}
                          {item.student?.className ? ` (${item.student.className})` : ''}
                        </span>
                        <span className="hn-chat-thread-preview">
                          {item.lastMessageText ? (
                            <>
                              {item.lastMessageByMe && <b className="hn-chat-you-prefix">Bạn: </b>}
                              {item.lastMessageText}
                            </>
                          ) : (
                            'Bấm để nhắn tin'
                          )}
                        </span>
                      </span>
                      {item.unreadCount > 0 && (
                        <span
                          className="hn-chat-unread-pill"
                          aria-label={`${item.unreadCount} tin nhắn chưa đọc`}
                        >
                          {item.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              ) : (
                <div className="hn-chat-empty-card">
                  <span className="hn-chat-empty-icon">
                    <Icon name="chat" size={22} />
                  </span>
                  <strong>
                    {searchQuery.trim()
                      ? 'Không tìm thấy hội thoại khớp từ khóa'
                      : activeTab === 'archived'
                        ? 'Chưa có cuộc trò chuyện nào trong mục Lưu trữ'
                        : 'Hộp thư đang trống'}
                  </strong>
                  <p>
                    {searchQuery.trim()
                      ? 'Hãy thử xóa bộ lọc hoặc chuyển sang tab Danh bạ để tìm toàn bộ phụ huynh trong lớp.'
                      : isTeacher
                        ? 'Chọn ngay một Phụ huynh trong Danh bạ lớp để gửi thông tin đầu tiên.'
                        : 'Chọn Giáo viên phụ trách lớp của bé trong Danh bạ để bắt đầu trao đổi.'}
                  </p>
                  {activeTab !== 'archived' && (
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ width: '100%', justifyContent: 'center', marginTop: 6 }}
                      onClick={() => switchTab('contacts')}
                    >
                      <Icon name="users" size={16} />
                      <span>Mở Danh bạ ({contactTotalCount} liên hệ)</span>
                    </button>
                  )}
                </div>
              )
            ) : contacts.length ? (
              contacts.map((item) => (
                <button
                  key={`${item.userId}-${item.studentId}`}
                  type="button"
                  className="hn-chat-thread-card"
                  onClick={() => chooseContact(item)}
                >
                  <span className="chat-avatar">{(item.fullName || 'P').charAt(0).toUpperCase()}</span>
                  <span className="hn-chat-thread-body">
                    <span className="hn-chat-thread-top">
                      <strong>{item.fullName}</strong>
                      {item.roleBadge && <i className="hn-chat-role-tag">{item.roleBadge}</i>}
                    </span>
                    <span className="hn-chat-thread-sub">
                      Bé: {item.studentName}
                      {item.className ? ` · Lớp ${item.className}` : ''}
                    </span>
                    <span className="hn-chat-thread-preview">
                      {filterRealAllergyLabels(item.allergies).length > 0
                        ? `Lưu ý dị ứng: ${filterRealAllergyLabels(item.allergies).join(', ')}`
                        : item.phone
                          ? `SĐT: ${item.phone} · Bấm để nhắn tin`
                          : 'Bấm để mở khung trò chuyện 1-1'}
                    </span>
                  </span>
                  <Icon name="chevronRight" size={16} />
                </button>
              ))
            ) : (
              <div className="hn-chat-empty-card warning">
                <span className="hn-chat-empty-icon">
                  <Icon name="users" size={22} />
                </span>
                <strong>
                  {searchQuery.trim()
                    ? 'Không tìm thấy liên hệ khớp từ khóa'
                    : isTeacher
                      ? 'Chưa có Phụ huynh nào trong Danh bạ lớp'
                      : 'Chưa có Giáo viên được phân công lớp của bé'}
                </strong>
                <p>
                  {searchQuery.trim() ? (
                    'Bạn hãy kiểm tra lại chính tả họ tên hoặc bấm Xóa tìm kiếm để xem toàn bộ danh sách.'
                  ) : isTeacher && contactMeta.classrooms.length === 0 ? (
                    'Tài khoản của bạn hiện chưa được gắn vào lớp học đang hoạt động. Nhờ Quản trị viên hoặc Nhân sự phân công lớp (Chủ nhiệm hoặc Phụ lớp / Bảo mẫu) để danh bạ tự động hiển thị.'
                  ) : isTeacher && contactMeta.totalStudentsInScope > 0 ? (
                    <>
                      Lớp <strong>{assignedClassNames}</strong> đang có{' '}
                      <strong>{contactMeta.totalStudentsInScope} học sinh</strong> nhưng chưa có tài khoản Phụ huynh kích hoạt.
                      Hãy bổ sung SĐT Phụ huynh trong hồ sơ bé để hệ thống tự tạo tài khoản liên lạc.
                    </>
                  ) : !isTeacher && contactMeta.missingTeacherClassrooms?.length > 0 ? (
                    <>
                      {contactMeta.missingTeacherClassrooms[0].guidance} Bạn vẫn có thể gửi Đơn xin nghỉ phép tại mục{' '}
                      <strong>Sổ chăm sóc của con</strong> hoặc gửi Góp ý trực tiếp tới Ban Giám hiệu.
                    </>
                  ) : (
                    'Danh bạ sẽ tự động đồng bộ ngay khi lớp có học sinh đang theo học và gắn tài khoản Phụ huynh.'
                  )}
                </p>
                {isTeacher && !searchQuery.trim() && (
                  <Link
                    to="/students"
                    className="button button-secondary"
                    style={{ width: '100%', justifyContent: 'center', marginTop: 6 }}
                  >
                    <Icon name="students" size={15} />
                    <span>Kiểm tra Hồ sơ Học sinh lớp tôi</span>
                  </Link>
                )}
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
              <span style={{ fontWeight: 700, color: '#1B2A38' }}>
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
                  loadContacts(contactPage - 1, searchQuery, selectedClassroomFilter).catch((error) =>
                    setNotice(errorText(error, 'Không thể tải trang.'))
                  )
                }
              >
                ‹ Trước
              </button>
              <span style={{ fontWeight: 700, color: '#1B2A38' }}>
                Trang {contactPage}/{contactTotalPages}
              </span>
              <button
                type="button"
                disabled={contactPage >= contactTotalPages}
                onClick={() =>
                  loadContacts(contactPage + 1, searchQuery, selectedClassroomFilter).catch((error) =>
                    setNotice(errorText(error, 'Không thể tải trang.'))
                  )
                }
              >
                Sau ›
              </button>
            </div>
          )}
        </aside>

        {/* ================= CỘT PHẢI: KHUNG TRÒ CHUYỆN & GỢI Ý 1 CHẠM ================= */}
        <section className="content-card chat-room hn-smart-chat-room">
          {selected ? (
            <>
              <div className="chat-room-heading hn-chat-room-header hn-chat-room-header--compact">
                <button
                  type="button"
                  className="button button-secondary hn-chat-mobile-back"
                  onClick={() => setMobileListHidden(false)}
                >
                  <Icon name="arrowLeft" size={16} />
                  <span>Hộp thư</span>
                </button>
                <span className="chat-avatar large">
                  {(selected.otherUser?.profile?.fullName || 'N').charAt(0).toUpperCase()}
                </span>
                <div className="hn-chat-peer-summary">
                  <div className="hn-chat-peer-top">
                    <h2>{selected.otherUser?.profile?.fullName || 'Người dùng'}</h2>
                    {selected.otherUser?.relationLabel && (
                      <span className="hn-chat-role-tag">{selected.otherUser.relationLabel}</span>
                    )}
                    <span className="hn-context-chip">
                      <strong>Bé {selected.student?.fullName}</strong>
                      {selected.student?.className ? ` · ${selected.student.className}` : ''}
                    </span>
                    {activeAllergies.length > 0 && (
                      <span className="hn-context-chip allergy-alert">
                        <Icon name="alertTriangle" size={13} />
                        <span>Dị ứng: {activeAllergies.join(', ')}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className="hn-chat-header-actions">
                  {isTeacher ? (
                    <Link to="/daily-care" className="hn-context-link">
                      Sổ chăm sóc
                    </Link>
                  ) : (
                    <Link to="/parent-care" className="hn-context-link">
                      Sổ bé
                    </Link>
                  )}
                  {otherPhone && (
                    <a
                      href={`tel:${otherPhone}`}
                      className="button button-secondary"
                      style={{ padding: '6px 10px', fontSize: '12.5px' }}
                      title={`Gọi: ${otherPhone}`}
                    >
                      <Icon name="phone" size={14} />
                      <span>{otherPhone}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ padding: '6px 10px', fontSize: '12.5px' }}
                    disabled={archivingChat}
                    aria-busy={archivingChat}
                    onClick={toggleArchive}
                  >
                    <Icon name="archive" size={14} />
                    <span>
                      {archivingChat ? '...' : activeTab === 'archived' ? 'Khôi phục' : 'Lưu trữ'}
                    </span>
                  </button>
                </div>
              </div>

              {notice && (
                <div className="chat-notice" role="alert">
                  {notice}
                </div>
              )}

              <div className="chat-messages hn-smart-chat-messages" ref={messagePaneRef} aria-live="polite">
                {hasMore && (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ margin: '0 auto 12px', fontSize: '12.5px', padding: '6px 14px' }}
                    onClick={loadOlder}
                  >
                    Xem tin nhắn cũ hơn
                  </button>
                )}

                {messagesLoading ? (
                  <div className="chat-placeholder">
                    <span className="loading-orb" />
                    <strong>Đang tải nội dung trò chuyện...</strong>
                  </div>
                ) : groupedMessages.length ? (
                  groupedMessages.map((row) => {
                    if (row.type === 'divider') {
                      return (
                        <div key={row.id} className="hn-chat-date-divider">
                          <span>{row.label}</span>
                        </div>
                      );
                    }
                    const item = row.item;
                    const rawSenderId = String(item.senderId?._id || item.senderId || '');
                    const mine =
                      typeof item.isMine === 'boolean'
                        ? item.isMine
                        : Boolean(myUserId && rawSenderId === myUserId);
                    const peerFullName = selected.otherUser?.profile?.fullName || 'Người gửi';
                    const peerRoleLabel = selected.otherUser?.relationLabel || (isTeacher ? 'Phụ huynh' : 'Giáo viên');
                    return (
                      <div key={item._id} className={`hn-msg-row ${mine ? 'is-mine' : 'is-other'}`}>
                        {!mine && (
                          <span className="hn-msg-peer-avatar" aria-hidden="true">
                            {peerFullName.charAt(0).toUpperCase()}
                          </span>
                        )}
                        <article
                          className={`chat-bubble ${mine ? 'mine' : 'other'} ${item.deleted ? 'deleted' : ''}`}
                        >
                          <div className="hn-msg-sender-line">
                            {mine ? (
                              <span className="hn-msg-you-badge">Bạn</span>
                            ) : (
                              <>
                                <strong className="hn-msg-peer-name">{peerFullName}</strong>
                                <span className="hn-msg-peer-role">{peerRoleLabel}</span>
                              </>
                            )}
                          </div>
                          {item.deleted ? (
                            <p className="chat-deleted-text">Tin nhắn đã thu hồi</p>
                          ) : (
                            <p className="hn-msg-body-text">{item.body}</p>
                          )}
                          <div className="chat-message-meta">
                            <time dateTime={item.createdAt}>
                              {timeLabel(item.createdAt)}
                              {item.edited ? ' · Đã sửa' : ''}
                            </time>
                            {mine && !item.deleted && (
                              <span className="hn-msg-delivery-state">
                                {item.readAt ? '✓✓ Đã xem' : '✓ Đã gửi'}
                              </span>
                            )}
                            {mine && !item.deleted && (
                              <span className="chat-message-actions">
                                <button
                                  type="button"
                                  disabled={Boolean(recallingMessageId)}
                                  onClick={() => beginEdit(item)}
                                >
                                  Sửa
                                </button>
                                <button
                                  type="button"
                                  className="danger"
                                  disabled={Boolean(recallingMessageId)}
                                  aria-busy={recallingMessageId === String(item._id)}
                                  onClick={() => removeMessage(item)}
                                >
                                  {recallingMessageId === String(item._id) ? '...' : 'Thu hồi'}
                                </button>
                              </span>
                            )}
                          </div>
                        </article>
                      </div>
                    );
                  })
                ) : (
                  <div className="chat-placeholder">
                    <span className="hn-chat-welcome-badge">
                      <Icon name="chat" size={30} />
                    </span>
                    <strong style={{ fontSize: '17px', color: '#1B2A38' }}>
                      Bắt đầu trao đổi về bé {selected.student?.fullName}
                    </strong>
                    <span style={{ fontSize: '14px', color: '#475569', maxWidth: 420 }}>
                      Chọn nhanh một câu mẫu theo chủ đề bên dưới hoặc nhập trực tiếp lời nhắn gửi{' '}
                      {isTeacher ? 'gia đình bé' : 'cô giáo'}.
                    </span>
                  </div>
                )}
              </div>

              {/* Bộ câu mẫu thông minh phân theo Chủ đề Mầm non cho cả Giáo viên & Phụ huynh */}
              {!editingMessage && (
                <div className="hn-smart-templates-panel">
                  <div className="hn-smart-templates-head">
                    <div className="hn-smart-template-tabs">
                      <span className="hn-smart-template-title">Mẫu câu nhanh:</span>
                      {Object.entries(templateGroups).map(([key, group]) => (
                        <button
                          key={key}
                          type="button"
                          className={templateCategory === key && showTemplates ? 'active' : ''}
                          onClick={() => {
                            setTemplateCategory(key);
                            setShowTemplates(true);
                          }}
                        >
                          {group.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="hn-smart-template-toggle"
                      onClick={() => setShowTemplates((prev) => !prev)}
                    >
                      {showTemplates ? 'Thu gọn' : 'Mở gợi ý'}
                    </button>
                  </div>

                  {showTemplates && (
                    <div className="hn-smart-template-chips">
                      {(templateGroups[templateCategory]?.items || []).map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          className="teacher-quick-chip"
                          onClick={() => handleInsertTemplate(sample)}
                          title={sample}
                        >
                          + {sample}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <form className={`chat-composer hn-smart-composer ${editingMessage ? 'is-editing' : ''}`} onSubmit={submit}>
                {editingMessage && (
                  <div className="chat-editing-banner">
                    <span>
                      <b>Đang chỉnh sửa tin nhắn</b>
                      <small>Nội dung lưu lại sẽ gắn nhãn &ldquo;Đã chỉnh sửa&rdquo;</small>
                    </span>
                    <button type="button" className="button button-secondary" onClick={cancelEdit}>
                      Hủy sửa
                    </button>
                  </div>
                )}
                <textarea
                  ref={composerInputRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={
                    isTeacher
                      ? `Nhập lời nhắn gửi ${selected.otherUser?.profile?.fullName || 'Phụ huynh'} về bé ${selected.student?.fullName || ''} (Enter để gửi)...`
                      : `Nhập lời nhắn gửi ${selected.otherUser?.profile?.fullName || 'Cô giáo'} (Enter để gửi, Shift+Enter xuống dòng)...`
                  }
                  aria-label="Nội dung tin nhắn"
                  maxLength={2000}
                  rows={2}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={sending || !draft.trim()}
                >
                  <Icon name={editingMessage ? 'check' : 'send'} size={17} />
                  <span>{sending ? 'Đang gửi...' : editingMessage ? 'Lưu chỉnh sửa' : 'Gửi tin nhắn'}</span>
                </button>
              </form>
            </>
          ) : (
            <div className="hn-chat-smart-launchpad">
              <div className="hn-launchpad-hero">
                <span className="hn-chat-welcome-badge">
                  <Icon name="chat" size={30} />
                </span>
                <h2>{isTeacher ? 'Chọn Phụ huynh để nhắn tin' : 'Chọn Giáo viên lớp của bé'}</h2>
                <p>
                  {contacts.length > 0
                    ? 'Bấm vào liên hệ bên dưới để mở ngay hội thoại 1-1.'
                    : 'Danh bạ tự động hiển thị khi học sinh trong lớp đã gắn tài khoản Phụ huynh.'}
                </p>
              </div>

              {contacts.length > 0 ? (
                <div className="hn-launchpad-contacts-wrap">
                  <div className="hn-launchpad-section-head">
                    <strong>
                      {isTeacher
                        ? `Danh sách Phụ huynh sẵn sàng liên lạc (${contacts.length})`
                        : `Giáo viên phụ trách lớp của bé (${contacts.length})`}
                    </strong>
                    {contactTotalCount > 6 && (
                      <button
                        type="button"
                        className="hn-launchpad-view-all"
                        onClick={() => switchTab('contacts')}
                      >
                        Xem tất cả {contactTotalCount} liên hệ →
                      </button>
                    )}
                  </div>
                  <div className="hn-launchpad-grid">
                    {contacts.slice(0, 6).map((item) => (
                      <button
                        key={`launch-${item.userId}-${item.studentId}`}
                        type="button"
                        className="hn-launchpad-contact-card"
                        onClick={() => chooseContact(item)}
                      >
                        <span className="chat-avatar">
                          {(item.fullName || 'P').charAt(0).toUpperCase()}
                        </span>
                        <div className="hn-launchpad-card-info">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong>{item.fullName}</strong>
                            {item.roleBadge && <span className="hn-chat-role-tag">{item.roleBadge}</span>}
                          </div>
                          <small>
                            Bé: <b>{item.studentName}</b>
                            {item.className ? ` · Lớp ${item.className}` : ''}
                          </small>
                          {filterRealAllergyLabels(item.allergies).length > 0 && (
                            <span className="hn-launchpad-allergy">
                              Dị ứng: {filterRealAllergyLabels(item.allergies).join(', ')}
                            </span>
                          )}
                        </div>
                        <span className="hn-launchpad-cta">Nhắn tin →</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="hn-launchpad-empty-guide">
                  <div className="hn-launchpad-guide-step">
                    <b>1</b>
                    <div>
                      <strong>Phân công Giáo viên chính &amp; Giáo viên phụ lớp</strong>
                      <span>Cả GV Chủ nhiệm, Bảo mẫu phụ lớp và GV Dạy thay trong ngày đều được quyền nhắn tin với Phụ huynh lớp mình.</span>
                    </div>
                  </div>
                  <div className="hn-launchpad-guide-step">
                    <b>2</b>
                    <div>
                      <strong>Khai báo SĐT Phụ huynh trên Hồ sơ Học sinh</strong>
                      <span>Hệ thống tự động tạo và gắn tài khoản Phụ huynh ngay khi lưu hồ sơ bé hoặc nhập từ tệp Excel.</span>
                    </div>
                  </div>
                  {isTeacher && (
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                      <Link to="/students" className="button button-primary">
                        <Icon name="students" size={16} />
                        <span>Mở Danh sách Học sinh lớp tôi</span>
                      </Link>
                      <Link to="/profile?tab=schedule" className="button button-secondary">
                        <Icon name="classes" size={16} />
                        <span>Xem Lịch phân công lớp</span>
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {notice && (
                <span className="chat-notice" role="alert" style={{ marginTop: 14 }}>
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
