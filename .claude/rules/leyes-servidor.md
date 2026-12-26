---
paths:
  - "database/**"
  - "apps/api/**"
  - "libs/**/*.ts"
  - "ops/prod/**"
---

> Se carga sola al tocar datos, dominio o servidor. Vivían en `CLAUDE.md` hasta el 2026-12-24 (ADR-138). ⛔ Los números
> no cambian y la cifra de una ley no se borra: es lo que impide racionalizarla.
> ✅ la frena un candado · ◐ en parte · ⬜ todavía es intención, se cumple a mano y se declara.

# Leyes 1 a 8 — dato, dominio y escritura

**C0 · Dato**
1. **Una sola fuente.** El dato del ERP sale de `kepler_ods` por vista; nada se copia. Una fuente nueva no se
   adivina: se contrasta contra un testigo y se prueba la unidad ([`ERP_KEPLER.md`](../../docs/ERP_KEPLER.md) §5).
   — *Una tabla de cobranza quedó vacía en prod porque su importer nunca corrió.* ◐
2. **Toda magnitud dice qué es y viaja en un solo tipo**: el dinero, con su moneda y si lleva impuestos (en compras,
   con impuestos desde el pedido); la cantidad, con su unidad, su factor y su equivalente en la unidad base; la
   fecha, con su zona. Se convierte en un solo lugar. — *El factor de caja del ERP coincide con el del catálogo en
   el 4.1 % de los casos.* ◐ `check:montos`, `check:unidades`

**C1 · Dominio**
3. **Todo documento es una máquina de estados.** Lo asentado no se edita ni se borra: se cancela o se revierte con
   otro documento. Ningún estado se queda sin salida; cada cambio dice quién, cuándo y por qué; la transición pasa
   por un solo método del servidor, en todos los caminos que escriben. — *Pagos tenía 104 de 109 detenidos en un paso.* ⬜
4. **Cada peso y cada pieza cuadra con tres controles**: la suma, uno por cada documento y un testigo externo. Un
   documento se salda, no se consume. — *Con el predicado roto, 1,107 de 1,119 seguían cuadrando.* ◐ Cuadre 3 vías
5. **Una regla de negocio es un dato con dueño y vigencia**, nunca un número ni un folio escrito en el código.
   — *Quién recuenta se decidió en vivo, y el folio quedó escrito en el código.* ⬜

**C2 · Escritura e integración**
6. **Toda escritura es completa o no ocurre, y repetirla no duplica**: llave de idempotencia, y lo que dispara sale
   por una bandeja en la misma transacción. Un endpoint que escribe no está probado hasta que corrió contra base
   real, con el rol de la app y con lo que manda la pantalla; al agregar `NOT NULL` o cambiar una PK se recorren
   todos los caminos que insertan. — *Un arqueo quedó 8 días en cero filas por una columna que sólo un camino llenaba.* ◐
7. **Lo que se hace en la Suite, la Suite lo escribe en Kepler.** Ningún módulo se entrega «para capturarlo a mano».
   - **Nace completa:** cada escritura trae su cancelación, su interruptor por sucursal
     (`commercial.kepler_push_switch`), su tope diario y su bitácora.
   - **Se enciende por escalera:** ensayo con `ROLLBACK` desde `md` → un documento real en una sucursal → un día con
     tope 5 → todas. Nunca se prueba con documentos falsos en Kepler vivo.
   - **Se enciende junto con la orden de dejar de teclearlo.** — *Sin esa orden, la tienda habría tecleado después
     37 de 49 cobros de la Suite.*
   - **Lo apagado más de 14 días se enciende o se retira.** — *El 2026-12-24, 13 de 32 tipos de escritura estaban
     apagados en todas las sucursales.*
   - **Cada frontera tiene contrato**: entre módulos, sólo por lo que el módulo publica; con el ERP, ContPAQi o el
     banco, por una capa que traduce y no decide. — *74 claves de cliente son dos clientes distintos según la base.* ◐
8. **El permiso es una llave por acto y se reparte** (un módulo no está entregado hasta que su permiso está repartido
   en prod), **y el aislamiento por tenant se prueba**: tablas nuevas con `tenant_id` UUID NOT NULL y campos de
   auditoría, vistas con `security_invoker`, `SET LOCAL`, índices únicos con `tenant_id`, y nunca probar como
   superusuario. — *72 vistas leen tablas con RLS como superusuario: con un tenant no fugan; con el segundo, sí.* ◐

Los cambios de `role_permissions` (JSONB) se comparan con `permissions -> 'KEY' IS NULL`, no con `?`.
