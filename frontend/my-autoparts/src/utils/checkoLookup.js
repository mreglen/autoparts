import { apiRequest } from './apiClient';

export async function lookupRequisitesByInn(inn) {
  const digits = String(inn || '').replace(/\D/g, '');
  if (digits.length !== 10 && digits.length !== 12) {
    throw new Error('ИНН должен содержать 10 или 12 цифр');
  }
  const data = await apiRequest(`/checko/company-by-inn?inn=${digits}`);
  if (!data?.found) {
    throw new Error('Организация с таким ИНН не найдена');
  }
  return data;
}
