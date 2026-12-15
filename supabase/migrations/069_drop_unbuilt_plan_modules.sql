-- Stop advertising purchasing and time tracking.
--
-- NOT APPLIED. Take a backup first. This does not delete jobs, leads,
-- payments, or any other business row. It only updates the plan catalog
-- text and turns those two module switches off. Neither module has a
-- screen. It does not send email or text, and it does not charge a card.
-- Apply 065 first.

DO $$
BEGIN
  IF to_regclass('public.billing_plans') IS NULL OR to_regclass('public.tenant_modules') IS NULL THEN
    RAISE EXCEPTION 'Apply 065_multi_tenant_foundation.sql before this file';
  END IF;
END $$;

UPDATE billing_plans
SET description = 'CRM, jobs, estimates, and invoices for a small crew.',
    module_keys = ARRAY['crm','projects','estimating','invoicing','documents','calendar']
WHERE key = 'starter';

UPDATE billing_plans
SET description = 'Adds messaging, subs, and distribution.',
    module_keys = ARRAY['crm','projects','estimating','invoicing','documents','calendar','messaging','subcontractors','builder','distribution']
WHERE key = 'professional';

UPDATE billing_plans
SET description = 'Every module that is built, including install tracking.',
    module_keys = ARRAY['crm','projects','estimating','invoicing','documents','calendar','messaging','subcontractors','builder','distribution','install']
WHERE key = 'enterprise';

UPDATE tenant_modules
SET enabled = false, included_in_plan = false, updated_at = now()
WHERE module_key IN ('purchasing', 'time_tracking');
