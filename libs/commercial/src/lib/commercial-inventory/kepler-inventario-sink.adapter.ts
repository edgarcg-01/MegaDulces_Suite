import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import type {
  KeplerInventoryAdjustmentSinkPort,
  KeplerInventarioEntrada,
  KeplerInventarioResultado,
  KeplerInventarioDiferencia,
  KeplerInventarioDocumento,
} from '@megadulces/contracts';

import {
  CAPTURISTA_SUITE, normalizarSucursal, reservarFolioKepler, servidoresEncendidos, urlDeServidor,
} from '@megadulces/platform-core';

import {
  DOCTIPOS_INVENTARIO, MARCA_INVENTARIO, SQL_EXISTENCIA_KEPLER, cantidadDelRenglon,
  coordenadaInventario, ivaDelActa, plantillaInventarioDe, repartirDiferencias, totalDelEncabezado,
  type DiferenciaInventario, type KeplerInventarioDoctipo,
} from './kepler-inventario-doctipo';

/** `[ICR.K5]` Hora de captura como la guarda Kepler (`kdm1.c69`, `HH:MM`, hora de México). */
export const horaMx = (d: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

/** `[ICR.K8]` Lo que un renglón de entrada o salida le hace al saldo (`kdil`/`kdik`). */
export interface MovimientoSaldo {
  tipo: 'entrada' | 'salida';
  almacen: string;
  sku: string;
  cantidad: number;
  /** Importe a costo (`kdm2.c26` = `kdij.c21`): lo que suma a `kdik.c8` o `kdik.c9`. */
  importe: number;
  fecha: string;
}

/** `[ICR.K8]` El saldo de un SKU en el almacén, leído con candado dentro de la transacción. */
export interface SaldoKepler {
  /** `kdil.c4 + c8 − c9`, sin piso: es lo que el programa pone en `kdij.c17`. */
  existencia: number;
  /** `kdik.c16`: el costo con que el programa valúa una ENTRADA de inventario físico (19 de 19). */
  costo: number;
  /** `(kdik.c7 + c8 − c9) / (c4 + c5 − c6)`: el costo con que valúa una SALIDA (8 de 8). `null` sin existencia. */
  promedio: number | null;
}

/** Redondeo a dos decimales, el de Kepler. */
const r2 = (v: number): number => Math.round(v * 100) / 100;
/** Cantidades: Kepler guarda 3 decimales en kdil/kdm2 (p. ej. 8.092 kg); redondear a 2 movía 0.002–0.005 de más o de menos. */
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Número de Kepler (texto con formato) → number. */
const num = (v: unknown): number => Number(String(v ?? '').replace(/[^0-9.-]/g, '') || 0);

/**
 * `[ICR.K6]` **Qué cuenta el tope diario.** Vive aparte y exportada porque es un gate, y un gate
 * sin prueba negativa es una intención (`kepler-inventario-tope.spec.ts`).
 *
 * ⛔ Cuenta **sólo las ACTAS** con marca de la Suite de ese día en ese servidor, no los tres
 * documentos. Es el error que `[AB.NI.8]` ya pagó caro en el traspaso: el tope se definía por
 * tipo y el conteo sumaba familias distintas, así que el cupo de uno se lo comía el otro y el
 * pedido de sucursal **nació bloqueado dos de cada tres días** (cero `U-D-40` escritos en toda la
 * historia del ODS). Acá el acta es el documento que hay UNO por ajuste: contar los tres contra
 * un tope de 1 dejaría pasar un ajuste y rechazaría el siguiente diciendo «3 de 1».
 *
 * Parámetros: `$1` servidor · `$2` fecha · `$3` marca de la Suite.
 */
export const SQL_TOPE_INVENTARIO = `
  SELECT count(*)::int AS n FROM md.kdm1
   WHERE c1 = $1 AND c9::date = $2::date
     AND c2 = 'N' AND c3 = 'A' AND btrim(c4::text) = '45'
     AND btrim(c24) LIKE $3`;

/**
 * `[ICR.K7]` — **Escribe el ajuste del inventario físico en Kepler, en el idioma de Kepler.**
 *
 * Plan y anatomía medida: [`FASE_ICR_ANEXO_ANATOMIA_INVENTARIO_FISICO_KEPLER_2026-11-27.md`](../../../../../docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_ANATOMIA_INVENTARIO_FISICO_KEPLER_2026-11-27.md).
 *
 * ⛔⛔ **NO SE HA EJERCIDO CONTRA KEPLER. Ni una vez.** Todo lo de acá se dedujo leyendo el ODS en
 * sólo lectura; el SQL que escribe **nunca corrió**. Encenderlo lo autoriza Edgar y se ejerce
 * desde `md`, primero en ensayo (`BEGIN` … `ROLLBACK`) y después un canario de una sucursal.
 *
 * ── Por qué CLONA y no construye la fila ────────────────────────────────────────────────────
 *
 * ⛔ Porque no se puede construir: las 201 columnas de `md.kdm1` son `NOT NULL` (y las 71 de
 * `md.kdm2`). Clonar un documento real del MISMO tipo y servidor, y pisar **sólo** los campos de
 * negocio, deja el resto con valores que el propio Kepler escribió. Misma decisión y mismo motivo
 * que el sink de la requisición.
 *
 * ⭐ Y acá clonar es **seguro**, medido: no hay una sola columna que distinga un documento ya
 * procesado de uno recién capturado (245 procesadas contra 67 nuevas, las 201 columnas). Por eso
 * `limpiar` está vacía en los tres. Lo único que sí hay que forzar es `c43='N'`: si la plantilla
 * fuera un documento cancelado —hay 50 actas y 3 entradas así— el clon nacería cancelado y **no
 * movería nada, en silencio**.
 *
 * ── El orden, que no es cosmético ───────────────────────────────────────────────────────────
 *
 *   1. acta `N-A-45` → su folio es lo que la entrada y la salida ponen en `c11`.
 *   2. entrada `N-A-30` (sólo si algo sobró).
 *   3. salida `N-D-30` (sólo si algo faltó).
 *
 * Todo en una transacción. Si la salida falla, el acta y la entrada se deshacen: un ajuste a
 * medias es peor que ninguno, porque deja el ERP con la mitad de la corrección y nadie sabe cuál.
 *
 * ── Lo que NO hace ──────────────────────────────────────────────────────────────────────────
 *
 * No toma `LOCK TABLE`: bloquearía las capturas de un ERP en uso. La llave primaria de `kdm1` ya
 * hace que una carrera por el mismo folio falle sola y sin daño, y el candado de `md.sqliov` que
 * toma `reservarFolioKepler` serializa con la pantalla de Kepler.
 *
 * ⛔ **No es idempotente**, y acá eso muerde el doble: la segunda corrida lee la existencia YA
 * ajustada y escribe la diferencia contraria. Quien llama mira primero si el folio ya tiene su
 * coordenada guardada.
 */
@Injectable()
export class KeplerInventarioSinkAdapter implements KeplerInventoryAdjustmentSinkPort, OnModuleDestroy {
  private readonly logger = new Logger(KeplerInventarioSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 60000 });
      this.pools.set(url, p);
    }
    return p;
  }

  constructor() {
    const encendidos = servidoresEncendidos(process.env);
    if (!encendidos.length) this.logger.warn('Ningún KEPLER_PUSH_URL_NN definido — el ajuste de inventario a Kepler queda apagado.');
  }

  async onModuleDestroy() {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  async disponible(): Promise<boolean> {
    for (const s of servidoresEncendidos(process.env)) {
      try { await this.poolDe(s.url).query('SELECT 1'); return true; }
      catch (e) { this.logger.warn(`Kepler ${s.sucursal} no responde: ${(e as Error).message}`); }
    }
    return false;
  }

  /**
   * `[ICR.K8]` Escribe TODO lo que deja la captura en el programa de Kepler, dentro de la
   * transacción abierta: los documentos (`kdm1`/`kdm2`), el kárdex (`kdij`, sólo entrada y salida)
   * y el saldo (`kdil`, `kdik`).
   *
   * ⛔⛔ La base de Kepler no tiene ni un disparador (medido 2026-12-03 en la 04): insertar sólo
   * `kdm1`/`kdm2` deja los documentos visibles **sin mover una pieza**. Las reglas de abajo salen de
   * la ingeniería inversa de tres inventarios reales de la 04 (anexo de anatomía §8).
   *
   * Aparte de `confirmar` para que el ensayo corra exactamente esto y termine en `ROLLBACK`.
   */
  protected async escribir(c: PoolClient, tablas: readonly string[], movs: readonly MovimientoSaldo[]): Promise<void> {
    for (const t of tablas) {
      await c.query(`INSERT INTO md.kdm1 SELECT * FROM _h_${t}`);
      await c.query(`INSERT INTO md.kdm2 SELECT * FROM _l_${t}`);
      if (t !== 'acta') await c.query(`INSERT INTO md.kdij SELECT * FROM _k_${t}`);
    }
    for (const m of movs) {
      // kdil: c8 entradas / c9 salidas (cantidad) · c6 fecha de la última entrada / c7 de la última salida.
      const l = m.tipo === 'entrada'
        ? await c.query(`UPDATE md.kdil SET c8 = c8 + $3, c6 = $4 WHERE c1 = $1 AND btrim(c3) = $2`, [m.almacen, m.sku, m.cantidad, m.fecha])
        : await c.query(`UPDATE md.kdil SET c9 = c9 + $3, c7 = $4 WHERE c1 = $1 AND btrim(c3) = $2`, [m.almacen, m.sku, m.cantidad, m.fecha]);
      // kdik: c5/c6 cantidades y c8/c9 importes a costo de entradas/salidas · c14/c15 fechas de entrada.
      const k = m.tipo === 'entrada'
        ? await c.query(`UPDATE md.kdik SET c5 = c5 + $3, c8 = c8 + $4, c14 = $5, c15 = $5 WHERE c1 = $1 AND btrim(c2) = $2`, [m.almacen, m.sku, m.cantidad, m.importe, m.fecha])
        : await c.query(`UPDATE md.kdik SET c6 = c6 + $3, c9 = c9 + $4 WHERE c1 = $1 AND btrim(c2) = $2`, [m.almacen, m.sku, m.cantidad, m.importe]);
      if (l.rowCount !== 1 || k.rowCount !== 1)
        throw new Error(`Saldo de ${m.sku}: kdil tocó ${l.rowCount} y kdik ${k.rowCount} filas; se esperaba 1 y 1`);
    }
  }

  /** El único paso que confirma. El ensayo lo cambia por medir y deshacer. */
  protected async confirmar(c: PoolClient, tablas: readonly string[], movs: readonly MovimientoSaldo[]): Promise<void> {
    await this.escribir(c, tablas, movs);
    await c.query('COMMIT');
  }

  async entregar(e: KeplerInventarioEntrada): Promise<KeplerInventarioResultado> {
    const suc = normalizarSucursal(e.sucursal);
    if (!suc.ok) return { estado: 'rechazada', motivo: suc.motivo };
    if (!e.lineas?.length) return { estado: 'rechazada', motivo: 'El ajuste no trae un solo SKU contado' };
    if (!String(e.folio_suite ?? '').startsWith(MARCA_INVENTARIO)) {
      return { estado: 'rechazada', motivo: `El folio de la Suite «${e.folio_suite}» no empieza con «${MARCA_INVENTARIO}»: sin marca el documento queda huérfano dentro del ERP` };
    }

    const url = urlDeServidor(suc.valor, process.env);
    if (!url.ok) return { estado: 'rechazada', motivo: url.motivo };

    // Las plantillas de los tres se resuelven ANTES de abrir la transacción: si falta la de la
    // salida, es mejor saberlo sin haber escrito el acta.
    const tmpl: Partial<Record<KeplerInventarioDoctipo, { serie: string; folio: string }>> = {};
    for (const t of ['acta', 'entrada', 'salida'] as const) {
      const p = plantillaInventarioDe(t, suc.valor, process.env);
      if (!p.ok) return { estado: 'rechazada', motivo: p.motivo };
      tmpl[t] = p.valor;
    }
    const serie = tmpl.acta!.serie;

    const c = await this.poolDe(url.valor).connect();
    try {
      // El tope cuenta ACTAS, no los tres documentos (`SQL_TOPE_INVENTARIO`).
      const tope = e.tope_dia === undefined ? 1 : e.tope_dia;
      if (tope !== null) {
        const hoy = await c.query(SQL_TOPE_INVENTARIO, [suc.valor, e.fecha, `${MARCA_INVENTARIO}%`]);
        if (Number(hoy.rows[0].n) >= tope) {
          return { estado: 'rechazada', motivo: `Tope diario del servidor ${suc.valor} alcanzado: ${hoy.rows[0].n} de ${tope} actas de inventario físico hoy` };
        }
      }

      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);

      // ── La diferencia se calcula contra la existencia DE KEPLER, acá adentro ───────────────
      const skus = e.lineas.map((l) => String(l.sku).trim());
      const ex = await c.query(SQL_EXISTENCIA_KEPLER, [suc.valor, skus]);
      const existencias = new Map<string, number>(ex.rows.map((r: Record<string, unknown>) => [String(r.sku), num(r.existencia)]));

      // La unidad y el costo salen de la ficha del propio Kepler, de ESA sucursal.
      // ⚠️ `kdik.c16` es la mejor fuente disponible para el costo, **no una medida**: coincide con
      // el acta de Yurécuaro en 933 de 1,567 (59.5 %) y el control de deriva no explica el resto.
      // ⛔ Las llaves NO son simétricas y confundirlas devuelve filas plausibles: en `kdii` el SKU
      // es `c1` (una fila por producto: 9,631 en la copia de Yurécuaro) y en `kdik` el SKU es
      // `c2`, con `c1` = la sucursal (3,155 filas, los productos con movimiento).
      const fichas = await c.query(
        `SELECT btrim(i.c1) AS sku, btrim(i.c11) AS unidad, k.c16::numeric AS costo
           FROM md.kdii i
           LEFT JOIN md.kdik k ON k.c1 = $2 AND btrim(k.c2) = btrim(i.c1)
          WHERE btrim(i.c1) = ANY($1)`, [skus, suc.valor]);
      const ficha = new Map<string, { unidad: string; costo: number }>(
        fichas.rows.map((r: Record<string, unknown>) => [String(r.sku), { unidad: String(r.unidad ?? '').trim(), costo: num(r.costo) }]));

      const diferencias: KeplerInventarioDiferencia[] = [];
      const filas: DiferenciaInventario[] = [];
      for (const l of e.lineas) {
        const sku = String(l.sku).trim();
        const f = ficha.get(sku);
        if (!f || !f.unidad) {
          diferencias.push({ sku, contado: Number(l.contado), existencia: 0, diferencia: 0, motivo: 'Kepler no tiene ficha (kdii) de este SKU en esta sucursal: no se conoce su unidad base' });
          continue;
        }
        const contado = Number(l.contado);
        // ⭐ `[ICR.Z7]` K2: si la diferencia viene calculada contra la FOTO del corte, se escribe
        // ésa. La existencia publicada pasa a ser la foto equivalente (`contado − diferencia`), no
        // la viva: recalcular contra Kepler vivo borraría lo vendido después del corte.
        const contraFoto = l.diferencia_contra_foto;
        const diferencia = contraFoto != null && Number.isFinite(Number(contraFoto))
          ? r3(Number(contraFoto))
          : r3(contado - (existencias.get(sku) ?? 0));
        const existencia = contraFoto != null ? r3(contado - diferencia) : (existencias.get(sku) ?? 0);
        diferencias.push({ sku, contado, existencia, diferencia, costo: f.costo });
        filas.push({ sku, nombre: l.nombre, contado, existencia, diferencia });
      }

      // Fail-closed: un solo SKU sin ficha rechaza el ajuste entero. Escribir parcial dejaría un
      // acta que parece completa y un ERP ajustado a medias.
      const sinFicha = diferencias.filter((d) => d.motivo);
      if (sinFicha.length) {
        await c.query('ROLLBACK');
        return {
          estado: 'rechazada', diferencias, costo_no_confirmado: true,
          motivo: `Kepler (sucursal ${suc.valor}) no tiene ficha para ${sinFicha.length} SKU(s): ${sinFicha.slice(0, 5).map((d) => d.sku).join(', ')}`,
        };
      }

      // ⭐ `[ICR.K8]` El saldo de lo que se mueve, CON CANDADO: de aquí salen la existencia de antes
      // (`kdij.c17`) y el costo de cada renglón, y nadie lo cambia hasta el COMMIT.
      const conMovimiento = filas.filter((f) => f.diferencia !== 0).map((f) => f.sku);
      const leidos = conMovimiento.length
        ? await c.query(
          `SELECT btrim(l.c3) AS sku, (l.c4 + l.c8 - l.c9)::numeric AS existencia, k.c16::numeric AS costo,
                  CASE WHEN (k.c4 + k.c5 - k.c6) > 0 THEN (k.c7 + k.c8 - k.c9)::numeric / (k.c4 + k.c5 - k.c6) END AS promedio
             FROM md.kdil l JOIN md.kdik k ON k.c1 = l.c1 AND btrim(k.c2) = btrim(l.c3)
            WHERE l.c1 = $1 AND btrim(l.c3) = ANY($2)
              FOR UPDATE OF l, k`, [suc.valor, conMovimiento])
        : { rows: [] as Record<string, unknown>[] };
      const saldos = new Map<string, SaldoKepler>();
      const repetidos = new Set<string>();
      for (const r of leidos.rows as Record<string, unknown>[]) {
        const sku = String(r.sku);
        if (saldos.has(sku)) repetidos.add(sku);
        saldos.set(sku, { existencia: num(r.existencia), costo: num(r.costo), promedio: r.promedio == null ? null : Number(r.promedio) });
      }
      const sinSaldo = conMovimiento.filter((s) => !saldos.has(s));
      if (sinSaldo.length || repetidos.size) {
        await c.query('ROLLBACK');
        return {
          estado: 'rechazada', diferencias, costo_no_confirmado: true,
          motivo: sinSaldo.length
            ? `Kepler (sucursal ${suc.valor}) no tiene existencia ni valuación (kdil/kdik) de ${sinSaldo.length} SKU(s) que se mueven: ${sinSaldo.slice(0, 5).join(', ')}`
            : `Kepler (sucursal ${suc.valor}) tiene más de una fila de saldo para: ${[...repetidos].slice(0, 5).join(', ')}`,
        };
      }

      const reparto = repartirDiferencias(filas);
      const costoDe = (sku: string) => ficha.get(sku)?.costo ?? 0;
      const unidadDe = (sku: string) => ficha.get(sku)?.unidad ?? '';
      /**
       * `[ICR.K8]` El costo del renglón como lo pone el programa (anexo de anatomía §8):
       * entrada al `kdik.c16` (`c13` = `c26`); salida al PROMEDIO, con `c12` redondeado, `c13` = q×`c12`
       * y `c26` = q×promedio; el acta al `c16` y sin importe a costo (`c26` = 0, como las tres actas de la 04).
       */
      const precio = (tipo: KeplerInventarioDoctipo, f: DiferenciaInventario) => {
        const cant = cantidadDelRenglon(tipo, f);
        if (tipo === 'salida') {
          const s = saldos.get(f.sku)!;
          const p = s.promedio ?? s.costo;
          const c12 = r2(p);
          return { c12, c13: r2(cant * c12), c26: r2(cant * p) };
        }
        const c12 = tipo === 'entrada' ? saldos.get(f.sku)!.costo : costoDe(f.sku);
        const c13 = r2(cant * c12);
        return { c12, c13, c26: tipo === 'acta' ? 0 : c13 };
      };
      const movs: MovimientoSaldo[] = [];

      const escritos: Partial<Record<KeplerInventarioDoctipo, KeplerInventarioDocumento>> = {};
      const tablas: KeplerInventarioDoctipo[] = [];
      let folioActa = '';

      for (const tipo of ['acta', 'entrada', 'salida'] as const) {
        const lineas = reparto[tipo];
        // ⭐ Un documento sin renglones no se escribe: 00, 07 y 08 cerraron septiembre SIN salida.
        if (!lineas.length) continue;

        const d = DOCTIPOS_INVENTARIO[tipo];
        const t = tmpl[tipo]!;
        // El total del encabezado es la suma de `c13` de los renglones (las 9 actas/entradas/salidas de la 04).
        const importe = r2(lineas.reduce((s, f) => s + precio(tipo, f).c13, 0));

        const h = await c.query(
          `CREATE TEMP TABLE _h_${tipo} ON COMMIT DROP AS
             SELECT * FROM md.kdm1
              WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4 AND btrim(c5::text)=$5 AND c6=$6`,
          [suc.valor, d.genero, d.naturaleza, d.grupo, t.serie, t.folio]);
        if (h.rowCount !== 1) {
          await c.query('ROLLBACK');
          return { estado: 'rechazada', diferencias, costo_no_confirmado: true, motivo: `No existe el documento plantilla ${coordenadaInventario(tipo)} ${suc.valor}/${t.serie}/${t.folio} en Kepler` };
        }

        const reserva = await reservarFolioKepler(c, { sucursal: suc.valor, grupo: 'N', naturaleza: d.naturaleza, tipo: Number(d.grupo), serie: Number(t.serie) });
        if (!reserva.ok) {
          await c.query('ROLLBACK');
          return { estado: 'rechazada', diferencias, costo_no_confirmado: true, motivo: `Folio Kepler ${coordenadaInventario(tipo)} (${suc.valor}): ${reserva.motivo}` };
        }
        const folio = reserva.valor.folio;
        if (tipo === 'acta') folioActa = folio;

        // `c11`: la ZONA en el acta, el FOLIO DEL ACTA en los movimientos. Medido, y es la trampa
        // de esta familia: pisarlo en un movimiento lo deja huérfano del acta que lo explica.
        const c11 = d.c11 === 'zona' ? String(e.zona ?? '').trim() : folioActa;
        await c.query(
          `UPDATE _h_${tipo} SET
             c6=$1, c9=$2, c68=$2, c18=$2, c43='N',
             c11=$3, c24=$4, c31=$5, c63=$6,
             c14=$7, c15=0, c16=$8, c42=$8,
             c67=$9, c69=$10`,
          [folio, e.fecha, c11, e.folio_suite, d.etiqueta, d.prefijo,
            tipo === 'acta' ? ivaDelActa(importe) : 0, totalDelEncabezado(tipo, importe),
            CAPTURISTA_SUITE, horaMx()]);
        for (const col of d.limpiar) await c.query(`UPDATE _h_${tipo} SET ${col} = ''`);

        const n = lineas.length;
        const l = await c.query(
          `CREATE TEMP TABLE _l_${tipo} ON COMMIT DROP AS
             SELECT t.* FROM (SELECT * FROM md.kdm2
                               WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4
                                 AND btrim(c5::text)=$5 AND c6=$6
                               ORDER BY c7::int LIMIT 1) t,
                  generate_series(1, $7::int) g`,
          [suc.valor, d.genero, d.naturaleza, d.grupo, t.serie, t.folio, n]);
        if (l.rowCount !== n) {
          await c.query('ROLLBACK');
          return { estado: 'rechazada', diferencias, costo_no_confirmado: true, motivo: `El documento plantilla ${coordenadaInventario(tipo)} ${t.folio} no tiene renglones de los que copiar` };
        }
        // Numerar por `ctid`: las N filas son idénticas, es lo único que las distingue.
        // ⚠️ Sin `::text` — `c7` es numeric.
        await c.query(
          `UPDATE _l_${tipo} SET c7 = x.n
             FROM (SELECT ctid, row_number() OVER () AS n FROM _l_${tipo}) x
            WHERE _l_${tipo}.ctid = x.ctid`);

        for (let i = 0; i < n; i++) {
          const f = lineas[i];
          const cant = cantidadDelRenglon(tipo, f);
          const p = precio(tipo, f);
          // ⭐ `c13 = round(c9 × c12, 2)` — medido en 1,567 de 1,567 renglones del acta (100 %).
          // `c24` del renglón repite la cantidad y `c28` lleva el folio del acta en los
          // movimientos (vacío en el acta), igual que `c11` del encabezado.
          // `[ICR.K8]` `c26` (importe a costo) se pisa también: clonado, traía el de la plantilla.
          await c.query(
            `UPDATE _l_${tipo} SET c6=$1, c8=$2, c9=$3, c10=$4, c11=$5, c12=$6, c13=$7,
                                   c17=$8, c24=$3, c28=$9, c32=$10, c26=$12
              WHERE c7=$11`,
            [folio, f.sku, cant, f.nombre, unidadDe(f.sku), p.c12, p.c13,
              tipo === 'acta' ? '16' : '0', tipo === 'acta' ? '' : folioActa, e.fecha, i + 1, p.c26]);
        }

        // ⭐ `[ICR.K8]` El kárdex: una fila por renglón, clonada de la fila de la plantilla (las 42
        // columnas de `kdij`, como el programa las deja) y con lo de negocio pisado. Mapa medido en
        // 2,240 renglones de la 04 (anexo §8). El acta no tiene kárdex.
        if (tipo !== 'acta') {
          const kx = await c.query(
            `CREATE TEMP TABLE _k_${tipo} ON COMMIT DROP AS
               SELECT t.* FROM (SELECT * FROM md.kdij
                                 WHERE c1=$1 AND c4=$2 AND c5=$3 AND btrim(c6::text)=$4
                                   AND btrim(c7::text)=$5 AND btrim(c8::text)=$6
                                 ORDER BY c9::int LIMIT 1) t,
                    generate_series(1, $7::int) g`,
            [suc.valor, d.genero, d.naturaleza, d.grupo, t.serie, t.folio, n]);
          if (kx.rowCount !== n) {
            await c.query('ROLLBACK');
            return { estado: 'rechazada', diferencias, costo_no_confirmado: true, motivo: `El documento plantilla ${coordenadaInventario(tipo)} ${t.folio} no tiene kárdex del que copiar` };
          }
          await c.query(
            `UPDATE _k_${tipo} SET c9 = x.n
               FROM (SELECT ctid, row_number() OVER () AS n FROM _k_${tipo}) x
              WHERE _k_${tipo}.ctid = x.ctid`);
          for (let i = 0; i < n; i++) {
            const f = lineas[i];
            const cant = cantidadDelRenglon(tipo, f);
            const p = precio(tipo, f);
            const saldo = saldos.get(f.sku)!;
            await c.query(
              `UPDATE _k_${tipo} SET c3=$1, c8=$2, c10=$3, c11=$4, c12=$5, c13=$6, c14=$7, c17=$8,
                                     c19=$9, c21=$13, c22=$10, c29=$11
                WHERE c9=$12`,
              [f.sku, folio, e.fecha, cant, unidadDe(f.sku), p.c26,
                tipo === 'entrada' ? p.c26 : 0, saldo.existencia, folioActa,
                tipo === 'entrada' ? p.c26 : 0, String(i + 1)[0], i + 1, p.c26]);
            movs.push({ tipo, almacen: suc.valor, sku: f.sku, cantidad: cant, importe: p.c26, fecha: e.fecha });
          }
        }

        tablas.push(tipo);
        escritos[tipo] = { folio, renglones: n, importe };
        this.logger.log(`[${e.folio_suite}] ${coordenadaInventario(tipo)} ${suc.valor}/${folio}: ${n} renglones, $${importe}; contador ${reserva.valor.llave} ${reserva.valor.contadorAntes} → ${reserva.valor.contadorNuevo}${reserva.valor.contadorAtrasado ? ', VENÍA ATRASADO' : ''}`);
      }

      // El acta SIEMPRE se escribe —lleva todo lo contado y arriba ya se rechazó el ajuste sin
      // SKUs resolubles—, pero no se afirma por invariante: sin acta los movimientos quedarían
      // con `c11` vacío, que es el 2.4 % que nadie puede explicar después.
      if (!escritos.acta) {
        await c.query('ROLLBACK');
        return { estado: 'rechazada', diferencias, costo_no_confirmado: true, motivo: 'El acta N-A-45 quedó sin renglones: no se escribe un movimiento sin acta que lo explique' };
      }

      await this.confirmar(c, tablas, movs);

      return {
        estado: 'entregada', diferencias, costo_no_confirmado: true,
        kepler: { sucursal: suc.valor, serie, acta: escritos.acta, ...(escritos.entrada ? { entrada: escritos.entrada } : {}), ...(escritos.salida ? { salida: escritos.salida } : {}) },
      };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Ajuste de inventario ${e.folio_suite} rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazada', motivo };
    } finally {
      c.release();
    }
  }
}
