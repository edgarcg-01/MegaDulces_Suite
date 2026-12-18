import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import {
  MOTIVO_NO_SE_SABE, MOTIVO_TOPE_DIARIO, RECHAZO_UNIDAD_LEVANTADA_MSG, baseLevantada, rechazoUnidadLevantada, warehouseName,
  type KeplerRequisitionSinkPort,
  type KeplerTraspasosBuscados,
  type KeplerRequisitionEntrada,
  type KeplerRequisitionLine,
  type KeplerRequisitionResultado,
} from '@megadulces/contracts';

import { reservarFolioKepler } from '@megadulces/platform-core';

import { DOCTIPOS, coordenada } from './kepler-doctipo';
import { MARCA_SUITE, plantillaDe, servidoresEncendidos, topeDiario, urlDeServidor } from './kepler-servidores';
import { moldeVivo } from './kepler-molde-vivo';
import { piezasEnteras } from './fraccion-caja';
import {
  cajaFichaKepler, factorCoincideConFicha, factorFichaKepler, frenoFichaSinCaja, presentacionEnFicha, type PresentacionFicha,
} from './ficha-kepler';
// `[PQ.112.7]` La FORMA del renglón (qué va en c9/c11/c12/c55/c56/c57/c58) vive aparte, para poder
// probarla sin un Postgres. Acá se decide QUÉ caja aplica; allá, CÓMO se escribe.
import { renglonKepler } from './renglon-kepler';
// `[KR.16]` `textoKepler` vive en `kepler-texto.ts` (`[PQ.160]`); se reexporta para no mover a quien ya lo importa de aquí.
import { textoKepler } from './kepler-texto';
export { textoKepler };
import { PEDIDO_REPETIDO_SQL, momentoMx, motivoPedidoRepetido, type PedidoRepetido } from './traspaso-repetido';

/** `[PQ.17]` Piezas enteras de un renglón con fracción de caja, o `null` (misma regla que la mesa y el lote). */
const piezasEnterasDe = (l: { sku: string; cajas: number; piezas_por_caja?: number | null }): number | null =>
  piezasEnteras({ sku: l.sku, final_qty: l.cajas, piezas_por_caja: l.piezas_por_caja ?? null });

/**
 * `[PQ.146]` El texto de condiciones (`kdm1.c30`) que Kepler escribe para un plazo (`c17`), medido en
 * 28,716 de 28,735 documentos de compra capturados a mano (6 meses): 0 → «Pago de contado»; N →
 * «N días fecha factura». Las 19 que no lo siguen son texto libre («Pago en efectivo», «30 dias»).
 */
export const condicionDePlazo = (dias: number): string => (dias === 0 ? 'Pago de contado' : `${dias} días fecha factura`);

/**
 * `[AB.NI.8]` **Qué cuenta el tope diario del servidor.** Vive aparte y exportada porque es un
 * gate, y un gate sin prueba negativa es una intención.
 *
 * ⛔⛔ Cuenta **SÓLO el tipo de documento que se está escribiendo**. Antes sumaba los dos —el
 * `X-A-30` de la compra y el `U-D-40` del traspaso— contra un tope que el interruptor define POR
 * TIPO (`kepler_push_switch.tipo`), así que el cupo de uno se lo comía el otro.
 *
 * Medido en prod el 2026-11-24: **la compra no tiene tope en ninguna de las 9 sucursales** y
 * escribe hasta **15 `X-A-30` en un día**; el traspaso está encendido sólo en Morelia Madero y
 * Morelia Abastos, con **tope 1**. En el servidor 08, **19 de los últimos 30 días** tuvieron al
 * menos un `X-A-30`, o sea que el traspaso nacía bloqueado dos de cada tres días. *Resultado:
 * **cero** `U-D-40` escritos por la Suite en toda la historia del ODS.* Y el motivo que leía la
 * persona —«Tope diario alcanzado: 8 de 1»— hablaba de documentos que ella nunca pidió.
 *
 * Los tres parámetros son siempre `$1` servidor · `$2` fecha · `$3` marca de la Suite.
 */
export function conteoDelTope(esTraspaso: boolean): { sql: string; queCosa: string } {
  return esTraspaso
    ? {
        queCosa: 'pedidos de sucursal',
        sql: `SELECT count(*)::int AS n FROM md.kdm1
               WHERE c1=$1 AND c9::date = $2::date
                 AND c2='U' AND c3='D' AND btrim(c4::text)='40' AND btrim(c24) LIKE $3`,
      }
    : {
        queCosa: 'requisiciones de compra',
        sql: `SELECT count(*)::int AS n FROM md.kdm1
               WHERE c1=$1 AND c9::date = $2::date
                 AND c2='X' AND c3='A' AND btrim(c4::text)='30' AND btrim(c11) LIKE $3`,
      };
}

/**
 * `[PQ.146]` El plazo del proveedor en la ficha de Kepler (`kdxd.c16`, días). Fail-closed: un plazo
 * que no es un entero ≥ 0 (hay un proveedor con −1 en los nueve servidores) NO se escribe ni se
 * reemplaza por el de la plantilla — se rechaza con el motivo, y lo corrige Compras en la ficha.
 */
export function plazoDeKepler(c16: unknown):
  | { ok: true; valor: { dias: string; condicion: string } }
  | { ok: false; motivo: string } {
  const t = String(c16 ?? '').trim();
  const n = Number(t);
  if (t === '' || !Number.isInteger(n) || n < 0) {
    return { ok: false, motivo: `su plazo en la ficha (kdxd.c16) es «${t || 'vacío'}», no un número de días válido` };
  }
  return { ok: true, valor: { dias: String(n), condicion: condicionDePlazo(n) } };
}

/** `[KR.17]` Quién capturó (`kdm1.c67`, varchar(23)): lo escribió la Suite, no una persona. */
export const CAPTURISTA_SUITE = 'SUITE';

/** `[KR.17]` Hora de captura como la guarda Kepler (`kdm1.c69`, varchar(5)): `HH:MM`, hora de México. */
export const horaMx = (d: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

/**
 * La segunda pasada sobre el encabezado copiado de la plantilla: entrega, impuestos en 0, horas, capturista y fiscales.
 * `$1` fecha · `$2` hora de México (`horaMx`) · `$3` capturista · `$4`–`$7` fiscales.
 *
 * `[KR.18]` `c62` es la hora del ticket (ERP_KEPLER §3.y), la que leen el Tablero de pedidos, la lista del surtidor y
 * el origen del pedido. Sin tocarla se heredaba la de la PLANTILLA: el 2026-12-18 los traspasos que la Suite escribió
 * a las 00:10 decían «22:10» en Morelia Abastos y «15:52» en CEDIS, y el Tablero los ponía en el futuro («hace 0 min»).
 * Va con el MISMO parámetro que `c69`, como ya lo hace el pedido de Telemarketing (`kepler-pedido-tlmk-sink`), que
 * escribe `c62 = $3, c69 = $3` en prod: es el testigo de que las dos columnas aceptan el mismo valor.
 */
export const SQL_ENCABEZADO_CAPTURA =
  'UPDATE _h SET c18 = $1, c14 = 0, c15 = 0, c62 = $2, c69 = $2, c67 = $3, c22 = $4, c33 = $5, c34 = $6, c35 = $7';

/** Número de Kepler (texto con formato) → number. `0` si viene vacío. */
const num = (v: unknown): number =>
  Number(String(v ?? '').replace(/[^0-9.-]/g, '') || 0);

/**
 * `[KR.1]` + `[KR.6]` — **Escribe la requisición en Kepler, en el idioma de Kepler.**
 *
 * Plan: [`FASE_KR_REQUISICION_A_KEPLER.md`](../../../../../docs/IMPLEMENTACION/FASES/FASE_KR_REQUISICION_A_KEPLER.md).
 * Verificado contra el ERP vivo el 2026-10-13 (tres documentos escritos, vistos en pantalla y
 * borrados; `md_00` volvió a `3110 / 3110`).
 *
 * ── Por qué CLONA y no construye la fila ────────────────────────────────────────────────────
 *
 * ⛔ Porque no se puede construir: **las 200 columnas de `md.kdm1` son `NOT NULL`** (y las 70 de
 * `md.kdm2`). Habría que inventar un valor para doscientas columnas que nadie decodificó. Clonar
 * una requisición real y pisar **sólo** los campos de negocio deja el resto con valores que el
 * propio Kepler escribió, que es la única garantía disponible de que son válidos.
 *
 * ⚠️ El precio es una dependencia: si alguien da de baja el documento plantilla, esto deja de
 * funcionar — y lo dice con todas sus letras en vez de fallar con un `undefined`.
 *
 * ── ⭐⭐ Por qué la UNIDAD se resuelve y no se impone (`[KR.6]`) ────────────────────────────
 *
 * La versión anterior escribía `c11='CJA'` fijo. Medido: **`CJA` es unidad de línea en 24 de
 * 17,810 renglones (0.13%)** — Kepler expresa la línea en la unidad del producto (PAQ 64%, PZA
 * 28%, KG 5%) y declara la caja aparte en `c55`/`c58`. Lo que escribíamos el ERP lo aceptaba y
 * **significaba otra cosa** que los otros 17,786, y de esa unidad dependen la conversión a OC, la
 * recepción y el descuento de inventario.
 *
 * Así que la unidad se lee del precedente del propio ERP: el último renglón de requisición u
 * orden de compra de ese SKU en esa sucursal.
 *
 * ⛔⛔ **Y no se usa a ciegas: se CONTRASTA contra el testigo de la Suite.** Sobre 4,842 SKUs
 * presentes en ambos lados coinciden en **86.6%**, y los 650 que no tienen un patrón único —
 * Kepler dice `c58=1` (sin caja) y la Suite dice 50, 24, 12… Convertir ahí sin contrastar
 * escribiría un pedido **hasta 50 veces menor**, con el documento viéndose perfecto en pantalla.
 *
 * **Fail-closed: si un solo renglón no se puede resolver, NO se escribe la requisición.**
 * Cuesta poco y está medido: de 130 requisiciones elegibles, **122 pasan limpias (93.8%)**; los
 * renglones problemáticos son 49 de 1,693 (2.9%). Escribir parcial dejaría al comprador con un
 * pedido incompleto que parece completo, y caer a una unidad por defecto es justo el error de
 * 50× que esto evita. El rechazo devuelve **cuáles** SKUs y por qué, que es lo que se arregla.
 *
 * ── Por qué una sentencia por renglón ───────────────────────────────────────────────────────
 *
 * ⭐ Los tipos de Kepler no son uniformes y no se adivinan: `c7` es `numeric`, `c51`–`c54` son
 * texto, otras guardan números como texto con formato. Un `c7 = x.n::text` ya reventó. Mandando
 * **parámetros** contra la columna destino, Postgres resuelve el tipo solo.
 *
 * ── Qué NO hace ─────────────────────────────────────────────────────────────────────────────
 *
 * No toca `md.kdfolio`: sólo lleva prefijos del POS y no tiene fila para `XA3001-`. El folio es
 * denso y se deriva con `MAX+1`.
 *
 * No toma `LOCK TABLE`: bloquearía todas las capturas del ERP, que está en uso activo. La llave
 * primaria `(c1..c6)` ya hace que una carrera por el mismo folio **falle sola y sin daño**.
 *
 * ⛔ **No es idempotente.** Un sink entrega lo que le dan; llamarlo dos veces escribe dos
 * documentos — pasó cuatro veces el 2026-10-13 con la misma requisición. Quien llama DEBE mirar
 * `purchase_requisitions.kepler_folio` antes (mig `20261013140000`). La excepción es el TRASPASO desde
 * `[PQ.197]` DT35: busca su folio en Kepler antes de escribir (`yaEscrito`).
 */
@Injectable()
export class KeplerRequisitionSinkAdapter implements KeplerRequisitionSinkPort, OnModuleDestroy {
  private readonly logger = new Logger(KeplerRequisitionSinkAdapter.name);
  /**
   * `[KR.11]` **Un pool por servidor Kepler**, creado al primer uso. Cada sucursal escribe en SU
   * base (`md_NN`); la regla de qué variable abre qué servidor vive en `kepler-servidores.ts`.
   * ⛔ Un servidor sin `KEPLER_PUSH_URL_NN` queda apagado — nunca se redirige a oficinas.
   */
  private readonly pools = new Map<string, Pool>();

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
      this.pools.set(url, p);
    }
    return p;
  }

  constructor() {
    const encendidos = servidoresEncendidos(process.env);
    if (!encendidos.length) this.logger.warn('Ningún KEPLER_PUSH_URL_NN definido — la escritura a Kepler queda apagada.');
    else this.logger.log(`Escritura a Kepler encendida para: ${encendidos.map((s) => s.sucursal).join(', ')}`);
  }

  async onModuleDestroy() {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  /** `true` si al menos un servidor está configurado y responde. */
  async disponible(): Promise<boolean> {
    for (const s of servidoresEncendidos(process.env)) {
      try { await this.poolDe(s.url).query('SELECT 1'); return true; }
      catch (e) { this.logger.warn(`Kepler ${s.sucursal} no responde: ${(e as Error).message}`); }
    }
    return false;
  }


  /**
   * `[KR.16]` El único paso que ESCRIBE en el ERP: pasar las tablas temporales a `md.kdm1` /
   * `md.kdm2` y confirmar. Aparte para que el ensayo (`kepler-requisition-sink.ensayo.spec.ts`)
   * corra TODO el SQL real contra cada servidor —plantilla, proveedor, tope, folio, tipos— y
   * termine en `ROLLBACK` en vez de aquí.
   */
  protected async confirmar(c: PoolClient, conOrden = false): Promise<void> {
    await c.query('INSERT INTO md.kdm1 SELECT * FROM _h');
    await c.query('INSERT INTO md.kdm2 SELECT * FROM _l');
    if (conOrden) {
      await c.query('INSERT INTO md.kdm1 SELECT * FROM _oh');
      await c.query('INSERT INTO md.kdm2 SELECT * FROM _ol');
    }
    await c.query('COMMIT');
  }

  /**
   * `[PQ.197]` DT35 — **¿este pedido de sucursal ya está en Kepler?** La Suite guarda el folio después
   * del `COMMIT` del ERP: si la respuesta se pierde en medio, la requisición queda sin folio y el
   * siguiente intento escribiría el mismo pedido otra vez. Misma regla que el pedido de telemarketing
   * (`[COT.36]`): el folio solo, o el folio y lo que alguien le agregó después de un espacio.
   *
   * ⛔ Un pedido CANCELADO en Kepler también cuenta: alguien lo canceló allá a propósito, y volver a
   * escribirlo lo reviviría.
   */
  private async yaEscrito(c: PoolClient, e: KeplerRequisitionEntrada): Promise<KeplerRequisitionResultado | null> {
    const ya = await c.query(
      `SELECT c6, btrim(c43) AS c43, (SELECT count(*)::int FROM md.kdm2 l WHERE l.c1 = k.c1 AND l.c2 = k.c2 AND l.c3 = k.c3
               AND l.c4 = k.c4 AND l.c5 = k.c5 AND l.c6 = k.c6) AS n
         FROM md.kdm1 k WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40'
          AND (btrim(c24) = $2 OR btrim(c24) LIKE ($2::text || ' %'))
        ORDER BY c6 LIMIT 1`, [e.sucursal, e.folio_suite]);
    if (!ya.rowCount) return null;
    const r = ya.rows[0];
    this.logger.warn(`Traspaso ${e.folio_suite} ya estaba en Kepler ${e.sucursal}/${r.c6}${r.c43 === 'C' ? ' (cancelado allá)' : ''}: no se escribe otra vez`);
    return { estado: 'entregada', ya_estaba: true, kepler: { sucursal: e.sucursal, folio: String(r.c6).trim(), renglones: Number(r.n) } };
  }

  /**
   * `[PQ.198]` DT39 — **Antes de cerrar un traspaso que no salió, se le pregunta a Kepler si lo tiene.** Por el
   * folio de la Suite en `c24` (el folio solo o con algo después de un espacio, la regla de `yaEscrito`), en el
   * servidor vivo de quien surte. Sólo lee. Nunca lanza: una falla es `sin_respuesta`, y entonces nada se cierra.
   */
  async buscarTraspasos(sucursal: string, folios: readonly string[]): Promise<KeplerTraspasosBuscados> {
    const srv = urlDeServidor(sucursal, process.env);
    if (!srv.ok) return { estado: 'sin_servidor', motivo: `La Suite no tiene conexión con Kepler de ${warehouseName(sucursal)}` };
    const lista = [...new Set(folios.map((f) => String(f).trim()).filter(Boolean))];
    if (!lista.length) return { estado: 'contesto', encontrados: new Map() };
    let c: PoolClient | null = null;
    try {
      c = await this.poolDe(srv.valor).connect();
      const r = await c.query(
        `SELECT split_part(btrim(c24), ' ', 1) AS rq, btrim(c6) AS folio, btrim(coalesce(c43, '')) AS c43
           FROM md.kdm1
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40'
            AND split_part(btrim(coalesce(c24, '')), ' ', 1) = ANY($2::text[])
          ORDER BY (btrim(coalesce(c43, '')) = 'C'), c6`, [sucursal, lista]);
      // Si hubiera dos con el mismo folio, gana el vivo (el orden pone los cancelados al final).
      const encontrados = new Map<string, { folio: string; cancelado: boolean }>();
      for (const x of r.rows) if (!encontrados.has(String(x.rq))) encontrados.set(String(x.rq), { folio: String(x.folio), cancelado: x.c43 === 'C' });
      return { estado: 'contesto', encontrados };
    } catch (err) {
      return { estado: 'sin_respuesta', motivo: `Kepler de ${warehouseName(sucursal)} no contestó: ${(err as Error).message}` };
    } finally {
      c?.release();
    }
  }

  async entregar(e: KeplerRequisitionEntrada): Promise<KeplerRequisitionResultado> {
    if (!e.lineas?.length) return { estado: 'rechazada', motivo: 'La requisición no tiene renglones' };

    const tipo = e.tipo ?? 'compra';
    const d = DOCTIPOS[tipo];

    // `[PQ.135]`/`[DT5]` Con qué estado nace el documento. Ausente = el del tipo. Un estado que el
    // tipo no declara se RECHAZA antes de abrir la conexión: un `c11` inventado no rompe nada al
    // escribir, pero deja el documento fuera de todos los filtros del ERP y de la Suite, y eso se
    // descubre cuando alguien pregunta por qué su pedido no le llegó a nadie.
    const pedido = e.estado_inicial?.trim().toUpperCase();
    if (pedido && !(d.estadosIniciales ?? []).includes(pedido)) {
      return {
        estado: 'rechazada',
        motivo: `Estado inicial «${e.estado_inicial}» no válido para ${coordenada(tipo)}: ` +
          `${(d.estadosIniciales ?? []).length ? `sólo ${(d.estadosIniciales ?? []).join(' o ')}` : 'este documento no admite elegir estado'}`,
      };
    }
    /** El `c11` del encabezado, y el `c28` de cada renglón, que lo sigue. */
    const estadoDoc = pedido || d.c11;

    // El documento se crea en el servidor de `e.sucursal` (en el traspaso, el ORIGEN).
    const srv = urlDeServidor(e.sucursal, process.env);
    if (!srv.ok) return { estado: 'rechazada', motivo: srv.motivo };
    // ⚠️ La plantilla del traspaso **no tiene default** en ningún servidor: hay que elegir a mano
    // un `U-D-40` en `AUTORIZADO`. Clonar uno procesado arrastra quién surtió, checó y embarcó.
    const pl = plantillaDe(tipo, e.sucursal, process.env);
    if (!pl.ok) return { estado: 'rechazada', motivo: `${pl.motivo} (${coordenada(tipo)})` };
    /** El molde que dice el secreto. El que se clona es `tmpl`, ya comprobado vivo (`[PQ.134]`). */
    const configurado = pl.valor;

    const c = await this.poolDe(srv.valor).connect();
    /** `[PQ.198]` Ya se mandó el COMMIT: si algo falla desde aquí, no se sabe si quedó escrito. */
    let confirmando = false;
    try {
      // `[PQ.197]` DT35: antes que nada (también antes del tope: si ya salió, no hay nada que contar).
      if (tipo === 'traspaso') {
        const ya = await this.yaEscrito(c, e);
        if (ya) return ya;
      }

      // ── La CONTRAPARTE de `c10`, que es distinta en cada tipo ─────────────────────────────
      // ⛔ En los dos casos tiene que existir EN KEPLER. Un código válido en la Suite pero
      // desconocido para el ERP no falla al escribir: produce un documento que apunta a algo
      // que no existe, y eso lo descubre alguien de compras días después.
      let c10: string, c32: string;
      /** `[PQ.146]` Sólo la compra: el plazo del proveedor en ESTE servidor. El traspaso no tiene plazo. */
      let plazo: { dias: string; condicion: string } | undefined;

      if (tipo === 'compra') {
        if (!e.proveedor_code?.trim()) return { estado: 'rechazada', motivo: 'Sin código de proveedor Kepler (kdm1.c10 es obligatorio)' };
        // `[PQ.17]` D22 (PM, 2026-10-27): el testigo de «proveedor conocido» es el CATÁLOGO de
        // proveedores de Kepler (`kdxd`: c2 código · c3 nombre), no «ya le compró en esta
        // sucursal». La regla anterior (X-A-30/35 previo con ese c10) rebotaba 34 de 853
        // documentos ($0.70 M) cuyo proveedor SÍ está en el catálogo de esa sucursal: después del
        // corte del 1-oct las sucursales le compran por primera vez a proveedores nacionales.
        // Kepler sólo exige el catálogo; nosotros exigíamos historia. Medido con el simulacro
        // `database/scripts/pq-simulacro-escritura-kepler.js`.
        const prov = await c.query(
          `SELECT btrim(c2) AS code, btrim(c3) AS nombre, c16::text AS dias FROM md.kdxd WHERE btrim(c2)=$1 LIMIT 1`,
          [e.proveedor_code.trim()]);
        if (!prov.rowCount) {
          // `[PQ.24]` El catálogo de la Suite trae proveedores con la clave VIEJA activa y la de
          // Kepler dada de baja (medido 2026-10-29: 24, p. ej. CUERITOS FRYEN `168` activo y
          // `CC031` de baja; Kepler sólo conoce `CC031` en las 9 sucursales). La clave se toma del
          // catálogo de ESTA sucursal por nombre exacto, y sólo si el nombre señala UNA clave.
          const nombre = e.proveedor_nombre?.trim();
          const porNombre = nombre ? await c.query(
            `SELECT DISTINCT btrim(c2) AS code, btrim(c3) AS nombre, c16::text AS dias FROM md.kdxd WHERE upper(btrim(c3)) = upper($1)`,
            [nombre]) : { rowCount: 0, rows: [] };
          if (porNombre.rowCount !== 1) {
            return { estado: 'rechazada', motivo: `Kepler (sucursal ${e.sucursal}) no tiene al proveedor ${e.proveedor_code} en su catálogo (kdxd)`
              + (porNombre.rowCount ? ` y su nombre corresponde a ${porNombre.rowCount} claves` : '') };
          }
          this.logger.warn(`Proveedor ${e.proveedor_code} no existe en Kepler ${e.sucursal}; se usa ${porNombre.rows[0].code} (mismo nombre en kdxd)`);
          prov.rows[0] = porNombre.rows[0];
        }
        c10 = prov.rows[0].code;
        c32 = e.proveedor_nombre?.trim() || prov.rows[0].nombre;
        const p = plazoDeKepler(prov.rows[0].dias);
        if (!p.ok) return { estado: 'rechazada', motivo: `Proveedor ${c10} en Kepler (sucursal ${e.sucursal}): ${p.motivo}` };
        plazo = p.valor;
      } else {
        // ⭐ El destino de un traspaso NO es un almacén: es un pseudo-cliente `TI###`, y **no se
        // puede inferir del número de sucursal** — `02` La Piedad es `TI008` y `03` 8 Esquinas
        // es `TI002`. La equivalencia vive en `md.pv_suc_ip` (`c1` sucursal → `c7` TI), que es
        // la misma fuente que ADR-091 señala como la buena (cruzar por número da 5% de acierto).
        if (!e.destino_sucursal?.trim()) return { estado: 'rechazada', motivo: 'Un traspaso necesita la sucursal DESTINO' };
        const ti = await c.query(
          `SELECT btrim(c7) AS ti, btrim(c2) AS nombre FROM md.pv_suc_ip WHERE btrim(c1)=$1 AND btrim(coalesce(c7,'')) <> ''`,
          [e.destino_sucursal.trim()]);
        if (!ti.rowCount) return { estado: 'rechazada', motivo: `pv_suc_ip no tiene el TI### de la sucursal ${e.destino_sucursal}: no se sabe a quién va el traspaso` };
        c10 = ti.rows[0].ti;
        // El nombre lo pone el ERP a partir de cómo ya nombró a ese TI, no lo inventamos.
        const nom = await c.query(
          `SELECT btrim(c32) AS nombre FROM md.kdm1
            WHERE c1=$1 AND c2='U' AND c3='D' AND btrim(c4::text)='40' AND btrim(c10)=$2
              AND btrim(coalesce(c32,'')) <> ''
            GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
          [e.sucursal, c10]);
        c32 = nom.rows[0]?.nombre || ti.rows[0].nombre;

        // ⛔ `[PQ.198]` DT38 — desde el segundo intento: si quien surte ya tiene un pedido vivo a este destino,
        // capturado desde la aprobación y con alguno de estos productos, no se escribe (`traspaso-repetido.ts`).
        if (e.sin_repetir_desde) {
          const m = momentoMx(e.sin_repetir_desde);
          if (!m) return { estado: 'rechazada', motivo: `No se pudo leer cuándo se aprobó (${e.sin_repetir_desde}): no se manda sin revisar si ya se pidió` };
          const skus = [...new Set(e.lineas.map((l) => String(l.sku).trim()))];
          const rep = await c.query(PEDIDO_REPETIDO_SQL, [e.sucursal, c10, m.fecha, m.hora, e.folio_suite, skus]);
          if (rep.rowCount) {
            const p: PedidoRepetido = { folio: String(rep.rows[0].folio), dia: String(rep.rows[0].dia), hora: String(rep.rows[0].hora ?? ''),
              skus: (rep.rows[0].skus as string[]).map(String) };
            this.logger.warn(`[PQ.198] Traspaso ${e.folio_suite}: ${e.sucursal} ya tiene el pedido ${p.folio} con ${p.skus.length} de sus productos; no se escribe`);
            return { estado: 'rechazada', motivo: motivoPedidoRepetido(p, warehouseName(e.sucursal), skus.length), repetido: { folio: p.folio, skus: p.skus } };
          }
        }
      }

      // ⛔ `[KR.17]` RFC y domicilio de la CONTRAPARTE (`c22`, `c33`–`c35`): del último documento
      // del mismo tipo con ese `c10` en ESTE servidor. Antes se heredaban de la plantilla, y el
      // canario de Yurécuaro (2026-10-24) salió a nombre de Cueritos Lupita con el domicilio del
      // proveedor de la plantilla. Si no hay precedente, vacío — nunca el de otro.
      const fiscal = (await c.query(
        `SELECT coalesce(c22,'') AS c22, coalesce(c33,'') AS c33, coalesce(c34,'') AS c34, coalesce(c35,'') AS c35
           FROM md.kdm1
          WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text) = ANY($4::text[]) AND btrim(c10)=$5
          ORDER BY c9 DESC, c6 DESC LIMIT 1`,
        [e.sucursal, d.genero, d.naturaleza, tipo === 'compra' ? ['30', '35'] : ['40'], c10])).rows[0]
        ?? { c22: '', c33: '', c34: '', c35: '' };

      // ⭐ `[KR.6]` **No hay resolución de unidad: se escribe en `CJA`, tal cual.**
      // La versión anterior leía el precedente del ERP y convertía cajas → `PAQ`, contrastando
      // dos factores de caja. Se retiró el 2026-10-14 tras medir que (a) Kepler **no convierte
      // entre documentos** —copia el renglón, razón 1.0000— y (b) el factor para convertir no se
      // pudo fijar: `kdm2.c58` es el empaque de esa compra, no la caja del producto. Convertir
      // con un factor no verificado es el modo de fallar que esto existe para evitar.
      // `[PQ.17]` **La excepción, medida:** una fracción de caja que es un número ENTERO de
      // piezas (la mesa deja capturar en piezas: 0.4 cj × 10 = 4 pz) se escribe en la **unidad
      // base** del producto en ESTE servidor (`kdii.c11`), con `c58 = 1` y el costo por pieza
      // (`costo_caja ÷ piezas_por_caja`). Es lo que Kepler hace en el 64 % de sus propias líneas
      // (PAQ/PZA, plan PQ §12.3). Los 42 renglones vivos con fracción (2026-10-27) eran todos
      // piezas enteras; redondear a caja inventaba compra (×2.5) y a cero borraba lo pedido.
      // ⛔ Ni cajas ni piezas enteras → se rechaza con el SKU (fail-closed, como siempre).
      //
      // ⭐ `[PQ.19]` D24 (PM, 2026-10-27): **el TRASPASO va entero en unidad base.** Medido en
      // 57,188 renglones `U-D-40` de 60 días: Kepler escribe el pedido de traspaso en la unidad
      // base del producto en el 99.2 % (PAQ 66.7 %, PZA 24.5 %, KG 7.7 %) y en `CJA` en el 0.1 %;
      // `U-D-41` y `U-A-50` copian la unidad. Escribir cajas como `CJA` viajaba hasta la recepción
      // en una unidad que el ERP casi no usa. Por eso todo renglón de traspaso pasa por el camino
      // de piezas, y además el factor de la Suite se CONTRASTA con la ficha del servidor origen:
      // si no coinciden, la cantidad escrita sería otra (el error de 50× de `[KR.6]`).
      //
      // ⭐⭐ `[PQ.197]` DT31 (Francisco, 2026-12-16; firmada por Edgar): **«en la unidad levantada es en la que
      // se escribe».** D24 tenía razón en que la LÍNEA va en unidad base (`c11`, como Kepler), y se quedó
      // corta en lo demás: también ponía la base en la PRESENTACIÓN (`c55`/`c56`/`c58`), que es lo que lee
      // quien surte. Una sucursal pidió cajas y a la otra le llegó un pedido de paquetes. Medido el
      // 2026-12-16: 389 de 393 renglones de caja completa salieron así; en los pedidos que se capturan a
      // mano la presentación es la que se pidió. El renglón que trae `pedido` va por ese camino; el que no
      // lo trae (requisición anterior) sigue como antes.
      const esTraspaso = tipo === 'traspaso';
      const conUnidad = esTraspaso ? e.lineas.filter((l) => l.pedido) : [];
      const enPiezas = e.lineas.filter((l) => (esTraspaso ? !l.pedido : l.cajas !== Math.round(l.cajas)));
      const sinUnidad = enPiezas.filter((l) => piezasEnterasDe(l) === null);
      if (sinUnidad.length) {
        return {
          estado: 'rechazada',
          motivo: esTraspaso
            ? `${sinUnidad.length} renglón(es) del traspaso no se pueden pasar a unidad base (sin piezas por caja, o cajas × piezas no da entero): ${sinUnidad.slice(0, 5).map((l) => `${l.sku}=${l.cajas}×${l.piezas_por_caja ?? '?'}`).join(', ')}`
            : `${sinUnidad.length} renglón(es) no son cajas enteras ni piezas enteras: ${sinUnidad.slice(0, 5).map((l) => `${l.sku}=${l.cajas}`).join(', ')}`,
        };
      }
      const unidadBase = new Map<string, string>();
      if (enPiezas.length) {
        const u = await c.query(
          `SELECT btrim(c1) AS sku, c11, c77, c78, c79, c80, c81, c83, c84 FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`,
          [enPiezas.map((l) => l.sku)]);
        const ficha = new Map(u.rows.map((r) => [String(r.sku), factorFichaKepler(r)]));
        for (const [sku, f] of ficha) if (f.unidad_base) unidadBase.set(sku, f.unidad_base);
        const sinFicha = enPiezas.filter((l) => !unidadBase.has(l.sku));
        if (sinFicha.length) {
          return { estado: 'rechazada', motivo: `Kepler (sucursal ${e.sucursal}) no tiene unidad base en la ficha (kdii.c11) para ${sinFicha.slice(0, 5).map((l) => l.sku).join(', ')}: no se puede escribir en piezas` };
        }
        if (esTraspaso) {
          // `[AB.PM.3]` La misma regla con que el pedido a mano lo revisa al capturar (`rechazoDelTraspaso`).
          const distinto = enPiezas.filter((l) => !factorCoincideConFicha(l.piezas_por_caja, ficha.get(l.sku)));
          if (distinto.length) {
            return { estado: 'rechazada', motivo: `El factor de caja de la Suite no coincide con la ficha de Kepler (sucursal ${e.sucursal}): ${distinto.slice(0, 5).map((l) => `${l.sku} Suite ${l.piezas_por_caja} / ficha ${ficha.get(l.sku)?.factor ?? 'sin factor'}`).join(', ')}. No se escribe: la cantidad en unidad base saldría distinta` };
          }
        }
      }
      // `[PQ.197]` Cada renglón levantado, con la unidad de la ficha de ESTA sucursal. La llave es el renglón
      // y no el SKU: el mismo producto puede ir en dos renglones (una caja y 6 paquetes).
      const levantada = new Map<KeplerRequisitionLine, PresentacionFicha>();
      if (conUnidad.length) {
        const u = await c.query(
          `SELECT btrim(c1) AS sku, c11, c77, c78, c79, c80, c81, c83, c84 FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`,
          [conUnidad.map((l) => l.sku)]);
        const ficha = new Map(u.rows.map((r) => [String(r.sku), r]));
        const no: Array<{ sku: string; motivo: string }> = [];
        for (const l of conUnidad) {
          const p = l.pedido!;
          const como = `${p.cantidad} ${p.unidad || '(sin unidad)'} ×${p.factor}`;
          const mal = rechazoUnidadLevantada(p, { cajas: l.cajas, piezasPorCaja: l.piezas_por_caja });
          if (mal) { no.push({ sku: l.sku, motivo: `${como}: ${RECHAZO_UNIDAD_LEVANTADA_MSG[mal]}` }); continue; }
          // Sin la caja de la Suite no hay con qué sacar el costo de la unidad, ni con qué comprobar la cantidad.
          if (!(Number(l.piezas_por_caja) > 0)) { no.push({ sku: l.sku, motivo: `${como}: la Suite no sabe cuántas piezas trae su caja` }); continue; }
          const f = ficha.get(l.sku);
          const pr = presentacionEnFicha(f, p, l.piezas_por_caja);
          if (pr.ok) { levantada.set(l, pr.valor); continue; }
          const caja = f ? cajaFichaKepler(f) : null;
          no.push({ sku: l.sku, motivo: pr.motivo === 'sin_ficha_origen'
            ? `${como}: no tiene ficha con unidad base`
            : `${como}: allá se maneja en ${String(f?.c11 ?? '').trim()}${caja ? `, caja ${caja.unidad} ×${caja.factor}` : ', sin caja'}` });
        }
        if (no.length) {
          return {
            estado: 'rechazada', lineas: no,
            motivo: `${no.length} renglón(es) del traspaso no se pueden escribir en la unidad en que se pidieron (Kepler, sucursal ${e.sucursal}): `
              + `${no.slice(0, 5).map((x) => `${x.sku} ${x.motivo}`).join('; ')}${no.length > 5 ? ` y ${no.length - 5} más` : ''}. No se escribió nada`,
          };
        }
      }
      // ⛔ `[PQ.87]` La ficha de ESTA sucursal manda sobre la caja de la Suite: ver `frenoFichaSinCaja`.
      const sinCajaEnKepler = new Set<string>();
      // `[PQ.112.7]` La caja con que se escribe cada renglón de compra en cajas enteras (`c55`/`c58`).
      const cajaDeCompra = new Map<string, { unidad: string; factor: number }>();
      if (!esTraspaso) {
        const fk = await c.query(
          `SELECT btrim(c1) AS sku, c11, c77, c78, c79, c80, c81, c83, c84 FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`,
          [e.lineas.map((l) => l.sku)]);
        const ficha = new Map(fk.rows.map((r) => [String(r.sku), factorFichaKepler(r)]));
        const freno = frenoFichaSinCaja(e.lineas, ficha, e.sucursal);
        if (freno.motivo) return { estado: 'rechazada', motivo: freno.motivo };
        for (const [sku, u] of freno.sinCaja) {
          sinCajaEnKepler.add(sku);
          if (!unidadBase.has(sku)) unidadBase.set(sku, u);
        }
        // ⭐⭐ `[PQ.112.7]` DR6 (Edgar, 2026-12-02: «si nuestras unidades en pedido son correctas,
        // debemos llevarlas correctas a la orden de compra»). **La compra nace en unidad base, con la
        // caja aparte** — la forma en que Kepler la captura a mano: `c11` unidad base · `c9` cajas ×
        // factor · `c12` costo por unidad base · `c55` la caja de la ficha · `c56` cajas · `c57` costo
        // de la caja · `c58` factor. Así van 1,475 de 1,585 renglones con bulto y 6,966 de 7,779 con
        // caja CJA (120 días, capturados a mano); en `CJA` con `c58 = 1`, como escribía la Suite, 70.
        //
        // Reemplaza al freno de `[PQ.112.8]`, que rechazaba la compra entera cuando la ficha no tenía
        // `CJA`: ya no hace falta, porque nada sale en `CJA`. Aquél comparaba el RÓTULO; esto contrasta
        // el FACTOR, que es lo que de verdad cambia la cantidad escrita.
        //
        // ⛔ Dos rechazos, los dos fail-closed, porque convertir con un factor que no se pudo fijar es
        // el error de 50× de `[KR.6]`:
        //   · la ficha rotula una caja pero no dice cuántas piezas trae (`factor` nulo) → no se escribe;
        //   · el factor de la Suite no es el de la ficha → no se escribe (misma regla que el traspaso).
        //
        // Medido el 2026-12-02 sobre 8,924 renglones de cajas enteras (30 días): el factor de la Suite
        // coincide con el de la ficha en 8,922. ⚠️ Ese 99.98 % es TAUTOLÓGICO —`mv_warehouse_box_factor`
        // saca el factor de esta misma ficha en 8,922 de 8,924—, así que NO prueba que el factor sea el
        // físico: eso lo atestigua la mano de quien recibe, que convierte con él en el 83.5 % (anexo R
        // §3b.5). Lo que sí dice es que escribir en unidad base no reconcilia dos verdades: hay una sola.
        const enCajas = e.lineas.filter((l) => l.cajas === Math.round(l.cajas) && !sinCajaEnKepler.has(l.sku));
        const sinFactor: string[] = [];
        const sinFactorSuite: string[] = [];
        const noCoincide: string[] = [];
        for (const l of enCajas) {
          const fila = fk.rows.find((r) => String(r.sku) === l.sku);
          const caja = fila ? cajaFichaKepler(fila) : null;
          const base = fila ? factorFichaKepler(fila) : null;
          if (!caja || !base?.unidad_base) { sinFactor.push(l.sku); continue; }
          // ⛔ Y si la que no sabe es la SUITE, tampoco se convierte: sin su factor no hay con qué
          // contrastar el de la ficha, y «no poder desmentirlo» no es «coincide». Medido el 2026-12-02:
          // 0 de 8,924 renglones de cajas enteras (30 días) llegan sin factor, así que no frena nada vivo.
          if (!Number.isFinite(Number(l.piezas_por_caja)) || Number(l.piezas_por_caja) <= 0) {
            sinFactorSuite.push(l.sku);
            continue;
          }
          if (!factorCoincideConFicha(l.piezas_por_caja, { factor: caja.factor })) {
            noCoincide.push(l.sku + ' Suite ' + (l.piezas_por_caja ?? '?') + ' / ficha ' + caja.unidad + ' ×' + caja.factor);
            continue;
          }
          unidadBase.set(l.sku, base.unidad_base);
          cajaDeCompra.set(l.sku, caja);
        }
        if (sinFactor.length) {
          return {
            estado: 'rechazada',
            motivo: sinFactor.length + ' renglón(es) no se pueden escribir: la ficha de Kepler (sucursal '
              + e.sucursal + ') no dice cuántas piezas trae la caja de ' + sinFactor.slice(0, 5).join(', ')
              + (sinFactor.length > 5 ? ' y ' + (sinFactor.length - 5) + ' más' : '')
              + '. No se escribió nada en Kepler: completa la caja en esa ficha, o captura la orden a mano allá.',
            lineas: sinFactor.map((sku) => ({ sku, motivo: 'la ficha de Kepler no declara el factor de su caja' })),
          };
        }
        if (sinFactorSuite.length) {
          return {
            estado: 'rechazada',
            motivo: sinFactorSuite.length + ' renglón(es) no se pueden escribir: la Suite no sabe cuántas piezas '
              + 'trae la caja de ' + sinFactorSuite.slice(0, 5).join(', ')
              + (sinFactorSuite.length > 5 ? ' y ' + (sinFactorSuite.length - 5) + ' más' : '')
              + ', y sin ese dato no hay con qué contrastar el de la ficha de Kepler. No se escribió nada.',
            lineas: sinFactorSuite.map((sku) => ({ sku, motivo: 'la Suite no declara el factor de caja de este renglón' })),
          };
        }
        if (noCoincide.length) {
          return {
            estado: 'rechazada',
            motivo: 'El factor de caja de la Suite no coincide con la ficha de Kepler (sucursal ' + e.sucursal
              + '): ' + noCoincide.slice(0, 5).join(', ')
              + (noCoincide.length > 5 ? ' y ' + (noCoincide.length - 5) + ' más' : '')
              + '. No se escribe: la cantidad en unidad base saldría distinta.',
            lineas: noCoincide.map((m) => ({ sku: m.split(' ')[0], motivo: m })),
          };
        }
      }

      // `[PQ.112.7]` Cuatro formas, y las cuatro escriben `c11` en UNIDAD BASE — ya ninguna en `CJA`:
      //   · cajas enteras con caja en la ficha → `c9` = cajas × factor, y la caja va en `c55`/`c58`;
      //   · ficha sin caja (`[PQ.87]`) → la unidad base ES la presentación, factor 1;
      //   · fracción que da piezas enteras (`[PQ.17]`) y traspaso sin unidad guardada (`[PQ.19]` D24) → piezas, factor 1;
      //   · `[PQ.197]` traspaso con la unidad en que se levantó → `c9` = cantidad × factor, y lo levantado en `c55`/`c56`/`c58`.
      // `presentacion` es lo que va en `c56` (cuántas cajas se pidieron), que Kepler guarda aparte de
      // `c9`: medido en 12,980 renglones capturados a mano con caja (120 días), `c56 × c58 = c9` en
      // 12,980 de 12,980.
      const resueltas = e.lineas.map((l) => {
        const lev = levantada.get(l);
        if (lev) {
          return { sku: l.sku, unidad: lev.unidad_base, unidad_caja: lev.unidad, por_caja: lev.factor,
            cantidad: baseLevantada({ ...l.pedido!, factor: lev.factor }), presentacion: l.pedido!.cantidad, divisor: Number(l.piezas_por_caja) };
        }
        const pz = esTraspaso || l.cajas !== Math.round(l.cajas) ? piezasEnterasDe(l) : null;
        if (pz === null && sinCajaEnKepler.has(l.sku)) {
          const u = unidadBase.get(l.sku)!;
          return { sku: l.sku, unidad: u, unidad_caja: u, por_caja: 1, cantidad: l.cajas, presentacion: l.cajas, divisor: 1 };
        }
        if (pz === null) {
          const u = unidadBase.get(l.sku)!;
          const caja = cajaDeCompra.get(l.sku)!;
          return { sku: l.sku, unidad: u, unidad_caja: caja.unidad, por_caja: caja.factor,
            cantidad: l.cajas * caja.factor, presentacion: l.cajas, divisor: caja.factor };
        }
        const u = unidadBase.get(l.sku)!;
        return { sku: l.sku, unidad: u, unidad_caja: u, por_caja: 1, cantidad: pz, presentacion: pz,
          divisor: Number(l.piezas_por_caja) > 0 ? Number(l.piezas_por_caja) : 1 };
      });

      // ⛔ `[PQ.21]` **Las tasas de impuesto del renglón salen de la ficha del producto, no de la
      // plantilla.** Medido el 2026-10-28 en ≥99 % de los renglones X-A-30/35 desde agosto, en los
      // nueve servidores: `kdm2.c17` = |`kdii.c18`| (IVA) y `kdm2.c18` = |`kdii.c19`| (IEPS), en
      // positivo. La versión anterior arrastraba el `-16` / `0` del renglón molde a TODOS los
      // renglones: un dulce con IEPS 8 % salía con IVA 16 % y el total del documento sin impuestos.
      // Sólo compra: el traspaso no se midió y queda como estaba (declarado en el plan PQ).
      const tasas = new Map<string, { iva: number; ieps: number }>();
      if (!esTraspaso) {
        const t = await c.query(
          `SELECT btrim(c1) AS sku, c18, c19 FROM md.kdii WHERE btrim(c1) = ANY($1::text[])`,
          [e.lineas.map((l) => l.sku)]);
        for (const r of t.rows) tasas.set(String(r.sku), { iva: Math.abs(num(r.c18)), ieps: Math.abs(num(r.c19)) });
        const sinTasa = e.lineas.filter((l) => !tasas.has(l.sku));
        if (sinTasa.length) {
          return { estado: 'rechazada', motivo: `Kepler (sucursal ${e.sucursal}) no tiene ficha (kdii) para ${sinTasa.slice(0, 5).map((l) => l.sku).join(', ')}: no se conoce su IVA/IEPS` };
        }
      }

      // ⛔ `[KR.12]` El tope diario del servidor: cuántos documentos con marca de la Suite ya
      // tienen esta fecha en ESTE servidor. Se cuenta en Kepler, no en la Suite: lo que importa
      // es lo que el ERP ya tiene, incluido lo que escribió otro proceso o un reintento.
      // ⚠️ Dos aprobaciones simultáneas pueden pasar las dos (no hay candado): el pool es de 2.
      // `[PQ.20]` El tope lo decide la Suite (tabla `kepler_push_switch`); `null` = sin tope. La
      // variable sólo vale si el service no lo mandó (tabla todavía sin migrar).
      //
      // ⛔⛔ `[AB.NI.8]` **El tope cuenta SÓLO su propio tipo de documento.** Antes sumaba los dos
      // —`X-A-30` de compra y `U-D-40` de traspaso— contra un tope que el interruptor define POR
      // TIPO (`kepler_push_switch.tipo`), así que el cupo de uno se lo comía el otro.
      //
      // Medido en prod el 2026-11-24, y no era un caso raro: **la compra no tiene tope en ninguna
      // de las 9 sucursales** y escribe hasta 15 `X-A-30` en un día, mientras el traspaso está
      // encendido sólo en Morelia Madero y Morelia Abastos con **tope 1**. En el servidor 08, **19
      // de los últimos 30 días** tuvieron al menos un `X-A-30`, o sea que el traspaso nacía
      // bloqueado 2 de cada 3 días. *Resultado: **cero** `U-D-40` escritos por la Suite en toda la
      // historia del ODS* — el primer pedido de sucursal nunca pudo salir, y el motivo que leía la
      // persona («Tope diario alcanzado: 8 de 1») hablaba de documentos que ella no había pedido.
      const tope = e.tope_dia === undefined ? topeDiario(e.sucursal, process.env) : e.tope_dia;
      if (tope !== null) {
        const cuenta = conteoDelTope(esTraspaso);
        const hoy = await c.query(cuenta.sql, [e.sucursal, e.fecha, `${MARCA_SUITE}%`]);
        if (hoy.rows[0].n >= tope) {
          return { estado: 'rechazada', motivo: `${MOTIVO_TOPE_DIARIO} ${e.sucursal} alcanzado: ${hoy.rows[0].n} de ${tope} ${cuenta.queCosa} hoy` };
        }
      }

      // ⛔⛔ `[PQ.134]` El molde tiene que estar VIVO, y se comprueba antes de abrir la transacción.
      // El 2026-12-12 el de la 08 (`1/0001597`) estaba cancelado y vacío: 180 traspasos rebotaron en
      // 19 días con «no tiene renglones», que no decía por qué. En el traspaso, un molde muerto se
      // reemplaza por el sano más reciente del servidor (D1, `kepler-molde-vivo.ts`); la compra no cambia.
      const molde = await moldeVivo(c, tipo, e.sucursal, configurado);
      if (!molde.ok) return { estado: 'rechazada', motivo: molde.motivo };
      const tmpl = molde.valor;
      if (tmpl.sustituye) {
        this.logger.warn(`[PQ.134] ${e.folio_suite}: la plantilla ${coordenada(tipo)} ${e.sucursal}/${tmpl.serie}/${tmpl.sustituye.folio} `
          + `${tmpl.sustituye.porque}; se copia ${tmpl.serie}/${tmpl.folio}. Elegir otra en ${d.envFolio}_${e.sucursal}`);
      }

      await c.query('BEGIN');

      const h = await c.query(
        `CREATE TEMP TABLE _h ON COMMIT DROP AS
           SELECT * FROM md.kdm1
            WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4 AND btrim(c5::text)=$5 AND c6=$6`,
        [e.sucursal, d.genero, d.naturaleza, d.grupo, tmpl.serie, tmpl.folio]);
      if (h.rowCount !== 1) {
        await c.query('ROLLBACK');
        return { estado: 'rechazada', motivo: `No existe el documento plantilla ${coordenada(tipo)} ${e.sucursal}/${tmpl.serie}/${tmpl.folio} en Kepler` };
      }

      // El folio sale del CONTADOR de Kepler (`greatest(c4, MAX+1)`, con el candado de `sqliov` que
      // serializa con la pantalla de Kepler y avanza el contador) — [PGP.122.4]. Antes era `MAX+1`
      // dentro del UPDATE: no tocaba el contador y lo dejaba atrasado (medido en 00/01/06/08), y el
      // próximo folio capturado directo en Kepler chocaba.
      // `c11` y la marca cambian según el tipo: en la compra `c11` ES la referencia; en el traspaso es
      // el ESTADO del flujo y la referencia se va a `c24`.
      const reserva = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: d.genero as 'X' | 'U' | 'N', naturaleza: d.naturaleza as 'A' | 'D', tipo: Number(d.grupo), serie: Number(tmpl.serie) });
      if (!reserva.ok) { await c.query('ROLLBACK'); return { estado: 'rechazada', motivo: `Folio Kepler ${coordenada(tipo)} (${e.sucursal}): ${reserva.motivo}` }; }
      // `[PQ.197]` DT35, otra vez y con el contador ya tomado: si otro envío del mismo pedido escribió
      // mientras éste esperaba el candado, aquí ya se ve. El ROLLBACK devuelve también el folio reservado.
      if (esTraspaso) {
        const ya = await this.yaEscrito(c, e);
        if (ya) { await c.query('ROLLBACK'); return ya; }
      }
      // ⛔ `[PQ.198]` El tope, otra vez y con el contador tomado. El conteo de arriba corre antes del candado:
      // dos envíos a la misma sucursal podían leer los dos «4 de 5» y escribir los dos. El candado del contador
      // los pone en fila, así que aquí el segundo ya ve lo que escribió el primero.
      if (tope !== null) {
        const cuenta = conteoDelTope(esTraspaso);
        const otraVez = await c.query(cuenta.sql, [e.sucursal, e.fecha, `${MARCA_SUITE}%`]);
        if (Number(otraVez.rows[0]?.n ?? 0) >= tope) {
          await c.query('ROLLBACK');
          return { estado: 'rechazada', motivo: `${MOTIVO_TOPE_DIARIO} ${e.sucursal} alcanzado: ${otraVez.rows[0].n} de ${tope} ${cuenta.queCosa} hoy` };
        }
      }
      await c.query(
        `UPDATE _h SET
            c6  = $1,
            c9  = $2, c68 = $2, c43 = 'N',
            c10 = $3, c32 = $4, c16 = $5,
            c11 = $6, c24 = $7`,
        [reserva.valor.folio,
          e.fecha, c10, c32, e.total,
          d.c11 === 'referencia' ? e.folio_suite : estadoDoc,
          d.marca === 'c24' ? e.folio_suite : '']);

      // ⛔ `[KR.17]` Lo que la plantilla arrastraba y es del documento, no del molde. Medido sobre
      // 3,061 requisiciones de oficinas, 1,050 de La Piedad y 338 de 8 Esquinas (2026-10-24):
      //   `c18` fecha de entrega = fecha del documento en 64-75 % (y ≥ en 97-100 %) — se usa la
      //         fecha; la plantilla traía la suya (07-mar) y así se veía en pantalla.
      //   `c14`/`c15` IVA / IEPS del documento: aquí en 0, nunca el importe de otro documento. En
      //         la compra los recalcula `[PQ.21]` después de los renglones, con las tasas de la ficha.
      //   `c69` hora de captura · `c67` quién capturó: la plantilla los atribuía a una persona que
      //         no capturó nada. `SUITE` dice quién lo escribió.
      //   `c62` hora del ticket: la misma hora, no la de la plantilla (`[KR.18]`, ver SQL_ENCABEZADO_CAPTURA).
      await c.query(SQL_ENCABEZADO_CAPTURA,
        [e.fecha, horaMx(), CAPTURISTA_SUITE, fiscal.c22, fiscal.c33, fiscal.c34, fiscal.c35]);

      // ⛔ `[PQ.146]` El PLAZO (`c17`) y su texto (`c30`) son del PROVEEDOR, no de la plantilla. Hasta
      // el 2026-11-23 se heredaban del molde («21 días fecha factura» o «Pago de contado»): de 283
      // OC escritas en 60 días, 202 llevaban un plazo distinto al de la ficha del proveedor, y el
      // plazo viaja OC → vale → entrada → aplicación, donde el vencimiento de la CxP = fecha + plazo
      // (3,020 de 3,272 aplicaciones a mano). Kepler, al capturar a mano, lo toma del catálogo de
      // acreedores (`kdxd.c16`) en 1,474 de 1,539 OC, y el texto sigue la regla de `condicionDePlazo`
      // en 28,716 de 28,735 documentos de compra (6 meses). Se copia a la OC con el resto de `_h`.
      if (plazo) await c.query('UPDATE _h SET c17 = $1, c30 = $2', [plazo.dias, plazo.condicion]);

      // `c27` sólo lo usa el traspaso (`SUCURSAL`); la compra no tiene esa columna en juego.
      if (d.c27) await c.query('UPDATE _h SET c27 = $1', [d.c27]);
      // ⛔ Las columnas que llena el PROCESO, no la creación: quién surtió, checó y embarcó.
      // La plantilla puede venir de un documento ya trabajado y arrastrarlas — un pedido que
      // nace diciendo que alguien ya lo surtió. Medido: 90-91% de los procesados las traen, 0%
      // de los nuevos.
      for (const col of d.limpiar) await c.query(`UPDATE _h SET ${col} = ''`);

      const folio: string = reserva.valor.folio;

      const n = e.lineas.length;
      const l = await c.query(
        `CREATE TEMP TABLE _l ON COMMIT DROP AS
           SELECT t.* FROM (SELECT * FROM md.kdm2
                             WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4
                               AND btrim(c5::text)=$5 AND c6=$6
                             ORDER BY c7::int LIMIT 1) t,
                generate_series(1, $7::int) g`,
        [e.sucursal, d.genero, d.naturaleza, d.grupo, tmpl.serie, tmpl.folio, n]);
      if (l.rowCount !== n) {
        await c.query('ROLLBACK');
        return { estado: 'rechazada', motivo: `El documento plantilla ${coordenada(tipo)} ${tmpl.folio} no tiene renglones de los que copiar` };
      }

      // Numerar por `ctid`: las N filas son idénticas, es lo único que las distingue.
      // ⚠️ Sin `::text` — `c7` es numeric. Castear a mano acá ya reventó una vez.
      await c.query(
        `UPDATE _l SET c7 = x.n
           FROM (SELECT ctid, row_number() OVER () AS n FROM _l) x
          WHERE _l.ctid = x.ctid`);

      for (let i = 0; i < n; i++) {
        const ln = e.lineas[i];
        // La unidad de línea ES la caja, así que `c58=1` y el costo unitario ES el de la caja.
        // Las dos invariantes que Kepler cumple en ~99-100% de sus 17,810 renglones quedan
        // satisfechas POR CONSTRUCCIÓN: `c9×c12 = c13` y `c12×c58 = c57`. Es la misma forma que
        // tienen los 22 documentos `CJA` históricos que llegaron a entrada de inventario.
        //
        // ⛔ `[KR.16]` `c57` y `c58` son TEXTO (`varchar`) y `c12` es `numeric`, en los nueve
        // servidores (medido 2026-10-24). La versión anterior mandaba el MISMO `$5` a `c12` y a
        // `c57` y Postgres rechazaba la sentencia entera («tipos de dato inconsistentes para el
        // parámetro $5») — en el canario de Yurécuaro, sin escribir nada. Cada columna lleva su
        // propio parámetro y el texto va con el formato que Kepler ya usa: `791`, `373.76`.
        //
        // ⛔ `[KR.17]` Y cuatro columnas del renglón que la plantilla arrastraba (medido sobre
        // 17,810 renglones de oficinas, 15,753 de La Piedad, 4,499 de 8 Esquinas y los U-D-40):
        //   `c24` cantidad PENDIENTE = cantidad en el 100 % de los documentos sin hijo, 0 en los
        //         ya convertidos. La plantilla traía 0 → Kepler la daba por REFERENCIADA y la UI
        //         se negaba a darla de baja («Documento referenciado, no se canceló»).
        //   `c56` cantidad en la presentación capturada (`c55`): con `c55=c11='CJA'` es la misma.
        //         La plantilla traía 5 y era lo que la pantalla de Kepler mostraba como cantidad.
        //   `c25` contraparte del renglón = `c10` del encabezado (96-100 %).
        //   `c32` fecha del renglón = fecha del documento (96-100 %).
        // `[PQ.17]` Cajas enteras → `CJA` con el costo de la caja; piezas enteras → unidad base
        // con el costo por pieza. En los dos casos `c9×c12 = c13` y `c12×c58 = c57` (c58 = 1).
        // ⭐ `[PQ.112.7]` DR6: `c11`/`c9`/`c12` van en UNIDAD BASE y la caja va aparte en
        // `c55` (rótulo) · `c56` (cuántas) · `c57` (lo que cuesta una) · `c58` (cuántas unidades trae).
        // Antes `c55` repetía `c11` y `c58` era el literal `'1'`: con `c11 = CJA` eso dejaba cada caja
        // valiendo una unidad base en el kardex, al costo de la caja (el defecto de `[PQ.112.8]`).
        //
        // Medido el 2026-12-02 en 12,980 renglones con caja capturados A MANO (120 días, sin los de la
        // Suite), que es el control independiente de esta forma:
        //   · `c56 × c58 = c9` en 12,980 de 12,980 — exacta siempre, y por eso se escribe así;
        //   · `c12 × c58 = c57` en 12,881;
        //   · `c9 × c12 = c13` en 12,950, con un desvío máximo de $0.0394. ⛔ Kepler NO cuadra esa
        //     invariante al centavo, así que `c13` sigue siendo el importe verdadero del renglón y no
        //     se recalcula desde `c12`: forzarla movería el total del documento.
        //   · `c12` lleva más de dos decimales en los 12,980, por eso van 4 y no `textoKepler`.
        const k = renglonKepler(resueltas[i], ln);
        await c.query(
          `UPDATE _l SET c6=$1, c8=$2, c9=$3, c10=$4, c11=$12, c12=$5, c13=$6,
                         c55=$13, c57=$8, c58=$14, c24=$3, c56=$9, c25=$10, c32=$11
            WHERE c7=$7`,
          [folio, ln.sku, k.c9, ln.nombre, k.c12, k.c13, i + 1, k.c57,
            k.c56, c10, e.fecha, k.c11, k.c55, k.c58]);
        // ⛔ `[PQ.135]` Cantidad PEDIDA (`c51`) y ESTADO del renglón (`c28`). Sin esto los hereda
        // del renglón molde: el `c51` de la plantilla (otra cantidad) y su `c28` (otro estado).
        // Medido el 2026-11-22 sobre 85,436 renglones de pedido de sucursal (90 días): `c51` = `c56`,
        // o sea la cantidad en la PRESENTACIÓN y no en unidad base (con `c58>1`: 35,533 de 38,372
        // `c51=c56` contra UNO solo `c51=c9`), y `c28` se queda con el estado de NACIMIENTO —81,482
        // renglones de documentos ya EMBARCADO siguen diciendo AUTORIZADO—. Lo que se escriba acá al
        // nacer es lo que el renglón dirá para siempre: nadie lo corrige después.
        // Los dos van como TEXTO, con el mismo formato y en su propio UPDATE — la misma forma que
        // usa el sink de telemarketing, que escribe este MISMO documento (`[KR.16]`: mezclar texto
        // y numérico en un parámetro compartido rechaza la sentencia entera).
        // ⛔ `[PQ.112.7]` `c51` sigue a `c56` (la PRESENTACIÓN), no a `c9`. Antes eran el mismo número
        // porque `c9` traía cajas; ahora `c9` trae piezas, y copiarlo cambiaría en silencio lo que el
        // renglón declara haber pedido. La medición de `[PQ.135]` ya decía `c51 = c56` (35,533 de
        // 38,372 con `c58 > 1`, contra UNO solo con `c51 = c9`): esto la respeta en vez de romperla.
        // ⛔ `[PQ.197]` DT33 — y lo surtido, checado y embarcado (`c52`/`c53`/`c54`) nace VACÍO: lo llena quien
        // surte. Se heredaba del molde y el pedido llegaba diciendo una cantidad surtida de otro documento.
        // Medido el 2026-12-16: en los capturados a mano están vacías en 554 de 554 renglones sin surtir.
        if (d.renglonPedidaYEstado) {
          await c.query("UPDATE _l SET c51=$1, c28=$2, c52='', c53='', c54='' WHERE c7=$3", [k.c51, estadoDoc, i + 1]);
        }
        const tx = tasas.get(ln.sku);
        // `c17` es texto y `c18` numérico: cada uno con su propio parámetro (`[KR.16]`).
        if (tx) await c.query('UPDATE _l SET c17=$1, c18=$2 WHERE c7=$3', [textoKepler(tx.iva), tx.ieps, i + 1]);
      }

      // ⛔ `[PQ.21]` El encabezado, con la fórmula de Kepler (medida en ≥96 % de 2,700 documentos):
      //   `c14` IVA = Σ round(c13 × c17 / 100, 2) · `c15` IEPS = Σ round(c13 × c18 / 100, 2)
      //   `c16` total = subtotal + IVA + IEPS (− `c13` descuento, que la Suite no usa).
      //   `c42` SALDO PENDIENTE = `c16` en el 100 % de los X-A-30 y U-D-40 abiertos (`c43` N/A) y 0
      //         en los ya convertidos. La versión anterior lo dejaba en 0 y Kepler daba la
      //         requisición por surtida: **no aparecía al generar la orden de compra** (2026-10-28,
      //         RQ-2026-01601 y otras tres en oficinas).
      const r2 = (v: number) => Math.round(v * 100) / 100;
      if (!esTraspaso) {
        let sub = 0, iva = 0, ieps = 0;
        for (const ln of e.lineas) {
          const tx = tasas.get(ln.sku)!;
          sub += Number(ln.importe);
          iva += r2(Number(ln.importe) * tx.iva / 100);
          ieps += r2(Number(ln.importe) * tx.ieps / 100);
        }
        const total = r2(sub + iva + ieps);
        await c.query('UPDATE _h SET c14 = $1, c15 = $2, c16 = $3, c42 = $3', [r2(iva), r2(ieps), total]);
      } else {
        await c.query('UPDATE _h SET c42 = c16');
      }

      // ⭐ `[PQ.22]` **La orden de compra, convertida como la convierte Kepler.** Medido el
      // 2026-10-28 sobre 1,142 pares X-A-35 ← X-A-30 (1,893 renglones, los nueve servidores):
      //   encabezado = copia de la requisición salvo `c4` 35 · `c6` folio propio (serie 1, máx+1)
      //     · `c31` Ord · `c63` XA3501- · liga `c36` A · `c37` 30 · `c38` serie · `c39` folio req;
      //     abierta: `c43` N y `c42` = `c16` (100 % de las 438 abiertas).
      //   renglón = copia salvo liga `c19` A · `c20` 30 · `c21` serie · `c22` folio · `c23` renglón
      //     · `c31` = `c9` (1,893 de 1,893); `c24` pendiente = `c9`.
      //   la requisición queda CONVERTIDA: `c43` F y `c42` 0 (1,099 de 1,142) y `c24` 0 por renglón.
      // Escribir las dos en la misma transacción deja la requisición nacida convertida: no hace
      // falta permiso de UPDATE en Kepler, y no queda una requisición pendiente que alguien
      // pueda volver a convertir a mano (OC duplicada).
      let ordenFolio: string | undefined;
      if (!esTraspaso && e.generar_orden) {
        await c.query('CREATE TEMP TABLE _oh ON COMMIT DROP AS SELECT * FROM _h');
        await c.query('CREATE TEMP TABLE _ol ON COMMIT DROP AS SELECT * FROM _l');
        // El folio de la OC también sale del contador de Kepler (X-A-35), reservado con su candado. [PGP.122.4]
        const reservaOc = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: 'X', naturaleza: 'A', tipo: 35, serie: Number(tmpl.serie) });
        if (!reservaOc.ok) { await c.query('ROLLBACK'); return { estado: 'rechazada', motivo: `Folio Kepler OC X-A-35 (${e.sucursal}): ${reservaOc.motivo}` }; }
        ordenFolio = reservaOc.valor.folio;
        await c.query(
          `UPDATE _oh SET
              c4  = $1,
              c6  = $2,
              c31 = 'Ord', c63 = 'XA3501-', c36 = 'A', c37 = $3, c38 = $4, c39 = $5`,
          // `c38` (serie) es numeric; `c39` es el folio de la requisición de origen. [KR.16]
          ['35', ordenFolio, '30', tmpl.serie, folio]);
        await c.query(
          `UPDATE _ol SET c4 = $1, c6 = $2, c19 = 'A', c20 = $3, c21 = $4, c22 = $5, c23 = c7, c31 = c9`,
          ['35', ordenFolio, '30', tmpl.serie, folio]);
        await c.query('UPDATE _h SET c43 = $1, c42 = 0', ['F']);
        await c.query('UPDATE _l SET c24 = 0');
      }

      confirmando = true;
      await this.confirmar(c, !!ordenFolio);

      this.logger.log(`Requisición ${e.folio_suite} → Kepler ${e.sucursal}/${folio} (${n} renglones)${ordenFolio ? ` + OC ${ordenFolio}` : ''}${tmpl.sustituye ? `; molde ${tmpl.folio} en lugar de ${tmpl.sustituye.folio}` : ''}; contador ${reserva.valor.llave} ${reserva.valor.contadorAntes} → ${reserva.valor.contadorNuevo}${reserva.valor.contadorAtrasado ? ', VENÍA ATRASADO' : ''}`);
      return {
        estado: 'entregada', kepler: { sucursal: e.sucursal, folio, renglones: n }, lineas: resueltas,
        ...(ordenFolio ? { orden: { folio: ordenFolio } } : {}),
      };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      if (confirmando) {
        // `[PQ.198]` El COMMIT pudo llegar al servidor y perderse la respuesta: no se da por no escrita.
        this.logger.error(`Requisición ${e.folio_suite}: falló al confirmar en Kepler ${e.sucursal}, NO SE SABE si quedó: ${motivo}`);
        return { estado: 'rechazada', motivo: `${MOTIVO_NO_SE_SABE} (falló al confirmar: ${motivo})`, dudosa: true };
      }
      this.logger.error(`Requisición ${e.folio_suite} rechazada por Kepler: ${motivo}`);
      return { estado: 'rechazada', motivo };
    } finally {
      c.release();
    }
  }
}
