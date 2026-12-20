/**
 * Ключ идемпотентности для POST-запросов форм (client_request_id).
 * Криптостойкость не нужна — важна лишь уникальность на экземпляр формы,
 * чтобы ретраи сети/двойной клик не плодили записи на backend.
 */
export function newRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
