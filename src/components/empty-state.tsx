import type { ReactNode } from "react";

// Estado vacío de una lista (ARC-17), portado 1:1 de `feedback/EmptyState` del
// sistema de diseño (DOCUMENTOS/Libreria-Componentes-Oficina-de-Valencia/
// components/feedback/EmptyState.jsx): icono en un círculo y mensaje. Tres
// iconos: `check` (sin recordatorios pendientes, P1), `search` (búsqueda sin
// resultados) y `claim` (sin siniestros abiertos). Espaciado del original:
// --space-3/6/10/1 = gap-3, px-6, py-10, mt-1. El texto usa `text-sm
// leading-normal` (14px/1.5, el --text-body del sistema de diseño): ese token
// no está definido en src/app/globals.css.

type IconName = "check" | "search" | "claim";

function Icon({ name }: { name: IconName }) {
  const common = {
    width: 26,
    height: 26,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "var(--color-text-tertiary)",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "search") {
    return (
      <svg {...common}>
        <circle cx="11" cy="11" r="7" />
        <path d="M21 21l-4.3-4.3" />
      </svg>
    );
  }
  if (name === "claim") {
    return (
      <svg {...common}>
        <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
        <path d="M12 8v4M12 15h.01" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 12l2.5 2.5L16 9" />
    </svg>
  );
}

export function EmptyState({
  icon = "check",
  message = "No hay nada por aquí",
  action,
}: {
  icon?: IconName;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      <div className="rounded-pill flex h-14 w-14 items-center justify-center bg-neutral-100">
        <Icon name={icon} />
      </div>
      <p className="text-text-secondary m-0 max-w-[260px] text-sm leading-normal">
        {message}
      </p>
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
