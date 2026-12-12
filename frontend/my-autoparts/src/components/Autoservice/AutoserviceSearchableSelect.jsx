import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const defaultInputClass = 'sg-pill-input mt-1';

export default function AutoserviceSearchableSelect({
  value,
  onChange,
  options,
  placeholder = 'Выберите…',
  disabled = false,
  loading = false,
  searching = false,
  emptyMessage = 'Ничего не найдено',
  noResultsMessage = 'Ничего не найдено',
  addOptionLabel = 'Добавить',
  onAddClick,
  className = '',
  inputClassName = defaultInputClass,
  remoteSearch = false,
  onQueryChange,
  onInputChange,
  action,
}) {
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [listPos, setListPos] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const updateListPos = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom;
    const openUp = below < 208 && rect.top > below;
    setListPos({
      left: rect.left,
      width: rect.width,
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
      maxHeight: Math.max(96, Math.min(192, (openUp ? rect.top - 12 : below - 12))),
    });
  }, []);

  useEffect(() => {
    const onDocClick = (e) => {
      if (rootRef.current?.contains(e.target) || listRef.current?.contains(e.target)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!open) {
      setListPos(null);
      return undefined;
    }
    updateListPos();
    window.addEventListener('scroll', updateListPos, true);
    window.addEventListener('resize', updateListPos);
    return () => {
      window.removeEventListener('scroll', updateListPos, true);
      window.removeEventListener('resize', updateListPos);
    };
  }, [open, updateListPos]);

  const selected = options.find((o) => String(o.value) === String(value));

  const filtered = useMemo(() => {
    if (remoteSearch) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => (o.searchText || o.label).toLowerCase().includes(q));
  }, [options, query, remoteSearch]);

  useEffect(() => {
    if (!remoteSearch || !onQueryChange || !open) return undefined;
    const timer = setTimeout(() => {
      onQueryChange(query);
    }, 220);
    return () => clearTimeout(timer);
  }, [query, remoteSearch, onQueryChange, open]);

  const displayValue = open ? query : selected?.label || '';
  const listEmptyMessage = options.length === 0 ? emptyMessage : noResultsMessage;
  const itemCount = filtered.length + (onAddClick ? 1 : 0);

  useEffect(() => {
    if (!open) {
      setActiveIndex(-1);
      return;
    }
    const el = activeIndex >= 0
      ? listRef.current?.querySelector(`[data-opt-index="${activeIndex}"]`)
      : null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, filtered]);

  const chooseOption = (o) => {
    onChange(String(o.value));
    setOpen(false);
    setQuery('');
    setActiveIndex(-1);
  };

  const chooseAdd = () => {
    setOpen(false);
    setQuery('');
    setActiveIndex(-1);
    onAddClick();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery('');
        setActiveIndex(-1);
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(e.key === 'ArrowDown' ? 0 : Math.max(0, itemCount - 1));
        return;
      }
      if (itemCount === 0) return;
      setActiveIndex((i) => {
        const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
        if (next < 0) return itemCount - 1;
        if (next >= itemCount) return 0;
        return next;
      });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (activeIndex < 0 || activeIndex >= itemCount) return;
      if (activeIndex < filtered.length) {
        chooseOption(filtered[activeIndex]);
      } else {
        chooseAdd();
      }
    }
  };

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <input
        type="text"
        className={action ? `${inputClassName} pr-8` : inputClassName}
        disabled={disabled || loading}
        placeholder={loading ? 'Загрузка…' : placeholder}
        value={displayValue}
        onChange={(e) => {
          setQuery(e.target.value);
          onInputChange?.(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setOpen(true);
          setActiveIndex(-1);
          if (!remoteSearch) {
            setQuery('');
          }
        }}
        onKeyDown={handleKeyDown}
        autoComplete="off"
      />
      {action ? (
        <div className="absolute right-2 top-1/2 -translate-y-1/2">{action}</div>
      ) : null}
      {open && !disabled && !loading && listPos ? createPortal(
        <ul
          ref={listRef}
          aria-busy={searching}
          className="fixed z-[140] overflow-y-auto rounded-sg-lg border border-line bg-surface py-1 shadow-sg-md"
          style={listPos}
        >
          {searching ? (
            <li className="px-4 py-2 text-xs text-ink-muted">Поиск клиентов…</li>
          ) : null}
          {filtered.length === 0 ? (
            <li className="px-4 py-2.5 text-sm text-ink-muted">
              {searching ? 'Введите ещё символы или дождитесь результатов' : listEmptyMessage}
            </li>
          ) : (
            filtered.map((o, idx) => (
              <li key={String(o.value) || '__empty__'} data-opt-index={idx}>
                <button
                  type="button"
                  className={`block w-full min-h-11 px-4 py-2.5 text-left text-sm hover:bg-brand-50 lg:min-h-0 ${
                    String(o.value) === String(value) ? 'bg-brand-50 font-medium text-brand-700' : 'text-ink-soft'
                  } ${idx === activeIndex ? 'bg-brand-50' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => chooseOption(o)}
                >
                  <span className="block font-medium">{o.label}</span>
                  {o.hint ? (
                    <span className="mt-0.5 block text-xs text-brand-600">{o.hint}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
          {onAddClick ? (
            <li className="sticky bottom-0 border-t border-line-soft bg-surface" data-opt-index={filtered.length}>
              <button
                type="button"
                className={`flex w-full min-h-11 items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-brand-600 hover:bg-brand-50 lg:min-h-0 ${
                  activeIndex === filtered.length ? 'bg-brand-50' : ''
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIndex(filtered.length)}
                onClick={chooseAdd}
              >
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                {addOptionLabel}
              </button>
            </li>
          ) : null}
        </ul>,
        document.body,
      ) : null}
    </div>
  );
}
