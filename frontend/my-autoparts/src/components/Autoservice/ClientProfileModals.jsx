import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { apiRequest } from '../../utils/apiClient';
import Modal, { ConfirmDialog } from '../UI/Modal';
import { NumericInput, UnderlineTabs } from '../UI';
import AutoserviceClientRequisitesFields from './AutoserviceClientRequisitesFields';
import ClientPartiesSection from './ClientPartiesSection';
import RepairOrderViewModal, { OrderStatusBadge, vehicleLabel } from './RepairOrderViewModal';
import { validateEmail, validatePhoneOptional } from '../../utils/contactValidation';
import { formatServerDate, formatServerDateTime, formatWallClockDateTime } from '../../utils/serverDate';
import { sanitizeVinInput, VIN_INPUT_MAX_LENGTH } from '../../utils/laximoVin';
import { useDebouncedValue } from '../../hooks/useDebouncedCallback';
import { withBackTo } from '../../hooks/useHistoryBack';
import {
  clientContactChanged,
  createAutoserviceClientAccount,
  emptyClientRequisites,
  fetchClientAccountCandidates,
  isGuestClient,
  linkAutoserviceClientAccount,
  personTypeLabel,
  saveAutoserviceClientRequisites,
} from '../../utils/autoserviceClientRequisites';

const inputClass = 'sg-pill-input mt-1';
const textareaClass = 'sg-pill-textarea mt-1';
function AccountBadge({ userId }) {
  if (userId) {
    return (
      <span className="inline-flex rounded-full bg-success-50 px-2.5 py-0.5 text-xs font-medium text-success-700 ring-1 ring-inset ring-success-100">
        С аккаунтом
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full bg-surface-subtle px-2.5 py-0.5 text-xs font-medium text-ink-muted ring-1 ring-inset ring-line">
      Гость
    </span>
  );
}

function VehicleList({
  vehicles,
  loading,
  canEdit = false,
  onEdit,
  onVinClick,
  onShowVehicleOrders,
  ordersByVehicle = {},
}) {
  if (loading) {
    return <p className="text-sm text-ink-muted">Загрузка автомобилей…</p>;
  }
  if (!vehicles?.length) {
    return <p className="text-sm text-ink-muted">Автомобилей нет</p>;
  }
  return (
    <ul className="space-y-2">
      {vehicles.map((v) => (
        <li key={v.id} className="rounded-sg-sm border border-line-soft p-3 text-sm text-ink-soft">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
            <span className="font-medium text-ink">
              {v.make} {v.model}
              {v.year ? `, ${v.year}` : ''}
            </span>
            {v.vin ? (
              <>
                {' · '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onVinClick?.(v.vin);
                  }}
                  className="font-mono text-brand-600 underline decoration-brand-300 underline-offset-2 transition hover:text-brand-800 hover:decoration-brand-600"
                  title="Открыть VIN-каталог"
                >
                  VIN {v.vin}
                </button>
              </>
            ) : null}
              {v.plate ? ` · ${v.plate}` : ''}
              {v.color ? ` · ${v.color}` : ''}
              <div className="mt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowVehicleOrders?.(v);
                  }}
                  className="text-sm font-medium text-brand-600 underline decoration-brand-300 underline-offset-2 transition hover:text-brand-800 hover:decoration-brand-600"
                >
                  Заказ-наряды
                </button>
              </div>
            </div>
            {canEdit ? (
              <button
                type="button"
                onClick={() => onEdit?.(v)}
                className="shrink-0 rounded-sg-sm px-2 py-1 text-sm font-medium text-brand-700 transition hover:bg-brand-50"
              >
                Изменить
              </button>
            ) : null}
          </div>

          {ordersByVehicle[v.id]?.length ? (
            <div className="mt-3 border-t border-line-soft pt-2">
              <p className="mb-1 text-xs font-medium text-ink-muted">Заказ-наряды по этому авто</p>
              <ul className="space-y-1">
                {ordersByVehicle[v.id].map((order) => (
                  <li key={order.id} className="text-xs text-ink-soft">
                    №{order.order_number || order.id} · {order.scheduled_at ? formatWallClockDateTime(order.scheduled_at) : formatServerDateTime(order.created_at)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function ProfileValue({ value }) {
  const text = String(value || '').trim();
  if (!text) {
    return <span className="text-ink-faint">не указано</span>;
  }
  return text;
}

function ClientProfileFields({ client }) {
  const type = client?.person_type || 'individual';
  const rows = [
    ['Телефон', client?.phone],
    ['Email', client?.email],
    ['Тип', personTypeLabel(type)],
  ];
  if (Number(client?.discount_percent) > 0) {
    rows.push(['Персональная скидка', `${client.discount_percent}%`]);
  }
  if (type === 'legal') {
    rows.push(['Наименование', client?.legal_name]);
  }
  if (type === 'ie') {
    rows.push(['Наименование ИП', client?.legal_name]);
  }
  rows.push([type === 'legal' ? 'Юридический адрес' : 'Адрес', client?.address]);
  rows.push(['ИНН', client?.inn]);
  if (type === 'legal') {
    rows.push(['КПП', client?.kpp]);
    rows.push(['ОГРН', client?.ogrn]);
  }
  if (type === 'ie') {
    rows.push(['ОГРНИП', client?.ogrn]);
  }

  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className={label.includes('адрес') || label.includes('Адрес') ? 'sm:col-span-2' : ''}>
          <dt className="text-xs font-medium text-ink-muted">{label}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-sm text-ink">
            <ProfileValue value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

const BOOKING_STATUS_LABELS = {
  new: 'В ожидании',
  processed: 'Обработано',
  cancelled: 'Отменена',
};

const BOOKING_STATUS_STYLES = {
  new: 'bg-warning-50 text-warning-700 ring-warning-100',
  processed: 'bg-success-50 text-success-700 ring-success-100',
  cancelled: 'bg-surface-subtle text-ink-muted ring-line',
};

const BOOKING_SOURCE_LABELS = {
  site: 'Сайт',
  staff: 'Сотрудник',
  client: 'Клиент',
};

function formatMoney(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0,00';
  return n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function BookingStatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        BOOKING_STATUS_STYLES[status] || BOOKING_STATUS_STYLES.new
      }`}
    >
      {BOOKING_STATUS_LABELS[status] || status}
    </span>
  );
}

function ClientHistoryList({ loading, empty, children }) {
  if (loading) {
    return <p className="text-sm text-ink-muted">Загрузка…</p>;
  }
  if (!children) {
    return <p className="text-sm text-ink-muted">{empty}</p>;
  }
  return <ul className="divide-y divide-line-soft">{children}</ul>;
}

function ClientOrderRow({ row, onOpen }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(row)}
        className="flex w-full items-start justify-between gap-3 py-2.5 text-left transition hover:bg-surface-muted/80"
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">
            Заказ-наряд №{row.order_number || row.id}
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">
            {row.scheduled_at ? formatWallClockDateTime(row.scheduled_at) : formatServerDateTime(row.created_at)}
            {row.vehicle ? ` · ${vehicleLabel(row.vehicle)}` : ''}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <OrderStatusBadge status={row.status} />
          <p className="mt-1 text-xs tabular-nums text-ink-muted">
            {formatMoney(row.grand_total)} ₽
          </p>
        </div>
      </button>
    </li>
  );
}

function ClientBookingRow({ row, onOpen }) {
  const vehicle = row.vehicle
    ? [row.vehicle.make, row.vehicle.model, row.vehicle.plate].filter(Boolean).join(' ')
    : '';
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(row)}
        className="flex w-full items-start justify-between gap-3 py-2.5 text-left transition hover:bg-surface-muted/80"
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">
            {formatServerDate(row.preferred_date) || 'Заявка'}
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">
            {BOOKING_SOURCE_LABELS[row.source] || row.source || '—'}
            {vehicle ? ` · ${vehicle}` : ''}
          </p>
        </div>
        <BookingStatusBadge status={row.status} />
      </button>
    </li>
  );
}

function ClientBookingViewModal({ booking, onClose }) {
  if (!booking) return null;
  const vehicle = booking.vehicle
    ? [booking.vehicle.make, booking.vehicle.model, booking.vehicle.year, booking.vehicle.plate]
        .filter(Boolean)
        .join(' ')
    : '';
  return (
    <Modal
      open={Boolean(booking)}
      onClose={onClose}
      title={`Заявка · ${formatServerDate(booking.preferred_date) || booking.name || ''}`}
      size="md"
      wrapperClassName="z-[120]"
      draggable
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sg-sm border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition hover:bg-surface-muted"
          >
            Закрыть
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-ink-soft">
        <div className="flex flex-wrap items-center gap-2">
          <BookingStatusBadge status={booking.status} />
          <span className="text-xs text-ink-muted">
            {BOOKING_SOURCE_LABELS[booking.source] || booking.source || '—'}
          </span>
        </div>
        <p>
          <span className="font-medium text-ink">Имя:</span> {booking.name || '—'}
        </p>
        <p>
          <span className="font-medium text-ink">Телефон:</span> {booking.phone || '—'}
        </p>
        <p>
          <span className="font-medium text-ink">Желаемая дата:</span>{' '}
          {formatServerDate(booking.preferred_date) || '—'}
        </p>
        <p>
          <span className="font-medium text-ink">Автомобиль:</span> {vehicle || '—'}
        </p>
        <p>
          <span className="font-medium text-ink">Создана:</span>{' '}
          {formatServerDateTime(booking.created_at) || '—'}
        </p>
        <div className="rounded-sg border border-line-soft bg-surface-muted/80 px-3 py-3">
          <p>
            <span className="font-medium text-ink">Комментарий:</span>{' '}
            <span className="whitespace-pre-wrap">{booking.notes?.trim() || '—'}</span>
          </p>
        </div>
      </div>
    </Modal>
  );
}

function ClientProfileModal({
  open,
  client,
  vehicles,
  loading,
  onClose,
  onEditVehicle,
  onAddVehicle,
  onVinClick,
  onSaved,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const isGuest = isGuestClient(client);
  const clientId = client?.id;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyClientRequisites(client));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState('profile');
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [bookings, setBookings] = useState([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [viewOrder, setViewOrder] = useState(null);
  const [viewBooking, setViewBooking] = useState(null);
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [createAccountConfirmOpen, setCreateAccountConfirmOpen] = useState(false);
  const [accountMessage, setAccountMessage] = useState('');
  const [vehicleOrderFilterId, setVehicleOrderFilterId] = useState(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  const debouncedLinkQuery = useDebouncedValue(linkQuery, 300);
  const [linkCandidates, setLinkCandidates] = useState([]);
  const [linkSearching, setLinkSearching] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkTarget, setLinkTarget] = useState(null);
  const [linking, setLinking] = useState(false);

  const guestEmail = String((editing ? form.email : client?.email) || '').trim();
  const canCreateAccount = isGuest && guestEmail && !validateEmail(guestEmail);

  useEffect(() => {
    setEditing(false);
    setForm(emptyClientRequisites(client));
    setError('');
    setSaving(false);
    setSection('profile');
    setOrders([]);
    setBookings([]);
    setViewOrder(null);
    setViewBooking(null);
    setCreatingAccount(false);
    setCreateAccountConfirmOpen(false);
    setAccountMessage('');
    setVehicleOrderFilterId(null);
    setLinkOpen(false);
    setLinkQuery('');
    setLinkCandidates([]);
    setLinkSearching(false);
    setLinkError('');
    setLinkTarget(null);
    setLinking(false);
  }, [open, clientId]);

  useEffect(() => {
    if (!open || !clientId) return undefined;
    let cancelled = false;
    (async () => {
      setOrdersLoading(true);
      try {
        const data = await apiRequest(
          `/autoservice/repair-orders?scope=all&limit=200&client_id=${encodeURIComponent(clientId)}`,
        );
        if (!cancelled) setOrders(Array.isArray(data?.items) ? data.items : []);
      } catch {
        if (!cancelled) setOrders([]);
      } finally {
        if (!cancelled) setOrdersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, clientId]);

  useEffect(() => {
    if (!open || !clientId) return undefined;
    let cancelled = false;
    (async () => {
      setBookingsLoading(true);
      try {
        const data = await apiRequest(
          `/autoservice/inspection-bookings?client_id=${encodeURIComponent(clientId)}`,
        );
        if (!cancelled) setBookings(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setBookings([]);
      } finally {
        if (!cancelled) setBookingsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, clientId]);

  const handleClose = () => {
    if (saving) return;
    setEditing(false);
    setAccountMessage('');
    onClose?.();
  };

  const startEditing = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setSection('profile');
    setForm(emptyClientRequisites(client));
    setError('');
    setAccountMessage('');
    setEditing(true);
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (!client?.id) return;
    setError('');
    if (isGuest) {
      if (String(form.name || '').trim().length < 2) {
        setError('Укажите ФИО');
        return;
      }
      const phoneErr = validatePhoneOptional(form.phone);
      if (phoneErr) {
        setError(phoneErr);
        return;
      }
    }
    const email = String(form.email || '').trim();
    if (email) {
      const emailErr = validateEmail(email);
      if (emailErr) {
        setError(emailErr);
        return;
      }
    }
    const discountRaw = String(form.discount_percent || '').trim();
    const discountNum = Number(discountRaw);
    if (discountRaw && (!Number.isFinite(discountNum) || discountNum < 0 || discountNum > 100)) {
      setError('Скидка: от 0 до 100');
      return;
    }
    if (!clientContactChanged(form, emptyClientRequisites(client))) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const updated = await saveAutoserviceClientRequisites(client.id, form, { isGuest, contactOnly: true });
      onSaved?.(updated);
      setForm(emptyClientRequisites(updated));
      setEditing(false);
    } catch (err) {
      setError(err?.message || 'Не удалось сохранить клиента');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAccount = async () => {
    if (!client?.id || !canCreateAccount) return;

    setError('');
    setAccountMessage('');
    setCreatingAccount(true);
    try {
      if (editing && clientContactChanged(form, emptyClientRequisites(client))) {
        const saved = await saveAutoserviceClientRequisites(client.id, form, { isGuest, contactOnly: true });
        onSaved?.(saved);
        setForm(emptyClientRequisites(saved));
      }
      const result = await createAutoserviceClientAccount(client.id);
      onSaved?.(result.client);
      setForm(emptyClientRequisites(result.client));
      setEditing(false);
      setAccountMessage(
        result.email_sent
          ? `Аккаунт создан. Пароль отправлен на ${result.email}.`
          : `Аккаунт создан, но письмо на ${result.email} не удалось отправить.`,
      );
    } catch (err) {
      setError(err?.message || 'Не удалось создать аккаунт');
    } finally {
      setCreatingAccount(false);
      setCreateAccountConfirmOpen(false);
    }
  };

  useEffect(() => {
    if (!linkOpen || !clientId) return undefined;
    const term = debouncedLinkQuery.trim();
    if (term.length < 3) {
      setLinkCandidates([]);
      setLinkSearching(false);
      return undefined;
    }
    let cancelled = false;
    setLinkSearching(true);
    fetchClientAccountCandidates(clientId, term)
      .then((items) => {
        if (!cancelled) {
          setLinkCandidates(items);
          setLinkError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLinkCandidates([]);
          setLinkError(err?.message || 'Не удалось найти пользователей');
        }
      })
      .finally(() => {
        if (!cancelled) setLinkSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [linkOpen, clientId, debouncedLinkQuery]);

  const handleLinkAccount = async () => {
    if (!clientId || !linkTarget) return;
    setLinking(true);
    try {
      const updated = await linkAutoserviceClientAccount(clientId, linkTarget.user_id);
      onSaved?.(updated);
      setForm(emptyClientRequisites(updated));
      setLinkOpen(false);
      setLinkTarget(null);
      setAccountMessage(`Карточка привязана к аккаунту ${linkTarget.name}.`);
    } catch (err) {
      setLinkError(err?.message || 'Не удалось привязать аккаунт');
      setLinkTarget(null);
    } finally {
      setLinking(false);
    }
  };

  const tabs = [
    { id: 'profile', label: 'Профиль' },
    { id: 'vehicles', label: 'Автомобили', count: loading ? undefined : vehicles.length },
    { id: 'orders', label: 'Заказ-наряды', count: ordersLoading ? undefined : orders.length },
    { id: 'bookings', label: 'Записи', count: bookingsLoading ? undefined : bookings.length },
  ];
  const filteredOrders = vehicleOrderFilterId ? orders.filter((row) => row.vehicle_id === vehicleOrderFilterId) : orders;
  const filteredVehicle = vehicleOrderFilterId
    ? vehicles.find((v) => v.id === vehicleOrderFilterId)
    : null;
  const filteredVehicleLabel = filteredVehicle
    ? [filteredVehicle.make, filteredVehicle.model].filter(Boolean).join(' ')
    : '';
  const ordersByVehicle = orders.reduce((acc, row) => {
    if (!row?.vehicle_id) return acc;
    if (!acc[row.vehicle_id]) acc[row.vehicle_id] = [];
    acc[row.vehicle_id].push(row);
    return acc;
  }, {});

  return (
    <>
    <Modal
      open={open}
      onClose={handleClose}
      title={client ? client.name : 'Клиент'}
      size="lg"
      draggable
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {isGuest && (section === 'profile' || editing) ? (
            <button
              type="button"
              onClick={() => {
                setLinkOpen(true);
                setLinkError('');
                setLinkCandidates([]);
                setLinkTarget(null);
              }}
              disabled={saving || creatingAccount || linking}
              className="rounded-sg-sm border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition hover:bg-surface-muted disabled:opacity-60"
            >
              Привязать аккаунт
            </button>
          ) : null}
          {canCreateAccount && (section === 'profile' || editing) ? (
            <button
              type="button"
              onClick={() => setCreateAccountConfirmOpen(true)}
              disabled={saving || creatingAccount}
              className="rounded-sg-sm border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700 transition hover:bg-brand-100 disabled:opacity-60"
            >
              {creatingAccount ? 'Создание…' : 'Создать аккаунт'}
            </button>
          ) : null}
          {editing ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setForm(emptyClientRequisites(client));
                  setError('');
                }}
                className="rounded-sg-sm border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition hover:bg-surface-muted"
                disabled={saving}
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
              >
                {saving ? 'Сохранение…' : 'Сохранить'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-sg-sm border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition hover:bg-surface-muted"
              >
                Закрыть
              </button>
              {section === 'profile' ? (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={startEditing}
                  className="rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
                >
                  Редактировать
                </button>
              ) : null}
            </>
          )}
        </div>
      }
    >
      {client ? (
        <div className="space-y-5">
          {editing ? null : (
            <UnderlineTabs
              tabs={tabs}
              value={section}
              onChange={setSection}
              ariaLabel="Разделы карточки клиента"
            />
          )}

          {section === 'profile' || editing ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <AccountBadge userId={client.user_id} />
                {isGuest ? (
                  <p className="text-xs text-ink-muted">
                    Гость — можно менять ФИО, телефон и автомобили.
                    {canCreateAccount ? ' Email указан — можно создать личный кабинет.' : ''}
                  </p>
                ) : (
                  <p className="text-xs text-ink-muted">
                    ФИО и телефон берутся из аккаунта.
                  </p>
                )}
              </div>

              {!editing ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-sg-sm border border-line-soft bg-surface-muted px-3 py-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">Заказов</p>
                    <p className="mt-0.5 text-sm font-semibold text-ink">{client.orders_count ?? 0}</p>
                  </div>
                  <div className="rounded-sg-sm border border-line-soft bg-surface-muted px-3 py-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">На сумму</p>
                    <p className="mt-0.5 text-sm font-semibold text-ink">{formatMoney(client.orders_total)} ₽</p>
                  </div>
                  <div className="rounded-sg-sm border border-line-soft bg-surface-muted px-3 py-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">Оплачено</p>
                    <p className="mt-0.5 text-sm font-semibold text-ink">{formatMoney(client.paid_total)} ₽</p>
                  </div>
                  <div className="rounded-sg-sm border border-line-soft bg-surface-muted px-3 py-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">Дебит</p>
                    <p className={`mt-0.5 text-sm font-semibold ${Number(client.debt_amount) > 0 ? 'text-danger-600' : 'text-ink'}`}>
                      {formatMoney(client.debt_amount)} ₽
                    </p>
                  </div>
                </div>
              ) : null}

              {editing ? (
                <form id="edit-autoservice-client" onSubmit={handleSave} className="space-y-3">
                  <AutoserviceClientRequisitesFields
                    form={form}
                    onChange={setForm}
                    isGuest={isGuest}
                    disabled={saving}
                    idPrefix="client-card"
                    contactOnly
                  />
                  <ClientPartiesSection
                    clientId={client.id}
                    clientName={form.name || client.name}
                    disabled={saving}
                    onChanged={() => onSaved?.(client)}
                  />
                  {error ? <p className="text-sm text-danger-600">{error}</p> : null}
                  {accountMessage ? <p className="text-sm text-success-700">{accountMessage}</p> : null}
                </form>
              ) : (
                <ClientProfileFields client={client} />
              )}

              {!editing && accountMessage ? (
                <p className="text-sm text-success-700">{accountMessage}</p>
              ) : null}

            </>
          ) : null}

          {section === 'vehicles' && !editing ? (
            <div className="space-y-3">
              {isGuest ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onAddVehicle}
                    className="rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
                  >
                    Добавить авто
                  </button>
                </div>
              ) : null}
              <VehicleList
                vehicles={vehicles}
                loading={loading}
                canEdit={isGuest}
                onEdit={onEditVehicle}
                onVinClick={onVinClick}
                onShowVehicleOrders={(vehicle) => {
                  setVehicleOrderFilterId(vehicle.id);
                  setSection('orders');
                }}
                ordersByVehicle={ordersByVehicle}
              />
            </div>
          ) : null}

          {section === 'orders' && !editing ? (
            <div className="space-y-3">
              {vehicleOrderFilterId && filteredVehicleLabel ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
                    Фильтр: авто {filteredVehicleLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setVehicleOrderFilterId(null)}
                    className="text-xs font-medium text-brand-600 underline decoration-brand-300 underline-offset-2 transition hover:text-brand-800 hover:decoration-brand-600"
                  >
                    Сбросить фильтр
                  </button>
                </div>
              ) : null}
              <ClientHistoryList
                loading={ordersLoading}
                empty={vehicleOrderFilterId ? 'Нет заказ-нарядов по этому авто' : 'Заказ-нарядов нет'}
              >
                {filteredOrders.length
                  ? filteredOrders.map((row) => (
                      <ClientOrderRow key={row.id} row={row} onOpen={setViewOrder} />
                    ))
                  : null}
              </ClientHistoryList>
            </div>
          ) : null}

          {section === 'bookings' && !editing ? (
            <ClientHistoryList loading={bookingsLoading} empty="Заявок нет">
              {bookings.length
                ? bookings.map((row) => (
                    <ClientBookingRow key={row.id} row={row} onOpen={setViewBooking} />
                  ))
                : null}
            </ClientHistoryList>
          ) : null}
        </div>
      ) : null}
    </Modal>
    <RepairOrderViewModal
      order={viewOrder}
      enablePayment
      onClose={() => setViewOrder(null)}
      onOrderChange={(updated) => {
        setViewOrder(updated);
        setOrders((prev) => prev.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
      }}
      onEdit={(order) => {
        setViewOrder(null);
        handleClose();
        navigate(`/autoservice/orders/${order.id}/edit`, { state: withBackTo(location) });
      }}
    />
    <ClientBookingViewModal booking={viewBooking} onClose={() => setViewBooking(null)} />
    <ConfirmDialog
      open={createAccountConfirmOpen}
      onClose={() => {
        if (!creatingAccount) setCreateAccountConfirmOpen(false);
      }}
      onConfirm={handleCreateAccount}
      title="Создать личный кабинет?"
      message={`Отправить пароль на ${guestEmail}? Клиент сможет входить на сайт и видеть свои заказ-наряды и заявки.`}
      confirmLabel="Создать аккаунт"
      cancelLabel="Отмена"
      loading={creatingAccount}
    />
    <Modal
      open={linkOpen}
      onClose={() => {
        if (!linking) setLinkOpen(false);
      }}
      title="Привязать аккаунт"
      size="sm"
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-muted">
          Найдите пользователя по телефону, email или имени — карточка клиента будет связана с его
          личным кабинетом.
        </p>
        <input
          autoFocus
          className={inputClass}
          placeholder="Телефон, email или имя"
          value={linkQuery}
          onChange={(e) => setLinkQuery(e.target.value)}
        />
        {linkError ? <p className="text-sm text-danger-600">{linkError}</p> : null}
        {linkSearching ? (
          <p className="py-4 text-center text-sm text-ink-muted">Поиск…</p>
        ) : linkCandidates.length === 0 ? (
          <p className="py-4 text-center text-sm text-ink-muted">
            {debouncedLinkQuery.trim().length >= 3
              ? 'Пользователи не найдены'
              : 'Введите минимум 3 символа'}
          </p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {linkCandidates.map((cand) => (
              <li key={cand.user_id}>
                <button
                  type="button"
                  disabled={cand.already_linked}
                  onClick={() => setLinkTarget(cand)}
                  className="w-full px-1 py-2.5 text-left transition hover:bg-surface-muted disabled:opacity-50"
                >
                  <p className="text-sm font-semibold text-ink">{cand.name}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {[cand.phone, cand.email].filter(Boolean).join(' · ') || '—'}
                  </p>
                  {cand.already_linked ? (
                    <p className="mt-0.5 text-xs text-amber-600">
                      У пользователя уже есть карточка клиента
                    </p>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
    <ConfirmDialog
      open={Boolean(linkTarget)}
      onClose={() => {
        if (!linking) setLinkTarget(null);
      }}
      onConfirm={handleLinkAccount}
      title="Привязать аккаунт?"
      message={
        linkTarget
          ? `Карточка «${client?.name || ''}» будет связана с аккаунтом ${linkTarget.name}${
              linkTarget.email ? ` (${linkTarget.email})` : ''
            }. Клиент увидит свои заказ-наряды и заявки.`
          : ''
      }
      confirmLabel="Привязать"
      cancelLabel="Отмена"
      loading={linking}
    />
    </>
  );
}

function EditGuestVehicleModal({ open, vehicle, onClose, onSaved }) {
  const [form, setForm] = useState({
    vin: '',
    make: '',
    model: '',
    year: '',
    color: '',
    plate: '',
    notes: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !vehicle) return;
    setForm({
      vin: vehicle.vin || '',
      make: vehicle.make || '',
      model: vehicle.model || '',
      year: vehicle.year != null ? String(vehicle.year) : '',
      color: vehicle.color || '',
      plate: vehicle.plate || '',
      notes: vehicle.notes || '',
    });
    setError('');
    setSaving(false);
  }, [open, vehicle]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!vehicle) return;
    setError('');
    const make = form.make.trim();
    const model = form.model.trim();
    if (!make) {
      setError('Укажите марку');
      return;
    }
    const year = form.year ? Number(form.year) : null;
    if (form.year && (!Number.isFinite(year) || year < 1900 || year > 2100)) {
      setError('Некорректный год');
      return;
    }
    setSaving(true);
    try {
      const row = await apiRequest(`/autoservice/garage/vehicles/${vehicle.id}/staff`, {
        method: 'PATCH',
        body: JSON.stringify({
          vin: form.vin.trim() || null,
          make,
          model: model || null,
          year,
          color: form.color.trim() || null,
          plate: form.plate.trim() || null,
          notes: form.notes.trim() || null,
        }),
      });
      onSaved(row);
      onClose();
    } catch (err) {
      setError(err?.message || 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Изменить автомобиль"
      size="md"
      draggable
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sg-sm border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition hover:bg-surface-muted"
            disabled={saving}
          >
            Отмена
          </button>
          <button
            type="submit"
            form="edit-guest-vehicle"
            disabled={saving}
            className="rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {saving ? 'Сохранение…' : 'Сохранить'}
          </button>
        </div>
      }
    >
      <form id="edit-guest-vehicle" onSubmit={handleSubmit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink-soft">VIN</label>
            <input
              className={inputClass}
              value={form.vin}
              onChange={(e) => setForm((p) => ({ ...p, vin: sanitizeVinInput(e.target.value) }))}
              maxLength={VIN_INPUT_MAX_LENGTH}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Марка</label>
            <input
              className={inputClass}
              value={form.make}
              onChange={(e) => setForm((p) => ({ ...p, make: e.target.value }))}
              required
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Модель</label>
            <input
              className={inputClass}
              value={form.model}
              onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Год</label>
            <NumericInput
              mode="numeric"
              className={inputClass}
              value={form.year}
              onChange={(e) => setForm((p) => ({ ...p, year: e.target.value }))}
              maxLength={4}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Цвет</label>
            <input
              className={inputClass}
              value={form.color}
              onChange={(e) => setForm((p) => ({ ...p, color: e.target.value }))}
              disabled={saving}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink-soft">Госномер</label>
            <input
              className={inputClass}
              value={form.plate}
              onChange={(e) => setForm((p) => ({ ...p, plate: e.target.value }))}
              disabled={saving}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink-soft">Заметка</label>
            <textarea
              className={textareaClass}
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              disabled={saving}
            />
          </div>
        </div>
        {error ? <p className="text-sm text-danger-600">{error}</p> : null}
      </form>
    </Modal>
  );
}

function AddGuestVehicleModal({ open, clientId, onClose, onCreated }) {
  const [form, setForm] = useState({
    vin: '',
    make: '',
    model: '',
    year: '',
    color: '',
    plate: '',
    notes: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      vin: '',
      make: '',
      model: '',
      year: '',
      color: '',
      plate: '',
      notes: '',
    });
    setError('');
    setSaving(false);
  }, [open]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!clientId) return;
    setError('');
    const make = form.make.trim();
    const model = form.model.trim();
    if (!make) {
      setError('Укажите марку');
      return;
    }
    const year = form.year ? Number(form.year) : null;
    if (form.year && (!Number.isFinite(year) || year < 1900 || year > 2100)) {
      setError('Некорректный год');
      return;
    }
    setSaving(true);
    try {
      const row = await apiRequest('/autoservice/garage/vehicles/staff', {
        method: 'POST',
        body: JSON.stringify({
          client_id: clientId,
          vin: form.vin.trim() || null,
          make,
          model: model || null,
          year,
          color: form.color.trim() || null,
          plate: form.plate.trim() || null,
          notes: form.notes.trim() || null,
        }),
      });
      onCreated(row);
      onClose();
    } catch (err) {
      setError(err?.message || 'Не удалось добавить автомобиль');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Добавить автомобиль"
      size="md"
      draggable
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sg-sm border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink-soft transition hover:bg-surface-muted"
            disabled={saving}
          >
            Отмена
          </button>
          <button
            type="submit"
            form="add-guest-vehicle"
            disabled={saving}
            className="rounded-sg-sm bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {saving ? 'Сохранение…' : 'Добавить'}
          </button>
        </div>
      }
    >
      <form id="add-guest-vehicle" onSubmit={handleSubmit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink-soft">VIN</label>
            <input
              className={inputClass}
              value={form.vin}
              onChange={(e) => setForm((p) => ({ ...p, vin: sanitizeVinInput(e.target.value) }))}
              maxLength={VIN_INPUT_MAX_LENGTH}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Марка</label>
            <input
              className={inputClass}
              value={form.make}
              onChange={(e) => setForm((p) => ({ ...p, make: e.target.value }))}
              required
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Модель</label>
            <input
              className={inputClass}
              value={form.model}
              onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Год</label>
            <NumericInput
              mode="numeric"
              className={inputClass}
              value={form.year}
              onChange={(e) => setForm((p) => ({ ...p, year: e.target.value }))}
              maxLength={4}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Цвет</label>
            <input
              className={inputClass}
              value={form.color}
              onChange={(e) => setForm((p) => ({ ...p, color: e.target.value }))}
              disabled={saving}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink-soft">Госномер</label>
            <input
              className={inputClass}
              value={form.plate}
              onChange={(e) => setForm((p) => ({ ...p, plate: e.target.value }))}
              disabled={saving}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink-soft">Заметка</label>
            <textarea
              className={textareaClass}
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              disabled={saving}
            />
          </div>
        </div>
        {error ? <p className="text-sm text-danger-600">{error}</p> : null}
      </form>
    </Modal>
  );
}
export { AccountBadge, ClientProfileModal, EditGuestVehicleModal, AddGuestVehicleModal, ClientBookingViewModal };

