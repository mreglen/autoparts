import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import NumericInput from '../UI/NumericInput';

const PANEL_WIDTH = 240;
const PANEL_GAP = 8;

const fieldClass =
  'sg-pill-input mt-1 w-full shadow-sg-sm';

function clampPanelLeft(triggerRect) {
  const ideal = triggerRect.right - PANEL_WIDTH;
  return Math.max(PANEL_GAP, Math.min(ideal, window.innerWidth - PANEL_WIDTH - PANEL_GAP));
}

export default function ShopPartMarkupPopover({
  value,
  onApply,
  floorRubles = false,
  title = 'Наценка для клиента, %',
  hint = null,
  onReset = null,
  resetLabel = 'Сбросить',
  readOnly = false,
  buttonText = '%',
}) {
  const [open, setOpen] = useState(false);
  const [percent, setPercent] = useState(String(value ?? 0));
  const [panelStyle, setPanelStyle] = useState({ top: 0, left: 0 });
  const buttonRef = useRef(null);
  const panelRef = useRef(null);

  const updatePanelPosition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPanelStyle({
      top: rect.bottom + PANEL_GAP,
      left: clampPanelLeft(rect),
    });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    setPercent(String(value ?? 0));
    updatePanelPosition();
  }, [open, value, updatePanelPosition]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (
        buttonRef.current?.contains(event.target)
        || panelRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onReposition = () => updatePanelPosition();
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, updatePanelPosition]);

  const handleApply = () => {
    if (readOnly) return;
    const next = Number(percent);
    onApply(Number.isNaN(next) ? 0 : next);
    setOpen(false);
  };

  const handleReset = () => {
    if (readOnly) return;
    onReset?.();
    setOpen(false);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-7 min-w-[2rem] items-center justify-center rounded-full border border-line bg-surface px-2 text-xs font-semibold text-brand-600 transition hover:bg-brand-50"
        aria-label={title}
        title={title}
      >
        {buttonText}
      </button>
      {open
        ? createPortal(
          <div
            ref={panelRef}
            className="fixed z-[1200] w-60 rounded-sg border border-line bg-surface p-3 shadow-sg-md"
            style={panelStyle}
          >
            <p className="text-xs font-semibold text-ink">{title}</p>
            {hint ? (
              <p className="mt-0.5 text-[11px] text-ink-muted">{hint}</p>
            ) : null}
            <NumericInput
              mode="decimal"
              min={0}
              className={`${fieldClass}${readOnly ? ' cursor-not-allowed bg-surface-muted/80 opacity-90' : ''}`}
              value={percent}
              readOnly={readOnly}
              disabled={readOnly}
              onChange={(e) => setPercent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApply();
                if (e.key === 'Escape') setOpen(false);
              }}
              autoFocus
            />
            {floorRubles ? (
              <p className="mt-1 text-[11px] text-ink-muted">цена округляется вниз до рубля</p>
            ) : null}
            <div className="mt-3 flex justify-end gap-2">
              {readOnly ? (
                <button
                  type="button"
                  className="rounded-full px-3 py-1.5 text-xs text-ink-muted hover:bg-surface-muted"
                  onClick={() => setOpen(false)}
                >
                  Закрыть
                </button>
              ) : (
                <>
                  {onReset ? (
                    <button
                      type="button"
                      className="rounded-full px-3 py-1.5 text-xs text-ink-muted hover:bg-surface-muted"
                      onClick={handleReset}
                    >
                      {resetLabel}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="rounded-full px-3 py-1.5 text-xs text-ink-muted hover:bg-surface-muted"
                    onClick={() => setOpen(false)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="rounded-full bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                    onClick={handleApply}
                  >
                    Применить
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body,
        )
        : null}
    </>
  );
}
