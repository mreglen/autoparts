import { Skeleton } from './UI';

/**
 * Стабильный каркас страницы на время подгрузки lazy-чанка.
 * Геометрия повторяет типичную страницу (заголовок, панель, строки),
 * чтобы контент не «прыгал» при появлении. Заполняет доступную ширину —
 * контейнер уже задан layout'ом.
 */
export default function RouteFallback() {
  return (
    <div
      className="w-full py-4"
      role="status"
      aria-live="polite"
      aria-label="Загрузка страницы"
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <div>
          <Skeleton className="h-7 w-48 max-w-full sm:h-8 sm:w-64" />
          <Skeleton className="mt-2 h-4 w-32 sm:w-44" />
        </div>
        <Skeleton className="hidden h-10 w-36 shrink-0 rounded-lg sm:block" />
      </div>
      <div className="mb-4 flex gap-2">
        <Skeleton className="h-10 w-40 rounded-full" />
        <Skeleton className="h-10 w-24 rounded-full" />
        <Skeleton className="hidden h-10 w-24 rounded-full sm:block" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
      <span className="sr-only">Загрузка…</span>
    </div>
  );
}
