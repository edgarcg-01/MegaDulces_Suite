/**
 * `[CB.62.11b]` **Qué pagos escribiría la Suite para terminar los gastos que Finanzas dejó a medias.**
 * Sólo lectura: fuerza `default_transaction_read_only` y no escribe nada.
 *
 * Usa las piezas REALES del repo —`leerPropuesta`, `leerGastoDeFinanzas` y `pagosQueFaltan`—, no una copia.
 * Lo que imprime es lo mismo que decidiría el endpoint `POST comisiones-kepler/terminar-finanzas`.
 *
 * ```bash
 * npx esbuild ops/prod/ensayo-terminar-finanzas/que-se-pagaria.ts --bundle --platform=node \
 *   --tsconfig=tsconfig.base.json --external:pg --external:knex --outfile=<scratchpad>/pagaria.cjs
 * NODE_PATH=node_modules DATABASE_URL=<url de sólo lectura> node <scratchpad>/pagaria.cjs [dias]
 * ```
 *
 * ⛔⛔ **Este ensayo NO prueba la escritura.** El `X-D-26` tiene su propio ensayo verde contra el Kepler vivo
 * (`ops/prod/ensayo-pago-kepler/`). Lo que prueba esto es **la decisión**: qué gastos se pueden terminar y por
 * cuánto. Lo que prueba la cadena es el canario: un gasto real, revisado documento por documento.
 *
 * ── Por qué este ensayo existe, que es la lección ────────────────────────────────────────────────────────────
 * La primera medición de D1 se hizo con un `~` escrito a mano en SQL, y ese patrón **no veía
 * `COM. VTA. NAL. AMEX`** (singular, con puntos). Resultado: 14 gastos parecían traer un renglón sin ningún
 * cargo del banco, y se publicó como un misterio sobre la captura de Finanzas. Era el instrumento. El lector
 * del producto (`comisiones-kepler.armador.ts`) sí entiende AMEX.
 *
 * ⭐ Por eso acá **no se escribe ninguna consulta propia para los cargos**: el pool sale de `leerPropuesta`.
 * Un ensayo que arma su propio universo mide su universo, no el del sistema.
 */
import knexLib from 'knex';
import { leerGastoDeFinanzas, leerPropuesta } from '../../../libs/finance/src/lib/bank/comisiones-kepler/comisiones-kepler.query';
import { gastoDeFinanzasDelDia, pagosQueFaltan } from '../../../libs/finance/src/lib/bank/comisiones-kepler/terminar-gasto-de-finanzas';

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const m = (x: number): string => `$${Number(x).toFixed(2)}`;
const cent = (n: unknown): number => Math.round(Number(n) * 100);

async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('falta DATABASE_URL');
  const dias = Number(process.argv[2] || 30);
  const db = knexLib({
    client: 'pg',
    connection: url,
    pool: {
      min: 0, max: 2,
      // ⛔ El candado del ensayo: la sesión entera es de sólo lectura. Un `INSERT` acá falla, no «se cuida».
      afterCreate: (conn: unknown, done: (e?: Error) => void) => {
        (conn as { query: (q: string, cb: (e?: Error) => void) => void })
          .query('SET default_transaction_read_only = on', (e?: Error) => done(e));
      },
    },
  });

  const si = (await db.raw('SELECT system_identifier FROM pg_control_system()')).rows[0].system_identifier;
  console.log(`base: ${new URL(url).host} · system_identifier ${si}\n`);

  const hoy = new Date();
  const hasta = hoy.toISOString().slice(0, 10);
  const desde = new Date(hoy.getTime() - dias * 86400000).toISOString().slice(0, 10);
  const p = await leerPropuesta(db, TENANT, desde, hasta);
  console.log(`ventana ${p.desde} a ${p.hasta} · ${p.dias.length} dias · ${p.resumen.cargos} cargos
`);
  let ok = 0, no = 0, pesosOk = 0;
  const motivos = new Map<string, number>();

  for (const d of p.dias) {
    const g = gastoDeFinanzasDelDia(d.cargos);
    if (!('folio' in g)) continue;
    if (!d.cargos.some((c) => !c.kepler_pago)) continue;

    const gasto = await leerGastoDeFinanzas(db, d.sucursal, g.folio);
    if (!gasto) {
      no++; motivos.set('el gasto no tiene una CxP viva', (motivos.get('el gasto no tiene una CxP viva') ?? 0) + 1);
      continue;
    }
    const r = pagosQueFaltan(gasto, d.cargos, d.banco);
    if (!r.ok) {
      no++;
      const k = r.motivos[0].replace(/\$[\d,.]+/g, '$X').replace(/\b\d{4,}\b/g, 'NNNN').replace(/ [0-9a-f-]{8,}/g, ' ID');
      motivos.set(k, (motivos.get(k) ?? 0) + 1);
      continue;
    }
    ok++; pesosOk += r.total;
    const cierra = cent(r.total) === cent(gasto.saldo);
    console.log(`${d.sucursal}/${gasto.folio}  ${d.dia_venta}  ${r.pagos.length} pagos  ${m(r.total)}` +
      (cierra ? '  = saldo de la CxP' : `  ⛔ NO cierra: saldo ${m(gasto.saldo)}`));
    for (const pago of r.pagos) {
      console.log(`     ${pago.fecha}  ${pago.referencia.padEnd(11)} ${m(pago.importe).padStart(11)}  ${pago.banco} ${pago.cuenta}`);
    }
  }

  console.log(`\n── se pueden terminar: ${ok} gastos · ${m(pesosOk)} ──`);
  console.log(`── se niegan: ${no} ──`);
  for (const [k, n] of [...motivos].sort((a, b) => b[1] - a[1])) console.log(`   ${String(n).padStart(2)} × ${k}`);
  await db.destroy();
}

main().catch((e: unknown) => { console.error(e); process.exit(1); });
