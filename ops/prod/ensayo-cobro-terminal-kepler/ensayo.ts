/**
 * `[CB.103]` **Ensayo del cobro de terminal `U-A-5` contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre el `KeplerCobroSinkAdapter` REAL —no una copia de su SQL—: el candado en vivo, la plantilla, los saldos de los
 * cortes, el folio del contador, los `INSERT` en `md` (documento, cartera, aplicaciones y póliza) y la suma a `kdc126`.
 * Lo único que cambia es `cerrar`: en vez de `COMMIT` revisa lo escrito leyéndolo de las tablas reales
 * (`kepler-cobro-sink.revision.ts`) y hace `ROLLBACK`. Ver `README.md` de esta carpeta.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor de la sucursal
 *   2. JSON: un arreglo de `EntregaCobroTerminal` ({ sucursal, deposito: {id, cuenta, fecha, importe}, diaVenta,
 *      aplicaciones: [{corte, referencia, importe}], vecinos: [{id, fecha, importe}] }), todos de esa sucursal. Cada uno
 *      en su propia transacción. `vecinos` (`[CB.103.2]`): los otros depósitos de la misma cuenta y sucursal a ±3 días,
 *      para el candado sumado; sin él, ese candado no tiene con quién sumar.
 *      Un elemento con `"tipo": 7` es un cobro a cliente (`EntregaCobro`: { tipo: 7, sucursal, cliente, fecha,
 *      facturas: [{tipo, serie, folio, monto}] }): corre `entregar`, el camino de `[CC.33]`, con la misma revisión.
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import {
  KeplerCobroSinkAdapter, type EntregaCobro, type EntregaCobroTerminal, type EscrituraCobroKepler,
} from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';
import { leerKdc126, revisarEscrituraCobro, type Kdc126Antes } from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.revision';
import { referenciaDeCobroTerminal, tablaDePoliza } from '../../../libs/finance/src/lib/customer-ledger/cobro.armador';

type Env = Readonly<Record<string, string | undefined>>;

class AdaptadorEnsayo extends KeplerCobroSinkAdapter {
  public fallas: string[] = [];
  public revisado: Record<string, unknown> | null = null;
  public deshecho = false;
  private w: EscrituraCobroKepler | null = null;
  private antes: Kdc126Antes = {};
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  reiniciar(): void { this.fallas = []; this.revisado = null; this.deshecho = false; this.w = null; this.antes = {}; }

  protected override async confirmar(c: PoolClient, w: EscrituraCobroKepler) {
    this.w = w;
    this.antes = await leerKdc126(c, w);   // ANTES de que confirmar sume: para medir lo que subió
    return super.confirmar(c, w);
  }

  /** ⛔⛔ Nunca confirma: revisa lo que quedó escrito DENTRO de la transacción y la deshace. */
  protected override async cerrar(c: PoolClient): Promise<void> {
    try {
      if (!this.w) throw new Error('cerrar sin escritura');
      const r = await revisarEscrituraCobro(c, this.w, this.antes);
      this.fallas = r.fallas;
      this.revisado = r.revisado;
    } catch (err) {
      this.fallas.push(`la revisión misma falló: ${(err as Error).message}`);
    } finally {
      await c.query('ROLLBACK');
      this.deshecho = true;
    }
  }
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const entregas = JSON.parse(json) as (EntregaCobroTerminal | (EntregaCobro & { tipo: 7 }))[];
  const sucursales = [...new Set(entregas.map((e) => e.sucursal))];
  if (sucursales.length !== 1) throw new Error(`Las entregas son de ${sucursales.length} sucursales: una URL es de un servidor`);
  const s = sucursales[0];
  const ad = new AdaptadorEnsayo({
    [`KEPLER_COBRO_TERMINAL_ESCRITURA_${s}`]: 'encendida', KEPLER_COBRO_ESCRITURA: 'encendida', [`KEPLER_PUSH_URL_${s}`]: url,
  });

  const { Client } = await import('pg');
  let quedo = 0;
  let malos = 0;
  for (const e of entregas) {
    ad.reiniciar();
    const ua7 = 'tipo' in e && e.tipo === 7;
    const tipo = ua7 ? 7 : 5;
    let ref: string;
    let fecha: string;
    let r: { estado: string };
    if ('tipo' in e && e.tipo === 7) {
      ref = e.referencia || `ENSAYO-${Date.now().toString(36)}`.slice(0, 20);
      fecha = e.fecha;
      r = await ad.entregar({ ...e, referencia: ref });
    } else {
      const t = e as EntregaCobroTerminal;
      ref = referenciaDeCobroTerminal(t.deposito.id);
      fecha = t.deposito.fecha;
      r = await ad.entregarTerminal(t);
    }
    // El control, con su propia conexión: después del ROLLBACK no quedó NADA con la referencia del ensayo. ⛔ No se mira
    // el folio ni el contador: en horario de captura una persona puede tomar el folio liberado (README del ensayo CC.23).
    const k = new Client({ connectionString: url });
    await k.connect();
    const n = async (sql: string, p: unknown[]): Promise<number> => Number((await k.query(sql, p)).rows[0].n);
    const control = {
      kdm1: await n(`SELECT count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = $3 AND btrim(c11) = $2`, [s, ref, tipo]),
      kdue: await n(`SELECT count(*)::int n FROM md.kdue WHERE c1 = $1 AND c3 = 'A' AND c4 = $3 AND btrim(c16) = $2`, [s, ref, tipo]),
      poliza: await n(`SELECT count(*)::int n FROM md.${tablaDePoliza(fecha)} WHERE c8 = 'I' AND btrim(c7) = $1`, [ref]),
    };
    await k.end();
    const restos = control.kdm1 + control.kdue + control.poliza;
    quedo += restos;
    const verde = r?.estado === 'escrito' && ad.deshecho && !ad.fallas.length;
    if (!verde) malos += 1;
    console.log(JSON.stringify({
      cobro: `U-A-${tipo} ${fecha}`, referencia: ref, resultado: r,
      deshecho: ad.deshecho, fallas: ad.fallas, revisado: ad.revisado, control_despues_del_rollback: control,
    }, null, 1));
  }
  await ad.onModuleDestroy();
  console.log(`CONTROL: filas con la referencia de los ensayos en Kepler después del ROLLBACK = ${quedo} · entregas no verdes = ${malos} de ${entregas.length}`);
  if (quedo !== 0) process.exitCode = 2;
  else if (malos) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
