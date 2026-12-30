<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->

# Decisiones de Arquitectura (ADR Log)

> Cada decisión técnica importante se registra como ADR (Architecture Decision Record). Formato simplificado: contexto → decisión → consecuencias.
>
> Convención: ADRs son **inmutables**. Si una decisión cambia, se agrega un nuevo ADR que la supersede, NUNCA se edita el original. Solo se actualiza el estado del original a "Superseded by ADR-XXX".

---

## ADR-000 — Plantilla

**Estado:** Plantilla (usar como base, copiar y reemplazar XXX)

**Fecha:** YYYY-MM-DD

**Contexto:** Qué problema/situación lleva a tomar una decisión. 2-4 líneas.

**Decisión:** Qué se decidió. 1-2 líneas claras.

**Alternativas consideradas:** 2-3 opciones rechazadas y por qué.

**Consecuencias:**
- ✅ Positivas
- ⚠️ Negativas / trade-offs
- 🔄 Reversible? Sí/No/Difícil

---

## ADR-001 — Tracking via markdown en repo (no Linear/Jira)

**Estado:** Aceptado

**Fecha:** 2026-05-26

**Contexto:** Single dev necesita tracking de progreso del roadmap a 18-24 meses. Las herramientas SaaS (Linear, Jira, Notion) agregan overhead y costo recurrente para un solo usuario.

**Decisión:** Tracking en archivos `.md` versionados con el código en `docs/IMPLEMENTACION/`. Kanban simple en `01_TRACKER_PROGRESO.md`.

**Alternativas consideradas:**
- **Linear**: excelente UX pero $8/usuario/mes innecesario para 1 persona.
- **GitHub Projects**: gratis pero la UI no es para roadmaps largos.
- **Notion**: gratis para 1 usuario pero divide la documentación entre código y plataforma externa.

**Consecuencias:**
- ✅ Documentación viaja con el código. Cualquier futuro dev clona y tiene todo el historial.
- ✅ Cero costo, cero login extra.
- ✅ Diffs de cambios son revisables en PRs.
- ⚠️ Sin UI bonita: hay que abrir el archivo y leer.
- ⚠️ Sin dashboards automatizados (hay que escribir métricas a mano si querés).
- 🔄 Reversible: migrar a Linear más adelante toma 1-2 días.

---

## ADR-002 — Orden de fases (limitaciones primero)

**Estado:** Aceptado

**Fecha:** 2026-05-26

**Contexto:** El plan original tenía 4 fases temáticas (Sales Intelligence, Comercio, Conversacional, Fintech). Sin embargo, la base actual tiene limitaciones que las harían frágiles: sin observability, sin queue, sin staging, sin CI, sin multi-tenant decision.

**Decisión:** Anteponer una **Fase A — Fundaciones** que arregla las limitaciones técnicas antes de iniciar cualquier feature nueva. Mantener WS scaling y ML en la **Fase I** al final, como el usuario solicitó.

**Alternativas consideradas:**
- **Empezar features de inmediato**: rechazado porque cada feature mayor amplificaría las debilidades actuales (sin queue, sin tests).
- **Big-bang refactor + features en paralelo**: rechazado porque single dev no escala.

**Consecuencias:**
- ✅ Las fases posteriores son más rápidas porque la base aguanta.
- ✅ Cada item de Fase A reduce riesgo operacional.
- ⚠️ 6-8 semanas iniciales sin features visibles para stakeholders.
- 🔄 Reversible: en cualquier momento podés saltar a una fase de feature si surge urgencia.

---

## ADR-003 — Decisión: single-tenant vs multi-tenant (SUPERSEDED)

**Estado:** ❌ Superseded by ADR-010

**Fecha original:** 2026-05-26

**Razón del cambio:** Se decidió la opción multi-tenant explícitamente — ver ADR-010.

---

## ADR-010 — Multi-tenancy ACEPTADO con DB nueva limpia

**Estado:** ✅ Aceptado

**Fecha:** 2026-05-26

**Contexto:**
- La DB actual asume Mega Dulces como única organización (no tiene `tenant_id`).
- El audit reveló deuda técnica significativa en el schema actual (audit fields fragmentados, naming inconsistente de roles, migraciones no idempotentes, etc.).
- La visión de plataforma B2B integral (ver `PLAN_PLATAFORMA_B2B.md`) eventualmente sirvirá a múltiples distribuidoras como SaaS.
- Yom.ai (benchmark de referencia) opera multi-tenant sirviendo a 20+ marcas desde la misma plataforma.

**Decisión:**

1. **Crear una DB Postgres NUEVA** con schema multi-tenant desde el origen.
2. **Patrón de tenancy**: **shared DB + `tenant_id` en TODAS las tablas** (Opción 1 estándar SaaS).
3. **DB actual queda en paralelo** sirviendo a producción hasta que se complete la migración. Sin downtime hard.
4. **Mega Dulces es el primer tenant** (`tenant_id = 'mega_dulces'`, UUID estable).
5. **Migración de data**: scripts que copian de DB legacy → DB nueva con `tenant_id` poblado.
6. **Cuando la nueva DB esté lista y validada**, se hace cutover: el API apunta a la nueva DB, la vieja queda como backup read-only por 30 días.

**Alternativas consideradas y rechazadas:**

- **A. Single-tenant permanente**: descartada — cierra la puerta a vender el sistema como SaaS.
- **B. Multi-tenant in-place sobre la DB actual**: descartada — arrastra toda la deuda técnica del audit. Sería refactor más doloroso que empezar limpio.
- **C. Schema-per-tenant**: descartada — complejidad de gestión (50 schemas si llegan 50 tenants), problemas con migraciones, sin beneficio claro vs shared DB con `tenant_id`.
- **D. DB-per-tenant**: descartada — overhead operativo enorme, costo infra multiplicado, JOINs cross-tenant imposibles (que sí queremos para reportes agregados internos).

**Implicaciones técnicas:**

| Aspecto | Cómo se implementa |
|---|---|
| **Tabla `tenants`** | Nueva tabla con `id`, `slug` (unique, ej: 'mega_dulces'), `nombre`, `activo`, `plan`, `created_at`. |
| **`tenant_id` en cada tabla** | UUID FK a `tenants(id)`, NOT NULL, índice en cada tabla. |
| **JWT carga `tenant_id`** | Al login se identifica el tenant del usuario; el `tenant_id` viaja en cada request. |
| **Row-Level Security (RLS)** | Postgres RLS opcional para defense-in-depth — políticas que filtran automáticamente por `tenant_id` aunque el código tenga bugs. |
| **Middleware `TenantContextInterceptor`** | NestJS intercepta cada request, extrae `tenant_id` del JWT, lo inyecta en CLS/AsyncLocalStorage. Servicios Knex usan ese contexto automáticamente. |
| **Tests de aislamiento** | Tests obligatorios para verificar que un tenant NUNCA puede leer/escribir data de otro. |

**Consecuencias:**

- ✅ **Plataforma lista para SaaS** desde día 1. Onboarding de nuevo tenant = INSERT en `tenants` + crear usuarios.
- ✅ **Schema limpio** — sin arrastrar deuda técnica del legacy.
- ✅ **Audit fields consistentes** desde el inicio (todas las tablas tienen `created_at`, `updated_at`, `updated_by`, `deleted_at`, `deleted_by`, `tenant_id`).
- ✅ **Naming consistente** — snake_case en todo, sin `Jefe_M`.
- ⚠️ **Doble DB en paralelo** durante la transición (1-3 meses).
- ⚠️ **Plan de migración de data** debe ser cuidadoso — visitas históricas, fotos, scoring, todo debe migrar sin pérdida.
- ⚠️ **+20% trabajo inicial** vs single-tenant.
- 🔄 **Reversible**: si el approach falla, la DB legacy sigue ahí.

**Plan de implementación:**

Detallado en `FASES/FASE_A0bis_MULTITENANT_NEW_DB.md` (nuevo). Sprint **A.0-multitenant** se inserta antes del Sprint A.0bis del plan correctivo del audit, porque tiene más sentido aplicar las correcciones del audit directamente sobre el schema nuevo limpio que sobre el legacy.

**Acciones inmediatas:**

- [ ] Crear servicio Postgres nuevo en Railway para esta nueva DB.
- [ ] Definir schema multi-tenant inicial (migraciones desde cero).
- [ ] Diseñar mecanismo de `TenantContextInterceptor` para NestJS.
- [ ] Plan de migración de data legacy → nueva DB (script + validación).

---

## ADR-004 — Integración con ERP Kepler (SUPERSEDED)

**Estado:** ❌ Superseded by ADR-009

**Fecha original:** 2026-05-26

**Razón del cambio:** Se asumió que Kepler usaba SQL Server (común en su instalación típica). Mega Dulces confirmó que su Kepler usa **PostgreSQL**, lo que cambia significativamente la arquitectura de integración.

---

## ADR-009 — Integración con ERP Kepler (Postgres)

**Estado:** Aceptado

**Fecha:** 2026-05-26

**Contexto:** Mega Dulces usa Kepler ERP con backend **PostgreSQL** (no SQL Server como se asumió originalmente). Esto cambia el approach de integración significativamente para mejor.

**Decisión:**
1. **Conexión directa al Postgres de Kepler con usuario read-only**. Mismo driver `pg` que ya usamos (sin nuevo `mssql`).
2. **Evaluar `postgres_fdw`** (Foreign Data Wrapper) para queries cross-database. Permite hacer JOIN entre nuestra app y Kepler en SQL puro, sin copiar data.
3. **Mantener tablas espejo en schema `commercial.*` para data caliente** (catálogo, precios) que se consulta MUCHO. Sync con BullMQ.
4. **Stock real-time vía `postgres_fdw`**: queries pasan por foreign tables sin cache, garantizando precisión al checkout.
5. Si Kepler está en la misma instancia Postgres (consultar a TI): podemos usar **schemas separados** (`kepler.*` y `commercial.*` en una sola DB). Aún mejor performance.

**Alternativas consideradas:**
- **Replicación lógica** (Postgres logical replication): valioso si necesitamos data al-segundo de Kepler. Más complejo de setup pero superior a sync nocturno.
- **Sync nocturno puro** (idea original): suficiente para catálogo, frágil para stock.
- **Vista materialized en Postgres de Kepler**: requiere permisos de write en Kepler (típicamente bloqueado).

**Consecuencias:**
- ✅ **Stack único (Postgres)** → menos drivers, menos partes que fallan.
- ✅ **`postgres_fdw` permite stock real-time** sin sync delay.
- ✅ **Posibilidad de replicación lógica** futura para acercar a real-time.
- ✅ **Knex sigue siendo el query builder** (sin cambiar tecnología).
- ⚠️ Si Kepler cambia su schema en un upgrade, nos rompe. Mismo riesgo que MSSQL, pero mitigable con view layer en Kepler.
- ⚠️ Permiso de TI para conectar al Postgres de Kepler (mismo bloqueante que MSSQL hubiera tenido).
- 🔄 Reversible a sync puro si `postgres_fdw` da problemas de performance.

**Acciones para validar antes de Sprint B.0:**
- [ ] Confirmar versión de Postgres en Kepler.
- [x] ✅ **Confirmado 2026-05-26**: la nueva DB `postgres_platform` se crea en el **mismo servidor que Kepler** (host LAN `192.168.0.245:5432`). Esto habilita opciones premium:
  - **Si son la misma instancia Postgres**: usar schemas separados (`kepler.*` + `app.*`) sin overhead. Mejor performance posible.
  - **Si son instancias separadas en el mismo server**: `postgres_fdw` con latencia ~0 (loopback). Sin overhead de red.
- [ ] Validar si Kepler corre en la misma instancia Postgres o en una distinta dentro de `192.168.0.245`.
- [ ] Validar disponibilidad de extensión `postgres_fdw` (viene por default desde PG 9.3+).
- [ ] Obtener credenciales de usuario read-only con permisos en las tablas Kepler.

---

## ADR-005 — Stack mobile (Ionic actual vs React Native nuevo)

**Estado:** ✅ Aceptado (2026-05-26)

**Fecha:** 2026-05-26

**Contexto:** App mobile actual está embebida en `apps/view` vía Capacitor (Angular + PrimeNG + Dexie). Yom.ai (referencia) usa React Native. Al agregar el módulo "toma de pedidos" para fuerza de ventas (Sprint D.2), hay que decidir si extender lo actual o crear `apps/mobile-sales` separado en RN.

**Decisión:** **Extender `apps/view` con módulo `vendor/` y rutas `/vendor/*` mobile-first**. Sin app RN separada por ahora.

**Razonamiento:**
1. Capacitor + Dexie ya están configurados y funcionando para capturistas.
2. 1 sólo dev (Edgar) — agregar RN duplica stack a mantener (Angular + RN, dos toolchains de build, dos sistemas de assets).
3. PrimeNG ya tiene componentes mobile-friendly (Card/InputNumber/Table responsive).
4. Reuso de `PortalService`, `AuthService`, guards y `environment.ts` — sin duplicar API client.
5. Si en el futuro hace falta UX nativo profundo (cámara avanzada, geofencing, push background), se puede crear app RN entonces; el backend ya está listo y multi-tenant.

**Alternativas consideradas y rechazadas:**
- **B. Separar a `apps/mobile-capturistas` (Ionic) + `apps/mobile-sales` (RN nuevo)**: dos stacks, doble esfuerzo de mantenimiento, no justificable con 1 dev.
- **C. Extender a `apps/mobile-capturistas` (Ionic) + agregar "Sales" como módulo más en el mismo Ionic separado**: complejidad organizacional sin ganancia técnica vs A.

**Consecuencias:**
- ✅ Reuso de toda la infra (auth, environment, PrimeNG, Dexie, Capacitor build, deploy).
- ✅ El módulo `vendor/` con `vendor-shell` (sin sidebar, bottom-nav) ofrece UX mobile-first sin requerir framework nuevo.
- ✅ Web responsive + Capacitor en dispositivos → mismo código corre en navegador (desktop/mobile) y en APK Android.
- ⚠️ `apps/view` se vuelve más grande — mitigable con lazy-load de módulos (ya hecho).
- ⚠️ Performance Angular en mobile es buena pero no nativa — si surgen problemas, evaluar RN/Flutter en futuro.
- 🔄 Reversible: el backend NO depende del frontend. Migrar a RN futuro sólo requiere reimplementar UI consumiendo los mismos endpoints REST + WS.

---

## ADR-006 — WhatsApp BSP

**Estado:** ✅ Aceptado (2026-07-24) — **Meta Cloud API directo**

**Fecha:** 2026-07-24

**Contexto:** WhatsApp Business API requiere un canal. Opciones para LATAM: Meta Cloud API directo, 360dialog, Wati, Gupshup, Twilio.

**Decisión:** **Meta WhatsApp Cloud API directo** (sin BSP intermediario).

**Razonamiento:**
- **Costo mínimo:** solo la tarifa de conversación de Meta, sin markup por mensaje (Twilio/Wati cobran encima). Con el volumen esperado del piloto (bot arma / humano confirma, un número por sucursal) la diferencia es material.
- **Control total** del webhook y del emisor — encaja con el patrón de la app (todo in-house, monolito Nest, `libs/*` propios). No dependemos de la UI ni del rate-limit de un tercero.
- La app ya tiene `axios` (llamadas HTTP a Cloud API) e infra de webhooks/firma HMAC trivial de montar en un controller Nest.
- El único costo real es el onboarding (app de Meta + verificación de WhatsApp Business + número dedicado), que es un trámite de una sola vez.

**Aislamiento del riesgo de vendor:** la integración vive detrás de un puerto abstracto **`WhatsAppPort`** (`libs/whatsapp`). El adaptador Meta (`MetaCloudWhatsAppAdapter`) es una implementación; existe un **`SimulatorWhatsAppAdapter`** para construir y probar todo el flujo conversacional sin BSP. Cambiar a 360dialog/Twilio en el futuro = un adaptador nuevo, sin tocar el motor conversacional.

**Requisitos operativos (Edgar, fuera de código):** app en Meta for Developers + WhatsApp Business verificado + número dedicado + `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_ACCESS_TOKEN` (permanente), `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` (para validar la firma). Plantillas de mensaje aprobadas para iniciar conversación fuera de la ventana de 24 h.

---

## ADR-007 — Selección de LLM para bot conversacional

**Estado:** ✅ Aceptado (2026-07-24) — **Anthropic Claude Haiku 4.5** (tool-use)

**Fecha:** 2026-07-24

**Contexto:** El bot conversacional necesita un LLM con tool calling en español. Opciones: Anthropic Claude, OpenAI GPT, Google Gemini, open-source.

**Decisión:** **Claude Haiku 4.5 con tool-use**, mismo modelo y patrón que ya usa el proyecto (`LlmExtractorService`, Thot Chat, Maat). Cero reinvención: reusa `ANTHROPIC_API_KEY`, el wrapper de `api.anthropic.com/v1/messages` y el fallback heurístico ya probados.

**Razonamiento:**
- **Consistencia:** ya es el estándar de facto (ADR-011/026/028). Un solo proveedor, un solo secreto, una sola forma de tool-use.
- **Costo/velocidad:** Haiku es barato y rápido, apto para conversación. Si un turno necesita más razonamiento (p. ej. resolver un pedido ambiguo), se puede escalar a Sonnet-think puntual como ya hace Maat.
- **El LLM NO toca el dinero (ADR-016):** el bot arma el carrito en lenguaje natural, pero **la resolución producto→SKU→precio y el total los calcula el motor determinista** (catalog-search + Match-AI de Fase K + pricing). El LLM solo orquesta la conversación y llama tools; nunca inventa precios ni confirma cobros.

---

## ADR-008 — Partner financiero para YomWallet

**Estado:** Pendiente — decidir en Fase D

**Fecha:** _(por completar)_

**Contexto:** Para wallet con depósitos a tendero se requiere partner regulado en México.

**Alternativas a evaluar:**
- **Conekta**: pasarela de pagos + dispersión, MX.
- **Mercado Pago Business**: cubre flow completo, costos por transacción.
- **BBVA API Business**: bancarización formal, requiere relación corporativa.
- **Clip**: enfoque comercios, menos enterprise.
- **Stripe Connect**: limitado en MX para algunos use cases.

---

## ADR-011 — Provider de embeddings: Voyage AI `voyage-3`

**Estado:** ✅ Aceptado

**Fecha:** 2026-05-27

**Contexto:**
- Fase K (AI product match en captures) necesita embeddings vectoriales del catálogo TM (`products.nombre`) para hacer similarity search semántica vía pgvector.
- Anthropic Claude **no genera embeddings** — hay que elegir provider externo o local.
- Catálogo Mega Dulces hoy ~1000 SKUs en español MX, crecerá a ~5k al onboardear más tenants.

**Decisión:** Voyage AI con modelo **`voyage-3`** (1024 dimensiones, multilingual, alignment recomendado por Anthropic).

**Alternativas consideradas:**
- **Voyage `voyage-3-lite`** (512 dims): más barato y rápido pero margen de calidad menor — descartado para evitar refactor cuando catálogo crezca.
- **OpenAI `text-embedding-3-small`** (1536 dims): calidad comparable, pero suma otro proveedor / cuenta / billing — innecesario teniendo Voyage alineado con Anthropic.
- **Local sentence-transformers** (Python sidecar): $0 ongoing pero complica infra Railway (Docker custom, healthcheck, scaling) — no escala para 1 dev.

**Consecuencias:**
- ✅ Mismo provider ecosystem que Anthropic (1 cuenta de billing + 1 API key adicional).
- ✅ Multilingual español MX excelente, maneja acentos / abreviaciones / typos del nombre de producto.
- ✅ Costo trivial: ~$0.02 backfill 1k SKUs; ~$0.0001 por query online.
- ✅ Index pgvector HNSW sobre 1024 dims es performante para escala ≤100k SKUs (no hace falta IVFFLAT).
- ⚠️ Dependencia externa: si Voyage cae, el feature degrada al search clásico (acceptable, no blocker).
- ⚠️ Necesita `VOYAGE_API_KEY` en `.env` + Railway secrets.
- 🔄 Reversible: el campo `embedding vector(1024)` se puede re-generar con otro provider si dimensión coincide (o se altera con `ALTER COLUMN TYPE vector(NEW_DIMS)` perdiendo data).

---

## ADR-012 — pgvector en DB legacy, portar con la tabla cuando se migre a multi-tenant

**Estado:** ✅ Aceptado

**Fecha:** 2026-05-27

**Contexto:**
- Catálogo TM (`brands` + `products`) vive hoy en DB legacy, NO en la DB multi-tenant nueva (`postgres_platform`). La migración Fase A.0mt solo movió `auth/users/roles`; las tablas TM siguen pendientes.
- Fase K (AI product match) necesita pgvector + columna `embedding` en `products`.
- Postergar Fase K hasta migrar TM a multi-tenant retrasa el feature ~2 semanas mínimo.

**Decisión:** Instalar `CREATE EXTENSION vector` y agregar `embedding` a `products` **en la DB legacy** ahora. Cuando se migre TM a la DB multi-tenant (sprint futuro tipo A.0mt.6), la columna `embedding` viaja con la tabla en el script de copia y se recrea el HNSW index del lado nuevo.

**Alternativas consideradas:**
- **Migrar TM a multi-tenant primero, luego pgvector**: bloquea Fase K 2 semanas mínimo, sin valor entregable. Rechazado.
- **Dual-write a ambas DBs ahora**: complejidad innecesaria, single source of truth se rompe.
- **No usar pgvector, hacer similarity search en JS**: O(N) por query sobre 1000+ SKUs en backend, latencia mata el UX mobile. Rechazado.

**Consecuencias:**
- ✅ Fase K arranca inmediatamente.
- ✅ El feature funciona contra DB legacy (que es donde hoy se hace todo TM en prod).
- ⚠️ Cuando migremos TM a multi-tenant: hay que extender el script de copia para mover la columna `embedding` (1 línea más en SELECT/INSERT) + recrear el HNSW index del lado destino. Trivial.
- ⚠️ La extensión `vector` debe estar en ambos servidores (legacy actual + DB nueva futura). Verificado: Railway Postgres + Postgres local 18.4 lo soportan.
- 🔄 Reversible: la columna `embedding` se puede dropear sin afectar el resto del catálogo (degradación a search clásico).

---

## ADR-013 — Estado intermedio `pending_approval` en state machine de orders (flujo B2B)

**Estado:** ✅ Aceptado

**Fecha:** 2026-06-02

**Contexto:**
- Pre-existente: `commercial.orders.status` solo tenía `draft → confirmed → fulfilled` (+ `cancelled` desde varios). El cliente B2B confirmaba y el order saltaba directo a `confirmed`, reservando stock sin que el vendedor revisara.
- Necesidad de negocio: el vendedor en Mega Dulces debe **revisar** cada pedido confirmado por el cliente antes de comprometer stock real para preparación. En especial debe poder **recortar** cantidades cuando el cliente pidió más de lo realista.
- El cambio aterrizó en commit `edff610` (migraciones `20260528100000_orders_add_pending_approval_status.js` + `20260529082000_*` + `20260529100000_order_lines_requested_quantity.js`) pero la regression suite no se actualizó al mismo tiempo — 7/19 suites quedaron rojas hasta el cierre 2026-06-02.

**Decisión:** Adoptar el state machine ampliado:

```
draft → pending_approval → confirmed → fulfilled
                                     ↘
                                       cancelled  (desde draft / pending_approval / confirmed)
```

Reglas:
- `POST /commercial/orders/:id/confirm` (cliente, permiso `COMMERCIAL_ORDERS_CREAR`) → `draft → pending_approval`. **Reserva stock** en este punto (no en confirmed). Líneas snapshot `quantity` en `requested_quantity`.
- `POST /commercial/orders/:id/approve` (vendedor, permiso `COMMERCIAL_ORDERS_CONFIRMAR`) → `pending_approval → confirmed`. **No mueve inventario** (ya reservado).
- En `pending_approval` el vendedor solo puede **recortar** cantidades (≤ `requested_quantity`), nunca aumentar. Editar la línea ajusta la reserva atómicamente.
- `fulfill()` sigue siendo `confirmed → fulfilled` y consume stock (vía hook desde `LogisticsShipmentsService.close()` cuando es la última shipment del order).
- `cancel()` libera reservas si el order estaba en `pending_approval` **o** `confirmed`.

**Alternativas consideradas:**
- **Mantener 3 estados + flag `needs_review` boolean**: split de truth source → bugs de consistencia. Rechazado.
- **Reservar stock solo al `approve()`**: ventana donde cliente confirma pero stock no está protegido → otro cliente puede comprar lo mismo. Rechazado.
- **Notificar al vendedor con alerts WS y dejar `confirmed` como antes**: no impide stock comprometido a pedidos no revisados. Rechazado.

**Consecuencias:**
- ✅ Vendedor tiene cola explícita `WHERE status='pending_approval'` para revisar.
- ✅ `requested_quantity` audita cuánto pidió el cliente vs. cuánto se aprobó.
- ✅ Alerts WS: `emitLargeOrder` dispara en `confirm()`; `emitOrderConfirmed` dispara en `approve()`; `emitOrderFulfilled` igual que antes.
- ⚠️ Frontend `portal/` y `vendor/` deben mostrar el nuevo estado intermedio (validación visual pendiente).
- ⚠️ Tests (B.1, B.3.2, J.6.1, J.8, C.4, D.1, D.4) ajustados para llamar `/approve` entre `/confirm` y `/fulfill`. Regression 19/19 verde al cierre.
- 🔄 Reversible: la migración `up` tiene `down` que UPDATEa cualquier order `pending_approval → confirmed` antes de quitar el valor del CHECK constraint. Data preservada.

**Bug colateral detectado y corregido en el mismo cierre:** `apps/api/src/shared/ability/ability.factory.ts` **nunca tuvo** mappings para los Permission `COMMERCIAL_*` ni `LOGISTICS_*`. El `RolesGuard` chequea `permissionToSubject[perm]` y devuelve `false` si el mapping no existe → 403 silencioso para CUALQUIER role no-admin sobre endpoints comerciales/logística. `superoot` pasaba sólo porque su permiso `REPORTES_VER_GLOBAL` activa `can('manage', 'all')`. Fix: agregados 28 mappings (subjects nuevos: `commercial_customers`, `commercial_warehouses`, `commercial_pricing`, `commercial_inventory`, `commercial_orders`, `commercial_payments`, `commercial_promotions`, `commercial_televenta`, `logistics_fleet`, `logistics_shipments`, `logistics_guides`, `logistics_expenses`, `logistics_payroll`, `logistics_config`) en `ability.types.ts` + `ability.factory.ts`. Verificado E2E con `cliente_demo` (rol `customer_b2b`) en portal.

---

## ADR-014 — App del Portal B2B: Capacitor (Android primero), no Ionic; extraer a `apps/b2b-portal`

**Estado:** ✅ Aceptado (2026-06-03)

**Fecha:** 2026-06-03

**Contexto:** El Portal B2B hoy es una web Angular responsive (standalone + PrimeNG + Tailwind) embebida en `apps/view` bajo `/portal/*`, online-only, ya mobile-first (shell propio con bottom-nav + FAB). Se evalúa convertirlo en app descargable con 3 drivers: **presencia en tiendas**, **push notifications** y **funcionar offline**. Se consideró Ionic, React Native y Flutter.

**Decisión:** **App nativa con Capacitor reusando el portal Angular — NO Ionic ni RN/Flutter.** Refinamientos elegidos:
- **Extraer el portal a `apps/b2b-portal`** (build propio, core compartido vía `libs/`) en vez de envolver `apps/view`. Razón: el binario nativo empaqueta TODO el bundle web on-device; envolver `apps/view` metería el panel admin dentro del celular del cliente (peso + UI interna expuesta).
- **Android primero** (compila en Windows, Play Store). iOS diferido (requiere macOS/Xcode o cloud build; dev está en Windows).
- **Offline = catálogo de solo lectura** (cachear productos/precios/cliente con Dexie para navegar sin señal); el pedido se envía online. El offline-ordering completo (outbox + resolución de conflictos precio/stock + idempotencia) queda diferido por costo (~semanas).

**Razonamiento:**
1. Capacitor ya está en el stack; Ionic solo agregaría una librería UI que obligaría a reescribir la UI PrimeNG/Tailwind ya funcional — semanas tiradas a la basura por ~0 ganancia (el shell ya se siente nativo).
2. 1 solo dev — minimizar stacks (consistente con ADR-005).
3. Reuso ~100% del portal Angular y del backend REST `commercial/*` multi-tenant (auth-mt, ownership por `customer_b2b`).
4. La infra Dexie/offline ya existe (la usa Trade Marketing); el catálogo de solo lectura reusa esos patrones con bajo costo.

**Alternativas rechazadas:**
- **Ionic (rewrite UI):** reescribir todo en componentes Ionic; alto costo, reuso ~30%, sin beneficio real sobre Capacitor que ya se tiene.
- **React Native / Flutter:** segundo stack, reuso 0, insostenible con 1 dev.
- **Envolver `apps/view`:** rápido para piloto pero empaqueta el admin en el binario del cliente.
- **Offline-ordering completo en v1:** costo desproporcionado (conflictos de precio/stock + idempotencia) para el MVP.

**Consecuencias:**
- ✅ App Android en Play Store reusando el portal; iOS reactivable cuando haya Mac/cloud build (backend ya listo).
- ✅ Push vía Capacitor Push + FCM; backend suma registro de device tokens + hooks en ciclo de pedido (complementa `AlertsGateway`/WS).
- ✅ Catálogo navegable offline; pedido online.
- ⚠️ Extraer a `apps/b2b-portal` exige mover core (`AuthService`, `ThemeService`, `HapticService`, `PermissionsService`, interceptor, `environment`) a `libs/` — ~1 semana de setup.
- ⚠️ Push masivo y sync futuro se beneficiarían de Redis/colas (ligado a la decisión de no-Redis-hasta-Fase-F).
- 🔄 Reversible: el backend no depende del frontend; el portal puede seguir viviendo como ruta web en paralelo a la app.

**Roadmap propuesto (fases):**
1. Extraer `apps/b2b-portal` (core → `libs/`, Nx app nueva, build web verde).
2. Capacitor Android + íconos/splash + Play Store (cuenta dev, privacy policy, screenshots).
3. Push FCM (plugin + endpoint registro de tokens + envío + hooks confirm/approve/fulfill/promos).
4. Offline catálogo solo-lectura (cache Dexie de productos/precios/cliente + estrategia de refresh).
5. (Diferido) iOS · offline-ordering completo.

---

## ADR-016 — Motor de Inteligencia Comercial: el motor decide, el agente comunica, el LLM fuera del camino del dinero

**Estado:** ✅ Aceptado (2026-06-10)

**Fecha:** 2026-06-10

**Contexto:**
- Comparativa vs yom.ai (2026-06-10): ~18 capacidades pedidas (optimización de ruta, prospección, ciclo de vida del cliente, recomendación/pedido sugerido, promos por cadencia, canales WhatsApp/push/teléfono, auto-atención, agente AI). Auditoría del código mostró que ~60% del sustrato ya existe disperso (RecommendationsService, AI Order Builder con Haiku, pgvector con 1278 SKUs, analytics MVs, AlertsScanner cron, Socket.IO+Redis, commercial.promotions, TenantContext/RLS).
- Riesgo: construir las 18 como features sueltas produce 18 cosas que no se hablan entre sí. yom.ai no es 18 features; es **un motor de decisión + un agente que lo conversa + canales que lo entregan + un loop de feedback**.
- La regla de oro del usuario: **quitarle tiempo de toma-de-pedido al vendedor para liberar tiempo de prospección/nuevos clientes.** Eso es un problema de decisión automatizada, no de UI.

**Decisión:** Construir **un Motor de Inteligencia Comercial** en 5 capas, con dos invariantes duros:

1. **El motor decide, el agente comunica.** La decisión de *qué* ofrecer / *qué* promo / *qué* ruta / *qué* cliente atender hoy la toma un **motor determinista** (SQL + scoring explicable), no el LLM. El **agente AI** (Claude Haiku) decide *cómo decirlo* y maneja la conversación abierta; llama al motor vía tools (function calling) y **nunca inventa data**.
2. **El LLM nunca toca el dinero.** Precios, stock y commit de pedidos viven en el camino determinista existente (`commercial-orders`). El agente *propone* un borrador; el motor *valida y ejecuta*. El LLM jamás computa un precio ni compromete inventario.

Capas:

| Capa | Qué hace | Determinista / AI |
|---|---|---|
| 0 — Customer 360 (feature store) | Estado por cliente: RFM, cadencia, próxima compra estimada, stage, afinidad, churn, geo. Refresh nightly + incremental. | Determinista |
| 1 — Motor de Decisión | Next-Best-Action, canasta sugerida, promo óptima, ruta óptima + prospectos, canal+timing. | Determinista (scoring) |
| 2 — Agente AI | Pedido conversacional, explicación de recomendaciones, copiloto de vendedor/televenta. Tool-belt compartido + RAG pgvector. | AI (Claude Haiku) |
| 3 — Canales / Orquestación | Entrega el NBA por WhatsApp/push/portal/vendor/televenta. Frequency capping anti-spam. | Determinista + cron/colas |
| 4 — Feedback loop | Cada oferta → resultado (abrió/pidió/ignoró) → reajusta pesos del scoring. | Determinista (estadística) |

3. **Build por rebanada vertical, no fundación horizontal.** Primer entregable = un caso end-to-end fino que toca las 5 capas (reorden inteligente por cadencia → pedido pre-armado → push/portal → feedback). Se ensancha después. Razón: validar la arquitectura completa con valor real en 1-2 sprints en vez de sobre-construir capas que nadie usa todavía.

4. **Empezar heurístico/estadístico, NO ML entrenado.** Cadencia = mediana de gaps entre pedidos; stage = reglas sobre recency vs cadencia; churn = score estadístico. El ML real ya está planeado en Fase I (credit risk) cuando exista data histórica suficiente. El motor v1 no entrena modelos.

**Alternativas consideradas:**
- **Construir las 18 capacidades como features independientes:** rechazado — silos que no comparten estado del cliente ni feedback; imposible orquestar "oferta correcta / canal correcto / momento correcto".
- **Agente AI mega-autónomo que decide y ejecuta (LLM en el camino del dinero):** rechazado — no auditable, riesgo de alucinar precios/stock, caro a volumen, frágil para multi-tenant. El LLM como interfaz (no como decisor) es más barato, explicable y seguro.
- **Fundación horizontal (Customer 360 + Motor completos antes de tocar canales):** rechazado por el usuario — valor tarda 4-5 sprints, riesgo de sobre-construir. Se eligió rebanada vertical.
- **Entrenar modelos ML desde v1:** rechazado — no hay suficiente data histórica limpia aún; heurísticas estadísticas dan el 80% del valor a costo ~0.

**Consecuencias:**
- ✅ Una sola fuente de verdad del cliente (Customer 360) de la que leen recomendación, promos, ruta, alertas y agente.
- ✅ Reuso de ~60% del sustrato existente (Haiku, pgvector, RecommendationsService, AlertsScanner, promotions, MVs).
- ✅ LLM barato y auditable; el camino del dinero queda determinista (sin regresión de confianza).
- ✅ Ataca directo la regla de oro: el motor pre-arma el pedido recurrente → el vendedor deja de capturarlo a mano.
- ⚠️ Customer 360 es prerequisito de casi todo lo proactivo; si se hace mal, contamina todas las capas de arriba.
- ⚠️ El feedback loop sin frequency capping puede degenerar en spam — el capping es parte del MVP, no diferible.
- ⚠️ WhatsApp (canal de mayor retorno) sigue dependiendo de la Fase F formal (BSP + BullMQ); el motor se diseña channel-agnostic para que enchufar WhatsApp sea aditivo.
- 🔄 Reversible: cada capa es un servicio independiente; se puede apagar el agente y dejar el motor sirviendo NBA crudo, o apagar un canal sin tocar el motor.

**Plan de implementación:** Detallado en [`FASES/FASE_M_MOTOR_INTELIGENCIA.md`](FASES/FASE_M_MOTOR_INTELIGENCIA.md). Rebanada vertical V1 = "Reorden inteligente".

---

## ADR-017 — Autodetección de llegada del vendedor: geo en customers + detección por lista + doble anti-traslape

**Estado:** ✅ Aceptado (2026-06-10)

**Fecha:** 2026-06-10

**Contexto:**
- Modo Vendedor v2 (`/vendor`) ya muestra la cartera en orden de visita y los pedidos pendientes por cliente (cross-canal, con `is_preventa`). Falta cerrar el loop de campo: que al **llegar físicamente** a un cliente se autodetecte (como `/capture` detecta la tienda por GPS) y se le avise si **ya hay un pedido pendiente** (preventa del portal o de campo) para **no duplicarlo**.
- Hallazgo: `commercial.customers` **no tenía** lat/lng (solo address JSONB). `commercial.vendor_visits` ya tenía columnas geo (nullable, sin usar). El check-in backend ya aceptaba coords pero el frontend no las mandaba. El patrón GPS+Haversine de `/capture` (radio 30 m, online `/stores/nearby` + fallback offline) es reutilizable.

**Decisión:**
1. **`commercial.customers` gana `latitude`/`longitude`** (DECIMAL 9,6, igual que `vendor_visits`), nullable. Poblado **capture-on-visit**: el GPS del vendedor al hacer check-in backfilea las coords canónicas del cliente (decisión del usuario: bootstrap orgánico, sin geocodificar ~2944 clientes a mano). Índice parcial `WHERE lat/lng NOT NULL`.
2. **Detección por lista rankeada, no por punto único.** `GET /vendor-routes/nearby?lat&lng&radius` devuelve los clientes de la **cartera** (scoped por `vendor_sales_routes`) con coords, ordenados por distancia (Haversine en SQL), filtrados por radio. Radio default **80 m** (clientes más dispersos que tiendas + drift GPS + estacionar). Si hay varios dentro del radio, la UI desambigua (mismo patrón que `nearbyStores`).
3. **Doble anti-traslape** (el detalle crítico que pidió el usuario):
   - **De coordenadas:** al backfillear/setear coords, guard Haversine contra los OTROS clientes; si cae a < **25 m** de uno distinto → NO guarda, devuelve `conflict` para que el vendedor desambigüe (o `force` para confirmar). Mantiene la detección no ambigua.
   - **De pedidos:** el take-order detecta los pendientes del cliente (`pending_approval`/`confirmed`, cualquier canal) y **avisa + reusa** — no bloquea (un 2do pedido con otra fecha es legítimo). Default = abrir el existente.
4. **`GeolocationService` compartido** (GPS one-shot) extraído a `core/services`, reusado por `/vendor` y disponible para `/capture` — una sola implementación, sin drift.
5. **Online-first** (decisión del usuario): el cache offline de coords de cartera + cola de backfill se difiere, consistente con D.2.3 ya diferido.

**Alternativas consideradas:**
- **Reusar `/stores/nearby` (tiendas trade) para el vendedor:** rechazado — la cartera del vendedor es `commercial.customers`, no `trade.stores`; entidades distintas con distinto scoping (rutas de venta vs zonas).
- **Geocodificar el maestro de clientes de entrada (manual/importer):** rechazado para v1 — ~2944 clientes; el capture-on-visit puebla solo lo que el vendedor realmente visita. (Edición manual en admin queda como ensanche.)
- **Bloqueo duro de pedido duplicado:** rechazado — impediría un 2do pedido legítimo (otra fecha); se eligió avisar + reusar.
- **Detección por cliente más cercano único:** rechazado — GPS drift + clientes contiguos hacen ambigua la asignación; lista rankeada + guard de separación lo resuelven.

**Consecuencias:**
- ✅ Cierra el loop de campo: llegada → autodetección → ve pendiente → no duplica → toma/edita el correcto.
- ✅ Reusa el patrón GPS+Haversine de `/capture` y las columnas geo ya existentes en `vendor_visits`.
- ✅ La detección mejora sola con el uso (cada visita puebla coords); no requiere un proyecto de geocodificación.
- ⚠️ Hasta que las coords se pueblen, el banner de llegada no dispara para ese cliente (chicken-and-egg resuelto por el primer check-in con GPS).
- ⚠️ Precisión sujeta al GPS del dispositivo; radio 80 m y separación 25 m son tunables.
- 🔄 Reversible: feature aditiva; sin GPS/permiso, home y take-order funcionan igual que antes (degradación elegante).

**Plan/estado:** Backend (migración `20260610160000` + `nearby`/`set-location`/backfill en `commercial-vendor-routes`) + frontend (`GeolocationService`, banner de llegada en home, aviso anti-duplicado en take-order) en código. Build api+view verde, SQL Haversine validado en DB. Smoke `database/tests/http-vendor-geo-test.js` en la suite (requiere reinicio de API con el código V.6).

---

## ADR-018 — **Thot**: motor de inteligencia comercial multi-señal (evoluciona ADR-016)

**Estado:** ✅ Aceptado (2026-06-11)

**Fecha:** 2026-06-11

**Contexto:**
- El motor v1 (ADR-016 / Fase M) recomienda **producto-first** con `margen × rotación`: una lista plana, **igual para cualquier cliente**, sin tendencias, zona ni afinidad. El usuario pide un motor "digno de tener un nombre": que analice **tendencias, época del año, zona, ventas, rotación, compras de pares**, y que se pueda **ir entrenando un agente como motor**.
- **Sondeo de datos reales (ERP `Mega_Dulces`, 2026-06-11)** define qué es señal y qué es humo:

  | Señal | Data | Veredicto |
  |---|---|---|
  | Rotación | `productos_activos` (30d/almacén) | ✅ fuerte |
  | Ventas/volumen | `ventas` 2.18M filas | ✅ fuerte |
  | Margen real | `catalogo_etiquetas` + `costo_civa` | ✅ fuerte |
  | **Zona** | `ventas.zona` (5 zonas, demanda muy distinta: La Piedad $107M vs Yurécuaro $1.8M) | ✅ fuerte |
  | **Afinidad / market-basket** | **408,974 folios · 5.3 prod/folio · 70% multi-producto** | ✅✅ **el hallazgo grande** |
  | Tendencia corto plazo | solo Ene–Abr con volumen | 🟡 parcial |
  | **Estacionalidad** | solo ~4 meses reales (May–Dic = futuro vacío) | ❌ **no aún** (necesita 1 año+) |
  | Per-tienda (cadencia) | `ventas` es por **ruta/CEDIS, no por tienda** | ❌ no del ERP; crece con la plataforma |
  | Compras de competidores (otras distribuidoras) | — | ❌ no la tenemos |
  | Peer "tiendas como la tuya" | ruta-level ahora; per-tienda crece | 🟡 parcial → crece |

**Decisión:**
1. **El motor se llama `Thot`** (dios egipcio de la sabiduría, la medida y la escritura — el que registra y decide). Identidad propia; superficie de marca ("Thot sugiere…", "según Thot").
2. **Score en dos capas, determinista y explicable**, precomputado en un *feature store* `intelligence.*`:
   - **Demanda** = Σ de 6 señales vivas (rotación, margen, **afinidad**, **zona-fit**, momentum, whitespace) + 2 futuras (estacionalidad, propensión per-tienda) que "encienden" al acumular datos.
   - **Estrategia** (empuje dirigido) = `score = demanda · (1 + boost_estrategia)`. El **negocio** define qué empujar (marca foco, lanzamiento, overstock, promo) vía `intelligence.push_directives`; Thot lo **amplifica** sin empujar lo que no se vende. Es lo que lo hace un motor de *trade marketing* (push a menudo financiado por proveedor), no un mero ranker de demanda.
   - Reemplaza el `margen × rotación` plano del v1; cada reco expone su razón.
3. **Inteligencia en 3 escalones** (extiende los invariantes de ADR-016 — *el motor decide, el agente comunica, el LLM nunca toca el dinero*):
   - **Heurístico/estadístico (ahora):** reglas de asociación (market-basket → lift/confidence), índice de demanda por zona, momentum. 80% del valor, cero ML entrenado.
   - **ML (con 3–6 meses de plataforma + histórico ERP):** forecast de demanda, association mining a escala, propensión/uplift per-tienda. El ML **informa** el score; no decide ni toca el dinero.
   - **Agente LLM (Claude):** usa el motor vía *tools* (function-calling), explica el "por qué te sugiero esto", arma el pedido conversando. **Jamás calcula precio ni compromete stock.**
4. **El feedback loop ES el entrenamiento.** `commerce_signals` (oferta→resultado) reajusta los **pesos de las señales** (bandit / online-learning). Así Thot aprende del negocio: qué señal predice conversión por zona/segmento. "Entrenar el agente" = cerrar este loop, no fine-tunear un LLM.
5. **Honestidad de datos como invariante:** Thot **no inventa estacionalidad ni personalización per-tienda** mientras no haya datos; se construye el pipeline para que enciendan solas. Lo "competidores" realista = **afinidad de pares** (market-basket ruta→per-tienda), no datos de otras distribuidoras (no existen).
6. **Build por rebanadas verticales** (T.1 afinidad+zona → … → agente), cada una con valor en take-order.

**Alternativas consideradas:**
- **Seguir con `margen × rotación` plano:** rechazado — no usa zona ni afinidad (los datos más ricos), no personaliza, no aprende.
- **LLM que decide qué/precio:** rechazado por ADR-016 (no auditable, alucina precio/stock, caro a volumen).
- **ML desde el día 1:** rechazado — solo ~4 meses de historia; las heurísticas estadísticas (asociación, zona, momentum) dan el grueso del valor a costo ~0. El ML entra cuando la plataforma acumule pedidos.
- **Prometer estacionalidad/personalización ya:** rechazado — sin datos sería humo; se difiere con pipeline listo.

**Consecuencias:**
- ✅ Salto real de inteligencia con **datos que ya tenemos** (afinidad de canasta + demanda por zona), no promesas.
- ✅ "Completá la canasta" real ("pusiste Canels → agregá Mazapán", lift alto) + recomendaciones que cambian por zona.
- ✅ Una identidad (Thot) y un *feature store* del que leen take-order, portal, televenta y el futuro agente WhatsApp.
- ✅ El motor **mejora solo** con el uso (feedback loop reajusta pesos; el histórico per-tienda crece).
- ⚠️ Estacionalidad y propensión per-tienda quedan **dormidas** hasta tener 1 año / volumen de pedidos — explícito, no oculto.
- ⚠️ La afinidad del ERP es **ruta-level** (no per-tienda); es válida para "qué va con qué" pero la personalización fina llega con datos de plataforma.
- ⚠️ El feedback loop sin *frequency capping* degenera en spam — el capping es parte del MVP.
- 🔄 Reversible/aditivo: cada señal es un sub-score apagable; sin feature store, Thot cae al `margen × rotación` v1.

**Plan de implementación:** Detallado en [`FASES/FASE_THOT_MOTOR.md`](FASES/FASE_THOT_MOTOR.md). Rebanada 1 = **afinidad (market-basket) + zona-fit** en el score del take-order.

---

## ADR-020 — **Horus**: Supervisor AI de ejecución en campo (Trade)

**Estado:** ✅ Aceptado (2026-06-16)

**Fecha:** 2026-06-16

**Contexto:**
- El proyecto Trade es **auditoría de ejecución en PdV**: capturas de exhibiciones, scoring, cobertura de ruta, GPS. Hoy hay panel para supervisores (`/seguimiento`, `/routes`, `/commercial-map`, `/reports`) pero **el supervisor escanea todo a mano**; no hay diagnóstico, priorización ni alertas accionables automáticas.
- Un supervisor humano no escala tres tareas: revisar el **100% de las fotos**, correlacionar el **GPS de toda la flotilla**, y dar **coaching consistente y diario**. El usuario pide un AI que haga "tareas de un supervisor de ventas o hasta más".
- Ya existe infra AI reutilizable (Fase K): Claude Haiku 4.5 + visión ([LlmExtractorService](FASES/../../../libs/platform-core/src/lib/ai/llm-extractor.service.ts)), Voyage-3 + pgvector, throttling. Y un patrón de motor probado (Thot/ADR-016).
- **ADR-016/FASE_M (línea 217)** ya decidió **no compartir motor** entre Trade y Comercial: "más capturado" ≠ "más pedido". Mezclar el ranker de auditoría con el camino-de-dinero es acoplamiento prematuro.

**Decisión:**
1. **El supervisor AI se llama `Horus`** (el halcón egipcio, el ojo que todo lo vigila — supervisión/ejecución). Motor hermano de Thot, mismo panteón, **frontera de proyecto respetada**: vive en `libs/trade`, reusa solo las primitivas AI de `platform-core`, **no importa `commercial-intelligence`**.
2. **Hereda los invariantes de ADR-016:** el motor decide (determinista, explicable), el agente comunica (Claude redacta parte/coaching/conversa), **el LLM nunca toca el camino laboral crítico** (sancionar/reasignar/acusar de fraude = acción humana).
3. **Nivel de autonomía = co-piloto (decisión Edgar 2026-06-16):** el AI no solo recomienda, **prepara la acción concreta** (reasignar ruta, abrir alerta, enviar coaching, marcar para revisión) y la deja en `pending_approval`; el supervisor **aprueba/rechaza con un clic**. Reusa el patrón de estado `pending_approval` de ADR-013.
4. **Alcance = 3 capacidades:** (a) **parte diario** (motor de cobertura/score/idle/share + agente que redacta y prioriza), (b) **auditoría visual** (Claude vision audita el 100% de fotos vs concepto), (c) **detección de fraude/anomalías** (GPS↔tienda, tiempos imposibles, fotos recicladas). Visión y fraude producen *findings revisables*, no veredictos.
5. **Feature store propio** `trade.execution_360` (ejes collaborator/route/store), refresco nocturno + on-demand (patrón Customer360Refresh, `TenantKnexService.run` + scope sintético). El motor lee de ahí; el agente lo consume vía tools.
6. **Honestidad de datos como invariante** (igual que Thot): V1 se para en señales 🟢 (score, idle, foto); cobertura (`store_id` ~9% poblado), share (`perteneceMegaDulces` con `null`) y GPS quedan parciales y mejoran con la data. Foto reciclada usa **pHash (Cloudinary), no Voyage** (Voyage es texto).
7. **Build por rebanadas verticales** (Horus.0 feature store → .1 motor findings → .2 agente parte diario → .3 pantalla → .4 co-piloto → .5 visión → .6 fraude → .7 feedback).

**Alternativas consideradas:**
- **Compartir el motor Thot:** rechazado — viola ADR-016/FASE_M (unidades distintas, acoplamiento prematuro al camino-de-dinero).
- **Autónomo (AI ejecuta solo):** rechazado por riesgo laboral/operativo — reasignar o acusar sin humano es inaceptable; co-piloto da la velocidad sin el riesgo.
- **Solo recomienda (asistente puro):** descartado por el usuario — quiere que prepare la acción, no solo el diagnóstico.
- **LLM que calcula cobertura/score:** rechazado — debe ser determinista y auditable; el LLM solo redacta.

**Consecuencias:**
- ✅ Valor inmediato con datos 🟢 (parte diario) + tres capacidades que un humano no escala (visión 100%, GPS de flotilla, coaching diario).
- ✅ Reusa infra AI ya en prod beta (Haiku, visión, throttling); el costo nuevo es el feature store + reglas + pantalla.
- ✅ Co-piloto = velocidad con humano en el lazo; cero acciones laborales automáticas.
- ⚠️ La métrica estrella (cobertura) no es confiable hasta reforzar `store_id`; explícito, no oculto.
- ⚠️ La visión es el costo LLM real (1 llamada/foto) → encuadrar con muestreo/priorización; estimar volumen antes de Horus.5.
- 🔄 Aditivo y reversible: cada finding/acción es apagable; sin feature store no rompe Trade existente.

**Plan de implementación:** Detallado en [`FASES/FASE_HORUS_SUPERVISOR_AI.md`](FASES/FASE_HORUS_SUPERVISOR_AI.md).

---

## ADR-021 — **Aprendizaje de Horus**: motor que aprende, no LLM que decide (track Horus.L)

**Estado:** ✅ Aceptado (2026-06-17)

**Fecha:** 2026-06-17

**Contexto:**
- Horus (ADR-020) hoy es **100% heurístico/determinista**: pesos del score constantes a mano, reglas de findings/fraude/oportunidad fijas. El "feedback loop" existente (`reviewFinding`) solo **propaga** la decisión humana (descartar un hallazgo soft-borra su nota), **no aprende** de ella. El usuario pide que Horus "aprenda todo sobre Trade".
- Las **3 señales** que un lazo de aprendizaje necesita **ya se recolectan**: juicio del supervisor (`supervisor_findings.status` = confirmed/dismissed), acuse del campo (`coaching_notes.acknowledged_at`, `supervisor_tasks` status), y el **substrato histórico** (`execution_360_snapshots`, append-only diario — Batch 1). El lazo está **abierto**: nada se realimenta al motor.
- **Muro de datos (audit 2026-06-17), invariante:** `user_id`~100% (colaborador ✅), `store_id`~33% (tienda parcial), `route_id`~0% (ruta nula — no diseñar), `score_final_pct`/`hora_fin`/`nivelEjecucion` confiables, **ventas demo-only (1 vendedor/2 tiendas)**. No se diseñan reglas sobre data que no existe.

**Decisión:**
1. **El motor aprende, el LLM sigue fuera.** El aprendizaje ajusta **umbrales, supresión, pesos y prioridad** — todo numérico, auditable y **overridable por el humano**. Nunca decide sancionar/reasignar. Hereda ADR-016/ADR-020 (el motor decide, el agente comunica, el LLM fuera del camino laboral).
2. **Taxonomía de "aprender" en orden de dependencia y factibilidad:** **L0** memoria (snapshots, ✅ hecho) → **L1** baselines por sujeto (lo "normal") → **L2** auto-calibración (precisión de las propias reglas) → **L3** efectividad/atribución (¿la acción movió el resultado?) → **L4** pesos adaptativos por tenant → **L5/L6** predictivo/relacional (diferidos por el muro de datos).
3. **Ship the collector before the learner.** La mayoría del aprendizaje está gateada por **calendario**, no por código: L3/L4 no producen salida hasta acumular semanas de snapshots. Por eso primero se envían los colectores baratos (arrancar el reloj) y cada learner "prende" cuando su data madura. *Pushear el snapshot (Batch 1) a prod = arrancar el reloj.*
4. **Un solo hogar por tenant para lo aprendido** (tablas `execution_*` en `commercial.*`, patrón Horus: idempotentes, RLS forzado, FK `identity.tenants`, grant `app_runtime`, acceso vía `KNEX_CONNECTION` + tenant explícito). Los motores **leen** esos params y modulan; el panel L7 los hace visibles + ofrece override.
5. **Piso de observaciones en todo learner** (cold-start): por debajo del piso cae al default global y se etiqueta "aprendiendo". Aprender de 3 muestras es ruido.
6. **Honestidad del objetivo:** sin ventas reales, Horus aprende a optimizar **calidad de ejecución** (su mandato), **no** "qué dispara ventas". Explícito, no oculto.

**Alternativas consideradas:**
- **LLM que aprende/decide (fine-tune, agente autónomo):** rechazado — viola ADR-016; el aprendizaje debe ser determinista/auditable, no una caja negra en el camino laboral.
- **Saltar directo a ML (L4/L5):** rechazado — no hay volumen ni ventas; sería ajustar sobre ruido. Heurístico→estadístico→ML, gateado por data (ADR-018).
- **Atribución pre/post ingenua (L3 sin control):** rechazado — la regresión a la media sobre-acredita (accionás sobre el peor, rebota solo). L3 obliga a **diff-in-diff** contra un control.

**Consecuencias:**
- ✅ Primer "aprende" real factible **ya** = **L2** (Horus sabe cuáles de sus hallazgos sirven y suprime los ruidosos) — ataca la credibilidad del supervisor.
- ✅ Aditivo/reversible: cada param se recomputa; si la precisión se recupera, des-suprime; el humano siempre puede fijar (override).
- ⚠️ **Auto-bloqueo:** una regla suprimida deja de emitir → no genera nuevos juicios → precisión congelada; la salida es el override humano (diseño aceptado: una regla descartada >80% DEBE callar).
- ⚠️ L3/L4 **calendario-gated**: no producen valor hasta semanas/meses de snapshots; L4 pleno espera ventas reales.
- 🚫 L5/L6 **diferidos** hasta que caiga el muro de datos (store_id ≫33%, route_id ≫0%, venta real).

**Plan de implementación:** Track "Aprendizaje (Horus.L)" en [`FASES/FASE_HORUS_SUPERVISOR_AI.md`](FASES/FASE_HORUS_SUPERVISOR_AI.md). L2 = ✅ en código (2026-06-17).

---

## ADR-022 — Caducidad / lote / FEFO: sub-ledger de lotes **aditivo**, FEFO en el consumo, rollout por fases

**Estado:** 🟢 Aceptado (2026-06-18) — P2.0–P2.2b + P2.2d en código (ver [`FASES/FASE_FEFO_CADUCIDAD.md`](FASES/FASE_FEFO_CADUCIDAD.md)). Pivot clave: el invariante lo mantiene un **trigger** (no un helper por writer).

**Fecha:** 2026-06-18

**Contexto:**
- Mega Dulces es **distribuidora de dulces**: el producto **caduca**. Vender vencido = merma + riesgo regulatorio (alimentos MX). **FEFO** (First Expired First Out) es la práctica estándar y reduce merma **30–50%** (benchmark industria, gap-analysis Fase I.5).
- Modelo actual: `commercial.stock` por `(tenant, warehouse, product)` = **una cantidad por SKU/almacén, SIN lote ni caducidad**. Los pedidos reservan/consumen contra ese total (sin conciencia de lote). El conteo físico (Fase I) es por `(warehouse, product)`.
- **Dos mundos de stock** (ver análisis Fase I): `commercial.stock` (operacional, UUID — lo usan pedidos/portal/vendedor/analytics) + `inventory.warehouse_stock` (mundo Kepler por SKU, fuente del snapshot de conteo físico).
- **Incógnita bloqueante:** ¿el ERP Kepler / `productos_activos` provee **lote + fecha de caducidad**? Define si los lotes se **sincronizan** del ERP o se **capturan** en recepción. Pendiente inspeccionar el esquema (ver [[reference_erp_kepler_schema]] / productos_activos).
- Single dev; `commercial.stock` es **heavily-used** (order flow confirmado/verificado). Un big-bang rewrite es alto riesgo.

**Decisión (a validar):**
1. **Sub-ledger de lotes ADITIVO, no rewrite.** Nueva tabla `commercial.stock_lots`: `(tenant, warehouse, product, lot_code, expiry_date) → quantity, reserved_quantity`. `commercial.stock` **sigue siendo el total autoritativo**, con invariante `SUM(stock_lots.quantity) por (wh,product) = stock.quantity`. El order flow / conteo / portal existentes **no se reescriben**; FEFO se capa encima.
2. **FEFO en el CONSUMO (fase 1), no en la reserva.** Al `consume` (fulfill) se decrementan lotes por **caducidad ascendente** (el que vence primero, sale primero). La reserva sigue contra el total; la asignación de lote se resuelve al consumir. (Reserva-por-lote = fase posterior.)
3. **Caducidad como gate + alerta.** (a) Alertas de **próximos a vencer** (cron estilo low-stock) + dashboard; (b) gate opcional **bloquear venta/consumo de lotes vencidos** (configurable por tenant).
4. **Captura del lote dual-source:** si el ERP trae lote+caducidad → **sync** (importer); si no → **capturar** en `recordMovement('in')` (recepción) con `lot_code`+`expiry_date`. Diseñar para ambos; arrancar con captura + sync cuando se confirme el ERP.
5. **Mundo `inventory` (Kepler SKU) fuera de fase 1.** FEFO aplica a `commercial.stock` (lo operacional). Conteo físico por lote = fase posterior.
6. **Patrón del proyecto:** `stock_lots` con `tenant_id`, RLS forzado, FK compuesta, grant `app_runtime`, idempotente. Helper único que mantenga `stock` ↔ `stock_lots` en la misma trx.

**Alternativas consideradas:**
- **Caducidad ligera (solo fecha en `stock` + alertas, sin cantidad por lote):** rechazada como destino — no permite FEFO real (no sabés qué unidades son de qué lote) ni trazabilidad por lote (regulatorio). Sirve solo como stopgap; el sub-ledger la subsume.
- **Rewrite de `commercial.stock` a PK `(wh, product, lot)`:** rechazada — big-bang sobre el order flow heavily-used; rompe conteo/portal de golpe; alto riesgo para single-dev. El sub-ledger aditivo logra lo mismo incrementalmente.
- **Lote sin caducidad (solo trazabilidad):** insuficiente — el driver es la caducidad (FEFO), no solo el rastreo.

**Consecuencias:**
- ✅ Aditivo/reversible: order flow y Fase I siguen igual mientras se construyen los lotes; el invariante suma-lotes=total mantiene consistencia.
- ✅ Valor incremental: las **alertas de vencimiento** (P2.2) entregan el "no vender vencido" **antes** que el FEFO completo.
- ⚠️ **Doble escritura:** cada movimiento ahora mantiene `stock` Y `stock_lots` consistentes en la misma trx (mismo patrón que hoy `stock`↔ledger; mitigar con helper único, no escribir uno sin el otro).
- ⚠️ **Productos sin lote/caducidad** (no perecederos o sin dato): necesitan un lote `default/NA` para sostener el invariante. Diseñar el caso explícitamente.
- ⚠️ **Conteo físico vs lotes:** hasta el conteo-por-lote, reconciliar el total puede desbalancear lotes → regla de reconciliación (ajustar el lote que vence primero, o exigir desglose).
- 🚫 Diferidos: reserva-por-lote, conteo-por-lote, FEFO en el picking del vendedor/portal.

**Plan de implementación:** Fases P2.0–P2.5 en [`FASES/FASE_FEFO_CADUCIDAD.md`](FASES/FASE_FEFO_CADUCIDAD.md). **Gate de P2.0:** confirmar si el ERP provee lote+caducidad (define sync vs captura).

**Addendum 2026-06-18 (P2.1a — invariante por trigger):** se rechazó "helper único por writer" (punto 6) a favor de un **trigger** `AFTER UPDATE OF quantity ON commercial.stock` que rebalancea `stock_lots` para **todos** los writers — cero cambios al order flow. El lote `NA` (caducidad NULL) es el balanceador.

**Addendum 2026-06-18 (P2.2d — política de vencidos = WARN, no block):** sobre el punto 3(b), la decisión es **avisar, NO bloquear**. Bloquear exigiría excluir lo vencido del "disponible" dentro de `OrderStockService.reserve` — es decir, **meter el motor en el camino del dinero** (contra ADR-016). En su lugar: (1) el trigger FEFO consume **no-vencido primero** (toca vencido solo si no queda bueno) y (2) `OrdersService.fulfill` emite aviso `sold_expired` (severity `warn`) cuando un despacho se vio forzado a tomar lote vencido. Reversible a un block configurable-por-tenant si el negocio lo pide. Verificado: `database/scripts/verify-fefo-expired-last.js` + J.6.1 19/0.

---

## ADR-023 — **Autonomía acotada de Thot** (L3): el motor auto-ejecuta dentro de límites, el LLM sigue fuera del dinero

**Estado:** 🟢 Aceptado (2026-06-19) — motor de autonomía en código (`default OFF`); ver track Thot.

**Fecha:** 2026-06-19

**Contexto:**
- Thot llegó a paridad con Horus en razonamiento (T.R0 detección → T.R1 diagnóstico → T.R2 co-piloto con confianza/impacto-$ → T.R3 explicación → T.L2 calibración). Hasta acá Thot era **co-piloto** (ADR-016/020): propone, el humano aprueba **todo**.
- El usuario pide **más autoridad**: que Thot **decida y actúe** en los apartados donde su opinión ayuda, no solo sugiera.
- Riesgo: "autónomo sobre el dinero" sin bordes = caja negra decidiendo sobre precios/catálogo. ADR-016 lo prohibía explícitamente.

**Decisión:**
1. **Se cambia UNA parte de ADR-016 y se conserva la otra.** Cambia: "el humano aprueba todo" → el **motor determinista** puede **auto-ejecutar dentro de límites**. Se conserva: **el LLM sigue fuera del camino del dinero** (quien auto-decide es el motor determinista/auditable, no un modelo de lenguaje). El agente sigue solo comunicando.
2. **Autoridad GANADA, no en bloque.** Dial por `action_type` (`commercial.autonomy_policies`): `mode` (off/dry_run/auto) + `min_confidence` + `daily_cap` + `value_cap_mxn`. Una acción auto-ejecuta **solo si**: kill-switch global en `auto` **∧** su política en `auto` **∧** confianza ≥ `min_confidence` (la confianza la da **L2** → solo auto lo que la calibración probó que acierta) **∧** impacto ≤ `value_cap` **∧** bajo el `daily_cap`. Cualquier gate que falle → vuelve a co-piloto.
3. **Default OFF + kill-switch maestro.** Sin filas de política = todo co-piloto. Fila `__global__` = interruptor maestro. Shippear el motor **no cambia comportamiento** hasta que un humano flipee el dial.
4. **Reversible primero.** `push_product` auto-ejecuta creando un `push_directive` real (el recomendador lo consume → lazo cerrado, reversible). El resto (`review_price`/`review_delist`/`reorder_outreach`) solo escribe **nota interna**: el efecto sensible (cambio de precio/catálogo, envío al cliente) sigue **diferido** (ADR-020) → auto es seguro aun en consecuentes, porque lo irreversible no está cableado.
5. **Auditoría post-hoc + deshacer.** `commercial_actions.auto_executed` marca lo que Thot hizo solo → panel "Thot actuó solo" + base para revertir. `approved_by` queda null en auto.

**Alternativas consideradas:**
- **Autonomía plena (L4, decide y ejecuta sin límites):** rechazada — caja negra sobre el dinero; ningún gate de confianza/cap.
- **Quedarse en co-piloto (L1) solo ampliando alcance:** descartada por el usuario — quería autoridad real, no solo más presencia.
- **Autonomía por env-flag global on/off:** insuficiente — sin granularidad por tipo ni gate por confianza; o todo o nada.

**Consecuencias:**
- ✅ La autonomía se **gana con la calibración** (L2): mientras una regla no acumule precisión, su confianza (cold-start 0.6) no supera umbrales altos → no auto-ejecuta. El humano sube el umbral para exigir más evidencia.
- ✅ Reversible/auditable: `default OFF`, kill-switch, caps, panel de lo auto-hecho.
- ⚠️ Cuando se cablee un ejecutor **irreversible** (cambio de precio real, envío a cliente), los gates `value_cap`/`min_confidence` pasan a ser **críticos** y deben arrancar conservadores. Hoy son seguros porque el ejecutor de los consecuentes es diferido.
- ⚠️ Cron auto-ejecuta en cada corrida si el dial está en `auto` — el `daily_cap` acota el volumen.

**Plan de implementación:** track Thot (autonomy.service + commercial.autonomy_policies + runAutonomy). Smoke §10 (OFF no actúa / dial auto sí / gate de confianza). Rollout de apartados (toma de pedido, precios+promos, inventario, cartera+command center) encima de este motor.

---

## ADR-024 — Conteo zonificado: pasillos 2D + equipos (1 supervisor/pasillo, contadores proporcionales)

**Estado:** 🟢 Aceptado (2026-06-19) — diseño confirmado con el usuario; PA.0 en código. Plan en [`FASES/FASE_PASILLOS_EQUIPOS.md`](FASES/FASE_PASILLOS_EQUIPOS.md).

**Fecha:** 2026-06-19

**Contexto:**
- El conteo físico (Fase I) asigna una **lista plana** de contadores/supervisores por folio (`inventory_count_assignments`), sin noción de **dónde** cuenta cada quién.
- La práctica de cycle/physical counting zonifica el almacén (zona → líder → equipo) y **balancea el staffing por carga** para que el conteo cierre parejo.
- **No hay data espacial usable:** `catalog.products.location` = `Z000` en los 11,109 productos (el ERP no la trae). El concepto de pasillo hay que **crearlo y poblarlo a mano**.

**Decisión:**
1. **Pasillo como capa de LAYOUT permanente** (`commercial.warehouse_aisles`) con **posición 2D en grilla** (`grid_row/col` + `span`), reusable entre conteos. Mapeo SKU→pasillo en `commercial.stock.aisle_id` (grano `warehouse×product`).
2. **Asignación como capa de TABLERO por folio** (extender `inventory_count_assignments` con `aisle_id`): supervisor + contadores **por pasillo, por conteo** — el supervisor NO se hornea en el pasillo porque la gente cambia cada conteo.
3. **1 supervisor por pasillo**; si hay menos supervisores que pasillos → **clustering balanceado** (no bloquear).
4. **Equipos proporcionales a unidades físicas** (`Σ stock.quantity`), con la carga como **fórmula tuneable**.
5. **UI: editor 2D en grilla** (CSS grid, sin librería de mapas) + **asignación bulk** SKU→pasillo + **híbrido** (auto-generar proporcional + ajuste manual).
6. FK de `aisle_id` **de columna simple** a `warehouse_aisles.id` para permitir `ON DELETE SET NULL` (un FK compuesto con `tenant_id` NOT NULL no puede nullear). RLS sostiene el aislamiento.

**Alternativas consideradas:**
- **Lienzo libre 2D** (rectángulos arrastrables): más fiel a un plano real, mucha más UI — rechazado para MVP a favor de grilla.
- **Derivar pasillos del ERP (`location`):** imposible hoy (todo `Z000`); reactivar si el ERP puebla la ubicación real.
- **Proxy automático (ABC/marca/rango) como pasillo:** rechazado como modelo (no es espacial real); se reutiliza solo como **herramienta de asignación bulk** dentro del alta manual.
- **Hornear supervisor en el pasillo:** rechazado — la gente cambia por conteo; el supervisor es del folio.

**Consecuencias:**
- ✅ Aditivo: `aisle_id` nullable en stock/items/assignments; el order flow lo ignora; folios sin pasillos siguen como hoy (lista plana).
- ✅ Encaja con el folio cíclico (ABC): un folio acotado se particiona por pasillo igual.
- ⚠️ **El valor/riesgo está en el alta de data** (poblar pasillos + mapear 11k SKUs), no en el algoritmo (~50 líneas). La asignación bulk es obligatoria.
- ⚠️ Carga = unidades puede sobre-staffear pasillos de poco surtido y mucho volumen → tuneable.
- 🚫 Diferido: mundo `inventory.warehouse_stock`, lienzo libre, asignación por zona contigua avanzada.

**Plan:** Fases PA.0–PA.4 en [`FASES/FASE_PASILLOS_EQUIPOS.md`](FASES/FASE_PASILLOS_EQUIPOS.md).

**Addendum 2026-06-19 (reparto PAREJO, no proporcional):** sobre el punto 4 — el reparto de contadores es **parejo** (contadores ÷ pasillos, resto de a 1; equipos difieren máx. 1), NO proporcional-a-unidades. Se construyó el proporcional (PA.2) y luego se **eliminó** por decisión del usuario (simplicidad > optimización de carga). El generador vive en el tablero por folio (`generate-teams`). Reintroducir proporcional como `mode` si el negocio lo pide.

---

## ADR-025 — INEGI DENUE como fuente primaria de prospección de PdV

**Fecha:** 2026-06-24 · **Estado:** Aceptado

**Contexto:** El mapa comercial solo muestra PdV ya registrados. Para descubrir "tiendas de oportunidad" (PdV reales que aún no son clientes) hace falta una fuente externa de POIs. Opciones para México: Mapbox Search, Google Places, OSM/Overpass, **INEGI DENUE**.

**Decisión:** **DENUE como fuente primaria.** Razones: (1) mejor cobertura de tienditas mexicanas (directorio oficial con lat/lng + clase SCIAN), (2) gratis, (3) **dato abierto → almacenamiento permitido con atribución**, a diferencia de Mapbox/Google cuyos ToS prohíben persistir resultados. El dedup contra `stores` + `commercial.customers` se hace en **JS** (haversine + Dice bigrams) para no depender de extensiones Postgres (pg_trgm/earthdistance/PostGIS no garantizadas en prod).

**Alternativas:**
- Mapbox Search / Google Places — rechazadas como fuente persistente por ToS (no almacenamiento permanente).
- OSM/Overpass — viable como fuente **secundaria** para huecos de DENUE (diferido).

**Consecuencias:**
- ✅ Aditivo: capa conmutable en el mapa, cero impacto en el flujo existente.
- ✅ Cosecha infrecuente (DENUE se actualiza ~2×/año) + on-demand; dedup nocturno barato.
- ⚠️ El valor real está en el **dedup** (sin él, el mapa se llena de "oportunidades" que ya son clientes).
- ⚠️ Requiere `DENUE_TOKEN` (gratuito). Sin token, la capa funciona pero no cosecha.
- ⚠️ Clustering de marcadores pendiente (crítico al cosechar municipios completos).

**Plan:** [`FASES/FASE_DENUE_PROSPECCION.md`](FASES/FASE_DENUE_PROSPECCION.md).

---

## ADR-026 — **Thot Chat**: analítica conversacional por tool-use, no RAG sobre la DB

**Fecha:** 2026-06-30 · **Estado:** Aceptado

**Contexto:** Con la data de Kepler ya explotada (Fase KV: `analytics.sales_daily`, `product_sales_stats`, `inventory_health`, `erp_customers`, `customer_product_sales`, `erp_promotions`, márgenes) queremos que Thot conteste preguntas complejas de ventas en lenguaje natural. Tentación inicial: "volver la base un RAG". Se investigó cómo lo resuelven Uber (QueryGPT), LinkedIn (SQL Bot), Snowflake (Cortex Analyst), Databricks (Genie) y las guías de Anthropic.

**Decisión:** **Capa conversacional sobre el motor existente vía tool-use de Claude — NO RAG sobre las tablas de hechos.** El LLM orquesta tools deterministas (los métodos de `CommercialAnalyticsService` + `ThotService`, ya tenant-scoped) y narra; nunca calcula ni genera SQL. RAG se usa **solo** para resolución de entidades difusas (`resolve_entity`). Para el long-tail, una tool `flexible_aggregate` parametrizada (whitelist de métricas/dimensiones sobre `analytics.sales_daily`), sin SQL libre. Hereda ADR-016/018: el motor decide y calcula, el agente comunica, el LLM fuera del camino del dinero. Read-only en v1.

**Por qué NO RAG sobre datos:** embeddings no suman ni agregan — "¿cuánto vendí de Kinder en mayo?" es `SUM(...) WHERE`, no similitud. RAG sobre filas de hechos da números mal. Convergencia de toda la industria: capa semántica curada (no schema crudo) + RAG sobre metadata/ejemplos + evals. Snowflake/Databricks/LinkedIn lo confirman.

**Alternativas:**
- RAG sobre `sales_daily` (422k filas) — rechazada: incorrecta para agregación + cara de re-embeber + riesgo multi-tenant.
- Text-to-SQL libre (estilo Uber/LinkedIn) — diferida (TC.6): a escala beta los tools curados son más simples y seguros; `flexible_aggregate` cubre el hueco.

**Consecuencias:**
- ✅ Multi-tenant gratis (RLS por `TenantKnexService`), respuestas auditables (log de tool calls).
- ✅ Reusa infra existente (fetch Claude Haiku, `ANTHROPIC_API_KEY`); cero infra nueva.
- ✅ Números siempre correctos (salen del motor determinista).
- ⚠️ La precisión depende de la capa semántica (glosario ES) y de las evals golden-questions (gate de TC.1).

**Plan:** [`FASES/FASE_TC_THOT_CHAT.md`](FASES/FASE_TC_THOT_CHAT.md).

---

## ADR-027 — **Última milla** (entrega a domicilio local): orquestación, no módulo nuevo

**Fecha:** 2026-07-02 · **Estado:** Propuesto

**Contexto:** El SOP "Servicio de Entrega a Domicilio Local" de Mega Dulces describe una operación distinta al vendedor de ruta: el cliente pide por tel/WhatsApp/redes, un repartidor en moto entrega a su casa, cobra y liquida. Toca 3 dominios (pedido, entrega, dinero). Auditoría de código: la capa de entrega YA existe casi completa en `logistics.*` (`shipments` + `delivery_guides` + `guide_recipients` con POD, GPS vivo, ETA, checklists, fotos, costos, ROI); el pedido/stock/folios ya existen en `commercial.orders`; `commercial.payments` existe pero está **vacía y nunca usada** (cash-only, "deferred post-beta" desde Fase B).

**Decisión:** **No construir un módulo nuevo — orquestar los existentes.** El pedido a domicilio ES un `commercial.orders` con `delivery_type='home_delivery'`; la entrega ES un `logistics.delivery_guides`+`guide_recipients` (1 parada = 1 domicilio, la moto es un `logistics.vehicles`). Lo único genuinamente nuevo es **el dinero**: un `PaymentsService` sobre la tabla `payments` (extendida a multi-método) + un **corte de caja por repartidor-día** (`commercial.rider_liquidations`, con arqueo por denominación) distinto de la nómina de logística. Se quita el CHECK cash-only global (cierra la deuda de Fase B). Firma del cliente obligatoria en el POD (validación dura en backend). Incidencias tipificadas replicando el patrón de 6-outcomes de `commercial.call_logs`.

**Alternativas:**
- Módulo de delivery desde cero — rechazada: duplicaría guías/POD/GPS/ETA/costos que ya existen y están probados.
- Reusar el flujo de vendedor de ruta (preventa/autoventa) — rechazada: modela visita-a-tienda, no última-milla-a-domicilio (dirección ad-hoc, cliente casual, cobro+arqueo por repartidor).

**Consecuencias:**
- ✅ Reuso alto, riesgo bajo; el grueso del trabajo se concentra en Payments + intake + incidencias.
- ✅ `PaymentsService` (LM.1) es shippeable solo y habilita cobro en TODO el comercial, no solo domicilio.
- ✅ Hereda ADR-016/020: el estado decide, el cobro/liquidación/firma son actos humanos auditados; el LLM (OCR, sugerencias) nunca toca el camino del dinero.
- ⚠️ Quitar cash-only toca `orders`/`payments` a nivel global de la plataforma (era restricción beta intencional) — requiere confirmación de negocio.
- ⚠️ Cliente casual puede ensuciar analytics/Thot → flag `is_casual` + exclusión de MVs de cartera.
- ⚠️ Satisfacción del cliente (KPI SOP ≥95%) sin fuente de datos → diferido (encuesta post-entrega, posible Fase F).

**Plan:** [`FASES/FASE_LM_ULTIMA_MILLA.md`](FASES/FASE_LM_ULTIMA_MILLA.md).

---

## ADR-028 — **Maat**: AI de Finanzas (conocimiento + chat + patrones), sin fine-tuning

**Fecha:** 2026-07-06 · **Estado:** Aceptado (OK de Edgar 2026-07-06, incluye postura de privacidad igual a Thot/OCR)

**Contexto:** Pedido de Edgar: "una AI entrenada con toda la información de finanzas, con chat, que vaya aprendiendo cómo funciona para encontrar patrones buenos y malos". La Fase GX ya construyó la base de datos financiera (expense_entries/documents/lines, ap_provider, findings v1 con $26M+ en anomalías detectadas a mano) y el modelo contable Kepler está descifrado y documentado en `KEPLER_CONTABILIDAD_MODELO.md`.

**Decisión:** **NO fine-tunear un LLM** (caro, alucina cifras, inauditable, congela el conocimiento). "Entrenamiento" = 4 mecanismos auditables: (1) conocimiento curado (`finance.knowledge`, seed del modelo contable descifrado), (2) acceso total en vivo vía tools parametrizadas read-only (patrón Thot Chat/ADR-026 — cero números del LLM), (3) motor de patrones determinista (~14 detectores estadísticos → `finance.findings` con evidencia reproducible; clases riesgo/error_captura/oportunidad), (4) feedback loop con taxonomía Horus (ADR-021): L0 memorias validadas → L1 baselines nocturnos → L2 auto-supresión de reglas ruidosas por precisión. Colector de feedback shipea antes que el learner. Vive en **`libs/finance`** (nueva lib, frontera limpia — no importa de commercial ni trade), endpoints `/finance/maat/*`. Hereda ADR-016: el motor detecta, el agente explica, el LLM fuera del camino del dinero.

**Alternativas:**
- Fine-tuning / RAG sobre dumps contables — rechazada: números alucinados e historial congelado; en finanzas es descalificante.
- Extender Thot con tools financieras — rechazada: Finanzas y Ventas son proyectos separados (decisión previa de Edgar); dominios, permisos y usuarios distintos.

**Consecuencias:**
- ✅ Números siempre correctos (salen de SQL determinista); cada respuesta trae su evidencia (tool calls logueadas en `finance.chat_messages`).
- ✅ Reusa infra probada: patrón chat TC, learning Horus L, feeds GX, `ANTHROPIC_API_KEY` Fase K.
- ✅ El conocimiento crece sin deploys (tabla knowledge + umbrales en `rule_registry.params`).
- ⚠️ Filas financieras viajan a la API de Anthropic en cada turno de chat (misma postura que Thot/OCR ya en prod) — requiere OK explícito de negocio.
- ⚠️ Requiere 2 feeds nuevos: balanza completa `analytics.ledger_monthly` (familias 1-9) + cadena de aprovisionamiento `analytics.expense_doc_chain` (lineage kdm1 c39 descifrado 2026-07-06; absorbe GX.4.3b).

**Plan:** [`FASES/FASE_MAAT_FINANZAS_AI.md`](FASES/FASE_MAAT_FINANZAS_AI.md).

---

## ADR-029 — **Supervisor de Movimientos** (cuadre / reconciliación caja-inventario)

**Fecha:** 2026-07-07 · **Estado:** Aceptado (OK de Edgar 2026-07-07)

**Contexto:** Pedido de Edgar: "un supervisor que analice los movimientos de cajas (ventas de tienda), movimientos de CEDIS, etc., y que todo cuadre en base al inventario". El almacén ya es maduro en operación (conteo físico, IRA, ABC, FEFO) pero todo es **descriptivo/reactivo** — no hay un motor que cruce las identidades de cuadre y detecte descuadres (merma, robo, error de captura, faltantes de caja). Hallazgo clave 2026-07-07: el **arqueo de caja de tienda SÍ existe** en Kepler `md.kdpv_folio_caja` (esperado/contado/diferencia ya calculados) y el **kardex transaccional** en `md.kdij` — ambos habilitan cuadre a nivel transacción, no solo agregado.

**Decisión:** Motor determinista de reconciliación en 3 planos — **inventario** (Σ movimientos = Δ existencia vs conteo), **caja** (esperado vs arqueo por caja/cajero), **cruce** (venta↔inventario↔caja) — que escribe descuadres a `reconciliation.discrepancies` con evidencia + dedup_key, bandeja HITL (confirmar + asignar causa) y aprendizaje L2 (precisión por regla → auto-supresión). Vive en **`libs/reconciliation`** (nueva lib, frontera limpia). Hereda ADR-016/028: el motor calcula el cuadre, el humano confirma la causa, el LLM fuera del cálculo. Reusa andamiaje de Maat.2 (detector + findings + scanner + cron + L2) y `FINANCE_NOTIFIER_PORT` para alertas críticas.

**Alternativas:**
- Capturar arqueo de tienda desde cero — rechazada: ya existe en `kdpv_folio_caja`, es un importer más.
- Neo4j / grafo — rechazada: el cuadre es estadístico/series de tiempo, no de redes.
- Meterlo en `libs/commercial` — evaluado; lib propia por ser supervisor cross-cutting (hermano de Maat/Horus).

**Consecuencias:**
- ✅ 2 de 3 planos construibles YA sin captura nueva (caja de `kdpv_folio_caja`, inventario de `kdij`+conteos).
- ✅ Señal de prevención de pérdida inmediata (md_02: 90 cortes con descuadre ≥$50, faltante de $10k detectado).
- ✅ Reusa patrón Maat.2 completo (motor/bandeja/HITL/L2/cron).
- ⚠️ Bug `kdil.c4=0` → existencia teórica del kardex; conteo físico = verdad periódica.
- ⚠️ Feeds corren on-prem (LAN Kepler); umbral de caja para no ahogarse en centavos.

**Plan:** [`FASES/FASE_SM_SUPERVISOR_MOVIMIENTOS.md`](FASES/FASE_SM_SUPERVISOR_MOVIMIENTOS.md).

---

## ADR-030 — **Compras / Reabastecimiento** (punto de reorden · existencia crítica · sugerido de compra)

**Fecha:** 2026-07-08 · **Estado:** Aceptado (OK de Edgar 2026-07-08) · **Implementado (local)**

**Contexto:** La plataforma no sabía cuándo ni cuánto pedir — el low-stock era un umbral hardcodeado (10/50/20). Mega Dulces YA opera el reabastecimiento en Kepler (reporte "Existencia Crítica" → orden de compra sugerida). Decode verificado 2026-07-08 contra el form `invcatprdpag.kpl` + datos vivos: `kdii.c33`=mínimo, `c34`=punto de reorden, `c35`=máximo (piezas, NO precios; la doc del repo estaba mal → corregida). Cobertura por sucursal 0–18% (CEDIS=0), unidad = piezas, Kepler sin lead time.

**Decisión:** Portar el reabastecimiento como **proyecto propio "Compras"** (no una página en Almacén). Motor determinista (aritmética auditable), humano aprueba la requisición, LLM fuera del dinero (hereda ADR-016). Tabla dedicada `commercial.reorder_policy` (grano producto×almacén, `source` kepler/computed/manual — el `manual` nunca lo pisa el importer). Kepler manda donde existe; el cómputo por demanda (`analytics.inventory_health`) cubre el ~82% restante. `sugerido = max(0, objetivo − existencia − en_tránsito)`, objetivo configurable (min/reorder/max). Requisiciones = HITL sobre tablas propias (`purchase_requisitions`), **nunca write-back a Kepler** (diferido). El importer reusa el mismo `STOCK_BRANCH_MAP` que el stock → reorden y existencia en el mismo almacén.

**Alternativas:**
- Columnas de reorden en `commercial.stock` — rechazada: mezcla config lenta con saldo caliente; tabla dedicada trackea `source`/lead_time/auditoría.
- UI en `/almacen` — rechazada por Edgar: Compras es proyecto de primer nivel (semilla del futuro módulo de Compras: recepción/CxP).
- Usar `commerce_signals` para la señal de reorden — descartada: esa tabla exige `customer_id` (es CRM); el reorden se surface por reporte + finding.

**Consecuencias:**
- ✅ Umbrales reales del negocio reemplazan el hardcode; existencia crítica + sugerido operativos.
- ✅ CEDIS (compra central) sin config Kepler → el cómputo (RA.3) es crítico, no opcional.
- ⚠️ Naming de almacenes mixto (KEPLER-0X/MD-XX) → el importer reusa `STOCK_BRANCH_MAP`, no hardcodea.
- ⚠️ Bug `kdil.c4=0` afecta la existencia de ~2–10% de SKUs (ya `GREATEST(...,0)` en stock).
- ⏸️ Diferido: OC a recibir (RA.5), cron nightly + hallazgos + alertas (RA.8), write-back a Kepler.

**Plan:** [`FASES/FASE_RA_REABASTECIMIENTO.md`](FASES/FASE_RA_REABASTECIMIENTO.md).

---

## ADR-031 — **Cadena de compra real** (RA.15): Requisición → Orden de Compra → Orden de Entrada (la OE mueve stock)

**Fecha:** 2026-07-10 · **Estado:** Aceptado (OK de Edgar 2026-07-10) · **Implementado (local)** · Extiende ADR-030.

**Contexto:** El flujo de compras aplastaba toda la cadena en flags de estado sobre una sola tabla (`purchase_requisitions.estado`: approved→ordered→received) — "cada paso sólo cambiaba un botón". Re-verificación contra Kepler vivo (`md_03`, 2026-07-10) confirmó que la compra son **documentos distintos** con folio/fecha/líneas/costo propios: `X-A-30` requisición (opcional; 504/781 OCs nacen directas) → `X-A-35` OC → `X-A-37` vale → `X-A-40` orden de entrada (**única que toca el kardex `kdij`**) → `X-A-20` aplica/CxP. La mercancía entra al inventario **sólo en la orden de entrada**.

**Decisión:** Modelar los 2 eslabones con valor operativo propio, sobre tablas nuevas en `commercial.*` (nunca write-back a Kepler): **OC** (`purchase_orders` + `_lines`, folio `OC-YYYY-NNNNN`, lo que se manda al proveedor, estado `open→partial→received`) y **OE** (`goods_receipts` + `_lines`, folio `OE-YYYY-NNNNN`, recepción que admite **parciales** — varias OE contra una OC — con costo real por línea). La requisición (RQ) sigue siendo la necesidad + aprobación HITL (nuestro valor; Kepler ni la exige). Al aprobar se genera la OC (RQ→ordered); al completar la recepción, RQ→received (traza). **La OE mueve `commercial.stock`** vía un movimiento `in` (mismo contrato que `CommercialInventoryService`, lock pesimista) al almacén destino; traspaso (branch) además descuenta el origen best-effort (clamp a disponible).

**Reconciliación (clave):** el feed de stock de Kepler es un **snapshot absoluto** (`ON CONFLICT DO UPDATE SET quantity=EXCLUDED.quantity`, nightly). La OE es un **overlay optimista**: sube existencia al instante para visibilidad; el snapshot nocturno re-sincroniza a la verdad de Kepler (que ya trae su `X-A-40` porque MD captura la cadena "de golpe"). Auto-sanante, sin doble-conteo permanente → Kepler = verdad del inventario, nosotros = planeación + recepción.

**Alternativas:**
- OC/OE sin mover stock (sólo trazar) — rechazada por Edgar: quería el movimiento real.
- Reservar `commercial.stock` como WMS autoritativo (feed aditivo, no snapshot) — rechazada: rompe la simplicidad del feed y duplica la verdad; Kepler ya es el WMS.
- Seguir con flags sobre `purchase_requisitions` — rechazada: es el problema que originó el ADR (poco valor por paso).

**Consecuencias:**
- ✅ Cada paso es un documento con datos propios (folio, costo real, parciales, fill rate real por línea).
- ✅ Recepción visible al instante en existencia; se auto-reconcilia con Kepler cada noche.
- ⚠️ Ventana intra-día de posible sobre-conteo si Kepler ya procesó el `X-A-40` el mismo día → se corrige en el snapshot nocturno (aceptado para herramienta de planeación).
- ⚠️ Traspaso (género `N`) es cadena distinta en Kepler; MVP mueve +destino/−origen en nuestras tablas sin espejar `N-D-6`/`N-A-6` documento-a-documento (diferido).
- ⏸️ Diferido: `X-A-37` vale + `X-A-20` CxP (PaymentsService, Fase LM); auto-received por matching heurístico contra `X-A-40` de Kepler.

**Plan:** [`FASES/FASE_RA_REABASTECIMIENTO.md`](FASES/FASE_RA_REABASTECIMIENTO.md) §RA.15.

---

## ADR-031 — Wincaja (POS Access 97): landing schema separado `wincaja.*` + crosswalk, NO merge

**Fecha:** 2026-07-13 · **Estado:** Aceptado (OK de Edgar 2026-07-13) · **En curso (Fase W)** · Hereda ADR-010 (multi-tenant) y el patrón landing/reconciliación de ADR-029 (SM).

**Contexto:** Sucursales de Mega Dulces corren un POS distinto a Kepler: **Wincaja**, en **Access 97 (Jet 3.5)**, un `.mdb` por sucursal. Copias "Concentrada" viven en `.245` en `D:\Salidas\Bases\Concentradas` (accesibles desde el hub como `Z:\...`). 70 tablas con nombres limpios en español (`Articulos`, `Clientes`, `MovimientoClientes`, `MaestroMovAlmacen`/`DetallesMovAlmacen`, `PagosDia`, `Arqueos`, …) — esquema totalmente distinto al ofuscado `kd**/cN` de Kepler → **son dos software distintos**, no dos vistas del mismo.

Feasibilidad verificada (2026-07-13): ACE 12/16 rechazan el formato 97 ("base creada con versión anterior"); **`Microsoft.Jet.OLEDB.4.0` en proceso 32-bit** (`C:\Windows\SysWOW64\WindowsPowerShell`) abre los 4 `.mdb` reales read-only sin instalar nada. Sucursales: `10 PHIDALGO`, `30 MORELIA ABASTOS`, `32 MORELIA MADERO`, `50 CANINDO` (las de 2 MB son stubs inactivos).

**Hecho decisivo:** son las **mismas sucursales físicas** que Kepler (`10 PHIDALGO`=`md_01`=`MD-10`="Padre Hidalgo"), pero con **relación asimétrica**: Kepler es el sistema primario y Wincaja queda atrás **excepto `30 MORELIA ABASTOS` y `50 CANINDO`, que HOY siguen operando en Wincaja** (movimientos hasta 30/06/2026; `10 PHIDALGO` congelada en 31/05/2026 = ya migró a Kepler). O sea: para 30/50 Wincaja es la **fuente viva y única** — esas sucursales hoy están **ciegas** en la plataforma (no aparecen en Command Center/Maat/RA porque Kepler no las ve).

**Decisión:** Ingerir Wincaja a un **landing schema separado `wincaja.*`** (espejo 1:1 de las tablas relevantes, cada fila con `tenant_id` + `source_branch` + `imported_at`, RLS forzado, grants `app_runtime`). **Nunca** mezclar en `commercial.*`/`analytics.*` (Kepler) → cada fuente es dueña de sus filas → cero conflicto de duplicidad. Recarga **full por sucursal** (DELETE+INSERT en trx; los `.mdb` son snapshots mensuales "Concentrada", no incrementales) → idempotente por construcción sin depender de PKs naturales perfectas.

Relacionar = **capa de mapeo, no fusión física**: tabla `wincaja.branches` (crosswalk `source_branch` ↔ `kepler_code` ↔ `warehouse_code` + `status`) + crosswalk de artículo/cliente por `CodigoBarras`/`RFC`/código. Sobre eso:
- **30/50 (vivas en Wincaja):** un "bridge" alimenta las tablas canónicas que consume la plataforma → esas sucursales dejan de estar ciegas. NO hay duplicación (Kepler no las tiene).
- **10/32 (ya en Kepler):** import histórico/legacy; el solapamiento se vuelve **conciliación de fuentes** (¿cuadra Wincaja vs Kepler?), materia prima para SM (ADR-029) y Maat (ADR-028).

Extracción en **2 etapas** (desacopla la dependencia Jet del load PG): (A) PowerShell 32-bit Jet 4.0 → dump JSONL por tabla; (B) loader Node → UPSERT a `postgres_platform` (mismo patrón que `database/importers/`). Corre en `.245` (disco local, sin leer el `.mdb` vivo sobre SMB).

**Alternativas:**
- Merge en tablas Kepler (`commercial.*`) — rechazada: corrompe la verdad, imposible saber qué fuente escribió cada fila.
- Modelo canónico único con columna `source` ahora — rechazada: prematuro, todavía no está probado que "existencia" signifique lo mismo en ambos sistemas.
- `node-adodb` in-process — evitado: frágil (spawnea cscript 32-bit igual); el dump PS 32-bit ya está probado y deja artefacto auditable.

**Consecuencias:**
- ✅ 30/50 se vuelven visibles en la plataforma sin tocar Kepler.
- ✅ Lineage limpio; el solapamiento 10/32 es feature (cuadre), no bug.
- ⚠️ Cadencia: las "Concentrada" parecen refrescar mensual y van ~2 semanas atrás (max 30/06 al 13/07). Confirmar si hay un `.mdb` "Actual" más fresco para el importer permanente de 30/50.
- ⚠️ `PagosDia.Hora` es time-only (epoch 1899) → la fecha se resuelve por join a `Cortes`, no directo.
- ⏸️ Diferido: bridge a canónico para 30/50; conciliación Wincaja↔Kepler para 10/32; write-back Kepler (nunca).

**Plan:** [`FASES/FASE_W_WINCAJA.md`](FASES/FASE_W_WINCAJA.md).

---

## ADR-033 — **Conciliación bancaria** (Fase CB): reemplazar el workbook Excel por interfaz + catálogo limpio

**Fecha:** 2026-07-22 · **Estado:** Aceptado (OK de Edgar 2026-07-22) · Hereda ADR-010 (multi-tenant), ADR-028 (Maat: motor decide / hallazgos) y el patrón de conciliación de ADR-029 (SM).

**Contexto:** Finanzas concilia los bancos en un **workbook Excel manual** ("CUENTAS LUIS FRANCISCO"): **19 cuentas de banco + CAJA GENERAL + FACTORAJE**, ~**4,865 movimientos/mes** clasificados a mano con dos códigos por línea — `M` (tipo: I/G/C/TE/TI/CF/PF/DS/ID) y `C` (cuenta: 102/510/612/613/610/147…) — y una hoja CONCENTRADO que auto-suma por banco y calcula saldos + diferencias (factoraje, DEV SPEI). Verificado 2026-07-22 contra enero 2026: mi parse cuadra al peso con el CONCENTRADO (Compra $43,534,807 · Gasto $6,584,511 · Ingresos $52.95M · TI=TE $25.4M).

**Hallazgo decisivo:** los códigos `C` del Excel están **sobrecargados** — `612` mezcla SUA/IMSS ($1.05M) + comisión bancaria + pago de capital + arrendamiento + traslado de valores; `613` mezcla caja de ahorro + compra de vehículo + pagos a personas; hay `$1.6M` en `(vacío)` y códigos-typo (`/`, `50`, `i`). Además **no empatan con Kepler** (`612`=ROBO en `kdco`, `147` no existe, `510` vs `511`). → el Excel no es auditable ni conciliable de forma determinista.

**Decisión:**
1. **Interfaz en el proyecto Finanzas (`/finanzas/bancos`)** que reemplaza el Excel: subir estado de cuenta → clasificar con catálogo controlado → conciliar contra Kepler → bandeja de diferencias.
2. **Catálogo LIMPIO** (`finance.movement_categories`, 18 categorías) **alineado a cuentas Kepler** (comisión→`611-003`, IVA→`122`, compra→`511`, nómina→`601`, …), NO los códigos del Excel. El importer traduce `(código Excel + patrón de concepto)` → categoría limpia; lo ambiguo cae en `sin_clasificar` para resolver en la UI. (Decisión de Edgar: rediseñar, no migrar tal cual.)
3. **Ingesta por subida del XLSX** actual (parser exceljs) en F1; evoluciona a parser de estado de cuenta por banco después.
4. Schema `finance.bank_*` (RLS forzado, patrón A.0mt): `bank_accounts`, `movement_categories`, `bank_statements`, `bank_movements`, `bank_recon_matches`. UPSERT por `client_uuid` (no DELETE, regla de red Railway).
5. **Motor de conciliación determinista** (ADR-016/028): cruza banco ↔ posting Kepler por fecha+monto+contraparte (reusa patrón `expense_doc_chain`); las diferencias se vuelven hallazgos Maat (`finance.findings`, clase conciliación). El LLM fuera del cuadre.

**Alternativas:**
- Migrar los códigos del Excel tal cual — rechazada: perpetúa la ambigüedad y no concilia con Kepler.
- Seguir en Excel con macros — rechazada: no multiusuario, no auditable, no integrable con Maat.

**Consecuencias:**
- ✅ Cero doble tecleo, catálogo controlado (mata el `$1.6M` sin clasificar y los typos).
- ✅ Conciliación banco↔libro determinista + diferencias como hallazgos.
- ✅ La interfaz da el detalle por banco que Kepler colapsa en el `102` único.
- ⚠️ El equipo cambia de hábito (códigos nuevos) — mitigado con mapeo automático en el import.
- ⚠️ `kepler_link` por banco (mapear el 102 consolidado a cada cuenta) queda para F4 (el banco en Kepler vive en `c7` texto libre).

**Plan:** [`FASES/FASE_CB_CONCILIACION_BANCARIA.md`](FASES/FASE_CB_CONCILIACION_BANCARIA.md).

---

## ADR-034 — **Comercio conversacional por WhatsApp** (Fase F): el bot arma, el humano confirma, el pedido cae en la cadena de Reparto ya construida

**Fecha:** 2026-07-24 · **Estado:** Aceptado (decisiones de Edgar 2026-07-24) · Hereda ADR-006 (Meta Cloud API), ADR-007 (Claude Haiku tool-use), ADR-016 (motor decide / LLM fuera del dinero) y ADR-027 (última milla = orquestación).

**Contexto:** Los clientes deben poder pedir por WhatsApp con un chat conversacional y que esos pedidos se conviertan en **repartos** a domicilio. La "mitad de atrás" **ya existe y está en beta**: `CommercialHomeDeliveryService.createIntake()` recibe un pedido (cliente de cartera o **casual** dedupe por teléfono) con `delivery_channel='whatsapp'` y lo arma vía `createDraft → replaceLines → place`; de ahí `/reparto/asignar` lo despacha a un repartidor (rol `repartidor`), que cobra contra-entrega (COD, firma + geocerca) y liquida (`rider_liquidations`). Lo único que falta es la **capa conversacional de entrada**.

**Decisión:**
1. **Canal:** Meta WhatsApp Cloud API directo detrás de un puerto abstracto `WhatsAppPort` (ADR-006). Adaptador Meta + adaptador simulador para desarrollo/pruebas sin BSP.
2. **Nivel de autonomía = "bot arma / humano confirma"** (elección de Edgar). El bot entiende el pedido por lenguaje natural, resuelve productos y arma el carrito, captura domicilio, y crea la orden en estado **`pending_approval`** (ADR-013 ya lo soporta). El pedido cae en una **bandeja de revisión** (`/reparto/pedidos-whatsapp`, patrón televenta): un operador la revisa, la confirma (dispara `place`/reserva de stock) y de ahí sigue el flujo normal de `/reparto/asignar`. **El bot nunca confirma ni cobra solo** en el piloto.
3. **El LLM fuera del camino del dinero (ADR-016):** Claude Haiku orquesta la conversación por tool-use (`buscar_producto`, `agregar_al_carrito`, `capturar_domicilio`, `confirmar`), pero **producto→SKU→precio→total los calcula el motor determinista** (catalog-search + Match-AI Fase K + pricing). El LLM no inventa precios.
4. **Infra:** sumar **Redis + BullMQ** (elección de Edgar) para colas `whatsapp-in`/`whatsapp-out` (idempotencia por `message_id`, reintentos, absorbe picos). Desbloquea también G (event bus), H (idempotencia fintech), I (WS scaling). Degradación grácil: sin `REDIS_URL` procesa in-process (mismo patrón que `CacheModule`).
5. **Estado de conversación:** tabla `whatsapp.conversation_threads` (o `commercial.*`) por número de teléfono, con carrito en curso + estado del diálogo + `handoff` a operador cuando el bot no entiende.
6. **Reuso máximo, módulo nuevo mínimo:** `libs/whatsapp` solo contiene canal + orquestador + hilos + bandeja. Clientes, catálogo, pedido, reparto, cobro y liquidación se reusan tal cual.

**Alternativas:**
- Bot 100% autónomo que cierra y cobra solo — **diferido**: más riesgo para el piloto; la bandeja humana es el freno de seguridad. Se puede subir la autonomía por monto/cliente después (híbrido) sin rehacer nada.
- BSP con UI (Wati/Twilio) — rechazada (ADR-006): markup por mensaje + menos control.
- RAG sobre catálogo para el bot — innecesario: catalog-search + Match-AI ya resuelven producto por nombre mejor y de forma determinista (mismo criterio que ADR-026).

**Consecuencias:**
- ✅ Time-to-value bajo: la cadena pedido→reparto ya está; el trabajo se concentra en canal + conversación + bandeja.
- ✅ Aislamiento de vendor (puerto) + degradación sin Redis + simulador → se construye y prueba sin depender de trámites de Meta.
- ✅ Freno humano en el piloto; sube a autónomo cuando haya confianza.
- ⚠️ Requisitos operativos de Meta (app verificada, número, plantillas 24h) son bloqueantes para producción real (no para desarrollo con simulador).
- ⚠️ `createIntake` hoy hace `place` y deja `confirmed`; hay que dejarlo en `pending_approval` cuando el origen es el bot (cambio pequeño y localizado, F.3).

**Plan:** [`FASES/FASE_F_WHATSAPP_BOT.md`](FASES/FASE_F_WHATSAPP_BOT.md).

---

## ADR-035 — **Bot WhatsApp avanzado** (Fase FIQ): model-tiering + candados de canal público, el motor sigue poniendo los números

**Fecha:** 2026-07-27 · **Estado:** Aceptado · Implementado (local) · Hereda ADR-007 (Claude tool-use), ADR-016 (motor decide dinero) y ADR-034 (bot arma / humano confirma).

**Decisión:** subir la inteligencia del bot SIN mover el dinero al LLM. (1) **Model-tiering** Haiku→Sonnet por heurística barata (mensaje largo, hilo extenso, ambigüedad/comparación/negociación/mayoreo/factura) — Haiku conduce el grueso, Sonnet los turnos difíciles. (2) **Auditoría por turno** `whatsapp.bot_chat_log` (modelo/tools/iteraciones/latencia + feedback ±1) = observabilidad + fuente del throttle + futura few-shot. (3) **Throttle/budget-guard** (`WHATSAPP_DAILY_TURN_CAP`, def 50 turnos/24h por teléfono → handoff + template, sin LLM): un canal público sin techo es vector de gasto/DoS. (4) **Opt-out (BAJA/STOP) antes del orquestador** (ya existía, ADR-034/F.8): compliance Meta = ban si se ignora. El loop vive en `libs/whatsapp`; los datos entran por `COMMERCE_CONVERSATION_PORT` (sin acoplar a commercial). Las tools de mercado (FIQ.8: `top_productos`/`tendencias_mercado`, prueba social sobre demanda real, tenant explícito) heredan este ADR.

**Consecuencias:** ✅ mejores respuestas donde pagan + techo de costo/abuso + trazabilidad. ⚠️ `claude-sonnet-5` debe existir para la cuenta (configurable `WHATSAPP_SONNET_MODEL`; si falla, el turno degrada a handoff). Diferido: few-shot por similitud, captura de 👍/👎, extended thinking.

---

## ADR-036 — **Identidad del contacto por E.164 canónico** (Fase FIQ, raíz del 10x)

**Fecha:** 2026-07-27 · **Estado:** Aceptado · Implementado (local) · Hereda ADR-010 (multi-tenant).

**Decisión:** resolver `customer_id` por teléfono NORMALIZADO (`52XXXXXXXXXX`) contra `customers.whatsapp` (índice funcional `mx_normalize_phone`), no por `phone` legacy ni match exacto. Un solo formato en todo el pipeline (inbound `521…`, envío `52…`, storage `+52…`) vía util compartido `mx-phone` + fn SQL espejo. Enrutamiento inbound multi-tenant por `whatsapp.phone_number_tenant_map` (deprecar `WHATSAPP_TENANT_ID` hardcodeado). Es la **palanca raíz**: sin esto, mayoreo/historial/trust/personalización/reorden quedan vacíos en silencio → el backfill+normalización de `customers.whatsapp` es definición-de-done, no pendiente.

**Consecuencias:** ✅ desbloquea FIQ.3/4/7/10 de golpe; casual reconocido la próxima. ⚠️ cobertura del backfill de `whatsapp` es la métrica crítica.

---

## ADR-037 — **Trust-score determinista + gate** (Fase FIQ): el motor decide, el LLM comunica y nunca acusa

**Fecha:** 2026-07-27 · **Estado:** Aceptado · Implementado (local) · Hereda ADR-016 y ADR-020/021 (Horus: motor decide / feedback L2).

**Decisión:** detectar contactos que "solo juegan" (charlan y nunca compran) o "no reciben pedidos" (no-show/rechazo real) con un motor **CERO LLM** (`ContactTrustEngineService`) que agrega señales reales por teléfono (cancelaciones, entregas fallidas, conversaciones-sin-pedido, apartados vencidos, deuda) → tier `neutral/allow/require_deposit/block` con umbrales por tenant (`commercial.trust_thresholds`) + guard `min_observations` (cold-start neutro, no penaliza nuevos). El gate vive en `confirmar_pedido`: `block`→handoff humano, `require_deposit`→pedir anticipo/transferencia. El LLM comunica con calidez y **NUNCA** revela el score, acusa, ni menciona historial. `require_deposit` **NO es cobro online** (no hay pasarela; Fase H diferida; orders cash-only por CHECK): se resuelve como transferencia verificada por humano o handoff; el gate no toca el CHECK cash-only.

**Consecuencias:** ✅ filtra abuso sin bloquear clientes buenos ni nuevos; auditable/overridable (feature store `commercial.contact_trust_features`). ⚠️ emisión a `commercial.commercial_findings` (bandeja ops) diferida para no chocar el resolve-stale del cron de customer_360 (usar `source` distinto).

---

## ADR-038 — **Apartado con TTL** (Fase FIQ): reserva temporal de stock, el motor reserva y un cron libera

**Fecha:** 2026-07-27 · **Estado:** Aceptado · Implementado (local) · Hereda ADR-016 y clona el patrón `lead_reservations` (Fase E).

**Decisión:** "apártame esto" = reserva de stock con TTL, anclada al teléfono (aun sin `customer_id`). `commercial.stock_reservations`/`_lines` + folio `AP-YYYY-NNNNN` (`reservation_sequences`). El apartado **incrementa `reserved_quantity`** reusando `OrderStockService.reserve` (con `referenceType='reservation'` + guard anti-congelamiento de inventario físico) — atómico todo-o-nada. Un cron `@Cron('30 */5')` con `KNEX_NEW_DB_ADMIN` libera vencidos (keyed por `tenant_id` propio, bypass RLS) y devuelve el stock. Apartar vacía el carrito de trabajo → no doble-reserva si luego confirma. NO crea orden ni cobra (ADR-034).

**Consecuencias:** ✅ evita sobreventa del producto apartado; auditable (movimientos `reserve`/`release`). ⚠️ conversión apartado→orden es manual (humano libera y coloca); cron no expuesto por HTTP.

---

## ADR-039 — **Geolocalización del pedido** (Fase FIQ): captura de pin en `delivery_address`, ETA/geocode diferido a GEO_PORT

**Fecha:** 2026-07-27 · **Estado:** Aceptado (core) · Implementado (local) · Hereda ADR-027 (última milla).

**Decisión:** aceptar el pin de ubicación de WhatsApp (`type=location`): el adapter de Meta extrae `lat/lng` a `InboundMessage.location`, el ingest lo pasa al orquestador y éste mete las coords en `delivery_address` (`{lat,lng,street}`) — que el **geofence de última milla ya lee** (`parseCoords`, validación de entrega a 20 m). Sin tabla ni columna nuevas (reúso del JSONB de dirección). El **ETA** (`route_eta_min`) y el **geocode de texto** se difieren a un **GEO_PORT** (promover `MapboxService` a puerto inyectable) porque (a) requieren `MAPBOX_TOKEN` y (b) el ETA "post-dispatch" no es computable al momento del pedido sin auto-asignación de repartidor (dispatch manual hoy). Notas de voz (STT) diferidas con ADR explícito.

**Consecuencias:** ✅ el repartidor llega por GPS aunque el cliente no sepa su calle; cero dependencia externa para el core. ⚠️ un pin sin dirección deja `street` placeholder → el prompt pide calle/referencia igual.

> **Nota FIQ.10 (outbound reorden):** no requiere ADR propio — hereda ADR-016 (el motor decide a quién/qué) y ADR-034/F.8 (envío por plantilla Meta aprobada + opt-in). El envío está gated por `WHATSAPP_REORDER_TEMPLATE`.

---

## ADR-040 — **Conector ContPAQi** (Fase CP): ContPAQi = SoR contable externo, la plataforma = engagement

**Fecha:** 2026-07-27 · **Estado:** Aceptado · CP.0–CP.4 implementados (local) · Hereda ADR-016/028.

**Decisión:** NO construir "nuestro ContPAQi" (contabilidad electrónica / DIOT / estados financieros = commodity regulado, moving-target del SAT, cero diferenciación — el mismo núcleo que Maat decidió no tocar). En su lugar, **integrar**: ContPAQi es el **system of record contable/fiscal**; la plataforma es el **system of engagement** (lee del SoR, agrega Maat + CB + analytics, y —a futuro— empuja pólizas por importación de archivo). **Jamás escritura directa a la DB de ContPAQi** (la corrompe); el push va por el import soportado (TXT/Excel) con HITL (contador importa). Conexión decodificada: **SQL Server 2022, instancia `COMPAC` en `192.168.0.35`** (servidor `SERVCONTABILIDA`), 1 empresa de Contabilidad (`ctLUIS_FRANCISCO_LOPEZ_GUTIERREZ`, persona física), driver `mssql` con `instanceName`, login read-only `platform_ro`.

**Alternativas:** (a) construir contabilidad propia → rechazada (regulada, sin moat); (b) SDK COM two-way → diferido (CP.7, solo si el file-import no basta); (c) API cloud ContPAQi → limitada.

**Consecuencias:** ✅ Maat lee los **libros fiscales reales** (balanza consolidada `analytics.contpaqi_ledger_monthly`) sin reconstruir desde Kepler; ✅ conciliación bancaria anclada en la contabilidad real (auxiliar por banco, resuelve "los 17 bancos comparten el 102"); ✅ riesgo fiscal EFOS sobre los proveedores de los libros (109 en listas SAT, 6 EFOS → bandeja de hallazgos). ⚠️ segmentación por sucursal NO confiable (~2% de movimientos con segmento) → ContPAQi es la verdad fiscal **consolidada**, el detalle por sucursal se queda en Kepler; el gap fiscal-vs-operación (~$12M/mes) es estructural (IVA/alcance de la entidad), no error. Diferidos: CP.5 push de pólizas (necesita spec del formato de importación), materialidad CFDI↔póliza, CP.6 puerto genérico, CP.7 SDK. Plan en [`FASES/FASE_CP_CONTPAQI.md`](FASES/FASE_CP_CONTPAQI.md).

---

## ADR-041 — **Validación y Cuadre de Pólizas** (Fase PV): partida doble completa desde el SoR + detectores deterministas

**Fecha:** 2026-07-31 · **Estado:** Aceptado · PV.0–PV.4 en código (local) · Hereda ADR-016/028/040.

**Contexto:** el área de contabilidad necesita saber "¿esta póliza se subió mal?" a nivel individual. No se podía: ninguna tabla nuestra guardaba la **partida doble completa por póliza** — `analytics.expense_entries` solo tiene la pata de cargo de 511/6xx, y `analytics.ledger_monthly` es SUM mensual por cuenta. El único cuadre existente era el caso puntual XD5501.

**Decisión:** persistir el detalle completo (ambas patas) en `analytics.gl_polizas` (header) + `gl_poliza_lines` (asientos), desde **ambas fuentes**: **ContPAQi** (verdad fiscal — `Polizas`/`MovimientosPoliza`/`AsocCFDIs` traen Cargos/Abonos totalizados + el **UUID del CFDI** que Kepler no guarda) y **Kepler** (`kdc2YYMM`, detalle por sucursal). Sobre esto corren 6 detectores deterministas en `MaatPolizaService` (el motor decide, Maat narra, LLM fuera): `poliza_no_cuadra`, `cuenta_no_afectable`, `periodo_sospechoso`, `poliza_duplicada_exacta`, `cfdi_importe_no_coincide` (cruce EXACTO por UUID), `kepler_vs_contpaqi_descuadre` (familia×mes). UI "Auditor de pólizas" (`/contabilidad/polizas`) + tool `maat_poliza_cuadre`.

**Alternativas:** (a) solo Kepler → rechazada (catálogo sucio, sin UUID → cruce CFDI solo heurístico); (b) solo ContPAQi → pierde el detalle por sucursal; (c) reconciliar por folio Kepler↔ContPAQi → las numeraciones no son 1:1, se hace a **familia×mes** sobre las balanzas mensuales que ya existen.

**Consecuencias:** ✅ por primera vez se puede señalar una póliza concreta descuadrada / con cuenta equivocada / periodo equivocado; ✅ cruce póliza↔CFDI exacto por UUID (imposible con Kepler); ✅ los duplicados que antes se borraban en silencio al importar ahora se reportan. ⚠️ el cuadre fino por póliza es ContPAQi (Kepler agrega las de diario sin folio); la reconciliación Kepler↔ContPAQi es a nivel familia (catálogos distintos). Solo detecta — la corrección la hace el contador en el SoR. **Pendiente:** correr importers en la máquina de feeds (`CONTPAQI_SQL_PASSWORD` + Kepler LAN) + aplicar mig `20260731130000` a Railway + verificar el join real de `AsocCFDIs`. Plan en [`FASES/FASE_PV_VALIDACION_POLIZAS.md`](FASES/FASE_PV_VALIDACION_POLIZAS.md).

---

## ADR-042 — **Captura bancaria por WhatsApp** (Fase CBW): la foto es comprobante en staging, nunca asiento directo

**Fecha:** 2026-08-06 · **Estado:** Aceptado · CBW.0–CBW.4 en diseño · Hereda ADR-016/033/034.

**Contexto:** los encargados de plaza depositan las ventas diarias y hoy mandan la ficha/captura de transferencia por WhatsApp a un número existente, donde se teclea a mano al libro de bancos (Excel/`finance.bank_*`). Se quiere que esa foto entre "sola" al libro, con OCR, atribuida a quién la envió + cuenta + importe. Verificado sobre `01 ENERO 2026.xlsx`: los depósitos son 2,906/mes, 99.8% código `102`, conceptos `VENTAS <plaza>`/tarjeta/efectivo, organizados por sucursal.

**Decisión:** la foto de WhatsApp entra a una **bandeja de captura (staging)** con la evidencia + OCR; **nunca se auto-asienta al llegar**. Al **validar** (gate humano), la captura **se materializa como renglón de depósito en el libro** (`finance.bank_movements`: ingreso `M=I` / código `102` / cobranza, encuentra o crea el estado de cuenta del mes de la cuenta y actualiza sus totales) — sin teclear nada. Es el modelo *go-forward* de CB (de agosto 2026 en adelante el libro se lleva por la interfaz, no por Excel), así que el depósito de WhatsApp es un movimiento más entrado por la interfaz. Dos controles antes de tocar el libro (CBW.5 — número **solo para depósitos internos**, sin SÍ/NO): (1) **allowlist de remitentes** (`finance.bank_capture_senders`) da identidad al teléfono (persona + sucursal + cuenta por defecto) y filtra quién puede postear; **cada foto entra directa a la bandeja como "por validar"** (`status='confirmado'`) — el acto de enviarla es la intención, no hay confirmación por chat (elimina la ambigüedad del "sí" en lote cuando manda varios seguidos); el bot solo acusa recibo ("Recibí tu depósito de $X"); un autorizado que manda texto sin foto recibe un recordatorio, NO cae en el bot comercial; (2) **validación humana en la UI** (`/finanzas/bancos › Capturas WhatsApp`) = **único gate**: escribe el renglón (`client_uuid = whatsapp:<captureId>`, idempotente) y lo liga (`bank_movement_id`). El motor pone los números (OCR + cuenta + statement), el LLM/bot solo comunica. Cada foto = una captura independiente (sin importar 1 min o 10 días entre una y otra; nada se pierde — todas llegan a la bandeja). La conciliación contra Kepler/ContPAQi sigue igual (el renglón nace `recon_status='pending'`).

**Alternativas:** (a) alta directa de un `bank_movement` "capturado por WhatsApp" → rechazada (rompe el modelo statement-based: sin saldo corrido ni cuenta resuelta, contamina el cuadre de CB, viola ADR-016); (b) número dedicado nuevo → innecesario (el ruteo por allowlist separa el flujo bancario del comercial en el mismo número); (c) auto-registrar sin confirmar → rechazada (canal de dinero exige doble control humano).

**Consecuencias:** ✅ reúsa ~85% (canal Meta+webhook de Fase F, OCR `extractDepositSlip` de CC, libro `finance.bank_*` de CB, Cloudinary, identidad E.164); lo nuevo es solo cableado + 2 tablas. ✅ el comprobante queda ligado a persona/sucursal/cuenta sin teclear. ⚠️ requiere el media-download de Meta (FIQ.9, único pendiente del bot) = CBW.0; ⚠️ arranca vacío hasta sembrar el registro de remitentes (teléfono→nombre→sucursal→cuenta). Diferido: cuadre automático captura↔estado de cuenta (CBW.5), notas de voz (STT). Plan en [`FASES/FASE_CBW_BANCOS_WHATSAPP.md`](FASES/FASE_CBW_BANCOS_WHATSAPP.md).

---

## ADR-043 — **Endurecimiento de infra + worker-tier** (Fase INFRA): activar/separar, no re-arquitecturar

**Estado:** Aceptado

**Fecha:** 2026-08-12

**Contexto:** Todo corre en **un solo proceso NestJS** (REST + 6 gateways WS + ~40 `@Cron` + IA de minutos + refresh de MVs) desplegado como **1 servicio Railway**. Esto ya causó **OOM → ECONNRESET/502**, clava el API a 1 instancia (con N instancias los 40 crons se dispararían N veces), pone el trabajo LLM/visión en el request-path sin límite de concurrencia, y el `nightly` es un tren de ~55 importers en serie. Además: secretos en `.env` (incidente de creds expuestos pendiente de rotar), observabilidad = solo Sentry (errores), media por Cloudinary con egress caro (~200GB/mes). El proyecto NO necesita microservicios por dominio (los `libs/*` ya dan modularidad); necesita **activar tecnología ya presente** (Redis/BullMQ dormidos, `@aws-sdk/client-s3` instalado, `ops/observability/` diseñado) y **separar procesos** que comparten código+DB.

**Decisión:** Adoptar el patrón **monolito modular + worker-tier + broker de colas**, sin romper el dominio en servicios de red. Se aplica el top-5 en orden: (1) **secretos → bóveda** (Infisical/Doppler), (2) **observabilidad** (nestjs-pino JSON + OpenTelemetry + Grafana/Loki/Prometheus), (3) **worker-tier con `pg-boss`** (cola sobre el propio Postgres, cero Redis nuevo; proceso `WORKER=true` con el mismo código Nx y toggle estilo `ENABLE_MULTITENANT`), (4) **media → bucket propio de Railway** (Tigris, S3-compatible; el `ObjectStorageService` ya lo usa — no Cloudflare R2), (5) **CI extendido** (`nx affected` + `run-all-tests` en el gate). Cada pieza entra por toggle, default OFF, prod intacto hasta validar.

**Alternativas consideradas:**
- **Microservicios por bounded-context** (finance/commercial/logistics como servicios separados): rechazado — a 1 dev el costo de red + despliegues + consistencia distribuida no se paga; los `libs/*` ya aíslan.
- **Redis + BullMQ como cola** (en vez de pg-boss): diferido — ya está instalado pero exige un servicio Redis nuevo; `pg-boss` reusa el Postgres existente y encaja con "NO Redis hasta Fase F". Se reactiva Redis cuando el volumen (WhatsApp Fase F, Socket.IO multi-instancia) lo justifique.
- **Kubernetes / Kafka / RabbitMQ / gRPC / Terraform**: rechazado — sobre-ingeniería para la escala actual; Railway + config-as-code (`railway.json`) + pg-boss cubren todo.
- **Fastify en vez de Express**: evaluado, diferido — gana RAM/throughput pero la migración (multer, adapter socket.io) es no trivial; se revisita si el OOM persiste tras el worker-tier.

**Consecuencias:**
- ✅ Desbloquea escalar el API horizontal (crons salen del proceso web) y aísla IA/ETL/MV del tráfico → ataca el OOM de raíz.
- ✅ Reusa lo ya presente (pg-boss sobre Postgres, aws-sdk, ops/observability); mínima tecnología nueva de operar.
- ✅ Cierra el incidente de secretos y da visibilidad (traces/métricas) para diagnosticar caídas.
- ⚠️ Introduce un 2º proceso desplegable (worker) y un gestor de secretos externo → más superficie operativa para 1 dev; mitigado con toggles y default OFF.
- ⚠️ pg-boss carga trabajo de cola sobre el mismo Postgres (aceptable a este volumen; migrable a Redis después).
- 🔄 Reversible: cada toggle apaga su pieza; el worker es el mismo binario del API.

Plan en [`FASES/FASE_INFRA_WORKER_TIER.md`](FASES/FASE_INFRA_WORKER_TIER.md). Hereda ADR-016 (motor decide / LLM fuera del camino) y complementa ADR-035 (`feeds-ingest`, el primer worker aislado).

---

## Cómo agregar un ADR nuevo

1. Copiar `ADR-000` (la plantilla) renombrando al siguiente número correlativo.
2. Completar contexto, decisión, alternativas, consecuencias.
3. Estado inicial: **"Propuesto"**. Después de discutir/validar: **"Aceptado"**.
4. Si una decisión vieja se reemplaza: marcar la vieja como "Superseded by ADR-XXX" y crear la nueva.

---

## ADR-046 — **Motor de Rentabilidad** (Fase MR): tres márgenes con dueño, no un margen con opinión

**Estado:** Propuesto

**Fecha:** 2026-08-21

**Contexto:** el levantamiento de Compras fijó el problema en números — margen ~**11.5%** contra un objetivo de **15%**, y sin visualización integral de rentabilidad **en el momento de decidir**. Hoy Compras ve costo, inventario y rotación; Marketing trabaja promociones y apoyos; Comercial mueve precio y volumen; Finanzas conoce el resultado después. Las variables existen pero viven separadas, así que las tres áreas discuten opiniones en vez de discutir cómo cerrar 3.5 puntos.

Al mapear la cascada contra prod (2026-08-21) aparecieron tres hechos que cambian el alcance: (1) `commercial.order_lines` tiene **18 filas** — la venta real no pasa por la plataforma, vive en el sell-out de Kepler/Wincaja, así que el descuento al cliente es **derivado** (lista vs facturado), no capturado; (2) `catalog.products.cost_base` no tiene definición cerrada neto/bruto — si el motor resta descuentos sobre un costo que ya los trae, los **cuenta dos veces**; (3) la unidad de medida ya produjo un error real y visible: `/comercial/pricing` marcaba `CH ORBIT 4S / 40` como "bajo costo" con **$67.07 de costo contra $2.11 de precio** — costo por caja contra precio por pieza.

**Decisión:**

- **Tres márgenes, no uno**, cada uno con **un solo responsable**: *comercial bruto* (precio − costo → Comercial+Compras), *negociado* (+ descuentos, bonificaciones, apoyos del proveedor → Compras), *integral/contribución* (− descuentos al cliente, promos absorbidas, logística atribuible → Dirección/Finanzas). Publicar un margen único vuelve a mezclar fenómenos de dueños distintos y nadie responde por la desviación.
- **El diccionario del margen precede al código.** MR.0 no entrega software: entrega la ficha firmada de cada componente (fórmula, fuente, nivel, periodicidad, **regla de atribución**, responsable, signo). Programar antes automatiza ambigüedades.
- **Toda la cascada se normaliza a la unidad `kepler_ods.kdii.c11`** antes de sumar, usando la escalera `c11` / `c80`+`c81` / `c83`+`c84` (93.5% de cobertura). `catalog.products.unit_sale` **no** es fuente de unidad: dice `PZA` donde Kepler dice `PAQ` en 5,906 de 8,708 productos.
- **Feature store, no consultas ad-hoc**: `analytics.margin_components` (grano SKU×periodo×componente) → `margin_rollup` (4 niveles) → `margin_gap_bridge` (la brecha descompuesta por palanca y responsable) + `commercial.margin_targets` (la meta es dato capturado, no constante en el código).
- **La brecha descompuesta y los simuladores son el producto**, no un extra: un tablero que solo dice "11.5%" es BI descriptivo. Cada palanca de la descomposición es navegable a sus documentos vía el resolvedor `entity-ref` existente.
- **Los componentes sin fuente se declaran visiblemente ausentes** (hoy: promociones propias con `commercial.promotions` en 0 filas, y costo logístico con `logistics.shipment_expenses` en 0). Un margen integral que omite un componente en silencio es peor que uno incompleto y honesto.

**Alternativas consideradas:** *(a)* un único "margen integral" — rechazado: sin dueño por componente, la desviación no es accionable. *(b)* Calcular al vuelo por request — rechazado: multi-fuente y caro, y produce números distintos según quién pregunte. *(c)* Empezar por la pantalla y definir sobre la marcha — rechazado explícitamente: es la forma de automatizar ambigüedades y pagarlas caro después. *(d)* Modelar la venta en `commercial.orders` para capturar el descuento al cliente — fuera de alcance: implicaría mover la operación de venta a la plataforma.

**Consecuencias:** ✅ Compras sabe qué negociar, Marketing cuánto puede invertir, Comercial hasta dónde mover el precio, Finanzas qué contribución se genera — todos sobre la misma cascada. ✅ Reusa lo que ya existe y está vivo: `erp_purchase_adjustments`, `erp_supplier_payments.descuento` (c84), `supplier_discount_policy`, `erp_goods_receipts`, `reorder_policy`, `product_sales_stats`, `entity-ref`. ⚠️ Bloqueado por dos decisiones de negocio (neto/bruto y criterio de atribución de notas de crédito a SKU) que **no** puede tomar Sistemas. ⚠️ La exactitud del descuento al cliente depende de que el sell-out traiga precio de línea — a verificar en MR.2. Hereda **ADR-016** (el motor decide, el agente comunica, el LLM fuera del camino del dinero): ningún número de la cascada lo produce un modelo. Plan en [`FASE_MR_MOTOR_RENTABILIDAD.md`](FASES/FASE_MR_MOTOR_RENTABILIDAD.md).

---

## ADR-045 — **Transportes de comunicación** (cliente↔servidor y in-process): REST + Socket.IO como columna, el resto con compuerta

**Estado:** Aceptado

**Fecha:** 2026-08-18

**Contexto:** el stack (NestJS 11 + Angular 22) admite muchos más transportes de los que usamos, y la falta de una decisión escrita dejó **cuatro huecos** que se veían como "pendientes" sin serlo: (1) el streaming del chat de Maat es SSE **escrito a mano** sobre `POST` y parecía una desviación del `@Sse()` de Nest; (2) `EventEmitterModule.forRoot()` estaba cargado en `AppModule` con **0 emisores y 0 `@OnEvent`** en todo el repo; (3) los scripts `generate:openapi` / `generate:client` / `api:gen` apuntaban a `scripts/generate-openapi.ts`, **archivo que no existía** — el cliente Angular generado nunca se adoptó (los ~41 módulos usan services HTTP a mano); (4) GraphQL / gRPC / microservicios Nest aparecían recurrentemente como "lo que falta" sin que nadie hubiera decidido que no van.

**Decisión:** el catálogo de transportes queda **cerrado y explícito**:

- **REST HTTP/JSON** (`@Controller` + `HttpClient` + interceptor JWT) = transporte por default de todo dato bajo demanda.
- **Socket.IO** (8 namespaces, JWT en el handshake, room `tenant:<id>`, `redis-adapter` cuando hay `REDIS_URL`) = todo push server→cliente **con sesión abierta**.
- **Web Push (VAPID + ngsw)** = push **sin** sesión abierta (vendedor/portal).
- **SSE artesanal sobre `POST`** = único caso de streaming incremental (chat AI). **NO se usa `@Sse()`** a propósito: ese decorador registra la ruta como **GET** y el payload (historia + imagen base64) no cabe en query string, y `EventSource` no manda `Authorization`. El contrato es: `event: step|done|error` + comentarios `: ping` de keepalive; el front lo lee con `HttpClient(observe:'events', reportProgress)`.
- **In-process cross-dominio: puertos tipados** (`libs/contracts/src/ports/*`), **no** bus de eventos por strings. Se retira `EventEmitterModule`.
- **Trabajo diferido: `pg-boss`** (ADR-043) y BullMQ solo donde ya está (WhatsApp). **No** se usa `LISTEN/NOTIFY` de Postgres: pg-boss ya cubre el caso.
- **Contrato OpenAPI: snapshot, no codegen de cliente.** `npm run generate:openapi` baja `/api/docs-json` a `swagger.json` y **diffea** operaciones contra el snapshot previo. La generación del cliente Angular se retira (junto a `openapi-config.json` y `@openapitools/openapi-generator-cli`).

**Alternativas y compuertas (qué tendría que pasar para reabrir):**
- **GraphQL** — rechazado: el front consume vistas concretas por pantalla y el over-fetching no es un problema medido. *Compuerta:* un consumidor externo (app de terceros) que necesite armar sus propias consultas.
- **gRPC / microservicios Nest** (`Transport.TCP/RMQ/KAFKA/NATS`) — rechazado, coherente con ADR-043 (monolito modular + worker-tier). *Compuerta:* que el worker deje de compartir código con el API, o un 2º lenguaje en el stack.
- **Adoptar el cliente OpenAPI generado** — rechazado hoy: reescribir ~41 módulos de services a mano sin ganancia funcional. *Compuerta:* un 2º consumidor de la API que no sea `apps/view|vendor|portal`.
- **`@Sse()` nativo** — no aplica mientras el stream necesite POST + Authorization.
- **Bus in-process (EventEmitter2)** — se puede reintroducir si aparece un side-effect con **N** consumidores desacoplados; con 1 consumidor, el puerto tipado gana.

**Consecuencias:** ✅ el stream de Maat ya no muere por proxy idle (keepalive 15s) ni quema tokens contra un socket muerto (corta en el borde de la iteración cuando el cliente se va, y no audita respuestas que nadie va a leer). ✅ menos superficie: fuera un módulo global inerte y dos dependencias muertas. ✅ `generate:openapi` vuelve a correr y ahora sirve para revisar el diff del contrato antes de commitear. ⚠️ el snapshot `swagger.json` está gitignored: el diff es local, no un gate de CI (candidato a CI después). Hereda ADR-016 (motor decide / LLM fuera del camino) y ADR-043 (monolito modular + worker-tier).

**Actualización 2026-08-29 (ADR-052):** la cláusula de *contrato de tipos* (services a mano + OpenAPI solo snapshot, cliente generado rechazado) se **revisa** con dato nuevo medido — 849 contratos HTTP escritos a mano y desacoplados + hueco de validación en 310 `@Body()`. Se adopta una **fuente única de tipos en `libs/contracts` importada por los dos lados** (no el cliente OpenAPI generado, que sigue rechazado). Ver **ADR-052** (abajo). El resto de ADR-045 (REST+Socket.IO, GraphQL rechazado, puertos in-process, SSE, snapshot OpenAPI) queda intacto.

---

### ADR-046: Consolidación de la ingesta — `kepler_ods` como único crudo canónico Kepler

**Estado:** Aceptado

**Fecha:** 2026-08-20

**Contexto:** la frescura de un dato en prod depende del eslabón MÁS LENTO de su cadena de feeds, y hoy hay demasiados eslabones independientes. Catálogo 2026-08-20: **69 feeds activos**, pero **solo 2 leen `kepler_ods`** (el crudo canónico, espejo de 207 tablas Kepler, replicación lógica continua, fresco al minuto). El resto re-lee fuentes MÁS VIEJAS que ya viven, frescas, en el mismo Postgres: **36 leen `branches`** (md_* directo / KP_CONCENTRADA @4h cross-LAN / Mega_Dulces .245 por archivos), **6 leen el `mart`** consolidado on-prem, 17 son transforms 2º nivel sobre `prod` (OK), 8 son externos irreducibles. Resultado: split-brain (el mismo atributo distinto en dos pantallas), reversión de identidad @02:00, precios stale 6 días. Diagnóstico completo en [`MODELO_CANONICO_DATOS.md`](../MODELO_CANONICO_DATOS.md) (2026-08-15). Trayectoria ya iniciada: 6 tablas `erp_*` convertidas a VISTA sobre `kepler_ods`.

**Decisión:** normalizar **cómo LLEGA la información**, no solo el esquema. `kepler_ods.*` = **único crudo canónico Kepler**; todo lo Kepler-derivado lo lee (vista si no tiene cols de app / bajas / RLS; transform con SRC=ODS si sí). Colapsar las **8 fuentes de frescura → 4** irreducibles: **Kepler ODS · Wincaja · ContPAQi · caja .mdb**. Matar KP_CONCENTRADA y Mega_Dulces .245 como orígenes; colapsar el `mart` a una vista sobre `kepler_ods`. Plan por fases + verificación dry-run en [`FASE_CANON_INGESTA.md`](FASES/FASE_CANON_INGESTA.md).

**Límites duros (no todo es vista):** (1) el ODS **no propaga hard-DELETE** → las tablas con bajas siguen siendo transform con DELETE; (2) **RLS no aplica a vistas** → `commercial.*`/`catalog.*` tenant-scoped repuntan SRC pero siguen materializadas; (3) el skew per-sucursal es inherente a 6 servidores (se reduce, no se elimina).

**Consecuencias:** ✅ menos eslabones = menos superficie de staleness y de falla. ✅ same-DB (cero egress, sin cross-LAN @4h). ✅ un solo linaje por entidad → mata el split-brain. ⚠️ requiere reemplazo ODS ANTES de matar Mega_Dulces (cost_base/tiers sin escritor si no — §7-R6). ⚠️ ejecución por lotes con dry-run compare (no big-bang). Hereda ADR-016 y la regla derivar-no-copiar del modelo canónico.

---

### ADR-047: ODS por CDC (logical decoding del `:5433`) en vez de poll

**Estado:** Propuesto

**Fecha:** 2026-08-21

**Contexto:** el shipper que alimenta `kepler_ods.*` en prod (`replicate-ods-live`, dos loops: `OdsLiveLoop` @15s + `OdsFullMirror` @5min) trabaja por **polling**: carril ctid (append-only, lee `ctid > watermark`, barato) + carril hash (catálogos mutables, **re-lee la tabla ENTERA + md5 de cada fila** vs un shadow local para hallar el delta). Tres problemas: (1) **no propaga hard-DELETE** — es el límite duro #1 de ADR-046: el `:5433` sí borra (mirror real vía replicación lógica de Kepler) pero prod se queda con SKUs descontinuados/folios cancelados para siempre; (2) quema **CPU/IO local** re-escaneando tablas que no cambiaron; (3) latencia = cadencia del poll (5min el frío). **Hecho habilitador (verificado 2026-08-21):** el `:5433` ya es *subscriber* de los 6+CEDIS (7 subs activas) → el **WAL del `:5433` ya tiene el flujo exacto de cambios** (INSERT/UPDATE/DELETE en orden de commit). Pregunta de Edgar: *"¿no se puede replicación lógica también y solo mandar los cambios en el :5433?"* — sí, es CDC en cascada.

**Decisión:** alimentar el ODS por **Change Data Capture** — un consumidor de **logical decoding** lee el WAL del `:5433` (publication + slot por branch DB) y empuja **solo los cambios reales, incluidos DELETE**, a `feeds-ingest` (ingress gratis, **hereda ADR-035**: el sink y la economía no cambian, solo se agrega el op `delete`). El consumidor vive en la LAN (la nube no puede jalar hacia adentro + hay que fusionar 7→1 con columna `sucursal`), reemplaza el poll de `replicate-ods-live`, y mantiene el transform (`sucursal`, PK `(sucursal,c1)`). El **poll queda como cargador de snapshot inicial y fallback** (no se borra). Consumidor recomendado: `pg-logical-replication` (Node, in-process). Plan y riesgos en [`FASE_CDC_ODS_LOGICAL.md`](FASES/FASE_CDC_ODS_LOGICAL.md).

**Límites / prerequisitos duros:** (1) `:5433` está en `wal_level=replica` → subir a `logical` + **restart** del container pgvector-md (afecta dev + los 7 kepler_md_XX; breve); (2) **retención de WAL**: un slot lógico retiene WAL hasta que el consumidor confirma → si muere/atrasa, **llena disco** → mitigar con `max_slot_wal_keep_size` + sensor de lag del slot; (3) **subscriber-as-publisher**: los cambios que aplica la subscription de Kepler deben re-publicarse en cascada — **gate del spike CDC.0**; (4) TOAST/filas grandes (kdmx/bitácora) pueden requerir `REPLICA IDENTITY FULL`.

**Consecuencias:** ✅ **arregla los DELETE** (el ODS pasa a espejo fiel — resuelve el límite #1 de ADR-046); ✅ real-time en TODAS las tablas (un solo pipe, muere el corte 15s/5min); ✅ cero md5-scan (libera CPU/IO del `:5433`). ⚠️ es un **rebuild** del shipper (poll→stream) + `wal_level` restart + manejo de slots (disco) → **fase propia con spike-gate**, no un tweak; ⚠️ correr **en sombra** (CDC vs poll autoridad) y cutover por tabla, no big-bang. `feeds-ingest`, el schema `kepler_ods` y los consumidores aguas abajo **no cambian**.

**Actualización 2026-08-21 (CDC.0):** spike ✅ PASÓ — `wal_level=logical`+restart aplicados; slot `test_decoding` en `kepler_pilot` capturó 119 cambios/20s con INSERT+UPDATE+**DELETE** de tablas Kepler reales que aplica la subscription → subscriber-as-publisher + DELETE confirmados. **Hallazgo:** existe un **CDC por triggers medio construido y abandonado** (`ods-cdc-setup/forward.js`): 312/315 triggers `ENABLE ALWAYS`→`ods.change_queue` en md_03/md_02 (resto 0), **forwarder sin agendar** (piloto abandonado; a resolver). Dos caminos probados → **recomendación: WAL-decode** (el piloto abandonado mostró la fragilidad del approach por triggers: 600+ triggers huérfanos + impuesto de escritura; el WAL tiene superficie menor y monitorable) **+ retirar los triggers huérfanos**. Alternativa: terminar el piloto por triggers. Decisión pendiente. Detalle/tabla comparativa en [`FASE_CDC_ODS_LOGICAL.md`](FASES/FASE_CDC_ODS_LOGICAL.md).

---

### ADR-048: Cartera de clientes (CxC) — el saldo por partida se COMPUTA, no se lee

**Estado:** Propuesto

**Fecha:** 2026-08-21

**Contexto:** replicar la pantalla Kepler *Crédito y cobranza → Estados de cuenta → Partidas vivas* (cartera de CxC: cada documento a crédito con su saldo vivo + aging). Sondeo con datos reales (`kepler_md_01` + `analytics.gl_poliza_lines` @ :5433, 2026-08-21): **ninguna tabla de Kepler materializa el saldo por partida**. `kdue` (registro de documentos) tiene `c11 = c17 = total` **siempre** (0 filas con c11≠c17) y conserva las filas ya cobradas — es el único con **fecha de vencimiento** (c10) y granularidad por documento, pero **sin saldo**. `kdm5` = aplicaciones (doc aplica $ a otro, folio aplicado en c11) pero **no está replicado al ODS**. `gl_115` (cuenta Clientes) da el neto contable por cliente pero con `referencia` texto libre + ruido de contado → solo control agregado. `erp_collections` (UA0501) = los cobros, ya lo tenemos.

**Decisión:** el saldo por partida se **computa** (no se lee de una columna). **VERIFICADO 2026-08-21 contra el PDF real de Kepler (`Reporte de partidas vivas`, suc 01, grupo 1M001): `kdue` es AUTOSUFICIENTE** — guarda las facturas (`c29='C'`: `UD08` crédito, `UD05` contado) y las aplicaciones (`c29='A'`: `UA07` "Cobro CFDI", `UA21` notas, `UA25` devoluciones) como filas separadas con su `c11`. `saldo_cliente = Σ(c11 · signo)`, signo +1 cargo / −1 abono. Reproduce el "Saldo total" del PDF **al peso en 8/8 clientes** probados. `kdm5` solo se necesita para el drill por-factura (qué cobro aplicó a cuál). Cross-check `gl_115` = opcional. Read-only (hereda ADR-016): la plataforma muestra, nunca aplica cobros ni cancela partidas en el ERP.

**Corrección del decode inicial:** el cobro a nivel SUCURSAL es **`UA07` "Cobro CFDI"** (dentro de `kdue`), NO `UA0501` (esa es la representación centralizada en CEDIS = `erp_collections`, que queda **fuera del camino crítico** de este reporte).

**Consecuencias:** ✅ reproduce fielmente "Partidas vivas" (aging real por vencimiento `c10`) leyendo **solo `kdue`** + cierra el 360 de cobranza con la evidencia de la Fase CC. ✅ mucho más simple de lo previsto: sin FIFO, sin `erp_collections`, sin `gl_115` en el camino crítico. ⚠️ `kdm5` se agrega al set de replicación ODS solo para el drill por-factura (no bloquea el saldo). Plan + verificación en [`FASE_CXC_CARTERA_CLIENTES.md`](FASES/FASE_CXC_CARTERA_CLIENTES.md).

---

## ADR-049 — **Anexo de venta** (Fase AX): el documento al cliente se DERIVA del ODS, no se copia

**Estado:** Aceptado

**Fecha:** 2026-08-22

**Contexto:** el CFDI está apretado por el formato SAT y el cliente no entiende qué compró (precios con 6 decimales, sin equivalencias de empaque, el impuesto sólo como total al final). La queja textual: *"¿120 paquetes son cuántas cajas? ¿a cómo me sale la pieza?"*. Al ir a construirlo apareció el hueco de datos: **no existía ninguna vista de facturas de venta documento-por-documento** — los ~50 objetos `analytics.sales_*` son rollups sin folio, y `analytics.customer_receivables` (Fase CXC) es una **tabla copiada** por importer per-branch desde `md.kdue`, con el lag de batch que la Fase CDC acababa de eliminar.

**Decisión:**

1. **Derive-no-copy.** Las facturas se exponen como **vistas en vivo** (`analytics.erp_sales_invoices` / `_lines`) sobre `kepler_ods.kdm1/kdm2` ⋈ `kdud` ⋈ `kduv` ⋈ `kdii`. Sin tabla, sin importer → heredan la frescura del CDC (~segundos). Mismo patrón que `erp_collections`/`erp_supplier_payments`.
2. **Los índices sí van.** Un índice de expresión sobre `kepler_ods` **no es una copia**: no duplica el dato ni introduce lag. Se aceptan porque sin ellos las vistas son inusables (17.1 s para una factura: `btrim()`/`::int` bloquean el índice y las PK arrancan con `c2`,`c3` de selectividad nula). `CONCURRENTLY` + `transaction:false` porque el CDC escribe en vivo sobre 3.4M filas.
3. **El CFDI no se toca.** El anexo es informativo y lo dice en banner, aviso y pie de cada página. Lo fiscal sigue siendo el CFDI de ingreso + el REP al cobrar.
4. **Los derivados se calculan en el service, no se inventan datos.** Sólo se muestra unidad vendida, factor de empaque real (`kdii.c84`) y precio; si el factor no está capturado, **no se muestra equivalencia**. El descuento por renglón se reparte por **mayor residuo** para que la columna sume exacto el total del documento.
5. **El pagaré es un anexo del mismo documento**, no una hoja suelta: mismo membrete y jerarquía de sección. Conserva los 6 requisitos de LGTOC 170. **No tiene ni tendrá valor fiscal**; su valor legal nace con la firma autógrafa en papel.

**Consecuencias:**
- Cualquier consumidor futuro de facturas de venta (cobranza, portal, WhatsApp) tiene una fuente al momento sin montar otro feed.
- Se acepta el costo de CPU de las vistas en cada consulta a cambio de cero lag y cero estado que sincronizar.
- Las expresiones de las vistas y las de los índices quedan **acopladas**: si cambian allá, el índice deja de aplicar (anotado en ambas migraciones).

**Alternativas rechazadas:**
- **Tabla materializada + importer** (como `customer_receivables`): reintroduce lag de batch y un feed más que vigilar. *Compuerta:* si el volumen crece a punto de que los índices no basten.
- **Reusar `customer_receivables`**: es copia, es per-branch, y agrupa U/D/12+13 juntos — correcto para saldos, incorrecto para detalle de producto (U/D/13 es 100% líneas de servicio).
- **`.hbs` + `PdfService` de `libs/trade`**: el dinero debe cuadrar al centavo y conviene formatearlo en TS; además `PdfService` no está en el barrel de trade y colgar `ReportsModule` crearía una arista commercial→trade arrastrando WebSocketModule/Mapbox/scanners.

Plan en [`FASE_AX`](FASES/FASE_AX_ANEXO_VENTA.md).

---

## ADR-044 — **Estación de recepción**: la app es dueña de lote/caducidad/evidencia, Kepler SoR de la cantidad; captura **por renglón** con aceptación parcial

**Estado:** Aceptado

**Fecha:** 2026-08-25

**Contexto:** la Fase WMS-REC construyó tres piezas (Vale vivo por escaneo · auditor de caducidad con semáforo · bin-level) y el plan proponía este ADR sin escribirlo — quedó el hueco entre ADR-043 y ADR-045. Sin la decisión escrita, la costura entre Pieza 1 y Pieza 2 quedó abierta y se notó en tres síntomas concretos:

1. **Dos pantallas que no se hablan.** `receiving_lot_captures` liga al vale por `source_ref` (string libre de 120), **no** por FK al renglón. La sesión sabe *cuánto llegó* (`received_qty`) y el auditor sabe *qué lote es*, pero nadie cruza los dos → no existe la pregunta "¿de las 100 pz recibidas, cuántas tienen caducidad declarada?".
2. **La cascada de política por categoría nunca pudo funcionar.** `resolvePolicy` resuelve `producto → categoría → proveedor` leyendo `products.category`, y **esa columna no existe** en `catalog.products`: la query `select "category" from public.products` devuelve `42703 undefined_column` (reproducido contra la DB, 2026-08-25). Como el request va en una sola transacción (GOTCHAS §2), el error aborta la trx → **500 en toda captura**. La taxonomía real es `department` (Kepler `kdie`: DULCES/BEBIDAS/BOTANAS) y `product_line` (`kdif`); `category_id` apunta a **proveedores**, no a categorías (ver mig `20260615130000`).
3. **El smoke probaba una copia.** `test-newdb-receiving-auditor.js` reimplementa `computeVerdict` en JS ("mirror exacto") e inserta filas directo con knex: nunca llama `evaluate()`/`authorize()`. 17/17 verde con la ruta de producción caída.

**Decisión:**

- **Reparto de autoridad.** Kepler sigue siendo *system of record* de la **cantidad** recibida (`X-A-40`, espejado en `analytics.erp_goods_receipts`). La plataforma es dueña de la capa que Kepler **no codifica**: `lote · caducidad · ubicación · evidencia fotográfica · veredicto de auditoría`. **Sin write-back al ERP**; la relación es por **reconciliación** (`source_kind`/`source_ref`), coherente con el trato read-only que el proyecto le da a Kepler en todas las fases.
- **Un único escritor de stock.** El alta de existencia la hace **siempre la captura de lote** (`ReceivingAuditorService` → `recordMovement('in', lot_code, expiry_date)`, y de ahí el trigger `trg_rebalance_stock_lots` mantiene el invariante `SUM(stock_lots)=stock`). El **renglón del vale nunca escribe stock**: es la *cuenta física* (cuánto llegó), no el asiento. `receiving_sessions` se mantiene como captura de realidad, tal como se construyó.
- **Granularidad = 1 fila por lote, ligada al renglón.** `receiving_lot_captures` gana `receiving_line_id` (FK compuesta `(tenant_id, receiving_line_id)`). Un SKU con 3 lotes = 3 capturas del mismo renglón. No hay cambio en el modelo de lotes: `stock_lots` ya es único por `(tenant, almacén, producto, lot_code, expiry_date)` con `NULLS NOT DISTINCT`, o sea N-lotes-por-producto es nativo.
- **Aceptación parcial con veredicto mixto.** El veredicto es **por lote**, no por renglón: 100 pz en 3 lotes pueden dar 🟢/🟡/🔴. Los 🟢/🟡 entran a stock de inmediato; el 🔴 queda `pending_authorization` **sin escribir stock**. El renglón expone dos cantidades derivadas — `declared_qty` (Σ capturas) y `undeclared_qty` (`received_qty − declared_qty`) — y **la sesión no se puede cerrar con capturas pendientes de autorización** (409). Cerrar un vale con mercancía retenida sin resolver sería declarar como recibido algo que no entró al inventario.
- **Eje de la política de caducidad = `products.department`.** La columna `expiry_receiving_policy.category` **conserva su nombre** (hay filas y UI que lo usan) pero se define como "valor de `catalog.products.department`". Se descarta `category_id` porque semánticamente es proveedor y ya está cubierto por la regla `supplier_code` — tener dos ámbitos que significan lo mismo invita a políticas contradictorias.
- **Convención de fecha incompleta.** Una etiqueta con solo `MM/AAAA` (frecuente en dulcería) se normaliza al **último día del mes**: es la lectura conservadora del lado del inventario (no acorta vida útil que el proveedor sí entregó) y hace determinista el `days_of_life`, el semáforo y el orden FEFO.
- **Verificación: smoke HTTP contra los endpoints reales.** Todo cambio de la estación se prueba llamando la API (login → abrir vale → escanear → capturar lotes → autorizar → cerrar), no reimplementando el motor en el test. El *mirror* de `computeVerdict` se conserva **solo** como prueba de tabla de decisión pura, nunca como sustituto del recorrido real.

**Alternativas y compuertas (qué tendría que pasar para reabrir):**
- **Lote/caducidad como columnas de `receiving_lines`** — rechazado: obliga a 1 lote por renglón o a duplicar renglones del mismo SKU, y rompe la inmutabilidad (una corrección sería un UPDATE del dato capturado). *Compuerta:* ninguna prevista.
- **Que el renglón escriba stock al cerrar el vale** — rechazado: con la captura escribiendo también, duplica existencia; y el cierre no sabe de lotes. *Compuerta:* que se decida que un vale puede cerrarse sin declarar caducidad y aun así afectar inventario (hoy eso es justamente lo que se quiere medir, no permitir).
- **Bloquear el vale completo ante un 🔴** — rechazado: castiga la mercancía buena de la misma entrega. La aceptación parcial es lo que hace usable el gate.
- **`MM/AAAA` → primer día del mes** — rechazado: adelanta el vencimiento y dispararía semáforos y alertas falsas.
- **Write-back del lote a Kepler** — diferido (sin spec de escritura al ERP en ninguna fase). *Compuerta:* que Kepler exponga un formato de importación soportado.

**Consecuencias:** ✅ queda medible el indicador que hoy no existe — **% de piezas recibidas con lote y caducidad declarados**, por almacén y por proveedor, que es exactamente la mercancía que entra sin trazabilidad. ✅ la política por categoría empieza a funcionar por primera vez (antes era letra muerta *y* causa de 500). ✅ el gate 🔴 se vuelve operable: retiene sólo lo malo y deja pasar el resto. ⚠️ el renglón puede quedar "recibido pero no declarado" — es deliberado: se vuelve visible en vez de invisible, pero exige que alguien lo trabaje. ⚠️ `receiving_line_id` es **nullable**: las capturas sueltas (sin vale, desde `/almacen/inventory/recepcion`) siguen siendo válidas, así que el cuadre por renglón solo aplica a lo capturado dentro de un vale. Hereda ADR-016 (el motor decide, el operador confirma la realidad física, el OCR propone y no autoriza) y ADR-022 (sub-ledger de lotes aditivo).

### Revisión 2026-08-27 — **el alta de existencia pasa al cierre del vale ("luz verde")**

**Qué cambia.** El ADR decidía que *"el alta de existencia la hace **siempre** la captura de lote"* y listaba como alternativa **rechazada** *"que el renglón escriba stock al cerrar el vale"*, con esta compuerta explícita: *"que se decida que un vale puede cerrarse sin declarar caducidad y aun así afectar inventario"*. **Esa compuerta se cruzó** por decisión de negocio (2026-08-27): se invierte el orden.

**Cómo queda:**

| Momento | Quién | Qué pasa con el inventario |
|---|---|---|
| **Recepción** — teclear folio, verificar cantidades, dar **luz verde** (`close`) | operador de recepción | la mercancía **entra**, en el lote `NA` (sin fecha) |
| **Caducidades** — declarar lote + caducidad | bodeguero | **reclasifica** `NA` → lote fechado; el **total no se mueve** |

**Por qué.** Son dos trabajos de dos personas en dos momentos, y atarlos obligaba a mantener el vale abierto mientras alguien recorría la tarima con las etiquetas. Peor: el inventario no reflejaba mercancía que ya estaba físicamente en el piso y ya se había aprobado, con la fecha de captura como cuello de botella. El orden nuevo hace que **el inventario diga la verdad desde que se aprueba la recepción**, y convierte la falta de caducidad en un pendiente medido en vez de en una ausencia de existencia.

**Lo que NO cambia** (y es lo que evita el doble conteo que motivaba la decisión original): sigue habiendo **un solo asiento por mercancía recibida**.
- El cierre da de alta **lo recibido menos lo que una captura ya dio de alta** (la pantalla del auditor permite capturar con el vale abierto; sin ese descuento, capturar-y-luego-cerrar contaría doble).
- La captura pregunta al **ledger** si la sesión del renglón ya generó el alta: si sí **reclasifica** (`assignLotToUndeclared`), si no **suma** (`recordMovement('in')`, caso de captura suelta sin vale).
- La reclasificación mantiene el invariante con la pieza que ya existía: sube el lote fechado y re-escribe `stock.quantity` **con su mismo valor**, lo que dispara `trg_rebalance_stock_lots` (corre en `UPDATE OF quantity`, no sólo cuando el valor cambia) y el trigger recalcula `NA = stock − Σ(otros lotes)`. Se asienta en la bitácora como `adjust` con cantidad **0** — que es la verdad: el total no cambió, cambió de qué lote es — y ese movimiento sirve de marca de idempotencia en `receiving_lot_captures.stock_movement_id`.
- El veredicto 🔴 sigue sin liberar nada a FEFO hasta que un supervisor autorice.
- El auditor acepta capturas con el vale `open` **y** `closed` (cerrado es ahora el caso normal); sólo `cancelled` se rechaza, porque fechar mercancía de un vale anulado no describe nada real.

**Consecuencia nueva:** el vale ya **sí** se cierra sin caducidades declaradas — eso ya no es un pendiente que frene la aprobación. (El 409 por **capturas 🔴 sin resolver** se mantiene: aprobar un vale con mercancía retenida seguiría declarando como recibido algo que no entró.) La falta de fecha pasa a ser **cola de trabajo visible**: `GET /commercial/receiving/sessions/pending-expiry` (bandeja *Caducidades · Por fechar*, ordenada por días esperando). ⚠️ Riesgo asumido: existe una ventana en la que hay existencia sin trazabilidad de caducidad. Es deliberado y **medido** (`undeclared_qty`, días esperando), no tapado.

**Aviso que se agregó en el camino:** un renglón cuyo SKU **no existe en el catálogo** no puede entrar a inventario. Medido en prod: **23 de 89,257** renglones históricos (0.03%). Antes se filtraba en silencio; ahora la pantalla del vale lo dice antes de cerrar (`progress.sin_catalogo`) y el cierre lo registra como `warn`.

**Migraciones:** ninguna. Todo se derivó de tablas existentes.

**Verificación:** `database/tests/http-luz-verde-caducidades-test.js` (22/22) recorre luz verde → alta en `NA` → bandeja → fechado → reclasificación, y afirma el invariante `SUM(lotes) = stock` y que fechar no mueve el total.

Plan en [`FASE_WMS_ESTACION_RECEPCION`](FASES/FASE_WMS_ESTACION_RECEPCION.md).

---

## ADR-050 — **Permiso ≠ alcance** (Fase ID): el rol dice qué acción, el scope dice sobre qué filas

**Estado:** Propuesto

**Fecha:** 2026-08-26

**Contexto:** el proyecto nació como auditoría de rutas (una zona, un supervisor, un colaborador) y `users.zona_id` alcanzaba. Hoy hay 41 módulos, 7 sucursales y 117 usuarios, y la tabla de usuarios sigue siendo la de rutas con 10 columnas pegadas encima. Medido en prod 2026-08-26: **83 de 117 usuarios sin `warehouse_code`**, y la convención vigente — escrita en el propio DTO — es *"vacío = ve todas"*, o sea **la ausencia de dato significa acceso ilimitado**. El enforcement es por-controller (`user?.warehouse_code || query.warehouse_code`), hay **6 mecanismos de alcance distintos** (`warehouse_code`, `warehouse_id`, `zona_id`, `finance_expense_area_ids`, `customer_id`, `promoter_brands`) sin nada compartido, y **16 nombres de query param** para decir "qué sucursal" (115 ocurrencias). No se puede expresar "su sucursal + la 03", ni "ve la red pero escribe solo en la suya". Y como el rol hace dos trabajos a la vez (puesto y bundle de permisos), cada combinación permiso × sucursal terminó siendo un rol nuevo: **33 roles para 117 usuarios**, 14 sin nadie.

**Decisión:**

1. **Cuatro ejes ortogonales:** persona (`identity.people`) · organigrama (`department_code`/`position_code`/`supervisor_id`, ya normalizado en `[UN.1]`) · **permiso** (`role_name` → JSONB, no se toca) · **alcance** (nuevo). El permiso dice *qué acción*; el alcance dice *sobre qué filas*.
2. **El alcance es un dato de primera clase:** `identity.role_scopes` (default por rol) + `identity.user_scopes` (override por usuario), una fila por dimensión, con `mode ∈ {none, own, listed, all}`. Resolución `user → role → none`. Con 33 roles y 117 usuarios, configurar solo por usuario es la garantía de que quede mal.
3. **`fail-closed`:** sin fila = `none`. `all` tiene que ser explícito. Por eso la migración de arranque **materializa** el `all` implícito de los 83 usuarios de hoy — preservar primero, cortar después (misma disciplina que `[UN.13]`).
4. **`mode_write` separado de lectura** desde el schema, aunque se aplique más tarde: "ve las 3 sucursales de su zona, captura solo en la suya" es requisito de ERP y agregarlo después obliga a re-migrar.
5. **Un solo punto de aplicación:** `ScopeResolver` en `platform-core` resuelve una vez por request y lo deja en el CLS (donde ya vive `tenantId`); los servicios usan `scoped(qb, dim, col)`. Más `@ScopeDimension(...)` en el controller y un test de cobertura que falla si un endpoint que consulta una tabla con `warehouse_code` no la declara — el test que faltó y produjo las fugas de `[UN.4]` (Finanzas) y `[UN.11]` (Compras).
6. **El alcance NO viaja en el JWT** (a diferencia de los permisos): arrays que rotan, y el token ya carga 162 permisos + rules de CASL. Va en DB con cache TTL. Consecuencia deseada: **cambiar un alcance no exige re-login; cambiar un permiso sí.**
7. **El alcance no se implementa con RLS.** RLS se queda en `tenant_id`. Hacerlo con RLS exigiría GUCs y policies por dimensión en ~200 tablas, y `analytics.*` no tiene RLS por diseño.

**Consecuencias:**
- Se puede responder, para cualquier usuario, *qué ve exactamente y por qué* — hoy no se puede.
- La proliferación de roles deja de tener causa: el eje sucursal sale del rol.
- ⚠️ El día del corte, cualquier dominio migrado depende de que la materialización haya corrido antes. El orden es migración → deploy, verificado con el snapshot de alcance.
- ⚠️ Dos semánticas de invalidación conviviendo (permiso/re-login vs alcance/TTL) — hay que decirlo en la UI.
- Se acepta migrar dimensión por dimensión y dominio por dominio: el resolver se despliega inerte y los 41 módulos convergen por goteo.

**Alternativas rechazadas:**
- **RLS por sucursal** — ver punto 7. *Compuerta:* si aparece un tenant con requisito de aislamiento por sucursal a nivel DB.
- **Un rol por combinación permiso × sucursal** (lo que pasa hoy de facto) — es la causa de los 33 roles; no escala a 7 sucursales × 6 dimensiones.
- **Meter los scopes en el JWT** — tamaño de token y obliga a re-login por cada cambio de alcance operativo.

Plan en [`FASE_ID_IDENTIDAD_ACCESOS_ALCANCE`](FASES/FASE_ID_IDENTIDAD_ACCESOS_ALCANCE.md).

---

## ADR-052 — **Contratos de tipos del boundary REST**: fuente única en `libs/contracts`, importada por los dos lados (evoluciona ADR-045)

**Estado:** ✅ Aceptado — 2026-08-29. Revisa en parte la cláusula de *contrato de tipos* de **ADR-045**.

**Fecha:** 2026-08-29

**Contexto:** ADR-045 (2026-08-18) cerró el catálogo de transportes — REST + Socket.IO como columna, GraphQL rechazado (over-fetching no medido) — y, sobre el *contrato de tipos*, dejó los ~41 módulos de services Angular escritos a mano con OpenAPI solo como snapshot para diff, porque "reescribir 41 módulos sin ganancia funcional" no se justificaba entonces. Esa ganancia ahora está **medida** (2026-08-29):

- **849** llamadas HTTP del front tipadas con genéricos escritos **a mano** = 849 contratos duplicados y desacoplados del backend. Un cambio de forma en el backend **no rompe el compile del front**; llega mal formado en runtime.
- **47** `Promise<any>` en services del backend + **55** `: any` en services del front + solo **25** `.dto.ts` para **117** controllers → el boundary está ~78% sin tipar.
- **310** `@Body()` en 91 controllers, la mayoría **sin DTO validado** → además del drift, hueco de validación en runtime.

El costo de "no romper en silencio" que ADR-045 ya resolvió para los puertos in-process (`libs/contracts` — su propio `index.ts` lo dice: "producer y consumer importan el mismo tipo → error de compilación en ambos lados") **no se aplicó al boundary HTTP**, que es donde vive el 99% del tráfico. La decisión de Edgar ("hay que tipar todo") reabre esa cláusula con dato nuevo.

**Decisión:** extender el mismo lib y el mismo principio al wire REST.

1. **`libs/contracts` es la fuente única del contrato HTTP.** Nuevo `src/http/<dominio>.contract.ts` con esquemas **Zod** (ya es dependencia, v4). `z.infer` da el tipo TS que importan **NestJS (controller/service) y Angular (service)** — el mismo símbolo en los dos lados. Cero codegen, cero spec que se pone stale.
2. **El schema Zod es también la validación de entrada.** Un `ZodValidationPipe` (propio, ~15 líneas; `nestjs-zod` opcional) valida `@Body()`/`@Query()` contra el mismo schema → cierra el hueco de los 310 `@Body()`. Tipo y validación de un solo lugar.
3. **El response se tipa declarando el return type del controller** (`Promise<z.infer<typeof X>>`). El eslabón difícil es Knex (no es type-safe): se generan los **tipos de fila desde el schema Postgres** (`pg-to-ts` / `kysely-codegen`) y los queries usan `knex<Row>()`. El controller compone el response desde filas tipadas.
4. **No es el cliente OpenAPI generado** (lo que ADR-045 rechazó). Es import directo de tipos del monorepo — una tercera opción que ADR-045 no evaluó (planteó "services a mano vs cliente generado" y omitió "services a mano importando el contrato compartido"). No se reescriben los services de golpe: cada service **cambia solo el tipo** que importa y borra su interface local.
5. **Migración incremental con ratchet, no big-bang.** Gate de CI que frena `any` en el boundary del código **nuevo** primero; luego barrido por tráfico; el lint pasa a `error` por módulo a medida que se cierra.
6. **OpenAPI snapshot (`generate:openapi`) se queda** como está para diff/documentación externa (ADR-045 intacto ahí); deja de ser el puente de tipos. Opcional: enriquecerlo desde los Zod (`z.toJSONSchema()` nativo de Zod 4).

Lo que **no cambia** de ADR-045: REST + Socket.IO, GraphQL sigue rechazado (misma compuerta: consumidor externo que arme sus propias consultas), los puertos in-process, SSE artesanal, el snapshot OpenAPI.

**Consecuencias:**
- ✅ Un cambio de forma en el backend es **error de compilación en el front** — la garantía que el lib ya prometía, extendida al boundary donde está el tráfico.
- ✅ Los 310 `@Body()` ganan validación de runtime del mismo schema (correctness + seguridad).
- ✅ RLS/tenant intacto: es tipado en compile-time, no toca runtime. `TenantKnexService.run()` sigue igual.
- ⚠️ `libs/contracts` deja de ser "solo tipos" y gana **una dep de runtime (zod)**; entra al bundle del front (~12–14 kB gzip, aceptable). Los `ports/*` siguen type-only.
- ⚠️ El costo real es el **response typing sobre Knex** (117 controllers): semanas, incremental. El gate de CI (TS.0) evita que la deuda vuelva a subir mientras se baja.
- ⚠️ `nestjs-zod` + Zod v4 puede tener fricción de versión → se arranca con pipe propio.

**Alternativas rechazadas:**
- **Cliente OpenAPI generado** — ya rechazado por ADR-045 (codegen externo + reescribir services). El import de tipo compartido logra el mismo fin sin esas dos cosas.
- **Tipar a mano los dos lados** — duplica los 849 contratos y reintroduce el drift el día 1.
- **Migrar a Prisma/Drizzle/Kysely** por type-safety de DB — descartado: inversión enorme en Knex + RLS vía `TenantKnexService`; generar tipos de fila da el 80% sin tocar el runtime.
- **GraphQL / tRPC** — exigen tipar todo el schema por adelantado (peor contra un boundary 78% sin tipar) y rompen Throttler / multiplican el riesgo de RLS. Ver ADR-045.

Plan en [`FASE_TS_CONTRATOS_TIPADOS`](FASES/FASE_TS_CONTRATOS_TIPADOS.md).

---

## ADR-051 — **Rentabilidad** (Fase MR): el margen se mide con el costo del hecho de venta, no con el de catálogo

**Estado:** ✅ Aceptado — 2026-08-29 · ⚠️ **enmendado 2026-08-31**. Reemplaza el cálculo original de `/comercial/rentabilidad`.

> **Enmienda 2026-08-31 — la redacción original era falsa en la mitad del negocio.** Este ADR decía
> que `analytics.sales_daily.cost` es "el costo que registró el PdV, en la unidad en que cobró". Eso
> vale **sólo para la mitad Wincaja** (48.9% de la venta). En los canales Kepler (50.8%) el fact no
> guarda un costo: guarda `revenue / (1 + markup_pct/100)`, con `markup_pct` copiado de
> `md.kdpv_prod_util.c6` **de una sola sucursal**. Por álgebra ese margen es función únicamente del
> markup y **no reacciona al precio cobrado** — medido: 3,269 SKUs vendidos a precios que difieren
> hasta 20% entre almacenes dan **0.0000 pp** de spread de margen. Subdeclara **2.02 pp**
> ($411,220 en 30 d).
>
> **Lo que sigue en pie:** la decisión de dejar de usar `cost_base × units` es correcta, porque
> `markup_pct` es adimensional y no puede descuadrar unidades, mientras `cost_base` viene por CAJA.
> Lo que estaba mal era el *por qué*, y con él la creencia de que el margen ya se estaba midiendo.
>
> **Lo que cambia:** el costo canónico pasa a ser `kdm2.c62`/`c63` (existe, 99.1% de cobertura en los
> doctypes de venta grandes) resuelto contra `analytics.v_supplier_cost_ladder` — y eso **requiere
> persistir primero el peldaño cobrado**, que hoy el ETL deduce y descarta. Diagnóstico completo,
> con las cuatro pruebas, en [`FASE_MR_COSTO_Y_UNIDAD`](FASES/FASE_MR_COSTO_Y_UNIDAD.md).

**Contexto:** la pantalla publicaba el margen como `revenue − (catalog.products.cost_base × units)`. Ese `cost_base` está capturado **por CAJA** en buena parte del catálogo, y las unidades vendidas vienen **por PIEZA**. `analytics.v_product_box_factor` reproduce el ratio casi exacto (78210 `bf=15`: $51.00/15 = $3.40 contra un precio implícito de $3.04; 95285 `bf=32`: $4,356.72/32 = $136.15 contra $176.41).

Medido en **prod** (2026-08-29, ventana de 30 días, $42M de venta): **57 SKUs metían $3,565,336 de COGS falso — el 10.0% del COGS total — sobre $386k de venta (0.9%)**. La pantalla publicaba **14.62%** cuando el fact dice **11.32%**: **3.30 pp de diferencia, el 94% de la brecha de 3.5 pp que la fase existe para cerrar**. El negocio reporta su margen real en **~11.5%** — o sea el fact coincide con lo que Compras sabe, y la pantalla le estaba diciendo que la brecha estaba casi cerrada cuando no lo está. (En `platform_test`: 30 SKUs, $1.76M de COGS falso, 13.05% publicado contra 10.32% real.)

Es exactamente el riesgo #1 del plan de fase (§2.3) y del sprint MR.1, que la pantalla salteó.

**Decisión:**

1. **La venta Y el costo salen de `analytics.sales_daily`.** `cost` es lo que el punto de venta registró en la transacción, en la **misma unidad en que cobró** — la unidad deja de ser una categoría de bug en vez de algo que hay que normalizar renglón por renglón. Estable en las tres ventanas: 10.32% / 10.29% / 10.33% a 30/90/365 días.
2. **El denominador del margen es `revenue_costed`**, no la venta total: la venta sin costo no se puede juzgar y se reporta como cobertura (99.88% real, contra el 100% que el panel viejo mostraba siempre por construcción).
3. **`catalog.products.cost_base` se conserva SOLO para valuar inventario** — sigue siendo la regla canónica del proyecto para valuación/ABC/capital parado — y se **contrasta** contra el costo del fact: fuera de `[1/1.5, 1.5]×` el SKU se marca (`cost_quality`), su GMROI se suprime en vez de imprimir un número inventado, y el monto de capital afectado se declara en pantalla.
4. **Las bandas de salud se derivan del objetivo** (`⅔·target`, `target`, `5/3·target`) en un solo origen que genera el TS y el `CASE` de SQL. Estaban clavadas en 10/15/25 mientras el objetivo era editable.
5. **Fuente vacía ≠ resultado en cero.** Si `erp_purchase_adjustments` no tiene filas, la respuesta lo declara (`levers_source_empty`) y la UI dice que no se está midiendo, en vez de dibujar una cascada de ceros indistinguible de "este mes no hubo descuentos". *(Verificado: en prod la tabla **sí** tiene 1,403 ajustes y `supplier_discount_policy` sus 147 políticas — el vacío es de la DB local. El flag es la defensa para que la diferencia entre "no hubo" y "no se midió" nunca vuelva a ser invisible.)*
6. **Lo que no está confirmado no se publica con unidad.** `erp_promotions.benefit` sólo toma los valores 2/3/4/5: viaja crudo como `promo_benefit`, no como `−4.0%`, y no se resta del margen.

**Consecuencias:**
- El número de la pantalla coincide con el resto de los reportes de sell-out; deja de haber dos verdades del mismo mes.
- El KPI de capital en inventario cuadra con la suma de la tabla (`total = in_scope + stock muerto`); antes diferían $23M sin explicación visible.
- ⚠️ **La valuación de inventario queda acotada, no corregida.** En **prod está sana**: $59,095,184 contra $564M de COGS anuales = **38 días** (el $375M / ~4 años que apareció en la auditoría inicial era de `platform_test`, la DB local, no de prod). Lo que sí persiste en prod es la **calidad del costo**: 564 de 6,972 SKUs (8.1%) tienen un `cost_base` que el PdV contradice, y valúan **$11,423,059 = 19.3% del capital**. Se marca y se suprime su GMROI; corregir el catálogo es de su feed.
- ⚠️ `sales_daily` arranca en 2025-10-03: la ventana de 365 días todavía no cubre 12 meses completos.
- El costo por request sube (~0.7 s de agregación sobre 641k filas) contra leer un snapshot pre-calculado. Se acepta: el snapshot mentía.

**Alternativas rechazadas:**
- **Corregir `cost_base` dividiendo por `v_product_box_factor`** — arregla el margen pero deja el catálogo mal y no aplica a granel (31008 tiene `box_factor=1` con costo por bulto). El catálogo se corrige en su feed, no acá.
- **Valuar el inventario con el costo implícito de la venta** — se midió: el CEDIS no vende, cae al costo de retail y la valuación **sube** a $398M. Peor que el número que reemplaza.
- **Seguir con `product_sales_stats`** — es un snapshot de dos días de antigüedad, no trae costo y obligaba a recomputarlo. Queda sólo como origen de `abc_class`.

Plan en [`FASE_MR_MOTOR_RENTABILIDAD`](FASES/FASE_MR_MOTOR_RENTABILIDAD.md).

---

## ADR-053

**Un feed sin latido propio es un feed invisible** (Fase OBS) · *propuesto 2026-09-02*

**Contexto:** el carril de catálogos del ODS estuvo **parado 6 días** (2026-08-27 → 09-02) con ~23,200 filas sin shipear, 10,248 de ellas de costo, mientras la plataforma publicaba precio, costo, margen y reorden con toda confianza. Lo encontró un humano al corregir un precio a mano en Kepler (SKU `88222`, $54.00 → $165.28) y notar que el cambio no llegaba.

**Lo importante del diagnóstico: la detección funcionó.** `db-health` tenía los 7 `cdc_wal_*` en `error` —con el comando exacto a correr en el `note`— y el sensor `kepler_ods` en crítico. El problema no fue la falta de alarma; fue que la alarma no salió del edificio y que el carril que de verdad alimentaba prod no estaba siendo vigilado por nadie.

**Decisión:**

1. **Todo carril de ingesta late su propia ENTREGA a `analytics.cron_runs`.** No "el proceso corre": una rama ilegible o una tabla en error es un `status='error'` del carril aunque el proceso siga vivo. Un carril mudo es inaceptable — `replicate-ods-live.js` alimentaba prod sin escribir una sola fila de latido.
2. **Un latido no viaja por el canal que vigila.** `ods-cdc-wal.js` late por el sink que monitorea: el 2026-08-26 una rotación de key dio 401 en los 7 consumidores **sin alarma**. Todo latido va **directo a prod**, con su propia variable de conexión — en los shippers `DATABASE_URL_NEW` apunta al contenedor de replicas, no a prod (GOTCHAS §17).
3. **Un latido sin umbral registrado no es una alarma.** `checkCronRuns()` pinta verde incondicional a cualquier job ausente de `CRON_JOBS`; había **cinco feeds reales** en esa condición. Registrar el umbral es parte de entregar el latido, no un paso opcional.
4. **Latido ≠ completitud.** Un latido prueba que el caño se mueve, no que llegó todo: el CDC perdió 2-7% de las filas diarias con los 7 latidos verdes. El reconciliador (`cdc_reconcile`) es la única alarma que mide huecos y **tiene que estar corriendo**.
5. **CDC y scan son complementos, no sustitutos.** Después de perder un slot queda un hueco de WAL que sólo un scan puede reponer. Tratarlos como sustitutos —el cutover de CDC.6, hecho sin su requisito CDC.5— es lo que convirtió **una** falla en 6 días de congelamiento. Los dos carriles quedan permanentes.
6. **El supervisor mide entrega, no proceso vivo.** `restart: unless-stopped` + `HEALTHCHECK` que falla si el latido no avanzó. PM2 reportó `online` mientras el batch no se ejecutaba; un supervisor que sólo sabe si el PID existe reproduce el falso verde.
7. **El proceso se auto-cura de sus modos de muerte conocidos.** Un slot `lost` se recrea y se dispara el backfill solo, en vez de reiniciarse 5,000 veces pidiéndole a un humano que corra un comando.
8. **Lo derivado del ODS declara su rezago** (hereda ADR-051). La etiquetera dice *"precio con N h de rezago"* en vez de imprimir con confianza. No bloquea la operación.

**Consecuencias:**
- Objetivo medible: un carril parado se sabe en **< 15 min**, contra los 6 días de este incidente.
- El sustrato queda **mixto a propósito**: Docker para lo que habla Postgres/HTTP, Windows para lo que necesita Jet 32-bit (los `.mdb` de Wincaja no se pueden containerizar).
- Más piezas que latir y registrar. Se acepta: el costo de un feed invisible ya se pagó.
- ⚠️ Se **descartó** endurecer el default de `checkCronRuns()` para huérfanos (decisión de Edgar): el próximo job que late sin registrarse puede volver a ser invisible. Se mitiga registrando a mano.

**Alternativas rechazadas:**
- **Grafana Alerting** — el stack LGTM está en prod (INFRA.2.3), pero `db-health` + `MAILER_PORT` ya cubren el caso con menos piezas.
- **Túnel para que Railway se suscriba nativo a los replicas** — eliminaría el proceso del hop 2, pero el Postgres administrado de Railway no admite cliente de túnel adentro y la replicación nativa **no puede hacer el fan-in de 7 bases a una tabla con `sucursal`**: quedarían 7 esquemas + vista `UNION ALL`. Es rediseño.
- **Redundancia multi-nodo con elección de líder** — sobrevive la pérdida de una máquina, pero pide una 2ª box en la LAN. Se eligió un nodo + auto-curación.
- **Tarea programada de Windows** — es lo que se venía usando y lo que Edgar descartó explícitamente.

Plan en [`FASE_OBS_INGESTA_OBSERVABLE`](FASES/FASE_OBS_INGESTA_OBSERVABLE.md).

---

## ADR-054

**El permiso es una CLAVE, no una tupla acción/sujeto — CASL se retira** · *aceptado 2026-09-02*

**Contexto:** la autorización se modelaba dos veces. La verdad es `role_permissions.permissions`, un `Record<clave, boolean>` de 164 claves; encima vivía una traducción a CASL (`permissionToSubject` + `permissionToAction`, ~113 entradas cada uno) que producía reglas `(action, subject)`, se serializaba en el JWT como `rules` y se consultaba con `can(action, subject)`.

El backend **ya había abandonado ese modelo** meses antes: `RolesGuard` chequea la clave exacta, y su propio comentario explica por qué — al colapsar `Permission → subject`, cualquier clave del módulo abría todas sus rutas (`ORDERS_VER` habilitaba `ORDERS_FULFILL/CANCELAR/…`). O sea: el modelo de CASL era **más pobre que el del negocio** y se lo reemplazó en el camino crítico, pero la traducción quedó viva alrededor.

**Lo que la medición encontró (2026-09-02, contra el código y la data de prod):**

1. **Cuatro compuertas muertas.** De los 32 permisos `*_GESTIONAR/CONFIGURAR`, **sólo `ROLES_CONFIGURAR`** concedía la acción `'manage'`; los otros 31 concedían `['read','create','update','delete']`. Y en CASL `manage` es comodín **del lado de la regla, no de la consulta** (verificado ejecutando el CASL del repo: con esas 4 reglas, `can('manage','users')` = `false`). Resultado: `can('manage', X)` sólo pasaba con `manage:all`, o sea sólo para superadmin/admin. Escondía los controles de gestión de **usuarios, catálogos, parámetros de scoring y planogramas**.
2. **No era teórico: 5 usuarios activos en prod tenían un permiso que el sistema no honraba.** `jefe_marketing` (2) con `CATALOGO_GESTIONAR` + `SCORING_CONFIG_GESTIONAR` + `PLANOGRAMAS_GESTIONAR`, y `supervisor_ventas` (3) con `CATALOGO_GESTIONAR`. En catálogos no era cosmético: `catalogs.controller` decidía con `can('manage','catalogs')` → **403 real** al guardar. (`USUARIOS_GESTIONAR` no tenía víctimas sólo porque hoy el único rol que lo lleva es `superadmin`.)
3. **La copia era incompleta por construcción.** **51 de las 164 claves** del enum no tenían subject, y `buildAbility` las salteaba en silencio (`if (!subject || !actions) continue`). Son justo las de las fases nuevas: FISCAL 17, FINANCE 15, COMMERCIAL 7, STORE 5. Por rol real: `marketing` 38 claves sin regla, `credito_cobranza` 37, `finanzas` 31, `contabilidad` 29. Esos módulos funcionaban **porque** el guard ya no usaba CASL.
4. **Cero uso de lo único que justifica la librería.** Ni una regla con `conditions` ni `fields` en todo el repo: se usaba como `Set<string>` con sintaxis de dos niveles. El alcance por fila —el caso de uso de CASL— ya vive en `ScopeService` + `identity.user_scopes` (ADR-050).
5. **Peaje en cada request.** El JWT llevaba `permissions` **y** `rules`: la misma verdad dos veces. Medido con data de prod, `marketing` = 4,901 B de mapa + 3,554 B de reglas → **~11.6 KB de token**; de ahí el `large_client_header_buffers 4 32k` en los 3 nginx. De sus 65 reglas, el front consultaba a lo sumo 3 pares.
6. **El front no podía ni nombrar la mayoría de los sujetos:** 53 subjects en el back contra ~24 declarados en `AppSubject`, en **tres copias** del `PermissionsService` (view/vendor/portal).

**Decisión:** se retira `@casl/ability`. El gating —back y front— se hace por **clave exacta** sobre el mapa de permisos, con el god-mode de plataforma resuelto por **nombre de rol**.

- Back: `buildAbility`, `ability.factory.ts` y `ability.types.ts` borrados. Sobrevive `isPlatformAdminRole` en `ability/platform-admin.ts`. `RolesGuard` deja de serializar `rules` al request; `accessFor` y los dos servicios de auth dejan de devolverlas; `rules` sale del JWT.
- Front: `PermissionsService` pasa a `has()` / `hasAny()` / `has$()` / `isAdmin()`. **`has()` corta por rol de plataforma antes de mirar el mapa** — indispensable: el rol `superadmin` tiene el mapa **vacío** en prod (11 cuentas), su acceso siempre vino del nombre del rol.
- `getDataScope` deja de reconstruir una ability desde `rules` y lee `permissions`. Es además **mejor fuente**: el guard la relee del cache en cada request, mientras `rules` viajaba congelada en el token hasta el próximo login — un permiso revocado ahora se respeta al instante.

**Consecuencias:**
- Un permiso nuevo se cablea en **un** lugar (el enum + el árbol de authz), no en tres mapas. Desaparece la clase de bug "el permiso existe pero CASL no lo conoce".
- **Cambia lo que se ve**: aparecen los controles que `can('manage', X)` escondía y desaparece el nav que se mostraba por colapso de subject (p. ej. la acción rápida _Registrar visita_ se le ofrecía a quien sólo tenía `VISITAS_VER`). Requiere validación en navegador.
- El token adelgaza ~3.5 KB por sesión.
- ⚠️ **La trampa de este retiro es el productor.** Al dejar de emitir `rules`, el `if (payload.rules)` que envolvía el `perms.load()` de `vendor` y `portal` se volvió falso y las dos apps quedaban con **cero permisos**. El type-check no lo ve. Por eso se hizo en 3 fases (backend → UI → borrado) y no de un golpe. Mismo patrón, versión suave: `RequesterContext` de `users.service` siguió declarando `rules?: unknown[]` y **no** los dos campos de los que de verdad depende — funcionaba sólo porque en runtime llega el `req.user` completo.
- La carpeta `lib/ability/` queda mal nombrada (hoy sólo tiene el cache de permisos, `platform-admin` y `data-scope`). Deuda cosmética aceptada.

**Alternativas rechazadas:**
- **Arreglar CASL** (mapear las 51 claves faltantes, fijar la convención `*_GESTIONAR → 'manage'`, sacar `rules` del JWT) — deja dos mapas de 164 entradas que hay que mantener sincronizados a perpetuidad para responder lo mismo que un lookup por clave. Se descartó por eso, no por el esfuerzo.
- **Conservar CASL sólo para el alcance por fila** (su caso de uso real, con `conditions`) — sería reemplazar `ScopeService`, que ya está en prod y expresa `mode_write` (_"ve las 3 de su zona, captura sólo en la suya"_), algo que las conditions de CASL no modelan sin reescribir el motor.
- **Mantener `manage` como alias de escritura** con un resolver de aliases de CASL — arregla los 4 gates y deja intactos los otros cinco problemas.

---

## ADR-055

**La cantidad se muestra en la unidad MÁS GRANDE, y el divisor es el del ERP que manda en ese almacén** (Fase RA / `/compras/pedido`) · *aceptado 2026-09-03*

> ⚠️ **Colisión de numeración:** este trabajo se escribió durante dos días citando **ADR-052**, número que ya estaba tomado por *Contratos de tipos del boundary REST* y que además usan la **Fase LC** y el **BFF del Command Center**. Se renumeró a **ADR-055** en los archivos de esta línea (las 5 migraciones `2026090217/19/20/21/22*`, los importers de existencia, `commercial-replenishment.service.ts`, el módulo de compras del front y `docs/UNIDADES_DE_MEDIDA.md`). **LC y el Command Center siguen citando ADR-052 y hay que decidir qué número les toca** — no se tocaron acá.

### Contexto

Mega Dulces corre **dos ERPs** y cada uno eligió otra unidad base de inventario:

- **Kepler** (sucursales `01`–`06`) guarda la existencia en su **unidad base**.
- **Wincaja** (`MD-30`, `MD-32`, CEDIS `00`) la guarda en **su unidad de venta**, que en los multipack es el **PAQUETE**.

`/compras/pedido` dividía la existencia de **todos** los almacenes por un solo factor por producto — `analytics.v_product_box_factor.box_factor`, que cuenta **unidades base por caja**. En los almacenes de Wincaja eso dividía entre 140 lo que había que dividir entre 14: la existencia se veía **~10× más chica**.

Y no era cosmético. La capa cruda **sí** es auto-consistente (existencia y venta de Wincaja vienen las dos en paquetes), **pero la derivada no**: `analytics.product_demand.daily_pieces` normaliza la demanda a la unidad base — medido, **159 de 166** multipack de MD-30 con venta, razón ≈ `f2` contra `analytics.sales_daily`, $1.79M de venta 30 d — mientras `replenishment_plan.stock_pz` se queda en paquetes (**el nombre miente**). El motor restaba *piezas de demanda menos paquetes de existencia*.

| medido en prod (368 filas por almacén, de ~9,800) | antes | después |
|---|---|---|
| workbook · $pedido | $12,570,980 | **$11,704,175** (−$866,805) |
| workbook · $existencia | $63,247,108 | **$65,931,933** (+$2,684,825) |
| purchaseSuggestion · $pedido | $7,139,115 | $6,778,956 (−$360,159) |
| overstock · $inmovilizado | $22,290,269 | $22,902,514 |
| transferPlan · $traspaso | $2,256,065 | $2,237,132 |
| **las 6 sucursales Kepler** | — | **sin cambio, ni un peso** |

Son **~355 SKUs** (sucursal 30) los multipack de verdad, no el catálogo entero.

### Decisión

1. **La unidad de presentación es la CAJA** — el peldaño más grande que declara el ERP. Es la única unidad que los dos ERPs saben expresar, así que es la que hace comparables sus cifras.
2. **El divisor es por (almacén, producto), no por producto**, y sale de un resolvedor canónico único: **`analytics.v_warehouse_box_factor`** (vista, `derive-no-copy`, mig `20260902220000`). Kepler resuelve por `v_product_box_factor`; Wincaja por **`wincaja.articulos.factor_venta`** — el ERP dueño de ese almacén. Expone además `box_label` / `base_label` / `is_weight` / `factor_source` para que nadie tenga que adivinar en qué unidad está un número.
3. **El dato base NO se convierte.** La conversión es de presentación. Materializado en `analytics.replenishment_plan.display_bf` sólo por costo del camino de lectura; la regla vive en la vista y el importer la **lee**.
4. **Los cálculos que cruzan almacenes se hacen EN CAJAS.** `transferPlan` y `overstockList` restaban demanda-en-base menos existencia-en-nativa, y `transferPlan` además comparaba el déficit del destino contra el stock del CEDIS origen, que puede tener otra unidad nativa. El workbook convierte reorden/máximo/valuado **por almacén antes de sumar**.

### Por qué se le puede creer a `factor_venta` — tres testigos

`wincaja.articulos.factor_venta` está definido como *"cuántas de MIS unidades de venta hacen una caja"*, así que sirve venda piezas o paquetes, sin clasificar el SKU.

1. **Dinero crudo** (no derivado): en la sucursal 30, precio realmente cobrado (`wincaja.v_sales_daily`) × `factor_venta` cae a **±11%** del precio de caja del ODS (`p3`): `42029` $115.54×14 = $1,617 vs $1,701 · `08057` $119.20×28 = $3,338 vs $3,521.
2. **La escalera del ODS**: `fv = f3/f2` en **355** SKUs (venden paquete) y `fv = f3` en **1,818** (venden la base). Las dos formas son coherentes con la definición.
3. **Concordancia donde NO debe haber diferencia**: en las **5,475** filas de los casos "sin escalera" y "misma unidad", `factor_venta` y `box_factor` dan el mismo valuado con **Δ < 0.1%** ($9,573 y −$140). Divergen sólo en los **348** multipack (+$2.63M), que es exactamente el defecto. *Dos fuentes independientes que coinciden donde deben y difieren donde debe: eso es lo que autoriza a usar una.*

### Consecuencias

- Se retira el `cajaFactor()` hardcodeado (`w.code IN ('MD-30','MD-32')`, que dejaba fuera el CEDIS `00`) y la lectura de `analytics.wincaja_product_box_factor`, tabla alimentada por importer — alineado con la regla principal del proyecto.
- ⚠️ **`06 Canindo` trae `wincaja_source_branch='50'` residual y es KEPLER** (su POS migró). El gate correcto es `wincaja_source_branch IS NOT NULL AND kepler_code IS NULL`.
- Al agregar un almacén de un ERP nuevo, el único lugar a tocar es la vista.
- **Regla que sale de acá (va a `UNIDADES_DE_MEDIDA.md` §8ter):** *la unidad de una columna no se hereda de su fuente.* Cada tabla derivada puede normalizar una columna y no la otra, y el nombre no avisa. Hay que probar la unidad **en la tabla que el consumidor lee**, con el precio realizado contra `v_product_unit_ladder.p1/p2/p3`.

### Alternativas rechazadas

- **Normalizar la existencia cruda a la unidad base** — se intentó y llegó a prod (mig `20260902200000`, revertida el mismo día): `inventory_health` y `reorder_policy` se derivan de `sales_daily`, que está en la unidad nativa, así que convertir sólo la existencia la dejó `f2` veces más grande que sus propios umbrales → cobertura de 534–900 días y **el motor dejó de pedir** (~$785k de sub-pedido en Morelia).
- **Normalizar todo el pipeline a la unidad base de Kepler** — toca `sales_daily`, márgenes, reportes y sell-out. Radio de impacto enorme para un defecto de ~355 SKUs, y deja igual el problema de fondo (los dos ERPs seguirían sin unidad común declarada).
- **Un toggle "en cajas / en piezas"** en la pantalla — no arregla el cálculo, sólo cambia lo que se ve; el sobre-pedido seguiría.
- **Dejarlo como deuda declarada** — es el camino del dinero: el comprador firma órdenes con esos números.

Candado: `database/tests/test-newdb-warehouse-box-factor.js` (29 aserciones, en la regresión), con candados explícitos contra los dos errores previos: convertir el dato base, y el `LEFT JOIN` a `wincaja.articulos` sin `source_dataset='actual'` (duplicaba la existencia — razón 2.000).

Ver [`UNIDADES_DE_MEDIDA.md`](../UNIDADES_DE_MEDIDA.md) §8ter · hereda **ADR-051** (la unidad se declara, no se dibuja).

---

## ADR-056

**Verdad y procedencia** (Fase VP): un número publicado carga con qué se calculó, y **lo que no se pudo medir se declara** · *aceptado 2026-09-05*

### Contexto

Edgar reporta que "a menudo me dicen que existen cambios en los números de la empresa" y que la plataforma no maneja procedencia, ni log de cambios, ni una verdad absoluta. La auditoría lo midió contra el repo y encontró algo distinto de lo esperado: **no falta arquitectura. Cada primitivo necesario ya estaba construido, aplicado a exactamente un dominio, y nunca generalizado.**

| Primitivo | Dónde ya existía, bien hecho | Alcance real |
|---|---|---|
| Frescura declarada | `libs/commercial/src/lib/shared/freshness.ts` (fase OBS, 2026-09-02) | **4 de 171** endpoints analíticos |
| Cobertura medida | `commercial-profitability.service.ts` (`coverage_pct`, `source_empty`) | **1** pantalla |
| Unidad que viaja con el número | 5 vistas canónicas + la puerta `unitMargin()` | **9 de 264** servicios |
| Versión de la regla amarrada al hecho | `daily_captures.config_version_id → scoring_config_versions` | **1** dominio |
| Valor anterior | `route_rebalance_log.previous_state` | **3 de 13** tablas de historia |
| Cuadre contra árbitro externo | `test-newdb-fact-vs-kepler.js` (mediana por SKU + candado anti-`bf`) | **1** superficie |
| Latido de importer | `database/importers/lib/cron-heartbeat.js` | **13 de 109** — **0** de los de datos maestros |
| Bloqueo duro al no cuadrar | `purchase-book.service.ts:962` | **1 en todo el repo** |

La causa es de proceso: el proyecto crece por **fases**. Cada una entrega una rebanada vertical, inventa el primitivo que necesita, lo documenta en su `.md` y cierra. Nada en el flujo dice *"y ahora subí el primitivo a `libs/` compartido"*. El tracker rastrea **fases**, no **invariantes**.

Y el número llegaba desnudo: **6 menciones de `as_of` en 874 interfaces de respuesta** del frontend. **1 de 187 rutas** consumía `db-health`. El costo histórico está en los mensajes de commit — **570** arreglan corrección numérica, con líneas como *"recupera $8.07M/mes que la copia tiraba"*. **Todos los encontró un humano.**

Tres mentiras concretas, medidas y ya corregidas por esta fase:

- `FRESHNESS_UNKNOWN` salía con `stale: false`, y los consumidores preguntan `@if (f.stale)` → **cuando fallaba la medición la etiquetera no mostraba nada**, en la misma pantalla que imprimió seis días de precios viejos (uno **54% bajo costo**). El primitivo escrito para evitar eso lo reproducía, a tres días de nacer. Y su test decía *"FRESHNESS_UNKNOWN no afirma frescura"* verificando `data_as_of: null` — cierto **también con el bug**: estuvo verde todo el tiempo que la mentira estuvo viva.
- **21 de 24** píldoras de frescura decían *"actualizado hace 2 min"* midiendo el reloj del navegador.
- `db-health` clasificaba con `cfg ? classify(...) : 'ok'` → las **3** matvistas del refresh nocturno que arman el sell-out latían sin umbral registrado y salían **verdes por siempre**; la única registrada tenía los umbrales del otro cron y gritaba `critical` todos los días.

### Decisión

1. **El número viaja con su procedencia, y la forma la define un contrato — no cada consumidor.** `libs/contracts/src/http/provenance.contract.ts` (`Freshness`, `FreshnessInput`, `FreshnessStatus`, `Coverage`), siguiendo el precedente de `command-center.contract.ts` (ADR-052). Un cambio de forma es error de compilación en los dos lados. El dominio conserva la **lógica** (medir, componer, tolerancias); el contrato define la **forma**.

2. **El veredicto es ternario: `fresh | stale | unknown`.** Un booleano no puede decir "no sé", y el default permisivo es exactamente cómo un feed muerto se disfraza de sano. `stale` sobrevive pero **derivado** (`status !== 'fresh'`), así un consumidor viejo empieza a avisar en `unknown` sin tocarlo. Corolario aplicado al monitor: **un job sin umbral no es sano, es no medido.**

3. **Lo que no se pudo medir se declara — nunca se dibuja como cero ni como verde.** Vale para el dato (`status: 'unknown'`), para la cobertura (`measured: false` distingue *"medí y no falta nada"* de *"nadie contó"*, que sin él se serializan igual) y **para los tests**: un bloque que no tuvo con qué comprobarse reporta **NO MEDIDO**, no ✔. Con una pierna vacía, "cero traslapes" es cierto y no prueba nada.

4. **Poblado no es fresco.** `relispopulated` queda en `true` para siempre tras el primer populate: toda lectura de matvista declara además su **edad**, tomada del latido del job que la refresca. Y **ordenar no es depender**: una matvista no se refresca si aquella de la que deriva falló — mejor el rollup de ayer, viejo pero coherente y declarado, que uno de hoy mezclando piernas.

5. **Un primitivo inventado en una fase no cierra la fase.** Si al resolver un item construiste un mecanismo genérico —declarar frescura, medir cobertura, versionar una definición, guardar el valor anterior, cuadrar contra un árbitro— el item no está cerrado hasta que el mecanismo vive en `libs/` compartido **o** queda declarado como deuda con nombre en el tracker.

6. **Un gate sin prueba negativa es una intención.** Al agregar una compuerta hay que romperla a propósito una vez y ver el rojo. (`measures` requerido se verificó así: quitarlo de un call-site tumbó el build de producción con exit 255.)

### Consecuencias

- **La verdad absoluta se construye congelando el mes** (VP.4, pendiente): no existe hoy ninguna cifra oficial — grep de `period_close`/`cierre_mes`/`frozen` en 578 migraciones da **cero**. Todo se recalcula desde fuentes que se mueven hacia atrás, así que cuando el número de enero cambia nadie puede decir cuánto valía ni por qué. `analytics.period_close` guardará cifra + hash de la definición + watermarks; un recálculo que difiera **abre hallazgo**, no cambia el número en silencio. Es materialización legítima por [`GOTCHAS.md`](../GOTCHAS.md) §32 (snapshot histórico), no una copia.
- **El log de cambios de datos maestros no existe** (VP.3, pendiente): cero historial para precio, costo, punto de reorden, precio de etiqueta y factor de caja; **0 de los ~11 importers** que los escriben setean `updated_by` o tienen latido. La columna `updated_by` **miente** en esas tablas.
- **La compuerta de `main` no puede ver un número** (VP.5, pendiente): CI corre build + lint + `nx affected -t test` sobre **9** `.spec.ts` con `--passWithNoTests`. Las 128 suites de `run-all-tests.js` son gate local y manual, y hay **21 pruebas escritas que ni siquiera están en el runner** — incluida la del sync de cortes de caja que ya falló en prod con $300k+.
- Al agregar un endpoint analítico, el envelope de procedencia es parte del contrato (VP.2.3 lo hará compuerta de CI, calcando `scripts/check-authz-tree.js`).

### Alternativas rechazadas

- **Reordenar en capas (repositorio/ORM, hexagonal estricta)** — no protege la verdad de un número. Evidencia propia: MR.5 tenía capas limpias y publicaba 14.62% de margen contra 11.32% real. Las capas resuelven acoplamiento, no verdad; además un ORM esconde justo el SQL que hay que auditar, cuando la regla del proyecto es que la verdad viva en vistas `derive-no-copy` sobre `kepler_ods`.
- **Golden master / snapshot dorado como defensa principal** — no atrapa los tres modos de falla reales de este proyecto (unidad, frescura, cobertura), porque el snapshot nace de la misma consulta con el mismo defecto. Sirve como complemento, no como cimiento.
- **Precalcular más (matvistas, rutinas nocturnas) para estabilizar los números** — es el incidente OBS: batch es una mentira que envejece en silencio. Se admite por costo (§19) *con la edad declarada*, que es lo que agrega esta fase.
- **Tomar el Excel de contabilidad como verdad absoluta** — medido y falso acá: el workbook del libro de compras traía un typo de **$183M** y 41% de descuadre; el de bancos, códigos sobrecargados que no empatan Kepler. Es *una* fuente, no *el* árbitro.
- **Tomar el CFDI/PAC como árbitro del sell-out** — CP.0 midió que la contabilidad casi no segmenta por sucursal (~2%), así que no puede arbitrar un reporte de venta por sucursal.

Hereda **ADR-053** (la ingesta no se cae en silencio) y **ADR-052** (contratos del boundary). Plan en [`FASE_VP_VERDAD_Y_PROCEDENCIA.md`](FASES/FASE_VP_VERDAD_Y_PROCEDENCIA.md).

---

## ADR-057

**La unidad se resuelve UNA vez, con testigo y con método** (Fase U): el resolvedor no elige entre fuentes, las **ordena**, y declara dónde no llega ninguna · *aceptado 2026-09-07*

### Contexto

Edgar: *"lleguemos a una verdad absoluta en unidades de venta; las capas lógicas están fallando demasiado"*. Medido, el desorden tiene tamaño exacto: **27 archivos** leen `catalog.products.factor_sale` — la única fuente que [`UNIDADES_DE_MEDIDA.md`](../UNIDADES_DE_MEDIDA.md) §4 probó que **no tiene unidad** (la mitad cuenta piezas, un tercio paquetes) —, **17** leen `commercial.product_label_prices.box_size`, y **UNO** lee la escalera anclada al ERP. Cuatro vistas resuelven la precedencia y cada capa la vuelve a resolver por su cuenta.

Dos hallazgos dieron vuelta la premisa del propio doc:

1. **La etiquetera SÍ tiene testigo.** §1 la marcaba con ❌ y §5 concluía que el 40% de la venta *"no tiene contra qué verificarse… no hay forma de saberlo"*. El testigo existe y es independiente: `analytics.v_supplier_cost_ladder.units_per_box` = `box_cost / u1_cost` sobre `kepler_ods.kdpv_prov_prod` — **lo que se le pagó al proveedor**. Coincide con la etiquetera en **5,569 de 5,578 SKUs (99.84%), razón mediana 1.00**. La cobertura verificable de la venta pasa de 44.8% a **93.1%**.
2. **La fuente peor es la corrección MANUAL.** Los `override` contradicen lo pagado en **62 de 277 (22%), $6,174,488** de venta — `70006`, `70043`, `20555`, `70140` traen `override = 1` contra 18, 12, 18 y 18 pagados. Son los de granel, y `20555 CAR SURTIDO 18KG` es el SKU que destapó la auditoría de peldaño (U.1).

Y el árbitro de dinero (`cajas = revenue ÷ cja_price`, que no depende de ningún divisor) refutó la solución obvia: sobre los 570 SKUs donde las fórmulas privadas y el resolvedor discrepan, `factor_sale` sobra **3.286×**, el resolvedor falta **0.369×**, y en **296 SKUs ($78.3M) no acierta NINGUNO**. Porque ahí el numerador no tiene unidad: `42029` en el almacén `01` promedia $71.07/unidad — ni la pieza de $12.46 ni el paquete de $115.25. **Un mismo almacén mezcla los dos peldaños.**

### Decisión

1. **`analytics.v_unit_truth` es EL resolvedor** (vista `derive-no-copy`, grano tenant × almacén × producto). **No reimplementa la precedencia**: la lee de `v_warehouse_box_factor` (ADR-055) y `v_product_box_factor` (UM.1). Su `box_factor` es **idéntico** al que ya se publica — 100,908 filas, 0 discrepancias — y eso es lo que autoriza a migrarle consumidores sin revalidar cada pantalla. Lo que agrega es el **testigo** y el **veredicto**.

2. **Dos ejes, porque son dos preguntas.** `veredicto` juzga `base_per_box` (propiedad del EMPAQUE: la caja trae lo que trae en las 9 bodegas). `veredicto_nativo` audita ADR-055 (el divisor de PRESENTACIÓN de cada almacén). ⛔ Cruzarlos marca los 355 multipack legítimos de Wincaja como falsos positivos — la primera versión del chequeo lo hizo y daba 16,897 celdas "mal".

3. **No se elige entre testigos: se ORDENAN, y donde no llega ninguno se declara.** `metodo_cajas`: `dinero` (ingreso ÷ precio de caja, **inmune a la unidad del numerador**, 87.8% de la venta) › `peso` (granel: ya está en kilos) › `divisor` (÷ `box_factor`, **sólo verificado**) › `unidad_es_caja` (no hay paquete ni caja en la escalera y ningún testigo dice que la haya) › `sin_metodo` (**NULL con motivo, nunca 0**). **91.7% de la venta con cifra defendible**, 8.4% declarado.

4. **El peldaño cobrado se PERSISTE.** `import-sales-fact.js` ya lo identificaba por precio y lo tiraba a un `console.log`. `analytics.sales_daily` gana `rung_factor`, `rung_mixed`, `units_unresolved`. ⛔ **No se normaliza `units`**: es el numerador de todo `/compras/pedido` y de la rentabilidad, y convertirlo es el movimiento que ya se revirtió una vez (mig `20260902200000`).

5. **Lo que el resolvedor NO cubre tiene su propia vista.** `v_unit_truth_coverage` enumera los almacenes sin divisor y el motivo, porque **una fila ausente se lee peor que una fila mala**: en un LEFT JOIN llega NULL y un `COALESCE(medible, true)` la cuenta como sana. El candado de U.4 reportaba 98.2% de cobertura mientras 13 almacenes con el 9.4% de la venta no tenían fila.

6. **Un almacén que cambió de ERP no recibe divisor estático.** Las 6 rutas de La Piedad fueron Wincaja hasta 2026-06-26 y Kepler desde 2026-06-29: su divisor **depende de la fecha**. Se declaran (`erp_mixto_por_fecha`), no se les elige uno.

### Consecuencias

- **El sell-out publicaba 716,742 PIEZAS rotuladas como "cajas"** (710 SKUs, $14,279,457 = 2.2% de la venta 365d), porque las tres cascadas terminaban en `factor_sale ?? box_size ?? 1`. Corregido: −1.65% en el total de 90 días, con $8,540,925 declarados.
- **Los 44 consumidores se parten por lo que necesitan**, no se migran todos al divisor: los que muestran cajas van al método; los que valúan o rotulan empaque, al veredicto. Pendiente el resto (`commercial-replenishment`, `/compras`, 6 importers, `ods-derived.js`).
- **45 SKUs de Wincaja tienen `factor_venta = f2` en vez de `f3/f2`** → divisor 4–40× chico. Es el defecto vivo de ADR-055, ahora con nombre.
- **`unit-normalization.js:60-61` sigue con `factor_sale` como fallback de los DOS peldaños**, declarado y NO corregido: cambiarlo mueve `sales_daily.units` en silencio para miles de SKUs.
- ⚠️ **Correccion registrada:** al mapear las 7 rutas afirme que aparecian **+$233,726** de inventario y era **falso** -- `v_erp_stock_on_hand` excluye las rutas a proposito (`NOT LIKE 'RUTA-%'`) y el mapeo no agrego nada; le habia atribuido la deriva del importer a mi cambio midiendo dos instantes distintos. El efecto real no previsto fue otro: el CTE `win` del **dictamen de existencia** une por la misma columna sin ese filtro, asi que paso de 52,421 a **122,117 celdas** y rompio su promesa de "explicar, no reemplazar" a la canonica (mig `20260907200000` lo corrige y se auto-verifica). Su candado paso en verde con 69,564 filas de mas porque comparaba el conteo del **JOIN**: probaba `canonica ⊆ dictamen` y se leia como igualdad. **Una comparacion que solo mira la interseccion no ve lo que sobra.**

### Alternativas rechazadas

- **Migrar los 44 consumidores al resolvedor, sin más** (era la opción elegida al arrancar) — el árbitro de dinero lo refutó antes de tocar código: movería ~$80M de cifras publicadas **sin volverlas correctas**, porque en 296 SKUs ningún divisor acierta.
- **Normalizar `units` en el fact** — ya se intentó y rompió el pedido sugerido (cobertura de 534–900 días, el motor dejó de pedir).
- **Corregir los 62 override contra lo pagado** — en granel el `1` puede ser deliberado; corregir parejo propuso $2.59M de compra contra $132k/mes de venta en `57009`.
- **Dar a las 6 rutas de La Piedad el divisor de Wincaja** — es el error de peldaño que la fase cierra: hoy sus datos vienen en unidad base de Kepler.

### Reglas de operación que salieron

- **Después de CADA `CREATE OR REPLACE VIEW` sobre una vista con RLS, re-aplicar `security_invoker` y el `GRANT` — no se heredan.** Una migración de esta fase lo perdió y la vista dejó de filtrar por tenant. Lo vio **sólo** la aserción de metadata del candado: la vista seguía devolviendo datos correctos y ninguna prueba funcional lo notaba.
- **`CREATE INDEX CONCURRENTLY` es una trampa en esta base**: espera a TODAS las transacciones más viejas, incluso ajenas. Había una consulta de analítica de **1h54m** corriendo → el build se sentó 575 s en `Lock/virtualxid` y encoló detrás dos `ANALYZE` del propio importer. Sin `CONCURRENTLY` entró al instante.
- **⭐ Cuando un `CASE` mezcla dos preguntas, la precedencia le miente a una de las dos** — y le miente al caso más común o más caro. Apareció **tres veces** en esta fase: el factor 1 archivaba $5.1M como "nada que verificar"; tratar `no_aplica` como ignorancia tiraba el sell-out **−33.6%**; el `motivo` de cobertura etiquetaba $300.6M de sucursales sanas como "ERP mixto".
- **⭐ "No se puede verificar" casi nunca es una propiedad del problema: es una conclusión sobre las fuentes que ya estabas mirando.** Antes de declarar algo inverificable, preguntá qué OTRA cosa dejó rastro.

Hereda **ADR-055** (el divisor es del ERP dueño del almacén), **ADR-051** (el dinero arbitra la unidad) y **ADR-056** (lo que no se pudo medir se declara). Detalle en [`UNIDADES_DE_MEDIDA.md`](../UNIDADES_DE_MEDIDA.md) §8sexies. Candado: `database/tests/test-newdb-unit-truth.js` (40 aserciones).

---

## ADR-059

**La verdad absoluta se ARBITRA, y lo que no se puede arbitrar se DECLARA** (Fases K + KE). El dato canónico ya no alcanza: cada número publicado necesita un **árbitro del mismo ERP y del mismo grano**, un **veredicto por fila** y un **hueco declarado con nombre y monto**. Documento canónico: [`docs/VERDAD_ABSOLUTA.md`](../VERDAD_ABSOLUTA.md).

### Contexto

Edgar: *"necesitamos verdad absoluta de existencia, ventas y unidades"* · *"solo hay que enfocarnos en kepler"* · *"documentemos la verdad absoluta hasta ahora, será nuestra fuente principal de razón en este sistema"*.

El repo ya tenía [`REGISTRO_CANONICO_COMPLETO.md`](../REGISTRO_CANONICO_COMPLETO.md), que contesta *"¿de dónde sale este dato?"*. Faltaba la otra pregunta, que no estaba escrita en ningún lado: **"¿con qué se comprueba que está bien, y cuánto de él aguanta la comprobación?"**. Una fuente única que nadie contrasta sigue siendo una fuente única equivocada.

Medido, había tres cosas mal y una que ya estaba bien:

1. **La venta publicada contaba sólo el ticket.** `mart.ventas` filtraba `h.c4=10` y dejaba fuera `U-D-8` Factura Telemarketing (**$14,580,181**) y `U-D-12` no fiscal ($1,491,784) — **$16,071,965 / 90 d**, mientras el sell-out (`mv_kepler_sales_daily`) sí las contaba: las dos superficies se contradecían entre sí.
2. **El inventario se valuaba con el catálogo.** `COALESCE(cost_with_tax, cost_base)` es un costo por PRODUCTO, global, en la unidad que el catálogo tenga; Kepler trae SU costo por **sucursal × SKU** (`kdik.c16`). Medido: `cost_base/c16` = mediana **1.0000** contra `cost_with_tax/c16` = **1.0800** → se publicaba **con impuesto**, y encima **273 filas de granel** cargaban $2.02M de factor de caja. Brecha total **$5.59M = 13.25%**.
3. **El precio no sirve de árbitro.** Un diseño con los tres testigos votando fabricó **$19.5M de conflicto falso**: el precio contradice **9× más** renglones que el costo (59,612 contra 9,102), porque tiene niveles y descuentos.
4. **La cantidad de la existencia ya era verdad** y dos "bugs" que se le atribuyeron eran falsos: `kdil.c4` es 0 en el 100% de las filas (el `baseline = 0` era correcto) y la sucursal `00`, con 122,096,465 unidades fantasma, ya estaba excluida.

Y la observación de la que sale todo: **Kepler no *resuelve* la unidad, nunca la *pierde*.** Cada renglón de `kdm2` carga su escalera (`c11/c9/c12` base + `c55/c56/c57/c58` vendida + factor) y cuadra consigo mismo en **99.99%**. Estábamos leyendo la mitad del renglón — y el repo **ya había decodificado** esas columnas para COMPRAS (RA-PRO.43) sin llevarlo nunca a ventas.

### Decisión

1. **Cada ERP se juzga con SU propia evidencia.** Kepler contra Kepler, Wincaja contra Wincaja. Juzgar el costo de Wincaja contra `v_supplier_cost_ladder` (que deriva de `kepler_ods`) produjo una medición que hubo que descartar entera.
2. **El DINERO arbitra la CANTIDAD, y el COSTO arbitra mejor que el precio** — por razón estructural, no empírica: el precio tiene niveles, descuentos y promociones; el costo no. El precio **se conserva pero no vota**, y eso se verifica **por comportamiento** (las filas donde el precio contradice y el costo confirma siguen `confirmado`), no parseando el SQL.
3. **El costo tiene que venir del MISMO ERP y del MISMO ALMACÉN que la cantidad.** Un costo por producto no puede valuar una cantidad por almacén sin declarar su unidad.
4. **Lo que no se puede medir se DECLARA.** `valor_arbitrado` es NULL sin testigo, nunca `0` (un `0` se lee "no cuesta nada"), y **las ausencias distintas llevan etiquetas distintas** (`sin_testigo` ≠ `sin_costo_catalogo`).
5. **Un árbitro que nunca contradice es un espejo**, y hay que **probarlo** contra un conjunto que otro testigo ya juzgó mal. Esta regla mató un testigo propio antes de shipearlo: `c12` contra `kdik.c16` se veía perfecto en `U-D-8` (98.90% en banda, cero firmas) y en los 94 renglones `contradicho` de `U-D-10` decía "todo bien" igual de fuerte que en los 60,107 `confirmado`.
6. **Los resolvedores son únicos y se LEEN.** `analytics.v_kepler_unit_cost` (el costo), `v_erp_stock_truth` (el veredicto del inventario), `v_erp_sales_line_units` (el peldaño del renglón). Un primitivo con dos implementaciones es un primitivo que va a divergir.

### Consecuencias

- **Dos cifras publicadas se movieron, cada una en su commit y avisada:** la venta **+$15,827,985 / 90 d (+30.6%)** y el inventario **−$4,470,027 (−6.71%)**.
- **Estado alcanzado** (prod, 2026-09-09): existencia cantidad **cero sin explicar** · existencia valor 72.4% confirmado · ventas cobertura **98.20%** del dinero de Kepler · unidades **95.75%** confirmado por el costo.
- ⛔ **`U-D-8` no es arbitrable y el límite es de la fuente**: `c62` y `c63` vacíos en el **98.81%** de sus renglones (99.99% poblados en el ticket). Ahí la unidad queda **declarada** por el renglón, no arbitrada — $15.3M / 90 d en `sin_costo`.
- ⚠️ **Wincaja queda fuera** por decisión explícita, con su árbitro ya medido y sin cablear (identidad de existencia 100.00% en 21 sucursales; `valor_costo` por renglón en 99.98%; **no** declara peldaño por renglón — `cantidad_auxiliar` sirve en 3 filas de 9,962,920).
- ⚠️ **Un candado no puede afirmar sobre el TEXTO del SQL** (se pone rojo solo al refactorizar) ni **fijar una cifra viva al entero** (el shipper del ODS la mueve). Grafo de dependencias y bandas.
- Siete candados sostienen esto (**stock-truth 21/21 · sales-line-units 38/38 · kepler-parity 8/8 · fact-vs-kepler 21/21 · existencia 23/23 · unit-truth 40/40 · transfer-leak**), y **se corren contra `FLEET_DB_URL`**: el `DATABASE_URL_NEW` del `.env` es `platform_test`, no prod.
- ⚠️ **Colisión evitada:** ADR-058 ya estaba tomado por Fase CV, y el plan de la Fase K también lo reclamaba. Esta línea es **059**.
## ADR-053 — **Reclamo de recepción** (WMS-REC.8): el faltante tiene responsable, no ajusta stock, y le pega al fill rate que ya existe

**Estado:** Aceptado

**Fecha:** 2026-09-08

**Contexto:** el Andén (`/almacen/anden`) ya distinguía de dónde viene la mercancía —`receiving-origin.ts` clasifica `supplier` vs `transfer` desde el código de "proveedor" de Kepler— pero **el chip era decorativo: ahí terminaba**. Si faltaba media tarima, `discrepancyFor()` marcaba el renglón `faltante`, la pantalla lo pintaba… y al cerrar el vale no quedaba registro de que se reclamó, ni a quién, ni si se resolvió. Peor: el toast decía literalmente *"El proveedor lo va a ver en su scorecard"* cuando **no existía registro alguno**.

Y el fill rate que sí existe (RA.14 / RA-PRO.27, `/compras/proveedores`) se alimentaba **sólo** de `commercial.purchase_orders` (`received_qty/ordered_qty`, `source_type='supplier'`), o sea de las OCs app-nativas. La compra mayoritaria nace en Kepler, así que para casi todo proveedor ese denominador está vacío y el **1.0 significaba "no sé", no "surtió completo"**.

**Decisión:**

1. **El reclamo se levanta al CERRAR el vale, en la misma transacción, y el faltante NO bloquea el cierre.** El cierre es la luz verde que mete la mercancía a inventario; bloquearlo dejaría existencia física invisible — la "mercancía fantasma" que la fase pelea desde WMS-REC.7.2. El 409 que ya existe es por otra cosa (mercancía **retenida** por un rojo, que *no entró*); un faltante nunca llegó, no hay nada que retener. Se levanta **después** de que `pending → faltante` queda firme, y **nunca en la Puerta 1**: el cotejo corre contra el chofer y el andén ocupado es el recurso caro. Si el reclamo no se puede escribir, el cierre falla entero.
2. **Grano = renglón, no vale** (`commercial.receiving_claims`, una fila por SKU, `dedup_key = 'recv-line:'||receiving_line_id`). Se reclama por SKU y el cierre es reintentable sin duplicar.
3. **`dañado` y `producto_incorrecto` también generan reclamo** — y no por completitud: `discrepancyFor()` deja que el override manual **reemplace** a `faltante`, así que marcar un renglón "dañado" borraba la etiqueta del hueco y el reclamo se habría perdido justo en el caso más caro. Como no existe columna `damaged_qty`, esos dos nacen con la cantidad del hueco y, si no hay hueco, con `qty_claimed = NULL`: la cantidad **se teclea en la bandeja**, que es la superficie tranquila.
4. **El traspaso NO se traduce a una sucursal.** `TI###` no mapea limpio (el ERP se contradice: `TI001` con dos nombres, `TI005` como "ZAMORA CANINDO" y como "ABASTOS LP" mientras `analytics.transfer_dest_map` dice que Canindo es `TI006`). El reclamo guarda el **código** y el **nombre que trae el documento** —los dos son hechos— y el dueño concreto sale de un crosswalk **capturado a mano** (`commercial.erp_transfer_origin`, mismo patrón que `erp_sucursal_warehouse`). Mientras esté vacío, el traspaso se **mide sin dueño** y la bandeja lo dice. Mostrar el nombre del documento es un hecho; deducir la sucursal sería una invención.
5. **No ajusta stock ni dinero.** El faltante **nunca entró** al inventario (`close()` da de alta sólo `received_qty`), así que ajustarlo lo contaría dos veces; y la nota de crédito real vive en Kepler (`X-D-55`/`X-D-40`, decodificadas en Fase RE), que es **read-only**. El `amount` es **estimación para priorizar**, etiquetada como tal: `importe ÷ cantidad` del renglón del ERP, **en la unidad del documento** (`qty_unit`) — cero factor de caja inventado (sólo 3.1% de los SKU lo tienen). Sin renglón del ERP el monto es **NULL** con `amount_source='sin_dato'`, nunca `$0`.
6. **Alimenta el fill rate que ya existe; no crea un scorecard paralelo.** Las dos evidencias se **suman al mismo grano** (`ord`/`recv`/`n`) en `purchaseSuggestion` y en `listSuppliers`: OCs app-nativas **+** vales cerrados con su reclamo. No es un peldaño nuevo de precedencia — la fórmula no cambia, sólo tiene más evidencia, y sin reclamos ni vales el número es idéntico al de antes. `fill_evidence` (`po` · `recv` · `po+recv` · `none`) declara la procedencia: un número sin procedencia no se discute con un proveedor.
7. **Un reclamo `discarded` (era error de conteo nuestro) NO penaliza; todo lo demás sí, incluido `open`.** Si sólo contaran los confirmados, desatender la bandeja protegería al proveedor — exactamente el efecto que este item viene a matar. Descartar **exige motivo** (400 sin nota): es lo único que saca al responsable del cumplimiento, así que queda por escrito quién lo dijo.
8. **Bandeja: se reusa el patrón de `commercial.replenishment_findings`** (RA.8) —schema `commercial.*`, UPSERT idempotente, RLS forzado, se trabaja desde Compras— en **tabla propia**, porque el ciclo de vida es **negociado**, no auto-resolutivo: un hallazgo de reorden desaparece cuando la condición se despeja, mientras la condición del reclamo ("faltó media tarima en un vale cerrado") es verdadera para siempre y lo que cambia es el resultado de una negociación con un tercero. Y **sin permiso nuevo**: `COMPRAS_HALLAZGOS_VER/GESTIONAR`, porque el que abre las dos bandejas todos los días es el mismo comprador — eso ahorra el backfill y el re-login.

### Consecuencias

- El andén dice la verdad: el cierre devuelve `claims.raised` + el responsable, y el toast informa *"Se levantaron N reclamos a X"* en vez de prometer un scorecard inexistente.
- **El reclamo hace visible lo que el vale ya decía.** Un vale de 50 renglones cerrado tras contar uno genera 49 reclamos — no es ruido nuevo: esos 49 renglones ya estaban marcados `faltante`, sólo que nadie los veía. Es la señal que faltaba de que un vale se cerró sin contar.
- El fill rate de un proveedor puede **cambiar de valor** al aplicar esto (gana evidencia que antes no tenía) y por lo tanto mover el sugerido de compra. Es el objetivo, y `fill_evidence` lo hace auditable.
- Diferido: cruzar el reclamo aceptado contra la nota de crédito del ERP (`X-D-55`/`X-D-40`) para verificar que el proveedor de verdad acreditó; capturar `damaged_qty` en el renglón del andén.

Hereda **ADR-044** (la app es dueña de la capa que Kepler no codifica, sin write-back) y **ADR-016** (el motor decide, el humano resuelve, el LLM fuera del camino del dinero). Candado: `database/tests/http-receiving-claims-test.js` (**74 aserciones por HTTP**, en la regresión) + `libs/commercial/.../receiving-claim.spec.ts` (Jest, lógica pura).

### Enmienda del 2026-12-29 — también nace al cerrar una compra recibida por su OC, y Compras decide (`[PQ.112.19]`, DR40 del anexo R)

Edgar, 2026-12-29: «si no cuadra se pasa a Compras para ver qué hacer: nota de crédito, devolución, etc., o avisar que no llegó
todo y se haga el reporte». Medido ese día: la tabla tenía cero filas en prod, porque la recepción que se usa ya no es el vale de
la Suite sino «Recibir compra», que no levantaba reclamos.

- **Una sola bandeja** (punto 8, ley 9). El reclamo de una OC cuelga de su cierre (`entry_write_id`) y no de un renglón de vale;
  un CHECK obliga a que tenga uno de los dos orígenes. Uno por producto: `dedup_key = 'recv-oc:'||cierre||':'||sku`.
- **`sobrante` es un tipo nuevo:** llegó de más, o algo que el vale no trae. No es dinero que nos deban, así que no se suma en
  lo que está por reclamar.
- **La decisión se guarda aparte del estado:** `decision` es la vigente y `decisions` las conserva todas, con quién y cuándo.
  «El vale está mal» deja el reclamo en `discarded` sin pedir nota (cambia el punto 7): la decisión ya es el motivo.
- **El importe lleva impuestos** (`amount_source = 'con_impuesto'`), del costo del propio vale (cambia el punto 5 sólo para éstos).
  No se suma con los de `erp_line`, que van sin impuestos.
- **No entra al fill rate** (punto 6), que cruza por renglón de vale. Sumarle estos faltantes sin sus recepciones completas
  castigaría al proveedor sin contar lo que sí surtió. Queda pendiente, y se decide junto con de dónde sale ese denominador.
- **Decide sólo Compras** (`COMPRAS_COSTO_DECIDIR`). La llave de antes, `COMPRAS_HALLAZGOS_GESTIONAR`, también la tienen tiendas,
  Finanzas y Mercadotecnia: esos puestos siguen viendo la bandeja, sin botones.
- **Una recepción cerrada sin vale se compara cuando Recepción lo captura.** `purchase_entry_kepler_writes.compared_at` dice cuáles
  ya se compararon; lo pendiente se busca durante 60 días. Con dos vales vivos se espera a que quede uno.
- **Nadie pisa una decisión ajena:** la pantalla manda la que estaba viendo y el servidor se niega si ya es otra.
- Compras se entera por el aviso, que sólo le llega a quien tiene la Suite abierta, y por el número de la campana, que se cuenta
  en la base: quien entra después también lo ve.

Candado: `reclamos-de-la-oc.it.spec.ts` (contra Postgres, con el rol de la app) y `diferencias-con-el-vale.spec.ts`.

---

## ADR-060

**La capa de ingesta se muda a un servidor Linux dedicado, y se muda como una UNIDAD: fuente + carriles + agenda.** (Fase VL — propuesto 2026-09-10)

**Contexto medido en `.249` el 2026-09-10.** La máquina de trabajo de Sistemas (Windows 11, Ryzen 5 3400G, 30 GB RAM, `C:` con 94 GB libres) sostiene hoy toda la ingesta del negocio: **6 contenedores** (los 4 del ODS + `pgvector-md` con las 8 réplicas Kepler y `wincaja`, volumen de **54.73 GB** + `redis`) y **21 tareas del Programador de Windows**, de las cuales **17 corren como usuario, no como SYSTEM** — o sea dependen de una sesión abierta.

**El hallazgo que reformula el pedido.** "Mover el contenedor del ODS" tomado literalmente **no rinde**: su fuente es `ODS_SOURCE_BASE = host.docker.internal:5433`, el contenedor `pgvector-md` de la misma máquina, alimentado por **8 suscripciones de replicación lógica vivas** desde 8 subredes distintas. Si los carriles se van y la fuente se queda, `.249` sigue siendo dependencia dura de la venta publicada y sólo se agrega un salto de red a la ruta caliente. **La unidad mínima que sí rinde es el par fuente + carriles.**

**Decisión.** El sustrato es **Docker Compose declarado en el repo**, no tareas del sistema operativo — el defecto que se está corrigiendo no es el lenguaje del lanzador (`.vbs`/`.cmd`), es que la agenda vive fuera del repo y **no declara entrega**. La fuente se muda por **copia física del volumen** (misma major PG 18), que preserva `pg_replication_origin` y deja que las 8 suscripciones **retomen desde su slot sin hueco**; se rechaza `copy_data=true` como plan A porque re-sincroniza 55 GB desde 8 sucursales por los enlaces que ya son el cuello de botella. **Lo que no se pueda correr en Linux se DECLARA con dueño y fecha** — hoy eso son los 3 carriles Wincaja (PS32 + Jet 4.0 sobre `Z:`), que se quedan en `.249` hasta VL.5.

**Hereda:** ADR-053 (el latido mide **entrega**, y el veredicto necesita un brazo — `autoheal`; una mudanza que rompa el latido reconstruye el congelamiento de 6 días) · ADR-056 (un carril se declara migrado sólo con su **latido verde en prod**, nunca con "el contenedor arrancó").

**Se rechaza:** mover prod (Railway) antes que la ingesta — el riesgo está del lado de acá, no del hosting con respaldo.

**Alcance decidido (Edgar, 2026-09-10):** ingesta ahora, **prod después** (VL.9, ADR aparte) → el fierro se dimensiona para los dos desde el día 1: prod mide **30 GB en PG 18.6**, la ingesta **55 GB**, más imágenes/caché (~17 GB) y respaldos → **32 GB RAM / NVMe 1 TB** con datos en partición aparte. Con prod en el horizonte, **UPS + respaldo fuera del sitio dejan de ser opcionales**.

Plan, inventario completo y riesgos en [`FASE_VL`](FASES/FASE_VL_VPS_LOCAL.md).

## ADR-061

**La landing se deriva de UN mapa de espacios sobre `AUTHZ_TREE`; la visibilidad se deriva de los permisos del árbol, y lo que no tiene módulo se declara, no se dibuja.** (Fase SN — aceptado 2026-09-10)

**Contexto medido.** La página `/projects` era un catálogo de 11 tarjetas con sus `anyOf` escritos a mano en el componente, mientras `AUTHZ_TREE` (`libs/contracts`) ya era la fuente canónica de proyecto → módulo → permisos y el `LayoutComponent` llevaba una TERCERA lista (`currentProject` union + `switch` de etiquetas + `*NavGroups`). Las tres discrepaban en etiquetas, y la copia de la landing ya había cobrado dos bugs de puerta: `[AUTHZ.6]` (3 almacenistas con permisos válidos y sin tarjeta, mandados a la captura de trade) e `[IDG.9.6]` (promotoras con permiso de caducidades sin puerta a Tienda). La especificación de Dirección (2026-09-10) pide reagrupar en **10 espacios de responsabilidad** (§5.1) *sin pérdida de permisos* (§24).

**Decisión.**
1. **Un mapa, en `libs/contracts/src/authz/suite-map.ts`**, capa de presentación sobre el árbol —igual que el árbol lo es sobre los permisos atómicos (Fase AZ)—. Ningún guard lo lee. Cada proyecto de `view` tiene **exactamente una casa primaria**; los espacios transversales **enlazan** (`crossLink`), no se apropian.
2. **La visibilidad se DERIVA**: `view ∪ manage` de los módulos **con ruta** del proyecto. Nunca una segunda lista a mano. Un módulo sin ruta no aporta: un permiso sin pantalla (`HR_ATTENDANCE_CHECAR`) no abre un espacio.
3. **`gate` sólo donde el guard es más estricto que el árbol, y con `reason`.** Hoy son tres (`admin`, `trade`, `reparto`) + los módulos de Trade bajo `colaboradorGuard`. Cada `gate` es deuda con nombre: alinear guard y árbol lo elimina y la paridad sigue verde.
4. **Lo que la spec pide y la suite no tiene, se declara (`planned`) y no se pinta.** Una tarjeta "Próximamente" es lo que §22 veta, y "Activo" no significa "Actualizado".
5. **La línea secundaria de una entrada se deriva de los módulos accesibles**, por usuario. §13 juzgó Finanzas por una descripción de tarjeta desactualizada: las descripciones a mano mienten con el tiempo.
6. **Paridad como compuerta**: los 11 `anyOf` legacy quedan congelados como fixture; nadie que veía una tarjeta deja de ver su destino, y una persona con UNA sola clave sigue viendo la puerta. Las puertas que se abren de más se **miden** contra `role_permissions` de prod y se revisan a mano.

**Se rechaza:** (a) renombrar la URL a `/mi-trabajo` ahora (7 archivos + PWA por cosmética; Etapa 3); (b) estrenar la cabecera "Esto ve Dirección General de mi gestión" sobre bloques vacíos (§6.1 la define como disponibilidad de información: sin indicador con ficha sería falsa); (c) master-detail o card grid para la landing (las entradas son enlaces; DESIGN.md veta el grid en Operations); (d) arreglar `scripts/check-authz-tree.js` — era vacuo (leía shims de una línea y pintaba verde) y su invariante "sin compartidos" ya está contradicho a propósito ≥8 veces: se borra.

**Hereda:** ADR-054 (permiso = clave exacta; el mapa no inventa acciones/sujetos) · ADR-056 (lo que no se pudo medir se declara; un gate sin prueba negativa es una intención — cada invariante del mapa tiene su rojo ejercido) · ADR-050 (permiso ≠ alcance: el puesto y la zona se MUESTRAN en "Mi contexto", no gatean).

**Decisión abierta que deja registrada:** **P-14** — §23 manda "Auditoría en Ruta" a *Rutas de detalle* y §10 pone *Trade Marketing* bajo *Mercadotecnia*; los capturadores son vendedores de ruta directa (sustento de §23) y el contenido es marketing (sustento de §10). Default §23; cambiarlo es una línea.

Plan, diagnóstico y medición en [`FASE_SN`](FASES/FASE_SN_SUITE_NAVEGACION.md).

---

## ADR-062

**La cantidad se captura EN LA PRESENTACIÓN que elige el vendedor, y lo que no cae en su rejilla se declara en unidad base; un pedido agendado se corrige REABRIÉNDOLO, y lo que se devuelve al reabrir lo dice el libro de movimientos, no la línea.** (Fase VT — aceptado 2026-09-11)

**Contexto medido.** La línea de pedido se guarda siempre en unidad base y la presentación (pieza / paquete / caja) era capa de display. La fila de `/vendor/take-order` mostraba `Math.round(base / factor)`, o sea **dos espacios de cantidad mezclados**. Contra prod (`analytics.product_units`, 8,928 SKU): **393** arrancan con una presentación de factor > 1 y la cantidad inicial sale del **promedio histórico del cliente**, que casi nunca es múltiplo del factor. Consecuencias, todas reportadas como *"bugs al agregar al carrito"*: promedio de 5 piezas con paquete de 6 → la fila decía **1** y el pedido pedía **5**; con caja de 8 → decía **0** con la línea ya creada; `+` y luego `−` no volvían al punto de partida; y **teclear el mismo número que ya se veía cambiaba la cantidad**. Aparte, la escalera de medidas traía **rótulos repetidos en 2,061 de 8,928 SKU (23.1%)** — 163 con los tres peldaños iguales — publicados sin sanear: chips idénticos, todos activos a la vez, y `@for ... track u.unit` con clave duplicada.

En el otro frente, `requireEditableForLines` acepta `draft` y `pending_approval`: un pedido **agendado no se podía corregir**, y la única salida era cancelar y recapturarlo entero.

**Decisión.**
1. **Una invariante, no un formato: lo que la fila MUESTRA, por el factor, es exactamente lo que el pedido PIDE.** Toda cantidad que nace o se toca desde la fila cae en la **rejilla** del factor activo (`core/order/qty-units.ts`, puro y con candados).
2. **Lo que llega fuera de rejilla** (voz, canasta predicha, pedido viejo, otro dispositivo) **no se redondea ni se corrige solo: se declara en unidad base**, con su rótulo. `conteoExacto` devuelve `null`, y `null` no es cero: es *"esta cantidad no se puede expresar en esta presentación sin mentir"* (ADR-056).
3. **Rótulo repetido con el MISMO factor se colapsa; con factor DISTINTO se desambigua, no se elige uno.** Son dos problemas: el primero es ruido de la fuente, el segundo una contradicción real (1 SKU donde PAQ vale 1 y 11) — descartar uno escondería media escalera.
4. **Corregir = REABRIR (`confirmed` → `draft`), conservando el folio.** No se habilita editar líneas sobre `confirmed`: un pedido que se está corrigiendo **no está listo para surtir**, y el estado tiene que decirlo. Reabrir además reusa tal cual toda la edición de borrador y el `place()` idempotente que ya existían.
5. ⭐ **Al reabrir se devuelve lo que ESE pedido apartó, leído del libro de movimientos** (`reserve − release` por `reference_id`), **nunca la cantidad de la línea**: en preventa `place()` **no reserva**, así que restar la línea le suelta el apartado a **otro** pedido.
6. **El orden de la lista no se reacomoda bajo el dedo.** El re-ranqueo cart-aware de Thot se conserva (lo nuevo entra), pero lo que ya está en pantalla mantiene su lugar.

**Se rechaza:** (a) redondear el conteo "porque se ve mejor" — es exactamente el defecto; (b) bloquear el selector de medida cuando ya hay cantidad (obliga a retrabajo); (c) permitir editar líneas sobre `confirmed` sin cambiar de estado; (d) **arreglar `cancel()` en este commit** — hoy libera por línea y tiene el mismo defecto, pero es un cambio de comportamiento en una ruta viva que merece su propia medición: **queda declarado como deuda con nombre**; (e) dejar `apps/vendor` sin pruebas: la app del campo era la única sin target `test`.

**Hereda:** ADR-055 y ADR-057 (la unidad se resuelve una vez, con testigo y método; el divisor es de PRESENTACIÓN y el dato base **no** se convierte) · ADR-056 (lo que no se pudo medir se declara; **un gate sin prueba negativa es una intención** — los 11 candados de `qty-units` y los 7 de `reopen` corren la fórmula vieja sobre el mismo caso y la ven fallar).

**Abierto y declarado:** `supervisor_ventas` no es rol de plataforma, así que hoy no puede corregir los pedidos de su gente (3 de los 14 pendientes vivos son suyos); `/vendor/pending` lista por cartera del día, no por autoría, así que el botón puede aparecer sobre un pedido ajeno y el backend responde con el motivo; sin conexión no se corrige.

Plan y medición en [`FASE_VT`](FASES/FASE_VT_CAPTURA_PEDIDO_VENDEDOR.md).

---

## ADR-063

**La unidad de Kepler no se ARBITRA: se REPRODUCE. Su propia fórmula (`c9 = c56 × c58`) declara la medida, y esa medida es una ESCALERA de unidades, no un escalar.** (Fase VK — aceptado 2026-09-12)

**Contexto medido.** Edgar señaló una celda de Sell-Out: `96504 RUFFLES QUESO 27G` con **UxC 1** cuando son **58**. Al resolverlo se descubrió que el resolvedor canónico ya decía 58 y el 1 salía de `catalog.products.factor_sale` (corregido en VA.3). Pero la pregunta de fondo quedó abierta: *¿por qué hacían falta cuatro fuentes y un árbitro para un número que el ERP conoce?* Edgar lo nombró: *"el punto no es ir conciliando o parchando, es copiar su fórmula para encontrar la medida que ellos hacen"*.

Todo el andamiaje previo (ADR-055/057/059, `v_product_box_factor`, `v_unit_truth`) **arbitra**: ordena testigos —`kdii.c84`, la etiquetera, el override manual, lo pagado al proveedor— y elige. Responde *"¿cuál de mis fuentes miente menos?"*. Kepler no necesita eso: **declara su conversión en cada renglón y calcula con ella.** Medido sobre `U-D` 8/10/12, capturados en su propia sucursal:

```text
              renglones completos    c9 = c56 x c58        %
  U-D-10           694,769             694,693         99.9891
  U-D-8             17,039              17,033         99.9648
  U-D-12             8,237               8,233         99.9514
```

⭐ **Se cumple al 99.99% incluido `U-D-8`**, el doctype que ADR-059 declaró "no arbitrable" porque `c62` está vacío. **La unidad nunca dependió de `c62`**: se buscaba un testigo EXTERNO que confirmara el factor, y el factor no hay que confirmarlo — Kepler calcula con él. El hueco de `U-D-8` era de **costo**, no de unidad.

Y `c58` no es "el factor de caja": convierte la unidad **vendida** (`c55`) a la **base** (`c11`) de ese renglón.

```text
  c58 = 1    661,960 renglones (91.9%)   <- vendido en la unidad base
  c58 > 1     58,134 renglones ( 8.1%)

  vendida=PAQ base=PZA  35,425 rengl   factor medio 11.00
  vendida=CJA base=PAQ  10,759 rengl   factor medio 16.32
  vendida=CJA base=PZA   6,933 rengl   factor medio 35.57
  vendida=BTO base=KG    2,083 rengl   factor medio 20.72
```

**Decisión.**

1. **La medida de Kepler se materializa tal cual: `analytics.mv_kepler_unit_ladder`** (mig `20260912020000`, prod batch 403). Grano `(sku, unidad_vendida, unidad_base)` con el factor que Kepler **realmente aplicó**, ventana 365 d. **7,741 peldaños sobre 5,384 SKUs**, 1,962 con factor > 1.
2. **Es lo que Kepler HIZO, no lo que debería hacer.** Un peldaño existe porque se aplicó en un renglón real. **Sin default, sin respaldo, sin herencia**: donde Kepler nunca vendió un SKU en cierta unidad **no hay fila**, y esa ausencia es información — no un 1.
3. **La identidad es la COMPUERTA.** La migración aborta si `c9 = c56 × c58` cae por debajo del 99%: sin ella no estaríamos reproduciendo una fórmula sino leyendo tres columnas sueltas, y la escalera entera sería una invención.
4. **Lo ambiguo se marca, no se promedia.** 235 de 7,741 peldaños tienen más de un factor para el mismo `(sku, vendida, base)`: salen con `ambiguo = true` y el consumidor decide.
5. **La escalera compone, y está verificado por SKU** — no por promedio: `88045` da `CJA→PAQ 3 × PAQ→PZA 25 = 75 = CJA→PZA`; `97273` da `12 × 12 = 144`; `65109` da `30 × 10 = 300`. ⚠️ **Pero la vista NO publica el compuesto**: de 8 SKUs con los dos caminos, 6 coinciden y 2 no. Componer para publicar pide su propia verificación.

**El veredicto sobre lo que ya se publicaba.** Comparando bien —piezas-por-caja de Kepler, directo o compuesto, contra `v_product_box_factor`—: **356 SKUs, 344 coinciden (96.63%), 12 difieren, y CERO donde publicamos 1 y Kepler vende por caja.** O sea el resolvedor arbitrado ya reproducía bien la medida; lo que fallaba era un consumidor leyendo otra columna.

**Se rechaza:** (a) seguir agregando testigos a la cascada de arbitraje — el problema no era falta de testigos sino no haber leído la fórmula; (b) publicar el peldaño compuesto (2 de 8 contradicen al directo); (c) rellenar los SKUs sin peldaño con un `1` — es la ausencia de evidencia, no evidencia de ausencia; (d) extenderlo a Wincaja — **fuera de alcance por decisión de Edgar (2026-09-12): la verdad absoluta se persigue en Kepler.**

**⚠️ Tres mediciones propias mal construidas en el camino, todas sobre este mismo tema, y vale dejarlas escritas porque el patrón se repite:** (1) *"el resolvedor difiere en 92%"* — se comparó un **escalar contra una escalera**, error de categoría; (2) *"14 SKUs difieren"* — se comparó contra un `mode()` sobre **todos** los peldaños `CJA`, mezclando `CJA→PZA` con `CJA→PAQ`; (3) la comparación correcta da 96.63%. **Antes de publicar una discrepancia, verificar que los dos lados respondan la MISMA pregunta.**

**Hereda:** ADR-055 (el divisor es de PRESENTACIÓN; el dato base no se convierte) · ADR-057 (la unidad se resuelve una vez, con testigo y método — esta ADR le agrega que para Kepler el "testigo" es **su propia aritmética**) · ADR-056 (lo que no se pudo medir se declara; la compuerta de la identidad es su prueba negativa) · ADR-059 (cada ERP se juzga con SU evidencia — acá llevado al extremo: la evidencia de Kepler es Kepler).

**Corrige a ADR-059** en un punto: *"`U-D-8` no es arbitrable y el límite es de la fuente"* vale para el **costo**, no para la **unidad**. Su unidad está declarada al 99.96%.

**Abierto y declarado:** los 235 peldaños ambiguos · los 2 SKUs donde el compuesto contradice al directo · los 12 que difieren de lo publicado · y la decisión de fondo: **si la escalera reemplaza a `c84` en la cascada de `v_product_box_factor`** (impacto medido: 12 SKUs).

Candado `database/tests/test-newdb-kepler-unit-ladder.js` (7 OK / 0 FAIL contra prod). Detalle en [`UNIDADES_DE_MEDIDA.md`](../UNIDADES_DE_MEDIDA.md) §8octies.

---

## ADR-064

**El Calendario de Pagos es un CONSUMIDOR, no una caja de captura: cada obligación nace autorizada en su módulo de origen, y el calendario solo la ASIGNA a un día dentro de una capacidad que Presupuestos fija — nunca la inventa.** (Fase TP — aceptado 2026-09-14)

**Contexto.** Se pidió digitalizar "PROGRAMA PAGOS 2026.xlsx" como un calendario día-por-día (15-sep, 16-sep…) con capacidad diaria, prioridad y preparación operativa. La Fase PP (`FASE_PP_PROGRAMA_PAGOS.md`) ya cubre la mitad **retrospectiva** de este mismo dominio (bitácora de lo ya pagado, `finance.payment_program`, importada del mismo Excel) y su sprint PP.5 ya anotaba, sin construir, la mitad **prospectiva**: "de bitácora a planificador". La Fase TP es esa mitad prospectiva — construida, y absorbe formalmente PP.5.

**Lo medido antes de diseñar (Explore, sin código):** **Presupuestos no existe** como módulo — cero tablas, cero permisos. **Tesorería/Programación de Pagos tampoco existe** como motor de asignación (solo la bitácora PP). **Caja General** existe (`libs/finance/lib/caja`) pero solo para el flujo venta-diaria→depósito, no para pagos salientes. **No existe una entidad "saldo pendiente/vencimiento" de cuentas por pagar** dentro de la plataforma — el aging vive fuera (Kepler 201 / ContPAQi 2120), y `commercial.purchase_orders`/`goods_receipts` (RA.15) trackean UNIDADES y costo pactado, no una obligación de pago con vencimiento negociable. Es decir: **para que el calendario tuviera qué mostrar, hubo que construir el registro de obligaciones en los tres módulos de origen** (Presupuestos, Finanzas, Compras), no solo el calendario.

**Decisión — cuatro piezas separadas, cada una dueña de su verdad:**

1. **Los tres orígenes son schemas/tablas propias, con autorización como columna NOT NULL, nunca inferida:** `budget.expense_obligations` (Presupuestos: gastos autorizados) + `finance.financial_commitments` (Finanzas: deuda — factoraje/interés/amortización) + `commercial.supplier_payment_obligations` (Compras: proveedores de mercancía, opcionalmente ligada a `purchase_orders`/`goods_receipts` de RA.15). Las tres comparten forma (`original_amount`, `reserved_amount`, `paid_amount`, `original_due_date`, `negotiated_date`, `status`, `authorized_by/at`) pero **viven separadas** — igual que Compras/Presupuestos/Finanzas son responsables distintos en el organigrama. El calendario las lee por una vista agregada (`UNION ALL` tipado), nunca las escribe.
2. **La capacidad es de Presupuestos, por fecha, con historial obligatorio:** `budget.daily_capacity` (1 fila por día) + `budget.daily_capacity_history` (quién/cuándo/por qué cambió). Sin fila de capacidad, el día **no tiene** capacidad definida (NULL ≠ 0) y sus pagos no se pueden liberar — la ausencia se declara, no se dibuja como cero (ADR-056).
3. **La reserva de saldo es polimórfica y compone (evita el doble-conteo):** `finance.payment_allocations` (1 fila = 1 pago que el día agenda: fecha, monto, prioridad, y — más tarde — método/banco/caja de ejecución) + `finance.payment_allocation_items` (join N:M contra las obligaciones, con `applied_amount` por documento). Esto da, gratis, los tres requisitos del punto 6 del pedido: un pago cubre varias facturas (N items, 1 allocation), una factura se parcializa en varias fechas (N allocations, mismo `obligation_id`), y el saldo disponible de una obligación siempre es `original_amount − reservado_activo − pagado` — nunca se reserva dos veces porque se sub-consulta contra los items no cancelados de TODAS las fechas, no solo la del día en pantalla.
4. **Ejecutar no libera capacidad, fallar no liquida:** el consumo de capacidad de un día es la suma de `amount_assigned` de sus allocations no-canceladas, **sin importar si ya se ejecutaron** — ejecutar mueve saldo de `reserved` a `paid` en la obligación (mismo total), nunca vuelve a abrir el hueco del día. Un movimiento fallido regresa su reserva al fondo común (puede reprogramarse) pero el pago programado (los $/fecha ya liberados) no se retira solo — hay que reprogramarlo o cancelarlo explícitamente, dejando rastro (`reprogrammed_from_id`).

**Permisos — reuso antes que permiso nuevo (regla del proyecto).** El calendario y los compromisos financieros reusan `FINANCE_PAYMENTS_VER/GESTIONAR` (ya usado por Programa de Pagos, Pagos a proveedor y Cuadre-proveedor — misma familia "Finanzas·pagos"). Se crean solo dos pares nuevos, porque son capacidades genuinamente nuevas sin dueño previo: `PRESUPUESTOS_VER/GESTIONAR` (otorgado al rol legado ya existente `coordinador_presupuestos`, que hoy no tenía ningún permiso de este dominio) y `COMPRAS_OBLIGACIONES_VER/GESTIONAR` (grupo `compras`, mismos roles que ya operan Compras). La "criticidad" de un proveedor (spec: *"no inferir por importe"*) reusa el permiso ya existente `COMPRAS_PROVEEDORES_GESTIONAR` sobre una columna nueva de `catalog.suppliers` (`is_critical`/`critical_reason`) — no se creó tabla ni permiso aparte para un booleano.

**Se rechaza:** (a) que el calendario capture obligaciones sueltas (el pedido lo prohíbe explícitamente: *"no permitas capturar obligaciones independientes"*); (b) modelar capacidad/gasto-autorizado dentro de `finance.*` como si Presupuestos fuera parte de Finanzas — son responsables distintos (§8 del pedido) aunque casi todo su código viva en el mismo lib `libs/finance` por pragmatismo de Nx (no de dominio: los schemas SQL sí están separados); (c) inferir "proveedor crítico" o "gasto crítico" de su importe — es un flag manual con motivo, igual que pidió el usuario; (d) tocar `commercial-replenishment.service.ts` (RA, código vivo de producción) para añadir el flag de criticidad — se aisló en un endpoint nuevo del módulo de obligaciones para no arriesgar ese archivo bajo presión de tiempo.

**Consecuencias:**
- ✅ El triángulo de CxP que PP ya nombraba (Deuda → Programa → Banco) gana su falta real: un motor de **asignación prospectiva**, no solo la bitácora de lo ya hecho.
- ✅ Los tres orígenes son reutilizables fuera del calendario (Presupuestos y compromisos financieros son primitivos nuevos del organigrama, no una pantalla de un solo uso).
- ⚠️ **Declarado, no construido en este corte:** integración con Caja General para la ejecución real (hoy `payment_allocations.cash_register_text` es texto libre, no una cuenta de caja tipada); conciliación banco↔allocation (equivalente a PP.4, para cuando el pago ya salió); importación del histórico del Excel hacia estas tablas (el Excel sigue siendo insumo de PP, no de TP); vínculo automático `purchase_orders`/`goods_receipts` → `supplier_payment_obligations` (hoy la liga es manual/opcional, Compras captura la obligación con o sin OC de por medio).
- 🔄 Reversible: todo aditivo, ninguna tabla existente pierde columnas ni filas.

**Hereda:** ADR-028 (Maat/Finanzas, motor decide) · ADR-056 (lo no medido se declara, nunca cero) · ADR-016 (LLM fuera del camino del dinero — este módulo no tiene LLM en absoluto). Absorbe el sprint **PP.5** de [`FASE_PP_PROGRAMA_PAGOS.md`](FASES/FASE_PP_PROGRAMA_PAGOS.md) (queda marcado ahí como "ver Fase TP").

Plan y schema completo en [`FASE_TP_CALENDARIO_PAGOS.md`](FASES/FASE_TP_CALENDARIO_PAGOS.md).

---

## ADR-065

**El Calendario de Pagos gana control interno real: quien PREPARA un lote no es quien lo AUTORIZA (permiso propio, no de paquete), toda cuenta bancaria de proveedor nace o cambia por una solicitud que otro aprueba, y el folio se genera al autorizar — nunca antes.** (Fase TP.6-TP.8+TP.10 — aceptado 2026-09-15)

**Contexto.** El usuario pidió, sobre el Calendario ya construido (ADR-064): capacidad/día más visible, catálogo de cuentas de pago con adjunto de la solicitud, botón de impresión a Caja General, folio consecutivo al autorizar, leyendas de control interno en el preliminar, comprobación final, y reprogramación de fallidos con motivo — pidiendo explícitamente que se señalaran omisiones antes de construir.

**Investigación previa (sin código) confirmó los patrones a reusar, no inventar:**
- `COMPRAS_ENTRADAS_GESTIONAR` vs `COMPRAS_ENTRADAS_VALIDAR` — único precedente real en todo el repo de dos permisos DISTINTOS para "quien prepara" y "quien autoriza" la misma acción (25 personas tienen el segundo, deliberadamente restringido).
- `commercial.warehouses.is_default` / `price_lists.is_default` — la exclusividad de un flag "favorito" es responsabilidad del *servicio* (`clearDefaultFlag` antes del insert/update), no de un constraint parcial único en DB.
- `finance.proposed_actions` (Maat, ADR-013) — el molde de "solicitud → aprobación → aplicación" con `created_by` ≠ `decided_by` y CERO auto-ejecución.
- Los tres generadores de folio existentes (`order_sequences`, `purchase_doc_sequences`, `expiry_folio_sequences`) claveaban por AÑO, ninguno por fecha exacta — se adapta el mismo `INSERT...ON CONFLICT DO UPDATE...RETURNING`, pero como `payment_calendar_lots` ya es 1 fila/día (`UNIQUE(tenant_id,lot_date)`), el "consecutivo de lote" del folio es hoy siempre `01` — **no se crea una tabla de secuencia para un valor que sólo puede devolver 1**.
- Fase AX (`AnexoVentaService`) usa Puppeteer DIRECTO con un Chromium singleton propio, deliberadamente SIN exponerlo a otros libs (el comentario de AX.4 documenta que ya se descartó una vez un `PdfService` compartido para no crear una arista `commercial→trade`). El barrel de `libs/finance` declara explícito "NO importa commercial" — `PaymentCalendarDocumentService` duplica el mismo patrón de singleton en vez de cruzar esa frontera.
- **No existe** una métrica de cobertura de inventario POR PROVEEDOR, ni un forecast de ingresos/programa de ventas — declarado fuera de alcance de este corte (decisión del usuario), no inventado.

**Decisión — cuatro piezas:**

1. **Permiso nuevo `FINANCE_PAYMENT_CALENDAR_AUTORIZAR`, deliberadamente FUERA de todo `MODULE_GROUP`** (para que no se otorgue "de paquete" a quien ya tiene `FINANCE_PAYMENTS_GESTIONAR`) — se reparte por migración sólo a `gerente_finanzas`/`direccion`/`superadmin`, nunca a `tesoreria`/`finanzas`/`auxiliar_finanzas` (la migración de reparto trae su propio control: avisa si detecta la fuga). Libera el lote (autoriza) Y aprueba/rechaza cambios de cuenta bancaria — un solo "autorizador" para todo el módulo, decisión explícita del usuario.
2. **Catálogo `commercial.supplier_payment_accounts` sin alta directa**: toda fila nace o cambia por `commercial.supplier_payment_account_change_requests` (mismo molde que `proposed_actions`). La cuenta "favorita" es exclusiva **por proveedor** (no por tenant, a diferencia de `warehouses`/`price_lists` que son 1-por-tenant) — mismo patrón `clearDefaultFlag`, scope distinto.
3. **El orden de pago (`priority_rank`) pasa de sugerencia opcional a control real**: `suggestPriorityOrder` propone (compromiso financiero → crítico → resto, ya diseñado en ADR-064 §4), Tesorería ajusta, y `releaseLot` ahora EXIGE que todo pago pendiente tenga orden antes de autorizar — es la base del folio (`<folio del lote>-<orden de 2 dígitos>`) y de "dónde cortar" si el presupuesto no alcanza.
4. **El folio se genera SOLO al autorizar** (`releaseLot`), nunca al crear el borrador — el "preliminar" que se imprime para autorización puede no tener folio todavía (lo dice el propio PDF). Una vez autorizado, un segundo documento ("Instrucción de Ejecución — Caja General") queda disponible, con las leyendas de control interno que pidió el usuario.

**Se rechaza:** (a) una tabla de secuencia para el consecutivo de lote — siempre devolvería 1 mientras exista `UNIQUE(tenant_id,lot_date)`; (b) permitir alta directa de cuenta bancaria "porque es la primera" — la primera cuenta de un proveedor es tan sensible como cambiarla (vector de fraude clásico); (c) cruzar `libs/finance → @megadulces/commercial` para reusar el Chromium de Fase AX — la frontera ya estaba declarada y AX mismo rechazó ese cruce antes; (d) construir cobertura de inventario por proveedor o forecast de ingresos en este corte — declarado, no inventado.

**Consecuencias:**
- ✅ Primer precedente de separación de funciones real (más allá de VER/GESTIONAR) fuera del módulo de recepción de mercancía.
- ✅ El folio y el orden de pago quedan ligados por construcción (uno deriva del otro), no son dos campos que puedan desincronizarse.
- ⚠️ **Declarado, no construido en este corte:** comprobación final (evidencia de ejecución — TP.9, decisión explícita del usuario de dejarlo para después), integración real con un catálogo de cajas de Caja General (`cash_register_text` sigue siendo texto libre).
- 🔄 Reversible: todo aditivo (nuevas tablas/columnas/permiso), ninguna tabla existente pierde datos.

**Hereda:** ADR-064 (el calendario es consumidor, nunca captura obligaciones sueltas) · ADR-013 (HITL: el motor propone, el humano aprueba, nunca se auto-ejecuta) · ADR-056 (lo no construido se declara).

Plan y detalle en [`FASE_TP_CALENDARIO_PAGOS.md`](FASES/FASE_TP_CALENDARIO_PAGOS.md).

---

## ADR-066

**El presupuesto es DATO PROPIO (la meta autorizada); el "real" con que se compara es DATO DERIVADO del ODS (vista, cero importers). El motor de egresos de 5 estados ABSORBE el `budget.expense_obligations` de 2 buckets que la Fase TP dejó, sin romper al Calendario de Pagos que ya lo consume.** (Fase PU — propuesto 2026-09-17)

**Contexto.** Dirección entregó una spec de negocio (`Modulo_Presupuestos_ERP_Mega_Dulces.md`) para convertir Presupuestos en un motor de planeación y control (autorizar → reservar → comprometer → ejercer → pagar → conciliar, con presupuesto vs real, flujo de efectivo y campañas). La spec declaró explícitamente que **no** inspeccionó el código. La revisión técnica sí lo hizo: el módulo `budget.*` **existe y funciona**, pero se construyó en la Fase TP (ADR-064) como *alimentador* del Calendario de Pagos — cubre ≈5 % de la spec.

**Lo medido antes de diseñar (verificado en código):**
- `budget.expense_obligations` tiene **2 buckets** (`reserved_amount`, `paid_amount`) y su consumidor calcula `available = original − reserved − paid` (`budget-expense-obligations.service.ts:33`) — **resta el pagado del disponible**, justo lo que la spec §8.1 prohíbe. No hay `vigente`, `compromiso` ni `ejercido` distinto del pagado. Los 5 estados son **net-new**.
- El Calendario de Pagos (TP) ya **escribe** `reserved_amount`/`paid_amount` vía su motor de asignación (`payment_calendar_lots`/`allocations`/`allocation_items`). La tabla no es libre: cualquier corte debe **preservar esos saldos**.
- El "real" ya vive en el ODS y se lee por vista, nunca por copia: ventas `analytics.mv_kepler_sales_daily`, costo/margen `analytics.sales_daily.cost` (con salvedad ADR-059), gasto GX/`analytics.expense_doc_chain`, bancos `finance.bank_movements` (CB), cartera vista sobre `kepler_ods.kdue` (CXC), pagos `analytics.erp_supplier_payments` (CC).

**Decisión — cuatro piezas:**

1. **Plan vs Real como frontera de datos dura.** El presupuesto/meta/partida autorizada es **tabla propia** (dato HITL legítimo, como OCR/feedback). El real es **vista derivada del ODS** — **cero importers para el lado real** (regla de más peso del proyecto). Esto responde de antemano la decisión §16.7 de la spec.
2. **Absorber, no reemplazar (fork TP = Opción A).** El nuevo ledger de 5 estados **es** `budget.expense_obligations` extendido (columnas/movimientos de `vigente`/`compromiso`/`ejercido`); `reserved_amount`/`paid_amount` quedan como **proyección mantenida por el motor** para que TP siga leyendo su `available_amount` sin cambiar. Una sola verdad del "gasto autorizado".
3. **El motor decide el saldo; el humano autoriza; el LLM fuera del dinero** (hereda ADR-016/064): `disponible = vigente − reservas − compromisos − ejercido`, pagado por separado; cada transición **sustituye** el saldo anterior (no suma dos veces); validación atómica anti-sobregiro; idempotencia por (evento, documento).
4. **Implementación por CAPAS entregables**, no por "Etapa 1 = medio sistema": Capa 0 (reconciliación + este ADR + diagnóstico, sin código de producto) → Capa 1 (motor de egresos, MVP, reproduce §8.2) → Capa 2 (presupuesto vs real, vistas ODS) → Capa 3 (flujo de efectivo + abastecimiento) → Capa 4 (escenarios/versiones/import + Marketing + "Tu trabajo").

**Se rechaza:** (a) tratar el "real" con importers o copias — viola la regla del ODS; (b) reemplazar la tabla de TP y re-cablear su motor de asignación bajo presión (Opción B) — mayor superficie sobre código vivo; (c) multi-moneda/tipo de cambio en el beta — Mega Dulces opera MXN, es YAGNI (se difiere, no se niega el principio de separar neto e impuestos); (d) meter versiones/escenarios/metas-de-ventas/campañas en el MVP — la spec §15 los mezclaba; se mueven a capas posteriores.

**Consecuencias:**
- ✅ El Calendario de Pagos (TP) sigue funcionando sin cambios mientras el presupuesto de egresos gana su ledger real.
- ✅ El "presupuesto vs real" se apoya en las vistas del ODS que otras fases ya construyeron — nada que re-materializar.
- ⚠️ **Declarado, no construido aún:** todo salvo Capa 0. Las fuentes reales son *candidatas* — se verifican contra un hecho independiente antes de cablearlas (no adivinar). El costo/margen arrastra la salvedad de ADR-051/059 (el fact mezcla fuentes).
- 🔄 Reversible: la absorción es aditiva (columnas + tabla de movimientos), no borra columnas ni filas de `budget.expense_obligations`.

**Hereda:** ADR-064 (el calendario es consumidor) · ADR-016 (motor decide, LLM fuera del dinero) · ADR-056 (lo no medido se declara, nunca cero) · ADR-059 (el real se arbitra; salvedad de costo). Reconcilia el `budget.*` de la Fase TP.

Plan y detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md).

---

## ADR-067

**El tramo de almacén es un EJE PARALELO al pedido, no 33 estados del pedido** (Fase SU)

**Fecha:** 2026-09-17 · **Estado:** ⏳ Propuesto

**Contexto:** el documento `Flujo_Integral_Pedidos_Preventa_Mega_Dulces.md` v1.0 pide un flujo digital completo de preventa (pedido → ola → surtido → desconsolidación → chequeo → facturación → embarque → entrega → liquidación → caja) y propone una máquina de **22 estados principales + 11 extraordinarios** sobre el pedido, más 18 etapas de implementación.

**Lo medido antes de decidir:** entre **10 y 12 de las 18 etapas ya están en producción** — pedido maestro (`commercial.orders` + `order_status_history`, folio `PD-`), interfaz del vendedor (`/vendor/take-order`), CFDI (FE.5 por `INVOICE_ISSUER_PORT`), embarques y custodia (Fase J/LM), liquidación con **arqueo ciego** (`commercial-rider-liquidation`), corte de caja (`libs/finance/lib/caja`), traspasos (Fase RA), inteligencia y copiloto (Thot, ADR-018, + `commercial-recommendations`). Lo genuinamente ausente son las etapas 3–8 y 20: pool, olas, consolidación, surtidor, excepciones, desconsolidación y chequeo. ⛔ Y **`commercial.warehouse_bins` = 0 filas / `stock_lot_locations` = 0**, con backend (`put-away`, `pick-suggestion`) y UI ya construidos desde la mig `20260817140000`: el beneficio central prometido ("disminuir recorridos") depende de un dato que nadie capturó.

**Decisión:**
1. El pedido **no cambia de identidad**: `commercial.orders` y el folio `PD-` siguen siendo el pedido maestro. No se crea `PV-`.
2. El avance físico vive en un **eje de fulfillment propio** (`pool → asignado_ola → en_surtido → surtido → desconsolidado → checado → listo_embarque`) que referencia al pedido.
3. Las "excepciones" del documento (faltante, agotado, diferencia, sustitución pendiente…) **no son estados**: son filas de una tabla de excepciones, porque varias coexisten sobre el mismo pedido.
4. Toda cantidad mostrada al surtidor lleva **unidad visible**, resuelta por `analytics.v_unit_truth` (ADR-057). Lo no resoluble se declara, no se redondea.
5. La recuperación de agotados y las sustituciones (§16, §18) se resuelven con **Thot + Fase RA**, no con un motor nuevo.

**Se rechaza:** (a) ampliar `commercial.orders.status` a 33 valores — el CHECK vivo tiene 5 y de él cuelga todo el flujo comercial (portal, vendedor, telemarketing, tienda, bot); además mezcla dos preguntas distintas (*¿el cliente se comprometió?* vs *¿dónde va la mercancía?*), y un CASE que mezcla dos preguntas le miente a una (ADR-057); (b) tomar el documento como backlog literal — reconstruiría medio sistema; (c) mover la facturación a la cajera sin decidirlo explícitamente (hoy el CFDI sale al fulfillar, FE.5); (d) reusar `commercial-receiving` para el chequeo de salida — es recepción de proveedor, comparte forma pero no dominio.

**Consecuencias:**
- ✅ El flujo comercial actual no se toca: la fase es aditiva.
- ⛔ **SU.0 (rotular y capturar ubicaciones + medir la línea base de hoy) es el camino crítico y NO es trabajo de software.** Sin la línea base, el §47 del documento ("criterio de éxito") es indemostrable: pide bajar tiempos y errores y no existe el número contra el cual comparar.
- ✅ **RESUELTO 2026-09-17 — el sistema NO aparta.** Decisión de Edgar. La preventa sigue sin reservar stock. La regla de distribución del §15 deja de aplicarse sobre una promesa y pasa a aplicarse sobre un **hecho**: se reparte lo que el surtidor **efectivamente levantó**, en la desconsolidación, no una reserva previa. Abarata SU.8 (sin expiración, sin liberar al cancelar/reabrir) y evita el peor escenario: apartar sobre `commercial.stock`, que **no es el SoR** (la existencia manda desde `analytics.v_erp_stock_on_hand`). **Costo aceptado:** dos olas pueden pedir lo mismo y la segunda encontrarlo agotado — eso no se previene, se resuelve por excepción (SU.5) + recuperación (Thot/RA). Corolario: la existencia mostrada al armar la ola es **informativa y la pantalla debe decirlo**.
- ⚠️ §30 ("alimentar Contabilidad") choca con **ADR-040**: ContPAQi es SoR contable y la plataforma lee, jamás escribe directo. Se redacta como "genera el asiento y lo entrega".
- ⚠️ **El granel queda declarado**: 232 SKUs en KG no entran en `escanear → contar → confirmar`; o se capturan por peso o salen de las olas.

**Hereda:** ADR-055 y ADR-057 (la unidad se resuelve una vez, con testigo — $866,805 de sobre-pedido ya pagados por un divisor equivocado) · ADR-016/018 (el motor decide, el LLM fuera del camino del dinero — a lo que el propio documento llega por su cuenta en §31/§33) · ADR-056 (lo que no se puede medir se declara; un gate sin prueba negativa es una intención) · ADR-040 (ContPAQi es SoR contable).

Plan y detalle en [`FASE_SU_SURTIDO_POR_OLAS.md`](FASES/FASE_SU_SURTIDO_POR_OLAS.md).

---

## ADR-068

**La meta de ventas vive en Presupuestos al grano del Excel (entidad × periodo 13×4) y es la ÚNICA verdad forward; el real es una VISTA sobre el sell-out diario rolado por el calendario, nunca `mv_sellout_monthly`.** (Fase PV — propuesto 2026-09-17)

**Contexto.** El usuario entregó el workbook manual `indicadores 2018 - VENTAS.csv` con el que hoy arman y siguen las ventas, y pidió tomar su **ESTRUCTURA** (no sus datos 2010-2018) como molde para armar los presupuestos de venta **forward** dentro de Presupuestos, automatizando la comparación contra el real. Hasta ahora Presupuestos comparaba a un solo número tenant×periodo; el Excel exige entidad (sucursal/canal/ruta) × calendario 13×4 × meta, con crecimiento (CREC=YoY) y participación (PART=mezcla).

**Lo medido (de la estructura del Excel y del código):**
- El calendario 13×4 se leyó **de la propia hoja**: 52 semanas → 13 periodos de 4 semanas → **Q1=P1-3, Q2=P4-6, Q3=P7-9, Q4=P10-12, QF=P13** (verificado con los números: `QF == P13` al peso; Q4 **no** incluye P13). No existía tal calendario en la BD (los `periodo 1..14` eran de contabilidad ContPAQi; `commission_periods` son quincenas).
- El universo real de entidades (`mv_sellout_monthly`): **23 hojas** — mostrador×6, credito×6, preventa×5, ruta×6 (RUTA-21..28). Las sucursales de HOY (01=P.Hidalgo … 06=Canindo) **no** son las del Excel 2018 (Morelia Abastos/Madero) → el molde es forward: estructura del Excel, entidades vivas de la BD.
- `commercial.sales_targets` (BI.9) ya guarda metas pero es **mensual y gruesa** (total/branch/channel/route × YYYY-MM) — grano distinto (no channel×warehouse, no periodo 13×4).

**Decisión — cuatro piezas:**
1. **El calendario 13×4 es una dimensión de tiempo pura** (`analytics.v_retail_calendar`, vista sobre `generate_series`, sin tenant/RLS, cero importer). Ancla declarada y confirmable (semana lun-dom, S01=primer lunes on/after 1-ene, fiscal_year=año calendario, bordes clampados a S01/S52).
2. **El real se rola desde el DIARIO** (`analytics.v_sellout_daily`, universo ÚNICO del sell-out) por el calendario, **nunca desde `mv_sellout_monthly`**: un periodo de 4 semanas no alinea a mes calendario (choque de grano). CREC (YoY) y PART (participación) se computan sobre ese mismo real canónico — el MISMO dato que `explainChange`/`salesQuery`, sólo bucketeado a periodo — **no es una segunda fuente ni una reimplementación**.
3. **La meta es dato propio** (`budget.sales_plan_lines`, entidad × periodo 13×4, method historico_ajustado/manual). Es la **única verdad forward de la meta de ventas**. `commercial.sales_targets` **no se duplica ni se migra**: queda para el "vs objetivo" mensual del sub-módulo Análisis; la dirección es proyectar sales_targets DESDE el plan (una sola verdad), no al revés.
4. **"Partida ingreso" se honra como PRESENTACIÓN, no como copia:** la meta se muestra como la sección de ingresos del ejercicio sacada de `sales_plan_lines`; **no** se crea una fila espejo en `budget_lines` (evita drift / dos verdades).

**Se rechaza:** (a) rolar el real desde `mv_sellout_monthly` (mensual) a periodos de 4 semanas — grano incompatible; (b) reproducir el histórico 2010-2018 del Excel — la data viva arranca ~fin 2025, es forward; (c) importar el Excel o materializar el real — viola la regla del ODS; (d) reimplementar YoY/share en finanzas — se deriva del universo canónico del sell-out; (e) duplicar la meta en `budget_lines` y en `sales_targets` — una sola verdad.

**Consecuencias:**
- ✅ Se puede armar un presupuesto de ventas del próximo ejercicio con la estructura del Excel y comparar meta vs real + CREC + PART automáticamente, reemplazando el Excel de aquí en adelante.
- ⚠️ **«Sin datos» ≠ cero:** sin real → celda NULL (no 0); sin base histórica → no se genera meta (se captura a mano). Frescura declarada (`data_as_of`).
- ⚠️ **Declarado, no construido:** el vecinal se presupuesta a grano sucursal×preventa (no ruta vecinal individual); la proyección plan→`sales_targets` para unificar el "vs objetivo" del Análisis; el ancla de semana es confirmable con negocio.
- 🔄 Reversible: todo es aditivo (2 vistas + 1 tabla nueva + 2 servicios); no toca `commercial.sales_targets` ni el flujo comercial.

**Hereda:** ADR-066 (plan=dato propio / real=vista ODS; hijo de la Fase PU) · ADR-059 (el real se arbitra desde el universo único del sell-out) · ADR-056 (lo no medido se declara, nunca cero) · regla del ODS (cero importers para el real).

Plan y detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md) (Fase PV, hijo de PU).

---

## ADR-069

**El presupuesto de ventas se PROPONE solo desde la historia (crecimiento + relleno híbrido); el humano solo ajusta, y la calidad de la propuesta RAMPA con la historia — lo que se declara, no se esconde.** (Fase PVA — propuesto 2026-09-18)

**Contexto.** Sobre la Fase PV (ADR-068), Dirección pidió **automatizar todo el proceso** "bajo los dos parámetros" — **CREC (crecimiento)** y **PART (participación)**, los dos indicadores explícitos del workbook — y dejar al humano **solo** las variables que no tenemos o que cambian año a año. PV ya tenía el esqueleto pero su "automático" era `meta = real_año_anterior × (1 + un_solo_growth_global)` con el humano tecleando el crecimiento y las celdas sin base en blanco.

**Respuestas del usuario que fijan el diseño:** el crecimiento lo **propone el sistema** (el humano ajusta) · relleno **híbrido** (base×crec donde hay real; PART+estacionalidad donde no) · alcance = armado **+ tablero de indicadores** · variables externas **"ninguna en teoría"**.

**Decisión — cinco piezas:**
1. **El crecimiento se PROPONE, no se teclea.** `proposeGrowth` calcula el YoY del par de años más reciente por canal, sobre **periodos apareados** (comparables). El humano lo ve y ajusta; se persiste en `budget.sales_plan_settings` (una fila por ejercicio, la única perilla). Escalera de fallback **canal → global → default**.
2. **Guard de rampa (medido, no teórico).** Un YoY con `< MIN_PAIRED_PERIODS` (=4) periodos apareados **no es confiable** y cae a default — la data viva arranca ~fin 2025, y sin el guard un año anterior parcial proponía **+2951 %** (medido en el smoke). La confiabilidad se **declara** (basis + periodos que la respaldan).
3. **Relleno híbrido de las 299 celdas.** Base real → `base×(1+crec[canal])` (`historico_ajustado`); sin base pero con historia anual → `anual_proyectado × estacionalidad` (`estacional`, índice estacional jerárquico entidad→canal→global con shrinkage, suma 1 por entidad-año); **sin ninguna señal → no se crea fila y se declara en la cobertura** («sin datos» ≠ cero). Nunca pisa `manual`.
4. **Cero variables externas por diseño.** El usuario dijo "ninguna en teoría" → no se construye superficie de captura de rutas/sucursales nuevas, precio, clientes; el **override manual por celda** (ya existía, `method='manual'`) es la única válvula de escape. Se evita la complejidad de modelar rampas/aperturas que el dato no puede anticipar.
5. **El tablero de indicadores reemplaza el seguimiento del Excel.** `BudgetSalesIndicatorsService` publica CREC/PART por compañía/canal/entidad × año (histórico) + meta-vs-real — los bloques de consolidación del workbook — todo derivado del `v_sellout_daily`, sin recalcular ni copiar.

**Se rechaza:** (a) que el humano teclee el crecimiento como input primario (el sistema lo propone; ajustar es la excepción); (b) proponer un YoY sobre pocos periodos apareados (el guard lo frena — un número absurdo es peor que un default honesto); (c) inventar metas donde no hay señal (se declara la cobertura); (d) construir captura de variables externas que el usuario no quiere; (e) recalcular CREC/PART como segunda fuente (se derivan del universo único del sell-out).

**Consecuencias:**
- ✅ Un humano abre el ejercicio, «Propone plan del año», ajusta el crecimiento si quiere, y el tablero se mantiene solo — reemplaza el Excel de punta a punta.
- ⚠️ **La calidad de la propuesta RAMPA con la historia:** año 1 (año anterior parcial) → casi todo cae a default/estacional-parcial y el humano ajusta más; a medida que se acumulan años, el YoY apareado y la estacionalidad ganan cobertura y el ajuste tiende a cero. **La cobertura va SIEMPRE en pantalla** (cuántas celdas de base real vs estacional vs sin señal).
- ⚠️ **Declarado, no construido:** variables externas (por decisión); proyección plan→`commercial.sales_targets`; ancla de semana confirmable (de ADR-068).
- 🔄 Reversible/aditivo: 1 tabla (`sales_plan_settings`) + ampliar un CHECK (`estacional`) + 1 servicio de indicadores + métodos nuevos; no toca el flujo comercial ni `sales_targets`.

**Hereda:** ADR-068 (meta al grano del Excel, real = vista sobre el sell-out) · ADR-056 (lo no medido se declara, nunca cero; un gate sin prueba negativa es una intención — el guard de rampa se probó rompiéndolo) · ADR-016 (el motor decide/propone, el humano aprueba, el LLM fuera del dinero) · regla del ODS.

Plan y detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md) (Fase PVA).

---

## ADR-070

**La plataforma pasa a ser la FUENTE PRINCIPAL del efectivo; cada movimiento nace ligado a un concepto de Kepler, y el autorrelleno PROPONE con procedencia — lo que no puede proponer lo deja vacío, nunca lo inventa.** (Fase CG — propuesto 2026-09-18)

**Contexto.** El efectivo de la empresa se captura hoy en `Control`, una aplicación Access de 2014 (`v3.4 21/08/14`) que se monta sobre `BDatos.mdb` (Kepler Dulcería) y Wincaja. **Medido 2026-09-18 en la sucursal 20: 116,480 movimientos, $1,302M, capturado ese mismo día** — no es legado, es el libro vivo. De nuestro lado ya existía el espejo de lectura (CG.0–CG.7: `analytics.caja_general_*` + `/finanzas/caja` con 7 pestañas que ya triangulan `.mdb` vs workbook vs Kepler), **pero la fase nunca tuvo documento, tracker ni ADR**.

**Lo que la medición encontró, y que ningún reporte arregla porque nace al teclear:** el folio se calcula `DMax("IdDocto")+1` en el cliente, sin bloqueo, con 5 capturistas sobre el mismo `.mdb` → **34 folios repetidos**; **2,387 movimientos de 2026 (19.5 %) sin concepto, por $71,958,648 = 46.7 % del dinero del año**; 1,625 movimientos de un usuario genérico `Auxiliar`; el permiso de Bancos lee `NivelVen` (typo vivo desde ~2014); y el catálogo de 122 cuentas **funde concepto y sucursal en una sola dimensión** (`1009 Matriz Viaticos` vs `10009 PHidalgo Viaticos`), con `AcumulaACta` medido falso.

**Decisión — cuatro piezas:**
1. **La plataforma es el sistema de registro del efectivo** (camino C: migrar y cortar, patrón Fase CV/ADR-058), no un espejo. Se **prohíbe la captura en paralelo**: dos pantallas escribiendo son dos folios y dos saldos. Los tres defectos caros mueren **por construcción** — folio atómico (`commercial.order_sequences`), `glosa NOT NULL`, `created_by` = `user_id` del JWT.
2. **Cada movimiento nace con el par contable de Kepler** (`kepler_cuenta`, `kepler_concepto`) **NOT NULL**, validado contra catálogo vigente y con snapshot del nombre. La jerarquía de Kepler son **tres** niveles (mayor `kdc126` → subcuenta → **concepto `kdc.c20` sobre `kdco(c3,c1)`**, decodificados en GX.5). Con eso el efectivo queda en el mismo lenguaje que `analytics.expense_entries` y la balanza, y la conciliación deja de cuadrar sólo por monto/fecha y cuadra **por cuenta contra la póliza**. `Doctos` ya traía el gancho (`ConceptoD`) y **está 99.3 % en cero o vacío**: el vínculo cierra un hueco de 18 años, no agrega una función.
3. **Cero importers: el concepto se DERIVA del ODS.** `kdco`/`kdc3`/`kdc2*` ya viajan por el carril hash (`ops/vl/docker-compose.yml`) **y ningún consumidor los lee** → vista `analytics.v_kepler_conceptos` con el molde FKJ (`security_invoker`, filtro de tenant **dentro** de la vista, gate de costo medido). Del lado de la cuenta ya está: `finance.kepler_accounts` es vista viva. Y mientras Access capture, `BDatos.mdb` entra por **el carril de réplica de Fase WR** (`access-adapter.js`), retirando `import-caja-general.js`.
4. **El autorrelleno propone por NIVELES DE CERTEZA, con procedencia.** Contexto (certeza) → **ligar el documento que ya existe** (`fiscal.cfdis` 167,135 · `erp_collections` 23,771 · `erp_supplier_payments` 4,010 · `bank_movements`) → **aprendido de lo que contabilidad ya posteó** (`expense_entries`, con soporte `n`/% visible, molde `caja_bank_crosswalk.match_count`) → reglas editables en DB (calcado de `bank_classify_rules`, CB.6) → OCR (`extractRemision`, Fase CC).

**Se rechaza:** (a) capturar en los dos lados; (b) un importer nuevo o copiar `kdco` a una tabla; (c) inventar un catálogo de conceptos propio — Kepler ya tiene el suyo y es el que usa contabilidad, inventar otro es crear una segunda verdad; (d) editar el catálogo de 122 cuentas de Control (es el sistema de otro: se **deriva**); (e) usar `acumula_a` como jerarquía (medido falso); (f) reusar `Doctos.ConceptoD` (99.3 % vacío, su catálogo tiene 2 filas basura); (g) **autorrellenar en silencio** — ver abajo.

**Consecuencias:**
- ✅ El efectivo pasa a tener folio único, glosa obligatoria, autor real y **cuenta+concepto contable desde el origen**.
- ⛔ **Un autorrelleno equivocado es PEOR que un campo vacío**, porque se acepta sin mirarlo. Por eso: nada se guarda sin que un humano lo vea (ADR-016); cada campo declara **de dónde salió y con qué confianza** (contrato de procedencia, VP.2.1); **soporte bajo o empate → no propone**, deja vacío con motivo (ADR-056); se **mide la tasa de corrección** y una regla que se corrige seguido **se suprime sola** (`precision_score`, MAAT.2/Horus L2); y la captura manual nunca desaparece. Sin estas cinco, cambiamos $71.96M *sin* concepto por $71.96M *mal clasificados*, que es peor porque parece sano.
- ⚠️ **El criterio de aceptación de la pantalla NO es que pasen los tests:** un capturista real debe registrar un gasto típico **en menos tiempo que en Access**. Krmn mete 6,981 movimientos al año; si se vuelve más lento, el sub-módulo fracasa aunque el dato sea perfecto.
- ⚠️ **Declarado, no medido:** la frescura del espejo **en prod** (este entorno no tiene credencial de prod); y que `kepler_ods.kdco` **tenga filas** — está configurado en el carril pero nunca se comprobó que aterrice, porque nadie lo lee. **Configurado ≠ poblado.**
- ⚠️ **El carril que alimenta `/finanzas/caja` hoy está MUDO**: `import-caja-general.js` no está en `ops/vl/crontab.feeds`, ni en `run-prod-feeds.js`, ni llama a `cron-heartbeat` — el modo de falla exacto de ADR-053. Y como necesita `Z:` + Jet 32-bit, **no puede correr en `md`**: sigue en `.249` junto a Wincaja hasta VL.5, declarado con dueño.
- ⚠️ **El historial 2008-2025 (104,227 movimientos) no tiene concepto y no se le puede inventar** — entra marcado `legacy_sin_concepto`.
- 🔄 Aditivo y reversible hasta el corte: Access queda intacto, y sólo se apagan los menús `Flujo` y `Bancos` de `Control` (los otros 5 módulos siguen).

**Hereda:** ADR-058 (migrar, verificar en vivo, cortar — Fase CV) · ADR-016 (el motor propone, el humano aprueba, el LLM fuera del dinero) · ADR-056 (lo no medido se declara, nunca cero; un gate sin prueba negativa es una intención) · ADR-053 (el latido mide entrega) · ADR-033 (reglas en DB, no hardcodeadas) · la regla del ODS (derivar, no copiar).

Plan, medición y las 6 decisiones abiertas en [`FASE_CG_CAJA_GENERAL.md`](FASES/FASE_CG_CAJA_GENERAL.md).

---

## ADR-071

**El presupuesto de ventas mantiene el SELL-OUT como real; la conciliación con la facturación contable (cta 401) queda DOCUMENTADA, no aplicada. El workbook histórico se descarta.** (Fase PVR — propuesto 2026-09-18)

**Contexto.** Se evaluó mejorar la base histórica del motor (Fase PVA) con el workbook `INDICADORES 21-...-26 - HISTORIAL DE VENTAS` (2018-2026) y/o cambiar el «real» del presupuesto a la facturación contable. Se **midió** antes de decidir:
- El workbook **no reconcilia**: su TLMKT (telemarketing/mayoreo) infla PH(01) y Canindo(06) **3-22×** vs Kepler; y **ninguna fuente Kepler/ODS llega a 2018** (v_sellout_daily, mv_kepler, sales_daily y la balanza `ledger_monthly` arrancan en 2025-01) → no hay contra qué reconciliar los años previos.
- La familia-4 contable ($525M/2026) es **70% FLETES** (`401-002` $368M, no es venta de producto). La venta de producto real en cta 401 (PISO/MAYOREO/VECINAL/RD) ≈ **$150M**.
- El **sell-out ≈ facturación de producto** dentro de banda estable para **mostrador/credito/ruta (~118-138%)** — el sell-out es el neto/parcial del bruto facturado. **Preventa NO reconcilia**: el vecinal en `401-003` es un asiento **lumpy de jul-ago 2026** (~$17M en 2 meses, ~$0 antes), no un flujo parejo.

**Decisión:**
1. **El real del presupuesto de ventas sigue siendo el SELL-OUT** (`analytics.v_sellout_daily`) — diario, por canal×sucursal, listo para el calendario 13×4. No se cambia la medida.
2. **La conciliación sell-out ↔ facturación (cta 401 producto, sin fletes) se DOCUMENTA, no se aplica:** vista `analytics.v_sellout_vs_facturacion` (canal×mes, con Δ, ratio y `status`) + reporte en `/presupuesto` (pestaña «Conciliación»). Es transparencia; **no reescala ni ajusta** ninguna cifra.
3. Reconcilia a grano **ANUAL** (mostrador/credito/ruta ~1.3×); el mensual es **lumpy** por la irregularidad de los asientos contables y se declara; **preventa se declara como anomalía**.
4. **El workbook histórico se descarta** (no reconcilia; ninguna fuente Kepler pre-2025). La rampa de la propuesta se acepta: mejora conforme el ODS acumula años.

**Se rechaza:** (a) cambiar el real a cta 401 — es mensual (choca con el 13×4 diario), `401-003` mezcla MAYOREO/VECINAL, y sin canal×fecha; (b) cargar el workbook como snapshot histórico — no reconcilia y su atribución de mayoreo es propia; (c) aplicar un factor de reescala sell-out→facturación — varía por canal y por mes, y preventa está roto; (d) mezclar niveles absolutos workbook/ODS (acantilado falso 2024→2025).

**Consecuencias:**
- ✅ El puente ~1.3× y las anomalías (preventa, fletes) quedan **visibles y declarados**, no ocultos — responde a «los números no cuadran» sin cambiar la medida.
- ✅ Cero importer; todo deriva del ODS/balanza. El **flete** ($368M en 401-002) queda **fuera** (no es venta de producto).
- ⚠️ Declarado: la conciliación es anual (mensual lumpy); preventa anómalo; el sell-out es ~72% del bruto facturado para 3 canales (diferencia neto/cobertura, no corregida).

**Hereda:** ADR-068/069 (Presupuesto de Ventas / automatización) · ADR-059 (el real se arbitra; lo no arbitrable se declara) · ADR-056 (lo no medido se declara, nunca cero) · la regla del ODS (derivar, no copiar; snapshot sólo si reconcilia y verifica — acá NO reconcilió).

Detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md) (Fase PVR).

## ADR-072

**La meta del plan de ventas (entidad × periodo 13×4) se PROYECTA a metas mensuales en `commercial.sales_targets` para unificar el «vs objetivo» del sub-módulo Análisis. El plan es la única verdad; los targets mensuales son un artefacto DERIVADO idempotente.** (Fase PVT — propuesto 2026-09-18)

**Contexto.** El sub-módulo Análisis (Command Center comercial) ya renderiza un «vs objetivo» mensual leyendo `commercial.sales_targets` (scope total/branch, capturados HITL vía `upsertSelloutTarget`). El Presupuesto de Ventas produce la meta al grano ENTIDAD × PERIODO 13×4 (`budget.sales_plan_lines`). Sin puente, la meta del presupuesto y el objetivo de Análisis viven separados y divergen — el humano tendría que recapturar. El pedido del ejercicio es lo contrario: «casi nada se llena desde acá».

**Decisión:**
1. `projectToSalesTargets(budgetId)` reparte cada `meta_amount` de periodo a **meses calendario proporcional a los DÍAS** de ese periodo en cada mes, vía `analytics.v_retail_calendar` (cuyo `fiscal_year` = año calendario → cada periodo cae íntegro en el año, sin sangrado entre años).
2. Escribe las **4 escalas** del contrato de `sales_targets` con su `scope_key`: `total`→`''`, `channel`→canal canónico, `branch`→`warehouse_code` 01-06 (entidades de plaza), `route`→`route_code` NN (entidades `RUTA-NN`). Análisis hoy pinta total+branch; channel/route quedan escritos para su UI futura.
3. **Upsert idempotente** en la natural key `(tenant_id, scope, scope_key, year_month)`. Endpoint `POST finance/budget/budgets/:id/sales-plan/project-targets` (`PRESUPUESTOS_GESTIONAR`) + botón «Proyectar a Análisis» en `/presupuesto`.
4. Una vez proyectado, `sales_targets` del ejercicio es un **derivado del plan**: el humano ajusta en el PLAN (sales_plan_lines), no en los targets — coherente con «sistema propone, humano ajusta» (ADR-069).

**Se rechaza:** (a) borrar en bloque los targets del año antes de reinsertar (barrería una meta capturada a mano en un (scope,mes) que el plan no toca) → **upsert-only**; (b) duplicar la meta en `commercial.*` como tabla nueva (regla del ODS: derivar, no copiar; acá el destino ya existe y es el que Análisis lee); (c) proyectar sólo total (branch/channel/route también se derivan del mismo reparto, gratis).

**Consecuencias:**
- ✅ El «vs objetivo» de Análisis sale del plan de Presupuestos sin recaptura. Idempotente (re-proyectar pisa lo proyectado).
- ✅ Conservación verificada DB-direct: Σ meses del scope `total` == Σ metas del plan (±centavos por redondeo por bucket).
- ⚠️ Declarado: si una entidad se retira **por completo** del plan, su target de ruta/branch de meses previos puede quedar **obsoleto** (upsert-only no lo borra) — caso raro; el resto se recomputa a la baja y se pisa.

**Hereda:** ADR-068/069 (Presupuesto de Ventas / automatización) · el contrato de `commercial.sales_targets` (upsert por natural key) · la regla del ODS (derivar, no materializar un segundo).

Detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md) (Fase PVT).

## ADR-073

**El presupuesto de GASTOS se AUTO-PROPONE desde los egresos de Kepler (`analytics.expense_entries`), al grano de CUENTA MAYOR × mes. El sistema propone (base histórica × crecimiento + relleno por recurrencia); el humano ajusta. «Sin datos» ≠ cero.** (Fase PVG — propuesto 2026-09-18)

**Contexto.** El pedido del ejercicio: «también se menciona el área de gastos… nosotros ya obtenemos esa información de Kepler (/finanzas/egresos)… casi nada se debe llenar desde acá, es un proceso casi 100% automatizado». Hasta hoy el gasto sólo se capturaba a mano (`BudgetLinesService.createLine`, una partida a la vez). El fact de egresos ya existe: `analytics.expense_entries` (por línea de póliza; dims sucursal/cuenta/cuenta_mayor/concepto/dpto/area/beneficiario/fecha; familias 1/5/6/7).

**Decisión — el grano y la fuente (medidos):**
1. **Grano = `cuenta_mayor`** (siempre poblada). Se **descartan** `dpto` (centro de costo — ~67% en CEDIS, ralo en sucursales) y `concepto` (más fino, ralo) como eje primario: no cubren. La cuenta mayor es además cómo se presupuesta un plan de cuentas, y habilita el cruce presupuesto-vs-real declarado-no-construido (`partida.account_code ↔ egresos.cuenta_mayor`, §16.3/PU.0.5).
2. **Familia 6 (gasto operativo) por default**, configurable. 5=compras es dominio de RA (reabastecimiento), 1=inversión es capex, 7=financieros — disponibles vía settings, off por default.
3. **Base neta = cargo − abono** (una nota de crédito reduce el gasto presupuestado).
4. **Motor análogo a PVA** (ADR-069): `proposeExpenseGrowth` (YoY por cuenta sobre meses APAREADOS, guard `MIN_PAIRED_MONTHS=4`, escalera cuenta→global→default) + `proposeExpensePlan` (relleno híbrido: mes con base → `base×(1+crec)` `historico_ajustado`; cuenta RECURRENTE ≥6 meses, mes faltante → `promedio×(1+crec)` `estacional`; cuenta esporádica → sólo sus meses, el resto **sin fila**).

**Decisión — la capa (evita corromper el libro mayor):**
5. La propuesta vive en **`budget.expense_plan_lines`** (cuenta × sucursal × mes) — capa de PROPUESTA re-ejecutable/idempotente/overwrite-safe, **SEPARADA** del libro mayor de 5 estados `budget.budget_lines` (que lleva reserva/compromiso/ejercido y NO se pisa a ciegas — hacerlo rompería el invariante del ledger y sus movimientos). Nunca pisa `method='manual'` salvo `overwrite_manual`. Perillas en `budget.expense_plan_settings` (familias, `default_growth_pct`, `growth_by_account`, `by_sucursal`, `control_level`).

**Se rechaza:** (a) proponer directo dentro de `budget_lines` (bloquea la re-ejecución y corrompe partidas ya en uso con reserva/ejercido); (b) grano `dpto`/`concepto` (ralos → cobertura falsa); (c) rellenar TODOS los meses de una cuenta esporádica con su promedio (sobre-presupuesta un gasto trimestral a 12 meses) → sólo se rellenan cuentas recurrentes; (d) tomar `importe` bruto sin netear el abono.

**Consecuencias:**
- ✅ El presupuesto de gastos se arma solo desde los egresos; el humano ajusta perillas (crecimiento, familias, por-sucursal). Cero importer (deriva de `expense_entries`), cero tabla nueva de datos (la propuesta es una rejilla propia).
- ✅ Verificado DB-direct (smoke 10/10): neto cargo−abono, YoY con guard de meses, relleno híbrido, esporádicos no sobre-presupuestan, manual respetado.
- ⚠️ Declarado, NO construido en este sprint: **materialización** de la rejilla aprobada a partidas de `budget_lines` (el puente al ledger de 5 estados y al presupuesto-vs-real); overrides de crecimiento por cuenta en UI (hoy vía settings); familias 5/7/1 off por default.

**Hereda:** ADR-066 (Presupuestos) · ADR-069 (motor propone / humano ajusta / relleno híbrido) · ADR-056 (lo no medido se declara, nunca cero) · la regla del ODS (derivar, no copiar).

Detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md) (Fase PVG).

## ADR-074

**La interfaz de Presupuestos arranca en el RESULTADO AUTOMÁTICO: el humano sólo ajusta los supuestos del año y autoriza; la captura manual se retira. El presupuesto operativo (`budget_lines`) es un DERIVADO materializado de los planes; capacidad y obligaciones se PROPONEN de lo ya computado.** (Fase PR — propuesto 2026-09-18)

**Contexto.** El objetivo del módulo (palabras del dueño): «casi 100% automatizado — el humano sólo valora las variables que cambian año por año». Al revisar a detalle, las interfaces hacían lo contrario: presentaban el **llenado manual como camino principal** (botones «Partida», «Gasto operativo», «Meta» por celda, «Nuevo gasto autorizado», «Generar plano») y lo automático como un botón secundario, aunque los motores automáticos ya existían (ventas PVA desde sell-out ODS, gastos PVG desde egresos Kepler, flujo derivado). Dos inventarios exhaustivos confirmaron: Ventas/Gastos/Flujo ya eran automáticos; las únicas decisiones anuales reales son las perillas de crecimiento/familias; y quedaban tres huecos de automatización sin construir.

**Decisión:**
1. **La página ES el resultado automático.** Lo manual queda como (a) los pocos supuestos anuales, consolidados en UN panel «Supuestos del año» (crecimiento ventas×canal + gastos: crecimiento/familias/por-sucursal), y (b) la autorización (acto humano, HITL). «Proponer plan»/«Proponer gastos» corren de un clic con los supuestos guardados.
2. **La captura manual se RETIRA** (partida, gasto operativo, meta por celda, nuevo gasto autorizado, «Generar plano», importar en bloque). Seguro porque se construye la materialización.
3. **`budget_lines` es un derivado materializado de los planes.** `BudgetMaterializeService.materialize` agrega `sales_plan_lines`→partidas ingreso y `expense_plan_lines`→partidas gasto, con procedencia `source='plan'`/`source_ref` (idempotente). Sólo toca `source='plan'`; nunca pisa una partida `manual`; una partida con consumo (reserva/compromiso/ejercido) se **ajusta por movimiento** `ampliacion`/`reduccion` (rastreado, respeta lo consumido), nunca un UPDATE ciego. Se dispara al **aprobar**.
4. **Capacidad de pago se PROPONE** desde el flujo (cobranza CXC esperada repartida en días hábiles); el humano confirma. **Obligaciones recurrentes se AUTO-GENERAN** del plan de gastos aprobado en estado `propuesta` (excluido del Calendario y del flujo hasta autorizar); el humano autoriza en lote (`authorized_by`, HITL).
5. **Resumen «Resultado»** = plan de ventas (ingresos) − plan de gastos (egresos), por mes y anual (derivado). **Proyección a Análisis** (PVT) automática al aprobar.

**Se rechaza:** (a) proponer directo dentro de `budget_lines` (bloquea re-ejecución y corrompe el ledger); (b) mover Capacidad/Obligaciones a Calendario de Pagos (rompe ADR-064: Presupuestos FIJA la capacidad y es ORIGEN de obligaciones; Calendario sólo consume); (c) que `propuesta` cuente como egreso previsto o asignable antes de autorizar.

**Consecuencias:**
- ✅ El presupuesto se arma solo; el humano ajusta supuestos y autoriza. Cero captura desde cero.
- ✅ Verificado DB-direct: materialización (Σ plan == Σ partidas; ajuste por movimiento con clamp) · capacidad (conservación desde el flujo) · obligaciones (propuesta→autorizar + exclusión) · resultado (ingresos−egresos).
- ⚠️ Declarado (trade-off): retirar el «Meta» por celda elimina la válvula de escape de ADR-069 — corregir una celda mal propuesta obliga a ajustar supuestos y re-proponer (más grueso). Reversible fácil si estorba en operación.

**Hereda:** ADR-066 (Presupuestos) · ADR-069 (motor propone / humano ajusta) · ADR-073 (gastos auto) · ADR-064 (capacidad la fija Presupuestos; obligaciones tienen origen; autorización HITL) · ADR-056 (lo no medido se declara).

Detalle en [`FASE_PU_PRESUPUESTOS.md`](FASES/FASE_PU_PRESUPUESTOS.md) (Fase PR).

**Enmienda 2026-11-20 — vuelve la meta por celda de Ventas (`[PU.17]`; la pidió Francisco, la ratifica Edgar).** Se ejerce la salida que este ADR dejó escrita («reversible fácil si estorba en operación»), y sólo para la **meta de ventas por celda** (entidad × periodo); la captura manual de partidas y de gasto sigue retirada. **Por qué estorba, medido:** después de este ADR, la fase PVI volvió los supuestos de crecimiento **derivados y de solo lectura**, así que la válvula que este ADR conservaba —«ajustar supuestos y re-proponer»— dejó de existir. El humano quedó sin ninguna palanca sobre el plan: los dos ejercicios siguen en borrador desde octubre y el presupuesto se sigue armando en Excel. **Cómo queda:** la celda corregida se guarda `method='manual'`; los tres motores la saltan salvo `overwrite_manual`, que el piloto nunca manda (lo vigila `database/tests/test-newdb-budget-autopilot.js`, con prueba negativa). Sólo se corrige con el ejercicio en borrador o en revisión, igual que antes. **Lo que no cambia:** la página sigue arrancando en el resultado automático; corregir es la excepción, una celda a la vez.

## ADR-075

**DuckDB+Parquet como capa analítica para consultas pesadas NO precomputables; matview nativo para rollups fijos. La ganancia es del almacenamiento columnar, no de «poner Duck sobre PG en vivo». La verdad sigue siendo PG; el snapshot columnar se valida por paridad y se declara su frescura.** (Spike — propuesto 2026-09-21)

**Contexto.** Varias operaciones analíticas leen vistas VIVAS del ODS y en prod tardan decenas de segundos, rompiendo el gate de <1s (medido: resumen de Presupuestos sobre `sales_daily` 3.0M filas = 16–40s; `yearsWithRealBefore` sobre `v_sellout_daily` = **76s**; el detector de Maat `detDuplicadaExacta` sobre `gl_poliza_lines` 512k = 1.64s, y el scanner corre ~10 detectores). Se evaluó `pg_duckdb`/DuckDB con un **spike medido** en el servidor on-prem `md` (DuckDB es un binario aparte; **no toca ningún Postgres**, sólo lee → cero riesgo para la ingesta).

**Resultados del spike (mismos datos, misma agregación):**
- `sales_daily` mes×almacén (3.0M filas): PG-nativo **16.1s** · DuckDB sobre Parquet **0.087s** (**~185×**).
- Maat `detDuplicadaExacta` (512k): PG-nativo **1.64s** · DuckDB Parquet **0.044s** (**~37×**).
- DuckDB escaneando PG **en vivo** (postgres_scanner): **69.5s — peor que PG.** La ganancia exige materializar a columnar (Parquet); no basta con la extensión sobre las tablas PG actuales.
- Factibilidad: `pg_duckdb` **no está** en `pg_available_extensions` de prod ni dev — requiere instalar el binario en la imagen de Postgres. DuckDB standalone en `md` sí (imagen controlada).

**Paridad verificada (exigido antes de confiar en la cifra).** En periodo CERRADO (`anio_mes <= '2026-08'`, sin escritura viva), DuckDB == PG **exacto** (155=155 filas, `EXCEPT` 0 de cada lado). Las diferencias aparentes en las primeras corridas eran **frescura del snapshot** (fila en el mes en curso `2026-09`; +613 filas que el ETL agregó tras el pull), no error de motor.

**Decisión:**
1. **Rollups fijos y precomputables** (Presupuestos sell-out, dashboards) → **matview nativo PG**: <1ms, RLS-compatible, sin motor ni pipeline nuevos. DuckDB ahí sería sobre-ingeniería (igual escanearía el hecho completo).
2. **Consultas exploratorias / ad-hoc con filtros variables sobre hechos grandes** (Maat sobre el mayor, drill-downs, MR) → **DuckDB+Parquet en `md`**, donde no se puede fijar un matview por combinación.
3. **Tres disciplinas OBLIGATORIAS del export** (el spike las cazó):
   - **Zona horaria:** `timestamptz` fijado a MX y buckets de fecha computados igual en ambos lados (el bucketing mensual es tz-sensible; hasta PG da 350 vs 351 grupos según la zona).
   - **Tipos numéricos exactos:** `numeric → DECIMAL`, **nunca DOUBLE** (agrupar por un `double` puede partir grupos que PG mantiene juntos).
   - **Frescura declarada:** el Parquet es un snapshot; la cadencia de refresco define el rezago (el periodo en curso siempre irá atrás) — se declara, no se dibuja como al día.
4. **La verdad sigue siendo PG.** DuckDB acelera lectura sobre un snapshot validado por paridad; no es fuente de razón. **Scoping por tenant EXPLÍCITO** (el Parquet no tiene RLS).

**Se rechaza:** (a) `pg_duckdb` sobre las tablas PG en vivo como atajo (medido: peor que PG); (b) DuckDB para rollups fijos (matview gana y es RLS-safe); (c) confiar en la cifra columnar sin prueba de paridad en periodo cerrado y sin declarar la frescura.

**Consecuencias:**
- ✅ Camino medido para el OLAP no-precomputable: 18–185× con resultados idénticos a PG (probado).
- ⚠️ Requiere pipeline de export (refresco nightly/incremental) con las tres disciplinas; sin ellas, la cifra rápida MIENTE (tz + double).
- ⚠️ Presupuestos NO depende de esto: se cierra con matview. DuckDB es para Maat/exploratorio.

**Hereda:** ADR-059 (la verdad se arbitra; lo que no, se declara) · ADR-056 (frescura declarada, nunca cero/verde falso) · la regla del ODS (derivar, no copiar — el Parquet es un snapshot de lectura, la fuente sigue siendo el ODS/PG) · `feedback_interface_load_under_1s` (>1s = no funciona).

Spike y mediciones en `md:/home/superoot/spike/` (2026-09-21).

---

## ADR-076

**Un KPI directivo se publica sólo si (1) alguien OCUPA el puesto que responde de él, (2) su cifra sale de la MISMA fuente que la pantalla a la que el bloque enlaza, y (3) su veredicto lo emite el SERVIDOR contra un umbral registrado — sin umbral el estado es `sin_meta`, nunca `ok`.** (Fase CDRP — propuesto 2026-09-21)

**Contexto.** Dirección entregó una especificación funcional del «Cuadro de Resultados por Puesto» ([`ESPEC_CDRP_DIRECCION_2026-09-17.md`](FASES/ESPEC_CDRP_DIRECCION_2026-09-17.md), versionada verbatim en el repo). El pedido del usuario acotó el alcance más que la spec: *«mucho de lo que vamos a presentar ya existe, sólo vamos a tomar la información o redireccionar a la interfaz correcta»*. O sea: el CDRP no es una pantalla nueva, se renderiza dentro de «Mi trabajo» (`/projects`, ADR-061).

**Lo medido contra prod, que es lo que obliga a escribir el ADR:**
- `identity.positions`: **`direccion` 0 personas · `direccion_comercial` 0 personas**. Las responsabilidades `comercial.venta_zonas` y `comercial.thot` están repartidas a esos puestos desde `[CDRP.0]` y **no le llegan a nadie**: tres commits ya en prod que no ve ninguna persona.
- Renglones de presupuesto en **0** (`budget.sales_plan_lines`, `budget_lines`, `expense_plan_lines`, `commercial.sales_targets`) — o sea **13 de 16 KPIs primarios de §2 y §3 no pueden tener semáforo**.
- §12 de la spec define **tres** estados (`green|yellow|red`) y §13 propone el umbral como **porcentaje de la meta**. Las dos cosas fallan: con tres estados **un KPI sin meta sale verde** (el `cfg ? classify : 'ok'` que la Fase VP midió dando verde incondicional a 3 matvistas del sell-out), y el porcentaje **se rompe con meta 0**, que es un objetivo real acá («cartera vencida, meta 0»).
- Cartera vencida NO era un KPI por construir: **Fase CXC ya lo tiene entero**. Lo que falta es que su foto diaria (`analytics.customer_receivable_snapshots`) **está en 0 filas y sin ningún `cron_runs`** que la mencione.

**Decisión — las tres condiciones, y por qué cada una:**

1. **Puesto ocupado.** Un KPI que se pinta para una silla vacía no es un tablero: es decorado que nadie audita. Hereda `[SN.30]` (*si no respondés de una cola, no la ves*). ⭐ Corolario práctico: **ocupar la silla no exige mover a nadie de puesto** — `identity.user_responsibilities` ya tiene endpoint y UI, y `responsabilidadesDe()` resuelve la unión. Es un clic reversible, no una migración.
2. **Misma fuente que el destino.** El bloque toma la cifra de donde la toma la pantalla a la que enlaza (regla de `[JZ.6]`). Si el número del tablero y el de la pantalla salen de consultas distintas, el drill-down desmiente al tablero y se pierde la confianza en los dos.
3. **Veredicto del servidor contra umbral registrado.** `clasificarKpi()` corre en el backend y sólo cruza el cable su salida; el cliente mapea `estado` → clase CSS y **no guarda ningún número ni tiene un `if`**. Los umbrales viven en `analytics.kpi_thresholds`, **una fila por (kpi, puesto, periodo)**, con `manual_lock`/`auto_tuned_at` heredados de Horus (ADR-021).

**Cinco estados, no tres.** `ok | warn | bad | sin_meta | sin_medir`. Las dos ausencias **no son la misma**: `sin_medir` = no hay cifra (**la arregla Sistemas**); `sin_meta` = hay cifra y nada contra qué compararla (**la arregla Dirección**). Colapsarlas convierte «no sé cuánto vendimos» en «vendimos y no sé si está bien». `ORDEN_KPI_ESTADO` pone `ok` **último**, para que un tablero ordenado por estado no esconda justo lo que nadie puede juzgar.

**Umbrales ABSOLUTOS, y el riesgo se impide en vez de pedirse.** Un CHECK rechaza la fila incoherente. ⚠️ Su propia prueba refutó lo que yo había escrito: con `higher_is_better`, **subir** la meta la aleja del amarillo y no rompe nada; el descuido real es **RECORTARLA** a mitad de año dejando el amarillo arriba — ahí `warn` se vuelve inalcanzable y el indicador salta de verde a rojo sin etapa intermedia.

**Se rechaza:**
- (a) un tablero directivo como pantalla aparte — sería la duodécima landing y rompería `[SN.30]`;
- (b) los tres estados de §12 y el umbral porcentual de §13, por lo medido arriba;
- (c) sembrar umbrales «de ejemplo» para que el tablero se vea lleno: es el cero dibujado que ADR-056 prohíbe, un nivel más arriba. **La tabla nace vacía y hay un candado que se pone rojo si alguien la siembra**;
- (d) aflojar un umbral para que un mosaico salga verde (con **89.7 % de cartera vencida medida**, la primera fila nace `bad` y escalando, y eso es correcto);
- (e) construir liquidez, EBITDA o capital de trabajo: no son consultas, son decisiones contables (qué cuentas son circulantes, qué agrupadores entran) — se **declaran con dueño**, no se aproximan.

**Consecuencias:**
- ✅ El registro de umbrales existe antes que cualquier KPI, así que ningún indicador puede nacer con su número clavado en la pantalla (§13 de la spec, cumplido).
- ✅ Con la tabla vacía **todo indicador sale `sin_meta`**, que es lo que hoy es cierto y es auditable.
- ⚠️ **Una medición con fecha envejece**: la que justificaba la tabla vacía duró **tres días** y estaba persistida en un `COMMENT ON TABLE` de prod, donde editar el archivo no la alcanza. La lección se convirtió en compuerta: el smoke se pone rojo el día que aparezca el primer renglón de presupuesto. *Un comentario no avisa cuando deja de ser cierto; un test sí.*
- ⚠️ Mientras las sillas sigan vacías, la fase entrega valor **cero visible** por más código que se escriba. Ése es el orden de trabajo, no una preferencia.

**Hereda:** ADR-056 (lo que no se mide se DECLARA, nunca cero ni verde) · ADR-053 (un umbral registrado, o verde incondicional) · ADR-021 (`manual_lock`: el auto-calibrador no pisa al humano) · ADR-057 (la precedencia vive en un solo lugar) · ADR-061 y `[SN.30]` · `[JZ.6]`.

Plan y mediciones en [`FASE_CDRP_CUADRO_RESULTADOS.md`](FASES/FASE_CDRP_CUADRO_RESULTADOS.md).

---

## ADR-077

**Prod se muda a `md` como el MISMO sustrato que la ingesta (Compose versionado + secretos fuera del repo + despliegue que archiva `HEAD`), se levanta ENTERO en paralelo antes de mover a un solo usuario, y lo que lo bloquea se declara con dueño — no se descubre el día del corte.** *(Fase VL.9 — propuesto 2026-09-22)*

**Contexto.** ADR-060 sacó la **ingesta** de una máquina de escritorio Windows y la puso en el servidor `md` (`192.168.0.222`), con la agenda versionada en el repo y latido de **entrega**. Dejó prod explícitamente para después: *"VL.9 (bajar Railway) pasa a ser fase real con su propio ADR"*. Éste es ese ADR. El encargo del usuario fue textual: **«primero hay que instalar todo antes de migrar, tener primeramente todo instalado y funcionando, luego migrar a los usuarios»**, con exposición por **Cloudflare Tunnel** y **VL.8 (UPS + respaldo fuera de sitio + enlace) como precondición dura**.

**Lo medido, que es lo que obliga a escribir el ADR:**

- **Prod no es «una app».** Son **9 servicios + 2 bases + 1 bucket + el dominio**. La base son **34 GB** (el plan decía 30). El bucket `foldable-pannikin` guarda **513 objetos / 597 MB de comprobantes financieros en PDF** (entradas, pagos, cobranza, gastos, bancos) y **no figura en ninguna parte del plan de VL** — es un tercer activo a migrar que nadie había contado.
- **El fierro de `md` no es el que la fase afirmaba.** Medido con `lscpu`: **Ryzen 5 3400G, 4c/8t** — no el 4600G de 6c/12t que `FASE_VL` §6.1 daba por cerrado en A1 desde el 10-sep. O sea, **el mismo modelo que `.249`**, no uno mejor. La RAM sí subió: **28.8 GiB**, no 14. Consecuencia: en VL.9 **el recurso escaso es la CPU, no la RAM** (los techos de los 9 servicios suman 11 vCPU contra 8 hilos).
- **El acoplamiento real es la dirección pública, no los contenedores.** **553 referencias** a `*.up.railway.app` en 33 archivos, incluidos agentes desplegados en **cajas de sucursal** (`store-agent.template.cmd`) y los assets compilados del **APK de vendedor**. Railway es dueño de ese dominio: **no se puede mover**.
- **El enlace.** `md` sale por Mega Cable con hostname de cliente (`customer-sala-mca-…`), o sea **sin IP fija declarada**, y medido: **44 Mbit de subida / 42 de bajada**, compartidos con la oficina **y con los 14 carriles de ingesta que ya empujan a prod**. Railway sirve hoy desde anycast.
- **`feeds-ingest` existe sólo por el egress de Railway.** Su propio encabezado lo dice: *"el runner on-prem no puede escribir a Postgres barato… este servicio recibe el changeset por HTTPS (ingress = GRATIS)"*. On-prem los carriles y la base quedan en la misma máquina.
- **El respaldo diario no sirve para cortar.** Corre con `--no-owner --no-privileges`: **no trae los roles ni los GRANT**, y prod tiene **613 políticas RLS que nombran `app_runtime`**.

**Decisión — cuatro reglas:**

1. **Mismo sustrato que la ingesta, no uno nuevo.** Docker Compose versionado en [`ops/prod/`](../../ops/prod/), secretos en `md:~/secrets/` con `600` y fuera del repo, despliegue que **archiva `HEAD` y no la copia de trabajo** (el índice lo comparten ~10 sesiones). ⛔ **Se rechaza Coolify**, que ADR-060 nombraba: agrega una capa de PaaS con su propia base, su propio modelo de despliegue y su propia superficie de fallas **para orquestar 8 contenedores que Compose ya declara**, y el repo ya tiene el patrón probado en producción desde el 11-sep. La razón de fondo es la misma por la que la ingesta salió del Programador de Windows: *la agenda tiene que verse en un diff*.

2. **Dos Postgres, no uno.** `md` ya corre el **concentrador** (`:5433`, 8 réplicas lógicas, 4 GB de buffers, ~45 GB). Meter prod ahí **no compra nada funcional** —dos *bases* de la misma instancia tampoco se joinean sin FDW— y sí acopla reinicio, respaldo y ventana de mantenimiento de la ingesta con los de la app. Puerto **5434**, nunca 5433: confundirlos es el modo de falla más caro de esta máquina, porque una medición contra la base equivocada **se lee perfectamente bien**.

3. **Se levanta ENTERO y en paralelo, con usuarios cero, antes de mover a nadie.** Y el corte no se agenda hasta que **VL.8** esté verde. Sin eso se cambia una dependencia frágil (una sesión de Windows) por otra peor: hoy un apagón para la ingesta, después del corte **para la empresa y a sus clientes**.

4. **El desacople del dominio va ANTES que el corte, y todavía sobre Railway.** Poner `api/portal/vendor.megadulces.com.mx` delante mientras prod sigue en Railway convierte el corte en **un cambio de DNS: reversible en minutos y sin tocar un solo cliente**. Hacerlo al revés obliga a reescribir y redesplegar agentes de POS, el APK y cada marcador **el mismo día**, sin vuelta atrás.

**Corolario que la mudanza se gana sola:** `feeds-ingest` se **retira** (los carriles pasan a `FEEDS_SINK=pg`, interruptor que `sink.js` ya tiene) y el `api` nace con **`DISABLE_CRONS=true`** — porque medido en los logs de producción, hoy **el API imprime `Cron in-process ACTIVOS (48 @Cron)` y el worker también los corre**: los 48 `@Cron` van por duplicado, lo que anula el propósito declarado del worker-tier (ADR-043) y crea **dos dueños por `job_key`**.

**Se rechaza:**
- (a) **Coolify** (§1);
- (b) **mover sólo la base** o **sólo las apps**: separarlas pone el enlace de 44 Mbit en el camino de cada consulta;
- (c) **cortar y después arreglar el dominio**: es la forma que no tiene rollback;
- (d) **recortar `JWT_SECRET` en silencio** — su valor en Railway **contiene un salto de línea** y `env_file` de Compose no puede expresarlo; recortarlo **es rotarlo**, o sea desloguear a todos, y eso se agenda, no se descubre;
- (e) **declarar migrado un servicio que no se probó**: `Megadulces-Logistica`, `observability` y el bucket quedan **sin portar y con motivo escrito**, no omitidos.

**Consecuencias.**
- Los 7 bloqueos del corte viven en [`ops/prod/README.md`](../../ops/prod/README.md) §6, cada uno con **quién lo destraba**. Tres no los puede resolver código: UPS, cuenta de Cloudflare y una contraseña de aplicación de Google.
- ⚠️ **Aunque VL.8 cierre, un solo enlace de 44 Mbit sigue siendo el punto débil.** O se contrata un segundo camino (segundo ISP o respaldo LTE), o la degradación se **declara** — no se supone.
- ⚠️ Para el corte hace falta un volcado **distinto** del respaldo diario: `pg_dumpall --globals-only` + `pg_dump` **con** privilegios. Si no, el síntoma llega como `permission denied for table …` **en runtime**, no en el restore.

**Hereda:** ADR-060 (la unidad que se muda es fuente + carriles + agenda; migrado = latido verde en prod, no "el contenedor arrancó") · ADR-053 (el latido mide **entrega**) · ADR-056 (lo que no se pudo medir se **declara**; un gate sin prueba negativa es una intención) · ADR-043 (worker-tier: el API no debe correr los crons).

Plan y mediciones en [`FASE_VL_VPS_LOCAL.md`](FASES/FASE_VL_VPS_LOCAL.md) y en [`ops/prod/README.md`](../../ops/prod/README.md).

---

## ADR-078

**La multitarea en la Suite la da el NAVEGADOR: se quitan los estorbos que la bloquean, no se construye un workspace de pestañas dentro de la app. Y antes de bendecir varias ventanas se paga lo que le cuestan al API — un poll que no mira si la pestaña se ve multiplica el costo por ventana abierta.** *(Fase MT — propuesto 2026-09-22)*

**Contexto.** El pedido fue analizar si la Suite puede trabajarse "multipestaña o multi-tarea", y después acotado a `apps/view`. La respuesta obvia —una barra de pestañas propia, estilo SAP o VS Code— resultó ser la peor de las dos para ESTE código, y la medición es la que decide.

**Lo medido, que es lo que obliga a escribir el ADR:**

- **`apps/view` está bien parada para el camino nativo.** Token en `localStorage` y **0 usos de `sessionStorage`** (la sesión ya se comparte entre ventanas); **zoneless**, así que N documentos no comparten costo de detección; el estado de pantalla vive en el componente (de **123** servicios `providedIn:'root'`, **21** tienen estado y sólo **3** son estado de pantalla); `offline-sync` **ya** coordina entre pestañas con Web Locks; y el sidebar y `/projects` ya son `<a routerLink>`. No hay `capacitor.config`: es web pura, así que la objeción "en una app nativa no hay pestañas" no aplica acá.
- **Y está mal parada para el camino interno.** **Cero** `RouteReuseStrategy` en el repo, contra **224** rutas lazy. Los **3** servicios de estado de pantalla son justo los que uno querría duplicar — `FiltersStateService` se documenta a sí mismo como *"compartido entre Dashboard y Reportes"* y `TiendaStateService` como *"una sola conexión WS para las 3 páginas"*: dos pestañas internas de Reportes se pisarían los filtros. Más 6 componentes con `getElementById`/`querySelector`, 7 con Chart.js, 1 con Leaflet e `id=` duros duplicados, que es lo que rompe con dos instancias vivas.
- **Lo que de verdad bloquea la multitarea es barato**: **129** `router.navigate()` imperativos contra **138** `routerLink` — o sea la mitad de la navegación, y justo los **20** drill-downs a detalle, no tienen Ctrl+clic, ni clic central, ni "Abrir en pestaña nueva". **0** listeners de `storage`, así que cerrar sesión en una ventana deja a las otras pintando una UI viva con token muerto.
- **El costo lo paga el API y nadie lo estaba mirando**: **14** componentes con `setInterval` y sólo **2** miraban si la pestaña se ve. El caso que manda es `notifications-bell`, que vive en el header del layout — corre en **toda** pantalla de la Suite, **2 peticiones cada 60 s**, en cada ventana abierta la mire alguien o no. Más **11** gateways WebSocket sin tope de conexiones por usuario.

**Decisión.**

1. **Se rechaza el workspace de pestañas interno.** Reimplementa el gestor de ventanas del sistema operativo, toca el router, la shell y 3 singletons con radio sobre 224 rutas, y **no compra nada**: con pestañas nativas cada una ya conserva su estado vivo sin re-consultar y cambiar entre ellas ya es instantáneo.
2. **Un poll que sale a la red poléa sólo mientras la pestaña se ve**, por un primitivo compartido (`core/utils/poll-visible`), no por un `document.hidden` copiado en cada pantalla.
3. **Pausar obliga a ponerse al día al volver.** Pausar sin re-consultar deja al usuario mirando datos *más viejos* que antes del cambio. Con la puesta al día, pausar ahorra peticiones **y** devuelve dato más fresco que el timer ciego.
4. **La puesta al día mira cuánto pasó, no el evento.** Correr en cada `visibilitychange` haría que alternar entre dos ventanas —el caso que la fase existe para habilitar— pida **más** que el timer ciego. Esa es la prueba negativa obligatoria.
5. **No se pausa lo que no es una lectura.** El vaciado de capturas pendientes de `comercial-inventory-count` sigue corriendo de fondo: primero el dato de alguien, después el ahorro de peticiones. Los relojes de UI tampoco se tocan.
6. **Lo que se midió es el MECANISMO, no el uso.** No hay telemetría de peticiones ni de cuántas ventanas deja abierta la gente; eso se **declara** hasta medirlo, no se estima.

**Se rechaza además:** tocar `apps/portal`, `apps/vendor` y `apps/tienda` (recorte explícito del usuario), y quitar el redirect de raíz a `/projects` o la auto-entrada de puerta única — medidos, ninguno de los dos estorba cuando la ventana nueva nace con la URL completa; el que perdía el destino era el guard (`[SN.31]`).

**Hereda:** ADR-056 (un primitivo no cierra la fase hasta vivir en un lugar compartido; un gate sin prueba negativa es una intención; lo que no se pudo medir se **declara**) · ADR-061 y `[SN.30]` (la landing es `/projects`, no se multiplica).

Plan y mediciones en [`FASE_MT_MULTITAREA.md`](FASES/FASE_MT_MULTITAREA.md).

---

## ADR-080 — El sustrato: Compose hoy, K3s cuando haya un segundo nodo. Podman no.

**Fecha:** 2026-09-30 · **Estado:** ✅ Aceptado

**Contexto.** Salió la pregunta de si migrar a Kubernetes o a Podman. La primera respuesta fue
defensiva —«nada se ha roto»— y el usuario la corrigió con razón: *«no quiero que sólo veamos
nuestras fallas; si K8s o Podman es mejor para el camino que llevamos, debemos integrarlo»*.
Este ADR contesta desde el camino, no desde los incidentes.

### Lo que exige el camino, medido el 2026-09-30

El destino declarado es **plataforma B2B multi-tenant** (ADR-010) con la Fase I llamada
literalmente «ML credit risk + **WS scaling**», y ya hay dinero real corriendo (CV.13, Mercado
Pago, LM en efectivo). Contra eso, el estado del sustrato:

| lo que el camino va a pedir | estado medido |
|---|---|
| Deploy sin caída | **1 réplica** de `prod-api`; el deploy la recrea → **hay caída en cada deploy** |
| Escalar WebSockets (Fase I) | **no había Redis** — sin adapter, la 2ª réplica no ve las salas de la 1ª |
| HA real | **1 nodo**. Un corte de luz = caída total (pasó el 24-sep) |
| Más tenants | shared-DB + RLS: más carga sobre los mismos procesos, no más procesos |

Y el fierro: **8 hilos (Ryzen 5 3400G), 28 GB, load 2.17/2.62/2.48 (~30 %), 21 contenedores,
un nodo.** El reparto de memoria es la respuesta entera: `pg-prod` **10.2 GB** + `pgvector-md`
**4.5 GB**, y **todo lo demás junto —API, portal, vendor, worker y los 10 carriles— menos de
1 GB** (`prod-api` 542 MB; los carriles, 3–40 MB). La máquina son dos Postgres y un margen de
error: **no hay qué orquestar**.

### Decisión

1. **Se queda Docker Compose declarado en el repo** (hereda ADR-060) mientras haya un solo nodo.
2. **Gatillo explícito: segundo nodo → K3s.** No Swarm (efectivamente en mantenimiento), no K8s
   completo (control plane pesado para 2–3 máquinas).
3. **Podman se rechaza**, y no por costumbre: es un movimiento **lateral en el eje del runtime**
   —resuelve *cómo corre un contenedor en un host*— y no avanza ninguna de las cuatro líneas de
   la tabla. Si el camino termina en K3s, abajo corre containerd, así que migrar ahora es trabajo
   que después se tira. Su único beneficio sustantivo (rootless) se obtiene con Docker rootless
   sin cambiar de herramienta, y la exposición de verdad es otra: `ods-autoheal` —imagen de
   terceros— monta `/var/run/docker.sock`, que **equivale a root en el host** (montarlo `:ro` no
   cambia nada: un socket de sólo lectura sigue aceptando llamadas a la API).

### Por qué K8s hoy sería peor, no mejor

- **Un nodo con K8s tiene peor disponibilidad que con Compose**: mismo punto único de falla, más
  piezas que romper, y el control plane compite por RAM con Postgres.
- ⛔ **La mayoría de los carriles tienen PROHIBIDO replicarse.** `ods.ctl`/`ods.shadow` no tienen
  dimensión de destino: dos shippers se pisan el watermark y **pierden filas en silencio**. Lo
  principal que K8s vende —programar réplicas libremente— acá es un defecto.
- ⭐ **No habría evitado ninguno de los incidentes de este mes.** El del 30-sep —un healthcheck
  que mataba al proceso que producía justo lo que exigía (`[OBS.4.3]`)— **es el footgun canónico
  de las liveness probes**, y `CronJob` + `activeDeadlineSeconds` tiene la trampa idéntica. El
  mismo error de diseño, en otro YAML.
- `dockerd` en `md`: **`NRestarts=0`, cero muertes en 30 días de journal**. El demonio no es el
  problema. La única falla real de motor fue **Docker Desktop en Windows `.249`**, que es
  justamente lo que la Fase VL ya resolvió mudándose a Linux.

### Los seis pasos que hacen barata la integración futura

Ninguno es trabajo desperdiciado si el clúster nunca llega; todos son prerequisito si llega.

1. ✅ **Redis + adapter de socket.io** (`[INFRA.1]`, hecho el 2026-09-30). El adapter **ya estaba
   escrito y nunca encendido** (`main.ts:355-357`): sólo faltaba `REDIS_URL`. Verificado en prod:
   «adapter cross-instance ACTIVO», 42 canales pub/sub y 14 patrones con los 13 namespaces.
2. ✅ **`prod-api` a 2 réplicas detrás de Caddy** (`[INFRA.2]`, 2026-10-01). Medido: **20 peticiones
   → 10 a `prod-api` / 10 a `prod-api-2`**, con `Set-Cookie: lb=…` presente (la afinidad de sesión
   que Socket.IO exige con transporte de sondeo, `lb_policy cookie`).
   ⛔ **Desplegarlo destapó que el `Caddyfile` llevaba 6 días sin poder desplegarse** — ver
   `[INFRA.6]` y `GOTCHAS.md` #74: `mv` sobre un bind mount de archivo desengancha el montaje, y
   `up -d caddy` es un no-op para un cambio de config. Dos fallas mudas apiladas.
3. ✅ **Declarar la restricción de los carriles singleton** (`[INFRA.4]`, 2026-10-01). Y no quedó
   como declaración: es un candado ejecutable, `database/tests/test-ods-lane-partition.js`,
   15 aserciones con tres pruebas negativas hechas rompiendo el compose de verdad. Candadea que
   ningún carril se traslape (dos shippers se pisan `ods.ctl`, que llavea sólo `(table_name)`),
   que los huecos estén declarados con motivo, y que `ODS_HASH_TABLES ⊆ KP_ODS_TABLES`.
4. ⬜ **Sacar `docker.sock` de `ods-autoheal`.** Es la **única pieza atada a Docker en concreto**;
   en K8s la reemplazan las liveness probes nativas. Desata el amarre y cierra el agujero de root.
   ⚠️ **Objeción medida (2026-10-01):** el reemplazo obvio —que cada carril se mate solo— **no
   cubre el caso para el que el brazo existe**: un proceso COLGADO no puede auto-terminarse, su
   bucle está trabado (es exactamente la falla del 04-09, 15 h con CPU 0.00 % y cero entrega).
   Hace falta un supervisor **dentro** del contenedor, o un proxy del socket acotado a
   `containers:read` + `post:restart`. No es un borrado de línea.
5. ⬜ **Secretos fuera de archivos** (`/secrets/feeds.env`, más las credenciales embebidas en
   `import-contpaqi-cfdis.js`).
6. ✅ **VL.5 (Wincaja / Jet 32-bit)** (`[WR.7]`, 2026-10-01). Se resolvió **retirándolo, no
   portándolo**: el CEDIS migró su PdV a Kepler el 30-sep y con él se fue la última sucursal viva
   en Wincaja. Los tres procesos PM2 fuera (`pm2 delete` + `pm2 save` — un `stop` no alcanza: el
   resurrect los revive, y ya había pasado). El histórico `w00`/`w30`/`w32` se queda.
   ⚠️ Lo único que sigue atado a Jet 32-bit es **Caja General**, que es otro tema y sigue vivo.

### Revisión del 2026-10-01 — cuatro de los seis pasos hechos, y el gatillo SIGUE sin dispararse

Medido en `md` el mismo día: `pg-prod` **11.96 GiB** + `pgvector-md` **4.35 GiB** = 16.3 GiB,
contra **1.06 GiB entre los otros 19 contenedores** —las dos APIs, portal, vendor, worker y todos
los carriles juntos—. Load 2.38, 8 GB disponibles, disco al 59 %. El argumento central del ADR es
**más cierto hoy** que cuando se escribió: K3s pondría un control plane a competir con 16 GB de
Postgres para orquestar el 6 % de la máquina.

⚖️ **Y lo que juega en contra, dicho sin barrerlo.** De los cuatro hallazgos de infraestructura del
01-oct, **dos los habría evitado un clúster**: el `Caddyfile` inmutable (un ConfigMap montado se
refresca solo — ⚠️ *salvo con `subPath`, que repite la trampa del inodo*) y la **deriva de imagen**
(un `Deployment` rota todos los pods; `up -d <servicio>` dejó uno atrás con código viejo). Los
otros dos **no**, o serían peores: los 505 reinicios de `ods-reconcile-full` son el footgun
canónico de `livenessProbe` —y `CronJob` + `activeDeadlineSeconds` lo repite—, y la partición de
carriles empeora, porque programar réplicas libremente es justo lo que acá está prohibido.
Dos a dos: no alcanza para mover la decisión con un solo nodo.

**Lo que falta de la tabla del contexto es una sola línea: HA real.** Las otras tres se cerraron
dentro de Compose. HA no la da ninguna herramienta: la da una **segunda máquina**. Candidato
aparecido hoy: `.243` quedó con sólo Caja General, así que liberarla y reinstalarla como Linux es
lo que dispararía el gatillo. **Es una decisión de fierro y de negocio, no de sustrato.**

### Declarado, no resuelto

El **tiempo real originado en el worker sigue sin llegar a nadie**. `main.ts:435` arranca el
worker con `createApplicationContext` —sin servidor HTTP ni WS—, los gateways hacen
`if (!this.server) return;` y el `emit` es un **no-op silencioso**. `REDIS_URL` es necesaria y
**no suficiente**: falta `@socket.io/redis-emitter` (verificado: no instalado). Antes de
instalarlo hay que **contar cuántos emits se pierden hoy**; ese número decide si es urgente.

**Hereda:** ADR-060 (la agenda y los servicios viven declarados en el repo; migrado = latido
verde, no «el contenedor arrancó») · ADR-053 (el latido mide **entrega**, y la alarma sale por un
canal distinto del que vigila).

**Se rechaza además:** adoptar un orquestador «para estar listos». Con 4 personas y un nodo es un
segundo sistema a operar a tiempo completo, y la disponibilidad que compraría es cero. El
movimiento de mayor retorno para HA sigue siendo **VL.8 (UPS, red, respaldo)**: el riesgo medido
es la corriente, y eso no lo arregla ningún scheduler.

---

## ADR-081 — Mesa de Servicio: el ticket ES la tarea, la prioridad se sugiere y se confirma, y el SLA primero mide

**Estado:** propuesto 2026-10-01 (Fase MS). **Contexto.** Se pidió un sistema de tickets de servicio para que cualquier persona reporte problemas y necesidades, con prioridad (Baja/Media/Alta/Urgente), y que respete la estructura de la Suite. Medido antes de decidir: no existe nada de tickets de soporte (todo lo que dice "ticket" es de venta o caja y **TK ya está ocupada**); el espacio 9 "Sistemas, Servicios y Mantenimiento" está `planned` y sin entradas; el molde más cercano es `finance.recon_tasks` + `recon_task_messages`, con `assigned_by` en TEXT (no se une al padrón); `test-newdb-task-contract.js` **falla** ante toda tabla con `assigned_(to|by|at)` no declarada en el contrato de tarea; `identity.users` **no tiene email ni teléfono**; el worker —donde corren los crons en prod— **no tiene WebSocket**; y la Bitácora de Sistemas (Apps Script + Google Sheet) ya modela folio, etapa, prioridad, solicitante, medio `Ticket`, historial, asignado y tiempo.

**Decisión.**

1. **El ticket ES la tarea.** `servicedesk.requests` lleva `assigned_to/by/at` (con `assigned_by` **uuid**) y se declara en `FUENTES_TAREA`/`ADAPTADORES`: aparece en "A tu nombre" de Mi trabajo sin una segunda fila ni un segundo vocabulario. No se crea una "tarea del ticket" aparte.
2. **Una cola (TI) hoy, modelo multi-cola desde el día uno.** `queues` + `categories` + membresía por responsabilidad. Sumar Mantenimiento u otra área es una fila, no un rediseño. Schema `servicedesk`, URLs `/service-desk/*`, sigla **MS**; **nunca** una tabla llamada `tickets` (colisiona con `commercial.route_tickets` y los tickets de venta).
3. **La prioridad se SUGIERE y quien atiende la CONFIRMA.** Cuatro niveles (Baja/Media/Alta/Urgente). El solicitante declara *impacto* y *"me bloquea"*; el sistema sugiere; **sólo agente/coordinador fija Alta y Urgente**. Es lo que permite que **todos** reporten sin que todo llegue urgente.
4. **El SLA primero MIDE.** Plazos por prioridad en `sla_policies` (tabla, no código), `en_espera` pausa el reloj, horario hábil L–S 8–19 MX. El escalamiento arranca **apagado** (`escalation_enabled=false`) ~30 días: `cash-count-sla` se retiró (SM.34) por estar mal calibrado, y un reloj sin calibrar entrena a ignorar la alarma.
5. **Aviso por correo y WhatsApp, medido por ENTREGA.** `SERVICE_DESK_NOTIFIER_PORT` con tres adaptadores (campana, correo, WhatsApp-plantilla). Cada aviso queda en `notification_log`; **un aviso fallido no tumba el ticket pero se declara en pantalla**, no se dibuja como entregado. Lo originado en el **worker** (SLA, auto-cierre, resumen) sale por correo/WhatsApp y por un canal `app` que la campana recoge por poll, porque el worker no emite por WebSocket.
6. **El permiso de reportar es una clave (`SERVICIO_REPORTAR`) repartida a todo rol con personas, pero NO es un destino del mapa.** Vive en un módulo sin `route` del árbol y se alcanza por un botón en el header, de modo que no rompe la auto-entrada de `/projects` de los roles de un solo destino. El espacio 9 sólo aparece para quien tiene `ATENDER`/`COORDINAR`.
7. **Bitácora ↔ task: se PREPARA, no se ejecuta.** `work_log` (tiempo), `external_refs` y un `BITACORA_PORT` con adaptador no-op por defecto. El puente real al Apps Script (`medioSolicitud:'Ticket'`) y la unificación como sistema de registro son pasos posteriores, **con checkpoint y confirmación de Felipe** (el `Code_FINAL.gs` local no contiene el `doPost` del puente).

**Se rechaza:** una tabla `tickets` o un schema de tickets de venta reutilizado; que el solicitante fije su propia prioridad; hacer visible el espacio 9 a todos (rompe la auto-entrada de un destino); escalar desde el día uno con plazos sin calibrar; copiar el histórico de la Bitácora (~515 filas que mezclan tareas propias con solicitudes) a la tabla nueva; **instalar `@socket.io/redis-emitter` dentro de esta fase** (es una decisión de infraestructura de ADR-080); y tocar el `Código.gs` de producción de la Bitácora sin el checkpoint de Felipe.

**Consecuencias.** El ticket hereda gratis Mi trabajo, el veredicto de cola (`atrasada/se acumula/congelada`) y el reparto de permisos auditado por `test-newdb-permission-delivery`. Cuesta: una lib nueva (o un módulo en una existente — P3), columnas de contacto en `identity.users`, un room por usuario en `/alerts`, validación de adjuntos en el servidor, y activar el espacio 9 con sus specs. **Dependencias externas que bloquean el aviso en prod:** `SMTP_*` configurado (sin confirmar), plantilla de utilidad aprobada por Meta para WhatsApp (mismo bloqueo que OBS.5) y el destino del bucket de adjuntos (el README de prod lo lista "sin portar").

**Hereda:** ADR-016 (el motor decide, el humano confirma; el LLM fuera del camino) · ADR-053 (el latido mide entrega, no intención) · ADR-054 (permiso = clave exacta; declarar no es entregar) · ADR-056 (lo que no se pudo medir se **declara**; un primitivo no cierra la fase hasta vivir en `libs/`) · ADR-061 (la landing se deriva del mapa de la suite) · ADR-080 (el worker no emite por WebSocket).

Plan, capas y sprints en [`FASE_MS_MESA_DE_SERVICIO.md`](FASES/FASE_MS_MESA_DE_SERVICIO.md).

## ADR-082 — Un comprobante de pago a proveedor se valida SOLO cuando coinciden banco, fecha, monto y proveedor, y lo decide el servidor

**Estado:** propuesto 2026-10-03 (Fase CC ext, items `[PC.3]`–`[PC.6]`). **Contexto.** En `/finanzas/pagos-comprobantes` cada comprobante (SPEI/cheque) lo valida una persona. Con la captura por lote (`[PC.3]`) entran muchos a la vez, y el usuario pidió: *«lo que ya esté validado con estos 4 semáforos pase directamente a validados, y la persona sólo tendrá que purgar de con comprobante los que tienen diferencias»*. Medido antes de decidir: el banco del pago **sí** existe en Kepler (`kdm1.c45` ⋈ `kdb1`, expuesto por la vista canónica `analytics.kepler_bank_movements`, que además no está anclada al `00`); la lectura de la IA ya se guarda en el servidor por hash del archivo (`OcrReadingsService`, d78eb9135) y `attach` la recupera; y cruzar sólo por importe da **23–34 % de aciertos por densidad** (control placebo en `ERP_KEPLER.md`), así que un monto que cuadra no prueba nada.

**Decisión.**

1. **Cuatro coincidencias EXACTAS**, en `libs/contracts/src/finance/coincidencia-pago.contract.ts` — una sola regla que leen la pantalla (para pre-marcar y mostrar las marcas B·F·M·P) y el servidor (para validar). Banco = la cuenta de origen del comprobante termina en la cuenta de la que Kepler dice que salió el pago (la CLABE también sin su dígito verificador). Fecha = el mismo día. Monto = al centavo. Proveedor = nombre normalizado igual, con la única tolerancia del truncado del SPEI.
2. **Lo que no se pudo leer NO cuenta como coincidencia** (`sin_dato` ≠ `ok`).
3. **Lo decide el SERVIDOR, con cinco guardas**: las cuatro coincidencias contra el pago y su banco leídos de Kepler en ese momento; **lectura verificada** (recuperada por hash; una lectura que vino en el request se puede alterar); OCR `ok`; clave de rastreo no usada en otro pago; el pago sin otro comprobante validado. Firma `Sistema · 4 coincidencias` y `auto_validado = true`.
4. **Lo que difiere espera a una persona** en la pestaña «Con diferencias», con sus marcas. «Volver a comparar» recalcula contra lo que Kepler dice HOY (arreglar muchas veces es corregir el pago en Kepler).
5. **Nada anterior se valida solo**: sin `lectura_verificada`, «Volver a comparar» les pone las marcas pero nunca los valida.

**Se rechaza:** validar solo con el monto (es la señal que el placebo desacredita); tolerancias difusas en el nombre del proveedor (cada falso «ok» es un comprobante validado sin que nadie lo vea); decidir en la pantalla (se puede alterar); y backfill de comprobantes viejos (no se sabe si su lectura es la del modelo).

**Riesgo declarado, no medido:** si Kepler fecha el pago (`c9`) un día distinto al del SPEI, casi nada pasará solo — no es un error (cae a «Con diferencias»), pero se pierde el beneficio. Medirlo en prod es el primer paso después del despliegue.

**Enmienda 2026-10-04 (`[PC.7]`) — cada banco escribe su número de cuenta a su manera.** En las primeras pruebas en producción, todo pago de BanBajío salía con el banco en rojo: BanBajío pone la clave en el **centro** de un número de 12 dígitos (`2457` + `6506` + `0201`) y la regla leía por el final. **No se relajó** la coincidencia (aceptar cualquier cuenta del banco validaría pagos que salieron de otra): `formasDeCuenta()` declara el formato de cada banco y la comparación sigue exigiendo la clave exacta. Con la clave de Kepler presente se compara sólo contra ella, no contra la etiqueta más corta de Bancos. Un banco nuevo con formato propio es una línea más en `formasDeCuenta`, con su comprobante real como prueba. ⛔ **Y la lectura no se recorta**: la instrucción del OCR pedía «los últimos 4 dígitos», que en el Bajío son `0201` en todas las cuentas; el dato que se guarda es el número completo, y la regla decide cómo leerlo.

**Hereda:** ADR-016 (el motor decide de forma determinista; el LLM sólo lee el papel, nunca decide) · ADR-040 (read-only sobre el ERP) · ADR-056 (lo no medido se declara) · ADR-059 (cada número se arbitra con evidencia del mismo ERP).

---

## ADR-083 — La venta en firme del vendedor se cobra con el MISMO motor de precios que las cotizaciones

**Fecha:** 2026-10-04 · **Estado:** ⏳ propuesto · **Fase:** VTK (`/vendor/take-order`)

**Contexto.** Medido en prod (solo lectura, sucursal 04): la toma de pedido calculaba el precio de una unidad mayor como *precio de la pieza × factor* y sólo bajaba por los escalones de volumen de `product_volume_tiers`. Kepler tiene un precio PROPIO por peldaño: 1 paquete de 42029 (KINDER DELICE) cuesta **$131.99** en Kepler y la app cobraba **$170.10** (+29%); 1 caja de 70001, $1,586.23 contra $1,720.00. Telemarketing ya cotizaba con el precio correcto (`QuotePricingService`: escalera de Kepler por sucursal y peldaño + volumen + promociones por cantidad), probado en producción.

**Decisión (Francisco, 2026-10-04).** *"El origen de los precios es Kepler, utilizando los motores de descuento de volumen, de cliente y promociones; ya lo tocamos en cotizaciones, es sólo traernos el sistema que ya está probado."* El pedido del vendedor se tarifica con `QuotePricingService`; la operación es la misma, para clientes de menor volumen y con la venta en firme.

1. **Una sola escalera.** `QuotePricingService.ladders(knex, branch, skus|null)` arma la escalera de muchos SKUs con la misma lógica que `ladder()` de un SKU (que ahora la llama). La usan el cobro del renglón y la lista del vendedor (`rungs` en el catálogo con almacén), así lo que se ve es lo que se cobra. Equivalencia verificada contra la lógica vieja: suc 04 400/400, suc 07 300/300.
2. **IVA hacia atrás.** El precio del ERP ya trae impuestos; el pedido guarda `unit_price` sin impuesto. El **total** del renglón es el de Kepler y el subtotal se calcula hacia atrás con la tasa del producto. Sumarle el IVA encima lo cobraría dos veces.
3. **El total no se re-deriva.** `order_lines.erp_gross_total` guarda el total de Kepler y `recalcOrderTotals` lo respeta: rehacerlo desde `unit_price` (4 decimales, por pieza) perdía centavos ($131.99 → $131.98).
4. **Sin mínimo de compra** con el motor: Kepler vende desde 1.
5. **Si el motor no puede** (almacén sin sucursal Kepler, SKU sin escalera, peldaño sin precio) se cae al cálculo anterior, no se deja el renglón sin precio.

**Lo que se DECLARA y no se hace (ADR-056).** El regalo por cantidad (`free_goods`) no genera renglón hijo; el descuento del cliente (capa de documento, `kdud`) no se aplica todavía al pedido; la reserva de inventario y el bot de WhatsApp siguen con `resolvePriceForQty` y van a mostrar otro precio hasta migrarlos; varios productos traen `tax_rate = 0` en la lista de precios (42029, 70001, 57009), lo que no cambia el total cobrado pero sí el reparto subtotal/impuesto.

**Hereda:** ADR-016 (el motor pone el número; el vendedor no inventa descuentos) · ADR-040 (read-only sobre el ERP) · ADR-055/057 (la unidad se resuelve contra la escalera de ese SKU, no por rótulo) · ADR-056 · ADR-059 (el precio se arbitra con evidencia del mismo ERP y la misma sucursal).

## ADR-084 — Mega Talento entra a la Suite como el espacio Recursos Humanos: una persona, un lector de relojes, un libro de WhatsApp

**Estado:** propuesto 2026-10-06 (Fase RH). **Contexto.** Mega Talento (reclutamiento con bot de WhatsApp, asistencia de 12 relojes ZKTeco, incidencias y cierre semanal para prenómina) corre fuera de la Suite: API Express + front Angular + bot en Railway, un agente de Windows en una PC del corporativo, y su esquema en una base Postgres de Railway **compartida con otros cuatro sistemas**. Medido antes de decidir: (1) el "sistema del proveedor" del que el agente leía checadas es la **Fase CH de la propia Suite** (mismo esquema `hr.*`, misma carga del 2026-08-17: 129,461 vs 129,477 filas); (2) se escribieron **cuatro lectores** para los mismos relojes (un ZKTeco acepta una sola sesión TCP) y el único vivo corre en **una laptop**; (3) la Suite ya decidió que **el usuario ES la persona** (`[OR.0]`) y tiene el espacio Recursos Humanos `planned` y vacío, con `[ID.16]` bloqueado por falta de módulo; (4) Mega Talento expone en producción endpoints sin autenticación con datos personales.

**Decisión.**

1. **Persona = `identity.users`.** Los ~500 empleados del padrón de relojes entran como `kind='interno'`, `status='invited'` sin contraseña (o `terminated`), con `department_code`, `position_code` y `warehouse_code` mapeados **y validados por RH**. `hr.employees` se retira; `hr.device_enrollments` apunta a `identity.users`.
2. **Un solo lector de relojes:** el agente de Mega Talento, movido al monorepo y corriendo en el namespace `ingesta` de `md`, empuja a la API con llave que falla cerrada; latido de entrega con umbral en `CRON_JOBS`. Es la **excepción declarada** a "CERO importers": la marca del reloj no existe en el ODS.
3. **Los datos históricos entran por una carga única y verificada por corte**, no por un importer: se corre una vez, deja un reporte de cuadre, y si no cuadra no hay corte.
4. **Esquemas:** asistencia en `hr.*` (extiende la Fase CH); reclutamiento en `talent.*`; la conversación del bot en `whatsapp.*` (un solo libro). Permisos con prefijo `HR_*`, cada uno repartido por migración.
5. **Orden:** asistencia primero; reclutamiento y bot en el **mismo** corte (el bot escribe directo en candidatos). La app vieja queda de sólo lectura dos semanas tras cada corte.
6. **El portal de candidatos** son rutas públicas de `apps/view` con token firmado (patrón `/captura/:token`); el id del candidato deja de funcionar como contraseña.

**Se rechaza:** mantener Mega Talento o el bot como apps con entrypoint propio (estándar de la Fase CV); una tabla de empleados paralela a `identity.users`; dos lectores de relojes "mientras tanto"; sincronizar dos bases durante la transición; copiar el CSS y las pantallas tal cual en lugar de reescribirlas con `DESIGN.md`; migrar los esquemas de los otros sistemas que comparten la base de Railway.

**Consecuencias.** `identity.users` crece de ~130 a ~600 filas y `/admin/users` necesita distinguir "con acceso / sin acceso". La Suite gana asistencia real (la base de la nómina) y un segundo número de WhatsApp en `libs/whatsapp`. Al terminar se apagan tres servicios de Railway y un servicio de Windows, y se rota la contraseña de la base compartida.

**Hereda:** ADR-010 (`tenant_id` + RLS) · ADR-053 (el latido mide entrega) · ADR-054 (permiso = clave; declarar no es entregar) · ADR-056 (lo no medido se declara) · ADR-061 (el espacio se deriva del mapa de la suite) · ADR-081 (no hay tabla `tickets`; el patrón de reparto de permisos).

Plan, mapa de tablas y sprints en [`FASE_RH_MIGRACION_MEGA_TALENTO.md`](FASES/FASE_RH_MIGRACION_MEGA_TALENTO.md).

## ADR-085 — La factura de compra pasa sola si cuadra; lo que se queda en manos del auxiliar enseña al motor, nunca al revés

**Fecha:** 2026-10-06 · **Estado:** ⏳ propuesto · **Fase:** RE (RE.35–RE.41, `/compras/costo-por-compra`)

**Contexto.** El auxiliar de entradas valida a mano cada factura (RFC, nombre y régimen del emisor, RFC receptor, uso CFDI, forma y método de pago) y que la entrada cuadre con ella; con el expediente armado lo entrega a Finanzas. Medido en prod (sólo lectura, 2026-10-06): los siete datos fiscales ya existen en `fiscal.cfdis` y los checks fiscales pasan solos en el **99.3%** de las facturas ligadas; lo que frena la automatización es el **cuadre** factura-vs-entrada (diferencias de precio reales en las dos direcciones), la **falta de OC** (13.7%, concentrada en un usuario de captura) y que una factura cubra varias entradas. Kepler no guarda el UUID; su RFC falta en el 43% de las entradas y está mal en ~17%.

**Decisión (Francisco, 2026-10-06).**
1. **Regla v1:** pasa sola la entrada que cumple los checks fiscales, tiene OC y fecha de recepción, y cuadra con **diferencia < 0.25% y < $200**. Sin OC **no hay excepción**: cae al auxiliar y queda la traza de quién capturó. Meta de arranque: **60–70% automático**.
2. **Lo que cae al humano es material de aprendizaje.** Cada decisión se registra con la foto de los checks y un motivo de lista cerrada; un minero nocturno **determinista** propone reglas **tipadas** (parámetros, no código libre); cada candidata pasa un banco de pruebas sobre todo el historial con **cero aprobaciones que el humano habría devuelto**, corre en sombra, y la activa una persona distinta de quien la propuso. Toda auto-aprobación queda sellada con su regla y versión.
3. **Sin huecos:** auditoría por muestreo de lo automático con suspensión automática de la regla si una muestra se devuelve; precisión por regla; candado diario de que cada entrada cae en **exactamente un** cubo (`auto` · `revisar` · `sin_cfdi_aun` · `fuera_de_alcance`); deriva del proveedor → humano.
4. **No se aprende:** receptor, uso CFDI, método↔forma, cancelación y OC obligatoria cambian sólo por decisión humana con ADR.
5. **La liga entrada → CFDI sale del documento que ya se sube:** UUID por búsqueda de texto en el PDF (o del XML), guardada en `fiscal.cfdi_assignments` (MAT.1, ya existe y hoy está vacía) con `match_source = uuid_documento`. Kepler no guarda el UUID y ContPAQi asocia el CFDI a pólizas, no a entradas (medido). El emparejamiento por importe y fecha queda sólo como sugerencia.
6. **Correctivos al origen:** el aprendizaje también señala **quién y dónde** se origina el error (sin OC, RFC mal tecleado), para corregir la captura en Kepler en vez de aflojar la regla.

**Rechazado:** abrir la tolerancia o exentar la OC para llegar al 90% (convierte hallazgos de control en aprobaciones invisibles); fine-tunear o dejar que un LLM apruebe (ADR-016/021: el LLM sólo clasifica el texto libre y redacta); ligar por el RFC de Kepler (no es identidad); dar por «vigente» un CFDI cuyo estatus nadie verificó.

**Hereda:** ADR-016 (el motor decide, el LLM fuera del dinero) · ADR-021 (aprendizaje determinista, colector antes que learner, pin humano) · ADR-040 (read-only sobre el ERP y ContPAQi) · ADR-056 (lo no medido se declara; un gate sin prueba negativa es una intención) · ADR-065 (preparar ≠ autorizar). Detalle y cifras en [`FASE_RE` §RE.35–RE.41](FASES/FASE_RE_RECEPCION_MERCANCIA.md).

**Evolución (2026-10-06, decisiones de Francisco):** (1) **el CFDI manda sobre el OCR** — si el CFDI está ligado de forma exacta y cuadra con Kepler, la entrada pasa aunque el OCR haya leído mal el total del papel (RE.35.6); el OCR identifica, no arbitra importes. (2) **Regla R-v2**: el papel archivado vale por su **sello de recibido** y su **firma**; si el OCR ve que faltan, el expediente no pasa solo; sin dato (lecturas anteriores) no bloquea (RE.35.7).

**Evolución (2026-11-10, Regla R-v3, RE.62):** **la nota de crédito se liga por `CfdiRelacionados`, no por importe.** Hasta R-v2 una factura mayor que la entrada «cuadraba» con cualquier nota del mismo emisor que hiciera cuadrar dentro de la tolerancia y fuera única. Medido en la bandeja de prod: de 42 «nota de crédito ya aplicada», **36 usaban la nota de otra factura**; de 25 «pasa sola», **23 pasaban así**; una misma nota explicaba hasta 4 entradas, y una nota nueva de tamaño parecido volteaba veredictos (incluso uno que tenía su nota correcta). La llave existe: el 98% de las notas de 2026 traen `CfdiRelacionados` en `fiscal.cfdis.xml`. Ahora: (1) se descuentan sólo las notas vigentes cuyo CFDI relaciona **esta** factura y a ninguna otra (TipoRelacion 01 o 03; 04 y 07 no rebajan una factura); (2) una nota que relaciona varias facturas se **dice** y no se descuenta, porque el CFDI no reparte su monto; (3) la coincidencia por importe queda **sólo como sugerencia** para notas sin relación y **nunca hace pasar**; (4) «cobrar nota de crédito» se afirma sólo por lo que queda después de las notas propias y cuando nada a la vista podría cubrirlo; (5) el historial de la aprobación en lote nombra la nota. Mismo principio que el punto 5 de arriba: el emparejamiento por importe es sugerencia.

**Evolución (2026-11-10, RE.63 — informativo, no cambia la regla):** el expediente dice **dónde está la rebaja** —en Kepler (X-D-55/40 que `kdxf` aplicó a la entrada, sin canceladas), en el CFDI (notas que relacionan su factura), en los dos o en ninguno— y la **consecuencia en netos** (entrada − notas Kepler contra factura − notas CFDI). Se compara por entrada y no nota por nota porque Kepler y el proveedor no registran la misma nota (Kepler captura el descuento pactado; el proveedor timbra otro monto). Sin factura ligada el lado del SAT se declara no medido. Medido desde agosto: 147 compras con la nota sólo en Kepler, 50 sólo en el CFDI, 193 en los dos. ⚖️ **Pendiente de decisión (Francisco/Edgar):** si el cuadre E1 debe comparar netos —hoy compara la factura menos sus notas CFDI contra la entrada bruta, sin descontar las notas que Kepler ya aplicó.

**Evolución (2026-11-10, Regla R-v4, RE.65 — decisión D1 de Edgar):** el cuadre mira las notas de los dos lados **en netos** (entrada − notas de Kepler contra factura − notas del CFDI), y **asimétrico**: la factura **no pasa sola** si con las notas Kepler pagaría **más** de lo que el proveedor factura neto (dinero que se perdería); **pasa** si los netos cuadran aunque el bruto no; si Kepler pagaría **menos** (descontó y el proveedor no ha timbrado su nota) **no cambia** —la factura está bien y el CFDI lo pide Compras—. Rechazado: netos parejos, que detenían 108 facturas que el auxiliar no puede arreglar. Medido: 17 cambios de cubo (12 a revisar, 5 a pasa sola). Se informa a Francisco, dueño de la regla v1. **RE.66** corrige la fuente de las notas de Kepler: el «blanqueo» de la entrada de sucursal cuyo pago va por la copia del CEDIS es **traslado**, no rebaja.

**Evolución (2026-11-10, RE.68/RE.69 — «retiremos el importer y el cron. todo del ods», Edgar):** las notas de crédito y devoluciones salen de la vista `analytics.v_purchase_adjustments` (derive-no-copy, todas las sucursales, sin canceladas); el clasificador y la regla del traslado viven SÓLO en la vista y el primitivo de RE.64 la lee. Tres decisiones: (1) **el traslado se decide por nota**, no por aplicación — las notas de cierre del corte cubren muchas entradas y una aplicación parcial dentro de ellas no es rebaja (medido: Neto $0 falso 169 → 130); (2) **proveedor interno = código `TI000`–`TI009`** de Kepler (las 10 sucursales/CEDIS; `kdxd` no trae marca, `c12` es el grupo contable): sus notas son traspasos y quien analiza descuentos o margen las excluye; (3) **el apareo de gemelas corre al aviso `caja_fuente` con una firma de las entradas**, no por reloj — el aviso llega con cualquier documento (15 en 90 s), así que sin firma sería más caro que el cron. La aprobación en lote conserva su liga escrita (`entrada_c39`, D2).

---

---

## ADR-086 — El trabajo de piso del pedido se hace en la Suite; Kepler recibe UNA captura del resultado

**Fecha:** 2026-10-06 · **Estado:** ⏳ propuesto · **Fase:** GP (`/almacen`, gestión de pedidos)

**Contexto.** En Kepler el pedido (`U-D-40`, telemarketing o sucursal) se surte, checa y embarca con **hojas impresas**, y las pantallas de *Estatus Surtido / Checado / Embarque* pierden la vista del pedido en cuanto avanza: la historia sólo se recupera en *Salida por Embarque*. Medido en prod (solo lectura): Kepler guarda las cuatro cantidades por renglón (`kdm2.c51`–`c54`) y los tres responsables (`kdm1.c100/c102/c103`), pero **no la hora de cada etapa**, y el estatus del renglón no se actualiza.

**Decisión (Francisco, 2026-10-06).** Opción A de tres:
1. **El pedido sigue naciendo y viviendo en Kepler.** La Suite lo lee del ODS como **vista derivada** (regla principal: cero importers).
2. **Surtido, checado y embarque se ejecutan en la Suite**, sin papel. Cada paso es un **evento propio** (quién, cuándo, cantidad por renglón): dato HITL que no existe en ningún ERP, así que es tabla real legítima.
3. **El almacenista captura a Kepler una sola vez** el resultado (cantidades + responsables). **La Suite no escribe en Kepler.**
4. **La Suite cuadra** su registro contra lo que aparece después en `kepler_ods`: diferencias de captura y pedidos que avanzaron en Kepler sin pasar por la Suite van a una bandeja, no se corrigen solos.
5. El motor de surtido **se reusa** (`commercial-picking`, ADR-067) agregándole un origen Kepler; no se construye otro.

**Rechazado:** (B) escribir el estatus y las cantidades directamente en Kepler — *"en algún futuro, cuando la Suite domine el 99% de las funciones consultivas, comenzaremos con las operativas; será historia de otro momento"*; (C) sólo medir y dejar el papel, porque no cumple el objetivo.

**Lo que se DECLARA (ADR-056).** No hay línea base histórica de tiempos por etapa (Kepler no la guarda): se mide desde el piloto. El porcentaje de surtido completo no se publica mientras pedida y surtida puedan venir en unidades distintas.

**Hereda:** ADR-040 (read-only sobre el ERP) · ADR-067 (surtido por olas, sin apartar existencia) · ADR-056 · ADR-057 (unidad). Plan en [`FASE_GP`](FASES/FASE_GP_GESTION_PEDIDOS_ALMACEN.md).

---

## ADR-087 — Bodega y piso de venta son zonas de UN almacén; la ubicación se separa en tres capas y la cantidad por ubicación va al final

**Fecha:** 2026-10-06 · **Estado:** ⏳ propuesto · **Fase:** WMS (addendum §12) + GP

**Contexto.** Kepler no gestiona ubicaciones. En cada sucursal la bodega y el piso de venta están en el mismo edificio, Kepler lleva una sola existencia para los dos, y un mismo producto vive en ambos. La Suite tiene desde WMS-REC las tablas `warehouse_bins` y `stock_lot_locations`, pero en prod están vacías (1 fila cada una). La ubicación por etapa del pedido existe en Kepler (`kdm2.c59/c60/c61`) y no se llena: PH 0%, Canindo 99% relleno.

**Decisión (Francisco, 2026-10-06; propuesta de Claude).**
1. **Bodega y piso de venta = zonas del mismo `commercial.warehouses`**, no dos almacenes: subir producto al anaquel no es un traspaso que Kepler registre.
2. **Tres capas**, como los WMS líderes: **ubicación física** (jerarquía + tipo de zona + secuencia de recorrido + dígito verificador), **asignación** producto × ubicación × papel con mínimo/máximo (nueva), y **cantidad por ubicación**.
3. **La cantidad por ubicación se difiere** hasta que las dos primeras capas se usen, porque exige escanear cada movimiento; sin eso se desvía del ERP. Enmienda WMS.5, que la planeaba al surtir.
4. **Las ubicaciones móviles** (carretas, tarimas, estibas) son un tipo de zona del mismo catálogo.
5. **La reposición del anaquel** es una tarea del anaquelista, ligada a planogramas de Trade y a la lista de faltantes (FLT).
6. Piloto en PH.

**Rechazado:** dos almacenes por sucursal (bodega / tienda), porque rompe el cuadre con Kepler; cantidad por ubicación desde el día uno, porque repite el relevo "operador anota, nadie registra".

**Hereda:** ADR-044 (Kepler = SoR de la cantidad; la app dueña de la ubicación) · ADR-086 · ADR-056 (lo que no tiene cantidad por ubicación no la dibuja). Detalle en [`FASE_WMS` §12](FASES/FASE_WMS.md).

---

## ADR-089 — El pedido de preventa cruza dos sistemas: la Suite lo surte y lo entrega, Kepler lo cobra, y la liga la hace quien entrega

**Fecha:** 2026-10-08 · **Estado:** ⏳ propuesto · **Fase:** MCP (Mesa de Control de Preventa)

**Contexto.** El vendedor levanta el pedido de preventa (`PD-`) en `apps/vendor` y vive en `commercial.orders`. Medido en prod (solo lectura): 27 pedidos de preventa "confirmados", **los 27 con la fecha de entrega vencida y ninguno pasó nunca por una ola de surtido**. Pero al menos 7 de Yurécuaro **ya estaban cobrados** en Kepler (Caja 3, con la clave del cliente): el flujo real ocurre por fuera y la Suite no se entera. Además el `fulfill` de hoy emite CFDI y descuenta `commercial.stock`, lo que con el cobro en Kepler duplicaría la venta.

**Decisión (Francisco, 2026-10-08).**
1. **Levantado y surtido en la Suite** (surtido en cuanto el pedido llega, con el motor de GP).
2. **Cobro en Kepler**: la cajera emite el documento a nombre del cliente al recibir lo surtido. La Suite **lo lee** del ODS (`analytics.erp_sale_tickets`), nunca lo crea.
3. **La liga pedido↔documento la hace quien entrega** (repartidor o vendedor), eligiendo en su celular entre los documentos del cliente. Sólo la liga es dato propio (`commercial.order_kepler_documents`, una liga viva por pedido y por documento; desligar cierra la fila, no la borra).
4. **Guía de carga por ruta**, impresa y firmada por el repartidor; **liquidación contra la guía** (efectivo con arqueo + transferencia con referencia). Sustituye la tira de ingresos reimpresa.
5. **La entrega de conformidad no factura ni mueve inventario** (transición propia, no el `fulfill` de hoy).
6. **No entregado** → sale otro día con el mismo documento; **máximo 2 reintentos**, después devolución + NC en Kepler (la Suite lo señala, no lo hace).
7. **Cliente sin clave de Kepler no se surte**: va al embudo de altas (módulo aparte).

**Rechazado:** que la Suite elija el documento sola por cliente+fecha (hay clientes con 2 y 4 tickets posibles en el mismo periodo); que la cajera anote el folio `PD-` en Kepler (innecesario si liga quien entrega); copiar el ticket a una tabla (regla principal: cero importers).

**Lo que se DECLARA (ADR-056).** Las claves de cliente de Kepler son **por sucursal**: con la clave de otra sucursal no se busca (`cliente_de_otra_sucursal`). Una sucursal sin tickets de Kepler en el ODS (Morelia Madero, Wincaja) se declara `sucursal_sin_documentos`, no "sin cobro". El total del renglón del pedido trae impuesto y el del ticket no: se comparan cantidad y precio unitario, nunca importes.

**Hereda:** ADR-040 (read-only sobre el ERP) · ADR-086 (trabajo de piso en la Suite) · ADR-067 (surtido por olas) · ADR-027 (cortes del repartidor) · ADR-056. Plan en [`FASE_MCP`](FASES/FASE_MCP_MESA_CONTROL_PREVENTA.md).
## ADR-090 — Ubicaciones: código de 5 caracteres, módulo propio con permisos propios, cantidad sólo en reservas y rotación por fecha de entrada

**Fecha:** 2026-10-08 · **Estado:** ⏳ propuesto · **Fase:** UB · **Enmienda:** ADR-087 §3

**Contexto.** ADR-087 dejó el modelo de tres capas sin código ni dueño de permisos. Hoy las ubicaciones cuelgan de `COMMERCIAL_INVENTORY_VER/RECIBIR/ASIGNAR`, y `ASIGNAR` es la clave que arma los equipos de conteo. Francisco pidió un módulo con captura masiva, excedente, rotación y mantenimiento. El excedente necesita saber **qué hay en cada reserva**, cosa que ADR-087 §3 había diferido. Y `stock_lots.received_at` se sobrescribe en cada upsert, así que no puede ser la fecha de entrada.

**Decisión (Francisco, 2026-10-08; propuesta de Claude).**
1. **Código `[T|B][pasillo A–Z][rack 01–99][nivel 1–6]`**, guardado en partes (zona, pasillo, rack, nivel) y validado. Reemplaza §12.2 (`B01`/`T01`) y la lectura de §12.5 (`BC110` con posición). Carretas `C`, espera `E`, contenedores `K` y estibas son otra familia en la misma tabla.
2. **Módulo "Ubicaciones"** propio dentro del proyecto Almacén, con tres claves: `ALMACEN_UBICACIONES_VER`, `_ACOMODAR` y `_GESTIONAR`. Se reparten **en la misma entrega** que las crea.
3. **La cantidad por ubicación se prende sólo en reservas** (excedente). La posición de surtido sigue sin cantidad. Su ocupación se **estima** (existencia Kepler − Σ reservas) y se publica como estimado.
4. **Rotación por fecha de entrada (PEPS)**: `entered_at` por acomodo en reserva, que no se sobrescribe. Si una reserva más nueva caduca antes, el sistema avisa sin reordenar.
5. **Se extienden** `warehouse_bins` y `stock_lot_locations`; se crean sólo `bin_assignments`, `bin_history` y `location_tasks`. No hay tabla paralela de ubicaciones.
6. **Mantenimiento sin borrado**: bloquear, dar de baja (sólo vacía), recodificar y fusionar, todo con bitácora.
7. **La ubicación guarda producto + presentación** (peldaño 1/2/3 de la escalera `kdii` de ESA sucursal). Cada presentación tiene su lugar fijo, su mín/máx y su reserva; la reposición puede ser "abrir caja". Sin factor, el estimado se declara no medido.

**Rechazado:** reusar `COMMERCIAL_INVENTORY_ASIGNAR`, porque mezcla armar equipos de conteo con recodificar el almacén; PEPS sobre `stock_lots.received_at`, porque sería falso sin dar error; cantidad en la posición de surtido desde ahora, por la misma razón de ADR-087; convertir sola la ubicación de Wincaja, porque `BC110` cae en nivel 0.

**Hereda:** ADR-087 · ADR-044 · ADR-086 · ADR-056. Plan en [`FASE_UB`](FASES/FASE_UB_UBICACIONES.md).

---

## ADR-091 — Comisiones y viáticos de logística se liberan por viaje cerrado con documentos de Kepler y se pagan por Gastos

**Fecha:** 2026-10-09 · **Estado:** ⏳ propuesto · **Fase:** EMB · **Hereda:** ADR-086 · ADR-056 · ADR-016

**Contexto.** Logística paga comisión y viáticos como gasto en Kepler (conceptos `075`/`128`, cuenta 602-015), un gasto por persona cada 14 días, sin decir qué viajes paga: 154 de 159 gastos de 90 días no tienen vale en la Suite. La nómina de logística de la Suite (`logistics.liquidations`) está vacía y no pagaría nada (EMB.20, EMB.23). Kepler no registra la entrega: el embarque dice `EMBARCADO` en el 100%.

**Decisión (usuario, 2026-10-09; propuesta de Claude).**
1. **La parada se cierra con el documento de Kepler cuando existe.** Traspaso: la recepción `U-A-50` en la sucursal destino por el mismo importe (94% de cobertura medida). Carga a camión de ruta: al embarcarse. Cliente: Kepler no confirma a tiempo (factura antes de salir, cobro 7–21 días después), así que la cierra **la entrega que registra el chofer en la Suite**.
2. **El viaje se libera cuando ninguna parada está pendiente.** Un faltante en un traspaso retiene sólo esa parada, como diferencia con su propio aviso.
3. **Lo liberado se paga por Gastos**: un vale por persona y corte de 14 días, con renglones = viajes liberados, firma de quien autoriza y de quien recibe. Cada guía-persona-concepto se paga una sola vez.
4. **Viáticos a todos los que viajan** por la regla de horario (EMB.19), comida a $100. **Maniobra de carga** ($30 por cargador) también en las cargas a camión de ruta.

**Rechazado:** encender `/logistica/payroll` (duplica el flujo de Gastos que ya se usa y paga $0 hoy); usar la factura como prueba de entrega (sale antes del viaje); esperar al cobro (llega tarde y sólo en la mitad); cruzar `TI###` por número de sucursal (da 5% en vez de 94%: la equivalencia vive en `pv_suc_ip`).

**Fuera:** apoyos fijos sin viaje y el tratamiento fiscal (gasto contra nómina), a confirmar con Contabilidad. Plan en [`FASE_EMB_PAGO_POR_VIAJE`](FASES/FASE_EMB_PAGO_POR_VIAJE.md).

---

## ADR-092 — La Suite escribe la requisición en Kepler clonando un documento del propio ERP, en la unidad que ya tiene y sin convertir

**Fecha:** 2026-10-13 · **Estado:** ⏳ propuesto · **Fase:** KR · **Supersede en parte:** ADR-016 · **Hereda:** ADR-056 · ADR-040 · ADR-055 · ADR-057

**Contexto.** La requisición de compra se captura **dos veces**: en la Suite (`/compras/pedido` → `/compras/requisiciones`) y a mano otra vez en Kepler. ADR-016 lo prohibía arreglar — [`FASE_RA` §226](FASES/FASE_RA_REABASTECIMIENTO.md): *"HITL sobre requisición propia, nunca write a Kepler"* — y [`FASE_RA_BENCHMARK` §85](FASES/FASE_RA_BENCHMARK_ENTERPRISE.md) ya había previsto el caso: *"fuera de scope **hasta decisión explícita**"*. Ésta es esa decisión, tomada por Edgar el 2026-10-13. **Esto NO abre la puerta a escribir a Kepler en general:** autoriza UN documento, `X-A-30`, desde UN lugar.

**Decisión (usuario; propuesta y medición de Claude).**

1. **Se clona un documento que el ERP ya aceptó, no se construye la fila.** Las 200 columnas de `md.kdm1` son `NOT NULL` (y las 70 de `md.kdm2`): construir exigiría inventar valores para doscientas columnas que nadie decodificó. Se copia una requisición real y se pisan **sólo** los campos de negocio.
2. **El folio se deriva con `MAX+1` y no hay contador que tocar.** `md.kdfolio` sólo lleva prefijos del punto de venta (`PD-`, `PD26-`) y no tiene fila para `XA3001-`. La llave primaria `(c1..c6)` hace que una carrera por el mismo folio **rebote sola y sin daño**; por eso tampoco se toma `LOCK TABLE`, que bloquearía todas las capturas de un ERP en uso activo.
3. **⭐⭐ La cantidad se escribe en `CJA`, tal como la tiene la Suite, SIN convertir** (enmendado el 2026-10-14; la primera redacción mandaba resolver la unidad del ERP y contrastarla). Tres mediciones lo decidieron: **Kepler no convierte entre documentos** —de las 22 requisiciones históricas en `CJA`, las 22 llegaron a entrada de inventario con razón **1.0000** y unidad preservada—; el contraste comparaba **universos distintos** (`kdm2.c58` es el empaque *de esa compra*, `kdii.c84` la caja *del producto*); y el factor para convertir **no se pudo fijar en tres intentos**. **La fidelidad a la convención del ERP no vale una multiplicación que no se puede verificar.**
4. **Lo que se pierde se DECLARA:** en el documento la unidad dirá `CJA` mientras la ficha dice `PAQ` (508 de 714 SKUs), `PZA` (154) o `KG` (39). Es **visible**, y la cantidad significa exactamente lo que la persona capturó — al revés que una conversión mal hecha, que se ve perfecta en pantalla.
5. **La idempotencia la hace quien llama, no el sink.** Un sink entrega lo que le dan: el 2026-10-13, antes de que existiera un botón, la misma requisición salió **cuatro veces** y dejó cuatro documentos vivos — en una ronda, **$175,608.84 pedidos a un proveedor real para una necesidad de $87,804.42**. `purchase_requisitions.kepler_folio` + índice único parcial (mig `20261013140000`) es el candado.
6. **El empuje cuelga de APROBAR y no puede voltear la aprobación.** Al aprobar y no al armar, porque un borrador rechazable no se puede borrar de Kepler. Y nunca lanza: la aprobación ya está commiteada, y un ERP caído no puede frenar las compras. **El lote no empuja**: 200 escrituras en una petición HTTP darían timeout sin dejar saber cuáles salieron.
7. **Tres candados independientes para encenderlo**, y el de la base manda: `GRANT INSERT` sobre `md.kdm1`/`kdm2`, `KEPLER_PUSH_URL`, y el binding del puerto. Estar ligado **no** es estar encendido.

**⛔ Lo que NO autoriza: el traspaso.** Es el **73 % del volumen** (360 requisiciones, $11.8M) y **Kepler no tiene documento que lo reciba**: `N-A-6`/`N-D-6` están declarados en `kdmm` y con **cero documentos en las nueve sucursales**. Lo que la Suite llama *requisición de traspaso* es una solicitud, y Kepler registra el movimiento (género `U`), no la solicitud. Se **declara en pantalla**, no se simula.

**Rechazado:** imponer `c11='CJA'` (escribe un documento que el ERP acepta y que significa otra cosa que los otros 17,786); escribir sólo las líneas resueltas (deja un pedido incompleto **que parece completo**); caer a una unidad por defecto (es el error de 50×); **borrar la regla de ADR-016** en vez de superseder-la — un ADR borrado se lleva el *porqué*, y quien encuentre el adapter dentro de seis meses lo leería como permiso general.

**Abierto:** por qué Kepler se niega a dar de baja un documento escrito así (dos hipótesis medidas y refutadas: las columnas de etapa están en cero en los 17,810 renglones, y el puntero al padre está vacío en las 3,110 requisiciones). ⭐ **Criterio de aceptación: un documento que no se puede cancelar es peor que uno que no se puede crear.** Plan en [`FASE_KR`](FASES/FASE_KR_REQUISICION_A_KEPLER.md).

---

## ADR-093 — El movimiento de caja lo registra la máquina, y el humano pasa a revisar EXCEPCIONES; el par contable sigue saliendo sólo del documento

**Fecha:** 2026-10-16 · **Estado:** ⏳ propuesto · **Fase:** CG · **Supersede en parte:** ADR-070 §8.5 regla 1 · **Hereda:** ADR-056 · ADR-040 · ADR-053 · ADR-059

**Contexto.** ADR-070 §8.5 escribió como regla 1: *«⛔ Nada se guarda sin que un humano lo vea. El motor propone, el humano confirma — es el patrón de la casa (ADR-016) y aquí además hay dinero»*. Edgar la deroga para este camino el 2026-10-16: *«nada de registrar movimientos a mano en `/finanzas/caja-general`… automatiza el 100 % del llenado de los movimientos pasados, actuales y futuros»*, reafirmando el pedido del mismo día (*«cero procesos manuales»*).

⭐ **La regla vieja no era un principio, era una compensación — y lo que compensaba ya no existe.** Se escribió cuando el movimiento se **tecleaba** y el motor *adivinaba* campos. Desde `[CG.20]`/`[CG.21]` el movimiento **nace de un documento del ERP** y su cuenta sale de **la póliza de ese mismo documento**, no de una inferencia. El humano no estaba validando un juicio del motor: estaba **retecleando un acuse**. Medido el 2026-10-16 sobre la bandeja en alcance (130 movimientos, $530,341.82), corriendo el resolvedor real fila por fila: **117 (90.0 %) se resolvían sin que nadie eligiera nada**, y **113 de esos 117 por la póliza del propio documento**. Y el costo de exigir el clic estaba medido: el libro llevaba **89 movimientos capturados contra 110 pendientes**, con el **78 % del rezago en un solo día**, y el corte `CC-2026-00002` cerró con un esperado **negativo de −$149,915.32** porque los gastos entraban y los ingresos no.

**Decisión (usuario; medición y propuesta de Claude).**

1. **El autollenado escribe sin supervisión, y escribe por EL MISMO camino que la pantalla.** `CajaAutollenadoService` no tiene resolvedor propio: llama a `movimientosPendientes()` (que corre `resolverCuentas()`) y confirma con `crearLote()`, el método del botón. ⛔ **Un motor paralelo está prohibido acá**: `[CG.27-B.0]` ya encontró la bandeja y el autofill clasificando distinto el mismo movimiento por tener cada uno su copia del matcher.
2. **Lo que el motor automatiza es el CLIC, no el criterio.** Si `resolverCuentas()` no llega a un par `(cuenta, concepto)` sin que alguien elija, el movimiento **no se registra**: se declara con su motivo. El motor nunca elige una cuenta.
3. **⛔ El humano no desaparece: cambia de lugar.** Deja de confirmar lo que el ERP ya dijo y pasa a tres cosas que la máquina no puede: **contar el efectivo** (arqueo ciego), **autorizar el corte** (doble llave, y quien cierra no autoriza) y **resolver las excepciones** que el motor declara. La revisión no se elimina — se concentra donde hay juicio.
4. **Tres frenos duros sobreviven a la automatización**, y los tres son los que ya existían: fecha futura (`[CG.24]`), ningún movimiento sin vincular (`[CG.124]`), y el lote espeja al ERP sin aceptar montos contados (`[CG.48]`). Se agrega un cuarto: **un piso de alcance** (`2026-10-10`, el último día del Access), sin el cual el motor escribiría 13,206 movimientos por **$162,080,748.92** que ya están conciliados del otro lado.
5. **La máquina firma con cuenta propia** (`svc_caja_autollenado`, `kind='servicio'`, sin contraseña). Sin eso el libro no puede contestar *«¿esto lo puso una persona o el motor?»*, y esa pregunta es la que permite medir la tasa de corrección por fuente (ADR-070 §8.5 regla 4).
6. **Arranca apagado y simula por default.** `ENABLE_CAJA_AUTOLLENADO` debe valer `'true'`; el endpoint sin `?aplicar=1` contesta **qué haría** sin escribir una fila. Desplegar no puede ser, por sí solo, empezar a registrar dinero.

**⛔⛔ Rechazado por medición, y queda escrito para que nadie lo reconstruya: usar el Nivel 2 (lo que contabilidad ya posteó) para rellenar lo que la póliza no cubre.** Parecía el siguiente paso natural de ADR-070 §8.3. Control sobre los 120 pendientes donde la póliza SÍ resuelve —o sea donde hay respuesta correcta contra la cual medir—: la historia de `analytics.expense_entries` coincidió en **0 de 120 (0.0 %)**, discrepó en 25 y no propuso en 95. ⭐ Y la causa no es ruido: **contestan preguntas distintas**. La póliza del pago dice `201 PASIVO A PROVEEDORES` (el pago **salda** un pasivo); la historia dice `602-013`, `611-002`, `611-006` (dónde se **devengó** el costo). Las dos son correctas, y usar la segunda habría registrado cada pago como si fuera el gasto original — **contando el costo dos veces**. El testigo del mismo grano lo confirma: para esos mismos beneficiarios, la póliza de sus documentos hermanos postea `201` en el **96.0 % / 98.6 % / 99.6 %**.

**⭐ Y el corolario que vuelve innecesaria una capa entera:** lo que hoy no resuelve, **resuelve solo**. La cobertura de `analytics.v_caja_doc_contracuenta` sube con la edad del documento — **90.5 % a 0-2 días · 99.4 % a 3-7 · 100.0 % a 8-30 · 99.8 % a +30** — porque la póliza se postea unos días después. ⇒ **el mecanismo correcto es REINTENTAR, no adivinar**, y por eso esto es un cron cada 15 minutos y no un botón.

**Rechazado también:** un permiso nuevo para disparar el autollenado (reusa `FINANCE_CAJA_GESTIONAR`: hace exactamente lo que ese permiso autoriza, y uno nuevo nacería repartido en 0 roles, como `[ETQ-AVISOS.3]`); automatizar los documentos mal fechados por Kepler (entrarían al libro en un mes que no llegó — se corrigen allá, ADR-040); y **borrar** la regla 1 de ADR-070 en vez de superseder-la en parte — borrarla se lleva el *porqué*, y quien encuentre el cron dentro de seis meses lo leería como permiso general para escribir dinero sin revisión.

**Abierto, y no se arregla con código:** `[H9]` — **por qué Kepler dejó de registrar depósitos `U-A-5` el 12-oct** (de ~90-115 por semana a **3**, con el feed sano y las salidas normales). Mientras eso siga así, la bandeja se vacía sola y un autollenado sano va a reportar cero con toda razón. Por eso el latido distingue «no había nada» de «no pude con nada» — pero **el latido no sustituye la pregunta en operación**.

---

## ADR-094 — La obligación de pago se DERIVA de la deuda viva de Kepler, y la autorización es liberar el día, no un acto por documento

**Fecha:** 2026-10-16 · **Estado:** ⏳ propuesto · **Fase:** TP · **Supersede en parte:** ADR-064 (el calendario sólo consume obligaciones **capturadas** y autorizadas en su módulo de origen) · **Hereda:** ADR-065 · ADR-056 · ADR-059 · ADR-040

**Contexto.** ADR-064 fijó que el Calendario es un **consumidor**: cada obligación nace precargada y autorizada en su módulo de origen, y el calendario sólo le asigna una fecha. La tesis se sostiene; lo que no se sostuvo es el **alcance** que produjo. Medido en prod el 2026-10-16 (sólo lectura): la deuda de proveedor en Kepler es de **2,960 documentos / $136,322,731 / 377 proveedores**, y lo que el calendario puede programar son **37 obligaciones / $2,738,088** — todas creadas ese mismo día por `[TP.15]`. **Cobertura: 2.0 %.** Los otros dos orígenes están vacíos por la misma causa: `budget.expense_obligations` tiene 312 filas y **todas en `propuesta`** (el calendario sólo consume autorizadas), y `finance.financial_commitments` tiene **0 filas**.

⭐ **La causa no es que falte capturar: es que se eligió capturar lo que ya está derivable.** La obligación llega hoy por `/compras/obligaciones` → Entregas, un camino que **sólo existe para mercancía que pasa por Compras**. Un flete, un servicio o un crédito bancario no tienen por dónde entrar. Y el propio `[TP.15]` ya lo había escrito como pendiente: *«la opción B (elegir desde la deuda de Kepler lo que no pasa por Entregas: servicios, fletes)»*.

⚠️ **El punto fino que esto obliga a decidir.** `[TP.15]` ancló la autorización en un acto concreto — `authorized_by` = quien aceptó el renglón de la entrega, *«aceptar el papel es la autorización para programarlo»*. Una factura **derivada** no tiene ese acto: nadie la aceptó, está en Kepler porque se devengó.

**Decisión (usuario, 2026-10-16; medición y propuesta de Claude).**

1. **Cuarto origen `kepler_payable`, derivado y sin importer.** Sale de `analytics.v_supplier_payables` (que ya deriva de `kepler_ods.kdxe`/`kdxf`), con las mismas cuatro llaves que `assertKeplerBalance` ya usa para topar el monto: `sucursal · doc_tipo · doc_sub · folio` + proveedor. ⛔ No se materializa una segunda tabla de deuda: ya existe una y el ERP es su dueño (ADR-040).
2. **⭐ La autorización es LIBERAR EL DÍA, no un acto por documento.** Programar un pago pasa a ser una **propuesta**; el compromiso nace cuando Gerencia/Dirección libera el lote con `FINANCE_PAYMENT_CALENDAR_AUTORIZAR` — las dos firmas que ADR-065 ya construyó, con su folio y su instrucción a Caja General. **Se rechaza un paso de aceptación propio** (ver abajo). `[TP.15]` no se deroga: lo que entra por Entregas conserva su `authorized_by`, que es información **adicional**, no un requisito del que carezca lo derivado.
3. **La reserva no se muda de lugar.** Sigue en `finance.payment_allocation_items`, igual que para los tres orígenes existentes. Para el origen derivado **no hay tabla propia que actualizar**, así que `recalcObligation` lo saltea y el disponible se calcula al vuelo: `pendiente`(Kepler) − reservado(items) — que es literalmente la cuenta que `assertKeplerBalance` ya hacía.
4. **La llave del origen derivado es un UUID determinístico** (`md5('kepler_payable|'||sucursal||…)::uuid`), porque `payment_allocation_items.obligation_id` es `uuid` y la llave natural de la deuda es compuesta. **Se rechaza cambiar el tipo de esa columna**: toca los tres orígenes vivos para resolver un problema que una función determinística resuelve sin migrar datos.
5. **Dedupe por las cuatro llaves `kepler_*`, y manda la capturada.** Medido: las 37 obligaciones capturadas traen **todas** la llave completa (la dejó la mig `20261016002604`) y **las 37 casan** con deuda viva — sin dedupe serían 37 duplicados exactos. La capturada gana porque aporta lo que la vista no tiene: fecha negociada, acuerdo y `authorized_by`.
6. **Los acreedores internos (`TI*`) se excluyen: no son deuda.** Son las sucursales dadas de alta como proveedor — traspasos entre almacenes. Son **58 documentos / $1,155,161** que estaban inflando el denominador.
7. **Los compromisos financieros también se derivan.** Medido: los **41 documentos / $38,012,268** que no clasificaban como mercancía ni servicios son créditos BBVA y BanBajío, préstamos de personas físicas y tarjetas de crédito — es decir, el origen `financial_commitment` (hoy **0 filas**) es derivable con la misma mecánica. Se daba por hecho que dependía de captura manual.

**Lo medido que lo sostiene (2026-10-16, prod, sólo lectura).**

| | |
|---|---:|
| Arbitraje de la vista contra la regla del ECA (`[ECA.7]`) | desviación **$172,180 · 30 docs · 0.13 %** |
| Universo pagable, sin internos | **2,911 docs · $135,356,617** |
| Filas que entrega el origen derivado (sin internos, sin duplicados) | **2,890 · $133,045,503 · 364 proveedores** |
| Costo de la lista con `ORDER BY` + `LIMIT 200` | **325–377 ms** (3 corridas) · sin límite: 613 ms → **la pantalla pagina** |

⛔ **Hipótesis refutada, y queda escrita para que nadie la reconstruya:** *«la vista publica deuda cancelada como viva»*. Es **falso por dos órdenes de magnitud**: 3 documentos y **$293**. El riesgo real va en sentido contrario — 467 aplicaciones por **$13,944,150** provienen de un abono cancelado y siguen restando, pero casi todas caen sobre documentos ya saldados, así que sólo $172,180 tocan deuda viva.

**⛔ Rechazado: un paso de aceptación propio para lo derivado** (una bandeja donde Finanzas acepta cada factura antes de que sea programable, calcando Entregas). Duplicaría el control que ADR-065 ya construyó y agregaría un trámite diario sobre **2,890 documentos** para producir el mismo efecto que ya produce liberar el día. ⚠️ **Lo que se pierde al rechazarlo, dicho:** con esta decisión, cualquiera con `FINANCE_PAYMENTS_GESTIONAR` puede **proponer** el pago de cualquier factura de Kepler. Es el mismo alcance que ya tiene hoy sobre las capturadas, y el candado sigue siendo el mismo: nada sale sin que otra persona libere el día.

**⛔ Abierto, y no se arregla con código:** ese candado **nunca se ha ejercido**. Medido el 2026-10-16: **5 lotes, todos en `draft`, cero días autorizados en toda la historia y ningún folio emitido jamás**. Mientras nadie libere un día, esta decisión traslada la autorización a un acto que todavía no ocurre — y subir la cobertura del 2 % al 95 % hace que eso importe más, no menos. Dueño: Gerencia de Finanzas / Dirección.

Plan en [`FASE_TP`](FASES/FASE_TP_CALENDARIO_PAGOS.md) §TP.17–TP.20.

---

## ADR-095 — Qué ES cada documento de venta de Kepler es un dato NUESTRO, con el universo tomado del ERP

**Fecha:** 2026-10-19 · **Estado:** ⏳ propuesto · **Fase:** VEC · **Relacionado:** ADR-056 (lo que no se midió se declara), ADR-059 (arbitrar contra un testigo del mismo ERP)

**Contexto.** Para decir «cuánto vendió esta ruta» hay que saber qué tipos de documento de Kepler SON una venta, cuáles la **re-emiten** (y por lo tanto duplican si se suman) y cuáles no son venta. Hasta `[VEC.25]` eso vivía como condiciones sueltas dentro de las consultas: `c4::integer = 8` escrito en **tres CTEs** de `v_route_credit_sales`, `c4::integer = 10` en `v_kepler_vecinal_sales_docs`, y un `CASE WHEN 8 THEN 'Factura Telemarketing' ELSE 'Venta a crédito'` **copiado en seis migraciones**.

Lo que eso costaba, medido en prod sobre 2026, sólo en rutas vecinales: **$3,245,522.84 de venta a crédito (`UD1301`) fuera de toda pantalla**, y **una ruta entera** —`1V006`, $721,860.44— invisible por no emitir nunca un ticket de caja. Ninguna alarma: un tipo de documento que nadie enumeró simplemente no existe para el sistema.

**⛔ Lo que se intentó primero, y por qué NO se pudo derivar.** La respuesta correcta sería que el ERP declare la clase. `kepler_ods.kdmm` trae banderas por tipo, y la hipótesis era `c8='S' → contado`, `c7='S' → crédito`. Probada contra el catálogo completo, **falla**:

| tipo | banderas | lo que la regla diría | lo que es |
|---|---|---|---|
| `UD0901 'Ticket Crédito'` | c7=S **y** c8=S | contado | crédito |
| `UD4501 'Remisión'` | c8=S | contado | no es venta |
| `UD2301 'Corte de Caja POS'` | c7=S | crédito | agregado de los tickets |

`c8` resultó ser **«se folia por caja»** y `c7` **«afecta cartera»** — los 9,167 tickets de contado de 2026 generan cargo en `kdue`, medido. Ninguna de las dos es contado-vs-crédito. ⚠️ Y `UD1201` tiene **`c7` distinto entre las nueve sucursales**, así que una regla sobre esa bandera se comportaría distinto por plaza.

**Decisión (medición y propuesta de Claude, 2026-10-16/19).**

1. **La clase es un dato propio, no una derivación inventada.** Tabla `analytics.kepler_sale_doc_class` (`tenant_id`, `doc_code`, `clase`, `nota`, auditoría, PK). Es una decisión humana sobre el negocio, y las reglas del proyecto permiten tabla real justamente para eso. ⛔ Lo que **no** se hace es fabricar una derivación que parezca objetiva y no lo sea.
2. **El UNIVERSO sí sale del ERP.** `v_kepler_sale_doc_class` cruza `kdmm` (los 38 tipos que existen) contra la tabla de clases. **Un tipo nuevo en Kepler aparece solo**, como `sin_clasificar`, en vez de desaparecer.
3. **Cinco clases, y ninguna es «otros»:** `contado_caja` · `credito` · `espejo_factura` · `agregado` · `no_venta`. ⭐ `agregado` existe aparte de `espejo_factura` porque **un espejo re-emite UN documento y un corte de caja suma MUCHOS**: guardar uno por el otro almacena un hecho falso, y el día que alguien liste «las re-facturas» le saldría un corte de caja.
4. **Lo que nadie clasificó se DECLARA con su importe** (ADR-056), y una compuerta se pone roja. No se asume ni venta ni no-venta.
5. **El lente cubre todas las rutas, no una familia.** `v_sale_doc_coverage` mira el universo entero; acotarla fue un defecto medido: durante tres días la compuerta decía «ninguna venta sin clasificar» vigilando **$20 M de $1,094 M — el 2 %**, y afuera había **$22,062,513** sin clase.

**⚠️ Lo que esta decisión obliga, y es la parte incómoda.** Una clase es una **afirmación sobre el negocio**, y afirmar sin medir es exactamente lo que ADR-059 prohíbe. Al sembrar `[VEC.25]` marqué `UD0601 «Factura global»` como espejo **por su nombre**: son **$116,358,053**. Si hubiera estado mal, el lente general habría **escondido $116 M de venta real**. Medida después contra los tickets de contado, por sucursal y mes, todo 2026 — 93 · 98 · 93 · 86 · 91 · 92 · 89 · 90 · 89 · 87 %, **total 90 %, y nunca los excede** — resultó correcta. **La corazonada acertó; el método no.**

Por eso: **cada clase se sostiene con una medición, y la medición vive en la columna `nota`.** Las que ya la tienen: `UD2301` (99 % de los tickets del día, 56 de 145 días iguales al peso), `UD0501`/`UD1201` (93.9 % y 61.1 % de cruce documento a documento, **placebo 0.1 %**, y exceso que colapsa a $0 al grano mes), `UD0601` (90 %), `UD6001` (los 4 abren cargo con vencimiento y saldo).

**Consecuencias.**

- `v_route_credit_sales` pregunta **«¿es crédito?»** en vez de «¿es el tipo 8?»: 61 → 401 documentos, $429,680.65 → **$3,675,203.49**, 3 → 7 rutas.
- La compuerta `test-newdb-clase-documento-venta.js` vigila cuatro cosas con **prueba negativa** (borra la clase de `UD1301` en una transacción, exige que la vista lo declare, y revierte).
- ⛔ **Queda abierto:** las clases se decidieron mirando el comportamiento **agregado**. Si un tipo cambiara de rol por canal —por ejemplo que `UD0501` fuera primario en una plaza y espejo en otra— esta tabla no sabría expresarlo: su llave es `doc_code`, no `(doc_code, canal)`. Hoy no pasa (medido), pero si pasa, la tabla necesita una llave más larga, no un parche en la consulta.

---

## ADR-096 — Dos pantallas que hablan del mismo registro se unifican por el REGISTRO, no por la lista; y el mecanismo es `entity-ref`

**Fecha:** 2026-10-19 · **Estado:** aceptada · **Contexto:** `[TP.20.5]`, tras el inventario de `[TP.20.4]` §23.

### El problema

Cuatro pantallas de Pagos —*Pronto pago*, *Calendario de pagos*, *Pagos a proveedor*, *Programa de
pagos*— hablaban del mismo sustantivo (la factura del proveedor) y cada una guardaba un pedazo de
su vida. Responder *«¿esta factura ya se pagó?»* pedía abrir tres y cruzarlas a ojo.

El intento natural —**fusionar las listas**— se midió y se descartó: el Calendario **agrupa por
beneficiario** (un pago es una transferencia a una cuenta) y Pronto pago **ordena por urgencia**
(cada factura tiene su propia fecha límite, y agruparlas esconde la que vence mañana detrás de la
que vence en tres semanas). Fusionarlas obliga a elegir un orden, y cualquiera rompe la que pierde.

⚠️ Con esa medición correcta en la mano, la pregunta quedó cerrada cuatro días con un «no se puede».

### La decisión

**«Unificar» tiene dos unidades, y hay que nombrar cuál.**

1. **La lista** se unifica sólo si las dos responden la misma pregunta y admiten el mismo orden. Si
   no, **no se fusiona**, y el inventario feature×feature lo decide **antes** de tocar código.
2. **El registro** se unifica siempre que las pantallas hablen de la misma entidad. Cada lista
   conserva su pregunta, su orden y sus columnas; lo que vive junto es **la información de un
   registro**, en un panel que se abre desde cualquiera de ellas.

**El mecanismo de la casa para (2) es `entity-ref`**, no un panel nuevo por módulo: un `ref`
estable (`<kind>:<parte>|…`), un resolvedor que devuelve siempre la misma forma
(`{title, badges, fields[], relations[], notes[]}`) y relaciones que a su vez son refs, de modo que
el panel navega la cadena sin saber de tablas. Agregar una entidad es **un caso más en el
resolvedor y cero cambios en la UI**.

### Las reglas que vienen con esto

- ⛔ **Un vínculo entre registros se publica sólo si es ESTRUCTURAL**, es decir, si lo pone el
  sistema de origen. Para factura↔pago eso es `kepler_ods.kdxf`, la tabla con la que el propio ERP
  aplica un pago contra un documento — y la misma que alimenta el saldo, así que el panel y el
  pendiente no pueden discrepar. Un cruce por **monto + mes** no es un vínculo: es lo que produjo
  los **$273 M indefendibles** de `[PP.4]`.
- ⛔ **Lo que no se puede ligar se NOMBRA y no se enlaza.** Un documento que el espejo no publica se
  cita con folio, fecha e importe en `notes`. Un enlace muerto es peor que ningún enlace, y dibujar
  el vínculo que no existe es dibujar un cero (ADR-056).
- ⛔ **El permiso de entrada al resolvedor no es un pase libre.** Cada dominio que lo consume agrega
  **su** permiso a la puerta, y adentro se sigue filtrando **por tipo de entidad**; los enlaces que
  el rol no puede abrir no se pintan y se dice al pie.
- ⭐ **La regla compartida se muda a `libs/contracts`, no se copia.** Cuando el resolvedor necesita
  una regla que vive en otro dominio (la ventana de pronto pago, la llave derivada de la factura),
  la compuerta de fronteras prohíbe el import cruzado: la regla baja a `contracts`, **por subruta**
  si arrastra algo de Node, porque el barrel raíz lo cargan las 3 apps Angular (`[ID.28]`, +225 kB
  medidos).

### Lo que esto NO autoriza

No autoriza **inventar** una llave para unificar lo que no la tiene. *Programa de pagos* (el libro
de Tesorería) queda fuera de la ficha porque no guarda el folio del pago de Kepler: sólo
`invoice_folios` (de *factura*), `kepler_flag` (24.8 %) y `kepler_matched` (NULL). **Tres de cuatro
pantallas se unifican; la cuarta queda declarada con nombre, causa y monto** — que es la forma de
este proyecto de decir «todavía no».

### Consecuencias

- Una factura se abre desde el Calendario y desde Pronto pago; un pago, desde Pagos a proveedor, y
  desde ahí se llega a las facturas que liquidó. El ref viaja en la URL (`?ref=`), así que se puede
  pegar en un chat y el otro abre el mismo documento.
- El costo de sumar la quinta pantalla a esta ficha es **un caso en el resolvedor**, no un panel.
- ⚠️ La contracara: el resolvedor concentra consultas de varios dominios en `libs/commercial`. Es
  deuda con nombre — la ruta ya es neutral (`/entity-ref`), y el día que moleste, el módulo se muda
  entero sin tocar a ningún consumidor.

---
## ADR-097 — Un papel del proveedor es duplicado por EMISOR + FOLIO; bloquear exige prueba fuerte, lo no probado se avisa

**Fecha:** 2026-10-21 · **Estado:** aceptada · **Contexto:** `[RE.42]`.

### El problema

`/compras/entradas` no dejaba subir la nota `0666` de EL FAROLITO (`08/0000288`): *«Este PDF ya
está subido en la entrada 01/0000589»*, que es de DULCELICIAS, por otro monto, con otro RFC impreso
y de otro mes. El dedup por folio "cuidaba" al proveedor con `lower(proveedor_rfc) IN ('', ?)` — el
RFC de Kepler, vacío en el **42%** de las entradas. Con el RFC vacío la guarda se apagaba, y
**394 folios** guardados bloqueaban a **cualquier** proveedor.

### La decisión

1. **La identidad de un documento del proveedor es emisor + folio.** El folio se compara por su
   núcleo de dígitos (`0666` ≡ `No. 0666`), que sólo sirve para *buscar* candidatos; quien decide
   es el emisor.
2. **Las señales de emisor van ordenadas por cuánto aguantan, y cada una está medida:** el
   `proveedor_code` de Kepler de la entrada (estable entre sucursales en 143/147) > el RFC impreso
   en el papel, si tiene forma de RFC y **no es el nuestro** (el OCR lee `LOGL851014AQ5`, el
   receptor, en 52 papeles) > el nombre, que **sólo suma** y nunca bloquea (casa 76%).
3. **Tres niveles, no un booleano:** `bloquea` (mismo hash, o mismo folio + emisor probado por
   código o RFC) · `avisa` (mismo folio y no hay con qué probar quién lo emitió) · `distinto`.
   El importe desempata lo no probado: el mismo papel leído dos veces da el mismo total.
4. **El aviso no frena y no se calla:** se muestra al capturista y se escribe en la hoja
   (`files[].dup_aviso`) para el revisor, que ya es la compuerta humana del expediente.
5. **El nivel lo decide el servidor** (`documento-duplicado.ts`, puro) y las pantallas sólo lo leen
   con un helper. Antes había tres criterios en tres pantallas, y no coincidían.

### Rechazado

- **Cambiar el RFC de Kepler por el RFC del papel como llave única:** el RFC del papel también está
  contaminado (el receptor, glifos del OCR). Cambiar una llave débil por otra es el mismo error.
- **Una columna `issuer_key` persistida + índice único `(tenant, issuer_key, folio)`:** materializa
  un valor derivable (el código de proveedor sale de la entrada, en vivo) y un índice único
  convertiría el `avisa` —que por diseño deja pasar— en un error de base. Se revisita si el
  volumen hace lento el cálculo (hoy 129 ms).
- **Bloquear lo no probado "por seguridad":** es lo que había, y cerró la puerta a gente sin culpa.
  Un control que se equivoca 394 veces a favor del bloqueo enseña a no subir el papel.

### Consecuencias

- Un duplicado real del mismo proveedor sigue bloqueando aunque el folio se lea distinto
  (`666`/`0666`), lo que antes no pasaba.
- La vista previa sin entrada destino es más ruidosa: medido, **10 de 30** pares reales dan aviso.
  Al adjuntar, con el código de Kepler, quedan en 0.
- ⚠️ Deuda con nombre: el revisor todavía no pinta `dup_aviso` (RE.42.1), y el correctivo de fondo
  es **cargar el RFC en Kepler** para los proveedores que no lo tienen (RE.42.3).


# Resumen de ADRs movido de CLAUDE.md (2026-10-14)

## ADR-098 — Las aplicaciones de Kepler se leen VIGENTES desde una sola vista, y una compuerta impide leer `kdm5` crudo

**Fecha:** 2026-10-21 · **Estado:** aceptada · **Contexto:** `[CSU.11]` · GOTCHAS §89.

### El problema

Kepler cancela un documento en la cabecera (`kdm1.c43 = 'C'`, importe 0), pero **no** toca sus aplicaciones en `kdm5`. Medido en prod: 854 de 70,478 aplicaciones son de documentos cancelados. Pegaba en:
- **Cortes:** $171,986.56 de cobrado inflado en octubre.
- **Cartera:** $165,615.07 de saldo escondido.
- **Facturas:** 13 «pagadas» que no lo estaban.

Se había corregido tres veces, cada consumidor con su filtro, y uno de esos filtros (`v_route_credit_sales`) estaba mal puesto. El PM pidió explícitamente **corregir de raíz y no parchar cada vez que salga un error**.

### La decisión

1. **Una sola definición de «aplicación vigente»:** `analytics.kepler_kdm5_vigente` = `kdm5` sin las aplicaciones cuyo documento dueño está cancelado.
   - Mismas columnas que `kdm5`: migrar un consumidor es cambiar el nombre de la tabla, y la vista se aplana, así que los filtros siguen entrando a los índices de `kdm5`.
   - Derivada sobre el ODS (`derive-no-copy`): se refresca sola, sin importer.
   - Se verifica al crearse: lo que quita tiene que ser exactamente el conteo independiente de aplicaciones canceladas.
2. **Los consumidores que suman leen la vista:** `erp_receivable_documents` (y `customer_receivables`), `erp_receivable_doc()`, `v_route_credit_sales` y Cortes/Sucursales.
   - Las vistas se recrean desde su definición **viva** (`pg_get_viewdef`), cambiando sólo la tabla, con candado de «una aparición» y de «mismo número de filas».
3. **La compuerta `check:kdm5-vigente`** entra al `pre-push`, con trinquete sobre la deuda declarada. Tiene un modo `--db` que revisa el catálogo, para lo que no deja texto en el repo.

### Lo que NO se decidió acá

- **Excepciones legítimas:** `income_bridge_src` y `transferencias-del-gasto` **muestran** el cancelado, marcado como tal. Quedan declaradas, no prohibidas.
- **Proveedores:** los pagos `X-D` a entradas (**$13.3 M** de aplicaciones canceladas) se rastrean pantalla por pantalla aparte, con sus cifras. La vista ya los excluye para quien la lea.
- **Otras tablas con el mismo patrón:** `kdm1` con `c43` en `expense_documents` y en el pronto pago es otro defecto, con otra tabla. La misma idea puede aplicarse, pero no se mezcla aquí.

## ADRs vigentes (resumen)

- **ADR-001** ✅ Tracking via markdown en repo (no Linear/Jira).
- **ADR-002** ✅ Orden de fases: limitaciones primero.
- **ADR-003** ❌ Superseded by ADR-010.
- **ADR-004** ❌ Superseded by ADR-009.
- **ADR-005** ✅ Stack mobile: extender `apps/view` con módulo `vendor/` (no app RN separada). Decidido 2026-05-26.
- **ADR-006** ⏳ WhatsApp BSP — pendiente.
- **ADR-007** ⏳ LLM provider — pendiente.
- **ADR-008** ⏳ Partner fintech — pendiente.
- **ADR-009** ⚠️ Superseded por pivot 2026-05-26: Kepler no existe, core comercial se construye desde cero. El plan FDW se reactiva si aparece ERP externo.
- **ADR-010** ✅ Multi-tenancy aceptado: shared DB + `tenant_id` desde DB nueva.
- **ADR-011** ✅ 2026-05-27 — Embeddings: Voyage AI `voyage-3` (1024 dims, multilingual). Necesita `VOYAGE_API_KEY`.
- **ADR-012** ✅ 2026-05-27 — pgvector en DB legacy ahora; la columna `embedding` se mueve con la tabla cuando se migre TM a multi-tenant.
- **ADR-016** ✅ 2026-06-10 — Motor de Inteligencia Comercial (respuesta a comparativa yom.ai): **el motor decide, el agente comunica, el LLM fuera del camino del dinero**. 5 capas (Customer 360 → Decisión → Agente → Canales → Feedback). Build por rebanada vertical. Plan en [`FASE_M`](docs/IMPLEMENTACION/FASES/FASE_M_MOTOR_INTELIGENCIA.md).
- **ADR-018** ✅ 2026-06-11 — **Thot**: motor comercial multi-señal (rotación/margen/afinidad/zona/momentum/whitespace), heurístico→ML→agente, feedback loop = entrenamiento. Evoluciona ADR-016.
- **ADR-020** ✅ 2026-06-16 — **Horus**: Supervisor AI de ejecución en Trade. Hereda ADR-016 (motor decide / agente comunica / LLM fuera de lo laboral). Nivel **co-piloto** (acción → `pending_approval`). Motor SEPARADO de Thot (`libs/trade`). 3 capacidades: parte diario, visión de fotos, fraude. Plan en [`FASE_HORUS`](docs/IMPLEMENTACION/FASES/FASE_HORUS_SUPERVISOR_AI.md).
- **ADR-021** ✅ 2026-06-17 — **Aprendizaje de Horus** (track Horus.L): el motor aprende (determinista/auditable/overridable), el LLM sigue fuera del lazo. Taxonomía L0 memoria→L1 baselines→L2 auto-calibración→L3 efectividad (diff-in-diff)→L4 pesos adaptativos→L5/L6 diferidos. **Ship-collector-before-learner** (gate por calendario, no código). L2 ✅ en código (precisión por regla → suprime/capa ruidosas; pin humano). Plan en [`FASE_HORUS`](docs/IMPLEMENTACION/FASES/FASE_HORUS_SUPERVISOR_AI.md).
- **ADR-027** ⏳ 2026-07-02 — **Última milla** (entrega a domicilio local): orquestación, no módulo nuevo. Pedido = `commercial.orders (delivery_type='home_delivery')`, entrega = `logistics.*` (guías/POD/GPS/ETA ya existen), moto = `logistics.vehicles`. Lo nuevo = el dinero: `PaymentsService` multi-método + corte de caja con arqueo. Quita cash-only global (cierra deuda Fase B). Hereda ADR-016/020. Propuesto. Plan en [`FASE_LM`](docs/IMPLEMENTACION/FASES/FASE_LM_ULTIMA_MILLA.md).
- **ADR-034** ✅ 2026-07-27 — **Rastreo de flota**: el proveedor GPS (MagniTracking/GPS-Server.net) vive detrás de `FleetProviderPort`; como **no hay API oficial**, el adapter replica el login de sesión + poll de la web. Cambiar de proveedor = cambiar solo el adapter. Hereda ADR-016. Plan en [`FASE_LT`](docs/IMPLEMENTACION/FASES/FASE_LT_RASTREO_FLOTA.md).
- **ADR-028** ⏳ 2026-07-06 — **Maat**: AI de Finanzas SIN fine-tuning. Conocimiento curado + chat tool-use (cero números del LLM) + motor determinista de patrones (riesgo/error/oportunidad) + aprendizaje Horus-L (baselines → auto-supresión por feedback). `libs/finance`, hereda ADR-016/021/026. Propuesto. Plan en [`FASE_MAAT`](docs/IMPLEMENTACION/FASES/FASE_MAAT_FINANZAS_AI.md).
- **ADR-040** ✅ 2026-07-27 — **Conector ContPAQi** (Fase CP): integrar, NO construir. ContPAQi (SQL Server, instancia COMPAC @ .35) = SoR contable/fiscal; la plataforma = engagement (lee balanza/bancos/proveedores → Maat+CB; jamás escribe directo; push por import de archivo HITL diferido). Hereda ADR-016/028. Plan en [`FASE_CP`](docs/IMPLEMENTACION/FASES/FASE_CP_CONTPAQI.md).
- **ADR-051** ✅ 2026-08-29 · ⚠️ **enmendado 2026-08-31** — **Rentabilidad** (Fase MR): el margen se mide con el costo del **hecho de venta** (`analytics.sales_daily.cost`), NO con `catalog.products.cost_base` — que viene por CAJA y mezclaba unidades. **La enmienda:** el fact no es "el costo del PdV" — en la mitad Kepler es `revenue/(1+markup_pct)`, álgebra ciega al precio. El costo canónico pasa a ser `kdm2.c62`/`c63` × `v_supplier_cost_ladder`, y eso **exige persistir primero el peldaño cobrado**. `cost_base` queda sólo para valuar inventario; lo que no tiene fuente o unidad confirmada **se declara**, no se dibuja como cero. Plan en [`FASE_MR`](docs/IMPLEMENTACION/FASES/FASE_MR_MOTOR_RENTABILIDAD.md) · diagnóstico en [`FASE_MR_COSTO_Y_UNIDAD`](docs/IMPLEMENTACION/FASES/FASE_MR_COSTO_Y_UNIDAD.md).
- **ADR-055** ✅ 2026-09-03 — **La cantidad se muestra en la unidad MÁS GRANDE (la caja), y el divisor es el del ERP que manda en ESE almacén** (Fase RA, `/compras/pedido`). Kepler guarda la existencia en su unidad base; Wincaja en **su unidad de venta** (el PAQUETE en multipack). La pantalla dividía todo por un factor por PRODUCTO → en Wincaja salía ~10× más chica. **Y no era cosmético:** `analytics.product_demand.daily_pieces` normaliza la demanda a la base y `replenishment_plan.stock_pz` **no** (el nombre miente) → el motor restaba piezas menos paquetes: **$866,805 de sobre-pedido** y **$2.68M de inventario invisible** (~355 SKUs; las 6 sucursales Kepler, cero cambio). Resolvedor canónico `analytics.v_warehouse_box_factor` (vista) → `replenishment_plan.display_bf`; `transferPlan`/`overstockList` pasan a calcular **en cajas** (la única unidad que los dos ERPs declaran). ⚠️ **Es divisor de PRESENTACIÓN: el dato base NO se convierte** — ya se intentó y rompió el pedido. ⚠️ **La unidad de una columna NO se hereda de su fuente**: probarla en la tabla que el consumidor lee, con el precio realizado contra `v_product_unit_ladder`. ⚠️ **Colisión: ADR-052 está triple-ocupado** (contratos de tipos + Fase LC + BFF Command Center) — esta línea se renumeró a 055; LC y Command Center siguen sin resolver. Detalle en [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) §8ter.
- **ADR-057** OK 2026-09-07 - **La unidad se resuelve UNA vez, con testigo y con metodo** (Fase U). El resolvedor `analytics.v_unit_truth` (vista, tenant x almacen x producto) **no reimplementa la precedencia**: la LEE de `v_warehouse_box_factor` + `v_product_box_factor` y agrega lo que faltaba, el **testigo** y el **veredicto**. **El testigo que nadie habia buscado:** `v_supplier_cost_ladder.units_per_box` = lo que se le PAGO al proveedor (derivado de `kepler_ods.kdpv_prov_prod`, independiente de la etiquetera). La doc marcaba la etiquetera con "no verificable" y coincide con lo pagado en **5,569 de 5,578 SKUs (99.84%)**; la cobertura verificable de la venta pasa de 44.8% a **93.1%**. **Y se da vuelta la sospecha: la fuente PEOR es el override manual** (62 de 277 contradicen, $6.17M). `metodo_cajas` **ORDENA los testigos** en vez de elegir uno: dinero (87.8%, inmune a la unidad del numerador) > peso > divisor verificado > unidad_es_caja > **sin_metodo (NULL con motivo, NUNCA 0)** = 91.7% de la venta con cifra defendible. El arbitro de dinero refuto la solucion obvia: en **296 SKUs ($78.3M) ningun divisor acierta**, porque `sales_daily.units` mezcla peldanos dentro de un mismo almacen. `sales_daily` gana `rung_factor`/`rung_mixed`/`units_unresolved` (el importer ya lo calculaba y lo tiraba a un console.log). ⚠️ **Lo que el resolvedor no cubre se ENUMERA** en `v_unit_truth_coverage`: una fila ausente llega NULL a un LEFT JOIN y se lee como sana. ⚠️ **Tras cada `CREATE OR REPLACE VIEW` sobre una vista con RLS, re-aplicar `security_invoker` y el `GRANT`** - no se heredan (una mig de esta fase lo perdio y solo lo vio la asercion de metadata del candado). ⚠️ **Cuando un CASE mezcla dos preguntas, la precedencia le miente a una** - paso 3 veces en una fase. Detalle en [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) 8sexies.
- **ADR-059** ✅ 2026-09-09 — **La verdad absoluta se ARBITRA, y lo que no se puede arbitrar se DECLARA** (Fases K + KE). El dato canónico no alcanza: cada número publicado necesita un **árbitro del mismo ERP y del mismo grano**, un **veredicto por fila** y un **hueco declarado con nombre y monto**. Cinco reglas: (1) cada ERP se juzga con SU evidencia — Kepler contra Kepler, Wincaja contra Wincaja; (2) el **dinero arbitra la cantidad** y el **costo arbitra mejor que el precio** por razón estructural (el precio tiene niveles y descuentos: contradice **9× más** que el costo, 59,612 vs 9,102) — el precio **se conserva pero no vota**; (3) el costo viene del **mismo ERP y almacén** que la cantidad; (4) lo que no se puede medir se **declara** (NULL, nunca 0, y las ausencias distintas con etiquetas distintas); (5) **un árbitro que nunca contradice es un espejo** — hay que probarlo contra un conjunto que otro testigo ya juzgó mal. **Dos cifras publicadas se movieron:** la venta **+$15.8M/90 d (+30.6%)** porque el fact contaba sólo el ticket, y el inventario **−$4.47M (−6.71%)** porque se valuaba con el catálogo (con impuesto) en vez del costo de Kepler por sucursal×SKU. ⛔ **`U-D-8` no es arbitrable y el límite es de la fuente** (`c62` y `c63` vacíos en el 98.81%). ⚠️ Wincaja fuera por decisión, con su árbitro ya medido. Detalle en [`docs/VERDAD_ABSOLUTA.md`](docs/VERDAD_ABSOLUTA.md).
- **ADR-056** ✅ 2026-09-05 — **Verdad y procedencia** (Fase VP): un número publicado carga con qué se calculó, y **lo que no se pudo medir se DECLARA**. La auditoría midió que **no falta arquitectura** — cada primitivo (frescura, cobertura, unidad, versión de la regla, valor anterior, cuadre contra árbitro, latido) **ya existía bien hecho en UN solo dominio y nunca se generalizó**: frescura en **4 de 171** endpoints, latido en **13 de 109** importers y **0** de los de datos maestros, **6** menciones de `as_of` en **874** interfaces de respuesta. Reglas: la forma la define un contrato (`libs/contracts/http/provenance.contract.ts`), el veredicto es **ternario** (`fresh|stale|unknown` — un booleano no puede decir "no sé"), **poblado ≠ fresco** y **ordenar ≠ depender**, un primitivo no cierra la fase hasta vivir en `libs/`, y **un gate sin prueba negativa es una intención**. ⚠️ Rechazado explícitamente: reordenar en capas (MR.5 tenía capas limpias y publicaba 3.3 pp de margen falso), golden-master como cimiento, y tomar el Excel de contabilidad como verdad (traía un typo de $183M). Detalle en [`02_DECISIONES_ARQUITECTURA`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md) · plan en [`FASE_VP`](docs/IMPLEMENTACION/FASES/FASE_VP_VERDAD_Y_PROCEDENCIA.md).
- **ADR-054** ✅ 2026-09-02 — **El permiso es una CLAVE, no una tupla acción/sujeto: CASL se retira** (Fase AUTHZ). El gating —back y front— es lookup por **clave exacta** sobre el mapa de permisos, y el god-mode se resuelve por **nombre de rol** (`isPlatformAdminRole`). Medido antes de decidir: **4 compuertas muertas** porque sólo 1 de 32 `*_GESTIONAR` concedía `'manage'` (y en CASL `manage` es comodín de la REGLA, no de la consulta) → **5 usuarios activos en prod** con un permiso que no se honraba; **51 de 164** claves del enum sin regla; **cero** `conditions` en todo el repo; `rules` duplicaba el mapa en un JWT de ~11.6 KB. ⚠️ Al agregar un permiso, cablearlo en el enum + `authz-tree` + el gate por clave — **no** hay mapas de subject/action que actualizar. Detalle en [`02_DECISIONES_ARQUITECTURA`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md).
- **ADR-058** ✅ 2026-09-01 — **Migración de `megadulces-api-ready`** (Fase CV): migración física (no absorción funcional) del catálogo/verificador/tienda mayorista externo a `apps/catalogo-kp`, preservando lógica y conexión directa a `KP_CONCENTRADA`. Deployment **on-prem, no Railway** (hereda el principio A1 de Fase KV: ninguna base Kepler es alcanzable desde Railway). Rol de base **dedicado** (`catalogo_kp_runtime`), nunca `app_runtime` — GOTCHAS.md §24 documenta que ese rol es del cluster `.245`, compartido con `postgres_platform`. Plan en [`FASE_CV`](docs/IMPLEMENTACION/FASES/FASE_CV_CATALOGO_TIENDA_MAYOREO.md).
- **ADR-060** ⏳ 2026-09-10 — **La capa de ingesta se muda a un servidor Linux dedicado, y se muda como una UNIDAD: fuente + carriles + agenda** (Fase VL). El sustrato es **Docker Compose declarado en el repo**, no tareas del sistema operativo: el defecto no es el lenguaje del lanzador (`.vbs`/`.cmd`) sino que la agenda vive fuera del repo y **no declara entrega**. Medido en `.249`: 6 contenedores (volumen de **54.73 GB**) + **21 tareas**, 17 de ellas atadas a una sesión de usuario. **⚠️ Mover "el contenedor del ODS" solo NO rinde** — su fuente es el `pgvector-md` de la misma máquina con **8 suscripciones lógicas vivas**; la unidad mínima es el **par fuente + carriles**. La fuente se muda por **copia física del volumen** (misma major PG 18): preserva `pg_replication_origin` y las 8 suscripciones **retoman desde su slot sin hueco**; se rechaza `copy_data=true` como plan A (re-sincroniza 55 GB por los enlaces que ya son el cuello de botella). **Lo que no corra en Linux se DECLARA con dueño y fecha** (hoy: los 3 carriles Wincaja con PS32+Jet sobre `Z:`). Hereda ADR-053 (el latido mide **entrega**; el veredicto necesita brazo) y ADR-056 (migrado = **latido verde en prod**, no "el contenedor arrancó"). Se rechaza mover prod antes que la ingesta: el riesgo está de este lado. Plan en [`FASE_VL`](docs/IMPLEMENTACION/FASES/FASE_VL_VPS_LOCAL.md).
- **ADR-081** ⏳ 2026-10-01 — **Mesa de Servicio** (Fase MS): el **ticket ES la tarea** (`servicedesk.requests` declarada en el contrato de tarea, `assigned_by` uuid), la **prioridad se sugiere y la confirma quien atiende** (nadie se autodeclara Urgente), el **SLA primero mide** (escalamiento apagado ~30 días: `cash-count-sla` se retiró por mal calibrado) y el aviso se mide por **entrega**. `SERVICIO_REPORTAR` es una clave repartida a todos pero **no un destino del mapa** (rompería la auto-entrada de `/projects`). Lo que nace en el worker no puede emitir por WebSocket → canal `app` por poll. Bitácora↔task: se PREPARA (`work_log`, `BITACORA_PORT` no-op), no se ejecuta. Propuesto. Plan en [`FASE_MS`](docs/IMPLEMENTACION/FASES/FASE_MS_MESA_DE_SERVICIO.md).
- **ADR-076** ⏳ 2026-09-21 — **Un KPI directivo se publica sólo si (1) alguien OCUPA el puesto que responde de él, (2) su cifra sale de la MISMA fuente que la pantalla a la que enlaza, y (3) su veredicto lo emite el SERVIDOR contra un umbral registrado — sin umbral el estado es `sin_meta`, NUNCA `ok`** (Fase CDRP). Lo obliga la medición: `direccion` y `direccion_comercial` tienen **0 personas**, así que tres commits de tablero directivo están en prod **sin que los vea nadie**; y los renglones de presupuesto siguen en **0**, o sea que **13 de 16 KPIs primarios no pueden tener semáforo**. Contra la spec: sus **tres** estados (§12) dejan que un KPI sin meta salga verde — es el `cfg ? classify : 'ok'` que la Fase VP midió — y su umbral **porcentual** (§13) se rompe con meta 0, que es un objetivo real acá; van **cinco** estados y umbrales **absolutos** con CHECK de coherencia. Las dos ausencias no son la misma (`sin_medir` la arregla Sistemas, `sin_meta` Dirección) y `ORDEN_KPI_ESTADO` pone `ok` **último**, para que un tablero ordenado por estado no esconda justo lo que nadie puede juzgar. ⭐ Corolario: **ocupar la silla no exige mover a nadie de puesto** — `identity.user_responsibilities` ya tiene endpoint y UI. **Se rechaza:** el tablero como pantalla aparte (rompería `[SN.30]`), sembrar umbrales «de ejemplo» (la tabla nace vacía **con candado**), aflojar un umbral para que un mosaico salga verde (con 89.7% de cartera vencida medida, la primera fila nace `bad` y **eso es correcto**), y construir liquidez/EBITDA/capital de trabajo — no son consultas, son decisiones contables, y se **declaran con dueño**. ⚠️ **Una medición con fecha es código que caduca**: la que justificaba la tabla vacía duró tres días y vivía en un `COMMENT ON TABLE` de prod — si sostiene una decisión, va en un test que se ponga rojo. Hereda ADR-056/053/021/057/061 y `[JZ.6]`. Plan en [`FASE_CDRP`](docs/IMPLEMENTACION/FASES/FASE_CDRP_CUADRO_RESULTADOS.md).

- **ADR-093** ⏳ 2026-10-16 — **El movimiento de caja lo registra la máquina; el humano pasa a revisar EXCEPCIONES** (Fase CG). Supersede en parte la regla 1 de ADR-070 §8.5 (*«nada se guarda sin que un humano lo vea»*), que era una **compensación por un motor que adivinaba** — desde `[CG.20]`/`[CG.21]` el movimiento nace de un documento del ERP y su cuenta sale de **la póliza de ese mismo documento**: el humano no validaba un juicio, reteclaba un acuse. Medido: **117 de 130 (90.0 %) ya se resolvían sin que nadie eligiera**, 113 de ellos por la póliza; y el precio del clic eran **89 capturados contra 110 pendientes** con el 78 % del rezago en un día y un corte cerrado con esperado **−$149,915.32**. El motor **no tiene resolvedor propio** (llama a `crearLote()`, el del botón: un motor paralelo ya divergió en `[CG.27-B.0]`), automatiza **el clic y no el criterio**, firma con cuenta de servicio propia, **arranca apagado y simula por default**, y conserva los cuatro frenos: fecha futura, nada sin vincular, el lote espeja al ERP, y un **piso de alcance** sin el cual escribiría **$162,080,748.92** ya conciliados en el Access. ⛔⛔ **Rechazado por medición: rellenar con el Nivel 2** (lo que contabilidad posteó) — control sobre 120 casos con respuesta conocida: **0 % de coincidencia**, porque la póliza dice `201 PASIVO` (el pago **salda**) y la historia dice `602-013`/`611-002` (dónde se **devengó**): usarla contaría el costo **dos veces**. ⭐ Y lo que hoy no resuelve **resuelve solo**: la cobertura de la póliza va de **90.5 % a 0-2 días a 100 % a 8-30**, así que el mecanismo es **reintentar, no adivinar** — de ahí el cron cada 15 min. **Abierto `[H9]`:** por qué Kepler dejó de registrar depósitos `U-A-5` el 12-oct (de ~90-115/semana a **3**); mientras siga así la bandeja se vacía sola y un motor sano reporta cero con razón. Plan en [`FASE_CG`](docs/IMPLEMENTACION/FASES/FASE_CG_CAJA_GENERAL.md).

- **ADR-094** ⏳ 2026-10-16 — **La obligación de pago se DERIVA de la deuda viva de Kepler, y la autorización es LIBERAR EL DÍA** (Fase TP). Supersede en parte ADR-064 (que exigía obligación **capturada** y autorizada en su módulo de origen): la tesis del calendario-consumidor se sostiene, el **alcance** que produjo no — medido, la deuda de proveedor es **$136,322,731 (2,960 docs)** y el calendario podía programar **$2,738,088 (37)**, o sea **2.0 %**, porque la única puerta es Entregas de Compras y un flete, un servicio o un crédito **no tienen por dónde entrar**. `[TP.15]` ya lo había escrito como pendiente («la opción B»). **Programar pasa a ser proponer**; el compromiso nace cuando Gerencia/Dirección libera el lote con las dos firmas que ADR-065 ya construyó. La reserva **no se muda** (sigue en `payment_allocation_items`; el disponible se calcula al vuelo, que es la cuenta que `assertKeplerBalance` ya hacía), la llave es un **uuid determinístico** (`md5(...)::uuid`, porque `obligation_id` es uuid y la natural es compuesta), el dedupe va por las 4 llaves `kepler_*` (**las 37 capturadas casan: sin dedupe serían 37 duplicados exactos**) y los internos `TI*` **se excluyen: no son deuda** (58 docs, $1,155,161, inflaban el denominador). ⭐ Corolario medido: los **41 docs / $38,012,268** sin clasificar son créditos BBVA/BanBajío, préstamos y tarjetas → **`financial_commitments` (0 filas) también es derivable**. Arbitrado contra la regla del ECA: desviación **0.13 % ($172,180 / 30 docs)**. ⛔ **Hipótesis refutada:** «la vista publica deuda cancelada como viva» es falso — 3 docs, **$293**; el riesgo va al revés (467 aplicaciones por $13.9M de abonos cancelados, casi todas sobre documentos ya saldados). **Rechazado:** una bandeja de aceptación propia (duplicaría ADR-065 y agregaría un trámite diario sobre 2,890 documentos); lo que se pierde está dicho: cualquiera con `FINANCE_PAYMENTS_GESTIONAR` puede **proponer** el pago de cualquier factura — el candado sigue siendo que otro libere el día. ⛔ **Abierto, y no es código:** ese candado **nunca se ejerció** — 5 lotes `draft`, **0 días autorizados en toda la historia**. Plan en [`FASE_TP`](FASES/FASE_TP_CALENDARIO_PAGOS.md) §TP.17–TP.20.

- **ADR-095** ⏳ 2026-10-19 — **Que ES cada documento de venta de Kepler es un dato NUESTRO, con el universo tomado del ERP** (Fase VEC): la clase vive en una tabla propia porque el ERP no la trae (probado: las banderas de kdmm NO distinguen contado de credito, y una de ellas difiere entre sucursales); el universo sale de kdmm, asi que un tipo nuevo aparece solo como sin_clasificar; cinco clases y ninguna es «otros»; lo que nadie clasifico se DECLARA con su importe. ⚠️ Cada clase exige su MEDICION: UD0601 «Factura global» ($116 M) se habia marcado espejo por el nombre.

## ADR-099 — Enlazar un papel a una entrada es ESCRIBIR: se busca con el alcance de captura, y el folio del proveedor va contra `referencia`

> ⚠️ **Nacio como ADR-098 y se renumero el 2026-10-21.** Dos sesiones escribieron el 098 en paralelo:
> el otro (aplicaciones de Kepler vigentes, [CSU.10]/[CSU.11]) ya estaba en `main`, asi que se
> respeta el que llego primero. Perder uno habria sido perder una decision documentada.

**Fecha:** 2026-10-21 · **Estado:** aceptada · **Contexto:** `[RE.43]`, después de ADR-097.

### El problema

Con RE.42 ya en prod, la nota `0666` de EL FAROLITO se enlazó sola a `01/0000666`, de otro
proveedor y otra sucursal. Dos causas encimadas:

1. **La llave equivocada.** El folio del papel se comparaba con `c.folio`, que es NUESTRA orden de
   entrada. El del proveedor, Kepler lo guarda en `referencia` (`30-0666` = plaza + folio). Medido
   sobre 878 papeles: nuestro folio cae en la entrada de OTRO proveedor en el 32%.
2. **El alcance de lectura.** La búsqueda se recortaba a lo que la persona VE, no a lo que puede
   CAPTURAR. Quien ve más de lo que captura recibía entradas que el guardado rechaza con 403.

### La decisión

1. **Buscar para enlazar usa el alcance de escritura** (`ScopeService.intersectWrite`, gemelo de
   `intersect`). Sucursal asignada → sólo ella; global → todas. Acotar no es sólo permiso: baja la
   ambigüedad (un número de proveedor es único en su sucursal en el 86%, en todas en el 39%).
2. **El rol de la hoja decide la llave.** Factura / remisión → `referencia` (y su cola, si Kepler
   guardó sólo los últimos ≥ 4 dígitos). Orden de entrada, vale o `XA2001-…` → nuestro folio. Nunca
   se adivina por la forma: `0666` empieza con cero como los nuestros.
3. **El proveedor ordena, no descarta.** El RFC acierta el 49% aun con el proveedor correcto, y el
   papel trae la razón social donde Kepler el nombre comercial. Descartar perdía la entrada buena.
4. **Se enlaza solo únicamente si queda UNA**; si quedan varias (sobre todo para un usuario global)
   se pregunta, con la sucursal a la vista.

### Rechazado

- **Exigir proveedor confirmado para enlazar por importe:** bajaba los enlaces equivocados de 21 a
  7, pero obligaba a confirmar a mano 222 papeles que hoy se enlazan bien solos.
- **Restringir a la sucursal "de casa" a un usuario global:** el global existe justamente para
  capturar de varias; para él se pregunta en vez de recortar.

### Consecuencias

- Simulado sobre 1,150 papeles reales: con alcance por sucursal, enlaces automáticos equivocados
  **47 → 21** y correctos **633 → 813**.
- Quedan **dos motores** para la misma pregunta (`matchByOcr` y `identificar`); unificarlos es el
  siguiente item. Hasta entonces, `identificar` no usa `referencia`.

---

## ADR-100 — El pedido de traspaso de una sucursal lo decide Compras; la sucursal ve su mesa y marca excepciones (DEROGADA EN PARTE)

**Estado:** ❌ **Decisiones 1 y 2 superseded by ADR-126** (2026-11-22) — y con ellas la cláusula de
«Rechazado» que impedía a la sucursal elegir el origen. **Razón del cambio:** la decisión no llegaba
al ERP. Medido el 2026-11-22 en `pg-prod`, sólo lectura: **0 de 2,314** requisiciones de traspaso de
toda la historia tienen folio de Kepler, **0 de 3,211** requisiciones las creó un almacenista o un
encargado, y el interruptor `traspaso` lleva apagado en 9 de 9 sucursales; mientras tanto las
sucursales capturaron **4,213 pedidos `U-D-40` a mano en 90 días**. El resto del ADR (el diagnóstico
de los tres lugares donde se decidía, la mesa por sucursal y «Lo que te llega») **sigue vigente**.

**Fecha:** 2026-10-23 · **Estado original:** aceptada por Edgar (PM) · **Contexto:** Fase AB §16,
después de ADR-075. Supersede el modelo del 2026-10-12 («el sistema arma el pedido de la sucursal y
el almacenista corrige excepciones», `FASE_AB` §15.11), que firmó Francisco.

### El problema

El pedido de traspaso de una sucursal se decidía en **tres lugares**. Medido en `pg-prod`, sólo
lectura, 30 días al 2026-10-23 (⚠️ fila 1 y 3 corregidas el mismo día, ver abajo):

| Dónde | Quién | Medido | ¿Mueve mercancía? |
|---|---|---|---|
| `/compras/pedido` | Compras | 675 traspasos planeados vivos | Sí, **cuando alguien lo captura a mano en Kepler**; la Suite no guarda el folio (0 de 273 compras con `oc_folio`) y no sabe qué se pasó |
| «Mi pedido» | Almacenista | 23 eventos en total, **22 de Dirección**, 1 de almacenista | No: no envía nada |
| Kepler `U-D-40` | La matriz que surte (ahí vive el documento) | Pedidos casi diarios (01←00: 143 en 24 de 30 días) | Sí: Kepler es donde se ejecuta todo |

⚠️ **Corrección (Edgar, 2026-10-23):** *«las requisiciones y traspasos se hacen en Kepler hoy; el pedido de
Suite se pasa a Kepler»*. Esta tabla decía primero «0 llegaron a Kepler» y «la tienda pide por su cuenta»;
el 0 era sólo el envío automático (Fase KR, apagada) y los `U-D-40` se capturan en la base de la matriz
(00: 571 en 30 días, 481 de un mismo usuario). Las requisiciones de compra `X-A-30` sí las hacen las
sucursales (07: 40 · 02: 39 · 03: 27). Detalle en `FASE_AB` §16.12.

Y las pantallas de la sucursal se contradecían: la mesa no resta lo que ya viene (hasta 777 renglones
cubiertos por documentos de $1.53 M) y su «Acción» elegía origen con el sobrante de toda la red,
mientras «Mi pedido» usaba el canal configurado.

### La decisión

1. **Compras decide** el pedido de traspaso de cada sucursal, en el pedido general.
2. **La sucursal no arma el pedido de rutina.** Ve **sólo su mesa** (un almacén) y lo que le llega. Si
   necesita algo que nadie planeó, **genera una requisición** desde una mini pantalla tipo «Mi pedido»
   (prellenada con el mismo motor, restando lo que ya viene y lo que Compras ya planeó) y **Compras la
   aprueba o la rechaza** — sigue siendo quien decide. Reusa `insertRequisition()`, su bandeja y la
   escalera `AUTOABASTO_SOLICITAR` / `_AUTORIZAR` / `_EXCEDER_TOPE` (`[AB.29]`).
3. **Una sola cuenta del renglón** (falta, ya viene, falta neta, surte, estado) en el servidor, con su
   tipo en `libs/contracts`; la mesa y «Lo que te llega» la consumen. Ninguna pantalla recalcula.
4. **Lo planeado por Compras se resta sólo cuando ya está en Kepler.** Antes se muestra y no se
   resta: restarlo diría «cubierto» de algo que todavía nadie capturó.
5. **La Suite decide, Kepler ejecuta.** El pedido de la Suite (el de Compras y la requisición de la
   sucursal) se pasa a Kepler, y **quien lo captura registra el folio en la Suite** (`[AB.30]`, D9):
   sin esa liga la Suite no sabe qué ya se pasó y cuenta el plan y su copia en Kepler como dos cosas.

### Lo que no cambia todavía, a propósito

- **Kepler sigue siendo donde se capturan requisiciones y traspasos.** El envío automático (Fase KR)
  queda para después; mientras tanto, el pase a Kepler es a mano y con folio registrado.
- Las tablas de AB.18 se reusan como borrador de la requisición de la sucursal.

### Riesgo con nombre

Que el plan de Compras no cubra lo que la sucursal necesita. `[AB.25]` punto 2 lo mide.

**Medido el mismo día (`[AB.25]`, `database/scripts/ab25-mesa-vs-pedido.js`):** el plan de Compras cubre
el **4.5 %** de las cajas que faltan (sucursales **7.8 %**; con ventana de 30 días, 12.2 %). La decisión se
mantiene. ⚠️ La cifra no separa «Compras planea poco» de «lo que se pasó a Kepler no se ligó», porque
sin folio lo capturado cuenta como «ya viene» y no como plan: por eso `[AB.30]` va antes de volver a
medirla.

### Rechazado

- **La mesa de varios almacenes a la vez:** cada sucursal ve sólo la suya (Edgar, 2026-10-23).
- **Agregarle a la mesa una segunda resta de «lo que viene»:** dos implementaciones de la misma
  cuenta divergen; así fue como la mesa quedó atrás de «Mi pedido».
- **La «Acción» por sobrante de toda la red en la mesa de la sucursal:** daba una instrucción que la
  sucursal no puede ejecutar. Se cambia por «Surte» (su matriz o proveedor); el sobrante de la red lo
  usa Compras, que es quien decide.

### Firmado con esta decisión (Edgar, 2026-10-23)

- «Mi pedido» se renombra **«Lo que te llega»**.
- **Las rutas quedan fuera de Autoabasto.** Las camionetas RD (501–505) se surten ellas mismas por
  ahora; meterlas al modelo exige su política de reorden, su canal y mapear `RD 50x` en el catálogo
  de destinos (`FASE_AB` §16.6).

---

## ADR-101 — Un retiro de CAOS que se lleva una persona es una CUSTODIA a su cargo, no efectivo del cajón; cada gasto pagado con él se enlaza al retiro

**Fecha:** 2026-10-23 · **Estado:** pedida por Edgar (PM), en código (`[CGA-A.50]`) · **Contexto:** Fase CGA.
Refina `[CG.96]` («no hace falta enlazar cada dispensación con el gasto que financió: el cajón es
la verdad»), que sigue valiendo para el retiro que sí entra al cajón.

### El problema

Edgar: *«hoy sacan 200 mil del cajero porque saben que se van a pagar 200 mil; ese movimiento ya no
se puede asociar a una salida de CAOS como tal»* y *«necesito que no arreglemos diferencias»*.

Medido en `pg-prod`, sólo lectura, 2026-10-23:

| Jornada | Retirado de CAOS | Gastos del libro | Corte |
|---|---:|---:|---|
| 19-oct | $261,110 | $32,705 | esperado $276,657 · contado $87,773 · **«falta» −$188,885** |
| 21-oct | $176,460 | $573,568 | **esperado −$221,512** · contado $23,757 · «sobra» +$245,269 |

`[CG.96]` suma todo lo dispensado al cajón del día y resta todo gasto. Con el retiro en bulto el
dinero está **en la calle, pagando**: un día el corte pide en el cajón lo que se llevó alguien y otro
día resta gastos que nunca salieron del cajón. Además `ux_caos_link_vivo` sólo permite enlazar un
retiro con UN gasto: de 409 retiros ($19.8 M) sólo 30 tienen enlace (7 % del dinero).

### La decisión

1. **Cada retiro se clasifica**: `cajon` (lo de siempre) o `custodia` (a cargo de una persona con
   nombre). Sin clasificar cuenta como cajón — así ningún corte viejo cambia — y **frena el cierre
   del corte** de su jornada.
2. **Un retiro paga muchos gastos.** La suma de los enlaces no pasa del retiro ni del gasto; lo
   garantiza un trigger en la base con candado por movimiento (reemplaza a `ux_caos_link_vivo`).
3. **El corte no pide en el cajón la custodia**: resta lo retirado en custodia el día del retiro y
   no resta los gastos pagados con ella el día del gasto (`caja-custodia.engine.ts`).
4. **Una custodia se cierra sólo de tres formas**: lo que sobró **regresa a CAOS** (atado a su
   depósito; el monto es el que contó la máquina), **entra al cajón** ese día, o queda como
   **faltante** con monto y nombre. Pasado el plazo con saldo, la custodia está **vencida**.

### Lo que esto NO prueba

Que un gasto enlazado sea verdad: un gasto inventado se enlaza y cuadra. Lo cierra la prueba de un
tercero por gasto (CFDI con forma de pago efectivo, o factura y recepción en Kepler capturadas por
otra persona), que es otro item. Tampoco se cuadran billetes por gasto: son fungibles y los
declara el mismo interesado (medido: 24 de 30 enlaces tienen billetes «idénticos» porque la
pantalla los copia del retiro).

### Riesgo con nombre

Que los gastos se capturen sólo en Kepler y no en la Suite: el retiro no se iría cerrando. No medido.

---

## ADR-102 — El efectivo de la Caja General se lleva en PARTIDA DOBLE: cada peso sale de una cuenta y entra a otra

**Fecha:** 2026-10-27 · **Estado:** firmada por el PM (D1, D2, D9, D10 de la Fase LE), en código (`[LE.1]`) · **Contexto:** Fase LE. Refina ADR-101: la custodia es una **cuenta** y el enlace gasto ↔ retiro es un **asiento**.

### El problema

El libro de Caja General era de entrada simple: cada movimiento decía «entró» o «salió», no **de
dónde a dónde**. La posición del dinero (cajón, máquina, calle, banco) se reconstruía con cuatro
mecanismos que no se conocían entre sí (enlaces a mano, `CG.58` por antigüedad, captura del
movimiento, custodia). Medido en `pg-prod` el 2026-10-27 (`database/scripts/le-metricas.js`): **86
depósitos · $1,703,230 explicados dos veces**, 6 de 13 cortes con un esperado que no se puede ir a
contar, 0 de 13 autorizados por otra persona.

### La decisión

1. Todo hecho que mueve efectivo produce un **asiento**: dos o más líneas sobre **cuentas** (las
   «bolsas» del plan: físicas con testigo, custodias, por rendir, tránsito, contrapartidas,
   diferencias, puente de divisas, apertura y suspenso) que **suman cero por moneda**.
2. En las cuentas físicas, cada línea lleva sus **piezas por denominación** y entre cuentas que
   cuentan piezas cada billete que sale de una entra a otra. Un importe tecleado no es un conteo.
3. El **saldo es la suma de los asientos**. La cabecera de saldo existe para bloquear y verificar.
4. **Sólo se agrega**: un error se corrige con una reversa autorizada que nombra al original.
5. Un **hecho externo** (máquina, Kepler) se registra una vez por versión; si la fuente lo cambia,
   reversa + versión nueva.

### Lo que NO decide

No es contabilidad: ContPAQi sigue siendo el sistema contable (ADR-040). Es el libro **operativo**
del efectivo físico. No incluye las cajas de sucursal.

---

## ADR-103 — El libro de efectivo vive en un esquema propio, se escribe por UNA función de la base, en centavos enteros y encadenado

**Fecha:** 2026-10-27 · **Estado:** firmada por el PM (D9, D10), en código (`20261027111930`, `[LE.1]`) · **Contexto:** Fase LE, reglas de banco B2, B6, B35, B39, B40.

### La decisión

1. **Esquema `cashbook` con dueño propio** (`cashbook_owner`, NOLOGIN). La app (`app_runtime`)
   **no tiene INSERT, UPDATE, DELETE ni TRUNCATE** sobre ninguna tabla del libro: lee y llama
   funciones `SECURITY DEFINER` con `search_path` fijo. La única que escribe asientos es
   `cashbook._post`, a la que la app no tiene acceso; entra por `post_entry` (sin autorización) o
   por `authorize_request` (con ella). Así **ningún** asiento, venga de donde venga, salta un
   invariante.
2. **Centavos `bigint`** en la base y en el código. Las vistas también exponen pesos.
3. **Un candado por libro** (la fila del contador) serializa todo asiento: consecutivo **sin
   huecos**, idempotencia sin carrera, cero deadlocks. Medido: `post_entry` p95 = 8.3 ms en 2,000
   asientos, en la base de prueba.
4. **Cadena de hashes**: cada asiento guarda `sha256` de su forma canónica, que incluye el hash
   del anterior. `verify_chain()` la recorre; un cambio por fuera (incluso del dueño) se detecta. La
   inmutabilidad la imponen triggers que también aplican al dueño; quitarlos es DDL y queda en
   `cashbook.ddl_audit` (event trigger).
5. La **huella de idempotencia la calcula la base** sobre el contenido; no confía en la del cliente.
6. Cuatro ojos en la base: ajuste, faltante, sobrante, apertura y reversa **siempre**; lo demás,
   arriba de `authorization_rules` (vacía hasta el umbral de D3). Quien autoriza ≠ quien registra,
   por usuario y por empleado.

### Riesgo con nombre

- El vínculo usuario → empleado no existe todavía: sin él, dos usuarios de una persona sólo se
  detectan si la API manda el empleado (deuda de LE.4).
- `cashbook.current_tenant()` repite la expresión de `current_tenant_id()` porque ésa quedó en
  `public` en prod y en `identity` en la base de prueba: si un día cambia cómo se fija el tenant,
  hay que cambiar las dos.

---

## ADR-104 — Los movimientos de tesorería se MANTIENEN por cambio en la base, no se recalculan con `REFRESH`

**Fecha:** 2026-10-27 · **Estado:** propuesta, espera firma del PM · **Contexto:**
`[OPS-AUD.11]`, análisis en [`PLAN_AUDITORIA_PLATAFORMA_2026-10-27.md`](FASES/PLAN_AUDITORIA_PLATAFORMA_2026-10-27.md) §7bis y diseño en §9.

### Por qué

Pedido del PM: *«caja general necesita la información de inmediato, pero refrescar no es una
solución»*. Medido en prod el 2026-10-27: `REFRESH mv_caja_movimientos` es el **68 % de todo el
costo de refrescar** de la base (35,730 s en 27 h, ~3 veces por minuto, 7.5 s cada una), y cada
refresco recorre los ~651 mil renglones de `kepler_ods.kdm1` para reflejar, en promedio, **menos
de un cambio** (`kdm1` recibe ~130 cambios por hora). La latencia de la caja la pone ese refresco.

### La decisión

1. **Una tabla `analytics.bank_movement_legs`** con una fila por pierna de movimiento de
   tesorería (todas las cuentas: banco, caja y puente), con la llave de origen de `kdm1`.
2. **Una sola función** `analytics.kdm1_legs(kepler_ods.kdm1)` sabe convertir UN renglón de
   `kdm1` en sus piernas. La usan el trigger, la carga inicial y la revisión nocturna: la regla
   vive en un solo lugar.
3. **Triggers por sentencia** (con tablas de transición) en `kepler_ods.kdm1`: borran las piernas
   del renglón viejo y escriben las del nuevo. El costo es proporcional a lo que cambió.
   `TRUNCATE` y cualquier cambio en `kdb1` (catálogo de cuentas, 0 cambios en 5 días) reconstruyen
   todo, que es lo correcto para un catálogo.
4. **Nunca frena la ingesta:** el trigger atrapa su propio error, lo registra con la llave del
   renglón y deja pasar el `kdm1`. La diferencia la corrige la revisión nocturna y queda
   **declarada**, no escondida.
5. **Lo que cambia por fuera de `kdm1` se cruza al LEER, no se guarda:** catálogo de cuentas
   (`kdb1`), `finance.bank_accounts` y el complemento de pago SAT. Así un complemento que llega
   después aparece al instante, sin depender de un refresco.
6. `analytics.kepler_bank_movements` y `analytics.mv_caja_movimientos` **conservan su nombre y
   sus columnas** y pasan a leer la tabla. Ninguna pantalla cambia.
7. El aviso a la pantalla (`NOTIFY caja_movimientos`, con la misma firma de hoy) lo da el trigger
   cuando cambió alguna pierna de caja. Se retiran el cron de cada minuto y el carril
   `caja-mv-push`.
8. **Árbitro nocturno, fuera de horario:** compara la tabla contra el cálculo completo de la
   función, corrige y reporta en Salud BD cuántas filas difirieron. Distinto de cero = el trigger
   tiene un hueco con nombre.

### Por qué no lo otro

- **Refrescar más seguido o con compuerta:** ya se hizo (firma de 638 ms, `NOTIFY`), y sigue
  recorriendo la tabla completa en cada cambio.
- **Hacerlo en `feeds-ingest`** (que ya sabe qué filas cambió): deja fuera a cualquier otro
  escritor de `kdm1` (reconciliación, borrados de la cola, una corrección a mano). El trigger no
  depende de quién escribe.
- **Vista sin materializar e índice:** medido y refutado en `20260923130000` (el filtro va por
  `btrim(c45)` contra un catálogo y el plan no cambia).

### Riesgo con nombre

- Es una materialización: si la función y el trigger divergen de lo que la vista vieja hacía, se
  publica un número distinto. Por eso hay paridad fila por fila contra la vista vieja **antes**
  de cambiar a los lectores, y árbitro nocturno después.
- El trigger agrega trabajo a la transacción de ingesta de `kdm1`. Se mide en la prueba y en prod
  (latido de `ods-live-caja`) antes y después.
- Mantener por cambio es un primitivo genérico; aquí se resuelve para tesorería. Llevarlo a
  `libs/` para otras vistas es deuda con nombre (ADR-056).

---


# Resumen de ADRs movido de CLAUDE.md (2026-10-14)

## ADRs vigentes (resumen)

- **ADR-001** ✅ Tracking via markdown en repo (no Linear/Jira).
- **ADR-002** ✅ Orden de fases: limitaciones primero.
- **ADR-003** ❌ Superseded by ADR-010.
- **ADR-004** ❌ Superseded by ADR-009.
- **ADR-005** ✅ Stack mobile: extender `apps/view` con módulo `vendor/` (no app RN separada). Decidido 2026-05-26.
- **ADR-006** ⏳ WhatsApp BSP — pendiente.
- **ADR-007** ⏳ LLM provider — pendiente.
- **ADR-008** ⏳ Partner fintech — pendiente.
- **ADR-009** ⚠️ Superseded por pivot 2026-05-26: Kepler no existe, core comercial se construye desde cero. El plan FDW se reactiva si aparece ERP externo.
- **ADR-010** ✅ Multi-tenancy aceptado: shared DB + `tenant_id` desde DB nueva.
- **ADR-011** ✅ 2026-05-27 — Embeddings: Voyage AI `voyage-3` (1024 dims, multilingual). Necesita `VOYAGE_API_KEY`.
- **ADR-012** ✅ 2026-05-27 — pgvector en DB legacy ahora; la columna `embedding` se mueve con la tabla cuando se migre TM a multi-tenant.
- **ADR-016** ✅ 2026-06-10 — Motor de Inteligencia Comercial (respuesta a comparativa yom.ai): **el motor decide, el agente comunica, el LLM fuera del camino del dinero**. 5 capas (Customer 360 → Decisión → Agente → Canales → Feedback). Build por rebanada vertical. Plan en [`FASE_M`](docs/IMPLEMENTACION/FASES/FASE_M_MOTOR_INTELIGENCIA.md).
- **ADR-018** ✅ 2026-06-11 — **Thot**: motor comercial multi-señal (rotación/margen/afinidad/zona/momentum/whitespace), heurístico→ML→agente, feedback loop = entrenamiento. Evoluciona ADR-016.
- **ADR-020** ✅ 2026-06-16 — **Horus**: Supervisor AI de ejecución en Trade. Hereda ADR-016 (motor decide / agente comunica / LLM fuera de lo laboral). Nivel **co-piloto** (acción → `pending_approval`). Motor SEPARADO de Thot (`libs/trade`). 3 capacidades: parte diario, visión de fotos, fraude. Plan en [`FASE_HORUS`](docs/IMPLEMENTACION/FASES/FASE_HORUS_SUPERVISOR_AI.md).
- **ADR-021** ✅ 2026-06-17 — **Aprendizaje de Horus** (track Horus.L): el motor aprende (determinista/auditable/overridable), el LLM sigue fuera del lazo. Taxonomía L0 memoria→L1 baselines→L2 auto-calibración→L3 efectividad (diff-in-diff)→L4 pesos adaptativos→L5/L6 diferidos. **Ship-collector-before-learner** (gate por calendario, no código). L2 ✅ en código (precisión por regla → suprime/capa ruidosas; pin humano). Plan en [`FASE_HORUS`](docs/IMPLEMENTACION/FASES/FASE_HORUS_SUPERVISOR_AI.md).
- **ADR-027** ⏳ 2026-07-02 — **Última milla** (entrega a domicilio local): orquestación, no módulo nuevo. Pedido = `commercial.orders (delivery_type='home_delivery')`, entrega = `logistics.*` (guías/POD/GPS/ETA ya existen), moto = `logistics.vehicles`. Lo nuevo = el dinero: `PaymentsService` multi-método + corte de caja con arqueo. Quita cash-only global (cierra deuda Fase B). Hereda ADR-016/020. Propuesto. Plan en [`FASE_LM`](docs/IMPLEMENTACION/FASES/FASE_LM_ULTIMA_MILLA.md).
- **ADR-034** ✅ 2026-07-27 — **Rastreo de flota**: el proveedor GPS (MagniTracking/GPS-Server.net) vive detrás de `FleetProviderPort`; como **no hay API oficial**, el adapter replica el login de sesión + poll de la web. Cambiar de proveedor = cambiar solo el adapter. Hereda ADR-016. Plan en [`FASE_LT`](docs/IMPLEMENTACION/FASES/FASE_LT_RASTREO_FLOTA.md).
- **ADR-028** ⏳ 2026-07-06 — **Maat**: AI de Finanzas SIN fine-tuning. Conocimiento curado + chat tool-use (cero números del LLM) + motor determinista de patrones (riesgo/error/oportunidad) + aprendizaje Horus-L (baselines → auto-supresión por feedback). `libs/finance`, hereda ADR-016/021/026. Propuesto. Plan en [`FASE_MAAT`](docs/IMPLEMENTACION/FASES/FASE_MAAT_FINANZAS_AI.md).
- **ADR-040** ✅ 2026-07-27 — **Conector ContPAQi** (Fase CP): integrar, NO construir. ContPAQi (SQL Server, instancia COMPAC @ .35) = SoR contable/fiscal; la plataforma = engagement (lee balanza/bancos/proveedores → Maat+CB; jamás escribe directo; push por import de archivo HITL diferido). Hereda ADR-016/028. Plan en [`FASE_CP`](docs/IMPLEMENTACION/FASES/FASE_CP_CONTPAQI.md).
- **ADR-051** ✅ 2026-08-29 · ⚠️ **enmendado 2026-08-31** — **Rentabilidad** (Fase MR): el margen se mide con el costo del **hecho de venta** (`analytics.sales_daily.cost`), NO con `catalog.products.cost_base` — que viene por CAJA y mezclaba unidades. **La enmienda:** el fact no es "el costo del PdV" — en la mitad Kepler es `revenue/(1+markup_pct)`, álgebra ciega al precio. El costo canónico pasa a ser `kdm2.c62`/`c63` × `v_supplier_cost_ladder`, y eso **exige persistir primero el peldaño cobrado**. `cost_base` queda sólo para valuar inventario; lo que no tiene fuente o unidad confirmada **se declara**, no se dibuja como cero. Plan en [`FASE_MR`](docs/IMPLEMENTACION/FASES/FASE_MR_MOTOR_RENTABILIDAD.md) · diagnóstico en [`FASE_MR_COSTO_Y_UNIDAD`](docs/IMPLEMENTACION/FASES/FASE_MR_COSTO_Y_UNIDAD.md).
- **ADR-055** ✅ 2026-09-03 — **La cantidad se muestra en la unidad MÁS GRANDE (la caja), y el divisor es el del ERP que manda en ESE almacén** (Fase RA, `/compras/pedido`). Kepler guarda la existencia en su unidad base; Wincaja en **su unidad de venta** (el PAQUETE en multipack). La pantalla dividía todo por un factor por PRODUCTO → en Wincaja salía ~10× más chica. **Y no era cosmético:** `analytics.product_demand.daily_pieces` normaliza la demanda a la base y `replenishment_plan.stock_pz` **no** (el nombre miente) → el motor restaba piezas menos paquetes: **$866,805 de sobre-pedido** y **$2.68M de inventario invisible** (~355 SKUs; las 6 sucursales Kepler, cero cambio). Resolvedor canónico `analytics.v_warehouse_box_factor` (vista) → `replenishment_plan.display_bf`; `transferPlan`/`overstockList` pasan a calcular **en cajas** (la única unidad que los dos ERPs declaran). ⚠️ **Es divisor de PRESENTACIÓN: el dato base NO se convierte** — ya se intentó y rompió el pedido. ⚠️ **La unidad de una columna NO se hereda de su fuente**: probarla en la tabla que el consumidor lee, con el precio realizado contra `v_product_unit_ladder`. ⚠️ **Colisión: ADR-052 está triple-ocupado** (contratos de tipos + Fase LC + BFF Command Center) — esta línea se renumeró a 055; LC y Command Center siguen sin resolver. Detalle en [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) §8ter.
- **ADR-057** OK 2026-09-07 - **La unidad se resuelve UNA vez, con testigo y con metodo** (Fase U). El resolvedor `analytics.v_unit_truth` (vista, tenant x almacen x producto) **no reimplementa la precedencia**: la LEE de `v_warehouse_box_factor` + `v_product_box_factor` y agrega lo que faltaba, el **testigo** y el **veredicto**. **El testigo que nadie habia buscado:** `v_supplier_cost_ladder.units_per_box` = lo que se le PAGO al proveedor (derivado de `kepler_ods.kdpv_prov_prod`, independiente de la etiquetera). La doc marcaba la etiquetera con "no verificable" y coincide con lo pagado en **5,569 de 5,578 SKUs (99.84%)**; la cobertura verificable de la venta pasa de 44.8% a **93.1%**. **Y se da vuelta la sospecha: la fuente PEOR es el override manual** (62 de 277 contradicen, $6.17M). `metodo_cajas` **ORDENA los testigos** en vez de elegir uno: dinero (87.8%, inmune a la unidad del numerador) > peso > divisor verificado > unidad_es_caja > **sin_metodo (NULL con motivo, NUNCA 0)** = 91.7% de la venta con cifra defendible. El arbitro de dinero refuto la solucion obvia: en **296 SKUs ($78.3M) ningun divisor acierta**, porque `sales_daily.units` mezcla peldanos dentro de un mismo almacen. `sales_daily` gana `rung_factor`/`rung_mixed`/`units_unresolved` (el importer ya lo calculaba y lo tiraba a un console.log). ⚠️ **Lo que el resolvedor no cubre se ENUMERA** en `v_unit_truth_coverage`: una fila ausente llega NULL a un LEFT JOIN y se lee como sana. ⚠️ **Tras cada `CREATE OR REPLACE VIEW` sobre una vista con RLS, re-aplicar `security_invoker` y el `GRANT`** - no se heredan (una mig de esta fase lo perdio y solo lo vio la asercion de metadata del candado). ⚠️ **Cuando un CASE mezcla dos preguntas, la precedencia le miente a una** - paso 3 veces en una fase. Detalle en [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) 8sexies.
- **ADR-059** ✅ 2026-09-09 — **La verdad absoluta se ARBITRA, y lo que no se puede arbitrar se DECLARA** (Fases K + KE). El dato canónico no alcanza: cada número publicado necesita un **árbitro del mismo ERP y del mismo grano**, un **veredicto por fila** y un **hueco declarado con nombre y monto**. Cinco reglas: (1) cada ERP se juzga con SU evidencia — Kepler contra Kepler, Wincaja contra Wincaja; (2) el **dinero arbitra la cantidad** y el **costo arbitra mejor que el precio** por razón estructural (el precio tiene niveles y descuentos: contradice **9× más** que el costo, 59,612 vs 9,102) — el precio **se conserva pero no vota**; (3) el costo viene del **mismo ERP y almacén** que la cantidad; (4) lo que no se puede medir se **declara** (NULL, nunca 0, y las ausencias distintas con etiquetas distintas); (5) **un árbitro que nunca contradice es un espejo** — hay que probarlo contra un conjunto que otro testigo ya juzgó mal. **Dos cifras publicadas se movieron:** la venta **+$15.8M/90 d (+30.6%)** porque el fact contaba sólo el ticket, y el inventario **−$4.47M (−6.71%)** porque se valuaba con el catálogo (con impuesto) en vez del costo de Kepler por sucursal×SKU. ⛔ **`U-D-8` no es arbitrable y el límite es de la fuente** (`c62` y `c63` vacíos en el 98.81%). ⚠️ Wincaja fuera por decisión, con su árbitro ya medido. Detalle en [`docs/VERDAD_ABSOLUTA.md`](docs/VERDAD_ABSOLUTA.md).
- **ADR-056** ✅ 2026-09-05 — **Verdad y procedencia** (Fase VP): un número publicado carga con qué se calculó, y **lo que no se pudo medir se DECLARA**. La auditoría midió que **no falta arquitectura** — cada primitivo (frescura, cobertura, unidad, versión de la regla, valor anterior, cuadre contra árbitro, latido) **ya existía bien hecho en UN solo dominio y nunca se generalizó**: frescura en **4 de 171** endpoints, latido en **13 de 109** importers y **0** de los de datos maestros, **6** menciones de `as_of` en **874** interfaces de respuesta. Reglas: la forma la define un contrato (`libs/contracts/http/provenance.contract.ts`), el veredicto es **ternario** (`fresh|stale|unknown` — un booleano no puede decir "no sé"), **poblado ≠ fresco** y **ordenar ≠ depender**, un primitivo no cierra la fase hasta vivir en `libs/`, y **un gate sin prueba negativa es una intención**. ⚠️ Rechazado explícitamente: reordenar en capas (MR.5 tenía capas limpias y publicaba 3.3 pp de margen falso), golden-master como cimiento, y tomar el Excel de contabilidad como verdad (traía un typo de $183M). Detalle en [`02_DECISIONES_ARQUITECTURA`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md) · plan en [`FASE_VP`](docs/IMPLEMENTACION/FASES/FASE_VP_VERDAD_Y_PROCEDENCIA.md).
- **ADR-054** ✅ 2026-09-02 — **El permiso es una CLAVE, no una tupla acción/sujeto: CASL se retira** (Fase AUTHZ). El gating —back y front— es lookup por **clave exacta** sobre el mapa de permisos, y el god-mode se resuelve por **nombre de rol** (`isPlatformAdminRole`). Medido antes de decidir: **4 compuertas muertas** porque sólo 1 de 32 `*_GESTIONAR` concedía `'manage'` (y en CASL `manage` es comodín de la REGLA, no de la consulta) → **5 usuarios activos en prod** con un permiso que no se honraba; **51 de 164** claves del enum sin regla; **cero** `conditions` en todo el repo; `rules` duplicaba el mapa en un JWT de ~11.6 KB. ⚠️ Al agregar un permiso, cablearlo en el enum + `authz-tree` + el gate por clave — **no** hay mapas de subject/action que actualizar. Detalle en [`02_DECISIONES_ARQUITECTURA`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md).
- **ADR-058** ✅ 2026-09-01 — **Migración de `megadulces-api-ready`** (Fase CV): migración física (no absorción funcional) del catálogo/verificador/tienda mayorista externo a `apps/catalogo-kp`, preservando lógica y conexión directa a `KP_CONCENTRADA`. Deployment **on-prem, no Railway** (hereda el principio A1 de Fase KV: ninguna base Kepler es alcanzable desde Railway). Rol de base **dedicado** (`catalogo_kp_runtime`), nunca `app_runtime` — GOTCHAS.md §24 documenta que ese rol es del cluster `.245`, compartido con `postgres_platform`. Plan en [`FASE_CV`](docs/IMPLEMENTACION/FASES/FASE_CV_CATALOGO_TIENDA_MAYOREO.md).
- **ADR-060** ⏳ 2026-09-10 — **La capa de ingesta se muda a un servidor Linux dedicado, y se muda como una UNIDAD: fuente + carriles + agenda** (Fase VL). El sustrato es **Docker Compose declarado en el repo**, no tareas del sistema operativo: el defecto no es el lenguaje del lanzador (`.vbs`/`.cmd`) sino que la agenda vive fuera del repo y **no declara entrega**. Medido en `.249`: 6 contenedores (volumen de **54.73 GB**) + **21 tareas**, 17 de ellas atadas a una sesión de usuario. **⚠️ Mover "el contenedor del ODS" solo NO rinde** — su fuente es el `pgvector-md` de la misma máquina con **8 suscripciones lógicas vivas**; la unidad mínima es el **par fuente + carriles**. La fuente se muda por **copia física del volumen** (misma major PG 18): preserva `pg_replication_origin` y las 8 suscripciones **retoman desde su slot sin hueco**; se rechaza `copy_data=true` como plan A (re-sincroniza 55 GB por los enlaces que ya son el cuello de botella). **Lo que no corra en Linux se DECLARA con dueño y fecha** (hoy: los 3 carriles Wincaja con PS32+Jet sobre `Z:`). Hereda ADR-053 (el latido mide **entrega**; el veredicto necesita brazo) y ADR-056 (migrado = **latido verde en prod**, no "el contenedor arrancó"). Se rechaza mover prod antes que la ingesta: el riesgo está de este lado. Plan en [`FASE_VL`](docs/IMPLEMENTACION/FASES/FASE_VL_VPS_LOCAL.md).
- **ADR-081** ⏳ 2026-10-01 — **Mesa de Servicio** (Fase MS): el **ticket ES la tarea** (`servicedesk.requests` declarada en el contrato de tarea, `assigned_by` uuid), la **prioridad se sugiere y la confirma quien atiende** (nadie se autodeclara Urgente), el **SLA primero mide** (escalamiento apagado ~30 días: `cash-count-sla` se retiró por mal calibrado) y el aviso se mide por **entrega**. `SERVICIO_REPORTAR` es una clave repartida a todos pero **no un destino del mapa** (rompería la auto-entrada de `/projects`). Lo que nace en el worker no puede emitir por WebSocket → canal `app` por poll. Bitácora↔task: se PREPARA (`work_log`, `BITACORA_PORT` no-op), no se ejecuta. Propuesto. Plan en [`FASE_MS`](docs/IMPLEMENTACION/FASES/FASE_MS_MESA_DE_SERVICIO.md).
- **ADR-076** ⏳ 2026-09-21 — **Un KPI directivo se publica sólo si (1) alguien OCUPA el puesto que responde de él, (2) su cifra sale de la MISMA fuente que la pantalla a la que enlaza, y (3) su veredicto lo emite el SERVIDOR contra un umbral registrado — sin umbral el estado es `sin_meta`, NUNCA `ok`** (Fase CDRP). Lo obliga la medición: `direccion` y `direccion_comercial` tienen **0 personas**, así que tres commits de tablero directivo están en prod **sin que los vea nadie**; y los renglones de presupuesto siguen en **0**, o sea que **13 de 16 KPIs primarios no pueden tener semáforo**. Contra la spec: sus **tres** estados (§12) dejan que un KPI sin meta salga verde — es el `cfg ? classify : 'ok'` que la Fase VP midió — y su umbral **porcentual** (§13) se rompe con meta 0, que es un objetivo real acá; van **cinco** estados y umbrales **absolutos** con CHECK de coherencia. Las dos ausencias no son la misma (`sin_medir` la arregla Sistemas, `sin_meta` Dirección) y `ORDEN_KPI_ESTADO` pone `ok` **último**, para que un tablero ordenado por estado no esconda justo lo que nadie puede juzgar. ⭐ Corolario: **ocupar la silla no exige mover a nadie de puesto** — `identity.user_responsibilities` ya tiene endpoint y UI. **Se rechaza:** el tablero como pantalla aparte (rompería `[SN.30]`), sembrar umbrales «de ejemplo» (la tabla nace vacía **con candado**), aflojar un umbral para que un mosaico salga verde (con 89.7% de cartera vencida medida, la primera fila nace `bad` y **eso es correcto**), y construir liquidez/EBITDA/capital de trabajo — no son consultas, son decisiones contables, y se **declaran con dueño**. ⚠️ **Una medición con fecha es código que caduca**: la que justificaba la tabla vacía duró tres días y vivía en un `COMMENT ON TABLE` de prod — si sostiene una decisión, va en un test que se ponga rojo. Hereda ADR-056/053/021/057/061 y `[JZ.6]`. Plan en [`FASE_CDRP`](docs/IMPLEMENTACION/FASES/FASE_CDRP_CUADRO_RESULTADOS.md).

- **ADR-093** ⏳ 2026-10-16 — **El movimiento de caja lo registra la máquina; el humano pasa a revisar EXCEPCIONES** (Fase CG). Supersede en parte la regla 1 de ADR-070 §8.5 (*«nada se guarda sin que un humano lo vea»*), que era una **compensación por un motor que adivinaba** — desde `[CG.20]`/`[CG.21]` el movimiento nace de un documento del ERP y su cuenta sale de **la póliza de ese mismo documento**: el humano no validaba un juicio, reteclaba un acuse. Medido: **117 de 130 (90.0 %) ya se resolvían sin que nadie eligiera**, 113 de ellos por la póliza; y el precio del clic eran **89 capturados contra 110 pendientes** con el 78 % del rezago en un día y un corte cerrado con esperado **−$149,915.32**. El motor **no tiene resolvedor propio** (llama a `crearLote()`, el del botón: un motor paralelo ya divergió en `[CG.27-B.0]`), automatiza **el clic y no el criterio**, firma con cuenta de servicio propia, **arranca apagado y simula por default**, y conserva los cuatro frenos: fecha futura, nada sin vincular, el lote espeja al ERP, y un **piso de alcance** sin el cual escribiría **$162,080,748.92** ya conciliados en el Access. ⛔⛔ **Rechazado por medición: rellenar con el Nivel 2** (lo que contabilidad posteó) — control sobre 120 casos con respuesta conocida: **0 % de coincidencia**, porque la póliza dice `201 PASIVO` (el pago **salda**) y la historia dice `602-013`/`611-002` (dónde se **devengó**): usarla contaría el costo **dos veces**. ⭐ Y lo que hoy no resuelve **resuelve solo**: la cobertura de la póliza va de **90.5 % a 0-2 días a 100 % a 8-30**, así que el mecanismo es **reintentar, no adivinar** — de ahí el cron cada 15 min. **Abierto `[H9]`:** por qué Kepler dejó de registrar depósitos `U-A-5` el 12-oct (de ~90-115/semana a **3**); mientras siga así la bandeja se vacía sola y un motor sano reporta cero con razón. Plan en [`FASE_CG`](docs/IMPLEMENTACION/FASES/FASE_CG_CAJA_GENERAL.md).

- **ADR-094** ⏳ 2026-10-16 — **La obligación de pago se DERIVA de la deuda viva de Kepler, y la autorización es LIBERAR EL DÍA** (Fase TP). Supersede en parte ADR-064 (que exigía obligación **capturada** y autorizada en su módulo de origen): la tesis del calendario-consumidor se sostiene, el **alcance** que produjo no — medido, la deuda de proveedor es **$136,322,731 (2,960 docs)** y el calendario podía programar **$2,738,088 (37)**, o sea **2.0 %**, porque la única puerta es Entregas de Compras y un flete, un servicio o un crédito **no tienen por dónde entrar**. `[TP.15]` ya lo había escrito como pendiente («la opción B»). **Programar pasa a ser proponer**; el compromiso nace cuando Gerencia/Dirección libera el lote con las dos firmas que ADR-065 ya construyó. La reserva **no se muda** (sigue en `payment_allocation_items`; el disponible se calcula al vuelo, que es la cuenta que `assertKeplerBalance` ya hacía), la llave es un **uuid determinístico** (`md5(...)::uuid`, porque `obligation_id` es uuid y la natural es compuesta), el dedupe va por las 4 llaves `kepler_*` (**las 37 capturadas casan: sin dedupe serían 37 duplicados exactos**) y los internos `TI*` **se excluyen: no son deuda** (58 docs, $1,155,161, inflaban el denominador). ⭐ Corolario medido: los **41 docs / $38,012,268** sin clasificar son créditos BBVA/BanBajío, préstamos y tarjetas → **`financial_commitments` (0 filas) también es derivable**. Arbitrado contra la regla del ECA: desviación **0.13 % ($172,180 / 30 docs)**. ⛔ **Hipótesis refutada:** «la vista publica deuda cancelada como viva» es falso — 3 docs, **$293**; el riesgo va al revés (467 aplicaciones por $13.9M de abonos cancelados, casi todas sobre documentos ya saldados). **Rechazado:** una bandeja de aceptación propia (duplicaría ADR-065 y agregaría un trámite diario sobre 2,890 documentos); lo que se pierde está dicho: cualquiera con `FINANCE_PAYMENTS_GESTIONAR` puede **proponer** el pago de cualquier factura — el candado sigue siendo que otro libere el día. ⛔ **Abierto, y no es código:** ese candado **nunca se ejerció** — 5 lotes `draft`, **0 días autorizados en toda la historia**. Plan en [`FASE_TP`](FASES/FASE_TP_CALENDARIO_PAGOS.md) §TP.17–TP.20.

- **ADR-095** ⏳ 2026-10-19 — **Que ES cada documento de venta de Kepler es un dato NUESTRO, con el universo tomado del ERP** (Fase VEC): la clase vive en una tabla propia porque el ERP no la trae (probado: las banderas de kdmm NO distinguen contado de credito, y una de ellas difiere entre sucursales); el universo sale de kdmm, asi que un tipo nuevo aparece solo como sin_clasificar; cinco clases y ninguna es «otros»; lo que nadie clasifico se DECLARA con su importe. ⚠️ Cada clase exige su MEDICION: UD0601 «Factura global» ($116 M) se habia marcado espejo por el nombre.

- **ADR-100** ✅ 2026-10-23 — **El pedido de traspaso de una sucursal lo decide Compras; la sucursal ve SÓLO su mesa y, si lo necesita, genera una requisición que Compras aprueba** (Fase AB §16). El mismo pedido se decidía en tres lugares (Compras: 675 traspasos en 30 días · «Mi pedido»: 22 de 23 eventos de Dirección · los `U-D-40` que se capturan en Kepler en la base de la matriz) y la Suite no sabía cuáles de los suyos se habían pasado: el pase es a mano y sin folio. Una sola cuenta del renglón en el servidor (tipo en `libs/contracts`) para la mesa y «Lo que te llega»; lo planeado por Compras se resta sólo cuando ya está en Kepler. La Suite decide y Kepler ejecuta: quien pasa el pedido a Kepler registra su folio (`[AB.30]`). Medido (`[AB.25]`): el plan de Compras cubre el 4.5 % de las cajas que faltan; sin el folio no se distingue «planea poco» de «se pasó y no se ligó».

- **ADR-101** 🔨 2026-10-23 — **Un retiro de CAOS que se lleva una persona es una CUSTODIA a su cargo, no efectivo del cajón** (Fase CGA, `[CGA-A.50]`). Cada retiro se clasifica `cajon` | `custodia`; un retiro paga muchos gastos (trigger: la suma de enlaces no pasa del retiro ni del gasto, reemplaza a `ux_caos_link_vivo`); el corte no pide en el cajón la custodia; se cierra sólo regresando a CAOS (monto de la máquina), al cajón o como faltante con nombre. Medido: 19-oct «falta» −$188,885 y 21-oct esperado −$221,512 eran el mismo dinero en la jornada equivocada. ⚠️ No prueba que el gasto sea verdad: eso es la prueba de un tercero por gasto.
- **ADR-102** 🔨 2026-10-27 — **El efectivo de la Caja General se lleva en PARTIDA DOBLE** (Fase LE, refina ADR-101): todo hecho produce un asiento que suma cero por moneda y, en cuentas físicas, conserva cada pieza por denominación; el saldo es la suma de asientos; sólo se agrega y se corrige con reversa autorizada. Medido: 86 depósitos · $1.70 M explicados dos veces con el libro de entrada simple.
- **ADR-103** 🔨 2026-10-27 — **El libro vive en el esquema `cashbook`, se escribe por UNA función de la base, en centavos y encadenado** (Fase LE): la app no tiene permisos de escritura en las tablas; consecutivo sin huecos con un candado por libro; cadena `sha256` verificable; huella de idempotencia calculada por la base; cuatro ojos en la base.
- **ADR-104** ⏳ 2026-10-27 — **Los movimientos de tesorería se MANTIENEN por cambio, no se recalculan con `REFRESH`** (`[OPS-AUD.11]`): tabla `analytics.bank_movement_legs` + una función por renglón de `kdm1` + triggers por sentencia; lo que cambia por fuera de `kdm1` se cruza al leer; árbitro nocturno. Medido: el refresco de caja es el 68 % del costo de refrescar y recorre 651 mil renglones por menos de un cambio. Propuesta, espera firma.
## ADR-105 — Un pedido del vendedor puede surtirse en varias sucursales de su zona: «pedido agrupado»

**Fecha:** 2026-10-23 · **Estado:** decidido por David (dev) en sesión, **pendiente de visto bueno de Edgar** ·
**Tickets:** `[MCP.3.12]` (ver existencias de la zona), `[MCP.3.13]` (surtir de otra sucursal) ·
**Contexto:** «nos dieron permiso de vender de otras sucursales» (David, 2026-10-23).

### El problema

El vendedor sólo veía y pedía la existencia de SU sucursal. Ahora puede vender de las otras sucursales de su
**zona** (La Piedad = PH, LPA, 8ES, YU · Zamora = DAMASO, CAN · Morelia = MM, MA; el CEDIS no cuenta). Todo el
sistema asumía **una sucursal por pedido**: la sucursal vive sólo en `commercial.orders.warehouse_id` y de ella
dependen el precio por plaza, quién surte (`presale_picks`, un surtido por pedido), el aviso al surtidor, el ticket
de Kepler (`ux_okd_pedido_vivo`, uno por pedido), la guía del repartidor (`ux_lgo_pedido_cargado`) y la liquidación
(una sucursal por liquidación). Medido en el código el 2026-10-23 con cuatro barridos independientes.

### Reglas de negocio (David, 2026-10-23)

1. Sólo sucursales de la **misma zona** (`commercial.warehouses.purchase_zone`, que ya agrupaba así).
2. Para el vendedor y el cliente es **UN pedido**, aunque lo surtan varias sucursales.
3. **Lo que surte cada sucursal se cobra en ESA sucursal** (su Kepler, con su precio).
4. **El repartidor pasa a recoger** a cada sucursal lo que se pidió de ahí.
5. Si el cliente no existe en el Kepler de la otra sucursal, **se da de alta ahí** y su clave se liga en la Suite.
6. **Todo el dinero se entrega en UNA caja** (la del repartidor), que liquida también las partes de otras sucursales.

### La decisión: «pedido agrupado»

- Cada renglón guarda de qué sucursal se surte (`order_lines.source_warehouse_id`, validado contra la zona en el
  servidor) y se tarifica con el precio de esa sucursal.
- Al **mandar** el pedido (`place()`), los renglones de otra sucursal se **mueven** a una **parte**: otra fila de
  `commercial.orders` con `warehouse_id` = esa sucursal y `group_id` = el pedido principal. Si todo se pidió de
  otra sucursal, no queda un pedido vacío: el principal toma esa sucursal.
- Cada parte es un pedido normal de UNA sucursal, así que surtido, aviso, ticket de Kepler y guía **siguen
  funcionando sin cambio de modelo**. Lo que cambió es lo que de verdad cruza sucursales:
  - surtido por ruta por sucursal (`commercial.seller_route_day_picks`);
  - clave de Kepler del cliente por sucursal (`commercial.customer_branch_keys`);
  - el repartidor ve las partes de sus grupos;
  - la caja liquida guías de recolección de otras sucursales.
- Las pantallas muestran el grupo como uno: «se surte en LPA y PH», «parte de P-10482».

### Alternativa descartada: la sucursal en cada renglón

Dejar un solo pedido con la sucursal por renglón obligaba a rehacer unos 30 puntos: precio, surtido (único por
pedido), avisos, ticket de Kepler (único por pedido), guías, liquidación y mesa. Era más fiel al modelo de datos
pero con mucho más riesgo de romper lo que ya funciona. El agrupado da lo mismo al usuario con una fracción del cambio.

### Riesgos con nombre

- El cliente recibe **un ticket por sucursal**. Para él es un pedido, pero en papel son dos.
- **Dinero entre sucursales:** la caja que liquida recibe dinero cobrado en el Kepler de otra sucursal. La
  liquidación lo desglosa por sucursal; **cómo se transfiere ese dinero lo define Finanzas**.
- **La zona es la de compras** (`purchase_zone`). Si un día la zona de venta deja de coincidir, hace falta su propio dato.
- Hasta que el cliente tenga clave en el Kepler de la otra sucursal, la mesa no puede ligar el ticket de esa
  parte. Se dice («cliente de otra sucursal») y se ofrece ligar la clave.

## ADR-106 — La preventa llega al surtidor pedido por pedido; se apaga el surtido de ruta junto

**Fecha:** 2026-10-26 · **Estado:** decidido por David (dev) en sesión, **pendiente de visto bueno de Edgar y del PM** ·
**Ticket:** `[MCP.3.15]` · **Revierte en la práctica:** `[MCP.3.6]` (la ruta como UN pedido global).

### El problema

Con MCP.3.6, todo lo que el vendedor levantaba con la ruta abierta se retenía hasta «Finalizar ruta» para surtirlo
en una sola pasada. El surtidor esperaba: en un día de ejemplo (6 pedidos de 9:00 a 15:30, fin 16:00), 3 h 43 min
de espera promedio por pedido, y el primero esperaba 7 horas.

### La decisión

- Cada pedido le llega al surtidor en cuanto el vendedor lo manda, suelto, como el método anterior.
- Se apaga con una constante (`SURTIDO_DE_RUTA = false`, `presale-route.engine.ts`), no se borra: no se retiene el
  aviso, la bandeja trae lo de rutas abiertas, no se listan rutas para surtir (duplicarían los pedidos), `routeStart`
  rechaza con 409 y «Finalizar ruta» ya no avisa al surtidor.
- Las pruebas del modo ruta siguen corriendo con la constante en `true`.

### Alternativa descartada: surtir la ruta por partes con la ruta abierta

Conservaba la pasada única, pero obligaba a manejar pedidos que entran a media pasada (un cierre de ruta que
incluiría renglones que el surtidor nunca vio). Más complejo y riesgoso.

### Lo que se pierde

- La pasada única por la ruta: con muchos pedidos chicos de la misma ruta, el surtidor recorre el almacén más veces.
- Si un día pesa más esa pasada que la espera, se vuelve cambiando la constante.

## ADR-107 — La existencia que ve el vendedor sale de la vista canónica y declara sus cuatro casos; lo que no hay no se agrega

**Fecha:** 2026-10-27 · **Estado:** decidido por David (dev) con su PM, **pendiente de visto bueno de Edgar** ·
**viñeta del rechazo modificada por [ADR-115](#adr-115--el-vendedor-captura-lo-que-el-cliente-pide-aunque-no-haya-el-aviso-y-el-sustituto-llegan-al-agendar-y-el-renglón-original-nunca-se-pierde)
(2026-11-07): lo que no hay YA SE AGREGA y se registra para Compras; los cuatro estados se quedan** ·
**Ticket:** `[MCP.3.16]` · **Relacionado:** ADR-055 (la copia `commercial.stock` está deprecada), ADR-056, ADR-105.

### El problema (medido en prod el 2026-10-27, sólo lectura)

El catálogo del vendedor es el mismo en las 8 sucursales (9,443 productos con precio, una sola lista) y su existencia
salía de `commercial.stock`: entre 40 y 64 % del catálogo llegaba sin registro y la pantalla lo dejaba **en blanco**;
en CAN y MM la copia trae filas en cero para ~5,400 productos que no manejan («Sin existencias»); y 573 productos
legado (sku NULL) tienen un gemelo vivo con precio — la copia los cruza por sku, así que el legado nunca recibe
existencia aunque el gemelo tenga (MM y MA: 367 y 368).

### La decisión

- Para el vendedor, la existencia sale de `analytics.v_erp_stock_on_hand` (la canónica de ADR-055), con el gemelo
  resuelto por `sku = btrim(articulo)` (`commercial.product_aliases` tiene 1 fila y no lo cubre).
- Cuatro estados declarados por un solo resolvedor (`stock-state.ts`): `con_existencia`, `agotado`, `no_se_maneja`
  (sin registro y lectura al día) y `sin_dato` (lectura de `ods_live_hot` con más de 6 h o con error).
- En la app del vendedor y en el servidor (rol con `VENDOR_APP_ACCESS`), agregar de una sucursal `agotado` o
  `no_se_maneja` se rechaza con el motivo y las sucursales de la zona que sí tienen. `sin_dato` y sin conexión no bloquean.
- `replaceLines` no bloquea: lo usa la sincronización sin conexión, que no lee su respuesta y perdería renglones.
- Otros consumidores del catálogo (portal, view) no cambian: el comportamiento nuevo sólo se activa con `stock_state=1`.

### Lo que cuesta

- El catálogo con estado tarda 426–685 ms en PH (antes 84–119 ms) y cada `addLine` del vendedor suma 346–426 ms.
- En preventa, lo que llegue a la sucursal entre que se levanta el pedido y que se entrega ya no se puede pedir de ahí.
- En PH el 47 % del catálogo baja al final en gris: es la verdad, pero cambia lo que el vendedor ve al abrir.
- No descuenta apartados (igual que `existencia.service.ts`; medido: 1 fila de 53,223 con apartado).

---

## ADR-108 — Cuando Kepler y el CFDI se contradicen sobre la identidad de un acreedor, gana el CFDI

**Fecha:** 2026-10-28 · **Estado:** decidido por Edgar ·
**Ticket:** `[PGP.31]` · **Relacionado:** ADR-059 (la cifra se arbitra contra un testigo del mismo ERP), ADR-056 (lo no medido se declara), `[PGP.27]`.

### El problema (medido en prod el 2026-10-28, sólo lectura)

`[PGP.27]` resolvía el RFC de cada acreedor con esta regla: **si el valor capturado en Kepler
(`kdxd.c10`) tiene forma de RFC del SAT, gana Kepler**; si no, gana el que resuelve el nombre
normalizado contra los sistemas fiscales.

La regla tiene un agujero: **la forma no prueba la identidad.** Contrastado contra `fiscal.cfdis`
—los comprobantes que el proveedor timbró ante el SAT y que nosotros recibimos, que es un testigo
independiente de Kepler:

| Acreedor | Kepler decía | El SAT dice | CFDI recibidos |
|---|---|---|---|
| `CJ002` J&F ENTERPRISE SA DE CV | `NAGJ670512EX8` | **`JEN120831K17`** | 368 |
| `CM009` MONDELEZ MEXICO S de RL de CV | `PENC620207982` | **`KFM920615PS8`** | 3,490 |

⭐ Los dos RFC de Kepler empiezan con **cuatro letras**, que en el SAT es **persona física**, sobre
una **sociedad mercantil**. Pasaban el patrón, y por eso ganaban. Son **18 acreedores · 142 pagos ·
$48,605,288.35**.

⛔ Y lo peor: la vista **ya los detectaba** y publicaba el RFC correcto en `rfc_discrepa` — pero
ningún consumidor lee esa columna. El acierto se perdía y el error manejaba la evidencia.
**Un hallazgo que no cambia ninguna decisión es un hallazgo que no existe.**

### La decisión

**Gana siempre el CFDI.** Cuando el nombre normalizado del acreedor resuelve a un RFC en los
sistemas fiscales, ése es el RFC del acreedor; el de Kepler pasa a `rfc_discrepa` para que la
pantalla pueda decir «Kepler dice X, sus comprobantes dicen Y» en vez de callarlo.

**Por qué el CFDI y no Kepler:** el RFC de Kepler es un campo **tecleado** en una ficha; el del
CFDI está **timbrado ante el SAT** por el propio proveedor y respaldado por miles de comprobantes
que recibimos. Entre un dato capturado y un dato certificado por un tercero, el árbitro es el
tercero (ADR-059).

### Lo que NO cambia, para que nadie lo espere

⛔ **No destraba la cuenta destino de los acreedores grandes.** Medido **antes** de construirlo:
con el RFC correcto, los REP hallables pasan de **13 a 81**, pero sólo **8 declaran cuenta** y
**6 traen una CLABE de 18 dígitos**, de **un solo acreedor**. Mondelez, Hershey y Bimbo siguen sin
cuenta propuesta **porque sus REP no la declaran** — no por el RFC.

⛔ **Y no se corrige Kepler.** Esta decisión es sobre **qué publica la Suite**, no sobre qué tiene
el ERP. Mientras el campo siga mal en la ficha de Kepler, cualquier vista nueva que lo lea vuelve a
heredarlo. Corregirlo allá es un trabajo aparte, de Compras.

### Lo medido al aplicarla (transacción revertida contra prod)

| | antes | después |
|---|---:|---:|
| universo de documentos por pagar | 2,910 | **2,910** |
| con evidencia | 1,277 | **1,289** (+12) |
| dinero con evidencia | $76,504,813 | $76,519,632 |

⭐ **Nada pierde evidencia** porque `rfc_crudo` conserva el valor literal de Kepler y sigue siendo
la **segunda llave** del emparejado (`x.rfc = p.rfc OR x.rfc = p.rfc_crudo`): el papel que Compras
captura se teclea desde la misma ficha equivocada, así que el error también tiene que seguir
siendo buscable. Ese mecanismo se construyó en `[PGP.27]` justo para que invertir la prioridad no
rompiera nada.

### Consecuencias

- El beneficio real es **la verdad, no la cobertura**: +12 documentos es poco, pero publicar en
  pantalla un RFC que no es el del acreedor estaría mal aunque recuperara cero.
- `rfc_discrepa` cambia de significado: ahora publica **el que perdió** (el de Kepler).
- Queda pendiente **mostrar la discrepancia en pantalla**; hoy se puede consultar pero ninguna
  interfaz la dice todavía.

### Corrección del 2026-10-28, 20:30 — lo que costó aplicarla

⛔ **La migración se autorrevirtió en producción al primer intento, por dos defectos míos.** El
rollback fue limpio (`knex_migrations` no registró nada) pero dejó el despliegue frenado con 19
commits de 9 sesiones detrás. Queda escrito acá porque los dos son reproducibles por cualquiera.

1. **La compuerta de costo era imposible de cumplir por construcción.** Copié el `TOPE_MS = 1000`
   de `[PGP.27]`, donde guarda `analytics.v_supplier_rfc` (~200 ms), y se lo apliqué a una sonda
   que cuenta `analytics.v_payable_evidence`, cuyo **piso documentado es 2.0 s**. Habría disparado
   con cero cambios. Medido en sólo lectura contra prod: la vista viva cuesta **2,596 ms** y con la
   prioridad invertida **2,510 ms** — el cambio no encarece nada. El tope ahora es **relativo a lo
   que la propia migración mide antes de reemplazar** (1.5× + 500 ms), con un techo absoluto de 8 s.
   ⭐ La regla que sale de acá: **un umbral copiado de otra migración mide la vista de aquélla, no
   la tuya.**

2. ⛔⛔ **`rfc_discrepa` mezclaba dos cosas distintas.** Le faltaba exigir que el valor de Kepler
   **tenga forma de RFC**, así que entraban también los mal escritos:

   | | acreedores |
   |---|---:|
   | contradicción real (Kepler bien formado y **distinto**) — J&F, MONDELEZ | **18** |
   | error de dedo (Kepler mal escrito, lo resolvió el nombre) — `PTE120913`, `DGR0531773A` | 14 |
   | lo que la migración imprimía como «disputa» | 32 |

   Los 14 ya los declara `rfc_kepler_mal_formado` y su valor vive en `rfc_crudo`. Una pantalla que
   leyera esa columna habría dicho «Kepler dice `PTE120913`» como si fuera una contradicción de
   identidad en vez de una letra mal tecleada. Hay un control con su prueba negativa: contra la
   vista sin corregir devuelve 14.

⭐ **Cómo se me escapó, que es lo que importa:** verifiqué **el SQL** dentro de una transacción que
reverti, **no la migración**. El cuerpo estaba bien; el `up()` que lo envuelve, no. **Ejercer el
cuerpo de una vista no es ejercer su `up()`** — y es la segunda vez en esta misma fase que el
defecto vive en el envoltorio y no en la consulta (la primera fue ejecutar un `SELECT` pelado
creyendo que reemplazaba la vista). Lo cazó la sesión que corre el carril de entrega, no yo, y el
segundo defecto lo destapó que pegara **la salida íntegra**: el renglón decía 32 donde este ADR
dice 18.

---

## ADR-109 — Una premisa escrita en un filtro también se mide: la caja SÍ es origen de un pago

**Fecha:** 2026-10-29 · **Estado:** Aceptada · **Fase:** PGP (`[PGP.33]`) · **Mide:** prod, sid `7688376744939610156`

### Contexto

El Calendario de Pagos llevaba desde `[TP.16]` una frase escrita como ley dentro de un `where`:

```ts
/** Cuentas de ORIGEN elegibles: activas, banco o factoraje. La caja no es origen de una transferencia. */
.whereRaw(`coalesce(kind,'bank') <> 'cash'`)
```

Nadie la había medido. Se heredó tres veces sin discutirla: a la validación de `prepare`, a
`v_supplier_payment_habit` (`[PGP.30]`, que por respetarla retuvo 116 propuestas bajo el estado
`caja_general`) y al texto que la pantalla le mostraba a quien paga.

### La medición

Sobre los **4,898 pagos a proveedor** de `analytics.erp_supplier_payments`, cruzados con el decode
bancario del propio ERP (`analytics.kepler_bank_movements`):

| Método | Sale de | Pagos | Dinero | % del dinero |
|---|---|---:|---:|---:|
| transferencia | banco | 1,788 | $338,738,907 | 73.2 % |
| cheque | banco | 252 | $54,764,561 | 11.8 % |
| **transferencia** | **CAJA GENERAL** | **2,748** | **$54,513,146** | **11.8 %** |
| anticipo | banco | 79 | $10,601,640 | 2.3 % |
| anticipo | CAJA GENERAL | 31 | $4,285,890 | 0.9 % |

Y no es una lectura nuestra: de esos 2,779 pagos, **2,771 ($54,897,784)** aparecen en
`kepler_bank_movements` con `tipo_cuenta = 'caja'`. **Kepler mismo** los clasifica como caja, y
nuestro catálogo tiene exactamente una cuenta `kind = 'cash'`, que es ésa.

⭐ **Caja General es el 56.7 % de los pagos por conteo y el 12.7 % del dinero**: muchos y chicos.
La premisa no describía a Tesorería, la contradecía.

### Decisión

1. **El origen deja de filtrarse por `kind`.** Todas las cuentas activas se ofrecen; quien paga
   elige. El estado `caja_general` de `v_supplier_payment_habit` se retira: una cuenta de caja se
   propone como cualquier otra, con su evidencia. Medido con el cuerpo real contra prod:
   **propuestas de cuenta 43 → 154 (+111)**, universo intacto en 316.

2. **Quien ejecuta se DERIVA de la cuenta de origen, y deja de ser un nombre fijo.** El mismo
   descuido tenía una segunda mitad: el documento imprimible se titulaba *«Instrucción de Ejecución
   — Caja General»* y pedía una sola firma, *«Ejecutó (Caja General)»*, para el lote entero. Pero
   **$404,105,108 — el 87.3 % del dinero — sale de una cuenta de banco**, que dispersa Tesorería y
   no figuraba en el papel. Ahora: banco o factoraje → Tesorería; caja → Caja General; sin preparar
   → se declara. El título es neutro, cada renglón trae su columna **Ejecuta**, y las firmas son las
   de los ejecutores que el lote realmente involucra.

### Lo que NO se afirma (ADR-056)

⚠️ **Si esos 2,771 salieron físicamente en efectivo, o por una transferencia ordenada desde el
escritorio de Caja General, no se puede saber desde el ODS.** Kepler los rotula `transferencia`
porque su `kdm1.c31` sólo distingue tres valores —`transferencia`, `cheque`, `anticipo`— y
`efectivo` no es uno. Por eso la caja **se ofrece** y el método propuesto **sigue saliendo de c31**:
no se traduce a `efectivo` por deducción.

⚠️ De ahí el corolario que la pantalla ahora dice en voz alta: de 4,898 pagos hay **cero**
registrados como efectivo. La Suite ofrece el método y el ERP no puede confirmarlo, así que al
elegirlo el diálogo avisa que el `X-D-26` va a quedar rotulado `transferencia` — sin ese aviso,
quien concilie después lo leería como un error de captura.

### Por qué merece un ADR y no sólo un `fix`

⭐⭐ **Una premisa escrita como ley dentro de un filtro no se discute, se hereda.** Ésta viajó por
cuatro capas —selector, validación, vista derivada y texto de pantalla— y en cada una se la tomó
como dato. El síntoma que la delató no fue un error: fue que `[PGP.30]` tuviera que inventar un
estado (`caja_general`) para explicar por qué no podía proponer el 72 % de lo que resolvía. **Un
mecanismo que necesita una excusa para la mayoría de sus casos está describiendo una premisa falsa,
no una excepción.**

Relacionado: ADR-056 (lo no medido se declara) · ADR-059 (la cifra se arbitra contra un testigo del
mismo ERP) · ADR-108 (cuando el ERP y el CFDI se contradicen, gana el comprobante).

## ADR-110 — La caja revisa la preventa surtida antes de cobrar, y el pedido queda con lo que se cobra

**Fecha:** 2026-10-29 · **Estado:** decidido por David (dev), **sin tarjeta del PM y pendiente de visto bueno de Edgar** ·
**Ticket:** `[MCP.10]` · **Relacionado:** ADR-056, ADR-106 (lo levantado llega solo al surtidor), ADR-107.

### El problema (medido en prod el 2026-10-29, sólo lectura)

En Padre Hidalgo (ruta vecinal), 8 de 28 pedidos de preventa salieron del surtido con faltantes, y en los 8 Kepler
decía que sí había (el mazapán faltó 3 veces con 1,308 piezas en existencia). El surtido QUITA del pedido lo que no
hubo (decisión del 2026-10-14), así que la cajera cobraba de menos sin saber que el producto estaba en la bodega.

### La decisión

- Antes de cobrar, la cajera revisa el pedido surtido producto por producto (`/almacen/pedidos/revision`). Si faltó
  y hay, se lo pide al surtidor de viva voz y confirma «Ya se completó»; si no, «No hay». No hay pantalla del surtidor.
- **El pedido de la Suite se corrige en la misma transacción que la revisión** (`ajustarTrasRevision`): se sube lo
  completado (nunca más de lo que pidió el vendedor), se quita lo que no hubo y se REPONE el renglón que el surtido
  había borrado. Se reprecia con el motor, igual que al crear el renglón. La vendedora recibe aviso si cambió.
- Para poder reponer, el reporte del surtido guarda desde ahora el `line_id` y una **copia** del renglón borrado.
- La revisión es el siguiente paso del mismo surtido: columnas `reviewed_*` + `review` en `presale_picks`, no tabla nueva.
- Permiso `PREVENTA_GUIAS_GESTIONAR` (el de la caja sobre la preventa, ya repartido): no nace un permiso sin repartir.

### Lo que cuesta

- Los renglones borrados antes del 2026-10-29 no tienen copia: la caja sólo puede confirmar «No hay» (en PH, 2).
- Cobrar sigue pasando en Kepler: «primero revisan y luego cobran» es un orden de trabajo, no algo que la Suite
  pueda impedir. Si cobran sin revisar, el pedido de la Suite se queda como lo dejó el surtidor.
- No valida existencia al reponer (la mercancía está en la mano de la cajera).
- Sólo ruta vecinal por ahora (los pedidos de la bandeja del surtidor de preventa).
- Lo no revisado se queda en la lista de la cajera sin límite de días; para no inundarla al desplegar, lo surtido
  antes de la migración queda `review_required = false` (medido: 30 surtidos en prod, todos `confirmed`, porque nada
  pasa la preventa a entregado). Se descartó marcar «cobrado sin revisar»: el ticket del ODS no trae hora y sólo 9 de
  28 surtidos de PH tienen un ticket detectable.

---

## ADR-111 — ContPAQi entero como crudo canónico (`contpaqi_ods`), sincronizado por huella y no por marca de agua

**Fecha:** 2026-10-30 · **Estado:** Aceptada · **Fase:** CP (`[CP.9.2]`) · **Mide:** prod, sid `7688376744939610156`

### Contexto

Hasta hoy la Suite leía ContPAQi con **seis importadores**, uno por rebanada: pólizas
(`analytics.gl_polizas`), bancos, balanza, catálogo de cuentas, proveedores y CFDI del ADD. Cada
rebanada costaba un importador propio, y lo que ninguna traía no se podía preguntar:
- qué periodos tiene cerrados contabilidad;
- qué CFDI está asociado a qué póliza;
- qué IVA e IEPS hay asentados por movimiento.

Edgar pidió replicar ContPAQi entero «para llevar el control o sincronía con contabilidad», y
después *«todo, hasta nóminas, hagámoslo ahora la carga inicial»*. Es el mismo camino que ya
recorrieron Kepler (`kepler_ods`, ADR-046) y Wincaja (Fase WR): un solo mecanismo que copia cada
tabla tal cual, y todo lo demás como vistas que derivan sin copiar.

### Decisión

1. **Dos schemas en `pg-prod`, crudos 1:1.** Una tabla por cada tabla de origen, mismas columnas
   (en minúsculas), más `_synced_at` y, en el ADD, `_repo` (los primeros 8 caracteres del GUID del
   repositorio).
   - `contpaqi_ods`: la contabilidad, `GeneralesSQL`, los catálogos del SAT (`ADD_Catalogos`), el
     directorio del ADD y los **metadatos** de sus 4 repositorios.
   - `contpaqi_nom`: nóminas (`ctLFLG`, `nomGenerales`) y las tablas `Nomina*` del ADD.

   **Sin `tenant_id` ni RLS:** el origen es la contabilidad de una sola empresa, igual que
   `kepler_ods`. Ésta es la excepción a la regla 18, escrita aquí.

2. **`contpaqi_nom` no se concede a nadie.** Ni a `app_runtime` ni a `dev_ro`: son salarios y datos
   personales, y quién los lee lo decide la Fase RH. `contpaqi_ods` sí tiene `SELECT` para los dos.

3. **Lo que no sale del servidor contable:**
   - las tablas `Certificates`, que traen las llaves privadas;
   - toda columna de contraseña, token o llave. ⚠️ ContPAQi le dice `Clave` a la contraseña de sus
     usuarios, así que la regla es por tabla y no sólo por nombre: un primer ensayo copió esas
     columnas, el filtro se corrigió y el replicador **las borra de prod** si una corrida anterior
     las alcanzó a copiar;
   - el contenido de los documentos del ADD (`*_content`, ~18 GB de XML): los CFDI ya están en
     `fiscal.cfdis`.

4. **La sincronía es por huella, no por marca de agua.** ContPAQi no tiene una columna «modificado
   desde». Su `RowVersion` es un entero **al azar** que se regenera en cada escritura: 111,182
   valores distintos en 111,185 pólizas, de 977 a 2,147,468,696. No sirve de marca de agua, pero sí
   de huella, y el feed de pólizas (PV.1) ya la usa así cada minuto.
   - La llave se parte en tramos de ~4,096 filas. En los **dos lados** se calcula, por tramo, las
     filas y la suma de cada columna que se suma exacta.
   - Sólo el tramo que difiere se recopia, en una transacción: quien lee la réplica nunca ve el
     tramo a medias.
   - ⭐ Es un **árbitro** y no una bitácora: compara el origen contra la réplica, así que también ve
     una réplica que se movió sola.
   - ⛔ **Los importes de ContPAQi son `float`** (149 columnas en 14 tablas: `Importe`, `Cargos`,
     `Importes1..14`), y la suma de un `float` depende del orden en que se acumula. No se suma su
     valor sino su **patrón de bits**, como entero: es el mismo en SQL Server y en Postgres. Sin
     esto, la huella dejaba fuera justo el dinero.

5. **Corre en el pod `feeds-cron`, no en una estación de trabajo.** El rol de las máquinas de
   desarrollo trae `default_transaction_read_only=on` a propósito, y eso no se salta. El script
   toma la contraseña sólo del entorno: no trae ninguna embebida.

6. **Después, derivar en vez de copiar (CP.9.5).** Las tablas de staging de los seis importadores
   pasan a ser vistas sobre `contpaqi_ods`, una por una y con su medición antes/después, y cada
   importador se retira. Mientras tanto conviven y se cruzan: son dos implementaciones del mismo
   dato. Esto **sustituye** importadores, no suma uno más; por eso Edgar lo autorizó como
   excepción a la regla 1.

### Lo que NO se afirma (ADR-056)

- ⚠️ **Lo que la huella no ve:** un cambio sólo de texto o de fecha en una tabla sin `RowVersion`
  (nóminas, SAT, directorio). Las de contabilidad y Generales la traen todas.
- ⚠️ **Tablas sin carril:** una tabla sin llave entera de más de 100,000 filas no se compara. Su
  `_sync_status.note` lo dice y su `last_push_at` envejece hasta la siguiente carga completa. Hoy
  caen ahí las grandes del ADD (`Comprobante` con llave uuid, `Conceptos` con llave de texto,
  `Impuesto_Traslado_Concepto` sin llave). Su camino es `Documento.TimeStamp`, la marca que ya usa
  el importador de CFDI.
- ⚠️ Las tablas sin llave se leen de una pasada con `NOLOCK`, que puede leer un renglón a medio
  escribir. La siguiente vuelta de la sincronía lo corrige.
- ⛔ **Hasta resolver la D15 de CP.9, la sincronía no corre sola.** Para agendarla, la contraseña
  tiene que vivir en el secreto del pod. Hoy los feeds viejos la traen embebida en un repo público,
  y es una credencial: la decide Edgar (regla 7).

### Por qué merece un ADR

Rompe dos reglas con permiso: la 18 (tablas sin `tenant_id`) y la 1 (un importador nuevo, que
sustituye a seis). Y fija el mecanismo de sincronía de una fuente que no tiene marca de agua:
⭐⭐ **cuando no hay «modificado desde», el árbitro es la huella de los dos lados**, y en una
contabilidad la huella tiene que incluir el dinero aunque esté guardado en `float`.

### Actualización 2026-10-30 — el mecanismo, medido en prod

- **Los bits de un `float` dan lo mismo en los dos motores.** En la primera corrida contra el
  origen, 1,319 de 1,337 tramos salieron iguales, incluidos los de importes: 43 de 46 en
  `SaldosCuentas`. Si la conversión a bits difiriera, habrían salido todos distintos. Los 18 que
  diferían eran lo que contabilidad capturó después de la carga.
- **La réplica converge.** La primera escritura recopió 10 tramos (20,771 filas) en 26 s, y la
  vuelta siguiente dio la contabilidad entera al día.
- **El árbitro no es un espejo.** La prueba negativa, que mueve una fila dentro de una transacción
  que se deshace, la vio en 366 tablas y no la vio en 0. Entre ellas están las de nóminas, que no
  tienen `RowVersion`.
- **La agenda** está lista y apagada hasta la D15, con su latido y el camino rojo ejercido.
- Lo que la réplica ya contesta está en `FASE_CP9` §8.11–8.12:
  - qué CFDI está en qué póliza: el dictamen pasó de ver el 45 % al 82 % de los recibidos;
  - qué ejercicio está cerrado;
  - los impuestos por movimiento, con el CFDI como testigo.

Relacionado: ADR-040 (ContPAQi es el sistema de registro) · ADR-046 (`kepler_ods`, el crudo
canónico) · ADR-056 (lo no medido se declara) · ADR-059 (la cifra se arbitra contra un testigo del
mismo grano).

---

## ADR-112 — La Caja General opera como una ventanilla bancaria: los billetes en la bóveda, ninguna salida sin orden, pagar es registrar

**Fecha:** 2026-10-31 · **Estado:** Aceptada (el modelo; umbral $10k y tope $50k decididos el mismo día
por encargo del PM; D22–D24 firmadas por el PM el mismo día: arquea el jefe de finanzas que deja de
dispensar, en la caja el superadmin no pasa, y el usuario único de ventas es correcto) · **Fase:** LE (§5.2, D19) · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

ADR-102 y ADR-103 decidieron **cómo se lleva** el efectivo: partida doble, esquema propio, una sola
función de escritura. Faltaba decidir **cómo se opera**: dónde vive el dinero y en qué momento se
controla. La auditoría «como un banco» del 2026-10-31 sobre la caja vieja midió:

| Hecho | Cifra |
|---|---|
| Cortes que cuadraron | 0 de 17 (15 con diferencia, 2 sin medir) |
| Cortes autorizados por otra persona | 0 de 17 |
| Retiros de la bóveda sin ninguna explicación (15–30 oct) | 19 · $556,080 |
| Movimientos registrados después de su día | 227 de 704 (32 %) |
| La bóveda contra su propio conteo | 69 de 70, al peso |
| Pagos cuyo X-D-26 ya estaba en Kepler antes de que saliera el efectivo | 93 de 102 |

El defecto no está en la aritmética. El dinero se puede mover sin un acto que lo registre: un
retiro en la máquina no le pide nada al sistema y un importe tecleado entra al conteo como
«morralla». Y lo que sí se registra, se registra después, copiando de Kepler.

### Opciones

| | Modelo | Por qué no |
|---|---|---|
| A | el libro vigila: se opera como hoy y el libro detecta al cierre | el dinero sale primero y se explica después |
| **B** | **ventanilla bancaria** | — |
| C | cajón cero: todo en la máquina, monedas en bolsas selladas | si la máquina se cae, la caja se para; no compra mucho más control que B |
| — | cuatro ojos en cada operación | duplica la mano de obra en ~45 operaciones al día; un banco sólo exige doble custodia en la bóveda |

### Decisión

1. **Los billetes viven en la bóveda** (la máquina, cuyo conteo ya cuadra al peso). El cajón es una
   ventanilla con tope.
2. **Ninguna salida de la bóveda sin orden.** La orden da un código que se teclea en la referencia
   de la máquina y liga el retiro solo. Lo que sale sin código cae en Suspenso, en segundos, a
   nombre del empleado dueño del usuario de la máquina.
3. **Pagar es registrar.** Se paga desde el documento que ya existe (hoy el X-D-26 de Kepler; la
   línea autorizada de PGP cuando ejecute en efectivo), en un solo acto: billetes de la bóveda,
   piezas del cajón y la firma de quien recibe.
4. **Una firma de otra persona, antes del dinero**: el vale aprobado del gasto (D18) o la firma de
   Tesorería en «Mi trabajo». El umbral (D3) aplica sólo a lo que sale sin orden aprobada.
5. **El dinero sin documento es una custodia con nombre**, nunca un importe dentro del conteo. En la
   ventanilla no existe el importe tecleado.
6. **El cierre son testigos**: conteo ciego del cajón por pieza, conteo de la máquina y Suspenso con
   nombre. Firma quien no operó.

Las reglas completas (V1–V9), los pasos contados y los items están en `FASE_LE` §5.2.

### Consecuencias

- La caja tiene **una sola pantalla**, la Ventanilla, que toma `/finanzas/caja-general` el día del
  cambio (LE.7.2), con las mismas claves.
- El umbral toca pocas salidas: medido del 15 al 30-oct, con $10k serían 8 de los retiros que hoy
  no tienen explicación (~0.6 al día). Cuántas firmas pedirán los X-D-26 sin vale aprobado: NO
  MEDIDO (LE.5.7).
- PGP no es un plan rival: cuando ejecute pagos en efectivo, su línea autorizada es la orden que
  consume la Ventanilla.

### Lo que NO se afirma (ADR-056)

- **No impide** un retiro hecho en la máquina sin código: la suite no controla el equipo (B28). Lo
  nombra en segundos; impedirlo pide una segunda clave en el propio equipo (D24, NO MEDIDO).
- El «93 de 102» se midió sobre pagos que una persona ligó a su retiro: es la muestra disponible,
  no el universo.
- El estado del libro en sombra no se pudo leer con el rol de medición: NO MEDIDO.

Relacionado: ADR-056 (lo no medido se declara) · ADR-101 (el retiro que se lleva una persona es una
custodia) · ADR-102 (partida doble) · ADR-103 (esquema propio, una función de escritura) · ADR-109
(la caja sí es origen de un pago).

---

## ADR-113 — La Suite arma el «Pedido Telemarketing» (`U-D-40` TELEMARK) en Kepler desde la cotización aceptada

**Fecha:** 2026-11-03 · **Estado:** Aceptada (D0–D5 firmadas por Edgar el mismo día; D6: sin fila
nueva en el roadmap, C1 espera cupo) · **Fase:** COT.7 ([anexo](FASES/FASE_COT7_PEDIDO_TLMK_A_KEPLER.md)) ·
**Extiende:** ADR-092 · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

ADR-092 autorizó UN documento escrito en Kepler (la requisición `X-A-30`), y está encendido en las
9 sucursales desde el 2026-10-28. El telemarketista cotiza en la Suite y vuelve a capturar el
pedido a mano en Kepler: 1,483 pedidos TELEMARK, ≈ $17.1 M, en 30 días.

| Hecho | Cifra |
|---|---|
| La factura `U-D-8` cobra el precio del pedido `U-D-40` | 442 de 444 renglones iguales al centavo (40 pedidos, 01) |
| Los TELEMARK nacen | `CREADO` (los de sucursal, `AUTORIZADO`) |
| El sink de KR ya clona `U-D-40` | sí, para el traspaso (apagado por la unidad base, PQ.19) |

### Decisión

1. **Se autoriza un segundo documento:** el `U-D-40` con `c27='TELEMARK'`, escrito por el mismo
   sink de ADR-092 (clonar una plantilla del propio servidor, pisar sólo los campos de negocio,
   todo o nada), con un doctipo propio y un renglón propio en `kepler_push_switch`, apagado al nacer.
2. **Nace `CREADO`.** Autorizar (crédito), surtir, embarcar y facturar siguen en Kepler.
3. **⭐ El precio escrito es el facturado**, así que se re-cotiza al aceptar: si un renglón cambió
   de precio en Kepler desde que se cotizó, no se escribe hasta re-cotizar. Y antes de escribir el
   primero, el motor de la cotización tiene que dar el precio de Kepler en ≥ 99 % de los renglones
   de pedidos reales (árbitro COT.7.0b).
4. **Sin clave de cliente del ERP no hay pedido.** La Suite no da de alta clientes en Kepler.
5. **Lo manda quien cotizó** (`COMMERCIAL_QUOTES_GESTIONAR`, y sólo las suyas por COT.21), con
   el vendedor de la cotización como obligatorio.

### Por qué no las otras

- **`commercial.orders` (el COT.7 original):** el surtido y la factura viven en Kepler; un pedido
  de la Suite habría sido otra doble captura.
- **Escribir sin re-cotizar:** el precio de una cotización vieja terminaría en la factura.

### Consecuencias

- Una escritura más en el ERP vivo: el riesgo es de dinero (precio) y de unidad (hasta 50× en
  compras, ADR-092), y por eso los dos árbitros van en C0, antes de cualquier código que escriba.
- NO MEDIDO: si Kepler re-precia al abrir o autorizar el pedido en `pv_tk`.

Relacionado: ADR-092 (escribir en Kepler clonando) · ADR-054 (el permiso es una clave) · ADR-059
(la cifra se arbitra contra un testigo del mismo ERP).

---

## ADR-114 — La pregunta de negocio vive en el sistema: con dueño, versionada, y lo dicho por chat es propuesta

**Fecha:** 2026-11-04 (decisiones del 2026-11-03) · **Estado:** Aceptada · **Fase:** DP
([plan](FASES/FASE_DP_DEFINICIONES_DE_NEGOCIO.md)) · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

Para construir los cuatro pedidos de Lupita Sánchez sobre Comisiones RD (bono de asistencia,
ausencias, faltante, vecinales y TLMK) faltaban **17 reglas de negocio**, y vivían en un chat de
WhatsApp. Edgar, el 2026-11-03: *«hoy las preguntas hay que hacerlas en un sistema configurable»*.
El caso que lo volvió urgente: la regla «la comisión sigue al tipo de ruta» (2026-10-20) estaba
escrita **sólo en la nota del padrón** de las rutas 321/322; el 2026-11-03 Edgar la revirtió
(«sigue al chofer», retroactivo al 2026-09-08) y nada en el sistema registraba que había existido.

### Decisión

1. **Primitivo compartido, no de comisiones (D1).** `platform.business_definitions` (la pregunta:
   tipo de respuesta, dueño, plazo, estado) y `platform.business_definition_answers` (las
   respuestas: valor, vigencia, motivo obligatorio y autor; `app_runtime` sólo inserta y lee). Un
   consumidor declara su `consumer` y lee por `key`. Comisiones RD es el primero; los P-01…P-11 de
   «Mi trabajo» son el segundo declarado (`[DP.4]`).
2. **Lo dicho fuera del sistema es PROPUESTA (D2).** Va a `suggested_value` con su fuente
   («Lupita Sánchez, WhatsApp 2026-11-03»), nunca como respuesta: una respuesta tiene usuario,
   fecha y motivo, y un chat no da ninguno. La pantalla muestra la propuesta aparte y la respuesta
   como «sin definir» (DP.UI.1).
3. **Contestar no pisa: versiona, y manda la contestada más tarde (D3).** La vigente a una fecha
   es, entre las que ya rigen (`valid_from <= fecha`), la de `answered_at` más reciente. Así una
   respuesta nueva reescribe la regla desde su vigencia **también hacia atrás**. ⚠️ Nació como «la
   de mayor `valid_from`» y el primer caso real la rompió: «sigue al chofer» (contestada el 3-nov,
   rige desde el 8-sep) perdía contra «tipo de ruta» (20-oct) para toda fecha posterior al 20-oct.
   Prueba con mutante que muere en `business-definition.contract.spec.ts`.
4. **Sin dueño no hay bandeja (D4).** Las 17 nacen sin dueño a propósito; quién contesta cada una
   lo decide Edgar. La pantalla lo declara («sin dueño»), no lo esconde.
5. **Una respuesta guardada no es una regla aplicada.** Mientras el motor no lea la definición,
   el consumidor dice «contestada; el cálculo todavía no la usa» (`[DP.3.2]`), no «definida».

### Consecuencias

- Una pregunta nueva se agrega como fila (migración con semilla), no como mensaje; su dueño la ve
  en «Mi trabajo › A tu nombre».
- El acceso va en tres llaves: VER y GESTIONAR (Dirección), CONTESTAR (38 roles: el dueño necesita
  el enlace; el servidor exige además que sea el dueño). Un consumidor expone las suyas con SU
  llave (`GET /commercial/commissions/definitions`, COMISIONES_VER).
- ⚠️ Un schema nuevo no hereda la lectura de `dev_ro`: `ops/prod/dev-ro.sql` enumera los schemas a
  mano. `platform` se agregó el 2026-11-04 después de un `permission denied`.
- NO MEDIDO: los caminos que escriben contra base real (pruebas escritas, sin registrar en
  `run-all-tests.js`).

Relacionado: ADR-056 (lo no medido se declara) · ADR-054 (el permiso es una clave) · ADR-010 (RLS).

---

## ADR-115 — El vendedor captura lo que el cliente pide aunque no haya; el aviso y el sustituto llegan al agendar, y el renglón original nunca se pierde

**Fecha:** 2026-11-07 · **Estado:** **aceptado** (2026-11-07) — lo propusieron Francisco (negocio) y
David (dev, autor de ADR-107); Edgar aprobó el frente 1 y David aceptó el cambio a su decisión (lo
comunicó Francisco el mismo día; la firma escrita va en la tarjeta del Tablero PM) · **Fase:** DN,
[anexo A](FASES/FASE_DN_ANEXO_AVISO_AL_AGENDAR.md) · **Modifica:** una viñeta de ADR-107 · **Mide:**
prod, sid `7688376744939610156`, sólo lectura · **Código:** `[DN.6]` `[DN.7]` `[DN.8]` `[DN.11a]`

### Contexto

ADR-107 (`[MCP.3.16]`; `prod-release` lo incluye desde el 2026-10-28, la hora en que llegó a los
teléfonos no está medida) decidió que agregar un producto de una sucursal `agotado` o
`no_se_maneja` se rechaza. El rechazo ocurre en el teléfono antes de llamar al servidor (951
`POST …/lines` de vendedor desde el 29-oct, 1 solo 4xx) y **no deja registro**: la demanda que el
cliente pidió y no había no llega a Compras. Con la misma base (renglones vivos de `PD-`, foto de
cierre del día anterior), antes del bloqueo entraba sin existencia el 14.2 % de los renglones (31
de 218); con el bloqueo, el 0.23 % (2 de 857).

Además, el «agotado» de Kepler no es un testigo fiable de «no hay»: el 29.4 % de los pares con
existencia ≤ 0 son saldos negativos que la vista recorta a 0 (indicio, no medición de anaquel), y
del 5.9 % al 7.6 % de los pares-día que la foto de cierre daba sin existencia se vendieron al día
siguiente (11 días, sucursales 01–08). ADR-107 ya reconocía en «Lo que cuesta» la
venta que se pierde. David agregó un argumento de comportamiento: un aviso en cada captura enseña al
vendedor a dejar de capturar la necesidad del cliente y a sustituir por intuición.

### Decisión

1. **Se captura sin restricción.** El servidor deja de responder 409 `SIN_EXISTENCIA` en `addLine` y
   `updateLine`; el estado del producto viaja en la respuesta. Los cuatro estados de ADR-107, la
   vista canónica y el resolvedor único **se conservan**.
2. **El aviso va una vez, al agendar**: una hoja con los renglones agotados o no manejados (separados),
   las sucursales de la zona que sí tienen y hasta N sustitutos. La decisión por renglón es un toque,
   con «Dejarlo» ya marcado.
3. **El sustituto es condicional por omisión**: «si no hay X, lleva Y». El original se queda en el
   pedido y el surtidor aplica Y sólo si X falta. «Cambiar ya» queda como opción.
4. **El renglón original nunca se pierde**: se registra en una tabla propia (dato capturado en la
   Suite, no copia) con la copia del original, el estado, lo que se mostró (rango, puntaje, motor y
   versión) y lo que se decidió. Si nadie decide (frente 1, o sin conexión), **el servidor lo
   registra al agendar** como `sin_aviso`, en dos pasos: una marca barata dentro de la transacción
   del agendado (en un `SAVEPOINT`, sin leer existencia) y, después del commit, la lectura de
   existencia que la completa; un barrido pasa a `sin_dato` lo que quede pendiente. El registro
   nunca hace fallar el agendado. **Alcance:** la preventa por ruta (con fecha de entrega) de la app
   del vendedor. El asistente (Thot) coloca SIN fecha y queda fuera, declarado aparte; si confirma un
   pedido reabierto que ya traía fecha, se registra con su propia marca (`client_build = vendor-thot`).
   La entrega a domicilio, el portal y la televenta quedan fuera (anexo A §6). Una app vieja en caché
   que todavía bloquea en el teléfono no llega al servidor: ese hueco se declara y la métrica se mide
   por versión de la app (`client_build`).
5. **Un solo motor de sustitutos** para el surtidor y el vendedor, en `libs/` (ADR-056). Las señales
   crecen por pasos (reglas + lo que el cliente ya compra → similitud → modelo) y cada paso se
   adopta sólo si **supera al anterior** en una evaluación medida.

### Alternativas descartadas

- **Mantener el bloqueo y registrar el intento**: conserva el «no se puede» con un dato que no es
  testigo fiable de «no hay» (ver Contexto), y el vendedor sigue aprendiendo a no capturar.
- **Aviso en cada captura** (la primera propuesta de Francisco): mismo problema de comportamiento.
- **Guardar el original en `order_lines` con cantidad 0**: lo impiden `CHECK quantity > 0` y
  `quantity <= requested_quantity`, y ~25 lectores suman esa tabla (totales, CFDI, guía, analítica).
- **Sustituto que reemplaza de inmediato**: cambiaría producto que sí iba a llegar.

### Lo que cuesta

- Pedidos con renglones que quizá no se surtan: el cliente puede recibir incompleto. Lo acota el
  sustituto condicional y lo mide DN.3.
- Un viaje de red más al agendar, con límite de tiempo y sin bloquear. La existencia de los
  renglones se estima en ~0.4–1.5 s para 3 a 20 renglones (medido: 0.37 s con 1 producto, 1.3 s con
  17); el costo de punta a punta con alternativas y sustitutos **NO ESTÁ MEDIDO** (con el motor de
  hoy, la existencia de los candidatos de un solo renglón ya tarda 2.6–2.7 s).
- Una tabla nueva y un motor que hoy **no tiene calidad medida** (0 usos en el surtidor desde que
  existe, el 06-nov: 42 surtidos cerrados, de 1 a 3 renglones de oportunidad): se rotula así hasta DN.13.

Relacionado: ADR-107 (lo modifica) · ADR-105 (pedido agrupado por sucursal) · ADR-056 (lo no medido
se declara; un primitivo vive en `libs/`) · ADR-110 (la caja revisa la preventa surtida).

---

## ADR-116 — Toda entrada lleva caducidad: el servidor la exige al cerrar el vale, el catálogo dice qué no caduca y una fecha vencida nunca entra en verde

**Fecha:** 2026-11-11 · **Estado:** Aceptada (Edgar, 2026-11-11: «nosotros ahora, te autorizo todo») ·
**Plan:** [`FASE_WMS_ANEXO_CADUCIDAD_EN_ENTRADA.md`](FASES/FASE_WMS_ANEXO_CADUCIDAD_EN_ENTRADA.md) (D1–D6)

### Contexto

Mucha mercancía termina en promoción por caducidad y no se le pone fecha al recibirla. Medido en
`pg-prod` (sólo lectura, 2026-11-11): menos del 1 % de las entradas de compra del 1-sep al 10-nov
tiene caducidad; 148 de ~25,000 lotes con existencia tienen fecha; 0 capturas desde el 7-oct;
`expiry_receiving_policy` con 0 filas, así que 3 lotes **ya vencidos** entraron en verde; el
departamento del producto (`catalog.products.department`) vacío en los 14,945 productos, así que la
política por departamento nunca pudo aplicar; el aterrizaje del almacenista era la estación vieja de
vales, que cerraba sin pedir una sola fecha, mientras el Andén estaba fuera del menú.

### Decisión

1. **El servidor no cierra un vale con mercancía sin fecha** (`409 expiry_missing`, con los renglones
   por nombre). La única salida es que un supervisor (`COMMERCIAL_INVENTORY_SUPERVISAR`) lo cierre
   dejando el motivo escrito en el vale (`expiry_waiver_*`); lo no fechado sigue en «Por fechar».
2. **El catálogo dice qué no caduca**, en la política que ya existía (`tracks_expiry`,
   `shelf_life_days` en `expiry_receiving_policy`), resuelta campo por campo producto → departamento
   → proveedor. El departamento se **deriva de Kepler** (`kdii.c4` → `kdie`), no de la columna vacía.
   Semilla: DESECHABLES y ARTICULOS DE FIESTAS no caducan (≈ 18 % de los renglones de entrada).
3. **Una fecha ya vencida es roja siempre**, haya o no política (`expired`). Una fecha que no cabe en
   1.5× la vida útil del producto es amarilla (`beyond_shelf_life`), nunca roja: la vida útil de
   Kepler (`kdii.c101`) está en 87 de 9,594 SKUs y su unidad no está probada.
4. **Una sola puerta**: la estación vieja `recepcion-sesiones` se retira (sus URL redirigen al Andén)
   y el almacenista aterriza en el Andén.
5. El trigger de `stock_lots` sigue descontando primero el lote `NA` (es la existencia más vieja);
   lo que lo arregla es la cobertura, no cambiar el orden.

### Alternativas descartadas

- **Columnas nuevas en `catalog.products`**: la cascada ya existía en la política; una fila por
  departamento cubre cientos de SKUs.
- **Exigir la fecha sólo en la pantalla**: así estaba, y la estación vieja la saltaba entera.
- **Rechazar por vida útil de Kepler**: 1 % de cobertura y sin prueba de unidad (CE.0.6).

### Lo que cuesta

- Un vale con un renglón que nadie fecha ya no cierra solo: o se fecha, o un supervisor firma el
  motivo. Es el punto: hacer visible lo que hoy entra sin trazabilidad.
- La cola sin red reporta como fallido un cierre rechazado por fechas pendientes (no se reintenta).
- **NO MEDIDO**: el costo de la promoción por caducidad (CE.0.4) y por qué el Andén se dejó de usar
  el 7-oct (CE.0.1, se pregunta en piso).

Relacionado: ADR-044 (estación de recepción en paralelo) · ADR-022 (FEFO por lote) · ADR-056 (lo no
medido se declara).

### Ampliación (2026-11-11, misma fecha: «hagamos lo pendiente»)

6. **El traspaso PROPONE la fecha del origen**, nunca la escribe: el lote que el almacén que mandó
   despacharía primero por FEFO (fechado, con existencia, no vencido). El operario la confirma contra la
   etiqueta. Medido: los traspasos son ~19,600 renglones en 60 días contra 11,583 de compra.
7. **Un rojo rechazado levanta reclamo `caducidad_corta`** a quien la mandó, en la misma transacción
   que el rechazo (reglas `expired`, `min_shelf_life`, `older_than_existing`).
8. **«Por vencer» declara lo que puede estar vendido** (existencia sin fecha del mismo almacén) y propone
   la acción con el mismo `juzgarLotes` del flujo del producto — no una segunda implementación.

---

## ADR-117 — La Suite escribe en Kepler el estatus del pedido (Surtido, Checado, Embarque) actualizándolo en su lugar; la Salida por Embarque sigue en Kepler

**Fecha:** 2026-11-13 · **Estado:** ✅ aceptada — firmada por Edgar el 2026-11-13 (`[GP.12.0b]`) · **Fase:** GP
([plan de implementación](FASES/FASE_GP_PLAN_IMPLEMENTACION.md) §2) · **Enmienda:** ADR-086 (puntos 3 y 4) ·
**Sigue el patrón de:** `[PQ.110]` (cancelar una OC en Kepler) · **Mide:** prod, sid `7688376744939610156`,
sólo lectura

### Contexto

ADR-086 (2026-10-06) decidió que el almacenista capturara el resultado en Kepler una sola vez y que la
Suite no escribiera. Un mes después, la recaptura no ocurre:

| Hecho, medido el 2026-11-13 | Cifra |
|---|---|
| Pedidos `U-D-40` surtidos en la Suite (30 días) | 17 de 3,284 (0.5 %) |
| De los surtidos en la Suite, los que siguen `AUTORIZADO` en Kepler | 16 |
| Checados en la Suite (toda la historia) | 0 (abre sólo si Kepler ya dice SURTIDO) |

Edgar lo cambió el mismo día (D13, D14 y D17 de la fase): **la Suite escribe cada cambio de estatus**.

**Qué escribe Kepler en cada pantalla.** Se midió comparando los mismos pedidos antes y después de que
alguien los capturara (§2.2 del plan); hasta hoy, siete transiciones:

| Pantalla | Cabecera (`kdm1`) | Renglones (`kdm2`) |
|---|---|---|
| Autorizar | `c11` | — |
| *Estatus Surtido* | `c11`, `c100` (responsable), `c69`; en 2 de 3 también `c67`, `c83`, `c84`, `c88` | `c52` (surtida), `c62`/`c63` (costo) |
| *Estatus Checado* | `c11`, `c102`, `c69`, `c63`; si baja una cantidad, `c13`–`c16` y `c42` | `c53`; **borra el renglón que queda en cero y renumera `c7`** |
| *Estatus Embarque* | `c11`, `c103`, `c43`, `c85`, `c69`, `c42` | `c54`; borra, renumera, y puede **agregar** productos |

- **El importe ya se reproduce:** `totalesCotizacion` (E.25), la función que arma el pedido de
  telemarketing, da descuento, IVA, IEPS y total al centavo en 2,889 de 2,890 pedidos embarcados
  (incluidos los 509 de 509 cuyas cantidades bajaron).
  - Control negativo: con la cantidad pedida en vez de la vigente sólo cuadran 6 de 508.
- **La *Salida por Embarque* (`U-D-41`) es otro documento.** Saca inventario (`c8 = S`), lleva la guía
  y de ella sale la factura. Se captura aparte del estatus: CEDIS tiene 67 embarcados sin `U-D-41`.
- **Actualizar en su lugar un documento existente ya tiene precedente:** PQ.110 cancela una OC con un
  `UPDATE` de cabecera que repite en el `WHERE` el estado leído, más `DELETE` de renglones. Para eso,
  D40 le dio a `kepler_push` `DELETE` en `md.kdm2` en 00, 01, 02, 06, 07 y 08.

### Decisión

1. **La Suite escribe el estatus SURTIDO, CHECADO y EMBARCADO de un `U-D-40` existente, actualizándolo
   en su lugar como lo hace Kepler.**
   - La cabecera se actualiza repitiendo en el `WHERE` el estatus que se leyó: si alguien lo movió en
     Kepler mientras tanto, no se pisa y va a la bandeja.
   - Los renglones quedan como los deja Kepler.
2. **Sólo se escriben las columnas medidas** en la tabla de arriba. Lo que no se ha observado no se
   escribe (fail-closed).
3. **Los importes se calculan con `totalesCotizacion`**, la misma función, nunca con una segunda
   implementación (ADR-056).
4. **En dos tiempos** (D27):
   - Primero, sólo los pedidos sin diferencia: no mueven dinero ni borran renglones.
   - Los que tienen diferencia, cuando la foto haya visto al menos 3 casos de cada transición con
     borrado y renumeración.
5. **La *Salida por Embarque* (`U-D-41`), la guía y la factura siguen en Kepler** (D26).
6. **Cómo se escribe:**
   - un interruptor por sucursal en `kepler_push_switch`, apagado al nacer;
   - sólo desde `md`, como `kepler_push`;
   - permisos por columna en un archivo propio (GP.12.0e), que corre el PM como con D40;
   - todo o nada, e idempotente;
   - probado contra un Kepler de pruebas antes de tocar prod (regla 13);
   - piloto en Padre Hidalgo (D28).
7. **Lo que no se pudo escribir no se reintenta en silencio:** va a la bandeja (GP.12.3), que reemplaza
   el cuadre del punto 4 de ADR-086.

### Por qué no las otras

- **Mantener la recaptura (ADR-086, punto 3):** en un mes no ocurrió.
- **Clonar un documento nuevo** (el sink de ADR-092/113): el pedido ya existe; clonarlo duplicaría el folio.
- **Escribir también la Salida por Embarque:** mueve inventario y de ella sale la factura. Es otra escala
  de riesgo y otra decisión.

### Consecuencias

- **Una escritura más en el ERP vivo**, sobre documentos que Kepler factura. El riesgo es de cantidad y
  de importe. Por eso el importe se arbitra contra Kepler (GP.12.0d) y el primer tiempo no cambia
  cantidades.
- **`kepler_push` necesita `UPDATE` en las columnas de la tabla** y `DELETE` en `md.kdm2`. Este último ya
  está en 6 servidores por D40; en 03, 04 y 05 no hay ninguno.
- **NO MEDIDO:**
  - qué son `c30` y `c88` de la cabecera, que cambian cuando se capturan varias etapas juntas;
  - de dónde toma Kepler el costo que refresca al surtir (`kdm2.c62`/`c63`).

  Se miden con la foto antes del primer `UPDATE`.
- **Hoy Kepler deja agregar productos al embarcar.** El 3.2 % de los renglones nace después del
  pedido. **D29 (Edgar, 2026-11-13):** en la Suite se agrega sólo en el checado, con motivo y con el
  nombre de quien lo agregó; nunca en el embarque.

### Enmienda del 2026-11-20 — también AUTORIZADO (D-A1 del anexo EA) · ✅ **firmada por Edgar el 2026-11-20**

**Contexto.** El [anexo EA](FASES/FASE_GP_ANEXO_AUTORIZACION_PEDIDOS.md) pide que un pedido TELEMARK dentro del
límite se autorice solo, avisando a Crédito y cobranza (D-A3, Edgar, 2026-11-19). Hoy lo autoriza una persona en
Kepler y COT.7 (D1) había dejado esa autorización en Kepler. Medido (GP.A.0a): autorizar en Kepler cambia **sólo
`kdm1.c11`** (8 de 8 casos de la foto del 19-nov), no aparta existencia y no crea cartera.

**Decisión.**
1. La Suite escribe **CREADO → AUTORIZADO** en un `U-D-40` TELEMARK existente: `UPDATE md.kdm1 SET c11 =
   'AUTORIZADO' WHERE <llave> AND c11 = 'CREADO'`. Si no actualiza una fila, alguien lo movió en Kepler: no se
   reintenta, va a la bandeja (punto 7).
2. Y **AUTORIZADO → CREADO** para regresar un autorizado solo (D-A7), sólo `credito_cobranza`, con `WHERE c11 =
   'AUTORIZADO'`: lo ya surtido no se regresa.
3. Decide `decidirAutorizacion` (`[GP.A.1]`); quién o qué autorizó, cuándo, con qué números y el motivo quedan en una
   tabla de la Suite (Kepler no los guarda).
4. Mismo carril que el resto de este ADR: interruptor por sucursal apagado al nacer, tope del día, sólo desde `md`,
   permiso por columna en su archivo (`ops/prod/kepler-grants/gpa0d_kdm1_update_c11.sql`, lo corre el PM), probado
   contra base real antes de prod.

**Revierte** COT.7 D1 («la autorización sigue siendo de Kepler»). **No cambia** el límite de crédito en Kepler (ALC
D1-b) ni cancela pedidos.

Relacionado: ADR-086 (lo enmienda) · ADR-092 y ADR-113 (escribir en Kepler clonando) · ADR-054 (el
permiso es una clave) · ADR-056 (lo no medido se declara) · ADR-059 (la cifra se arbitra contra un
testigo del mismo ERP).

---

## ADR-118 — El manual por puesto vive como dato sobre UN motor de checklist en `platform`, y la tarea del día se deriva al leer: nadie la emite

**Fecha:** 2026-11-13 · **Estado:** ✅ aceptada — Edgar, 2026-11-13 («implementemos todo» sobre el plan de la
Fase MDT, decisiones D3, D4 y D5) · **Fase:** MDT ([plan](FASES/FASE_MDT_MIGRACION_MDTASK.md)) ·
**Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

MDTask (app aparte en Railway) entrega a cada puesto las tareas de los Manuales Corporativos de
Operación 2026. Tres cosas que no se podían traer tal cual:

| Hecho | Cifra |
|---|---|
| La norma vive en el CÓDIGO de MDTask (catálogo de 96 KB) | 20 manuales · 51 tareas · 391 puntos |
| La tarea del día la crea un emisor por horario dentro del servidor web | 5 procesos por horario (emisor cada 10 min + medianoche, avisos cada 60 s…) |
| La Suite ya tenía DOS motores de checklist | `logistics.shipment_checklists` (0 filas en prod, 8 archivos) y `trade.daily_captures` (1,331 filas, 40 archivos; no tiene «punto obligatorio») |

### Decisión

1. **La norma es dato** (`platform.checklist_templates` + `_template_positions` + `_template_versions`),
   colgada de `identity.positions`. Los puntos se versionan: cambiar el manual agrega una versión con
   `valid_from` y motivo (registro: `app_runtime` sólo INSERT), y cada entrega guarda la versión con la
   que se juzgó.
2. **Un solo motor, en `platform`** (`libs/platform-core/src/lib/checklists`), con el contrato en
   `libs/contracts/src/work/checklist.contract.ts`. `logistics.shipment_checklists` queda como **deuda con
   nombre** para pasarse a este motor (`[MDT.1.1b]`); `trade.daily_captures` no se toca (no es un
   checklist: es una auditoría abierta con calificación).
3. **La tarea del día se DERIVA al leer** (norma del puesto × `tocaEnFecha` × versión vigente). La fila de
   entrega (`platform.checklist_runs`) nace cuando la persona la abre. **Ningún emisor, ningún cron.** Mi
   trabajo cuenta lo pendiente derivándolo, no contando filas.
4. **Hecho = con evidencia; justificado no es hecho** — las reglas de MDTask (Fase 2.1, 13-sep-2026),
   escritas una vez en el contrato y usadas por servidor y pantalla.
5. La entrega es fuente del contrato de tarea (`[OR.4]`) con `assigned_by` NULL: **la asigna la norma, no
   una persona**, y así se declara.

### Consecuencias

- Los recordatorios por WhatsApp de MDTask («resumen a las 8, aviso 30 min antes») **no se migran**: son
  por horario. Si se quieren, son una excepción con su propio ADR.
- Los descansos semanales por persona no existen en la Suite (son de RH): un día de descanso muestra las
  tareas como pendientes. Se declara en la API (`no_responde`) y en la ayuda de la pantalla.
- `kileadora` entra a `identity.positions` (MDTask la agregó después del organigrama de `[AU.23]`), sin
  `default_role`: no se inventa un perfil de acceso.

**Enmienda 2026-11-14 (`[MDT.3.2b]`): la hora límite es parte de la versión, no de la tarea.** La
siembra hereda de MDTask una sola hora para las 51 tareas (las 23:00 de su ventana del día), y con eso
el jefe veía «0 vencidas» toda la tarde (`MDT.UI.1`). La hora se corrige desde el editor del manual, y
se guarda en `checklist_template_versions.due_time` con su `valid_from` y su motivo, igual que los
puntos: cambiarla **nunca reescribe lo ya juzgado** (la entrega abierta conserva su `due_at`; un día
anterior conserva la hora de la versión que regía ese día). `NULL` = la de la plantilla. Una versión
nueva sin hora **conserva la que regía**: cambiar los puntos no regresa la hora a 23:00. La hora tiene
que ser posterior al inicio del día de la tarea (`start_time`). Se descartó poner la hora en la
plantilla con un `PATCH`: era más simple, pero mover la hora a media tarde convertía en vencidas, de
golpe y sin aviso, las tareas de ese mismo día.

Relacionado: ADR-056 (un primitivo de fase no cierra la fase · lo no medido se declara) · ADR-054 (el
permiso es una clave) · ADR-081 (no hay tabla `tickets`; el vale de servicio de MDTask será dominio propio).

---

## ADR-119 — La Suite escribe la solicitud de gasto (X-A-15) en Kepler al firmarla, ya autorizada, con el folio del contador de Kepler

**Fecha:** 2026-11-17 · **Estado:** ⏳ propuesto — lo ratifica Edgar antes del canario en 05 · **Fase:** PGP, objetivo O9
(`[PGP.122]`, plan en [`FASE_PGP_ANEXO_SOLICITUD_DE_GASTO`](FASES/FASE_PGP_ANEXO_SOLICITUD_DE_GASTO.md)) · **Extiende:**
ADR-092 (un documento más) · **Enmienda:** ADR-092 regla 2 · **Hereda:** ADR-056 · ADR-040 · ADR-059 · **Mide:** prod,
sid `7688376744939610156`, sólo lectura

### Contexto

Lo pidió Francisco el 2026-11-14: que la solicitud de gasto se haga desde la Suite y se escriba en Kepler. Medido sobre
30 días: de 960 solicitudes X-A-15 dentro del alcance, **906 (94.4 %) se teclearon dos veces**: en Kepler y, una mediana
de 9.4 min después, como vale en la Suite. Desde el 7-nov la firma del vale en la Suite **ya es** la autorización en
Kepler en el 98.1 % (`[PGP.79]` pasa `c43` de N a A). Lo único que la Suite todavía no hace es crear el documento.

ADR-092 autorizó escribir **un** documento (la requisición X-A-30) desde **un** lugar, y dijo expresamente que no abría
la puerta a escribir en Kepler en general. Este ADR es la decisión explícita para un segundo documento.

Su **regla 2** («el folio se deriva con `MAX+1` y no hay contador que tocar») revisó `md.kdfolio`, que sólo lleva
prefijos del punto de venta. **El contador de folios de Kepler es `md.sqliov`**: llave `KF` + grupo + naturaleza + tipo
+ serie + `.` + sucursal, y `c4` es el siguiente folio. Para `KFXA1501` y `KFXA1001` vale `c4 = MAX(c6)+1` en 9 de 9
servidores. La requisición, escrita con `MAX+1`, dejó su contador **atrás** en 00, 01, 06 y 08: la próxima requisición
capturada a mano ahí pide un folio que ya existe (anexo S §12 H1).

### Decisión (Francisco y Edgar; medición y propuesta de Claude)

1. **Un documento más, desde un lugar.** La X-A-15-1 de gasto operativo (`G*` y `GNF*`, DS3), desde «Registrar o
   pedir» en `/finanzas/gastos`. **No** autoriza el gasto X-A-10, la nómina, las comisiones bancarias ni cancelar desde
   la Suite: cada uno pide su propio ADR.
2. **Se escribe al FIRMAR, directo en `A`** (DS2). Lo rechazado o abandonado nunca llega a Kepler: hoy hay 1,013
   solicitudes en N con más de 30 días, abandonadas, por $4.71 M. La escritura cuelga de la firma y nunca la voltea: si
   Kepler no contesta, la firma queda guardada y el escritor reintenta.
3. **Se clona la plantilla del servidor**, como en ADR-092 regla 1: se pisan sólo las 23 columnas que varían. Si la
   plantilla trae algo en las 169 columnas que van vacías en las 5,224 solicitudes medidas, ese servidor **no se
   escribe** (fail-closed) y la solicitud espera sin gastar intentos.
4. **⭐ Enmienda a ADR-092 regla 2: sí hay contador, y todo carril que escribe en Kepler lo usa.** El folio sale de
   `reservarFolioKepler` (`libs/platform-core/src/lib/kepler/kepler-folio.ts`): candado de la fila de `md.sqliov`
   (`FOR UPDATE`, `lock_timeout` corto), folio = `greatest(c4, MAX(c6)+1)` y el contador queda en `folio + 1`, todo en la
   transacción del `INSERT`. `greatest` y no `c4` solo, porque `KFXA3001.04` = 122 = su `MAX` sin ningún folio de la Suite:
   «`c4` = el siguiente» no está cerrado del todo. Sin fila de contador o con un `c4` que no es número, **no se escribe**.
   ⚠️ Los demás carriles (pago, requisición, OC, TLMK) adoptan el primitivo en `[PGP.122.4]`. **Antes de soltarlo**, el
   permiso `SELECT, UPDATE (c4) ON md.sqliov` tiene que estar en los 9 servidores: `compra` y `telemarketing` están
   encendidos en los 9, y sin el permiso dejarían de escribir.
5. **Idempotencia sin adivinar.** Cada vale lleva su marca en `c26` (`SUITE SG-` + 8 del id). El reclamo es atómico en la
   Suite (`pending|retry → writing`). Un intento que no contestó queda **en duda**, y antes de reintentar se le pregunta
   a Kepler por la marca. **Si no se le puede preguntar, no se reintenta.**
6. **Cinco candados, todos abiertos para escribir:** `KEPLER_GASTO_SOLICITUD`, `KEPLER_PUSH_URL_NN`, la plantilla
   `KEPLER_SOLGASTO_TEMPLATE_FOLIO_NN` (sin valor por omisión), el renglón `solicitud_gasto` de la sucursal en
   `commercial.kepler_push_switch` (con tope diario) y los `GRANT`. Desplegar no enciende nada.
7. **⭐ El lazo se cierra después de escribir, no sólo al escribir** (anexo S §16, R1). El ciclo de 5 min:
   - pasa la escrita a `seen_in_ods` cuando la réplica la ve;
   - si Kepler la cancela, el vale queda `cancelled` con su nota. **No se rechaza solo** (pudo pagarse ya en efectivo), y
     el latido sale en rojo mientras el vale siga firmado;
   - una X-A-15 con la marca de la Suite **sin vale** pone el latido en rojo. Se busca por la marca y no por `c67`,
     porque Kepler reescribe `c67` al cancelar y `[PGP.79]` pone `SUITE` en solicitudes capturadas en Kepler;
   - un contador `KFXA1501` atrasado en una sucursal abierta pone el latido en rojo.
8. **Quién firmó vive en la Suite.** Kepler no guarda quién ni cuándo autoriza (`c30` es texto fijo, `FINANZAS`). El
   rastro es `finance.expense_request_kepler_attempts`: un renglón por intento, con el plan enviado y su hash.

### Rechazado

- **Escribir al pedir, en N, y que la firma la pase a A.** Son dos escrituras; un rechazo obliga a cancelar en Kepler (sin
  probar, KR.7); y vuelven las N abandonadas.
- **Seguir con `MAX+1`.** Es la causa medida de H1.
- **Reconocer lo escrito por la Suite por `c67 = 'SUITE'`.** Kepler lo reescribe al cancelar, y la solicitud cancelada
  dejaría de reconocerse: la Suite la volvería a escribir.
- **Rechazar el vale en automático al ver la C.** El vale pudo pagarse en efectivo antes de que Finanzas cancelara en
  Kepler. Eso lo decide una persona; la máquina sólo lo hace visible y no deja de avisar.
- **Usar la cuenta de pago que teclea quien pide (`payee_account`) como instrucción de pago.** Es el fraude de pago más
  común. Sólo es informativa hasta que exista un alta verificada en el catálogo de cuentas de proveedor (DS32, DS34).

### Criterio de aceptación y lo abierto

⭐ **Canario en 05:** una solicitud escrita por la Suite que una persona aplica en Kepler (X-A-10) y otra que se cancela
desde Kepler, y el vale se entera. **Un documento que no se puede cancelar es peor que uno que no se puede crear** (KR.7).

**Abierto:**
- la lista cerrada de tablas que toca Kepler al crear una X-A-15, y si mueve `sqliov` en la misma transacción
  (captura de prueba S.1);
- si Kepler aplica y cancela una X-A-15 **insertada** en A (el canario);
- el cambio de año (H6), antes del 1-ene-2027.

Relacionado: ADR-092 (este ADR lo extiende y enmienda su regla 2, y los dos se ratifican juntos) · ADR-056 (el primitivo
del folio vive en `platform-core`; lo no medido se declara) · ADR-040 (Kepler sigue siendo el registro; la Suite no
borra ni cancela ahí en v1).

---

## ADR-120

**Dirección programa anticipos desde el Calendario de pagos; Tesorería, Finanzas y Contabilidad siguen sin registrar deuda.** (2026-11-17, decisión de Edgar · `[PGP.138]`)

**Contexto.** Edgar pidió un botón para anticipos en el Calendario de pagos. Medido en prod (sólo lectura, 30 días): 9 de cada 10 usos del Calendario son de Dirección, Contabilidad, Finanzas y Tesorería; «Pedir anticipo» (`[PGP.119]`, llave de Compras) tuvo **cero** usos desde que existe, y Tesorería capturó a mano en Kepler unos 10 anticipos (`X-D-60`).

**Decisión.**
1. La llave de autorizar el Calendario (`FINANCE_PAYMENT_CALENDAR_AUTORIZAR`, hoy `direccion` y `superadmin`) abre también los tres endpoints del anticipo (buscar proveedor, leer sus OC, crearlo), además de `COMPRAS_OBLIGACIONES_GESTIONAR`. Sin llave nueva ni migración: ya está repartida.
2. Desde el Calendario el anticipo nace **ya programado** en el día que se ve, como pago propio (no se suma al pago de facturas del proveedor: en Kepler es otro documento).

**Se rechaza:** (a) dársela a Tesorería, Finanzas o Contabilidad — rompe «Tesorería paga, Compras registra la deuda» (`[TP.13]`) y ADR-064; (b) una llave nueva para tres personas que ya tienen la de autorizar.

**Consecuencias:**
- ⚠️ Dirección puede crear y autorizar el mismo anticipo (Edgar lo aceptó al elegir). El control que queda: Tesorería lo prepara y el pago sale por el carril de siempre.
- ⚠️ Ponerlo en el día usa el alta de pagos (`FINANCE_PAYMENTS_GESTIONAR`). Las 3 personas de Dirección hoy la tienen por su rol `superadmin`; alguien sólo con `direccion` crearía el anticipo y la pantalla le diría que no entró al día.
- 🔄 Reversible: quitar la llave del decorador.

**Enmienda:** ADR-064 («el calendario es consumidor, nunca captura obligaciones sueltas») en este único caso. **Hereda:** ADR-065 (quien prepara no autoriza), ADR-054 (el permiso es una clave).

---

## ADR-121 — La Suite cancela en Kepler la solicitud de gasto que ella escribió, igual que la cancela Kepler, y sólo sin gasto vivo

**Fecha:** 2026-11-17 · **Estado:** ⏳ propuesto · **Fase:** PGP, objetivo O9 (`[PGP.122]` F3, anexo S §17) ·
**Decisión de negocio:** DS40, firmada por Edgar el 2026-11-17 · **Enmienda:** DS8 v1 del anexo S («la cancela Finanzas
en Kepler») · **Extiende:** ADR-119 · **Hermano de:** `[KR.7]` (cancelar la requisición) y `[PQ.110]` (cancelar la OC) ·
**Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

Cada 30 días se cancelan unas 95 solicitudes de gasto, todas a mano en Kepler. ADR-119 dejó la cancelación fuera de
v1: Finanzas cancelaba en Kepler y el lazo (R1) le avisaba al vale. Edgar decidió (DS40) que la Suite también cancele,
sólo con `COMPROBAR` y sólo si la solicitud todavía no tiene gasto (X-A-10) vivo.

Lo que hace Kepler al cancelar, medido sobre las 156 X-A-15 canceladas desde el 1-oct:
- **cabecera:** `c43` → C; IVA (`c14`), total (`c16`) y saldo (`c42`) → 0 en las 156; `c67`, `c68` y `c69` → quién
  canceló, la fecha y la hora;
- `c13` y `c15` ya van en 0 en todas, vivas o canceladas;
- **renglones** (`kdm6`): se conservan con su importe (364 de 364). A diferencia de la requisición, no se borran;
- el contador (`sqliov`) no se mueve.

El gasto X-A-10 apunta a su solicitud por `c37 = 15`, `c38 = 1` y `c39 = folio` (2,066 de 2,066). `kepler_push` ya
tiene `UPDATE` de esas siete columnas en los 9 servidores (`[PQ.110]`, verificado el 2026-11-17).

### Decisión

1. **Se escribe exactamente lo que escribe Kepler**, y nada más: `c43 = 'C'`, `c14 = c16 = c42 = 0`,
   `c67 = 'SUITE'`, `c68`/`c69` = fecha y hora de México. Los renglones no se tocan. No hay GRANT nuevo.
2. **Regla pura antes de escribir** (`solicitud-kepler.cancelacion.ts`), leída con candado (`FOR UPDATE`) en el
   Kepler vivo:
   - la solicitud existe una sola vez;
   - lleva **la marca de ESTE vale** (`c26`); un documento ajeno con el mismo folio no se toca;
   - está en A o N;
   - **no tiene un X-A-10 vivo** (DS40). Si lo tiene, se cancela en Kepler como hoy, y se dice cuál es.
3. **El `WHERE` repite el estado, la marca y «sin gasto vivo»**: si alguien la aplicó o la tocó en Kepler entre la
   lectura y la escritura, afecta 0 filas y todo se deshace. Son dos defensas independientes. Un mutante sin la regla
   de DS40 no escribió nada gracias al `WHERE`.
4. **El vale queda rechazado** con `motivo_rechazo = «Cancelada en Kepler desde la Suite: <motivo>»`, quién y cuándo,
   y con `kepler_request_status = cancelled`. Si Kepler ya la tenía cancelada, no se escribe nada y el vale se cierra
   igual.
5. **Motivo obligatorio** (al menos 10 caracteres) y permiso `FINANCE_EXPENSES_COMPROBAR`. Usa el mismo interruptor
   y la misma bandera que la escritura (`solicitud_gasto`, `KEPLER_GASTO_SOLICITUD`): con la sucursal apagada, se
   cancela en Kepler.
6. **No exige «que no sea suyo»** como el rechazo: cancelar no saca dinero, deshace. Quién canceló queda en el vale.

### Rechazado

- **Cancelar con gasto vivo:** el gasto ya tiene póliza y cuenta por pagar; deshacerlo es otro documento y otra
  decisión.
- **Borrar los renglones**, como en la requisición: Kepler no los borra en la solicitud.
- **Identificar la solicitud sólo por el folio:** sin la marca, se podría cancelar un documento ajeno.

### Prueba

- Regla y sentencia: 8 ✓.
- El escritor real contra un Kepler de prueba con los tipos reales (Postgres local): 12 ✓, entre ellos: sin el permiso
  no cancela; renglones conservados; con gasto vivo, marca ajena o ejecutada se niega; si otra transacción la tiene
  tomada, se rinde sin escribir (`lock_timeout`). Un mutante sin la regla de DS40 → 1 ✗.
- Pantalla (`vale-gasto-peek`): 52 ✓. Compila en AOT (`ngc --noEmit`).
- **NO MEDIDO:** contra el Kepler vivo (necesita una solicitud escrita por la Suite, o sea el canario) y la validación
  visual.

---

## ADR-122 — La versión que ve una persona es «producto · fecha», el commit queda para las máquinas, y el estado «en prod» lo escribe el acto de soltar

**Fecha:** 2026-11-19 · **Estado:** ⏳ propuesto · **Fase:** VER (`FASE_VER_VERSION_VISIBLE.md`, ⏸️ por cupo) ·
**Pedido de Edgar:** 2026-11-19, «antes nos versionábamos por el id del commit, esto no es claro en producción»;
aprobó combinar las tres capas. **Falta firmar:** D1–D4 de la fase ·
**Mide:** prod `192.168.0.222:30080` y el repo, sólo lectura, 2026-11-19

### Contexto

La única respuesta a «qué está corriendo» es `/api/health` → `{"commit":"9552bf79a"}`. Ese valor lo hornea el
Dockerfile y lo resuelve `apps/api/src/build-info.ts`, que ya cerró su propio defecto (`[VL.11.C]`: tres lectores,
tres respuestas, y una cadena vacía que el `??` dejaba pasar).

Para las máquinas funciona: `sellar`, `auto-deploy.sh` y el vigía comparan commits y no se equivocan. Para una
persona no distingue nada. Medido el 2026-11-19:

- **0 de 3** aplicaciones (suite, portal, vendedor) muestra su versión a quien la usa;
- no hay archivo de versión; `package.json` quedó en `1.0.0`; de las 9 etiquetas de git **ninguna** es una entrega;
- el CHANGELOG tiene **958** entradas y sólo **232** dicen si están en producción — **726 no dicen nada**;
- ese estado se escribe **a mano**. El 2026-11-18 la fusión de un pull dejó **5 entradas duplicadas** del mismo
  cambio, una diciendo «en código, sin soltar» y la otra «en prod».

⭐ El defecto de fondo: **un hecho que depende de que alguien se acuerde de anotarlo se contradice solo.** Y el
identificador de commit, exacto para una máquina, no dice ni cuándo salió ni qué trae.

### Decisión

1. **El commit NO se retira.** Sigue en `/api/health` y sigue siendo lo que leen el sello, el despliegue y el vigía.
   Es la verdad técnica, y es la única que no admite ambigüedad. Lo que se agrega es una capa **para personas**,
   encima, nunca en su lugar.
2. **El nombre que ve una persona tiene dos partes:** el **producto** (`1.4`) y la **fecha de la entrega**
   (`19-nov-2026`, con un número al final si hubo más de una ese día). Se lee entero: `1.4 · 19-nov-2026`.
3. **Lo automático y lo manual quedan separados a propósito:**
   - el **producto** (`mayor.menor`) lo mueve **una persona** (D1: el PM), y sólo cuando cierra algo que la gente
     nombra. Es raro y es lo único con significado;
   - el **parche** y la **fecha** los calcula el acto de soltar. Nadie los decide;
   - el **commit** lo hornea la imagen, como hoy.
4. **El número lleva a su contenido.** La versión publica también **qué trae**, derivado de lo que entró entre la
   entrega anterior y ésta. Un número sin contenido no resuelve el pedido: sólo cambia un identificador ilegible
   por otro más corto.
5. **El estado «en prod desde» lo escribe el acto de soltar**, no una persona. Desde la fecha de corte, ninguna
   entrada nueva del CHANGELOG lo declara a mano.
6. **Las 726 entradas viejas sin estado se quedan como están**, dicho en el encabezado del archivo. Rellenarlas a
   mano repite el defecto; inferirlas por la fecha inventa un hecho que nadie midió.

### Rechazado

- **Versión clásica de tres números con significado de compatibilidad** (`mayor` = ruptura). La suite tiene **un
  solo cliente**: no hay a quién prometerle compatibilidad, y el número quedaría decorativo. Se conserva la
  **forma** `mayor.menor.parche` porque es la que todo el mundo sabe leer, no su contrato.
- **Derivar el `menor` automáticamente de los `feat`.** Con ~100 commits por día casi toda entrega trae uno: el
  número subiría a diario y sería un contador, duplicando lo que ya dice la fecha.
- **Sólo la fecha, sin producto.** Es lo que Edgar pidió combinar, y además deja a Dirección sin forma de nombrar
  un hito («lo de Almacén sin papel») que no sea un día del calendario.
- **Sólo el producto, sin fecha.** No contesta la pregunta que de verdad hace la gente: «¿ya tengo lo de ayer?».
- **Reemplazar el commit.** Dejaría al vigía y al sello sin su llave exacta para ganar legibilidad en otra capa.

### Riesgo declarado

⚠️ **Tres coordenadas para una sola cosa pueden volverse ruido.** La defensa es que sólo una se dice en voz alta
(`1.4 · 19-nov`) y las demás son campos del detalle.

⚠️ **El número de producto sólo es honesto si alguien lo mueve.** Si el 2027-01-19 sigue en `1.0`, se quita (D4):
un número congelado afirma que nada cambió, que es justo lo que esta decisión viene a evitar.

### Prueba

**NO MEDIDO** — la fase está ⏸️ por cupo (8 🔨 contra 4). Lo que tendrá que probarse cuando se abra, declarado
desde ahora: que dos entregas el mismo día se distinguen; que un tramo **sin** soltar **no** queda marcado «en
prod» (prueba negativa); y que `/api/health` sigue devolviendo el mismo commit que hoy.

## ADR-123 — JIT apagado para la app (`app_runtime`), no consulta por consulta

**Fecha:** 2026-11-19 · **Estado:** ✅ decidido por Edgar («apaguémoslo») · **Item:** `[PERF.1]` ·
**Migración:** `20261119112212_perf1_jit_off_app_runtime.js` · **Mide:** `identity.pg_stat_statements` de prod,
sólo lectura, desde el 2026-11-01

### Contexto

Postgres enciende la compilación JIT por el **costo estimado** de la consulta (`jit_above_cost` = 100 mil), no por
lo que tarda. Las vistas sobre Kepler se estiman caras aunque corran en milisegundos, así que la app pagaba la
compilación en consultas que no la necesitan. Medido, rol `app_runtime`:

- **~3.7 h de compilación JIT** en 24 mil llamadas de 33 consultas distintas, en 18 días;
- tres consultas con ~2,750 llamadas cada una gastan **99–100 % de su tiempo compilando**;
- el caso medido a mano: «Mis gastos» (`[GX.113]`), 2.8 s → 0.3 s sólo con apagarlo.

Hasta hoy cada pantalla lo redescubría y lo apagaba por su cuenta con `SET LOCAL jit = off` (`[EX-PERF.1]`,
`[AB.36]`, `[CANON.6.21]`, `[GX.113]`). Un remedio que cada quien tiene que reinventar es un primitivo repetido
(ADR-056).

### Decisión

1. `ALTER ROLE app_runtime SET jit = off`: la API y el worker arrancan cada sesión sin JIT.
2. **`postgres` no se toca** (ingesta, migraciones): sus cargas son otras y su JIT pesa poco (~0.6 h en el mismo
   periodo).
3. Los `SET LOCAL jit = off` que ya existen **se quedan**: no estorban, y retirarlos es otro cambio.

### Consecuencias

- Aplica a cada sesión **nueva**: las conexiones abiertas del pool conservan JIT hasta reciclarse o hasta el
  siguiente despliegue.
- ⚠️ **Lo que se vigila:** una sola consulta de más de 5 s tiene JIT por debajo del 10 % de su ejecución; es la
  única donde JIT podría estar ayudando. Después del cambio se compara su tiempo medio en `pg_stat_statements`.
- **Cómo se revierte:** el `down` de la migración (`ALTER ROLE app_runtime RESET jit`), o `SET LOCAL jit = on` en
  la consulta que sí lo necesite.

### Prueba

La migración se verifica sola: lee `pg_db_role_setting` y falla si `jit=off` no quedó. Prueba local **NO MEDIDA**
(Docker caído). Después de aplicar: que el tiempo de JIT de `app_runtime` en `pg_stat_statements` deje de crecer.

## ADR-124 — Mesa de Servicio: quién levanta, el dictamen y la orden de servicio se configuran POR COLA; la orden es una solicitud hija

**Fecha:** 2026-11-18 · **Estado:** ⏳ propuesto · **Fase:** MSP (frente de MS) · **Extiende:** ADR-081 (sumar un área es una fila) ·
**Decisiones de negocio:** D1–D4 del usuario, 2026-11-18 ([FASE_MSP](FASES/FASE_MSP_PRESUPUESTOS_Y_REQUERIMIENTOS.md) §4) ·
**Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

El área «Presupuestos y Requerimientos» pide cuatro cosas que la Mesa no sabía hacer: que sólo ciertos puestos levanten
(18 personas activas en 3 puestos), que la descripción sea obligatoria, que la coordinación dé una respuesta formal y que
mande trabajo a Mantenimiento o Sistemas sin perder el registro. Hacerlo con `if (cola === 'presupuestos')` repetiría lo
que ADR-081 evitó; trasladar el ticket (MS.7.11) le quitaría a Presupuestos la solicitud que autorizó.

### Decisión

1. **Cuatro valores de la cola** (`servicedesk.queues`): `requester_positions` (NULL = cualquiera), `requires_description`,
   `requires_decision`, `work_order_queue_codes` (NULL = ninguna; nunca la propia). Las reglas viven puras en
   `libs/service-desk/src/lib/domain/presupuesto.ts` y se eligen por esos valores, nunca por el nombre.
2. **Quién levanta** se valida contra el puesto del TITULAR, también a nombre de otra persona. El catálogo sólo ofrece el área
   a esos puestos y a sus miembros.
3. **Dictamen** (`requests.decision`, `decision_note`, `decided_by`, `decided_at`, completo o nada por CHECK): autorizado / no
   autorizado con motivo, sólo de la coordinación por membresía real (el god-mode no autoriza). No cambia el estado; en una cola
   que lo exige, `resuelto` sin dictamen es 409.
4. **Orden de servicio = solicitud HIJA** (`requests.parent_request_id`, FK compuesta), con folio propio, en una cola de la lista,
   a nombre del titular del padre, con su sucursal y una fila nueva por cada adjunto público del padre (mismo objeto del bucket).
   Exige el padre tomado y, si la cola lo exige, autorizado. El padre espera (`pause_reason = 'orden_servicio'`, que la respuesta
   del solicitante no reanuda) y lo resuelve el SISTEMA cuando ninguna orden sigue abierta y al menos una se resolvió. Un solo
   nivel: una orden no genera órdenes.

**Se rechaza:** (a) trasladar el ticket (Presupuestos pierde el registro de lo que autorizó); (b) una tabla aparte de órdenes
(sería una segunda bandeja, ADR-056); (c) un permiso nuevo por área para levantar (el puesto ya existe y la regla es de la cola).

### Consecuencias

- ⚠️ `TRANSICIONES` admite `system` en `en_proceso/en_espera → resuelto`; sólo lo usa `alCambiarOrden` tras `resolverPadrePorOrdenes`.
- ⚠️ Deudas con nombre: `[MSP.D1]` (Configuración no edita los cuatro valores) y `[MSP.D2]` (reabrir una orden no reabre al padre).
- 🔄 Reversible: los `down` conservan lo que ya tiene datos (dictámenes, órdenes, tickets).

### Medido

- Dominio 31/31 y 6 mutantes en rojo; pantalla 10/10 y 3 mutantes en rojo; `check:pantalla` 28 → 28.
- 2026-11-19: base `test-newdb-presupuestos.js` 47/47 con 4 mutantes en rojo; matriz HTTP
  `http-service-desk-presupuestos-test.js` 62/62 con 3 rondas de mutantes en rojo sobre la API viva. La matriz obligó a
  revisar el puesto **antes** de subir adjuntos al bucket (el 403 llegaba después).
- **NO MEDIDO**: el alta con evidencia y su copia en la orden (no hay bucket en local); se mide con la solicitud de prueba
  del encendido (`[MSP.4]`).

## ADR-125 — Caducidades: FEFO se alimenta en la unidad BASE del producto con el factor de su presentación en la plaza; sin factor no se alimenta y el renglón dice por qué

**Fecha:** 2026-11-20 · **Estado:** ✅ Aceptado — en prod desde el 2026-11-21 (PR #593, fusionado por Edgar; migración batch 1233) · **Fase:** FEFO / P2.9 paso 4 · **Extiende:** ADR-022 (FEFO), ADR-056 (verdad y procedencia) ·
**Decisión de negocio:** D4 del PM, 2026-10-19 («FEFO sólo cuando la unidad sea convertible, en un PR aparte»: *«Así está bien.»*,
[FASE_FEFO_CADUCIDAD](FASES/FASE_FEFO_CADUCIDAD.md) §P2.9) · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

Una caducidad se captura en la unidad que se tiene a la vista (7 desde el paso 2), y `feedLine` movía esa cantidad **tal cual**
del lote sin fecha al fechado. La existencia de FEFO cuenta en la unidad **base** de Kepler. Medido el 2026-11-20: de 156
renglones, **47 en una unidad con factor ≠ 1** fecharon **1,248** unidades donde eran **24,365**; **66** «pieza» de productos
que en Kepler no tienen pieza se fecharon como paquetes. Que la existencia está en la base se contrastó con un testigo
independiente: el costo unitario que Kepler guarda con ella (`kdik.c16`) es el de la base en **45 de 46** productos.

### Decisión

1. **Se convierte en el servidor, al alimentar**: `cantidad × factor`, con el factor de la presentación capturada en
   `analytics.v_label_presentations` **de la plaza del almacén** (no de otra: el factor es configuración de cada sucursal).
   La base vale 1. Una sola lectura por hoja, antes de bloquear existencias. Lo convertido se declara contra lo libre de
   Kepler (`declararCaducidad`, CANON.7.4c: existencia − lo declarado), que también cuenta en la base.
2. **Sin factor no se alimenta** (D4): unidad de la escalera (llega sin factor), unidad que el producto no tiene, sin
   presentaciones, sin unidad o lectura caída. **No se inventa un 1.** Tampoco se alimenta un producto del catálogo **sin
   `sku` de Kepler** (`sin_clave_kepler`, AUD-DAT.32, 2026-11-21): no es el producto del inventario, y ese motivo gana sobre
   los de unidad porque ninguna unidad lo arregla.
3. **El renglón declara con qué se calculó** (`fefo_base_qty`, `fefo_factor`) **y por qué no fechó** (`fefo_motivo`, CHECK
   espejo de `FEFO_MOTIVOS` en `libs/contracts`). La pantalla dice ese motivo; ya no lo infiere.
4. `fefo_qty` **no cambia de significado** (unidad capturada): sus 3 lectores siguen siendo correctos sin tocarlos.
5. Los renglones anteriores **no se reconvierten**; al corregirse o borrarse se revierte lo que de verdad movieron.

**Se rechaza:** (a) convertir en la pantalla (el número que mueve inventario lo decide el servidor); (b) rellenar la escalera
con factor 1, como hace el servicio de etiquetas (fecharía 2 piezas como 2 paquetes); (c) tomar el factor de otra plaza
cuando la del almacén no publica el SKU; (d) cambiar `fefo_qty` a la base (rompería en silencio a la hoja, el expediente y
`estadoFefo`); (e) usar la escalera vendida (`mv_kepler_unit_ladder`) como factor sin una decisión aparte.

### Consecuencias

- ⚠️ **Fechan menos renglones**: los que antes entraban tal cual en una unidad sin factor ahora no entran, y lo dicen.
- ⚠️ La lectura de la vista entra a la transacción de la captura (~0.2 s; 5 s de tope en SAVEPOINT).
- ⚠️ Deuda con nombre: `[P2.9.4.D1]` los 47 + 66 renglones viejos siguen fechados tal cual (reconvertirlos es decisión del PM).
- 🔄 Reversible: la migración `20261120172724` sólo agrega columnas nullable y un CHECK; su `down` va junto con revertir el código.

### Medido

- Contra Postgres real: 13/13; romper la conversión da 5 rojos, factor 1 para la escalera 3, revertir sin la base 1,
  no distinguir el producto sin clave 1.
- Tras fusionar `main` con CANON.7.4c (2026-11-21): la prueba siembra la existencia en `kepler_ods.kdil`; 13/13, junto con
  `lotes-declarados` 49/49; declarar en la unidad capturada 5 rojos, retirar `fefo_qty` 2, retirar siempre `× factor` 2.
- Prueba de pantalla en local (2026-11-21, API y pantalla de la copia contra `:5442`, **antes** de fusionar CANON.7.4c): caja,
  pieza de escalera, kg parcial, sin presentaciones y sin clave dicen lo correcto al guardar y en la hoja impresa. No se
  repitió en pantalla después de la fusión.
- **Después, en prod (2026-12-18, sólo lectura):** 68 renglones con el código nuevo (6 sucursales, del 2026-11-23 al
  2026-12-09): 44 fecharon todo, 11 parcial, 10 sin existencia sin fecha, 3 por la unidad y 0 sin clave; 9 en una
  presentación con factor declararon 780 unidades base de 77 capturadas (antes, a lo más 77).
- Pantalla: la negativa (la frase «no hay existencia sin fecha» ya no sale si el motivo es el factor) da 3 rojos con el código viejo.

---

## ADR-126 — El catálogo de conceptos de Kepler se administra desde la Suite sin copiarlo (propuesto, 2026-11-22)

**Estado:** propuesto. La decisión de negocio está firmada (DS57, DS58 y DS59, Dirección General, 2026-11-22); falta que
Edgar ratifique el escritor y el cupo. Plan y medición: `FASE_PGP_ANEXO_SOLICITUD_DE_GASTO.md` §21 (`[PGP.122.16]`).

### Contexto

El catálogo de conceptos (`kdco`) vive en Kepler, una copia por servidor, y nadie lo cuida como uno solo. Medido el
2026-11-21 en los 9 servidores: 414 códigos, sólo 273 en los 9; 46 con otro nombre y 11 con otra cuenta entre
servidores; 113 filas sin cuenta; 26 nombres repetidos; 62 códigos sin uso en 12 meses. El concepto decide la cuenta del
renglón y, desde DS48 y DS52, también el formulario de «Pedir un gasto». Dirección General pidió traer su control a la
Suite (DS57): Contabilidad propone y Dirección General decide (DS58).

### Decisión

La Suite administra el catálogo **sin copiarlo** (regla principal: ningún importer, ninguna copia de tabla):

1. **Se lee de los 9 `kdco`** con una vista sobre `kepler_ods` (derive-no-copy): un renglón por código, con su nombre
   y su cuenta en cada servidor, y sus diferencias a la vista.
2. **Lo único propio de la Suite es la propuesta y la decisión**: una tabla de cambios (alta, cambio o baja de un
   concepto) con quién propone, quién decide, cuándo y por qué, con `tenant_id` y campos de auditoría.
3. **Un cambio aprobado se escribe en los 9 `kdco`** con un escritor de la Suite, como DS42 con `kdxd`: interruptor por
   servidor, reintentos y su lazo. El cambio se da por hecho cuando el ODS lo trae de vuelta de cada servidor.
4. **El tipo de egreso y la regla de activo no se guardan**: se derivan de la cuenta (DS52) y del importe por unidad
   (DS53).
5. **Dos claves de permiso** (ADR-054): proponer, para Contabilidad, y decidir, para Dirección General. Se reparten en
   prod antes de dar el módulo por entregado (regla 20).

### Consecuencias

- ➕ Un solo catálogo, el mismo en las 9 sucursales, con historial de quién cambió qué y por qué.
- ➕ Ninguna copia que se desincronice: lo que se ve es lo que Kepler tiene.
- ➖ Un escritor más sobre Kepler: necesita su permiso por servidor y su ensayo, como la X-A-15.
- ➖ Mientras el escritor no exista, lo aprobado se captura a mano en Kepler y la vista dice si ya llegó a cada servidor.
## ADR-127 — El pedido de sucursal lo decide la sucursal y la Suite lo ESCRIBE en Kepler como `U-D-40`; el pedido a proveedor sigue siendo requisición

**Fecha:** 2026-11-22 · **Estado:** aceptada por Edgar (PM) en las decisiones D1–D4 del 2026-11-22;
el **estado inicial** se reabrió con la medición y se cerró el mismo día en `AUTORIZADO` (punto 5) ·
**Contexto:** Fase AB §16 · anexo T de PQ (DT1–DT4) · **supersede ADR-100** en sus decisiones 1 y 2.

### El problema

El pedido sugerido de Autoabasto **no tiene a dónde llegar**. Medido en `pg-prod`, sólo lectura,
2026-11-22:

| Qué | Medido |
|---|---:|
| Requisiciones de traspaso (`source_type='branch'`) con folio de Kepler | **0 de 2,314**, toda la historia |
| Requisiciones creadas por un almacenista o un encargado de tienda | **0 de 3,211** |
| Eventos `enviar` en `commercial.autoabasto_huella` | **0** (6 borradores, ninguno con `enviado_at`) |
| Eventos `ajustar` de un usuario real | **0** (los 6 que hay son de la cuenta de prueba) |
| Interruptor `traspaso` en `commercial.kepler_push_switch` | **apagado en 9 de 9** (`compra`, `telemarketing`, `solicitud_gasto`, `comprobacion_gasto`: encendidos en 9 de 9) |

O sea: el pedido de Autoabasto no «muere como requisición» — **nunca llega a nacer**. Mientras
tanto la operación real ocurre entera dentro de Kepler: **4,213 pedidos `U-D-40` con
`c27='SUCURSAL'` en 90 días** (3,358 a sucursal, 841 a ruta), capturados a mano de 7 a 19 h,
mediana de 2 a 19 renglones, todos los días hábiles. El almacenista se conecta al Kepler de la
sucursal que lo surte y teclea ahí su pedido.

ADR-100 (2026-10-23) había puesto la decisión del traspaso en Compras. Un año de datos dice que esa
decisión **no llega al ERP**: lo que Compras aprueba en la Suite se recaptura a mano (hasta el
2026-11-03, entre 40 % y 65 % de los renglones en algunos días) o directamente no se ejecuta (desde
el 2026-11-04, ~1 % de coincidencia contra 5 % del placebo; anexo T §2.3).

### La decisión

1. **El pedido de sucursal lo decide la sucursal**, no Compras. Se deroga la decisión 1 de ADR-100
   («Compras decide el pedido de traspaso de cada sucursal») y su decisión 2 («la sucursal no arma
   el pedido de rutina»). Compras conserva el pedido a **proveedor** y ve los traspasos.
2. **Un renglón de otra sucursal y un renglón de proveedor son DOS documentos distintos**, como ya
   lo son en el ERP: el de sucursal sale como `U-D-40` escrito en el Kepler del **origen**, con el
   destino como pseudo-cliente `TI###`; el de proveedor sigue el camino de requisición → `X-A-30`.
   Un mismo pedido de pantalla puede producir los dos.
3. **El origen se propone, no se impone** (D2). La Suite sugiere el almacén principal de la red
   (`warehouses.source_warehouse_id`) y el usuario puede cambiarlo antes de enviar. Lo respalda la
   operación: las 8 sucursales destino tienen un segundo origen real, y el almacén principal se
   queda corto en **27.7 % (Morelia Madero) a 58.6 % (8 Esquinas)** de los pedidos de 90 días.
   Queda derogada la cláusula de ADR-100 que rechazaba que la sucursal eligiera de dónde sale la
   mercancía. El origen elegible excluye las camionetas (`warehouses.kind='truck'`) y el propio
   destino.
4. **La existencia del origen es un dato, nunca una compuerta.** Medido: el CEDIS tiene existencia
   en **349 SKU** contra 3,006–3,363 de las demás sucursales porque es cruce, no bodega — surtió
   1,123 SKU distintos en 30 días y sólo 273 (24.3 %) tienen existencia hoy. Una compuerta por
   existencia bloquearía el 75.7 % de lo que el CEDIS sí surte.
5. **El documento nace `AUTORIZADO`.** D1 pidió `CREADO` para que el origen revisara antes de
   surtir; la medición mostró que **ese paso no existe en este carril de Kepler**: **0 de 5,621**
   pedidos `U-D-40` con `c27='SUCURSAL'` de 365 días están en `CREADO` (los 818 del año son todos
   `TELEMARK`, que sí tiene autorización), y el menú del ERP va de «Alta de pedido» directo a
   «Estatus Surtido» — lo recorrió el PM a mano el 2026-11-22, de punta a punta (anexo T §8). Un
   documento que naciera `CREADO` quedaría antes del primer paso del flujo y ninguna pantalla
   medida lo movería de ahí. **Cerrada el 2026-11-22 por Edgar: «AUTORIZADO, seguimos el modelo de
   Kepler».**

   Lo que D1 quería **no se pierde, cambia de lugar**: la revisión del origen vive en el **borrador
   de Autoabasto**, y «Enviar» es el acto que lo convierte en documento. Y el mecanismo construido
   para sostener la duda se queda como **puerta**: el estado viaja en la entrada y el sink rechaza
   —antes de abrir la conexión— cualquiera que el tipo no declare, hoy sólo `AUTORIZADO`. Escribir
   un `c11` inventado no falla; deja el documento fuera de todos los filtros.

### Lo que NO cambia

- El pedido a proveedor, su aprobación y su `X-A-30`.
- Los pedidos de **carga de ruta** (destinos `RD 5xx` y `RUTA 2x`, 841 en 90 días): no son abasto
  entre sucursales y no entran por este camino.
- La valuación, el redondeo y el motor de cantidad (ADR-055, AB.40): cambiar el origen **no**
  recalcula cantidad ni costo (medido: 0.03 % de diferencia de factor entre almacenes, 0 en costo).

### Riesgos medidos

- **Doble pedido.** El anti-duplicado de Autoabasto lee el ODS, y el ODS **no es inmediato** (el
  último empuje de `kdm1` medido llevaba 288 min). El folio tiene que guardarse en la fila propia
  (`commercial.autoabasto_pedidos`) en el acto, no esperarse del espejo.
- **Cancelado que se pinta como vivo.** Autoabasto mira `c43` sólo del lado del embarque: un pedido
  cancelado en Kepler sigue apareciendo en «Lo que te va a llegar» (de 111 documentos que pintaría
  para Morelia Madero, **82 están cancelados**). Se corrige con `ESTATUS_VIGENTE_SQL` (PQ.137).
- **La plantilla.** El sink clona un documento molde del servidor origen; las dos candidatas que el
  repo arrastra para la 08 (`1/0000847` y `0000028`) están **canceladas y con 0 renglones**, y el
  adapter aborta si el molde no tiene de qué copiar. La plantilla se valida **antes de cada
  escritura**, no una vez al configurarla.
- **El grano.** El motor propondría para Morelia Madero **1,244 renglones / $1.41 M de un golpe**
  contra una mediana real de **7 renglones / $18,423**. Se envía lo que el almacenista marcó,
  parcial y varias veces al día — no el pedido entero.

### Medido para esta decisión

Red real contra red configurada (90 días, `kepler_ods.kdm1`): coinciden en las 8 parejas
principales (01←00, 02←01, 03←01, 04←01, 05←06, 06←00, 07←08, 08←00). Pareja del piloto 08→07:
387 pedidos en 90 días, 263 vivos, $4.84 M; 242 de 263 llegan a embarque y los 242 se reciben
(1 día a embarque, 2 a recepción, p90 5).

## ADR-128 — El acuerdo con el proveedor es la novena fuente del contrato único de tareas (`[OR.4]`), no una tabla de tareas nueva

**Fecha:** 2026-11-26 · **Estado:** ✅ aceptado · **Fase:** PQ (anexo C, `[PQ.3.10]`) · **Extiende:** ADR-056 (un primitivo
vive en `libs/`), ADR-081 (el ticket ES la tarea) · **Decisiones de negocio:** DC43–DC46 de Francisco, 2026-11-26
([anexo C](FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md) §10.20) · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

Una reunión con el proveedor (Citas, `[PQ.3.8]`) termina en compromisos: área, responsable, fecha y cierre con nota
(§9.3). Tienen que aparecerle a su responsable en «Mi trabajo». El contrato único de tareas (`libs/contracts/src/work/
task.contract.ts`) prohíbe una tabla genérica de tareas más: el reparto de trabajo ya se había construido cuatro veces, y
hoy hay **ocho fuentes** declaradas. Las últimas tres (la Mesa, DP, MDT) entraron declarando su propia tabla como fuente.

### Decisión

1. **`commercial.supplier_agreements` es dato propio del acuerdo y, a la vez, la tarea de su responsable.** Se declara
   como novena entrada de `FUENTES_TAREA`, con su adaptador en `ADAPTADORES` y su fila en `FUENTES_VISIBLES` de «Mi
   trabajo», que lleva a Proveedores › Acuerdos con las llaves de Citas (DC44).
2. **Guarda el canónico, no un dialecto:** `status` ∈ `pending` · `in_progress` · `done` · `cancelled` (el adaptador mapea
   cada valor a sí mismo); `assigned_to`, `assigned_by` (uuid) y `assigned_at`; `due_date`; `closed_at`, `closed_by` y
   `closing_note`, completos o vacíos según el estado (CHECK). Es la primera fuente con las cuatro puntas del ciclo
   desde su origen: asignar, vencer, cerrar y explicar.
3. **Siempre tiene dueño en la Suite.** El acuerdo que le toca al proveedor (`area = 'supplier'`) lleva como responsable
   a quien organizó la reunión (DC43) y el nombre de la persona del proveedor en `supplier_contact`. Ningún acuerdo es
   «cola sin dueño».
4. **Cuelga de su reunión** (`meeting_id` obligatorio, llave compuesta con el tenant; DC45). El proveedor se deriva de la
   reunión, no se copia.

**Se rechaza:** (a) meter los acuerdos en una de las fuentes existentes: ninguna es de Compras con el proveedor, y la
más parecida (`commercial.supervisor_tasks`) no guarda quién cerró ni con qué nota; (b) una tabla `tasks` genérica, que es
justo lo que `[OR.4]` prohíbe; (c) un acuerdo del proveedor sin responsable interno, porque no le aparecería a nadie.

### Consecuencias

- La novena fuente cuenta en «Mi trabajo» desde su primera fila; la prueba de contexto (`test-newdb-me-context.js`)
  tiene que verla registrada.
- ⚠️ La reunión siguiente abre con los pendientes del proveedor: es una lectura por `meeting_id` → proveedor, no una
  copia del proveedor en el acuerdo.
- 🔄 Reversible: la tabla es nueva; su `down` la quita sólo si está vacía.

### Medido

- 2026-11-26: Citas tiene **0 reuniones** en prod (salió ese día; sus llaves llegaron a 18 personas en 8 roles). Acuerdos
  se construye antes de que haya uso real de Citas: la primera medición de uso es la de Citas.

## ADR-129 — La Suite convierte en Kepler el ticket de contado que ninguna factura cubrió: una factura no fiscal (`UD1201`) por ticket, clonada del ticket, con su fecha y su póliza

**Fecha:** 2026-12-01 · **Estado:** ✅ Aceptado (2026-12-09) — D1, D2, D3 y D5 elegidas por Francisco el 2026-12-01 y ratificadas
por Edgar el 2026-12-09, junto con la enmienda `[CSU.45]` (la espera de 3 días pasa a 0: manda el corte cerrado) · **Fase:** CSU (anexo TF, `[CSU.35]`–`[CSU.42]`, plan en
[`FASE_CSU_ANEXO_TICKETS_SIN_FACTURA`](FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md)) · **Extiende:** ADR-092 y
ADR-120 (un documento más, y el primero que la Suite escribe en el universo de clientes con póliza propia) ·
**Hereda:** ADR-056 · ADR-040 · ADR-059 · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

Un ticket de mostrador (`U-D-10`) no lleva póliza: la venta entra a la contabilidad de Kepler cuando se factura,
normalmente en la global del día (`U-D-6`). Cuando la global de un día no sale, o se cancela y no se reemite, sus
tickets quedan sin factura. Medido el 2026-12-01: **2,332 tickets convertibles por $513,458.21**, 2,317 de ellos en
tres días de la 03 cuyas globales se cancelaron (13-mar, 25 y 26-abr). Hoy se convierten a mano en Kepler (Alta de
factura directa → «Docto previo»), uno por uno, a 1–5 por minuto: 8–39 horas de captura.

ADR-092 y ADR-120 dijeron que cada documento que la Suite escriba en Kepler es una decisión explícita. Ésta es la de la
factura no fiscal de contado. Lo nuevo frente a los anteriores: este documento **modifica otro documento** (cierra el
ticket) y lleva **póliza con acumulados** en el mes del ticket.

### Decisión (usuario: D1, D2, D3 y D5 de Francisco; medición y propuesta de Claude)

1. **Factura no fiscal, nunca global** (D1). El ingreso se concilia contra Caja General; la Suite no timbra.
2. **La fecha es la del ticket** (D2). Medido: Kepler acepta la fecha de marzo (`UD1201-0000437`), escribe la póliza
   en la tabla de ese mes (`kdc22603`, número 272) y suma a los acumulados de ese mes. Consecuencia que se declara:
   la Suite escribe pólizas en meses pasados, y Contabilidad recibe la lista por mes (`[CSU.41]`).
3. **Una factura por ticket, clonada del ticket** (ADR-092 regla 1). La huella se midió con fotos antes/después de 3
   conversiones y 1 baja hechas en Kepler: 171 columnas de la cabecera iguales al ticket y 30 que cambian siempre igual;
   58 columnas del renglón iguales en 4,196 de 4,196. Por ticket y no por día porque la baja es por documento: 41 de las
   46 bajas de la red fueron para darle CFDI a un cliente.
4. **El testigo es la factura viva que apunta al renglón, no lo que el ticket dice de sí mismo.** Es el mismo criterio
   con que «Documentos previos» de Kepler ofrece un ticket (17 de 17 visibles sin factura, 6 de 6 ocultos con factura,
   probado con capturas de Francisco). Ni el saldo, ni el estado, ni `kdm2.c24` sirven: 1,560 tickets `N` con saldo
   completo ($503,782.14) ya están en una global viva, y de ellos 1,373 tienen `c24` pendiente — clasificar por `c24`
   los habría facturado dos veces. Se convierte sólo el ticket que ninguna factura viva apunta, que cuadra y que tiene
   más de 3 días (la global se captura a lo más 2 días después, en 1,816 de 1,816 de 2026).
   **Enmienda `[CSU.45]` (Francisco, 2026-12-07: *«el limitante ahora tiene que ser que estén en un corte»*):** la espera
   de 3 días se retira. El ticket del día se convierte en cuanto su corte de caja está cerrado en Kepler (`[CSU.44]`:
   efectivo por todo el importe y una sola sesión cerrada con su `UD2301`). Consecuencia: el ticket convertido antes de
   la global del día sale de ella (la global no ofrece un ticket que una factura viva cubre) y su venta queda en la
   `UD1201` no fiscal. Abierto: la carrera con una global que alguien está capturando (anexo TF §8e). Falta que Edgar la
   ratifique con el resto del ADR.
5. **Se escribe lo mismo que Kepler, en una transacción por ticket:** el folio de `sqliov` (`reservarFolioKepler`), la
   cabecera y los renglones nuevos, el cierre del ticket (`c42` → 0, `c43` → `F`, `kdm2.c24` → 0), la póliza `D` del mes
   (`115` / `401-001` / `205-001` / `205-002`, número MAX+1 del mes y tipo) y los acumulados de `kdc126` con su mayor.
   Con los primitivos de `libs/finance/src/lib/shared/kepler-contable.ts`, sin un escritor de pólizas propio (ADR-056).
6. **Sin carrera con una persona en Kepler:** el `UPDATE` del ticket repite en el `WHERE` el estado, el saldo y `c24`
   leídos; si no afecta lo esperado, la transacción se deshace. El folio choca en la llave si dos capturan a la vez.
7. **Kepler la tiene que poder dar de baja.** La baja de Kepler borra los renglones y la póliza, resta de `kdc126` y
   regresa el ticket a `A`. Antes de abrir el lote, un canario (`[CSU.40]`) escribe una factura, Kepler la da de baja y
   la foto de después debe ser la de antes. *«Un documento que no se puede cancelar es peor que uno que no se puede
   crear»* (ADR-092).
8. **Los importes los copia del ticket** (D5, Francisco, 2026-12-01: *«d5 copia los importes»*). El recálculo de Kepler
   no está descifrado (la mejor regla probada acierta IVA e IEPS a la vez en el 58 % de 8,742 facturas). Se declara: la
   factura de la Suite puede diferir por centavos de la que habría hecho Kepler, y es igual a lo que se cobró.
9. **Candados, todos abiertos para escribir** (como ADR-120 regla 6): `KEPLER_PUSH_URL_NN`, el renglón
   `factura_no_fiscal` de `commercial.kepler_push_switch` con tope diario, una clave de permiso propia repartida, y los
   `GRANT` por servidor. Antes de escribir, el escritor lee `kdmm` y no escribe si el catálogo de la `U-D-12` difiere
   de lo medido (como `kdue`, que dejó de escribirse en octubre). El lote va en una cola, no en una petición HTTP
   (ADR-092 regla 6). Construido en `[CSU.41]`: la clave es `FINANCE_CORTES_CONVERTIR` (sin repartir: D7); la cola es la
   bitácora `finance.ticket_invoice_kepler_writes` (confirmar encola, la pasada del worker reclama y escribe, sin reloj);
   el interruptor nace sólo para la 03, apagado y con tope 1 al día (el primer día encendido es el canario).

### Rechazado

- **Una factura por día** con «Partidas previas»: obliga a cancelar el día para darle CFDI a un cliente.
- **Facturar por el saldo del ticket o por `c24`**: facturaría dos veces lo que ya está en una global
  ($503,782.14 en 1,560 tickets).
- **Recalcular los impuestos con una regla del 58 %**: es inventar un importe que se ve perfecto.
- **Arreglar el saldo fantasma desde la Suite**: es otro documento, de Kepler, y no lo pidió nadie. Se reporta.

### Abierto

- **Lo que Kepler escribe fuera del ODS** (bitácoras u otras tablas no replicadas): NO MEDIDO hasta el canario.
- ~~**`kdm2.c50`** sin descifrar~~ — **descifrado el 2026-12-02 (`[CSU.36]`)**: es el costo estándar de la ficha de la
  sucursal (`kdii.c77`, unidad base) vigente al escribir — con el ticket del mismo día, el `c63` que el POS congeló en él
  (29,186 de 29,291 en la red desde el 1-oct); las del 2-dic, 156 de 156. El escritor lo lee del Kepler vivo; un producto
  sin costo estándar (vacío, cero o sin ficha) rechaza el ticket con su causa.
- **La cuenta de ventas de la póliza** no sale del catálogo `kdmm` (`401-001` en las 9 sucursales): con vendedor de ruta
  vecinal Kepler usa casi siempre `401-004`. No está descifrada; la Suite escribe `401-001` sólo donde lo medido es el
  100 % (la 03: 80 de 80), y el interruptor por sucursal cierra las demás (`[CSU.38]`).
- **El saldo fantasma** de 1,560 tickets ya facturados: si se corrige en Kepler, lo deciden Edgar y Contabilidad.

## ADR-130 — «Descuento al pago» es una decisión de costo del renglón, no una tabla: lo declarado es su factor, y explica los demás renglones y la factura del proveedor

**Fecha:** 2026-12-01 · **Estado:** ✅ Aceptado (2026-12-09) — pedido por Francisco el 2026-12-01, ratificado por Edgar el 2026-12-09 ·
**Ítem:** `[RE.93]` · **Extiende:** `[PQ.157]` (decisión de costo por renglón) y R-v1 del expediente (`E1_cuadre`) ·
**Hereda:** ADR-056 · regla 2 (no copiar tablas) · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

Algunos proveedores facturan a PRECIO DE LISTA y descuentan al pagar (pronto pago y comercial). La OC va a lista y
Kepler aplica el costo neto, así que «Costo contra la OC» marca cada renglón «baja» y el expediente dice que el
documento «cobra de MÁS» y pide «cobrar nota de crédito». Medido el 2026-12-01: Compras escribió 8 veces a mano el
mismo motivo («descuentos tomados al pagar: 3 % pronto pago, 2 % comercial») y lo guardó como «Aceptar el costo», que
afirma lo contrario (la OC siguiente nacería con el neto). En ese proveedor, 105 de 115 renglones que bajaban lo hacían
exactamente 0.97 × 0.98 = 0.9506, y 51 de 139 facturas cuadraban al peso con factura × 0.9506.

`commercial.supplier_discount_policy` ya guarda una tasa de pronto pago por proveedor, pero es otra cosa (la condición
para pagar a tiempo, observada en los pagos o pactada) y la leen Negociación y Rentabilidad: reescribirla cambiaría
números de otras pantallas.

### Decisión

1. **Cuarta decisión de costo, `payment_discount`**, sólo sobre un renglón que BAJA contra su OC (CHECK nuevo). La OC
   no cambia.
2. **Lo declarado es el factor de esa foto** (`applied_price ÷ oc_price`), no un número tecleado ni una fila en otra
   tabla: se deriva de las decisiones vivas (`descuentosDeclarados`). Retirarlo = cambiar esa decisión (nada se borra).
3. **Se valida solo:** un renglón del mismo proveedor que baja ese factor (± 0.0005, medido) queda explicado en ésta y
   en las próximas aplicaciones y no se cuenta «por decidir»; un documento MAYOR que × el factor da lo de Kepler
   cuadra en `E1_cuadre` con la tolerancia R-v1 y deja de pedir «cobrar nota de crédito». Una nota de crédito que
   relaciona la factura va primero: es un documento.
4. **Se menciona:** el panel dice que el proveedor descuenta al pagar, con las palabras y el usuario de quien lo
   declaró.
5. **Una sola regla**, en `libs/contracts/src/http/application-cost.contract.ts`, para la API de costo, el expediente
   (`libs/finance`, que repite la consulta porque no importa `libs/commercial`) y la pantalla.

### Consecuencias

- Al soltar no cambia ningún número (0 decisiones `payment_discount` en prod); cambian cuando alguien lo declare.
- Las 8 decisiones «aceptar» que ya mencionan el descuento no se reescriben: decisiones humanas (regla 5).
- **No se resuelve aquí:** la relación con `supplier_discount_policy` y con el pronto pago que Finanzas toma al pagar
  (`kdxd`/`c84`). Si Edgar quiere que lo declarado aquí alimente la condición del proveedor, es otra decisión.

---

## ADR-131 — La lectura del papel no es árbitro: el CFDI timbrado manda aunque la liga sea sugerida, y un total que no cuadra se relee a ciegas con un modelo más capaz

**Fecha:** 2026-12-02 · **Estado:** ✅ Aceptado (2026-12-09) — pedido por Francisco el 2026-12-02, ratificado por Edgar el 2026-12-09 ·
**Ítems:** `[RE.94]` `[RE.95]` · **Extiende:** `[RE.35.6]` (el CFDI que cuadra manda sobre el OCR) y `[AT.1]` (relectura
desde el archivo guardado) · **Hereda:** ADR-056 · ADR-085 (el papel identifica, el CFDI informa) · `[GX.32]` (la visión no
firma validaciones) · **Mide:** prod, sid `7688376744939610156`, sólo lectura

### Contexto

La entrada 00/0010370 (Mondelez) mostró arriba «El documento cobra de MÁS $5,338,904.57» mientras el expediente, abajo,
decía «Total contra la entrada · Coincide» con el CFDI timbrado. La factura venía escaneada de lado y la primera lectura
(Claude Haiku 4.5, al subir el papel) inventó total, UUID (una escalera hexadecimal), RFC y folio. El banner sólo le cedía
al CFDI con liga EXACTA; la liga quedó sugerida (nombre + importe) porque el RFC de Kepler no es el del emisor y el UUID
leído no existía. Medido en 60 días: 398 evidencias con el total leído fuera de tolerancia contra Kepler; en 109 hay un CFDI
del monto de Kepler (el papel se leyó mal), en 139 el CFDI le da la razón al papel, 135 sin CFDI que decida. De 672 UUID
leídos, 356 no existen en `fiscal.cfdis` y dos son escaleras inventadas.

### Decisión

1. **El CFDI timbrado manda sobre la lectura también con liga sugerida** (`cfdiQueCuadra`). El banner queda en ÁMBAR y
   dice «El total cuadra con el CFDI sugerido»: lo pendiente es la identidad (confirmar la liga, ya lo pide el
   expediente), no el dinero. La cifra leída no se esconde: queda «en duda» junto a Kepler.
2. **Un total leído que no cuadra con Kepler se relee solo**, con un modelo más capaz (Opus 5.5, effort medio), **a
   ciegas**: ni el monto de Kepler ni un valor de ejemplo viajan en el prompt (RE.58 midió que el modelo copia los
   ejemplos). El modelo copia lo impreso; el código convierte importes y fechas.
3. **Sólo se corrige la lectura guardada cuando la segunda coincide con Kepler** (`corrige`) y su total sale de la hoja
   DEL PROVEEDOR (nunca de nuestra orden de entrada o vale, que repiten lo capturado). La primera queda en
   `ocr_raw.primera_lectura` como procedencia. Si repite a la primera (`confirma`), la diferencia es del papel y el rojo
   se queda; si no coincide con ninguna (`difiere`) o no encuentra el total (`sin_total`), el panel dice «verificar a
   ojo» en ámbar en vez de «cobra de más».
4. **El modelo no valida ni rechaza nada** (GX.32): sólo produce una lectura. Una evidencia que una persona ya decidió
   no se toca (sólo `status = 'recibido'`).
5. **Un UUID en escalera no es llave** (`uuidDeRelleno`, 6 caracteres consecutivos; probabilidad en uno real ≈ 3/100,000).
6. **Encendida por defecto**, a diferencia de NP.7 y ALC.4: no sale ningún dato nuevo (el mismo papel ya se manda al mismo
   proveedor en la primera lectura). Lo que cuesta es dinero: tope de 60 lecturas al día (~$0.10 cada una, estimado; el
   rezago de 398 se drena en ~8 días) y `RE_SEGUNDA_LECTURA=apagada` la apaga. Corre en el worker cada 15 min con latido
   `facturas_segunda_lectura`.

### Consecuencias

- Al soltar, la pasada empieza a drenar el rezago: «No cuadra el importe» baja en lo que la segunda lectura corrija, y las
  que confirma siguen en rojo con su testigo. Cuántas de las 398 corrige es la medición pendiente (no se pudo ejercer el
  modelo en local: sin llave ni bucket).
- Sin fallback server-side ante un `refusal` (el transporte compartido no manda encabezados beta): un rechazo se anota
  `rechazada` y la persona verifica a ojo.
- **No se resuelve aquí:** que la primera lectura misma pase a un modelo más capaz (4× el precio por token de Haiku 4.5,
  más su razonamiento, en CADA papel subido),
  ni releer las que el OCR no leyó (161 en 60 días): hoy sólo se relee lo que contradice a Kepler.

---

## ADR-132 — La Suite escribe en Kepler el ticket del pedido de preventa ya revisado y su factura no fiscal, con un botón de la cajera

**Fecha:** 2026-12-05 · **Estado:** ✅ aprobado para construir y probar — Edgar (verbal, 2026-12-05; lo comunicó
Francisco: *«avanzar todo y pruebas para que él sólo haga la última configuración de escritura en Kepler»*). D1–D4, D16
y D17 elegidas por Francisco el mismo día. **El encendido es de Edgar**: los permisos en el servidor, la variable y el
interruptor por sucursal ·
**Fase:** MCP, anexo TK (`[MCP.40]`, plan en
[`FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER`](FASES/FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md)) · **Enmienda:** ADR-089 y
la D1 de FASE_MCP («Kepler lo cobra; la Suite no escribe en Kepler») · **Extiende:** ADR-092, ADR-113 y ADR-129 ·
**Hereda:** ADR-054 · ADR-056 · ADR-059 · **Mide:** prod, sólo lectura

### Contexto

En la preventa vecinal de Padre Hidalgo la cajera revisa el pedido en la Suite y después lo **vuelve a capturar** en la
caja 4 de Kepler: un ticket (`U-D-10`) y la factura que lo documenta a nombre del cliente y lo saca de la factura global
del día, no fiscal (`U-D-12`) o fiscal (`U-D-5`). El dinero no se cobra contra esa factura: entra por el corte de la caja
(`U-D-23`), que otra persona deposita 1 a 5 días después. Medido el 2026-12-05:

- de las 7 pruebas del día, **3 no cuadran** con el pedido revisado; una siguió el orden correcto y aun así el ticket
  salió con 5 paquetes en vez de 1 (**+$283.50**);
- de los **25** pedidos de preventa ligados alguna vez a un ticket, **18 no cuadran** ($2,876.60), y los 18 pedidos de la
  ruta 1V001 del 3 y 4 de diciembre **no tienen ticket ligado**;
- de **407** tickets de la ruta 1V001 en 30 días, **405** terminan en factura (366 no fiscal, 39 fiscal);
- ninguna factura nace sin ticket (2,849 de 2,849 `U-D-12` en la red en 30 días).

### Decisión

1. **Un botón de la cajera** («Cobrar en Kepler»), al terminar la revisión, con la vista previa del ticket. **No** se
   escribe solo al terminar el checado (D2).
2. **La Suite escribe, en una transacción en el servidor de la sucursal, el ticket y su factura no fiscal** (D1): folio de
   la caja (`sqliov`), `kdm1` y `kdm2` del ticket, su salida de inventario (`kdij`, `kdil`, `kdik`), y la factura como en
   ADR-129 (`kdm1`, `kdm2`, ticket a `F`, póliza `kdc2AAMM`, `kdc126`). Todo o nada.
3. **Si el cliente pide factura fiscal**, la Suite escribe sólo el ticket y la fiscal se hace en Kepler (D4): el timbrado
   no es de la Suite.
4. **Manda el precio del pedido** (D3), en su presentación y cantidad; los renglones a granel llevan el peso real.
5. **Se copia un ticket de la propia caja** como plantilla y se pisan sólo las columnas que la medición dice que cambian
   (25 de 200 en `kdm1`, 24 de 70 en `kdm2`, sobre 754 tickets).
6. **La marca de la Suite** va en `kdm1.c24` (el folio `PD-`) y `c67` = `SUITE`; antes de escribir se busca un ticket vivo
   con esa marca y, si existe, se liga en vez de escribir otro. La liga pedido ↔ ticket nace con la escritura.
7. **Cuenta de ventas de la póliza:** la de la última factura no fiscal del mismo cliente en esa sucursal; sin historia,
   `401-004` en la 01; con dos cuentas en su historia, no se escribe.
8. **Candados**, todos abiertos para escribir: `KEPLER_TICKET_PREVENTA_ESCRITURA=encendida` · `KEPLER_PUSH_URL_NN` · el
   renglón `ticket_preventa` de `commercial.kepler_push_switch` con su tope · la clave `PREVENTA_COBRAR_EN_KEPLER` · los
   permisos en el servidor. Arranca en la 01, caja 4, rutas 1V001 y 1V002.

**Se rechaza:**
- (a) **sólo el ticket**: deja a mano la factura (405 de 407 tickets la llevan) y, sin ella, el ticket cae en la factura
  global del día (en la 01, 16,722 de 16,796 tickets sin convertir);
- (b) **sólo la factura**: Kepler no la hace sin ticket (2,849 de 2,849), y el ticket es el que descarga el inventario;
- (c) **escribir un pedido `U-D-40` para que la caja lo jale**: no está medido que la caja de Kepler pueda jalar un
  pedido, y la cajera seguiría capturando;
- (d) **escribir solo al terminar el checado**: la cajera tiene que confirmar el peso real y si el cliente quiere factura
  fiscal, y un ticket en Kepler no se borra desde la Suite.

### Consecuencias

- ⚠️ **El folio de la caja 4 lo comparte la caja viva** (`KFUD1004.01`). Se reserva con candado y la llave primaria rebota
  al segundo en llegar; si el canario muestra choques, una caja propia de la Suite la configura Sistemas en Kepler.
- ⚠️ **No medido:** lo que Kepler escribe en tablas que no se replican al ODS, y cómo entra el ticket al corte. Se mide en
  el servidor de la 01 **antes** del primer ticket (MCP.40.0.2/0.3).
- ⚠️ Con D3 se cobra lo que dice el pedido aunque la cantidad complete una presentación más barata (15 kg sueltos contra 1
  bulto): la vista previa avisa y no lo cambia sola.
- **Abrir la caja y el corte siguen en Kepler** (D16 del anexo, Francisco 2026-12-05): el ticket sólo necesita una
  apertura abierta, y el corte ya suma solo los tickets de su apertura. Sin caja abierta, la Suite no escribe y lo dice.
- **El dinero de la ruta lo controla la Suite** (D17, Francisco 2026-12-05) con la liquidación contra la guía de carga
  (MCP.7), que dice qué debe decir el corte de Kepler.
- ⚠️ **Hallazgo que hereda:** las facturas de la ruta nunca se saldan (desde octubre, en la 01: 1,573 no fiscales por
  $1,303,018.23 y 95 fiscales por $114,466.00, sin ningún cobro aplicado), porque el cobro va contra el corte. La factura
  de la Suite nace igual que la de Kepler; si debe nacer saldada lo deciden Contabilidad y Edgar.
- 🔄 Reversible: el interruptor por sucursal apaga la escritura sin desplegar; lo escrito se cancela en Kepler como hoy.

## ADR-133 — Lo que el CI sella se suelta solo a producción

**Fecha:** 2026-12-08 · **Estado:** ✅ decidido por Edgar (*«que las nuevas versiones se manden a prod lo más pronto
posible»*, y «hagamos uno y dos» sobre la propuesta medida) · **Item:** `[OPS.CD.1]` · **Enmienda:** `[CD.20]`
(2026-10-07, `prod-release` lo mueve una persona con `ops/prod/soltar.sh`) · **Mide:** GitHub Actions y la bitácora del
vigía en `md`, sólo lectura

### Contexto

Desde `[CD.20]` hay dos marcadores: `ci-green` (el CI lo aprobó, lo mueve el job `sellar`) y `prod-release` (lo
queremos afuera, lo movía una persona). El portón manual nació porque cada merge salía solo: 14 despliegues en un día.

Medido sobre las 23 versiones del 7 y 8 de diciembre, del push a prod pasaban ~17 min de mediana: 5 hasta el sello,
**7 hasta que alguien soltaba (máximo 52)** y 5 de despliegue. De noche, la espera podía ser de horas. El portón ya no
filtraba nada: se soltaban ~20 versiones al día, casi todas en minutos. Sólo agregaba espera y el riesgo de que nadie
soltara (el 2026-10-21 prod pasó 23 h sin actualizarse con dos tramos sellados).

### Decisión

El job `sellar`, después de mover `ci-green`, mueve `prod-release` al mismo commit:

- **Sólo avanza.** Pregunta primero a `compare/prod-release...<sha>` y actualiza con `force: false`. Si un CI viejo
  termina después de uno nuevo, `prod-release` ya va adelante y no se toca.
- **Se apaga** con la variable del repositorio `SOLTAR_AUTOMATICO=apagado`. Es obligatorio apagarlo antes de regresar
  prod con `soltar.sh --volver <sha>`: si no, el siguiente sello deshace el regreso.
- **Lo demás no cambia:** el vigía de `md` vuelve a verificar `ci-green`, frena si el código necesita una migración
  que no está aplicada, y el único testigo de que algo llegó sigue siendo `/api/health`.

### Consecuencias

- ✅ Quita la espera humana entre sellar y soltar (7 min de mediana, colas de 38 y 52 min, noches enteras).
- ⚠️ Ya nadie decide «esto todavía no sale». Lo que no deba salir no se empuja a `main`, o se apaga
  `SOLTAR_AUTOMATICO` antes de empujarlo.
- ⚠️ La migración se aplica en cuanto se empuja: si llega después del sello, el vigía espera y reintenta cada 120 s.
- 🔄 Reversible sin desplegar: `gh variable set SOLTAR_AUTOMATICO --body apagado` vuelve al portón manual.

## ADR-134 — Las leyes como núcleo, y la estructura que se ejecuta en lugar de la que se escribe

**Fecha:** 2026-12-09 · **Estado:** ✅ decidido por Edgar (*«sí, firmo D1 a D5, arranca la rebanada 1»*) ·
**Items:** `[MET.PRECEDENTE.11]` a `[MET.PRECEDENTE.17]` · **Reemplaza:** las 26 reglas de `CLAUDE.md` (del
2026-10-14 al 2026-12-09) y la regla de capas «una fase no sube de capa» del método (2026-10-14)

### Contexto

El primer inventario 13+13 real (2026-12-08) tuvo 26 errores, y casi todos estaban escritos días antes: las reglas
existían como texto y nada las hacía cumplir. El 9-dic, la batería del inventario contra base real llevaba dos días
roja sin que nadie la leyera, porque no frenaba el sello. `CLAUDE.md` tenía 278 líneas y 54 KB.

Dos investigaciones (8 y 9 de diciembre) revisaron cómo trabajan los equipos que construyen software empresarial
con agentes. Lo que encontraron medido: más contexto empeora al agente; una regla en Markdown funciona como consejo y
lo que frena es un candado; cuando un modelo Claude hace trampa con las pruebas, casi siempre es editándolas; con IA
el lote crece y la estabilidad baja; las pruebas de propiedades y de mutación son las que más defectos encuentran.
Lo que no tiene estudio controlado: las especificaciones largas, las rebanadas verticales y el tamaño de archivo.
También se midió que 72 vistas leen tablas con RLS como superusuario.

### Decisión

- **D1.** El núcleo de `CLAUDE.md` son **16 leyes** por capa (dato, dominio, escritura e integración, estructura,
  interfaz, proceso y verificación), cada una con su cifra y su candado. Las reglas 1 a 9 quedan como «Nunca» con el
  mismo número, más dos nuevas (la veda y no intervenir por fuera del sistema); las 10 a 26 se funden en las leyes.
- **D2.** `CLAUDE.md` queda en menos de 200 líneas. La tabla de fases se muda, entre marcadores, a
  `00_ROADMAP_FASES_DETALLE.md`, y los scripts del PM la leen con una sola pieza (`fases.js`). Diseño y entorno pasan
  a reglas por carpeta (`.claude/rules/`). Las reglas viejas quedan íntegras en `HISTORIA_DE_LAS_REGLAS.md`.
- **D3.** Cada rebanada recorre las capas de C0 a C4 antes de abrir la siguiente. Se agrega la capa C4, proceso: lo
  usó su papel, en su equipo y con datos reales. Es un experimento, que se revisa el 2027-01-08.
- **D4.** En la sesión que implementa, push y editar una prueba que ya existe piden confirmación, sin bloquear.
- **D5.** La batería contra base real entra al sello y cuenta los casos que corrieron, después de leer cada rojo de
  hoy y arreglarlo o declararlo deuda con nombre.

### Consecuencias

- ✅ Cada sesión carga 18 KB en vez de 54 KB, y lo de una carpeta se carga sólo al tocarla.
- ✅ Una ley sin candado lo dice (⬜), y su candado queda como item con nombre: `[MET.PRECEDENTE.12]` a `[.16]`.
- ⚠️ Una regla por carpeta no se carga si la sesión nunca abre esa carpeta: lo que vale en todas partes (prod es
  `md`, el `.env` apunta a prod viva) se queda en la raíz.
- ⚠️ Las fases y los documentos viejos que dicen «el roadmap de `CLAUDE.md`» quedan con esa frase. Se leen con la
  nota de `CLAUDE.md` y la tabla de equivalencias de la historia.
- ⚠️ D5 congela el despliegue mientras la batería esté roja. Por eso va después de leer cada rojo, no antes.
- ✅ D5 aplicada el 2026-12-09 (`[MET.PRECEDENTE.13]`): `sellar` necesita `pruebas-inventario`, y `check-sello-exige.js`
  lo verifica dentro de `build`. La salida para un rojo que no se arregla al momento es declararlo en la deuda, con
  su motivo y quién lo saca; esa edición pide confirmación (D4).
- ⚠️ Con el cancelado de `[OPS.CI.10]`, un commit cuya corrida se cancela lo cubre el sello del siguiente. Medido
  sobre los 120 pushes del 7 al 9-dic, la peor espera para quedar sellado habría sido de 27 a 36 min; nunca horas.
- 🔄 Reversible: el `CLAUDE.md` anterior se lee entero en la historia de git, y los scripts del PM siguen leyendo un
  `CLAUDE.md` viejo si la tabla no está entre marcadores.

---

## ADR-135 — La caja de mostrador es local primero: la caja y la central son el libro del ticket, y Kepler recibe una copia

**Fecha:** 2026-12-12 · **Estado:** ✅ DA–DE firmadas por Edgar (*«sí, firmo como recomiendas, arranca con R0»*); DD
cambiada y DF y DG firmadas el mismo día (enmienda al final) ·
**Fase:** PDV ([plan](FASES/FASE_PDV_PUNTO_DE_VENTA.md) §0) · **Items:** `[PDV.R0]` a `[PDV.R5]` · **Acota:** ADR-086
(«lo operativo será historia de otro momento») al mostrador · **Hereda:** ADR-056 · ADR-059 · ADR-132 (la escritura
del ticket `U-D-10` en Kepler, con interruptor por sucursal) · **No reemplaza:** D0 del plan PDV, que sigue pidiendo la
firma de Dirección General antes de que la caja de la Suite cobre dinero real

### Contexto

Edgar pidió el 2026-12-12 que la caja de la Suite **deje de depender de Kepler** sin dejar de estar sincronizada con
la base, que funcione **100 % sin internet** y, al menos, **en la LAN de la sucursal**, sin perder información y con
un protocolo adecuado. Hoy las 8 sucursales cobran en la caja de Kepler, que depende de su servidor local; la caja de
la Suite (`/tienda/caja`) es de práctica: no guarda la venta, toma el precio de Kepler en vivo o de un respaldo, y lo
único real que escribe es el arqueo. La Suite entra por internet (Cloudflare) aun dentro de la oficina, así que sin
internet ni siquiera carga.

### Decisión

- **DA · El libro del ticket.** La caja y la central (pg-prod) son el libro de la venta de mostrador; Kepler recibe una
  copia después y sigue siendo el libro de inventario, cartera, contabilidad y factura global.
- **DB · Cómo llega a Kepler.** Se le pide al proveedor un servicio para dar de alta el ticket. Mientras no conteste, el
  respaldo es la escritura que ADR-132 ya construyó para la preventa (copiar un ticket de la propia caja como plantilla,
  detrás de su interruptor por sucursal).
- **DC · Factura global.** La sigue haciendo Kepler con la copia; el emisor CFDI de la Suite sigue dormido.
- **DD · Nodo por sucursal.** Un equipo chico en cada sucursal junta las cajas por LAN, sirve la app, valida
  autorizaciones y reenvía a la central. Costo: no medido.
- **DE · Precios.** Se siguen configurando en Kepler; la caja vende con una copia versionada y declara su edad.

El **protocolo**, decisión técnica (`libs/contracts/src/pos/protocolo-caja.ts`): todo acto es un evento que no se edita
ni se borra; cada caja numera sus eventos sin huecos y encadena cada uno con la huella SHA-256 del anterior; nada se da
por cobrado antes de quedar escrito en la caja; se entrega al menos una vez y la central deduplica por `event_id`; la
caja borra su copia sólo hasta la marca de agua que confirma la central; un rechazo nunca se tira; el precio viaja con
la venta y la central no lo recalcula; cada caja tiene su serie de folios.

**Se rechaza:**
- (a) **que la Suite sea el libro de todo** (inventario y factura global incluidos): es reemplazar Kepler, y otra fase;
- (b) **que Kepler no se entere**: rompería todo lo que lee el ticket del ODS (inventario, cartera, factura global,
  comisiones, sell-out, tienda en vivo);
- (c) **una caja sólo web sin nodo**: un disco que muere se lleva lo no replicado, y sin internet la app no carga;
- (d) **un resumen por turno a Kepler**: lo descarta D1 del plan por la misma razón que (b).

### Consecuencias

- La caja vende aunque Kepler, internet o la LAN estén caídos; lo único que puede perderse es lo que una caja muerta
  no alcanzó a replicar al nodo, y la caja lo declara cuando se acumula.
- `commercial.pos_events` es dato propio (excepción de la ley 1): nace en la caja y no hay de dónde derivarlo.
- ⚠️ Sin DB contestada, el piloto vende pero Kepler no descuenta inventario: R4 y R5 esperan.
- ⚠️ Una baja de usuario no llega a una sucursal sin red hasta que reconecte: la copia local de usuarios (DF) vence a
  las 72 h sin hablar con la central.
- 🔄 Reversible: hasta R5 la caja de Kepler sigue cobrando; apagar la caja de la Suite no pierde nada que ya esté en la
  central.

### Enmienda del 2026-12-12 — DD cambia, DF y DG se firman

- **DD · El nodo es el servidor de Kepler de cada sucursal** (propuesta de Edgar), con un **Postgres propio de la
  Suite**, servicio y puerto aparte: nunca la base ni las tablas de Kepler. Ya está en la LAN, ya corre todo el día y
  ya replica a `md`; no se compra equipo. Medidos 3 de 9: Windows, PostgreSQL 16.4, `wal_level = logical`, se
  reinician seguido. Se rechaza una base dentro del Postgres de Kepler: la toca su mantenimiento y obliga a editar su
  configuración. Pendiente: medir los 9 y avisarle al proveedor.
- **DF · Usuarios en el nodo**: sólo huellas, refrescados por evento, vencen a las **72 h** sin central. Autoriza la
  copia de esa tabla (regla ⛔2) para este fin y ninguno más.
- **DG · Siempre operativa, nivel 3** (*«3»*): local primero + réplica a una caja vecina, turno de la cajera y no del
  equipo, no-break y actualizaciones fuera de horario + talonario de contingencia preregistrado que entra al mismo libro.
  Se rechazan el nivel 1 (la muerte de un equipo o un apagón paran la venta) y el 2 (sin luz ni equipos, no hay venta).

## ADR-136 — Las pantallas del inventario miden, pero no sellan: una compuerta que se pone roja cuando una prueba rota empieza a funcionar

**Fecha:** 2026-12-16 · **Estado:** ✅ decidido por Edgar (*«Sacarla del sello hasta que sea estable»*) · **Item:**
`[ICR.R6a]` · **Enmienda de:** ADR-134 D5 (la batería del inventario entra al sello) y de D44, que sumó las pantallas ·
**Mide:** GitHub Actions, dos corridas de `main`, sólo lectura

### Contexto

ADR-134 D5 metió la batería del inventario al `needs` de `sellar` porque del 7 al 9 de diciembre terminó en rojo en 51
de 83 corridas de `main` y todo llegó a producción igual. D47 sumó después la escala, y D44 las **pantallas** (la
batería e2e de Playwright).

Las pantallas resultaron intermitentes, y se midió con **dos corridas de `main` que ejercen el mismo código**: entre
`0a36fe118` y `3df165627` sólo cambian `apps/view/src/app/core/guards/landing-guards.spec.ts` —que
`apps/view/tsconfig.app.json` excluye del bundle— y `scripts/compuertas-ambito.json`. Ninguno de los dos entra a lo
que el navegador ejerce.

| commit | pruebas | verdes | problemas | veredicto |
|---|---:|---:|---:|---|
| `0a36fe118` | 149 | 71 | 1 | **rojo** → prod frenada |
| `3df165627` | 149 | 70 | 0 | **verde** → prod desplegada |

⭐ **La corrida con MÁS pruebas pasando es la que frenó el sello**, y la causa está en el instrumento: la compuerta
compara el resultado contra `scripts/check-e2e-del-inventario.deuda.json` y se pone roja **cuando una prueba declarada
rota empieza a funcionar**. No mide que el inventario funcione: mide que la lista de deuda esté al día.

⛔ El corolario es peor que el falso rojo: el sello de ese día se movió por azar, y la misma moneda puede sellar un día
en que un defecto real no se muestre.

### Decisión

`e2e-inventario` sale del `needs` de `sellar`, y `'e2e-inventario'` sale de `EXIGE` en `scripts/check-sello-exige.js`.
Los dos archivos viajan en el **mismo commit**: verificado cruzándolos, el `ci.yml` nuevo con la compuerta vieja da
rojo.

- El job **sigue corriendo y avisando**, y `check-sello-exige.js` sigue exigiendo que no lleve `continue-on-error`, que
  su paso corra `--playwright` con su lista de deuda, sin `|| true` y con `shell: bash`, y que decida con
  `escala-del-inventario.js --pantallas --compare`. Se le quita el voto, no el instrumento.
- **Vuelve al `needs`** cuando dos corridas del mismo commit den el mismo resultado.
- No se tocan `pruebas-inventario` ni `escala-inventario`: ésas no se midieron intermitentes.

### Consecuencias

- ✅ El sello deja de depender de una moneda al aire.
- ⚠️ El rojo de las pantallas llega a producción. Mientras dure, mirarlo es trabajo de una persona, no de un candado.
- ⚠️ La causa raíz de la intermitencia (estado compartido, orden de ejecución o paralelismo) queda **abierta**.
- ⛔ Se rechazó exigir dos o tres corridas verdes seguidas: una prueba que pasa el 90 % de las veces pasa tres seguidas
  el 73 %, triplica el costo del CI y no toca la causa.
- 🔄 Reversible en un commit: devolver `e2e-inventario` al `needs` y a `EXIGE`, y reponer el caso «sin las pantallas en
  el needs del sello» de la prueba negativa.

### Enmienda del 2026-12-17 — a quién le cae el riesgo, y el verde que no midió nada

Dos cosas que salieron al revisar la decisión entre dos sesiones, y que cambian cómo se lee el caso.

**1 · El riesgo no está repartido parejo: cae entero sobre quien trabaja en inventario.** El paso «¿Hay algo de las
pantallas del inventario sin sellar?» decide con `escala-del-inventario.js --pantallas --compare`, que compara
`ci-green` contra el commit. Un commit que no toca esas pantallas **sella siempre**, porque la batería ni siquiera
corre; uno que sí las toca **tira la moneda**. Por eso la frase «el sello exige la batería del inventario» necesita su
letra chica, y por eso el síntoma vivido no era «el CI está raro» sino «al inventario no lo dejan salir» — justo el
módulo donde más duele que producción se quede atrás.

**2 · Un job que pasa en diez segundos no midió nada, y su «success» se lee igual que el de veintiún minutos.** La
corrida de `c9e1c0d0e` se anunció en dos sesiones como una tercera medición en verde. No lo era: sus cinco pasos de
verdad —armar el bundle, el navegador, servir, las e2e y la compuerta— salieron `skipped`, y el job entero duró diez
segundos contra los veintiún minutos de una corrida que sí ejerce. El salto es correcto (ver el punto 1), pero el
resultado que GitHub muestra es el mismo verde. ⛔ Las dos sesiones cayeron en la trampa **el mismo día en que una de
ellas la había descartado en la corrida anterior**: no alcanza con saber que existe, hay que mirar la duración o los
pasos antes de contar una corrida como medición. La evidencia de esta decisión son **dos** corridas, no tres, y las
dos ejercieron las 149 pruebas.

---

## ADR-137 — El agente de la Suite es Claude Code dentro de la Suite, y sólo lee

**Fecha:** 2026-12-17 · **Estado:** ✅ D1, D2 y D4 firmadas por Edgar (*«si, hazlo»*); D6 (el rol y su
secreto) firmada y hecha el mismo día; D3 (monto del tope) pendiente · **Fase:** PAS ([plan](FASES/FASE_PAS_PREGUNTALE_A_LA_SUITE.md)) · **Acota:** ADR-007
(Haiku para el bot de WhatsApp), que sigue vigente para el bot · **Hereda:** ADR-016 (el LLM fuera del camino del
dinero: este agente no escribe nada) · ADR-059 (cada cifra dice de dónde sale)

### Contexto
Edgar pide un agente que responda cualquier pregunta del negocio con contexto, *«replica exacta de como trabajas tu
hoy»*. Hoy esa capacidad sólo existe en Claude Code, en su laptop: lee `CLAUDE.md`, las reglas, los documentos y el
código; consulta prod con el rol `edgar`, de sólo lectura; y razona en varios pasos. Los 5 chats de dominio de la Suite
usan herramientas armadas a mano y no pueden cruzar áreas ni contestar el «por qué».

### Decisión
- **El motor es el Claude Agent SDK** (el ciclo de Claude Code como librería), en un pod propio en `md`. Su `cwd` es
  el repo en el commit sellado, y carga `CLAUDE.md` y `.claude/rules/`.
- **Sólo lee.** Herramientas permitidas: `Read`, `Glob`, `Grep` y `consultar_prod` (un `SELECT` por llamada, en
  transacción de sólo lectura, con un rol propio copiado de `edgar`). Todo lo demás se niega (`permissionMode:
  'dontAsk'`): sin terminal, sin edición, sin internet.
- **D1** · Piloto sólo para Edgar y Dirección, porque el rol ve todo (nómina, banco, caja de ahorro). Abrirlo por
  puesto exige que la consulta corra con los permisos de cada persona (ley 8), y es otra decisión.
- **D2** · Modelo Claude Opus 5.5, el mismo que responde en Claude Code.
- **D3** · Tope de gasto mensual que apaga el agente solo. Monto pendiente.
- **D4** · La memoria de Claude se copia a un volumen privado en `md`, nunca al repo (es público).

### Alternativas rechazadas
- **Un sexto chat con herramientas armadas a mano** (el patrón de Maat y Thot): no da la capacidad pedida, porque sólo
  contesta lo que alguien previó.
- **Managed Agents** (Anthropic aloja el ciclo): corre en su nube y no alcanza `192.168.0.222` sin abrir la red.
- **Que la IA escriba en la base**: fuera del alcance. El agente informa; decidir y escribir siguen en las pantallas
  de cada módulo.

### Consecuencias
- ⚠️ El costo por pregunta **no está medido**; lo mide la bitácora de PAS.4.3 y lo acota D3 desde la primera pregunta.
- ⚠️ Una pregunta seria tarda minutos, como hoy en Claude Code.
- Los datos que se mandan a Anthropic son los mismos que ya manda Claude Code desde la laptop.

---

## ADR-138 — Una sesión, un worktree, un PR; y la Suite escribe en Kepler por default

**Fecha:** 2026-12-24 · **Estado:** 🧪 aprobado por Edgar en la conversación (*«sí, arranca con las pruebas rojas y el
CLAUDE.md»*); entra en vigor al llegar a `main` · **Item:** `[MET.PRECEDENTE.21]` · **Reemplaza:** «se trabaja sobre
`main` en el checkout compartido» (Edgar, 2026-10-08 y 2026-10-12) y el texto de la ley 7 de ADR-134 · **Conserva:** el
número de las 16 leyes y de los 11 «Nunca»

### Contexto

Medido del 9 al 24 de diciembre de 2026:

- `Lint & test` pasó 45 corridas seguidas en rojo en `main`. No frena nada, y GitHub marcaba algunas como «success».
- El checkout compartido estaba 183 commits atrás, con 286 archivos modificados y 38 stashes.
- `CLAUDE.md`, `ONBOARDING.md`, `CLAUDE_ONBOARDING.md` y `TEAM_WORKING_MODEL.md` pedían carriles distintos: uno
  prohibía las ramas, otro prohibía empujar a `main` y otro pedía levantar la API en local.
- 13 de los 32 tipos de escritura en Kepler estaban apagados en todas las sucursales.

### Decisión

- **D1.** Cada sesión trabaja en su worktree, dentro de `.claude/worktrees/`, y entra por un PR. Vale también para
  Edgar; lo urgente que él pide puede ir directo a `main`. El worktree y la rama se borran en cuanto el PR entra.
- **D2.** Con `main` en rojo sólo entra el arreglo. `Caja General · base real` queda fuera de esta cuenta, por decisión
  de Edgar.
- **D3.** `CLAUDE.md` baja a menos de 150 líneas: los «Nunca», el carril, cómo se trabaja y el índice de las leyes. El
  texto y la cifra de las leyes 1 a 8 y 11 a 14 pasan a `.claude/rules/`, que se carga al tocar ese código.
- **D4.** Ley 7: lo que se hace en la Suite, la Suite lo escribe en Kepler. Cada escritura nace con su cancelación, su
  interruptor, su tope y su bitácora, y se enciende por escalera.
- **D5.** `ONBOARDING.md` es el único documento de llegada. Reemplaza a `CLAUDE_ONBOARDING.md` y a
  `TEAM_WORKING_MODEL.md`. Su §8.0b pasa íntegra a `docs/PROTOCOLO_DEL_PR.md`, con la misma numeración.
- **D6.** Desde el 2026-12-29 cada dev mergea su PR con todos los jobs en verde, menos Caja. Lo que toca un archivo de
  `.github/CODEOWNERS` (migraciones, escritura en Kepler, permisos, CI y `ops/`) espera la aprobación de Edgar. Del 9 al 24
  de diciembre, 59 de 184 commits de los devs tocaron esas zonas. El dueño por omisión (`*`) se quita: con él, exigir la
  aprobación en GitHub la pediría en todos los PR. Nadie recibe acceso al servidor: las migraciones las aplica Edgar, y un
  error se deshace con un PR que lo revierte.
- **D7.** El auto-merge queda preparado y apagado (2026-12-26). Son dos reglas de GitHub sobre `main`, que maneja
  `scripts/auto-merge.js`: una exige PR, seis jobs en verde y la aprobación de Edgar en lo de `CODEOWNERS`; la otra, la veda,
  no deja mergear a nadie más que a quien administra el repo. Lo activa el dev en su PR y no un workflow, porque lo que
  mergea el `GITHUB_TOKEN` no dispara el CI de `main` y no se sellaría. No exige Caja ni las Pantallas del inventario,
  que Edgar sacó del sello el 2026-12-16 porque dan rojo o verde con el mismo código. El script se niega a encender si
  `main` no está en verde: en los últimos 40 PR, `Lint & test` no pasó en ninguno.

### Pendiente de decidir

- Cuándo encender D7. Al encenderlo se prueba con dos PR: uno de una zona de `CODEOWNERS`, que debe esperar, y uno que no.
- Que `Lint & test` frene el sello.
- Quién es dueño de PQ y de PGP, y quién sube cada escalón de Kepler.

### Alternativas rechazadas

- **Seguir en el árbol único con más disciplina.** Ya se intentó desde octubre, y es lo que se midió arriba.
- **Worktrees con `node_modules` enlazado y copia del `.env`.** Borrar uno ya destruyó las dependencias de todas las
  sesiones, y cada copia del `.env` es otra puerta a producción.
- **Quitar del `CLAUDE.md` las leyes sin dejar su renglón.** Una regla por carpeta no se carga si la sesión no abre esa
  carpeta, y cientos de lugares citan las leyes por número.

### Consecuencias

- ✅ Cada sesión carga menos texto fijo, y lo de una capa llega cuando se toca.
- ⚠️ Al planear sin abrir código, las leyes por capa no se cargan solas: `CLAUDE.md` pide leerlas a mano.
- ⚠️ Volver a los worktrees trae de vuelta el riesgo que los quitó: 14 ramas y 4 worktrees abandonados en octubre. Hoy
  sólo lo cuidan una regla y el barredor semanal de ramas; falta el script que los limpie.
- ⚠️ Lo que hoy vive sin commit en el checkout compartido es de otras sesiones. No se toca hasta que cada una lo saque.
- 🔄 Reversible: el texto anterior está íntegro en git, antes del commit de este ADR.

---

## ADR-139 — La caja de Ruta Directa es su propia app instalable, `apps/ruta`

**Fecha:** 2026-12-29 · **Estado:** 🧪 construida y apagada; pedida por Edgar (*«es necesario generar una app para que pueda
vivir independiente»*) · **Item:** `[RD.CAJA.9]` · **Cambia:** ADR-005, sólo para quien vende en Ruta Directa ·
**Se apoya en:** ADR-135 (la caja es local primero)

### Contexto

- Quien vende en la camioneta usa un handheld con lector y pasa horas sin señal. Una página web depende de que el
  navegador conserve sus datos.
- La caja de mostrador ya resolvía el libro de eventos, los precios y el corte, pero vivía dentro de `apps/view`.
- La versión Android de la app del vendedor se retiró del repo en octubre porque nadie la usaba.

### Decisión

- **D1.** App propia con Capacitor: `com.megadulces.ruta`. Lleva sus pantallas adentro, así que abre y vende sin señal.
- **D2.** La lógica de la caja pasa a `@megadulces/ui-web/caja` y las piezas de campo a `@megadulces/ui-web/campo`. La
  caja de tienda y la app del vendedor las reexportan: hay una sola copia de cada regla.
- **D3.** Usa el mismo libro de eventos y el mismo permiso que la caja de tienda (`STORE_POS_LIBRO_SUBIR`). Sin ese permiso
  la app no vende.
- **D4.** Nace en práctica: no escribe en Kepler ni en Caja General, y WhatsApp e impresora se simulan.
- **D5.** La arma el CI (`app-ruta.yml`) y no es parte del sello: si falla, no detiene a la Suite.

### Consecuencias

- ✅ La misma regla de precio, corte y respaldo en tienda y en ruta.
- ⛔ El identificador de la app, `androidScheme: https` y la llave de firma no se cambian nunca: con otro valor, Android
  obliga a desinstalar y se borran las ventas sin respaldar.
- ⚠️ La llave de firma definitiva todavía no existe; hasta entonces sólo se arma la app de prueba.
- ⚠️ Cada versión nueva se instala equipo por equipo.
- 🔄 Reversible: sin repartir el permiso, nadie la usa.

---

## ADR-140 — La Suite escribe costo, markup, precio y volumen del producto en Kepler, directo en cada sucursal y sin pasar por el Concentrador

**Fecha:** 2026-12-30 · **Estado:** ✅ firmado por Edgar el 2026-12-30, con las decisiones que lo forman (D28 a D36; D33 con
una condición, §5.2 del plan). Sin código; encender en vivo se firma aparte · **Fase:** CPK ([plan](FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md) §4.9, §4.16 y §5.2) ·
**Items:** `[CPK.2.1]` a `[CPK.2.7]` · **Se apoya en:** ADR-117 (corregir en su lugar con el valor leído), ADR-126 (un catálogo
de Kepler administrado desde la Suite) y ADR-138 D4 · **Acota:** ADR-092 y ADR-135

### Contexto

- El costo y el precio nacen en el Concentrador de Kepler, que reparte la ficha entera a las nueve sucursales. Si una no
  contesta, sigue con las otras y la ficha queda distinta. No guarda quién cambió qué ni por qué.
- Medido el 2026-12-20: cambian 46 productos en un día normal, 139 en uno alto y 217 en el pico; 419 tienen el costo distinto
  entre sucursales.
- La Suite ya propone y aprueba, y alguien vuelve a teclear lo aprobado en el Concentrador.
- Tres textos dicen o parecen decir otra cosa:
  - «ADR-040: Kepler es de sólo lectura» es una cita equivocada que se repite en el código. ADR-040 trata de ContPAQi.
  - ADR-092 autoriza un documento y aclara que no abre la escritura en general.
  - ADR-135 dice que los precios se siguen configurando en Kepler.

### Decisión

- **D1. La Suite es la puerta y Kepler sigue siendo donde el dato vive.** La caja, la ingesta y las etiquetas lo leen de ahí. La
  Suite guarda la propuesta, la firma y lo escrito, no una copia del catálogo.
- **D2. Se escribe directo en las nueve sucursales, no en el Concentrador.** Pasadas las pruebas, el Concentrador y las formas
  de sucursal dejan de cambiar costo, markup, precio y volumen de lo que ya tiene precio, y sólo cuando todo producto con precio
  tenga cómo cambiarse desde la Suite.
- **D3. Todo o nada dentro de una sucursal; entre sucursales, cada una avanza sola.** La que no contesta queda en su fila y
  recibe en orden lo pendiente. La que alguien editó se detiene ella sola y decide una persona.
- **D4. Terminado son nueve de nueve, releídas con una conexión nueva.** Con menos, se dice cuál falta y desde cuándo. La Suite sólo
  regresa lo que comprobó haber escrito ella.
- **D5. Sólo las columnas del acto.** El permiso va por columna. Se agregan renglones en la bitácora de precios y en los niveles
  de volumen, y sólo en éstos se borran, porque un nivel que desaparece es un renglón menos.
- **D6. Nace con su salida** (ley 7): regresar con motivo, un interruptor por sucursal, tope mientras dura la prueba, bitácora de
  Kepler con el folio de la Suite y una alarma si alguien pisa lo escrito.
- **D7. No incluye** el alta de productos, que lleva su propio ADR, ni los impuestos, unidades, códigos de barras y claves del SAT,
  que esperan a que su etapa cierre su ficha.

Qué cambia de los anteriores: ADR-092 conserva su alcance, y éste autoriza otro acto. De ADR-135 cambia sólo la frase de los
precios: se configuran en la Suite y se siguen leyendo de Kepler. ADR-040 no cambia.

### Alternativas rechazadas

- **Escribir también en el Concentrador** (era la regla D12 de la fase, validada el 29 de diciembre). Evita que un guardado de ahí
  regrese el precio viejo, pero mantiene dos puertas, y una pantalla abierta desde antes lo regresa igual.
- **Escribir sólo si las nueve contestan** (diseño del 24 de diciembre). Mantiene un solo precio, pero una sucursal caída detiene
  a la red: la 04 no respondió en tres intentos el 30 de diciembre.
- **Seguir capturando a mano con la Suite de testigo.** Es R1: deja quién y por qué, pero no quita la doble captura.

### Consecuencias

- ✅ Lo aprobado llega a las cajas sin volver a teclearse, con quién, cuándo y por qué.
- ✅ Una sucursal caída ya no detiene a las demás, y su atraso se ve.
- ⚠️ Mientras una sucursal esté pendiente, la red tiene dos precios. Es el costo aceptado de D3.
- ⚠️ Hasta el corte, un guardado en el Concentrador o en una sucursal puede pisar lo escrito. La alarma avisa; no lo evita.
- ⚠️ Después del corte, el catálogo del Concentrador queda viejo. Volver a usarlo pide actualizarlo antes.
- ⚠️ IVA, IEPS, proveedor, unidades y factores cambian el precio y no tienen dónde capturarse entre el corte y su etapa. Lo
  resuelve Edgar antes del corte.
- 🔄 Reversible hasta el corte: se apagan los interruptores y se captura como hoy. Después, difícil.
