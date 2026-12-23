import { Scrypt } from "lucia";
import { describe, expect, test } from "vitest";
import { hashPassword, verifyPassword } from "./passwordHash";

// ARC-81 — El cálculo con WebAssembly debe ser intercambiable con el Scrypt de
// Lucia 3.2.2 (el que usa @convex-dev/auth 0.0.94) en las dos direcciones:
// - lo guardado por Lucia lo acepta `verifyPassword` (contraseñas actuales);
// - lo guardado por `hashPassword` lo acepta Lucia (volver al código anterior
//   no deja sin acceso a nadie).
// Funciones puras, sin estado compartido: no hay nada que reponer entre pruebas.

const ASCII = "clave-de-prueba-ascii";
// «ñ», «é», «ú» compuestas (un solo carácter cada una).
const UNICODE = "contraseña-café-ñandú";
// La misma contraseña con «n»/«e»/«u» + acento combinado: NFKC la iguala.
const UNICODE_DECOMPOSED = "contraseña-café-ñandú";
const WRONG = "clave-incorrecta";

// Generados una sola vez con Lucia 3.2.2, desde la raíz del proyecto:
//   node --input-type=module -e 'import { Scrypt } from "lucia";
//     console.log(await new Scrypt().hash("<contraseña>"))'
const LUCIA_VECTORS = [
  {
    password: ASCII,
    hash: "14bf2e2c51f98ba8291d9961503ca6ef:0d75040962e3c82f9466d9e5a9893b8bad9c1b0f119107025ff07f8deaed93fd695c3ba55823f4c2f4b3ad326c6fb0c0aee1ea75ef9976ab05b789dbd379e979",
  },
  {
    password: UNICODE,
    hash: "3d6fb4249c605feffaeba38adf16af9c:1cd89e817d0009c6c52102701a0d23f01a90c461da531c2d373cab76473c9feb0958be8355a8ee2ba05554f30822379006a40d9250880d8fc5daf398d2e95c3f",
  },
];

const lucia = new Scrypt();

describe("compatibilidad con Lucia: lo antiguo lo lee el nuevo", () => {
  for (const { password, hash } of LUCIA_VECTORS) {
    test(`vector fijo (${password === ASCII ? "ASCII" : "Unicode"})`, async () => {
      expect(await verifyPassword(password, hash)).toBe(true);
      expect(await verifyPassword(WRONG, hash)).toBe(false);
    });
  }

  test("hash de Lucia generado ahora (Unicode, otra forma, incorrecta)", async () => {
    const hash = await lucia.hash(UNICODE);
    expect(await verifyPassword(UNICODE, hash)).toBe(true);
    expect(await verifyPassword(UNICODE_DECOMPOSED, hash)).toBe(true);
    expect(await verifyPassword(WRONG, hash)).toBe(false);
  });
});

describe("compatibilidad con Lucia: lo nuevo lo lee el antiguo (rollback)", () => {
  test("ASCII", async () => {
    const hash = await hashPassword(ASCII);
    expect(await lucia.verify(hash, ASCII)).toBe(true);
    expect(await lucia.verify(hash, WRONG)).toBe(false);
  });

  test("Unicode, también escrita en otra forma", async () => {
    const hash = await hashPassword(UNICODE);
    expect(await lucia.verify(hash, UNICODE)).toBe(true);
    expect(await lucia.verify(hash, UNICODE_DECOMPOSED)).toBe(true);
    expect(await lucia.verify(hash, WRONG)).toBe(false);
  });
});

describe("hashPassword / verifyPassword", () => {
  test("ida y vuelta, con el formato de Lucia y salt aleatorio", async () => {
    const first = await hashPassword(ASCII);
    const second = await hashPassword(ASCII);
    expect(first).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(second).not.toBe(first);
    expect(await verifyPassword(ASCII, first)).toBe(true);
    expect(await verifyPassword(WRONG, first)).toBe(false);
  });

  test("NFKC: guardada compuesta, escrita con acento combinado", async () => {
    const hash = await hashPassword(UNICODE);
    expect(await verifyPassword(UNICODE_DECOMPOSED, hash)).toBe(true);
  });

  test("hashes mal formados: false, sin lanzar", async () => {
    const [salt, key] = LUCIA_VECTORS[0].hash.split(":");
    const malformed = [
      "",
      salt + key,
      `x:${salt}:${key}`,
      `${salt}:${key}:extra`,
      `:${key}`,
      `${salt}:`,
      `zz${salt.slice(2)}:${key}`,
      `${salt}:zz${key.slice(2)}`,
      `${salt}:${key.slice(1)}`,
      `${salt}:${key.slice(0, 64)}`,
      `${salt}:${key}00`,
    ];
    for (const hash of malformed) {
      await expect(verifyPassword(ASCII, hash), hash).resolves.toBe(false);
    }
  });
});
