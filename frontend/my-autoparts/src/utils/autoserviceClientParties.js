import { apiRequest } from './apiClient';
import { innKpp } from './updDocument';

export const PARTY_TYPE_LABELS = {
  individual: 'Физлицо',
  legal: 'Юрлицо',
  ie: 'ИП',
};

export const PARTY_TYPE_ORDER = ['individual', 'legal', 'ie'];

export function partyTypeLabel(personType) {
  return PARTY_TYPE_LABELS[personType] || 'Физлицо';
}

export function normalizePartyType(value) {
  return value === 'legal' || value === 'ie' ? value : 'individual';
}

export function emptyPartyForm(party = null, personType = null) {
  const type = personType || party?.person_type || 'individual';
  return {
    person_type: normalizePartyType(type),
    legal_name: party?.legal_name || '',
    address: party?.address || '',
    inn: party?.inn || '',
    kpp: type === 'legal' ? party?.kpp || '' : '',
    ogrn: type === 'individual' ? '' : party?.ogrn || '',
  };
}

export function partyToPayload(form) {
  const personType = normalizePartyType(form?.person_type);
  return {
    person_type: personType,
    legal_name: String(form?.legal_name || '').trim() || null,
    address: String(form?.address || '').trim() || null,
    inn: String(form?.inn || '').replace(/\D/g, '') || null,
    kpp: personType === 'legal' ? (String(form?.kpp || '').replace(/\D/g, '') || null) : null,
    ogrn: personType === 'individual' ? null : (String(form?.ogrn || '').replace(/\D/g, '') || null),
  };
}

export function partyRequisitesChanged(a, b) {
  const keys = ['person_type', 'legal_name', 'address', 'inn', 'kpp', 'ogrn'];
  return keys.some(
    (key) => String(a?.[key] || '').trim() !== String(b?.[key] || '').trim(),
  );
}

export async function listClientParties(clientId) {
  const data = await apiRequest(`/autoservice/clients/${clientId}/parties`);
  return Array.isArray(data) ? data : [];
}

export async function createClientParty(clientId, form) {
  return apiRequest(`/autoservice/clients/${clientId}/parties`, {
    method: 'POST',
    body: JSON.stringify(partyToPayload(form)),
  });
}

export async function updateClientParty(clientId, partyId, form) {
  return apiRequest(`/autoservice/clients/${clientId}/parties/${partyId}`, {
    method: 'PATCH',
    body: JSON.stringify(partyToPayload(form)),
  });
}

export async function deleteClientParty(clientId, partyId) {
  return apiRequest(`/autoservice/clients/${clientId}/parties/${partyId}`, {
    method: 'DELETE',
  });
}

export function partyBuyerName(party, clientName) {
  if (!party) return '';
  const legal = String(party.legal_name || '').trim();
  const name = String(clientName || '').trim();
  if (party.person_type === 'legal') return legal || name;
  if (party.person_type === 'ie') return legal || (name ? `ИП ${name}` : '');
  return legal || name;
}

export function partyToBuyerFields(party, client) {
  return {
    buyerName: partyBuyerName(party, client?.name),
    buyerAddress: String(party?.address || '').trim(),
    buyerInn: String(party?.inn || '').trim(),
    buyerKpp: party?.person_type === 'legal' ? String(party?.kpp || '').trim() : '',
  };
}

export function partyToSheetBuyerFields(party, client) {
  const buyer = partyToBuyerFields(party, client);
  const buyerInnKppValue = innKpp(buyer.buyerInn, buyer.buyerKpp);
  return {
    buyerName: buyer.buyerName,
    buyerAddress: buyer.buyerAddress,
    buyerInnKpp: buyerInnKppValue,
    receivedEntity: `${buyer.buyerName}${buyerInnKppValue ? `, ИНН ${buyerInnKppValue}` : ''}`,
  };
}

export function partyOptionLabel(party, client) {
  if (!party) return '';
  const name = partyBuyerName(party, client?.name) || '—';
  const inn = String(party.inn || '').replace(/\D/g, '');
  const parts = [partyTypeLabel(party.person_type), name];
  if (inn) parts.push(`ИНН ${inn}`);
  return parts.join(' · ');
}
