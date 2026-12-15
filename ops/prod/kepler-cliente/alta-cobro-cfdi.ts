/**
 * `[CC.40]` El alta de un cobro CFDI pedida a Kepler (`libKDoc.DocNew`), desde `md`.
 *
 * Sin bandera, SÓLO LEE: el banco, el folio que sigue y que nadie lo haya capturado (en el Postgres de la
 * sucursal, dentro de una transacción de sólo lectura) y los datos del cliente (`GetDatosCliente`). Arma el
 * formulario y muestra qué daría de alta. No manda `DocNew`.
 *
 * Con `--ensayar`, además corre en una sesión los tres turnos que la pantalla hace antes de `DocNew`
 * (configuración, datos del cliente, reinicio + configuración) y vuelve a armar el formulario; tampoco
 * manda `DocNew`.
 *
 * Con `--dar-de-alta` y `CONFIRMO=<sucursal>/<cliente>/<total>` igual a la entrada, manda `DocNew`:
 * **Kepler escribe y TIMBRA un CFDI ante el SAT; no hay ROLLBACK**. La vuelta atrás es la cancelación de
 * Kepler. Después verifica en el Postgres de la sucursal qué cobro quedó.
 *
 *   node ops/prod/kepler-cliente/empaquetar.js alta-cobro-cfdi.ts /tmp/alta.cjs
 *   printf '%s\n' '<contraseña del usuario de Kepler>' | \
 *     KEPLER_PG_URL=… KEPLER_HOST=… KEPLER_USUARIO=… KEPLER_ROL=… KEPLER_NOMBRE_USUARIO=… \
 *     NOMBRE_SUCURSAL=… HOY=YYYY-MM-DD REGIMENES=regimenes.json node alta.cjs entrada.json [--ensayar | --dar-de-alta]
 *
 * `regimenes.json` es el catálogo de regímenes fiscales de Kepler de la sucursal, clave → descripción, sacado del ODS
 * (`SELECT json_object_agg(btrim(c1), btrim(c2)) FROM kepler_ods.kdfe33satrf WHERE sucursal = '06'`).
 *
 * `entrada.json` es una `PeticionAltaCobroCfdi`. La contraseña entra por stdin y no se imprime; la URL de
 * Postgres sale del secreto `kepler-push` y tampoco se imprime.
 */
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import {
  darDeAltaCobroCfdi,
  prepararAltaCobroCfdi,
  verificarAltaCobroCfdi,
  type ContextoAltaKepler,
  type PeticionAltaCobroCfdi,
} from '../../../libs/finance/src/lib/customer-ledger/cobro-docnew.escritor';
import { buscar, elementos } from '../../../libs/platform-core/src/lib/kepler/cliente/mensaje';
import { leerStdin } from './contrasena';

function env(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) throw new Error(`falta ${nombre}`);
  return v;
}

(async () => {
  const [archivo, bandera] = process.argv.slice(2);
  if (!archivo) throw new Error('Uso: alta.cjs <entrada.json> [--ensayar | --dar-de-alta]');
  const p = JSON.parse(readFileSync(archivo, 'utf8')) as PeticionAltaCobroCfdi;
  const total = (Math.round(p.pagos.reduce((s, x) => s + x.monto, 0) * 100) / 100).toFixed(2);
  const darDeAlta = bandera === '--dar-de-alta';
  const ensayar = bandera === '--ensayar';
  if (bandera && !darDeAlta && !ensayar) throw new Error(`bandera desconocida «${bandera}»`);
  if (darDeAlta && process.env.CONFIRMO !== `${p.sucursal}/${p.cliente}/${total}`) {
    throw new Error(`--dar-de-alta exige CONFIRMO=${p.sucursal}/${p.cliente}/${total}`);
  }
  const contrasena = await leerStdin();
  if (!contrasena) throw new Error('falta la contraseña por stdin');

  const pg = new Client({ connectionString: env('KEPLER_PG_URL') });
  await pg.connect();
  try {
    await pg.query('BEGIN READ ONLY');
    const ctx: ContextoAltaKepler = {
      kepler: pg,
      nombreSucursal: env('NOMBRE_SUCURSAL'),
      sesion: { host: env('KEPLER_HOST'), usuario: env('KEPLER_USUARIO'), contrasena, rol: env('KEPLER_ROL'), nombreUsuario: env('KEPLER_NOMBRE_USUARIO') },
      hoy: env('HOY'),
      regimenes: JSON.parse(readFileSync(env('REGIMENES'), 'utf8')) as Record<string, string>,
    };
    const prep = await prepararAltaCobroCfdi(ctx, p);
    await pg.query('ROLLBACK');
    if (!prep.ok) {
      console.log(JSON.stringify({ preparado: false, motivo: prep.motivo }, null, 1));
      process.exitCode = 2;
      return;
    }
    const a = prep.valor;
    const cartera = elementos(buscar(a.formulario, 'k_movcartera')).map((r) => {
      const v = (n: string) => elementos(r).find((x) => x.nombre === n)?.valor ?? '';
      return { docto: v('k_docto'), saldo: v('k_saldom'), aplica: v('k_monto') || '0' };
    });
    console.log(JSON.stringify({
      preparado: true,
      sucursal: p.sucursal,
      cliente: p.cliente,
      fecha: p.fecha,
      fecha_pago: `${p.pago.fecha} ${p.pago.hora}`,
      forma_pago: p.pago.formaPago,
      banco: `${a.banco.codigo} ${a.banco.nombre} (${a.banco.moneda})`,
      folio_previsto: a.folioPrevisto,
      total: a.monto,
      facturas_que_paga: cartera.filter((c) => Number(c.aplica) > 0),
      facturas_abiertas: cartera.length,
    }, null, 1));
    if (ensayar) {
      const r = await darDeAltaCobroCfdi(ctx, a, { encendida: false, ensayo: true });
      console.log(JSON.stringify({ ensayo: r }, null, 1));
      if (r.estado !== 'ensayada') process.exitCode = 4;
      return;
    }
    if (!darDeAlta) {
      console.log('SIN ENVIAR: falta --dar-de-alta. Nada se escribió.');
      return;
    }

    const r = await darDeAltaCobroCfdi(ctx, a, { encendida: true });
    console.log(JSON.stringify({ docnew: r }, null, 1));
    const quedo = await verificarAltaCobroCfdi(pg, p);
    console.log(JSON.stringify({ en_kepler_desde_el_pago: quedo }, null, 1));
    if (r.estado !== 'alta') process.exitCode = 3;
  } finally {
    await pg.end();
  }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
