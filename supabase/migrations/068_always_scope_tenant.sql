-- Always scope tenant data to the signed-in workspace.
--
-- NOT APPLIED. Do not run this until it is reviewed.
-- Take a backup first. It rewrites row-level security and fills blank
-- organization_id values. It does not change names, amounts, statuses,
-- company assignments, or rows that already have an organization.
-- It does not send email or text, and it does not charge a card.
--
-- Apply 065 first (and 066 / 067 if those tables exist). This file is
-- safe to run again.
--
-- What changes for the existing workspace when it is the only workspace:
-- nothing visible. Blank organization_id values are filled from the
-- company or project they already belong to, then from that only
-- workspace. A second workspace's rows are never stamped onto the first.
-- New rows with no organization are rejected instead of defaulting to
-- the founding workspace.

-- ── Columns the app reads, added only where missing ──────────────────────

DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'allowances_templates','assemblies','attachments','barrier_daily_logs',
    'calendar_events','calendar_feed_tokens','change_orders','chat_messages',
    'clients','comments','company_profiles','contact_history','contract_templates',
    'cost_codes','crm_activities','crm_companies','custom_field_definitions',
    'custom_field_values','customer_portal_users','data_erasure_log','deals',
    'designs','documents','docusign_credentials','docusign_envelopes','draws',
    'employees','estimate_templates','estimate_versions','estimates',
    'followup_log','followup_rules','followup_settings','invoices',
    'job_cost_breakdowns','lead_follow_ups','leads','line_items','materials',
    'message_enrollments','message_opt_outs','message_sequence_steps',
    'message_sequences','message_settings','message_templates','messages',
    'municipalities','notifications','organization_invitations','payment_schedule_rules',
    'payment_schedule_templates','payments','permit_inspection_tasks','permit_updates',
    'pipeline_stages','pm_portal_users','pool_selections','price_list_items',
    'price_lists','project_photos','project_sheet_templates','project_sheets',
    'project_subcontractors','projects','punch_list_items','quickbooks_connection',
    'quickbooks_credentials','quickbooks_links','reminders','scope_templates',
    'selection_allowances','site_visits','sub_invoices','subcontractor_barrier_acknowledgments',
    'subcontractor_portal_users','subcontractors','tasks','tax_rates','tenant_modules',
    'tenant_settings','todo_items',
    'turf_customers','turf_install_jobs','turf_order_lines','turf_orders',
    'turf_products','turf_settings','turf_supplier_purchases',
    'distribution_customers','distribution_order_lines','distribution_orders',
    'distribution_products','distribution_settings','distribution_supplier_purchases',
    'operations_jobs'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = t AND column_name = 'organization_id'
       ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE',
        t
      );
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS %I ON public.%I (organization_id)',
        left('idx_' || t || '_organization_id', 63),
        t
      );
    END IF;
  END LOOP;
END $$;

-- ── Fill blank organization_id without guessing a second tenant ──────────
-- Parent link only when the column is a uuid foreign key, same rule as 065.
-- After that, leftover blanks are filled only when this database still has
-- exactly one workspace (the existing one). They are not copied onto a
-- hardcoded organization id.

DO $$
DECLARE
  r record;
  parent_col text;
  parent_table text;
  only_org uuid;
  org_count int;
BEGIN
  SELECT count(*) INTO org_count FROM organizations;
  IF org_count = 1 THEN
    SELECT id INTO only_org FROM organizations LIMIT 1;
  END IF;

  FOR r IN
    SELECT c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
      )
      AND c.relname NOT IN ('organizations','organization_members','billing_plans','platform_admins')
  LOOP
    parent_col := NULL;
    parent_table := NULL;
    SELECT candidate.col, candidate.tbl
      INTO parent_col, parent_table
    FROM (
      VALUES
        (1, 'company_id'::text, 'company_profiles'::text),
        (2, 'project_id', 'projects'),
        (3, 'client_id', 'clients'),
        (4, 'employee_id', 'employees'),
        (5, 'subcontractor_id', 'subcontractors')
    ) AS candidate(ord, col, tbl)
    WHERE EXISTS (
      SELECT 1
      FROM pg_attribute a
      JOIN pg_type typ ON typ.oid = a.atttypid
      JOIN pg_constraint fk
        ON fk.conrelid = a.attrelid
       AND fk.contype = 'f'
       AND array_length(fk.conkey, 1) = 1
       AND a.attnum = fk.conkey[1]
      JOIN pg_class parent_rel ON parent_rel.oid = fk.confrelid
      JOIN pg_namespace parent_ns ON parent_ns.oid = parent_rel.relnamespace
      WHERE a.attrelid = to_regclass('public.' || r.table_name)
        AND a.attname = candidate.col
        AND NOT a.attisdropped
        AND typ.typname = 'uuid'
        AND parent_ns.nspname = 'public'
        AND parent_rel.relname = candidate.tbl
    )
    ORDER BY candidate.ord
    LIMIT 1;

    IF parent_col IS NOT NULL AND to_regclass('public.' || parent_table) IS NOT NULL THEN
      EXECUTE format(
        'UPDATE public.%I child SET organization_id = parent.organization_id
         FROM public.%I parent
         WHERE child.organization_id IS NULL
           AND child.%I = parent.id
           AND parent.organization_id IS NOT NULL',
        r.table_name, parent_table, parent_col
      );
    END IF;

    IF only_org IS NOT NULL THEN
      EXECUTE format(
        'UPDATE public.%I SET organization_id = %L WHERE organization_id IS NULL',
        r.table_name, only_org
      );
    END IF;
  END LOOP;
END $$;

-- ── Stop a missing organization from defaulting to the founding one ─────

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.relname AS table_name, pg_get_expr(d.adbin, d.adrelid) AS def
    FROM pg_attrdef d
    JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
    JOIN pg_class c ON c.oid = d.adrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND a.attname = 'organization_id'
      AND pg_get_expr(d.adbin, d.adrelid) ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN organization_id DROP DEFAULT', r.table_name);
  END LOOP;
END $$;

-- ── Reject a write that still has no organization ────────────────────────

CREATE OR REPLACE FUNCTION public.assign_organization_id() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rowj jsonb := to_jsonb(NEW);
  parent_org uuid;
BEGIN
  IF NEW.organization_id IS NULL AND rowj ? 'company_id'
     AND (rowj->>'company_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT organization_id INTO parent_org FROM company_profiles WHERE id = (rowj->>'company_id')::uuid;
    NEW.organization_id := parent_org;
  END IF;
  IF NEW.organization_id IS NULL AND rowj ? 'project_id'
     AND (rowj->>'project_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND to_regclass('public.projects') IS NOT NULL THEN
    SELECT organization_id INTO parent_org FROM projects WHERE id = (rowj->>'project_id')::uuid;
    NEW.organization_id := parent_org;
  END IF;
  IF NEW.organization_id IS NULL THEN
    NEW.organization_id := public.current_org_id();
  END IF;
  IF NEW.organization_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required' USING ERRCODE = '23502';
  END IF;
  IF auth.uid() IS NOT NULL AND public.is_staff()
     AND NEW.organization_id IS DISTINCT FROM public.current_org_id() THEN
    RAISE EXCEPTION 'Cannot write a record outside your organization' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.assign_organization_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_organization_id() TO authenticated;

-- ── A blank organization_id is not visible to the founding workspace ────
-- Portal logins are not staff, so their existing policies still decide
-- what they can see. Staff only see their own organization.

CREATE OR REPLACE FUNCTION public.attach_tenant_isolation(p_table regclass) RETURNS void
LANGUAGE plpgsql
SET search_path = public AS $$
DECLARE
  relname text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = p_table AND attname = 'organization_id' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'attach_tenant_isolation: % has no organization_id column', p_table;
  END IF;
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', p_table);
  EXECUTE format($policy$
    CREATE POLICY tenant_isolation ON %s AS RESTRICTIVE FOR ALL TO public
    USING (
      NOT (SELECT public.is_staff())
      OR organization_id = (SELECT public.current_org_id())
    )
    WITH CHECK (
      NOT (SELECT public.is_staff())
      OR organization_id = (SELECT public.current_org_id())
    )
  $policy$, p_table);
  SELECT c.relname INTO relname FROM pg_class c WHERE c.oid = p_table;
  EXECUTE format(
    'CREATE INDEX IF NOT EXISTS %I ON %s (organization_id)',
    left('idx_' || relname || '_organization_id', 63),
    p_table
  );
END $$;

REVOKE ALL ON FUNCTION public.attach_tenant_isolation(regclass) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relrowsecurity
      AND c.relname <> 'organizations'
      AND EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
      )
  LOOP
    PERFORM public.attach_tenant_isolation(r.rel);
  END LOOP;
END $$;
