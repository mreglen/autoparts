import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import Modal from '../UI/Modal';
import { Button } from '../UI';
import Toast from '../UI/Toast';
import { apiRequest, apiRequestFormData } from '../../utils/apiClient';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const CHANNELS = [
  { key: 'email', label: 'Email' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'max', label: 'MAX' },
  { key: 'sms', label: 'SMS' },
];

export function buildInvoiceEmailDefaults({ invoiceNumber, invoiceDate, invoiceTotal, sellerName }) {
  const numberPart = invoiceNumber ? ` №${invoiceNumber}` : '';
  const datePart = invoiceDate ? ` от ${invoiceDate}` : '';
  const sellerPart = sellerName ? ` — ${sellerName}` : '';
  const subject = `Счёт на оплату${numberPart}${datePart}${sellerPart}`;
  const totalPart = invoiceTotal ? ` на сумму ${invoiceTotal} руб.` : '';
  const body = [
    'Здравствуйте!',
    '',
    `Направляем вам счёт на оплату${numberPart}${datePart}${totalPart}.`,
    'Счёт приложен к письму в формате PDF.',
  ].join('\n');
  return { subject, body };
}

function chatDisplayName(chat) {
  const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
  const username = chat.username ? `@${chat.username}` : '';
  if (name && username) return `${name} (${username})`;
  if (name) return name;
  if (username) return username;
  return `chat ${chat.chat_id}`;
}

function DirectSendBlock({ orderId, invoiceNumber, renderPdf, onToast, onSent }) {
  const [chats, setChats] = useState(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiRequest('/autoservice/invoice-bot-chats?channel=telegram');
        if (cancelled) return;
        const list = data?.chats || [];
        setChats(list);
        if (list.length > 0) setSelected(String(list[0].chat_id));
      } catch {
        if (!cancelled) setChats([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSend = async () => {
    if (!selected) {
      setError('Выберите получателя');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const blob = await renderPdf();
      const formData = new FormData();
      formData.append('channel', 'telegram');
      formData.append('chat_id', selected);
      formData.append('invoice_number', invoiceNumber || '');
      formData.append('pdf', blob, `invoice-${orderId}.pdf`);
      await apiRequestFormData(
        `/autoservice/repair-orders/${orderId}/invoice/send-bot`,
        formData,
        { method: 'POST' },
      );
      const chat = (chats || []).find((item) => String(item.chat_id) === selected);
      onSent?.(`Счёт отправлен в Telegram: ${chat ? chatDisplayName(chat) : selected}`);
    } catch (err) {
      setError(err?.message || 'Не удалось отправить счёт');
    } finally {
      setBusy(false);
    }
  };

  if (!chats || chats.length === 0) return null;

  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface-alt p-3">
      <p className="text-xs font-medium text-ink">Клиент уже писал боту — отправить сразу:</p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="sg-pill-input min-w-0 flex-1"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          disabled={busy}
        >
          {chats.map((chat) => (
            <option key={chat.chat_id} value={String(chat.chat_id)}>
              {chatDisplayName(chat)}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" loading={busy} onClick={handleSend}>
          Отправить счёт
        </Button>
      </div>
      {error ? <p className="text-xs text-danger-600">{error}</p> : null}
    </div>
  );
}

function MessengerTab({
  channel,
  channelLabel,
  configured,
  invoiceNumber,
  orderId,
  renderPdf,
  onToast,
  onSent,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const handleCreate = async () => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const blob = await renderPdf();
      const formData = new FormData();
      formData.append('channel', channel);
      formData.append('invoice_number', invoiceNumber || '');
      formData.append('pdf', blob, `invoice-${orderId}.pdf`);
      const data = await apiRequestFormData(
        `/autoservice/repair-orders/${orderId}/invoice/share-link`,
        formData,
        { method: 'POST' },
      );
      setResult(data);
    } catch (err) {
      setError(err?.message || 'Не удалось создать ссылку');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.deep_link) return;
    try {
      await navigator.clipboard.writeText(result.deep_link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast?.('Не удалось скопировать ссылку', 'error');
    }
  };

  if (!configured) {
    return (
      <p className="text-sm text-ink-muted">
        Канал {channelLabel} не настроен. Администратор платформы должен задать токен и username
        бота в админке (раздел SMS/мессенджеры).
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {channel === 'telegram' ? (
        <DirectSendBlock
          orderId={orderId}
          invoiceNumber={invoiceNumber}
          renderPdf={renderPdf}
          onToast={onToast}
          onSent={onSent}
        />
      ) : null}
      <p className="text-xs text-ink-muted">
        Новый клиент — по ссылке: бот не может написать первым, поэтому клиент переходит
        по ней, нажимает Start — и бот сразу присылает PDF. После этого клиент появится
        в списке прямой отправки выше. Передайте ссылку любым способом или покажите QR-код.
      </p>
      {!result ? (
        <Button type="button" size="sm" loading={busy} onClick={handleCreate}>
          Создать ссылку
        </Button>
      ) : (
        <div className="space-y-3 rounded-lg border border-line bg-surface-alt p-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg bg-white p-2">
              <QRCodeSVG value={result.deep_link} size={140} level="M" includeMargin={false} />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <p className="break-all text-xs text-ink">{result.deep_link}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={handleCopy}>
                  {copied ? 'Скопировано' : 'Скопировать ссылку'}
                </Button>
                <Button type="button" variant="secondary" size="sm" loading={busy} onClick={handleCreate}>
                  Новая ссылка
                </Button>
              </div>
              <p className="text-xs text-ink-muted">Ссылка действует 30 дней.</p>
            </div>
          </div>
        </div>
      )}
      {error ? <p className="text-sm text-danger-600">{error}</p> : null}
    </div>
  );
}

function SmsTab({
  configured,
  defaultPhone,
  invoiceNumber,
  invoiceDate,
  invoiceTotal,
  orderId,
  renderPdf,
  onSent,
}) {
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setPhone(defaultPhone || '');
  }, [defaultPhone]);

  const handleSend = async () => {
    const trimmed = phone.trim();
    if (!trimmed) {
      setError('Укажите телефон получателя');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const blob = await renderPdf();
      const formData = new FormData();
      formData.append('phone', trimmed);
      formData.append('invoice_number', invoiceNumber || '');
      formData.append('invoice_date', invoiceDate || '');
      formData.append('invoice_total', invoiceTotal || '');
      formData.append('pdf', blob, `invoice-${orderId}.pdf`);
      const data = await apiRequestFormData(
        `/autoservice/repair-orders/${orderId}/invoice/send-sms`,
        formData,
        { method: 'POST' },
      );
      if (data?.status === 'sent') {
        const costPart = data.cost ? ` (стоимость: ${data.cost} руб.)` : '';
        onSent?.(`SMS отправлено на ${trimmed}${costPart}`);
      } else {
        setError(data?.error_message || 'SMS не отправлено');
      }
    } catch (err) {
      setError(err?.message || 'Не удалось отправить SMS');
    } finally {
      setBusy(false);
    }
  };

  if (!configured) {
    return (
      <p className="text-sm text-ink-muted">
        SMS-шлюз не настроен. Администратор платформы должен задать доступы SMS Gold или SMSC
        в админке.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="invoice-share-phone" className="mb-1 block text-xs font-medium text-ink-muted">
          Телефон получателя
        </label>
        <input
          id="invoice-share-phone"
          type="tel"
          className="sg-pill-input mt-1 w-full"
          placeholder="+7 (999) 123-45-67"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          maxLength={32}
          disabled={busy}
        />
      </div>
      <p className="text-xs text-ink-muted">
        Клиент получит SMS со ссылкой на PDF счёта. Ссылка действует 30 дней. SMS платная
        (по тарифу шлюза, обычно 3–6 руб.).
      </p>
      <Button type="button" size="sm" loading={busy} onClick={handleSend}>
        Отправить SMS
      </Button>
      {error ? <p className="text-sm text-danger-600">{error}</p> : null}
    </div>
  );
}

export default function InvoiceShareModal({
  open,
  onClose,
  defaultEmail = '',
  defaultPhone = '',
  invoiceNumber = '',
  invoiceDate = '',
  invoiceTotal = '',
  sellerName = '',
  renderPdf,
  orderId,
  onSent,
  forwardingConfigured = true,
  telegramConfigured = false,
  maxConfigured = false,
  smsConfigured = false,
}) {
  const [channel, setChannel] = useState('email');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [forwardingOk, setForwardingOk] = useState(forwardingConfigured);
  const [forwardingInput, setForwardingInput] = useState('');
  const [forwardingBusy, setForwardingBusy] = useState(false);
  const [forwardingError, setForwardingError] = useState('');

  const defaults = useMemo(
    () => buildInvoiceEmailDefaults({ invoiceNumber, invoiceDate, invoiceTotal, sellerName }),
    [invoiceNumber, invoiceDate, invoiceTotal, sellerName],
  );

  useEffect(() => {
    if (!open) return;
    setChannel('email');
    setEmail(defaultEmail || '');
    setSubject(defaults.subject);
    setBody(defaults.body);
    setSending(false);
    setError('');
    setToast(null);
    setForwardingOk(forwardingConfigured);
    setForwardingInput('');
    setForwardingBusy(false);
    setForwardingError('');
  }, [open, defaultEmail, defaults, forwardingConfigured]);

  const showToast = (message, variant = 'error') => setToast({ message, variant });

  const handleSaveForwarding = async () => {
    const trimmed = forwardingInput.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) {
      setForwardingError('Укажите корректный email');
      return;
    }
    setForwardingBusy(true);
    setForwardingError('');
    try {
      await apiRequest('/autoservice/invoice-email-config', {
        method: 'PUT',
        body: JSON.stringify({ forwarding_email: trimmed }),
      });
      setForwardingOk(true);
      showToast(`Почта переадресации сохранена: ${trimmed}`, 'success');
    } catch (err) {
      setForwardingError(err?.message || 'Не удалось сохранить почту');
    } finally {
      setForwardingBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setError('Укажите корректный email получателя');
      return;
    }
    if (!subject.trim()) {
      setError('Укажите тему письма');
      return;
    }
    setSending(true);
    setError('');
    try {
      const blob = await renderPdf();
      const formData = new FormData();
      formData.append('recipient_email', trimmedEmail);
      formData.append('subject', subject.trim());
      formData.append('body', body);
      formData.append('invoice_number', invoiceNumber || '');
      formData.append('invoice_date', invoiceDate || '');
      formData.append('invoice_total', invoiceTotal || '');
      formData.append('pdf', blob, `invoice-${orderId}.pdf`);
      await apiRequestFormData(`/autoservice/repair-orders/${orderId}/invoice/send-email`, formData, {
        method: 'POST',
      });
      onSent?.(`Счёт отправлен на ${trimmedEmail}`);
      onClose();
    } catch (err) {
      setError(err?.message || 'Не удалось отправить письмо');
    } finally {
      setSending(false);
    }
  };

  const emailTab = (
    <form id="invoice-share-form" onSubmit={handleSubmit} className="space-y-4">
      {!forwardingOk ? (
        <div className="space-y-2 rounded-lg border border-line bg-surface-alt p-3">
          <p className="text-xs text-ink-muted">
            Сначала укажите почту автосервиса — на неё будут приходить ответы клиентов.
            Она сохранится в настройках автосервиса и больше не понадобится.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="email"
              className="sg-pill-input min-w-0 flex-1"
              placeholder="service@example.ru"
              value={forwardingInput}
              onChange={(e) => setForwardingInput(e.target.value)}
              maxLength={255}
              disabled={forwardingBusy}
            />
            <Button type="button" size="sm" loading={forwardingBusy} onClick={handleSaveForwarding}>
              Сохранить
            </Button>
          </div>
          {forwardingError ? <p className="text-xs text-danger-600">{forwardingError}</p> : null}
        </div>
      ) : null}
      <div>
        <label htmlFor="invoice-share-email" className="mb-1 block text-xs font-medium text-ink-muted">
          Email получателя
        </label>
        <input
          id="invoice-share-email"
          type="email"
          className="sg-pill-input mt-1 w-full"
          placeholder="client@example.ru"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={255}
          disabled={sending || !forwardingOk}
        />
      </div>
      <div>
        <label htmlFor="invoice-share-subject" className="mb-1 block text-xs font-medium text-ink-muted">
          Тема письма
        </label>
        <input
          id="invoice-share-subject"
          className="sg-pill-input mt-1 w-full"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={500}
          disabled={sending || !forwardingOk}
        />
      </div>
      <div>
        <label htmlFor="invoice-share-body" className="mb-1 block text-xs font-medium text-ink-muted">
          Текст письма
        </label>
        <textarea
          id="invoice-share-body"
          rows={6}
          className="sg-pill-textarea mt-1 w-full"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={5000}
          disabled={sending || !forwardingOk}
        />
      </div>
      <p className="text-xs text-ink-muted">
        Счёт будет приложен к письму в формате PDF. Письмо уйдёт с ящика support@svoygarage.ru,
        а ответ клиента будет переадресован на почту автосервиса из настроек.
      </p>
      {error ? <p className="text-sm text-danger-600">{error}</p> : null}
    </form>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Отправить счёт на оплату"
      size="md"
      wrapperClassName="z-[150]"
      footer={
        channel === 'email' ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={sending}>
              Отмена
            </Button>
            <Button
              type="submit"
              form="invoice-share-form"
              size="sm"
              loading={sending}
              disabled={!forwardingOk}
            >
              Отправить
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Закрыть
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface-alt p-1">
          {CHANNELS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setChannel(item.key)}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                channel === item.key
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {channel === 'email' ? emailTab : null}
        {channel === 'telegram' ? (
          <MessengerTab
            channel="telegram"
            channelLabel="Telegram"
            configured={telegramConfigured}
            invoiceNumber={invoiceNumber}
            orderId={orderId}
            renderPdf={renderPdf}
            onToast={showToast}
            onSent={(msg) => {
              onSent?.(msg);
              onClose();
            }}
          />
        ) : null}
        {channel === 'max' ? (
          <MessengerTab
            channel="max"
            channelLabel="MAX"
            configured={maxConfigured}
            invoiceNumber={invoiceNumber}
            orderId={orderId}
            renderPdf={renderPdf}
            onToast={showToast}
          />
        ) : null}
        {channel === 'sms' ? (
          <SmsTab
            configured={smsConfigured}
            defaultPhone={defaultPhone}
            invoiceNumber={invoiceNumber}
            invoiceDate={invoiceDate}
            invoiceTotal={invoiceTotal}
            orderId={orderId}
            renderPdf={renderPdf}
            onSent={(msg) => {
              onSent?.(msg);
              onClose();
            }}
          />
        ) : null}
      </div>
      <Toast
        message={toast?.message || ''}
        variant={toast?.variant || 'error'}
        onClose={() => setToast(null)}
      />
    </Modal>
  );
}
