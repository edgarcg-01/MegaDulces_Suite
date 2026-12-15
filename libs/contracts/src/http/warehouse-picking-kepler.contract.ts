/**
 * `[GP.2]` La FORMA del wire del pool de surtido con pedidos de KEPLER (`U-D-40`).
 *
 * El pedido se LEE del ODS y no se copia (ADR-086); la ola sólo guarda su llave
 * `(sucursal, serie, folio)` y un `order_id` derivado de ella. La lógica vive en
 * `libs/commercial/src/lib/commercial-picking/kepler-origen.ts`; acá sólo la forma.
 */

/**
 * Regla de surtido de Francisco (`FASE_GP` §5.1): hasta 5 renglones se surte en tanda con otros
 * pedidos chicos; de 6 en adelante, el pedido va solo.
 */
export type KeplerPickSize = 'tanda' | 'individual';

export interface KeplerPickPoolRow {
  /** UUID derivado de la llave: `md5('kepler/UD40/<suc>/<serie>/<folio>')::uuid`. */
  id: string;
  source: 'kepler';
  sucursal: string;
  serie: number;
  folio: string;
  /** Como se ve en Kepler: `UD4001-0002781`. */
  code: string;
  /** `YYYY-MM-DD`. */
  fecha: string;
  hora: string | null;
  /** `TELEMARK`, `SUCURSAL`, u otro valor crudo si Kepler trae algo nuevo. */
  origen: string | null;
  estatus: string | null;
  cliente_code: string | null;
  /** Nombre del destino tal como lo trae el pedido (`c32`). */
  customer_name: string | null;
  total: number | null;
  /** Renglones del pedido. */
  lines: number;
  /** Suma de cantidades en la unidad BASE de cada renglón (mezcla unidades: sólo orienta). */
  units: number;
  tamano: KeplerPickSize;
  /** Renglones cuya clave no está en el catálogo: el pedido no puede entrar a una ola. */
  sin_catalogo: number;
}

export interface KeplerPickPoolResponse {
  data: KeplerPickPoolRow[];
  count: number;
  sucursal: string;
  /** Primer día de la ventana, `YYYY-MM-DD` (MX). */
  desde: string;
  umbral_tanda: number;
  /** Pedidos que siguen AUTORIZADO en Kepler con fecha anterior a `desde`: fuera del pool, contados. */
  atorados: { count: number; desde: string | null };
}

/**
 * `[GP.ST.1]` Cómo está un pedido en la lista del surtidor:
 *  · `libre`        se puede tomar (fuera de ola, o en una ola de él solo sin dueño);
 *  · `en_tanda`     va en una ola sin dueño con otros pedidos: tomarlo es tomar la tanda;
 *  · `tuyo`         ya es tuyo (lo retomas);
 *  · `tomado`       lo surte otra persona (o se está surtiendo desde Reparto);
 *  · `sin_catalogo` trae claves fuera del catálogo: no puede entrar a una ola.
 */
export type SurtidorListaEstado = 'libre' | 'en_tanda' | 'tuyo' | 'tomado' | 'sin_catalogo';

/** `[GP.ST.1]` Un pedido de Kepler en la lista del surtidor (`GET reparto/surtido/lista`). */
export interface SurtidorListaPedido {
  /** UUID derivado de la llave (el mismo `order_id` que usa la ola). */
  id: string;
  sucursal: string;
  serie: number;
  folio: string;
  /** Como se ve en Kepler: `UD4001-0002781`. */
  code: string;
  /** `YYYY-MM-DD`; vacío si Kepler ya no trae la cabecera. */
  fecha: string;
  hora: string | null;
  origen: string | null;
  cliente_code: string | null;
  /** Nombre del cliente o destino tal como lo trae el pedido (`c32`). */
  customer_name: string | null;
  /** Vendedor de Kepler (`c12`) y su nombre en el catálogo de vendedores. */
  vendedor_code: string | null;
  vendedor_nombre: string | null;
  lines: number;
  /** Importe del pedido en Kepler (`c16`), con impuestos. */
  total: number | null;
  estado: SurtidorListaEstado;
  sin_catalogo: number;
  wave_id: string | null;
  wave_code: string | null;
  /** Quién lo surte y desde cuándo (ISO), sólo en `tomado` y `tuyo`. */
  tomado_por: string | null;
  tomado_desde: string | null;
  /** Cuántos pedidos van en su ola (0 = fuera de ola). */
  pedidos_en_ola: number;
}

export interface SurtidorListaResponse {
  data: SurtidorListaPedido[];
  sucursal: string;
  /** Primer día de la ventana, `YYYY-MM-DD` (MX). */
  desde: string;
  /** Pedidos que siguen AUTORIZADO con fecha anterior a `desde`: fuera de la lista, contados. */
  atorados: { count: number; desde: string | null };
}

/** `[GP.ST.1]` Tomar UN pedido de la lista (`POST reparto/surtido/tomar`). */
export interface TomarPedidoDto {
  warehouse_id: string;
  sucursal: string;
  serie: number;
  folio: string;
  /** `TELEMARK` | `SUCURSAL`: el origen de la ola que se arma si el pedido está fuera de ola. */
  origen?: string;
}

/** Una ola tal como la devuelve el alta (`commercial.picking_waves` + conteo de pedidos). */
export interface PickingWaveCreated {
  id: string;
  code: string;
  warehouse_id: string;
  status: string;
  notes: string | null;
  orders_count: number;
}

export interface KeplerWavesAutoResponse {
  creadas: PickingWaveCreated[];
  /** Olas que no se pudieron crear (p. ej. otra sesión se llevó el pedido), con su motivo. */
  fallidas: Array<{ pedidos: string[]; motivo: string }>;
  /** Pedidos que no entran a ninguna ola, con su motivo (clave fuera del catálogo). */
  bloqueados: Array<{ code: string; motivo: string }>;
  /** Pedidos autorizados sin renglones: no hay nada que caminar. */
  vacios: string[];
  atorados: { count: number; desde: string | null };
}

// ─── [GP.3] La pantalla del surtidor: "tomar el siguiente" ────────────────────────────────────

/** Un renglón de la ola tal como lo ve el surtidor. */
export interface PickerWaveLine {
  id: string;
  product_id: string;
  product_name: string | null;
  sku: string | null;
  /** [GP.3] Código de barras del producto: lo que lee el escáner de la etiqueta. */
  barcode: string | null;
  /** Lo que se pide, en unidad BASE. */
  qty_requested: number;
  /** null = los pedidos la capturaron en unidades distintas (`unidad_mixta`). */
  qty_unit: string | null;
  unidad_mixta: boolean;
  /** Lo que dice la hoja (3 BTO). null = mezclada o sin presentación: contar en la unidad base. */
  qty_presentacion: number | null;
  unidad_presentacion: string | null;
  /** null = todavía nadie pasó por este renglón. */
  qty_picked: number | null;
  status: 'pendiente' | 'surtido' | 'faltante' | 'agotado' | 'danado';
  bin_code: string | null;
  /**
   * `[GP.RF.33]` Las presentaciones del producto con sus códigos de Kepler, para saber qué se escaneó.
   * Hoy sólo las trae un pedido de preventa (Surtir › Sucursal); ausente = no se sabe.
   */
  presentaciones?: Array<{ unit: string; codigos: string[] }>;
  /** `[GP.RF.34]` Orden de la ubicación en el recorrido del almacén; ausente o null = sin ubicación. */
  orden_recorrido?: number | null;
  note: string | null;
  /** `[GP.ST.2]` Por qué no se surtió completo: clave de `MOTIVOS_SURTIDO`. null = completo o sin motivo. */
  reason_code?: string | null;
  /**
   * [GP.3c] Existencia en sistema en el almacén de la ola (Kepler, unidad BASE). null = no se pudo
   * medir (sin ficha o sin dato), que NO es lo mismo que 0.
   */
  existencia: number | null;
  /** Unidad de esa existencia (kdii.c11). Si difiere de `qty_unit`, la pantalla no compara. */
  existencia_unidad: string | null;
  /**
   * [GP.9.2] La caja de este producto no es la que dice la hoja. null = sin aviso.
   * `capturada_con_otra`: el pedido se capturó con un factor y la ficha de hoy dice otro (el caso
   * Canindo: 10 CJA de 40 = 400 PAQ, y hoy la CJA es de 25) — contar en la unidad base, no en cajas.
   * `transicion`: la ficha cambió hace poco; puede haber cajas viejas en el anaquel.
   */
  aviso_caja: AvisoCajaRenglon | null;
}

/** [GP.9.2] Por qué la caja de un renglón no es de fiar, con el texto que lee el surtidor. */
export interface AvisoCajaRenglon {
  tipo: 'capturada_con_otra' | 'transicion';
  /** La presentación de la que se habla (CJA, BTO). */
  unidad: string;
  /** Piezas base por caja según el pedido (capturada) o según la ficha anterior (transición). */
  factor_antes: number | null;
  /** Piezas base por caja según la ficha de hoy. */
  factor_hoy: number | null;
  /** Cuándo cambió la ficha (ISO), si se sabe. */
  desde: string | null;
  texto: string;
}

/** La ola que trae el surtidor, con sus renglones (lo pendiente primero). */
export interface PickerWave {
  id: string;
  code: string;
  warehouse_id: string;
  status: string;
  notes: string | null;
  started_at: string | null;
  /** Folios de los pedidos que van en la ola (`UD4001-0002840`, `PD-2026-00012`). */
  pedidos: string[];
  /** [GP.3c] De cuándo es la existencia (último dato de kdil). null = no se pudo medir. */
  existencia_al: string | null;
  lines: PickerWaveLine[];
}

export type PickerTakeNextResponse =
  | {
      estado: 'asignada';
      /** true = ya la traía (cerró la app y volvió); false = se la acaba de dar el sistema. */
      ya_era_tuya: boolean;
      ola: PickerWave;
      /** Olas de la consola que no arrancaron al intentar tomarlas: se liberaron; avisar a la consola. */
      atoradas: Array<{ code: string; motivo: string }>;
    }
  | {
      estado: 'sin_trabajo';
      motivo: string;
      /** Lo que se intentó armar desde el pool de Kepler, con lo que quedó fuera y por qué. */
      armado: KeplerWavesAutoResponse | null;
      atoradas: Array<{ code: string; motivo: string }>;
    };

// ─── [GP.3c] La consola de surtido: quién prioriza la fila ────────────────────────────────────

/** Un surtido en la fila, en el ORDEN en que "Tomar siguiente" los va a dar. */
export interface ConsolaSurtidoOla {
  id: string;
  code: string;
  /** abierta = nadie la ha empezado; en_surtido = alguien la está surtiendo. */
  status: string;
  origen: string | null;
  armada_por: 'consola' | 'auto';
  /** 1 = urgente: va antes que todo. */
  prioridad: 0 | 1;
  prioridad_motivo: string | null;
  assigned_to: string | null;
  /** Nombre de quien la trae; null = libre. */
  assigned_nombre: string | null;
  created_at: string;
  started_at: string | null;
  /**
   * true = "Tomar siguiente" la puede dar: libre y abierta, o liberada desde la consola. Una en
   * surtido sin dueño que arrancó la pantalla de Reparto NO es tomable: alguien la está caminando.
   */
  tomable: boolean;
  renglones: number;
  tocados: number;
  pedidos: string[];
  destinos: string[];
  /** La salida más próxima de sus destinos hoy (`HH:MM`), o null si nadie la capturó. */
  hora_salida: string | null;
}

/** Un destino con pedidos hoy: aquí el coordinador captura su hora de salida. */
export interface ConsolaSurtidoDestino {
  destino_code: string;
  destino_nombre: string | null;
  /** Pedidos autorizados en Kepler que todavía no entran a ningún surtido. */
  por_armar: number;
  /** Pedidos ya en un surtido abierto o en curso. */
  en_surtido: number;
  hora_salida: string | null;
}

export interface ConsolaSurtidoResponse {
  warehouse_id: string;
  sucursal: string;
  /** `YYYY-MM-DD` (MX): el día de las horas de salida. */
  fecha: string;
  umbral_tanda: number;
  olas: ConsolaSurtidoOla[];
  /** Surtidos terminados hoy (sólo el conteo: la consola es para lo que falta). */
  surtidas_hoy: number;
  /** Pedidos autorizados en Kepler que todavía no se arman en surtidos. */
  por_armar: {
    pedidos: number;
    tanda: number;
    individual: number;
    bloqueados: number;
    atorados: { count: number; desde: string | null };
    /**
     * `[GP.RF.15]` Primer día (`YYYY-MM-DD`, MX) de la ventana de la fila: lo que siga AUTORIZADO
     * en Kepler con fecha ANTERIOR cuenta en `atorados`. Con él la consola liga los atorados al
     * Tablero (`kepler_status=AUTORIZADO`, hasta el día anterior). Opcional: una API anterior no
     * lo manda y la consola entonces no pinta la liga.
     */
    ventana_desde?: string;
  };
  destinos: ConsolaSurtidoDestino[];
}

/** Un almacén que el coordinador puede manejar (los de su alcance, sucursales de 2 dígitos). */
export interface ConsolaSurtidoAlmacen {
  id: string;
  code: string;
  nombre: string;
}

// ─── [GP.3d] La entrega del surtido a Facturación (captura en Kepler) ─────────────────────────

/**
 * Dónde va cada pedido surtido en la Suite respecto a Kepler:
 *  · `por_capturar`: Kepler sigue en AUTORIZADO y faltó algo → Facturación corrige y pasa a SURTIDO.
 *  · `por_avanzar`: Kepler sigue en AUTORIZADO y salió completo → sólo pasar a SURTIDO.
 *  · `capturado`: Kepler ya está en SURTIDO (o más adelante) y sus cantidades cuadran con lo surtido.
 *  · `con_diferencias`: Kepler ya avanzó pero alguna cantidad no es la que se surtió.
 *  · `kepler_otro`: Kepler lo trae en otro estatus (cancelado, creado…) o no se encontró.
 */
export type CapturaKeplerEstado = 'por_capturar' | 'por_avanzar' | 'capturado' | 'con_diferencias' | 'kepler_otro';

/**
 * Un renglón que Facturación tiene que tocar: Kepler no trae lo que se surtió (faltó, el cliente lo
 * cambió durante el surtido, o Kepler trae un renglón que la Suite no surtió). Todas las cantidades
 * van en `unidad`: la presentación de Kepler (3 BTO) cuando se puede, si no la base.
 */
export interface CapturaKeplerRenglon {
  sku: string | null;
  producto: string | null;
  unidad: string | null;
  /** Lo que pidió el cliente (congelado al arrancar el surtido). */
  pedido: number;
  /** Lo que se surtió para este pedido: lo que debe quedar en Kepler. */
  surtido: number;
  /** pedido − surtido. */
  falta: number;
  /** Lo que Kepler trae HOY. 0 = ya no trae la clave. null = no se pudo leer Kepler. */
  kepler: number | null;
  /** true/false = Kepler trae lo surtido o no. null = no se pudo comparar. */
  cuadra: boolean | null;
  /** En cuántos renglones de Kepler viene la clave (más de 1: el TOTAL debe quedar en `surtido`). */
  renglones_kepler: number;
  /** Kepler trae este renglón y la Suite no lo surtió: hay que quitarlo. */
  extra: boolean;
}

export interface CapturaKeplerPedido {
  order_id: string;
  sucursal: string;
  /** Como se ve en Kepler: `UD4001-0002781`. */
  code: string;
  serie: number;
  folio: string;
  origen: string | null;
  destino: string | null;
  wave_code: string;
  /** Cuándo terminó el surtido en la Suite (ISO). */
  surtido_at: string;
  surtidores: string[];
  estado: CapturaKeplerEstado;
  /** Estatus que Kepler trae hoy (AUTORIZADO, SURTIDO…), o null si no se encontró. */
  estatus_kepler: string | null;
  renglones: number;
  /** Sólo los renglones que hay que tocar (faltantes) o que no cuadran. */
  pendientes: CapturaKeplerRenglon[];
}

export interface CapturaKeplerResponse {
  generado_en: string;
  /** De cuándo es lo último que llegó de Kepler (kdm1). null = no se pudo medir. */
  kepler_al: string | null;
  /** Días hacia atrás que se revisan: lo surtido antes no aparece aquí. */
  dias: number;
  /** Sucursales que ve quien consulta. Vacío = sin sucursal asignada (alcance fail-closed). */
  sucursales: string[];
  sin_alcance: boolean;
  pedidos: CapturaKeplerPedido[];
  /** Pedidos ya capturados que no se listan (de días anteriores): sólo el conteo. */
  capturados_antes: number;
  /** Surtidos terminados antes de GP.3 (sin lo pedido congelado): no se pueden comparar. */
  sin_congelado: number;
}

// ─── [GP.12.3] Lo que la Suite no pudo escribir en Kepler (SURTIDO, CHECADO, EMBARCADO) ──────────

/** La etapa que la Suite intentó escribir en Kepler. Una sola bandeja para las tres (ley 9). */
export type KeplerEtapa = 'surtido' | 'checado' | 'embarcado';

/**
 * Por qué está en la bandeja:
 *  · `rechazado`: Kepler no lo aceptó (cambió, otro estatus, sin permiso) o se agotaron los reintentos.
 *  · `en_duda`: Kepler ya lo traía en ese estatus: no se sabe si lo escribió la Suite o alguien a mano.
 *  · `pendiente`: lleva más de `pendiente_min` minutos sin escribirse (interruptor apagado después de pedirlo,
 *    Kepler sin contestar, tope del día).
 */
export type KeplerNoEscritoEstado = 'rechazado' | 'en_duda' | 'pendiente';

export interface KeplerNoEscritoFila {
  id: string;
  etapa: KeplerEtapa;
  sucursal: string;
  /** Como se ve en Kepler: `UD4001-0002781`. */
  code: string;
  estado: KeplerNoEscritoEstado;
  /** Qué pasó, en llano, tal como lo dejó el último intento. null = sin intento todavía. */
  motivo: string | null;
  intentos: number;
  /** Cuándo terminó la etapa en la Suite (ISO). */
  cuando: string;
  /** Último reintento pedido desde esta pantalla: quién y cuándo. */
  reintentado_por: string | null;
  reintentado_en: string | null;
  /** Sólo `rechazado` y `en_duda` se reintentan; un `pendiente` ya está en la fila. */
  puede_reintentar: boolean;
}

/** El interruptor de una etapa en una sucursal (`commercial.kepler_push_switch`). */
export interface KeplerInterruptorEstado {
  sucursal: string;
  etapa: KeplerEtapa;
  /** `surtido_pedido`, `surtido_pedido_diferencias`, `checado_pedido`, `embarcado_pedido`. */
  tipo: string;
  encendida: boolean;
  tope_dia: number | null;
}

export interface KeplerNoEscritoResponse {
  generado_en: string;
  /** false = la base todavía no tiene las bandejas (migraciones sin aplicar): NO MEDIDO, no «todo bien». */
  medido: boolean;
  sin_alcance: boolean;
  /** Sucursales que ve quien consulta (vacío con `sin_alcance`). */
  sucursales: string[];
  /** Minutos tras los que un `pendiente` ya cuenta como atorado. */
  pendiente_min: number;
  filas: KeplerNoEscritoFila[];
  /** Los interruptores de las sucursales visibles. Sin renglón = apagado. */
  interruptores: KeplerInterruptorEstado[];
}

export interface KeplerReintentoResponse {
  /** true = ya estaba en la fila (`pendiente`/`escribiendo`): no se hizo nada. */
  ya_estaba: boolean;
  estado: string;
}

// ─── [GP.4] El checado: rastrillar, cajas P y etiquetas ───────────────────────────────────────

/** Un producto del pedido en el checado. Cantidades en la unidad BASE (`unidad`). */
export interface ChecadoRenglon {
  id: string;
  sku: string | null;
  producto: string | null;
  unidad: string | null;
  /** Lo surtido, que es lo que ya está en Kepler: lo que debe salir. */
  esperado: number;
  /** Lo que lleva escaneado el checador. */
  checado: number;
  /** La caja del producto (CJA) y cuántas piezas trae. null = sólo se vende suelto. */
  unidad_mayor: string | null;
  factor_mayor: number | null;
  /** Cajas cerradas que se esperan (sólo si lo esperado da cajas enteras). */
  esperado_mayor: number | null;
  /** Cajas escaneadas (unidad cerrada: CJA, BTO o CUB). */
  checado_mayor: number;
  /** Lo checado SUELTO (no en caja), en la unidad base. Con cajas: "1 CJA + 5 PZA". */
  checado_sueltas: number;
  /** Se vende por kilo: el escaneo pide el peso de la báscula. */
  se_pesa: boolean;
  estado: 'pendiente' | 'completo' | 'falta' | 'sobra';
  /**
   * La unidad en que se PIDIÓ (la presentación del pedido: BOL, PAQ, CJA) y cuántas de la base
   * trae. null = el surtido no la guardó (anterior a GP.3): se muestra en la base.
   */
  unidad_pedida: string | null;
  factor_pedida: number | null;
  /** Los textos que se muestran, en la unidad pedida: "2 BOL", "1 BOL + 5 PZA". Los arma el servidor. */
  pedido_texto: string;
  llevas_texto: string;
  /** "Faltan 1 BOL" / "Sobran 5 PZA"; null si está completo o pendiente. */
  diferencia_texto: string | null;
}

export interface ChecadoContenido {
  sku: string | null;
  producto: string | null;
  unidad: string | null;
  cantidad: number;
}

/** Una caja de paquetería (P1, P2…) y lo que lleva. */
export interface ChecadoCajaP {
  id: string;
  numero: number;
  status: 'abierta' | 'cerrada';
  contenido: ChecadoContenido[];
}

/** `[GP.ST.5]` Lo que dice el checador de un cambio del surtido: «Cuadra» o «No cuadra» (con motivo de `MOTIVOS_CAJA`). */
export type ChecadoVerdict = 'cuadra' | 'no_cuadra';

/**
 * `[GP.ST.5]` Un cambio del surtido: lo surtido no es lo pedido. Lo arma el servidor desde la ola (no se copia):
 * *pedido → surtido → motivo* en la unidad en que se pidió, y la revisión del checador si ya la hizo.
 */
export interface ChecadoCambio {
  product_id: string;
  sku: string | null;
  producto: string | null;
  /** «1 CJA» — lo que pidió el cliente. */
  pedido_texto: string;
  /** «20 PZA» / «0 CJA» — lo que surtió el surtidor. */
  surtido_texto: string;
  /** El motivo del surtidor (`MOTIVOS_SURTIDO`), o «Sin motivo registrado». */
  motivo_texto: string;
  /** `null` = todavía no lo confirma: no se puede terminar el checado. */
  revision: {
    verdict: ChecadoVerdict;
    /** Clave de `MOTIVOS_CAJA` si «No cuadra». */
    reason_code: string | null;
    /** «No venía en el carrito: …»; `null` si «Cuadra». */
    motivo_texto: string | null;
    revisado_at: string;
  } | null;
}

/** `[GP.ST.5]` Lo que manda la pantalla al confirmar un cambio. «No cuadra» exige `reason_code` de `MOTIVOS_CAJA`. */
export interface ChecadoRevisarCambioDto {
  verdict: ChecadoVerdict;
  reason_code?: string | null;
  note?: string | null;
}

export interface ChecadoPedido {
  id: string;
  order_code: string;
  destino: string | null;
  sucursal: string;
  warehouse_id: string;
  started_at: string;
  renglones: ChecadoRenglon[];
  cajas_p: ChecadoCajaP[];
  /**
   * `[GP.ST.5]` Los cambios del surtido (sólo pedidos de Telemarketing): pedido → surtido → motivo, y si el
   * checador ya los confirmó. Vacío = sin cambios. Ausente = servidor anterior o tabla sin migrar (no se pinta).
   */
  cambios?: ChecadoCambio[];
  /**
   * El último escaneo que CUENTA (lo ajeno no suma y no aparece aquí). Si se pesó, `cantidad` son
   * los kilos y `unidad` es "kg". `deshacible` = false si su caja P ya se cerró y etiquetó.
   */
  ultimo_escaneo: {
    id: string;
    producto: string | null;
    unidad: string | null;
    cantidad: number;
    kind: 'mayor' | 'menor' | 'ajeno';
    deshacible: boolean;
  } | null;
}

export type ChecadoTomarResponse =
  | { estado: 'asignado'; ya_era_tuyo: boolean; pedido: ChecadoPedido }
  | {
      estado: 'sin_trabajo';
      motivo: string;
      /** Pedidos surtidos que esperan a que Facturación los pase a SURTIDO en Kepler (o los corrija). */
      esperando_facturacion: number;
      /** Pedidos surtidos en la Suite que Kepler ya trae CHECADO o EMBARCADO sin haber pasado por aquí. */
      checados_fuera: number;
      /** `[GP.13.2]` La carreta escaneada, cuando la toma fue por carreta: el motivo habla de ESE pedido. */
      carreta?: string;
      /** `[GP.13.3]` (UI.7) Hasta cuándo trae el ODS los pedidos de Kepler (ISO); `null` = no se pudo medir. */
      kepler_al?: string | null;
    };

/**
 * 'sobra' = ya iban completas: NO se registró (regresa la pieza a su lugar).
 * 'no_es_caja' = se pidió contar como cajas un producto que no tiene caja cerrada.
 */
export type ChecadoEscaneoResultado = 'ok' | 'sobra' | 'ajeno' | 'desconocido' | 'ambiguo' | 'pide_peso' | 'no_es_caja';

/** Lo que manda la pantalla al escanear. */
export interface ChecadoEscanearDto {
  code: string;
  /** Cuántas iguales (1 a 999). */
  cantidad?: number;
  /**
   * Cajas sin etiqueta: se escaneó la pieza pero son N CAJAS cerradas del producto. Desde `[GP.ST.15]` la pantalla
   * ya no lo manda: el servidor reconoce la caja por la unidad del pedido. Se sigue aceptando.
   */
  como_cajas?: boolean;
  /**
   * `[GP.ST.15]` «Esta va suelta»: el pedido es en cajas pero lo leído va suelto a la caja P. Sin esto, la pieza de
   * un renglón pedido en CJA/BTO/CUB cuenta una caja mientras falte al menos una completa.
   */
  sueltas?: boolean;
  /** Kilos de la báscula, para lo que se vende por kilo y va suelto. */
  peso_kg?: number;
}

export interface ChecadoSiguienteDto {
  warehouse_id: string;
  origen?: 'TELEMARK' | 'SUCURSAL';
  /**
   * `[GP.CK.1]` El checado que la persona acaba de soltar: su pedido no se le vuelve a dar en esta toma
   * («Soltar y tomar otro»). Sólo cuenta si el checado es suyo; si no hay otro, «sin trabajo» como siempre.
   */
  skip_check_id?: string;
  /**
   * `[GP.13.2]` El código de la carreta que se escaneó (`C012`). Se le abre el pedido que trae esa carreta, con
   * las mismas reglas que «Tomar siguiente» (surtido en Kepler, cuadrado, y que no lo haya surtido quien checa).
   */
  carreta?: string;
}

export interface ChecadoTerminarDto {
  wait_location?: string | null;
}

export interface ChecadoEscaneoResponse {
  resultado: ChecadoEscaneoResultado;
  mensaje: string;
  producto: string | null;
  pedido: ChecadoPedido;
}

/**
 * Lo que va en la etiqueta de una caja P (por triplicado). Desde `[GP.ST.14]` (D-T17 a) sale al TERMINAR, junto con
 * las de lo cerrado, y lleva su lugar en la cuenta de bultos del pedido: «11/12 · P1».
 */
export interface ChecadoEtiquetaP {
  id: string;
  numero: number;
  order_code: string;
  destino: string | null;
  articulos: number;
  productos: number;
  /** `[GP.ST.14]` Su lugar entre TODOS los bultos del pedido (el 11 de «11/12»). Sólo al terminar y al reimprimir. */
  n?: number;
  /** `[GP.ST.14]` Cuántos bultos lleva el pedido: cerrados + cajas P (el 12 de «11/12»). */
  total?: number;
}

/** Una etiqueta de unidad mayor: "3/7". Desde `[GP.ST.14]` el total cuenta también las cajas P del pedido. */
export interface ChecadoEtiquetaCJ {
  n: number;
  total: number;
  sku: string | null;
  producto: string | null;
  unidad: string | null;
}

export interface ChecadoCerrarCajaResponse {
  etiqueta: ChecadoEtiquetaP;
  pedido: ChecadoPedido;
}

export interface ChecadoTerminarResponse {
  order_code: string;
  destino: string | null;
  /** Sólo lo que no cuadra: lo que sale es lo checado. */
  diferencias: Array<{
    sku: string | null;
    producto: string | null;
    unidad: string | null;
    esperado: number;
    checado: number;
    /** En la unidad pedida, como en la pantalla del checado. */
    pedido_texto: string;
    checado_texto: string;
  }>;
  etiquetas_cj: ChecadoEtiquetaCJ[];
  /** La caja P que seguía abierta y se cerró al terminar. */
  etiqueta_p: ChecadoEtiquetaP | null;
  /** `[GP.ST.14]` TODAS las cajas P cerradas del pedido, con su lugar «n/N»: sus etiquetas salen al terminar. */
  etiquetas_p?: ChecadoEtiquetaP[];
  cajas_p: number;
  /**
   * `[GP.ST.5]` Los cambios del surtido que el checador marcó «No cuadra». Cuentan como diferencia: el pedido no se
   * escribe CHECADO en Kepler todavía (D27, segundo tiempo).
   */
  cambios_no_cuadran?: Array<{ sku: string | null; producto: string | null; pedido_texto: string; surtido_texto: string; motivo_texto: string }>;
}

/** Para reimprimir las etiquetas de un pedido ya checado (la pantalla las perdió al recargar). */
export interface ChecadoEtiquetasResponse {
  order_code: string;
  destino: string | null;
  etiquetas_cj: ChecadoEtiquetaCJ[];
  cajas_p: ChecadoEtiquetaP[];
}
