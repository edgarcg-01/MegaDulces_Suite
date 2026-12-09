# Fase XX — <nombre>

> Plantilla. Copiá este archivo a `FASE_XX_<NOMBRE>.md` y borrá esta línea.
> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: <una frase: qué cambia y para quién>
MÉTRICA:  <nombre del número> — HOY: <valor MEDIDO, con fecha> → META: <valor> para <fecha>
CAPA TOPE: C0 | C1 | C2 | C3 | C4
ÁREA:      Comercial | Finanzas | Logística | RH | Plataforma | Trade
DUEÑO:     <nombre>
ESTADO:    ⬜ | 🔨 | 🧪 | 🚀 | ✅ | ⏸️ | ❌
```

⛔ Sin el «HOY» medido, la fase **no se abre** — queda ⬜ y su primer item es medirlo.
⛔ Antes de pasar a 🔨: **fila en el estado de las fases** (arriba de `00_ROADMAP_FASES_DETALLE.md`, entre marcadores). Sin fila, la fase no existe.
⛔ Antes de pasar a 🔨: **dueño y fecha de cierre comprometida**. El tope de 4 fases se retiró el 2026-11-27 (método §3).
⛔ Antes de pasar a 🔨: **la ficha de §0, firmada por Edgar**. Sin ficha no se escribe código.

---

## 0. Ficha — antes de la primera línea de código

Cómo se llena: [método §A.4](../../METODO_DE_TRABAJO.md#a4-la-ficha). Una fase es «grande» por definición (§A.5).

| | |
|---|---|
| **Acto** | <qué se tiene que poder hacer al terminar, en una frase sin «y»> |
| **Quién** | <cada papel que lo usa · en qué equipo · dónde · cuántas personas> |
| **Cuándo** | <fecha de uso real; si es un evento con gente a la vez: veda D-7, ensayo D-2, día D sólo el arreglo pedido> |
| **Tamaño** | <las cinco preguntas de §A.5, con su respuesta> |
| **Datos** | <de dónde sale cada dato, medido hoy; cada cantidad con unidad, factor y testigo> |
| **Heredado** | <qué piezas existentes toca y qué hacen hoy que pueda chocar> |
| **Decisiones** | <D1…Dn de Edgar, cada una con recomendación; y lo que esto no puede resolver> |
| **Rebanadas** | <en qué orden se entrega y quién usa cada una primero> |
| **Pruebas** | <qué fallas y escenarios se simulan, a qué escala, y la fecha del simulacro con gente (método §A.3b)> |
| **Firma de Edgar** | <fecha, o «pendiente»: sin ella la fase no pasa a 🔨> |

---

## 1. Qué problema resuelve

<El hecho medido que la motiva — no la idea. Un número, una fecha, y qué cuesta hoy.>

---

## 2. Qué NO incluye

<Lo que alguien va a suponer que entra y no entra. Escribirlo ahorra el malentendido.>

---

## 3. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| XX.0.1 | <vista `derive-no-copy` sobre `kepler_ods.…`> | ⬜ | <testigo independiente, mismo grano> |

⛔ Sin importer. Unidad probada de ambos lados. Lo que no se pudo verificar **se declara**, nunca se dibuja como 0.

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| XX.1.1 | <regla en `libs/<dominio>`> | ⬜ | |

### C2 · API
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| XX.2.1 | <endpoint> | ⬜ | sí/no | <⛔ si escribe, obligatoria, con el payload de la pantalla> |

### C3 · UI
| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| XX.3.1 | <pantalla> | ⬜ | <N → N, sin fallas nuevas> |

⛔ Cargar la skill `diseno` **antes** de tocar el primer archivo. Permiso propio + entrada de sidebar. <500 ms.
⛔ **Antes del primer item C3:** sección «Observaciones de diseño UI — revisión del plan» al final de este doc ([`auditoria-diseno` §9](../../../.claude/skills/auditoria-diseno/SKILL.md)). Sus 🔴 se vuelven items de esta tabla.

---

## 4. Decisiones (→ ADR)

| # | Decisión | ADR | Fecha |
|---|---|---|---|

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|

⛔ Un bloqueo sin dueño no es un bloqueo, es un item olvidado.

---

## 6. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla; los escenarios de falla **simulados con su control y a escala real**, y el simulacro con gente **aprobado** (método §A.3b)
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + estado de las fases del roadmap al día
- [ ] 7. **En prod y ya lo usó la persona que lo va a usar**, o escrito por qué no y qué falta
- [ ] 8. **Ninguna advertencia abierta**: cada NO MEDIDO o riesgo es un candado o una firma de Edgar, y cada lección apunta a su estructura

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
