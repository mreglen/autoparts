import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthReady } from '../../hooks/useAuthReady';
import { withBackTo } from '../../hooks/useHistoryBack';
import { useDebouncedValue } from '../../hooks/useDebouncedCallback';
import AutoserviceLiveSearchField from '../../components/Autoservice/AutoserviceLiveSearchField';
import SortableDateTh from '../../components/Autoservice/SortableDateTh';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import InspectionBookingAddModal from '../../components/Autoservice/InspectionBookingAddModal';
import Toast from '../../components/UI/Toast';
import { apiRequest } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import { formatServerDate, formatServerDateTime } from '../../utils/serverDate';
import { readPageFilters, usePersistedPageFilters } from '../../utils/pageFilterStorage';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import {
  autoserviceListTableClass,
  autoserviceListTheadRowClass,
  autoserviceListThClass,
  autoserviceListTbodyClass,
  autoserviceListTrClickableClass,
  autoserviceListTdClass,
} from '../../utils/warehouseListUi';

const SOURCE_LABELS = {
  site: 'Сайт',
  staff: 'Сотрудник',
  client: 'Клиент',
};

const INSPECTIONS_FILTERS_KEY = 'autoservice-inspections';

const STATUS_META = {
  new: {
    label: 'Новая заявка',
    className: 'bg-warning-50 text-warning-700 ring-warning-100',
  },
  confirmed: {
    label: 'Подтверждена',
    className: 'bg-brand-50 text-brand-700 ring-brand-100',
  },
  processed: {
    label: 'Обработана',
    className: 'bg-success-50 text-success-700 ring-success-100',
  },
  cancelled: {
    label: 'Отменена',
    className: 'bg-surface-subtle text-ink-muted ring-line',
  },
};

function StatusBadge({ status }) {
  const meta = STATUS_META[status] || {
    label: status || '—',
    className: 'bg-surface-subtle text-ink-soft ring-line',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function formatPreferredDateTime(row) {
  const date = formatServerDate(row?.preferred_date) || '—';
  return row?.preferred_time ? `${date}, ${row.preferred_time.slice(0, 5)}` : date;
}

function formatVehicleBrief(vehicle) {
  if (!vehicle) return '—';
  const parts = [vehicle.make, vehicle.model].filter(Boolean);
  let label = parts.join(' ').trim();
  if (vehicle.plate) {
    label = label ? `${label} (${vehicle.plate})` : vehicle.plate;
  }
  return label || '—';
}

function BookingMobileCard({ row, onView }) {
  return (
    <div className="border-b border-line-soft py-3 last:border-b-0">
      <button type="button" onClick={onView} className="w-full text-left">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-ink">{row.name}</span>
          <StatusBadge status={row.status} />
        </div>
        <p className="mt-1 text-sm text-ink-muted">{row.phone || '—'}</p>
        <p className="mt-0.5 text-xs text-ink-muted">
          Дата: {formatPreferredDateTime(row)}
          {row.vehicle ? ` · ${formatVehicleBrief(row.vehicle)}` : ''}
        </p>
        <p className="mt-0.5 text-xs text-ink-muted">
          {SOURCE_LABELS[row.source] || row.source || '—'} · {formatServerDateTime(row.created_at)}
        </p>
      </button>
    </div>
  );
}

export default function AutoserviceInspectionsPage() {
  const { isReady, user, isAuthenticated } = useAuthReady();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const qApplied = useDebouncedValue(q);
  const [addOpen, setAddOpen] = useState(false);
  const [viewBooking, setViewBooking] = useState(null);
  const [zones, setZones] = useState([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [storedFilters] = useState(() => readPageFilters(INSPECTIONS_FILTERS_KEY));
  const [sort, setSort] = useState(() => ({
    by: storedFilters.sort?.by === 'preferred_date' ? 'preferred_date' : 'created_at',
    dir: storedFilters.sort?.dir === 'asc' ? 'asc' : 'desc',
  }));
  const cacheScope = user?.organization_id || user?.id || 'boot';
  const [initialCache] = useState(
    () => readStaleCache(`aso-inspections:${cacheScope}:${storedFilters.sort?.by || 'created_at'}:${storedFilters.sort?.dir || 'desc'}`),
  );
  const [rows, setRows] = useState(() => initialCache || []);
  const [loading, setLoading] = useState(() => !initialCache);

  usePersistedPageFilters(INSPECTIONS_FILTERS_KEY, { sort });

  const handleSort = useCallback((column) => {
    setSort((prev) => (prev.by === column
      ? { by: column, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
      : { by: column, dir: 'desc' }));
  }, []);

  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setAddOpen(true);
    searchParams.delete('new');
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const bookingParam = searchParams.get('booking');
    if (!bookingParam || !isReady || !isAuthenticated) return;
    let cancelled = false;
    apiRequest(`/autoservice/inspection-bookings/${bookingParam}`)
      .then((data) => {
        if (!cancelled) setViewBooking(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [searchParams, isReady, isAuthenticated]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ sort_by: sort.by, sort_dir: sort.dir });
      const data = await apiRequest(`/autoservice/inspection-bookings?${params.toString()}`);
      const nextRows = Array.isArray(data) ? data : [];
      setRows(nextRows);
      writeStaleCache(`aso-inspections:${cacheScope}:${sort.by}:${sort.dir}`, nextRows);
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить записи');
    } finally {
      setLoading(false);
    }
  }, [sort, cacheScope]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    apiRequest('/autoservice/work-zones')
      .then((data) => setZones(Array.isArray(data) ? data : []))
      .catch(() => setZones([]));
  }, [isReady, isAuthenticated]);

  useEffect(() => {
    if (isReady && isAuthenticated) {
      load();
    }
  }, [isReady, isAuthenticated, load]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/autoservice/inspections') {
        load();
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [load]);

  const filteredRows = useMemo(() => {
    const query = qApplied.trim().toLowerCase();
    if (!query) return rows;
    const digits = query.replace(/\D/g, '');
    return rows.filter((row) => {
      const name = String(row.name || '').toLowerCase();
      const phone = String(row.phone || '').toLowerCase();
      const phoneDigits = phone.replace(/\D/g, '');
      const notes = String(row.notes || '').toLowerCase();
      const vehicle = formatVehicleBrief(row.vehicle).toLowerCase();
      return (
        name.includes(query) ||
        phone.includes(query) ||
        notes.includes(query) ||
        vehicle.includes(query) ||
        (digits && phoneDigits.includes(digits))
      );
    });
  }, [rows, qApplied]);

  if (!isReady) return <AuthLoadingScreen />;
  if (!isAuthenticated || !user) return null;

  return (
    <div className="w-full min-w-0">
      <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-ink sm:text-2xl">Записи</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {loading && rows.length === 0
              ? 'Загрузка…'
              : qApplied.trim()
                ? `${filteredRows.length} из ${rows.length}`
                : `${rows.length} записей`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex min-h-11 items-center justify-center rounded-sg-sm bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 sm:min-h-10"
        >
          Добавить
        </button>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <AutoserviceLiveSearchField
          value={q}
          onChange={setQ}
          placeholder="Имя, телефон, авто или комментарий"
          ariaLabel="Поиск записей"
        />
      </div>

      <Toast message={error} variant="error" onClose={() => setError(null)} />

      <div className="hidden w-full md:block overflow-x-auto">
        <table className={autoserviceListTableClass}>
          <thead>
            <tr className={autoserviceListTheadRowClass}>
              <SortableDateTh label="Дата" column="preferred_date" sort={sort} onSort={handleSort} />
              <th className={`min-w-0 ${autoserviceListThClass}`}>Клиент</th>
              <th className={`w-32 ${autoserviceListThClass}`}>Телефон</th>
              <th className={`w-44 ${autoserviceListThClass} hidden lg:table-cell`}>Автомобиль</th>
              <th className={`w-32 ${autoserviceListThClass}`}>Статус</th>
            </tr>
          </thead>
          <tbody className={autoserviceListTbodyClass}>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-ink-muted">
                  Загрузка…
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-ink-muted">
                  {rows.length === 0 ? 'Записей пока нет' : 'Ничего не найдено'}
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => (
                <tr
                  key={row.id}
                  className={autoserviceListTrClickableClass}
                  onClick={() => setViewBooking(row)}
                >
                  <td className={`${autoserviceListTdClass} whitespace-nowrap text-ink-muted`}>
                    {formatPreferredDateTime(row)}
                  </td>
                  <td className={autoserviceListTdClass}>
                    <div className="font-semibold text-ink">{row.name}</div>
                  </td>
                  <td className={`${autoserviceListTdClass} whitespace-nowrap text-ink-muted`}>
                    {row.phone || '—'}
                  </td>
                  <td
                    className={`${autoserviceListTdClass} hidden truncate text-ink-muted lg:table-cell`}
                    title={formatVehicleBrief(row.vehicle)}
                  >
                    {formatVehicleBrief(row.vehicle)}
                  </td>
                  <td className={`${autoserviceListTdClass} whitespace-nowrap`}>
                    <StatusBadge status={row.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="md:hidden">
        {loading && rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-muted">Загрузка…</p>
        ) : filteredRows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-muted">
            {rows.length === 0 ? 'Записей пока нет' : 'Ничего не найдено'}
          </p>
        ) : (
          filteredRows.map((row) => (
            <BookingMobileCard
              key={row.id}
              row={row}
              onView={() => setViewBooking(row)}
            />
          ))
        )}
      </div>

      <InspectionBookingAddModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Добавить запись"
        onCreated={(row) => {
          setRows((prev) => [row, ...prev.filter((r) => r.id !== row.id)]);
        }}
      />

      <InspectionBookingAddModal
        open={Boolean(viewBooking)}
        onClose={() => setViewBooking(null)}
        zones={zones}
        initialBooking={viewBooking}
        onSaved={() => {
          setViewBooking(null);
          load();
        }}
        onDeleted={() => {
          setViewBooking(null);
          load();
        }}
        onCreateOrder={(booking) => {
          setViewBooking(null);
          navigate('/autoservice/orders/new', {
            state: withBackTo(location, {
              scheduledAtLocal: `${booking.preferred_date}T${booking.preferred_time?.slice(0, 5) || '10:00'}`,
              workZoneId: booking.work_zone_id,
              clientId: booking.client_id,
              vehicleId: booking.garage_vehicle_id,
              clientName: booking.name,
              clientPhone: booking.phone,
              vehicleMake: booking.vehicle_make || booking.vehicle?.make,
              vehicleModel: booking.vehicle_model || booking.vehicle?.model,
              inspectionBookingId: booking.id,
              staffComment: booking.notes || '',
            }),
          });
        }}
      />
    </div>
  );
}
