import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthReady } from '../../hooks/useAuthReady';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import Toast from '../../components/UI/Toast';
import { apiRequest } from '../../utils/apiClient';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import {
  autoserviceListTableClass,
  autoserviceListTheadRowClass,
  autoserviceListThClass,
  autoserviceListTbodyClass,
  autoserviceListTrClass,
  autoserviceListTdClass,
  autoserviceListTdRightClass,
} from '../../utils/warehouseListUi';

const STATUS_META = {
  sent: { label: 'Отправлено', className: 'bg-success-50 text-success-700 ring-success-100' },
  error: { label: 'Ошибка', className: 'bg-danger-50 text-danger-700 ring-danger-100' },
};

const inputClass = 'sg-pill-input mt-1';

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMoney(value) {
  const n = Number(value || 0);
  return `${n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ₽`;
}

function monthStart(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const PROVIDER_LABELS = { smsgold: 'SMS Gold', smsc: 'SMS Центр' };

function ProviderField({ label, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-ink-soft">{label}</label>
      {children}
    </div>
  );
}

function SettingsTab() {
  const [provider, setProvider] = useState('smsgold');
  const [smscLogin, setSmscLogin] = useState('');
  const [smscPassword, setSmscPassword] = useState('');
  const [smscConfigured, setSmscConfigured] = useState(false);
  const [smsgoldUser, setSmsgoldUser] = useState('');
  const [smsgoldPassword, setSmsgoldPassword] = useState('');
  const [smsgoldSender, setSmsgoldSender] = useState('');
  const [smsgoldConfigured, setSmsgoldConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    apiRequest('/admin/sms/settings')
      .then((data) => {
        setProvider(data?.provider || 'smsgold');
        setSmscLogin(data?.smsc_login || '');
        setSmscConfigured(Boolean(data?.smsc_configured));
        setSmsgoldUser(data?.smsgold_user || '');
        setSmsgoldSender(data?.smsgold_sender || '');
        setSmsgoldConfigured(Boolean(data?.smsgold_configured));
      })
      .catch(() => setToast({ variant: 'error', message: 'Не удалось загрузить настройки' }))
      .finally(() => setLoading(false));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiRequest('/admin/sms/settings', {
        method: 'PUT',
        body: JSON.stringify({
          provider,
          smsc_login: smscLogin,
          smsc_password: smscPassword || undefined,
          smsgold_user: smsgoldUser,
          smsgold_password: smsgoldPassword || undefined,
          smsgold_sender: smsgoldSender,
        }),
      });
      setProvider(data?.provider || provider);
      setSmscLogin(data?.smsc_login || '');
      setSmscConfigured(Boolean(data?.smsc_configured));
      setSmsgoldUser(data?.smsgold_user || '');
      setSmsgoldSender(data?.smsgold_sender || '');
      setSmsgoldConfigured(Boolean(data?.smsgold_configured));
      setSmscPassword('');
      setSmsgoldPassword('');
      setToast({ variant: 'success', message: 'Настройки сохранены' });
    } catch (err) {
      setToast({ variant: 'error', message: err?.message || 'Не удалось сохранить' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className="py-10 text-center text-sm text-ink-muted">Загрузка…</p>;
  }

  const passwordHint = (isSet) =>
    isSet ? '•••••••• (оставить без изменений)' : undefined;

  const providerCard = (id, title, children) => {
    const active = provider === id;
    return (
      <div
        role="radio"
        aria-checked={active}
        tabIndex={0}
        onClick={() => setProvider(id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setProvider(id);
          }
        }}
        className={`cursor-pointer rounded-sg-sm border bg-surface p-4 transition ${
          active ? 'border-brand-500 ring-2 ring-brand-200' : 'border-line hover:border-line-strong'
        }`}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-semibold text-ink">
            <span
              className={`inline-flex h-4 w-4 items-center justify-center rounded-full border ${
                active ? 'border-brand-600' : 'border-line-strong'
              }`}
            >
              {active ? <span className="h-2 w-2 rounded-full bg-brand-600" /> : null}
            </span>
            {title}
          </span>
          {active ? (
            <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-700">
              Активен
            </span>
          ) : null}
        </div>
        <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      </div>
    );
  };

  return (
    <form onSubmit={save} className="mx-auto max-w-md space-y-4">
      <p className="text-xs text-ink-faint">
        Выберите, через какой сервис отправлять SMS. Данные обоих сервисов можно заполнить заранее —
        активным будет только отмеченный.
      </p>

      {providerCard(
        'smsgold',
        'SMS Gold',
        <>
          <ProviderField label="ID пользователя SMS Gold">
            <input
              className={inputClass}
              value={smsgoldUser}
              onChange={(e) => setSmsgoldUser(e.target.value)}
              placeholder="XXXXX или ХХХХХ.X"
              autoComplete="username"
              maxLength={64}
            />
          </ProviderField>
          <ProviderField label="Пароль SMS Gold">
            <input
              type="password"
              className={inputClass}
              value={smsgoldPassword}
              onChange={(e) => setSmsgoldPassword(e.target.value)}
              placeholder={passwordHint(smsgoldConfigured) || 'Пароль от smsgold.ru'}
              autoComplete="new-password"
              maxLength={200}
            />
          </ProviderField>
          <ProviderField label="Имя отправителя">
            <input
              className={inputClass}
              value={smsgoldSender}
              onChange={(e) => setSmsgoldSender(e.target.value)}
              placeholder="Пусто — имя по умолчанию из кабинета"
              maxLength={16}
            />
          </ProviderField>
          <p className="text-xs text-ink-faint">
            ID и пароль берутся из аккаунта на smsgold.ru (Личный кабинет → Настройки → API).
          </p>
        </>,
      )}

      {providerCard(
        'smsc',
        'SMS Центр',
        <>
          <ProviderField label="Логин SMS Центр">
            <input
              className={inputClass}
              value={smscLogin}
              onChange={(e) => setSmscLogin(e.target.value)}
              placeholder="Логин от smsc.ru"
              autoComplete="username"
              maxLength={64}
            />
          </ProviderField>
          <ProviderField label="Пароль SMS Центр">
            <input
              type="password"
              className={inputClass}
              value={smscPassword}
              onChange={(e) => setSmscPassword(e.target.value)}
              placeholder={passwordHint(smscConfigured) || 'Пароль от smsc.ru'}
              autoComplete="new-password"
              maxLength={200}
            />
          </ProviderField>
          <p className="text-xs text-ink-faint">
            Логин и пароль от smsc.ru. Не забудьте добавить IP сервера в разрешённые в их кабинете.
          </p>
        </>,
      )}

      <button
        type="submit"
        disabled={saving}
        className="min-h-11 w-full rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
      >
        {saving ? 'Сохранение…' : 'Сохранить'}
      </button>
      {toast ? (
        <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />
      ) : null}
    </form>
  );
}

function HistoryTab() {
  const [dateFrom, setDateFrom] = useState(() => monthStart(new Date()));
  const [dateTo, setDateTo] = useState(() => today());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      const result = await apiRequest(`/admin/sms/history?${params.toString()}`);
      setData(result);
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить историю');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/admin/sms') load();
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [load]);

  const items = data?.items || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label className="block text-xs font-medium text-ink-soft">Период с</label>
          <input
            type="date"
            className="sg-pill-input mt-1 w-full"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
        </div>
        <div className="min-w-0 flex-1">
          <label className="block text-xs font-medium text-ink-soft">по</label>
          <input
            type="date"
            className="sg-pill-input mt-1 w-full"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>
        <div className="rounded-sg-sm border border-line bg-surface px-4 py-2 text-sm">
          <span className="text-ink-muted">Итого за период: </span>
          <span className="font-semibold text-ink">{formatMoney(data?.total_cost)}</span>
          <span className="ml-2 text-ink-faint">({data?.count ?? 0} сообщ.)</span>
        </div>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-ink-muted">Загрузка…</p>
      ) : error ? (
        <p className="py-10 text-center text-sm text-danger-600">{error}</p>
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-muted">За период отправок нет</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto sm:block">
            <table className={autoserviceListTableClass}>
              <thead>
                <tr className={autoserviceListTheadRowClass}>
                  <th className={`w-36 ${autoserviceListThClass}`}>Дата</th>
                  <th className={`w-40 ${autoserviceListThClass}`}>Телефон</th>
                  <th className={autoserviceListThClass}>Текст</th>
                  <th className={`w-24 ${autoserviceListThClass}`}>Шлюз</th>
                  <th className={`w-28 ${autoserviceListThClass}`}>Статус</th>
                  <th className={`w-20 ${autoserviceListThClass} text-right`}>Цена</th>
                </tr>
              </thead>
              <tbody className={autoserviceListTbodyClass}>
                {items.map((item) => {
                  const meta = STATUS_META[item.status] || { label: item.status, className: '' };
                  return (
                    <tr key={item.id} className={autoserviceListTrClass}>
                      <td className={`whitespace-nowrap ${autoserviceListTdClass}`}>
                        {formatDateTime(item.created_at)}
                      </td>
                      <td className={`whitespace-nowrap font-mono ${autoserviceListTdClass}`}>
                        {item.phone}
                      </td>
                      <td className={autoserviceListTdClass}>
                        <span className="block max-w-md truncate" title={item.error_message || item.text}>
                          {item.status === 'error' && item.error_message
                            ? item.error_message
                            : item.text}
                        </span>
                      </td>
                      <td className={`whitespace-nowrap ${autoserviceListTdClass}`}>
                        {PROVIDER_LABELS[item.provider] || item.provider || '—'}
                      </td>
                      <td className={autoserviceListTdClass}>
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.className}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className={`tabular-nums ${autoserviceListTdRightClass}`}>
                        {item.status === 'sent' ? formatMoney(item.cost) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 sm:hidden">
            {items.map((item) => {
              const meta = STATUS_META[item.status] || { label: item.status, className: '' };
              return (
                <div key={item.id} className="rounded-sg-sm border border-line bg-surface px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm text-ink">{item.phone}</span>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs text-ink-muted" title={item.error_message || item.text}>
                    {item.status === 'error' && item.error_message ? item.error_message : item.text}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-ink-faint">
                    <span>
                      {formatDateTime(item.created_at)}
                      <span className="ml-2">{PROVIDER_LABELS[item.provider] || item.provider || ''}</span>
                    </span>
                    <span className="font-semibold text-ink">
                      {item.status === 'sent' ? formatMoney(item.cost) : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function MessengersTab() {
  const [tgUsername, setTgUsername] = useState('');
  const [tgToken, setTgToken] = useState('');
  const [tgConfigured, setTgConfigured] = useState(false);
  const [maxUsername, setMaxUsername] = useState('');
  const [maxToken, setMaxToken] = useState('');
  const [maxConfigured, setMaxConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState('');
  const [toast, setToast] = useState(null);

  useEffect(() => {
    apiRequest('/admin/messengers/settings')
      .then((data) => {
        setTgUsername(data?.telegram_bot_username || '');
        setTgConfigured(Boolean(data?.telegram_configured));
        setMaxUsername(data?.max_bot_username || '');
        setMaxConfigured(Boolean(data?.max_configured));
      })
      .catch(() => setToast({ variant: 'error', message: 'Не удалось загрузить настройки' }))
      .finally(() => setLoading(false));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiRequest('/admin/messengers/settings', {
        method: 'PUT',
        body: JSON.stringify({
          telegram_bot_username: tgUsername,
          telegram_bot_token: tgToken || undefined,
          max_bot_username: maxUsername,
          max_bot_token: maxToken || undefined,
        }),
      });
      setTgUsername(data?.telegram_bot_username || '');
      setTgConfigured(Boolean(data?.telegram_configured));
      setMaxUsername(data?.max_bot_username || '');
      setMaxConfigured(Boolean(data?.max_configured));
      setTgToken('');
      setMaxToken('');
      setToast({ variant: 'success', message: 'Настройки сохранены' });
    } catch (err) {
      setToast({ variant: 'error', message: err?.message || 'Не удалось сохранить' });
    } finally {
      setSaving(false);
    }
  };

  const registerWebhook = async (channel) => {
    setWebhookBusy(channel);
    try {
      const data = await apiRequest(`/admin/messengers/${channel}/register-webhook`, {
        method: 'POST',
      });
      setToast({
        variant: 'success',
        message: `Webhook зарегистрирован${data?.bot_username ? ` (@${data.bot_username})` : ''}`,
      });
      if (data?.bot_username) {
        if (channel === 'telegram') setTgUsername(data.bot_username);
        if (channel === 'max') setMaxUsername(data.bot_username);
      }
    } catch (err) {
      setToast({ variant: 'error', message: err?.message || 'Не удалось зарегистрировать webhook' });
    } finally {
      setWebhookBusy('');
    }
  };

  if (loading) {
    return <p className="py-10 text-center text-sm text-ink-muted">Загрузка…</p>;
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-md space-y-4">
      <p className="text-xs text-ink-faint">
        Боты выдают клиентам счета на оплату в мессенджерах: клиент пишет боту (или переходит
        по ссылке из карточки счёта) — и получает PDF; клиенты, уже писавшие боту, доступны
        для прямой отправки из модалки счёта. Создайте бота в @BotFather (Telegram) или
        в кабинете dev.max.ru (MAX), вставьте токен и username и сохраните. Для MAX дополнительно
        нажмите «Зарегистрировать webhook»; Telegram работает через long polling и регистрации
        не требует.
      </p>

      <div className="rounded-sg-sm border border-line bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">Telegram</span>
          {tgConfigured ? (
            <span className="rounded-full bg-success-100 px-2 py-0.5 text-xs font-medium text-success-700">
              Настроен
            </span>
          ) : null}
        </div>
        <div className="space-y-3">
          <ProviderField label="Username бота">
            <input
              className={inputClass}
              value={tgUsername}
              onChange={(e) => setTgUsername(e.target.value)}
              placeholder="svoygarage_invoices_bot"
              maxLength={64}
            />
          </ProviderField>
          <ProviderField label="Токен бота">
            <input
              type="password"
              className={inputClass}
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
              placeholder={tgConfigured ? '•••••••• (оставить без изменений)' : 'Токен от @BotFather'}
              autoComplete="new-password"
              maxLength={200}
            />
          </ProviderField>
          <p className="text-xs text-ink-faint">
            Webhook регистрировать не нужно: сервер сам опрашивает Telegram (long polling) —
            это надёжнее, входящая доступность сервера не требуется. После сохранения токена
            бот начнёт принимать сообщения в течение минуты.
          </p>
        </div>
      </div>

      <div className="rounded-sg-sm border border-line bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">MAX</span>
          {maxConfigured ? (
            <span className="rounded-full bg-success-100 px-2 py-0.5 text-xs font-medium text-success-700">
              Настроен
            </span>
          ) : null}
        </div>
        <div className="space-y-3">
          <ProviderField label="Username бота">
            <input
              className={inputClass}
              value={maxUsername}
              onChange={(e) => setMaxUsername(e.target.value)}
              placeholder="svoygarage_invoices"
              maxLength={64}
            />
          </ProviderField>
          <ProviderField label="Токен бота">
            <input
              type="password"
              className={inputClass}
              value={maxToken}
              onChange={(e) => setMaxToken(e.target.value)}
              placeholder={maxConfigured ? '•••••••• (оставить без изменений)' : 'Токен из кабинета dev.max.ru'}
              autoComplete="new-password"
              maxLength={200}
            />
          </ProviderField>
          <button
            type="button"
            disabled={!maxConfigured || webhookBusy === 'max'}
            onClick={() => registerWebhook('max')}
            className="min-h-10 w-full rounded-sg-sm border border-brand-600 px-3 py-1.5 text-sm font-medium text-brand-700 transition hover:bg-brand-50 disabled:opacity-50"
          >
            {webhookBusy === 'max' ? 'Регистрация…' : 'Зарегистрировать webhook'}
          </button>
          <p className="text-xs text-ink-faint">
            Бот MAX начнёт работать после прохождения модерации на платформе.
          </p>
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="min-h-11 w-full rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
      >
        {saving ? 'Сохранение…' : 'Сохранить'}
      </button>
      {toast ? (
        <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />
      ) : null}
    </form>
  );
}

const TABS = [
  { id: 'settings', label: 'Настройки' },
  { id: 'messengers', label: 'Мессенджеры' },
  { id: 'history', label: 'История' },
];

export default function AdminSmsPage() {
  const navigate = useNavigate();
  const { isReady, user } = useAuthReady();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab = TABS.some((tab) => tab.id === tabParam) ? tabParam : 'settings';

  useEffect(() => {
    if (!isReady) return;
    if (!user?.is_admin) {
      navigate('/', { replace: true });
    }
  }, [isReady, user, navigate]);

  if (!isReady) {
    return <AuthLoadingScreen />;
  }
  if (!user?.is_admin) {
    return null;
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6 sm:py-6">
      <h1 className="mb-4 text-xl font-bold text-ink">SMS и мессенджеры</h1>
      <div className="mb-4 flex gap-1 rounded-sg-sm border border-line bg-surface p-1">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSearchParams({ tab: tab.id })}
            className={`flex-1 rounded-sg-sm px-3 py-2 text-sm font-medium transition ${
              activeTab === tab.id
                ? 'bg-brand-600 text-white'
                : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {activeTab === 'settings' ? <SettingsTab /> : null}
      {activeTab === 'messengers' ? <MessengersTab /> : null}
      {activeTab === 'history' ? <HistoryTab /> : null}
    </div>
  );
}
