import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useSearchParams, useParams, useLocation } from 'react-router-dom';
import {
  connectWebSocket,
  disconnectWebSocket,
  subscribeToPushNotifications,
  setCurrentChat,
  fetchUserChats,
  deleteCustomChat,
  fetchChatMessages,
  sendWebSocketMessage,
  sendChatMedia,
  addOptimisticMessage,
  setReplyToMessage,
  clearIncomingChatAlert,
} from '../../redux/slices/ChatSlice';
import {
  fetchAvitoMessengerEnabled,
  setSelectedAvitoChatId,
  fetchAvitoMessages,
  fetchAvitoChatDetail,
  sendAvitoMessage,
  fetchAvitoChats,
  fetchAvitoChatProductLink,
  markAvitoChatRead,
} from '../../redux/slices/AvitoChatSlice';
import { resolveActiveChatParams, buildChatsQueryUrl } from '../../utils/resolveActiveChatParams';
import { canGoBackInHistory } from '../../hooks/useHistoryBack';
import { getUnifiedChatUnreadCount } from '../../utils/chatUnread';
import useVisualViewportInset from '../../hooks/useVisualViewportInset';
import { useChatMediaBlobUrl } from '../../utils/chatMediaAuth';
import MediaLightbox from './MediaLightbox';
import VoicePlayer from './VoicePlayer';
import ReplyPreview from './ReplyPreview';
import SwipeableMessage from './SwipeableMessage';
import ReplyArrow from './ReplyArrow';
import UserAvatar from '../../components/UserAvatar/UserAvatar';
import ChatParticipantsPanel from './ChatParticipantsPanel';
import CreateGroupChatModal from './CreateGroupChatModal';
import AutoserviceChatClientModal from './AutoserviceChatClientModal';
import AutoserviceNewClientChatModal from './AutoserviceNewClientChatModal';
import { AUTOSERVICE_PERMISSION, hasAutoservicePermission } from '../../utils/autoservicePermissions';
import { getChatsBasePathForMode, resolveChatScope } from '../../utils/chatScope';
import { getGarageCounterpartyProfilePath } from '../../utils/publicProfile';

const formatTime = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
};

function formatListDate(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  if (date >= startOfToday) {
    return formatTime(dateString);
  }
  if (date >= startOfYesterday) {
    return 'Вчера';
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: '2-digit' });
}

function formatDayLabel(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  if (date >= startOfToday) return 'Сегодня';
  if (date >= startOfYesterday) return 'Вчера';
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

function getChatSearchHaystack(chat, source, avitoUserId, currentUserId) {
  const isAvito = source === 'avito';
  const isOrganization = source === 'organization';
  const isSellers = source === 'sellers';
  const isAutoservice = source === 'autoservice';
  const isGroupSource = isOrganization || isSellers || isAutoservice;

  const title = isAvito
    ? (() => {
        const mine = avitoUserId != null ? String(avitoUserId) : '';
        const others = (chat.participants || []).filter((p) => p.id && p.id !== mine);
        return others.map((p) => p.name).filter(Boolean).join(' ') || chat.title || '';
      })()
    : isGroupSource
      ? (chat.title || chat.organization_name || '')
      : (currentUserId === chat.seller_id
          ? (chat.buyer_name || '')
          : (chat.seller_name || chat.seller_organization || ''));

  return [
    title,
    chat.organization_name,
    chat.product_name,
    chat.context_title,
    chat.last_message_text,
    chat.last_message?.message,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function isGroupGarageChat(chat) {
  return chat?.is_group || (chat?.chat_type && chat.chat_type !== 'direct');
}

function getGarageChatListSource(chat) {
  const type = chat?.chat_type || (chat?.is_group ? 'organization' : 'direct');
  if (type === 'direct') return 'garage';
  if (type === 'sellers') return 'sellers';
  if (type === 'autoservice') return 'autoservice';
  if (type === 'organization' || type === 'custom') return 'organization';
  return 'organization';
}

function isGarageGroupSource(source) {
  return source === 'organization' || source === 'sellers' || source === 'autoservice';
}

function ChatPanelMenu({ items }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const visibleItems = (items || []).filter(Boolean);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  if (visibleItems.length === 0) return null;

  const itemClass = (danger) =>
    `flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm transition-colors ${
      danger ? 'text-red-600 hover:bg-red-50' : 'text-ink-soft hover:bg-surface-muted'
    }`;

  return (
    <div ref={rootRef} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="-mr-1 rounded-full p-2 text-ink-soft transition-colors hover:bg-surface-subtle hover:text-ink"
        aria-label="Действия чата"
      >
        <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
          <circle cx="12" cy="5" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="12" cy="19" r="1.75" />
        </svg>
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-30 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg">
          {visibleItems.map((item, index) => {
            if (item.href) {
              return (
                <a
                  key={index}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={itemClass(item.danger)}
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </a>
              );
            }
            if (item.to) {
              return (
                <Link
                  key={index}
                  to={item.to}
                  className={itemClass(item.danger)}
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
              );
            }
            return (
              <button
                key={index}
                type="button"
                className={itemClass(item.danger)}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function GarageChatMediaPreview({ mediaItem, onOpen }) {
  const { url, loading, error } = useChatMediaBlobUrl(mediaItem.id, {
    enabled: !mediaItem.is_processing,
  });

  if (mediaItem.is_processing) {
    return (
      <div className="flex h-32 items-center justify-center rounded-lg bg-black/5">
        <svg className="h-6 w-6 animate-spin text-ink-faint" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
        </svg>
      </div>
    );
  }

  if (loading) {
    return <div className="h-32 animate-pulse rounded-lg bg-surface-subtle" />;
  }

  if (error || !url) {
    return <p className="text-xs text-ink-faint">Не удалось загрузить медиа</p>;
  }

  if (mediaItem.media_type === 'image') {
    return (
      <img
        src={url}
        alt=""
        className="max-h-64 max-w-full cursor-pointer rounded-lg object-contain transition-opacity hover:opacity-90"
        onClick={() => onOpen(mediaItem.id)}
      />
    );
  }

  if (mediaItem.media_type === 'video') {
    return (
      <video
        controls
        src={url}
        className="max-h-64 max-w-full cursor-pointer rounded-lg"
        onClick={() => onOpen(mediaItem.id)}
      />
    );
  }

  return null;
}

function ChatEmptyState({ icon, title, subtitle, action }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-surface-muted to-surface-subtle ring-1 ring-line/80">
        {icon}
      </div>
      <p className="mb-1 font-medium text-ink">{title}</p>
      {subtitle ? <p className="max-w-xs text-sm text-ink-muted">{subtitle}</p> : null}
      {action}
    </div>
  );
}

function ChatPanelHeader({ onBack, avatar, title, subtitle, trailing, pinned = false }) {
  return (
    <div
      className={`flex-shrink-0 border-b border-line/80 bg-surface px-3 py-3 sm:px-4 lg:bg-surface/95 lg:backdrop-blur-sm ${
        pinned
          ? 'max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:pt-[max(0px,env(safe-area-inset-top))] max-lg:shadow-sm'
          : ''
      }`}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 flex-shrink-0 rounded-full p-2 text-ink-soft transition-colors hover:bg-surface-subtle hover:text-ink lg:hidden"
          aria-label="Назад к списку"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        {avatar}
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-ink">{title}</h3>
          {subtitle ? <p className="truncate text-xs text-ink-muted">{subtitle}</p> : null}
        </div>
        {trailing}
      </div>
    </div>
  );
}

function ChatContextCard({ imageUrl, icon, title, subtitle, onClick }) {
  const inner = (
    <div className="flex items-center gap-3">
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          className="h-10 w-10 flex-shrink-0 rounded-lg object-cover ring-1 ring-line"
        />
      ) : icon ? (
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-ink-muted ring-1 ring-line/80">
          {icon}
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{title}</p>
        {subtitle ? <p className="truncate text-xs text-ink-muted">{subtitle}</p> : null}
      </div>
      {onClick ? (
        <svg className="h-4 w-4 flex-shrink-0 text-ink-faint" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
        </svg>
      ) : null}
    </div>
  );
  const cardClass = 'mx-3 my-2 rounded-xl border border-line/80 bg-surface px-3 py-2';
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${cardClass} block flex-shrink-0 text-left transition-colors hover:bg-surface-muted`}
      >
        {inner}
      </button>
    );
  }
  return <div className={`${cardClass} flex-shrink-0`}>{inner}</div>;
}

const ChatsHubPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const routeParams = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useSelector((state) => state.auth);
  const permissionCodes = useSelector((state) => state.auth.permissionCodes);
  const autoserviceOrganizationId = useSelector((state) => state.publicInfo?.autoserviceOrganizationId || null);
  const { chats: garageChats, currentChat, loading: garageLoading, error: garageError, incomingChatAlert } = useSelector((state) => state.chats);
  const { 
    chats: avitoChats, 
    selectedChatId: selectedAvitoChatId,
    enabled: avitoEnabled,
    avitoUserId,
    loading: avitoLoading,
    messages: avitoMessages,
    chatDetail: avitoChatDetail,
    chatDetailLoading: avitoChatDetailLoading,
    sending: avitoSending,
  } = useSelector((state) => state.avitoChats);
  
  const {
    chatId: activeChatId,
    source: activeChatSource,
    avitoChatId,
    needsPathCanonicalization,
    pathChatId,
  } = useMemo(
    () => resolveActiveChatParams(location.pathname, searchParams, routeParams),
    [location.pathname, searchParams, routeParams],
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [createChatOpen, setCreateChatOpen] = useState(false);
  const [newClientChatOpen, setNewClientChatOpen] = useState(false);

  const canCreateGroupChat = Boolean(user?.is_director || user?.is_admin);

  // Пространство чатов: строгое разделение по cabinetMode, ?scope= перекрывает (deep-links)
  const scope = resolveChatScope(user, searchParams.get('scope'), { autoserviceOrganizationId });
  const canonicalChatsBase = getChatsBasePathForMode(
    resolveChatScope(user, null, { autoserviceOrganizationId }),
  );

  // Канонизация URL чатов под текущий режим: /chats ↔ /seller/chats ↔ /autoservice/chats
  useEffect(() => {
    if (!user) return;
    const onCanonical =
      location.pathname === canonicalChatsBase || location.pathname.startsWith(`${canonicalChatsBase}/`);
    if (onCanonical) return;
    navigate(`${canonicalChatsBase}${location.search || ''}`, { replace: true });
  }, [user, canonicalChatsBase, location.pathname, location.search, navigate]);

  const scopeParam = scope === 'all' ? null : scope;
  const showAvito = scope === 'seller' || scope === 'all';
  const allowedSources = useMemo(
    () => new Set(
      scope === 'seller'
        ? ['garage', 'organization', 'sellers', 'avito']
        : scope === 'autoservice'
          ? ['garage', 'organization', 'autoservice']
          : scope === 'buyer'
            ? ['garage', 'autoservice']
            : ['garage', 'organization', 'sellers', 'autoservice', 'avito'],
    ),
    [scope],
  );

  const hasSellersChat = (garageChats || []).some((c) => getGarageChatListSource(c) === 'sellers');
  const showOrganizationFilter = Boolean(
    user?.organization_id || (garageChats || []).some((c) => getGarageChatListSource(c) === 'organization'),
  );
  const showSellersFilter = Boolean(user?.is_seller || hasSellersChat);
  const hasAutoserviceChatPermission = hasAutoservicePermission(
    user,
    permissionCodes,
    AUTOSERVICE_PERMISSION.chat,
  );
  const showAutoserviceFilter = Boolean(
    hasAutoserviceChatPermission
      || (garageChats || []).some((c) => getGarageChatListSource(c) === 'autoservice'),
  );
  const showAutoserviceNewChat = scope === 'autoservice' && hasAutoserviceChatPermission;

  // Подключаем WebSocket и push-уведомления при загрузке
  useEffect(() => {
    if (!user?.id) return;
    dispatch(connectWebSocket(user.id));
    dispatch(subscribeToPushNotifications({ prompt: false }));

    return () => {
      dispatch(disconnectWebSocket());
    };
  }, [dispatch, user?.id]);

  useEffect(() => {
    if (!needsPathCanonicalization || !pathChatId) return;
    const source = searchParams.get('source') || 'garage';
    navigate(
      buildChatsQueryUrl({
        chatId: pathChatId,
        source,
        avitoChatId: searchParams.get('avitoChatId'),
        basePath: canonicalChatsBase,
      }),
      { replace: true },
    );
  }, [needsPathCanonicalization, pathChatId, searchParams, navigate, canonicalChatsBase]);

  useEffect(() => {
    if (!incomingChatAlert) return undefined;
    const timer = window.setTimeout(() => dispatch(clearIncomingChatAlert()), 5000);
    return () => window.clearTimeout(timer);
  }, [incomingChatAlert, dispatch]);

  useEffect(() => {
    if (!user || !showAvito) return;
    dispatch(fetchAvitoMessengerEnabled());
  }, [dispatch, user, showAvito]);

  // Загружаем чаты Свой Гараж с обработкой ошибок
  useEffect(() => {
    if (!user) return;

    const loadChats = async () => {
      try {
        await dispatch(fetchUserChats({ scope: scopeParam }));
      } catch (error) {
        console.error('Ошибка загрузки чатов:', error);
      }
    };

    loadChats();
  }, [dispatch, user, scopeParam]);

  // Загружаем чаты Авито если интеграция включена
  useEffect(() => {
    if (!user?.organization_id || !avitoEnabled || !showAvito) return;
    dispatch(fetchAvitoChats());
  }, [dispatch, user?.organization_id, avitoEnabled, showAvito]);

  // Синхронизация Avito-чата из URL (прямая ссылка / обновление страницы)
  useEffect(() => {
    if (showAvito && activeChatSource === 'avito' && activeChatId) {
      dispatch(setSelectedAvitoChatId(activeChatId));
    }
  }, [activeChatSource, activeChatId, dispatch, showAvito]);

  // Объединяем чаты из обоих источников и сортируем по дате последнего сообщения
  const unifiedChats = useMemo(() => {
    const garage = (garageChats || [])
      .filter((chat) => getGarageChatListSource(chat) === 'garage')
      .map(chat => ({
        ...chat,
        _source: 'garage',
        _lastMessageAt: chat.last_message?.created_at || chat.created_at || '',
      }));

    const organization = (garageChats || [])
      .filter((chat) => getGarageChatListSource(chat) === 'organization')
      .map(chat => ({
        ...chat,
        _source: 'organization',
        _lastMessageAt: chat.last_message?.created_at || chat.created_at || '',
      }));

    const sellers = (garageChats || [])
      .filter((chat) => getGarageChatListSource(chat) === 'sellers')
      .map(chat => ({
        ...chat,
        _source: 'sellers',
        _lastMessageAt: chat.last_message?.created_at || chat.created_at || '',
      }));

    const autoservice = (garageChats || [])
      .filter((chat) => getGarageChatListSource(chat) === 'autoservice')
      .map(chat => ({
        ...chat,
        _source: 'autoservice',
        _lastMessageAt: chat.last_message?.created_at || chat.created_at || '',
      }));

    const avito = avitoEnabled && showAvito
      ? (avitoChats || []).map(chat => ({
        ...chat,
        _source: 'avito',
        _lastMessageAt: chat.last_message_created_at || '',
      }))
      : [];

    return [...garage, ...organization, ...sellers, ...autoservice, ...avito].sort((a, b) => {
      const dateA = new Date(a._lastMessageAt);
      const dateB = new Date(b._lastMessageAt);
      return dateB - dateA;
    });
  }, [garageChats, avitoChats, avitoEnabled, showAvito]);

  const chatCounts = useMemo(() => ({
    all: unifiedChats.length,
    garage: unifiedChats.filter((c) => c._source === 'garage').length,
    organization: unifiedChats.filter((c) => c._source === 'organization').length,
    sellers: unifiedChats.filter((c) => c._source === 'sellers').length,
    autoservice: unifiedChats.filter((c) => c._source === 'autoservice').length,
    avito: unifiedChats.filter((c) => c._source === 'avito').length,
  }), [unifiedChats]);

  const filteredChats = useMemo(() => {
    let list = unifiedChats;
    if (sourceFilter === 'garage') {
      list = list.filter((c) => c._source === 'garage');
    } else if (sourceFilter === 'organization') {
      list = list.filter((c) => c._source === 'organization');
    } else if (sourceFilter === 'sellers') {
      list = list.filter((c) => c._source === 'sellers');
    } else if (sourceFilter === 'autoservice') {
      list = list.filter((c) => c._source === 'autoservice');
    } else if (sourceFilter === 'avito') {
      list = list.filter((c) => c._source === 'avito');
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((chat) => getChatSearchHaystack(
      chat,
      chat._source,
      avitoUserId,
      user?.id,
    ).includes(q));
  }, [unifiedChats, sourceFilter, searchQuery, avitoUserId, user?.id]);

  const sourceFilters = useMemo(() => {
    const items = [{ id: 'all', label: 'Все', count: chatCounts.all }];
    const avitoVisible = avitoEnabled && showAvito;
    if (scope === 'seller') {
      items.push({ id: 'garage', label: 'Магазин', count: chatCounts.garage });
      if (showOrganizationFilter) {
        items.push({ id: 'organization', label: 'Организация', count: chatCounts.organization });
      }
      if (showSellersFilter) {
        items.push({ id: 'sellers', label: 'Продавцы', count: chatCounts.sellers });
      }
      if (avitoVisible) {
        items.push({ id: 'avito', label: 'Авито', count: chatCounts.avito });
      }
    } else if (scope === 'autoservice') {
      if (showAutoserviceFilter) {
        items.push({ id: 'autoservice', label: 'Клиенты', count: chatCounts.autoservice });
      }
      if (showOrganizationFilter) {
        items.push({ id: 'organization', label: 'Организация', count: chatCounts.organization });
      }
      items.push({ id: 'garage', label: 'Личные', count: chatCounts.garage });
    } else if (scope === 'buyer') {
      items.push({ id: 'garage', label: 'Гараж', count: chatCounts.garage });
      items.push({ id: 'autoservice', label: 'Автосервис', count: chatCounts.autoservice });
    } else {
      items.push({ id: 'garage', label: 'Гараж', count: chatCounts.garage });
      if (showOrganizationFilter) {
        items.push({ id: 'organization', label: 'Организация', count: chatCounts.organization });
      }
      if (showSellersFilter) {
        items.push({ id: 'sellers', label: 'Продавцы', count: chatCounts.sellers });
      }
      if (showAutoserviceFilter) {
        items.push({ id: 'autoservice', label: 'Автосервис', count: chatCounts.autoservice });
      }
      if (avitoVisible) {
        items.push({ id: 'avito', label: 'Авито', count: chatCounts.avito });
      }
    }
    return items;
  }, [chatCounts, avitoEnabled, showAvito, scope, showOrganizationFilter, showSellersFilter, showAutoserviceFilter]);

  useEffect(() => {
    if (sourceFilter !== 'all' && !allowedSources.has(sourceFilter)) {
      setSourceFilter('all');
      return;
    }
    if (sourceFilter === 'avito' && !(avitoEnabled && showAvito)) {
      setSourceFilter('all');
    }
    if (sourceFilter === 'organization' && !showOrganizationFilter) {
      setSourceFilter('all');
    }
    if (sourceFilter === 'sellers' && !showSellersFilter) {
      setSourceFilter('all');
    }
    if (sourceFilter === 'autoservice' && !showAutoserviceFilter) {
      setSourceFilter('all');
    }
  }, [sourceFilter, avitoEnabled, showAvito, allowedSources, showOrganizationFilter, showSellersFilter, showAutoserviceFilter]);

  useEffect(() => {
    if (activeChatSource && !allowedSources.has(activeChatSource)) {
      const next = new URLSearchParams(searchParams);
      next.set('source', 'garage');
      next.delete('avitoChatId');
      setSearchParams(next, { replace: true });
      return;
    }
    if (activeChatSource === 'avito' && !(avitoEnabled && showAvito)) {
      const next = new URLSearchParams(searchParams);
      next.set('source', 'garage');
      next.delete('avitoChatId');
      setSearchParams(next, { replace: true });
    }
    if (activeChatSource === 'organization' && !showOrganizationFilter) {
      const next = new URLSearchParams(searchParams);
      next.set('source', 'garage');
      setSearchParams(next, { replace: true });
    }
    if (activeChatSource === 'sellers' && !showSellersFilter) {
      const next = new URLSearchParams(searchParams);
      next.set('source', 'garage');
      setSearchParams(next, { replace: true });
    }
    if (activeChatSource === 'autoservice' && !showAutoserviceFilter) {
      const next = new URLSearchParams(searchParams);
      next.set('source', 'garage');
      setSearchParams(next, { replace: true });
    }
  }, [activeChatSource, avitoEnabled, showAvito, allowedSources, showOrganizationFilter, showSellersFilter, showAutoserviceFilter, searchParams, setSearchParams]);

  const handleSelectChat = useCallback((chat) => {
    const source = chat._source;
    if (String(chat.id) === String(activeChatId) && source === activeChatSource) return;
    const next = new URLSearchParams(searchParams);
    next.set('source', source);
    next.set('chatId', String(chat.id));
    
    if (source === 'avito') {
      next.set('avitoChatId', String(chat.id));
      dispatch(setSelectedAvitoChatId(chat.id));
      dispatch(setCurrentChat(null));
    } else {
      next.delete('avitoChatId');
      dispatch(setSelectedAvitoChatId(null));
      dispatch(setCurrentChat(chat));
    }
    
    setSearchParams(next);
  }, [dispatch, searchParams, setSearchParams, activeChatId, activeChatSource]);

  const handleOpenIncomingChat = useCallback(async () => {
    if (!incomingChatAlert?.chatId) return;
    let chat = garageChats.find((c) => String(c.id) === String(incomingChatAlert.chatId));
    if (!chat) {
      try {
        const fresh = await dispatch(fetchUserChats({ skip: 0, limit: 100, scope: scopeParam })).unwrap();
        chat = (fresh?.chats || []).find((c) => String(c.id) === String(incomingChatAlert.chatId));
      } catch {
        chat = null;
      }
    }
    if (chat) {
      handleSelectChat({ ...chat, _source: getGarageChatListSource(chat) });
    } else {
      const next = new URLSearchParams(searchParams);
      next.set('source', 'garage');
      next.set('chatId', String(incomingChatAlert.chatId));
      setSearchParams(next);
    }
    dispatch(clearIncomingChatAlert());
  }, [incomingChatAlert, garageChats, handleSelectChat, searchParams, setSearchParams, dispatch, scopeParam]);

  const handleBackToList = useCallback(() => {
    dispatch(setCurrentChat(null));
    dispatch(setSelectedAvitoChatId(null));
    if (canGoBackInHistory()) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('source');
    next.delete('chatId');
    next.delete('avitoChatId');
    setSearchParams(next, { replace: true });
  }, [dispatch, navigate, searchParams, setSearchParams]);

  // Определяем активный чат
  const isAvitoActive = activeChatSource === 'avito' && showAvito;
  const activeGarageChat = activeChatId
    ? garageChats.find((c) => String(c.id) === activeChatId)
    : null;
  const isGroupChatActive = isGarageGroupSource(activeChatSource)
    || (activeChatSource !== 'avito' && activeChatSource !== 'garage' && isGroupGarageChat(activeGarageChat));
  const selectedGarageChat = activeChatId && !isAvitoActive && !isGroupChatActive
    ? garageChats.find((c) => String(c.id) === activeChatId && getGarageChatListSource(c) === 'garage')
    : null;
  const selectedGroupChat = activeChatId && isGroupChatActive
    ? garageChats.find((c) => String(c.id) === activeChatId && isGarageGroupSource(getGarageChatListSource(c)))
    : null;
  const selectedAvitoChatObj = isAvitoActive && activeChatId
    ? avitoChats.find(c => String(c.id) === activeChatId)
    : null;

  const handleChatCreated = useCallback(
    (chat) => {
      dispatch(fetchUserChats({ scope: scopeParam }));
      if (chat?.id) {
        const next = new URLSearchParams(searchParams);
        next.set('source', 'organization');
        next.set('chatId', String(chat.id));
        setSearchParams(next);
      }
    },
    [dispatch, searchParams, setSearchParams, scopeParam]
  );

  const handleAutoserviceClientChatCreated = useCallback(
    (chat) => {
      dispatch(fetchUserChats({ scope: scopeParam }));
      if (chat?.id) {
        const next = new URLSearchParams(searchParams);
        next.set('source', 'autoservice');
        next.set('chatId', String(chat.id));
        setSearchParams(next);
      }
    },
    [dispatch, searchParams, setSearchParams, scopeParam]
  );

  return (
    <div className="mx-auto flex h-full w-full max-w-7xl min-h-0 flex-col md:h-full md:overflow-hidden">
      <CreateGroupChatModal
        isOpen={createChatOpen}
        onClose={() => setCreateChatOpen(false)}
        onCreated={handleChatCreated}
        user={user}
      />
      <AutoserviceNewClientChatModal
        isOpen={newClientChatOpen}
        onClose={() => setNewClientChatOpen(false)}
        onCreated={handleAutoserviceClientChatCreated}
      />

      {incomingChatAlert ? (
        <div className={`mx-3 mt-2 flex items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900 shadow-sm ${
          activeChatId ? 'max-lg:fixed max-lg:inset-x-0 max-lg:top-2 max-lg:z-40' : ''
        }`}>
          <button
            type="button"
            onClick={handleOpenIncomingChat}
            className="min-w-0 flex-1 truncate text-left hover:underline"
          >
            Новое сообщение: {incomingChatAlert.preview}
          </button>
          <button
            type="button"
            onClick={() => dispatch(clearIncomingChatAlert())}
            className="flex-shrink-0 rounded p-1 text-brand-600 hover:bg-brand-100"
            aria-label="Закрыть"
          >
            ×
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 w-full flex-1 flex-col max-md:h-full md:h-0 md:overflow-hidden">
        <div className="flex min-h-0 w-full flex-1 flex-row overflow-hidden bg-surface max-md:h-full md:h-full md:max-h-full md:rounded-2xl md:border md:border-line/80 md:shadow-lg md:shadow-line/50">
          {/* Левая панель — список чатов */}
          <div
            className={`${
              activeChatId ? 'hidden lg:flex' : 'flex'
            } min-h-0 w-full min-w-0 flex-col overflow-hidden border-line/80 bg-surface md:h-full md:max-h-full md:w-[22rem] lg:w-96 md:border-r`}
          >
            <div className="flex-shrink-0 border-b border-line-soft bg-surface px-3 pb-3 pt-3 sm:px-4">
              {showAutoserviceNewChat ? (
                <button
                  type="button"
                  onClick={() => setNewClientChatOpen(true)}
                  className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 py-2.5 text-sm font-semibold text-sky-700 transition hover:border-sky-300 hover:bg-sky-50"
                >
                  <span className="text-lg leading-none">+</span>
                  Написать клиенту
                </button>
              ) : null}
              {canCreateGroupChat ? (
                <button
                  type="button"
                  onClick={() => setCreateChatOpen(true)}
                  className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-brand-200 bg-brand-50/50 py-2.5 text-sm font-semibold text-brand-700 transition hover:border-brand-300 hover:bg-brand-50"
                >
                  <span className="text-lg leading-none">+</span>
                  Создать чат
                </button>
              ) : null}
              {(garageLoading || avitoLoading) && (
                <div className="mb-3 flex justify-end lg:hidden">
                  <span className="text-xs text-ink-faint">Обновление…</span>
                </div>
              )}
              <div className="relative">
                <svg
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Поиск по имени или товару"
                  className="w-full rounded-xl border border-line bg-surface-muted py-2.5 pl-10 pr-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand-300 focus:bg-surface focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
              <div className="mt-3 flex gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {sourceFilters.map((item) => {
                  const active = sourceFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSourceFilter(item.id)}
                      className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-brand-600 text-white shadow-sm'
                          : 'bg-surface-subtle text-ink-soft hover:bg-line'
                      }`}
                    >
                      {item.label}
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-surface/20' : 'bg-surface text-ink-muted'}`}>
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
              {(garageLoading || avitoLoading) && filteredChats.length === 0 ? (
                <div className="flex h-64 items-center justify-center">
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
                    <p className="text-sm text-ink-muted">Загрузка чатов…</p>
                  </div>
                </div>
              ) : garageError ? (
                <ChatEmptyState
                  icon={(
                    <svg className="h-10 w-10 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                  )}
                  title="Не удалось загрузить чаты"
                  subtitle={garageError}
                  action={(
                    <button
                      type="button"
                      onClick={() => dispatch(fetchUserChats({ scope: scopeParam }))}
                      className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-700"
                    >
                      Повторить
                    </button>
                  )}
                />
              ) : filteredChats.length === 0 ? (
                <ChatEmptyState
                  icon={(
                    <svg className="h-10 w-10 text-ink-faint" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                  )}
                  title={searchQuery.trim() ? 'Ничего не найдено' : 'Пока нет диалогов'}
                  subtitle={
                    searchQuery.trim()
                      ? 'Попробуйте другой запрос или сбросьте фильтр'
                      : 'Здесь появятся сообщения от покупателей и с площадок'
                  }
                  action={
                    searchQuery.trim() ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="mt-4 text-sm font-medium text-brand-600 hover:text-brand-700"
                      >
                        Очистить поиск
                      </button>
                    ) : null
                  }
                />
              ) : (
                <div className="divide-y divide-line-soft/80">
                  {filteredChats.map((chat) => {
                    const source = chat._source;
                    const isAvito = source === 'avito';
                    const isSelected = isAvito
                      ? isAvitoActive && String(chat.id) === String(selectedAvitoChatId)
                      : !isAvitoActive && String(chat.id) === String(activeChatId);

                    return (
                      <UnifiedChatListRow
                        key={`${source}-${chat.id}`}
                        chat={chat}
                        source={source}
                        isSelected={isSelected}
                        avitoUserId={avitoUserId}
                        currentUserId={user?.id}
                        onSelect={() => handleSelectChat(chat)}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Правая панель — активный чат */}
          <div
            className={`${
              activeChatId ? 'flex' : 'hidden lg:flex'
            } min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-subtle max-lg:h-full md:h-full md:max-h-full ${
              activeChatId ? 'max-lg:fixed max-lg:inset-0 max-lg:z-30' : ''
            }`}
          >
            {activeChatId ? (
              isAvitoActive ? (
                <AvitoChatPanel
                  chat={selectedAvitoChatObj}
                  chatId={activeChatId}
                  avitoUserId={avitoUserId}
                  onBack={handleBackToList}
                />
              ) : (
                <GarageChatPanel
                  chat={isGroupChatActive ? selectedGroupChat : selectedGarageChat}
                  chatId={activeChatId}
                  isGroupChat={isGroupChatActive}
                  onBack={handleBackToList}
                  onChatDeleted={handleBackToList}
                />
              )
            ) : (
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-gradient-to-b from-surface-subtle to-surface-muted p-6">
                <div className="max-w-sm text-center">
                  <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-3xl bg-surface shadow-md ring-1 ring-line/60">
                    <svg className="h-12 w-12 text-brand-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                  </div>
                  <p className="text-lg font-semibold text-ink">Выберите диалог</p>
                  <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                    Слева — все переписки. Откройте чат, чтобы ответить покупателю или посмотреть историю.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// Универсальный компонент строки чата
function UnifiedChatListRow({ chat, source, isSelected, avitoUserId, currentUserId, onSelect }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const isAvito = source === 'avito';
  const isOrganization = source === 'organization';
  const isSellers = source === 'sellers';
  const isAutoservice = source === 'autoservice';
  const isGroupRow = isOrganization || isSellers || isAutoservice;

  const counterpartyAvatar = isAutoservice
    ? (currentUserId === chat.buyer_id ? chat.organization_logo : chat.buyer_avatar_url)
    : !isAvito && !isGroupRow
      ? (currentUserId === chat.seller_id ? chat.buyer_avatar_url : chat.seller_avatar_url)
      : null;

  const img = isAvito
    ? (chat.context_image_url || chat.avatar_url)
    : isGroupRow
      ? (isAutoservice ? counterpartyAvatar : chat.product_photo_url)
      : (counterpartyAvatar || chat.product_photo_url);

  const title = isAvito
    ? (() => {
        const mine = avitoUserId != null ? String(avitoUserId) : '';
        const others = (chat.participants || []).filter((p) => p.id && p.id !== mine);
        const joined = others.map((p) => p.name).filter(Boolean).join(', ');
        return joined || chat.title || 'Чат';
      })()
    : isAutoservice
      ? (currentUserId === chat.buyer_id
          ? (chat.organization_name || 'Автосервис')
          : (chat.title || chat.buyer_name || 'Клиент автосервиса'))
      : isGroupRow
        ? (chat.title || chat.organization_name || (isSellers ? 'Чат продавцов' : 'Чат организации'))
        : (currentUserId === chat.seller_id
            ? (chat.buyer_name || 'Покупатель')
            : (chat.seller_name || chat.seller_organization || 'Продавец'));

  const lastMessageText = isAvito
    ? (chat.last_message_text || 'Нет сообщений')
    : (chat.last_message?.message || '');

  const lastMessageTime = isAvito
    ? chat.last_message_created_at
    : chat.last_message?.created_at;

  const lastMessageIsMine = isAvito
    ? chat.last_message_is_mine
    : (chat.last_message?.sender_id === currentUserId);

  const placeholderLetter = (title && title.charAt(0).toUpperCase()) || 'Ч';
  const unreadCount = getUnifiedChatUnreadCount({ ...chat, _source: source }, currentUserId);

  // Handler for photo click - navigate to product
  const handlePhotoClick = async (e) => {
    e.stopPropagation();
    if (isGroupRow) return;
    
    if (isAvito) {
      // For Avito: check if product is linked
      if (chat.linked_product_id) {
        // Already have the link - navigate directly
        navigate(`/part/${chat.linked_product_id}`);
      } else if (chat.context_url) {
        // Try to fetch product link first
        try {
          const linkData = await dispatch(fetchAvitoChatProductLink(chat.id)).unwrap();
          if (linkData?.linked && linkData?.product_id) {
            // Product is linked - navigate to it
            navigate(`/part/${linkData.product_id}`);
          } else {
            // No link - open ProductNotFound page in new tab
            const encodedUrl = encodeURIComponent(chat.context_url);
            window.open(`/product-not-found?avitoUrl=${encodedUrl}`, '_blank');
          }
        } catch (error) {
          // Error fetching link - open ProductNotFound page
          const encodedUrl = encodeURIComponent(chat.context_url);
          window.open(`/product-not-found?avitoUrl=${encodedUrl}`, '_blank');
        }
      }
    } else {
      // For Свой Гараж: navigate to internal product
      if (chat.product_id) {
        navigate(`/part/${chat.product_id}`);
      }
    }
  };

  // Handler for source icon click
  const handleSourceIconClick = (e) => {
    e.stopPropagation();
    if (isGroupRow) return;
    
    if (isAvito) {
      // Avito icon: always open external URL
      if (chat.context_url) {
        window.open(chat.context_url, '_blank', 'noopener,noreferrer');
      }
    } else {
      // Свой Гараж icon: navigate to internal product
      if (chat.product_id) {
        navigate(`/part/${chat.product_id}`);
      }
    }
  };

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative w-full px-3 py-3.5 text-left transition-colors sm:px-4 ${
        isSelected
          ? 'bg-brand-50/90 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-brand-600'
          : 'hover:bg-surface-muted/90'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`relative flex-shrink-0 ${isGroupRow ? '' : 'cursor-pointer'}`}
          onClick={isGroupRow ? undefined : handlePhotoClick}
          title={isGroupRow ? undefined : 'Перейти к товару'}
        >
          {img ? (
            <img
              src={img}
              alt=""
              className="h-12 w-12 rounded-2xl object-cover ring-2 ring-white shadow-sm transition-all group-hover:ring-brand-200"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 text-lg font-semibold text-white shadow-sm ring-2 ring-white">
              {placeholderLetter}
            </div>
          )}
          <span
            className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-surface shadow ring-1 ring-line"
            onClick={isGroupRow ? undefined : handleSourceIconClick}
            title={isAvito ? 'Открыть на Авито' : isAutoservice ? 'Автосервис' : isSellers ? 'Продавцы' : isOrganization ? 'Организация' : 'Перейти к товару'}
          >
            {isSellers ? (
              <svg className="h-3 w-3 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M13.5 21v-7.5a.75.75 0 01.75-.75h3a.75.75 0 01.75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.35m-16.5 11.65V9.35m0 0a3.001 3.001 0 003.75-.615A2.993 2.993 0 009.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 002.25 1.016c.896 0 1.7-.393 2.25-1.016a3.001 3.001 0 003.75.614m-16.5 0a3.004 3.004 0 01-.621-4.72L4.318 3.44A1.5 1.5 0 015.378 3h13.243a1.5 1.5 0 011.06.44l1.19 1.189a3 3 0 01-.621 4.72m-13.5 8.65h3.75a.75.75 0 00.75-.75V13.5a.75.75 0 00-.75-.75H6.75a.75.75 0 00-.75.75v3.15c0 .415.336.75.75.75z" />
              </svg>
            ) : isAutoservice ? (
              <svg className="h-3 w-3 text-sky-700" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path d="M14.7 6.3a4.6 4.6 0 00-6.06 6.05L3 18.07 5.93 21l5.72-5.64a4.6 4.6 0 006.05-6.06L14.5 12.5l-2.5-2.5 2.7-3.7z" />
              </svg>
            ) : isOrganization ? (
              <svg className="h-3 w-3 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M2.25 21h19.5m-18-18v18m10.5-18v18m6-13.5V21M6.75 6.75h.75m-.75 3h.75m-.75 3h.75m3-6h.75m-.75 3h.75m-.75 3h.75M6.75 21v-3.375c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21M3 3h12m-.75 4.5H21m-3.75 3.75h.008v.008h-.008v-.008zm0 3h.008v.008h-.008v-.008zm0 3h.008v.008h-.008v-.008z" />
              </svg>
            ) : (
              <img
                src={isAvito ? '/logos/avito.png' : '/logos/svoygarage.png'}
                alt=""
                className="h-3.5 w-3.5 object-contain"
              />
            )}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className={`truncate text-[15px] ${unreadCount > 0 ? 'font-bold text-ink' : 'font-semibold text-ink'}`}>
                {title}
              </h3>
              {!isAvito && !isGroupRow && chat.product_name && (
                <p className="truncate text-xs text-ink-muted">{chat.product_name}</p>
              )}
              {isAutoservice && currentUserId === chat.buyer_id && chat.organization_name ? (
                <p className="truncate text-xs text-ink-muted">{chat.organization_name}</p>
              ) : (isGroupRow || isAutoservice) && chat.participants_count > 0 ? (
                <p className="truncate text-xs text-ink-muted">{chat.participants_count} участников</p>
              ) : null}
              {isAvito && chat.context_title && (
                <p className="truncate text-xs text-ink-muted">{chat.context_title}</p>
              )}
              {isAutoservice && chat.autoservice_context_label && (
                <p className="truncate text-xs text-ink-muted">{chat.autoservice_context_label}</p>
              )}
            </div>
            {lastMessageTime && (
              <span className="flex-shrink-0 text-[11px] text-ink-faint">
                {formatListDate(lastMessageTime)}
              </span>
            )}
          </div>

          {lastMessageText && (
            <div className="flex items-center gap-1.5">
              {lastMessageIsMine && (
                <svg className="h-3.5 w-3.5 flex-shrink-0 text-brand-500" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                </svg>
              )}
              <p className={`truncate text-sm ${unreadCount > 0 ? 'font-medium text-ink' : 'text-ink-muted'}`}>
                {lastMessageIsMine ? `Вы: ${lastMessageText}` : lastMessageText}
              </p>
            </div>
          )}
        </div>

        {unreadCount > 0 && (
          <span className="mt-1 flex h-5 min-w-[20px] flex-shrink-0 items-center justify-center rounded-full bg-brand-600 px-1.5 text-[11px] font-bold text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </div>
    </button>
  );
}

// Панель чата Свой Гараж - полноценная реализация
function GarageChatPanel({ chat, chatId, isGroupChat = false, onBack, onChatDeleted }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const keyboardInset = useVisualViewportInset();
  const { user } = useSelector((state) => state.auth);
  const { messages, currentChat, wsConnected, typingByChatId, chatsScope } = useSelector((state) => state.chats);
  const replyToMessage = useSelector(state => state.chats.replyToMessage);
  const [newMessage, setNewMessage] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [showParticipants, setShowParticipants] = useState(false);
  const [showClientProfile, setShowClientProfile] = useState(false);
  const messagesEndRef = useRef(null);
  const messagesScrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const messageInputRef = useRef(null);
  const prevMessagesCountRef = useRef(0);
  const lastScrolledChatRef = useRef(null);
  
  // Media Lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxMediaIndex, setLightboxMediaIndex] = useState(0);

  // Загружаем сообщения при открытии чата
  useEffect(() => {
    if (!chatId) return;
    dispatch(fetchChatMessages({ chatId: parseInt(chatId, 10) }));
  }, [dispatch, chatId]);

  useEffect(() => {
    if (!chatId || !chat) return;
    if (String(chat.id) !== String(chatId)) return;
    dispatch(setCurrentChat(chat));
  }, [dispatch, chatId, chat]);

  useEffect(() => {
    setShowParticipants(false);
    setShowClientProfile(false);
  }, [chatId]);

  // Автоскролл к последнему сообщению
  useEffect(() => {
    const lastMessage = messages[messages.length - 1];
    const belongsToChat = lastMessage?.chat_id == null || String(lastMessage.chat_id) === String(chatId);
    const isNewChat = lastScrolledChatRef.current !== String(chatId);
    if (isNewChat && (messages.length === 0 || !belongsToChat)) return;

    const container = messagesScrollRef.current;
    const behavior = !isNewChat && messages.length === prevMessagesCountRef.current + 1 ? 'smooth' : 'auto';
    if (isNewChat || messages.length > prevMessagesCountRef.current) {
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior });
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior });
      }
      lastScrolledChatRef.current = String(chatId);
    }
    prevMessagesCountRef.current = messages.length;
  }, [messages, chatId]);

  // Polling если WS не подключен
  useEffect(() => {
    if (!chatId || wsConnected) return;
    const interval = setInterval(() => {
      dispatch(fetchChatMessages({ chatId: parseInt(chatId) }));
    }, 3000);
    return () => clearInterval(interval);
  }, [chatId, wsConnected, dispatch]);

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if ((!newMessage.trim() && selectedFiles.length === 0) || !chatId || !user) return;

    if (selectedFiles.length > 0) {
      // Отправка медиа
      setUploading(true);
      try {
        await dispatch(sendChatMedia({
          chatId: parseInt(chatId),
          files: selectedFiles,
          message: newMessage.trim()
        }));
        setSelectedFiles([]);
        setNewMessage('');
      } catch (error) {
        console.error('Ошибка отправки медиа:', error);
      } finally {
        setUploading(false);
      }
      return;
    }

    // Отправка текстового сообщения
    dispatch(addOptimisticMessage({
      chatId: parseInt(chatId),
      message: newMessage.trim(),
      senderId: user.id,
      reply_to_id: replyToMessage?.id || null,
      reply_to: replyToMessage ? {
        id: replyToMessage.id,
        message: replyToMessage.message,
        sender_id: replyToMessage.sender_id,
        created_at: replyToMessage.created_at
      } : null
    }));

    dispatch(sendWebSocketMessage(
      parseInt(chatId),
      user.id,
      newMessage.trim(),
      replyToMessage?.id || null
    ));

    // Очищаем ответ и поле ввода
    setNewMessage('');
    dispatch(setReplyToMessage(null));
  };

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length + selectedFiles.length > 5) {
      alert('Максимум 5 файлов');
      return;
    }
    setSelectedFiles([...selectedFiles, ...files]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Обработка ответа на сообщение
  const handleReply = (message) => {
    dispatch(setReplyToMessage(message));
    messageInputRef.current?.focus();
  };

  // Авторастущий textarea композера
  useEffect(() => {
    const el = messageInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [newMessage]);

  const formatMessageTime = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    const now = new Date();
    const diff = now - date;
    
    if (diff < 86400000 && date.getDate() === now.getDate()) {
      return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }
    if (diff < 172800000) return 'Вчера';
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' });
  };

  // Получаем все медиа из всех сообщений чата
  const allChatMedia = useMemo(() => {
    const mediaList = [];

    messages.forEach((message) => {
      if (message.media && message.media.length > 0) {
        message.media.forEach((mediaItem) => {
          if (mediaItem.media_type === 'image' || mediaItem.media_type === 'video') {
            mediaList.push({
              id: mediaItem.id,
              messageId: message.id,
              media_type: mediaItem.media_type,
              original_filename: mediaItem.original_filename,
            });
          }
        });
      }
    });

    return mediaList;
  }, [messages]);

  // Открыть lightbox с конкретным медиа
  const openMediaLightbox = (mediaId) => {
    const index = allChatMedia.findIndex(m => m.id === mediaId);
    if (index !== -1) {
      setLightboxMediaIndex(index);
      setLightboxOpen(true);
    }
  };

  // Получаем имя автора ответа
  const getReplyAuthorLabel = (replyTo) => {
    if (!replyTo || !user?.id || !chat) return 'Сообщение';
    const sid = replyTo.sender_id;
    if (sid === user.id) return 'Вы';
    if (sid === chat.seller_id) {
      return chat.seller_name || chat.seller_organization || 'Продавец';
    }
    if (sid === chat.buyer_id) {
      return chat.buyer_name || (isAutoserviceChat ? 'Клиент' : 'Покупатель');
    }
    if (isAutoserviceChat) {
      return 'Автосервис';
    }
    return 'Собеседник';
  };

  const handleReplyJump = useCallback((replyToId) => {
    if (replyToId == null || replyToId === '') return;
    const sid = String(replyToId);
    const root = messagesScrollRef.current;
    const element = root?.querySelector(`[data-message-row-id="${CSS.escape(sid)}"]`);
    if (!element) return;

    element.scrollIntoView({ behavior: 'smooth', block: 'center' });

    const dimAfterMs = 280;
    const dimHoldMs = 420;
    const transitionMs = 320;
    window.setTimeout(() => {
      element.classList.add('transition-[filter]', 'duration-300', 'brightness-75');
    }, dimAfterMs);
    window.setTimeout(() => {
      element.classList.remove('brightness-75');
    }, dimAfterMs + dimHoldMs);
    window.setTimeout(() => {
      element.classList.remove('transition-[filter]', 'duration-300');
    }, dimAfterMs + dimHoldMs + transitionMs);
  }, []);

  const isAutoserviceChat = chat?.chat_type === 'autoservice';
  const isAutoserviceClientSide = isAutoserviceChat && user?.id === chat?.buyer_id;

  const title = isAutoserviceChat
    ? (isAutoserviceClientSide
        ? (chat?.organization_name || 'Автосервис')
        : (chat?.title || chat?.buyer_name || 'Клиент автосервиса'))
    : isGroupChat
      ? (chat?.title || chat?.organization_name || 'Чат организации')
      : (user?.id === chat?.seller_id
          ? (chat?.buyer_name || 'Покупатель')
          : (chat?.seller_name || chat?.seller_organization || 'Продавец'));

  const typingUserId = chatId ? typingByChatId[parseInt(chatId, 10)] : null;
  const typingLabel = typingUserId && typingUserId !== user?.id ? 'печатает…' : null;

  // Лента: разделители дней + склейка подряд идущих сообщений одного отправителя
  const feedItems = useMemo(() => {
    const GROUP_GAP_MS = 5 * 60 * 1000;
    const items = [];
    let prev = null;
    messages.forEach((message) => {
      const day = message.created_at ? new Date(message.created_at).toDateString() : '';
      const prevDay = prev?.created_at ? new Date(prev.created_at).toDateString() : '';
      const gap = prev ? Math.abs(new Date(message.created_at) - new Date(prev.created_at)) : Infinity;
      const continuesGroup = Boolean(
        prev && prev.sender_id === message.sender_id && day === prevDay && gap < GROUP_GAP_MS,
      );
      if (day !== prevDay) {
        items.push({ kind: 'day', id: `day-${day}-${message.id}`, label: formatDayLabel(message.created_at) });
      }
      items.push({ kind: 'message', message, continuesGroup });
      prev = message;
    });
    items.forEach((item, i) => {
      if (item.kind !== 'message') return;
      const next = items[i + 1];
      item.lastOfGroup = !next || next.kind !== 'message' || !next.continuesGroup;
    });
    return items;
  }, [messages]);

  const counterpartyAvatar = !isGroupChat
    ? (user?.id === chat?.seller_id ? chat?.buyer_avatar_url : chat?.seller_avatar_url)
    : null;

  const openProduct = () => {
    if (chat?.product_id) {
      navigate(`/part/${chat.product_id}`);
    }
  };

  // Карточка контекста под шапкой: товар / клиент автосервиса / организация
  const contextCard = (() => {
    if (!chat) return null;
    if (isAutoserviceChat) {
      return {
        title: isAutoserviceClientSide
          ? (chat.organization_name || 'Автосервис')
          : (chat.buyer_name || 'Клиент автосервиса'),
        subtitle: chat.autoservice_context_label
          || (chat.participants_count > 0 ? `${chat.participants_count} участников` : null),
        icon: (
          <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path d="M14.7 6.3a4.6 4.6 0 00-6.06 6.05L3 18.07 5.93 21l5.72-5.64a4.6 4.6 0 006.05-6.06L14.5 12.5l-2.5-2.5 2.7-3.7z" />
          </svg>
        ),
        onClick: !isAutoserviceClientSide ? () => setShowClientProfile(true) : null,
      };
    }
    if (isGroupChat) {
      if (!chat.organization_name) return null;
      return {
        title: chat.organization_name,
        subtitle: chat.participants_count > 0 ? `${chat.participants_count} участников` : null,
        icon: (
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.25 21h19.5m-18-18v18m10.5-18v18m6-13.5V21M6.75 6.75h.75m-.75 3h.75m-.75 3h.75m3-6h.75m-.75 3h.75m-.75 3h.75M6.75 21v-3.375c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21M3 3h12m-.75 4.5H21m-3.75 3.75h.008v.008h-.008v-.008zm0 3h.008v.008h-.008v-.008zm0 3h.008v.008h-.008v-.008z" />
          </svg>
        ),
        onClick: () => setShowParticipants(true),
      };
    }
    if (chat.product_id) {
      const price = chat.product_price != null
        ? `${Number(chat.product_price).toLocaleString('ru-RU')} ₽`
        : null;
      return {
        imageUrl: chat.product_photo_url || null,
        title: chat.product_name || 'Товар',
        subtitle: [chat.product_article, price].filter(Boolean).join(' · ') || null,
        onClick: openProduct,
      };
    }
    return null;
  })();

  const counterpartyProfilePath = !isGroupChat
    ? getGarageCounterpartyProfilePath(chat, user?.id)
    : null;

  const handleDeleteChat = async () => {
    if (!chat?.can_delete || !chatId) return;
    if (!window.confirm('Удалить этот чат? Сообщения будут недоступны.')) return;
    try {
      await dispatch(deleteCustomChat(parseInt(chatId, 10))).unwrap();
      onChatDeleted?.();
      onBack?.();
    } catch (e) {
      alert(typeof e === 'string' ? e : 'Не удалось удалить чат');
    }
  };

  const headerMenuItems = [
    isGroupChat
      ? { label: 'Участники', onClick: () => setShowParticipants(true) }
      : null,
    isAutoserviceChat && !isAutoserviceClientSide
      ? { label: 'Профиль клиента', onClick: () => setShowClientProfile(true) }
      : null,
    !isGroupChat && counterpartyProfilePath
      ? { label: 'Профиль', to: counterpartyProfilePath }
      : null,
    !isGroupChat && chat?.product_id
      ? { label: 'К товару', onClick: openProduct }
      : null,
    chat?.can_delete
      ? { label: 'Удалить чат', onClick: handleDeleteChat, danger: true }
      : null,
  ];

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-subtle md:h-full">
      <ChatPanelHeader
        pinned
        onBack={onBack}
        avatar={
          isAutoserviceChat ? (
            isAutoserviceClientSide ? (
              chat?.organization_logo ? (
                <img
                  src={chat.organization_logo}
                  alt=""
                  className="h-11 w-11 rounded-2xl object-cover ring-2 ring-white shadow-sm flex-shrink-0"
                />
              ) : (
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-sky-600 text-sm font-semibold text-white shadow-sm ring-2 ring-white">
                  А
                </div>
              )
            ) : (
              <UserAvatar
                avatarUrl={chat?.buyer_avatar_url}
                firstName={chat?.buyer_name}
                lastName=""
                size="md"
                className="ring-2 ring-white shadow-sm"
              />
            )
          ) : isGroupChat ? (
            chat?.product_photo_url ? (
              <img
                src={chat.product_photo_url}
                alt=""
                className="h-11 w-11 rounded-2xl object-cover ring-2 ring-white shadow-sm flex-shrink-0"
              />
            ) : (
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 text-sm font-semibold text-white shadow-sm ring-2 ring-white">
                {(title && title.charAt(0).toUpperCase()) || 'Ч'}
              </div>
            )
          ) : counterpartyAvatar ? (
            <UserAvatar
              avatarUrl={counterpartyAvatar}
              firstName={user?.id === chat?.seller_id ? undefined : chat?.seller_name}
              lastName={user?.id === chat?.seller_id ? chat?.buyer_name : undefined}
              size="md"
              className="ring-2 ring-white shadow-sm"
            />
          ) : chat?.product_photo_url ? (
            <button type="button" onClick={openProduct} className="flex-shrink-0">
              <img
                src={chat.product_photo_url}
                alt=""
                className="h-11 w-11 rounded-2xl object-cover ring-2 ring-white shadow-sm"
              />
            </button>
          ) : (
            <UserAvatar
              avatarUrl={null}
              firstName={user?.id === chat?.seller_id ? chat?.buyer_name : chat?.seller_name}
              lastName=""
              size="md"
              className="ring-2 ring-white shadow-sm"
            />
          )
        }
        title={title}
        subtitle={typingLabel || (isAutoserviceChat ? chat?.autoservice_context_label : null)}
        trailing={<ChatPanelMenu items={headerMenuItems} />}
      />

      {contextCard ? <ChatContextCard {...contextCard} /> : null}

      <ChatParticipantsPanel
        chatId={chatId ? parseInt(chatId, 10) : null}
        isOpen={isGroupChat && showParticipants}
        onClose={() => setShowParticipants(false)}
        canManage={Boolean(chat?.can_manage)}
        onChanged={() => dispatch(fetchUserChats({ scope: chatsScope }))}
      />

      <AutoserviceChatClientModal
        chatId={chatId ? parseInt(chatId, 10) : null}
        isOpen={isAutoserviceChat && showClientProfile}
        onClose={() => setShowClientProfile(false)}
      />

      {/* Сообщения */}
      <div
        ref={messagesScrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-4 sm:px-4"
      >
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[200px] items-center justify-center">
            <ChatEmptyState
              icon={(
                <svg className="h-10 w-10 text-brand-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
              )}
              title="Начните беседу"
              subtitle={isAutoserviceChat
                ? (isAutoserviceClientSide ? 'Напишите сообщение автосервису' : 'Напишите сообщение клиенту')
                : isGroupChat ? 'Напишите первое сообщение в групповой чат' : 'Напишите первое сообщение покупателю или продавцу'}
            />
          </div>
        ) : (
          <div>
            {feedItems.map((item, itemIndex) => {
              if (item.kind === 'day') {
                return (
                  <div key={item.id} className={`flex justify-center ${itemIndex === 0 ? 'pt-0 pb-1' : 'py-2'}`}>
                    <span className="rounded-full bg-surface/85 px-3 py-1 text-xs font-medium text-ink-muted shadow-sm ring-1 ring-line/80">
                      {item.label}
                    </span>
                  </div>
                );
              }
              const message = item.message;
              const isOwn = message.sender_id === user?.id;
              const isFirstOfGroup = !item.continuesGroup;
              const isLastOfGroup = item.lastOfGroup;
              return (
                <div
                  key={message.id}
                  data-message-row-id={message.id}
                  className={`group flex ${itemIndex === 0 ? '' : isFirstOfGroup ? 'mt-2.5' : 'mt-0.5'} ${isOwn ? 'justify-end' : 'justify-start'}`}
                >
                  <SwipeableMessage
                    message={message}
                    onReply={handleReply}
                    isOwn={isOwn}
                  >
                    <div
                      className={`flex items-end gap-1.5 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}
                    >
                      {!isOwn && isGroupChat && (
                        isLastOfGroup ? (
                          <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-sky-600 text-[11px] font-semibold text-white shadow-sm">
                            {(message.sender_name || 'У').charAt(0).toUpperCase()}
                          </div>
                        ) : (
                          <div className="w-7 flex-shrink-0" />
                        )
                      )}
                      <div className="message-bubble relative min-w-0">
                        {!isOwn && isGroupChat && message.sender_name && isFirstOfGroup && (
                          <p className="text-xs text-ink-muted mb-0.5 px-1">{message.sender_name}</p>
                        )}
                        {/* Превью ответа с визуальной связью */}
                        {message.reply_to && (
                          <div className="relative">
                            {/* Вертикальная линия связи */}
                            <div className={`absolute top-2 bottom-2 w-[3px] rounded-full ${
                              isOwn ? 'bg-surface/50' : 'bg-brand-400/70'
                            }`} style={{ left: '8px' }}></div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleReplyJump(message.reply_to_id ?? message.reply_to?.id);
                              }}
                              className={`block w-full text-left overflow-hidden pl-4 pr-3 py-2 ${
                                isOwn
                                  ? 'bg-brand-700/70 hover:bg-brand-700/80 rounded-t-2xl'
                                  : 'bg-brand-50 hover:bg-brand-100 rounded-t-2xl'
                              } transition-colors border-b ${isOwn ? 'border-white/20' : 'border-brand-100'}`}
                            >
                              <div className={`${isOwn ? 'text-brand-100' : 'text-ink-soft'}`}>
                                <p className={`text-[11px] font-semibold uppercase tracking-wide ${isOwn ? 'text-brand-200' : 'text-brand-600'}`}>
                                  {getReplyAuthorLabel(message.reply_to)}
                                </p>
                                <p className={`text-xs truncate mt-0.5 ${isOwn ? 'text-brand-50/90' : 'text-ink-soft'}`}>
                                  {(message.reply_to.message && String(message.reply_to.message).trim()) ||
                                  (message.reply_to.media && message.reply_to.media.length > 0 ? '📎 Медиа' : 'Сообщение')}
                                </p>
                              </div>
                            </button>
                          </div>
                        )}

                        <div className={`max-w-xs sm:max-w-sm px-4 py-2.5 ${
                          message.reply_to
                            ? (isOwn
                                ? `bg-brand-600 text-white rounded-t-none rounded-bl-xl ${isLastOfGroup ? 'rounded-br-md' : 'rounded-br-2xl'}`
                                : `bg-surface text-ink shadow-sm rounded-t-none rounded-br-xl ${isLastOfGroup ? 'rounded-bl-md' : 'rounded-bl-2xl'} border border-line-soft`)
                            : (isOwn
                                ? `bg-brand-600 text-white rounded-2xl ${isLastOfGroup ? 'rounded-br-md' : ''}`
                                : `bg-surface text-ink shadow-sm rounded-2xl ${isLastOfGroup ? 'rounded-bl-md' : ''} border border-line-soft/80`)
                        }`}
                        data-message-bubble="true"
                        >
                        {message.message && <p className="text-sm break-words">{message.message}</p>}
                        {message.media && message.media.length > 0 && (
                          <div className="mt-2 space-y-2">
                            {message.media.map((mediaItem) => (
                              <div key={mediaItem.id}>
                                <GarageChatMediaPreview
                                  mediaItem={mediaItem}
                                  onOpen={openMediaLightbox}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                        {isLastOfGroup && (
                        <div className="flex items-center justify-end mt-1.5 space-x-1">
                          <p className={`text-xs ${isOwn ? 'text-brand-100' : 'text-ink-muted'}`}>
                            {formatMessageTime(message.created_at)}
                          </p>
                          {isOwn && (
                            <span className="flex-shrink-0">
                              {message.id?.toString().startsWith('temp_') ? (
                                // Отправляется
                                <svg className="w-4 h-4 text-brand-200 animate-spin" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                              ) : message.media && message.media.some(m => m.is_processing) ? (
                                // Медиа обрабатывается
                                <svg className="w-4 h-4 text-brand-200 animate-spin" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                              ) : message.is_read ? (
                                // Прочитано (двойная галочка)
                                <svg className="w-4 h-4 text-brand-200" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z"/>
                                </svg>
                              ) : (
                                // Доставлено (одна галочка)
                                <svg className="w-4 h-4 text-brand-200" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                                </svg>
                              )}
                            </span>
                          )}
                        </div>
                        )}
                        </div>
                      </div>
                      <ReplyArrow
                        message={message}
                        onReply={handleReply}
                        isOwn={isOwn}
                      />
                    </div>
                  </SwipeableMessage>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Ввод сообщения */}
      <form
        onSubmit={handleSendMessage}
        className="flex-shrink-0 border-t border-line/80 bg-surface/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] backdrop-blur-sm sm:p-4"
        style={{ marginBottom: keyboardInset > 0 ? `${keyboardInset}px` : undefined }}
      >
        {/* Reply Preview */}
        {replyToMessage && (
          <div className="px-4 pt-3">
            <ReplyPreview 
              replyTo={replyToMessage} 
              onCancel={() => dispatch(setReplyToMessage(null))} 
            />
          </div>
        )}
        
        {selectedFiles.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {selectedFiles.map((file, idx) => (
              <div key={idx} className="relative">
                <span className="text-xs bg-surface-subtle px-2 py-1 rounded">{file.name}</span>
                <button
                  type="button"
                  onClick={() => setSelectedFiles(selectedFiles.filter((_, i) => i !== idx))}
                  className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full w-4 h-4 flex items-center justify-center text-xs"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface-muted p-1.5 focus-within:border-brand-300 focus-within:bg-surface focus-within:ring-2 focus-within:ring-brand-500/15">
          <button 
            type="button" 
            onClick={() => fileInputRef.current?.click()} 
            disabled={uploading || selectedFiles.length >= 5}
            className="flex-shrink-0 rounded-xl p-2.5 text-ink-muted transition-colors hover:bg-surface hover:text-brand-600 disabled:opacity-50"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
            </svg>
          </button>
          <input 
            ref={fileInputRef} 
            type="file" 
            multiple 
            accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar,.7z"
            onChange={handleFileSelect} 
            className="hidden" 
          />
          <textarea
            ref={messageInputRef}
            rows={1}
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage(e);
              }
            }}
            placeholder={selectedFiles.length > 0 ? 'Добавить комментарий…' : replyToMessage ? 'Ответить…' : 'Сообщение…'}
            className="max-h-36 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-sm outline-none placeholder:text-ink-faint"
            disabled={uploading}
          />
          <button 
            type="submit" 
            disabled={(!newMessage.trim() && selectedFiles.length === 0) || uploading}
            className="flex-shrink-0 rounded-xl bg-brand-600 p-2.5 text-white transition-colors hover:bg-brand-700 disabled:bg-line-strong disabled:cursor-not-allowed"
          >
            {uploading ? (
              <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            ) : (
              <svg className="w-5 h-5 rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            )}
          </button>
        </div>
      </form>

      {/* Media Lightbox */}
      <MediaLightbox
        mediaItems={allChatMedia}
        currentIndex={lightboxMediaIndex}
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        onIndexChange={setLightboxMediaIndex}
      />
    </div>
  );
}

// Панель чата Авито
function AvitoChatPanel({ chat, chatId, avitoUserId, onBack }) {
  const dispatch = useDispatch();
  const keyboardInset = useVisualViewportInset();
  const { messages, chatDetail, chatDetailLoading, sending } = useSelector((state) => state.avitoChats);
  const [newMessage, setNewMessage] = useState('');
  const messageInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const messagesScrollRef = useRef(null);
  const lastScrolledChatRef = useRef(null);
  const prevMessagesCountRef = useRef(0);
  
  // Media Lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxMediaIndex, setLightboxMediaIndex] = useState(0);

  useEffect(() => {
    if (!chatId) return;
    dispatch(setSelectedAvitoChatId(chatId));
    dispatch(fetchAvitoMessages(chatId));
    dispatch(fetchAvitoChatDetail(chatId));
    dispatch(fetchAvitoChatProductLink(chatId));
    dispatch(markAvitoChatRead(chatId));
  }, [dispatch, chatId]);

  useEffect(() => {
    const isNewChat = lastScrolledChatRef.current !== String(chatId);
    if (isNewChat && messages.length === 0) return;

    if (isNewChat || messages.length > prevMessagesCountRef.current) {
      const container = messagesScrollRef.current;
      const behavior = isNewChat ? 'auto' : 'smooth';
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior });
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior });
      }
      lastScrolledChatRef.current = String(chatId);
    }
    prevMessagesCountRef.current = messages.length;
  }, [messages, chatId]);

  // Авторастущий textarea композера
  useEffect(() => {
    const el = messageInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [newMessage]);

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!newMessage.trim() || !chatId) return;
    await dispatch(sendAvitoMessage({ chatId, message: newMessage.trim() }));
    setNewMessage('');
  };

  // Получаем все медиа из всех сообщений чата Avito
  const allAvitoMedia = useMemo(() => {
    const mediaList = [];
    
    messages.forEach(message => {
      const urls = Array.isArray(message.image_urls) && message.image_urls.length > 0
        ? message.image_urls
        : message.image_url ? [message.image_url] : [];
      
      // Добавляем изображения
      urls.forEach((url, idx) => {
        mediaList.push({
          id: `${message.id}_image_${idx}`,
          messageId: message.id,
          url: url,
          media_type: 'image',
          original_filename: message.message || 'Изображение',
        });
      });
      
      // Добавляем голосовые сообщения (если нужно)
      if (message.voice_url) {
        mediaList.push({
          id: `${message.id}_voice`,
          messageId: message.id,
          url: message.voice_url,
          media_type: 'voice',
          original_filename: 'Голосовое сообщение',
        });
      }
    });
    
    return mediaList;
  }, [messages]);

  // Открыть lightbox с конкретным медиа
  const openAvitoMediaLightbox = (mediaId) => {
    const index = allAvitoMedia.findIndex(m => m.id === mediaId);
    if (index !== -1) {
      setLightboxMediaIndex(index);
      setLightboxOpen(true);
    }
  };

  const displayChat = chatDetail && String(chatDetail.id) === String(chatId) ? chatDetail : chat;
  const title = (() => {
    const mine = avitoUserId != null ? String(avitoUserId) : '';
    const others = (displayChat?.participants || []).filter((p) => p.id && p.id !== mine);
    const joined = others.map((p) => p.name).filter(Boolean).join(', ');
    return joined || displayChat?.title || 'Чат';
  })();

  const renderMessageBubble = (message) => {
    const isOwn = Boolean(message?.is_outgoing);
    const mt = String(message.message_type || 'text').toLowerCase();
    const urls = Array.isArray(message.image_urls) && message.image_urls.length > 0
      ? message.image_urls
      : message.image_url ? [message.image_url] : [];
    const showText = Boolean(String(message.message || '').trim());

    return (
      <div key={message.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'} mb-2`}>
        <div className="max-w-[85%] sm:max-w-md">
          {!isOwn && message.sender_name && (
            <p className="text-xs text-ink-muted mb-0.5 px-1">{message.sender_name}</p>
          )}
          <div className={`px-4 py-2.5 rounded-2xl ${
            isOwn
              ? 'bg-brand-600 text-white rounded-br-md'
              : 'bg-surface text-ink shadow-sm rounded-bl-md border border-line-soft/80'
          }`}>
            {urls.length > 0 && (
              <div className="flex flex-col gap-2 mb-1">
                {urls.map((src, idx) => {
                  const mediaId = `${message.id}_image_${idx}`;
                  return (
                    <img 
                      key={src} 
                      src={src} 
                      alt="" 
                      className="max-w-full rounded-lg max-h-64 object-contain bg-black/5 cursor-pointer hover:opacity-90 transition-opacity" 
                      onClick={() => openAvitoMediaLightbox(mediaId)}
                    />
                  );
                })}
              </div>
            )}
            {message.voice_url ? (
              <VoicePlayer src={message.voice_url} isOwn={isOwn} />
            ) : null}
            {(mt === 'image' || mt === 'voice' || mt === 'file') && !showText && urls.length === 0 && !message.voice_url ? (
              <p className={`text-sm ${isOwn ? 'text-brand-100' : 'text-ink-muted'}`}>[вложение]</p>
            ) : null}
            {showText ? <p className="text-sm break-words">{message.message}</p> : null}
            <p className={`text-xs mt-1 ${isOwn ? 'text-brand-100' : 'text-ink-muted'}`}>
              {formatTime(message.created_at)}
            </p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-subtle md:h-full">
      <ChatPanelHeader
        pinned
        onBack={onBack}
        avatar={
          displayChat?.context_image_url || displayChat?.avatar_url ? (
            <img
              src={displayChat.context_image_url || displayChat.avatar_url}
              alt=""
              className="h-11 w-11 flex-shrink-0 rounded-2xl object-cover ring-2 ring-white shadow-sm"
            />
          ) : (
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 text-sm font-semibold text-white shadow-sm ring-2 ring-white">
              {(title && title.charAt(0).toUpperCase()) || 'Ч'}
            </div>
          )
        }
        title={title}
        trailing={
          <ChatPanelMenu
            items={[
              displayChat?.context_url
                ? { label: 'На Авито', href: displayChat.context_url }
                : null,
            ]}
          />
        }
      />

      {chatDetailLoading && (
        <p className="flex-shrink-0 border-b border-line-soft bg-surface/80 px-4 py-1.5 text-xs text-ink-faint">
          Обновление…
        </p>
      )}
      <div ref={messagesScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-4 sm:px-4">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[200px] items-center justify-center">
            <ChatEmptyState
              icon={(
                <svg className="h-10 w-10 text-brand-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
              )}
              title="Нет сообщений"
              subtitle="История переписки с Авито появится здесь"
            />
          </div>
        ) : (
          messages.map(renderMessageBubble)
        )}
        <div ref={messagesEndRef} />
      </div>

      <form
        onSubmit={handleSendMessage}
        className="flex-shrink-0 border-t border-line/80 bg-surface/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] backdrop-blur-sm sm:p-4"
        style={{ marginBottom: keyboardInset > 0 ? `${keyboardInset}px` : undefined }}
      >
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface-muted p-1.5 focus-within:border-brand-300 focus-within:bg-surface focus-within:ring-2 focus-within:ring-brand-500/15">
          <textarea
            ref={messageInputRef}
            rows={1}
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage(e);
              }
            }}
            placeholder="Сообщение…"
            className="max-h-36 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-sm outline-none placeholder:text-ink-faint"
          />
          <button
            type="submit"
            disabled={sending || !newMessage.trim()}
            className="flex-shrink-0 rounded-xl bg-brand-600 p-2.5 text-white transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-line-strong"
          >
            {sending ? (
              <svg className="h-5 w-5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
            ) : (
              <svg className="h-5 w-5 rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            )}
          </button>
        </div>
      </form>

      {/* Media Lightbox */}
      <MediaLightbox
        mediaItems={allAvitoMedia}
        currentIndex={lightboxMediaIndex}
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        onIndexChange={setLightboxMediaIndex}
        chatInfo={{
          isAvito: true,
          linkedProductId: displayChat?.linked_product_id || null,
          contextUrl: displayChat?.context_url || null,
        }}
      />
    </div>
  );
}

export default ChatsHubPage;
