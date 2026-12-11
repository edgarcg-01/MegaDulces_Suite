/* eslint-disable no-console */
/**
 * `[CC.38]` ⛔⛔ **CANCELA DE VERDAD en Kepler un cobro `U-A-7` que escribió la Suite y que Kepler no pudo timbrar.
 * CONFIRMA. NO DESHACE.**
 *
 * Corre `cancelarCobroSinTimbre`, el método de producción, sin cambiarle nada. Hermano de `ensayo-cancelar-sin-timbre.ts`,
 * que corre lo mismo y deshace: **se ensaya primero**. Deja el cobro como Kepler deja los suyos sin timbre (`C`, en
 * cero, sin aplicaciones ni póliza, con la ficha sin timbrar) y la factura vuelve a deber lo suyo, para que una persona
 * lo capture por el camino de Kepler, que captura y timbra de un tirón.
 *
 * ⛔ Se niega solo si la ficha tiene folio fiscal o sello (un CFDI vivo se cancela por Kepler ante el SAT), si no lo
 * escribió la Suite o si la referencia no es la pedida.
 * ⛔ Después, el espejo: comprobar en `kepler_ods` que las aplicaciones (`kdm5`) y la póliza también se fueron. Si el
 * espejo no ve los `DELETE` (CC.30), la factura aparece pagada en la Suite hasta que se limpie.
 *
 * Entrada por stdin, una línea cada una:
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { "sucursal":"08", "folio":"0000667", "referencia":"SUITE-R0-C2023-1049" }
 * Y **el argumento `--cancelar-de-verdad`**: sin él, no hace nada y lo dice.
 */
import * as readline from 'node:readline';

import { KeplerCobroSinkAdapter, type CancelacionSinTimbre } from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';
import { referenciaSinTimbre } from '../../../libs/finance/src/lib/customer-ledger/cancelar-cobro-sin-timbre';
import { estadoDelCobro } from './cancelar-sin-timbre.estado';

class Cancelacion extends KeplerCobroSinkAdapter {
  constructor(private readonly url: string, private readonly sucursal: string) { super(); }
  protected override get env(): NodeJS.ProcessEnv {
    return { ...process.env, [`KEPLER_COBRO_CANCELAR_SIN_TIMBRE_${this.sucursal}`]: 'encendida', [`KEPLER_PUSH_URL_${this.sucursal}`]: this.url } as NodeJS.ProcessEnv;
  }
}

async function main(): Promise<void> {
  if (!process.argv.includes('--cancelar-de-verdad')) {
    console.log('Sin --cancelar-de-verdad no se cancela nada. Para ensayar sin dejar nada, usa ensayo-cancelar-sin-timbre.ts.');
    return;
  }
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const e = JSON.parse(json) as CancelacionSinTimbre;
  if (!e.sucursal || !e.folio || !e.referencia) throw new Error('El JSON pide sucursal, folio y referencia');

  console.log('ANTES', JSON.stringify(await estadoDelCobro(url, e)));
  const sink = new Cancelacion(url, e.sucursal);
  const r = await sink.cancelarCobroSinTimbre(e);
  console.log(JSON.stringify({ resultado: r }, null, 1));
  const d = await estadoDelCobro(url, e);
  console.log('DESPUÉS', JSON.stringify(d));
  if (r.estado === 'cancelado') {
    const ok = d.kdm1?.estatus === 'C' && Number(d.kdm1.total) === 0 && d.kdm1.referencia === referenciaSinTimbre(e.folio)
      && Number(d.kdue?.saldo) === 0 && d.aplicaciones === 0 && d.poliza === 0 && d.fichas.length === 1 && !d.fichas[0].uuid;
    console.log(`TESTIGO tras confirmar: ${ok ? 'quedó como Kepler deja sus cobros sin timbre' : '⛔ NO quedó como se esperaba'}`);
    if (!ok) process.exitCode = 1;
  }
  await sink.onModuleDestroy();
}

main().catch((err) => { console.error(`ERROR: ${(err as Error).message}`); process.exit(1); });
