import { ConvexError, v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import {
  applySaleStatus,
  assertClientReferences,
  CLIENT_ERRORS,
  clientFields,
  insertClient,
  normalizeClientFields,
  normalizePostalCode,
} from "./lib/clientInput";
import { priorityValidator } from "./lib/priority";
import { saleStatusValidator } from "./lib/saleStatus";
import { getTeamUser, requireTeamUser } from "./lib/team";

// D1 — Cliente. Alta (ARC-10/P4, ampliada en ARC-49), edición con control de
// ediciones simultáneas (ARC-11), sugerencias de población por código postal
// (ARC-66) y listado con buscador (ARC-9/P2). La prioridad se elige al crear,
// se cambia al editar (ARC-32) y también desde la ficha P3 con `setPriority`
// (ARC-33). El estado de venta nace «interesado» y se cambia desde P3 con
// `setSaleStatus` (F7/ARC-18); P4 «Editar» no lo toca.
// Las reglas de los campos viven en lib/clientInput.ts (compartidas con el alta
// inline de "Anotar interacción", ARC-72). Acceso: cartera compartida del
// equipo, guards de lib/team.ts como primera sentencia de cada handler.

// Proyección mínima para el selector de cliente de "Anotar interacción"
// (ARC-72): nada de email, DNI, dirección, etc.
const pickerClientValidator = v.object({
  _id: v.id("clients"),
  name: v.string(),
  phone: v.optional(v.string()),
  saleStatus: saleStatusValidator,
});

// Proyección de la lista P2 (ARC-68): solo lo que se pinta en cada fila.
const listClientValidator = v.object({
  _id: v.id("clients"),
  name: v.string(),
  saleStatus: saleStatusValidator,
  priority: priorityValidator,
});

const PICKER_MIN_TERM = 2;
const PICKER_MAX_RESULTS = 10;
const PHONE_SEPARATORS_RE = /[\s\-.()]/g;

// Los argumentos amplían los del alta original de forma retrocompatible: los
// campos que ya existían mantienen nombre, tipo y obligatoriedad.
export const create = mutation({
  args: clientFields,
  handler: async (ctx, args) => {
    await requireTeamUser(ctx);
    return await insertClient(ctx, args);
  },
});

// Edición de cliente (P4 editar, ARC-11). Sustituye TODOS los campos
// editables: el que llega vacío se borra. No toca `saleStatus` ni `createdAt`.
// La prioridad (ARC-32) es obligatoria en el documento: si llega se guarda, y
// si no llega (p. ej. una pestaña con la versión anterior de la app) se
// conserva la actual; nunca se borra.
//
// Control optimista: `expectedVersion` es la versión con la que se abrió el
// formulario (`updatedAt ?? createdAt`). Si ya no coincide, otra persona guardó
// antes y se rechaza en vez de pisar sus cambios. La comprobación y el patch van
// en la misma mutation, así que son atómicos. La versión siempre sube
// (max(ahora, anterior + 1)). Cubre las mutations de la aplicación; las
// escrituras directas siguen el procedimiento del README.
export const update = mutation({
  args: { id: v.id("clients"), expectedVersion: v.number(), ...clientFields },
  handler: async (ctx, args) => {
    await requireTeamUser(ctx);
    const { id, expectedVersion, priority, ...input } = args;
    const client = await ctx.db.get(id);
    if (!client) {
      throw new ConvexError(CLIENT_ERRORS.notFound);
    }
    const currentVersion = client.updatedAt ?? client.createdAt;
    if (expectedVersion !== currentVersion) {
      throw new ConvexError(CLIENT_ERRORS.editConflict);
    }
    const fields = normalizeClientFields(input);
    await assertClientReferences(ctx, fields, id);
    // `patch` con `undefined` borra el campo: así se vacían los que llegan vacíos.
    // La prioridad NO sigue esa regla: sin valor se omite del patch para no
    // borrar un campo obligatorio.
    await ctx.db.patch(id, {
      ...fields,
      ...(priority === undefined ? {} : { priority }),
      updatedAt: Math.max(Date.now(), currentVersion + 1),
    });
  },
});

// Cambio rápido de prioridad desde la ficha P3 (ARC-33). Un solo campo, sin
// `expectedVersion`: el badge muestra el valor en vivo y, si dos personas eligen
// a la vez, gana la última (como cualquier selector rápido). Si el valor no
// cambia no se escribe nada, para no subir la versión sin motivo. Si cambia, la
// versión SÍ sube: así un P4 «Editar» abierto con la prioridad anterior recibe
// el aviso de edición simultánea en vez de devolver el valor antiguo.
export const setPriority = mutation({
  args: { id: v.id("clients"), priority: priorityValidator },
  handler: async (ctx, args) => {
    await requireTeamUser(ctx);
    const client = await ctx.db.get(args.id);
    if (!client) {
      throw new ConvexError(CLIENT_ERRORS.notFound);
    }
    if (client.priority === args.priority) {
      return;
    }
    const currentVersion = client.updatedAt ?? client.createdAt;
    await ctx.db.patch(args.id, {
      priority: args.priority,
      updatedAt: Math.max(Date.now(), currentVersion + 1),
    });
  },
});

// Cambio de estado de venta desde la ficha P3 (F7/ARC-18). Cualquier estado a
// cualquier otro (no es un flujo lineal). Sin `expectedVersion`, como
// `setPriority`: un campo visible en vivo, gana el último. Devuelve el
// resultado real de la mutation (ver `applySaleStatus`): la ficha decide el
// aviso de venta cerrada (ARC-19) con él, nunca con el valor que tenía en
// pantalla.
export const setSaleStatus = mutation({
  args: { id: v.id("clients"), saleStatus: saleStatusValidator },
  returns: v.object({
    changed: v.boolean(),
    previousSaleStatus: saleStatusValidator,
    saleStatus: saleStatusValidator,
  }),
  handler: async (ctx, args) => {
    await requireTeamUser(ctx);
    const client = await ctx.db.get(args.id);
    if (!client) {
      throw new ConvexError(CLIENT_ERRORS.notFound);
    }
    return await applySaleStatus(ctx, client, args.saleStatus);
  },
});

const CITIES_SCAN_LIMIT = 50;
const CITIES_MAX_RESULTS = 10;

// Sugerencias de población para un código postal (ARC-66, «aprender de la
// cartera»): las poblaciones que ya se usaron con ese código en otros
// clientes. Devuelve SOLO nombres de población distintos (nunca clientes) y el
// código normalizado al que corresponden, para que la interfaz descarte
// respuestas de un código anterior. Es una sugerencia, no una lista
// exhaustiva: recorre como mucho CITIES_SCAN_LIMIT clientes.
export const citiesForPostalCode = query({
  args: { postalCode: v.string() },
  returns: v.object({
    postalCode: v.union(v.string(), v.null()),
    cities: v.array(v.string()),
  }),
  handler: async (ctx, args) => {
    const user = await getTeamUser(ctx);
    if (user === null) {
      return { postalCode: null, cities: [] };
    }
    const postalCode = normalizePostalCode(args.postalCode);
    if (postalCode === null) {
      return { postalCode: null, cities: [] };
    }
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_postalCode", (q) => q.eq("address.postalCode", postalCode))
      .take(CITIES_SCAN_LIMIT);
    const cities = new Set<string>();
    for (const c of clients) {
      const city = c.address?.city?.trim();
      if (city) cities.add(city);
    }
    return {
      postalCode,
      cities: [...cities]
        .sort((a, b) => a.localeCompare(b, "es"))
        .slice(0, CITIES_MAX_RESULTS),
    };
  },
});

// Lista P2 (ARC-9) con filtros por estado de venta y prioridad en el servidor
// (ARC-68). Devuelve solo lo que pinta P2 (`listClientValidator`): nada de DNI,
// correo, dirección, etc. Orden: fecha de alta, la más reciente primero.
// - Con estado: índice `by_saleStatus_createdAt` (+ filtro de prioridad si la
//   hay). Solo prioridad: `by_priority_createdAt`. Sin filtros: `by_createdAt`.
// - El buscador sigue siendo un substring en memoria sobre lo leído: Convex no
//   tiene "contains" sin search index, que cambiaría la semántica (prefijo de
//   palabra). Sin filtros se sigue leyendo toda la cartera.
// `priority` es obligatoria en el schema y Convex valida todos los documentos
// al desplegar: por eso el índice de prioridad y `returns` no necesitan valor
// por defecto. Si algún día pasa a ser opcional, ese cambio debe traer su
// migración (convex/schema.test.ts lo vigila).
// Sin sesión devuelve [] sin leer datos.
export const list = query({
  args: {
    search: v.optional(v.string()),
    saleStatus: v.optional(saleStatusValidator),
    priority: v.optional(priorityValidator),
  },
  returns: v.array(listClientValidator),
  handler: async (ctx, args) => {
    const user = await getTeamUser(ctx);
    if (user === null) {
      return [];
    }
    const { saleStatus, priority } = args;
    const clients = ctx.db.query("clients");
    const indexed =
      saleStatus !== undefined
        ? clients.withIndex("by_saleStatus_createdAt", (q) =>
            q.eq("saleStatus", saleStatus),
          )
        : priority !== undefined
          ? clients.withIndex("by_priority_createdAt", (q) => q.eq("priority", priority))
          : clients.withIndex("by_createdAt");
    const filtered =
      saleStatus !== undefined && priority !== undefined
        ? indexed.filter((q) => q.eq(q.field("priority"), priority))
        : indexed;
    const all = await filtered.order("desc").collect();
    const term = args.search?.trim().toLowerCase();
    const matches = term
      ? all.filter(
          (c) =>
            c.name.toLowerCase().includes(term) ||
            (c.phone && c.phone.toLowerCase().includes(term)) ||
            (c.email && c.email.toLowerCase().includes(term)),
        )
      : all;
    return matches.map((c) => ({
      _id: c._id,
      name: c.name,
      saleStatus: c.saleStatus,
      priority: c.priority,
    }));
  },
});

export const get = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const user = await getTeamUser(ctx);
    if (user === null) {
      return null;
    }
    return await ctx.db.get(args.id);
  },
});

// Selector de cliente de "Anotar interacción" (ARC-72). A diferencia de `list`
// (que devuelve la cartera entera, o la filtrada por estado/prioridad) exige un término de
// al menos PICKER_MIN_TERM caracteres, devuelve como mucho PICKER_MAX_RESULTS
// filas y solo los campos de `pickerClientValidator`. Mismo criterio de
// coincidencia que `list` (substring en minúsculas, literal: sin normalizar
// acentos), más teléfono comparado sin espacios ni guiones.
// Límite honesto: `take` acota la respuesta, no el escaneo — Convex no tiene
// "contains" sin search index, así que se recorre `by_createdAt` hasta
// reunir 10 coincidencias. Con una cartera de oficina es asumible; si crece,
// añadir un search index.
// Sin sesión devuelve [] sin leer datos (convención de las queries del
// proyecto; las mutations sí lanzan).
export const searchForPicker = query({
  args: { term: v.string() },
  returns: v.array(pickerClientValidator),
  handler: async (ctx, args) => {
    const user = await getTeamUser(ctx);
    if (user === null) {
      return [];
    }
    const term = args.term.trim().toLowerCase();
    if (term.length < PICKER_MIN_TERM) {
      return [];
    }
    const digitsTerm = term.replace(PHONE_SEPARATORS_RE, "");
    const results: Array<{
      _id: Id<"clients">;
      name: string;
      phone?: string;
      saleStatus: "interesado" | "presupuesto" | "cerrado" | "perdido";
    }> = [];
    for await (const c of ctx.db
      .query("clients")
      .withIndex("by_createdAt")
      .order("desc")) {
      const matches =
        c.name.toLowerCase().includes(term) ||
        (c.email?.toLowerCase().includes(term) ?? false) ||
        (c.phone
          ? c.phone.toLowerCase().includes(term) ||
            (digitsTerm.length >= PICKER_MIN_TERM &&
              c.phone.replace(PHONE_SEPARATORS_RE, "").includes(digitsTerm))
          : false);
      if (!matches) continue;
      results.push({
        _id: c._id,
        name: c.name,
        phone: c.phone,
        saleStatus: c.saleStatus,
      });
      if (results.length >= PICKER_MAX_RESULTS) break;
    }
    return results;
  },
});

// Cliente a partir de un id que llega de la URL (?clientId=). `get` usa
// `v.id("clients")`, que lanza ante un id malformado; este normaliza en el
// servidor y devuelve null para uno mal escrito, de otra tabla o inexistente
// (mismo patrón que `reminders.get`). Sin sesión devuelve null.
export const lookup = query({
  args: { id: v.string() },
  returns: v.union(pickerClientValidator, v.null()),
  handler: async (ctx, args) => {
    const user = await getTeamUser(ctx);
    if (user === null) {
      return null;
    }
    const id = ctx.db.normalizeId("clients", args.id);
    const client = id === null ? null : await ctx.db.get(id);
    if (!client) {
      return null;
    }
    return {
      _id: client._id,
      name: client.name,
      phone: client.phone,
      saleStatus: client.saleStatus,
    };
  },
});
