// Разовая миграция: Text/TextInput из "react-native" -> AppText/AppTextInput
// (Golos Text). Запуск: node scripts/codemod-apptext.mjs [--check]
// Покрывает mobile/app/src, mobile/app/App.tsx, mobile/app/shared, mobile/seller/src, mobile/seller/App.tsx.
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MOBILE = path.resolve(ROOT, "..");
const CHECK = process.argv.includes("--check");

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      yield* walk(p);
    } else if (/\.(ts|tsx)$/.test(name)) yield p;
  }
}

const files = [
  ...walk(path.join(ROOT, "src")),
  ...walk(path.join(ROOT, "shared")),
  ...walk(path.join(MOBILE, "seller", "src")),
  path.join(ROOT, "App.tsx"),
  path.join(ROOT, "index.ts"),
  path.join(MOBILE, "seller", "App.tsx"),
  path.join(MOBILE, "seller", "index.ts"),
].filter((f) => {
  try {
    return statSync(f).isFile();
  } catch {
    return false;
  }
});

// Путь до UI-модуля с AppText для каждого файла.
function uiImportPath(file) {
  const shared = path.join(MOBILE, "app", "shared");
  if (file.startsWith(shared)) {
    // Внутри shared — относительный путь до components/ui
    let rel = path
      .relative(path.dirname(file), path.join(shared, "components", "ui", "index"))
      .replace(/\\/g, "/");
    if (!rel.startsWith(".")) rel = "./" + rel;
    return rel;
  }
  return "@sg/shared/components/ui";
}

// Парсит именованные импорты из "react-native".
function parseRNImport(src) {
  const re = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']react-native["'];?/g;
  const matches = [...src.matchAll(re)];
  if (!matches.length) return null;
  const m = matches[0];
  const inner = m[1];
  const specifiers = inner
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const wanted = { Text: null, TextInput: null };
  const keep = [];
  for (const spec of specifiers) {
    if (spec.startsWith("type ")) {
      keep.push(spec);
      continue;
    }
    const asMatch = /^([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/.exec(spec);
    if (!asMatch) {
      keep.push(spec);
      continue;
    }
    const [, imported, alias] = asMatch;
    if (imported === "Text" || imported === "TextInput") {
      wanted[imported] = alias ?? imported;
    } else {
      keep.push(spec);
    }
  }
  return { match: m, specifiers, keep, wanted };
}

let changed = 0;
const skippedFiles = [];
for (const file of files) {
  if (file.endsWith(path.join("components", "ui", "AppText.tsx"))) continue;
  const src = readFileSync(file, "utf8");
  const parsed = parseRNImport(src);
  if (!parsed) continue;
  const { Text: textAlias, TextInput: inputAlias } = parsed.wanted;
  if (!textAlias && !inputAlias) continue;

  // Проверяем, не импортируется ли уже AppText/AppTextInput.
  const needed = [];
  if (textAlias) needed.push({ from: "AppText", alias: textAlias });
  if (inputAlias) needed.push({ from: "AppTextInput", alias: inputAlias });

  const uiPath = uiImportPath(file);
  const alreadyImported = new Set(
    [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][^"']*components\/ui["']/g)]
      .flatMap((mm) => mm[1].split(","))
      .map((s) => s.trim().split(/\s+as\s+/)[0]),
  );

  let next = src;
  // Заменяем react-native import: убираем Text/TextInput.
  const inner = parsed.keep.join(", ");
  const replacement = parsed.keep.length
    ? `import { ${inner} } from "react-native";`
    : "";
  next = next.slice(0, parsed.match.index) + replacement + next.slice(parsed.match.index + parsed.match[0].length);

  // Добавляем импорт AppText-алиасов.
  const toAdd = needed
    .filter((n) => !alreadyImported.has(n.from))
    .map((n) => (n.alias === n.from ? n.from : `${n.from} as ${n.alias}`));
  if (toAdd.length) {
    // Вставляем после последнего import-а.
    const importRe = /import[^\n]*\n/g;
    let lastImportEnd = 0;
    let mm;
    while ((mm = importRe.exec(next)) !== null) {
      lastImportEnd = mm.index + mm[0].length;
    }
    const addLine = `import { ${toAdd.join(", ")} } from "${uiPath}";\n`;
    next = next.slice(0, lastImportEnd) + addLine + next.slice(lastImportEnd);
  }

  if (next === src) {
    skippedFiles.push(file);
    continue;
  }
  changed++;
  if (!CHECK) writeFileSync(file, next);
}

console.log(`${CHECK ? "[check] " : ""}updated ${changed} files`);
if (skippedFiles.length) {
  console.log(`skipped (no changes): ${skippedFiles.length}`);
}
