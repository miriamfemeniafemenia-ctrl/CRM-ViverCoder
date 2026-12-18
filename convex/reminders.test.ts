// Pruebas de `reminders.update` (ARC-74).
//
// Limitación: la "edición concurrente" aquí es una simulación secuencial de
// snapshot obsoleto — la segunda sesión manda los `expected*` con los que
// abrió el formulario DESPUÉS de que la primera haya guardado. Valida el
// control optimista, no interleavings ni la atomicidad del backend real
// (convex-test es un simulador con diferencias conocidas respecto a Convex).
//
// Las fechas son fijas y lejanas (2000-01-01 / 2999-12-31) para no depender
// del reloj ni de la zona horaria (la regla compara contra "hoy" en
// Europe/Madrid).
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

const PAST = "2000-01-01";
const FUTURE = "2999-12-31";
const FUTURE_2 = "2999-12-30";
const CHANGED = "El recordatorio ha cambiado en otra sesión; vuelve a abrirlo";

async function setup(
  overrides: { date?: string; status?: "pendiente" | "atendido" } = {},
) {
  const t = convexTest(schema, modules);
  const base = await t.run(async (ctx) => {
    const mk = (name: string, email: string, role: "owner" | "agent") =>
      ctx.db.insert("users", { name, email, role });
    const miriam = await mk("Miriam", "miriam@test.es", "owner");
    const monica = await mk("Mónica", "monica@test.es", "agent");
    const antonio = await mk("Antonio", "antonio@test.es", "agent");
    const clientId = await ctx.db.insert("clients", {
      name: "Cliente",
      channel: "llamada",
      saleStatus: "interesado",
      priority: "media",
      createdAt: 0,
    });
    const reminderId = await ctx.db.insert("reminders", {
      clientId,
      date: overrides.date ?? FUTURE,
      note: "Llamar",
      status: overrides.status ?? "pendiente",
      createdById: miriam,
      assignedToId: monica,
    });
    return { miriam, monica, antonio, reminderId };
  });
  // `getAuthUserId` solo lee `subject.split("|")[0]` (formato `userId|sessionId`).
  const as = (userId: Id<"users">) =>
    t.withIdentity({ subject: `${userId}|sesion-test` });
  return { t, as, ...base };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

const get = (s: Ctx, id: Id<"reminders"> = s.reminderId) =>
  s.t.run((ctx) => ctx.db.get(id));

// Texto del ConvexError de negocio (`userError`); falla si no hubo rechazo.
const userMessage = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { data?: { userMessage?: string } }).data?.userMessage;
  }
  throw new Error("Se esperaba un rechazo");
};

// Edición tal como la manda el cliente: `expected*` = lo que vio al abrir.
function edit(
  s: Ctx,
  who: Id<"users">,
  seen: { date: string; note: string; assignedToId: Id<"users"> },
  next: { date: string; note: string; assignedToId: Id<"users"> },
) {
  return s.as(who).mutation(api.reminders.update, {
    id: s.reminderId,
    expectedDate: seen.date,
    expectedNote: seen.note,
    expectedAssignedToId: seen.assignedToId,
    ...next,
  });
}

describe("reminders.update", () => {
  test("guarda cuando todo coincide, recortando la nota", async () => {
    const s = await setup();
    const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
    await edit(s, s.miriam, seen, {
      date: FUTURE_2,
      note: "  Nueva nota  ",
      assignedToId: s.antonio,
    });
    expect(await get(s)).toMatchObject({
      date: FUTURE_2,
      note: "Nueva nota",
      assignedToId: s.antonio,
    });
  });

  describe("edición concurrente (snapshot obsoleto)", () => {
    test("la 1ª sesión cambia la nota, la 2ª cambia el responsable", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      await edit(s, s.miriam, seen, { ...seen, note: "Nota de la sesión 1" });
      const msg = await userMessage(
        edit(s, s.antonio, seen, { ...seen, assignedToId: s.antonio }),
      );
      expect(msg).toBe(CHANGED);
      // Conserva íntegra la 1ª modificación; nada parcial de la 2ª.
      expect(await get(s)).toMatchObject({
        note: "Nota de la sesión 1",
        assignedToId: s.monica,
        date: FUTURE,
      });
    });

    test("la 1ª sesión cambia el responsable, la 2ª cambia la nota", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      await edit(s, s.miriam, seen, { ...seen, assignedToId: s.antonio });
      const msg = await userMessage(
        edit(s, s.monica, seen, { ...seen, note: "Nota de la sesión 2" }),
      );
      expect(msg).toBe(CHANGED);
      expect(await get(s)).toMatchObject({
        note: "Llamar",
        assignedToId: s.antonio,
        date: FUTURE,
      });
    });

    test("otra sesión cambió la fecha", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      await edit(s, s.miriam, seen, { ...seen, date: FUTURE_2 });
      const msg = await userMessage(edit(s, s.miriam, seen, { ...seen, note: "Otra" }));
      expect(msg).toBe(CHANGED);
      expect(await get(s)).toMatchObject({ date: FUTURE_2, note: "Llamar" });
    });
  });

  test("omitir expectedNote / expectedAssignedToId lo rechaza el validador de Convex", async () => {
    const s = await setup();
    const call = (extra: Record<string, unknown>) =>
      s.as(s.miriam).mutation(api.reminders.update, {
        id: s.reminderId,
        date: FUTURE,
        note: "X",
        assignedToId: s.monica,
        ...extra,
      } as never);
    // Error de validación de argumentos, no un ConvexError de negocio.
    await expect(
      call({ expectedDate: FUTURE, expectedAssignedToId: s.monica }),
    ).rejects.toThrow(/expectedNote/);
    await expect(call({ expectedDate: FUTURE, expectedNote: "Llamar" })).rejects.toThrow(
      /expectedAssignedToId/,
    );
    expect(await get(s)).toMatchObject({
      note: "Llamar",
      date: FUTURE,
      assignedToId: s.monica,
    });
  });

  test("recordatorio eliminado entre carga y guardado", async () => {
    const s = await setup();
    const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
    await s.t.run((ctx) => ctx.db.delete(s.reminderId));
    const msg = await userMessage(edit(s, s.miriam, seen, { ...seen, note: "X" }));
    expect(msg).toBe("El recordatorio no existe");
    expect(await get(s)).toBeNull(); // update no lo recrea
  });

  test("recordatorio ya atendido", async () => {
    const s = await setup({ status: "atendido" });
    const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
    const msg = await userMessage(edit(s, s.miriam, seen, { ...seen, note: "X" }));
    expect(msg).toBe("El recordatorio ya está atendido");
    expect(await get(s)).toMatchObject({ status: "atendido", note: "Llamar" });
  });

  test("no autenticado", async () => {
    const s = await setup();
    await expect(
      s.t.mutation(api.reminders.update, {
        id: s.reminderId,
        expectedDate: FUTURE,
        expectedNote: "Llamar",
        expectedAssignedToId: s.monica,
        date: FUTURE,
        note: "X",
        assignedToId: s.monica,
      }),
    ).rejects.toThrow("No autenticado");
    expect(await get(s)).toMatchObject({ note: "Llamar" });
  });

  describe("validaciones", () => {
    test("nota vacía", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      expect(await userMessage(edit(s, s.miriam, seen, { ...seen, note: "   " }))).toBe(
        "La nota es obligatoria",
      );
      expect(await get(s)).toMatchObject({ note: "Llamar" });
    });

    test("nota de más de 500 caracteres", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      expect(
        await userMessage(edit(s, s.miriam, seen, { ...seen, note: "a".repeat(501) })),
      ).toMatch(/demasiado larga/);
      expect(await get(s)).toMatchObject({ note: "Llamar" });
    });

    test("fecha imposible de calendario", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      expect(
        await userMessage(edit(s, s.miriam, seen, { ...seen, date: "2999-02-30" })),
      ).toBe("La fecha no es válida");
      expect(await get(s)).toMatchObject({ date: FUTURE });
    });

    test("fecha nueva en el pasado se rechaza", async () => {
      const s = await setup();
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      expect(await userMessage(edit(s, s.miriam, seen, { ...seen, date: PAST }))).toBe(
        "La fecha de seguimiento no puede ser anterior a hoy",
      );
      expect(await get(s)).toMatchObject({ date: FUTURE });
    });

    test("recordatorio vencido se edita sin cambiar su fecha", async () => {
      const s = await setup({ date: PAST });
      const seen = { date: PAST, note: "Llamar", assignedToId: s.monica };
      await edit(s, s.miriam, seen, { ...seen, note: "Editada" });
      expect(await get(s)).toMatchObject({ date: PAST, note: "Editada" });
    });

    test("responsable inexistente", async () => {
      const s = await setup();
      const ghost = await s.t.run(async (ctx) => {
        const id = await ctx.db.insert("users", {
          name: "X",
          email: "x@test.es",
          role: "agent",
        });
        await ctx.db.delete(id);
        return id;
      });
      const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
      expect(
        await userMessage(edit(s, s.miriam, seen, { ...seen, assignedToId: ghost })),
      ).toBe("El usuario asignado no existe");
      expect(await get(s)).toMatchObject({ assignedToId: s.monica });
    });
  });

  // EXCEPCIÓN DE SEGURIDAD / DECISIÓN DE PRODUCTO: hay visibilidad total entre
  // las 3 cuentas fijas (ver convex/reminders.ts y convex/auth.ts, que bloquea
  // el registro). Este test FIJA esa invariante. Si algún día se abre el
  // registro o se segmenta por cliente/equipo, hay que sustituirlo por pruebas
  // de autorización de objeto reales (un usuario ajeno NO debe poder editar).
  test("cualquier cuenta autenticada puede editar un recordatorio asignado a otra", async () => {
    const s = await setup(); // asignado a Mónica
    const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
    await edit(s, s.antonio, seen, { ...seen, note: "Editado por Antonio" });
    expect(await get(s)).toMatchObject({
      note: "Editado por Antonio",
      assignedToId: s.monica,
    });
  });
});

// `countDueByAssignee` (ARC-65): insignia de «Tareas de hoy». Fechas y «hoy»
// fijos (se pasan como argumento): ninguna prueba depende del reloj.
//
// Los mismos casos límite están en src/lib/reminders.test.ts
// (`countDueOrToday`): la query del servidor y el helper del cliente deben dar
// el mismo resultado, y estas dos suites son lo que vigila que no se separen.
describe("countDueByAssignee", () => {
  const TODAY = "2026-11-02";

  async function seed(
    reminders: {
      date: string;
      assignedTo: "miriam" | "monica";
      status?: "pendiente" | "atendido";
    }[],
  ) {
    const s = await setup(); // trae un recordatorio base (FUTURE, Mónica, pendiente)
    await s.t.run(async (ctx) => {
      const clientId = (await ctx.db.query("clients").first())!._id;
      for (const r of reminders) {
        await ctx.db.insert("reminders", {
          clientId,
          date: r.date,
          note: "Llamar",
          status: r.status ?? "pendiente",
          createdById: s.miriam,
          assignedToId: r.assignedTo === "miriam" ? s.miriam : s.monica,
        });
      }
    });
    return s;
  }

  const count = (s: Ctx, who: Id<"users">, today = TODAY) =>
    s.as(who).query(api.reminders.countDueByAssignee, { today });

  test("cuenta vencidos y de hoy, no los de mañana (límites)", async () => {
    const s = await seed([
      { date: "2026-10-31", assignedTo: "miriam" },
      { date: "2026-11-01", assignedTo: "miriam" }, // ayer
      { date: TODAY, assignedTo: "miriam" }, // hoy
      { date: "2026-11-03", assignedTo: "miriam" }, // mañana
    ]);
    expect(await count(s, s.miriam)).toBe(3);
  });

  test("límites de mes y de año", async () => {
    const s = await seed([{ date: "2026-12-31", assignedTo: "miriam" }]);
    expect(await count(s, s.miriam, "2027-01-01")).toBe(1);
    expect(await count(s, s.miriam, "2026-12-31")).toBe(1);
    expect(await count(s, s.miriam, "2026-12-30")).toBe(0);
  });

  test("solo cuenta los del usuario de la sesión", async () => {
    const s = await seed([
      { date: "2026-11-01", assignedTo: "miriam" },
      { date: "2026-11-01", assignedTo: "monica" },
      { date: "2026-10-30", assignedTo: "monica" },
    ]);
    expect(await count(s, s.miriam)).toBe(1);
    expect(await count(s, s.monica)).toBe(2);
    expect(await count(s, s.antonio)).toBe(0);
  });

  test("no cuenta los que no están pendientes", async () => {
    const s = await seed([
      { date: "2026-11-01", assignedTo: "miriam", status: "atendido" },
      { date: "2026-11-01", assignedTo: "miriam" },
    ]);
    expect(await count(s, s.miriam)).toBe(1);
  });

  test("cambio de día: uno de «mañana» cuenta 0 hoy y 1 al día siguiente; uno de hoy sigue contando", async () => {
    const s = await seed([
      { date: "2026-11-03", assignedTo: "miriam" },
      { date: TODAY, assignedTo: "miriam" },
    ]);
    expect(await count(s, s.miriam, TODAY)).toBe(1);
    expect(await count(s, s.miriam, "2026-11-03")).toBe(2);
  });

  test("devuelve un número, sin documentos", async () => {
    const s = await seed([{ date: "2026-11-01", assignedTo: "miriam" }]);
    expect(typeof (await count(s, s.miriam))).toBe("number");
  });

  test("sin sesión devuelve 0", async () => {
    const s = await seed([{ date: "2026-11-01", assignedTo: "miriam" }]);
    expect(await s.t.query(api.reminders.countDueByAssignee, { today: TODAY })).toBe(0);
  });

  test.each(["2026-02-30", "2026-13-01", "2026-1-5", "", "hoy"])(
    "rechaza un `today` inválido (%s) con sesión",
    async (today) => {
      const s = await seed([]);
      expect(await userMessage(count(s, s.miriam, today))).toBe("La fecha no es válida");
    },
  );
});

// `complete` (ARC-16): «marcar como hecho» desde P3 y P1.
describe("reminders.complete (ARC-16)", () => {
  const complete = (s: Ctx, who: Id<"users">, id: Id<"reminders"> = s.reminderId) =>
    s.as(who).mutation(api.reminders.complete, { id });

  // Invariante: atendido ⇒ `completedAt` y `completedById` presentes;
  // pendiente ⇒ los dos ausentes.
  test("un pendiente no lleva quién ni cuándo", async () => {
    const s = await setup();
    const r = await get(s);
    expect(r?.status).toBe("pendiente");
    expect(r?.completedAt).toBeUndefined();
    expect(r?.completedById).toBeUndefined();
  });

  test("pasa a atendido con quién (la sesión, no la persona asignada) y cuándo", async () => {
    const s = await setup(); // asignado a Mónica
    const before = Date.now();
    await complete(s, s.antonio);
    const r = await get(s);
    expect(r).toMatchObject({
      status: "atendido",
      completedById: s.antonio,
      assignedToId: s.monica,
      note: "Llamar",
      date: FUTURE,
    });
    expect(r?.completedAt).toBeGreaterThanOrEqual(before);
    expect(r?.completedAt).toBeLessThanOrEqual(Date.now());
  });

  test("desaparece de las listas de pendientes y del contador", async () => {
    const s = await setup({ date: PAST }); // vencido, asignado a Mónica
    const clientId = (await get(s))!.clientId;
    const listByClient = () =>
      s.as(s.miriam).query(api.reminders.listPendingByClient, { clientId });
    const listMine = () => s.as(s.monica).query(api.reminders.listPendingByAssignee, {});
    const countMine = () =>
      s.as(s.monica).query(api.reminders.countDueByAssignee, { today: "2026-11-02" });
    expect(await listByClient()).toHaveLength(1);
    expect(await listMine()).toHaveLength(1);
    expect(await countMine()).toBe(1);

    await complete(s, s.monica);

    expect(await listByClient()).toEqual([]);
    expect(await listMine()).toEqual([]);
    expect(await countMine()).toBe(0);
  });

  test("una segunda persona que lo marca después no pisa quién ni cuándo", async () => {
    const s = await setup();
    await complete(s, s.monica);
    const first = await get(s);
    await new Promise((r) => setTimeout(r, 5)); // que `Date.now()` avance
    await expect(complete(s, s.antonio)).resolves.toBeNull();
    const after = await get(s);
    expect(after).toEqual(first);
    expect(after).toMatchObject({ status: "atendido", completedById: s.monica });
  });

  test("ya no existe (otra sesión lo borró): avisa y no lo recrea", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.delete(s.reminderId));
    expect(await userMessage(complete(s, s.miriam))).toBe("El recordatorio ya no existe");
    expect(await get(s)).toBeNull();
  });

  test("después de marcarlo, ni se edita ni se elimina", async () => {
    const s = await setup();
    await complete(s, s.miriam);
    const seen = { date: FUTURE, note: "Llamar", assignedToId: s.monica };
    expect(await userMessage(edit(s, s.miriam, seen, { ...seen, note: "X" }))).toBe(
      "El recordatorio ya está atendido",
    );
    expect(
      await userMessage(
        s.as(s.miriam).mutation(api.reminders.remove, { id: s.reminderId }),
      ),
    ).toBe("El recordatorio ya está atendido");
    expect(
      await s.as(s.miriam).query(api.reminders.get, { id: s.reminderId }),
    ).toBeNull();
    expect(await get(s)).toMatchObject({ status: "atendido", completedById: s.miriam });
  });

  test("no autenticado", async () => {
    const s = await setup();
    await expect(
      s.t.mutation(api.reminders.complete, { id: s.reminderId }),
    ).rejects.toThrow("No autenticado");
    const r = await get(s);
    expect(r?.status).toBe("pendiente");
    expect(r?.completedAt).toBeUndefined();
    expect(r?.completedById).toBeUndefined();
  });
});

// `listPendingByClient`: orden de P3 (ARC-16), el mismo que P1.
describe("listPendingByClient", () => {
  test("por fecha (el más antiguo primero), empate por _id, sin los atendidos", async () => {
    const s = await setup(); // base: FUTURE, pendiente
    const ids = await s.t.run(async (ctx) => {
      const clientId = (await ctx.db.query("clients").first())!._id;
      const otherClient = await ctx.db.insert("clients", {
        name: "Otro",
        channel: "web",
        saleStatus: "interesado",
        priority: "media",
        createdAt: 0,
      });
      const mk = (
        date: string,
        status: "pendiente" | "atendido" = "pendiente",
        c = clientId,
      ) =>
        ctx.db.insert("reminders", {
          clientId: c,
          date,
          note: date,
          status,
          createdById: s.miriam,
          assignedToId: s.miriam,
        });
      const b = await mk("2026-11-20");
      const a = await mk(PAST);
      const c = await mk("2026-11-20");
      await mk("2026-11-10", "atendido");
      await mk("2026-11-01", "pendiente", otherClient);
      return { clientId, a, b, c };
    });
    const list = await s
      .as(s.miriam)
      .query(api.reminders.listPendingByClient, { clientId: ids.clientId });
    const sameDay = [ids.b, ids.c].sort();
    expect(list.map((r) => r._id)).toEqual([ids.a, ...sameDay, s.reminderId]);
  });
});

// P1 (ARC-35): cada recordatorio lleva la prioridad de su cliente. El orden
// por prioridad lo hace la pantalla; el servidor sigue por fecha y `_id`.
describe("reminders.listPendingByAssignee: prioridad del cliente (ARC-35)", () => {
  async function seeded() {
    const s = await setup(); // un recordatorio FUTURE de un cliente «media»
    const ids = await s.t.run(async (ctx) => {
      const client = (name: string, priority: "alta" | "media" | "baja") =>
        ctx.db.insert("clients", {
          name,
          channel: "llamada",
          saleStatus: "interesado",
          priority,
          createdAt: 0,
        });
      const alta = await client("Cliente alta", "alta");
      const baja = await client("Cliente baja", "baja");
      const reminder = (clientId: Id<"clients">, date: string) =>
        ctx.db.insert("reminders", {
          clientId,
          date,
          note: "Nota",
          status: "pendiente",
          createdById: s.miriam,
          assignedToId: s.monica,
        });
      return {
        alta,
        baja,
        rAlta: await reminder(alta, FUTURE_2),
        rBaja: await reminder(baja, PAST),
      };
    });
    return { s, ...ids };
  }
  const listMine = (s: Ctx) =>
    s.as(s.monica).query(api.reminders.listPendingByAssignee, {});

  test("cada fila trae la prioridad de su cliente; el orden sigue siendo por fecha", async () => {
    const { s, rAlta, rBaja } = await seeded();
    const rows = await listMine(s);
    expect(rows.map((r) => [r._id, r.clientName, r.clientPriority])).toEqual([
      [rBaja, "Cliente baja", "baja"],
      [rAlta, "Cliente alta", "alta"],
      [s.reminderId, "Cliente", "media"],
    ]);
  });

  test("con el cliente borrado, nombre y prioridad son null", async () => {
    const { s, baja, rBaja } = await seeded();
    await s.t.run((ctx) => ctx.db.delete(baja));
    const row = (await listMine(s)).find((r) => r._id === rBaja);
    expect(row).toMatchObject({ clientName: null, clientPriority: null });
  });

  test("tras clients.setPriority, una nueva ejecución devuelve la prioridad actualizada", async () => {
    const { s, baja, rBaja } = await seeded();
    await s
      .as(s.miriam)
      .mutation(api.clients.setPriority, { id: baja, priority: "alta" });
    const row = (await listMine(s)).find((r) => r._id === rBaja);
    expect(row?.clientPriority).toBe("alta");
  });
});
