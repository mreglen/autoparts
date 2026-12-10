import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../utils/apiClient';
import Toast from '../../components/UI/Toast';
import {
  autoserviceListMobileWrapClass,
  autoserviceListTableClass,
  autoserviceListTableWrapClass,
  autoserviceListTbodyClass,
  autoserviceListTdClass,
  autoserviceListThClass,
  autoserviceListTheadRowClass,
  autoserviceListTrClass,
} from '../../utils/warehouseListUi';

function employeeDisplayName(row) {
  const parts = [row.last_name, row.first_name, row.patronymic].filter(Boolean);
  return parts.join(' ').trim() || row.email || `#${row.id}`;
}

function CabinetToggle({ checked, disabled, onChange, label }) {
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs text-gray-700">
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

export default function AdminOrgStaffCabinetsSection() {
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    const data = await apiRequest('/admin/main-org-employees');
    setEmployees(Array.isArray(data) ? data : []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadData();
      } catch (e) {
        if (!cancelled) setError(e?.detail || e?.message || 'Не удалось загрузить сотрудников');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const updateCabinet = async (row, field, enabled) => {
    setSavingId(row.id);
    setError('');
    setNotice('');
    try {
      const updated = await apiRequest(`/admin/main-org-employees/${row.id}/cabinets`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: enabled }),
      });
      setEmployees((prev) => prev.map((item) => (item.id === row.id ? { ...item, ...updated } : item)));
      const cabinetLabel = field === 'cabinet_seller_enabled' ? 'Продавец' : 'Автосервис';
      setNotice(
        `${cabinetLabel}: доступ ${enabled ? 'выдан' : 'отозван'} — ${employeeDisplayName(row)}`,
      );
    } catch (e) {
      setError(e?.detail || e?.message || 'Ошибка обновления кабинетов');
    } finally {
      setSavingId(null);
    }
  };

  const renderToggles = (row) => (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <CabinetToggle
        checked={Boolean(row.cabinet_seller_enabled)}
        disabled={savingId === row.id}
        onChange={(enabled) => updateCabinet(row, 'cabinet_seller_enabled', enabled)}
        label="Продавец"
      />
      <CabinetToggle
        checked={Boolean(row.cabinet_autoservice_enabled)}
        disabled={savingId === row.id}
        onChange={(enabled) => updateCabinet(row, 'cabinet_autoservice_enabled', enabled)}
        label="Автосервис"
      />
    </div>
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
      <Toast message={error} variant="error" onClose={() => setError('')} />
      <Toast message={notice} variant="success" onClose={() => setNotice('')} />

      <h2 className="mb-1 text-lg font-semibold text-gray-900">Кабинеты сотрудников организации</h2>
      <p className="mb-4 text-sm text-gray-500">
        Выдача кабинетов «Продавец» и «Автосервис» сотрудникам главной организации.
        Кабинет «Покупатель» доступен им всегда.
      </p>

      {loading ? (
        <p className="text-sm text-gray-500">Загрузка…</p>
      ) : employees.length === 0 ? (
        <p className="text-sm text-gray-500">Сотрудники главной организации не найдены.</p>
      ) : (
        <>
          <div className={autoserviceListTableWrapClass}>
            <table className={autoserviceListTableClass}>
              <thead>
                <tr className={autoserviceListTheadRowClass}>
                  <th className={autoserviceListThClass}>Сотрудник</th>
                  <th className={autoserviceListThClass}>Контакты</th>
                  <th className={autoserviceListThClass}>Кабинеты</th>
                </tr>
              </thead>
              <tbody className={autoserviceListTbodyClass}>
                {employees.map((row) => (
                  <tr key={row.id} className={autoserviceListTrClass}>
                    <td className={autoserviceListTdClass}>
                      <span className="block max-w-[220px] truncate font-medium text-gray-900">
                        {employeeDisplayName(row)}
                      </span>
                    </td>
                    <td className={autoserviceListTdClass}>
                      <span className="block max-w-[220px] truncate text-gray-600">
                        {row.email || row.phone || '—'}
                      </span>
                    </td>
                    <td className={autoserviceListTdClass}>{renderToggles(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={autoserviceListMobileWrapClass}>
            <ul className="divide-y divide-gray-100">
              {employees.map((row) => (
                <li key={row.id} className="py-3">
                  <p className="truncate text-sm font-medium text-gray-900">
                    {employeeDisplayName(row)}
                  </p>
                  <p className="mb-2 truncate text-xs text-gray-500">{row.email || row.phone || ''}</p>
                  {renderToggles(row)}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
