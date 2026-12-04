/**
 * `[GP.A.3.c]` **El aviso a Crédito y cobranza de los pedidos que pasaron solos.**
 *
 * Todo lo que se decide aquí es puro: a quién le toca, qué dice el aviso y con qué resultado se
 * entregó. El servicio sólo lee la bitácora, llama a estas funciones y manda. Así el texto que va a
 * leer una persona se puede probar sin base y sin SMTP (ADR-056).
 *
 * ── ⭐ La cifra que decide el canal (prod, 2026-12-03) ─────────────────────────────────────────────
 * De las 13 personas que pueden autorizar pedidos, **11 no tienen correo capturado**, y las **dos de
 * Crédito y cobranza son dos de esas 11**. Un aviso sólo por correo entregaría **cero** a quien le
 * toca y se vería entregado. Por eso:
 *
 *  · **El canal principal es la pantalla** — la banda de `/finanzas/por-autorizar` lee las filas
 *    `automatica = true AND visto_at IS NULL`. No necesita el correo de nadie y no se puede perder.
 *  · **El correo es el segundo**, y cuando no puede salir **se declara** (`omitido`, con su motivo),
 *    nunca se cuenta como enviado. Mide ENTREGA, no intención (ADR-053).
 *
 * ⛔ Y por eso el aviso **no se marca visto al mandarlo**: `avisado_at` (salió) y `visto_at` (alguien
 * de crédito lo acusó) son dos hechos distintos, y confundirlos es exactamente cómo un tablero
 * empieza a decir que todo está atendido.
 */

/** Un pedido que el carril autorizó solo, tal como lo lee la banda y el correo. */
export interface PedidoAutorizadoSolo {
  id: string;
  sucursal: string;
  serie: number;
  folio: string;
  cliente: string;
  cliente_nombre: string | null;
  /** Con impuestos, como lo trae Kepler en `kdm1.c16`. */
  importe_con_iva: number;
  /** Cuándo lo escribió el carril (ISO). */
  cuando: string;
  /** El límite de crédito del cliente al momento de decidir, si la regla lo vio. */
  limite: number | null;
  /** Lo que el cliente ya debía (cartera + otros pedidos), al momento de decidir. */
  comprometido: number | null;
  /** `escrito` / `ya_estaba` = pasó en Kepler. Cualquier otro valor es un intento que NO pasó. */
  estado: string;
  avisado_at: string | null;
  visto_at: string | null;
  visto_by: string | null;
}

/** A quién se le manda el correo, y a quién NO se le pudo mandar y por qué. */
export interface DestinatariosDelAviso {
  correos: string[];
  /** Las personas a las que les toca y **no** tienen correo: se dice, no se calla. */
  sin_correo: string[];
}

/** Una persona que puede autorizar pedidos, como la devuelve `identity`. */
export interface PersonaDeCredito {
  username: string;
  nombre: string | null;
  email: string | null;
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Quién recibe el correo. Se juntan dos orígenes porque uno solo no alcanza:
 *
 *  · las personas con el permiso que **sí** tienen correo capturado, y
 *  · los correos sueltos de `extra` (la variable `AVISO_AUTORIZACION_CORREOS`), que es lo que deja
 *    avisar a Crédito y cobranza **hoy**, sin esperar a que alguien capture 11 correos en
 *    `identity.users`. Es un parámetro configurable, no un pedido por WhatsApp.
 *
 * ⛔ Quien no tiene correo **no desaparece**: sale en `sin_correo`, y el servicio lo escribe en el
 * resultado del aviso. Si la lista de correos queda vacía, el aviso se marca `omitido` con el motivo,
 * y la banda de la pantalla sigue siendo la entrega que sí ocurre.
 */
export function destinatariosDelAviso(gente: PersonaDeCredito[], extra: string[] = []): DestinatariosDelAviso {
  const correos = new Set<string>();
  const sin_correo: string[] = [];
  for (const p of gente) {
    const e = (p.email ?? '').trim().toLowerCase();
    if (CORREO.test(e)) correos.add(e);
    else sin_correo.push(p.nombre?.trim() || p.username);
  }
  for (const raw of extra) {
    const e = String(raw ?? '').trim().toLowerCase();
    if (CORREO.test(e)) correos.add(e);
  }
  return { correos: [...correos].sort(), sin_correo: sin_correo.sort() };
}

const pesos = (n: number | null): string =>
  n == null ? 'sin dato' : n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

const hora = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
};

const escapar = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface AvisoArmado {
  asunto: string;
  texto: string;
  html: string;
}

/**
 * El texto del aviso. **Uno por tanda, no uno por pedido**: el carril puede autorizar varios en la
 * misma pasada, y doce correos seguidos enseñan a ignorarlos.
 *
 * ⛔ Dice lo que la persona necesita para decidir si lo regresa: cliente, importe **con IVA** (todo
 * monto dice si lleva impuestos), y contra qué límite pasó. No dice «todo bien»: dice qué pasó.
 */
export function armarAvisoAutomatico(pedidos: PedidoAutorizadoSolo[], liga?: string): AvisoArmado {
  const n = pedidos.length;
  const total = pedidos.reduce((s, p) => s + (Number(p.importe_con_iva) || 0), 0);
  const sucursales = [...new Set(pedidos.map((p) => p.sucursal))].sort();
  const asunto = n === 1
    ? `La Suite autorizó sola 1 pedido (${pesos(total)} con IVA) · sucursal ${sucursales[0]}`
    : `La Suite autorizó sola ${n} pedidos (${pesos(total)} con IVA) · sucursal${sucursales.length > 1 ? 'es' : ''} ${sucursales.join(', ')}`;

  const renglon = (p: PedidoAutorizadoSolo): string =>
    `· ${hora(p.cuando)} · suc ${p.sucursal} · pedido ${p.serie}-${p.folio.trim()} · `
    + `${p.cliente_nombre?.trim() || p.cliente} (${p.cliente}) · ${pesos(p.importe_con_iva)} con IVA · `
    + `límite ${pesos(p.limite)}, ya debía ${pesos(p.comprometido)}`;

  const cola = liga ? `\n\nRevisarlos y, si hace falta, regresarlos: ${liga}` : '';
  const texto =
    `${n === 1 ? 'Un pedido pasó' : `${n} pedidos pasaron`} sin que nadie lo autorizara a mano, `
    + `porque el cliente cumplía todas las condiciones de crédito.\n\n`
    + pedidos.map(renglon).join('\n')
    + `\n\nSi alguno no debió pasar, se puede regresar a CREADO desde la Suite y queda registrado con tu nombre.`
    + cola;

  const filas = pedidos.map((p) => `
      <tr>
        <td style="padding:6px 10px;border-bottom:1px solid #e7e5e4">${escapar(hora(p.cuando))}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e7e5e4">${escapar(p.sucursal)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e7e5e4">${escapar(`${p.serie}-${p.folio.trim()}`)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e7e5e4">${escapar(p.cliente_nombre?.trim() || p.cliente)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e7e5e4;text-align:right">${escapar(pesos(p.importe_con_iva))}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e7e5e4;text-align:right">${escapar(pesos(p.limite))}</td>
      </tr>`).join('');

  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#1c1917;font-size:14px">
    <p>${n === 1 ? 'Un pedido pasó' : `<strong>${n} pedidos</strong> pasaron`} sin que nadie los autorizara a mano,
       porque el cliente cumplía todas las condiciones de crédito.</p>
    <table style="border-collapse:collapse;font-size:13px">
      <thead><tr style="text-align:left;background:#f5f5f4">
        <th style="padding:6px 10px">Hora</th><th style="padding:6px 10px">Sucursal</th>
        <th style="padding:6px 10px">Pedido</th><th style="padding:6px 10px">Cliente</th>
        <th style="padding:6px 10px;text-align:right">Importe con IVA</th>
        <th style="padding:6px 10px;text-align:right">Límite</th>
      </tr></thead>
      <tbody>${filas}</tbody>
    </table>
    <p>Si alguno no debió pasar, se puede regresar a CREADO desde la Suite y queda registrado con tu nombre.</p>
    ${liga ? `<p><a href="${escapar(liga)}">Ver los pedidos en la Suite</a></p>` : ''}
  </div>`;

  return { asunto, texto, html };
}
