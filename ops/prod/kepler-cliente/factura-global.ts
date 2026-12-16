/**
 * `[CSU.GL.3.1]` La factura global de contado pedida a Kepler desde un script: el que usa el ENSAYO en la copia (anexo TF §8i).
 *
 *   node factura-global.cjs <sucursal> <AAAA-MM-DD>     sólo lee bases de datos: qué tickets y qué encabezado
 *   … --preparar      además le pregunta a Kepler cada ticket y arma la solicitud (sólo consultas, por el puerto 1801)
 *   … --ensayar       además corre todo lo que va antes del alta, menos el alta
 *   … --dar-de-alta   la pide. ⛔ Kepler la escribe y la TIMBRA: no hay ROLLBACK
 *
 * ⛔ `--dar-de-alta` es sólo para la copia: exige `KEPLER_ES_COPIA` igual a `KEPLER_HOST`. En una sucursal de verdad la global se
 * pide desde la pantalla, con su interruptor y su bitácora. ⛔ Nada que hable con el 1801 de una sucursal en horario hábil.
 *
 *   node ops/prod/kepler-cliente/empaquetar.js factura-global.ts /tmp/fg.cjs
 *   printf '%s\n' '<contraseña del usuario de Kepler>' | SUITE_PG_URL=… KEPLER_PG_URL=… KEPLER_HOST=… KEPLER_USUARIO=… \
 *     KEPLER_ROL=… KEPLER_NOMBRE_USUARIO=… node fg.cjs 04 2027-01-05 --ensayar
 *
 * `SUITE_PG_URL` es donde está `kepler_ods`. Al ensayar, la copia misma, con vistas `kepler_ods.*` sobre sus tablas `md.*`: el
 * ODS de la Suite ya sabe que ese día se timbró. La contraseña entra por stdin; ni ella ni las URL se imprimen, ni lo que
 * contesta Kepler.
 */
import { Client } from 'pg';

import {
  concluirFacturaGlobal, globalesDelDia, pedirFacturaGlobal, prepararFacturaGlobal, ticketsDeLaGlobal, type ContextoFacturaGlobal,
} from '../../../libs/finance/src/lib/cortes-sucursales/factura-global.escritor';
import { encabezadoFacturaGlobal, SQL_ENCABEZADO_FACTURA_GLOBAL } from '../../../libs/finance/src/lib/cortes-sucursales/factura-global.encabezado';
import { parametrosFacturaGlobal, type HechosTicketFacturaGlobal } from '../../../libs/finance/src/lib/cortes-sucursales/factura-global';
import { SQL_TICKETS_FACTURA_GLOBAL } from '../../../libs/finance/src/lib/cortes-sucursales/factura-global.sql';
import { leerStdin } from './contrasena';

const MODOS = ['--preparar', '--ensayar', '--dar-de-alta'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';

function env(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) throw new Error(`falta ${nombre}`);
  return v;
}
const decir = (x: unknown): void => console.log(JSON.stringify(x, null, 1));
/** Las consultas de la API usan `?`; `pg`, `$1`. */
const aPg = (sql: string): string => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

async function soloLectura(url: string): Promise<Client> {
  const c = new Client({ connectionString: url, statement_timeout: 60_000, application_name: 'csugl3-factura-global' });
  await c.connect();
  await c.query('SET default_transaction_read_only = on');
  return c;
}

async function correr(): Promise<void> {
  const [sucursal, dia, modo] = process.argv.slice(2);
  if (!/^0[1-9]$/.test(sucursal ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(dia ?? '') || (modo && !MODOS.includes(modo))) {
    throw new Error(`Uso: factura-global.cjs <sucursal> <AAAA-MM-DD> [${MODOS.join(' | ')}]`);
  }
  const darDeAlta = modo === '--dar-de-alta';
  if (darDeAlta && env('KEPLER_ES_COPIA') !== env('KEPLER_HOST')) {
    throw new Error('--dar-de-alta es sólo para la copia: KEPLER_ES_COPIA no es el servidor al que apunta KEPLER_HOST');
  }

  const suite = await soloLectura(env('SUITE_PG_URL'));
  let kepler: Client | undefined;
  try {
    await suite.query(`SELECT set_config('app.tenant_id', $1, false)`, [TENANT]);
    const encabezado = encabezadoFacturaGlobal(sucursal, (await suite.query(aPg(SQL_ENCABEZADO_FACTURA_GLOBAL), [sucursal])).rows);
    const hechos = (await suite.query(aPg(SQL_TICKETS_FACTURA_GLOBAL), parametrosFacturaGlobal([sucursal], dia, dia))).rows as HechosTicketFacturaGlobal[];
    const t = ticketsDeLaGlobal(hechos);
    if (!encabezado.ok || !t.ok) {
      decir({ preparada: false, motivo: !encabezado.ok ? encabezado.motivo : !t.ok ? t.motivo : '' });
      process.exitCode = 2;
      return;
    }
    const suma = (t.tickets.reduce((s, x) => s + Math.round(x.importe * 100), 0) / 100).toFixed(2);
    decir({ sucursal, dia, tickets: t.tickets.length, suma, fuera: t.fuera.length, almacen: encabezado.valor.almacen.codigo, vendedor: encabezado.valor.cliente.agente.codigo });
    if (!modo) return;

    const contrasena = await leerStdin();
    if (!contrasena) throw new Error('falta la contraseña por stdin');
    kepler = await soloLectura(env('KEPLER_PG_URL'));
    const ctx: ContextoFacturaGlobal = {
      kepler,
      encabezado: encabezado.valor,
      sesion: { host: env('KEPLER_HOST'), puerto: Number(process.env['KEPLER_PUERTO']) || undefined, usuario: env('KEPLER_USUARIO'), contrasena, rol: env('KEPLER_ROL'), nombreUsuario: env('KEPLER_NOMBRE_USUARIO') },
      hoy: process.env['HOY']?.trim() || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }),
    };
    let t0 = Date.now();
    const segundos = (): number => { const s = (Date.now() - t0) / 1000; t0 = Date.now(); return Math.round(s * 10) / 10; };
    const p = await prepararFacturaGlobal(ctx, { sucursal, dia, tickets: t.tickets, fuera: t.fuera });
    if (!p.ok) {
      decir({ preparada: false, motivo: p.motivo, segundos: segundos() });
      process.exitCode = 2;
      return;
    }
    const total = p.valor.totales.total.toFixed(2);
    decir({ preparada: true, folio_previsto: p.valor.folioPrevisto, renglones: p.valor.renglones, totales: p.valor.totales, segundos: segundos() });
    if (modo === '--preparar') return;

    if (darDeAlta) {
      const confirmo = `${sucursal}/${dia}/${t.tickets.length}/${total}`;
      if (process.env['CONFIRMO'] !== confirmo) throw new Error(`--dar-de-alta exige CONFIRMO=${confirmo}`);
    }
    const r = await pedirFacturaGlobal(ctx, p.valor, { encendida: darDeAlta, ensayo: !darDeAlta });
    decir({ respuesta: r, segundos: segundos() });
    if (!darDeAlta) {
      if (r.estado !== 'ensayada') process.exitCode = 4;
      return;
    }
    const enKepler = await globalesDelDia(kepler, sucursal, dia);
    const c = concluirFacturaGlobal(p.valor, r, enKepler);
    decir({ en_kepler: enKepler, conclusion: c });
    if (c.estado !== 'escrita' || c.avisos.length) process.exitCode = 3;
  } finally {
    await suite.end();
    await kepler?.end();
  }
}

correr().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
