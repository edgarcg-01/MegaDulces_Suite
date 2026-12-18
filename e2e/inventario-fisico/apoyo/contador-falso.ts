import { expect, type Page, type Route } from '@playwright/test';

/**
 * El servidor falso de la PANTALLA DEL CONTADOR (`/almacen/inventory/count`) para las e2e que corren
 * contra un servidor de la pantalla con el código de este árbol (`CONTADOR_URL`, por defecto el de
 * desarrollo del PM). ⛔ Toda llamada a `/api` se contesta en el navegador; lo que no es el origen de
 * la pantalla se aborta. Registra lo que se intentó ESCRIBIR (las capturas) para afirmarlo.
 */
export const ORIGEN = process.env.CONTADOR_URL || 'http://[::1]:4300';
export const FOLIO = 'c0000000-0000-4000-8000-0000000000a1';
const NIVELES = [1, 2, 3, 4, 5].map((n) => ({ bin_id: `bin-tc06-${n}`, code: `TC06${n}`, nivel: n, estado: 'pendiente' }));
const RACK = { aisle_id: 'a-tc06', code: 'TC06', name: 'Tienda - Pasillo C - Rack 6', pass: 1, walk_sequence: 6, taken_at: new Date().toISOString(), niveles: NIVELES };
export const FERRERO = {
  product_id: 'p-ferrero-24', sku: '010245', product_name: 'Ferrero Rocher 24P', brand_name: 'Ferrero', location: 'TC06', unit_sale: 'PZA', unit_default: 'PZA',
  units_available: [{ unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true }, { unit: 'CJA', factor: 24, factor_origen: 'codigo', es_nativa: false }],
};
export const KINDER = {
  product_id: 'p-kinder-delice', sku: '010311', product_name: 'Kinder Delice caramelo 10P', brand_name: 'Ferrero', location: 'TC06', unit_sale: 'PZA', unit_default: 'PZA',
  units_available: [{ unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true }, { unit: 'PAQ', factor: 10, factor_origen: 'codigo', es_nativa: false }, { unit: 'CJA', factor: 24, factor_origen: 'erp', es_nativa: false }],
};
const POR_CODIGO: Record<string, unknown> = { '8000500003787': FERRERO, '8000500167106': KINDER };
const POR_ID: Record<string, unknown> = { [FERRERO.product_id]: FERRERO, [KINDER.product_id]: KINDER };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '');
function token(): string {
  const now = Math.floor(Date.now() / 1000);
  const p = { sub: 'u-contador-1', username: 'contador.prueba', role_name: 'auxiliar_almacen', rol: 'auxiliar_almacen', permissions: { COMMERCIAL_INVENTORY_CONTAR: true }, iat: now, exp: now + 3600 };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(p)}.firma-falsa`;
}

/** Lo que la pantalla mandó a `POST …/count`. */
export type CuerpoDeCaptura = Record<string, unknown>;

/**
 * Instala el servidor falso. Búsqueda por NOMBRE: «kinder» casa con Kinder (409 `CODIGO_AMBIGUO` con
 * candidatos, como `[ICR.M49]`); cualquier otro texto no casa (404). Un código desconocido da 404.
 */
/**
 * Opciones: `nombradoPorElSupervisor` (Z1.17) · `lento` = ms de retraso en CADA respuesta de `/api` (red
 * lenta de las tiendas, Z1.19; se cambia en caliente con `registro.lento`) · `sinCatalogoDelTelefono`
 * = el catálogo del teléfono viene vacío (caché vacío) · `resolveLento` = ms extra sólo en `/resolve`.
 */
export async function servidorDelContador(
  page: Page,
  opts: { nombradoPorElSupervisor?: string; lento?: number; sinCatalogoDelTelefono?: boolean; resolveLento?: number } = {},
): Promise<{ capturas: CuerpoDeCaptura[]; lento: number; catalogoServido: boolean }> {
  const vistos = new Set<string>();
  const registro = { capturas: [] as CuerpoDeCaptura[], lento: opts.lento ?? 0, catalogoServido: false };
  const origen = new URL(ORIGEN).host;
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.context().route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.host !== origen || u.pathname.includes('socket.io')) return route.abort('blockedbyclient');
    if (!u.pathname.startsWith('/api/')) return route.continue();
    const p = u.pathname;
    const base = '/api/commercial/inventory/counts';
    // `[ICR.Z1.19]` La red lenta: cada respuesta de la API tarda lo mismo.
    if (registro.lento > 0) await new Promise((r) => setTimeout(r, registro.lento));
    if (p === `${base}/${FOLIO}/catalog/telefono`) {
      registro.catalogoServido = true;
      if (opts.sinCatalogoDelTelefono) return json(route, []);
      const fila = (prod: typeof FERRERO, codigos: { barcode: string; unit: string | null }[]) => ({
        product_id: prod.product_id, sku: prod.sku, product_name: prod.product_name, brand_name: prod.brand_name, location: prod.location,
        unit_default: prod.unit_default, units_available: prod.units_available, barcodes: codigos,
      });
      return json(route, [fila(FERRERO, [{ barcode: '8000500003787', unit: 'PZA' }]), fila(KINDER, [{ barcode: '8000500167106', unit: 'PZA' }])]);
    }
    if (p === '/api/users/me/access') return json(route, { permissions: { COMMERCIAL_INVENTORY_CONTAR: true } });
    if (p === `${base}/mine`) return json(route, [{ id: FOLIO, folio: 'INV-0042', warehouse_id: 'w-1', warehouse_name: 'Yurécuaro', type: 'full', status: 'counting', current_pass: 1, blind_double_count: true }]);
    if (p === `${base}/${FOLIO}/count-progress`) return json(route, { folio: 'INV-0042', status: 'counting', current_pass: 1, total: 100, counted: 0, remaining: 100, mine: 0 });
    if (p === `${base}/${FOLIO}/session/start`) return json(route, { ok: true, current_pass: 1, status: 'counting' });
    if (p === `${base}/${FOLIO}/rack/next`) return json(route, { estado: 'asignado', rack: RACK, libres: 3, puedes_unirte: [] });
    // `[ICR.Z1.18]` La hoja «Buscar producto» (agente T): «kinder» encuentra a Kinder; lo demás, nada.
    if (p === `${base}/${FOLIO}/products/search`) {
      const q = u.searchParams.get('q') ?? '';
      const productos = /kinder/i.test(q)
        ? [{ product_id: KINDER.product_id, nombre: KINDER.product_name, marca: 'Ferrero', sku: KINDER.sku, barcode: '8000500167106', presentaciones: [], en_este_anaquel: true, por: 'nombre' }]
        : [];
      return json(route, { q, aisle_id: u.searchParams.get('aisle_id'), modo: q ? 'busqueda' : 'nada', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null });
    }
    if (p === `${base}/resolve`) {
      if (opts.resolveLento) await new Promise((r) => setTimeout(r, opts.resolveLento));
      const porId = POR_ID[u.searchParams.get('product_id') ?? u.searchParams.get('productId') ?? ''];
      if (porId) return json(route, porId);
      const q = u.searchParams.get('barcode') ?? '';
      const prod = POR_CODIGO[q];
      if (prod) return json(route, prod);
      if (/kinder/i.test(q))
        return json(route, { statusCode: 409, code: 'CODIGO_AMBIGUO', message: 'Varios', total_candidatos: 1, candidates: [{ product_id: KINDER.product_id, sku: KINDER.sku, product_name: KINDER.product_name, barcode: '8000500167106' }] }, 409);
      return json(route, { statusCode: 404, message: `Sin producto para el código '${q}'`, code: 'CODIGO_DESCONOCIDO' }, 404);
    }
    if (p === `${base}/${FOLIO}/count` && route.request().method() === 'POST') {
      const cuerpo = JSON.parse(route.request().postData() || '{}') as CuerpoDeCaptura;
      registro.capturas.push(cuerpo);
      // `[ICR.Z1.17]` El supervisor le puso nombre entre un envío y el siguiente: el mismo scan_uuid es «repetido».
      const uuid = String(cuerpo['scan_uuid'] ?? '');
      if (opts.nombradoPorElSupervisor && uuid && vistos.has(uuid))
        return json(route, { ok: true, duplicate: true, item_id: 'it-k', slot: 'count_1', product_id: KINDER.product_id, product_name: opts.nombradoPorElSupervisor });
      if (uuid) vistos.add(uuid);
      if (!cuerpo['product_id']) return json(route, { statusCode: 404, message: `Sin producto para el código '${String(cuerpo['barcode'])}'`, code: 'CODIGO_DESCONOCIDO' }, 404);
      return json(route, { ok: true, item_id: 'it-x', slot: 'count_1', product_id: cuerpo['product_id'], quantity: cuerpo['quantity'], capture_mode: 'first', aisle_code: 'TC06' }, 201);
    }
    if (route.request().method() === 'GET') return json(route, []);
    return json(route, { ok: true });
  });
  await page.context().routeWebSocket(/.*/, () => undefined);
  await page.context().addInitScript((t) => { try { localStorage.setItem('auth_token', t); } catch { /* sin almacenamiento */ } }, token());
  return registro;
}

/** Entra al conteo y se para en TC06 nivel 1. */
export async function enElNivel1(page: Page): Promise<void> {
  await page.goto(`${ORIGEN}/almacen/inventory/count`);
  await page.getByRole('button', { name: 'Iniciar conteo' }).click();
  await page.fill('#ic-cambio-etiqueta', 'TC061');
  await page.press('#ic-cambio-etiqueta', 'Enter');
  // `[ICR.R6a]` (firmado por Edgar, 2026-12-18) Se espera a que la pantalla ponga el foco en el código, como esperaría
  // una persona. Sin esto la prueba escribía en el hueco entre que se cierra la ventana del anaquel y llega el foco
  // (30-50 ms): el texto no caía en ningún campo y el Enter daba sobre el código vacío (5 de 12 verdes en local).
  await expect(page.locator('#ic-code')).toBeFocused();
}

/**
 * «Una captura cruzada»: el producto que eligió la persona, con el código que escaneó como
 * `scanned_barcode` — y SIN `barcode` (en folios de inventory el servidor resolvería por él).
 */
export function esCruzada(c: CuerpoDeCaptura, productId: string, codigo: string): boolean {
  return c['product_id'] === productId && c['scanned_barcode'] === codigo && c['barcode'] === undefined;
}
