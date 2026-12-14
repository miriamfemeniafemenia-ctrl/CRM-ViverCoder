// Botón de ordenar (ARC-34), portado de `lists/SortToggle` del sistema de
// diseño (DOCUMENTOS/Libreria-Componentes-Oficina-de-Valencia/components/
// lists/SortToggle.jsx), que pide reutilizarlo en P2 para la prioridad. Aquí
// con dos estados (apagado / encendido, `aria-pressed`) en vez de asc/desc: P2
// solo necesita «alta primero». Encendido: texto de marca y chevron hacia abajo.
export function SortToggle({
  label,
  active,
  onToggle,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={`hover:bg-surface-sunken inline-flex h-8 items-center gap-1 rounded-sm px-2 text-sm whitespace-nowrap ${
        active ? "text-primary-600 font-semibold" : "text-text-tertiary font-medium"
      }`}
    >
      {label}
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
        className={`transition-transform ${active ? "rotate-180" : ""}`}
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </button>
  );
}
