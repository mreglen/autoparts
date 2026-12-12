import { useCallback, useEffect, useState } from 'react';
import { Button, ConfirmDialog, Modal } from '../UI';
import AutoserviceClientPartyFields from './AutoserviceClientPartyFields';
import {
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
  const [editorOpen, setEditorOpen] = useState(false);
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

  const openCreate = () => {
    setEditingParty(null);
    setPartyForm(emptyPartyForm());
    setPartyError('');
    setEditorOpen(true);
  };

  const openEdit = (party) => {
    setEditingParty(party);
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
    : partyRequisitesChanged(partyForm, emptyPartyForm());

  return (
    <div className="rounded-sg border border-line bg-surface-muted/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ink">Юрлица и ИП</p>
          <p className="text-xs text-ink-muted">
            Контрагенты для документов (УПД и др.). ИНН можно найти автоматически.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || !clientId}
          onClick={openCreate}
        >
          Добавить
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-ink-muted">Загрузка…</p>
      ) : !parties.length ? (
        <p className="text-xs text-ink-muted">
          Не добавлено — УПД для этого клиента недоступен, пока не добавите юрлицо или ИП.
        </p>
      ) : (
        <div className="divide-y divide-line rounded-sg-sm border border-line bg-surface">
          {parties.map((party) => (
            <div key={party.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <p className="min-w-0 truncate text-sm text-ink">{partySummary(party, clientName)}</p>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => openEdit(party)}
                  className="rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 disabled:opacity-50"
                >
                  Изменить
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setDeleteTarget(party)}
                  className="rounded-md px-2 py-1 text-xs font-medium text-danger-600 hover:bg-danger-50 disabled:opacity-50"
                >
                  Удалить
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {partyError && !editorOpen ? <p className="mt-2 text-xs text-danger-600">{partyError}</p> : null}

      <Modal
        open={editorOpen}
        onClose={() => !partySaving && setEditorOpen(false)}
        title={editingParty ? 'Изменить контрагента' : 'Новый контрагент'}
        size="md"
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        footer={
          <div className="flex justify-end gap-2">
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
