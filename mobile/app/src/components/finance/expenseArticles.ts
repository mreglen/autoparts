import type { FinanceExpenseArticle } from "../../api/finance";

/** Статьи, которые всегда показываем первыми (даже если их нет в справочнике). */
export const PINNED_EXPENSE_ARTICLES = ["Заработная плата", "Прочее"];

/** Написания зарплатной статьи: актуальное и легаси «зарплата» — оба → salary. */
export const SALARY_ARTICLE_NAMES = ["зарплата", "заработная плата"];

/** Каноническое отображаемое имя статьи: «Зарплата» → «Заработная плата». */
export function canonicalExpenseArticleName(name?: string | null): string {
  const label = (name ?? "").trim();
  return SALARY_ARTICLE_NAMES.includes(label.toLowerCase())
    ? PINNED_EXPENSE_ARTICLES[0]
    : label;
}

/** Ключ дедупликации: «зарплата» и «заработная плата» — одна статья. */
function articleKey(name: string): string {
  const key = name.trim().toLowerCase();
  return SALARY_ARTICLE_NAMES.includes(key) ? SALARY_ARTICLE_NAMES[1] : key;
}

export interface ExpenseArticleOption {
  id: number | null;
  name: string;
}

/** Список статей для выбора: pinned первыми (с реальным id, если статья есть
 *  в справочнике), затем остальные по одному разу. Серверная unique-настройка
 *  регистрозависима и «Прочее»/«прочее» могут сосуществовать — дедуп
 *  делаем по имени в lower-case, а синонимы зарплаты — по каноническому ключу:
 *  старая «Зарплата» из справочника сливается в pinned «Заработная плата». */
export function mergeExpenseArticles(
  articles: FinanceExpenseArticle[],
): ExpenseArticleOption[] {
  const byName = new Map<string, FinanceExpenseArticle>();
  for (const a of articles) {
    const key = articleKey(a.name);
    if (key && !byName.has(key)) byName.set(key, a);
  }
  const pinnedKeys = new Set(PINNED_EXPENSE_ARTICLES.map(articleKey));
  const defaults = PINNED_EXPENSE_ARTICLES.map((name) => ({
    id: byName.get(articleKey(name))?.id ?? null,
    name,
  }));
  const rest = articles.filter((a) => {
    const key = articleKey(a.name);
    if (pinnedKeys.has(key)) return false;
    // по одному экземпляру имени: первый по порядку сортировки сервера
    return byName.get(key) === a;
  });
  return [...defaults, ...rest];
}
