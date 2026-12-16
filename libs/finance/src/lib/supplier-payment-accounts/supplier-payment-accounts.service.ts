import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, ObjectStorageService } from '@megadulces/platform-core';
import type { CuentasPagoFaltantesResponse, CuentaPagoPropuesta, PistaDeCuentaUsada } from '@megadulces/contracts';
import { clabeDeTexto, bancoDeTexto } from '@megadulces/contracts/finance/clabe';
import { repartirFaltantes } from './missing-accounts.engine';

/**
 * `[PGP.46]` El estado de una solicitud recién creada, **tal como lo exige el CHECK de la tabla**
 * (medido en prod el 2026-11-03: `pending_approval | approved | rejected | applied`).
 *
 * ⛔ Está nombrado en vez de escrito a mano en cada lugar porque un literal mal tecleado acá no
 * da error: el `INSERT` usa el DEFAULT de la columna y queda bien, pero el `WHERE` que busca
 * duplicados no casa nunca — y el candado de idempotencia se vuelve decorativo sin que nada se
 * ponga rojo. `listRequests()` usa el mismo valor.
 */
const ESTADO_PENDIENTE = 'pending_approval';

/**
 * `[PGP.20]` Tipos del boundary. Nacen al mudar el modulo de `commercial` a `finance`: el gate
 * ve el archivo renombrado como nuevo y exige tipar lo que antes pasaba como deuda heredada.
 * Se declara lo que la tabla tiene y la pantalla usa; `select *` puede traer mas columnas.
 */
export interface SupplierPaymentAccountRow {
  id: string;
  supplier_id: string;
  bank_name: string | null;
  account_number: string | null;
  clabe: string | null;
  alias: string | null;
  /** `[PGP.90]` La referencia que el proveedor exige en CADA transferencia. `null` = cambia en cada pago o no pide. */
  payment_reference: string | null;
  notes: string | null;
  attachment_url: string | null;
  attachment_kind: string | null;
  es_favorita: boolean;
  status: string;
  created_at: string;
}

/** Una solicitud de alta/cambio/baja, con el nombre del proveedor ya resuelto para la bandeja. */
export interface SupplierPaymentAccountRequestRow {
  id: string;
  supplier_id: string;
  supplier_name: string | null;
  account_id: string | null;
  status: string;
  reason: string | null;
  requested_by: string | null;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_notes: string | null;
  /**
   * `[PGP.46]` Lo propuesto viajaba en el `select('r.*')` y **no estaba declarado**: la bandeja
   * mostraba quién pidió el cambio y no a qué cuenta. El diálogo de «Preparar» lo necesita para
   * proponer la CLABE ya capturada en vez de pedirla otra vez.
   */
  proposed_bank_name: string | null;
  proposed_clabe: string | null;
  proposed_account_number: string | null;
  /** `[PGP.90]` La referencia fija que quedará en la cuenta al aprobar: quien autoriza la firma junto con la CLABE. */
  proposed_payment_reference: string | null;
}

export interface CreateAccountChangeRequestDto {
  supplier_id: string;
  account_id?: string | null;           // null = alta de la primera cuenta / una cuenta nueva
  deactivate?: boolean;                 // solicitud de BAJA de `account_id` (no aplica si es alta)
  proposed_bank_name?: string | null;
  proposed_account_number?: string | null;
  proposed_clabe?: string | null;
  proposed_alias?: string | null;
  proposed_payment_reference?: string | null;
  proposed_attachment_url?: string | null;
  proposed_attachment_kind?: 'pdf' | 'image' | null;
  proposed_es_favorita?: boolean;
  reason: string;
}

/** La ventana real que se midió, para que la pantalla la pueda decir. Siempre devuelve una fila. */
export const SQL_RANGO = `
  SELECT to_char(((now() AT TIME ZONE 'America/Mexico_City')::date - (?::int || ' days')::interval)::date, 'YYYY-MM-DD') AS desde,
         to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD')                                          AS hasta`;

/**
 * `[PGP.1]` Un renglón por proveedor al que se le pagó **por banco** en la ventana, diga o no
 * el catálogo quién es, tenga o no cuenta. El filtrado y los porcentajes se hacen arriba, en TS,
 * porque el denominador es el total de TODOS y no se puede recortar acá sin inflarlo.
 *
 * ⛔ `medio_pago` (de `c45`, la cuenta de tesorería), NUNCA `metodo_pago` (de `c31`, el tipo de
 * documento): `metodo_pago` marca "Transferencia" 2,682 pagos / $52.26M que salieron en efectivo.
 *
 * ⚠️ `LEFT JOIN` a propósito: el proveedor que no resuelve al catálogo se CUENTA y se declara.
 * Con `JOIN` desaparecería en silencio y la lista diría que no falta nadie más.
 */
export const SQL_FALTANTES = `
  WITH pagos AS (
    SELECT p.proveedor_code,
           max(p.proveedor_nombre)                                        AS nombre,
           sum(p.monto)                                                   AS monto,
           count(*)                                                       AS pagos,
           to_char(max(p.pago_date), 'YYYY-MM-DD')                        AS ultimo_pago_date,
           max(p.computed_at)                                             AS computed_at,
           (array_agg(p.monto ORDER BY p.pago_date DESC, p.folio DESC))[1] AS ultimo_pago_monto
      FROM analytics.erp_supplier_payments p
     WHERE p.pago_date >= ((now() AT TIME ZONE 'America/Mexico_City')::date - (?::int || ' days')::interval)::date
       AND p.pago_date <= (now() AT TIME ZONE 'America/Mexico_City')::date
       AND p.medio_pago = 'banco'
     GROUP BY 1
  )
  SELECT pg.proveedor_code, pg.nombre, pg.monto, pg.pagos, pg.ultimo_pago_date, pg.ultimo_pago_monto, pg.computed_at,
         s.id AS supplier_id,
         EXISTS (SELECT 1 FROM commercial.supplier_payment_accounts a
                  WHERE a.supplier_id = s.id AND a.status = 'activa') AS tiene_cuenta
    FROM pagos pg
    LEFT JOIN catalog.suppliers s
           ON btrim(s.code) = btrim(pg.proveedor_code) AND s.tenant_id = ?
   ORDER BY pg.monto DESC`;

/**
 * `[PGP.29]` Una fila por ACREEDOR (no por sucursal: `kdxd` está replicado ×9) con la cuenta que
 * él mismo declaró. `DISTINCT ON` se queda con la sucursal que SÍ pudo proponer, para que una
 * copia muda de la ficha no tape a la que trae el dato.
 *
 * ⛔ Se deja fuera `sin_rep`: son 431 acreedores que nunca timbraron un comprobante de pago, y
 *    listarlos acá sería repetir la tabla de «a quién le falta cuenta» con una columna vacía.
 */
export const SQL_PROPUESTAS = `
  SELECT DISTINCT ON (p.proveedor_code)
         btrim(p.proveedor_code)                                   AS codigo,
         s.id                                                      AS supplier_id,
         coalesce(s.name, p.proveedor_nombre)                      AS nombre,
         p.estado, p.clabe_propuesta, p.banco_codigo, p.banco_rfc,
         p.rep_uuid,
         p.veces_declarada::int                                    AS veces_declarada,
         to_char(p.ultima_vez, 'YYYY-MM-DD')                       AS ultima_vez,
         p.rfc, p.rfc_fuente, p.rfc_discrepa, p.rfc_via, p.motivo
    FROM analytics.v_supplier_account_proposal p
    LEFT JOIN catalog.suppliers s
           ON btrim(s.code) = btrim(p.proveedor_code) AND s.tenant_id = ?
   WHERE p.estado <> 'sin_rep'
   ORDER BY p.proveedor_code,
            (p.estado = 'propuesta') DESC,
            p.veces_declarada DESC NULLS LAST,
            p.sucursal`;

/**
 * `[PGP.262]` **La cuenta con la que ya se le pagó antes, recortada a sus últimos 4 dígitos.**
 *
 * ⛔⛔ **La cuenta completa NO sale de la base.** El `right(cuenta, 4)` está acá y no en la
 * pantalla a propósito: si el número entero viajara al navegador, «pista» y «propuesta» serían lo
 * mismo con distinto nombre, y lo que esta pista no puede hacer —por venir de un OCR— es ahorrarle
 * a nadie el paso de mirar el comprobante. Lo que ahorra es *buscar cuál* comprobante.
 *
 * ⛔ Sólo comprobantes `validado` y **ligados a un pago real del ERP** por `(sucursal, folio,
 * doc_prefix)`. Es el mismo candado de `[PGP.261]`: un comprobante suelto puede ser de otro
 * proveedor, y acá nombraría una cuenta ajena.
 *
 * ⛔ Y sólo lecturas de **10 dígitos o más**. Una lectura a medias (medidas: 14 de 873) daría
 * cuatro dígitos que parecen una cuenta y no lo son — un rótulo que afirma lo que no es.
 *
 * ⚠️ **Llamada DIFERIDA, como `listAccountProposals`**, por el patrón de la pantalla y no por lentitud: pinta primero
 * y las dos columnas de apoyo llegan después. Medido el 2026-12-16 contra prod, con un `SELECT 1` de control en la
 * misma sesión (0,7 ms): esta consulta **158 ms**, `faltantes` **157 ms**, las propuestas del REP **1,4 s**.
 *
 * ⛔ Una versión anterior de este comentario decía **~85 s**, y culpaba a un índice que falta en `kepler_ods.kdm1`.
 * Era falso: esa medición se tomó mientras otra consulta mía recorría `kdm1` entera, así que midió el rato, no la
 * consulta. Se retractó en `AUD-DAT.46`. ⭐ Un tiempo sin un testigo de la carga del momento no mide nada.
 */
export const SQL_PISTAS_DE_CUENTA = `
  WITH ligados AS (
    SELECT e.proveedor_code                                        AS codigo,
           regexp_replace(p.ocr_cuenta_dest, '[^0-9]', '', 'g')    AS cuenta,
           p.pago_date
      FROM finance.supplier_payment_proofs p
      JOIN analytics.erp_supplier_payments e
        ON e.tenant_id = p.tenant_id AND e.sucursal = p.sucursal
       AND e.folio = p.folio AND btrim(e.doc_prefix) = btrim(p.doc_prefix)
     WHERE p.tenant_id = ? AND p.status = 'validado'
       AND nullif(btrim(p.ocr_cuenta_dest), '') IS NOT NULL
  ), buenas AS (
    SELECT codigo, cuenta, count(*)::int AS veces, max(pago_date) AS ultima
      FROM ligados
     WHERE length(cuenta) >= 10 AND nullif(btrim(codigo), '') IS NOT NULL
     GROUP BY 1, 2
  )
  SELECT DISTINCT ON (b.codigo)
         btrim(b.codigo)                                                       AS codigo,
         right(b.cuenta, 4)                                                    AS ultimos4,
         b.veces,
         to_char(b.ultima, 'YYYY-MM-DD')                                       AS ultima_vez,
         ((SELECT count(*) FROM buenas b2 WHERE b2.codigo = b.codigo) - 1)::int AS otras_cuentas
    FROM buenas b
   ORDER BY b.codigo, b.veces DESC, b.ultima DESC`;

/**
 * Fase TP.7 (ADR-064) — Catálogo de cuentas de pago a proveedor + workflow de aprobación.
 * TODA alta o cambio pasa por una solicitud (`supplier_payment_account_change_requests`) — no
 * hay alta directa: la primera cuenta de un proveedor es tan sensible como cambiarla (control
 * anti-fraude). Mismo patrón que `finance.proposed_actions` (ADR-013): `requested_by` ≠
 * `decided_by`, nunca se auto-aplica. Aprobar exige `FINANCE_PAYMENT_CALENDAR_AUTORIZAR`
 * (verificado en el controller) — el mismo permiso que libera el lote del Calendario de Pagos.
 */
@Injectable()
export class SupplierPaymentAccountsService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly storage: ObjectStorageService,
  ) {}

  /**
   * `[PGP.1]` **A quién le falta cuenta de pago, ordenado por el dinero que destraba.**
   *
   * El medio de pago sale de `medio_pago` (derivado de `c45`, la cuenta de tesorería), **no de
   * `metodo_pago`**: ése viene de `c31`, que es el TIPO DE DOCUMENTO, y marca como
   * "Transferencia" 2,682 pagos / $52.26M que salieron en efectivo.
   *
   * El universo se publica entero (ADR-056): sin él, «faltan 169» no se puede verificar. Los
   * proveedores que no resuelven al catálogo **se cuentan aparte** en vez de desaparecer en el
   * `LEFT JOIN` — son trabajo que esta pantalla no puede destrabar.
   */
  /**
   * `[PGP.29]` (objetivo **O6**) — **La cuenta que cada acreedor YA declaró en su propio REP.**
   *
   * ⭐ Lo que esto resuelve es por qué el catálogo tiene 0 filas: el botón «Solicitar cuenta»
   * abría un formulario vacío y alguien tenía que ir a conseguir la CLABE. Acá ya está, firmada
   * por el proveedor ante el SAT, con su evidencia.
   *
   * ⛔ **Una fila por acreedor, no por sucursal.** `kepler_ods.kdxd` está replicado ×9, así que
   *    la vista trae 221 filas para 22 acreedores proponibles. Agrupar acá y no allá es a
   *    propósito: la vista responde «por acreedor Y sucursal», que es lo que el Calendario
   *    necesita; esta pantalla trabaja por acreedor.
   * ⛔ **Se devuelve sólo lo que tiene algo que decir** (`estado <> 'sin_rep'`): los 431 que
   *    nunca timbraron un REP no son trabajo, son ruido, y la pantalla ya los lista en
   *    «a quién le falta cuenta».
   * ⚠️ **Es una llamada DIFERIDA**: la vista encadena `analytics.v_supplier_rfc`, que recorre
   *    los CFDI recibidos. Medida el 2026-10-28 **sin** el índice de `[PGP.27]`: **9.2 s**.
   *    **NO MEDIDO** con el índice puesto. Por eso la pantalla pinta primero y la propuesta
   *    aparece después, sin bloquear nada.
   */
  async listAccountProposals(): Promise<CuentaPagoPropuesta[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(SQL_PROPUESTAS, [tenantId]);
      return rows as CuentaPagoPropuesta[];
    });
  }

  /**
   * `[PGP.262]` La pista de cuenta de cada acreedor: cuatro dígitos, cuántas veces y cuándo.
   *
   * No lleva parámetro de ventana a propósito: la pista más vieja sigue sirviendo para reconocer
   * una cuenta, y recortarla por fecha dejaría sin pista justo al proveedor al que hace rato que
   * no se le paga — que es a quien más cuesta ubicar.
   */
  async listAccountHints(): Promise<PistaDeCuentaUsada[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(SQL_PISTAS_DE_CUENTA, [tenantId]);
      return rows as PistaDeCuentaUsada[];
    });
  }

  async listMissingAccounts(dias = 120): Promise<CuentasPagoFaltantesResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    const d = Number.isFinite(dias) ? Math.min(Math.max(Math.trunc(dias), 1), 1095) : 120;
    return this.tk.run(async (trx) => {
      const [rango, r] = await Promise.all([trx.raw(SQL_RANGO, [d]), trx.raw(SQL_FALTANTES, [d, tenantId])]);
      const { desde, hasta } = rango.rows[0];
      return repartirFaltantes(r.rows ?? [], { dias: d, desde, hasta });
    });
  }

  async listAccounts(supplierId: string): Promise<SupplierPaymentAccountRow[]> {
    this.tenantCtx.requireTenantId();
    return this.tk.run((trx) =>
      trx('commercial.supplier_payment_accounts').where({ supplier_id: supplierId, status: 'activa' })
        .orderBy('es_favorita', 'desc').orderBy('created_at', 'asc'));
  }

  /**
   * La bandeja de solicitudes. `[PGP.46]` agrega el filtro por proveedor: el diálogo de
   * «Preparar» lo usa para **proponer la CLABE que ya se capturó antes** en vez de pedirla otra
   * vez. Sin el filtro tendría que bajarse la bandeja entera para encontrar una fila.
   */
  async listRequests(status?: string, supplierId?: string): Promise<SupplierPaymentAccountRequestRow[]> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const b = trx('commercial.supplier_payment_account_change_requests as r')
        .join('catalog.suppliers as s', 's.id', 'r.supplier_id')
        .select('r.*', 's.name as supplier_name');
      b.where('r.status', status || ESTADO_PENDIENTE);
      if (supplierId) b.where('r.supplier_id', supplierId);
      return b.orderBy('r.requested_at', 'desc');
    });
  }

  /**
   * `[PGP.128]` El respaldo de una solicitud con URL firmada. La llave sale de la base, nunca del cliente.
   * ⚠️ Una solicitud sin respaldo responde 404 con el motivo: «no hay archivo» no es un error del sistema.
   */
  async requestAttachmentUrl(id: string): Promise<{ url: string; kind: string | null }> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ''))) throw new BadRequestException('id inválido');
    const req = await this.tk.run((trx) => trx('commercial.supplier_payment_account_change_requests')
      .where({ tenant_id: tenantId, id }).first('proposed_attachment_url', 'proposed_attachment_kind'));
    if (!req) throw new NotFoundException('Solicitud no encontrada');
    if (!req.proposed_attachment_url) throw new NotFoundException('Esta solicitud no trae respaldo adjunto.');
    const url = await this.storage.signedUrl(req.proposed_attachment_url);
    if (!url) throw new BadRequestException('El almacenamiento de archivos no está disponible: no se puede abrir el respaldo.');
    return { url, kind: req.proposed_attachment_kind ?? null };
  }

  /** Sube el JPG/PDF de la solicitud de pago (evita errores de captura contra la factura/recibo). */
  async uploadAttachment(dataUri: string): Promise<{ url: string; kind: string }> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!dataUri) throw new BadRequestException('archivo requerido');
    try {
      const f = await this.storage.putFile(dataUri, `commercial/${tenantId}/supplier-payment-accounts`);
      return { url: f.key, kind: f.kind };
    } catch (e: unknown) {
      if ((e as { status?: number } | null)?.status === 400) throw e;
      throw new BadRequestException('no se pudo subir el archivo');
    }
  }

  async createRequest(dto: CreateAccountChangeRequestDto, username: string): Promise<SupplierPaymentAccountRequestRow> {
    if (!dto.reason?.trim()) throw new BadRequestException('reason es requerido — el cambio de cuenta necesita justificación');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const supplier = await trx('catalog.suppliers').where({ tenant_id: tenantId, id: dto.supplier_id }).first();
      if (!supplier) throw new NotFoundException('Proveedor no encontrado');
      // [PGP.90] La referencia vigente de la cuenta que se cambia: si la solicitud NO trae el campo
      // (un cliente que no lo conoce), se conserva — aprobarla no debe borrar una referencia que
      // nadie pidió quitar. Traerlo vacío sí la quita.
      let referenciaVigente: string | null = null;
      if (dto.account_id) {
        const acc = await trx('commercial.supplier_payment_accounts').where({ tenant_id: tenantId, id: dto.account_id, supplier_id: dto.supplier_id }).first();
        if (!acc) throw new NotFoundException('Cuenta no encontrada para este proveedor');
        referenciaVigente = acc.payment_reference ?? null;
      } else if (!dto.deactivate && !dto.proposed_bank_name?.trim()) {
        throw new BadRequestException('proposed_bank_name es requerido para dar de alta una cuenta');
      }
      const [row] = await trx('commercial.supplier_payment_account_change_requests').insert({
        tenant_id: tenantId, supplier_id: dto.supplier_id, account_id: dto.account_id ?? null,
        deactivate: !!dto.deactivate,
        proposed_bank_name: dto.proposed_bank_name ?? null, proposed_account_number: dto.proposed_account_number ?? null,
        proposed_clabe: dto.proposed_clabe ?? null, proposed_alias: dto.proposed_alias ?? null,
        // [PGP.90] Vacía = sin referencia fija: un espacio no es una referencia. Ausente = la vigente.
        proposed_payment_reference: dto.proposed_payment_reference === undefined
          ? referenciaVigente
          : dto.proposed_payment_reference?.trim() || null,
        proposed_attachment_url: dto.proposed_attachment_url ?? null, proposed_attachment_kind: dto.proposed_attachment_kind ?? null,
        proposed_es_favorita: !!dto.proposed_es_favorita, reason: dto.reason.trim(), requested_by: username,
      }).returning('*');
      return row;
    });
  }

  /**
   * `[PGP.46]` — **La CLABE que alguien tecleó para pagar queda PEDIDA de alta, sola.**
   *
   * ── El defecto que cierra ────────────────────────────────────────────────────────────────
   *
   * Medido en prod el 2026-11-03: `commercial.supplier_payment_accounts` tiene **0 filas**, y el
   * Calendario lleva **146 pagos creados y 0 preparados jamás** — 33 lotes, todos en `draft`, 0
   * autorizados, 0 cerrados. La única acción que la gente completa es la ✕ de sacar el pago del
   * día: **49 de 146**.
   *
   * El mecanismo era éste: para pagar por transferencia hace falta la cuenta destino; el catálogo
   * está vacío; el diálogo pedía teclear los 18 dígitos **y los guardaba sólo en ese pago**. La
   * semana siguiente, el mismo proveedor, los mismos 18 dígitos. El propio diálogo lo admitía:
   * *«para no volver a teclearla, pide a Compras que la dé de alta»* — o sea, salir de la
   * pantalla y escribirle a otra área.
   *
   * ⭐ Es el acto que YA ocurre y que el sistema tiraba. Acá no se pide trabajo nuevo: se guarda
   * el que alguien acaba de hacer.
   *
   * ── Lo que esto NO hace, y es deliberado ─────────────────────────────────────────────────
   *
   * ⛔ **No da de alta la cuenta: deja una SOLICITUD pendiente.** Quien prepara un pago no puede
   * aprobar la cuenta a la que ese dinero va a salir — eso sigue exigiendo
   * `FINANCE_PAYMENT_CALENDAR_AUTORIZAR` (Dirección), y este método no lo toca. Separar quien
   * captura de quien aprueba es la defensa contra una CLABE cambiada; convertir una captura en
   * cuenta aprobada la borraría de un plumazo.
   *
   * ⛔ **No marca favorita.** Una favorita se propone sola en los pagos siguientes, y proponer
   * sola una cuenta que nadie revisó es exactamente el riesgo que el flujo de aprobación existe
   * para cubrir.
   *
   * ⚠️ **No interrumpe el pago.** Lo llama `prepare()` después de guardar: si esto falla, el pago
   * ya quedó preparado y la falla se registra, no se propaga. Un pago que no se puede preparar
   * porque el catálogo tuvo un problema sería un remedio peor que la enfermedad.
   *
   * @returns qué pasó, para que quien llama lo pueda decir en pantalla sin adivinar.
   */
  async registrarDesdePago(
    supplierId: string,
    destinationText: string | null,
    username: string,
    motivo: string,
  ): Promise<{ resultado: 'pedida' | 'ya_estaba' | 'ya_pedida' | 'sin_clabe'; clabe: string | null }> {
    const clabe = clabeDeTexto(destinationText);
    // Sin UNA sola CLABE válida no hay nada defendible que pedir. `clabeDeTexto` ya devuelve null
    // cuando el texto trae dos: elegir una por el orden en que quedaron escritas sería inventar a
    // cuál va el dinero.
    if (!clabe) return { resultado: 'sin_clabe', clabe: null };

    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const yaEsCuenta = await trx('commercial.supplier_payment_accounts')
        .where({ tenant_id: tenantId, supplier_id: supplierId, clabe, status: 'activa' }).first();
      if (yaEsCuenta) return { resultado: 'ya_estaba' as const, clabe };

      // Idempotencia: preparar diez pagos del mismo proveedor en la misma semana tiene que dejar
      // UNA solicitud, no diez. La bandeja de quien aprueba es el recurso escaso.
      //
      // ⛔ `ESTADO_PENDIENTE` sale del CHECK de la tabla, medido en prod: los valores son
      // `pending_approval | approved | rejected | applied`. Escrito a ojo como `'pendiente'`,
      // este `where` NO casa nunca y cada pago deja una solicitud nueva — el candado de
      // idempotencia se vuelve decorativo y nadie se entera hasta que la bandeja tiene cien
      // filas de la misma cuenta. Lo cazó la medición, no una revisión.
      const yaPedida = await trx('commercial.supplier_payment_account_change_requests')
        .where({ tenant_id: tenantId, supplier_id: supplierId, proposed_clabe: clabe, status: ESTADO_PENDIENTE }).first();
      if (yaPedida) return { resultado: 'ya_pedida' as const, clabe };

      await trx('commercial.supplier_payment_account_change_requests').insert({
        tenant_id: tenantId, supplier_id: supplierId, account_id: null, deactivate: false,
        // El banco es lo que la persona escribió al lado de la CLABE. Si no escribió nada legible
        // queda dicho así, en vez de inventarle un banco a partir del código: el alta la revisa
        // alguien, y «(no se capturó)» es una pregunta clara; un banco adivinado es una trampa.
        proposed_bank_name: bancoDeTexto(destinationText) ?? '(no se capturó el banco)',
        proposed_account_number: null, proposed_clabe: clabe, proposed_alias: null,
        proposed_attachment_url: null, proposed_attachment_kind: null,
        proposed_es_favorita: false,
        reason: motivo, requested_by: username,
      });
      return { resultado: 'pedida' as const, clabe };
    });
  }

  /** Desmarca cualquier otra cuenta favorita DE ESE PROVEEDOR (scope: supplier_id, no todo el tenant). */
  private async clearFavorita(trx: Knex.Transaction, tenantId: string, supplierId: string): Promise<void> {
    await trx('commercial.supplier_payment_accounts').where({ tenant_id: tenantId, supplier_id: supplierId, es_favorita: true })
      .update({ es_favorita: false, updated_at: trx.fn.now() });
  }

  async approveRequest(id: string, username: string, decisionNotes: string | undefined): Promise<SupplierPaymentAccountRequestRow> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const req = await trx('commercial.supplier_payment_account_change_requests').where({ tenant_id: tenantId, id }).first();
      if (!req) throw new NotFoundException('Solicitud no encontrada');
      if (req.status !== 'pending_approval') throw new BadRequestException('Solo se puede decidir una solicitud pendiente');

      if (req.deactivate && req.account_id) {
        await trx('commercial.supplier_payment_accounts').where({ tenant_id: tenantId, id: req.account_id }).update({ status: 'inactiva', updated_by: username, updated_at: trx.fn.now() });
      } else if (req.account_id) {
        if (req.proposed_es_favorita) await this.clearFavorita(trx, tenantId, req.supplier_id);
        await trx('commercial.supplier_payment_accounts').where({ tenant_id: tenantId, id: req.account_id }).update({
          bank_name: req.proposed_bank_name, account_number: req.proposed_account_number, clabe: req.proposed_clabe,
          alias: req.proposed_alias, payment_reference: req.proposed_payment_reference,
          attachment_url: req.proposed_attachment_url, attachment_kind: req.proposed_attachment_kind,
          es_favorita: req.proposed_es_favorita, updated_by: username, updated_at: trx.fn.now(),
        });
      } else {
        if (req.proposed_es_favorita) await this.clearFavorita(trx, tenantId, req.supplier_id);
        await trx('commercial.supplier_payment_accounts').insert({
          tenant_id: tenantId, supplier_id: req.supplier_id, bank_name: req.proposed_bank_name,
          account_number: req.proposed_account_number, clabe: req.proposed_clabe, alias: req.proposed_alias,
          payment_reference: req.proposed_payment_reference,
          attachment_url: req.proposed_attachment_url, attachment_kind: req.proposed_attachment_kind,
          es_favorita: req.proposed_es_favorita, created_by: username,
        });
      }

      const [updated] = await trx('commercial.supplier_payment_account_change_requests').where({ id }).update({
        status: 'applied', decided_by: username, decided_at: trx.fn.now(), decision_notes: decisionNotes ?? null, updated_at: trx.fn.now(),
      }).returning('*');
      return updated;
    });
  }

  async rejectRequest(id: string, username: string, decisionNotes: string | undefined): Promise<SupplierPaymentAccountRequestRow> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const req = await trx('commercial.supplier_payment_account_change_requests').where({ tenant_id: tenantId, id }).first();
      if (!req) throw new NotFoundException('Solicitud no encontrada');
      if (req.status !== 'pending_approval') throw new BadRequestException('Solo se puede decidir una solicitud pendiente');
      const [updated] = await trx('commercial.supplier_payment_account_change_requests').where({ id }).update({
        status: 'rejected', decided_by: username, decided_at: trx.fn.now(), decision_notes: decisionNotes ?? null, updated_at: trx.fn.now(),
      }).returning('*');
      return updated;
    });
  }
}
