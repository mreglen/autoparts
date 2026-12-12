import { useState } from 'react';
import { Button, FieldHint, FieldLabel, Input, NumericInput, Textarea } from '../UI';
import { lookupRequisitesByInn } from '../../utils/checkoLookup';
import { normalizePartyType } from '../../utils/autoserviceClientParties';

const NAME_LABELS = {
  individual: 'ФИО',
  legal: 'Наименование организации',
  ie: 'Наименование ИП',
};

const NAME_PLACEHOLDERS = {
  individual: 'Иванов Иван Иванович',
  legal: 'ООО «Ромашка»',
  ie: 'ИП Иванов Иван Иванович',
};

export default function AutoserviceClientPartyFields({
  form,
  onChange,
  disabled = false,
  idPrefix = 'party',
}) {
  const personType = normalizePartyType(form?.person_type);
  const setField = (name, value) => onChange?.({ ...form, [name]: value });
  const [innLookupBusy, setInnLookupBusy] = useState(false);
  const [innLookupError, setInnLookupError] = useState('');
  const [innLookupInfo, setInnLookupInfo] = useState('');
  const canLookup = personType !== 'individual';

  const handleInnLookup = async () => {
    if (innLookupBusy || disabled || !canLookup) return;
    setInnLookupBusy(true);
    setInnLookupError('');
    setInnLookupInfo('');
    try {
      const data = await lookupRequisitesByInn(form?.inn);
      const isCompany = data.kind === 'company';
      const status = String(data.status || '').trim();
      if (status && !/действ/i.test(status)) {
        setInnLookupInfo(`Внимание: статус контрагента — «${status}»`);
      }
      onChange?.({
        ...form,
        person_type: isCompany ? 'legal' : 'ie',
        legal_name: isCompany
          ? data.name
          : data.name
            ? `ИП ${data.name}`
            : '',
        address: data.address || form?.address || '',
        inn: data.inn || form?.inn || '',
        kpp: isCompany ? data.kpp || '' : '',
        ogrn: data.ogrn || '',
      });
    } catch (err) {
      setInnLookupError(err?.message || 'Не удалось найти организацию');
    } finally {
      setInnLookupBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel htmlFor={`${idPrefix}-legal-name`}>{NAME_LABELS[personType]}</FieldLabel>
        <Input
          id={`${idPrefix}-legal-name`}
          value={form?.legal_name || ''}
          onChange={(e) => setField('legal_name', e.target.value)}
          placeholder={NAME_PLACEHOLDERS[personType]}
          disabled={disabled}
          maxLength={255}
        />
        {personType === 'ie' ? (
          <FieldHint>Если пусто, в документах будет «ИП» и ФИО клиента</FieldHint>
        ) : null}
        {personType === 'individual' ? (
          <FieldHint>Если пусто, в документах будет ФИО клиента</FieldHint>
        ) : null}
      </div>

      <div>
        <FieldLabel htmlFor={`${idPrefix}-address`}>Адрес</FieldLabel>
        <Textarea
          id={`${idPrefix}-address`}
          rows={2}
          value={form?.address || ''}
          onChange={(e) => setField('address', e.target.value)}
          placeholder="г. Москва, ул. Ленина, д. 1"
          disabled={disabled}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={`${idPrefix}-inn`}>ИНН</FieldLabel>
          <div className="flex gap-2">
            <NumericInput
              id={`${idPrefix}-inn`}
              maxLength={12}
              value={form?.inn || ''}
              onChange={(e) => setField('inn', e.target.value)}
              placeholder="10–12 цифр"
              disabled={disabled}
            />
            {canLookup ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0"
                loading={innLookupBusy}
                disabled={disabled}
                onClick={handleInnLookup}
              >
                Найти
              </Button>
            ) : null}
          </div>
          {innLookupError ? <FieldHint error>{innLookupError}</FieldHint> : null}
          {innLookupInfo ? <FieldHint>{innLookupInfo}</FieldHint> : null}
        </div>
        {personType === 'legal' ? (
          <div>
            <FieldLabel htmlFor={`${idPrefix}-kpp`}>КПП</FieldLabel>
            <NumericInput
              id={`${idPrefix}-kpp`}
              maxLength={9}
              value={form?.kpp || ''}
              onChange={(e) => setField('kpp', e.target.value)}
              placeholder="9 цифр"
              disabled={disabled}
            />
          </div>
        ) : null}
        {personType !== 'individual' ? (
          <div>
            <FieldLabel htmlFor={`${idPrefix}-ogrn`}>{personType === 'legal' ? 'ОГРН' : 'ОГРНИП'}</FieldLabel>
            <NumericInput
              id={`${idPrefix}-ogrn`}
              maxLength={personType === 'legal' ? 13 : 15}
              value={form?.ogrn || ''}
              onChange={(e) => setField('ogrn', e.target.value)}
              placeholder={personType === 'legal' ? '13 цифр' : '15 цифр'}
              disabled={disabled}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
