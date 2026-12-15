"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { useId, useState } from "react";
import { FilterChip } from "@/components/filter-chip";
import { SortToggle } from "@/components/sort-toggle";
import { PRIORITY_OPTIONS, priorityBadgeClass } from "@/lib/client-form";
import { clientPriority, filterClients, sortByPriority } from "@/lib/client-list";
import {
  SALE_STATUS_OPTIONS,
  saleStatusBadgeClass,
  saleStatusLabel,
} from "@/lib/sale-status";
import type { Priority, SaleStatus } from "@/types";
import { api } from "../../../../convex/_generated/api";

const badgeClass = "rounded-pill px-3 py-1 text-xs font-medium whitespace-nowrap";

function priorityLabel(priority: Priority) {
  return PRIORITY_OPTIONS.find((o) => o.value === priority)?.label ?? priority;
}

// /clientes — P2, lista de clientes con buscador (ARC-9/F2). El estado de venta
// sale de src/lib/sale-status.ts, compartido con la ficha P3 (ARC-77).
// Prioridad (ARC-34): badge de color como en P3, filtros por estado de venta y
// por prioridad (combinables entre sí y con el buscador) y orden «alta
// primero». Filtros y orden viven solo en memoria y se aplican en el navegador
// a lo que devuelve `clients.list` (src/lib/client-list.ts); pasarlos al
// servidor es ARC-68. En el móvil los chips se pliegan tras «Filtros (n)»
// (ARC-80).
export default function Page() {
  const [search, setSearch] = useState("");
  const [saleStatus, setSaleStatus] = useState<SaleStatus | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [priorityFirst, setPriorityFirst] = useState(false);
  // Panel de filtros en el móvil (ARC-80): empieza plegado. El número del
  // botón cuenta solo los filtros activos (estado y prioridad), nunca el orden.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersPanelId = useId();
  const activeFilters = Number(saleStatus !== null) + Number(priority !== null);
  const clients = useQuery(api.clients.list, { search });

  const filtered = filterClients(clients ?? [], { saleStatus, priority });
  const visible = priorityFirst ? sortByPriority(filtered) : filtered;
  // Sin ningún cliente registrado no hay nada que filtrar.
  const showFilters =
    clients !== undefined && (clients.length > 0 || search.trim() !== "");

  return (
    <div className="flex min-h-full flex-1 flex-col p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-text-primary text-2xl font-semibold">Clientes</h1>
        <Link
          href="/clientes/nuevo"
          className="bg-primary-500 text-text-on-brand flex h-11 items-center justify-center rounded-md px-5 font-medium"
        >
          Nuevo cliente
        </Link>
      </div>

      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Buscar por nombre, teléfono o correo…"
        className="border-border-default text-text-primary focus:border-primary-500 mb-4 h-12 w-full max-w-md rounded-md border px-3 outline-none"
      />

      {showFilters && (
        <div className="mb-4 flex flex-col gap-3">
          {/* Móvil (ARC-80): «Filtros» pliega los chips y, plegado, todo cabe
              en una línea con «Ordenar». En el ordenador el botón no existe,
              los chips se ven siempre (`md:flex` gana a `hidden`) y esta fila
              vuelve al final, como antes. */}
          <div className="flex flex-wrap items-center gap-2 md:order-last">
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls={filtersPanelId}
              onClick={() => setFiltersOpen((open) => !open)}
              className="border-border-default bg-surface-card text-text-primary hover:bg-surface-sunken inline-flex h-8 items-center gap-1 rounded-md border px-3 text-sm font-medium md:hidden"
            >
              {activeFilters > 0 ? `Filtros (${activeFilters})` : "Filtros"}
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`transition-transform ${filtersOpen ? "rotate-180" : ""}`}
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            <span className="text-text-secondary ml-auto text-sm font-medium md:ml-0">
              Ordenar:
            </span>
            <SortToggle
              label="Prioridad"
              active={priorityFirst}
              onToggle={() => setPriorityFirst((on) => !on)}
            />
          </div>
          <div
            id={filtersPanelId}
            className={`flex-col gap-3 ${filtersOpen ? "flex" : "hidden md:flex"}`}
          >
            <div
              role="group"
              aria-label="Estado"
              className="flex flex-wrap items-center gap-2"
            >
              <span className="text-text-secondary w-full text-sm font-medium sm:w-auto">
                Estado
              </span>
              <FilterChip
                label="Todos"
                active={saleStatus === null}
                onClick={() => setSaleStatus(null)}
              />
              {SALE_STATUS_OPTIONS.map((option) => (
                <FilterChip
                  key={option.value}
                  label={option.label}
                  active={saleStatus === option.value}
                  onClick={() => setSaleStatus(option.value)}
                />
              ))}
            </div>
            <div
              role="group"
              aria-label="Prioridad"
              className="flex flex-wrap items-center gap-2"
            >
              <span className="text-text-secondary w-full text-sm font-medium sm:w-auto">
                Prioridad
              </span>
              <FilterChip
                label="Todas"
                active={priority === null}
                onClick={() => setPriority(null)}
              />
              {PRIORITY_OPTIONS.map((option) => (
                <FilterChip
                  key={option.value}
                  label={option.label}
                  active={priority === option.value}
                  onClick={() => setPriority(option.value)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {clients === undefined && <p className="text-text-tertiary text-sm">Cargando…</p>}

      {clients !== undefined && clients.length === 0 && search.trim() && (
        <p className="text-text-secondary text-sm">
          No se encontró ningún cliente con ese criterio.
        </p>
      )}

      {clients !== undefined && clients.length === 0 && !search.trim() && (
        <div className="border-border-default bg-surface-card flex flex-col items-start gap-3 rounded-lg border p-6">
          <p className="text-text-secondary text-sm">
            Todavía no hay ningún cliente registrado.
          </p>
          <Link
            href="/clientes/nuevo"
            className="bg-primary-500 text-text-on-brand flex h-11 items-center justify-center rounded-md px-5 font-medium"
          >
            Crear el primer cliente
          </Link>
        </div>
      )}

      {clients !== undefined && clients.length > 0 && visible.length === 0 && (
        <p className="text-text-secondary text-sm">
          Ningún cliente coincide con los filtros.
        </p>
      )}

      {visible.length > 0 && (
        <ul className="divide-border-default border-border-default bg-surface-card flex flex-col divide-y rounded-lg border">
          {visible.map((client) => {
            const clientPrio = clientPriority(client);
            return (
              <li key={client._id}>
                {/* Nombre y badges en una línea; si no caben (móvil), los
                    badges bajan bajo el nombre en vez de apretarlo. */}
                <Link
                  href={`/clientes/${client._id}?from=p2`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
                >
                  <span className="text-text-primary min-w-40 flex-1 truncate font-medium">
                    {client.name}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className={`${badgeClass} ${priorityBadgeClass(clientPrio)}`}>
                      {priorityLabel(clientPrio)}
                    </span>
                    <span
                      className={`${badgeClass} ${saleStatusBadgeClass(client.saleStatus)}`}
                    >
                      {saleStatusLabel(client.saleStatus)}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
