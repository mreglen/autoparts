import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, apiRequestFormData, API_BASE, getAuthHeaders } from '../../utils/apiClient';
import { useAuthReady } from '../../hooks/useAuthReady';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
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

const STATUSES = [
  ['pending', 'В ожидании'],
  ['in_progress', 'В работе'],
  ['done', 'Готово'],
  ['cancelled', 'Отменено'],
];
const PRIORITIES = [['low', 'Низкий'], ['medium', 'Средний'], ['high', 'Высокий']];
const PRIORITY_STYLE = { low: 'bg-gray-100 text-gray-500', medium: 'bg-sky-50 text-sky-700', high: 'bg-red-50 text-red-700' };
const PRIORITY_LABEL = Object.fromEntries(PRIORITIES);
const PRIORITY_WEIGHT = { high: 0, medium: 1, low: 2 };
const DUE_FILTERS = [['', 'Все сроки'], ['overdue', 'Просроченные'], ['today', 'На сегодня'], ['week', 'На неделю']];
const emptyForm = { title: '', goals: '', description: '', expected_result: '', status: 'pending', priority: 'medium', due_date: '', tags: '', assignee: '' };
const fmtDate = (v) => v ? new Date(v).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtDue = (v) => v ? new Date(`${v}T00:00:00`).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const fmtSize = (n) => n > 1048576 ? `${(n / 1048576).toFixed(1)} МБ` : `${Math.ceil(n / 1024)} КБ`;
const parseTags = (s) => (s || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);

function CopyButton({ text, label = 'Копировать' }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200" onClick={async () => { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? 'Скопировано' : label}</button>;
}

function Field({ label, children }) {
  return <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</span>{children}</label>;
}

function TaskModal({ task, onClose, onSaved, onDeleted, onError }) {
  const isNew = !task?.id;
  const [form, setForm] = useState(() => task ? {
    title: task.title, goals: task.goals, description: task.description, expected_result: task.expected_result,
    status: task.status, priority: task.priority || 'medium', due_date: task.due_date || '',
    tags: (task.tags || []).join(', '), assignee: task.assignee_label || '',
  } : emptyForm);
  const [busy, setBusy] = useState(false);
  const [mcpUsers, setMcpUsers] = useState([]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const valid = form.title.trim() && form.goals.trim() && form.description.trim() && form.expected_result.trim();

  useEffect(() => {
    apiRequest('/admin/mcp/users').then(setMcpUsers).catch(() => {});
  }, []);

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const tags = parseTags(form.tags);
    const body = {
      title: form.title, goals: form.goals, description: form.description,
      expected_result: form.expected_result, status: form.status, priority: form.priority,
      due_date: form.due_date || null, tags, assignee: form.assignee.trim() || '',
    };
    if (isNew) {
      Object.keys(body).forEach((k) => { if (body[k] === null || body[k] === '' || (k === 'tags' && !tags.length)) delete body[k]; });
    }
    try {
      const data = await apiRequest(isNew ? '/admin/mcp/tasks' : `/admin/mcp/tasks/${task.id}`, { method: isNew ? 'POST' : 'PATCH', body: JSON.stringify(body) });
      onSaved(data);
    } catch (e) { onError(e.message); } finally { setBusy(false); }
  };
  const upload = async (file) => {
    if (!file || isNew) return;
    const fd = new FormData();
    fd.append('file', file);
    setBusy(true);
    try {
      await apiRequestFormData(`/admin/mcp/tasks/${task.id}/attachments`, fd, { timeoutMs: 10 * 60 * 1000 });
      const fresh = await apiRequest(`/admin/mcp/tasks/${task.id}`);
      onSaved(fresh, true);
    } catch (e) { onError(e.message); } finally { setBusy(false); }
  };
  const download = async (a) => {
    const res = await fetch(`${API_BASE}/admin/mcp/attachments/${a.id}/download`, { headers: getAuthHeaders(), credentials: 'include' });
    if (!res.ok) return onError('Не удалось скачать вложение');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = a.original_filename; link.click();
    URL.revokeObjectURL(url);
  };
  const removeAttachment = async (a) => {
    if (!window.confirm(`Удалить вложение ${a.original_filename}?`)) return;
    try {
      await apiRequest(`/admin/mcp/attachments/${a.id}`, { method: 'DELETE' });
      const fresh = await apiRequest(`/admin/mcp/tasks/${task.id}`);
      onSaved(fresh, true);
    } catch (e) { onError(e.message); }
  };
  const removeTask = async () => {
    if (!window.confirm(`Удалить задачу ${task.id}?`)) return;
    try { await apiRequest(`/admin/mcp/tasks/${task.id}`, { method: 'DELETE' }); onDeleted(task.id); } catch (e) { onError(e.message); }
  };

  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
    <div className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div><h2 className="text-lg font-bold text-gray-900">{isNew ? 'Новая задача' : `${task.id} · редактирование`}</h2>{!isNew && <p className="text-xs text-gray-500">Создал: {task.created_by_label} · {fmtDate(task.created_at)}</p>}</div>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100">✕</button>
      </div>
      <div className="grid gap-3">
        <Field label="Название *"><input className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Цели *"><textarea className="min-h-20 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.goals} onChange={(e) => set('goals', e.target.value)} /></Field>
        <Field label="Описание *"><textarea className="min-h-28 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="Итог / ожидаемый результат *"><textarea className="min-h-20 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.expected_result} onChange={(e) => set('expected_result', e.target.value)} /></Field>
        <Field label="Статус"><select className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.status} onChange={(e) => set('status', e.target.value)}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Приоритет"><select className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.priority} onChange={(e) => set('priority', e.target.value)}>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Дедлайн"><input type="date" className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" value={form.due_date} onChange={(e) => set('due_date', e.target.value)} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Теги (через запятую)"><input className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" placeholder="bug, mobile" value={form.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
          <Field label="Исполнитель"><input list="mcp-assignees" className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" placeholder="Имя или свободный текст" value={form.assignee} onChange={(e) => set('assignee', e.target.value)} /><datalist id="mcp-assignees">{mcpUsers.map((u) => <option key={u.id} value={u.name} />)}</datalist></Field>
        </div>
      </div>
      {!isNew && <div className="mt-5 rounded-xl border border-gray-100 bg-gray-50 p-3">
        <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold text-gray-800">Вложения ({task.attachments?.length || 0})</h3><label className="cursor-pointer rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-100">Прикрепить<input type="file" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label></div>
        {(task.attachments || []).length === 0 ? <p className="text-sm text-gray-500">Нет вложений</p> : <div className="space-y-2">{task.attachments.map((a) => <div key={a.id} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm"><span className="min-w-0 flex-1 truncate">{a.original_filename}</span><span className="text-xs text-gray-500">{fmtSize(a.size_bytes)}</span><button type="button" className="text-indigo-600" onClick={() => download(a)}>скачать</button><button type="button" className="text-red-600" onClick={() => removeAttachment(a)}>удалить</button></div>)}</div>}
      </div>}
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <div>{!isNew && <button type="button" onClick={removeTask} className="rounded-xl bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100">Удалить задачу</button>}</div>
        <div className="flex gap-2"><button type="button" onClick={onClose} className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700">Отмена</button><button type="button" disabled={!valid || busy} onClick={save} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Сохранение…' : 'Сохранить'}</button></div>
      </div>
    </div>
  </div>;
}

const EVENT_STYLES = {
  task_created: 'bg-emerald-50 text-emerald-700',
  task_updated: 'bg-blue-50 text-blue-700',
  job_fetched: 'bg-indigo-50 text-indigo-700',
  error: 'bg-red-50 text-red-700',
};

function AgentEvents({ onError }) {
  const [events, setEvents] = useState([]);
  const load = useCallback(async () => {
    try { const d = await apiRequest('/admin/mcp/agent-events?limit=50'); setEvents(d.events || []); } catch (e) { onError(e.message); }
  }, [onError]);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  return <section className="mt-8 rounded-2xl border border-gray-200 bg-white p-4">
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-bold text-gray-900">События агента</h2>
      <button type="button" onClick={load} className="rounded-lg bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200">Обновить</button>
    </div>
    {events.length === 0 ? <p className="py-8 text-center text-sm text-gray-500">Событий пока нет</p> :
      <div className="mt-3 space-y-1.5">{events.map((ev) => <div key={ev.id} className="flex flex-wrap items-baseline gap-x-3 rounded-lg bg-gray-50 px-3 py-2 text-sm">
        <span className="text-xs text-gray-400">{fmtDate(ev.created_at)}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${EVENT_STYLES[ev.kind] || 'bg-gray-100 text-gray-600'}`}>{ev.kind}</span>
        <span className="min-w-0 flex-1 text-gray-800">{ev.message}</span>
        {ev.task_id && <span className="font-mono text-xs font-semibold text-indigo-600">{ev.task_id}</span>}
        {ev.mcp_user_name && <span className="text-xs text-gray-400">{ev.mcp_user_name}</span>}
      </div>)}</div>}
  </section>;
}

function McpUsers({ onError }) {
  const [users, setUsers] = useState([]);
  const [name, setName] = useState('');
  const [secret, setSecret] = useState(null);
  const load = useCallback(async () => {
    try { setUsers(await apiRequest('/admin/mcp/users')); } catch (e) { onError(e.message); }
  }, [onError]);
  useEffect(() => { load(); }, [load]);
  const create = async () => {
    if (!name.trim()) return;
    try {
      const data = await apiRequest('/admin/mcp/users', { method: 'POST', body: JSON.stringify({ name }) });
      setSecret(data); setName(''); load();
    } catch (e) { onError(e.message); }
  };
  const patch = async (u, body) => {
    try { await apiRequest(`/admin/mcp/users/${u.id}`, { method: 'PATCH', body: JSON.stringify(body) }); load(); } catch (e) { onError(e.message); }
  };
  const rotate = async (u) => {
    if (!window.confirm(`Перевыпустить токен для ${u.name}? Старый перестанет работать.`)) return;
    try { setSecret(await apiRequest(`/admin/mcp/users/${u.id}/rotate-token`, { method: 'POST' })); load(); } catch (e) { onError(e.message); }
  };
  const actions = (u) => <>
    <button type="button" className="mr-3 text-indigo-600" onClick={() => rotate(u)}>перевыпустить</button>
    <button type="button" className="text-red-600" onClick={() => patch(u, { is_active: !u.is_active })}>{u.is_active ? 'отключить' : 'включить'}</button>
  </>;

  return <section className="mt-8 rounded-2xl border border-gray-200 bg-white p-4">
    <h2 className="text-lg font-bold text-gray-900">MCP пользователи</h2>
    <div className="mt-3 flex gap-2"><input className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm" placeholder="Имя, например devin-work" value={name} onChange={(e) => setName(e.target.value)} /><button type="button" onClick={create} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Создать</button></div>
    {secret && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><div className="mb-2 text-sm font-semibold text-amber-900">Токен показан только один раз. Сохраните его в локальном конфиге IDE, не коммитьте.</div><div className="flex items-center gap-2"><code className="min-w-0 flex-1 overflow-x-auto rounded bg-white px-2 py-1 text-xs">{secret.token}</code><CopyButton text={secret.token} label="Копировать токен" /></div><pre className="mt-2 overflow-x-auto rounded bg-gray-900 p-3 text-xs text-gray-100">{secret.config_snippet}</pre><CopyButton text={secret.config_snippet} label="Копировать конфиг" /></div>}
    {users.length === 0 ? <p className="py-8 text-center text-sm text-gray-500">MCP-пользователей пока нет</p> : <>
      <div className={`${autoserviceListTableWrapClass} mt-4 overflow-x-auto`}>
        <table className={autoserviceListTableClass}>
          <thead><tr className={autoserviceListTheadRowClass}>
            <th className={autoserviceListThClass}>Имя</th><th className={`w-36 ${autoserviceListThClass}`}>Токен</th><th className={`w-24 ${autoserviceListThClass}`}>Статус</th><th className={`w-32 ${autoserviceListThClass}`}>Использован</th><th className={`w-44 ${autoserviceListThClass} text-right`}>Действия</th>
          </tr></thead>
          <tbody className={autoserviceListTbodyClass}>{users.map((u) => <tr key={u.id} className={autoserviceListTrClass}>
            <td className={`${autoserviceListTdClass} font-medium`}>{u.name}</td><td className={`${autoserviceListTdClass} font-mono text-xs`}>{u.token_prefix}…</td><td className={autoserviceListTdClass}>{u.is_active ? 'активен' : 'отключён'}</td><td className={autoserviceListTdClass}>{fmtDate(u.last_used_at)}</td><td className={`${autoserviceListTdClass} text-right`}>{actions(u)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className={`${autoserviceListMobileWrapClass} mt-4 space-y-2`}>{users.map((u) => <article key={u.id} className="rounded-xl border border-gray-200 p-3 text-sm">
        <div className="flex items-start justify-between gap-2"><div><div className="font-semibold text-gray-900">{u.name}</div><div className="font-mono text-xs text-gray-500">{u.token_prefix}…</div></div><span className="text-xs text-gray-500">{u.is_active ? 'активен' : 'отключён'}</span></div>
        <div className="mt-1 text-xs text-gray-500">Использован: {fmtDate(u.last_used_at)}</div>
        <div className="mt-2 text-right">{actions(u)}</div>
      </article>)}</div>
    </>}
  </section>;
}

export default function AdminMcpPage() {
  const navigate = useNavigate();
  const { user, isReady } = useAuthReady();
  const [data, setData] = useState({ tasks: [], counts: {}, total: 0 });
  const [config, setConfig] = useState(null);
  const [query, setQuery] = useState('');
  const [dueFilter, setDueFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalTask, setModalTask] = useState(null);
  const [dragId, setDragId] = useState(null);

  useEffect(() => {
    if (isReady && !user?.is_admin) navigate('/');
  }, [isReady, user, navigate]);

  const load = useCallback(async (q = query, due = dueFilter, prio = priorityFilter) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (due) params.set('due', due);
      if (prio) params.set('priority', prio);
      const qs = params.toString();
      const [tasks, cfg] = await Promise.all([
        apiRequest(`/admin/mcp/tasks${qs ? `?${qs}` : ''}`),
        apiRequest('/admin/mcp/config'),
      ]);
      setData(tasks); setConfig(cfg); setError('');
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [query, dueFilter, priorityFilter]);

  useEffect(() => { if (isReady && user?.is_admin) load(''); }, [isReady, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const grouped = useMemo(() => {
    const result = Object.fromEntries(STATUSES.map(([s]) => [s, []]));
    (data.tasks || []).forEach((t) => { if (result[t.status]) result[t.status].push(t); });
    const far = '9999-12-31';
    Object.values(result).forEach((list) => list.sort((a, b) =>
      (Number(b.is_overdue) - Number(a.is_overdue)) ||
      (a.due_date || far).localeCompare(b.due_date || far) ||
      (PRIORITY_WEIGHT[a.priority] ?? 1) - (PRIORITY_WEIGHT[b.priority] ?? 1) ||
      String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
    ));
    return result;
  }, [data]);

  const saveStatus = async (task, status) => {
    if (task.status === status) return;
    try {
      await apiRequest(`/admin/mcp/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      load();
    } catch (e) { setError(e.message); }
  };
  const saved = (task, keepModal = false) => {
    if (!keepModal) setModalTask(null);
    else setModalTask(task);
    load();
  };

  if (!isReady) return <AuthLoadingScreen />;
  if (!user?.is_admin) return null;

  return <div className="mx-auto w-full max-w-7xl px-3 py-5 sm:px-5">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">MCP задачи</h1>
        <p className="mt-1 text-sm text-gray-500">Общая доска задач svoygarage для админки и AI IDE</p>
        {config && <div className="mt-2 flex max-w-full items-center gap-2 rounded-xl bg-gray-50 px-3 py-2"><code className="min-w-0 overflow-x-auto text-xs text-gray-700">{config.mcp_url}</code><CopyButton text={config.mcp_url} label="URL" /></div>}
      </div>
      <button type="button" onClick={() => setModalTask({})} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Новая задача</button>
    </div>
    {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
    <form className="mb-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); load(query); }}>
      <input className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm" placeholder="Поиск по задачам и тегам" value={query} onChange={(e) => setQuery(e.target.value)} />
      <select className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm" value={dueFilter} onChange={(e) => { setDueFilter(e.target.value); load(query, e.target.value, priorityFilter); }}>{DUE_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <select className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm" value={priorityFilter} onChange={(e) => { setPriorityFilter(e.target.value); load(query, dueFilter, e.target.value); }}><option value="">Любой приоритет</option>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <button className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700" type="submit">Найти</button>
    </form>
    {loading ? <div className="py-16 text-center text-sm text-gray-500">Загрузка…</div> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {STATUSES.map(([status, label]) => <section key={status} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const task = data.tasks.find((x) => x.id === dragId); if (task) saveStatus(task, status); }} className="min-h-40 rounded-2xl border border-gray-200 bg-gray-50 p-3">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold text-gray-800">{label}</h2><span className="rounded-full bg-white px-2 py-0.5 text-xs text-gray-500">{data.counts?.[status] || 0}</span></div>
        <div className="space-y-2">
          {(grouped[status] || []).map((task) => <article key={task.id} draggable onDragStart={() => setDragId(task.id)} onClick={() => setModalTask(task)} className={`cursor-pointer rounded-xl border bg-white p-3 shadow-sm transition hover:border-indigo-200 hover:shadow ${task.is_overdue ? 'border-red-300' : 'border-gray-200'}`}>
            <div className="mb-1 flex items-center justify-between gap-2"><span className="font-mono text-xs font-semibold text-indigo-600">{task.id}</span><span className="text-xs text-gray-400">{fmtDate(task.updated_at)}</span></div>
            <h3 className="line-clamp-2 text-sm font-semibold text-gray-900">{task.title}</h3>
            <p className="mt-1 line-clamp-2 text-xs text-gray-500">{task.expected_result}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${PRIORITY_STYLE[task.priority] || PRIORITY_STYLE.medium}`}>{PRIORITY_LABEL[task.priority] || 'Средний'}</span>
              {task.due_date && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${task.is_overdue ? 'bg-red-100 text-red-700' : 'bg-amber-50 text-amber-700'}`}>Срок: {fmtDue(task.due_date)}{task.is_overdue ? ' · просрочено' : ''}</span>}
              {task.assignee_label && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700">{task.assignee_label}</span>}
              {(task.tags || []).map((t) => <span key={t} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">#{t}</span>)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-gray-500"><span>{task.created_by_label}</span><span>Вложений: {task.attachment_count ?? task.attachments?.length ?? 0}</span></div>
            <select onClick={(e) => e.stopPropagation()} value={task.status} onChange={(e) => saveStatus(task, e.target.value)} className="mt-2 w-full rounded-lg border border-gray-100 bg-gray-50 px-2 py-1 text-xs md:hidden">{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </article>)}
          {(grouped[status] || []).length === 0 && <div className="rounded-xl border border-dashed border-gray-200 px-3 py-8 text-center text-xs text-gray-400">Нет задач</div>}
        </div>
      </section>)}
    </div>}
    <AgentEvents onError={setError} />
    <McpUsers onError={setError} />
    {modalTask && <TaskModal task={modalTask.id ? modalTask : null} onClose={() => setModalTask(null)} onSaved={saved} onDeleted={() => { setModalTask(null); load(); }} onError={setError} />}
  </div>;
}
