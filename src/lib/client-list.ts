import type { Priority } from "../types";
import { DEFAULT_PRIORITY } from "./client-form";

// Orden y prioridad de la lista de clientes P2 (ARC-34). Los filtros por
// estado y prioridad los aplica el servidor (`clients.list`, ARC-68); aquí
// queda el orden «alta primero», que se hace en el navegador sobre lo que
// devuelve `clients.list` (ya ordenado por fecha de alta, la más reciente
// primero).

// Lo mínimo que necesitan estas funciones. `priority` es obligatoria en el
// schema (Convex no guarda un cliente sin ella); el tipo opcional y
// `DEFAULT_PRIORITY` son solo una salvaguarda, la misma que en P3.
type ListedClient = { priority?: Priority };

// Prioridad efectiva de un cliente: la única fuente para el badge y el orden.
export function clientPriority(client: ListedClient): Priority {
  return client.priority ?? DEFAULT_PRIORITY;
}

const PRIORITY_RANK: Record<Priority, number> = { alta: 0, media: 1, baja: 2 };

// Alta 0, media 1, baja 2: el único criterio de orden por prioridad (P2 y P1,
// ARC-35).
export function priorityRank(priority: Priority): number {
  return PRIORITY_RANK[priority];
}

// Alta, media, baja. Devuelve una copia; `sort` es estable, así que dentro de
// cada prioridad se conserva el orden de entrada (el del servidor).
export function sortByPriority<T extends ListedClient>(clients: readonly T[]): T[] {
  return [...clients].sort(
    (a, b) => priorityRank(clientPriority(a)) - priorityRank(clientPriority(b)),
  );
}
