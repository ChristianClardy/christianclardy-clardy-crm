/**
 * Supabase compatibility layer — mirrors the Base44 SDK interface so all
 * existing component code works without changes.
 *
 * Exports:
 *   - Named entity shortcuts: Project, Client, Lead, etc.
 *   - base44 object: base44.entities.*, base44.auth.*, base44.functions.invoke(), base44.integrations.Core.UploadFile()
 */

import { supabase } from '@/lib/supabase';
import { ORG_ISOLATED_TABLES } from '@/lib/tenantCatalog';
import { getSelectedCompanyScope } from '@/lib/companyScope';
import { apiFetch } from '@/lib/apiFetch';
import { READ_ONLY_MESSAGE, blocksWrite, isReadOnly } from '@/lib/readOnly';
import { estimateTitle } from '@/lib/estimateTitle';

// ─── Entity → table name map ────────────────────────────────────────────────
const TABLE_MAP = {
  Project:                'projects',
  Client:                 'clients',
  Lead:                   'leads',
  LeadFollowUp:           'lead_follow_ups',
  ContactHistory:         'contact_history',
  Task:                   'tasks',
  TodoItem:               'todo_items',
  Employee:               'employees',
  CompanyProfile:         'company_profiles',
  Estimate:               'estimates',
  EstimateVersion:        'estimate_versions',
  EstimateTemplate:       'estimate_templates',
  LineItem:               'line_items',
  Invoice:                'invoices',
  Payment:                'payments',
  Draw:                   'draws',
  ChangeOrder:            'change_orders',
  JobCostBreakdown:       'job_cost_breakdowns',
  ProjectSheet:           'project_sheets',
  ProjectSheetTemplate:   'project_sheet_templates',
  Material:               'materials',
  CostCode:               'cost_codes',
  Assembly:               'assemblies',
  ScopeTemplate:          'scope_templates',
  ContractTemplate:       'contract_templates',
  SelectionAllowance:     'selection_allowances',
  PoolSelection:          'pool_selections',
  SiteVisit:              'site_visits',
  PermitUpdate:           'permit_updates',
  PermitInspectionTask:   'permit_inspection_tasks',
  ProjectPhoto:           'project_photos',
  Municipality:           'municipalities',
  Subcontractor:          'subcontractors',
  Reminder:               'reminders',
  CalendarEvent:          'calendar_events',
  Document:               'documents',
  Attachment:             'attachments',
  Comment:                'comments',
  Notification:           'notifications',
  ChatMessage:            'chat_messages',
  SubInvoice:             'sub_invoices',
  DocuSignEnvelope:       'docusign_envelopes',
  Deal:                   'deals',
  CRMCompany:             'crm_companies',
  CRMActivity:            'crm_activities',
  BarrierDailyLog:        'barrier_daily_logs',
  SubBarrierAck:          'subcontractor_barrier_acknowledgments',
  SubcontractorPortalUser: 'subcontractor_portal_users',
  PmPortalUser:           'pm_portal_users',
  ProjectSubcontractor:   'project_subcontractors',
  PunchListItem:          'punch_list_items',
  MessageTemplate:        'message_templates',
  MessageSequence:        'message_sequences',
  MessageSequenceStep:    'message_sequence_steps',
  MessageEnrollment:      'message_enrollments',
  Message:                'messages',
  MessageOptOut:          'message_opt_outs',
};

// ─── Field name compatibility ────────────────────────────────────────────────
// Supabase schema uses created_at / updated_at.
// Base44 code uses created_date / updated_date.
// After reading we alias both so display code using either field name works.

function mapDates(record) {
  if (!record) return record;
  return {
    ...record,
    created_date: record.created_date ?? record.created_at,
    updated_date: record.updated_date ?? record.updated_at,
  };
}

// Strip Base44-style date fields, client-only UI fields, and undefined values before writing.
// Add any column name here that exists in app state but NOT in the database schema.
const CLIENT_ONLY_FIELDS = new Set(['client_name', 'follow_up_end_time']);

// Per-table fields to strip when a schema-cache "column not found" error occurs on retry.
// These are fields the app sends that the DB might not have yet.
const TABLE_OPTIONAL_FIELDS = {
  subcontractor_barrier_acknowledgments: new Set(['agreement_snapshot']),
  change_orders: new Set(['number','schedule_days','signed_at','signed_document_url']),
  lead_follow_ups: new Set(['title','details','assigned_to','lead_name','follow_up_type','follow_up_date','follow_up_time','status']),
  estimates: new Set(['section_margins','is_locked','locked_at','locked_by','amendment_of','amendment_number']),
  leads: new Set(['property_address', 'estimated_budget', 'lost_reason', 'lost_reason_notes', 'assigned_designer']),
  payments: new Set(['acculynx_job_id','acculynx_payment_id','payment_id','source','collected_to_date','remaining_balance','draw_id']),
  projects: new Set(['collected_to_date','remaining_balance','linked_estimate_ids','actual_completion_date','baseline_end_date','builder_fee','projected_profit_override']),
  barrier_daily_logs: new Set(['weather','temperature_f','crew_count','delays']),
  permit_inspection_tasks: new Set(['result','inspector','result_date','schedule_row_id','photos']),
  draws: new Set(['retainage_percent','retainage_held','retainage_released','percent_of_contract','linked_task_id','amount_paid','builder_fee_amount']),
  sub_invoices: new Set(['job_cost_item_id']),
  todo_items: new Set(['created_by','assigned_to','notes']),
  materials: new Set(['is_active','item_code','manufacturer','manufacturer_part','cost_method','standard_cost','average_cost','last_purchase_price','waste_factor','lead_time_days','min_stock_qty','reorder_point','on_hand_qty','location_code','weight_per_unit','weight_unit','vendor_prices','gl_account','tax_category','taxable','cost_center','price_history','cost_code_id']),
  subcontractors: new Set(['license_exp','workers_comp_exp','coi_url','w9_on_file','hourly_rate','payment_terms','trades']),
  company_profiles: new Set(['invoice_company_name','invoice_logo_url','invoice_header_title','invoice_accent_color','invoice_intro_text','invoice_footer_text','invoice_scope_label','color']),
  clients: new Set(['first_name','last_name','customer_number']),
  deals: new Set(['won_at','lost_at','lost_reason','company_id','lead_id','probability','close_date','brand_company_id']),
  crm_companies: new Set(['website','industry','company_size','annual_revenue','city','state']),
  crm_activities: new Set(['outcome','duration_min','scheduled_at','completed_at','deal_id','company_id','lead_id','created_by']),
};

function cleanForWrite(record) {
  const { created_date, updated_date, created_at, updated_at, ...rest } = record;
  // Remove undefined values and UI-only fields that have no DB column.
  // Empty-string "" is coerced to null: several callers default optional
  // foreign-key props (e.g. linked_lead_id, linked_client_id) to "" when
  // unset, and Postgres rejects "" for uuid/date/numeric columns.
  return Object.fromEntries(
    Object.entries(rest)
      .filter(([k, v]) => v !== undefined && !CLIENT_ONLY_FIELDS.has(k))
      .map(([k, v]) => [k, v === '' ? null : v])
  );
}

// The estimate builder saves with title: "" until someone types one.
// cleanForWrite turns that into null, and estimates.title is NOT NULL.
async function estimateTitleForWrite(payload) {
  const entered = typeof payload.title === "string" ? payload.title.trim() : "";
  if (entered) return entered;
  let clientName = "";
  let projectName = "";
  try {
      if (payload.client_id) {
      let clientQuery = supabase.from("clients").select("name").eq("id", payload.client_id);
      if (_currentOrgId) clientQuery = clientQuery.eq("organization_id", _currentOrgId);
      const { data } = await clientQuery.maybeSingle();
      clientName = data?.name || "";
      if (!clientName) {
        let leadQuery = supabase.from("leads").select("full_name").eq("id", payload.client_id);
        if (_currentOrgId) leadQuery = leadQuery.eq("organization_id", _currentOrgId);
        const { data: lead } = await leadQuery.maybeSingle();
        clientName = lead?.full_name || "";
      }
    }
    if (!clientName && payload.project_id) {
      let projectQuery = supabase.from("projects").select("name").eq("id", payload.project_id);
      if (_currentOrgId) projectQuery = projectQuery.eq("organization_id", _currentOrgId);
      const { data } = await projectQuery.maybeSingle();
      projectName = data?.name || "";
    }
  } catch {
    // A name lookup must not block the insert. The date-only title still satisfies NOT NULL.
  }
  return estimateTitle({ clientName, projectName, issueDate: payload.issue_date });
}

// Map Base44-style sort field (e.g. "-created_date") → Supabase order params
function parseSortField(sortField) {
  if (!sortField) return null;
  const desc = sortField.startsWith('-');
  let field = desc ? sortField.slice(1) : sortField;
  // Map legacy field names to Supabase column names
  if (field === 'created_date') field = 'created_at';
  if (field === 'updated_date') field = 'updated_at';
  return { field, ascending: !desc };
}

// ─── Multi-tenant org scope ──────────────────────────────────────────────────
// Set by TenantContext after login. Auto-injected into every write and
// every read query so data is always scoped to the active organization.
let _currentOrgId = null;

// Tables that are global / shared across all orgs (public lookup data).
const GLOBAL_TABLES = new Set([]);

// Tables scoped to one brand inside the workspace (company_profiles.id).
// New records auto-tag with the active company-scope switcher selection.
// Shared infrastructure (materials, cost_codes, assemblies, subcontractors,
// employees) is intentionally excluded — stays global. Municipalities used
// to be global too, but login credentials per city differ by company, so it
// moved into this list (see 031_municipalities_company_scoping.sql).
const COMPANY_SCOPED_TABLES = new Set([
  'leads', 'clients', 'estimates', 'invoices', 'payments', 'calendar_events',
  'tasks', 'change_orders', 'draws', 'sub_invoices',
  'projects', 'documents', 'municipalities',
  'barrier_daily_logs', 'subcontractor_barrier_acknowledgments', 'punch_list_items',
  'message_templates', 'message_sequences', 'message_enrollments', 'messages',
]);

// Archived (inactive) companies hold records kept for reference only, so
// list()/filter() leave them out of every view, "All" included, unless that
// archived company is the one picked in the switcher. get() is unaffected,
// so direct links still open.
let _archivedCompanyIds = null;
function loadArchivedCompanyIds() {
  if (!_archivedCompanyIds) {
    let query = supabase.from('company_profiles').select('id').eq('is_active', false);
    if (_currentOrgId) query = query.eq('organization_id', _currentOrgId);
    _archivedCompanyIds = query
      .then(({ data, error }) => (error ? [] : (data || []).map((c) => c.id)))
      .catch(() => []);
  }
  return _archivedCompanyIds;
}

async function hiddenCompanyIds(tableName) {
  if (!COMPANY_SCOPED_TABLES.has(tableName)) return [];
  const archived = await loadArchivedCompanyIds();
  const scope = getSelectedCompanyScope();
  return archived.filter((id) => id !== scope);
}

function excludeCompanies(query, ids) {
  return ids.length ? query.or(`company_id.is.null,company_id.not.in.(${ids.join(',')})`) : query;
}

// Foreign keys that tie a record to a specific job; see create().
const JOB_PARENT_KEYS = ['project_id', 'estimate_id', 'invoice_id'];

export function setCurrentOrgId(id) {
  if (_currentOrgId !== id) _archivedCompanyIds = null;
  _currentOrgId = id;
}

export function getCurrentOrgId() {
  return _currentOrgId;
}

// ─── Flaky connections ───────────────────────────────────────────────────────
// Phones on a jobsite (and iPhones waking from idle) often fail a request
// before it ever reaches Supabase: "Load failed" (Safari) / "Failed to fetch"
// (Chrome). Those are retried a couple of times. A new row gets its id up
// front, so retrying an insert that did land can't create a duplicate.
const NETWORK_ERROR = /load failed|failed to fetch|networkerror|network request failed|network connection was lost/i;
const isNetworkError = (error) => !!error && NETWORK_ERROR.test(error.message || String(error));
const RETRY_DELAYS_MS = [700, 1800];
// Supabase's default max rows per response.
const PAGE_SIZE = 1000;
// Tables keyed by something other than a generated uuid `id`.
const NO_UUID_ID_TABLES = new Set(['message_opt_outs', 'subcontractor_portal_users', 'pm_portal_users', 'customer_portal_users', 'quickbooks_credentials']);

async function withRetry(run) {
  let result = await run(0);
  for (let i = 0; i < RETRY_DELAYS_MS.length && isNetworkError(result.error); i++) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[i]));
    result = await run(i + 1);
  }
  return result;
}

const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : null);

// ─── Centralised error reporter ──────────────────────────────────────────────
// Alerts on write failures. Read failures are logged to console so components
// can catch and render empty states without interrupting the user.
function reportError(op, table, error) {
  const msg = /^View-only access/.test(error?.message || '')
    ? error.message
    : isNetworkError(error)
    ? "Couldn't reach the server. Check your signal or Wi-Fi and try again."
    : `${op} failed on "${table}": ${error?.message || error}`;
  console.error('[base44]', msg, error);
  const isWrite = op === 'create' || op === 'update' || op === 'delete';
  if (isWrite) setTimeout(() => alert(msg), 0);
  throw error;
}

// A view-only login's write stops here with a clear message (src/lib/readOnly.js).
function guardReadOnly(op, table) {
  if (blocksWrite(table, op)) reportError(op, table, new Error(READ_ONLY_MESSAGE));
}

// ─── Entity factory ──────────────────────────────────────────────────────────
const ORG_REQUIRED = "This workspace is still loading, so that change was not saved.";

function createEntity(tableName) {
  const isGlobal = GLOBAL_TABLES.has(tableName);
  const isTenant = ORG_ISOLATED_TABLES.has(tableName);
  // Always scope tenant tables to the signed-in workspace. Never return a
  // PostgREST builder from an async function: builders are thenable.
  const applyOrg = (query) => (isTenant && _currentOrgId ? query.eq('organization_id', _currentOrgId) : query);
  const blockWithoutOrg = (op) => {
    if (!isTenant || _currentOrgId) return false;
    if (op === 'list' || op === 'filter') return true;
    reportError(op, tableName, new Error(ORG_REQUIRED));
    return true;
  };
  const stampOrg = (payload) => {
    if (!isTenant) return payload;
    if (!_currentOrgId) reportError('create', tableName, new Error(ORG_REQUIRED));
    if (payload.organization_id && payload.organization_id !== _currentOrgId) {
      reportError('create', tableName, new Error("Cannot save a record outside your workspace."));
    }
    payload.organization_id = _currentOrgId;
    return payload;
  };
  const warnIfNoOrg = (op) => {
    if (!isGlobal && isTenant && !_currentOrgId) {
      console.warn(`[base44] ${op} on "${tableName}" called before the workspace loaded. No rows were returned.`);
    }
  };

  return {
    /** list(sortField?, limit?) → array */
    async list(sortField, limit) {
      warnIfNoOrg('list');
      if (blockWithoutOrg('list')) return [];
      const hidden = await hiddenCompanyIds(tableName);
      const buildQuery = () => {
        let query = excludeCompanies(supabase.from(tableName).select('*'), hidden);
        query = applyOrg(query);
        const sort = parseSortField(sortField);
        if (sort) query = query.order(sort.field, { ascending: sort.ascending });
        // Stable tiebreaker so pages never skip or repeat rows.
        if (!NO_UUID_ID_TABLES.has(tableName)) query = query.order('id', { ascending: true });
        return query;
      };
      if (!limit || limit <= PAGE_SIZE) {
        let query = buildQuery();
        if (limit) query = query.limit(limit);
        const { data, error } = await withRetry(() => query);
        if (error) reportError('list', tableName, error);
        return (data || []).map(mapDates);
      }
      // Supabase caps each response at 1000 rows, so page through larger limits.
      const rows = [];
      for (let from = 0; from < limit; from += PAGE_SIZE) {
        const to = Math.min(from + PAGE_SIZE, limit) - 1;
        const { data, error } = await withRetry(() => buildQuery().range(from, to));
        if (error) reportError('list', tableName, error);
        rows.push(...(data || []));
        if (!data || data.length < to - from + 1) break;
      }
      return rows.map(mapDates);
    },

    /** filter(filterObj, sortField?, limit?) → array */
    async filter(filterObj, sortField, limit) {
      warnIfNoOrg('filter');
      if (blockWithoutOrg('filter')) return [];
      let query = excludeCompanies(supabase.from(tableName).select('*'), await hiddenCompanyIds(tableName));
      query = applyOrg(query);
      for (const [key, val] of Object.entries(filterObj ?? {})) {
        if (val !== undefined && val !== null && val !== "null" && val !== "undefined") query = query.eq(key, val);
      }
      const sort = parseSortField(sortField);
      if (sort) query = query.order(sort.field, { ascending: sort.ascending });
      if (limit) query = query.limit(limit);
      const { data, error } = await withRetry(() => query);
      if (error) reportError('filter', tableName, error);
      return (data || []).map(mapDates);
    },

    /** get(id) → single record */
    async get(id) {
      blockWithoutOrg('get');
      const query = applyOrg(supabase.from(tableName).select('*').eq('id', id));
      const { data, error } = await withRetry(() => query.single());
      if (error) reportError('get', tableName, error);
      return mapDates(data);
    },

    /** create(record) → created record */
    async create(record) {
      guardReadOnly('create', tableName);
      const payload = stampOrg(cleanForWrite(record));
      // Auto-tag with the active company scope so new records aren't orphaned —
      // unless the record belongs to a job (project/estimate/invoice): then the
      // database's inherit_company_id trigger gives it that job's company, so
      // it can't land in the wrong company because of the sidebar switcher
      // (see 037_company_separation.sql).
      const hasJobParent = JOB_PARENT_KEYS.some((k) => payload[k]);
      if (COMPANY_SCOPED_TABLES.has(tableName) && !payload.company_id && !hasJobParent) {
        const scope = getSelectedCompanyScope();
        if (scope !== 'all') payload.company_id = scope;
      }
      // deals.company_id is the CRM customer, not the brand. The brand lives
      // on brand_company_id so the Pipeline board follows the sidebar.
      if (tableName === 'deals' && !payload.brand_company_id) {
        const scope = getSelectedCompanyScope();
        if (scope && scope !== 'all' && scope !== 'none') payload.brand_company_id = scope;
      }
      if (!payload.id && !NO_UUID_ID_TABLES.has(tableName)) {
        const id = newId();
        if (id) payload.id = id;
      }
      if (tableName === "estimates") {
        payload.title = await estimateTitleForWrite(payload);
      }
      const insert = (row) => withRetry(async (attempt) => {
        const res = await supabase.from(tableName).insert(row).select().single();
        // A retry hitting our own id means the earlier attempt did save.
        if (attempt > 0 && row.id && res.error?.code === '23505') {
          return supabase.from(tableName).select('*').eq('id', row.id).single();
        }
        return res;
      });
      let { data, error } = await insert(payload);
      // If a column is missing from the schema cache, strip optional fields and retry once
      if (error?.message?.includes('schema cache') || error?.message?.includes('Could not find')) {
        const optional = TABLE_OPTIONAL_FIELDS[tableName];
        if (optional) {
          const stripped = Object.fromEntries(Object.entries(payload).filter(([k]) => !optional.has(k)));
          ({ data, error } = await insert(stripped));
        }
      }
      if (error) reportError('create', tableName, error);
      return mapDates(data);
    },

    /** update(id, record) → updated record */
    async update(id, record) {
      guardReadOnly('update', tableName);
      blockWithoutOrg('update');
      const payload = cleanForWrite(record);
      if (isTenant && payload.organization_id && payload.organization_id !== _currentOrgId) {
        reportError('update', tableName, new Error("Cannot save a record outside your workspace."));
      }
      if (isTenant) delete payload.organization_id;
      let query = applyOrg(supabase.from(tableName).update(payload).eq('id', id));
      let { error } = await withRetry(() => query);
      // If a column is missing from the schema cache, strip optional fields and retry once
      if (error?.message?.includes('schema cache') || error?.message?.includes('Could not find')) {
        const optional = TABLE_OPTIONAL_FIELDS[tableName];
        if (optional) {
          const stripped = Object.fromEntries(Object.entries(payload).filter(([k]) => !optional.has(k)));
          let q2 = applyOrg(supabase.from(tableName).update(stripped).eq('id', id));
          ({ error } = await q2);
        }
      }
      if (error) reportError('update', tableName, error);
      // Fetch the updated record separately to avoid PostgREST "coerce to single object" errors
      const { data, error: fetchError } = await withRetry(() => applyOrg(supabase.from(tableName).select('*').eq('id', id)).single());
      if (fetchError) reportError('update', tableName, fetchError);
      return mapDates(data);
    },

    /** delete(id) */
    async delete(id) {
      guardReadOnly('delete', tableName);
      blockWithoutOrg('delete');
      const query = applyOrg(supabase.from(tableName).delete().eq('id', id));
      const { error } = await withRetry(() => query);
      if (error) reportError('delete', tableName, error);
    },

    /**
     * subscribe(callback) → unsubscribe function
     * Fires callback whenever any row in the table changes.
     */
    subscribe(callback) {
      const filter = isTenant && _currentOrgId ? `organization_id=eq.${_currentOrgId}` : undefined;
      const channel = supabase
        .channel(`${tableName}-${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: tableName, filter }, callback)
        .subscribe();
      return () => supabase.removeChannel(channel);
    },
  };
}

// ─── Build entities map ──────────────────────────────────────────────────────
const entities = Object.fromEntries(
  Object.entries(TABLE_MAP).map(([name, table]) => [name, createEntity(table)])
);

// ─── Auth ────────────────────────────────────────────────────────────────────
const auth = {
  /** Returns the current user object shaped like Base44's user */
  async me() {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) {
      const err = new Error('Not authenticated');
      err.status = 401;
      throw err;
    }
    return {
      id:        user.id,
      email:     user.email,
      full_name: user.user_metadata?.full_name || user.email,
      role:      user.user_metadata?.role || 'user',
      ...user.user_metadata,
    };
  },

  /** Sign out and optionally redirect */
  async logout(redirectUrl) {
    await supabase.auth.signOut();
    window.location.href = redirectUrl || '/login';
  },

  /** Redirect to the login page */
  redirectToLogin() {
    window.location.href = '/login';
  },
};

// ─── Functions (Supabase Edge Functions) ─────────────────────────────────────
const functions = {
  async invoke(functionName, args = {}) {
    const { data, error } = await supabase.functions.invoke(functionName, { body: args });
    if (error) throw error;
    return { data };
  },
};

// ─── Integrations (file uploads via Supabase Storage) ────────────────────────
const STORAGE_BUCKET = 'Attachements';

const integrations = {
  Core: {
    async UploadFile({ file, entity_type, entity_id, uploaded_by, category }) {
      if (isReadOnly()) throw new Error(READ_ONLY_MESSAGE);
      // Step 1: Upload file directly to Supabase Storage from the browser
      // (bypasses Vercel's 4.5MB serverless body limit)
      const ext = file.name.split('.').pop();
      const path = `uploads/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { cacheControl: '3600', upsert: false });

      if (error) throw new Error(`Storage upload failed: ${error.message}`);

      const { data: { publicUrl } } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(data.path);

      // Step 2: Save the attachment record via server (service role bypasses RLS)
      if (entity_type && entity_id) {
        if (!_currentOrgId) throw new Error(ORG_REQUIRED);
        const res = await apiFetch('/api/upload-record', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entity_type,
            entity_id,
            filename: file.name,
            url: publicUrl,
            file_type: file.type,
            file_size: file.size,
            uploaded_by: uploaded_by || 'Team Member',
            category: category || 'other',
            organization_id: _currentOrgId,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: res.statusText }));
          throw new Error(err.error || 'Failed to save attachment record');
        }
      }

      return { file_url: publicUrl };
    },
  },
};

// ─── Main export ─────────────────────────────────────────────────────────────
export const base44 = {
  entities,
  auth,
  functions,
  integrations,
};

// Named entity exports — lets components do:
//   import { Project, Client } from '@/api/base44Client'
export const {
  Project,
  Client,
  Lead,
  LeadFollowUp,
  ContactHistory,
  Task,
  TodoItem,
  Employee,
  CompanyProfile,
  Estimate,
  EstimateVersion,
  EstimateTemplate,
  LineItem,
  Invoice,
  Payment,
  Draw,
  ChangeOrder,
  JobCostBreakdown,
  ProjectSheet,
  ProjectSheetTemplate,
  Material,
  CostCode,
  Assembly,
  ScopeTemplate,
  ContractTemplate,
  SelectionAllowance,
  PoolSelection,
  SiteVisit,
  PermitUpdate,
  PermitInspectionTask,
  ProjectPhoto,
  Municipality,
  Subcontractor,
  Reminder,
  CalendarEvent,
  Document,
  Attachment,
  Comment,
  Notification,
  ChatMessage,
  SubInvoice,
  DocuSignEnvelope,
  Deal,
  CRMCompany,
  CRMActivity,
  BarrierDailyLog,
  SubBarrierAck,
  SubcontractorPortalUser,
  ProjectSubcontractor,
} = entities;
