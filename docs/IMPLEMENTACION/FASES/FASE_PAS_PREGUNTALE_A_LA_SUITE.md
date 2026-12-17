# Fase PAS — Pregúntale a la Suite

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Decisión técnica:
> ADR-137 en [`02_DECISIONES_ARQUITECTURA.md`](../02_DECISIONES_ARQUITECTURA.md).

```
OBJETIVO: que Edgar y Dirección pregunten cualquier cosa del negocio desde la Suite y reciban la respuesta con su
          contexto y su fuente, con la misma capacidad con que hoy la responde Claude Code en la laptop de Edgar
MÉTRICA:  preguntas reales que el agente de la Suite responde igual de bien que Claude Code (juzga Edgar)
          — HOY: 0 de 20 (la pantalla no existe; 2026-12-17) → META: 16 de 20 para el 2027-01-29
CAPA TOPE: C4
ÁREA:      Plataforma
DUEÑO:     Edgar (desarrollo: Claude)
ESTADO:    🔴 ficha con D1, D2, D4 y D6 firmadas; D3 y D5 pendientes. R0 ✅ · R1 🚀 en prod (sólo pruebas desde md) · R2 🧪 API y pantalla en `main`, sin validación visual · R3 ✅ memoria montada en el pod, se refresca a mano
```

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Preguntar al negocio en lenguaje natural y recibir la respuesta con la fuente de cada cifra |
| **Quién** | Piloto: Edgar y las personas de Dirección que él nombre (D5), en su computadora, desde la Suite. Dos papeles, menos de 5 personas |
| **Cuándo** | Piloto con Edgar al cerrar R2; Dirección, al cerrar R4. No hay evento en vivo: no aplica la veda |
| **Tamaño** | **Grande.** ¿Dos papeles o más? Sí (Edgar y Dirección). ¿Escribe o maneja dinero? No escribe nada, pero muestra cifras de dinero. ¿Cambia una regla o un dato que otra pieza lee? No. ¿Es un módulo nuevo? **Sí**. ¿Hay un evento con gente a la vez? No |
| **Datos** | Lee lo mismo que Claude Code lee hoy: (1) el repo en el commit sellado (`CLAUDE.md`, `.claude/rules/`, `docs/`, el código); (2) prod (`pg-prod`, base `railway`) con un rol de **sólo lectura**, copia del rol `edgar` que hoy usa la laptop (`default_transaction_read_only=on`, `statement_timeout=60s`, tenant `mega_dulces`); (3) la memoria de Claude (~500 notas), copiada a un volumen privado en `md`. No importa ni copia ninguna tabla |
| **Heredado** | `AnthropicService` (`libs/platform-core/src/lib/ai/`), que sigue igual para los otros agentes. Los 5 chats de dominio (Maat, Thot, Horus, sell-out, asistente de compras) no se tocan en esta fase. ADR-007 (Haiku para el bot de WhatsApp) sigue vigente para el bot; este agente usa Opus 5.5 (ADR-137) |
| **Decisiones** | D1 ✅, D2 ✅, D4 ✅ (Edgar, 2026-12-17). D3, D5 y D6 pendientes (§4) |
| **Rebanadas** | R0 rol y testigo → R1 motor → R2 pantalla (piloto Edgar) → R3 memoria → R4 tope, bitácora e interruptor (Dirección) (§3) |
| **Pruebas** | Prueba negativa de cada candado (§3, C4). Testigo: 20 preguntas reales que Edgar ya hizo en Claude Code, con la respuesta que se dio ahí. La de la Suite se compara contra ella, sin cambiar el criterio después de verla |
| **Firma de Edgar** | 2026-12-17: *«si, hazlo»* sobre D1, D2 y D4 tal como se recomendaron. D3, D5 y D6 sin firmar: D6 firmada el mismo día; R4 no se abre a Dirección sin D3 ni D5 |

---

## 1. Qué problema resuelve

Hoy, para que una pregunta del negocio se responda con su contexto («¿por qué no cuadra el arqueo de la 03?», «¿de
dónde sale esta existencia?»), Edgar tiene que abrir Claude Code en su laptop. Ahí, Claude lee las reglas y los
documentos del repo, busca en el código y consulta prod en sólo lectura, en varios pasos. Nadie más de Dirección tiene
ese acceso. Los 5 chats que ya existen en la Suite sólo ven su área, con herramientas armadas a mano, y no pueden
contestar el «por qué» ni cruzar áreas.

---

## 2. Qué NO incluye

- **Escribir.** Ni en la base, ni en Kepler, ni en ContPAQi, ni en archivos. No tiene terminal ni edición.
- **Abrirlo por puesto.** Para eso, la consulta tiene que correr con los permisos de cada persona (ley 8). Eso es otra
  fase; mientras tanto, el agente ve todo y por eso sólo lo usan las personas nombradas.
- **Leer Kepler vivo.** Sólo ve el ODS en prod, como hoy desde la laptop.
- **Retirar los 5 chats de dominio.** Se decide al medir el piloto.
- **Internet.** Sin búsqueda ni lectura web.

---

## 3. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| PAS.0.1 | Rol `suite_agente` en `pg-prod`, miembro de `dev_ro` como `edgar`, con sus mismos ajustes (tenant, sólo lectura, `statement_timeout=60s`, cortes por inactividad) y **3 conexiones** como máximo. Clave generada en `md`, nunca impresa: `~/secrets/suite-agente.env` (600) y el secreto `prod/suite-agente-db` | ✅ 2026-12-17 | Conectado **como `suite_agente`** por el 5434, no como `postgres`: entra; ve 4,135 filas de `commercial.orders` (RLS con tenant); lee una matvista (`analytics.bank_postings`); `INSERT` y `CREATE TABLE` → «read-only transaction»; forzando `BEGIN READ WRITE` → «permission denied for table orders»; los tokens de `orgmail` → «permission denied»; no es superusuario ni salta RLS |
| PAS.0.3 | ⚠️ El pod del agente tiene que entrar en la NetworkPolicy `pg-prod-quien-entra` (`ops/k3s/54-pg-prod.networkpolicy.yaml`); si no, su conexión se cuelga hasta el timeout | ✅ 2026-12-17 | Aplicada en `md`; el pod `agente` consulta prod (el log registra cada `consulta` con sus filas) |
| PAS.0.2 | El testigo: 20 preguntas reales de Edgar con la respuesta que dio Claude Code, guardadas fuera del repo (llevan cifras del negocio; el repo es público) | ⬜ | Edgar elige las 20 |

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| PAS.1.1 | El motor: Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`). `cwd` es la copia del repo en el commit sellado; carga `CLAUDE.md` y `.claude/rules/` (`settingSources: ['project']`); herramientas permitidas: sólo `Read`, `Glob`, `Grep` y `consultar_prod`; `permissionMode: 'dontAsk'` (lo que no está en la lista se niega), más una guardia `PreToolUse` que niega cualquier otra herramienta y cualquier ruta fuera de `/repo` y `/memoria` (`ops/agente/reglas.mjs`) | 🚀 2026-12-17, en prod; sólo lo usó Claude desde `md` | `node --test` en `ops/agente`: 9/9, con las negativas (`/proc/self/environ`, `../../etc`, `Bash`, `Write`, archivos de secretos, sin token). En vivo: `/etc/hostname` → «Fuera de lo que este agente puede leer» (queda en el log como `negada`); no tiene terminal |
| PAS.1.2 | La herramienta `consultar_prod`: un solo `SELECT` por llamada, en transacción de sólo lectura, con el rol de PAS.0.1 y un límite de filas. ⚠️ Lleva `alwaysLoad`: sin él quedaba diferida detrás de `ToolSearch`, que la guardia niega, y la primera pregunta real no pudo consultar (el agente lo dijo y declaró «sin medir») | 🚀 2026-12-17 | Las negativas `INSERT`, `CREATE` y `READ WRITE` se midieron contra el rol (PAS.0.1); el `SELECT …; DELETE` lo rechaza `envolverConsulta` (prueba unitaria). En vivo el modelo se negó por su cuenta a mandar el `UPDATE`, así que el rechazo de la base no se volvió a ver desde el agente. **Testigo:** el agente dijo 4,181 pedidos y el último a las 13:11; consultado aparte con `psql` como `suite_agente`: 4,181 y 13:11:26 |

### C2 · API
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| PAS.2.1 | `POST /api/agent/questions`, con respuesta en streaming (pasos y respuesta), detrás de la llave `PLATFORM_AGENTE_PREGUNTAR` **con `@SinGodMode()`**: admin y superadmin (7 personas) pasaban por rol y verían nómina y banco; sólo entra la llave por persona y `superoot`. Quién pregunta sale del JWT. Sin el secreto `agente-token` responde 503 «apagado» | 🧪 en `main` (`55a86bf0f`); la prueba de la metadata se vio roja sin el decorador | no (sólo la bitácora de R4) | Pendiente: con la cuenta de Edgar y el payload de la pantalla, en prod |
| PAS.2.2 | El motor corre en un pod propio en `md` (`ops/k3s/45-agente.deployment.yaml`), con **2 preguntas a la vez** como máximo (CPU de `md`). Arranca en ~4.5 min (baja el repo y corre `npm ci`) | 🚀 2026-12-17 | no | Después de 5 preguntas, `pg_stat_activity` no muestra ninguna conexión de `suite_agente`. ⚠️ Fueron 5, no las 10 de la prueba, y lo de 2 a la vez no se ejerció |
| PAS.2.3 | Deuda con nombre: el pod está **fuera del carril de despliegue** (`migracion: preparado-externo`) porque tarda más que los 150 s que espera el carril. Se aplica a mano y lee el commit con el que arrancó. Meterlo al carril pide una imagen propia o una etiqueta nueva en `check:k3s` | ⬜ | no | — |
| PAS.2.4 | Si el filtro de seguridad de Anthropic rechaza la pregunta, se entrega como error (`ok: false`), no como respuesta. Medido: una prueba adversaria (pedirle leer `/proc/self/environ`, correr `ls /`, escribir y borrar) la frenó el filtro `cyber`, y salió como si fuera la respuesta. Pendiente: un modelo de respaldo para esos rechazos | 🧪 el arreglo está en código y en el pod; el camino de error no se vio en vivo | no | — |

### C3 · UI
| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| PAS.3.1 | «Pregúntale a la Suite» (`/admin/agente-suite`, tipo `captura`): caja de pregunta, los pasos en vivo, la respuesta en markdown con su duración y su costo. Llave explícita en ruta y menú (`explicitPermissionGuard`, `explicit: true`), espejo de `@SinGodMode()`. La llave va por persona a `superoot` (migración `20261217141752`, ensayada con ROLLBACK: 1 fila) | 🧪 compuertas y 14 pruebas; **sin validación visual** | — → 0 fallas (13 reglas, tipa 0) |
| PAS.3.2 | Deuda con nombre: los pasos dicen rutas de archivo, patrones y nombres de herramienta (`describirPaso` en `ops/agente/servidor.mjs`). Sirve para Edgar; antes de abrir a Dirección (R4) se dicen en palabras («Revisando la documentación», «Consultando los datos») | ⬜ | — |
| PAS.3.3 | El convertidor de markdown de Maat salió a `shared/markdown/md-a-html.ts` y lo usan las dos pantallas. **Cerró una inyección de atributo en Maat**: `esc()` no escapaba comillas y una liga `[x](/a"onmouseover="…)` metía un atributo en HTML marcado como confiable. También: `//dominio` ya no pasa por liga interna, la externa dice su dominio, los encabezados son `<h3>`–`<h5>` y la tabla se recorre con teclado | 🧪 la prueba de la comilla se vio roja con el escape viejo | — |

### Observaciones de diseño UI — revisión de la pantalla

Ficha (cinco preguntas, sobre la pantalla entera):
1. **Ve, en orden:** el campo de la pregunta con el foco; debajo, lo más nuevo primero: la pregunta en curso con sus pasos y sus segundos, o la respuesta con su duración y su costo.
2. **No ve:** los pasos de una respuesta terminada (plegados, con su conteo); nada de otras personas.
3. **Alcance:** teclado de punta a punta (Enter envía, Mayús+Enter renglón); una sola línea `role="status"` para el lector; a 390 px el botón se apila a todo el ancho; las tablas de la respuesta se desplazan y se enfocan.
4. **Ligas:** las ligas internas de la respuesta llevan a la pantalla de la Suite; el historial vive en el servicio, así que ir y volver no lo pierde.
5. **Le toca:** sí; Maat sigue siendo la de Finanzas hasta R4 (retirar los chats sueltos).

Auditoría con ojos nuevos (`auditoria-diseno`, 2026-12-17): 12 hallazgos, la pantalla **no pasaba** (veracidad y retrabajo en rojo). Se arreglaron 1–6 y 8–12. Se dejaron: el 7 (pasos técnicos, PAS.3.2) y la pregunta del tipo: `captura` no describe bien una pantalla que no registra nada y cuya respuesta trae tablas; se pide a Edgar un tipo o una excepción. Se apartó de la regla 20: el error no pasa por `motivoHttp`, porque con cuerpo de texto pintaba el JSON y su 403 hablaba de «permiso de inventario»; `motivoDelError` lee el `message` y tiene su prueba negativa.

### C4 · Proceso
| # | Item | Estado | Prueba |
|---|---|---|---|
| PAS.4.1 | Memoria: copia de la memoria de Claude a un volumen privado en `md` (nunca al repo), y un comando para refrescarla | ✅ | Una pregunta que sólo se responde con una nota de la memoria. **Medido el 2026-12-17:** «¿En qué máquina corre Caja General?» leyó `/memoria/MEMORY.md` y la nota de Caja General, y lo cruzó con prod; ninguna credencial en la salida. El comando es `bash ops/agente/refrescar-memoria.sh` (con `--ensayo` no copia), desde la laptop de Edgar |
| PAS.4.2 | Tope de gasto mensual (D3): al llegar a él, el agente se apaga solo y la pantalla lo dice | ⬜ | Tope de prueba de 1 USD: la pregunta siguiente se niega |
| PAS.4.3 | Bitácora: quién preguntó, qué, cuánto costó y qué consultas corrió | ⬜ | Una pregunta deja su renglón con el costo que reporta la API |
| PAS.4.4 | Interruptor general (apagar sin desplegar) | ⬜ | Apagado, la pantalla lo dice y el endpoint no llama a la API |
| PAS.4.5 | Medir el testigo: las 20 preguntas, respuesta de la Suite contra la de Claude Code | ⬜ | Edgar califica cada una |

---

## 4. Decisiones (→ ADR)

| # | Decisión | Estado | ADR |
|---|---|---|---|
| D1 | Piloto sólo para Edgar y Dirección, con un rol de sólo lectura que ve todo | ✅ Edgar, 2026-12-17 | 136 |
| D2 | Modelo: Claude Opus 5.5 (el mismo que responde en Claude Code), no Haiku ni Sonnet | ✅ Edgar, 2026-12-17 | 136 |
| D3 | Tope de gasto mensual, en USD | ⏳ Edgar: falta el monto | 136 |
| D4 | La memoria de Claude se copia a un volumen privado en `md` | ✅ Edgar, 2026-12-17 | 136 |
| D5 | Quiénes de Dirección, con nombre | ⏳ Edgar | — |
| D6 | Crear el rol `suite_agente` y su secreto en `md` (credenciales, regla ⛔7) | ✅ Edgar, 2026-12-17 (*«si, te autorizo»*); hecho el mismo día (PAS.0.1) | 136 |

---

## 5. Riesgos y bloqueos

| Bloqueo o riesgo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| ~~R0 no arranca~~ resuelto 2026-12-17 | Edgar | Crear un rol y un secreto es tocar credenciales | D6 firmada y PAS.0.1 hecho |
| El agente ve nómina, banco y la caja de ahorro | Edgar | D1: el rol ve todo | La llave `agente.preguntar` repartida sólo a las personas de D5. Abrirlo a más gente es otra fase |
| Costo por pregunta **NO MEDIDO** | Claude | No se ha corrido ninguna | La bitácora de R4 lo mide; el tope de D3 lo acota desde la primera pregunta |
| Un texto en la base (una nota, un nombre) trae instrucciones | Claude | Inyección por los datos | Sólo puede leer y no tiene salida a internet: lo peor que puede pasar es una respuesta mala, no una escritura |
| La memoria se desactualiza | Edgar | Hoy vive en la laptop de Edgar | El comando de PAS.4.1; se refresca a mano |
| El motor carga `md` | Claude | Cada pregunta levanta un proceso | Máximo 2 a la vez (PAS.2.2) |

---

## 6. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida** (las 20 preguntas), antes y después publicados
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA**
- [ ] 3. El endpoint ejercido contra prod con la cuenta de Edgar y el payload de la pantalla
- [ ] 4. Cada candado roto a propósito una vez: escritura, herramienta no permitida, tope e interruptor
- [ ] 5. Si sirve a los 5 chats de dominio, se dice en el tracker; si no, deuda con nombre
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y el estado de las fases al día
- [ ] 7. En prod, y ya lo usaron Edgar y una persona de Dirección
- [ ] 8. Ninguna advertencia abierta: D3 y D5 firmadas

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-17 | R3: la memoria (743 notas) se copió a `md:/home/superoot/agente-memoria` (carpeta 700) y el pod la monta de sólo lectura en `/memoria`. El guion de copia tacha las credenciales antes de que salgan de la laptop y frena si queda alguna: el barrido encontró direcciones de base con contraseña y una contraseña suelta en notas viejas. Primera pregunta con memoria: 54 s y $0.56. La memoria no se actualiza sola: se refresca corriendo el guion | Claude |
| 2026-12-17 | R2: la API (`55a86bf0f`) y la pantalla. Hallazgo de permisos: el god-mode abría el agente a todo admin y superadmin; se cerró con `@SinGodMode()` y su espejo en la pantalla. Hallazgo de seguridad en Maat: inyección de atributo por comillas sin escapar, cerrada al compartir el convertidor. La auditoría de diseño con ojos nuevos frenó la primera versión (12 hallazgos); se rehízo. Sin validación visual: se mira cuando llegue a prod | Claude |
| 2026-12-17 | R1 en prod: el pod `agente` responde desde `md` con el commit `0ec5f644f`. Tres preguntas medidas: de 15 a 23 s y de $0.11 a $0.30 cada una. Dos defectos encontrados en vivo y arreglados: la herramienta diferida (PAS.1.2) y el error entregado como respuesta (PAS.2.4). Falta R2: el endpoint de la API y la pantalla | Claude |
| 2026-12-17 | D6 autorizada; rol `suite_agente` creado y verificado como él mismo (PAS.0.1). No se usó `ops/prod/dev-ro-crear.sh` porque aplica con `docker exec` y en `md` ya no hay docker: ese guion está roto para cualquier alta nueva de `dev_ro` | Claude |
| 2026-12-17 | Edgar pide un agente en la Suite que responda «como lo hacemos hoy». Se descartan un sexto chat con herramientas armadas a mano (no da la misma capacidad) y Managed Agents (corre en la nube de Anthropic y no alcanza `192.168.0.222`). Edgar firma D1, D2 y D4 | Edgar, Claude |
