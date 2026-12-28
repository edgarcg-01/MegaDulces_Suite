# Auditoría de la Base Existente — Hallazgos Iniciales

> Auditoría profunda del código actual antes de iniciar las nuevas fases del roadmap. Cuatro dominios revisados: DB, backend, frontend, config/seguridad.
>
> **Fecha:** 2026-05-26
> **Severidad:** 🔴 Crítico (bloquea o pone en riesgo) — 🟡 Importante (deuda que va a doler) — 🟢 Nice-to-have (cosmético)

---

## Resumen ejecutivo

| Dominio | 🔴 Crítico | 🟡 Importante | 🟢 Nice-to-have | Total |
|---|---|---|---|---|
| **DB / Migraciones** | 6 | 5 | 3 | 14 |
| **Backend NestJS** | 4 | 6 | 3 | 13 |
| **Frontend Angular** | 4 | 6 | 5 | 15 |
| **Config / Seguridad** | 5 | 8 | 5 | 18 |
| **TOTAL** | **19** | **25** | **16** | **60** |

**Conclusión:** la base tiene **19 issues críticos** que deben resolverse antes de construir features nuevas encima. Algunos son riesgos de seguridad activos (CORS abierto, JWT secret fallback, credenciales en `.env`), otros son deuda técnica que va a multiplicarse a medida que crezca el código.

---

## 1. Base de datos / Migraciones (14 findings)

### 🔴 Crítico

**1.1 — Migraciones no idempotentes (no usan `hasColumn`)**
Múltiples migraciones rompen si se ejecutan dos veces:
- [`20260331000001_v3_add_scores_to_catalogs.js:7-14`](database/migrations/20260331000001_v3_add_scores_to_catalogs.js#L7-L14)
- [`20260331231959_add_gps_to_captures.js:6-9`](database/migrations/20260331231959_add_gps_to_captures.js#L6-L9)
- [`20260402141501_add_parent_id_to_catalogs.js:6-8`](database/migrations/20260402141501_add_parent_id_to_catalogs.js#L6-L8)
- [`20260402160000_update_assignments_to_weekly.js:5-20`](database/migrations/20260402160000_update_assignments_to_weekly.js#L5-L20)
- [`20260409174829_refactor_zones.js:32-38`](database/migrations/20260409174829_refactor_zones.js#L32-L38)
- [`20260410151048_add_cloudinary_public_id.js`](database/migrations/20260410151048_add_cloudinary_public_id.js)

**Fix:** patrón `if (!await knex.schema.hasColumn(table, col)) { ... }` en cada `addColumn`. **No tocar las migraciones viejas (ya aplicadas)**; aplicar el patrón solo a las nuevas a partir de aquí, documentado como convención.

**1.2 — Inconsistencia naming en roles entre seeds y código**
- Seed [`database/seeds/00_roles.js:33`](database/seeds/00_roles.js#L33) define `"Jefe_M"` (PascalCase).
- Código [`apps/api/src/modules/catalogs/catalogs.service.ts:19-26`](apps/api/src/modules/catalogs/catalogs.service.ts#L19-L26) define `'jefe_marketing'` (snake_case).
- Cualquier reseed re-inserta el nombre viejo.

**Fix:** actualizar seed para usar snake_case + migración que renombra cualquier rol antiguo a la convención nueva.

**1.3 — Tabla `captures` sin audit fields completos**
[`20260330165442_init_captures_schema.js`](database/migrations/20260330165442_init_captures_schema.js) solo tiene `created_at`. Sin `updated_at`, `updated_by`, `deleted_at`, `deleted_by`. Es core del negocio.

**Fix:** migración nueva `add_audit_fields_to_captures` siguiendo el patrón de las migraciones de `20260523_*`.

**1.4 — Tabla `visits` sin audit fields**
Mismo problema que `captures`. [`20260330165447_init_field_operations_schema.js:17-33`](database/migrations/20260330165447_init_field_operations_schema.js#L17-L33).

**Fix:** migración nueva análoga.

**1.5 — FKs sin índices** (performance)
- `users.zona_id` — sin índice
- `stores.zona_id` — sin índice
- `daily_captures.store_id` — sin índice (agregado en `20260508` sin index)

**Fix:** migración que agrega índices `idx_users_zona_id`, `idx_stores_zona_id`, `idx_daily_captures_store_id`.

**1.6 — JSONB sin validación de schema**
Columnas como `role_permissions.permissions`, `daily_captures.exhibiciones`, `kpis_data`, `scoring_config` son blobs libres. Sin Zod o JSON Schema validation en backend.

**Fix:** definir schemas Zod en `libs/shared-domain-types` para cada JSONB, validar en serializers.

### 🟡 Importante

- **1.7** — Inconsistencia `captured_by_username` (string) vs `user_id` (FK) en captures/visits/daily_captures.
- **1.8** — `daily_assignments` con audit incompleto (`updated_at`/`updated_by` pero sin `created_by`/`deleted_at`).
- **1.9** — Migración con timestamping irregular: [`20260519_normalize_niveles_lowercase.js`](database/migrations/20260519_normalize_niveles_lowercase.js) sin hora, rompe convención.
- **1.10** — `role_permissions` sin `created_by`.
- **1.11** — `daily_captures` unique constraint `(user_id, fecha)` no actualizado al agregar `store_id`.

### 🟢 Nice-to-have

- **1.12** — `zona_captura` (string denormalizado) duplica info de `zona_id` (FK).
- **1.13** — Permisos `LOG_*` aún en seed `00_roles.js` aunque migración `20260522104500` los limpia.
- **1.14** — JSONB con naming camelCase/snake_case mezclado dentro del mismo blob.

---

## 2. Backend NestJS (13 findings)

### 🔴 Crítico

**2.1 — Servicios obesos (god services)**
- [`apps/api/src/modules/reports/reports.service.ts`](apps/api/src/modules/reports/reports.service.ts) — **1.399 LOC**. Mezcla cálculo de reports + broadcast WS + caché + transformaciones por scope.
- [`apps/api/src/modules/catalogs/catalogs.service.ts`](apps/api/src/modules/catalogs/catalogs.service.ts) — **788 LOC**. Mezcla CRUD + anti-escalation + scoring + soft-delete.
- [`apps/api/src/modules/visitas/visitas-sync.service.ts`](apps/api/src/modules/visitas/visitas-sync.service.ts) — **379 LOC**.

**Fix:** dividir en servicios cohesivos (extract `ReportsDataCalculator`, `PermissionsValidator`, etc.). Cualquier servicio > 400 LOC es candidato a partir.

**2.2 — DTOs aceptando `any` o `Record<string, any>`**
- `kpis_data!: Record<string, any>` en [`create-capture.dto.ts:5`](apps/api/src/modules/captures/dto/create-capture.dto.ts#L5)
- `@Body() body: any` en [`daily-captures.controller.ts:64`](apps/api/src/modules/daily-captures/daily-captures.controller.ts#L64)
- 14 ocurrencias de `@ReqUser() user: any`.

**Fix:** DTOs nested con `class-validator`, tipo `UserPayload` en lugar de `any`.

**2.3 — Error handling con silenciamiento**
- [`apps/api/src/modules/cron/tasks.service.ts:71`](apps/api/src/modules/cron/tasks.service.ts#L71): `catch (e) {}` — silencia.
- [`apps/api/src/modules/reports/reports.service.ts:731-733`](apps/api/src/modules/reports/reports.service.ts#L731-L733): catch de scope filtering loguea pero continúa **sin filtro** → puede retornar data de otros usuarios.

**Fix:** los catches que silencian son bugs. Eliminar o re-throw.

**2.4 — Archivos `.js` compilados checkeados en git (~70 archivos)**
Confunden, divergen, agregan ruido a diffs. Lo vimos varias veces este chat.

**Fix:** agregar `apps/api/src/**/*.js` al `.gitignore` y `git rm --cached` de los actuales.

### 🟡 Importante

- **2.5** — `ValidationPipe` configurado a nivel controller con opciones inconsistentes (algunos `whitelist: true`, otros `false`). Debería ser global en `main.ts`.
- **2.6** — `@Global()` innecesario en `scoring-v2.module.ts` (solo 2 consumidores).
- **2.7** — Transacciones Knex subutilizadas (solo 11 ocurrencias en 40+ servicios). Operaciones multi-tabla sin transacción → riesgo de inconsistencia.
- **2.8** — Lógica de permisos duplicada en `catalogs.controller.ts:41-64` (`checkCatalogManageAccess` con CASL hardcoded — debería ser decorator).
- **2.9** — Configuración hardcoded (`UPLOAD_TIMEOUT_MS`, `METRICS_COOLDOWN_MS`, etc.) que debería venir de `ConfigService`.
- **2.10** — Cobertura de tests: 3 archivos `.spec.ts` de 85+ módulos (~3.5%).

### 🟢 Nice-to-have

- **2.11** — Documentación Swagger sin `@ApiResponse` consistente para 4xx/5xx.
- **2.12** — Lógica de negocio en controllers (`daily-captures.controller.ts:64-115` parsea multipart en el controller en lugar de interceptor).
- **2.13** — Responses sin wrapper consistente (`{ data, meta }` mezclado con respuestas directas).

---

## 3. Frontend Angular (15 findings)

### 🔴 Crítico

**3.1 — Componentes mega-size**
- [`reports.component.ts`](apps/view/src/app/modules/dashboard/reports/reports.component.ts) — **3.047 LOC** en un solo archivo.
- [`reports/graphics/dashboard.component.ts`](apps/view/src/app/modules/dashboard/reports/graphics/dashboard.component.ts) — **1.801 LOC**.
- [`captures.component.ts`](apps/view/src/app/modules/dashboard/captures/captures.component.ts) — **1.356 LOC**.

**Fix:** extraer sub-componentes y servicios. Ningún componente debería superar 500 LOC.

**3.2 — Servicios monolíticos**
- [`daily-capture.service.ts`](apps/view/src/app/modules/dashboard/captures/daily-capture.service.ts) — **806 LOC**.
- [`retry-strategy.service.ts`](apps/view/src/app/core/services/retry-strategy.service.ts) — **430 LOC**.
- [`offline-sync.service.ts`](apps/view/src/app/core/services/offline-sync.service.ts) — **409 LOC**.

**Fix:** dividir en servicios cohesivos.

**3.3 — Mezcla de signals + BehaviorSubject**
Patrón inconsistente: algunos servicios usan signals (modernos), otros BehaviorSubject (legado). Confunde a consumidores.

**Fix:** estandarizar en signals + `toObservable()` cuando se necesite stream.

**3.4 — Sin interceptor global de errores**
Solo hay `auth.interceptor` (maneja 401). Sin handling consistente de 403/500/timeout. Cada componente hace `MessageService.add()` manual.

**Fix:** crear `error.interceptor.ts` + `ErrorNotificationService` singleton.

### 🟡 Importante

- **3.5** — Strings hardcoded en español (sin i18n setup).
- **3.6** — 222 ocurrencias de `: any` en frontend.
- **3.7** — Solo 1 `.spec.ts` en 70+ componentes.
- **3.8** — Reconexión WS robusta pero sin manejo de "eventos perdidos durante reconexión" (no hay reconciliación de state).
- **3.9** — `LayoutComponent` no está lazy-loaded → carga toda la UI dashboard al arrancar.
- **3.10** — `permissions.service.ts:32` recibe `rules: any[]` perdiendo tipos.

### 🟢 Nice-to-have

- **3.11** — Mix PrimeNG + Spartan + Tailwind sin guía de design system documentada.
- **3.12** — Interfaces duplicadas entre módulos (no hay `shared/models/` central).
- **3.13** — `OfflineDatabaseService` (256 LOC) podría usar Dexie wrapper más robusto.
- **3.14** — 94 `console.log` sin envolver en `ngDevMode` (van a prod).
- **3.15** — Falta documentación de qué eventos WS emite y consume cada componente.

---

## 4. Configuración / Seguridad (18 findings)

### 🔴 Crítico — vulnerabilidades activas

**4.1 — CORS `origin: '*'` con `credentials: true`**
[`apps/api/src/main.ts:43-50`](apps/api/src/main.ts#L43-L50). Combinación inválida en CORS spec, navegadores modernos la rechazan o la procesan inconsistentemente. **Es vulnerabilidad de CSRF / robo de sesión.**

**Fix:** lista blanca de orígenes en env var:
```ts
origin: process.env.ALLOWED_ORIGINS?.split(',') ?? ['https://trade-marketing.megadulces.mx'],
```

**4.2 — JWT secret con fallback inseguro hardcoded**
Strings como `'super_secret_dev_key_change_in_prod'` en múltiples lugares del código como fallback si la env var falta. Si en algún ambiente la env falta, los tokens son forgeables trivialmente.

**Fix:** sin fallback. Si `JWT_SECRET` no está definido, **abortar boot** con error claro.

**4.3 — Credenciales en `.env` no protegido suficiente**
`.env` contiene `DATABASE_URL` (con password de Postgres prod), `CLOUDINARY_API_SECRET`. Aunque está en `.gitignore`, vivir en disco del dev es riesgo de backup/leak accidental.

**Fix:** estructura mínima de `.env` localmente para dev. **Producción: solo variables en Railway dashboard.**

**4.4 — `console.log` con data sensible llega a prod**
Logs con GPS, usernames, folios, datos de zona en `daily-captures.service.js` y `catalogs.service.js`. Visibles en logs de Railway.

**Fix:** reemplazar por `Logger` con niveles + redactar campos sensibles.

**4.5 — Vulnerabilidades HIGH en deps (npm audit)**
- Angular 18.2.x: XSS via SVG, i18n, URL.
- @nestjs/core <=11.1.17: path-to-regexp injection.
- @babel/plugin-transform-modules-systemjs: arbitrary code execution.

**Fix:** `npm audit fix`. Angular requiere `--force` (upgrade major a v19+, validar breaking changes).

### 🟡 Importante

- **4.6** — Sin Helmet activado en NestJS (paquete instalado pero no usado en `main.ts`).
- **4.7** — Sin rate limiting (paquete `@nestjs/throttler` instalado pero no configurado).
- **4.8** — Body parser limit `50mb` global (debería ser específico para endpoints de upload).
- **4.9** — Container corre como root (sin `USER` en Dockerfile).
- **4.10** — Sin headers de seguridad en nginx (X-Frame-Options, CSP, HSTS).
- **4.11** — Archivos `*.log` en raíz del repo sin rotación.
- **4.12** — Sin HEALTHCHECK en Dockerfile (lo quitamos a propósito, pero conviene reconsiderar uno simple tipo TCP-check al puerto 10000).
- **4.13** — `.env.cloudinary` adicional con credenciales parciales duplicadas.

### 🟢 Nice-to-have

- **4.14** — Migrations en boot sin timeout ni rollback automático.
- **4.15** — JWT expiration 12h sin refresh tokens.
- **4.16** — Swagger `/api/docs` expuesto en prod sin auth (revela estructura de API).
- **4.17** — Socket.IO sin CORS explícito (hereda de Express? validar).
- **4.18** — `.npmrc` con `legacy-peer-deps=true` enmascarando conflictos.

---

## Plan correctivo recomendado (Sprint A.0bis)

Los **19 críticos** se atacan en este orden de prioridad (riesgo de seguridad primero, deuda técnica después):

### Bloque 1 — Seguridad inmediata (1 sem) ⚠️
1. [4.1] CORS lista blanca con env var
2. [4.2] JWT secret sin fallback (abortar boot si falta)
3. [4.3] Auditar `.env` actual, mover credenciales prod 100% a Railway
4. [4.5] `npm audit fix` + plan de upgrade Angular 19
5. [4.4] Reemplazar `console.log` sensibles por Logger
6. [2.3] Quitar `catch (e) {}` que silencian errores en cron

### Bloque 2 — Cleanup técnico (1 sem) 🧹
7. [2.4] Borrar `.js` duplicados + `.gitignore`
8. [4.11] Borrar archivos `*.log` de raíz
9. [4.13] Consolidar `.env.cloudinary` en `.env`
10. [1.2] Reseed con role names consistentes + migración renombrado

### Bloque 3 — Schema fundamentos (1 sem) 🗄️
11. [1.3] Audit fields a `captures`
12. [1.4] Audit fields a `visits`
13. [1.5] Índices en FKs frecuentemente consultados (`zona_id`, `store_id`, `user_id`)
14. [1.6] Schemas Zod para JSONBs principales

### Bloque 4 — Hardening backend (1 sem) 🔐
15. [4.6] Activar Helmet
16. [4.7] Configurar Throttler global con reglas por endpoint
17. [4.8] Body parser limits diferenciados
18. [4.9] User non-root en Dockerfile
19. [4.10] Headers de seguridad en nginx

### Bloque 5 — Refactor god services (2-3 sem) 🔨
20. [2.1] Dividir `reports.service` (1399 LOC) en 4 servicios cohesivos
21. [2.1] Dividir `catalogs.service` (788 LOC) en 2-3 servicios
22. [3.1] Dividir `reports.component` (3047 LOC) en componentes feature
23. [3.2] Dividir `daily-capture.service` (806 LOC) front

**Total Sprint A.0bis estimado: 5-7 semanas** para 1 dev. **Después de esto, Sprint A.0 (limpieza inmediata) ya queda absorbido.**

---

## Items que NO se atacan ahora (deuda aceptada)

Estos se difieren al sprint correspondiente o a fases posteriores:

- **3.5 (i18n)**: solo si Mega Dulces planea internacionalización.
- **3.11 (design system docs)**: cuando exista lib `shared-ui` (Fase A.5).
- **2.10 / 3.7 (tests)**: cobertura crece a partir de Sprint A.3, sin pretender 80% al instante.
- **4.16 (Swagger en prod)**: bloquear con auth en Fase D cuando haya portal B2B.
- **1.7-1.14 (consistencia naming, normalizaciones)**: progresivo, no bloqueante.
- **3.4 / 3.10 (interceptor errores, tipos any)**: Sprint A.5 cuando se cree `shared-domain-types`.

---

## Addendum — Hallazgos sesión QA 2026-06-02

Findings descubiertos post-auditoría inicial, durante una sesión de QA + caza de
bugs internos. Todos **ya resueltos** salvo donde se indique. Detalle en
[`03_LOG_REVISIONES.md`](03_LOG_REVISIONES.md) (entrada 2026-06-02).

### 🔴 Crítico

**S2.1 — Clase "transacción envenenada" (25P02 / rollback silencioso)** ✅ FIXED
`TenantContextInterceptor` corre TODA request autenticada en una sola trx; un
`catch` que traga un error DB y sigue queryeando tira `25P02` o el COMMIT hace
rollback silencioso. Afectó: `daily-captures` (INSERT idempotente → savepoint),
`registrarLog` (conexión separada), `safeRecalcularScoreMaximo` + `embedProduct`
(savepoint). Patrón a evitar en TODO handler que corre dentro de la trx global.

**S2.2 — `VisitasSyncModule` roto contra el schema** ✅ FIXED (eliminado)
Referenciaba tabla `tiendas` (nunca existió; la canónica es `stores`), tabla
`sync_logs` (nunca creada) y 9 columnas inexistentes en `daily_captures`. Wired
con 2 controllers → cualquier llamada real 500. Frontend usa `/daily-captures`.
Módulo borrado tras verificar 0 uso.

**S2.4 — Promo form guarda percent 1-100 pero el engine quiere [0..1]** ✅ FIXED
`comercial-promotions` guardaba `percent: 15`; el engine hace `Math.min(1, pct)`
→ una promo creada por UI aplicaba **100% de descuento**. Fix: conversión
fracción↔1-100 en el borde (load/save + tiers).

### 🟡 Importante

**S2.3 — `ExhibitionsModule`: POST huérfanos sin autorización** ✅ FIXED (eliminado)
`@Post()` y `@Post(:id/photos)` solo con `RequireAuthGuard` (sin RolesGuard ni
permisos ni ValidationPipe) → cualquier autenticado creaba nodos / subía a
Cloudinary. Frontend no los llama. Borrado.

**S2.5 — Reports sin filtro `tenant_id` (RLS bypasseado)** ✅ FIXED
`buildBaseQuery` + counts de `stores` no filtraban tenant; la conexión legacy es
`postgres` (bypassa RLS) → leak latente con 2+ tenants. Filtro explícito agregado.

**S2.6 — `REFRESH MATERIALIZED VIEW CONCURRENTLY` en MV sin poblar** ✅ FIXED
`AnalyticsRefreshService` fallaba si la MV no estaba poblada. Ahora chequea
`pg_class.relispopulated` y hace REFRESH normal la primera vez.

**S2.7 — Inventory list devolvía pagination flat** ✅ FIXED
`commercial-inventory` devolvía `{data, page, pageSize, total}` flat; el resto de
endpoints + el frontend usan `{data, pagination:{...}}` → contador en 0. Anidado.

### 🟢 Nice-to-have / diferido

**S2.8 — Promo display no convertía fracción a %** ✅ FIXED
Mostraba `-0.15%` en vez de `-15%`. Fix ×100 en `promotions-meta`.

**S2.9 — Historical (FDW) "0 clientes únicos"** ⏳ DEFERRED
Módulo nuevo en curso; el conteo de unique customers de la fuente FDW parece roto.

**S2.10 — `isPercent` backend acepta ≤100** ⏳ DEFERRED
Debería ser ≤1 (convención fracción del engine). El form ya manda fracciones, así
que no rompe; endurecer como defensa.

---

## Addendum — Cobertura del factor de caja de Wincaja (2026-09-07)

Medido en prod al preguntarse *"¿ya se traen todas las unidades por caja de Wincaja?"*. **La
respuesta es no**, y el faltante se parte en tres casos con veredicto distinto.

`analytics.v_warehouse_box_factor` (ADR-055) toma el divisor de `wincaja.articulos.factor_venta`
**sólo donde `factor_venta > 1`**; si no, cae al `box_factor` de Kepler, que está en unidades BASE.
Por almacén de Wincaja, de ~11,212 productos del catálogo:

| origen del divisor | productos | con existencia | divisor prom | qué significa |
|---|---|---|---|---|
| `wincaja_factor_venta` | **8,680** (77.4%) | 3,074 | 29.48 | correcto, es Wincaja quien manda |
| `default` (divisor 1) | **2,263** (20.2%) | 169 | 1.00 | **sin factor en ninguna fuente** |
| `kepler_c84` | 83 | 44 | 23.96 | divisor del ERP que no manda acá |
| `etiquetera` | 76 | 20 | 19.05 | idem |
| `override` | 65 | 28 | 16.15 | idem |
| `factor_sale` | 45 | 18 | 18.98 | idem |

(cifras de MD-30; suman 11,212 productos y 3,353 con existencia.)

**⚠️ Corrección de una primera lectura de este mismo día.** El primer conteo llevaba un filtro
`box_factor > 1` y reportó "243 heredan de Kepler", presentando el sub-caso de 15 productos (W1.1)
como si fuera el problema. **No lo es.** Con el corte abierto la exposición son **2,532 productos**
—los 2,263 sin factor más los 269 con divisor de Kepler—, de los cuales **279 tienen existencia
hoy**. De esos 2,532, **1,385 sí están en `wincaja.articulos` con `factor_venta = 1`** (1,176 PZA,
120 KGS, 84 CJA) y los otros **1,147 no existen en `articulos`**: son productos del catálogo de
Kepler parados en un almacén de Wincaja, y para ellos el divisor de Kepler es defendible.

**W1.0 — 2,263 productos (20% del almacén) con divisor 1 sin fuente que lo respalde** 🟠 *DECLARADO
en pantalla 2026-09-07; la cifra NO se cambió, y el motivo está medido abajo*
Es el hallazgo grande, y no el que se nombró primero. `default` significa que ninguna fuente declaró
un factor, así que la pantalla divide por 1 = "se muestra en unidad nativa". Eso es correcto **sólo
si** el producto de verdad va uno por caja, y **no está verificado para ninguno de los 2,263** (169
con existencia). Es el patrón que ADR-056 nombra: lo que no se pudo medir se declara, y el divisor 1
se publicaba como si fuera un hecho.

**Resuelto como DECLARACIÓN, no como corrección de la cifra — y el motivo está medido.** Ocultar
esas celdas del total (la regla estricta *"convertir sólo con factor con fuente y unidad que no sea
peso"*) borraría entre **24% y 58% del total de cajas de CADA almacén**, y **no sólo de Wincaja**:

| almacén | cajas hoy | con la regla estricta | |
|---|---|---|---|
| `00` CEDIS | 25,699.6 | 11,788.5 | −54.1% |
| `01` (Kepler) | 29,774.4 | 18,854.3 | −36.7% |
| `05` (Kepler) | 6,320.3 | 2,630.3 | −58.4% |
| `MD-30` | 32,450.9 | 24,695.8 | −23.9% |
| `MD-32` | 8,988.6 | 4,646.4 | −48.3% |

Son 1,692 celdas, y **11 de ellas no tienen ni rótulo nativo** que mostrar en su lugar. Eso es una
decisión de negocio, no una corrección técnica, así que la cifra se dejó intacta y lo que se agregó
es que **se vea**: KPI "Sin factor de caja", banner que declara la causa, y un grado `°` por celda
con su explicación en el `title` (y en texto para lector de pantalla, porque el símbolo no puede ser
el único portador). Vive en `existencia.service.ts` como el predicado `sinFactor()`, hermano de
`MEDIBLE`, y en la respuesta como `celdas_sin_factor` / `skus_sin_factor` / `cells[].nf`.

**Lo que falta decidir (de Edgar):** si el total de cajas debe excluir lo que no tiene factor. Hasta
entonces el número es el mismo de siempre, pero ya no se lee como si todas sus celdas tuvieran
respaldo.

**W1.1 — `unidad_venta = 'CJA'` + `factor_venta = 1`: el divisor de Kepler pisa la declaración de
Wincaja** 🟡 *(chico, pero es el único caso con prueba positiva)*
**15 productos por almacén** (7 con existencia en MD-30, 1 en MD-32, 0 en el 00). Rastreo completo de
los 193 `CJA + fv=1` de la rama 30: **109 no están en `catalog.products`** (no salen en pantalla),
**65 ya reciben divisor 1** por `default` (correcto), **19 heredan de Kepler** y de esos **15 con
divisor > 1**. Por eso da 15 y no más: la mayoría ya cae bien o no está en el catálogo. Verificado
además que **`CJA` es el único rótulo de caja que existe** — los valores son PZA 15,154 / CJA 197 /
KGS 165 / SER 11 / N/A 1, sin `PAQ`, `CAJ` ni `PQT` escondidos subcontando. Wincaja declara que
su unidad de venta **ya es la caja** — `CJA` con factor 1 es coherente y sin ambigüedad — y la vista
divide por **21.07** de todos modos, porque el `> 1` descarta la declaración. Es el espejo del bug
que ADR-055 cerró: aquel dividía entre 140 en vez de 14; éste divide entre 21 en vez de 1. Arreglo =
una condición en la vista (tomar `factor_venta` cuando el SKU existe en `articulos`, no cuando es
`> 1`), pero **cambia una cantidad en pantalla para 8 SKUs**, así que va con su antes/después.

**W1.2 — `unidad_venta = 'PZA'` + `factor_venta = 1`: supuesto no declarado** 🟡
**1,176 productos por almacén, 223 con existencia** en MD-30 (de los cuales 215 / 84 llevan además
un divisor > 1 heredado de Kepler; el resto cae en `default`). Acá `fv = 1` **no** es declaración: "1
pieza = 1 caja" no se sostiene en dulcería, es ausencia de captura. Reparto que lo prueba (rama 30,
`actual`): con `fv = 1` hay 1,872 PZA / 193 CJA / 152 KGS, y con `fv > 1` hay 13,282 PZA — o sea el
campo está poblado para unos PZA y no para otros. El fallback a Kepler es lo menos malo, pero hoy
**no se declara**: la pantalla muestra el divisor sin decir que vino del ERP que no manda en ese
almacén. `factor_source` ya lo sabe (`kepler_c84`, `etiquetera`, `factor_sale`, `override`); falta
que llegue al usuario.

**W1.3 — `unidad_venta = 'KGS'` con divisor de caja** 🟡
**120 productos por almacén, 38 con existencia** en MD-30 (13 / 7 de ellos con divisor > 1 de
Kepler, el mayor promediando **41.54**). Dividir kilos por
un factor de caja no significa nada. La vista **ya expone `is_weight`** y `existencia.service.ts` la
selecciona (línea 360), pero pasa la bandera hacia el frontend sin cortar la división — hay que
verificar si la pantalla la respeta. Nota lateral: `v_product_box_factor` marca `is_weight` en **44**
de los 215 que Wincaja llama `PZA`; las dos fuentes no coinciden en qué es peso.

**Cómo se midió:** cruce de `analytics.v_warehouse_box_factor` contra `wincaja.articulos`
(`source_dataset = 'actual'`, por `source_branch` del almacén) y contra `commercial.stock` para
separar lo que se ve en pantalla hoy de lo que sólo está en el catálogo. Ejemplos vivos: MD-30 sku
`59038` con 465 PZA se ve como **19.38** (divide por 24); el 00 con 1,646 PZA se ve como **68.58**.

---

## Addendum — El sync de Wincaja entrega la MITAD y reporta `ok` (2026-09-07)

> ⚠️ **CORREGIDO el mismo día, después de leer el log y la fuente.** La primera versión de W2.1
> (abajo) concluyó que *"la carga entrega la mitad"* y que el churn quedaba descartado porque
> `detalles_mov_almacen` tuvo todas sus filas tocadas mientras su maestro tuvo cero. **Ese argumento
> era malo:** maestro y detalle simplemente usan estrategias de escritura distintas (uno reescribe
> incondicionalmente, el otro es UPSERT-sin-churn), así que la diferencia no prueba nada. El log de
> hoy muestra que BRONZE **leyó todas las tablas** y reportó conteos reales
> (`Existencias -> existencias 15529 OK` en la rama 00). El defecto es **aguas arriba** y está en
> W2.2. Se deja el texto original porque el modo de falla del latido sigue siendo cierto.

**W2.2 — el sync lee el `.mdb` ANTES de que se copie: siempre carga el archivo de ayer** 🔴

Los tiempos de modificación de `Z:\Salidas\Bases\Actuales` contra el horario del job:

| archivo | modificado | |
|---|---|---|
| `30 MORELIA ABASTOS.MDB` | 2026-09-07 **08:45** | se copia DESPUÉS del sync |
| `32 MORELIA MADERO.MDB` | 2026-09-07 **08:46** | idem |
| `0 BPIRAPUATO MOV.MDB` | 2026-09-07 **08:43** | idem |
| `0 BPIRAPUATO.mdb` | 2026-09-**05** 12:33 | **dos días**, y es el grande (636 MB) |

**`sync-wincaja-actual.ps1` arranca 05:00:02 y termina BRONZE 06:16.** Las copias llegan ~2.5 h
después. O sea cada corrida consume el archivo del día anterior — y por eso las tablas
UPSERT-sin-churn no mueven `imported_at`: **de verdad no cambió nada, porque leyó el mismo archivo**.
Las que reescriben incondicionalmente (`detalles_mov_almacen`, `cotizacion_lineas`,
`faltantes_cotizacion`, `autorizaciones`) sí quedan con fecha de hoy, pero con **contenido de ayer**
— que es peor que estar viejo: es dato viejo con etiqueta fresca.

Arreglo obvio y barato: **correr el sync después de la copia**, no antes. Las dos mitades ya existen;
lo único mal puesto es el orden.

Aparte, `0 BPIRAPUATO.mdb` con dos días es un problema propio: su hermano `MOV` sí se copió hoy, así
que la copia del grande falla o se salta. El hueco del **05-sep** (no hay
`sync_actual_20260905_*.log` y el salto de `imported_at` fue de 47.9 h) es consistente con eso.

**Lo que NO es un problema:** que `10 PHIDALGO.MDB` (26-ago), `40 8ESQUINAS.MDB` (26-ago),
`44 YURECUARO.MDB` (23-jul), `42 PIEDAD ABASTOS.MDB` (**2024-01-09**) y las rutas 21-28 / 321 / 322
estén viejos. Esas sucursales ya operan en Kepler; sus `.mdb` son histórico. Los tres que importan
—CEDIS `00`, MD-30 y MD-32— son exactamente los tres que sí se copian a diario.

---

**W2.1 — el latido dice `ok` sin medir entrega** 🟠 *(mecanismo corregido por W2.2; el defecto del
latido queda)*

Salió del smoke de Existencia, que reportó `frescura: kepler=0.4min · wincaja=1955.6min` (**32.6 h**).
Antes de dar la alarma se descartaron las dos explicaciones inocentes:

1. **¿Cadencia normal?** No. La carga es **diaria ~05:00 MX** (`sync-wincaja-actual.ps1`, latido
   `wincaja_sync` "Wincaja sync (BRONZE+GOLD)"). El historial de `imported_at` da saltos de 23.9 h /
   24.0 h — y luego uno de **47.9 h** entre el 04-sep y el 06-sep. O sea ya se había saltado un día.
2. **¿UPSERT sin churn?** Tampoco, y esto es lo que lo cierra: `detalles_mov_almacen` tuvo
   **1,159,050 de 1,159,050 filas tocadas hoy** mientras su propio maestro `maestro_mov_almacen`
   tuvo **0**. Un detalle no puede ganar los renglones de hoy si su maestro no gana ninguno.

**Reparto medido (dataset `actual`), tras una corrida que reportó `ok` hace 6.7 h:**

| refrescadas hoy (7.6–7.9 h) | clavadas en 32.6–32.7 h, **0 filas tocadas** |
|---|---|
| `detalles_mov_almacen` 1,159,050 | `precios` 1,882,733 · `existencias` **321,977** · `articulos` 322,019 |
| `cotizacion_lineas` 118,948 | `movimiento_clientes` 253,306 · `pagos_dia` 249,215 |
| `faltantes_cotizacion` 15,236 | `maestro_mov_almacen` 186,413 · `clientes` 30,480 |
| `autorizaciones` 10,827 | `arqueos` 15,598 · `retiros` 15,472 · `ofertas` 14,246 |
| | `cotizaciones` 12,246 · `cortes` 3,261 · `movimiento_proveedores` 4,460 |

`pagos_dia` con 249 k filas y **cero** tocadas en un día que las tiendas vendieron no se sostiene;
`cortes` tampoco (una tienda que vende genera cortes diarios).

**Consecuencia concreta:** `wincaja.existencias` es del **06-sep 05:11 MX**, así que la pantalla de
Existencia muestra el inventario de CEDIS, MD-30 y MD-32 con **día y medio** de atraso mientras la
mitad Kepler va en 0.4 min. Y el sensor no lo dice: `wincaja_sync` está en **`ok`**.

Es exactamente el modo de falla de **ADR-053 / Fase OBS**: *latido de proceso, no de entrega*. El
incidente del carril de catálogos (6 días parado mientras la app publicaba precios) fue esta misma
forma. Lo que falta es lo que OBS.1 ya hizo para el ODS: que el latido mida **filas entregadas por
tabla**, no "el script terminó sin lanzar" — un paso que sale con código 0 sin escribir nada hoy
pasa la compuerta.

**No diagnosticado todavía:** POR QUÉ divergen los dominios. `import-wincaja.js` corre con
`--domain all --source replica` (las ramas 30/32/00 leen de `:5433/wincaja`, las demás caen a Jet);
hay que ver el log de la corrida de hoy para saber si un dominio falló silenciosamente o si el
`--source replica` sólo cubre parte de las tablas.

---

## Addendum — Cierre de los filtros de tenant fail-open (2026-09-07)

El análisis del 03-sep listaba **58 filtros condicionales** (`if (tenantId) q.where(...)`), 8 queries
sin filtro y 2 escrituras por `id` pelado. Revisado sitio por sitio contra el código de hoy: **la
mayor parte ya estaba cerrada por otra sesión**, dos seguían abiertas y dos eran falsos positivos.

**Ya cerrado antes de esta pasada:** existe `libs/platform-core/src/lib/tenant/require-tenant.ts`
con `requireTenantOf(user, ctx)` que **lanza** en vez de devolver vacío; **17 archivos** lo usan y los
**15** helpers locales de `libs/trade` ya declaran `: string`, no `: string | undefined`. Todas las
escrituras de `supervisor-actions.service.ts` llevan `{ id, tenant_id }`.

**W3.1 — `reports.service.ts` › `deleteReport`: fail-open en un camino DESTRUCTIVO** 🔴 *(arreglado)*
El comentario `[AUTHZ-HARD.1]` decía que se había acotado el tenant… y lo aplicaba con un `if`:

```ts
const tenantId = user?.tenant_id || this.tenantContext?.get()?.tenantId;
const baseWhere = { id };
if (tenantId) baseWhere['tenant_id'] = tenantId;   // ← con tenant vacío queda sólo { id }
```

Ese `baseWhere` se usa para el `SELECT` **y para el `DELETE`**, sobre `this.knex` = pool
`postgres` (superuser), donde `FORCE ROW LEVEL SECURITY` **no aplica**. Con el tenant vacío,
`REPORTES_GESTIONAR` borraba la captura de cualquier tenant por UUID. Ahora usa `requireTenantOf` y
el filtro es incondicional; de paso desapareció la rama de escape del `emitCaptureDeleted`.

**W3.2 — `permissions-cache.service.ts`: el lookup de rol era no-determinista entre tenants** 🔴
*(arreglado)*
El comentario decía *"tenant_id **OBLIGATORIO** para aislar"* y el código lo hacía opcional. El
camino existe de verdad: **`roles.guard.ts:61` pasa `user.tenant_id` CRUDO del JWT**, sin fallback ni
throw — un token sin tenant llegaba con `undefined` y la query corría sin filtro. Y no es teórico:
medido en prod, **`recursos_humanos` existe en 2 tenants**, así que para ese rol el `.first()` sin
filtro devuelve el mapa de permisos de cualquiera de los dos.

**No se resolvió con un throw**, a propósito: reventaría el login de un token legacy en cada request
y esta ruta no se puede probar de punta a punta desde acá. Se hizo **determinista y fail-CLOSED**:
sin tenant se exige `tenant_id IS NULL`, que en `identity.role_permissions` —columna **NOT NULL**, 0
filas en NULL— no puede casar con nada. Resultado: **cero permisos** en vez de los de un tenant
ajeno, y el camino sano queda byte por byte igual.

**W3.3 — `scoring-engine.service.ts`: `UPDATE … WHERE id` sin tenant** 🟠 *(arreglado, era
defensa-en-profundidad)*
Los ids venían de un `SELECT` que **sí** scopea, así que no había fuga activa. Pero es una escritura
sobre el pool superusuario: el día que alguien cambie de dónde salen esos ids, el alcance se pierde
en silencio. Ahora el WHERE lleva `{ id, tenant_id }` y un UPDATE fuera de alcance simplemente no
encuentra fila.

**Dos falsos positivos del análisis del 03-sep** (quedan declarados para que nadie los vuelva a
"arreglar"):

- `route-promo.service.ts:470` — `SELECT unit_base FROM analytics.v_product_unit_ladder WHERE sku = ?`.
  **La vista NO tiene `tenant_id`** y su `sku` es único (0 SKUs con más de una fila): no hay nada que
  filtrar.
- `commercial-replenishment.service.ts:1099` — apuntaba a `analytics.purchase_in_transit`, que **se
  retiró junto con su importer**. El servicio sólo la menciona en un comentario; el tránsito hoy sale
  de `analytics.replenishment_plan` (ver GOTCHAS §25).

**Lo que sigue abierto de este frente:** `analytics` mantiene **59 de 60 tablas sin RLS** y **1 de 53
FKs** con `tenant_id`, así que en ese schema el filtro manual sigue siendo la única defensa. Habilitar
RLS de golpe es peligroso —cualquier query que hoy no setee contexto pasaría a devolver 0 filas en
silencio—; el camino es el smoke de cobertura primero, tabla por tabla después.

---

## Addendum — Los sensores de `db-health` subreportan la edad del dato en 6 h (2026-09-07)

**W4.1 — `max(col)::timestamp` + edad calculada en JS = 6.00 h de sesgo sistemático** 🔴

Salió al construir el sensor de entrega de Wincaja: el mismo dato daba **33.38 h** medido en SQL y
**27.38 h** por el camino que usa el servicio. La diferencia es exacta, y reproducible:

| | |
|---|---|
| `TimeZone` de la sesión de pg en prod | **`Etc/UTC`** |
| TZ del proceso de la API | **`America/Mexico_City`** (−6 h) |
| Cómo calcula la edad `db-health.service.ts` | `new Date(rows[0].last_update)` → `ageOf()`, **en JS** |
| Qué devuelven casi todos los sensores | `max(col)::timestamp` — **naive** |

`imported_at` es `timestamptz`. Castearlo a `timestamp` tira la zona y deja el reloj de pared de la
**sesión** (UTC); node-postgres lo interpreta como hora **local del proceso** (MX). Resultado: la
edad sale 6 h más joven y **un `warnH: 30` dispara en realidad a las 36 h**.

Es el mismo patrón que VP.0 encontró en el frontend —21 de 24 píldoras midiendo el reloj del
navegador—, pero del lado del servidor y sobre el tablero que existe para avisar.

**Arreglado primero en el sensor nuevo** (`wincaja_existencias_entrega`, sin el cast: la edad de
JS cuadra al centésimo con la de SQL) y **barrido completo el 2026-09-07 — ver W4.3**. El motivo
de no haberlo barrido de entrada era el correcto y quedó demostrado: el sesgo aplica sólo a los
sensores cuya columna subyacente es `timestamptz` **y que la castean**, y existe un caso donde el
cast es load-bearing (`wincaja_cedis_stale`, que guarda medianoche UTC como fecha de negocio)
donde "arreglarlo" habría metido el error de 6 h en el otro sentido.

**W4.2 — el sensor que faltaba: entrega vs fecha de negocio** 🟠 *(construido)*
`wincaja_cedis_stale` mide `max(fecha)` —la fecha de NEGOCIO del movimiento— con `warnH: 60` porque
los huecos de 2 días son normales en el CEDIS. Eso **no puede distinguir** *"la sucursal no movió
mercancía"* de *"no cargamos"*. El sensor nuevo mide `imported_at` (cuándo escribimos nosotros), con
umbrales espejo de `wincaja_sync` (30/50 h) porque es su misma cadencia vista del otro lado.

Detalles de diseño que se corrigieron sobre la marcha, los dos por medir antes de publicar:

- **MAX por rama, alarmando por la peor** — no el `max()` global, que enmascara una rama congelada
  mientras las otras avanzan (misma lección que `stock_cedis_00`). Hoy: 00 → 33.6 h, 30 → 33.5 h,
  32 → 33.4 h; las tres parejas, o sea el problema es del carril, no de una rama.
- **`min(imported_at)` NO es "la rama rezagada"** — es la fila más vieja de la tabla (939 h medidas),
  que con UPSERT-sin-churn es el SKU cuyo valor nunca cambia. La primera versión del sensor lo
  publicaba como *"la rama más rezagada, 30/07"*: un número inventado, del tipo que ADR-056 prohíbe.

Verificado contra prod: **5/5** — edad JS == edad SQL, veredicto **WARN** hoy (o sea caza el
incidente que ningún otro sensor veía), la nota declara cuántas ramas ve, y **208 ms** de costo.

**W4.3 — la barrida del sesgo de 6 h: 3 sensores mordían, 6 casteaban con razón** 🟢 *(cerrado 2026-09-07)*

W4.1 dejó la barrida como deuda con nombre porque exigía verificar el TIPO de la columna de cada
sensor. Hecho, contra prod, preguntándole al **driver** el OID que devuelve cada uno (`result.fields`)
en vez de leer el SQL a ojo. Los 30 sensores de `APP_SOURCES`:

| | |
|---|---|
| Sensores por-columna (`tsCandidates`, sin cast) | **15 de 15 limpios** — las 15 columnas son `timestamptz` |
| Sensores con SQL propio | **15** |
| … de ésos, naive ANTES del arreglo | **9** = 3 con sesgo real + 6 con el cast correcto |
| … de ésos, naive DESPUÉS | **6**, los seis declarados con su motivo y su tipo medido |

**Los 3 que mordían** (ninguno era teórico):

- `stock_cedis_00` — `commercial.stock.updated_at` es `timestamptz`. Reportaba **29.44 h** con la
  edad real en **35.44 h** y `warnH: 30`: el warn no estaba apagado por sanidad, estaba **tapado por
  el sesgo**. Es el CEDIS, el nodo que surte a la red.
- `fleet_positions` — `captured_at` es `timestamptz` y el umbral es `warnH: 3`. O sea el sensor
  **no podía disparar** antes de las 9 h reales, y por debajo de 6 h publicaba **edad negativa**. Un
  dead-man's switch que no alcanza su propia ventana no es un sensor.
- `ods_finance_00` — centinela (`now()` / `now() - 100 días`), así que el veredicto no se movía,
  pero el tablero publicaba **"hace −6.00 h"**. Un número imposible en pantalla enseña a desconfiar
  del tablero entero, que es la falla que ADR-053 existe para evitar.

**El contraejemplo que justifica no haber usado un sed** — `wincaja_cedis_stale`: su `fecha` **es**
`timestamptz`, igual que los tres de arriba, pero **no guarda un instante: guarda una fecha de
negocio en medianoche UTC** (medido: 3,586 de 3,586 filas de la rama 00 caen en 00:00 UTC y **ninguna**
en 00:00 MX; `max(fecha)` = 04/09 00:00 UTC = 03/09 18:00 MX). El cast la devuelve a medianoche MX,
que es exactamente la semántica que el sensor mide. Quitarlo lo habría envejecido 6 h de más.

Los otros cinco naive están bien por una razón distinta y más aburrida: derivan de un `date`
(`kepler_ods_00_stale`, `wincaja_feed`, `wincaja_branch_stale`, `sales_daily_date`) o de aritmética
de fechas (`bank_recon_period`), donde el cast es **redundante, no sesgado**.

**El candado**: `database/tests/test-db-health-tz-bias.js` (registrado en `run-all-tests.js`).
El cast se permite, pero sólo **declarado con su motivo y su tipo medido** en `CAST_JUSTIFICADO`.
Cuatro bloques: estático sin DB, OID por sensor contra la DB, prueba negativa del predicado **y del
sesgo medido en vivo** (`now()::timestamp` aparenta −6.00 h), y el tipo de columna de los 15
por-columna. **40 OK · 0 FALLA** contra prod.

**Dos hallazgos del propio candado, que valen más que el arreglo:**

1. La primera versión del parser usaba una ventana de 400 caracteres entre `key:` y `sql:`. Al
   documentar los arreglos, los comentarios empujaron `sql:` fuera de la ventana y **los 4 sensores
   recién editados desaparecieron del test en silencio**. Lo cazó la guarda anti-no-op del bloque 1
   —la que exige reconocer ≥12 sensores— que existe justamente porque *un no-op se lee igual que
   "no hay problemas"*. El parser pasó a cortar por tramos, sin ventana.
2. Con el parser arreglado apareció **`wincaja_branch_stale`, un sensor que el barrido manual nunca
   vio** (el parser viejo también lo saltaba, por la misma razón). Su cast resultó redundante —deriva
   de un `date`— pero el hecho importa: el conteo "14 sensores con SQL propio" del barrido a mano
   estaba mal, y sólo el candado lo notó.
## Addendum — Hallazgos setup desde cero 2026-08-25

Primer levantamiento del stack local de Docker **desde cero** en una máquina
limpia (clone → `npm ci` → `dev:up` → migraciones → seeds). El proyecto es
single-dev sobre la DB de `192.168.0.245`, así que este camino nunca se había
ejercido: el `ONBOARDING.md` §2 promete un setup reproducible que **no lo era**.

### 🔴 Crítico

**S3.1 — `docker-compose.dev.yml`: volumen en la ruta vieja de Postgres** ✅ FIXED
Los servicios `postgres` y `pgvector` montaban el volumen en
`/var/lib/postgresql/data`. Las imágenes **PG18+** guardan los datos en un
subdirectorio por versión mayor (para `pg_upgrade --link` sin cruzar límites de
mount) y el entrypoint **aborta** si encuentra data en la ruta vieja. Síntoma:
`tm-postgres` y `tm-pgvector` en `Restarting (1)`, `dev:up` sale 1 con
`container tm-postgres is unhealthy`. Fix: montar en `/var/lib/postgresql`.

**S3.2 — `postgres_platform` corría sin pgvector en dev** ✅ FIXED
El servicio principal usaba `postgres:18-alpine`, pero
`20260527120000_enable_pgvector_and_products_embedding.js` hace
`CREATE EXTENSION IF NOT EXISTS vector` + índice HNSW sobre `products` de **esa**
DB. El container `pgvector` es otra base (`vector_db` en `:5433`), no la sirve.
En Railway la DB nueva sí corre con imagen pgvector → el compose no reflejaba
prod. Síntoma: `extension "vector" is not available`. Fix: `pgvector/pgvector:pg18`
en el servicio `postgres`.

**S3.3 — `alterTable` con callback `async` (builder de knex es sincrónico)** ✅ FIXED
`20260701130000_thot_chat_log_feedback.js` hacía
`alterTable(tbl, async (t) => { await hasColumn(...) })`. Knex arma el `ALTER` con
lo registrado **sincrónicamente** (nada, porque la primera instrucción es un
`await`), y las queries del `await` caen cuando la trx ya cerró. En la DB de prod
quedó marcada como aplicada **sin efecto** — de ahí el hotfix
`20260724150000_thot_chat_log_feedback_fix.js`, que documenta el bug pero **no lo
corrige en origen**. En una DB limpia no es un no-op silencioso: **crashea** con
`Transaction query already complete` y aborta la corrida. Fix: `hasColumn` antes,
callback sincrónico. Barrido del antipatrón: solo quedaba
`20260604190000_drivers_legal_fields.js`, inofensivo (callback async **vacío**,
la lógica ya está afuera en `raw`).

**S3.4 — Set de migraciones legacy irreproducible desde cero** ⛔ OPEN — requiere decisión
**28 de 89** migraciones de `database/migrations/` son stubs vacíos
(`exports.up = async function(knex) {};`), incluidas **ambas**
`init_logistics_schema` (`20250101000000` y `20260420153000`),
`create_fuel_management_schema`, `add_detalles_tables` y
`create_fleet_usage_and_maintenance`. El esquema legacy se aplicó a mano en prod y
los archivos quedaron vacíos. `migrate:latest` muere en la **#45 de 89** con
`relation "logistica_catalogo_destinos" does not exist` — ninguna migración ni SQL
del repo crea esa tabla. Knex corre el batch en una sola trx → rollback total,
**0 aplicadas**. Salidas: (a) `pg_dump --schema-only` de `megadulces_logistica`
commiteado como baseline, o (b) declarar la legacy no-reproducible y sacar el paso
del `ONBOARDING.md` (coherente con el cutover a `postgres_platform`).

### 🟡 Importante

**S3.5 — Migración de datos que depende de un seed posterior** ⚠️ WORKAROUND
`20260608140000_create_morelia_madero_zone_routes.js` inserta en `zones` con el
tenant hardcodeado `…d01c` **sin verificar que exista**. Ese tenant lo crea
`seeds-newdb/01_first_tenant_mega_dulces.js`, que según `ONBOARDING.md` §2 corre
**después** de las migraciones → `zones_tenant_id_foreign` violada. Sus hermanas
sí guardan (`zona LA PIEDAD RD no existe para el tenant; skip`). Workaround usado:
`knex seed:run --specific=01_first_tenant_mega_dulces.js` antes de continuar. Fix
propuesto: `skip` si el tenant no existe, como el resto.

**S3.6 — 20 migraciones dependen de la réplica ODS** ⏳ DEFERRED (por diseño)
De las 45 migraciones que quedan tras la #435, **20** referencian
`kepler_ods.*` / `wincaja.*`. Los schemas sí los crean migraciones, pero las
**tablas crudas** del ERP (`kepler_ods.kdm1`, etc.) las materializa el pipeline
`replicate-ods-live` en la máquina de feeds (ej.
`20260819120000_erp_goods_receipts_live_view.js` indexa `kepler_ods.kdm1`). Un
entorno local sin réplica ERP tope en **435/480**. Aceptable: es la capa de
integración (Fases WR/CA/RE/CC), no la plataforma core. Documentarlo en el
onboarding para que no se lea como falla.

**Estado alcanzado con S3.1-S3.3 corregidos:** 435/480 migraciones multi-tenant,
331 tablas, 10 schemas, seeds 7/7 + testdata, build 6/6, API bootea y `auth-mt/login`
devuelve JWT (`superoot` / `superadmin`).

---

## Addendum — `AUD-ODS-01`: el ODS tiene un hueco en `kdc2` y nadie lo estaba mirando (2026-09-25)

**Severidad: 🔴 crítico para lo que deriva del ODS.** Salió de revisar `/finanzas/egresos` (GX.19)
y **no es un problema de esa pantalla** — de hecho es al revés: esa pantalla es la única que NO
sufre el hueco, porque su importer lee las réplicas por sucursal y no el ODS.

### Lo medido

Se reprodujo contra `kepler_ods.kdc2YYMM` el predicado exacto de `import-expenses-polizas.js`
(`c4='C'` + cuentas 511/6xx/150/702-764 + `c5<>0`) y se cruzó por llave
`(sucursal, doc_tipo, folio, línea)` contra `analytics.expense_entries`:

| mes | renglones que el ODS NO tiene | importe |
|---|---|---|
| 2026-04 … 2026-07 | 0 | $0.00 |
| **2026-08** | **20** | **$203,162.31** |
| **2026-09** | **76** | **$2,271,435.75** |

Las de agosto están fechadas del **4 al 18**, todas sucursal `00`, y son gasto normal
(COMERCIALIZADORA SARAMEL $161,895.73, arrendamiento vehicular, mantenimiento del local,
combustibles). **Sus folios no existen en el ODS en absoluto** — no es que estén con otra línea:
`SELECT count(*) … WHERE folio = …` da **0**.

### Por qué NO es rezago de la corrida

El bloque `(sucursal 00, agosto)` de `expense_entries` se reescribió **entero** el 2026-09-25 a las
03:34 desde la réplica (el merge es un block-diff por sucursal×mes: `min(computed_at) =
max(computed_at) = 2026-09-25 03:34:28`). O sea que esos renglones **están hoy en la réplica** y
**no están en el ODS**, con `kdc2*` en el carril caliente (`ods-live-hot`, `--watch=15`, carril
hash). Septiembre puede ser en parte actividad del día; agosto no.

### A quién le pega

A todo lo que deriva del ODS para gasto, que es cada vez más cosas:

- `analytics.expense_documents` — **la vista que usa el drill de la propia pantalla de egresos**
  (`/finanzas/egresos/detalle`).
- `analytics.bank_postings` (matview `derive-no-copy`, mig `20260903130000`).
- Las tools de Maat que leen el gasto contable.

### Consecuencia para la regla ⭐ del proyecto

La regla dice «cero importers, todo del ODS». Para este dataset **todavía no se puede**: hoy el ODS
está **menos completo** que la réplica, y migrar `expense_entries` a una vista sobre `kepler_ods`
haría desaparecer $203k de agosto y $2.27M de septiembre de la pantalla. Se declara y se espera:
primero el hueco, después el retiro del importer.

### Qué falta (no hecho en GX.19 — es de ingesta, no de la pantalla)

1. Encontrar por qué el carril hash de `kdc2*` no trae esos renglones. Hipótesis no verificada: el
   hash relee y compara por tabla, y `kdc22608` deja de mirarse —o se pagina y nunca termina—
   cuando septiembre pasa a ser el mes vivo; eso explicaría que el hueco arranque justo en agosto
   y crezca.
2. Un candado que lo mida solo: comparar por llave `expense_entries` vs `kepler_ods.kdc2*` del mes
   y **declarar** la diferencia. Hoy nadie la mira, y por eso llevaba al menos un mes creciendo.

---

## Addendum — `AUD-DAT.21`: `/comercial/ventas-por-ruta` publica $3.08 M de venta que no existe (2026-09-29)

**Estado: ABIERTO — documentado, no corregido.** Decisión del usuario el 2026-09-29: sólo documentarlo
por ahora. El candado `database/tests/test-newdb-ventas-detalle-parity.js` queda **en rojo** en su
bloque 4 a propósito: el defecto es del dato, no del candado.

### Lo medido

Las rutas `WIN-321` y `WIN-322` están colgadas de **dos almacenes que son el mismo lugar**, con venta
idéntica al centavo, y `salesByRoute` (el camino por default de la pantalla) agrupa por almacén, así
que **suma las dos**:

```
WIN-321 → 07     "Morelia Madero"               $1,604,419.17
WIN-321 → MD-32  "Almacén Morelia Madero (32)"  $1,604,419.17
```

### Es residuo, no un segundo flujo real

La marca de escritura lo separa sin ambigüedad:

| almacén | filas | última escritura |
|---|---|---|
| `07` (código Kepler) | 13 | **2026-09-22 07:51** — viva |
| `MD-32` (código Wincaja) | 13 | **2026-09-10 06:59** — congelada |

Entre el 10 y el 22 de septiembre el importer `import-sales-by-route-monthly.js` cambió el mapeo
ruta→almacén del código Wincaja al de Kepler y **nunca borró las filas viejas**: hace UPSERT, no
reemplazo. Las 13 filas de `MD-32` ya no se escriben y nadie las va a actualizar nunca.

### El monto

Venta fantasma publicada en 2026, por mes: enero $580,431 · febrero $611,300 · marzo $558,638 ·
abril $557,156 · mayo $543,138 · junio $222,342 · julio $6,845. **Total $3,079,850.80.**
Se apaga sola a partir de agosto porque esas dos rutas dejaron de vender.

### Hallazgo vecino, del mismo addendum (esto NO es defecto, es una base distinta)

`analytics.sales_by_route_monthly` guarda el **importe crudo**, y medido contra la matvista diaria se
cumple la identidad `mensual == venta(push) + subtotal(wincaja)`. O sea que la misma columna trae el
monto **con** impuesto para lo que viene de Kepler y **sin** impuesto para lo que viene de Wincaja.
No es un error de nadie, pero **mezcla dos bases**: la tendencia mes contra mes de esa pantalla queda
distorsionada justo a través del cutover Wincaja→Kepler, que es el período que más se mira.
En un mes 100 % Kepler (2026-09) las dos pantallas coinciden **ruta por ruta, al centavo**.

### Cómo se arregla cuando se decida

Cualquiera de las tres, en este orden de preferencia:

1. `DELETE` de las 13 filas cuyo almacén ya no se escribe, en ventana nocturna, con respaldo previo.
   Es la única que deja la tabla correcta **para todos los consumidores**, no sólo para esta pantalla.
2. Que el importer **borre el mes que reescribe** en vez de sólo hacer UPSERT — arregla la causa,
   pero el residuo viejo sigue hasta que corra.
3. Deduplicar en la consulta tomando la fila más reciente por `(mes, ruta)` — arregla la pantalla hoy
   y deja la tabla sucia para el resto.

---

## Addendum — `AUD-DAT.22`: el motor de `/almacen/movimientos` publica cifras que no comprobó (2026-10-28)

**Estado: ABIERTO — planeado en la fase MX, no corregido.** Auditoría del motor (revisión del código +
medición en prod, solo lectura) pedida por Edgar antes de usarlo como filtro de auditoría.

- **El lente físico (piezas) es sólido:** 99.5 % de las recepciones pareadas cuadra por SKU (2,199 de 2,209, 90 d).
- **Los lentes de dinero y la exportación no lo son.** Confirmados con dato:
  - Pólizas 515 descartadas por regex sobre la referencia: **$35.9 M de entradas desde jul-2026** (21 %).
  - El pareo de pólizas por importe ±2 % no supera su control negativo (96.1 % placebo vs 98.7 % real).
  - Excel con KPIs de las primeras 500 filas (más de 500 problemas por mes desde ago).
  - Conteo de documentos −54 % (`COUNT(DISTINCT folio)`).
  - «Vacío = cuadra» en los veredictos.
  - Importes vacíos sumados sin aviso (38 renglones; 8 vacíos en los dos lados).
  - «En tránsito» que no envejece: 234 docs a almacén con más de 45 d, $3.56 M.
  - ~~Comparación por suma y no por SKU: 4 docs.~~ **Corregido 2026-10-28: 0 casos.** Eran renglones sin `product_id` en los dos lados; por SKU cuadran. Queda como riesgo, cubierto en MX.1.1 con una firma de productos.

Detalle, consultas y plan por capas: [`FASES/FASE_MX_MOVIMIENTOS_POR_EXCEPCION.md`](FASES/FASE_MX_MOVIMIENTOS_POR_EXCEPCION.md) §1.

---

## Addendum — `AUD-DAT.23`: traspasos entre sucursales asentados como «Ventas vecinal» (2026-10-28)

**Estado: ABIERTO — documentado, no corregido. Dueño: Contabilidad.** Salió de MX.0.3 (emparejar las
pólizas de la cuenta 515 por documento).

- **Lo medido (jul–sep 2026, solo lectura):**
  - Se partió de las entradas 515-001 de traspasos que sí tienen recepción (`UA5001`).
  - Se siguió la cadena recepción → embarque → póliza del embarque (`UD4102`).
  - ⚠️ **Cifras CORREGIDAS el mismo día** (MX.1.6). La primera versión decía 379 docs / $19.6 M en 401-003, 323 en 515-002 y «287 en 116»: el pareo elegía al azar entre dos líneas del MISMO asiento con el mismo importe. Cada póliza `UD4102` es **116 (inventario) + exactamente una contrapartida**; «116» nunca fue una alternativa. Re-correr el mismo script no lo detectó (un árbitro-espejo).
  - Contrapartida real del embarque (987 de 992 entradas con cadena; dos corridas idénticas): **401-003 «Ventas vecinal»: 452 docs, $23.0 M** · **otras cuentas 401 (ventas): 110 docs, $9.9 M** · **515-002 «Traspaso salida» (lo correcto): 425 docs, $23.4 M**.
  - **Más de la mitad de los traspasos entre sucursales con recepción ($32.9 M de $56.3 M) quedó contabilizada como VENTA.**
  - La cadena se verificó con una prueba falsa: emparejando con el folio siguiente (`parent_folio+1`) sólo coinciden 3 de 992; con el folio real, 971.
- **Por qué importa:**
  - $32.9 M de «venta» (401-003 y otras 401) que en realidad es mercancía movida entre sucursales infla la venta.
  - Y deja el mayor 515 «descuadrado» por construcción: el puente nunca puede netear $0 si una pata vive en otra cuenta.
- **No medido:** octubre; y si 401-003 también recibe ventas vecinales legítimas en el mismo periodo (la cifra de arriba es sólo la parte que se pudo ligar a una recepción).
- Detalle y scripts: [`FASES/FASE_MX_MOVIMIENTOS_POR_EXCEPCION.md`](FASES/FASE_MX_MOVIMIENTOS_POR_EXCEPCION.md), MX.0.3.

---

## Addendum — `AUD-DAT.24`: pólizas manuales del CEDIS en la cuenta 515 sin documento (2026-10-28)

**Estado: ABIERTO — documentado, no corregido. Dueño: Contabilidad.**

- **Lo medido (jul–sep 2026):**
  - El CEDIS (`00`) asienta en la 515 pólizas **manuales**: `tipo_pol='0000'`, `folio='S/F'`, sin documento que las genere.
  - **1,489 renglones de entrada por $87.7 M** y **1,608 de salida por $95.0 M**.
  - En **$30.8 M** de esas entradas, ni la referencia libre identifica a qué sucursal corresponden.
  - El patrón más común es `C#####` (340 renglones, $28.6 M).
- **Hipótesis refutada:** que `C#####` fuera el consecutivo de un movimiento de Wincaja (tiendas 30/32/50). Ningún caso cuadra por importe, igual que la prueba falsa.
- **Por qué importa:** estos asientos no se pueden conciliar contra un traspaso físico. El cuadre de traspasos de `/almacen/movimientos` los tiene que publicar **aparte**, como «sin documento», no mezclados con lo que sí se emparejó.
- **No medido:** de qué documento externo salen; probablemente del CEDIS en Access (fase CA), sin verificar.

---

## Addendum — `AUD-DAT.25`: el «Capital inmovilizado» del motor de margen es consumo anual, no inventario (2026-10-30)

**Estado: CORREGIDO EN PROD (datos) — migración `20261030093024_price_action_saldo_es_existencia.js` aplicada el 2026-10-30 (batch 1062, 8.1 s): el saldo de `liberar_capital` publica $34,964,921 contra $71,658,878 del inventario entero, y la certeza de aterrizar es `efecto_no_medido`. La API y la pantalla nuevas (`[PR.V10]`–`[PR.V12]`, en `ci-green`) se ven al soltar. Dueño: fase PR / MR (motor de margen).**

- **Qué publica la pantalla:** `/comercial/precios/motor` presenta una tarjeta «Capital inmovilizado» con el texto *«Es un saldo, no un flujo»*. Además, cada renglón de `liberar_capital` en la cola dice «$X · saldo».
- **Qué es en realidad:** `analytics.v_price_action.capital_inmovilizado_mxn` = `g2_valor_anual` = `v_abc_class.annual_value` = `avg_daily_units × 365 × costo_unitario`. Eso es el **costo de lo que se vende en un año**, o sea un flujo anualizado. No es el valor de lo que está parado en el almacén.
- **Lo medido (prod, sólo lectura, `mv_price_signals` calculada el 2026-10-29):**
  - Para las mismas 7,397 celdas, la cifra de la tarjeta es **2.3×** su existencia valuada al costo para VALUAR (`e3_existencia × analytics.mv_erp_unit_cost.costo_unitario`, VERDAD_ABSOLUTA §12).
  - Es **1.13× el inventario TOTAL de la empresa** valuado igual: más capital «inmovilizado» que inventario existente. Es imposible como saldo. (Una primera medición con el costo de reposición daba 2.4× y 1.17×; las dos fuentes de costo difieren 3 % en el universo.)
  - ⚠️ El árbitro del valor del inventario, `v_erp_stock_truth`, **no se pudo usar para cruzar**: una consulta sobre ella pasó de 240 s y se canceló por `statement_timeout`. El cruce quedó contra el costo canónico, no contra el árbitro.
  - Un renglón concreto: SKU 63018 en la plaza 01 muestra 5.5× su existencia valuada.
  - Control de unidad: en 21,369 celdas, precio/costo nunca cae bajo 0.5 ni pasa de 3. La existencia y el costo están en la misma unidad, así que la razón no viene de mezclar pieza y caja.
- **Cómo pasó:** `[PR.L1.1]` (`20260930230100_price_action_unidades.js`) detectó que `g2_valor_anual` no era flujo de 30 días. Lo sacó de `monto_en_juego_mxn` y lo rebautizó «SALDO de inventario» en una columna propia. Arregló el orden de la cola, pero el nombre nuevo tampoco describe lo que la columna contiene.
- **Efecto colateral:** ninguna celda de `liberar_capital` tiene `monto_en_juego_mxn`. Por eso, al filtrar la cola por esa acción, el `ORDER BY abs(monto_en_juego_mxn) DESC NULLS LAST` no ordena nada. Salen 200 de 7,397 celdas sin orden estable, bajo el título «Cola priorizada por dinero».
- **Cómo se corrigió (`[PR.V10]`):** el saldo es la existencia valuada, `e3_existencia × mv_erp_unit_cost.costo_unitario`. La migración frena si el saldo pasa del inventario entero (prueba negativa ejercida con el número viejo: frenó). La pantalla lo rotula «Inventario en sobrestock» y dice que es la existencia ENTERA, no el excedente. La cola ordena esa acción por el saldo.
- **Lo que sigue abierto:** lo «inmovilizado» de verdad es sólo el excedente sobre una cobertura objetivo, y esa regla nadie la ha firmado.
- **No medido:** la cobertura objetivo por clase ABC, que haría falta para separar el excedente del inventario sano. Tampoco se arbitró `e3_existencia` (sale de `analytics.inventory_health`) contra `v_erp_stock_on_hand`.

---

## Addendum — `AUD-DAT.26`: el arqueo ciego de tienda cuelga los conteos de un turno viejo (2026-10-30)

**Estado: ABIERTO.** Lo encontró `[CSU.16]`. Cortes/Sucursales ya no lo arrastra, porque liga por la hora de captura (`ligarPorCaptura`, `platform-core/caja`). `/tienda/arqueo` sigue igual.

- **Qué pasa:** `reconciliation.blind_counts.cash_cut_folio` (y su `business_date`, que copia la fecha de ese turno) apunta a un turno de Kepler que no estaba abierto cuando se capturó el conteo.
- **Lo medido (prod, sólo lectura):**
  - De 639 retiros y cierres con folio desde septiembre, **316 (49 %)** se capturaron más de un día después del turno al que apuntan: Padre Hidalgo 206 de 343, 8 Esquinas 62 de 99, La Piedad Abastos 30 de 123.
  - Sus retiros cuadran con lo retirado (`c48`) del turno al que apuntan en **1 de 82** grupos. Con un turno del día de la captura cuadran en **44**.
  - Caso: Padre Hidalgo Caja 1. Los retiros del 24-oct suman $64,600 y apuntan al turno 111, del 17-oct, que retiró $52,600. El turno 118 de ese día retiró $64,600.
  - En 8 Esquinas hay folios de agosto (245 y 248) usados en octubre, con la caja también equivocada.
- **Dónde hace daño hoy:** «Sucursales y sus cajas» (`cajasDelDia` + `ligarConteos`) lee los conteos por `business_date` y los liga por ese folio. El cuadre de cada turno suma conteos de otro día: el turno 103 de Padre Hidalgo, del 12-oct y con $0 retirados, carga $128,600 de retiros contados entre el 15 y el 19.
- **Hallazgo vecino:** el cierre declara `creditos` y `cheques` en `medios`, y `cuadreTurno` no los suma. Cajón + retiros + créditos + cheques = `c15` al peso en 16 de 25 cierres. Sin ellos, el arqueo de tienda publica como faltante justo ese importe.
- **No medido:** la causa en la pantalla de captura. Puede ser que ofrezca primero el turno pendiente más viejo, o que en algún momento haya leído una réplica atrasada.

---

## Addendum — `AUD-DAT.27`: el costo «PROMEDIO del ERP» de Existencia es el de la ÚLTIMA ENTRADA (2026-11-06)

**Estado: ABIERTO — item `[EX.H0b]` en el tracker. No cambia ninguna cifra; cambia lo que la pantalla y la documentación AFIRMAN.** Lo encontró la medición de «Consulta históricos» (`[EX.H0]`), con verificación adversarial por dos métodos.

- **Qué se afirma:** la pantalla Existencia dice valuar a «costo PROMEDIO del ERP» (`valuacionTexto`, `metodo_valuacion = 'erp_promedio_ponderado_historico'`); el comentario KX de `existencia.service.ts`, el de `20260908190000_v_kepler_unit_cost.js`, VERDAD_ABSOLUTA §3.4/§9.4 y ERP_KEPLER §2.1 dicen que `kdik.c16 = c8/c5`, un promedio ponderado.
- **Qué es:** el costo unitario de la **última entrada** (compra, traspaso o ajuste). En el subconjunto donde las dos hipótesis difieren, `c16` casa con la última entrada en ≈ 99 % (Yurécuaro, Dámaso, Morelia Abastos, Padre Hidalgo, CEDIS) y con `c8/c5` en 0.0–0.3 %; `c16 = c8/c5` sólo en 64 % de todas las filas (las de una sola entrada). `kepler-costos.contract.ts` y la mig `20261015115146` ya lo decían bien.
- **El promedio de verdad:** el que Kepler usa para costear cada salida es valor/existencia de `kdik`, `(c7+c8−c9)/(c4+c5−c6)` (salidas a ese costo en 98–99 %). Mapa de `kdik` por almacén: `c4`/`c7` iniciales (0 en el 100 %), `c5`/`c8` entradas acumuladas, `c6`/`c9` **salidas** acumuladas — ERP_KEPLER l.110 los da como existencia y valor, y eso también está mal.

---

## Addendum — `AUD-DAT.28`: el importer del kardex guarda el NÚMERO DE RENGLÓN como unidades (2026-11-06)

**Estado: ABIERTO, sin dueño asignado.** Lateral a `[EX.H0]`; no se tocó.

- **Qué pasa:** `database/importers/kepler/import-kardex.js` (líneas 77 y 98) lee `c9::numeric AS unidades`, y `c9` de `kdij` es el número de renglón (ERP_KEPLER §3.x); la cantidad es `c11`.
- **Lo medido (prod, sólo lectura, Canindo desde 2026-10-01):** `analytics.stock_ledger.unidades = Σc9` en 52 de 52 filas emparejadas, y `= Σc11` sólo en 2 (donde coinciden por casualidad).
- **No medido:** qué pantallas o cálculos consumen esas unidades. Leen `stock_ledger` `libs/reconciliation` (`movement-reconcile.service.ts`, `reconciliation-query.service.ts`) y la foto de inventario (sólo para su comentario histórico). Además es un importer: lo canónico sería derivarlo del ODS (regla principal).

---

## Addendum — `AUD-DAT.29`: prod tiene `catalog.products.articulo` y ninguna migración la crea (2026-11-08)

**Estado: ABIERTO, sin dueño asignado.** Lateral a `[DN.8]`; la prueba lo rodea, no lo arregla.

- **Qué pasa:** el resolvedor de existencia y la tarificación del legado (`stock-state.ts`, `skusDeKepler`; `[MCP.3.16]`, `[VEX.3]`) leen `catalog.products.articulo` para el gemelo del legado. Prod la tiene (`varchar(20)`, nula; llegó con la importación de Railway, `database/scripts/local-import-from-railway.sql`), pero ninguna migración de `migrations-newdb` la crea, y `dev-bootstrap-empty-db.js` moldea desde la foto de prod las TABLAS que faltan, no las columnas.
- **Lo medido (2026-11-08):** en prod (`system_identifier` 7688376744939610156, sólo lectura) la columna existe y 4,580 de 14,944 productos la llenan. En el job `pruebas-db` del CI sobre `main` 3a6988e11, `test-newdb-existencia-vendedor.js` aborta en su siembra («column "articulo" of relation "products" does not exist»: 0 ✓ · 1 ✗); en el PR #518 la suite nueva de DN se cortaba en su sección [3] por la misma columna.
- **Rodeo (PR #518):** `database/tests/_lib/columnas-de-prod.js` la agrega DENTRO de la transacción de la prueba, con el tipo de la foto de prod, y lo declara en la salida. **No es el arreglo.**
- **Arreglo de fondo, sin hacer:** una migración que la cree con `hasColumn` (en prod no hace nada) para que toda base nueva —la del CI y las de desarrollo— tenga la forma de prod. **No medido:** si otras columnas de prod están en la misma situación (comparar la foto de prod contra una base recién armada lo diría).

---

## Addendum — `AUD-DAT.30`: la prueba de controles del Calendario de Pagos choca con su semilla según la fecha UTC del runner (2026-11-08)

**Estado: ABIERTO, sin dueño asignado.** Ajeno a DN; lo encontró el CI del PR #518.

- **Qué pasa:** `database/seeds-newdb/08_mega_dulces_payment_calendar_demo.js` crea lotes de pago en días relativos a HOY (sin proveedores activos: hoy −9, −5, −1, +3, +10, +22 y +35) y `test-newdb-payment-calendar-controls.js` inserta lotes en fechas FIJAS (2026-12-01, -02, -03 y -05), con llave única (tenant, fecha). El job `pruebas-db` no fija `TZ`: «hoy» es la fecha UTC del runner.
- **Lo medido:** el 2026-11-09 UTC, hoy + 22 = 2026-12-01 y la suite falla con `duplicate key … payment_calendar_lots_tenant_id_lot_date_key` — en las corridas del PR #518 y en `main` 3a6988e11 relanzado ese día (control). El 2026-11-08 UTC, la misma `main` pasó 31 ✓. Vuelve a pasar el día que ninguna fecha fija cae en hoy + un desplazamiento de la semilla.
- **Arreglo, sin hacer:** que la prueba no dependa de fechas libres (borrar antes de insertar, como `test-newdb-pgp76-orden-del-dia.js`, o fechas que la semilla no alcanza), o que la semilla no use fechas que las pruebas fijan.

---

## Addendum — `AUD-DAT.31`: el resolvedor de costo no sale todo del ODS (2026-11-12)

**Estado: ABIERTO. Decisión de Edgar** («todo, absolutamente todo debe salir del ODS», 2026-11-12).
Lo encontró `[CE.1.7]` al barrer las fuentes de «Por vencer».

- **Qué pasa:** `analytics.v_erp_unit_cost` (el costo de ~9 servicios y de `mv_erp_unit_cost`) tiene tres
  fuentes y sólo una es el ODS. Medido en prod, sólo lectura, sobre sus 250,338 celdas:
  | fuente | celdas | de dónde sale |
  |---|---:|---|
  | `kepler_kdik` | 35,366 | `kepler_ods.kdik` — **ODS** |
  | `wincaja_costo_promedio` | 69,424 | `wincaja.existencias`, copia importada, **último `imported_at` 2026-09-29** (44 días) |
  | `catalogo_*` | 106,186 | `catalog.products.cost_base`, escrito por importers (`repoint-catalog-cost`, `import-catalog-bulk`…) |
  | `sin_costo` | 39,362 | declarado |
- **Dónde pesa:** en las celdas con existencia (`commercial.stock`, sólo almacenes Kepler) el 99.5 % del valor
  ($65.3 M de $65.6 M) ya es `kdik`; el catálogo cubre 324 celdas (~$312 mil). Lo de Wincaja pesa donde se
  usa el costo sin existencia: rentabilidad y demás lectores de `mv_erp_unit_cost`.
- **Lo que el ODS NO tiene hoy:** la réplica de Wincaja (`wincaja_h00…h54`) trae sólo `Clientes`,
  `MaestroMovAlmacen` y `DetallesMovAlmacen`: ni existencia ni costo promedio. Para Kepler sí hay un
  respaldo del ODS en vez del catálogo: el costo estándar de la ficha (`analytics.v_kepler_standard_cost`,
  fase CE de costo estándar), cuya cobertura sobre esas celdas NO se ha medido.
- **Lo mismo en existencia:** la rama Wincaja de `analytics.v_erp_stock_on_hand` lee la misma copia
  (`wincaja.v_stock`).
- **Decisiones que faltan (de Edgar):** (1) Wincaja — replicar su existencia/costo al ODS o declarar esas
  celdas `sin_costo` (los números de rentabilidad Wincaja cambian); (2) Kepler sin `kdik` — sustituir el
  catálogo por el costo estándar de la ficha (cambia ~104 mil celdas; exige medición antes/después).
- **RESUELTAS las dos en código — `[AUD-DAT.31.2]` 🧪 (2026-11-12, mig `20261112165701`, sin aplicar):**
  - **(1) Wincaja ya no existe** (Edgar, 2026-11-12). Medido: sus únicos almacenes propios son los 7 `RUTA-*`;
    `wincaja.existencias` no se importa desde el 2026-09-29; la existencia del ODS no trae ni un renglón de
    Wincaja; `commercial.stock` y `stock_lots`, 0 renglones ahí. Sale del resolvedor (79,653 celdas) y de
    Reabasto (`costUnit`). Lo único que aún los nombra: `analytics.replenishment_plan`, 4,315 renglones de
    rutas, que quedan sin costo — **deuda:** el plan sigue generando renglones de almacenes muertos.
  - **(2) Kepler sin `kdik`:** la ficha de ESA sucursal (`kdii.c77`, procedencia `kepler_ficha`); sin
    ninguno, `sin_costo`. El catálogo ya no valúa nada (resolvedor y Existencia). Árbitro de la unidad:
    donde hay `kdik` y ficha (35,242 celdas), la ficha cae a ±10 % en 91 % (mediana 1.000). El $0.01 son
    promociones «= GRATIS» (lo dicen también `kdik` y el catálogo).
  - Ensayo en prod (pg_temp + ROLLBACK): 45,644 → `kepler_ficha`; 89,670 → `sin_costo` (58,438 son productos
    que no están en la ficha de esa sucursal, existencia 0); `kdik` y las columnas del testigo, mismo md5 en
    las 170,685 de Kepler; inventario valuado $70,759,508 → $70,755,047; por celda = vista (3,000).
    ⛔ Quitar la CTE de Wincaja hizo que el planificador eligiera un merge join (1.3 s → **40 s**); `kc`
    pasó a empatar por (sucursal, código) como la ficha: **0.6–1.0 s** (hoy 1.1–1.7 s).
  - Deuda a la vista: `celdas_costo_invertido` de Existencia ya no puede ser > 0; y
    `analytics.v_erp_stock_on_hand` conserva su rama Wincaja (hoy vacía).

---


1. Cada finding tiene un código (`1.1`, `2.3`, etc.). Cuando se arregla, agregar fecha en `03_LOG_REVISIONES.md` con referencia al código.
2. El plan correctivo (Sprint A.0bis) está reflejado como tareas en `01_TRACKER_PROGRESO.md`.
3. Cualquier finding rechazado/diferido debe quedar documentado con razón en este archivo (sección "deuda aceptada").
4. Al cerrar Sprint A.0bis, este archivo se marca como `# AUDITORIA_BASE_INICIAL.md (cerrado)` y se genera nuevo `AUDITORIA_BASE_POST_FIX.md` si se quiere verificar.

## Addendum — `AUD-UI.1`: en el celular, toda tabla de PrimeNG esconde columnas sin decirlo (2026-11-18)

**Estado: CORREGIDO en código (2026-11-18), sin soltar.** Primero para las tablas `.dt-stack` (`[GP.RF.12]`)
y después para las demás: el bloque ya no esconde ni corta, la tabla se desplaza a lo ancho con la última
columna fija, letra mínima 12 px (medido en `e2e/reestructura/tabla-celular.e2e.ts`, auditoría de GP §5c.9
bloque 5). Pendiente de diseño, no de defecto: las tablas de REGISTROS lucen mejor como `.dt-stack`.
Lo encontró la auditoría de interfaces de la Fase GP (§5c.9) al medir la letra del Tablero en un
celular.

- **Qué pasa:** `apps/view/src/styles.css`, bloque «Mobile table optimizations», aplica con `!important`
  a TODA `.p-datatable`:
  - bajo 768 px: letra de 12 px, sin salto de línea y cortada con «…», y esconde de la columna 6 en
    adelante (salvo la última);
  - bajo 480 px: letra de 11.2 px y esconde de la columna 4 en adelante (salvo la última).
  - Ningún aviso dice que faltan columnas.
- **Medido en el Tablero a 390 px:** 15 de 35 celdas ocultas (Cliente, Renglones y Etapa); a 700 px,
  Etapa.
- **Lo que se corrigió:** el bloque ya no aplica a las tablas `.dt-stack` ([UIM.1],
  `libs/ui-web/src/dense-table.css`). Esas tablas, 116 archivos, apilan cada renglón con TODOS sus
  campos, y el bloque les ganaba por el `!important`. En el Tablero quedan 35 de 35 celdas a la vista,
  en 14 px, sin cortes y sin desbordar.
- **Lo que sigue abierto:** las tablas que no optaron por `.dt-stack` siguen escondiendo columnas en el
  celular. Arreglarlo es pasar cada una a `.dt-stack` o declarar qué falta. No se tocó a ciegas: cambia
  lo que se ve en cada pantalla de la Suite en el teléfono.

---

## Addendum — `AUD-DAT.32`: 23 promotoras tienen una marca sin productos de Kepler, y Caducidades les rechaza su producto real (2026-11-21)

**Estado: CASI CERRADO — 21 de 23 cuentas destrabadas en prod el 2026-11-23** (puntos 1 y 2, hechos; queda el 3 y las
2 cuentas ambiguas). Lo encontró la revisión de dos fotos de tienda del 20-nov que
reportaban «al escanear, la Suite captura otro producto».

> **Aplicado en prod el 2026-11-23, con autorización de Edgar** («envíalo a producción ya»): a cada una de las
> **21** cuentas de las 10 marcas sin ambigüedad se le **AGREGÓ** la marca de Kepler confirmada —no se quitó la
> corta, para que no desaparezca nada que ya veían—. `INSERT 0 21` en `commercial.promoter_brands`
> (79 → 100 filas), `created_by = superoot` porque lo aplicó la operación con la autorización del PM, no una
> persona desde la pantalla.
>
> **Verificado después, en prod:** las 21 cuentas quedaron con 2 marcas y **exactamente una con productos con
> clave de Kepler**. El caso canónico de la foto, el SKU **`83368`** («CONSERVAS LA COSTEÑA (TOTTIS)»),
> **ya está dentro del alcance** de las cuentas de Totis. El alcance se lee de la tabla **en cada petición**
> (`brandIdsOf`), no del JWT: **no hace falta que vuelvan a entrar**.
>
> ⚠️ **`MARS` y `SNAKY` quedaron intactas a propósito** (1 marca cada una), por lo que dice la nota de abajo.
> ⛔ **NO MEDIDO:** el recorrido de punta a punta con la sesión de una promotora real. Lo comprobado es la regla
> de alcance replicada en SQL, no la pantalla escaneando.

- **Qué pasa:** el alcance de una promotora sale de `commercial.promoter_brands` → `public.brands`. 12 de
  esas marcas son nombres cortos (DELICIAS, TOTIS, HERSHEYS, WINIS, ARCOR, PIGUI, JOVY, SNAKY, GUSTINOS,
  HUBIN, MARS, NUTRESA). Sus productos se dieron de alta entre el 27 y el 29 de mayo **sin `sku` de Kepler**,
  y Kepler pone el producto real bajo la marca del proveedor. En Caducidades
  (`commercial-expiry-reviews.service.ts`):
  - `resolveCode` identifica bien el código, pero filtra por la marca de la promotora: `out_of_scope` y
    «Ese código es de una marca que no llevas».
  - `searchProducts` filtra igual y sólo ofrece las copias sin `sku`. Lo capturado sobre ellas nunca alimenta
    FEFO, y la hoja dice «el sistema no tiene existencia sin fecha», que no es el motivo.
- **Lo medido (prod, sólo lectura, 2026-11-21):**
  - 23 de las 79 cuentas `promotor` con marca asignada apuntan a esas 12 marcas: 232 productos, **0 con `sku`**.
  - Esas 23 cuentas tienen **0 renglones** de caducidad vivos en toda su historia.
  - Caso Totis: `83368` es la clave de Kepler de TOTIS PAPITAS HOT CHILI 90 GR (EAN `7500366003910`) en las 9
    sucursales, bajo «CONSERVAS LA COSTEÑA (TOTTIS)»; las cuentas de Totis tienen «TOTIS» (9 productos sin `sku`).
  - Caso ASTRIDIX: se capturó sobre la copia «ASTRIDIX» (sin `sku`, marca DELICIAS); el producto de Kepler es `28099`
    («DULCES LAS DELICIAS SA DE CV»). El renglón ya no existe: falta el folio `CAD-05-2026-00003`, pedido el
    20-nov a las 11:55. **Inferido**: no hay bitácora de borrados.
  - En todo el catálogo hay 1,144 productos vivos sin `sku` (altas del 2026-05-27 al 2026-06-19).
- **Equivalencias candidatas.** Cada producto sin `sku` se buscó por sus dos primeras palabras entre los
  productos con `sku`; se descartan PRODUCTOS VARIOS y PROMOCIONES, que son combos:

  | Marca corta | Cuentas | Productos (con coincidencia) | Marca de Kepler candidata (votos) |
  |---|---:|---:|---|
  | ARCOR | 2 | 20 (17) | UNIDAL MEXICO SA DE CV (17) |
  | DELICIAS | 4 | 45 (37) | DULCES LAS DELICIAS SA DE CV (36) |
  | GUSTINOS | 1 | 6 (6) | COMERCIALIZADORA SARAMEL SA DE CV (6) |
  | HERSHEYS | 3 | 25 (22) | HERSHEY MEXICO SA DE CV (21) |
  | HUBIN | 1 | 38 (35) | GAMAHUBIN SA DE CV (35) |
  | JOVY | 1 | 11 (11) | PROCESADORA DE ALIMENTOS CALE (11) |
  | MARS | 1 | 31 (28) | EFFEM MEXICO INC. Y COMPAÑÍAS EN N.C DE CV (28) ⚠️ |
  | NUTRESA | 1 | 18 (18) | TRESMONTES LUCHETTI (NUTRESA) (18) |
  | PIGUI | 2 | 6 (6) | ALCARRUZZ S DE RL DE CV (6) |
  | SNAKY | 1 | 1 (1) | BOTANAS Y DERIVADOS BYDSA (1) ⚠️ |
  | TOTIS | 3 | 9 (9) | CONSERVAS LA COSTEÑA (TOTTIS) (9) |
  | WINIS | 3 | 22 (22) | THE KLASS COMPANY S.A. DE C.V. (19) |

  ⚠️ EFFEM también trae Turín y Snickers, que ya cubre otra promotora: asignarla entera abre de más. SNAKY
  tiene un solo voto, y BYDSA ya tiene su propia promotora.
- **No es Kepler:** en los dos casos el código resolvió al producto correcto; lo que no casa es la marca
  asignada en la Suite.
- **Cómo se arregla cuando se decida:**
  1. ✅ **Hecho en prod el 2026-11-23** para las **10 marcas sin ambigüedad** (21 de 23 cuentas): se agregó la
     marca de Kepler confirmada en `commercial.promoter_brands`, sin quitar la corta. **Faltan `MARS` y `SNAKY`**,
     que siguen esperando una decisión de Edgar por la nota de arriba.
  2. ✅ **Hecho en el paso 4 de P2.9 (2026-11-21, en PR):** la hoja dice «este producto no tiene clave de Kepler»
     (`fefo_motivo = sin_clave_kepler`) en vez de «no hay existencia sin fecha». Probado contra Postgres real y en pantalla
     local con la API de la copia.
  3. Después del 1, no antes: sacar los productos sin `sku` de la búsqueda de Caducidades. Antes, estas
     promotoras se quedarían sin nada que elegir.
- **No medido:** cuántos códigos se rechazaron por alcance (`resolveCode` no deja rastro) y quién borró
  `CAD-05-2026-00003`.

---

## Addendum — `AUD-UI.6`: avisos de error que tiran el motivo del servidor y acciones ofrecidas sin mirar el alcance de escritura (2026-11-26)

**Estado: ABIERTO (cada dueño de pantalla).** Lo encontró `[RE.89]` al seguir un «Error al validar» en prod.

- **Qué pasa:** (1) un `error: () => toast.add({ summary: 'Error al …' })` sin `detail` tira el motivo que manda el
  servidor; un 403 de alcance, un «ya está validada» y «otra persona ya decidió» se ven iguales. (2) Una acción se
  ofrece con sólo el PERMISO, aunque el servidor también exige escribir en la sucursal (`exigirAlcance` /
  `assertCanWrite`): a quien ve y no escribe (`direccion`, `[ID.17]`) se le ofrece un botón que siempre falla.
- **Cuánto:** `finanzas-cobranza.component.ts` tiene el mismo par mudo de validar y rechazar (líneas ~1117 y ~1127),
  copiado de Revisión de facturas. El barrido de (2) en las demás pantallas **NO se hizo**: NO MEDIDO.
- **Arreglado:** Revisión de facturas (`[RE.89]`), con `puedeEscribirEn()` en `DataScopeService` como primitivo
  compartido (el mismo criterio que `ScopeService.canWrite`).
- **Arreglo, sin hacer:** en cada pantalla, `detail: e?.error?.message || 'Intenta de nuevo.'` y el botón condicionado
  a `puedeEscribirEn(alcance, sucursal) !== false`.

---

## Addendum — `AUD-UI.5`: en PrimeNG 22, `<button pButton label="…" icon="…">` sale vacío: 29 botones en 18 pantallas (2026-11-26)

**Estado: ABIERTO (cada dueño de pantalla).** Lo encontró la prueba visual de Citas (`[PQ.3.8]`, anexo C §10.19).

- **Qué pasa:** el directivo `pButton` de PrimeNG 22 ya no tiene las entradas `label` ni `icon` (sus tipos sólo
  traen `text`, `size`, `severity`, `iconOnly`…). El atributo se queda como HTML sin efecto: un botón que dependía de
  él no dice nada. Es la misma familia que `AUD-UI.2` (`styleClass` en `p-table`).
- **Cuánto:** un barrido de las plantillas de `apps/` (`<button pButton>` con `label=` o `icon=` y sin contenido)
  da **29 botones vacíos en 18 archivos** (24 en `view`, 5 en `vendor`): p. ej. «Reintentar» y «Quitar filtros» en
  Costo estándar, Costo neto y Cuadre de proveedor; «Generar» y «Enviar» en Análisis comercial; la ✕ de quitar
  transferencia en Pagos; las acciones de Rutas en el vendedor. Más 1 botón con texto que pierde su ícono.
- **Evidencia:** nivel A para `icon` (en Citas el botón medía 18×10 px, sin ícono, en el DOM); nivel B para `label`
  (los tipos de `primeng@22.1.4` no tienen la entrada). Las otras 18 pantallas **no se abrieron**: NO MEDIDO en vivo.
- **Por qué nadie lo vio:** `check:templates-types` no lo marca (es un atributo HTML válido) y `check:pantalla` no mide
  botones vacíos.
- **Arreglo, sin hacer:** el texto y el ícono DENTRO del botón (`<i class="pi …" aria-hidden="true"></i>`, `[iconOnly]`
  si es sólo ícono) o `<p-button label icon>`. Una compuerta que frene `pButton` con `label=`/`icon=` cerraría la puerta.
- **Arreglados:** los de Citas (`[PQ.3.8]`, en su pantalla nueva) y la ✕ de quitar transferencia en Pagos (`[PGP.190.2]`). Quedan **28 en 17 archivos**.
## Addendum — `AUD-CI.1`: el paso «Servicio real del corte» (job CGP-D.1) sale verde con pruebas en rojo (2026-11-24)

**Estado: ABIERTO. Dueño: Edgar (CI de Caja).** Lo encontró `[PQ.148]` al buscar dónde corría su prueba contra base real.

- **Qué pasa:** en `.github/workflows/ci.yml`, el paso corre `if ! npx vitest run … 2>&1 | tee servicio.log; then … exit 1`. Sin `shell: bash` explícito, GitHub Actions usa `bash -e {0}`, **sin `pipefail`**: el `if` lee el resultado de `tee` (siempre 0), no el de vitest.
- **Lo medido:** corrida 45495471825 de `main` (`70afdf3bf`, 2026-11-24): el paso imprime `Test Files 7 failed | 12 passed (19)` y `Tests 23 failed | 84 passed (107)`, y el job termina **success**. Una de las 7 es `aprender-alias.servicio-real.spec.ts` (`[RE.53]`): sus 3 pruebas fallan con `relation "commercial.supplier_item_aliases" does not exist`, porque `database/tests/caja/preparar-base-caja.js` no traía esa tabla, desde que la suite entró al job (2026-10-29).
- **Lo que hizo `[PQ.148]`:** el armador trae la tabla, la migración de PQ.148 y el `USAGE` de `commercial` para `app_runtime` (medido en prod: `has_schema_privilege` = true). Contra Postgres 18 local esa suite pasa 6/6 y sus negativas se ponen rojas. **No toca el `| tee`:** arreglarlo pone rojo el job con las otras 6 suites (20 pruebas), que son de Caja.
- **Arreglo, sin hacer:** `set -o pipefail` (o `shell: bash`) en ese paso, después de atender esas 20 pruebas para no frenar a todos con un rojo heredado. Los demás pasos del job ya leen `PIPESTATUS`.

---

## Addendum — `AUD-DAT.34`: la conciliación por renglón cruza dos productos con las mismas cajas y dice «Cuadra» (2026-11-25)

**Estado: ABIERTO (motor de Recepción, `[RE.53]`).** Lo encontró la prueba visual de `[PQ.148]`, al conciliar sin la historia una entrada real de la 01.

- **Qué pasa:** en el paso «Cantidad e importe» de `libs/finance/src/lib/goods-receipt-proofs/conciliar-renglones.ts`, dos renglones de la factura con el **mismo número de cajas** e importes a **2.6 %** uno del otro se emparejaron **al revés** con sus dos renglones de Kepler. La cantidad casa porque cada uno se convierte con el factor de caja del producto que le tocó (10 × 3 = 30 PAQ y 10 × 72 = 720 PZA, iguales a Kepler). El importe casa porque `PRICE_TOL` es 5 %. Los dos salen «Cuadra», con `qty_match` y `price_match` en `true`. Cada renglón tenía su pareja exacta al centavo.
- **Por qué importa:** «Cuadra» sobre un par cruzado afirma lo que no es. Si además pasara el umbral de `aprendibles`, el error se aprendería al dar la factura por buena. Ese umbral pide el nombre ≥ 50 %, y en este caso no lo pasó (medido con `aprendibles`: 12 aprendibles en esa entrada, ninguno de los dos).
- **Lo medido:** el motor con los datos de prod de esa entrada, sin la historia: 2 de 29 renglones cruzados, los 29 «Cuadra». Con `[PQ.148]` los 2 caen en su producto, porque la historia conoce el código de cada uno, y la entrada pasa de 12 a 26 equivalencias aprendibles.
- **Arreglo, sin hacer:** cuando dos asignaciones pasan las tolerancias, elegir la de **menor diferencia de importe** (o resolver el reparto global por costo), no la primera que pasa. Probarlo con este par como caso fijo.

---

## Addendum — `AUD-UI.2`: en PrimeNG 22, `styleClass` en `p-table` no hace nada: 302 de 524 tablas pierden sus clases (2026-11-25)

**Estado: ABIERTO. No se tocó a ciegas:** cambia cómo se ve cada una de esas pantallas. Lo encontró `[PQ.148]`, al pasar su tabla de conciliación a `.dt-stack`.

- **Qué pasa:** en PrimeNG 22.1.4 el componente `p-table` ya no declara la entrada `styleClass`: no aparece en `node_modules/primeng/types/primeng-table.d.ts`, y en `fesm2022/primeng-table.mjs` sólo la usa `p-scroller`. El host del componente ES el `.p-datatable`. Un `styleClass="…"` queda como atributo HTML suelto, sin clase. Las clases van en `class`.
- **Lo medido:**
  - En la vista, con `styleClass="dt-stack"` el `.p-datatable` de Entradas no trajo la clase. Con `class="… dt-stack"` sí, y el renglón se apiló.
  - En el repo hay **524 `<p-table>` en 254 archivos**. **302**, en **146 archivos**, pasan clases por `styleClass`. Entre ellas: `p-datatable-sm`, `surf-table`, `surf-table--frozen-first` y `dt-stack`.
  - **21** creen apilarse en el teléfono (`[UIM.1]`) y no lo hacen. Una es `almacen-existencia`, la pantalla para la que se creó `dense-table.css`.
  - Esas 21 tampoco escapan de la regla global de `styles.css` para tablas sin `.dt-stack` (`AUD-UI.1`): en el teléfono quedan con columna fija y desplazamiento lateral.
- **Por qué no lo vio nadie:** `check:tables` mide que exista `.dt-scope` y la palabra `dt-stack`, no que la clase llegue al DOM. Es una compuerta de presencia.
- **Avance (2026-12-05, `[UIM.8]`):** las **17** que declaraban `dt-stack` por `styleClass` lo pasan a `class` (16 archivos) y se apilan, medido con datos reales en cuatro perfiles. **`check:tables` ya rechaza `dt-stack` en el `styleClass` de un `<p-table>`** (rojo siempre, con su prueba negativa): sobre `origin/main` marca los 16 archivos; con el cambio, 0. Las demás clases de esas tablas siguen en `styleClass` (sin aplicarse): es la deuda de abajo, que cambia lo que se ve en escritorio y va aparte.
- **Arreglo, sin hacer:**
  - Pasar `styleClass` a `class` en `p-table` en los 146 archivos, con prueba visual de los tres perfiles en las pantallas que cambien.
  - Que `check:tables` rechace `styleClass` en `p-table`, con su prueba negativa.
- **Avance (2026-12-05, `[RE.97]`):** la lista principal de Revisión de facturas (`compras-entradas`) ya pasa sus clases por `class`. Medido ese día con una búsqueda del tag de apertura, sobre `origin/main` + ese cambio: **290 de 544** `p-table` siguen con `styleClass`, en **142** archivos; **17** declaran `dt-stack` por ahí y no se apilan.
## Addendum — `AUD-DAT.35`: «Por revisar» publica dos cifras distintas en la misma pantalla (2026-11-26)

**Estado: EN CÓDIGO (`[PQ.157]` C3, 2026-11-26, local sin soltar): la tarjeta dice «No cuadra el importe».** Lo encontró la prueba visual de `[PQ.157]` (nivel A, tres perfiles, base de prod en sólo lectura).

- **Qué pasa:** la bandeja dice **«Por revisar · 1,253»** y, debajo, la tarjeta del resumen dice **«Por revisar 979»**. Cuentan cosas distintas: la bandeja cuenta lo que el expediente manda a revisar (`conteosBandeja().por_cubo.revisar`); la tarjeta, las entradas recibidas cuyo importe no cuadra (`CUADRE_SQL = 'revisar' AND last_status = 'recibido'`, `goods-receipt-proofs.service.ts`). Las dos se llaman igual.
- **Por qué importa:** son 274 entradas de diferencia y nada dice cuál número manda. Pasa igual con «Cuadran 1,121» contra «Pasan solas · 739».
- **Arreglo, sin hacer:** un solo conteo por nombre. Si las dos preguntas sirven, dos nombres que digan qué cuenta cada uno. Va con la pantalla de `[PQ.157]` (anexo R §3e).

---

## Addendum — `AUD-UI.3`: el panel «Orden de entrada» de Revisión de facturas muestra la aplicación, y en el celular esconde el costo (2026-11-26)

**Estado: EN CÓDIGO (`[PQ.157]` C3, 2026-11-26, local sin soltar): el panel se llama «Aplicación», «Costo contra la OC» dice el folio de su orden de entrada y en el celular la tabla se apila con el costo. La lista lenta (12.6 s) sigue ABIERTA.** Lo encontró la prueba visual de `[PQ.157]`.

- **El rótulo:** el panel lateral se titula «Orden de entrada», pero el documento que abre es la **aplicación** (`X-A-20`): el servicio lee `kdm1` con `c4 = 20`. Medido en prod: el folio que mostró existe en esa sucursal como aplicación (el de la pantalla) y como orden de entrada `X-A-40` **de otro proveedor y por otro importe**. Quien lo busque en Kepler como orden de entrada encuentra otro documento. El panel muestra el folio de la OC y del vale, pero no el de su orden de entrada. Control: la OC y el vale del mismo panel salen como `X-A-35` y `X-A-37`.
- **El celular (390 px):** la tabla de renglones de Kepler deja sólo #, SKU, Producto e Importe; se pierden **Cantidad, Unidad y Costo unitario**, y el producto se corta a siete letras. En la pantalla que valida el costo, el costo no se ve en el teléfono. Al dedo, 14 de 15 controles del panel miden menos de 44 px (los folios de OC y vale, 46×17; «Abrir el renglón», 7×16).
- **Lo medido de paso:** la lista de la pantalla tarda 12.6 s en escritorio y 8.2 s en táctil (API local contra la base de prod; regla: 0.5 s). En Fold 7 y celular la primera fila queda fuera de la primera pantalla (894 de 832 px y 1,305 de 844).
- **Arreglo, sin hacer:** se resuelve con la pantalla de `[PQ.157]` (anexo R §3e): el panel se llama «Aplicación» y muestra el folio de su orden de entrada; costo y diferencia no se esconden en el celular.

---

## Addendum — `AUD-UI.4`: el detalle de la requisición se encima en el celular (2026-11-26)

**Estado: ABIERTO (Compras).** Lo encontró la misma prueba visual, al tocar una OC de `/compras/oc-abiertas` a 390 px: se abrió su requisición.

- **Qué pasa:** el enlace «← Requisiciones» queda encimado con el botón «Exportar Excel»; el folio de la requisición ocupa tres renglones a tamaño de título y el nombre del proveedor va una palabra por renglón. La columna izquierda se angosta en vez de pasar a una sola columna.
- **Evidencia:** captura de nivel A (celular, 390×844, DPR 3). No se midió en Fold 7 ni en escritorio, donde la fila abre un panel lateral y no la requisición.
- **Arreglo, sin hacer:** que la cabecera del detalle pase a una columna en angosto y el botón baje de renglón; prueba visual de los tres perfiles.
## Addendum — `AUD-CI.2`: la prueba de base de `[RE.43]` no carga desde el 2026-11-10 y nadie lo ve (2026-11-25)

**Estado: ABIERTO (de quien lleva Recepción).** Lo encontró `[PQ.150]`, al cargar las mismas funciones TS desde su prueba.

- **Qué pasa:** `database/tests/test-newdb-goods-receipt-match.js` carga `emparejar-papel.ts`, que importa `receipt-match.ts`, y éste re-exporta `COMERCIAL_CATS` de `@megadulces/contracts/finance/ajustes-kepler` (commit `b205651ec`, `[RE.67]`). Fuera de Nx ese alias no se resuelve: la prueba muere con `Cannot find module` antes de su primera aserción.
- **Lo medido:** el registro del job «Pruebas contra Postgres real» lo muestra igual en `main` (`b995d6a2a`) y en #624. Es una de las 207 suites rojas del job informativo, así que no frena nada y nadie la mira: el espejo TS ≡ SQL del núcleo de referencia (`[RE.43]`, 10,596 pares medidos cuando nació) lleva dos semanas sin correr.
- **Arreglo, sin hacer:** resolver los `paths` de `tsconfig.base.json` antes de cargar el `.ts`, como hace `test-newdb-pq150-invoice-application.js` (seis líneas, con el parser de TypeScript porque el archivo trae comentarios). O mover la re-exportación fuera de `receipt-match.ts`.

---

## Addendum — `AUD-UI.7`: el diálogo de Captura de facturas parte en columnas las frases con negritas (2026-12-05)

**Estado: ABIERTO (Compras).** Lo encontró la prueba visual de `[RE.98]` al abrir el diálogo de confirmación en el celular.

- **Qué pasa:** `.ep-falta > p` y `.ep-an-msg` son `display: flex` y su texto lleva negritas sueltas. Cada pedazo de
  texto y cada `<b>` se vuelve una columna: «Ninguno lleva | **nuestra hoja de entrada** | . Se puede enviar igual…»
  se lee en tres columnas, con el punto al principio de la tercera. Pasa en cualquier ancho; en el celular es peor.
- **Cuánto:** el aviso de la hoja interna (sale en la mayoría de los envíos: casi ninguna evidencia trae nuestra hoja)
  y **6 de los 11** mensajes `.ep-an-msg` del diálogo (enlazada por importe, la captura gemela de oficinas, ambigua o
  sin orden, leyendo, la misma factura).
- **Evidencia:** captura de nivel A del aviso de la hoja interna (celular 390×844, hoja sintética puesta en la señal
  del componente). Los seis mensajes se identificaron leyendo la plantilla: **NO MEDIDOS** en vivo.
- **Arreglo, sin hacer:** envolver el texto en UN `<span>` junto al ícono (el ícono queda como la otra pieza del flex),
  y medir cada estado del diálogo con la misma inyección de hoja.

---

## Addendum — `AUD-UI.8`: 63 pantallas apilan una tabla plana con la altura fija de la rejilla (2026-12-05)

**Estado: ABIERTO (librería `ui-web` + cada dueño de pantalla).** Lo encontró `[RE.98]` con un mutante.

- **Qué pasa:** `apps/view/src/styles.css` importa `libs/ui-web/src/dense-table.css` al principio y declara después
  `.surf-table--plain > tbody > tr > td { height: var(--row-h-md); padding: …; border-bottom: … }`. La especificidad
  es la misma que la de las reglas de celda apilada, así que gana la que viene después: **apilada, cada celda conserva
  la altura de un renglón de rejilla** (48 px en táctil), su relleno y su divisor. Un valor de tres líneas se desborda
  sobre el campo siguiente; uno de una línea ocupa un renglón entero.
- **Cuánto:** **63 archivos** de `origin/main` (`ccd428494`) llevan `surf-table--plain` y `dt-stack` en la misma
  tabla; **ninguno** suelta la altura.
- **Evidencia:** nivel A en Captura de facturas: con la altura fija (mutante), el folio de tres líneas mide 57 px en
  una celda de 48 y el proveedor con su motivo de devolución 64 px. Las otras 63 pantallas **no se abrieron**: NO
  MEDIDO cuánto se nota en cada una (depende de cuántas líneas lleve cada valor).
- **Por qué nadie lo vio:** `check:tables` mide que exista el `.dt-scope`, no cómo queda la celda apilada.
- **Arreglo, sin hacer:** en `dense-table.css`, que la celda apilada de una tabla plana suelte la altura y el divisor
  (`.dt-stack.surf-table--plain > tbody > tr > td { height: auto; border-bottom: 0; }` dentro de la consulta), y medir
  una muestra de las 63 antes y después. Captura de facturas lo hace en su hoja (`[RE.98]`).

---

## Addendum — `AUD-DAT.36`: el aviso «Kepler · Tesorería» cuenta todas las filas cada 30 min (2026-12-07)

**Estado: SIN HACER (`[CANON.7.10]`).** Lo encontró la medición del después de `[CANON.7.9]`, que cambió la misma pieza para ContPAQi.

- **Qué pasa:** `FinanceFeedScannerService` (`libs/finance/src/lib/feed-notify/`) avisa a la campana de Finanzas cuántos
  movimientos «nuevos o modificados» trajo cada feed, contando las filas cuyo `computed_at` pasó la marca del escaneo
  anterior. `analytics.kepler_bank_movements` es una **vista** con `now() AS computed_at`: todas sus filas pasan
  cualquier marca. Medido en prod (sólo lectura): con la marca recién tomada, la siguiente consulta cuenta **66,273**.
- **Por qué importa:** el aviso sale cada 30 min, por WebSocket, a quien tenga Finanzas conectado, y afirma algo que no
  pasó. Un aviso que siempre suena enseña a no leerlo.
- **Por qué nadie lo vio:** el comentario del servicio supone importers «churn-free», y la fuente dejó de serlo al pasar
  a vista. Nada mide qué significa la columna que el escáner cuenta.
- **Arreglo, sin hacer:** una marca de Kepler que sólo avance con un alta o un cambio real (medirla, no suponerla), o
  retirar esa fuente del aviso. ContPAQi ya cuenta por `id_movimiento` (`[CANON.7.9]`).

---

## Addendum — `AUD-DAT.37`: `sales_daily` suma el almacén 02 dos veces del 2025-01-01 al 2026-01-07 (2026-12-07)

**Estado: arreglo aprobado y empujado el 2026-12-07 (`[CANON.2.1.6]`); el dato se corrige con el nocturno del 2026-12-08 y una corrida a mano esa noche.** Lo encontró la medición C0 de `[CANON.2.1.1]`.

- **Qué pasa:** la base de Kepler de la 03 trae clonada la historia del almacén 02 (mismos folios, mismos importes)
  hasta el 2026-01-07. `mart.ventas` la carga desde las dos bases y `import-sales-fact` agrupa por almacén: el 02
  entra dos veces. **90 días, $7.65 M de más**; dic-2025 del 02 publica $6.67 M contra $3.33 M de su base.
- **Por qué importa:** el pedido de Compras prorratea con la venta de «los próximos 30 días de hace un año», y hoy
  esa ventana cae entera en el periodo duplicado ($3.24 M de más en el 02).
- **Por qué nadie lo vio:** cada comparación que se hizo fue ODS contra mart **por sucursal**, y los dos tienen el
  clon: salen iguales. Un control de paridad no ve un defecto compartido; lo vio el desglose por almacén de un día.
- **Arreglo:** de cada base sólo sus almacenes, en las dos consultas de `import-sales-fact`. El nocturno corrige 59
  días; los 31 anteriores piden una corrida a mano (`SALES_FACT_MONTHS=15`). Anexo
  [`FASE_CANON_ANEXO_VENTA_DESDE_EL_ODS_2026-12-07.md`](FASES/FASE_CANON_ANEXO_VENTA_DESDE_EL_ODS_2026-12-07.md) §6.1.

---

## Addendum — `AUD-UI.9`: los botones de texto del Calendario de pagos miden 22 px, también con el dedo (2026-12-08)

**Estado: ABIERTO (dueño de la pantalla; sin item todavía).** Lo encontró la prueba visual de `[PGP.165.2]`.

- **Qué pasa:** `.pg-saldada-btn` (`finanzas-calendario-pagos.component.ts`, desde `[PGP.48]`/`[PGP.94]`) lleva
  `padding: 1px var(--sp-2)` y ninguna regla para `pointer: coarse`. Mide **22 px de alto** en escritorio, en el Fold 7
  abierto (750 px, táctil) y en el celular, contra los 44 px de `--tap-min` al dedo.
- **Cuánto:** 14 botones de la pantalla usan esa clase (entre ellos «Imprimir cheque», «Póliza», «Hoja de prueba»,
  «Quitar la autorización» y «Reintentar»). Medidos «Imprimir cheque» (124 × 22) y «Póliza» (67 × 22) en los tres
  perfiles; los demás, NO MEDIDOS uno por uno.
- **Evidencia:** nivel A. Playwright sobre el build de la copia limpia del PR de `[PGP.165.2]`, cuya plantilla es la
  de `origin/main` (`136c1e054`) salvo un comentario.
- **Por qué nadie lo vio:** `check:pantalla` no mide el tamaño de lo que se toca.
- **Arreglo, sin hacer:** `@media (pointer: coarse) { .pg-saldada-btn { min-height: var(--tap-min); } }` y una visual
  de los 14 contextos, porque el renglón crece en el Fold 7. No frena los cheques: se imprimen desde la PC de
  Tesorería, con mouse.
## Addendum — `AUD-DAT.38`: tres columnas llegaron a prod sin que ninguna migración las registrara (2026-12-10)

**Estado: ⬜ abierto. Alcance NO MEDIDO.** Lo encontró el despliegue frenado de `[OPS.CD.4]`.

- **Qué pasa:** `commercial.inventory_count_recounts` tenía en producción `qty_unit`, `qty_factor` y
  `qty_factor_source` —las tres `nullable`— **antes** de que se aplicara la migración que las crea. Al correrla
  por el carril imprimió «ya tenía las tres columnas» y registró su fila en 0.1 s sin tocar nada.
- **Cómo se midió:** `information_schema.columns` dice que las tres existen; `public.knex_migrations` no tenía
  ninguna fila que las creara (la de `icr_r1_1b` se registró recién ese día); y `identity.knex_migrations` —el
  segundo ledger, el que gana por el `search_path` de `postgres`— está **vacío**, así que tampoco fue por ahí.
  La resta ledger ↔ `origin/main` en los dos sentidos da **cero pendientes y cero huérfanas**: la única
  diferencia de conteo (1,720 filas contra 1,719 archivos) es la fila **duplicada** ya conocida de
  `20260921200000_budget_sales_plan_method_fallback.js`, que el archivo sí está en `origin/main`.
- **Por qué importa:** el ledger deja de ser el inventario del esquema. Una migración posterior que asuma que la
  columna no existe —sin `hasColumn`, o con un `NOT NULL` o un índice único— se encuentra un esquema que no
  esperaba; y al revés, el vigía frena despliegues por un objeto que ya está (es exactamente lo que costó
  3 h 50 min a las cuatro personas ese día, ver `[OPS.CD.4]`).
- **Hipótesis, NO comprobada:** un ensayo de la migración contra prod cuyo `ROLLBACK` no cubrió el DDL, o una
  corrida del `up` por fuera de `aplicar-migracion.sh`. El catálogo de Postgres no guarda quién ni cuándo creó
  una columna, así que **cuándo y por quién es NO MEDIDO** y no se puede recuperar.
- **Qué falta:** (1) medir el alcance —si hay más objetos en prod que ningún archivo del repo explica, lo que
  pide comparar el esquema vivo contra el esquema que resulta de aplicar las migraciones en limpio, no un grep;
  (2) decidir si el ensayo de una migración contra prod se permite y con qué candado, porque hoy la disciplina
  de `BEGIN … ROLLBACK` se cumple a mano y nada la verifica.

---


---

## Addendum — `AUD-DAT.39`: las vistas de nómina del ODS suman TRES repositorios y no lo exponen (2026-12-10)

**Estado: medido en pg-prod (sólo lectura, clúster `7688376744939610156`), sin arreglo.** Lo encontró la
medición C0 de `[CAH.0.1]`, al cuadrar el descuento de caja de ahorro contra la contabilidad.

- **Qué pasa:** `contpaqi_nom.add_nomina` y `add_nomina_detalle` llevan `_repo` **en su clave primaria**, porque
  el ODS trae la misma nómina cargada desde **tres repositorios** de ContPAQi: `12677b5d`, `1c7bf869` y
  `d112b0ed` (éste congelado en nov-2025). Las dos vistas publicadas —`contpaqi_ods.v_nomina_empleado` y
  `contpaqi_ods.v_nomina_pago_periodo`— **no exponen esa columna**, así que toda suma hecha sobre ellas
  acumula los tres y **no hay forma de notarlo desde la vista**.
- **Cuánto infla, medido:** la suma de los descuentos de caja de ahorro de 2026 da **razón 2.64** contra su
  testigo contable si no se filtra, y **1.0033** si se filtra por `12677b5d`. ⛔ **Corregido el 2026-12-11:
  ese 1.0033 estaba inflado por otro defecto** —una semana cargada dos veces dentro del mismo repositorio,
  `AUD-DAT.41`—; descontándola da **0.9801**, que es lo mismo que da el otro repositorio (0.9807). Los dos
  repositorios vivos traen
  **las mismas 149 personas**, con diferencias por persona de tres cifras: no son tres empresas, es el mismo
  dato tres veces.
- **Por qué nadie lo vio:** los conteos (`count(distinct employee_code)`) **no se duplican**, sólo las sumas de
  dinero. Una vista que publica personas y totales juntos se ve consistente mientras no se la contraste contra
  una fuente externa. Lo destapó el pasivo contable, no la lectura del SQL.
- **Arreglo propuesto, sin aplicar:** exponer `_repo` en las dos vistas hermanas (como ya lo hace
  `v_nomina_detalle_concepto`), y declarar cuál repositorio manda. ⛔ Agregar la columna cambia el contrato de
  dos vistas en uso: no se toca sin medir quién las consume.

**2026-12-14 — medido otra vez, y el alcance era la mitad.** Sólo `v_nomina_pago_periodo` tiene el defecto: lee
`contpaqi_nom.add_nomina`, que lleva los tres `_repo`. `v_nomina_empleado` **no**: lee `contpaqi_nom.nom_nom10001`,
el padrón de la empresa en NomiPAQ, que es una sola fuente y ni siquiera tiene `_repo`. El arreglo es
`20261214092837_aud_dat39_pago_periodo_expone_repo.js` (`[NE.3.1]`): `source_repo` al final de la vista, con la ACL
intacta. Ensayado en prod dentro de una transacción deshecha: desde nov-2026 los dos repositorios vivos traen el
mismo número de recibos y el mismo neto, así que filtrar por uno no pierde nada. Toda suma sigue teniendo que
deduplicar por (persona, semana) por `AUD-DAT.41`.

---

## Addendum — `AUD-DAT.41`: una semana de nómina está cargada DOS VECES dentro del mismo repositorio (2026-12-11)

**Estado: medido en pg-prod (sólo lectura, clúster `7688376744939610156`), sin arreglo. Excede al frente que lo
encontró.** Lo destapó la medición C0 de la rebanada R2 de caja de ahorro, al buscar la llave de idempotencia.

- **Qué pasa:** la semana del **2026-06-13** tiene en `12677b5d` **402 recibos para 201 personas** —exactamente
  el doble—, cuando cualquier otra semana trae uno por persona. Los dos ejemplares son **idénticos en todo lo
  visible**: misma versión, mismo tipo de nómina, misma fecha de pago, mismos días pagados, misma deducción
  total y **la misma marca de carga**. Sólo difieren en `guiddocument`. No es un recibo reemitido ni una
  corrección: es la misma carga repetida.
- **No es un caso aislado:** en 2026, `12677b5d` tiene **229** pares (persona, semana) duplicados y
  `1c7bf869` tiene **25**. En años anteriores también aparece (2023 es el peor).
- ⭐⭐ **Precisado el 2026-12-11, sobre los conceptos de caja de ahorro (`056`/`057`) y toda la
  historia de `12677b5d`** — el alcance es mayor que «una semana», y la forma del defecto es
  siempre la misma:
  - **471 grupos** *(persona, semana, concepto)* traen más de un renglón. En **los 471** coinciden
    importe, fecha de pago, tipo de nómina, periodicidad y periodo; lo único que cambia es
    `guiddocument`, y en **470 de 471** también `_synced_at`. **Nunca** son dos recibos distintos.
  - Son **tres semanas enteras** al 100 % —**2023-06-03**, **2023-06-10** y **2026-06-13**— más
    **7 personas sueltas**: 3 el 2020-06-06 y una en cada una de 2024-01-06, 01-13 y 01-27.
  - **Cero grupos con importes distintos en nueve años.** Eso es lo que hace que deduplicar sea
    seguro hoy: no hay que elegir entre dos verdades, hay que no contar dos veces la misma.
  - ⚠️ **Lo que sigue NO MEDIDO:** si el mismo patrón afecta a los demás conceptos del recibo
    (percepciones, ISR, IMSS). Se midió sólo lo de caja de ahorro, que es lo que el frente usa.
- ⛔ **Lo que esto invalidó:** la razón **1.0033** publicada en `AUD-DAT.39` y en el frente CAH. Descontando esa
  semana, `12677b5d` da **0.9801** y `1c7bf869` **0.9807**: los dos repositorios **coinciden**, y la supuesta
  ventaja de uno sobre otro era este defecto. La diferencia del **2.3 %** que quedó declarada como no explicada
  **era esto**.
- **Por qué nadie lo vio:** contar personas no lo muestra (siguen siendo 201) y contar documentos tampoco llama
  la atención sin comparar semana contra semana. Sólo salta al **sumar dinero** y contrastarlo con un testigo
  externo — otra vez, igual que `AUD-DAT.39`.
- **Consecuencia para quien sume nómina:** la llave `(recibo, persona, concepto)` **es única** y aun así **no
  alcanza**: hay dos recibos distintos con el mismo contenido. Todo cálculo que sume importes de nómina de ese
  repositorio tiene que **deduplicar por (persona, semana, concepto)**, no confiar en el documento.
- **Quién ya se defiende de esto:** `derivarSemanaDeAhorro`
  (`libs/hr/src/lib/caja-de-ahorro/semana-de-ahorro.ts`, `[CAH.1.2]`) deduplica por
  *(persona, semana, concepto)* y **detiene la semana** ante cualquier diferencia que no sea el
  documento. Ejercida contra los 60,457 renglones reales: 59,986 asientos, 471 copias descartadas,
  **0 conflictos**, cuadrada al centavo contra un testigo SQL independiente. ⛔ Eso protege **a
  este frente**, no al resto: cualquier otra suma de nómina sigue expuesta.
- **Arreglo propuesto, sin aplicar:** que la ingesta no vuelva a cargar una semana ya cargada (una llave única
  por persona y periodo), y decidir cuál de los dos ejemplares de junio se retira. ⛔ Borrar filas del ODS no
  es de este frente.
---

## Addendum — `AUD-DAT.40`: la ingesta del desglose de nómina está detenida desde el 30-oct-2026, y el banco se corta el mismo día (2026-12-10)

**Estado: medido en pg-prod (sólo lectura), sin arreglo. Excede al frente que lo encontró.**

- **Qué pasa:** las **2,217,735** filas de `contpaqi_nom.add_nomina_detalle` comparten **el mismo**
  `_synced_at`: **2026-10-30**. El último pago con desglose es del **23-oct**. La **cabecera** (`add_nomina`),
  en cambio, sí avanza: llega al **4-dic**. Resultado: **1,278 recibos pagados sin su desglose**.
- **Y no es el único:** los movimientos bancarios de caja de ahorro **también se cortan el 30-oct**
  (`[CAH.0.1]` §1.1, hecho 12). Dos fuentes distintas, la misma fecha. Eso deja de parecer un hecho del
  negocio y apunta a la ingesta.
- **Por qué importa:** cualquier saldo derivado de la nómina —el de caja de ahorro, el primero— queda clavado
  en octubre, y la pantalla que lo muestre dirá una cifra vieja **sin poder saber que lo es**, porque la vista
  no tiene por qué declarar su propia frescura.
- **Qué falta:** nadie lo estaba mirando. Un latido que se ponga rojo cuando el `_synced_at` más nuevo de una
  tabla del ODS pase de N días es trabajo de plataforma, no de este frente.

### 2026-12-12 — causa medida, dato recargado, carril pendiente

**Estado: el dato está al día contra el origen; la causa sigue viva. Vuelve a abrirse con la próxima nómina.**

- **El origen tiene todo.** Leído en el SQL Server de ContPAQi Nóminas (`COMPAC`, desde el pod
  `ingesta/contpaqi-replica`, usuario de sólo lectura): el repositorio `12677b5d` trae recibos y desglose hasta
  el 4-dic y `1c7bf869` hasta el 11-dic. No es el negocio ni la nómina: es la réplica.
- **La causa:** `replicate-contpaqi.js --sync` no tiene carril para una tabla **sin llave entera** de más de
  `--tabla-entera-max` (100,000) filas: la marca «sin carril: vale la última carga completa» y no la vuelve a
  copiar (lo declara el encabezado del script). Le pasó al desglose de los tres repositorios desde la carga
  del 30-oct, y a la cabecera de `1c7bf869` cuando cruzó las 100,000 filas ese mismo día. Por eso la cabecera
  «avanzaba» a la mitad: sólo la de `12677b5d`, que sigue abajo del tope y lo cruzará sin aviso.
- **No es sólo nómina:** son **21 tablas** congeladas desde el 30-oct (`contpaqi_replica_resto` las cuenta en
  su nota y sale `ok`). Entre ellas `add_comprobante`, `add_documento`, `add_pagos` y `add_pagos_doc_rel`, que
  lee **`analytics.v_rep_de_factura`** (los REP de Pagos a proveedor, PGP.110): un REP recibido después del
  30-oct no aparece ahí.
- **Recarga del 2026-12-12, 09:13–09:15:** un Job aparte (`ingesta/recarga-nomina-20261212`, la misma imagen y
  secreto que la réplica) corrió la sincronía sólo para `Nomina` y `Nomina_Detalle` con el tope subido, **una
  transacción por tabla**. Miré: prod contra el origen, por repositorio y fecha de pago del 16-oct al 11-dic,
  recibos y líneas iguales; `v_nomina_detalle_concepto` llega al 11-dic.
- **Lo que no arregla:** la sincronía horaria sigue con el tope de 100,000. Las otras 17 tablas siguen
  congeladas, y la nómina del 18-dic vuelve a quedar fuera hasta que el script tenga carril para estas tablas
  y el latido se ponga en amarillo con una tabla «sin carril».

### 2026-12-12 (tarde) — cerrado en el carril: R1, R2 y R3 en prod

**Estado: ✅ la réplica sostiene las 21 tablas sola; queda por ver el primer uso real, la nómina del 18-dic.**

- **R1** (`293c049a3`): modo `guid` en `replicate-contpaqi.js`. Una tabla sin llave entera de más de 100,000 filas
  se compara y recopia por el prefijo de su GUID (≈256 filas por tramo), en lotes de una transacción cada uno.
- **R2** (`da6d0e2a2`): el modo se abre a todo el ADD. La primera vuelta puso al día las 15 tablas congeladas.
  ⛔ La lectura del lote va con `JOIN (VALUES …)`, no con `WHERE <expresión> IN (…)`: SQL Server evaluaba la
  expresión del GUID una vez por cada valor de la lista (640 tramos, 186 s; con el JOIN, 2,400 tramos en 0.5 s).
- **R3** (mismo commit, D1 firmada): sólo `Impuesto_Traslado_Concepto` y `TempAsocToolAccountingPol` (sin llave
  entera ni GUID, nada las lee) pueden quedar sin carril. Cualquier otra pone la vuelta del latido en error;
  probado en negativo (con el modo acotado a nómina marcó las 15).
- **Miré:** en `contpaqi_ods._sync_status`, cada tabla del ADD dice «al día», con filas del origen igual a filas
  copiadas, salvo las dos declaradas. `contpaqi_replica_resto` de las 11:49: `ok`, 345 de 347 tablas al día y 2 sin
  carril. `analytics.v_rep_de_factura` ya trae REP después del 30-oct, hasta el 11-dic, y el desglose de nómina
  llega al 11-dic.

## Addendum — `AUD-UI.10`: la tira de cifras de `/comercial/customers` se calcula sobre 200 fichas de 2,050 (2026-12-12)

**Estado: ✅ CERRADO el 2026-12-12 por `[ALC.7.23]`.** Las cuatro cifras las deriva ahora el servidor en una consulta agregada sobre las 2,050 fichas, sin `limit`, y **cada una viaja con su universo** (`{valor, de}`): el rótulo dice «1,922 de 2,050 activos». El monto de crédito pasa de publicar **$20,000** a **$315,000**, que es el testigo medido en prod antes de escribir el SQL (`2050 | 2050 | 1922 | 182 | 315000.00`) y reproducido por él. La serie de 30 días se arma con `generate_series`, así que ya no saltea los 4 días en cero, y las dos ventanas quedan alineadas: la suma de las barras (125) cuadra con el total del rango (125) — antes el `LEFT JOIN` tiraba 2 de 127 altas en silencio. Si la cuenta falla, la pantalla lo dice en vez de pintar ceros. La prueba que lo sostiene es negativa y verificada: volver a poner `limit(200)` la tumba. **Queda sin mirar la pantalla viva.**

- **Qué pasa:** el componente pide `listCustomers({ pageSize: 9999 })`
  (`comercial-customers.component.ts:1017`) y el servicio topa en `Math.min(200, …)`
  (`commercial-customers.service.ts:175`). El servidor devuelve **200 filas**, nunca más. El
  componente toma `r.data` y **descarta `r.pagination.total`**, que viene en la misma respuesta.
- **Cuánto, medido en prod el 2026-12-12:** 2,050 fichas vivas en `commercial.customers`. Las cuatro
  cifras del encabezado —«Activos», «Con ruta», «Tienda enlazada» y **«Crédito asignado · suma de
  límites activos»**, un monto en pesos— se calculan sobre 200: cubren el **9.8 %**. Las 2,050 fichas
  tienen `credit_limit`, así que el monto publicado es la suma de 200 de 2,050 límites. Los dos
  porcentajes de la pantalla salen de ese mismo universo.
- **Evidencia:** nivel B. Lectura del componente y del servicio, más la cuenta de prod en sólo
  lectura. **NO MEDIDO:** qué 200 filas devuelve el `ORDER BY`, y por tanto el valor exacto que
  hoy se publica.
- **Por qué nadie lo vio:** `check:pantalla` verifica que exista la tira de cifras, no de qué
  universo salen sus números. Es el patrón del libro que decía 248 movimientos y pintaba 100.
- **Arreglo, hecho:** las cifras las deriva el servidor sobre el universo completo **y** la pantalla
  declara el universo en el rótulo — las dos salidas, no una. ⛔ Un monto de dinero no se publica
  sobre una página.

## Addendum — `AUD-UI.11`: ningún botón de `/comercial/customers` consulta su permiso, y la pantalla reparte cuatro llaves (2026-12-12)

**Estado: ✅ CERRADO el 2026-12-12 por `[ALC.7.24]`.** El «NO MEDIDO» quedó medido en prod, por las tres vías y sin `superadmin`: **82** personas entran a la pantalla, **28** de ellas no pueden usar ninguno de los cinco botones de fila —en una página de 25 son **125 botones que devuelven 403**— y **76 de 82** no pueden dar de baja ni corregir. Apareció además un caso que esta ficha no tenía: la **fila entera** era un botón (`role="button"`, `tabindex="0"`) hacia el 360°, que vive tras su propia llave, y **66 de las 82** no la tienen. Cada botón va ahora bajo la llave de su acto, la fila sólo es clicable con la llave del 360°, y cuando no queda ninguna acción la celda dice «Sólo lectura» en vez de quedarse vacía. 7 pruebas con negativa verificada: anular el `@if` de `CORREGIR` tumba 2 de las 7.

- **Qué pasa:** el controlador protege sus actos con **cuatro llaves distintas** —
  `COMMERCIAL_CUSTOMERS_VER`, `_BAJA`, `_CORREGIR` y `_GESTIONAR`— y el componente pinta los cinco
  botones de cada fila y el de «Nuevo cliente» **sin consultar ninguna**: `grep` de
  `permissions?.[`, `hasPermission` y `puede*` sobre el componente da **0**.
- **Cuánto:** quien sólo alcanza `VER` ve 5 botones por fila; en una página de 25 son 125 botones, y
  **cuatro de cada cinco** devuelven 403 con un aviso cuyo título es «Error». `_GESTIONAR` la
  alcanzan 10 puestos, entre ellos cajero, marketing y telemarketing.
- **Evidencia:** nivel B, por lectura del componente y del controlador. **NO MEDIDO:** cuántas
  personas reales caen en ese caso.
- **La pieza ya existe en esta misma pantalla:** `page-tabs.component.ts` filtra sus pestañas con
  `auth.user()?.permissions?.[p] === true`, y `CUSTOMERS_TABS` declara el permiso de cada una.
- **Arreglo, hecho:** cada botón va bajo la llave de su acto y la fila sólo es clicable con la del
  360°. Ley 8. ⭐ Y la primera prueba que MONTA el componente encontró tres defectos que `AUD-UI.10`
  había dejado en `main` el día anterior, entre ellos el monto de crédito pasado al pipe de moneda
  como objeto: no se pintaba.

## Addendum — `AUD-UI.12`: las 458 claves que no coinciden entre sucursales no se pueden encontrar en `/comercial/customers` (2026-12-12)

**Estado: ✅ CERRADO el 2026-12-14** — item `[ALC.7.25]`, commit `19c0931d1`.

- **Qué pasa:** la pantalla marca fila por fila «Se llama distinto según la sucursal» y «Sin ficha en
  Kepler», pero **ninguna columna es ordenable** (`grep pSortableColumn|sortField` → **0**) y el único
  filtro es un segmentado «Todos / Dados de baja» más una búsqueda de texto. No hay filtro por «dice
  distinto», ni por «sin ficha», ni por «sin ruta».
- **Cuánto:** las **458 claves** con una casilla de identidad divergente y las **1,654 sin ficha**
  (medido en prod el 2026-12-12) sólo se encuentran recorriendo **128 páginas de 25**.
- **Por qué importa:** es el trabajo que la pantalla existe para hacer, y es la explicación más
  plausible del hecho ya medido de que **nadie la usó en 30 días**.
- **Arreglo, sin hacer:** un segmentado que filtre por «no coinciden» y «sin ficha», con su conteo.

- **Cómo quedó:** cuatro vistas —Todas, No coinciden, Sin ficha, Dadas de baja—, cada una con su
  tamaño en el botón, contado por el **servidor** sobre el universo entero en la misma consulta que
  las filas. Los conteos llevan el filtro de texto pero **no** el de la vista, para que cada pestaña
  diga cuánto hay *dentro de lo que se busca*. Ejercido contra prod: sin búsqueda `3205 | 243 | 1667 |
  0`; con «ABARROTES» `778 | 16 | 108 | 0`. Cuesta **+41 ms** sobre el `count(*)` de antes.
- ⛔ **Dos cifras de esta ficha estaban mal y se corrigen acá.** Medido de nuevo el 2026-12-14: las
  claves con una casilla de identidad divergente son **324, no 458**, y las que no tienen ficha en la
  Suite son **1,667, no 1,654** (el maestro creció a 3,205 claves). La cifra de 458 nunca se re-midió
  desde el 2026-12-12.
- ⚠️ **El filtro alcanza 243 de esas 324**, porque mira lo que `v_cliente_maestro` sabe —nombre y
  RFC—; teléfono, dirección, correo y CP sólo los ve `v_cliente_divergencia_kepler`. Unirla al
  maestro costaba **854 ms por página contra 335**, y la pagaba toda búsqueda aunque nadie usara el
  filtro: **la pantalla declara la diferencia** y ofrece el camino a
  `/comercial/fichas-que-no-coinciden`, en vez de dejar leer 243 como si fueran todas (ley 12).
- **Lo que NO se hizo:** las columnas siguen sin ordenar (`pSortableColumn` → 0). Las cuatro vistas
  cubren el trabajo que la ficha describe; ordenar por columna queda como deuda, sin item.
- ⛔ **NO MEDIDO: validación visual.** Nadie lo ha visto correr, ni en 390 px ni en escritorio.

## Addendum — `AUD-UI.13`: el panel 360° pinta las cifras del cliente anterior bajo el nombre del nuevo (2026-12-12)

**Estado: ✅ CERRADO el 2026-12-14** — item `[ALC.7.27]`, commit `5510bdc62`.

- **Qué pasa:** `customer-360-panel.component.ts:244-250` tiene
  `effect(() => { const id = this.customerId(); if (!id || id === this.lastId) return; … })`. Con
  `id` nulo el efecto **sale sin limpiar `data()`**, así que el panel conserva lo del cliente
  anterior mientras el encabezado ya muestra el nombre y la clave del nuevo.
- **Cuánto:** **1,654 claves del maestro no tienen ficha** (medido en prod el 2026-12-12) y entran al
  panel con `id` vacío. Lo que queda pintado son pedidos, monto de 90 días, ticket promedio y
  «cliente desde»: dinero atribuido a quien no es.
- **Evidencia:** nivel B, por lectura. **NO MEDIDO** en pantalla viva.
- **Arreglo, sin hacer:** limpiar `data()` y `lastId` cuando `customerId` es nulo. Y el vacío del
  panel dice «Sin datos de 360° todavía» también cuando nunca se preguntó y cuando la carga falló:
  los tres estados tienen que distinguirse (ley 12).

- **Cómo quedó:** con el id nulo el efecto limpia `data()`, `loading`, `fallo` y `lastId` en vez de
  salir seco. Y los cuatro estados se distinguen: cargando · con cifras · **falló** («No se pudo
  cargar» + Reintentar) · **sin ficha** («esta clave no tiene ficha en la Suite») · **sin
  movimientos**. El fallo no depende sólo del color: cambian icono y texto.
- **La evidencia subió de B a A**: la prueba se escribió antes del arreglo y **reprodujo el
  defecto** — 5 de 6 en rojo contra el código original, la primera con `expected { customer_id:
  'c-1', …(11) } to be null`. Ya no es «por lectura».
- ⛔ **Una cifra de esta ficha se corrige:** las claves sin ficha son **1,667, no 1,654** (medido el
  2026-12-14; el maestro creció a 3,205).
- ⛔ **NO MEDIDO: validación visual.** Nadie ha visto los cinco estados correr.
- **Deuda ajena anotada, no tocada:** `command-center.component.ts` importa el panel y no lo usa.

## Addendum — `AUD-UI.14`: la compuerta que tipaba las plantillas SÍ corría, pero su rojo no frenaba el sello (2026-12-14)

**Estado: ✅ CERRADO el 2026-12-14** (`[ALC.7.28]`). Lo encontró el incidente de `[ALC.7.26]`.

- **Qué pasa:** un error de tipos **dentro de una plantilla** pasa todas las compuertas del push.
  Medido con el error puesto a propósito en `comercial-customers.component.ts`:

  | Instrumento | Con el error puesto |
  |---|---|
  | `npx tsc --noEmit -p apps/view/tsconfig.app.json` | **limpio** |
  | `npm run check:templates` | **✅ 666 componentes** |
  | `npm run check:pantalla -- comercial` | **«✔ tipa (0 errores semanticos)»** |
  | `npx ngc -p apps/view/tsconfig.app.json --noEmit` | **TS2339, con el renglón exacto** |

  `tsc` no tipa plantillas; `check:templates` sólo verifica que el literal cierre y el CSS parsee;
  `check:pantalla` «tipa» con un instrumento que no resuelve el contrato dentro del HTML.
- **Y lo segundo, que es peor:** el commit que rompe un build sale rojo, pero **los siguientes salen
  verdes y SELLAN**, porque `nx affected` sólo construye lo que el diff toca y nadie vuelve a tocar
  el proyecto roto. El 2026-12-14, `ci-green` y `prod-release` se movieron **tres commits** sobre un
  `apps/view` que no compilaba.
- **Cuánto costó:** el sello de todas las sesiones y la imagen de api/worker, parados; prod congelado
  en `f31177aec`. Lo encontraron dos sesiones vecinas, cuatro commits después.
### ⛔ El diagnóstico de arriba estaba mal en su parte principal, y se corrige acá

Lo de la tabla es cierto y se sostiene: **ninguna compuerta del _push_** tipa las plantillas. Pero de
ahí se concluyó que el defecto era «nadie lo mide» y que el arreglo era **meter `ngc` al push**. Las
dos cosas son falsas, y medirlo costó diez minutos:

- **La compuerta existe, corre en el CI y cazó el defecto.** Es
  `scripts/check-template-types.js` (`templates-types` en el registro), y vivía en el job `verify`.
  En el run **49306448211** (commit `63552e6e0`) el **único** step en failure de todo «Lint & test»
  fue justamente *«Tipos dentro de plantillas Angular (strictTemplates)»*, nombrando las tres
  líneas: `comercial-customers.component.ts:162`, `:202` y `:203`, TS2339.
- **Lo hizo cuatro veces seguidas** — `269467de4`, `d86e2b530`, `9b5ca53d1`, `63552e6e0` — y **tres
  de esos commits movieron `ci-green` igual**.
- **Meterla al push ya se había rechazado, con medición.** Su propio docblock lo dice desde el
  2026-10-08: *«~67 s para `view`… por eso no lleva `push: true`: el criterio de admisión del hook
  de push es ~3 s»*. Un gate de 70 s en el push se desactiva a la semana.

**El defecto real era de cableado, no de instrumento:** `verify` **no está en los `needs:` de
`sellar`** y además corre con `continue-on-error: true`. La compuerta gritaba y el carril no la
escuchaba.

⭐ Y es además el instrumento **correcto** para el segundo hallazgo, que sí era cierto: sobre `main`
no hay commits sin pushear, así que su alcance queda vacío y **revisa el árbol commiteado entero**
(las 4 apps). Por eso siguió nombrando el archivo roto en los tres commits que **no lo tocaban** —
justo donde `nx affected` deja de volver a construir un proyecto que ya no compila.

### Lo que se hizo

| | Cambio | Verificación |
|---|---|---|
| 1 | El step `g-template-types` se mudó de `verify` a **`build`**, que sí está en `needs: [build, secret-scan, pruebas-inventario]` | `build` no lleva `continue-on-error`, el step tampoco, y el `if:` de `sellar` sólo filtra rama y evento (sin `always()`): step rojo → `build` rojo → `sellar` se salta |
| 2 | `check-sello-exige.js` ahora **también** vigila ese cableado: que el paso esté en `build`, que corra `check-template-types.js`, que no termine en `\|\| true` ni lleve `continue-on-error` | 3 casos nuevos en su prueba negativa, los 10 en verde |
| 3 | Su prueba negativa **no corría en Windows** (las mutaciones usan `\n` y el árbol tiene CRLF; git normaliza a LF al commitear, así que en el CI sí corría): se normaliza al leer | antes, 9 de 10 casos decían «la mutación no cambió nada»; ahora los 10 pasan en el árbol real |

**Costo:** api 37.8s + portal 5.9s + vendor 7.4s + view 61.2s = **~112 s** sumados a un job de 192 s.
El camino crítico del sello lo fija `pruebas-inventario` con **718 s**, así que no alarga la entrega.

**Lo que NO se hizo, a propósito:** meter el gate al push (ya rechazado con medición) y tocar
`check:pantalla`, que sigue diciendo *«tipa»* con un instrumento que no resuelve el contrato dentro
del HTML — eso queda como deuda nombrada, no como arreglo silencioso.

## Addendum — `AUD-DAT.45`: la devolución de contado en caja mete la pieza devuelta a la factura global (2026-12-13)

**Estado: medido en pg-prod (sólo lectura), sin arreglo. Lo encontró la fase [`NCC`](FASES/FASE_NCC_NOTAS_CREDITO_CLIENTES.md) §1.**

- **Qué pasa:** en caja, la misma persona convierte el ticket (`U-D-10`) en factura no fiscal `U-D-12` y minutos
  después hace la devolución no fiscal `U-A-25` contra ella. La global `U-D-6` de esa noche toma **exactamente las
  piezas devueltas**.
- **Cuánto:** del 1-oct al 12-dic-2026, 333 de 356 devoluciones `U-A-25` ligadas a una `U-D-12`, en 403 renglones.
  Testigo: el XML timbrado de la global trae el ticket como concepto con el importe devuelto antes de impuestos en
  28 de 29 casos de muestra. Ningún egreso se relaciona con una global desde octubre.
- **Por qué importa (ley 4):** se declara al SAT venta que se devolvió, o la contabilidad queda por debajo de los CFDI
  emitidos; cuál de las dos, lo dice el contador. El importe no se publica aquí: es una cifra del negocio.
- **Toca a `[CSU.45]`:** su detector de doble factura cuenta estos casos. No es lo vendido facturado dos veces: es la
  pieza devuelta en la global (NCC D6).
- **Medido el 2026-12-15** (`database/scripts/ncc0-devoluciones-en-global-prod.js`, fase NCC §1.4): la devolución le regresa
  al ticket su pendiente por exactamente lo devuelto (137 de 137; sin devolución, 492 de 492 en cero) y la global lo toma. La
  `U-A-25` baja la venta en su póliza y la global la vuelve a subir: **la contabilidad también queda inflada**. Del 1-oct al
  14-dic, 345 de 366; el XML cuadra en 331 de 331.
- **NO MEDIDO:** lo anterior a oct-2026 (las `U-A-25` no tenían liga).

---

## Addendum — `AUD-DAT.46`: el padrón de cuentas de proveedores cubre el 1.8 % del dinero, y la propuesta automática no alcanza a los grandes (2026-12-16)

**Cómo salió.** Revisando el PR #802 (`[PGP.261]`, los PDF del banco en bloque), que estrena la regla DA5: un pago que
nadie preparó casa con su comprobante si, además del importe, la fecha y la cuenta de Mega Dulces, hay una segunda
prueba — la cuenta que recibió el dinero es de ese proveedor. Se midió de dónde sale «es de ese proveedor», y al hacerlo
apareció el estado del padrón entero.

**Medido el 2026-12-16 en prod, sólo lectura** (`system_identifier` 7688376744939610156), con la misma consulta que
alimenta la pantalla «A quién le falta cuenta» (`SQL_FALTANTES` sobre `analytics.erp_supplier_payments`, `medio_pago =
'banco'`, que es el filtro correcto: `metodo_pago` marca «Transferencia» pagos que salieron en efectivo):

| Ventana | Proveedores que cobran por banco | Con cuenta en el padrón | Dinero cubierto |
|---|---:|---:|---:|
| 90 días | 154 | 5 | **1.3 %** |
| 180 días | 184 | 8 | **1.6 %** |
| 365 días | 213 | 8 | **1.8 %** |

**Y 43 altas cubren el 80 % del dinero.** El padrón tiene hoy 11 cuentas de 9 proveedores, cargadas entre el 18-nov y el
7-dic-2026, con 13 solicitudes en total: nueve proveedores en siete semanas.

**Lo que no alcanza es la ayuda, no el mecanismo.** El circuito está completo y bien construido: la pantalla
`/finanzas/cuentas-pago` lista a quién le falta cuenta ordenado por dinero y dice cuántas altas cubren el 80 %; toda alta
o cambio pasa por una solicitud que aprueba otra persona (`FINANCE_PAYMENT_CALENDAR_AUTORIZAR`), que es el control
anti-fraude correcto; y `[PGP.29]` ya construyó un asistente que propone la cuenta. El problema es su alcance. Contra los
**42 proveedores que entran al 80 % del dinero**:

| Fuente candidata | Qué es | A cuántos de los 42 alcanza |
|---|---|---:|
| REP timbrado (`[PGP.29]`, el asistente construido) | la cuenta que el proveedor declaró ante el SAT | **1** (24 proponibles en todo el catálogo) |
| Comprobante del banco leído por OCR, validado y ligado a Kepler | lo que el extractor leyó de un PDF | **24** con una sola cuenta · 15 con varias · 3 con ninguna |
| ContPAQi (`contpaqi_ods.ct_proveedores`) | 718 proveedores con CLABE, cargada por Contabilidad | **sin llave común**: 121 de 718 cruzan por código |

⛔ **Y una advertencia de instrumento.** Cruzar ContPAQi por nombre parecía alcanzar a 29 de los 42, y es ruido: el
prefijo de 14 caracteres casa cualquier razón social genérica, y «DISTRIBUIDORA DE LA ROSA» trajo **13 CLABE distintas**.
Es exactamente la trampa que `[PGP.1]` ya había medido al rechazar el cruce por nombre contra el estado de cuenta
(36.1 % de señal contra 83.7 % de placebo en el caso análogo). ContPAQi queda descartada como fuente automática mientras
no haya llave común — el mismo problema que el maestro de clientes entre bases.

**Qué significa.** La decisión de `[PGP.1]` —«la CLABE la captura una persona; no se deriva»— sigue siendo la correcta.
Lo que el dato nuevo muestra es que el único asistente construido no toca a los proveedores que mueven el dinero: los
grandes (Mondelez, Ferrero, Bimbo, Hershey, Pepsico, La Rosa) no timbran REP con `CtaBeneficiario`. El padrón no está
detenido por falta de código: está detenido porque las 43 altas que importan son trabajo de captura sin dueño asignado.

**Qué corrige de la primera versión de este addendum (2026-12-16, mismo día).** Decía «ya se le paga a 184» contando los
proveedores con algún comprobante OCR validado. Ese no es el universo: el de la pantalla es **213 proveedores por banco
en 365 días**, y lo que manda no es a cuántos se reconoce sino **cuánto dinero se cubre, 1.8 %**. También proponía
derivar un primer padrón desde los 873 pares proveedor-cuenta del OCR; eso contradice `[PGP.1]`, y la forma correcta es
proponer con su evidencia para que una persona firme, nunca cargar.

⛔⛔ **RETRACTADO el 2026-12-16, el mismo día: «la pantalla tarda 75 segundos» era falso.** Esta sección decía que
`SQL_FALTANTES` tardaba 75 s y la consulta de la pista 85 s, que la causa era un índice que falta en `kepler_ods.kdm1`
para `c2='X' AND c3='D'`, y que el arreglo era crearlo de noche. **Nada de eso se sostiene.** Remedido con un control
cuya respuesta se conoce de antemano —un `SELECT 1` antes y después, que dio 0,7 ms— las tres consultas de la pantalla
miden:

| Consulta | Tiempo |
|---|---:|
| `SQL_FALTANTES`, la que abre la pantalla | **157 ms** |
| `SQL_PROPUESTAS`, el REP | **1,4 s** |
| `SQL_PISTAS_DE_CUENTA`, la pista nueva | **158 ms** |

Y `EXPLAIN (ANALYZE)` sobre la vista da **4,9 ms de planificación y 122 ms de ejecución**, con el índice `kdm1_pkey` ya
resolviendo el predicado (`sucursal`, `c2`, `c3`) y 14,656 buffers, todos de memoria.

**Qué pasó, y la lección.** Las cifras de 60–160 s salieron de una tanda de mediciones en la que yo mismo estaba
corriendo contra `kepler_ods.kdm1` (1,065,693 filas) una consulta que **sí** hacía recorrido completo: la primera
versión de la pista, que ligaba el comprobante contra `kdm1` en vez de contra el espejo. Medí la pantalla mientras mi
propia consulta pesada competía por la base, y le atribuí a la pantalla un tiempo que había causado yo. ⭐ **El control
barato que lo habría evitado desde el primer minuto es el que al final lo descubrió: un `SELECT 1` en la misma sesión.
Una medición de tiempo sin un testigo de la carga del momento no mide la consulta: mide el rato.** Es la misma
disciplina que esta suite ya exige para las cifras de negocio, aplicada al reloj.

**Lo que esto cancela:** no hace falta ningún índice, y la operación de DDL sobre un millón de filas que se había
propuesto para la noche del 2026-12-16 **no se hizo** — se canceló antes, al remedir. Y lo que **no** cambia: las
razones por las que el padrón sigue en nueve proveedores son las de arriba (el REP no alcanza a los grandes y las altas
no tienen dueño asignado), no el rendimiento.


**Dos cosas más de la misma vista, que no se ven desde la pantalla.** `computed_at` es literalmente `now()`: la píldora
de frescura dirá **«hace un momento» siempre**, aunque la ingesta del ODS lleve días detenida — mide cuándo corrió la
consulta, no cuándo se actualizó el dato (ley 12). Y el filtro `btrim(c10) ~~* 'C%'` deja fuera a los proveedores de
**servicios** (`G*`), que el contrato de `[PGP.1]` sí nombra: no aparecen en «a quién le falta cuenta». **NO MEDIDO:**
cuánto dinero mueven.

**Toca a `[PGP.261]`:** conviene que el anexo AV §9.2 diga «la cuenta con la que ya se le pagó antes» en vez de «la
cuenta del proveedor», porque el padrón que ese rótulo sugiere cubre el 1.8 % del dinero (ley 12).

**Deuda que apareció al medir (ley 9):** `missing-accounts.engine.ts` existe **idéntico, 106 líneas**, en
`libs/finance/src/lib/supplier-payment-accounts/` y en `libs/commercial/src/lib/supplier-payment-accounts/`.

**NO MEDIDO:** si las cuentas que el OCR leyó son correctas —para saberlo hay que mirar los PDF, no la base—, cuántos de
los 213 siguen activos, y cuánto del dinero de los 42 se paga por un convenio o domiciliación que no necesita cuenta.

## Addendum — `AUD-DAT.47`: en 406 productos el costo de la ficha lleva el IEPS en unas sucursales y no en otras, y la mayoría tiene el que no cuadra con el precio (2026-12-20)

**Cómo salió.** En la fase CPK (`[CPK.0]`, la Suite escribe costos y precios en Kepler) se iba a emparejar las fichas
distintas entre sucursales con la mayoría de las nueve como árbitro. Antes se midió si la mayoría cuadra con el precio.

**Medido el 2026-12-20 en prod, sólo lectura** (`system_identifier` 7688376744939610156, `kepler_ods.kdii` de las 9
sucursales y `analytics.kepler_ficha_history`):

| Qué | Resultado |
|---|---|
| Productos que viven en las 9 con costo (`c77`) distinto entre sucursales | 419 |
| … que difieren exactamente en 8 %, el IEPS | **406**, 37 de ellos con venta en 30 días |
| Fichas de esos 406 con el costo **sin** IEPS que reproducen su precio (`c90` = costo × (1 + markup) × impuestos incluidos) | **1,021 de 1,021** |
| Fichas con el costo **con** IEPS que lo reproducen | **0 de 2,633** |
| Productos del catálogo con precio base distinto entre sucursales | 24: el precio está parejo; lo que se aparta es el costo |
| Cambios de costo de una sola sucursal en 60 días (sin el mismo cambio central visto otro día) | 234; **159 son exactamente el costo entre 1.08** |

**Lo que quiere decir:**
- **El precio está bien y el costo no.** La fórmula de Kepler supone el costo sin impuestos y le suma el IEPS al
  precio. En esos 406 productos, unas 6.5 de cada 9 fichas guardan el costo con el IEPS dentro.
- **Todo lo que lee `c77` de esas fichas ve un costo 8 % más alto que el que usó el precio:**
  - el margen y los avisos de «precio bajo su margen» de la Suite;
  - la valuación del inventario cuando falta `kdik`;
  - las comisiones de ruta vecinal (cantidad × `c77`);
  - el factor que se deriva del costo.
- **Alguien está corrigiendo sucursal por sucursal**, sin dueño ni registro: son los 159 ajustes entre 1.08.

Es la ley 2: el costo de la ficha no dice si lleva IEPS.

**Toca a `[CPK]` D7:** el árbitro del emparejamiento no puede ser la mayoría. Tiene que ser el costo que reproduce el
precio, con el visto de Contabilidad sobre si el costo de la ficha lleva IEPS (D10 de la fase).

**NO MEDIDO:**
- por qué camino entra el costo con IEPS: la lista del proveedor, una entrada de compra o una corrección masiva de
  fichas;
- quién hace los ajustes entre 1.08;
- el efecto en pesos sobre la valuación y las comisiones.

## Addendum — `AUD-DAT.48`: el gasto que escribe la Suite no suma sus «cargos sin IVA» al acumulado del acreedor, y cancelarlo a mano lo deja en negativo (2026-12-23)

**Cómo salió.** En R0 de `[PGP.265]` (cancelar desde la Suite el gasto `X-A-10`), Edgar midió en el Kepler vivo qué
deshace una cancelación hecha a mano. Todo cuadró con lo que escribe la Suite, salvo una columna de `kdxg` que Kepler
restó y que la Suite nunca había sumado.

**Medido el 2026-12-23 en prod, sólo lectura** (`system_identifier` 7688376744939610156, `kepler_ods.kdxg` y
`kepler_ods.kdxe` de las 9 sucursales, 2026):

| Qué | Resultado |
|---|---|
| Acreedores-mes con sólo gastos capturados a mano: `kdxg` `c10 + mes` = total − IVA (`kdxe.c11 − c13`) | **281 de 283** |
| Acreedores-mes con sólo gastos escritos por la Suite: esa columna en cero | **61 de 62** |
| Acreedores-mes con sólo pagos: suben los abonos `c35`–`c46` y nada más | 446 de 447 |
| Gastos vivos escritos por la Suite (noviembre y diciembre) que no sumaron su cifra | **901** |
| Acreedores con un gasto de la Suite cancelado a mano en diciembre que quedaron con `c22` en negativo | **7 de 7** (8 gastos) |
| Otros acreedores con `c22` en negativo, sin ningún gasto cancelado en diciembre | 12: otra causa, no medida |

**Lo que quiere decir:**
- `kdxg` `c11`–`c22` son los **cargos sin IVA de cada mes**. El escritor del gasto (`[PGP.123]` G.7,
  `kepler-gasto-sink.adapter.ts`) sólo sube los cargos con IVA (`c47`–`c58`) y las fechas. El mapa de `kdxg` en
  `ERP_KEPLER.md` nombraba abonos y cargos, pero no este juego.
- La deuda y la cuenta por pagar cuadran. Lo que queda corto es una estadística de Kepler por acreedor y por mes.
- Cada gasto de la Suite que una persona cancela en Kepler deja a su acreedor **por debajo de cero** en esa columna.

Es la ley 4: el acumulado no tenía su testigo contra los documentos.

**Toca a `[PGP.265]` D8:** arreglar el escritor y que la cancelación desde la Suite deshaga exactamente lo que escribió.
**D8b:** antes de corregir el pasado, preguntar a Contabilidad si algún reporte la usa.

**Estado (2026-12-23):** D8 está probado y ensayado en la 05, sin desplegar: el escritor suma esa columna y el vale guarda cuánto
(`finance.expense_proofs.kepler_expense_net_amount`). El hallazgo sigue abierto hasta verlo en un gasto real y resolver D8b.

**Estado (2026-12-28): D8 visto en gastos reales.** Está en prod desde el 24-dic. Medido en prod, sólo lectura
(`system_identifier` 7688376744939610156; `finance.expense_request_kepler_attempts`, `finance.expense_proofs`,
`kepler_ods.kdxe` y `kepler_ods.kdxg`):

| Qué | Resultado |
|---|---|
| Gastos escritos por la Suite el 22 y 23-dic (antes de D8) que guardaron su cifra | 0 de 80 |
| Gastos escritos por la Suite el 24 y 26-dic que guardaron su cifra | **138 de 138**, en las 9 sucursales |
| De esos, los que guardaron justo `kdxe.c11 − c13` de su cuenta por pagar | **138 de 138** (ninguno sin cuenta por pagar ni con dos) |
| Acreedor-sucursal de diciembre con gastos de D8 donde `c22` = gastos capturados a mano + gastos de D8 | 34 de 44 |
| De esos, los que en el mes sólo tienen gastos de D8 | 11 de 12 |

El que faltaba de los 12 es un acreedor de la 01 con un solo gasto en el mes, escrito con D8. Lo que le falta a `c22` es
exactamente una nota de crédito (`X-D-55`) **capturada a mano** el 24-dic y aplicada a ese gasto: Kepler subió el abono
del mes (`c46`) con el total de la nota y **además restó de `c22` su importe sin IVA** (`kdxe.c11 − c13` de la nota).

**Lo que quiere decir:** `c11`–`c22` no son sólo los cargos sin IVA del mes: son un **neto**, cargos sin IVA menos notas de
crédito sin IVA. Medido en un solo caso.
- D8 suma bien: lo que suma cada gasto es lo que guarda su vale.
- Toca a `[ECA.11]`: su escritor de la nota sube el abono y no resta esta columna. Encendido tal cual, dejaría el acumulado
  alto: el mismo hueco, al revés. Ver el [anexo de notas del SAT §8.16](FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md).
- Toca a `[PGP.265]` R1: una nota capturada en el mes sobre otro gasto del acreedor también achica la columna y puede frenar
  la cancelación de un gasto de D8 (se rechaza, no se fuerza). Un gasto con su propia nota aplicada ya lo frena D4 por su saldo.

El hallazgo sigue abierto hasta resolver D8b.

**NO MEDIDO:**
- qué reporte o proceso de Kepler lee `c11`–`c22`;
- de dónde vienen los otros 12 negativos;
- qué es `c23`–`c34`;
- si **toda** nota de crédito resta su importe sin IVA de `c10 + mes`, y de qué mes (el de la nota o el de la factura que
  rebaja; en el caso medido, los dos eran diciembre);
- los otros 9 acreedor-sucursal de diciembre que no cuadran (la comparación sólo sumó documentos `A`: pueden ser notas).
