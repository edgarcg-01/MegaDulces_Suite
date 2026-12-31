import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX_CONNECTION } from '../database/database.module';
import { TenantContextService } from '../tenant/tenant-context.service';
import { isPlatformAdminRole } from '../ability/platform-admin';
import { parseScopeParam } from './scope-params';
// `[ZN.8]` La precedencia de área: pura, compartida y probada. Ver `scope-areas.spec.ts`.
import { elegirRegla } from '@megadulces/contracts/authz/scope-areas';
import {
  ResolvedDimension,
  ScopeSource,
  ResolvedScope,
  ScopeDimension,
  ScopeMode,
  ScopeRuleRow,
  SCOPE_DIMENSIONS,
  AREA_DEFECTO,
  branchKeySql,
  branchKeyFilterSql,
  esCodigoSucursal,
} from './scope.types';

/**
 * `[ID.2]` — El ÚNICO lugar donde se resuelve y se aplica el alcance de datos
 * (Fase ID / ADR-050).
 *
 * El problema que reemplaza: hoy cada controller lo hace a mano, y el patrón
 * dominante es fail-OPEN —
 *
 *     const effective = user?.warehouse_code || query.warehouse_code;  // ← 41 módulos
 *
 * o sea, quien no tiene sucursal asignada ve la red completa (83 de 117 usuarios
 * en prod). Acá la ausencia de configuración significa `none`, y `all` tiene que
 * estar escrito.
 *
 * Diseño, espejando `PermissionsCacheService`:
 *   - Cache por `(tenant, user)` con TTL 30s. Va por USUARIO, no por rol, porque
 *     `user_scopes` es un override por persona y `own` depende de su ficha.
 *   - `KNEX_CONNECTION` es superuser → **bypassa RLS**, así que toda query lleva
 *     `tenant_id` explícito. Sin eso sería un leak cross-tenant.
 *   - Los roles de plataforma (`superadmin`/`admin`) son `all` en todo: espeja
 *     `manage:all` de `buildAbility` y el escape de
 *     `commercial-map.service.getRequesterZonaId()`. Sin esto, un superadmin con
 *     `zona_id` heredado quedaba filtrado a esa zona (bug ya vivido).
 *
 * Primer consumidor (`[ID.4]`): `store-analytics.controller` — /tienda/análisis
 * semanal. El resto de los dominios migra de a uno; hasta que lo hagan siguen
 * con su filtro a mano, y este servicio simplemente no los toca.
 */

interface CacheEntry {
  scope: ResolvedScope;
  expiresAt: number;
}

const TTL_MS = 30_000;

/**
 * `own` = el valor de la propia ficha.
 *
 * `[ID.24.1]` `route` entró acá al existir `identity.users.route_id`. Antes la
 * dimensión `route` no podía ser `own` —no había columna— y por eso quedó en
 * `all` para **42 de 45 roles**: no fue una decisión, fue la única opción. Con
 * la columna, "el vendedor ve SU ruta" por fin se puede escribir.
 */
const COLUMNA_PROPIA: Partial<Record<ScopeDimension, string>> = {
  warehouse: 'warehouse_code',
  zone: 'zona_id',
  customer: 'customer_id',
  route: 'route_id',
};

/**
 * Universo de cada dimensión — lo que significa `all` cuando hay que ENUMERAR
 * (el picker del front, el panel de "Acceso efectivo"). En la ruta caliente de
 * queries `all` no enumera nada: simplemente no filtra.
 *
 * `warehouse` se identifica por **código de 2 dígitos**, no por `kind='central'`:
 * `commercial.warehouses` mezcla las sucursales con almacenes-ruta (`RUTA-*`) y
 * basura de tests. El código de 2 dígitos es exactamente lo que
 * `users.warehouse_code` puede contener (el DTO valida `^[0-9]{2}$`) y lo que
 * los feeds usan como sucursal.
 *
 * `[RE.23]` Ese código sale de `branchKeySql()`, **no** de `code` a secas: las
 * sucursales de Morelia lo guardan prefijado (`MD-30`) y filtrar por `code`
 * las dejaba fuera del modelo de alcance por completo. Ver `scope.types.ts`.
 */
const UNIVERSO_SQL: Record<ScopeDimension, { sql: string; label: string }> = {
  warehouse: {
    sql: `SELECT ${branchKeySql('w')} AS v, w.name AS label FROM commercial.warehouses w
           WHERE w.tenant_id = ? AND w.deleted_at IS NULL AND ${branchKeyFilterSql('w')}
           ORDER BY 1`,
    label: 'Sucursal',
  },
  /**
   * `[ZN.6]` ⛔ **`trade.zones` no es un catálogo de zonas: es cuatro catálogos en una tabla.**
   * De sus 11 filas vivas sólo 3 son zonas (`LA PIEDAD RD`, `ZAMORA`, `MORELIA` — las mismas
   * tres que declara el ERP en `kepler_ods.kduk`); las otras 8 son 4 sucursales, 2 canales,
   * OFICINAS y una fila que nació **después** de que `[ZN.0]` clasificara el resto y quedó sin
   * clasificar.
   *
   * Sin este filtro el universo ofrecía las 11, y por ahí entraron los alcances medidos en prod
   * que filtran por una sucursal o por OFICINAS — que no es un lugar. El `kind` lo escribió
   * `[ZN.0]` en cada fila con su motivo y **no lo leía ningún consumidor**; éste es el primero.
   *
   * ⚠️ `kind = 'zona'` excluye también el NULL, a propósito: una fila sin clasificar no es una
   * zona *todavía*, y fail-closed es la postura correcta para un eje de alcance. La contrapartida
   * es que los valores guardados que queden fuera del universo hay que **declararlos** — eso lo
   * hace `describe()` con `valuesFueraDelUniverso`, no se esconden.
   */
  zone: {
    sql: `SELECT id::text AS v, name AS label FROM trade.zones
           WHERE tenant_id = ? AND deleted_at IS NULL AND kind = 'zona' ORDER BY orden`,
    label: 'Zona',
  },
  route: {
    sql: `SELECT id::text AS v, value AS label FROM trade.catalogs
           WHERE tenant_id = ? AND catalog_id = 'rutas' AND deleted_at IS NULL ORDER BY orden`,
    label: 'Ruta',
  },
  brand: {
    sql: `SELECT id::text AS v, nombre AS label FROM catalog.brands
           WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY nombre`,
    label: 'Marca',
  },
  expense_area: {
    sql: `SELECT id::text AS v, name AS label FROM finance.expense_areas
           WHERE tenant_id = ? AND active IS TRUE ORDER BY name`,
    label: 'Área de gasto',
  },
  customer: {
    sql: `SELECT id::text AS v, name AS label FROM commercial.customers
           WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY name`,
    label: 'Cliente',
  },
};

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cómo llevar un valor cualquiera (uuid o etiqueta legible) a la **llave
 * canónica** de la dimensión. `esCanonico` es el que decide qué NO hay que
 * traducir.
 *
 * `[RE.23]` En `warehouse` la llave canónica NO es `code`: es el código de 2
 * dígitos de `branchKeySql()`. Antes el test era "no es un uuid", así que
 * `MD-30` se colaba como si ya fuera canónico y terminaba en un
 * `IN ('MD-30')` que no matchea ninguna fila de los feeds (que emiten `'30'`).
 */
const TRADUCCION: Record<
  ScopeDimension,
  { tabla: string; etiqueta: string; canon: string; esCanonico: (v: string) => boolean }
> = {
  warehouse: {
    tabla: 'commercial.warehouses t',
    etiqueta: 't.code',
    canon: branchKeySql('t'),
    esCanonico: esCodigoSucursal,
  },
  zone: { tabla: 'trade.zones t', etiqueta: 't.name', canon: 't.id::text', esCanonico: (v) => UUID_RX.test(v) },
  route: { tabla: 'trade.catalogs t', etiqueta: 't.value', canon: 't.id::text', esCanonico: (v) => UUID_RX.test(v) },
  brand: { tabla: 'catalog.brands t', etiqueta: 't.nombre', canon: 't.id::text', esCanonico: (v) => UUID_RX.test(v) },
  expense_area: { tabla: 'finance.expense_areas t', etiqueta: 't.name', canon: 't.id::text', esCanonico: (v) => UUID_RX.test(v) },
  customer: { tabla: 'commercial.customers t', etiqueta: 't.name', canon: 't.id::text', esCanonico: (v) => UUID_RX.test(v) },
};

@Injectable()
export class ScopeService {
  private readonly logger = new Logger(ScopeService.name);
  private cache = new Map<string, CacheEntry>();

  constructor(
    @Inject(KNEX_CONNECTION) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
  ) {}

  // ───────────────────────── resolución ─────────────────────────

  /**
   * Alcance del usuario del request en curso (lee el CLS).
   *
   * `[ZN.8]` `area` es el proyecto desde el que se pregunta. **Lo declara el SERVICIO, no la
   * URL**: cada lib sabe a qué proyecto pertenece y lo pone en una constante de archivo.
   * Deducirlo de la ruta en el CLS sería implícito — se rompería mudo en los crons (que no
   * tienen request) y el día que alguien renombre un prefijo de ruta. Sin `area`, resuelve las
   * reglas `'*'`, que es el comportamiento de siempre.
   */
  async current(area?: string): Promise<ResolvedScope> {
    const ctx = this.tenantCtx.get();
    if (!ctx?.tenantId || !ctx.userId) {
      throw new ForbiddenException('Sin contexto de usuario: no se puede resolver el alcance');
    }
    return this.forUser(ctx.tenantId, ctx.userId, ctx.roleName ?? '', area);
  }

  /**
   * `[ZN.8]` — `area` es el proyecto de `AUTHZ_TREE` desde donde se pregunta (`compras`,
   * `pdv`, `finanzas`…). Omitirlo resuelve **sólo las reglas `'*'`**, que es exactamente lo
   * que hacía el resolvedor antes de esta fase: los ~45 puntos que todavía no declaran su área
   * siguen comportándose igual, sin excepción y sin sorpresa.
   */
  async forUser(
    tenantId: string,
    userId: string,
    roleName?: string,
    area?: string,
  ): Promise<ResolvedScope> {
    // ⚠️ El área va en la CLAVE del caché. Sin esto, la primera pantalla que resuelva
    // le serviría su alcance a las demás durante 30 s — y el síntoma sería intermitente,
    // o sea el peor de depurar.
    const key = `${tenantId}:${userId}:${area ?? AREA_DEFECTO}`;
    const now = Date.now();
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > now) return hit.scope;

    const scope = await this.build(tenantId, userId, roleName, area);
    this.cache.set(key, { scope, expiresAt: now + TTL_MS });
    return scope;
  }

  private async build(
    tenantId: string,
    userId: string,
    roleNameHint?: string,
    area?: string,
  ): Promise<ResolvedScope> {
    const user = await this.knex('identity.users')
      .where({ tenant_id: tenantId, id: userId })
      // `route_id` (`[ID.24.1]`) es lo que hace resoluble `route: own`.
      .select('role_name', 'warehouse_code', 'zona_id', 'customer_id', 'route_id')
      .first();

    const roleName = user?.role_name ?? roleNameHint ?? '';
    const dims = {} as Record<ScopeDimension, ResolvedDimension>;

    // God-mode: espeja `manage:all`. Sale temprano — sólo consulta las reglas del USUARIO puestas
    // en el área pedida.
    //
    // `[COT.20]` Una regla de usuario con área explícita le gana al god-mode, y SÓLO en esa área.
    // Los jefes de zona tienen `superadmin` como rol principal (medido en prod 2026-10-30:
    // aaron_alejo, ivette_cruz, ramon_rodriguez) y deben cotizar sólo en las sucursales de su
    // zona; con el god-mode intacto cotizaban en las 8. La regla `'*'` NO entra aquí: ivette ya
    // tiene una (`01-04`) y que de golpe le restringiera todos los módulos sería una sorpresa.
    if (isPlatformAdminRole(roleName)) {
      const reglasDelArea: ScopeRuleRow[] =
        area && area !== AREA_DEFECTO
          ? await this.knex('identity.user_scopes')
              .where({ tenant_id: tenantId, user_id: userId, area })
              .select('dimension', 'mode', 'values', 'mode_write', 'nota', 'area')
          : [];
      for (const dim of SCOPE_DIMENSIONS) {
        const regla = reglasDelArea.find((r) => r.dimension === dim);
        dims[dim] = regla
          ? this.dimDeRegla(regla, 'user', dim, user)
          : { mode: 'all', values: [], modeWrite: 'all', valuesWrite: [], source: 'platform_admin', resolvable: true };
      }
      return { tenantId, userId, roleName, dims };
    }

    // `[ZN.8]` Se piden las reglas del área pedida Y las de `'*'`; la precedencia se decide
    // abajo. Dos consultas (una por área) costarían el doble de viajes para elegir una.
    const areas = area && area !== AREA_DEFECTO ? [AREA_DEFECTO, area] : [AREA_DEFECTO];
    const [userRules, roleRules] = await Promise.all([
      this.knex('identity.user_scopes')
        .where({ tenant_id: tenantId, user_id: userId })
        .whereIn('area', areas)
        .select('dimension', 'mode', 'values', 'mode_write', 'nota', 'area'),
      roleName
        ? this.knex('identity.role_scopes')
            .where({ tenant_id: tenantId })
            .whereRaw('lower(role_name) = ?', [roleName.toLowerCase()])
            .whereIn('area', areas)
            .select('dimension', 'mode', 'values', 'mode_write', 'nota', 'area')
        : Promise.resolve([] as ScopeRuleRow[]),
    ]);

    // `[ZN.8]` La precedencia de área vive en `elegirRegla` (libs/contracts), pura y con
    // candado: es la pieza que falla EN SILENCIO — si eligiera mal no hay excepción ni log,
    // sólo alguien viendo de más o de menos, y eso se descubre semanas después.
    const deUsuario = userRules as ScopeRuleRow[];
    const deRol = roleRules as ScopeRuleRow[];

    for (const dim of SCOPE_DIMENSIONS) {
      const delUsuario = elegirRegla(deUsuario, dim, area);
      const delRol = elegirRegla(deRol, dim, area);
      // Precedencia completa, de lo más específico a lo más general:
      //   usuario+área → usuario+'*' → rol+área → rol+'*' → fail-closed.
      // Los dos primeros escalones ya los resolvió `indexar`, y los dos siguientes también.
      // ⚠️ El usuario gana SIEMPRE al rol, incluso su `'*'` contra un rol con área: una regla
      // puesta a mano sobre una persona es una decisión sobre ESA persona, y que un default de
      // rol la pise por ser más específica sería una sorpresa silenciosa.
      const regla = delUsuario ?? delRol;
      const source: ScopeSource = delUsuario ? 'user' : delRol ? 'role' : 'default';
      if (!regla) {
        // Fail-closed: sin regla, no ve nada.
        // `none` explícito SÍ es resoluble: se sabe que no ve nada.
        dims[dim] = { mode: 'none', values: [], modeWrite: 'none', valuesWrite: [], source: 'default', resolvable: true };
        continue;
      }
      dims[dim] = this.dimDeRegla(regla, source, dim, user);
    }

    return { tenantId, userId, roleName, dims };
  }

  private dimDeRegla(
    regla: ScopeRuleRow,
    source: ScopeSource,
    dim: ScopeDimension,
    user: Record<string, unknown> | undefined,
  ): ResolvedDimension {
    const modeWrite = (regla.mode_write ?? regla.mode) as ScopeMode;
    return {
      mode: regla.mode,
      values: this.valoresDe(regla.mode, regla.values, dim, user),
      modeWrite,
      valuesWrite: this.valoresDe(modeWrite, regla.values, dim, user),
      source,
      nota: regla.nota ?? null,
      // `[ID.26]` El ÚNICO caso no resoluble: `own` con la columna de la ficha
      // vacía. Sin esto es indistinguible de `none` — mismo `WHERE false`.
      resolvable: this.esResoluble(regla.mode, modeWrite, dim, user),
    };
  }

  /**
   * `[ID.26]` — ¿La regla se puede resolver a valores concretos?
   *
   * No resoluble = `own` (de lectura o de escritura) sobre una dimensión cuya
   * columna en la ficha está vacía. `all` y `none` siempre son resolubles;
   * `listed` con lista vacía lo rechaza el CHECK de la tabla, así que no llega.
   *
   * Se mide sobre los DOS modos porque un rol puede leer `all` y escribir
   * `own`: ahí la lectura funciona y la escritura queda muda, que es el caso
   * más difícil de ver desde la pantalla.
   */
  private esResoluble(
    mode: ScopeMode,
    modeWrite: ScopeMode,
    dim: ScopeDimension,
    user: any,
  ): boolean {
    const necesitaFicha = mode === 'own' || modeWrite === 'own';
    if (!necesitaFicha) return true;
    const col = COLUMNA_PROPIA[dim];
    // Sin columna declarada, `own` no es resoluble por construcción.
    if (!col) return false;
    return !!user?.[col];
  }

  private valoresDe(
    mode: ScopeMode,
    values: string[] | null,
    dim: ScopeDimension,
    user: any,
  ): string[] {
    if (mode === 'listed') return (values ?? []).map(String);
    if (mode === 'own') {
      const col = COLUMNA_PROPIA[dim];
      const v = col ? user?.[col] : null;
      return v ? [String(v)] : [];
    }
    return []; // `all` no enumera acá; `none` no tiene valores
  }

  // ───────────────────────── aplicación ─────────────────────────

  /**
   * Agrega el filtro de alcance a un query builder. Es el reemplazo del
   * `user?.warehouse_code || query.warehouse_code` disperso.
   *
   *   `all`    → no toca el query.
   *   `none`   → `WHERE false`. Devuelve vacío, NO lanza: un reporte sin filas es
   *              una respuesta legítima; un 403 en un dashboard con 8 widgets
   *              rompe la pantalla entera.
   *   `listed` / `own` → `WHERE col IN (...)`.
   *
   * @param columna columna calificada, p.ej. `'i.warehouse_code'`
   */
  applyTo<T extends Knex.QueryBuilder>(
    qb: T,
    scope: ResolvedScope,
    dim: ScopeDimension,
    columna: string,
    opts?: { write?: boolean; incluirNulos?: boolean },
  ): T {
    const d = scope.dims[dim];
    const mode = opts?.write ? d.modeWrite : d.mode;
    const values = opts?.write ? d.valuesWrite : d.values;

    if (mode === 'all') return qb;
    if (mode === 'none' || !values.length) return qb.whereRaw('false') as T;

    // `incluirNulos`: filas sin sucursal asignada (traspasos en tránsito,
    // movimientos de CEDIS viejos). Se pide explícito, no por default.
    if (opts?.incluirNulos) {
      return qb.where((b: Knex.QueryBuilder) =>
        b.whereIn(columna, values).orWhereNull(columna),
      ) as T;
    }
    return qb.whereIn(columna, values) as T;
  }

  /** Azúcar: resuelve el alcance del request y lo aplica de una. */
  async apply<T extends Knex.QueryBuilder>(
    qb: T,
    dim: ScopeDimension,
    columna: string,
    opts?: { write?: boolean; incluirNulos?: boolean },
  ): Promise<T> {
    return this.applyTo(qb, await this.current(), dim, columna, opts);
  }

  /** ¿Puede LEER este valor? Para validar un query param antes de usarlo. */
  canRead(scope: ResolvedScope, dim: ScopeDimension, valor: string): boolean {
    const d = scope.dims[dim];
    if (d.mode === 'all') return true;
    if (d.mode === 'none') return false;
    return d.values.includes(String(valor));
  }

  /** ¿Puede ESCRIBIR en este valor? Es lo que `mode_write` habilita. */
  canWrite(scope: ResolvedScope, dim: ScopeDimension, valor: string): boolean {
    const d = scope.dims[dim];
    if (d.modeWrite === 'all') return true;
    if (d.modeWrite === 'none') return false;
    return d.valuesWrite.includes(String(valor));
  }

  /** 403 explicando la dimensión y el valor — no un "Forbidden" mudo. */
  async assertCanWrite(dim: ScopeDimension, valor: string, area?: string): Promise<void> {
    const scope = await this.current(area);
    if (!this.canWrite(scope, dim, valor)) {
      throw new ForbiddenException(
        `Tu alcance no incluye ${UNIVERSO_SQL[dim].label.toLowerCase()} "${valor}" para escritura.`,
      );
    }
  }

  /**
   * `[ZN.3]` — El hermano de lectura de `assertCanWrite`, que faltaba.
   *
   * ── Por qué hace falta un método y no basta con `canRead` ───────────────────
   * Un endpoint que recibe la sucursal **por parámetro** (`/sucursal/:code`,
   * `?warehouse_code=`) tiene que cortar ANTES de consultar, y eso es tres
   * líneas que se estaban por copiar en cuatro servicios: resolver el alcance,
   * preguntar, lanzar el 403 con un mensaje útil. Un primitivo copiado a mano se
   * desincroniza (ADR-056) — y el mensaje es justo lo que se degrada primero.
   *
   * ── 403, no recorte silencioso ─────────────────────────────────────────────
   * `intersect()` existe para lo otro: recortar una lista que el usuario pidió
   * de más. Acá pidió **un** valor concreto, y devolverle los datos de OTRO sería
   * contestar una pregunta distinta de la que hizo. En una pantalla de inventario
   * eso se lee como «ahí no falta nada», que es peor que un error.
   */
  async assertCanRead(dim: ScopeDimension, valor: string, area?: string): Promise<void> {
    const v = String(valor ?? '').trim();
    const scope = await this.current(area);
    if (!this.canRead(scope, dim, v)) {
      throw new ForbiddenException(
        `Tu alcance no incluye ${UNIVERSO_SQL[dim].label.toLowerCase()} "${v}". ` +
          `Pedile a un administrador que te la asigne si la necesitas.`,
      );
    }
  }

  /**
   * Reduce lo que pidió el usuario por query param a lo que puede ver. Es el
   * puente para migrar un endpoint sin romperlo: si no pidió nada, devuelve su
   * alcance; si pidió de más, se le recorta en silencio (no 403).
   * Devuelve `null` cuando no hay que filtrar (`all` sin pedido explícito).
   */
  intersect(scope: ResolvedScope, dim: ScopeDimension, pedido?: string[] | null): string[] | null {
    const d = scope.dims[dim];
    const limpio = (pedido ?? []).map(String).filter(Boolean);
    if (d.mode === 'all') return limpio.length ? limpio : null;
    if (d.mode === 'none') return [];
    if (!limpio.length) return d.values;
    return limpio.filter((v) => d.values.includes(v));
  }

  /**
   * `[RE.43]` El gemelo de ESCRITURA de `intersect`: lo pedido recortado a donde puede CAPTURAR
   * (`mode_write`). Para una búsqueda cuyo resultado se va a escribir —enlazar un papel a una
   * entrada—: buscar con el alcance de lectura le propone a quien ve más de lo que captura
   * entradas que el guardado rechaza con 403 (medido: 4 roles ven más de lo que capturan).
   * `null` = sin filtro (`all`), igual que `intersect`.
   */
  intersectWrite(scope: ResolvedScope, dim: ScopeDimension, pedido?: string[] | null): string[] | null {
    const d = scope.dims[dim];
    const limpio = (pedido ?? []).map(String).filter(Boolean);
    if (d.modeWrite === 'all') return limpio.length ? limpio : null;
    if (d.modeWrite === 'none') return [];
    if (!limpio.length) return d.valuesWrite;
    return limpio.filter((v) => d.valuesWrite.includes(v));
  }

  // ───────────────────────── params del request ─────────────────────────

  /**
   * `[ID.5]` — Lee la dimensión del query del request y devuelve la lista YA
   * recortada al alcance del usuario, en la **llave canónica** de la dimensión.
   *
   * Reemplaza el `const effective = user?.x || query.x` de cada controller y
   * resuelve de una las tres cosas que hoy están sueltas:
   *   1. **el nombre**: acepta el canónico (`warehouse_codes`) y los 16 alias
   *      viejos, avisando la deprecación una vez por alias;
   *   2. **el tipo de llave**: `?warehouse_id=<uuid>` y `?warehouses=03` llegan
   *      al mismo lugar — verificado que hoy conviven en el mismo dominio;
   *   3. **el alcance**: `intersect()` recorta lo pedido a lo permitido.
   *
   * Devuelve `null` cuando no hay que filtrar (alcance `all` y nada pedido).
   */
  async readParam(
    query: Record<string, unknown> | undefined,
    dim: ScopeDimension,
    ruta?: string,
    area?: string,
  ): Promise<string[] | null> {
    const { values } = parseScopeParam(query, dim, ruta);
    const pedido = values ? await this.aLlaveCanonica(dim, values) : null;
    return this.intersect(await this.current(area), dim, pedido);
  }

  /**
   * Lleva los valores a la llave canónica de la dimensión (`ref_key`).
   *
   * Existe porque el mismo dominio hoy recibe las dos formas: en
   * `commercial-analytics`, `warehouse_id` es UUID (`s.warehouse_id`) y
   * `warehouses` son códigos (`commercial.warehouses.code`). Traducir acá, una
   * vez, es lo que permite migrar los endpoints sin romper a quien ya manda una
   * u otra forma.
   *
   * Lo que no se puede resolver se **descarta y se loguea**: dejarlo pasar lo
   * volvería un `IN (...)` que no matchea nada y el filtro se leería como
   * "sin resultados" en vez de "escribiste mal el parámetro".
   */
  private async aLlaveCanonica(dim: ScopeDimension, values: string[]): Promise<string[]> {
    const { tabla, etiqueta, canon, esCanonico } = TRADUCCION[dim];

    // Ya vienen en la llave buena → nada que hacer.
    const canonicos = values.filter((v) => esCanonico(v));
    const aTraducir = values.filter((v) => !esCanonico(v));
    if (!aTraducir.length) return canonicos;

    const tenantId = this.tenantCtx.requireTenantId();
    // Dos caminos: uuid → llave canónica, o etiqueta legible → llave canónica.
    const { rows } = await this.knex.raw(
      `SELECT (${canon})::text AS canon, t.id::text AS id, ${etiqueta}::text AS label
         FROM ${tabla}
        WHERE t.tenant_id = ? AND (t.id::text = ANY(?) OR ${etiqueta}::text = ANY(?))`,
      [tenantId, aTraducir, aTraducir],
    );

    // `canon` puede venir NULL: un `RUTA-*` es una fila de `warehouses` pero no
    // es una sucursal, así que no tiene llave y se descarta como "perdido".
    const traducidos = rows.map((r: any) => r.canon).filter(Boolean);
    const perdidos = aTraducir.filter(
      (v) => !rows.some((r: any) => r.id === v || r.label === v || r.canon === v),
    );
    if (perdidos.length) {
      this.logger.warn(`${dim}: ${perdidos.length} valor(es) no existen y se descartan: ${perdidos.slice(0, 5).join(', ')}`);
    }
    return canonicos.concat(traducidos).filter((v, i, a) => a.indexOf(v) === i);
  }

  /**
   * `[ZN.3.3]` — El alcance, en la llave que la TABLA usa: `warehouse_id` (uuid).
   *
   * ── Por qué vive acá y no en cada servicio ─────────────────────────────────
   * El alcance de `warehouse` es un código canónico de 2 dígitos (ADR-050), pero
   * media plataforma no guarda el código: guarda el uuid del almacén
   * (`analytics.replenishment_plan.warehouse_id`, `commercial.stock.warehouse_id`,
   * `inventory_health`…). O sea que entre el alcance y el `WHERE` hay una
   * traducción, y esa traducción tiene tres decisiones finas que nadie quiere
   * volver a tomar bien por segunda vez:
   *
   *   1. `null` ≠ `[]`. `null` = no filtrar (alcance `all` sin recorte pedido).
   *      `[]` = **cero** almacenes, y ese `[]` TIENE que llegar al `WHERE` — el
   *      patrón `if (ids.length) qb.whereIn(...)` lo convierte en "todos", que es
   *      exactamente el fail-open que ADR-050 vino a retirar.
   *   2. La llave sale de `branchKeySql()`, no de `w.code`: Morelia la guarda
   *      prefijada (`MD-30`) y filtrar por `code` la deja fuera (`[RE.23]`).
   *   3. Un almacén borrado no resuelve. Es correcto —el universo lo excluye—
   *      pero convierte un alcance viejo en `[]`, así que se DECLARA en el log
   *      en vez de devolver un vacío mudo (es el caso de `[ZN.2.0]`: cuatro
   *      personas con alcance `'32'`, la llave Wincaja de una sucursal que migró).
   *
   * Esta función ya estaba escrita **a mano** en `commercial-bi-almacen`
   * (`resolveWarehouseIds`), correcta y sin dueño. ADR-056: un primitivo copiado
   * diverge — al segundo consumidor (`commercial-replenishment`) sube a `libs/`.
   *
   * `ruta` es sólo para el aviso de deprecación de los alias de query param.
   */
  async warehouseIds(
    query: Record<string, unknown> | undefined,
    ruta?: string,
    area?: string,
  ): Promise<string[] | null> {
    const codes = await this.readParam(query, 'warehouse', ruta, area);
    if (codes === null) return null;
    if (!codes.length) return [];

    const tenantId = this.tenantCtx.requireTenantId();
    const { rows } = await this.knex.raw(
      `SELECT w.id::text AS id, ${branchKeySql('w')} AS code
         FROM commercial.warehouses w
        WHERE w.tenant_id = ? AND w.deleted_at IS NULL
          AND (${branchKeySql('w')}) = ANY(?)`,
      [tenantId, codes],
    );

    // Un código del alcance que no trae almacén vivo no es un error de quien
    // consulta: es un dato viejo. Se nombra, y el recorte sigue siendo el que
    // corresponde (los que sí resolvieron) — nunca "todos".
    const resueltos = new Set(rows.map((r: { code: string }) => r.code));
    const sinAlmacen = codes.filter((c) => !resueltos.has(c));
    if (sinAlmacen.length) {
      this.logger.warn(
        `warehouse: ${sinAlmacen.length} código(s) del alcance no tienen almacén vigente y no filtran nada: ` +
          `${sinAlmacen.join(', ')}${ruta ? ` (${ruta})` : ''}`,
      );
    }
    return rows.map((r: { id: string }) => r.id);
  }

  // ───────────────────────── enumeración (UI) ─────────────────────────

  /**
   * Lo que el picker del front debe ofrecer: los valores que el usuario puede
   * ver, con etiqueta. Solo para UI (`GET /users/me/scope`) — nunca en la ruta
   * caliente de un reporte.
   */
  async optionsFor(
    scope: ResolvedScope,
    dim: ScopeDimension,
  ): Promise<{ value: string; label: string }[]> {
    const d = scope.dims[dim];
    if (d.mode === 'none') return [];
    const todos = await this.universeFor(scope.tenantId, dim);
    if (d.mode === 'all') return todos;
    return todos.filter((o: { value: string }) => d.values.includes(o.value));
  }

  /**
   * `[ZN.6]` — **TODO lo que existe en la dimensión**, sin recortar por el alcance de nadie.
   *
   * ⛔ Nació porque faltaba, y su ausencia rompía la pantalla que administra el alcance.
   * `optionsFor()` es un **read-model**: su propio docstring dice que devuelve *«lo que la
   * persona alcanza a ver, filtrado por su modo»*, y está pensado para el picker de
   * `GET /users/me/scope` («¿por qué puedo filtrar YO?»). Pero `/admin/personas` lo estaba usando
   * como **edit-model** — la lista de lo que un admin puede OTORGARLE a otro:
   *
   * | modo del sujeto | lo que veía el admin | efecto |
   * |---|---|---|
   * | `own`    | 1 opción: la que ya tiene | sólo podía «otorgar» lo que ya tenía |
   * | `none`   | `[]` | *«el catálogo llegó vacío»* y Guardar apagado |
   * | `listed` | sólo las que ya tiene | **nunca podía AGREGAR una** |
   * | `all`    | el universo | el único caso que funcionaba |
   *
   * O sea: **la pantalla sólo podía quitar, nunca dar.** Reportado como *«¿por qué en zonas sólo
   * aparece eso?»*.
   *
   * ⚠️ El comentario `[RE.27.B1]` de `describe()` ya había visto la mitad del problema —advierte
   * que `options` **no** es la selección— y no vio que tampoco es el universo. Son **tres** cosas
   * distintas y ahora viajan las tres: `universe` (lo que se puede otorgar), `values` (lo que
   * está guardado) y `options` (lo que la persona alcanza hoy).
   */
  async universeFor(
    tenantId: string,
    dim: ScopeDimension,
  ): Promise<{ value: string; label: string }[]> {
    const { rows } = await this.knex.raw(UNIVERSO_SQL[dim].sql, [tenantId]);
    return rows.map((r: any) => ({ value: String(r.v), label: r.label ?? String(r.v) }));
  }

  /**
   * Vista completa para `/admin/usuarios` y para el picker.
   *
   * `[RE.27.B1]` `values` / `valuesWrite` viajan **además** de `options`, y no son lo mismo:
   * `options` es lo que la persona alcanza a ver YA etiquetado y filtrado por su modo, mientras
   * que `values` es la selección cruda que hay guardada en `user_scopes`/`role_scopes`. Para
   * MOSTRAR alcanza `options`; para EDITARLO hace falta saber qué está marcado hoy — con `all`
   * u `own`, `options` trae valores que nadie eligió (el universo, o la sucursal de su ficha), y
   * un editor que los tomara por selección convertiría un `own` en un `listed` clavado a mano en
   * cuanto alguien tocara Guardar.
   *
   * Salen del scope ya resuelto: cero consultas extra.
   */
  async describe(scope: ResolvedScope): Promise<
    Record<
      ScopeDimension,
      {
        mode: ScopeMode; modeWrite: ScopeMode; source: string; nota?: string | null;
        values: string[]; valuesWrite: string[]; supportsOwn: boolean;
        /** `[ID.26]` `false` = `unknown`, no `none`. Ver `ResolvedDimension.resolvable`. */
        resolvable: boolean;
        options: { value: string; label: string }[];
        /** `[ZN.6]` Todo lo que se le puede OTORGAR. Es lo que el editor debe ofrecer. */
        universe: { value: string; label: string }[];
        /**
         * `[ZN.6]` Valores guardados que ya **no existen en el universo** de la dimensión —
         * borrados, o filas que nunca debieron ser elegibles (una sucursal guardada como zona).
         * Van aparte para que la pantalla los MUESTRE marcados en vez de dejarlos caer: un
         * selector en blanco se lee como «no tiene», que es una afirmación distinta y falsa.
         */
        valuesFueraDelUniverso: string[];
      }
    >
  > {
    // `[RE.27.B1]` `supportsOwn` sale de `identity.scope_dimensions`, que es **la misma fuente
    // contra la que `setScope()` valida**. Sin esto el editor ofrecería el modo "su ficha" en
    // dimensiones donde el endpoint lo rechaza con 400 — que es exactamente el defecto que esta
    // fase acaba de arreglar en el alta de usuarios: un formulario que ofrece lo que él mismo
    // rebota. Se pregunta acá y no se copia a mano al front.
    const { rows: cat } = await this.knex.raw(
      `SELECT code, supports_own FROM identity.scope_dimensions`,
    );
    const ownOk = new Map<string, boolean>(cat.map((r: any) => [String(r.code), !!r.supports_own]));

    const out: any = {};
    for (const dim of SCOPE_DIMENSIONS) {
      const d = scope.dims[dim];
      // `[ZN.6]` El universo se pide UNA vez y de ahí salen las opciones, en vez de consultarlo
      // dos veces por dimensión.
      const universe = await this.universeFor(scope.tenantId, dim);
      const enUniverso = new Set(universe.map((o) => o.value));
      const values = d.values ?? [];
      out[dim] = {
        mode: d.mode,
        modeWrite: d.modeWrite,
        source: d.source,
        nota: d.nota ?? null,
        values,
        valuesWrite: d.valuesWrite ?? [],
        supportsOwn: ownOk.get(dim) ?? false,
        // `?? true` a propósito: un scope armado por un caller viejo que no
        // conoce el campo NO se reporta como no-resoluble. Declarar de menos es
        // ruido; declarar de más sería una alarma falsa en 6 dimensiones.
        resolvable: d.resolvable ?? true,
        options:
          d.mode === 'none'
            ? []
            : d.mode === 'all'
              ? universe
              : universe.filter((o) => values.includes(o.value)),
        universe,
        valuesFueraDelUniverso: values.filter((v) => !enUniverso.has(v)),
      };
    }
    return out;
  }

  // ───────────────────────── invalidación ─────────────────────────

  /** Llamar tras editar `user_scopes` de alguien: cambio inmediato, sin re-login. */
  invalidateUser(tenantId: string, userId: string): void {
    // `[ZN.8]` Desde que la clave lleva el área, una persona tiene UNA entrada por área que se
    // le haya resuelto. Borrar sólo `tenant:user` dejaba vivas las demás hasta el TTL — o sea
    // que cambiar su alcance en Compras no se notaba en Compras, que es donde se acababa de
    // cambiar. Se barren todas las suyas.
    const prefijo = `${tenantId}:${userId}:`;
    let n = 0;
    for (const k of [...this.cache.keys()]) {
      if (k.startsWith(prefijo)) { this.cache.delete(k); n++; }
    }
    if (n) this.logger.log(`Alcance invalidado para ${tenantId}:${userId} (${n} área(s))`);
  }

  /**
   * Tras editar `role_scopes`: no sabemos qué usuarios tienen ese rol sin ir a
   * DB, y son ~50 en el peor caso. Se limpia todo el cache: es un Map en memoria
   * y el rebuild son 2 queries por usuario activo.
   */
  invalidateRole(roleName: string): void {
    const n = this.cache.size;
    this.cache.clear();
    this.logger.log(`Alcance del rol "${roleName}" cambió → cache limpiado (${n} entradas)`);
  }

  invalidateAll(): void {
    this.cache.clear();
  }
}
