import type { PeticionAltaCobroCfdi } from '../../customer-ledger/cobro-docnew.escritor';
import { validarFechaDelCobro } from '../../customer-ledger/cobro-docnew.escritor';
import { esFacturaFiscal, type PropuestaCobro } from './propuesta-cobro';

/**
 * `[CAU.1.3]` — **De la propuesta «lista» a la petición de alta que recibe el escritor de Kepler** (`cobro-docnew.escritor`).
 * Pura: sin red ni base. Lo que no está medido se niega aquí, antes de abrir una sesión con Kepler:
 *
 *  - **La forma de pago va con la descripción que Kepler muestra en su lista**, y esa descripción sale del catálogo SAT
 *    de Kepler que replica el ODS (`kepler_ods.kdfe33satfopg`, clave → descripción; el mismo en las nueve bases). Medido
 *    letra por letra contra el alta 08/U-A-7/0000671 del 2026-12-11 (`01` «Efectivo») y contra su ensayo con `03`. Una
 *    forma que no está en el catálogo se niega.
 *  - **La cuenta del banco necesita su clave en el catálogo de Kepler** (`kdb1.c1`). El escritor la vuelve a buscar en la
 *    base de la sucursal y niega si no está.
 *  - **La fecha del cobro** es la del depósito si Kepler la deja (hasta tres días atrás); si no, la de hoy. La fecha del
 *    pago, que declara el complemento, es siempre la del depósito.
 *  - **La hora del pago** es la que trae el banco. Si no la trae (7 de cada 10 depósitos, medido el 2026-12-14), va la
 *    hora del alta, que es lo que hace la persona: en los 1,832 cobros tecleados de 60 días las horas se reparten por la
 *    jornada, como la hora de captura (inferido, no medido en la pantalla). `hora_de` dice cuál de las dos fue.
 */

export interface DepositoParaAlta {
  /** `movement_date`, `YYYY-MM-DD`. */
  fecha: string;
  /** `movement_time` del banco (`HH:MM`), o `null`. */
  hora: string | null;
}

export interface PeticionArmada {
  peticion: PeticionAltaCobroCfdi;
  hora_de: 'banco' | 'alta';
}

export type ResultadoPeticion = { ok: true; valor: PeticionArmada } | { ok: false; motivo: string };

const HORA = /^([01]\d|2[0-3]):[0-5]\d/;

export function peticionDeAlta(
  propuesta: PropuestaCobro,
  deposito: DepositoParaAlta,
  banco: string | null | undefined,
  ahora: { hoy: string; hora: string },
  /** El catálogo de formas de pago de Kepler de la sucursal (`kepler_ods.kdfe33satfopg`): clave → descripción. */
  formas: Readonly<Record<string, string>>,
): ResultadoPeticion {
  if (propuesta.estado !== 'lista') return { ok: false, motivo: 'El depósito no tiene una propuesta lista: va a mano' };
  // `[CAU.4.5]` Con reparto, una línea por factura con lo que le toca; sin él, la factura exacta por el importe.
  const lineas = propuesta.reparto?.length
    ? propuesta.reparto.map((r) => ({ f: r.factura, monto: r.monto }))
    : [{ f: propuesta.factura, monto: propuesta.importe }];
  for (const { f } of lineas) {
    if (!esFacturaFiscal(f.doc_code)) return { ok: false, motivo: `La factura ${f.doc_code}-${f.folio} no es fiscal: su cobro no es CFDI, va a mano` };
  }
  const suma = lineas.reduce((t, l) => t + Math.round(l.monto * 100), 0);
  if (suma !== Math.round(propuesta.importe * 100)) {
    return { ok: false, motivo: `Lo aplicado a las facturas (${(suma / 100).toFixed(2)}) no es el depósito (${propuesta.importe.toFixed(2)})` };
  }
  const descripcion = (formas[propuesta.forma_pago] ?? '').trim();
  if (!descripcion) {
    return { ok: false, motivo: `La forma de pago ${propuesta.forma_pago || '(vacía)'} no está en el catálogo de Kepler: va a mano` };
  }
  const clave = (banco ?? '').trim();
  if (!clave) return { ok: false, motivo: 'La cuenta del banco no tiene su clave en el catálogo de Kepler' };
  if (!HORA.test(ahora.hora)) return { ok: false, motivo: `Hora del alta inválida («${ahora.hora}»)` };

  const hoyMalo = validarFechaDelCobro(ahora.hoy, ahora.hoy);
  if (hoyMalo) return { ok: false, motivo: hoyMalo };
  if (deposito.fecha > ahora.hoy) return { ok: false, motivo: `El depósito (${deposito.fecha}) es de una fecha futura` };
  const fecha = validarFechaDelCobro(deposito.fecha, ahora.hoy) ? ahora.hoy : deposito.fecha;

  const delBanco = deposito.hora && HORA.test(deposito.hora.trim()) ? deposito.hora.trim().slice(0, 5) : null;
  return {
    ok: true,
    valor: {
      hora_de: delBanco ? 'banco' : 'alta',
      peticion: {
        sucursal: propuesta.sucursal,
        cliente: propuesta.cliente,
        fecha,
        banco: clave,
        pagos: lineas.map((l) => ({ docto: `${l.f.doc_code}-${l.f.folio}`, monto: l.monto })),
        pago: {
          fecha: deposito.fecha,
          hora: delBanco ?? ahora.hora.slice(0, 5),
          formaPago: { clave: propuesta.forma_pago, descripcion },
        },
      },
    },
  };
}
