import { useEffect, useMemo, useState } from 'react';
import Modal from '../UI/Modal';
import { Button } from '../UI';
import { apiRequestFormData } from '../../utils/apiClient';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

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

export default function InvoiceShareModal({
  open,
  onClose,
  defaultEmail = '',
  invoiceNumber = '',
  invoiceDate = '',
  invoiceTotal = '',
  sellerName = '',
  renderPdf,
  orderId,
  onSent,
}) {
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const defaults = useMemo(
    () => buildInvoiceEmailDefaults({ invoiceNumber, invoiceDate, invoiceTotal, sellerName }),
    [invoiceNumber, invoiceDate, invoiceTotal, sellerName],
  );

  useEffect(() => {
    if (!open) return;
    setEmail(defaultEmail || '');
    setSubject(defaults.subject);
    setBody(defaults.body);
    setSending(false);
    setError('');
  }, [open, defaultEmail, defaults]);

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
      onSent?.(trimmedEmail);
      onClose();
    } catch (err) {
      setError(err?.message || 'Не удалось отправить письмо');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Отправить счёт на оплату"
      size="md"
      wrapperClassName="z-[150]"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={sending}>
            Отмена
          </Button>
          <Button type="submit" form="invoice-share-form" size="sm" loading={sending}>
            Отправить
          </Button>
        </div>
      }
    >
      <form id="invoice-share-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="invoice-share-email" className="mb-1 block text-xs font-medium text-ink-muted">
            Email получателя
          </label>
          <input
            id="invoice-share-email"
            type="email"
            autoFocus
            className="sg-pill-input mt-1 w-full"
            placeholder="client@example.ru"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={255}
            disabled={sending}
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
            disabled={sending}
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
            disabled={sending}
          />
        </div>
        <p className="text-xs text-ink-muted">
          Счёт будет приложен к письму в формате PDF. Письмо уйдёт с ящика support@svoygarage.ru,
          а ответ клиента будет переадресован на почту автосервиса из настроек.
        </p>
        {error ? <p className="text-sm text-danger-600">{error}</p> : null}
      </form>
    </Modal>
  );
}
