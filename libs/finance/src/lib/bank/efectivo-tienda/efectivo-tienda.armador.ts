import type { DepositoEfectivoDto, DiaEfectivoDto, EfectivoTiendaDto } from '@megadulces/contracts';

import { canalDelDeposito, llaveDelRenglon, VENTANA_LLAVE_DIAS } from './efectivo-tienda.llave';
import { VENTANA_COBRO_DIAS, type HechosEfectivoTienda } from './efectivo-tienda.query';

/**
 * `[CB.132.1]` — **La respuesta de «Efectivo de tienda», desde los hechos.** Pura.
 *
 * Por cada depósito en efectivo: su llave (si la trae) y su testigo, el cobro que la tienda tecleó por el mismo importe
 * en la misma cuenta (±3 días). Por cada día de venta con llave: lo depositado contra el efectivo de su arqueo.
 * ⛔ Nada se adivina: dos cobros posibles no eligen testigo (`cobros_candidatos` lo dice), y un día sin arqueo no cuadra.
 */

const r2 = (n: number): number => Math.round(n * 100) / 100;
const cent = (n: number): number => Math.round(n * 100);
const diasEntre = (a: string, b: string): number =>
  Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

export function armarEfectivoTienda(h: HechosEfectivoTienda): EfectivoTiendaDto {
  // Sin las claves leídas no se sabe si es un cliente: la llave pegada al folio no se elige.
  const esClaveDeCliente = (clave: string): boolean => h.clavesDeCliente?.has(clave) ?? true;
  const depositos: DepositoEfectivoDto[] = h.renglones.map((r) => {
    const llave = llaveDelRenglon(r, h.sucursales, esClaveDeCliente);
    let testigo: DepositoEfectivoDto['testigo'] = null;
    let candidatos: number | null = null;
    if (llave) {
      const posibles = h.cobros.filter((c) =>
        c.cuenta === r.cuenta && cent(c.importe) === cent(r.importe) && Math.abs(diasEntre(c.fecha, r.fecha)) <= VENTANA_COBRO_DIAS);
      candidatos = posibles.length;
      if (posibles.length === 1) {
        const c = posibles[0];
        testigo = { sucursal: c.sucursal, folio: c.folio, dias_venta: c.dias_venta, coincide: c.sucursal === llave.sucursal && c.dias_venta.includes(llave.dia_venta) };
      }
    }
    return {
      renglon_banco: r.id, movimiento: r.movimiento, banco: r.banco, cuenta: r.cuenta, fecha_banco: r.fecha,
      importe_con_impuestos: r2(r.importe), canal: canalDelDeposito(r.concepto), concepto: r.concepto, llave, testigo, cobros_candidatos: candidatos,
    };
  });

  const porDia = new Map<string, { sucursal: string; dia_venta: string; depositado: number; depositos: number }>();
  for (const d of depositos) {
    if (!d.llave) continue;
    const k = `${d.llave.sucursal}|${d.llave.dia_venta}`;
    const g = porDia.get(k) ?? { sucursal: d.llave.sucursal, dia_venta: d.llave.dia_venta, depositado: 0, depositos: 0 };
    g.depositado += d.importe_con_impuestos;
    g.depositos += 1;
    porDia.set(k, g);
  }
  const noCuadra = (x: DiaEfectivoDto): boolean => x.diferencia === null || cent(x.diferencia) !== 0;
  const dias: DiaEfectivoDto[] = [...porDia.entries()].map(([k, g]) => {
    const arq = h.arqueo.get(k);
    const efectivo = arq === undefined ? null : r2(arq);
    return { ...g, depositado: r2(g.depositado), efectivo_arqueo: efectivo, diferencia: efectivo === null ? null : r2(g.depositado - efectivo) };
  }).sort((a, b) => Number(noCuadra(b)) - Number(noCuadra(a)) || b.dia_venta.localeCompare(a.dia_venta) || a.sucursal.localeCompare(b.sucursal));

  const rango = (d: DepositoEfectivoDto): number => (!d.llave ? 2 : d.testigo && !d.testigo.coincide ? 0 : 1);
  depositos.sort((a, b) => rango(a) - rango(b) || b.fecha_banco.localeCompare(a.fecha_banco) || b.importe_con_impuestos - a.importe_con_impuestos);

  const conLlave = depositos.filter((d) => d.llave);
  return {
    desde: h.desde,
    hasta: h.hasta,
    descarga_hasta: h.descargaHasta,
    ventana_dias: VENTANA_LLAVE_DIAS,
    resumen: {
      depositos: depositos.length,
      importe: r2(depositos.reduce((s, d) => s + d.importe_con_impuestos, 0)),
      con_llave: conLlave.length,
      importe_con_llave: r2(conLlave.reduce((s, d) => s + d.importe_con_impuestos, 0)),
      dias_que_no_cuadran: dias.filter(noCuadra).length,
      testigos_que_no_coinciden: conLlave.filter((d) => d.testigo && !d.testigo.coincide).length,
    },
    dias,
    depositos,
  };
}
