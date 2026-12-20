import { describe, expect, it } from "@jest/globals";

import {
  mergeExpenseArticles,
  PINNED_EXPENSE_ARTICLES,
} from "../expenseArticles";
import type { FinanceExpenseArticle } from "../../../api/finance";

function article(id: number, name: string): FinanceExpenseArticle {
  return { id, name } as FinanceExpenseArticle;
}

describe("mergeExpenseArticles", () => {
  it("does not duplicate pinned articles present in the directory", () => {
    // регрессия svg-25: раньше pinned-фильтр сравнивал "Зарплата" с lower-case
    // и серверные Зарплата/Прочее показывались дважды
    const merged = mergeExpenseArticles([
      article(1, "Зарплата"),
      article(2, "Прочее"),
      article(3, "Аренда"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Зарплата",
      "Прочее",
      "Аренда",
    ]);
    expect(merged[0].id).toBe(1);
    expect(merged[1].id).toBe(2);
  });

  it("adds pinned articles even when the directory is empty", () => {
    const merged = mergeExpenseArticles([]);
    expect(merged).toEqual([
      { id: null, name: "Зарплата" },
      { id: null, name: "Прочее" },
    ]);
  });

  it("matches pinned articles case-insensitively, keeping server spelling", () => {
    const merged = mergeExpenseArticles([
      article(5, "зарплата"),
      article(6, "АРЕНДА"),
    ]);
    expect(merged.map((a) => a.name)).toEqual(["зарплата", "Прочее", "АРЕНДА"]);
    expect(merged[0].id).toBe(5);
  });

  it("dedups case-variant duplicates from the server list", () => {
    const merged = mergeExpenseArticles([
      article(7, "Аренда"),
      article(8, "аренда"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Зарплата",
      "Прочее",
      "Аренда",
    ]);
  });

  it("keeps pinned order regardless of server order", () => {
    const merged = mergeExpenseArticles([
      article(9, "Прочее"),
      article(10, "Зарплата"),
    ]);
    expect(merged.map((a) => a.name)).toEqual(PINNED_EXPENSE_ARTICLES);
  });
});
