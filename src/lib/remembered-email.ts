// Último correo con el que se entró bien en este navegador (ARC-59). Sustituye
// al selector Miriam / Mónica / Antonio del ticket, descartado porque la página
// de inicio de sesión es pública: así no se muestran nombres ni correos.
//
// Solo se guarda el correo, nunca la contraseña. Es una comodidad de cada
// navegador: si el almacenamiento falla (ventana privada, datos bloqueados), se
// lee "" y no se guarda nada, sin interrumpir el inicio de sesión. Esta
// garantía cubre solo esta utilidad: Convex Auth usa también `localStorage`
// para la sesión y eso no depende de aquí.

export const REMEMBERED_EMAIL_KEY = "arco-crm:last-email";

export function readRememberedEmail(): string {
  try {
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberEmail(email: string): void {
  try {
    window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
  } catch {
    // Sin almacenamiento disponible: no se recuerda, y ya está.
  }
}

// Para `useSyncExternalStore`: avisa cuando otra pestaña cambia esta clave o
// borra todo el almacenamiento (`key === null`). Otras claves no avisan.
export function subscribeRememberedEmail(onChange: () => void): () => void {
  function handleStorage(event: StorageEvent) {
    if (event.key === null || event.key === REMEMBERED_EMAIL_KEY) onChange();
  }
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}
