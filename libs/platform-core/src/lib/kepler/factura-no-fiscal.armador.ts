import { movimientosKdc126, tablaPolizaDelMes, type MovimientoCuenta, type PolizaKepler } from './kepler-contable';

/**
 * `[CSU.38]` **El plan de una conversión ticket → factura no fiscal (`UD1201`), igual a la que hace Kepler.** Anexo TF
 * (`FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md` §3), ADR-129. Capa C1: función pura, no toca ninguna base.
 *
 * La huella se midió con fotos antes/después de 3 conversiones y 1 baja hechas a mano en Kepler (2026-12-01) y con la
 * regla de columnas sobre 434 pares factura–ticket de la 03:
 *  · la cabecera es el **clon del ticket** (171 columnas iguales) con 30 columnas que cambian siempre igual, más la
 *    serie `c5` = 1 (en un ticket de la caja 1 coincide);
 *  · cada renglón es el clon del renglón del ticket con su liga (`c19`–`c23`), `c24` = `c31` = cantidad, `c32` fecha;
 *  · el ticket se cierra: `c42` → 0, `c43` → `F` y `kdm2.c24` → 0 en cada renglón;
 *  · la póliza de diario del mes de la fecha: `115` C total · `205-001` A IVA · `205-002` A IEPS · `401-001` A subtotal
 *    (los renglones en cero no se escriben) y sus acumulados en `kdc126` con su mayor.
 * Los importes los copia del ticket (D5, Francisco, 2026-12-01); la fecha del documento es la del ticket (D2).
 *
 * El plan son **columnas que se pisan** sobre el clon (`clonarFila` de `kepler-filas`): lo que no está aquí se queda
 * como lo tiene el ticket. El número de póliza, el folio y el costo `c50` los pone quien escribe, en el Kepler vivo.
 * ⛔ Si algo no es lo medido —el catálogo de la `U-D-12`, el estado del ticket, un renglón no pendiente— el plan se
 * niega con su motivo: no se escribe un documento que Kepler no habría escrito.
 *
 * ⭐ `[MCP.40.1.2]` Mudado de `libs/finance/src/lib/cortes-sucursales/factura-no-fiscal.armador.ts` el 2026-12-05: ahora lo usan dos dominios —finanzas y la preventa de
 * comercial, que no puede importar finanzas— y un primitivo compartido vive en `libs/` (ADR-056). El archivo viejo
 * quedó como puente con reexportaciones, para que sus importadores no cambien.
 */

type Valor = string | number;

/** Las cuentas de la `U-D-12` en el catálogo `kdmm` (`c19`–`c22`), y si afecta cartera (`c7`). Medido en las 9 sucursales. */
export const CATALOGO_UD12_MEDIDO = { cargo: '115', ventas: '401-001', iva: '205-001', ieps: '205-002', afectaCartera: false } as const;

export interface CatalogoUD12 { cargo: string; ventas: string; iva: string; ieps: string; afectaCartera: boolean }

export interface RenglonParaConvertir {
  /** `kdm2.c7` del ticket. */
  renglon: number;
  /** `kdm2.c8`. */
  sku: string;
  /** `kdm2.c9`. */
  cantidad: number;
  /** `kdm2.c24`: lo que Kepler tiene pendiente de facturar. Tiene que ser la cantidad entera. */
  pendiente: number;
  /** `kdm2.c50` de la factura: el costo estándar de la ficha (`kdii.c77`, unidad base) vigente al facturar (CSU.36). */
  costo: number;
}

export interface TicketParaConvertir {
  sucursal: string;
  /** `kdm1.c5`: la caja (serie del ticket). */
  caja: number;
  /** `kdm1.c6`, con sus ceros. */
  folio: string;
  /** `kdm1.c9` (`YYYY-MM-DD`): será la fecha de la factura (D2). */
  fecha: string;
  /** `kdm1.c43`: `A` o `N`. */
  estado: string;
  /** `kdm1.c16`, `c14`, `c15`, `c42`. */
  total: number; iva: number; ieps: number; saldo: number;
  /** `kdm1.c32`: el nombre del ticket. Lo lleva la póliza (`c6`) si el maestro no da otro (`MaestroDelCliente.nombre`). */
  cliente: string;
  /**
   * `[CSU.46]` `kdm1.c19` del ticket, tal cual: el % de descuento del documento. La factura lo COPIA: medido contra prod el
   * 2026-12-11 en las conversiones a mano desde el 1-oct, 5,628 de 5,628 con cliente con nombre (también un 30 % tecleado
   * en caja que el maestro no tiene). Vacío —los tickets CONTADO hasta agosto de 2026— va `'0'`: 3,392 de 3,392.
   * Sin él, `'0'`, como hacía el plan antes de CSU.46.
   */
  descuento?: string;
  renglones: RenglonParaConvertir[];
}

/** La dirección del cliente en `kdud`: `c4` calle, `c5` ciudad, `c6` estado, `c27` código postal. */
export interface DireccionCliente { calle: string; ciudad: string; estado: string; cp: string }

/**
 * `[CSU.46]` **Lo que Kepler relee del maestro del cliente (`kdud`) al convertir**: la dirección y, con un cliente con
 * nombre, el nombre. Medido contra prod el 2026-12-11 (conversiones a mano desde el 1-oct): en las 44 facturas con nombre
 * cuyo ticket y maestro de hoy difieren en la dirección, la factura lleva la que tenía el maestro AL CONVERTIR —3 la del
 * maestro, que ya salía en documentos anteriores; 41 la del ticket, porque el maestro cambió después—, y los 3 nombres que
 * difieren del ticket son los del maestro. Con CONTADO la dirección es la del maestro (3,391 de 3,392; la del ticket,
 * 1,219) y el nombre se queda el que se tecleó en el ticket (3,391 de 3,392): no se pasa `nombre`.
 */
export interface MaestroDelCliente extends DireccionCliente {
  /** `kdud.c3`. Va a la factura (`c32`) y a su póliza (`c6`). */
  nombre?: string;
}

export interface CapturaFactura {
  /** El folio reservado en `sqliov` (`reservarFolioKepler`), con sus ceros. */
  folio: string;
  /** Quién captura (`c67`): la cuenta con que escribe la Suite. */
  usuario: string;
  /** Fecha (`YYYY-MM-DD`, México) y hora (`HH:MM`) de la captura: `c68` y `c69`. */
  fechaCaptura: string; hora: string;
}

export interface CierreTicket {
  /** Lo que el `UPDATE` del ticket pone… */
  cabecera: { c42: number; c43: 'F' };
  /** …sólo si el ticket sigue como se leyó (si no, nada se escribe: alguien lo convirtió en Kepler). */
  esperado: { c43: string; c42: number };
  renglones: { renglon: number; c24: 0; esperado_c24: number }[];
}

export interface PlanFacturaNoFiscal {
  /** Columnas que se pisan en el clon de la cabecera del ticket (`kdm1`). */
  cabecera: Record<string, Valor>;
  /** Por renglón del ticket, las columnas que se pisan en su clon (`kdm2`). */
  renglones: { renglon: number; columnas: Record<string, Valor> }[];
  cierreTicket: CierreTicket;
  /** `kdc2AAMM` del mes de la fecha. */
  tablaPoliza: string;
  /** La póliza sin número (`c1`): lo pone quien escribe, MAX+1 del mes y tipo. */
  poliza: PolizaKepler;
  /** Lo que la póliza suma a `kdc126`, por cuenta y su mayor. */
  kdc126: MovimientoCuenta[];
}

export type ResultadoPlan = { ok: true; plan: PlanFacturaNoFiscal } | { ok: false; motivo: string };

const centavos = (n: number): number => Math.round(n * 100);
const pesos = (c: number): number => c / 100;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Las 30 columnas de la cabecera que Kepler cambia al convertir (434 de 434 pares de la 03), más la serie `c5`.
 *
 * `[CSU.46]` Con los clientes con nombre (5,628 conversiones a mano desde el 1-oct, medidas el 2026-12-11):
 *  · `c19` no se pisa: es el descuento del ticket; sólo uno vacío va `'0'` (ver `TicketParaConvertir.descuento`);
 *  · `c86` es uno de los medios de pago (`c83`–`c88`) y la factura lo lleva vacío como a los otros cinco: 5,628 de 5,628
 *    con nombre y 3,391 de 3,392 CONTADO. En la 03 no salía entre las 30 porque sus tickets lo traían vacío;
 *  · `c32`, el nombre del maestro cuando lo hay (`MaestroDelCliente`);
 *  · `c92` va vacía: 7,980 de 7,980 conversiones de Kepler desde el 1-sep, sin las de la Suite. Sólo 2 tickets traían un
 *    valor, y en los dos la factura quedó vacía (medido el 2026-12-11, al clasificar las diferencias de `csu38`).
 * ⭐ `c27` (la apertura) NO se pisa: la factura copia la del ticket TAL COMO ESTÁ al convertir. El ticket nace con ella
 * vacía y el corte la llena (`ticket-kepler.armador.ts`, MCP.40): convertida antes del documento del corte (`U-D-23`) de
 * su apertura, la factura sale vacía (5,562 de 5,562); después, con la apertura (154 de 154 el mismo día, 447 de 448 otro
 * día). Como el clon sale del ticket vivo, sale bien sin regla aquí.
 */
export function columnasCabecera(t: TicketParaConvertir, d: MaestroDelCliente, cap: CapturaFactura): Record<string, Valor> {
  const nombre = d.nombre?.trim();
  return {
    c4: 12, c5: 1, c6: cap.folio, c9: t.fecha,
    ...((t.descuento ?? '').trim() === '' ? { c19: '0' } : {}), c20: '0', c21: '0', c31: 'Fac',
    ...(nombre ? { c32: nombre } : {}),
    c33: d.calle.trim(), c34: d.ciudad.trim(), c35: `${d.estado.trim()} ${d.cp.trim()}`.trim(),
    c36: 'D', c37: 10, c38: t.caja, c39: t.folio,
    c41: '2000-01-01', c42: pesos(centavos(t.total)), c43: 'N', c44: '', c62: '', c63: 'UD1201-',
    c67: cap.usuario, c68: cap.fechaCaptura, c69: cap.hora,
    c80: '', c83: '', c84: '', c85: '', c86: '', c87: '', c88: '', c92: '', c97: '',
  };
}

/** Las columnas de un renglón de la factura (58 iguales al ticket en 4,196 de 4,196; éstas cambian). */
export function columnasRenglon(t: TicketParaConvertir, r: RenglonParaConvertir, cap: CapturaFactura): Record<string, Valor> {
  return {
    c4: 12, c5: 1, c6: cap.folio,
    c19: 'D', c20: 10, c21: t.caja, c22: t.folio, c23: r.renglon,
    c24: r.cantidad, c31: r.cantidad, c32: t.fecha, c50: Math.round(r.costo * 100) / 100,
  };
}

/**
 * `[MCP.40.1.2]` Opciones del plan. `cuentaVentas`: la cuenta de ventas de la póliza cuando NO es la del catálogo.
 * Medido en la 01 (nov–dic 2026): la ruta vecinal usa `401-004` en 762 de 788 facturas y tres clientes van siempre a
 * `401-001`; la cuenta es POR CLIENTE y la decide quien llama (la de la última factura del cliente). Sin opción,
 * la del catálogo, como CSU.
 */
export interface OpcionesFactura { cuentaVentas?: string }

const CUENTA_VENTAS = /^\d{3}(-\d{3})?$/;

/** `cuenta: null` = cliente sin grupo: la del catálogo de la `UD1201`. `motivo` nombra las tablas; `causa` lo dice en llano. */
export type CuentaDelGrupo = { ok: true; cuenta: string | null } | { ok: false; motivo: string; causa: string };

/**
 * `[MCP.64]` La cuenta de ventas sale del grupo del cliente: `kdud.c13` → `kduj.c3` (CSU.46, D4: 5,592 de 5,596 facturas
 * hechas a mano; sin grupo, la del catálogo, 52 de 52). Mudada de `tickets-con-nombre.ts` de finanzas para que Cortes y la
 * preventa usen UNA regla (ley 9). ⛔ Un grupo que no está, está repetido o no trae una cuenta no se adivina.
 */
export function cuentaVentasDelGrupo(grupoCrudo: unknown, cuentasCrudas: readonly unknown[] | null | undefined): CuentaDelGrupo {
  const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
  const grupo = texto(grupoCrudo);
  if (!grupo) return { ok: true, cuenta: null };
  const cuentas = (cuentasCrudas ?? []).map(texto);
  if (cuentas.length === 0) {
    return {
      ok: false,
      motivo: `El grupo ${grupo} del cliente no está en el catálogo de grupos de la sucursal (kduj): no se sabe a qué cuenta de ventas va`,
      causa: `El grupo ${grupo} de su cliente no está en el catálogo de grupos de la sucursal en Kepler: no se sabe a qué cuenta va la venta.`,
    };
  }
  if (cuentas.length > 1) {
    return {
      ok: false,
      motivo: `El grupo ${grupo} está más de una vez en el catálogo de grupos de la sucursal (kduj)`,
      causa: `El grupo ${grupo} de su cliente está dos veces en el catálogo de grupos de la sucursal en Kepler.`,
    };
  }
  if (!CUENTA_VENTAS.test(cuentas[0])) {
    return {
      ok: false,
      motivo: `El grupo ${grupo} no trae una cuenta de ventas válida en el catálogo de grupos (kduj): «${cuentas[0]}»`,
      causa: `El grupo ${grupo} de su cliente no trae una cuenta de ventas válida en Kepler («${cuentas[0]}»).`,
    };
  }
  return { ok: true, cuenta: cuentas[0] };
}

/**
 * `[CSU.46]` El concepto de la póliza (`c6`) es el nombre a 40 caracteres: medido contra prod el 2026-12-11, en las pólizas
 * de la U-D-12 de noviembre el más largo mide 40 (65 de 8,499) y ninguno termina en espacio, mientras que la factura
 * (`kdm1.c32`) guarda nombres de hasta 45.
 */
export const LARGO_CONCEPTO_POLIZA = 40;

/** La póliza de diario de la factura: los renglones en cero no se escriben (medido en las 8 pólizas de la 03 de hoy). */
export function polizaDeLaFactura(t: TicketParaConvertir, cat: CatalogoUD12, folio: string, op: OpcionesFactura = {}): PolizaKepler {
  const total = centavos(t.total), iva = centavos(t.iva), ieps = centavos(t.ieps);
  const ventas = op.cuentaVentas ?? cat.ventas;
  const concepto = t.cliente.trim().slice(0, LARGO_CONCEPTO_POLIZA).trimEnd();
  const asientos: [string, 'C' | 'A', number][] = [
    [cat.cargo, 'C', total], [cat.iva, 'A', iva], [cat.ieps, 'A', ieps], [ventas, 'A', total - iva - ieps],
  ];
  const renglones = asientos.filter(([, , c]) => c !== 0).map(([cuenta, ca, c], i) => ({
    c2: t.fecha, c3: cuenta, c4: ca, c5: pesos(c), c6: concepto, c7: '', c8: 'D', c9: pesos(c), c10: i + 1,
    c14: t.sucursal, c15: 'U', c16: 'D', c17: '12', c18: '1', c19: folio, c23: '0',
  }));
  return { tipo: 'D', fecha: t.fecha, renglones };
}

/** Por qué no se puede armar (o `null`): lo que no es lo medido no se escribe. */
export function motivoParaNoConvertir(t: TicketParaConvertir, cat: CatalogoUD12, cap: CapturaFactura): string | null {
  const m = CATALOGO_UD12_MEDIDO;
  if (cat.cargo !== m.cargo || cat.ventas !== m.ventas || cat.iva !== m.iva || cat.ieps !== m.ieps || cat.afectaCartera !== m.afectaCartera) {
    return `El catálogo de la UD1201 en ${t.sucursal} no es el medido (${cat.cargo}/${cat.ventas}/${cat.iva}/${cat.ieps}, cartera ${cat.afectaCartera ? 'sí' : 'no'})`;
  }
  if (t.estado !== 'A' && t.estado !== 'N') return `El ticket está en «${t.estado}», no en A ni N`;
  if (!FECHA.test(t.fecha) || !tablaPolizaDelMes(t.fecha)) return `Fecha del ticket inválida: «${t.fecha}»`;
  if (!FECHA.test(cap.fechaCaptura) || !/^\d{2}:\d{2}$/.test(cap.hora)) return 'Fecha u hora de captura inválidas';
  if (!/^\d{7}$/.test(cap.folio)) return `Folio inválido: «${cap.folio}»`;
  if (!t.renglones.length) return 'El ticket no tiene renglones';
  const sinPendiente = t.renglones.filter((r) => r.pendiente !== r.cantidad);
  if (sinPendiente.length) return `Renglones no pendientes completos: ${sinPendiente.map((r) => r.renglon).join(', ')}`;
  if (centavos(t.saldo) !== centavos(t.total)) return `El saldo ($${t.saldo}) no es el total ($${t.total})`;
  if (centavos(t.total) - centavos(t.iva) - centavos(t.ieps) <= 0) return 'El subtotal (total − IVA − IEPS) no es positivo';
  return null;
}

export function planFacturaNoFiscal(
  t: TicketParaConvertir, cat: CatalogoUD12, d: MaestroDelCliente, cap: CapturaFactura, op: OpcionesFactura = {},
): ResultadoPlan {
  const motivo = motivoParaNoConvertir(t, cat, cap);
  if (motivo) return { ok: false, motivo };
  if (op.cuentaVentas !== undefined && !/^\d{3}(-\d{3})?$/.test(op.cuentaVentas)) {
    return { ok: false, motivo: `Cuenta de ventas inválida: «${op.cuentaVentas}»` };
  }
  // [CSU.46] La póliza lleva el nombre que lleva la factura: el del maestro si lo hay.
  const poliza = polizaDeLaFactura({ ...t, cliente: d.nombre?.trim() || t.cliente }, cat, cap.folio, op);
  return {
    ok: true,
    plan: {
      cabecera: columnasCabecera(t, d, cap),
      renglones: t.renglones.map((r) => ({ renglon: r.renglon, columnas: columnasRenglon(t, r, cap) })),
      cierreTicket: {
        cabecera: { c42: 0, c43: 'F' },
        esperado: { c43: t.estado, c42: pesos(centavos(t.saldo)) },
        renglones: t.renglones.map((r) => ({ renglon: r.renglon, c24: 0, esperado_c24: r.pendiente })),
      },
      tablaPoliza: tablaPolizaDelMes(t.fecha) as string,
      poliza,
      kdc126: movimientosKdc126(poliza),
    },
  };
}
