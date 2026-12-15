// @vitest-environment node
// Tokens de diseño (ARC-80). Tailwind no avisa de una clase que no genera ni el
// navegador de una variable CSS sin definir: los botones azules salían con el
// texto oscuro por `text-on-brand` (la utilidad es `text-text-on-brand`) y las
// insignias sin su letra por `var(--text-micro)`, que no existía.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";

const SRC = join(process.cwd(), "src");
const GLOBALS = join(SRC, "app", "globals.css");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const sources = sourceFiles(SRC).map((path) => ({
  file: relative(process.cwd(), path),
  text: readFileSync(path, "utf8"),
}));

// La clase como token exacto: ni letra, dígito, `_` ni `-` justo antes o
// después. Así no coincide dentro de `text-text-on-brand` (con `\b` sí, porque
// `-` crea un límite de palabra), pero sí en `hover:text-on-brand`.
const BARE_ON_BRAND = /(?<![\w-])text-on-brand(?![\w-])/g;

describe("tokens de diseño (ARC-80)", () => {
  test("el patrón reconoce la clase exacta y no la correcta", () => {
    const matches = (s: string) => s.match(BARE_ON_BRAND)?.length ?? 0;
    expect(matches('className="bg-primary-500 text-on-brand flex"')).toBe(1);
    expect(matches("`hover:text-on-brand`")).toBe(1);
    expect(matches('className="bg-primary-500 text-text-on-brand flex"')).toBe(0);
    expect(matches("--color-text-on-brand: white;")).toBe(0);
  });

  test("ningún archivo usa la clase inexistente `text-on-brand`", () => {
    const found = sources.flatMap(({ file, text }) =>
      text
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => new RegExp(BARE_ON_BRAND).test(line))
        .map(({ i }) => `${file}:${i + 1}`),
    );
    expect(found).toEqual([]);
  });

  test("toda variable CSS usada con var(--…) está definida en globals.css", () => {
    const css = readFileSync(GLOBALS, "utf8");
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const missing = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/var\((--[\w-]+)/g)]
        .map((m) => m[1])
        .filter((name) => !defined.has(name))
        .map((name) => `${file}: ${name}`),
    );
    expect(missing).toEqual([]);
  });
});
