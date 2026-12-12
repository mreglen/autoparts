import { useCallback, useEffect, useState } from 'react';
import { Button, ConfirmDialog, Modal } from '../UI';
import AutoserviceClientPartyFields from './AutoserviceClientPartyFields';
import {
  PARTY_TYPE_LABELS,
  PARTY_TYPE_ORDER,
  createClientParty,
  deleteClientParty,
  emptyPartyForm,
  listClientParties,
  partyBuyerName,
  partyRequisitesChanged,
  partyTypeLabel,
  updateClientParty,
} from '../../utils/autoserviceClientParties';

function partySummary(party, clientName) {
  const name = partyBuyerName(party, clientName) || '—';
  const inn = String(party?.inn || '').trim();
  return [partyTypeLabel(party?.person_type), name, inn ? `ИНН ${inn}` : ''].filter(Boolean).join(' — ');
}

export default function ClientPartiesSection({ clientId, clientName, disabled = false, onChanged }) {
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorType, setEditorType] = useState('individual');
  const [editingParty, setEditingParty] = useState(null);
  const [partyForm, setPartyForm] = useState(emptyPartyForm());
  const [partySaving, setPartySaving] = useState(false);
  const [partyError, setPartyError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const reload = useCallback(async () => {
    if (!clientId) {
      setParties([]);
      return;
    }
    setLoading(true);
    try {
      setParties(await listClientParties(clientId));
    } catch {
      setParties([]);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const openCreate = (personType) => {
    setChooserOpen(false);
    setEditingParty(null);
    setEditorType(personType);
    setPartyForm(emptyPartyForm(null, personType));
    setPartyError('');
    setEditorOpen(true);
  };

  const openEdit = (party) => {
    setEditingParty(party);
    setEditorType(party?.person_type || 'individual');
    setPartyForm(emptyPartyForm(party));
    setPartyError('');
    setEditorOpen(true);
  };

  const handleSaveParty = async () => {
    if (!clientId || partySaving) return;
    const innDigits = String(partyForm.inn || '').replace(/\D/g, '');
    if (innDigits && innDigits.length !== 10 && innDigits.length !== 12) {
      setPartyError('ИНН: 10 или 12 цифр');
      return;
    }
    setPartySaving(true);
    setPartyError('');
    try {
      if (editingParty?.id) {
        await updateClientParty(clientId, editingParty.id, partyForm);
      } else {
        await createClientParty(clientId, partyForm);
      }
      setEditorOpen(false);
      await reload();
      onChanged?.();
    } catch (err) {
      setPartyError(err?.message || 'Не удалось сохранить контрагента');
    } finally {
      setPartySaving(false);
    }
  };

  const handleDeleteParty = async () => {
    if (!clientId || !deleteTarget?.id || deleting) return;
    setDeleting(true);
    try {
      await deleteClientParty(clientId, deleteTarget.id);
      setDeleteTarget(null);
      if (editingParty?.id === deleteTarget.id) setEditorOpen(false);
      await reload();
      onChanged?.();
    } catch (err) {
      setPartyError(err?.message || 'Не удалось удалить контрагента');
    } finally {
      setDeleting(false);
    }
  };

  const partyDirty = editingParty
    ? partyRequisitesChanged(partyForm, emptyPartyForm(editingParty))
    : partyRequisitesChanged(partyForm, emptyPartyForm(null, editorType));

  return (
    <div className="rounded-sg border border-line bg-surface-muted/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ink">Контрагенты</p>
          <p className="text-xs text-ink-muted">
            Физлица, юрлица и ИП для документов (УПД и др.). ИНН юрлица/ИП ищется автоматически.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || !clientId}
          onClick={() => setChooserOpen(true)}
        >
          + Добавить
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-ink-muted">Загрузка…</p>
      ) : !parties.length ? (
        <p className="text-xs text-ink-muted">
          Не добавлено — УПД для этого клиента недоступен, пока не добавите контрагента.
        </p>
      ) : (
        <div className="divide-y divide-line rounded-sg-sm border border-line bg-surface">
          {parties.map((party) => (
            <button
              key={party.id}
              type="button"
              disabled={disabled}
              onClick={() => openEdit(party)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-surface-muted disabled:opacity-60"
            >
              <p className="min-w-0 truncate text-sm text-ink">{partySummary(party, clientName)}</p>
              <span className="shrink-0 text-xs font-medium text-brand-600">Подробнее</span>
            </button>
          ))}
        </div>
      )}
      {partyError && !editorOpen && !chooserOpen ? <p className="mt-2 text-xs text-danger-600">{partyError}</p> : null}

      <Modal
        open={chooserOpen}
        onClose={() => setChooserOpen(false)}
        title="Какой контрагент добавить?"
        size="sm"
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
      >
        <div className="flex flex-col gap-2">
          {PARTY_TYPE_ORDER.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => openCreate(type)}
              className="rounded-sg-sm border border-line bg-surface px-4 py-3 text-left text-sm font-medium text-ink transition hover:border-brand-300 hover:bg-brand-50"
            >
              {PARTY_TYPE_LABELS[type]}
            </button>
          ))}
        </div>
      </Modal>

      <Modal
        open={editorOpen}
        onClose={() => !partySaving && setEditorOpen(false)}
        title={editingParty ? `${partyTypeLabel(editingParty.person_type)} — реквизиты` : `Новый контрагент — ${partyTypeLabel(editorType)}`}
        size="md"
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        footer={
          <div className="flex items-center justify-between gap-2">
            {editingParty ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={partySaving || deleting}
                onClick={() => {
                  setEditorOpen(false);
                  setDeleteTarget(editingParty);
                }}
              >
                Удалить
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={partySaving}
              disabled={!partyDirty}
              onClick={handleSaveParty}
            >
              Сохранить
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <AutoserviceClientPartyFields
            form={partyForm}
            onChange={setPartyForm}
            disabled={partySaving}
            idPrefix="client-party"
          />
          {partyError ? <p className="text-sm text-danger-600">{partyError}</p> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDeleteParty}
        title="Удалить контрагента?"
        message={deleteTarget ? `«${partySummary(deleteTarget, clientName)}» будет удалён из карточки клиента.` : ''}
        confirmLabel="Удалить"
        danger
        loading={deleting}
      />
    </div>
  );
}
