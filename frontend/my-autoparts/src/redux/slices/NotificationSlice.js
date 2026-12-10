import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { apiRequest } from '../../utils/apiClient';
import {
  CABINET_MODE_AUTOSERVICE,
  CABINET_MODE_BUYER,
  CABINET_MODE_SELLER,
  getCabinetMode,
} from '../../utils/cabinetMode';

const FEED_LIMIT = 30;

const MODE_CATEGORIES = {
  // Автосервис: рабочие события сервиса + чаты с клиентами.
  [CABINET_MODE_AUTOSERVICE]: 'autoservice,messages',
  // Продавец: все категории — staff-события автосервиса он не получает,
  // а клиентские записи/отмены должны быть видны.
  [CABINET_MODE_SELLER]: 'orders,messages,search,other,autoservice',
};

function notificationFeedParams(getState) {
  const state = getState();
  const user = state.auth?.user;
  if (!user) return { categories: null, scope: null };
  const autoserviceOrganizationId = state.publicInfo?.autoserviceOrganizationId || null;
  const mode = getCabinetMode(user, { autoserviceOrganizationId });
  const categories = MODE_CATEGORIES[mode] || null;
  // Строгое разделение ленты по кабинетам на бэкенде; admin видит всё.
  const scope = [CABINET_MODE_AUTOSERVICE, CABINET_MODE_SELLER, CABINET_MODE_BUYER].includes(mode)
    ? mode
    : null;
  return { categories, scope };
}

function feedUrl(getState, offset = 0) {
  const { categories, scope } = notificationFeedParams(getState);
  let suffix = '';
  if (categories) suffix += `&categories=${encodeURIComponent(categories)}`;
  if (scope) suffix += `&scope=${encodeURIComponent(scope)}`;
  return `/notifications/feed?limit=${FEED_LIMIT}&offset=${offset}${suffix}`;
}

export const fetchNotifications = createAsyncThunk(
  'notifications/fetch',
  async (_, { getState, rejectWithValue }) => {
    try {
      return await apiRequest(feedUrl(getState));
    } catch (err) {
      return rejectWithValue(err?.detail || err?.message || 'Не удалось загрузить уведомления');
    }
  }
);

export const loadMoreNotifications = createAsyncThunk(
  'notifications/loadMore',
  async (_, { getState, rejectWithValue }) => {
    try {
      const offset = getState().notifications.items.length;
      return await apiRequest(feedUrl(getState, offset));
    } catch (err) {
      return rejectWithValue(err?.detail || err?.message || 'Ошибка');
    }
  }
);

export const markNotificationRead = createAsyncThunk(
  'notifications/markRead',
  async (id, { rejectWithValue }) => {
    try {
      return await apiRequest(`/notifications/feed/${id}/read`, { method: 'POST' });
    } catch (err) {
      return rejectWithValue(err?.detail || err?.message || 'Ошибка');
    }
  }
);

export const markAllNotificationsRead = createAsyncThunk(
  'notifications/markAllRead',
  async (_, { rejectWithValue }) => {
    try {
      await apiRequest('/notifications/feed/read-all', { method: 'POST' });
      return true;
    } catch (err) {
      return rejectWithValue(err?.detail || err?.message || 'Ошибка');
    }
  }
);

const notificationsSlice = createSlice({
  name: 'notifications',
  initialState: {
    items: [],
    unreadCount: 0,
    status: 'idle',
    error: null,
    modalOpen: false,
    lastFetchedAt: 0,
    highlightId: null,
    loadingMore: false,
    hasMore: false,
  },
  reducers: {
    openNotificationCenter(state) {
      state.modalOpen = true;
    },
    closeNotificationCenter(state) {
      state.modalOpen = false;
      state.highlightId = null;
    },
    clearNotifications(state) {
      state.items = [];
      state.unreadCount = 0;
      state.status = 'idle';
      state.error = null;
      state.modalOpen = false;
      state.lastFetchedAt = 0;
      state.highlightId = null;
      state.loadingMore = false;
      state.hasMore = false;
    },
    setHighlightId(state, action) {
      state.highlightId = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.items = Array.isArray(action.payload?.items) ? action.payload.items : [];
        state.unreadCount = Number(action.payload?.unread_count) || 0;
        state.lastFetchedAt = Date.now();
        state.hasMore = state.items.length >= FEED_LIMIT;
      })
      .addCase(fetchNotifications.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || 'Ошибка загрузки';
      })
      .addCase(loadMoreNotifications.pending, (state) => {
        state.loadingMore = true;
      })
      .addCase(loadMoreNotifications.fulfilled, (state, action) => {
        state.loadingMore = false;
        const page = Array.isArray(action.payload?.items) ? action.payload.items : [];
        const known = new Set(state.items.map((item) => item.id));
        state.items = [...state.items, ...page.filter((item) => !known.has(item.id))];
        state.hasMore = page.length >= FEED_LIMIT;
      })
      .addCase(loadMoreNotifications.rejected, (state) => {
        state.loadingMore = false;
        state.hasMore = false;
      })
      .addCase(markNotificationRead.fulfilled, (state, action) => {
        const updated = action.payload;
        const idx = state.items.findIndex((item) => item.id === updated?.id);
        if (idx >= 0) {
          const wasUnread = !state.items[idx].is_read;
          state.items[idx] = { ...state.items[idx], ...updated };
          if (wasUnread) state.unreadCount = Math.max(0, state.unreadCount - 1);
        }
      })
      .addCase(markAllNotificationsRead.fulfilled, (state) => {
        state.items = state.items.map((item) => ({ ...item, is_read: true }));
        state.unreadCount = 0;
      });
  },
});

export const {
  openNotificationCenter,
  closeNotificationCenter,
  clearNotifications,
  setHighlightId,
} = notificationsSlice.actions;
export default notificationsSlice.reducer;
