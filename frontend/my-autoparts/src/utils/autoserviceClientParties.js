import { apiRequest } from './apiClient';
import { innKpp } from './updDocument';

export const PARTY_TYPE_LABELS = {
  legal: 'Юрлицо',
  ie: 'ИП',
};

export function partyTypeLabel(personType) {
  return PARTY_TYPE_LABELS[personType] || 'Юрлицо';
}

export function emptyPartyForm(party = null) {
  return {
    person_type: party?.person_type === 'ie' ? 'ie' : 'legal',
    legal_name: party?.legal_name || '',
    address: party?.address || '',
    inn: party?.inn || '',
    kpp: party?.person_type === 'legal' ? party?.kpp || '' : '',
    ogrn: party?.ogrn || '',
  };
}

export function partyToPayload(form) {
  return {
    person_type: form?.person_type === 'ie' ? 'ie' : 'legal',
    legal_name: String(form?.legal_name || '').trim() || null,
    address: String(form?.address || '').trim() || null,
    inn: String(form?.inn || '').replace(/\D/g, '') || null,
    kpp: form?.person_type === 'ie' ? null : (String(form?.kpp || '').replace(/\D/g, '') || null),
    ogrn: String(form?.ogrn || '').replace(/\D/g, '') || null,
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
  if (party.person_type === 'legal') return legal || String(clientName || '').trim();
  if (legal) return legal;
  const name = String(clientName || '').trim();
  return name ? `ИП ${name}` : '';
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
