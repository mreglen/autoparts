import { EVAK_CATEGORY_LABELS, EVAK_RIDE_STATUS_LABELS } from '../../utils/evakApiClient';

export const evakCardClass = 'rounded-2xl border border-line bg-white shadow-sm';

export const evakTableClass = 'min-w-full table-fixed divide-y divide-line text-xs';
export const evakTheadClass = 'text-left text-xs font-semibold uppercase tracking-wide text-ink-muted';
export const evakThClass = 'py-2 pr-3';
export const evakTbodyClass = 'divide-y divide-line-soft';
export const evakTrClass = 'transition-colors hover:bg-surface-muted/70';
export const evakTdClass = 'py-2.5 pr-3 align-middle';

export const evakInputClass =
    'w-full rounded-[10px] border border-line bg-white px-3.5 py-2.5 text-[13px] text-ink outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
export const evakLabelClass = 'mb-1 block text-xs font-medium text-ink-soft';
export const evakPrimaryButtonClass =
    'inline-flex items-center justify-center rounded-[10px] bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60';

export const STATUS_STYLES = {
    active: 'bg-brand-50 text-brand-700',
    completed: 'bg-success-50 text-success-700',
    cancelled: 'bg-danger-50 text-danger-700',
};

export function EvakChip({ label, tone }) {
    return (
        <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${tone || 'bg-surface-subtle text-ink-muted'}`}>
            {label}
        </span>
    );
}

export function EvakStatusChip({ status }) {
    return <EvakChip label={EVAK_RIDE_STATUS_LABELS[status] || status} tone={STATUS_STYLES[status]} />;
}

export const evakCategoryLabel = (category) => EVAK_CATEGORY_LABELS[category] || category;

export function EvakEmpty({ text }) {
    return <div className="py-10 text-center text-sm text-ink-faint">{text}</div>;
}
