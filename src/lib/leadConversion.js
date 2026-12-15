import { base44 } from "@/api/base44Client";
import { LEAD_STAGES, PROSPECT_THRESHOLD_STAGE, WON_STATUS } from "@/lib/leadStages";
import { carryContactFilesToProject, carryLeadFiles, carryRecordFiles } from "@/lib/carryFiles";
import { queueStripeDraft } from "@/lib/stripeInvoicing";

// Deal.stage key the Pipeline board (PipelineView.jsx) uses for a won deal.
const PIPELINE_WON_STAGE = "Closed Won";

function firstMatch(rows) {
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

// Finds the Client (contact book) record for a Lead — by linked_contact_id
// first, then falling back to email/phone so duplicate contacts aren't
// created for someone who already exists in the contact book.
async function findExistingClient(lead) {
  if (lead.linked_contact_id) {
    const match = firstMatch(await base44.entities.Client.filter({ id: lead.linked_contact_id }));
    if (match) return match;
  }
  if (lead.email) {
    const match = firstMatch(await base44.entities.Client.filter({ email: lead.email }));
    if (match) return match;
  }
  if (lead.phone) {
    const match = firstMatch(await base44.entities.Client.filter({ phone: lead.phone }));
    if (match) return match;
  }
  return null;
}

/**
 * Ensures a Lead has a matching contact-book (Client) record, creating one
 * from the lead's details if none exists yet, and linking both records
 * together. Safe to call repeatedly.
 */
export async function ensureContactForLead(lead) {
  let client = await findExistingClient(lead);

  if (!client) {
    client = await base44.entities.Client.create({
      name: lead.full_name,
      email: lead.email || "",
      phone: lead.phone || "",
      address: lead.property_address || "",
      notes: lead.notes || "",
      status: "active",
      linked_lead_id: lead.id,
    });
  } else if (!client.linked_lead_id) {
    await base44.entities.Client.update(client.id, { linked_lead_id: lead.id });
    client = { ...client, linked_lead_id: lead.id };
  }

  if (lead.linked_contact_id !== client.id) {
    await base44.entities.Lead.update(lead.id, { linked_contact_id: client.id });
  }

  // Files uploaded on the lead now belong to the contact (or to its only
  // open project). A failure here must not undo the link — the project page
  // also reads files that are still on the lead.
  try {
    await carryLeadFiles(lead.id, client.id);
  } catch (err) {
    console.error("Failed to carry lead files onto the contact:", err?.message || err);
  }

  return client;
}

// Lead field -> Client field for the contact info a Lead owns. The Lead is
// the main contact; its linked Client is what contracts, projects and
// estimates read from, so it has to follow edits made on the Lead.
const LEAD_TO_CLIENT_FIELDS = {
  full_name: "name",
  email: "email",
  phone: "phone",
  property_address: "address",
};

/**
 * Copies a Lead's contact-info edits (name/email/phone/property address)
 * onto its linked Client record. `patch` is the set of lead fields just
 * saved; fields not in it are left alone. No-op if the lead has no linked
 * contact yet or the patch touches no contact fields.
 */
export async function syncLeadContactToClient(lead, patch) {
  const clientId = patch?.linked_contact_id ?? lead?.linked_contact_id;
  if (!clientId) return;
  const clientPatch = {};
  for (const [leadField, clientField] of Object.entries(LEAD_TO_CLIENT_FIELDS)) {
    if (patch && leadField in patch) clientPatch[clientField] = patch[leadField] || "";
  }
  if (!clientPatch.name && "name" in clientPatch) delete clientPatch.name;
  if (Object.keys(clientPatch).length === 0) return;
  try {
    const before = clientPatch.name
      ? firstMatch(await base44.entities.Client.filter({ id: clientId }))
      : null;
    await base44.entities.Client.update(clientId, clientPatch);
    if (before) await renameProjectsForClient(clientId, before.name, clientPatch.name);
  } catch (err) {
    console.error("Failed to sync lead contact info to client:", err?.message || err);
  }
}

/**
 * Projects and Pipeline deals are named after the client when created
 * (ensureProjectForWonJob / pushWonLeadToPipeline), and that name is a stored
 * copy. When the client's name changes, rename any of their projects and
 * deals still carrying the old name — one given its own custom name is left
 * alone.
 */
export async function renameProjectsForClient(clientId, oldName, newName) {
  const from = (oldName || "").trim();
  const to = (newName || "").trim();
  if (!clientId || !from || !to || from.toLowerCase() === to.toLowerCase()) return;
  try {
    const isStale = (name) => (name || "").trim().toLowerCase() === from.toLowerCase();
    const [projects, leads] = await Promise.all([
      base44.entities.Project.filter({ client_id: clientId }),
      base44.entities.Lead.filter({ linked_contact_id: clientId }),
    ]);
    const deals = (await Promise.all((leads || []).map((l) => base44.entities.Deal.filter({ lead_id: l.id })))).flat();
    await Promise.all([
      ...(projects || []).filter((p) => isStale(p.name)).map((p) => base44.entities.Project.update(p.id, { name: to })),
      ...deals.filter((d) => isStale(d.title)).map((d) => base44.entities.Deal.update(d.id, { title: to })),
    ]);
  } catch (err) {
    console.error("Failed to rename client's projects/deals:", err?.message || err);
  }
}

/**
 * The reverse of syncLeadContactToClient: copies a Client's contact info
 * onto every Lead linked to it, so an edit made from the contact book
 * reaches contracts (ContractsPanel reads the Lead first). Blank client
 * values are skipped rather than wiping the lead's copy.
 */
export async function syncClientContactToLeads(clientId, client, previousName) {
  if (!clientId || !client) return;
  await renameProjectsForClient(clientId, previousName, client.name);
  const leadPatch = {};
  for (const [leadField, clientField] of Object.entries(LEAD_TO_CLIENT_FIELDS)) {
    const value = typeof client[clientField] === "string" ? client[clientField].trim() : client[clientField];
    if (value) leadPatch[leadField] = value;
  }
  if (Object.keys(leadPatch).length === 0) return;
  try {
    const leads = await base44.entities.Lead.filter({ linked_contact_id: clientId });
    await Promise.all((leads || []).map((l) => base44.entities.Lead.update(l.id, leadPatch)));
  } catch (err) {
    console.error("Failed to sync client contact info to leads:", err?.message || err);
  }
}

// Finds the Deal already pushed to the Pipeline board for this Lead, if any,
// so winning a lead twice (or a stray re-render) updates it instead of
// creating a duplicate.
async function findExistingDealForLead(leadId) {
  const matches = await base44.entities.Deal.filter({ lead_id: leadId });
  return Array.isArray(matches) && matches.length > 0 ? matches[0] : null;
}

// A job that's been won/approved gets a Project in the "planning" stage so
// it's immediately visible on the Projects board. Every path that moves a job
// along calls this — the lead Kanban (Won), the Prospects board (Approved)
// and the Pipeline board (Closed Won) — so it skips creating one when the
// client already has an open (not completed/cancelled) project, which also
// makes winning the same job twice harmless.
const CLOSED_PROJECT_STATUSES = ["completed", "cancelled"];

async function findOpenProject({ clientId, name }) {
  const rows = clientId
    ? await base44.entities.Project.filter({ client_id: clientId })
    : await base44.entities.Project.filter({ name });
  return (rows || []).find((p) => !CLOSED_PROJECT_STATUSES.includes(p.status)) || null;
}

/**
 * Ensures a won/approved job has a Project. `client` is the contact-book
 * record (may be null for a Pipeline deal with no lead); `lead` supplies the
 * address/notes/company when there is one. Returns the existing or new
 * project. Retries once after 4s to recover from Supabase auth-lock
 * contention that can cause a "Failed to fetch" right after a status update
 * commits — re-checking first so a create that did land isn't duplicated.
 */
export async function ensureProjectForWonJob({ client = null, lead = null, name, contractValue } = {}) {
  const projectName = (client?.name || lead?.full_name || name || "").trim();
  if (!projectName) return null;
  const lookup = { clientId: client?.id || null, name: projectName };

  const existing = await findOpenProject(lookup);
  if (existing) return carryFilesOntoProject(existing, client, lead, false);

  const value = contractValue != null && contractValue !== ""
    ? Number(contractValue)
    : (Number(lead?.estimated_budget) || 0);
  const payload = {
    name: projectName,
    client_id: client?.id || null,
    status: "planning",
    contract_value: value,
    address: lead?.property_address || client?.address || "",
    notes: lead?.notes || "",
    company_id: lead?.company_id || client?.company_id || null,
  };

  try {
    return await carryFilesOntoProject(await base44.entities.Project.create(payload), client, lead, true);
  } catch (firstErr) {
    await new Promise((r) => setTimeout(r, 4000));
    const landed = await findOpenProject(lookup);
    if (landed) return carryFilesOntoProject(landed, client, lead, false);
    return carryFilesOntoProject(await base44.entities.Project.create(payload), client, lead, true);
  }
}

// A project we just created always receives files still on the contact.
// An existing project receives them only when it is that contact's only open
// job — same rule as carry_lead_files — so a second open job doesn't take
// files that are still shared on the contact.
async function carryFilesOntoProject(project, client, lead, created) {
  if (!project?.id) return project;
  try {
    if (client?.id) {
      const projects = await base44.entities.Project.filter({ client_id: client.id }).catch(() => []);
      const open = (projects || []).filter((p) => !CLOSED_PROJECT_STATUSES.includes(p.status));
      if (created || open.length === 1) await carryContactFilesToProject(client.id, project.id);
    } else if (lead?.id) {
      await carryRecordFiles("lead", lead.id, "project", project.id);
    }
  } catch (err) {
    console.error("Failed to carry files onto project:", err?.message || err);
  }
  // Draft only. Finalize & send is a separate step, and a missing Stripe
  // connection does not block the project.
  queueStripeDraft({ kind: "deposit", project_id: project.id, company_id: project.company_id || null });
  return project;
}

/**
 * Pipeline board: a deal dragged to Closed Won. Uses the deal's lead (and its
 * contact-book Client) when it came from one, otherwise just the deal title.
 */
export async function ensureProjectForWonDeal(deal) {
  let lead = null;
  let client = null;
  if (deal.lead_id) {
    lead = firstMatch(await base44.entities.Lead.filter({ id: deal.lead_id }));
    if (lead) client = await ensureContactForLead(lead);
  }
  return ensureProjectForWonJob({ client, lead, name: deal.title, contractValue: deal.value });
}

// Reaching WON_STATUS pushes the lead's (and its contact-book Client's)
// details into a Deal on the Pipeline board, landed directly in Closed Won.
async function pushWonLeadToPipeline(lead, client) {
  const payload = {
    title: client?.name || lead.full_name,
    value: Number(lead.estimated_budget) || 0,
    stage: PIPELINE_WON_STAGE,
    probability: 100,
    assigned_to: lead.assigned_sales_rep || "",
    lead_id: lead.id,
    brand_company_id: lead.company_id || null,
    won_at: new Date().toISOString(),
  };

  const existingDeal = await findExistingDealForLead(lead.id);
  if (existingDeal) {
    await base44.entities.Deal.update(existingDeal.id, payload);
  } else {
    await base44.entities.Deal.create(payload);
  }
}

/**
 * Updates a Lead's pipeline stage. Reaching PROSPECT_THRESHOLD_STAGE or later
 * flips the persistent is_prospect badge on — it never reverts automatically.
 * Reaching WON_STATUS also pushes the lead into the Pipeline board as a deal.
 */
export async function setLeadStatus(lead, newStatus, { contractValue } = {}) {
  const shouldBeProspect = LEAD_STAGES.indexOf(newStatus) >= LEAD_STAGES.indexOf(PROSPECT_THRESHOLD_STAGE);
  const is_prospect = lead.is_prospect || shouldBeProspect;
  // Crossing the threshold needs a Client row to exist — Prospects.jsx is a
  // Client-based board and has nothing to show without one.
  if (is_prospect && !lead.linked_contact_id) {
    await ensureContactForLead(lead);
  }
  const saved = await base44.entities.Lead.update(lead.id, { status: newStatus, is_prospect });
  // Keep the lead we already had if the update response is missing fields the
  // project/deal step needs (name, company, budget).
  const updatedLead = { ...lead, ...(saved || {}), status: newStatus, is_prospect };

  if (newStatus === WON_STATUS) {
    // The lead's own status change already committed above — a failure
    // pushing it to the Pipeline board must not look like the whole move
    // failed (moveLeadToColumn reverts the Kanban card on any thrown error).
    let client;
    try {
      client = await ensureContactForLead(updatedLead);
      await pushWonLeadToPipeline(updatedLead, client);
      // Advance the client's workflow stage to "approved" to match Won status
      if (client?.id) {
        await base44.entities.Client.update(client.id, { workflow_stage: "approved" });
      }
    } catch (err) {
      console.error("Failed to push won lead to Pipeline board:", err?.message || err);
    }
    try {
      await ensureProjectForWonJob({ client, lead: updatedLead, contractValue });
    } catch (err) {
      console.error("Failed to auto-create project from won lead:", err?.message || err);
    }
  }

  return updatedLead;
}

/**
 * Marks a Lead Lost/No Decision along with a reason code (and optional free
 * text detail) for why it was lost. Also used to edit the reason on a lead
 * that's already in this stage — setLeadStatus is a no-op status-wise then,
 * but harmless to re-run.
 */
export async function markLeadLost(lead, { reason = "", notes = "" } = {}) {
  await setLeadStatus(lead, "Lost/No Decision");
  const payload = { lost_reason: reason || null, lost_reason_notes: notes || null };
  return await base44.entities.Lead.update(lead.id, payload);
}

/**
 * Pulls a Lead back out of Lost/No Decision when it comes back to life —
 * moves it to newStatus (defaults to "Contacted") and clears the stale lost
 * reason/notes so the reactivated lead doesn't still show why it was lost.
 */
export async function reactivateLead(lead, newStatus = "Contacted") {
  await setLeadStatus(lead, newStatus);
  return await base44.entities.Lead.update(lead.id, { lost_reason: null, lost_reason_notes: null });
}

/**
 * Moves a Lead into the "In Design" stage along with the designer assigned
 * to own the work. Also used to reassign the designer on a lead that's
 * already In Design — setLeadStatus is a no-op status-wise then, but
 * harmless to re-run.
 */
export async function assignDesignerAndSetInDesign(lead, designer) {
  await setLeadStatus(lead, "In Design");
  return await base44.entities.Lead.update(lead.id, { assigned_designer: designer || null });
}

/**
 * Assigns or changes a Lead's designer without touching its pipeline stage —
 * for a lead that's already In Design or further along, where forcing the
 * stage back to "In Design" (like assignDesignerAndSetInDesign does) would
 * wrongly regress it.
 */
export async function updateLeadDesigner(lead, designer) {
  return await base44.entities.Lead.update(lead.id, { assigned_designer: designer || null });
}

/**
 * Manually promotes a Lead to Prospect (e.g. before it reaches the normal
 * threshold stage). Ensures its contact-book record exists so billing/project
 * flows have a Client to attach to, then flags the Lead itself as a prospect.
 */
export async function promoteLeadToProspect(lead) {
  await ensureContactForLead(lead);
  await base44.entities.Lead.update(lead.id, { is_prospect: true });
  return { ...lead, is_prospect: true };
}
