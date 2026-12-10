---
paths:
  - "ops/**"
  - "database/**"
  - "scripts/**"
  - ".github/**"
  - "Dockerfile*"
  - "docker-compose*"
---

> Se carga sola cuando una sesión lee o edita un archivo de operación, base de datos, scripts o CI. Vivía en
> `CLAUDE.md` hasta el 2026-12-09 (ADR-134); se movió tal cual. ⛔ Lo que vale en todas partes —prod es `md`,
> el `.env` apunta a prod viva— sigue en `CLAUDE.md`, porque una regla por carpeta no se carga si la sesión
> nunca abre esa carpeta.

# Entorno — producción, ingesta y desarrollo

- **⭐⭐ PRODUCCIÓN = el servidor `md` (`192.168.0.222`), NO Railway — desde el 2026-09-22.** Dominio `megadulcessuite.com`. DB **`pg-prod`, `192.168.0.222:5434`**, base `railway` (⚠️ **mismo nombre** que la vieja: verificá siempre por **`system_identifier`**, nunca por el nombre).
- **⛔⛔ Prod corre en k3s desde el 2026-10-01**, no en Docker Compose ([`ops/k3s/`](../../ops/k3s/)). Namespaces `prod` e `ingesta`; NodePorts `:30080` suite · `:30081` portal · `:30082` vendedor. Prueba de vida: `curl http://192.168.0.222:30080/api/health`. ⛔ Los **deployments** se llaman `api · caddy · cloudflared · garage · pg-prod · pg-rag · pgvector-md · portal · redis · vendor · worker` (`prod-api`/`prod-caddy` son nombres de **imagen**: `kubectl` da `not found`).
- **⭐ Se despliega solo, y desde el 2026-12-08 también se SUELTA solo** (`[OPS.CD.1]`, ADR-133): el job `sellar` del CI mueve `prod-release` en cuanto sella, sólo hacia adelante. ⛔ Antes de un `soltar.sh --volver` se apaga con `gh variable set SOLTAR_AUTOMATICO --body apagado`, o el siguiente sello deshace el regreso. *Cifra: entre sellar y soltar a mano pasaban 7 min de mediana y hasta 52.* Una migración empujada **se aplica sola y pronto** (otra sesión corre `--pendientes`; medido, 23 min después del push) y, si el código la necesita, el vigía frena y reintenta hasta que esté: por eso se empuja ya probada. Quien la aplica a mano lo hace **una por una** (renglón siguiente). El gatillo es `prod-release`, y quien lo cumple es el **servicio systemd `vigia-despliegue`** (activo en `md` desde el 2026-11-14), no el `crontab` —ese renglón sigue comentado, y creerle manda a desplegar a mano algo que ya se está desplegando—. *Medido el 2026-11-23: soltado `e80e10be4`, el vigía arrancó en 10 s, verificó `ci-green` y migraciones y bajó las imágenes de GHCR.* El detalle vigente está en [`ops/README.md`](../../ops/README.md) (al día desde el 2026-11-02), y la skill `entrega` lleva el carril entero. ⛔ **Soltar no es desplegar, y desplegar no es haber llegado**: el único testigo es `/api/health`.
- Migraciones en prod: **una por una** con `apply-one-migration-prod.js` (⛔ nunca `migrate:latest`: hay **dos** `knex_migrations`). Runbook: [`ops/prod/RUNBOOK-despliegue.md`](../../ops/prod/RUNBOOK-despliegue.md).
- ⚠️ **Railway = prod VIEJA y congelada** (sin escrituras desde el 23-sep). Medir contra eso **triunfa en el lugar equivocado** (ya costó una auditoría entera y una migración aplicada al clúster muerto). ⛔⛔ **A dónde apunta tu `.env` NO se hereda: se mide.** Esta línea decía «el `FLEET_DB_URL` del `.env` local todavía apunta ahí» y el 2026-11-25 se midió **falso** en la máquina de Edgar: `DATABASE_URL`, `DATABASE_URL_NEW` y `FLEET_DB_URL` apuntan a **`192.168.0.222:5434`, prod VIVA**. El filo corre para los dos lados, y el segundo es el peligroso: creerle a esta línea y correr un script «inofensivo» es **tocar producción**. Antes de correr algo que lea el `.env`, imprimí **el host** (nunca la URL entera: lleva credenciales) y, si escribe, el **`system_identifier`** — las dos bases se llaman `railway`.
- **⭐ La ingesta** corre en `md` (`ssh superoot@192.168.0.222`) desde el 2026-09-11, sin sesión de usuario; ahí vive la fuente (Postgres `:5433` con las réplicas lógicas de las sucursales). En `.249` sólo quedan los 3 carriles de Wincaja y el respaldo. **Qué corre dónde, medido: [`ops/README.md`](../../ops/README.md).**
- **Desarrollo:** stack Docker local (`npm run dev:up`, `.env.dev.example`): sólo Postgres, pgvector, Redis y Garage. **La API no se levanta en local** (regla 3 de `CLAUDE.md`). ⛔ `192.168.0.245` ya no se usa. Los smoke tests exigen destino seguro (`assert-safe-target`).
- **Primer tenant:** `mega_dulces`, UUID `00000000-0000-0000-0000-00000000d01c`.
- Pendientes de decidir: WhatsApp BSP (ADR-006) · LLM provider (ADR-007) · partner fintech (ADR-008).

---

## Pruebas en CI

- **Pruebas en CI** (re-medido 2026-10-15): 526 `.spec.ts` corren (target `test` inferido por `@nx/vitest`: preguntale a Nx, no al `project.json`); el job `pruebas-db` corre las 348 suites de `database/run-all-tests.js` que sólo piden Postgres, **informativo**; las 65 suites HTTP siguen fuera.
