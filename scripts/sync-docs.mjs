// Копирует готовую сборку из dist/ в docs/ для публикации на GitHub Pages
// через ветку main / папку /docs (Settings → Pages → Deploy from a branch).
// Запуск: npm run build:docs
import { cpSync, existsSync, rmSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const docs = resolve(root, "docs");

if (!existsSync(resolve(dist, "index.html"))) {
  console.error("dist/index.html не найден — сначала выполните npm run build");
  process.exit(1);
}

rmSync(docs, { recursive: true, force: true });
mkdirSync(docs, { recursive: true });
cpSync(dist, docs, { recursive: true });
console.log("Готово: dist/ скопирован в docs/ — загрузите папку docs в репозиторий.");
