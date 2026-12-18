// [CG.38.1] Sin `import ... from 'vitest'`: la config usa `globals: true`. Importarlo hace que el
// archivo NO CARGUE y entonces reporta **0 tests**, no sus casos fallando.
import { readFileSync } from 'fs';
import { posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';

/**
 * `[RQ.15]` — El candado de la junta requisición ↔ orden de compra de Kepler.
 *
 * ⛔ De las once juntas que se midieron el 2026-10-09, ésta no estaba floja: **no existía**.
 * `commercial.purchase_requisitions` guardaba `ordered_at` y `ordered_by` —*cuándo* y *quién*—
 * y nunca **cuál** orden salió. Las 53 requisiciones ya `ordered`, por **$11,586,824**, no se
 * pueden seguir hasta la entrada de mercancía.
 *
 * ⚠️ Lo que protege este archivo es que el folio siga siendo OBLIGATORIO. Un campo opcional en
 * una junta que nadie llena se queda vacío: es exactamente lo que pasó con `ordered_at`, que sí
 * se llena y no sirve para seguir nada.
 */

const DIR = __dirname;
const SVC = readFileSync(join(DIR, 'commercial-replenishment.service.ts'), 'utf8');
const CTRL = readFileSync(join(DIR, 'commercial-replenishment.controller.ts'), 'utf8');
const MIG = readFileSync(join(DIR, '..', '..', '..', '..', '..', 'database', 'migrations-newdb', '20261009182516_requisicion_oc_kepler.js'), 'utf8');

/** Mide código, no redacción: los comentarios nombran las mismas palabras que las aserciones. */
function sinComentarios(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ').replace(/^\s*--.*$/gm, ' ');
}
const CODIGO = sinComentarios(SVC);
const MIG_SQL = sinComentarios(MIG);

/**
 * El cuerpo de la DECLARACIÓN del método (a 2 espacios, con sus modificadores), no de su primera
 * aparición. `[PQ.138]` (8d8e99537) metió una LLAMADA a `this.setEstado(` mil líneas antes de su
 * declaración, y el arnés leía el código de quien llama: la aserción de `oc_capturada_por` se puso
 * roja sin que el método cambiara.
 */
function cuerpo(nombre: string): string {
  const m = new RegExp(`\\n {2}(?:(?:public|private|protected|static|async) )*${nombre}\\(`).exec(CODIGO);
  if (!m) throw new Error(`No existe ${nombre}()`);
  const i = m.index + m[0].length - nombre.length - 1;
  const resto = CODIGO.slice(i + nombre.length);
  const fin = resto.search(/\n {2}(?:async |private |\/\*\* |[a-zA-Z]+\()/);
  return fin < 0 ? CODIGO.slice(i) : CODIGO.slice(i, i + nombre.length + fin);
}

describe('[RQ.15] el arnés', () => {
  it('encuentra el método y la migración', () => {
    expect(() => cuerpo('markOrdered')).not.toThrow();
    expect(MIG).toContain('oc_folio');
  });

  it('y falla fuerte si el método se renombra', () => {
    expect(() => cuerpo('noExisteEsto')).toThrow(/No existe/);
  });

  it('⛔ lee la DECLARACIÓN, no la primera llamada (hay `this.setEstado(` antes del método)', () => {
    expect(cuerpo('setEstado')).toMatch(/^setEstado\(id: string/);
  });
});

describe('[RQ.15] ⛔ el folio de la OC es OBLIGATORIO', () => {
  const c = cuerpo('markOrdered');

  it('⭐⭐ sin sucursal o sin folio, se rechaza', () => {
    // Un campo opcional en una junta que nadie llena se queda vacío. Es lo que ya pasó: la
    // capacidad de marcar ordenada existe desde RA.14 y ninguna pantalla la llama.
    expect(c).toMatch(/if \(!sucursal \|\| !folio\)/);
    expect(c).toContain('BadRequestException');
  });

  it('⛔ NEGATIVA: no hay un camino que ordene sin folio', () => {
    // Si quedara una sobrecarga sin argumentos, el freno sería decorativo.
    expect(c).not.toMatch(/markOrdered\(id\)\s*\{[\s\S]{0,80}setEstado\(id, 'approved', 'ordered'\)/);
    expect(c).toMatch(/setEstado\(id, 'approved', 'ordered', \{ oc_sucursal/);
  });

  it('⭐ y la ruta recibe el cuerpo: sin esto el controlador nunca se lo pasaría', () => {
    const i = CTRL.indexOf(`@Post('requisitions/:id/order')`);
    expect(i).toBeGreaterThan(0);
    const bloque = CTRL.slice(i, i + 700);
    expect(bloque).toContain('oc_sucursal');
    expect(bloque).toContain('oc_folio');
  });
});

describe('[RQ.15] la coordenada es de KEPLER, y va entera', () => {
  it('⛔ las DOS columnas o NINGUNA — media coordenada no identifica un documento', () => {
    // El folio se repite entre sucursales (lo midió la Fase CC con `doc_prefix`): uno suelto
    // apunta a varios documentos mientras se lee como si apuntara a uno.
    expect(MIG_SQL).toMatch(/CHECK \(\(oc_sucursal IS NULL AND oc_folio IS NULL\)/);
    expect(MIG_SQL).toMatch(/btrim\(COALESCE\(oc_sucursal,''\)\) <> ''/);
  });

  it('⭐ una OC sale de UNA requisición: índice único parcial', () => {
    expect(MIG_SQL).toMatch(/CREATE UNIQUE INDEX[\s\S]{0,140}oc_sucursal, oc_folio\)[\s\S]{0,60}WHERE oc_folio IS NOT NULL/);
  });

  it('⛔ NEGATIVA: no se crea una llave foránea — la OC vive en Kepler, no acá', () => {
    // ADR-040: integrar, no construir. Una FK exigiría una tabla propia de órdenes.
    expect(MIG_SQL).not.toMatch(/references|foreign/i);
  });
});

describe('[RQ.15] lo que no se capturó se DECLARA, no se inventa', () => {
  it('⭐⭐ nace NULLABLE y sin backfill', () => {
    // Las 53 `ordered` que ya existen no tienen de dónde sacar el folio: nadie lo capturó.
    // Inferirlo por cercanía de fecha e importe sería fabricar un vínculo que nadie verificó,
    // en la columna que después se usa para decir "esto se compró".
    expect(MIG_SQL).not.toMatch(/UPDATE commercial\.purchase_requisitions/);
    // ⚠️ `NOT NULL` a secas NO sirve de negativa: casa con el `WHERE oc_folio IS NOT NULL` del
    // índice parcial, que es correcto y necesario. Se mide la DECLARACIÓN de la columna.
    expect(MIG_SQL).not.toMatch(/\.notNullable\(\)/);
    expect(MIG_SQL).not.toMatch(/SET NOT NULL/);
  });

  it('⭐ y queda quién capturó el folio, aparte de quién movió el estado', () => {
    // Con el tiempo marcar el estado se automatiza; capturar el folio sigue siendo una persona
    // mirando un papel. Guardar los dos en el mismo campo borraría esa diferencia.
    expect(MIG).toContain('oc_capturada_por');
    expect(cuerpo('setEstado')).toMatch(/oc_capturada_por = userId|oc_capturada_por.*userId/);
  });

  it('el `down` deshace exactamente lo que hizo el `up`', () => {
    expect(MIG).toMatch(/exports\.down[\s\S]*dropColumn/);
    expect(MIG).toMatch(/exports\.down[\s\S]*DROP INDEX IF EXISTS/);
  });
});

describe('[RQ.15] la pantalla, que era lo que de verdad faltaba', () => {
  const RAIZ = join(DIR, '..', '..', '..', '..', '..');
  const PANT = readFileSync(join(RAIZ, 'apps', 'view', 'src', 'app', 'modules', 'compras', 'pages', 'compras-requisiciones.component.ts'), 'utf8');
  const CLI = readFileSync(join(RAIZ, 'apps', 'view', 'src', 'app', 'modules', 'compras', 'compras.service.ts'), 'utf8');

  // `[PQ.25]` (Edgar, 2026-10-29: «ese botón ya no debería existir»). La OC ya no se teclea: la
  // escribe la Suite al aprobar (PQ.22) o se asocia sola por la liga de Kepler (c36/c37/c39). Las
  // pruebas de RQ.15 que exigían el diálogo se invierten: ahora exigen que NO exista.
  it('⛔ la bandeja ya no ofrece capturar la OC a mano', () => {
    expect(PANT).not.toContain('Capturar OC');
    expect(PANT).not.toContain('abrirOc');
    expect(PANT).not.toContain('markOrdered');
  });

  it('⭐ la OC asociada se ve en la fila, con la sucursal por NOMBRE', () => {
    expect(PANT).toContain('OC {{ r.oc_folio }}');
    expect(PANT).not.toContain('{{ r.oc_sucursal }}');
  });

  it('⛔ una `ordered` SIN folio se DECLARA, no se deja en blanco', () => {
    // Son las que se ordenaron antes de que la columna existiera. Un blanco se lee como
    // "todavía no lo capturaron"; «sin folio de OC» dice que ya no se va a poder.
    expect(PANT).toMatch(/@else if \(r\.estado === 'ordered'\) \{[\s\S]{0,300}sin folio de OC/);
  });

  it('⭐⭐ el backend asocia la OC, ordena el traspaso y recibe según Kepler — sin captura', () => {
    expect(SVC).toContain('private async asociarOcDeKepler(');
    expect(SVC).toContain(`btrim(k.c4::text) = '35' AND k.c36 = 'A' AND btrim(k.c37::text) = '30'`);
    expect(SVC).toMatch(/source_type = 'branch'\s+AND kepler_folio IS NOT NULL AND oc_folio IS NULL/);
    expect(SVC).toMatch(/FROM analytics\.erp_purchase_orders o[\s\S]{0,300}AND o\.cerrada/);
  });

  it('⛔ el reintento automático NO reenvía lo que ya se hizo a mano en Kepler', () => {
    const i = SVC.indexOf('private async reintentarKepler(');
    expect(i).toBeGreaterThan(0);
    const b = SVC.slice(i, i + 3500);
    expect(b).toContain('ya_en_kepler');
    expect(b).toContain('filter((f) => !f.ya_en_kepler)');
    expect(b).toContain("r.approved_at >= '2026-10-27'");
    expect(b).toContain("r.source_type = 'supplier'");
  });

  it('⛔ [PQ.70] el PRIMER envío también pasa por el freno, y el freno mira productos y saldo abierto', () => {
    const p = SVC.indexOf('private async pushKeplerTrasAprobar(');
    expect(p).toBeGreaterThan(0);
    const corte = SVC.indexOf('const r = await this.pushToKepler(id, { duplicadoYaRevisado: true });', p);
    // ⛔ Si el ancla deja de existir, `indexOf` da -1 y `slice(p, -1)` se lleva CASI TODO el archivo:
    // la prueba seguiría verde midiendo otra cosa. Ya pasó el 2026-12-02 al mover el freno.
    expect(corte).toBeGreaterThan(p);
    const cuerpo = SVC.slice(p, corte);
    expect(cuerpo).toContain('this.frenoYaEnKepler(id)');
    expect(cuerpo).toContain("estado: 'no_salio'");
    // `[PQ.174]` El freno vive en su módulo puro (lo corre contra una base real `test-newdb-ya-en-kepler.js`).
    const MOD = sinComentarios(readFileSync(join(DIR, 'ya-en-kepler.ts'), 'utf8'));
    const f = MOD.indexOf('export function docsYaEnKeplerSql(');
    expect(f).toBeGreaterThan(0);
    const fin = MOD.indexOf('export function docsDeFila(');
    expect(fin).toBeGreaterThan(f);
    const freno = MOD.slice(f, fin);
    // cualquiera desde la aprobación, o abierto (c42 = saldo pendiente) desde 7 días antes salvo lo que
    // ya es de OTRA requisición de la Suite (`[PQ.174]`: RQ-2026-04220 se frenaba contra la OC que la
    // Suite mandó con la RQ-2026-04045). ⛔ No toda OC recibida a medias: la capturada a mano sigue
    // frenando — es la compra repetida que esa rama existe para atrapar.
    expect(freno).toMatch(/k\.c9::date >= r\.approved_at::date\s+OR \(COALESCE\(k\.c42, 0\) > 0 AND k\.c9::date >= r\.created_at::date - 7 AND own\.duena IS NULL\)\)/);
    expect(freno).not.toMatch(/= 'R'/);
    // el dueño mira las cuatro llaves: oc_folio, la conversión de Kepler (c39, la de [PQ.25]), la
    // X-A-30 que escribió la Suite (kepler_folio) y la firma SUITE con otra RQ de referencia
    expect(freno).toContain('o.oc_folio = btrim(k.c6)');
    expect(freno).toContain("k.c39 IN (o.kepler_folio, ltrim(o.kepler_folio, '0'))");
    expect(freno).toContain('o.kepler_folio = btrim(k.c6)');
    expect(freno).toContain("btrim(k.c11) <> r.folio");
    expect(freno).toContain("'ligada_a', own.duena");
    // lo cancelado en Kepler no frena: es la salida que promete el aviso
    expect(freno).toContain(`AND COALESCE(btrim(k.c43::text), '') <> 'C'`);
    // y con algún producto de la requisición: un mismo proveedor con otros productos no frena
    expect(freno).toContain('btrim(kl.c8) = btrim(p.sku)');
    const re = SVC.indexOf('private async reintentarKepler(');
    expect(SVC.slice(re, re + 600)).toContain('${docsYaEnKeplerSql()} AS ya_en_kepler');
  });

  it('⛔ [PQ.174] el aviso del freno conserva el principio que lee «Lo pedido», y nombra la salida', () => {
    const MOD = readFileSync(join(DIR, 'ya-en-kepler.ts'), 'utf8');
    expect(MOD).toContain('`No se envió: Kepler ya tiene ${textoDocs(docs)}, del mismo proveedor en esta sucursal');
    expect(MOD).toContain('lígala a esa OC desde la ficha');
    // el aviso viejo («no hay que hacer nada más») sólo puede quedar en la historia, no en el código
    const CODIGO = MOD.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(CODIGO).not.toContain('no hay que hacer nada más');
  });

  it('⛔⛔ [PQ.174] «Reintentar» no escribe la ya ligada a una OC ni la que no está aprobada', () => {
    const p = SVC.indexOf('async pushToKepler(');
    const idem = SVC.indexOf('if (cab.kepler_folio) return { ya_estaba: true', p);
    const frenos = SVC.indexOf('// 3. Frenos.', p);
    expect(idem).toBeGreaterThan(p);
    expect(frenos).toBeGreaterThan(idem);
    const tramo = SVC.slice(idem, frenos);
    expect(tramo).toMatch(/if \(cab\.oc_folio\) \{\s+throw new BadRequestException/);
    expect(tramo).toMatch(/if \(cab\.estado !== 'approved'\) \{\s+throw new BadRequestException/);
    // y se lee de la cabecera: sin la columna, la condición sería siempre falsa
    expect(SVC.slice(p, idem)).toContain(`'r.oc_sucursal', 'r.oc_folio'`);
  });

  it('⭐ [PQ.174] la salida del freno: una ruta que liga sólo a una OC que el freno encontró', () => {
    const i = CTRL.indexOf(`@Post('requisitions/:id/ligar-oc-kepler')`);
    expect(i).toBeGreaterThan(0);
    const bloque = CTRL.slice(i, i + 900);
    expect(bloque).toContain('Permission.COMPRAS_REQUISICIONES_GESTIONAR');
    expect(bloque).toContain('this.svc.ligarOcDeKepler(id, { sucursal: dto?.oc_sucursal, folio: dto?.oc_folio })');
    const MOD = sinComentarios(readFileSync(join(DIR, 'ya-en-kepler.ts'), 'utf8'));
    const l = tramoDe(MOD, 'export async function ligarAOcDeKepler(');
    // vuelve a buscar los candidatos en el servidor: la pantalla no se cree
    expect(l).toContain('await docsYaEnKepler(db, tenantId, id)');
    expect(l).toContain('FOR UPDATE');
    expect(l).toContain('kepler_error: null');
  });

  it('⛔⛔ [PQ.70]+[PQ.112.7] «Reintentar» pasa por el freno: el freno vive en pushToKepler', () => {
    // El botón (`POST requisitions/:id/push-kepler`) llama a `pushToKepler` SIN pasar por
    // `pushKeplerTrasAprobar`, así que hasta el 2026-12-02 era idempotente sólo por `kepler_folio`.
    // Con `[PQ.112.7]` escribiendo de verdad, eso hacía nacer la OC dos veces en Kepler.
    const p = SVC.indexOf('async pushToKepler(');
    expect(p).toBeGreaterThan(0);
    const corte = SVC.indexOf('// 1. Leer. La transacción se cierra ANTES de hablarle al ERP.', p);
    expect(corte).toBeGreaterThan(p);
    const cabeza = SVC.slice(p, corte);
    // El freno, ANTES de leer nada para escribir.
    expect(cabeza).toContain('this.frenoYaEnKepler(id)');
    expect(cabeza).toContain('duplicadoYaRevisado');
    expect(cabeza).toContain('throw new BadRequestException(ya)');
    // …y se puede saltar SÓLO diciéndolo, para no pagar la consulta dos veces en el primer envío.
    expect(cabeza).toMatch(/if \(!opts\?\.duplicadoYaRevisado\) \{/);
  });

  // `[PQ.198]` DT39 (firmada por Edgar el 2026-12-17) cambia lo que esta prueba fijaba desde PQ.50: el cierre ya
  // no corre al leer la bandeja ni espera 7 días; corre en el worker, al terminar el día siguiente, después de
  // preguntarle a Kepler, y también cierra lo que pidió la sucursal.
  it('⛔ [PQ.50][PQ.198] el traspaso que no salió lo cierra el worker, no la lectura de la bandeja', () => {
    const a = posicionDe(CODIGO, 'private async asociarOcDeKepler(');
    const b = tramoDe(CODIGO, a, posicionDe(CODIGO, 'private async reintentarKepler(', a));
    expect(b).not.toContain('cerrarTraspasosNoEjecutados');
    const MOD = sinComentarios(readFileSync(join(DIR, 'traspaso-no-ejecutado.ts'), 'utf8'));
    expect(MOD).toContain(`r.source_type = 'branch'`);
    expect(MOD).toContain('r.kepler_folio IS NULL AND r.oc_folio IS NULL');
    expect(MOD).not.toContain('NOT r.requested_by_branch');
    expect(MOD).toContain('rejected_by: null');
    expect(MOD).toMatch(/LIMIT \?/);
    const CRON = sinComentarios(readFileSync(join(DIR, 'traspaso-reintento.service.ts'), 'utf8'));
    expect(CRON).toMatch(/cerrarTraspasosNoEjecutados\(trx, tenantId, candidatos, respuestas, ahora\)/);
  });

  it('⛔ [PQ.69][PQ.68] D32 corre fuera de la petición, a lo más cada 30 min, y liga por IMPORTE', () => {
    const a = posicionDe(CODIGO, 'private async asociarOcDeKepler(');
    const b = tramoDe(CODIGO, a, posicionDe(CODIGO, 'private async reintentarKepler(', a));
    expect(b).toContain('void this.limpiarComprasSinDocumento(tenantId);');
    const iLimpiar = posicionDe(CODIGO, 'private async limpiarComprasSinDocumento(');
    const m = CODIGO.slice(iLimpiar, iLimpiar + 600);
    expect(m).toMatch(/30 \* 60_000\) return;/);
    const MOD = sinComentarios(readFileSync(join(DIR, 'compra-sin-documento.ts'), 'utf8'));
    // todos los renglones, por importe; un solo documento en toda la ventana de 90 días
    expect(MOD).toContain('abs(kl.imp - rl.costo) <= ${TOLERANCIA_IMPORTE} * rl.costo');
    expect(MOD).toContain('HAVING count(*) = n.n');
    expect(MOD).toContain('HAVING count(*) = 1 AND bool_and(en_ventana)');
    // cancelar sólo el universo de D32, sin error de envío
    expect(MOD).toContain(`COALESCE(r.approved_at, r.created_at) < '\${INICIO_ENVIO_AUTOMATICO}'::date`);
    expect(MOD).toContain('r.kepler_error IS NULL');
    // `[PQ.175]` ya ligada, el aviso del freno deja de ser cierto (RQ-2026-03755 seguía en rojo)
    expect(MOD).toMatch(/oc_folio: g\.folio,[^\n]*kepler_error: null/);
  });

  it('⭐ el backend DEVUELVE el folio, o la pantalla nunca podría mostrarlo', () => {
    expect(SVC).toContain("${opc('oc_sucursal')} AS oc_sucursal");
    expect(SVC).toContain("${opc('oc_folio')} AS oc_folio");
    expect(CLI).toContain('oc_folio?: string | null');
  });

  it('⚠️ y se piden con el lector de columnas opcionales para no romper si el código llega antes que la migración', () => {
    // El deploy y las migraciones viajan por caminos distintos y ya llegaron desordenados antes
    // en este repo. Una columna directa daría 42703 y tiraría la lista entera. `[PQ.130]`: ya no con
    // `to_jsonb(r)` (armaba la fila entera, ~0.5 s por lectura) sino con `opc`, que pregunta si la
    // columna existe y da NULL si no (`rq-columnas-opcionales.spec.ts`).
    const lista = cuerpo('async listRequisitions');
    expect(lista).toContain('const opc = await this.rqColumnaOpcional(trx);');
    expect(lista).toContain("${opc('oc_folio')} AS oc_folio");
    // Nunca como columna directa en la bandeja (ni en knex ni en SQL crudo).
    expect(lista).not.toMatch(/['"`]r\.(oc_folio|kepler_folio|kepler_error)['"`]|\br\.(oc_folio|kepler_folio|kepler_error)\b/);
  });

  /**
   * `[PQ.186]` **La tercera salida del freno, y lo que la hace segura.**
   *
   * Se mide sobre `CODIGO`/`sinComentarios(CTRL)` y no sobre el texto crudo: el comentario de este
   * metodo nombra las mismas palabras que las aserciones, y una prueba que lee comentarios da verde
   * con el codigo apagado (medido el 2026-12-11 en el spec del front, con `toContain`).
   */
  it('[PQ.186] forzar pide la llave del ERP, deja constancia ANTES de escribir y 400 si no hay nada que forzar', () => {
    const CTRL_COD = sinComentarios(CTRL);
    // Endpoint y llave propios: `GESTIONAR` la tienen 169 personas en 28 puestos (prod, 2026-12-11).
    expect(CTRL_COD).toContain("@Post('requisitions/:id/push-kepler-forzado')");
    expect(CTRL_COD).toMatch(/push-kepler-forzado[\s\S]{0,200}?@RequirePermissions\(Permission\.COMPRAS_KEPLER_ESCRITURA\)/);

    const cpo = cuerpo('pushToKeplerForzado');
    // El freno se EVALUA igual: forzar no es saltarselo, es firmarlo.
    expect(cpo).toContain('await docsYaEnKepler(trx, tenantId, id)');
    // La constancia va antes del empuje, y en la misma transaccion que leyo el freno.
    expect(cpo).toContain('motivoYaEnKepler(docs)');
    expect(cpo).toMatch(/notes: trx\.raw\([\s\S]{0,80}COALESCE\(notes/);
    expect(cpo.indexOf(".update({ notes")).toBeLessThan(cpo.indexOf("return this.pushToKepler("));
    // Append, nunca pisar lo que ya habia.
    expect(cpo).not.toMatch(/notes: *['"`]/);
    // Sin documentos no hay nada que forzar: 400, no un empuje silencioso.
    expect(cpo).toContain('throw new BadRequestException(');
    // Y no vuelve a pagar el freno adentro.
    expect(cpo).toContain('duplicadoYaRevisado: true');
  });
});
