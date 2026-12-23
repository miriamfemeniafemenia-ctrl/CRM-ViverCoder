import { scrypt } from "hash-wasm";

// ARC-81 — Cálculo de las contraseñas (Scrypt) con WebAssembly.
//
// Por qué: @convex-dev/auth 0.0.94 comprueba la contraseña con `Scrypt` de
// `lucia` (JavaScript puro) DENTRO de una mutation (`auth:store`,
// `retrieveAccountWithCredentials`), que Convex corta al pasar de 1 s. Desde
// diciembre de 2026 eso se agota en producción («Function execution timed out»):
// hipótesis, el runtime nuevo de Convex ejecuta el JavaScript puro mucho más
// lento (convex-auth #1022; arreglo propuesto en #1026, sin publicar). Aquí se
// hace el MISMO cálculo con `hash-wasm` y se conecta en convex/auth.ts con la
// opción `crypto` del provider Password.
//
// Compatibilidad, en las dos direcciones (convex/lib/passwordHash.test.ts):
// - acepta los hashes ya guardados por Lucia;
// - Lucia acepta los hashes de aquí, así que volver al código anterior no deja
//   sin acceso a nadie.
// Por eso, NO cambiar ninguno de estos detalles: los parámetros (N, r, p,
// longitud), la normalización NFKC, ni que el salt se use como TEXTO hex (no
// los bytes decodificados). Cambiar cualquiera rompe las contraseñas guardadas.
//
// Intentos agotados por tiempo: `recordFailedSignIn` se escribe dentro de la
// misma mutation que se corta, que se deshace entera; por eso esos intentos no
// cuentan como contraseña incorrecta. Esto se refiere solo al timeout.
//
// Retirar este archivo cuando @convex-dev/auth incluya el arreglo.

const COST_FACTOR = 16384; // N
const BLOCK_SIZE = 16; // r
const PARALLELISM = 1; // p
const KEY_LENGTH = 64; // bytes
const SALT_BYTES = 16;

const encoder = new TextEncoder();

async function deriveKey(password: string, saltHex: string) {
  return await scrypt({
    password: encoder.encode(password.normalize("NFKC")),
    salt: encoder.encode(saltHex),
    costFactor: COST_FACTOR,
    blockSize: BLOCK_SIZE,
    parallelism: PARALLELISM,
    hashLength: KEY_LENGTH,
    outputType: "binary",
  });
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// `null` si no es hexadecimal válido (longitud impar o caracteres no hex).
function fromHex(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

// Compara sin salir antes al encontrar la primera diferencia. Con longitudes
// distintas devuelve `false` directamente (la longitud no es secreta: siempre
// son 64 bytes). No se afirma un tiempo constante garantizado: el motor de
// JavaScript no lo asegura.
function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// Mismo formato que `Scrypt.hash` de Lucia: `${salt hex}:${clave hex}`.
export async function hashPassword(password: string): Promise<string> {
  const saltHex = toHex(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));
  const key = await deriveKey(password, saltHex);
  return `${saltHex}:${toHex(key)}`;
}

// `false` (sin lanzar) si el hash está mal formado o la contraseña no coincide.
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const parts = hash.split(":");
  if (parts.length !== 2) return false;
  const [saltHex, keyHex] = parts;
  const expected = fromHex(keyHex);
  if (saltHex === "" || fromHex(saltHex) === null) return false;
  if (expected === null || expected.length !== KEY_LENGTH) return false;
  return sameBytes(await deriveKey(password, saltHex), expected);
}
