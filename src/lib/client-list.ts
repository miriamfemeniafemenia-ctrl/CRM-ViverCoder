import type { Priority, SaleStatus } from "../types";
import { DEFAULT_PRIORITY } from "./client-form";

// Filtros y orden de la lista de clientes P2 (ARC-34). Funciones puras sobre lo
// que devuelve `clients.list` (ya filtrado por el buscador y ordenado por fecha
// de alta, la más reciente primero). Se filtra en el navegador; pasarlo al
// servidor es ARC-68.

// Lo mínimo que necesitan estas funciones; `clients.list` devuelve el documento
// completo. `priority` es opcional por los documentos escritos a mano sin ella.
type ListedClient = { saleStatus: SaleStatus; priority?: Priority };

// Prioridad efectiva de un cliente: la única fuente para el badge, el filtro y
// el orden, para que no puedan divergir con un documento sin `priority` (misma
// salvaguarda que P3).
export function clientPriority(client: ListedClient): Priority {
  return client.priority ?? DEFAULT_PRIORITY;
}

// `null` en un campo = «todos».
export type ClientFilters = {
  saleStatus: SaleStatus | null;
  priority: Priority | null;
};

export function filterClients<T extends ListedClient>(
  clients: readonly T[],
  { saleStatus, priority }: ClientFilters,
): T[] {
  return clients.filter(
    (client) =>
      (saleStatus === null || client.saleStatus === saleStatus) &&
      (priority === null || clientPriority(client) === priority),
  );
}

const PRIORITY_RANK: Record<Priority, number> = { alta: 0, media: 1, baja: 2 };

// Alta, media, baja. Devuelve una copia; `sort` es estable, así que dentro de
// cada prioridad se conserva el orden de entrada (el del servidor).
export function sortByPriority<T extends ListedClient>(clients: readonly T[]): T[] {
  return [...clients].sort(
    (a, b) => PRIORITY_RANK[clientPriority(a)] - PRIORITY_RANK[clientPriority(b)],
  );
}
