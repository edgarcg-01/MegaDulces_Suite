# Matriz de accesos y restricciones por puesto

> ⚙️ **Generado — no editar a mano.** Regenerar con `npm run docs:matriz-accesos` (lee prod en
> sesión de sólo lectura + el árbol `libs/contracts/src/authz/authz-tree.ts`).
> Generado el **2026-12-15** · última migración aplicada en prod: `20261215000107_gp12_1_surtido_a_kepler.js`.
> El repo es público: aquí sólo hay **conteos** de personas, nunca nombres.

**Para qué sirve:** antes de construir un módulo nuevo, ver qué puesto/rol debe verlo y quién debe
poder operarlo; y al terminarlo, seguir la [checklist del §6](#6-checklist-para-un-módulo-nuevo).

## 1. Cómo se concede un acceso (léase primero)

| Pieza | Dónde vive | Qué decide |
|---|---|---|
| **Puesto** | `identity.positions` | **Propone** un rol (`default_role`) y complementos. ⛔ No concede nada por sí mismo. |
| **Rol principal** | `identity.users.role_name` → `identity.role_permissions` | Concede: mapa `{ CLAVE: true }`. Es lo que lee `RolesGuard` en cada request. |
| **Roles complementarios** | `identity.user_roles` | Se **suman** al principal (unión). |
| **Ajuste por persona** | `identity.user_permissions` | `allow=true` agrega, `allow=false` **quita** aunque el rol lo dé. |
| **Alcance (qué filas)** | `identity.role_scopes` → `ScopeService` (ADR-050) | El permiso **abre la pantalla**; el alcance decide **qué sucursales/zonas/clientes** ve. |
| **God-mode** | nombre de rol `superadmin` / `admin` (ADR-054) | Todo, sin mirar el mapa. |

Permiso = **clave exacta** (ADR-054, sin CASL). Convención: `<MÓDULO>_VER` abre, `<MÓDULO>_GESTIONAR`
opera; acciones de control (`_AUTORIZAR`, `_VALIDAR`, `_APROBAR`) van **aparte** para separar funciones.
Un cambio de permisos exige **re-login** (el menú sale del JWT).

## 2. Puestos → rol

"Rol propuesto" es lo que dice el catálogo de puestos; "Roles reales" es lo que tienen hoy las
personas activas en ese puesto (principal + complementos). Cuando no coinciden, manda el real.

### Dirección de Zona · alcance natural: `zona`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Dirección General | direccion | direccion | — | 2 | direccion (2), superadmin (2), compras (1), gerente_compras (1), compras_operaciones (1) |
| Gerencia de Zona | gerencia | supervisor_ventas | — | 3 | superadmin (3), direccion (1), supervisor_ventas (1), encargado_tienda (1) |

### Tienda / Piso de Venta · alcance natural: `sucursal`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Empaque | operativo | piso_tienda | — | — | — |
| Promotora | operativo | piso_tienda | — | 5 | piso_tienda (2), cajero (2), encargado_tienda (2), administrativo (1), analisis_ventas (1), promotor (1) |
| Encargado(a) de Sucursal | coordinacion | encargado_tienda | — | 9 | encargado_tienda (9), cajero (1), auxiliar_tienda (1) |
| Anaquelista de Sucursal | operativo | piso_tienda | — | 9 | piso_tienda (8), repartidor (1), sin_acceso (1) |
| Kileadora de Sucursal | operativo | ⚠️ sin definir | — | — | — |
| Auxiliar de Encargado | operativo | auxiliar_tienda | — | 6 | auxiliar_tienda (5), encargado_tienda (5), cajero (1) |
| Coordinador de Piso de Ventas | coordinacion | ⚠️ sin definir | — | — | — |
| Multifuncional | operativo | ⚠️ sin definir | — | 1 | superadmin (1), supervisor (1) |
| Vendedora de Piso | operativo | piso_tienda | — | — | — |
| Vigilancia | operativo | ⚠️ sin definir | — | — | — |

### Cajas · alcance natural: `sucursal`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Caja General | operativo | cajero | — | — | — |
| Practicante Administrativo de Caja General | practicante | ⚠️ sin definir | — | — | — |
| Auxiliar de Caja General de Zona | operativo | ⚠️ sin definir | — | 1 | finanzas_operativo (1) |
| Cajero(a) de Sucursal | operativo | cajero | — | 26 | cajero (25), etiquetas_anaquel (3), auxiliar_tienda (1) |
| Coordinador de Cajas | coordinacion | cajero | — | — | — |

### Ruta Directa (RD) · alcance natural: `ruta`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Supervisor de Ventas Ruta Directa | supervision | supervisor_ventas | — | 2 | supervisor_ventas (2) |
| Cajero Ruta Directa | operativo | ⚠️ sin definir | — | — | — |
| Surtidor de Ventas | operativo | ⚠️ sin definir | — | 6 | surtidor (6) |
| Vendedor Ruta Directa | operativo | vendedor_ruta | — | 25 | promotor_ruta (17), vendedor_ruta (8), cajero (1), supervisor_ventas (1) |
| Vendedor Suplente | operativo | vendedor_ruta | — | 2 | vendedor_ruta (2) |

### Ruta Vecinal (RV) · alcance natural: `ruta`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Supervisor de Ventas Vecinal | supervision | supervisor_ventas | — | 2 | supervisor_ventas (2) |
| Cajero Vecinal | operativo | cajero | — | 2 | auxiliar_tienda (1), cajero (1) |
| Repartidor Vecinal | operativo | ⚠️ sin definir | — | 1 | repartidor (1) |
| Vendedor Vecinal | operativo | vendedor_ruta | — | 10 | vendedor_ruta (9), promotor_ruta (2), marketing (1), cajero (1) |

### Telemarketing (TLMK) · alcance natural: `cartera`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Coordinador de Telemarketing | — | telemarketing | — | 2 | telemarketing (2) |
| Vendedor de Telemarketing | — | vendedor_telemarketing | — | 5 | vendedor_telemarketing (5), telemarketing (1) |

### Mayoreo y Venta Local · alcance natural: `sucursal`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Facturación CEDIS | operativo | facturacion | — | 1 | facturacion (1), auxiliar_compras (1) |
| Facturación | operativo | facturacion | — | 2 | telemarketing (2), cajero (1) |
| Vendedor Mayoreo | operativo | ⚠️ sin definir | — | — | — |

### Almacén y Recepción · alcance natural: `sucursal`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Encargado de Almacén CEDIS | coordinacion | ⚠️ sin definir | — | — | — |
| Almacenista CEDIS | operativo | ⚠️ sin definir | — | — | — |
| Checador CEDIS | operativo | checador | — | — | — |
| Entradas y Salidas de Almacén CEDIS | operativo | ⚠️ sin definir | — | — | — |
| Recepción de Producto CEDIS | operativo | ⚠️ sin definir | — | — | — |
| Surtidor CEDIS | operativo | ⚠️ sin definir | — | — | — |
| Checador | operativo | ⚠️ sin definir | — | 7 | verificador_precios (6), checador_kiosco (2), telemarketing (1) |
| Recepción de Mercancía de Zona | operativo | ⚠️ sin definir | — | — | — |
| Supervisor de inventarios | — | supervisor | — | 1 | supervisor (1) |
| Surtidor de Zona | operativo | almacenista | — | — | — |
| Almacenista de Sucursal | operativo | almacenista | — | 7 | almacenista (7), surtidor (1) |
| Bodeguero de Sucursal | operativo | almacenista | — | — | — |
| Recepción de Mercancía de Sucursal | operativo | ⚠️ sin definir | — | 1 | administrativo (1) |
| Surtidor de Sucursal | operativo | surtidor | — | 8 | surtidor (7), sin_acceso (1), piso_tienda (1), almacenista (1) |
| Checador de Pedidos | operativo | checador | — | — | — |
| Cargador de Unidades | operativo | cargador | — | — | — |

### Logística · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Jefatura de CEDIS y Operaciones Logísticas | jefatura | ⚠️ sin definir | — | 2 | encargado_bodega (1), almacenista (1) |
| Auxiliar de CEDIS | operativo | ⚠️ sin definir | — | — | — |
| Coordinador de Logística | coordinacion | ⚠️ sin definir | — | — | — |
| Auxiliar Administrativo de Logística | operativo | almacenista | — | 2 | encargado_bodega (1), administrativo (1), almacenista (1), auxiliar_tienda (1) |
| Auxiliar de Chofer | operativo | ⚠️ sin definir | — | — | — |
| Auxiliar de Logística – Flotilla | operativo | ⚠️ sin definir | — | — | — |
| Chofer | operativo | ⚠️ sin definir | — | 1 | chofer (1), sin_acceso (1) |
| Repartidor | operativo | repartidor | — | — | — |
| Auxiliar de Reparto | operativo | ⚠️ sin definir | — | — | — |
| Chofer de Zona | operativo | ⚠️ sin definir | — | — | — |
| Embarques | operativo | coordinador_embarques | — | 1 | coordinador_embarques (1) |

### Operaciones · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Coordinador de Operaciones de Zona | coordinacion | compras_operaciones | — | 2 | compras_operaciones (1), administrativo (1), encargado_tienda (1), cajero (1) |

### Compras · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Coordinación de Compras | coordinacion | gerente_compras | — | 2 | gerente_compras (2) |
| Analista de Abastecimiento Comercial | operativo | ⚠️ sin definir | — | 1 | auxiliar_compras (1) |
| Analista de Catálogo de Productos | operativo | ⚠️ sin definir | — | — | — |
| Analista de Órdenes de Entrada | operativo | auxiliar_compras | — | 5 | auxiliar_compras (4), compras (1) |
| Comprador | — | compras | — | 1 | compras (1) |
| Analista Regional de Abastecimiento Comercial | operativo | ⚠️ sin definir | — | — | — |

### Prevención y Auditoría · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Coordinación de Auditoría Operativa y Prevención de Pérdidas | coordinacion | prevencion | — | 1 | prevencion (1) |
| Auxiliar de Auditoría y Prevención | operativo | prevencion_auxiliar | — | 2 | prevencion_auxiliar (2) |

### Administración · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Encargado de Activos e Insumos | operativo | ⚠️ sin definir | — | — | — |
| Jefe de Mantenimiento | jefatura | ⚠️ sin definir | — | 1 | administrativo (1) |
| Dirección Comercial y Marketing | direccion | ⚠️ sin definir | — | — | — |
| Auxiliar Administrativo de Zona | operativo | administrativo | analisis_ventas | — | — |
| Intendencia | operativo | ⚠️ sin definir | — | — | — |

### Contabilidad · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Encargado de Contabilidad | coordinacion | ⚠️ sin definir | — | — | — |
| Analista Contable | operativo | contabilidad | — | 3 | contabilidad (3) |

### Finanzas · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Gerencia Administrativa y Financiera | gerencia | finanzas | — | 3 | finanzas (3), auxiliar_compras (2), cajero (2), compras (2), gerente_compras (2), finanzas_operativo (1), administrativo (1), almacenista (1), analisis_ventas (1), auditor_externo (1), auxiliar_tienda (1), checador_kiosco (1), compras_operaciones (1), contabilidad (1), credito_cobranza (1), customer_b2b (1), direccion (1), encargado_bodega (1), encargado_tienda (1), etiquetas_anaquel (1), jefe_marketing (1), marketing (1), piso_tienda (1), prevencion (1), prevencion_auxiliar (1), promotor_ruta (1), recursos_humanos (1), repartidor (1), servicio (1), supervisor (1), supervisor_ventas (1), telemarketing (1), tesoreria (1), vendedor_ruta (1), verificador_precios (1) |
| Presupuestos y Compras Corporativas | operativo | ⚠️ sin definir | — | 1 | contabilidad (1) |
| Auxiliar de finanzas | — | finanzas_operativo | — | 5 | finanzas_operativo (5) |

### Tesorería · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Jefe de Tesorería | jefatura | tesoreria | — | 1 | tesoreria (1), analisis_ventas (1), finanzas (1) |
| Analista de Egresos | operativo | ⚠️ sin definir | — | 1 | finanzas (1), contabilidad (1) |
| Analista de Ingresos | operativo | ⚠️ sin definir | — | — | — |

### Crédito y Cobranza · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Crédito y Cobranza | operativo | credito_cobranza | — | 3 | credito_cobranza (2), finanzas_operativo (1) |

### Mercadotecnia · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Inteligencia Comercial | operativo | ⚠️ sin definir | — | — | — |
| Jefe de Marketing | jefatura | jefe_marketing | — | 1 | jefe_marketing (1) |
| Coordinador de Marketing Digital y Ecommerce | coordinacion | ⚠️ sin definir | — | — | — |
| Practicante de Diseño Gráfico y Marca | practicante | ⚠️ sin definir | — | — | — |
| Practicante de Producción Audiovisual | practicante | ⚠️ sin definir | — | — | — |
| Trade Marketing | operativo | ⚠️ sin definir | — | — | — |
| Auxiliar de Mercadotecnia de Zona | operativo | marketing | — | 5 | marketing (3), administrativo (2), analisis_ventas (2), auxiliar_tienda (1), etiquetas_anaquel (1), piso_tienda (1), cajero (1) |
| Ejecutivo de Trade Marketing | operativo | ⚠️ sin definir | — | — | — |

### Recursos Humanos · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Jefatura de Capital Humano | jefatura | ⚠️ sin definir | — | 1 | recursos_humanos (1) |
| Reclutamiento y Onboarding | operativo | ⚠️ sin definir | — | 1 | administrativo (1), reclutamiento_asistencia (1) |
| Practicante de Atracción de Talento y Selección | practicante | ⚠️ sin definir | — | — | — |
| Servicios al Personal | operativo | ⚠️ sin definir | — | 1 | administrativo (1), reclutamiento_asistencia (1) |
| Practicante de Control Documental de RH | practicante | ⚠️ sin definir | — | 2 | recursos_humanos (1), administrativo (1) |

### Sistemas · alcance natural: `red`

| Puesto | Nivel | Rol propuesto | Complementos | Personas | Roles reales (personas) |
|---|---|---|---|---|---|
| Jefatura de Sistemas y Transformación Digital | jefatura | superadmin | — | 3 | superadmin (3) |
| Full Stack Developer | operativo | ⚠️ sin definir | — | 1 | superadmin (1), almacenista (1) |
| Infraestructura y Seguridad | operativo | ⚠️ sin definir | — | — | — |

### ⚠️ Personas activas sin puesto: 114

| Rol | Personas |
|---|---|
| promotor | 78 |
| sin_acceso | 18 |
| etiquetas_anaquel | 8 |
| customer_b2b | 3 |
| servicio | 2 |
| checador_kiosco | 2 |
| verificador_precios | 2 |
| almacenista | 1 |

## 3. Roles (lo que de verdad concede)

| Rol | Permisos | Personas (principal) | Personas (complemento) | Alcance (`role_scopes`) | Puestos que lo proponen |
|---|---|---|---|---|---|
| `administrativo` | 6 | 9 | 2 | brand:none/esc:none, customer:none/esc:none, expense_area:none/esc:none, route:none/esc:none, warehouse:all/esc:none, zone:all/esc:none | Auxiliar Administrativo de Zona |
| `almacenista` | 23 | 10 | 3 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, warehouse:all, warehouse:own/esc:own, zone:own | Surtidor de Zona, Almacenista de Sucursal, Bodeguero de Sucursal, Auxiliar Administrativo de Logística |
| `analisis_ventas` | 8 | 0 | 5 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:own | Auxiliar Administrativo de Zona |
| `auditor_externo` | 24 | 0 | 1 | brand:all/esc:none, customer:all/esc:none, expense_area:all/esc:none, route:all/esc:none, warehouse:all/esc:none, zone:all/esc:none | — |
| `auxiliar_compras` | 52 | 5 | 3 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Analista de Órdenes de Entrada |
| `auxiliar_tienda` | 30 | 7 | 4 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Auxiliar de Encargado |
| `cajero` | 15 | 28 | 9 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Caja General, Cajero(a) de Sucursal, Coordinador de Cajas, Cajero Vecinal |
| `cargador` | 2 | 0 | 0 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | Cargador de Unidades |
| `checador` | 6 | 0 | 0 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | Checador CEDIS, Checador de Pedidos |
| `checador_kiosco` | 1 | 2 | 3 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | — |
| `chofer` | 1 | 1 | 0 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | — |
| `compras` | 79 | 2 | 3 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Comprador |
| `compras_operaciones` | 48 | 1 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Coordinador de Operaciones de Zona |
| `contabilidad` | 45 | 4 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Analista Contable |
| `coordinador_embarques` | 15 | 1 | 0 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Embarques |
| `credito_cobranza` | 83 | 2 | 1 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Crédito y Cobranza |
| `customer_b2b` | 9 | 3 | 1 | brand:all, customer:own, expense_area:none, route:all, warehouse:none, zone:none | — |
| `direccion` | 156 | 3 | 1 | brand:all/esc:none, customer:all/esc:none, expense_area:all/esc:none, route:all/esc:none, warehouse:all/esc:all, warehouse:all/esc:none, zone:all/esc:none | Dirección General |
| `encargado_bodega` | 15 | 2 | 1 | warehouse:listed | — |
| `encargado_tienda` | 110 | 10 | 9 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Encargado(a) de Sucursal |
| `etiquetas_anaquel` | 5 | 8 | 5 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | — |
| `facturacion` | 13 | 1 | 0 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Facturación, Facturación CEDIS |
| `finanzas` | 109 | 3 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Gerencia Administrativa y Financiera |
| `finanzas_operativo` | 25 | 8 | 0 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Auxiliar de finanzas |
| `gerente_compras` | 141 | 2 | 3 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Coordinación de Compras |
| `jefe_marketing` | 60 | 1 | 1 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Jefe de Marketing |
| `marketing` | 133 | 3 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Auxiliar de Mercadotecnia de Zona |
| `piso_tienda` | 23 | 11 | 2 | brand:none/esc:none, customer:none/esc:none, expense_area:none/esc:none, route:none/esc:none, warehouse:own/esc:none, zone:own/esc:none | Empaque, Promotora, Anaquelista de Sucursal, Vendedora de Piso |
| `prevencion` | 21 | 1 | 1 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Coordinación de Auditoría Operativa y Prevención de Pérdidas |
| `prevencion_auxiliar` | 21 | 2 | 1 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:all | Auxiliar de Auditoría y Prevención |
| `promotor` | 4 | 78 | 1 | brand:none, customer:none, expense_area:none, route:none, warehouse:all, zone:own | — |
| `promotor_ruta` | 26 | 17 | 3 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | — |
| `reclutamiento_asistencia` | 8 | 0 | 2 | brand:none, customer:none, expense_area:none, route:none, warehouse:all, zone:all | — |
| `recursos_humanos` | 29 | 2 | 1 | brand:none, customer:none, expense_area:none, route:all, warehouse:all, zone:all | — |
| `repartidor` | 35 | 2 | 1 | brand:all, customer:all, expense_area:none, route:all, warehouse:all, zone:own | Repartidor |
| `servicio` | 0 | 2 | 1 | brand:none/esc:none, customer:none/esc:none, expense_area:none/esc:none, route:none/esc:none, warehouse:none/esc:none, zone:none/esc:none | — |
| `sin_acceso` | 1 | 18 | 3 | brand:none, customer:none, expense_area:none, route:none, warehouse:none, zone:none | — |
| `superadmin` | TODOS (god-mode) | 7 | 3 | — (default) | Jefatura de Sistemas y Transformación Digital |
| `supervisor` | 44 | 1 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Supervisor de inventarios |
| `supervisor_ventas` | 43 | 5 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Gerencia de Zona, Supervisor de Ventas Ruta Directa, Supervisor de Ventas Vecinal |
| `surtidor` | 7 | 13 | 1 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | Surtidor de Sucursal |
| `telemarketing` | 47 | 5 | 2 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Coordinador de Telemarketing |
| `tesoreria` | 63 | 1 | 1 | brand:all, customer:all, expense_area:all, route:all, warehouse:all, zone:all | Jefe de Tesorería |
| `vendedor_ruta` | 34 | 19 | 1 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Vendedor Ruta Directa, Vendedor Suplente, Vendedor Vecinal |
| `vendedor_telemarketing` | 15 | 5 | 0 | brand:all, customer:all, expense_area:none, route:all, warehouse:own, zone:own | Vendedor de Telemarketing |
| `verificador_precios` | 4 | 8 | 1 | brand:none, customer:none, expense_area:none, route:none, warehouse:own, zone:own | — |

## 4. Matriz rol × módulo, por proyecto

**G** = gestiona (tiene al menos una acción del módulo) · **V** = sólo ve · vacío = sin acceso.
`superadmin` se omite (lo tiene todo). Sólo aparecen los roles con algún acceso al proyecto.

### App: Plataforma Web

#### Configuración de la suite · `/admin`

| Rol | Personas | Expediente de las personas (documentos) | Puestos | Responsabilidades | Roles y permisos | Definiciones de negocio |
|---|---|---|---|---|---|---|
| `direccion` | V |  | V | V | V | G |
| `encargado_tienda` | V |  | V | V |  |  |
| `jefe_marketing` | V |  | V | V |  |  |
| `recursos_humanos` | G |  | G | G | V |  |
| `supervisor_ventas` | V |  | V | V |  |  |

#### Venta al detalle · `/dashboard`

| Rol | Captura y visitas | Reportes operativos | Seguimiento en ruta | Análisis de rutas | Mapa comercial y prospección | Supervisor AI (Horus) | Tiendas | Catálogos de captura | Scoring | Planogramas | Agenda de rutas | Torres de control (Sistemas y Desarrollo) | Áreas de gasto | Promotores de marca |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `direccion` | V | V | V | V | V | V | V |  | V |  | V |  |  |  |
| `encargado_tienda` | V |  |  |  |  |  | G |  |  |  | V |  |  |  |
| `gerente_compras` | G | G |  |  |  |  |  |  |  |  |  |  |  |  |
| `jefe_marketing` | V | G | V | V | V | V | G | G | G | G | G |  |  |  |
| `marketing` | G | G |  |  |  |  | G |  |  |  |  |  |  |  |
| `promotor_ruta` | G | V | V |  |  |  | G |  | V |  |  |  |  |  |
| `recursos_humanos` |  |  |  |  |  |  |  |  |  |  |  | V | G | G |
| `supervisor_ventas` | G | G | V | V | V |  | G | G | V |  | G |  |  |  |
| `vendedor_ruta` | G | V |  |  |  |  | G |  | V |  |  |  |  |  |

#### Comercial / Ventas · `/comercial`

| Rol | Pedidos | Analítica comercial | Rentabilidad | Sell-Out por empresa | Análisis (Sell-Out BI) | Salidas por producto | Ventas por ruta | Comisiones de ruta | Rentabilidad de Ruta Directa | Tickets de venta | Clientes 360 | Histórico de venta | Clientes | Alta de clientes | Fichas que no coinciden | Cartera / asignación | Monitoreo vecinal | Sucursal de surtido por ruta | Precios | Experimentos de precio | Motor de margen | Ventas de vendedor | Thot / IA comercial | Inteligencia (hallazgos / acciones / autonomía) | Control de ruta / tickets | Carga al camión |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `analisis_ventas` |  |  |  | V | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `auxiliar_compras` |  |  |  |  |  | V |  |  |  |  |  | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `auxiliar_tienda` |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |  |  |  |  |  |  |  |  |  |  |
| `cajero` |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |  |  |  |  |  |  |  |  |  |  |
| `compras` |  | V | V | V | G | V | V |  |  |  | V | V |  |  |  |  |  |  |  |  | V |  |  |  |  |  |
| `compras_operaciones` |  |  |  | V | V | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `contabilidad` |  |  |  |  |  |  |  | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `credito_cobranza` | G | V | V | V | G | V | V |  |  | V | V | V | G | G | G | G |  |  | G |  |  |  | G | V |  | G |
| `customer_b2b` | G |  |  |  |  |  |  |  |  |  |  |  | V |  |  |  |  |  | V |  |  |  |  |  |  |  |
| `direccion` | V | V | V | V | G | V | V | G | V | V | V | V | V | G | G | V | V |  | V | G | V | V | V | V | V | V |
| `encargado_bodega` |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |  |  |  |  |  |  |  |  |  |  |
| `encargado_tienda` | G |  |  | V | V |  |  |  |  | V |  |  | G | V |  | V | V |  |  |  |  |  |  | V | V | G |
| `facturacion` | V |  |  |  |  |  |  |  |  |  |  |  | V | V |  | V |  |  |  |  |  |  |  |  |  |  |
| `finanzas` |  | V | V | V | G | V | V | G | V |  | V | V |  | G |  |  |  |  |  |  | V |  |  |  |  |  |
| `gerente_compras` | G | V | V | V | G | V |  |  |  | V |  |  | G | V |  | G |  |  | G | G | V |  | G | V | G | G |
| `jefe_marketing` | V | V | V | V | G | V | V |  |  | V | V | V | V |  |  | G |  |  | V | V | V |  |  | V |  | V |
| `marketing` | G | V | V | V | G | V | V |  |  | V |  | V | G |  |  | V |  |  | G | G | V | V | G | V | G | G |
| `promotor_ruta` | G |  |  |  |  |  |  |  |  |  |  |  | V | V |  | V |  |  | V |  |  |  |  | V |  |  |
| `repartidor` | G | V | V | V | G | V | V |  |  | V | V | V | V |  |  | V |  |  | V |  |  |  |  | V | G | G |
| `supervisor_ventas` | G |  |  |  |  |  |  |  |  | V |  |  |  | G | G | V | V | G |  |  |  |  |  | V |  |  |
| `telemarketing` | G | V | V | V | G | V | V |  |  | V | V | V | G | V |  | G |  |  | G | V |  |  | G | V |  | G |
| `vendedor_ruta` | G |  |  |  |  |  |  |  |  | V |  |  | G | V |  | G |  |  | V |  |  |  | G | V | G | G |
| `vendedor_telemarketing` | G |  |  |  |  |  |  |  |  |  |  |  | V | V |  |  |  |  | V |  |  |  |  |  |  |  |

#### MKT · `/mkt`

| Rol | Ranking de promociones | Objetivos del ranking | Incentivos de venta | Promociones del portal y pedidos | Descuentos de caja (Kepler) | Acuerdos con proveedor |
|---|---|---|---|---|---|---|
| `auxiliar_compras` |  |  |  |  |  | V |
| `auxiliar_tienda` |  |  |  |  |  | V |
| `cajero` |  |  |  |  |  | V |
| `credito_cobranza` | V | V | V | G | V | V |
| `customer_b2b` |  |  |  | V |  |  |
| `direccion` | V | V | V | V | V | V |
| `encargado_tienda` |  |  |  |  |  | V |
| `jefe_marketing` | G | G | G | G | V | G |
| `marketing` | G | G | G | G |  | G |
| `piso_tienda` |  |  |  |  |  | V |
| `supervisor` |  |  |  |  |  | V |
| `telemarketing` | V | V | V | G | V | V |
| `verificador_precios` |  |  |  |  |  | V |

#### Almacén · `/almacen`

| Rol | Existencia | Existencia y apartados | Almacenes | Inventario físico | Recepción (caducidad) | Prevención de inventarios | Control de Caducidades | Stock muerto | Salud de inventario | Diario de movimientos | Pedidos | Guías de carga (preventa) | Revisión de pedidos (caja) | Llegadas al andén | Ubicaciones | Checar pedidos | Cargar unidades | Etiquetas de caja | Consola de surtido | Análisis BI | Autoabasto | Nivelación de inventarios | Catálogo interno (mostrador) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `administrativo` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G |
| `almacenista` |  | V |  | G | G |  |  |  |  |  | V |  |  | V | G | G | G | G |  | V | G |  |  |
| `auxiliar_compras` | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G |  |  |
| `auxiliar_tienda` |  |  |  |  |  |  |  |  |  |  | V | G | G |  | G |  |  |  |  |  |  |  |  |
| `cajero` |  |  |  |  |  |  |  |  |  |  |  | G | G |  |  |  |  |  |  |  |  |  |  |
| `cargador` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G |  |  |  |  |  |  |
| `checador` |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V | G |  |  |  |  |  |  |  |
| `compras` | G | G | G | G | G |  |  | V | V | G | V |  |  |  | V |  |  |  |  | V | G |  |  |
| `compras_operaciones` | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G |  |  |
| `coordinador_embarques` |  |  |  |  |  |  |  |  |  |  | V |  |  |  | V |  | G |  | G |  |  |  |  |
| `credito_cobranza` |  |  |  |  |  |  |  | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `customer_b2b` |  | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `direccion` | V | V | V | G |  | V | V | V | V | V | V |  |  |  | V |  |  |  |  | V | G |  |  |
| `encargado_bodega` |  |  |  |  |  |  |  |  |  |  | V |  |  |  | G |  | G | G |  |  |  |  |  |
| `encargado_tienda` | G | G | G | G |  |  | G |  |  | V | V | G | G |  | G |  |  | G | G | V | G |  |  |
| `facturacion` |  |  |  |  |  |  |  |  |  |  | V |  |  |  | V |  |  |  |  |  |  |  |  |
| `finanzas` | G |  |  |  |  |  |  | V | V |  |  |  |  |  |  |  |  |  |  |  | G |  |  |
| `gerente_compras` | G | G | G | G | G |  |  |  |  | G | V |  |  |  | V |  |  |  |  | V | G |  |  |
| `jefe_marketing` |  |  | G |  |  |  |  | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `marketing` | G | G | G | G | G |  |  |  |  | G | V |  |  |  |  |  |  |  |  | V | G |  |  |
| `piso_tienda` |  |  |  |  |  |  | G |  |  |  |  | G | G |  | G |  |  |  |  |  |  |  | G |
| `prevencion` | V | V | V |  |  | G |  |  |  | G | V |  |  |  | V |  |  |  |  | V | V |  |  |
| `prevencion_auxiliar` | V | V | G |  |  | G |  |  |  | G | V |  |  |  | V |  |  |  |  | V | V |  |  |
| `promotor` |  |  |  |  |  |  | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `promotor_ruta` |  |  | V |  |  |  | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `repartidor` |  |  |  |  |  |  |  | V | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `supervisor` | G | G | G | G | G |  |  | V | V | G | V |  |  | V | G |  |  | G | G | V | G |  |  |
| `surtidor` |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |  |  |  |  |  |  |
| `telemarketing` |  |  |  |  |  |  |  | V | V |  | V |  |  |  | V |  |  |  |  |  |  |  |  |
| `tesoreria` | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G |  |  |
| `vendedor_ruta` |  |  | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

#### Logística · `/logistica`

| Rol | Embarques | Guía de reparto | Guías | Flotilla y personal | Gasto de flota (RD) | Costos | Liquidaciones / nómina | Pagos de viaje | Costo por unidad | Carta Porte | Traspasos | Configuración |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `chofer` |  | V |  |  |  |  |  |  |  |  |  |  |
| `coordinador_embarques` | V | V |  |  |  |  |  | G | G |  |  |  |
| `direccion` | V | V | V | V | V | V | V | V | V | V | V | G |
| `encargado_bodega` |  |  |  |  |  |  |  | G | G |  |  |  |
| `encargado_tienda` |  |  |  |  |  | V |  |  |  |  |  |  |
| `finanzas` | G | V | G | G | G | G |  | V | V | G | V | G |
| `jefe_marketing` |  |  |  |  |  |  |  |  |  |  | V |  |
| `marketing` |  |  |  |  |  |  |  |  |  |  | V |  |
| `repartidor` | V | V | G |  |  |  |  |  |  |  | V |  |

#### Punto de Venta · `/tienda`

| Rol | Tienda en Vivo | Etiquetas de anaquel | Promociones vendidas (quién vendió) | Arqueo ciego de caja | Control de Caducidades | Análisis de ventas | Verificador de precios | Caja (práctica) | Lista de faltantes | Retiros en caja | Checador de asistencia (kiosco) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `auditor_externo` |  |  |  |  |  |  |  |  |  | V |  |
| `auxiliar_compras` |  | G |  |  |  |  | V |  | G |  |  |
| `auxiliar_tienda` | V | V | G | G |  | V | V | G | G | G |  |
| `cajero` |  |  | G | G |  |  |  | G | G |  |  |
| `checador_kiosco` |  |  |  |  |  |  |  |  |  |  | G |
| `compras` |  |  |  |  |  |  |  |  |  | V |  |
| `direccion` | V | V |  | V | V | V | V | V | G | G |  |
| `encargado_tienda` | V | G | G | G | G | V | V | G | G | G |  |
| `etiquetas_anaquel` |  | V |  |  |  |  |  |  |  |  |  |
| `facturacion` |  |  |  |  |  |  | V |  |  |  |  |
| `finanzas` |  |  |  | G |  |  |  |  |  |  |  |
| `finanzas_operativo` |  |  |  | G |  |  |  |  |  |  |  |
| `gerente_compras` |  |  |  |  |  |  |  |  |  | V |  |
| `marketing` |  |  |  |  |  |  |  |  |  | V |  |
| `piso_tienda` | V | V | G | G | G | V | V | G | G | G |  |
| `prevencion` |  |  |  |  |  |  |  |  |  | V |  |
| `prevencion_auxiliar` |  |  |  |  |  |  |  |  |  | V |  |
| `promotor` |  |  |  |  | G |  |  |  |  |  |  |
| `promotor_ruta` |  |  |  |  | G |  |  |  |  |  |  |
| `supervisor` |  | V |  |  |  |  | V |  | G | V |  |
| `tesoreria` |  |  |  | G |  |  |  |  |  |  |  |
| `verificador_precios` |  |  |  |  |  |  | V |  | G |  |  |

#### Telemarketing · `/telemarketing`

| Rol | Telemarketing | Cotizaciones | Facturación de Telemarketing |
|---|---|---|---|
| `cajero` | G | G |  |
| `credito_cobranza` |  |  | V |
| `direccion` | V | G | V |
| `encargado_tienda` | G | G | V |
| `facturacion` |  |  | V |
| `gerente_compras` |  |  | V |
| `jefe_marketing` |  |  | V |
| `marketing` |  |  | V |
| `repartidor` |  |  | V |
| `supervisor` |  | G |  |
| `supervisor_ventas` |  | G | V |
| `telemarketing` | G | G | V |
| `vendedor_ruta` |  |  | V |
| `vendedor_telemarketing` | G | G | V |

#### Compras / Reabastecimiento · `/compras`

| Rol | Existencia | Temporadas | Calendario de compras | Citas con proveedores | Pedido | Red de abasto | Requisiciones | Órdenes de compra | Abiertas en Kepler | Órdenes de entrada | Revisión de facturas | Costo por proveedor | Costo estándar | Descuentos y apoyos | Hallazgos | Reclamos de recepción | Faltantes de piso | Proveedores | Categorías | Catálogo | Levantamiento de fichas | Catálogo digital | Obligaciones a proveedor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `administrativo` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `almacenista` |  |  | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `analisis_ventas` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `auditor_externo` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `auxiliar_compras` | G | V | G | G | G | G | G | G | G | G | G | V | V | G | G | G | G | G | G | V | V |  | G |
| `auxiliar_tienda` |  |  |  |  |  |  |  |  |  | G | V |  |  |  |  |  |  |  |  |  | V |  |  |
| `cajero` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `checador` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `compras` | G | G | G | G | G | G | G | G | G | G | G | V | V | G | G | G | G | G | G | V | V | G | G |
| `compras_operaciones` | G | V | G | G | G | G | G | G | G | G | G | V | V | G | G | G | G | G | G | V | V |  | G |
| `contabilidad` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `coordinador_embarques` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `credito_cobranza` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G | V |  |  |
| `direccion` | V | G | V | V | V | V | V | V | V | V | V | V | V | V | V | V | V | V | V | V | V |  | G |
| `encargado_bodega` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `encargado_tienda` | G |  | G |  | G | G | G | G | G | G | V | V | V | G | G | G | G | G | G |  | V |  | V |
| `etiquetas_anaquel` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `facturacion` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V | V |  |  |
| `finanzas` | G |  |  |  | G | G | G | G | V | G | V | V | V | G | G | G | G | G | G |  | V |  |  |
| `finanzas_operativo` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `gerente_compras` | G | G | G | G | G | G | G | G | G | G | G | V | V | G | G | G | G | G | G | G | V | G | G |
| `jefe_marketing` |  | G |  | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G | V |  |  |
| `marketing` | G | G |  | G | G | G | G | G | V | G | V | V | V | G | G | G | G | G | G | G | V |  |  |
| `piso_tienda` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `prevencion` | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `prevencion_auxiliar` | V |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `promotor` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `promotor_ruta` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `recursos_humanos` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `repartidor` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `supervisor` | G |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `supervisor_ventas` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `surtidor` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `telemarketing` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | G | V |  |  |
| `tesoreria` | G |  |  | G | G | G | G | G | V | G | V | V | V | G | G | G | G | G | G |  | V |  |  |
| `vendedor_ruta` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `vendedor_telemarketing` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |

#### Finanzas · `/finanzas`

| Rol | Bancos (conciliación) | Cobranza (comprobantes) | Crédito de clientes | Pagos a proveedor (comprobantes) | Pronto pago (descuento por pagar a tiempo) | Estado de cuenta de acreedores | Facturas fuera de norma | Caja General | Corte diario de Caja General | Caja Fuerte (CAOS) | Cuadre / Supervisor de movimientos | Calendario de pagos | Cuentas de pago a proveedor | Tareas de conciliación | Egresos contables | Ingresos contables | Cortes / Sucursales | Gastos (solicitudes, captura y evidencia) | Hallazgos | Pregúntale a Maat |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `analisis_ventas` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `auditor_externo` | V | V | V | V | V | V | V |  |  |  | V | V |  | V | V | V | V | V |  |  |
| `auxiliar_compras` |  |  |  |  |  |  |  |  |  |  |  |  | G |  |  |  |  | V |  |  |
| `auxiliar_tienda` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V | V |  |  |
| `cajero` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `compras` |  |  |  |  |  |  |  |  |  |  | G |  | G |  |  |  |  |  |  |  |
| `compras_operaciones` |  |  |  |  |  |  |  |  |  |  |  |  | G |  |  |  |  | V |  |  |
| `contabilidad` | G | G | V | G | V | V | G |  |  |  |  | G |  | G | V | V | V | G | G | G |
| `credito_cobranza` | G | G | G | G | V | V | V |  |  |  |  | G |  | G | V | V | V | G | G | G |
| `direccion` | V | V | G | V | V | V | G | G | V | G | V | G | V | V | V | V | V | V |  |  |
| `encargado_tienda` |  |  |  |  |  |  |  |  |  |  | V |  | V |  |  |  | V | V |  |  |
| `finanzas` | G | G | V | G | V | V | V | G | V | G |  | G |  | G | V | V | V | G | G | G |
| `finanzas_operativo` | G | G | V | G | V | V | V |  |  |  |  | G |  | G | V | V | V | G | G | G |
| `gerente_compras` | G | G | V | G | V | V | V |  |  |  | G | G | G | G | V | V | V | G | G | G |
| `jefe_marketing` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `marketing` | G | G | V | G | V | V | V |  |  |  | G | G |  | G | V | V | V | G | G | G |
| `prevencion` |  |  |  |  |  |  |  |  |  |  | G |  |  |  |  |  |  | V |  |  |
| `prevencion_auxiliar` |  |  |  |  |  |  |  |  |  |  | G |  |  |  |  |  |  |  |  |  |
| `promotor_ruta` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `supervisor` |  |  |  |  |  |  |  |  |  |  | G |  |  |  |  |  |  |  |  |  |
| `supervisor_ventas` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | V |  |  |
| `tesoreria` | G | G | V | G | V | V | V | G | V | G |  | G |  | G | V | V | V | G | G | G |

#### Presupuestos · `/presupuesto`

| Rol | Presupuesto | Tesorería · diagnóstico | Ingresos · estimado |
|---|---|---|---|
| `direccion` | G | V | V |
| `finanzas` | V | V | V |

#### Contabilidad · `/contabilidad`

| Rol | Listas SAT (EFOS 69-B / Art. 69) | CFDI | Libro de Compras (no asociados → TXT a ContPAQi) | Puente ContPAQi (egresos → póliza) | Facturación (emisión CFDI) | Conciliación fiscal | DIOT / IVA | Descarga masiva CFDI | Expediente de materialidad | Contabilidad electrónica | Cierre contable (qué mes falta) | Mi cierre (qué le toca a contabilidad) | Impuestos provisionales | Credenciales SAT (e.firma) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `auditor_externo` | V | V | V | V | V | V | V | V | V | V | V | V | V |  |
| `contabilidad` | G | V | G | G | G | G | V | G | G | G | V | G | V | G |
| `credito_cobranza` | G | V | G |  | G | V | V | G | G | G | V | G | V | G |
| `direccion` | V | V | V | V | V | V | V | V | V | V | V | V | V |  |
| `finanzas` | G | V | G | G | G | V | V | G | G | G | V | G | V | G |
| `finanzas_operativo` |  |  |  | G |  |  |  |  |  |  |  |  |  |  |
| `gerente_compras` | G | V | G |  | G | V | V | G | G | G | V | G | V | G |
| `marketing` | G | V | G |  | G | V | V | G | G | G | V | G | V | G |
| `tesoreria` |  |  |  | G |  |  |  |  |  |  |  |  |  |  |

#### Reparto / Última Milla · `/reparto`

| Rol | Despacho (tienda) | Entrega (repartidor) | Surtido |
|---|---|---|---|
| `almacenista` |  |  | G |
| `auxiliar_tienda` | V |  |  |
| `compras` |  |  | G |
| `coordinador_embarques` |  |  | V |
| `direccion` |  |  | V |
| `encargado_tienda` | V |  | G |
| `gerente_compras` |  |  | G |
| `marketing` |  |  | G |
| `prevencion` |  |  | V |
| `prevencion_auxiliar` |  |  | V |
| `repartidor` |  | V |  |
| `supervisor` |  |  | G |
| `surtidor` |  |  | G |

#### WhatsApp (bot)

| Rol | Bot conversacional |
|---|---|
| `auxiliar_tienda` | G |
| `direccion` | V |
| `encargado_tienda` | G |

#### Desarrolladores · `/desarrolladores`

_Ningún rol (salvo superadmin) tiene acceso._

#### Personal · `/rh`

| Rol | Asistencia | Incidencias y cierre semanal | Relojes checadores | Reclutamiento |
|---|---|---|---|---|
| `contabilidad` |  | V |  |  |
| `reclutamiento_asistencia` | G | G | G | G |
| `recursos_humanos` | G | G | G | G |

#### Tareas por puesto · `/tareas`

| Rol | Mis tareas del día | Tareas de mi equipo | Manual por puesto |
|---|---|---|---|
| `direccion` | V | V | G |
| `recursos_humanos` | V | V | G |

#### Vales de servicio · `/vales`

| Rol | Vales de servicio |
|---|---|
| `direccion` | G |
| `recursos_humanos` | G |

#### Mesa de Servicio · `/servicio`

| Rol | Reportar un problema | Atención de solicitudes | Coordinación y configuración | Reportes de la mesa |
|---|---|---|---|---|
| `administrativo` | V |  |  |  |
| `almacenista` | V |  |  |  |
| `analisis_ventas` | V |  |  |  |
| `auditor_externo` | V |  |  |  |
| `auxiliar_compras` | V |  |  |  |
| `auxiliar_tienda` | V |  |  |  |
| `cajero` | V |  |  |  |
| `cargador` | V |  |  |  |
| `checador` | V |  |  |  |
| `compras` | V |  |  |  |
| `compras_operaciones` | V |  |  |  |
| `contabilidad` | V |  |  |  |
| `coordinador_embarques` | V |  |  |  |
| `credito_cobranza` | V |  |  |  |
| `direccion` | V |  |  |  |
| `encargado_bodega` | V |  |  |  |
| `encargado_tienda` | V |  |  |  |
| `etiquetas_anaquel` | V |  |  |  |
| `facturacion` | V |  |  |  |
| `finanzas` | V |  |  |  |
| `finanzas_operativo` | V |  |  |  |
| `gerente_compras` | V |  |  |  |
| `jefe_marketing` | V |  |  |  |
| `marketing` | V |  |  |  |
| `piso_tienda` | V |  |  |  |
| `prevencion` | V |  |  |  |
| `prevencion_auxiliar` | V |  |  |  |
| `promotor` | V |  |  |  |
| `promotor_ruta` | V |  |  |  |
| `recursos_humanos` | V |  |  |  |
| `repartidor` | V |  |  |  |
| `supervisor` | V |  |  |  |
| `supervisor_ventas` | V |  |  |  |
| `surtidor` | V |  |  |  |
| `telemarketing` | V |  |  |  |
| `tesoreria` | V |  |  |  |
| `vendedor_ruta` | V |  |  |  |
| `vendedor_telemarketing` | V |  |  |  |

#### Pendientes de sucursal · `/sucursal`

| Rol | Pendientes de la sucursal | Personal de la sucursal |
|---|---|---|
| `administrativo` | V |  |
| `almacenista` | V |  |
| `analisis_ventas` | V |  |
| `auxiliar_compras` | V |  |
| `auxiliar_tienda` | V |  |
| `cajero` | V |  |
| `checador` | V |  |
| `compras` | V |  |
| `compras_operaciones` | V |  |
| `contabilidad` | V |  |
| `coordinador_embarques` | V |  |
| `credito_cobranza` | V |  |
| `direccion` | V |  |
| `encargado_bodega` | V |  |
| `encargado_tienda` | V |  |
| `etiquetas_anaquel` | V |  |
| `facturacion` | V |  |
| `finanzas` | V |  |
| `finanzas_operativo` | V |  |
| `gerente_compras` | V |  |
| `jefe_marketing` | V |  |
| `marketing` | V |  |
| `piso_tienda` | V |  |
| `prevencion` | V |  |
| `prevencion_auxiliar` | V |  |
| `promotor_ruta` | V |  |
| `recursos_humanos` | V |  |
| `repartidor` | V |  |
| `supervisor` | V |  |
| `supervisor_ventas` | V |  |
| `surtidor` | V |  |
| `telemarketing` | V |  |
| `tesoreria` | V |  |
| `vendedor_ruta` | V |  |
| `vendedor_telemarketing` | V |  |

### App: App Vendedor

Acceso único `VENDOR_APP_ACCESS` → `marketing`, `promotor_ruta`, `repartidor`, `supervisor_ventas`, `vendedor_ruta`

### App: Portal B2B

Acceso único `PORTAL_B2B_ACCESS` → `customer_b2b`

## 5. Restricciones y separación de funciones

### 5.1 Reglas que todo módulo debe respetar

1. **Quien prepara no autoriza.** Las acciones de control (`*_AUTORIZAR`, `*_VALIDAR`, `*_APROBAR`)
   son una clave aparte del `_GESTIONAR` y se reparten a pocos roles. Ej.: Calendario de Pagos —
   `FINANCE_PAYMENTS_GESTIONAR` prepara, `FINANCE_PAYMENT_CALENDAR_AUTORIZAR` libera (fuera de todo
   grupo de plantilla para que nadie lo reciba "de paquete"). Ej.: Entradas — `COMPRAS_ENTRADAS_GESTIONAR`
   ≠ `COMPRAS_ENTRADAS_VALIDAR`.
2. **Quien audita no opera lo que audita.** Prevención/auditor externo reciben los módulos ajenos en
   **sólo-VER**.
3. **Conteo ciego.** Quien cuenta inventario (`almacenista`) tiene `COMMERCIAL_INVENTORY_CONTAR` pero **no**
   `_SUPERVISAR`: ese endpoint devuelve el teórico y rompería el conteo.
4. **El permiso abre, el alcance filtra.** La tienda ve sólo su sucursal vía `role_scopes`
   (`warehouse = own`), no con un permiso `_VER_ALL`.
5. **Externos encerrados.** `customer_b2b` sólo entra al Portal; `auditor_externo` tiene vencimiento
   (`users.expires_at`) y `mode_write = none`.
6. **Un permiso declarado no está entregado** hasta que una migración lo **reparte** en prod
   (lección LC.6.2: módulo en prod que nadie podía abrir).
7. **No pisar un `false` explícito** al repartir: es una decisión de alguien en `/admin/roles`.
8. **Claves a todos sin destino** (`SERVICIO_REPORTAR`): se reparten a todos pero no abren un
   espacio, o rompen la auto-entrada de `/projects`.

### 5.2 Permisos sensibles: quién los tiene hoy

| Permiso | Qué hace | Roles que lo tienen (sin superadmin) |
|---|---|---|
| `AUTOABASTO_AUTORIZAR` | Autorizar abasto (dentro del tope) | `auxiliar_compras`, `compras`, `compras_operaciones`, `direccion`, `encargado_tienda`, `finanzas`, `gerente_compras`, `marketing`, `tesoreria` |
| `COMMERCIAL_COMMISSIONS_APROBAR` | Aprobar comisiones de ruta | `direccion` |
| `COMMERCIAL_INVENTORY_RECONCILIAR` | Reconciliar inventario físico | `compras`, `gerente_compras`, `supervisor` |
| `COMMERCIAL_INVENTORY_SUPERVISAR` | Supervisar inventario físico | `compras`, `gerente_compras`, `marketing`, `supervisor` |
| `COMMERCIAL_PAYMENTS_REVERSAR` | Reversar Cobros | `credito_cobranza`, `encargado_tienda`, `gerente_compras`, `marketing` |
| `COMPRAS_ENTRADAS_VALIDAR` | Validar Órdenes de entrada | `auxiliar_compras`, `compras`, `compras_operaciones`, `encargado_tienda`, `finanzas`, `gerente_compras`, `tesoreria` |
| `COMPRAS_PLAZOS_AUTORIZAR` | Autorizar plazos de pago a proveedor | `compras`, `direccion`, `gerente_compras` |
| `COMPRAS_REQUISICIONES_AUTORIZAR` | Autorizar Requisiciones | **nadie** |
| `FINANCE_CAJA_AUTORIZAR` | Autorizar corte de Caja General | `direccion`, `tesoreria` |
| `FINANCE_PAYMENT_CALENDAR_AUTORIZAR` | Autorizar Calendario de Pagos | `direccion` |
| `FINANCE_PEDIDOS_AUTORIZAR` | Autorizar pedidos de telemarketing | `credito_cobranza`, `direccion` |
| `LOGISTICS_TARIFAS_AUTORIZAR` | Autorizar tarifas de logística | `direccion` |
| `PRESUPUESTOS_APROBAR` | Aprobar Presupuestos | `direccion` |
| `ROLES_CONFIGURAR` | Configurar Roles y Funciones | **nadie** |
| `SUPERVISOR_AI_APROBAR` | Aprobar acciones del Supervisor AI | **nadie** |
| `USUARIOS_GESTIONAR` | Gestionar Usuarios | `recursos_humanos` |
| `USUARIOS_PASSWORDS` | Resetear Contraseñas | `recursos_humanos` |

### 5.3 Huecos medidos

- **Puestos sin rol propuesto:** 50 de 97 (53 puestos tienen gente).
  Mientras `default_role` esté vacío, dar de alta a alguien en ese puesto **no le propone nada**.
- **Personas cuyo rol no es el que propone su puesto:** 38.
- **Personas activas sin puesto:** 114.
- **Roles sin ninguna persona (ni principal ni complemento):** `cargador`, `checador`.
- **Ajustes por persona (`user_permissions`):** 1241 que agregan, 202 que quitan.
  Cada uno es una excepción que no se ve en la matriz de roles.

- **Permisos que ningún rol tiene (sólo superadmin):** 19. Si el módulo ya está en prod, nadie más lo puede abrir:

| Permiso | Qué hace |
|---|---|
| `ALMACEN_PEDIDOS_PREVENTA_VER` | Ver tablero de pedidos: sólo preventa (Almacén) |
| `COMMERCIAL_MAP_PROSPECTS_GESTIONAR` | Gestionar Prospección |
| `COMPRAS_REQUISICIONES_AUTORIZAR` | Autorizar Requisiciones |
| `DEV_PROJECTS_GESTIONAR` | Dar de alta y editar proyectos de desarrollo |
| `DEV_PROJECTS_VER` | Ver proyectos de desarrollo |
| `FINANCE_CAJA_VENTANILLA` | Trabajar Caja General en la Ventanilla |
| `FINANCE_CORTES_CONVERTIR` | Convertir tickets sin factura |
| `FINANCE_EXPENSES_HISTORIAL_TODOS` | Ver el historial de gastos de TODOS |
| `HR_EXPEDIENTE_GESTIONAR` | Gestionar el expediente de las personas |
| `HR_EXPEDIENTE_VER` | Ver el expediente de las personas |
| `HR_PREREGISTRO_CAPTURAR` | Completar el registro de los nuevos del checador |
| `LOGISTICS_PAYROLL_GESTIONAR` | Gestionar Liquidaciones |
| `NIVELACION_GESTIONAR` | Gestionar traspasos |
| `NIVELACION_VER` | Ver Nivelación de inventarios |
| `PREVENTA_COBRAR_EN_KEPLER` | Cobrar la preventa en Kepler (escribe el ticket) |
| `ROLES_CONFIGURAR` | Configurar Roles y Funciones |
| `SERVICIO_ATENDER` | Atender solicitudes de servicio |
| `SERVICIO_COORDINAR` | Coordinar la Mesa de Servicio |
| `SUPERVISOR_AI_APROBAR` | Aprobar acciones del Supervisor AI |

- **Módulos a los que sólo entra superadmin:** Configuración de la suite › Expediente de las personas (documentos) · Almacén › Nivelación de inventarios · Desarrolladores › Proyectos · Mesa de Servicio › Atención de solicitudes · Mesa de Servicio › Coordinación y configuración · Mesa de Servicio › Reportes de la mesa · Pendientes de sucursal › Personal de la sucursal


## 6. Checklist para un módulo nuevo

1. **Decidir el acceso con esta matriz:** qué puestos lo usan → qué roles (§2/§3) → quién VE, quién
   GESTIONA y si hay una acción de control que deba ir aparte (§5.1 regla 1).
2. **Clave en el enum** `libs/contracts/src/authz/permissions.ts`: `<MODULO>_VER` + `<MODULO>_GESTIONAR`
   (+ `_AUTORIZAR`/`_VALIDAR` si aplica). Nombre en inglés snake_case mayúscula.
3. **Etiqueta** en `permission-meta.ts` (si no, sale la clave cruda en "Otros").
4. **Ubicarlo en `authz-tree.ts`** (proyecto → módulo con `route`, `view`/`manage`). Sin esto no se
   puede otorgar desde `/admin/roles` y falla `database/tests/test-authz-route-coverage.js`.
5. **Proyecto nuevo** → darle casa en `suite-map.ts` (o falla `suite-map.spec.ts`).
6. **Backend:** `@RequirePermissions(...)` en **toda** ruta de escritura (sin decorador queda abierta a
   cualquier autenticado).
7. **Frontend:** `permissionGuard` en la ruta + el ítem de navegación gateado con la misma clave.
8. **Alcance:** si los datos son por sucursal/zona/cliente, filtrar con `ScopeService`; revisar que los
   roles que lo reciben tengan su fila en `identity.role_scopes`.
9. **Migración de reparto** (`database/migrations-newdb/`): idempotente, `SET LOCAL lock_timeout`,
   `permissions -> 'CLAVE' IS NULL` (no el operador `?`), **derivada del estado vivo** (los roles de §3,
   no las plantillas de `role-presets.ts`), sin pisar `false`. Ejemplo:
   `20261005210000_grant_finance_cortes_ver_tienda.js`.
10. **Aplicar en prod + re-login** de los usuarios afectados.
11. **Regenerar esta matriz** (`npm run docs:matriz-accesos`) y commitearla con el módulo.
