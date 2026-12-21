import { describe, expect, it } from "@jest/globals";

import {
  canonicalExpenseArticleName,
  mergeExpenseArticles,
  PINNED_EXPENSE_ARTICLES,
} from "../expenseArticles";
import type { FinanceExpenseArticle } from "../../../api/finance";

function article(id: number, name: string): FinanceExpenseArticle {
  return { id, name } as FinanceExpenseArticle;
}

describe("mergeExpenseArticles", () => {
  it("does not duplicate pinned articles present in the directory", () => {
    // регрессия svg-25: раньше pinned-фильтр сравнивал имя с lower-case
    // и серверные pinned-статьи показывались дважды
    const merged = mergeExpenseArticles([
      article(1, "Прочее"),
      article(2, "Заработная плата"),
      article(3, "Аренда"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Заработная плата",
      "Прочее",
      "Аренда",
    ]);
    expect(merged[0].id).toBe(2);
    expect(merged[1].id).toBe(1);
  });

  it("merges legacy «Зарплата» into pinned «Заработная плата»", () => {
    // svg-30: старая статья справочника считается той же зарплатной —
    // показываем каноническое имя и сохраняем id серверной записи
    const merged = mergeExpenseArticles([
      article(4, "Зарплата"),
      article(5, "Аренда"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Заработная плата",
      "Прочее",
      "Аренда",
    ]);
    expect(merged[0].id).toBe(4);
  });

  it("collapses «Зарплата» and «Заработная плата» into one row", () => {
    const merged = mergeExpenseArticles([
      article(6, "Зарплата"),
      article(7, "Заработная плата"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Заработная плата",
      "Прочее",
    ]);
    expect(merged[0].id).toBe(6);
  });

  it("adds pinned articles even when the directory is empty", () => {
    const merged = mergeExpenseArticles([]);
    expect(merged).toEqual([
      { id: null, name: "Заработная плата" },
      { id: null, name: "Прочее" },
    ]);
  });

  it("shows pinned canonical spelling for case-variant directory names", () => {
    const merged = mergeExpenseArticles([
      article(8, "прочее"),
      article(9, "АРЕНДА"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Заработная плата",
      "Прочее",
      "АРЕНДА",
    ]);
    expect(merged[1].id).toBe(8);
  });

  it("dedups case-variant duplicates from the server list", () => {
    const merged = mergeExpenseArticles([
      article(10, "Аренда"),
      article(11, "аренда"),
    ]);
    expect(merged.map((a) => a.name)).toEqual([
      "Заработная плата",
      "Прочее",
      "Аренда",
    ]);
  });

  it("keeps pinned order regardless of server order", () => {
    const merged = mergeExpenseArticles([
      article(12, "Прочее"),
      article(13, "Заработная плата"),
    ]);
    expect(merged.map((a) => a.name)).toEqual(PINNED_EXPENSE_ARTICLES);
  });
});

describe("canonicalExpenseArticleName", () => {
  it("maps legacy «зарплата» spellings to «Заработная плата»", () => {
    expect(canonicalExpenseArticleName("зарплата")).toBe("Заработная плата");
    expect(canonicalExpenseArticleName("Зарплата")).toBe("Заработная плата");
    expect(canonicalExpenseArticleName("Заработная плата")).toBe(
      "Заработная плата",
    );
  });
  it("leaves other names untouched", () => {
    expect(canonicalExpenseArticleName("Аренда")).toBe("Аренда");
    expect(canonicalExpenseArticleName("  Прочее ")).toBe("Прочее");
    expect(canonicalExpenseArticleName(null)).toBe("");
  });
});
