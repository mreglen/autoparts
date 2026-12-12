import { useState } from 'react';
import { Button, FieldHint, FieldLabel, Input, NumericInput, Textarea, PhoneInput } from '../UI';
import { formatEmailInput } from '../../utils/contactValidation';
import { lookupRequisitesByInn } from '../../utils/checkoLookup';
import {
  CLIENT_PLACEHOLDERS,
  PERSON_TYPES,
  normalizePersonType,
} from '../../utils/autoserviceClientRequisites';

function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export default function AutoserviceClientRequisitesFields({
  form,
  onChange,
  isGuest = true,
  disabled = false,
  idPrefix = 'client-req',
  contactOnly = false,
}) {
  const personType = normalizePersonType(form?.person_type);
  const lockIdentity = !isGuest;
  const setField = (name, value) => onChange?.({ ...form, [name]: value });
  const [innLookupBusy, setInnLookupBusy] = useState(false);
  const [innLookupError, setInnLookupError] = useState('');
  const [innLookupInfo, setInnLookupInfo] = useState('');

  const handleInnLookup = async () => {
    if (innLookupBusy || disabled) return;
    setInnLookupBusy(true);
    setInnLookupError('');
    setInnLookupInfo('');
    try {
      const data = await lookupRequisitesByInn(form?.inn);
      const status = String(data.status || '').trim();
      if (status && !/действ/i.test(status)) {
        setInnLookupInfo(`Внимание: статус контрагента — «${status}»`);
      }
      const isCompany = data.kind === 'company';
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
      {contactOnly ? null : (
      <div>
        <FieldLabel>Тип</FieldLabel>
        <div className="grid grid-cols-3 gap-1 rounded-sg-sm border border-line bg-surface-muted p-1">
          {PERSON_TYPES.map((item) => {
            const active = personType === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => setField('person_type', item.id)}
                className={cx(
                  'rounded-md px-2 py-2 text-sm font-medium transition',
                  active
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink',
                  disabled ? 'cursor-not-allowed opacity-60' : '',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className={personType === 'legal' ? 'sm:col-span-2' : ''}>
          <FieldLabel htmlFor={`${idPrefix}-name`}>ФИО</FieldLabel>
          <Input
            id={`${idPrefix}-name`}
            value={form?.name || ''}
            onChange={(e) => setField('name', e.target.value)}
            placeholder={CLIENT_PLACEHOLDERS.name}
            disabled={disabled || lockIdentity}
            maxLength={120}
          />
          {lockIdentity ? (
            <FieldHint>Из аккаунта клиента — изменить нельзя</FieldHint>
          ) : null}
        </div>
        <div>
          <FieldLabel htmlFor={`${idPrefix}-phone`}>Телефон</FieldLabel>
          <PhoneInput
            id={`${idPrefix}-phone`}
            value={form?.phone || ''}
            onChange={(e) => setField('phone', e.target.value)}
            placeholder={CLIENT_PLACEHOLDERS.phone}
            disabled={disabled || lockIdentity}
          />
        </div>
        <div className="sm:col-span-2">
          <FieldLabel htmlFor={`${idPrefix}-email`}>Email</FieldLabel>
          <Input
            id={`${idPrefix}-email`}
            type="email"
            autoComplete="email"
            value={form?.email || ''}
            onChange={(e) => setField('email', formatEmailInput(e.target.value))}
            placeholder={CLIENT_PLACEHOLDERS.email}
            disabled={disabled}
            maxLength={255}
          />
        </div>
      </div>

      {contactOnly ? null : personType === 'legal' ? (
        <div>
          <FieldLabel htmlFor={`${idPrefix}-legal-name`}>Наименование организации</FieldLabel>
          <Input
            id={`${idPrefix}-legal-name`}
            value={form?.legal_name || ''}
            onChange={(e) => setField('legal_name', e.target.value)}
            placeholder={CLIENT_PLACEHOLDERS.legal_name}
            disabled={disabled}
            maxLength={255}
          />
        </div>
      ) : null}

      {contactOnly ? null : personType === 'ie' ? (
        <div>
          <FieldLabel htmlFor={`${idPrefix}-legal-name`}>Наименование ИП</FieldLabel>
          <Input
            id={`${idPrefix}-legal-name`}
            value={form?.legal_name || ''}
            onChange={(e) => setField('legal_name', e.target.value)}
            placeholder={CLIENT_PLACEHOLDERS.legal_name_ie}
            disabled={disabled}
            maxLength={255}
          />
          <FieldHint>Если пусто, в документах будет «ИП» и ФИО</FieldHint>
        </div>
      ) : null}

      <div className="sm:max-w-[200px]">
        <FieldLabel htmlFor={`${idPrefix}-discount`}>Персональная скидка, %</FieldLabel>
        <NumericInput
          id={`${idPrefix}-discount`}
          maxLength={5}
          value={form?.discount_percent || ''}
          onChange={(e) => setField('discount_percent', e.target.value)}
          placeholder="0"
          disabled={disabled}
        />
        <FieldHint>Подставится в новые заказ-наряды</FieldHint>
      </div>

      {contactOnly ? null : (
      <div>
        <FieldLabel htmlFor={`${idPrefix}-address`}>
          {personType === 'legal' ? 'Юридический адрес' : 'Адрес'}
        </FieldLabel>
        <Textarea
          id={`${idPrefix}-address`}
          rows={2}
          value={form?.address || ''}
          onChange={(e) => setField('address', e.target.value)}
          placeholder={CLIENT_PLACEHOLDERS.address}
          disabled={disabled}
        />
      </div>
      )}

      {contactOnly ? null : (
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={`${idPrefix}-inn`}>ИНН</FieldLabel>
          <div className="flex gap-2">
            <NumericInput
              id={`${idPrefix}-inn`}
              maxLength={12}
              value={form?.inn || ''}
              onChange={(e) => setField('inn', e.target.value)}
              placeholder={CLIENT_PLACEHOLDERS.inn}
              disabled={disabled}
            />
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
              placeholder={CLIENT_PLACEHOLDERS.kpp}
              disabled={disabled}
            />
          </div>
        ) : null}
        {personType === 'legal' ? (
          <div>
            <FieldLabel htmlFor={`${idPrefix}-ogrn`}>ОГРН</FieldLabel>
            <NumericInput
              id={`${idPrefix}-ogrn`}
              maxLength={13}
              value={form?.ogrn || ''}
              onChange={(e) => setField('ogrn', e.target.value)}
              placeholder={CLIENT_PLACEHOLDERS.ogrn}
              disabled={disabled}
            />
          </div>
        ) : null}
        {personType === 'ie' ? (
          <div>
            <FieldLabel htmlFor={`${idPrefix}-ogrn`}>ОГРНИП</FieldLabel>
            <NumericInput
              id={`${idPrefix}-ogrn`}
              maxLength={15}
              value={form?.ogrn || ''}
              onChange={(e) => setField('ogrn', e.target.value)}
              placeholder={CLIENT_PLACEHOLDERS.ogrnip}
              disabled={disabled}
            />
          </div>
        ) : null}
      </div>
      )}
    </div>
  );
}
