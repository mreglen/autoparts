import type { FinanceExpenseArticle } from "../../api/finance";

/** Статьи, которые всегда показываем первыми (даже если их нет в справочнике). */
export const PINNED_EXPENSE_ARTICLES = ["Зарплата", "Прочее"];

export interface ExpenseArticleOption {
  id: number | null;
  name: string;
}

/** Список статей для выбора: pinned первыми (с реальным id, если статья есть
 *  в справочнике), затем остальные по одному разу. Серверная unique-настройка
 *  регистрозависима и «Зарплата»/«зарплата» могут сосуществовать — дедуп
 *  делаем по имени в lower-case. */
export function mergeExpenseArticles(
  articles: FinanceExpenseArticle[],
): ExpenseArticleOption[] {
  const byName = new Map<string, FinanceExpenseArticle>();
  for (const a of articles) {
    const key = a.name.trim().toLowerCase();
    if (key && !byName.has(key)) byName.set(key, a);
  }
  const pinnedKeys = new Set(
    PINNED_EXPENSE_ARTICLES.map((n) => n.toLowerCase()),
  );
  const defaults = PINNED_EXPENSE_ARTICLES.map(
    (name) => byName.get(name.toLowerCase()) ?? { id: null, name },
  );
  const rest = articles.filter((a) => {
    const key = a.name.trim().toLowerCase();
    if (pinnedKeys.has(key)) return false;
    // по одному экземпляру имени: первый по порядку сортировки сервера
    return byName.get(key) === a;
  });
  return [...defaults, ...rest];
}
