// Píldora de filtro (ARC-34), portada de `filters/FilterChip` del sistema de
// diseño (DOCUMENTOS/Libreria-Componentes-Oficina-de-Valencia/components/
// filters/FilterChip.jsx). Un botón con `aria-pressed`: activo con el tinte
// primario más claro y borde/texto de marca; inactivo, contorno neutro.
export function FilterChip({
  label,
  active = false,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-pill inline-flex h-8 items-center border px-3 text-sm whitespace-nowrap transition-colors ${
        active
          ? "border-primary-500 bg-primary-50 text-primary-700 font-semibold"
          : "border-border-default bg-surface-card text-text-secondary hover:bg-surface-sunken font-medium"
      }`}
    >
      {label}
    </button>
  );
}
