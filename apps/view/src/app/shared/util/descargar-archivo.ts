/**
 * `[PQ.3.12]` Entregar como descarga un archivo que llega por XHR (con la sesión: no se puede apuntar el navegador a la URL
 * del API, que pide JWT). Un `<a download>` no necesita permiso de ventana emergente, así que sirve aunque la respuesta
 * llegue después del clic (ver `abrir-pdf.ts`, que resuelve lo mismo para un PDF que se abre en pestaña).
 *
 * Primitivo de la vista (ADR-056): «agregar a mi calendario» de Citas es el primero; un CSV o un `.ics` nuevo lo usan
 * en vez de copiar el mecanismo.
 */
export function descargarArchivo(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // El navegador ya tomó el archivo: se suelta la memoria del blob en el siguiente ciclo.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
