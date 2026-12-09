-- ═══ GlitchTip: la organización y el proyecto `api`  [OPS.AA.3] (2026-12-08, Edgar: «conéctalo») ═══
--
-- Se corrió UNA vez en prod el 2026-12-08: GlitchTip llevaba 47 días instalado sin organización ni
-- proyecto, y la API mandaba sus errores a sentry.io. Por SQL y no por `manage.py shell` porque en este
-- repo no se invoca Python (regla 4). Una transacción: organización `mega-dulces`, el usuario 1
-- (el superusuario de `createsuperuser`) como dueño, proyecto `api` y su llave. Se niega si ya existe.
--
-- El DSN que sale de aquí (`http://<public_key sin guiones>@glitchtip-web.obs.svc.cluster.local:8000/<id>`)
-- vive en el secreto `prod-env` (SENTRY_DSN) y en `~/secrets/prod.env` de md, NUNCA en este repo.
--
-- Uso (desde md):
--   k3s kubectl -n obs exec -i deploy/gt-postgres -- psql -U glitchtip -d glitchtip < ops/observability/glitchtip-org-proyecto.sql
\set ON_ERROR_STOP 1
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM organizations_ext_organization WHERE slug = 'mega-dulces') THEN
    RAISE EXCEPTION 'ya existe la organizacion mega-dulces';
  END IF;
END $$;
WITH o AS (
  INSERT INTO organizations_ext_organization (name, is_active, created, modified, slug, is_accepting_events,
         open_membership, scrub_ip_addresses, event_throttle_rate, stripe_customer_id, is_deleted,
         metered_billing_enabled, overage_spend_cap_cents)
  VALUES ('Mega Dulces', true, now(), now(), 'mega-dulces', true, true, true, 0, '', false, false, 0)
  RETURNING id),
ou AS (
  INSERT INTO organizations_ext_organizationuser (created, modified, role, organization_id, user_id)
  SELECT now(), now(), 3, o.id, 1 FROM o RETURNING id, organization_id),
ow AS (
  INSERT INTO organizations_ext_organizationowner (organization_id, organization_user_id)
  SELECT organization_id, id FROM ou RETURNING id),
p AS (
  INSERT INTO projects_project (slug, name, created, platform, organization_id, scrub_ip_addresses,
         is_deleted, event_throttle_rate)
  SELECT 'api', 'api', now(), 'node', o.id, true, false, 0 FROM o RETURNING id)
INSERT INTO projects_projectkey (name, public_key, created, project_id, is_active)
SELECT 'Default', gen_random_uuid(), now(), p.id, true FROM p;
SELECT o.id AS org, o.slug, p.id AS proyecto, p.slug,
       (SELECT count(*) FROM projects_projectkey k WHERE k.project_id = p.id) AS llaves,
       (SELECT count(*) FROM organizations_ext_organizationowner w WHERE w.organization_id = o.id) AS duenos,
       (SELECT count(*) FROM organizations_ext_organizationuser u WHERE u.organization_id = o.id) AS miembros
  FROM organizations_ext_organization o JOIN projects_project p ON p.organization_id = o.id
 WHERE o.slug = 'mega-dulces';
COMMIT;
