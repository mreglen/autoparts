import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import Modal, { ConfirmDialog } from '../UI/Modal';
import Toast from '../UI/Toast';
import PhoneInput from '../UI/PhoneInput';
import SearchablePillSelect from '../SearchablePillSelect/SearchablePillSelect';
import { apiRequest } from '../../utils/apiClient';
import { useDebouncedValue } from '../../hooks/useDebouncedCallback';
import {
  formatPhoneFromRaw,
  validatePhoneOptional,
} from '../../utils/contactValidation';
import {
  AUTOSERVICE_PERMISSION,
  canConfirmInspectionBookings,
  hasAutoservicePermission,
} from '../../utils/autoservicePermissions';
import { openAutoserviceClientChat } from '../../redux/slices/ChatSlice';
import { newRequestId } from '../../utils/requestId';

const inputClass = 'sg-pill-input mt-1';
const textareaClass = 'sg-pill-textarea mt-1';

const BOOKING_STATUS_META = {
  new: { label: 'Новая заявка', className: 'bg-warning-50 text-warning-700 ring-warning-100' },
  confirmed: { label: 'Подтверждена', className: 'bg-brand-50 text-brand-700 ring-brand-100' },
  processed: { label: 'Обработана', className: 'bg-success-50 text-success-700 ring-success-100' },
  cancelled: { label: 'Отменена', className: 'bg-surface-subtle text-ink-muted ring-line' },
};

function zoneNameById(zones, zoneId) {
  if (zoneId == null) return null;
  const id = Number(zoneId);
  return zones.find((z) => Number(z.id) === id)?.name || null;
}

function phoneDigits(value) {
  return (value || '').replace(/\D/g, '');
}

function phoneDigitsNormalized(value) {
  let digits = phoneDigits(value);
  if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  return digits;
}

function phoneMatchRank(clientDigits, queryDigits) {
  if (!clientDigits || clientDigits.length < 4 || !queryDigits) return null;
  if (clientDigits === queryDigits) return { group: 0, index: 0 };
  if (clientDigits.startsWith(queryDigits)) return { group: 1, index: 0 };
  const at = clientDigits.indexOf(queryDigits);
  if (at >= 0) return { group: 2, index: at };
  if (queryDigits.includes(clientDigits)) return { group: 3, index: 0 };
  return null;
}

function PhoneDigitsHighlight({ text, queryDigits }) {
  const digits = phoneDigitsNormalized(text);
  let start = queryDigits ? digits.indexOf(queryDigits) : -1;
  let length = queryDigits.length;
  if (start < 0 && digits.length >= 5 && queryDigits.includes(digits)) {
    start = 0;
    length = digits.length;
  }
  if (start < 0) return <>{text}</>;

  const end = start + length;
  let seen = 0;
  let markStart = -1;
  let markEnd = -1;
  for (let i = 0; i < text.length; i += 1) {
    if (!/\d/.test(text[i])) continue;
    if (seen === start && markStart < 0) markStart = i;
    seen += 1;
    if (seen === end) {
      markEnd = i + 1;
      break;
    }
  }
  if (markStart < 0 || markEnd < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, markStart)}
      <span className="font-semibold text-indigo-600">{text.slice(markStart, markEnd)}</span>
      {text.slice(markEnd)}
    </>
  );
}

export default function InspectionBookingAddModal({
  open,
  onClose,
  onCreated,
  onSaved,
  onDeleted,
  onCreateOrder,
  initialPreferredDate = null,
  workZoneId = null,
  zones = [],
  title = 'Запись на осмотр',
  initialBooking = null,
  canEdit = true,
}) {
  const user = useSelector((state) => state.auth.user);
  const permissionCodes = useSelector((state) => state.auth.permissionCodes);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const canConfirm = canConfirmInspectionBookings(user, permissionCodes);
  const canSendSms = hasAutoservicePermission(user, permissionCodes, AUTOSERVICE_PERMISSION.planner);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredDate, setPreferredDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [preferredTime, setPreferredTime] = useState('');
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [clients, setClients] = useState([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [clientQuery, setClientQuery] = useState('');
  const clientQueryDebounced = useDebouncedValue(clientQuery);
  const [selectedVehicleId, setSelectedVehicleId] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehicleMode, setVehicleMode] = useState('manual');
  const [vehicleMake, setVehicleMake] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [manufacturers, setManufacturers] = useState([]);
  const [models, setModels] = useState([]);
  const [notes, setNotes] = useState('');
  const [selectedWorkZoneId, setSelectedWorkZoneId] = useState(null);
  const [phoneError, setPhoneError] = useState('');
  const [phoneSuggestions, setPhoneSuggestions] = useState([]);
  const [phoneSuggestionsLoading, setPhoneSuggestionsLoading] = useState(false);
  const [phoneSuggestionsOpen, setPhoneSuggestionsOpen] = useState(false);
  const [phoneSuggestionIndex, setPhoneSuggestionIndex] = useState(0);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [smsSending, setSmsSending] = useState(false);
  const [smsToast, setSmsToast] = useState(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [chatConfirmOpen, setChatConfirmOpen] = useState(false);
  const [chatOpening, setChatOpening] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [zoneConflict, setZoneConflict] = useState(null);
  const [dupConflict, setDupConflict] = useState(null);
  const editStartedAtRef = useRef(0);
  const conflictCheckedRef = useRef(false);
  // Идемпотентность create: ключ живёт с экземпляром формы — ретраи сети/
  // двойной клик не создают дубли; при «создать дубликат» ключ обновляется.
  const requestIdRef = useRef(newRequestId());
  const allowDuplicateRef = useRef(false);
  const submittingRef = useRef(false);
  const vehicleFromListRef = useRef(false);
  const isEdit = Boolean(initialBooking?.id);
  const initialName = (isEdit ? initialBooking.name : '') || '';
  const initialPhone = (isEdit ? initialBooking.phone : '') || '';
  const initialPreferred = (isEdit ? initialBooking.preferred_date : initialPreferredDate) || new Date().toISOString().slice(0, 10);
  const initialPreferredTime = (isEdit ? initialBooking.preferred_time : '')?.slice(0, 5) || '';
  const initialClientId = (isEdit ? initialBooking.client_id : null) ?? null;
  const initialVehicleId = (isEdit ? initialBooking.garage_vehicle_id : null) ?? null;
  const initialVehicleMake = (isEdit ? initialBooking.vehicle_make || initialBooking.vehicle?.make : '') || '';
  const initialVehicleModel = (isEdit ? initialBooking.vehicle_model || initialBooking.vehicle?.model : '') || '';
  const initialNotes = (isEdit ? initialBooking.notes : '') || '';
  const initialWorkZoneId = (isEdit ? initialBooking.work_zone_id : workZoneId) ?? null;
  const phoneFieldRef = useRef(null);
  const phoneListRef = useRef(null);
  const phoneListboxId = useId();
  const phoneSearchRef = useRef(0);
  const phoneQueryDebounced = useDebouncedValue(phone);
  const phoneSuggestionQueryDigits = useMemo(() => phoneDigitsNormalized(phoneQueryDebounced), [phoneQueryDebounced]);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setPhone(initialPhone);
    setPreferredDate(initialPreferred);
    setPreferredTime(initialPreferredTime);
    setSelectedClientId(initialClientId);
    setSelectedVehicleId(initialVehicleId);
    setVehicleMode(initialClientId ? 'list' : 'manual');
    setVehicleMake(initialVehicleMake);
    setVehicleModel(initialVehicleModel);
    vehicleFromListRef.current = false;
    setNotes(initialNotes);
    setSelectedWorkZoneId(initialWorkZoneId);
    setPhoneError('');
    setPhoneSuggestions([]);
    setPhoneSuggestionsLoading(false);
    setPhoneSuggestionsOpen(false);
    setPhoneSuggestionIndex(0);
    phoneSearchRef.current += 1;
    setError(null);
    setSaving(false);
    setDeleting(false);
    setConfirming(false);
    setSmsSending(false);
    setSmsToast(null);
    setDeleteConfirmOpen(false);
    setZoneConflict(null);
    setDupConflict(null);
    conflictCheckedRef.current = false;
    requestIdRef.current = newRequestId();
    allowDuplicateRef.current = false;
    setIsEditing(!isEdit);
  }, [open, initialName, initialPhone, initialPreferred, initialPreferredTime, initialClientId, initialVehicleId, initialVehicleMake, initialVehicleModel, initialNotes, initialWorkZoneId, isEdit]);

  useEffect(() => {
    conflictCheckedRef.current = false;
  }, [selectedWorkZoneId, preferredDate, preferredTime]);

  useEffect(() => {
    if (!phoneSuggestionsOpen) return undefined;
    const handleClickOutside = (event) => {
      if (!phoneFieldRef.current?.contains(event.target)) {
        setPhoneSuggestionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [phoneSuggestionsOpen]);

  useEffect(() => {
    if (!open || !phoneSuggestionsOpen) {
      setPhoneSuggestions([]);
      setPhoneSuggestionsLoading(false);
      return undefined;
    }
    const query = phoneQueryDebounced.trim();
    if (phoneDigits(query).length < 3) {
      setPhoneSuggestions([]);
      setPhoneSuggestionsLoading(false);
      return undefined;
    }
    let cancelled = false;
    const requestId = ++phoneSearchRef.current;
    setPhoneSuggestionsLoading(true);
    apiRequest(`/autoservice/clients/page?q=${encodeURIComponent(query)}&limit=30&offset=0`)
      .then((page) => {
        if (cancelled || requestId !== phoneSearchRef.current) return;
        const rows = Array.isArray(page?.items) ? page.items : [];
        const queryDigits = phoneDigitsNormalized(query);
        const ranked = rows
          .map((client) => ({
            client,
            rank: phoneMatchRank(phoneDigitsNormalized(client.phone), queryDigits),
          }))
          .filter((item) => item.client.phone && item.rank)
          .sort((a, b) => a.rank.group - b.rank.group || a.rank.index - b.rank.index)
          .slice(0, 8)
          .map((item) => item.client);
        setPhoneSuggestions(ranked);
        setPhoneSuggestionIndex(0);
      })
      .catch(() => {
        if (!cancelled && requestId === phoneSearchRef.current) setPhoneSuggestions([]);
      })
      .finally(() => {
        if (!cancelled && requestId === phoneSearchRef.current) setPhoneSuggestionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, phoneSuggestionsOpen, phoneQueryDebounced]);

  const clientSearchRef = useRef(0);
  const loadClients = useCallback(async (q = '') => {
    const requestId = ++clientSearchRef.current;
    const isInitial = !q.trim();
    if (isInitial) setClientsLoading(true);
    try {
      const query = q.trim();
      const rows = await apiRequest(
        query ? `/autoservice/clients?q=${encodeURIComponent(query)}` : '/autoservice/clients',
      );
      if (requestId === clientSearchRef.current) {
        setClients(Array.isArray(rows) ? rows : []);
      }
    } catch {
      if (requestId === clientSearchRef.current) setClients([]);
    } finally {
      if (isInitial && requestId === clientSearchRef.current) setClientsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (!clientQueryDebounced.trim()) setClientQuery('');
    loadClients(clientQueryDebounced);
  }, [open, clientQueryDebounced, loadClients]);

  useEffect(() => {
    if (!open || !selectedClientId) {
      setVehicles([]);
      setVehiclesLoading(false);
      return undefined;
    }
    let cancelled = false;
    setVehiclesLoading(true);
    apiRequest(`/autoservice/garage/vehicles?client_id=${encodeURIComponent(selectedClientId)}`)
      .then((rows) => {
        if (cancelled) return;
        const nextVehicles = Array.isArray(rows) ? rows : [];
        setVehicles(nextVehicles);
        setVehicleMode(nextVehicles.length === 0 ? 'manual' : 'list');
        setSelectedVehicleId((current) => {
          if (current && nextVehicles.some((vehicle) => String(vehicle.id) === String(current))) return current;
          return nextVehicles.length === 1 ? nextVehicles[0].id : null;
        });
        if (nextVehicles.length === 1) {
          setVehicleMake(nextVehicles[0].make || '');
          setVehicleModel(nextVehicles[0].model || '');
          vehicleFromListRef.current = true;
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVehicles([]);
          setVehicleMode('manual');
        }
      })
      .finally(() => {
        if (!cancelled) setVehiclesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedClientId]);

  useEffect(() => {
    if (!open || manufacturers.length > 0) return undefined;
    let cancelled = false;
    apiRequest('/vehicle-catalog/manufacturers?limit=200')
      .then((rows) => {
        if (!cancelled) setManufacturers(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setManufacturers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, manufacturers.length]);

  useEffect(() => {
    if (!open) return undefined;
    const normalizedMake = vehicleMake.trim().toLocaleLowerCase('ru-RU');
    const manufacturer = manufacturers.find((item) => (
      item.description?.trim().toLocaleLowerCase('ru-RU') === normalizedMake
      || item.matchcode?.trim().toLocaleLowerCase('ru-RU') === normalizedMake
    ));
    if (!manufacturer) {
      setModels([]);
      return undefined;
    }
    let cancelled = false;
    apiRequest(`/vehicle-catalog/manufacturers/${manufacturer.id}/models`)
      .then((rows) => {
        if (!cancelled) setModels(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setModels([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, vehicleMake, manufacturers]);

  const clientOptions = useMemo(() => clients.map((client) => ({
    value: client.id,
    label: client.name,
    inputLabel: client.name,
    hint: client.phone || null,
    trailing: client.matched_vehicle_label || null,
    searchText: `${client.name || ''} ${client.phone || ''} ${client.matched_vehicle_label || ''}`,
  })), [clients]);

  const vehicleOptions = useMemo(() => vehicles.map((vehicle) => ({
    value: vehicle.id,
    label: [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(' ') || 'Автомобиль',
    hint: [vehicle.plate, vehicle.vin].filter(Boolean).join(' · ') || null,
    searchText: [vehicle.make, vehicle.model, vehicle.year, vehicle.plate, vehicle.vin].filter(Boolean).join(' '),
  })), [vehicles]);

  const handleClientSelect = (clientId) => {
    const client = clients.find((item) => String(item.id) === String(clientId));
    setSelectedClientId(client?.id ?? null);
    setSelectedVehicleId(null);
    setVehicleMake('');
    setVehicleModel('');
    vehicleFromListRef.current = false;
    if (client) {
      setName(client.name || '');
      setPhone(formatPhoneFromRaw(client.phone));
    }
  };

  const handlePhoneSuggestionSelect = (client) => {
    setClients((current) => (
      current.some((item) => String(item.id) === String(client.id)) ? current : [client, ...current]
    ));
    setSelectedClientId(client.id ?? null);
    setSelectedVehicleId(null);
    setVehicleMake('');
    setVehicleModel('');
    vehicleFromListRef.current = false;
    setName(client.name || '');
    setPhone(formatPhoneFromRaw(client.phone));
    setPhoneError('');
    setPhoneSuggestions([]);
    setPhoneSuggestionsOpen(false);
    setPhoneSuggestionIndex(0);
  };

  const handleVehicleSelect = (vehicleId) => {
    const vehicle = vehicles.find((item) => String(item.id) === String(vehicleId));
    setSelectedVehicleId(vehicle?.id ?? null);
    vehicleFromListRef.current = Boolean(vehicle);
    setVehicleMake(vehicle?.make || '');
    setVehicleModel(vehicle?.model || '');
  };

  const handleManualVehicleMake = (value) => {
    vehicleFromListRef.current = false;
    setVehicleMake(value);
    setVehicleModel('');
  };

  const handleManualVehicleModel = (value) => {
    vehicleFromListRef.current = false;
    setVehicleModel(value);
  };

  const handleManualClientName = (value) => {
    setName(value);
    if (selectedClientId) {
      setSelectedClientId(null);
      setSelectedVehicleId(null);
      setVehicles([]);
      setVehicleMode('manual');
      if (vehicleFromListRef.current) {
        vehicleFromListRef.current = false;
        setVehicleMake('');
        setVehicleModel('');
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitBooking();
    } finally {
      submittingRef.current = false;
    }
  };

  const submitBooking = async () => {
    if (isEdit && Date.now() - editStartedAtRef.current < 500) return;
    setError(null);
    setPhoneError('');
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError(isEdit ? 'Укажите клиента' : 'Укажите имя');
      return;
    }
    const phoneErr = validatePhoneOptional(phone);
    if (phoneErr) {
      setPhoneError(phoneErr);
      return;
    }
    if (!preferredDate) {
      setError(isEdit ? 'Укажите дату' : 'Укажите желаемую дату');
      return;
    }
    if (selectedWorkZoneId != null && !conflictCheckedRef.current) {
      try {
        const params = new URLSearchParams({
          work_zone_id: String(selectedWorkZoneId),
          start: `${preferredDate}T${preferredTime || '09:00'}:00`,
        });
        if (isEdit && initialBooking?.id) {
          params.set('exclude_booking_id', String(initialBooking.id));
        }
        const conflicts = await apiRequest(`/autoservice/planner/conflicts?${params.toString()}`);
        if (Array.isArray(conflicts) && conflicts.length) {
          const zone = (zones || []).find((z) => Number(z.id) === Number(selectedWorkZoneId));
          setZoneConflict({ items: conflicts, zoneName: zone?.name || 'выбранная зона' });
          return;
        }
      } catch {
        // игнорируем ошибку проверки — сохраняем
      }
      conflictCheckedRef.current = true;
    }
    setSaving(true);
    try {
      const body = {
        name: trimmedName,
        phone: phone || null,
        client_id: selectedClientId,
        garage_vehicle_id: vehicleMode === 'list' ? selectedVehicleId : null,
        preferred_date: preferredDate,
        preferred_time: preferredTime || null,
        vehicle_make: vehicleMake.trim() || null,
        vehicle_model: vehicleModel.trim() || null,
        notes: notes.trim() || null,
      };
      if (selectedWorkZoneId != null) {
        body.work_zone_id = Number(selectedWorkZoneId);
      }
      if (!isEdit) {
        body.client_request_id = requestIdRef.current;
        if (allowDuplicateRef.current) body.allow_duplicate = true;
      }
      const row = await apiRequest(
        isEdit ? `/autoservice/inspection-bookings/${initialBooking.id}` : '/autoservice/inspection-bookings',
        {
          method: isEdit ? 'PATCH' : 'POST',
          body: JSON.stringify(body),
        },
      );
      if (isEdit) {
        onSaved?.(row);
      } else {
        onCreated?.(row);
      }
      onClose?.();
    } catch (err) {
      const detail = err?.data?.detail;
      if (!isEdit && err?.status === 409 && detail?.code === 'duplicate_booking') {
        setDupConflict({ message: detail.message || 'Такая запись уже существует' });
      } else {
        setError(err?.message || (isEdit ? 'Не удалось сохранить заявку' : 'Не удалось создать заявку'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!initialBooking?.id) return;
    setConfirming(true);
    setError(null);
    try {
      const row = await apiRequest(`/autoservice/inspection-bookings/${initialBooking.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'confirmed' }),
      });
      onSaved?.(row);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Не удалось подтвердить запись');
    } finally {
      setConfirming(false);
    }
  };

  const handleSendSms = async () => {
    if (!initialBooking?.id || smsSending) return;
    setSmsSending(true);
    try {
      const result = await apiRequest(`/autoservice/inspection-bookings/${initialBooking.id}/sms`, {
        method: 'POST',
      });
      if (result?.status === 'sent') {
        const cost = result.cost != null ? ` · ${Number(result.cost).toFixed(2)} ₽` : '';
        setSmsToast({ variant: 'success', message: `SMS отправлено${cost}` });
      } else {
        setSmsToast({ variant: 'error', message: result?.error_message || 'SMS не отправлено' });
      }
    } catch (err) {
      setSmsToast({ variant: 'error', message: err?.message || 'Не удалось отправить SMS' });
    } finally {
      setSmsSending(false);
    }
  };

  const handleDelete = async () => {
    if (!initialBooking?.id) return;
    setDeleting(true);
    try {
      await apiRequest(`/autoservice/inspection-bookings/${initialBooking.id}`, { method: 'DELETE' });
      setDeleteConfirmOpen(false);
      onDeleted?.(initialBooking);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Не удалось удалить заявку');
      setDeleteConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  function formatDateView(value) {
    if (!value) return '—';
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('ru-RU');
  }

  function formatDateTimeView(dateValue, timeValue) {
    const date = formatDateView(dateValue);
    return timeValue ? `${date}, ${timeValue.slice(0, 5)}` : date;
  }

  const canWriteClient = isEdit
    && hasAutoservicePermission(user, permissionCodes, AUTOSERVICE_PERMISSION.chat)
    && Boolean(initialBooking?.id && (initialBooking?.client_id || initialBooking?.created_by_user_id));

  const handleWriteToClient = async () => {
    if (!initialBooking?.id) return;
    setChatOpening(true);
    try {
      const chat = await dispatch(
        openAutoserviceClientChat({
          clientId: selectedClientId ?? initialBooking.client_id ?? null,
          bookingId: initialBooking.id,
        }),
      ).unwrap();
      setChatConfirmOpen(false);
      onClose?.();
      if (chat?.id) navigate(`/chats?source=autoservice&chatId=${chat.id}`);
    } catch (err) {
      setSmsToast({ variant: 'error', message: typeof err === 'string' ? err : 'Не удалось открыть чат' });
      setChatConfirmOpen(false);
    } finally {
      setChatOpening(false);
    }
  };

  const activePhoneSuggestionIndex = phoneSuggestions.length
    ? Math.min(phoneSuggestionIndex, phoneSuggestions.length - 1)
    : -1;

  const modalTitle = isEdit
    ? (isEditing ? 'Редактировать запись' : 'Запись на осмотр')
    : title;

  const footer = isEditing ? (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (isEdit) {
            setName(initialName);
            setPhone(initialPhone);
            setPreferredDate(initialPreferred);
            setPreferredTime(initialPreferredTime);
            setSelectedClientId(initialClientId);
            setSelectedVehicleId(initialVehicleId);
            setVehicleMode(initialClientId ? 'list' : 'manual');
            setVehicleMake(initialVehicleMake);
            setVehicleModel(initialVehicleModel);
            vehicleFromListRef.current = false;
            setNotes(initialNotes);
            setSelectedWorkZoneId(initialWorkZoneId);
            setPhoneError('');
            setError(null);
            setIsEditing(false);
          } else {
            onClose?.();
          }
        }}
        className="min-h-12 w-full rounded-sg-sm border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium text-ink-soft transition hover:bg-surface-muted sm:min-h-11 sm:w-auto"
        disabled={saving}
      >
        {isEdit ? 'Отмена' : 'Закрыть'}
      </button>
      <button
        type="submit"
        form="add-inspection-booking"
        disabled={saving || !canEdit}
        className="min-h-12 w-full rounded-sg-sm bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60 sm:min-h-11 sm:w-auto"
      >
        {saving ? 'Сохранение…' : 'Сохранить'}
      </button>
    </div>
  ) : (
    <div className="flex items-center justify-end gap-2">
      {isEdit && initialBooking?.status === 'new' && canConfirm ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleConfirm();
          }}
          disabled={confirming}
          className="min-h-11 rounded-sg-sm bg-success-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-success-700 disabled:opacity-60"
        >
          {confirming ? 'Подтверждение…' : 'Подтвердить'}
        </button>
      ) : null}
      {canWriteClient ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setChatConfirmOpen(true);
          }}
          className="min-h-11 rounded-sg-sm border border-sky-300 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-100"
        >
          Написать клиенту
        </button>
      ) : null}
      {isEdit && canEdit && onCreateOrder ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCreateOrder({
              ...initialBooking,
              name,
              phone,
              client_id: selectedClientId,
              garage_vehicle_id: vehicleMode === 'list' ? selectedVehicleId : null,
              preferred_date: preferredDate,
              preferred_time: preferredTime || null,
              vehicle_make: vehicleMake || null,
              vehicle_model: vehicleModel || null,
              work_zone_id: selectedWorkZoneId,
              notes,
            });
          }}
          className="min-h-11 rounded-sg-sm border border-brand-300 bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700 transition hover:bg-brand-100"
        >
          Создать заказ-наряд
        </button>
      ) : null}
      {canEdit ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            editStartedAtRef.current = Date.now();
            setIsEditing(true);
          }}
          aria-label="Редактировать запись"
          title="Редактировать запись"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-sg-sm border border-brand-300 text-brand-600 transition hover:bg-brand-50"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />
          </svg>
        </button>
      ) : null}
      {isEdit && canEdit ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setDeleteConfirmOpen(true);
          }}
          disabled={deleting}
          aria-label="Удалить запись"
          title="Удалить запись"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-sg-sm border border-brand-300 text-danger-600 transition hover:bg-danger-50 disabled:opacity-60"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.9 12.1A2 2 0 0116.1 21H7.9a2 2 0 01-2-1.9L5 7m5 4v6m4-6v6M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M4 7h16" />
          </svg>
        </button>
      ) : null}
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={modalTitle}
      size="sm"
      footer={footer}
      draggable
    >
      {isEditing ? (
        <form id="add-inspection-booking" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink-soft">Клиент</label>
            <SearchablePillSelect
              className="mt-1"
              inputClassName="sg-pill-input"
              value={selectedClientId ?? ''}
              onChange={handleClientSelect}
              options={clientOptions}
              placeholder="Выберите или введите клиента"
              emptyOptionLabel="Ввести вручную"
              disabled={saving}
              loading={clientsLoading}
              ariaLabel="Клиент"
              allowCustomValue
              customValue={name}
              onCustomValueChange={handleManualClientName}
              onQueryChange={setClientQuery}
              maxLength={120}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Телефон</label>
            <div ref={phoneFieldRef} className="relative">
              <PhoneInput
                className={`${inputClass} ${phoneError ? '!border-danger-600 !bg-danger-50 focus:!border-danger-600' : ''}`}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setPhoneError('');
                  setPhoneSuggestionsOpen(true);
                  if (selectedClientId) {
                    setSelectedClientId(null);
                    setSelectedVehicleId(null);
                    setVehicles([]);
                    setVehicleMode('manual');
                    if (vehicleFromListRef.current) {
                      vehicleFromListRef.current = false;
                      setVehicleMake('');
                      setVehicleModel('');
                    }
                  }
                }}
                onFocus={() => setPhoneSuggestionsOpen(true)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && phoneSuggestionsOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setPhoneSuggestionsOpen(false);
                    return;
                  }
                  if (!phoneSuggestionsOpen || phoneSuggestions.length === 0) return;
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    const delta = event.key === 'ArrowDown' ? 1 : -1;
                    const nextIndex = (activePhoneSuggestionIndex + delta + phoneSuggestions.length) % phoneSuggestions.length;
                    setPhoneSuggestionIndex(nextIndex);
                    requestAnimationFrame(() => {
                      phoneListRef.current
                        ?.querySelector(`[data-suggestion-index="${nextIndex}"]`)
                        ?.scrollIntoView({ block: 'nearest' });
                    });
                    return;
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handlePhoneSuggestionSelect(phoneSuggestions[activePhoneSuggestionIndex] ?? phoneSuggestions[0]);
                  }
                }}
                placeholder="+7 (___) ___-__-__"
                disabled={saving}
                autoComplete="off"
                role="combobox"
                aria-label="Телефон клиента"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={phoneSuggestionsOpen}
                aria-controls={phoneSuggestionsOpen ? phoneListboxId : undefined}
                aria-activedescendant={
                  phoneSuggestionsOpen && activePhoneSuggestionIndex >= 0
                    ? `${phoneListboxId}-opt-${phoneSuggestions[activePhoneSuggestionIndex]?.id}`
                    : undefined
                }
              />
              {phoneSuggestionsOpen && phoneDigits(phone).length >= 3 ? (
                <div className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
                  {phoneSuggestionsLoading ? (
                    <div className="px-4 py-3 text-sm text-gray-500">Поиск клиентов…</div>
                  ) : phoneSuggestions.length === 0 ? (
                    <div className="px-4 py-3 text-sm text-gray-500">Совпадений нет</div>
                  ) : (
                    <ul
                      ref={phoneListRef}
                      id={phoneListboxId}
                      role="listbox"
                      aria-label="Похожие номера клиентов"
                      className="max-h-64 overflow-auto py-1.5"
                    >
                      {phoneSuggestions.map((client, index) => {
                        const isSelected = String(selectedClientId) === String(client.id);
                        const isActive = index === activePhoneSuggestionIndex;
                        return (
                          <li
                            key={client.id}
                            role="option"
                            id={`${phoneListboxId}-opt-${client.id}`}
                            aria-selected={isSelected}
                          >
                            <button
                              type="button"
                              data-suggestion-index={index}
                              className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition ${
                                isActive ? 'bg-indigo-50' : 'hover:bg-gray-50'
                              }`}
                              onMouseDown={(event) => event.preventDefault()}
                              onMouseEnter={() => setPhoneSuggestionIndex(index)}
                              onClick={() => handlePhoneSuggestionSelect(client)}
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-600">
                                {(client.name || 'К').trim().charAt(0).toUpperCase()}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-gray-900">
                                  {client.name || 'Без имени'}
                                </span>
                                <span className="mt-0.5 block truncate text-xs text-ink-muted">
                                  <PhoneDigitsHighlight
                                    text={formatPhoneFromRaw(client.phone)}
                                    queryDigits={phoneSuggestionQueryDigits}
                                  />
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
            {phoneError ? <p className="mt-1 text-sm text-danger-600">{phoneError}</p> : null}
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="block text-sm font-medium text-ink-soft">Автомобиль</label>
              <button
                type="button"
                onClick={() => {
                  if (vehicleMode === 'list') {
                    setVehicleMode('manual');
                    setSelectedVehicleId(null);
                    if (vehicleFromListRef.current) {
                      vehicleFromListRef.current = false;
                      setVehicleMake('');
                      setVehicleModel('');
                    }
                  } else if (selectedClientId && vehicles.length > 0) {
                    setVehicleMode('list');
                  }
                }}
                disabled={saving || (vehicleMode === 'manual' && (!selectedClientId || vehicles.length === 0))}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sg-sm text-brand-600 transition hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-ink-faint"
                aria-label={vehicleMode === 'list' ? 'Добавить автомобиль вручную' : 'Выбрать автомобиль из списка'}
                title={vehicleMode === 'list' ? 'Добавить автомобиль вручную' : 'Выбрать автомобиль из списка'}
              >
                {vehicleMode === 'list' ? (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m-7-7h14" />
                  </svg>
                ) : (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                )}
              </button>
            </div>
            {vehicleMode === 'list' ? (
              <SearchablePillSelect
                className="mt-1"
                inputClassName="sg-pill-input"
                value={selectedVehicleId ?? ''}
                onChange={handleVehicleSelect}
                options={vehicleOptions}
                placeholder="Поиск по марке, модели, VIN или номеру"
                emptyOptionLabel="Не выбрано"
                disabled={saving}
                loading={vehiclesLoading}
                ariaLabel="Автомобиль клиента"
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-ink-soft">Марка</label>
                  <SearchablePillSelect
                    className="mt-1"
                    inputClassName="sg-pill-input"
                    value=""
                    onChange={handleManualVehicleMake}
                    options={manufacturers
                      .filter((item) => item.description || item.matchcode)
                      .map((item) => ({
                        value: item.description || item.matchcode,
                        label: item.description || item.matchcode,
                        hint: item.matchcode && item.matchcode !== item.description ? item.matchcode : null,
                      }))}
                    placeholder="Выберите или введите"
                    emptyOptionLabel="Оставить введённое"
                    disabled={saving}
                    ariaLabel="Марка автомобиля"
                    allowCustomValue
                    customValue={vehicleMake}
                    onCustomValueChange={handleManualVehicleMake}
                    maxLength={80}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-soft">Модель</label>
                  <SearchablePillSelect
                    className="mt-1"
                    inputClassName="sg-pill-input"
                    value=""
                    onChange={handleManualVehicleModel}
                    options={models
                      .filter((item) => item.description)
                      .map((item) => ({
                        value: item.description,
                        label: item.description,
                        hint: [item.from_year, item.to_year].filter(Boolean).join('–') || null,
                      }))}
                    placeholder="Выберите или введите"
                    emptyOptionLabel="Оставить введённое"
                    disabled={saving}
                    ariaLabel="Модель автомобиля"
                    allowCustomValue
                    customValue={vehicleModel}
                    onCustomValueChange={handleManualVehicleModel}
                    maxLength={80}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-ink-soft">{isEdit ? 'Дата' : 'Желаемая дата'}</label>
              <input
                type="date"
                className={`${inputClass} sg-native-date-input`}
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
                disabled={saving}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-ink-soft">Время</label>
              <input
                type="time"
                className={inputClass}
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                disabled={saving}
                step="60"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Рабочая зона</label>
            <SearchablePillSelect
              className="mt-1"
              inputClassName="sg-pill-input"
              value={selectedWorkZoneId ?? ''}
              onChange={(value) => setSelectedWorkZoneId(value ? Number(value) : null)}
              options={zones.map((zone) => ({ value: zone.id, label: zone.name }))}
              placeholder="Введите рабочую зону"
              emptyOptionLabel="Не указано"
              disabled={saving || zones.length === 0}
              ariaLabel="Рабочая зона"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Заметка</label>
            <textarea
              className={textareaClass}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={saving}
              maxLength={2000}
            />
          </div>
          {error ? <p className="text-sm text-danger-600">{error}</p> : null}
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {initialBooking?.status ? (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                  (BOOKING_STATUS_META[initialBooking.status] || BOOKING_STATUS_META.new).className
                }`}
              >
                {(BOOKING_STATUS_META[initialBooking.status] || { label: initialBooking.status }).label}
              </span>
            ) : null}
            {canSendSms && phone ? (
              <button
                type="button"
                onClick={handleSendSms}
                disabled={smsSending}
                className="ml-auto inline-flex items-center gap-1.5 rounded-sg-sm border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-100 disabled:opacity-60"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 10h8m-8 4h5m7-8v10a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h12a2 2 0 012 2z" />
                </svg>
                {smsSending ? 'Отправка…' : 'Отправить SMS'}
              </button>
            ) : null}
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Клиент</label>
            <p className="mt-0.5 text-sm text-ink">{name || '—'}</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Телефон</label>
            <p className="mt-0.5 text-sm text-ink">{formatPhoneFromRaw(phone) || '—'}</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Дата и время</label>
            <p className="mt-0.5 text-sm text-ink">{formatDateTimeView(preferredDate, preferredTime)}</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft">Рабочая зона</label>
            <p className="mt-0.5 text-sm text-ink">{zoneNameById(zones, selectedWorkZoneId) || '—'}</p>
          </div>
          {vehicleMake || vehicleModel ? (
            <div>
              <label className="block text-sm font-medium text-ink-soft">Автомобиль</label>
              <p className="mt-0.5 text-sm text-ink">{[vehicleMake, vehicleModel].filter(Boolean).join(' ')}</p>
            </div>
          ) : null}
          <div>
            <label className="block text-sm font-medium text-ink-soft">Заметка</label>
            <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{notes || '—'}</p>
          </div>
          {error ? <p className="text-sm text-danger-600">{error}</p> : null}
        </div>
      )}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDelete}
        title="Удалить запись?"
        message={`Запись «${name || 'Без имени'}» на ${formatDateTimeView(preferredDate, preferredTime)} будет удалена. Действие нельзя отменить.`}
        confirmLabel="Удалить"
        cancelLabel="Отмена"
        danger
        loading={deleting}
      />
      <ConfirmDialog
        open={chatConfirmOpen}
        onClose={() => {
          if (!chatOpening) setChatConfirmOpen(false);
        }}
        onConfirm={handleWriteToClient}
        title="Написать клиенту?"
        message={`Открыть чат с клиентом по записи на ${formatDateTimeView(initialBooking?.preferred_date, initialBooking?.preferred_time)}?`}
        confirmLabel="Открыть чат"
        cancelLabel="Отмена"
        loading={chatOpening}
      />
      <ConfirmDialog
        open={Boolean(zoneConflict)}
        onClose={() => setZoneConflict(null)}
        onConfirm={() => {
          setZoneConflict(null);
          conflictCheckedRef.current = true;
          handleSubmit({ preventDefault: () => {} });
        }}
        title="Рабочая зона занята"
        message={zoneConflict
          ? `Зона «${zoneConflict.zoneName}» уже занята ${zoneConflict.items.length} записью/заказом в этот день. Сохранить всё равно?`
          : ''}
        confirmLabel="Сохранить"
        cancelLabel="Назад"
      />
      <ConfirmDialog
        open={Boolean(dupConflict)}
        onClose={() => setDupConflict(null)}
        onConfirm={() => {
          setDupConflict(null);
          // Новый ключ: иначе повтор с allow_duplicate попадёт под тот же
          // request_id и backend вернёт первую запись вместо дубля.
          allowDuplicateRef.current = true;
          requestIdRef.current = newRequestId();
          handleSubmit({ preventDefault: () => {} });
        }}
        title="Запись уже существует"
        message={dupConflict ? `${dupConflict.message} Создать ещё одну запись?` : ''}
        confirmLabel="Создать дубликат"
        cancelLabel="Назад"
      />
      {smsToast ? (
        <Toast
          message={smsToast.message}
          variant={smsToast.variant}
          onClose={() => setSmsToast(null)}
        />
      ) : null}
    </Modal>
  );
}
