
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/* =====================================================
   SRA COMPANY — ADMIN PORTAL
   Existing Dashboard + Complaints + Technicians
   + Assignment Management + Inventory
===================================================== */

const cfg = window.SRA_CONFIG || {};

const configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);

const db = configured
  ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

const $ = id => document.getElementById(id);

let currentUserId = null;
let currentView = "open";
let dashboardFilter = "all";

let records = [];
let requests = [];
let technicians = [];

let parts = [];
let suppliers = [];
let stock = [];
let purchases = [];
let movements = [];
let assignments = [];
let assignmentLogs = []
let technicianReports = [];
let serviceDocuments = [];
let warrantyClaims = [];
let partRecords = [];


/* =====================================================
   COMMON HELPERS
===================================================== */

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-IN");
}

function money(value) {
  return "₹" + Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formValue(form, name) {
  return String(new FormData(form).get(name) ?? "").trim();
}

function setStatus(id, message, isError = false) {
  const element = $(id);
  if (!element) return;
  element.textContent = message;
  element.className = isError ? "form-status error" : "form-status";
}

function note(message, isError = false) {
  const element = $("admin-status");
  if (!element) return;
  element.textContent = message;
  element.className = isError ? "notice error" : "notice";
}

function inventoryNote(message, isError = false) {
  const element = $("inventory-status");
  if (!element) return;
  element.textContent = message;
  element.className = isError
    ? "notice inventory-note error"
    : "notice inventory-note";
}

function showDashboard(show) {
  if ($("admin-login")) $("admin-login").hidden = show;
  if ($("admin-dashboard")) $("admin-dashboard").hidden = !show;
}

function downloadCSV(filename, rows) {
  if (!rows || !rows.length) {
    alert("No records available to export.");
    return;
  }

  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(","),
    ...rows.map(row =>
      headers.map(key => {
        const value = String(row[key] ?? "").replace(/"/g, '""');
        return `"${value}"`;
      }).join(",")
    )
  ].join("\n");

  const blob = new Blob(["\uFEFF" + csv], {
    type: "text/csv;charset=utf-8;"
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}


/* =====================================================
   NAVIGATION
===================================================== */

function showSection(section) {
  const sections = {
    dashboard: "dashboard-section",
    complaints: "complaints-section",
    requests: "requests-section",
    technicians: "technicians-section",
    inventory: "inventory-section",
    settings: "settings-section"
  };

  Object.entries(sections).forEach(([key, id]) => {
    const element = $(id);
    if (element) element.hidden = key !== section;
  });

  const tabs = {
    dashboard: "dashboard-tab",
    complaints: "complaints-tab",
    requests: "requests-tab",
    technicians: "technicians-tab",
    inventory: "inventory-tab",
    settings: "settings-tab"
  };

  Object.entries(tabs).forEach(([key, id]) => {
    const element = $(id);
    if (element) element.classList.toggle("active", key === section);
  });

  if (section === "dashboard") renderDashboard();
}

function switchComplaintView(view) {
  currentView = view;

  if ($("open-tab")) $("open-tab").classList.toggle("active", view === "open");
  if ($("all-tab")) $("all-tab").classList.toggle("active", view === "all");

  renderComplaints();
}

function showInventoryPanel(panel) {
  document.querySelectorAll(".inventory-panel").forEach(element => {
    element.hidden = element.id !== `inv-panel-${panel}`;
  });

  document.querySelectorAll(".inventory-subtabs button").forEach(button => {
    button.classList.toggle("active", button.dataset.invPanel === panel);
  });
}


/* =====================================================
   ASSIGNMENT MANAGEMENT
===================================================== */

function normalizeStatus(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, "_");
}

function getAssignmentComplaintId(item) {
  return item.complaint_id || item.complaint || null;
}

function getAssignmentsForComplaint(complaintId) {
  return assignments.filter(item =>
    String(getAssignmentComplaintId(item)) === String(complaintId)
  );
}

function getLatestAssignment(complaintId) {
  const items = getAssignmentsForComplaint(complaintId);
  if (!items.length) return null;

  return [...items].sort((a, b) =>
    new Date(b.assigned_at || b.created_at || 0) -
    new Date(a.assigned_at || a.created_at || 0)
  )[0];
}

function getAssignmentStatusLabel(status) {
  const labels = {
    assigned: "Assigned",
    in_progress: "In Progress",
    submitted: "Submitted",
    pending_verification: "Pending Verification",
    closed: "Closed",
    reassigned: "Reassigned"
  };

  return labels[normalizeStatus(status)] || status || "Not assigned";
}

function getAssignmentHistory(complaintId) {
  return assignmentLogs
    .filter(log =>
      String(log.complaint_id) === String(complaintId)
    )
    .sort((a, b) =>
      new Date(b.created_at || 0) - new Date(a.created_at || 0)
    );
}

async function loadAssignments() {
  const [assignmentResult, logResult] = await Promise.all([
    db.from("technician_assignments").select("*"),
    db.from("technician_assignment_logs")
      .select("*")
      .order("created_at", { ascending: false })
  ]);

  if (assignmentResult.error) throw assignmentResult.error;
  if (logResult.error) throw logResult.error;

  assignments = assignmentResult.data || [];
  assignmentLogs = logResult.data || [];
}
async function loadAdminReportsAndDocuments() {
  const [reportResult, documentResult] = await Promise.all([
    db.from("technician_reports").select("*"),
    db.from("service_documents")
      .select("*")
      .order("created_at", { ascending: false })
  ]);

  if (reportResult.error) throw reportResult.error;
  if (documentResult.error) throw documentResult.error;

  technicianReports = reportResult.data || [];
  serviceDocuments = documentResult.data || [];

  serviceDocuments = await Promise.all(
    serviceDocuments.map(async file => {
      try {
        const { data, error } = await db.storage
          .from("sra-service-documents")
          .createSignedUrl(file.storage_path, 3600);

        return {
          ...file,
          signed_url: error ? null : data?.signedUrl || null
        };
      } catch (error) {
        return { ...file, signed_url: null };
      }
    })
  );
}


async function assignTechnician(complaintId) {
  const select = $(`assign-technician-${complaintId}`);
  const instructionsField = $(`assign-instructions-${complaintId}`);

  const technicianId = select?.value;
  const instructions = instructionsField?.value.trim() || null;

  if (!technicianId) {
    note("Please select a technician.", true);
    return;
  }

  const technician = technicians.find(item =>
    item.id === technicianId && item.is_active
  );

  if (!technician) {
    note("Selected technician is unavailable or inactive.", true);
    return;
  }

  const complaint = records.find(item =>
    String(item.id) === String(complaintId)
  );

  if (!complaint || normalizeStatus(complaint.status) === "closed") {
    note("This complaint cannot be assigned.", true);
    return;
  }

  const latest = getLatestAssignment(complaintId);
  const latestStatus = normalizeStatus(latest?.status);

  if (latest && !["reassigned", "closed"].includes(latestStatus)) {
    if (!confirm(`Reassign this complaint to ${technician.full_name}?`)) return;
  } else {
    if (!confirm(`Assign this complaint to ${technician.full_name}?`)) return;
  }

  note("Saving technician assignment...");

  const { error } = await db.rpc("sra_admin_assign_complaint", {
    p_complaint_id: complaintId,
    p_technician_id: technicianId,
    p_instructions: instructions
  });

  if (error) {
    note("Assignment failed: " + error.message, true);
    return;
  }

  try {
    await loadAssignments();
    renderComplaints();
    renderDashboard();
    inventoryNote("Assignment information refreshed.");
    note("Technician assignment saved successfully.");
  } catch (refreshError) {
    note("Assignment saved, but refresh failed: " + refreshError.message, true);
  }
}


/* =====================================================
   DASHBOARD
===================================================== */

function getComplaintDashboardStatus(complaint) {
  const complaintStatus = normalizeStatus(complaint.status);
  const related = getAssignmentsForComplaint(complaint.id);

  if (["closed", "completed"].includes(complaintStatus)) return "closed";
  if (complaintStatus === "reopened") return "reopened";
  if (!related.length) return "new";

  const latest = getLatestAssignment(complaint.id);
  const status = normalizeStatus(latest?.status);

  if (["completed", "complete", "resolved", "closed"].includes(status)) {
    return "closed";
  }

  if (["in_progress", "working"].includes(status)) return "in_progress";

  if (["pending", "on_hold", "pending_verification"].includes(status)) {
    return "pending";
  }

  if (["reopened", "re_opened"].includes(status)) return "reopened";

  return "assigned";
}

function dashboardMatches(complaint, filter) {
  return filter === "all" ||
    getComplaintDashboardStatus(complaint) === filter;
}

function setDashboardCount(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function renderDashboard() {
  if (!$("dashboard-section")) return;

  const counts = {
    all: records.length,
    new: 0,
    assigned: 0,
    in_progress: 0,
    pending: 0,
    completed: 0,
    closed: 0,
    reopened: 0
  };

  records.forEach(item => {
    const status = getComplaintDashboardStatus(item);
    if (Object.prototype.hasOwnProperty.call(counts, status)) {
      counts[status]++;
    }
  });

  setDashboardCount("dash-total-calls", counts.all);
  setDashboardCount("dash-new-unassigned", counts.new);
  setDashboardCount("dash-assigned", counts.assigned);
  setDashboardCount("dash-in-progress", counts.in_progress);
  setDashboardCount("dash-pending", counts.pending);
  setDashboardCount("dash-completed", counts.completed);
  setDashboardCount("dash-closed", counts.closed);
  setDashboardCount("dash-reopened", counts.reopened);

  renderDashboardRecent();
  renderDashboardTechnicians();
}

function renderDashboardRecent() {
  const body = $("dashboard-recent-rows");
  if (!body) return;

  const recent = [...records]
    .sort((a, b) =>
      new Date(b.created_at || 0) - new Date(a.created_at || 0)
    )
    .slice(0, 8);

  if (!recent.length) {
    body.innerHTML = '<tr><td colspan="6">No recent service calls available.</td></tr>';
    return;
  }

  body.innerHTML = recent.map(item => {
    const status = getComplaintDashboardStatus(item);

    return `
      <tr>
        <td>${safe(String(item.id).slice(0, 8))}</td>
        <td>${safe(item.customer_name)}</td>
        <td>${safe(item.phone)}</td>
        <td>${safe(item.issue_type)}</td>
        <td>${safe(status.replace(/_/g, " ").toUpperCase())}</td>
        <td>${safe(formatDate(item.created_at))}</td>
      </tr>
    `;
  }).join("");
}

function renderDashboardTechnicians() {
  const body = $("dashboard-technician-rows");
  if (!body) return;

  if (!technicians.length) {
    body.innerHTML = '<tr><td colspan="4">No technicians registered.</td></tr>';
    return;
  }

  body.innerHTML = technicians.map(technician => {
    const assigned = assignments.filter(item =>
      item.technician_id === technician.id
    );

    const active = assigned.filter(item =>
      ["assigned", "in_progress", "submitted", "pending_verification"]
        .includes(normalizeStatus(item.status))
    );

    const completed = assigned.filter(item =>
      normalizeStatus(item.status) === "closed"
    );

    return `
      <tr>
        <td>${safe(technician.employee_id)}</td>
        <td>${safe(technician.full_name)}</td>
        <td>${active.length}</td>
        <td>${completed.length}</td>
      </tr>
    `;
  }).join("");
}

function applyDashboardFilter(filter) {
  dashboardFilter = filter || "all";
  showSection("complaints");
  switchComplaintView("all");
}


/* =====================================================
   COMPLAINTS
===================================================== */


function renderComplaints() {
  const body = $("complaint-rows");
  if (!body) return;

  const open = records.filter(item =>
    normalizeStatus(item.status) !== "closed"
  );

  if ($("open-count")) $("open-count").textContent = open.length;
  if ($("all-count")) $("all-count").textContent = records.length;

  let visible = currentView === "open" ? open : records;

  if (dashboardFilter !== "all") {
    visible = visible.filter(item =>
      dashboardMatches(item, dashboardFilter)
    );
  }

  if (!visible.length) {
    body.innerHTML =
      '<tr><td colspan="6">No complaints available in this category.</td></tr>';
    return;
  }

  body.innerHTML = visible.map(item => {
    const latest = getLatestAssignment(item.id);
    const tech = latest
      ? technicians.find(t => t.id === latest.technician_id)
      : null;

    const status = normalizeStatus(latest?.status);
    const closed = normalizeStatus(item.status) === "closed";
    const activeTechnicians = technicians.filter(t => t.is_active);
    const history = getAssignmentHistory(item.id);

    const report = latest
      ? technicianReports.find(r =>
          r.assignment_id === latest.id
        )
      : null;

    const reportData = report?.report_data || {};
    const documents = latest
      ? serviceDocuments.filter(file =>
          file.assignment_id === latest.id
        )
      : [];

    const canVerify = !!latest &&
      ["submitted", "pending_verification"].includes(status) &&
      normalizeStatus(report?.status) === "pending_verification";

    const reportHTML = report ? `
      <details class="sra-report-details" style="margin-top:12px;">
        <summary><strong>Technician Work Report — ${safe(report.status)}</strong></summary>
        <div style="padding:10px;border:1px solid #ddd;border-radius:8px;margin-top:8px;">
          <p><strong>Work Performed:</strong><br>
            ${safe(reportData.work_performed || "—")}
          </p>
          <p><strong>Service Result:</strong>
            ${safe(reportData.service_result || "—")}
          </p>
          <p><strong>Parts Used:</strong><br>
            ${safe(reportData.parts_used || "—")}
          </p>
          <p><strong>Labour Charge:</strong>
            ${money(reportData.labour_charge)}
          </p>
          <p><strong>Parts Charge:</strong>
            ${money(reportData.parts_charge)}
          </p>
          <p><strong>Total Charge:</strong>
            ${money(reportData.total_charge)}
          </p>
          <p><strong>Payment Status:</strong>
            ${safe(reportData.payment_status || "—")}
          </p>
          <p><strong>Payment Amount:</strong>
            ${money(reportData.payment_amount)}
          </p>
          <p><strong>Customer Remarks:</strong><br>
            ${safe(reportData.customer_remarks || "—")}
          </p>
          <p><strong>Submitted By:</strong>
            ${safe(reportData.submitted_by_employee || "—")}
          </p>
          <p><strong>Report Date:</strong>
            ${safe(formatDate(reportData.report_created_at || report.created_at))}
          </p>
          ${report.admin_notes ? `
            <p><strong>Admin Notes:</strong><br>
              ${safe(report.admin_notes)}
            </p>
          ` : ""}
        </div>
      </details>
    ` : "";

    const documentsHTML = documents.length ? `
      <div style="margin-top:10px;">
        <strong>Uploaded Photos / Documents:</strong>
        ${documents.map(file => `
          <div style="margin:6px 0;">
            ${file.signed_url
              ? `<a href="${safe(file.signed_url)}" target="_blank" rel="noopener noreferrer">${safe(file.file_name || "Open document")}</a>`
              : safe(file.file_name || "Document link unavailable")}
            <small> (${safe(file.category || "File")})</small>
          </div>
        `).join("")}
      </div>
    ` : (report ? "<p>No documents uploaded.</p>" : "");

    let actionHTML = "";

    if (closed) {
      actionHTML = '<span class="status-pill">Complaint Closed</span>';
    } else {
      const assignmentControls = canVerify ? `
        <p><strong>Reassignment locked:</strong> Report submitted for Admin verification.</p>
      ` : `
        <label for="assign-technician-${safe(item.id)}">Assign / Reassign</label>
        <select id="assign-technician-${safe(item.id)}">
          <option value="">Select technician</option>
          ${activeTechnicians.map(t => `
            <option value="${safe(t.id)}"
              ${latest?.technician_id === t.id ? "selected" : ""}>
              ${safe(t.employee_id)} — ${safe(t.full_name)}
            </option>
          `).join("")}
        </select>

        <textarea
          id="assign-instructions-${safe(item.id)}"
          placeholder="Instructions for technician"
          rows="2"
        ></textarea>

        <button type="button" data-assign="${safe(item.id)}">
          ${latest ? "Reassign Technician" : "Assign Technician"}
        </button>
      `;

      actionHTML = `
        <div class="sra-assignment-box">
          <strong>Technician:</strong>
          ${safe(tech ? `${tech.employee_id} — ${tech.full_name}` : "Not assigned")}
          <br>
          <strong>Assignment status:</strong>
          ${safe(getAssignmentStatusLabel(latest?.status))}
          <br><br>

          ${assignmentControls}

          ${canVerify ? `
            <button type="button" data-final-close="${safe(latest.id)}">
              Verify & Final Close
            </button>
          ` : ""}

          ${reportHTML}
          ${documentsHTML}

          ${history.length ? `
            <details>
              <summary>Assignment History (${history.length})</summary>
              ${history.map(log => `
                <div class="sra-history-item">
                  <strong>${safe(log.action)}</strong><br>
                  ${safe(formatDate(log.created_at))}<br>
                  ${safe(log.notes || "")}
                </div>
              `).join("")}
            </details>
          ` : ""}
        </div>
      `;
    }

    return `
      <tr>
        <td>${safe(formatDate(item.created_at))}</td>
        <td>${safe(item.customer_name)}</td>
        <td><a href="tel:${safe(item.phone)}">${safe(item.phone)}</a></td>
        <td>${safe(item.issue_type)}</td>
        <td>
          <strong>${safe(item.address)}</strong><br>
          ${safe(item.description)}
        </td>
        <td>${actionHTML}</td>
      </tr>
    `;
  }).join("");
}



async function loadComplaints() {
  const { data, error } = await db
    .from("complaints")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;

  records = data || [];
  renderComplaints();
  renderDashboard();
}

async function createManualComplaint(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const submitButton = $("manual-complaint-submit");

  const payload = {
    customer_name: formValue(form, "customer_name"),
    phone: formValue(form, "phone"),
    address: formValue(form, "address"),
    issue_type: formValue(form, "issue_type"),
    description: formValue(form, "description"),
    status: "open"
  };

  if (!currentUserId) {
    setStatus("manual-complaint-status", "Admin session not found. Please sign in again.", true);
    return;
  }

  if (!payload.customer_name || !payload.phone || !payload.address ||
      !payload.issue_type || !payload.description) {
    setStatus("manual-complaint-status", "Please fill in all complaint details.", true);
    return;
  }

  if (payload.customer_name.length > 100 ||
      payload.address.length > 300 ||
      payload.issue_type.length > 100 ||
      payload.description.length > 1500) {
    setStatus("manual-complaint-status", "One or more fields exceed the allowed length.", true);
    return;
  }

  if (!/^[6-9][0-9]{9}$/.test(payload.phone)) {
    setStatus("manual-complaint-status", "Enter a valid 10-digit Indian mobile number.", true);
    return;
  }

  if (submitButton) submitButton.disabled = true;
  setStatus("manual-complaint-status", "Registering complaint...");

  try {
    const { error } = await db.from("complaints").insert(payload);
    if (error) throw error;

    form.reset();
    setStatus("manual-complaint-status",
      "Complaint registered successfully. No customer notification was sent.");

    currentView = "open";
    dashboardFilter = "all";

    await refreshAll();
    switchComplaintView("open");

  } catch (error) {
    setStatus("manual-complaint-status", "Complaint registration failed: " + error.message, true);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

/*
  Final closure is allowed only through the existing
  database RPC after technician report verification.
*/

async function closeComplaint(assignmentId) {
  if (!assignmentId) return;

  const assignment = assignments.find(item => item.id === assignmentId);

  const report = technicianReports.find(item =>
    item.assignment_id === assignmentId
  );

  if (
    !assignment ||
    !["submitted", "pending_verification"].includes(
      normalizeStatus(assignment.status)
    ) ||
    normalizeStatus(report?.status) !== "pending_verification"
  ) {
    note("Technician report is not ready for Admin verification.", true);
    return;
  }

  const adminNotes = prompt("Enter Admin verification notes (optional):");
  if (adminNotes === null) return;

  if (!confirm("Confirm final verification and close this complaint?")) return;

  note("Verifying report and closing complaint...");

  const { data, error } = await db.rpc("sra_admin_close_assignment", {
    p_assignment_id: assignmentId,
    p_admin_notes: adminNotes.trim() || null
  });

  if (error) {
    note("Could not close complaint: " + error.message, true);
    return;
  }

  if (data !== true) {
    note("Database did not confirm complaint closure.", true);
    return;
  }

  await refreshAll();
  note("Complaint verified and closed successfully.");
}


  const adminNotes = prompt("Enter Admin verification notes (optional):");
  if (adminNotes === null) return;

  if (!confirm("Confirm final verification and close this complaint?")) return;

  note("Verifying report and closing complaint...");

  const { data, error } = await db.rpc("sra_admin_close_assignment", {
    p_assignment_id: assignmentId,
    p_admin_notes: adminNotes.trim() || null
  });

  if (error) {
    note("Could not close complaint: " + error.message, true);
    return;
  }

  if (data !== true) {
    note("Database did not confirm complaint closure.", true);
    return;
  }

  await refreshAll();
  note("Complaint verified and closed successfully.");
}


/* =====================================================
   CONNECTION REQUESTS
===================================================== */

function renderRequests() {
  if ($("request-count")) $("request-count").textContent = requests.length;

  if (!$("request-rows")) return;

  if (!requests.length) {
    $("request-rows").innerHTML =
      '<tr><td colspan="7">No connection requests available.</td></tr>';
    return;
  }

  $("request-rows").innerHTML = requests.map(item => `
    <tr>
      <td>${safe(formatDate(item.created_at))}</td>
      <td>${safe(item.full_name)}</td>
      <td>${safe(item.phone)}</td>
      <td>${safe(item.email)}</td>
      <td>${safe(item.plan)}</td>
      <td>${safe(item.address)}</td>
      <td>${safe(item.contact_time || "Anytime")}</td>
    </tr>
  `).join("");
}

async function loadRequests() {
  const { data, error } = await db
    .from("connection_requests")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  requests = data || [];
  renderRequests();
}


/* =====================================================
   TECHNICIANS
===================================================== */

function renderTechnicians() {
  if (!$("technician-rows")) return;

  if (!technicians.length) {
    $("technician-rows").innerHTML =
      '<tr><td colspan="5">No technicians registered.</td></tr>';
    return;
  }

  $("technician-rows").innerHTML = technicians.map(item => `
    <tr>
      <td>${safe(item.employee_id)}</td>
      <td>${safe(item.full_name)}</td>
      <td>${safe(item.phone)}</td>
      <td>${item.is_active ? "Active" : "Inactive"}</td>
      <td>${safe(formatDate(item.created_at))}</td>
    </tr>
  `).join("");
}

async function loadTechnicians() {
  const { data, error } = await db
    .from("technician_profiles")
    .select("id, employee_id, full_name, phone, is_active, created_at")
    .order("created_at", { ascending: false });

  if (error) throw error;

  technicians = data || [];
  renderTechnicians();
  renderDashboard();
}

async function createTechnician(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const technicianData = {
    employee_id: formValue(form, "employee_id"),
    full_name: formValue(form, "full_name"),
    phone: formValue(form, "phone"),
    email: formValue(form, "email"),
    password: formValue(form, "password")
  };

  if (technicianData.password.length < 12) {
    $("technician-status").textContent =
      "Password must contain at least 12 characters.";
    return;
  }

  $("technician-status").textContent = "Creating technician account...";

  try {
    const { data, error } = await db.functions.invoke(
      "admin-create-technician",
      { body: technicianData }
    );

    if (error) throw error;

    if (data?.error) {
      $("technician-status").textContent = data.error;
      return;
    }

    $("technician-status").textContent =
      `Technician created successfully. Employee ID: ${technicianData.employee_id}`;

    form.reset();
    await loadTechnicians();

  } catch (error) {
    $("technician-status").textContent = error.message;
  }
}


/* =====================================================
   ADMIN ACCOUNT SETTINGS
===================================================== */

async function changeAdminPassword(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const currentPassword = formValue(form, "current_password");
  const newPassword = formValue(form, "new_password");
  const confirmPassword = formValue(form, "confirm_password");
  const status = $("password-change-status");

  if (!status) return;
  status.textContent = "";

  if (!currentUserId) {
    status.textContent = "Admin session not found. Please sign in again.";
    return;
  }

  if (!currentPassword || !newPassword || !confirmPassword) {
    status.textContent = "Please fill in all password fields.";
    return;
  }

  if (newPassword.length < 12) {
    status.textContent = "New password must contain at least 12 characters.";
    return;
  }

  if (newPassword !== confirmPassword) {
    status.textContent = "New password and confirmation do not match.";
    return;
  }

  if (newPassword === currentPassword) {
    status.textContent = "New password must be different from current password.";
    return;
  }

  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton) submitButton.disabled = true;

  try {
    status.textContent = "Verifying Admin account...";

    const { data: userData, error: userError } = await db.auth.getUser();

    if (userError || !userData?.user ||
        userData.user.id !== currentUserId || !userData.user.email) {
      status.textContent = "Admin session could not be verified. Please sign in again.";
      return;
    }

    const { data: profile, error: profileError } = await db
      .from("admin_profiles")
      .select("role")
      .eq("id", currentUserId)
      .maybeSingle();

    if (profileError || !profile || profile.role !== "admin") {
      status.textContent = "Admin permission verification failed.";
      return;
    }

    status.textContent = "Verifying current password...";

    const { error: verifyError } = await db.auth.signInWithPassword({
      email: userData.user.email,
      password: currentPassword
    });

    if (verifyError) {
      status.textContent = "Current password is incorrect.";
      return;
    }

    status.textContent = "Updating Admin password...";

    const { error: updateError } = await db.auth.updateUser({
      password: newPassword
    });

    if (updateError) {
      status.textContent = "Password could not be changed: " + updateError.message;
      return;
    }

    form.reset();
    status.textContent = "Admin password changed successfully.";

  } catch (error) {
    status.textContent = "Password update failed: " + error.message;
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}


/* =====================================================
   INVENTORY SELECT HELPERS
===================================================== */

function setOptions(id, items, valueField, labelFunction, firstLabel) {
  const select = $(id);
  if (!select) return;

  const previous = select.value;

  select.innerHTML =
    `<option value="">${safe(firstLabel || "Select")}</option>` +
    items.map(item => `
      <option value="${safe(item[valueField])}">
        ${safe(labelFunction(item))}
      </option>
    `).join("");

  if (items.some(item => String(item[valueField]) === previous)) {
    select.value = previous;
  }
}

function getPartName(id) {
  return parts.find(item => item.id === id)?.part_name || id || "—";
}

function getSupplierName(id) {
  return suppliers.find(item => item.id === id)?.supplier_name || id || "—";
}

function getTechnicianName(id) {
  const item = technicians.find(tech => tech.id === id);
  return item ? `${item.employee_id} — ${item.full_name}` : id || "—";
}

function getAssignmentLabel(item) {
  const complaint = item.complaint_id || item.id;
  return `${String(complaint).slice(0, 12)} — ${item.status || "Assignment"}`;
}

function populateAssignmentSelect(selectId, technicianId) {
  const available = assignments.filter(item => {
    const active = ["assigned", "in_progress"].includes(normalizeStatus(item.status));
    return active && (!technicianId || item.technician_id === technicianId);
  });

  setOptions(selectId, available, "id", getAssignmentLabel, "Select active assignment");
}

function populateInventorySelects() {
  const partLabel = item => `${item.part_code} — ${item.part_name}`;
  const activeSuppliers = suppliers.filter(item => item.is_active);

  [
    "purchase-part",
    "issue-part",
    "return-part",
    "defective-part",
    "warranty-part"
  ].forEach(id => setOptions(id, parts, "id", partLabel, "Select part"));

  ["purchase-supplier", "warranty-supplier"].forEach(id => {
    setOptions(id, activeSuppliers, "id", item => item.supplier_name, "Select supplier");
  });

  [
    "issue-technician",
    "return-technician",
    "defective-technician",
    "warranty-technician"
  ].forEach(id => {
    setOptions(
      id,
      technicians.filter(item => item.is_active),
      "id",
      item => `${item.employee_id} — ${item.full_name}`,
      "Select technician"
    );
  });

  if ($("issue-technician")) populateAssignmentSelect("issue-assignment", $("issue-technician").value);
  if ($("return-technician")) populateAssignmentSelect("return-assignment", $("return-technician").value);
  if ($("defective-technician")) populateAssignmentSelect("defective-assignment", $("defective-technician").value);
  if ($("warranty-technician")) populateAssignmentSelect("warranty-assignment", $("warranty-technician").value);
}


/* =====================================================
   INVENTORY DATA LOADING
===================================================== */

async function loadInventory() {
  inventoryNote("Loading inventory records...");

  const results = await Promise.all([
    db.from("inventory_parts").select("*").order("part_name"),
    db.from("inventory_suppliers").select("*").order("supplier_name"),
    db.from("inventory_stock").select("*").order("part_name"),
    db.from("inventory_purchases").select("*").order("created_at", { ascending: false }),
    db.from("inventory_movements").select("*").order("created_at", { ascending: false }),
    db.from("technician_assignments").select("*"),
    db.from("inventory_warranty_claims").select("*").order("created_at", { ascending: false }),
    db.from("technician_part_records").select("*")
  ]);

  const labels = [
    "Parts", "Suppliers", "Stock", "Purchases",
    "Movements", "Assignments", "Warranty", "Technician part records"
  ];

  const errors = results
    .map((result, index) => result.error ? `${labels[index]}: ${result.error.message}` : null)
    .filter(Boolean);

  if (errors.length) {
    inventoryNote(errors.join(" | "), true);
    return;
  }

  parts = results[0].data || [];
  suppliers = results[1].data || [];
  stock = results[2].data || [];
  purchases = results[3].data || [];
  movements = results[4].data || [];
  assignments = results[5].data || [];
  warrantyClaims = results[6].data || [];
  partRecords = results[7].data || [];

  populateInventorySelects();
  renderInventory();
  renderDashboard();

  inventoryNote("Inventory records loaded successfully.");
}


/* =====================================================
   INVENTORY RENDERING
===================================================== */

function renderInventory() {
  renderStock();
  renderParts();
  renderSuppliers();
  renderPurchases();
  renderMovements();
  renderWarranty();
  renderOutstanding();
  renderInventoryStats();
}

function renderInventoryStats() {
  const totalStock = stock.reduce((sum, item) =>
    sum + Number(item.available_stock || 0), 0);

  const lowStock = stock.filter(item =>
    Number(item.available_stock || 0) <= Number(item.minimum_stock || 0)
  ).length;

  const outstanding = getOutstandingParts();

  const defective = movements
    .filter(item => item.movement_type === "defective_return")
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  if ($("inv-total-parts")) $("inv-total-parts").textContent = parts.length;
  if ($("inv-total-stock")) $("inv-total-stock").textContent = totalStock;
  if ($("inv-low-stock")) $("inv-low-stock").textContent = lowStock;

  if ($("inv-suppliers-count")) {
    $("inv-suppliers-count").textContent = suppliers.filter(item => item.is_active).length;
  }

  if ($("inv-outstanding-count")) {
    $("inv-outstanding-count").textContent =
      outstanding.reduce((sum, item) => sum + item.outstanding, 0);
  }

  if ($("inv-defective-count")) $("inv-defective-count").textContent = defective;
}

function renderStock() {
  if (!$("inventory-overview-rows")) return;

  if (!stock.length) {
    $("inventory-overview-rows").innerHTML =
      '<tr><td colspan="7">No stock records available.</td></tr>';
    return;
  }

  $("inventory-overview-rows").innerHTML = stock.map(item => {
    const low = Number(item.available_stock || 0) <= Number(item.minimum_stock || 0);

    return `
      <tr>
        <td>${safe(item.part_code)}</td>
        <td>${safe(item.part_name)}</td>
        <td>${safe(item.brand)}</td>
        <td>${safe(item.appliance_type)}</td>
        <td>${Number(item.available_stock || 0)}</td>
        <td>${Number(item.minimum_stock || 0)}</td>
        <td>${low ? '<span class="low-stock">LOW STOCK</span>' : "Normal"}</td>
      </tr>
    `;
  }).join("");
}

function renderParts() {
  if (!$("inventory-parts-rows")) return;

  if (!parts.length) {
    $("inventory-parts-rows").innerHTML =
      '<tr><td colspan="6">No parts added.</td></tr>';
    return;
  }

  $("inventory-parts-rows").innerHTML = parts.map(item => `
    <tr>
      <td>${safe(item.part_code)}</td>
      <td>${safe(item.part_name)}</td>
      <td>${safe(item.brand)}</td>
      <td>${safe(item.appliance_type)}</td>
      <td>${safe(item.unit)}</td>
      <td>${Number(item.minimum_stock || 0)}</td>
    </tr>
  `).join("");
}

function renderSuppliers() {
  if (!$("inventory-suppliers-rows")) return;

  if (!suppliers.length) {
    $("inventory-suppliers-rows").innerHTML =
      '<tr><td colspan="6">No suppliers added.</td></tr>';
    return;
  }

  $("inventory-suppliers-rows").innerHTML = suppliers.map(item => `
    <tr>
      <td>${safe(item.supplier_name)}</td>
      <td>${safe(item.contact_person)}</td>
      <td>${safe(item.phone)}</td>
      <td>${safe(item.email)}</td>
      <td>${safe(item.gst_number)}</td>
      <td>${item.is_active ? "Active" : "Inactive"}</td>
    </tr>
  `).join("");
}

function renderPurchases() {
  if (!$("inventory-purchases-rows")) return;

  if (!purchases.length) {
    $("inventory-purchases-rows").innerHTML =
      '<tr><td colspan="7">No purchases recorded.</td></tr>';
    return;
  }

  $("inventory-purchases-rows").innerHTML = purchases.map(item => `
    <tr>
      <td>${safe(item.invoice_date)}</td>
      <td>${safe(item.invoice_number)}</td>
      <td>${safe(getPartName(item.part_id))}</td>
      <td>${safe(getSupplierName(item.supplier_id))}</td>
      <td>${Number(item.quantity || 0)}</td>
      <td>${money(item.unit_cost)}</td>
      <td>${money(item.total_cost)}</td>
    </tr>
  `).join("");
}

function renderMovements() {
  if (!$("inventory-movements-rows")) return;

  if (!movements.length) {
    $("inventory-movements-rows").innerHTML =
      '<tr><td colspan="7">No stock movements recorded.</td></tr>';
    return;
  }

  $("inventory-movements-rows").innerHTML = movements.map(item => `
    <tr>
      <td>${safe(formatDate(item.created_at))}</td>
      <td>${safe(getPartName(item.part_id))}</td>
      <td>${safe(item.movement_type)}</td>
      <td>${Number(item.quantity || 0)}</td>
      <td>${safe(getTechnicianName(item.technician_id))}</td>
      <td>${safe(item.assignment_id || "—")}</td>
      <td>${safe(item.notes)}</td>
    </tr>
  `).join("");
}

function renderWarranty() {
  if (!$("inventory-warranty-rows")) return;

  if (!warrantyClaims.length) {
    $("inventory-warranty-rows").innerHTML =
      '<tr><td colspan="7">No warranty claims recorded.</td></tr>';
    return;
  }

  $("inventory-warranty-rows").innerHTML = warrantyClaims.map(item => `
    <tr>
      <td>${safe(formatDate(item.created_at))}</td>
      <td>${safe(getPartName(item.part_id))}</td>
      <td>${safe(getSupplierName(item.supplier_id))}</td>
      <td>${Number(item.quantity || 0)}</td>
      <td>${safe(item.warranty_reference)}</td>
      <td>${safe(item.status)}</td>
      <td>${Number(item.replacement_quantity || 0)}</td>
    </tr>
  `).join("");
}


/* =====================================================
   OUTSTANDING PARTS
===================================================== */

function getOutstandingParts() {
  const map = new Map();

  movements.forEach(item => {
    if (!item.technician_id || !item.assignment_id) return;

    const key = [item.part_id, item.technician_id, item.assignment_id].join("|");

    if (!map.has(key)) {
      map.set(key, {
        part_id: item.part_id,
        technician_id: item.technician_id,
        assignment_id: item.assignment_id,
        issued: 0,
        returned: 0,
        installed: 0
      });
    }

    const entry = map.get(key);
    const quantity = Number(item.quantity || 0);

    if (item.movement_type === "issue") entry.issued += quantity;

    if (["return", "defective_return"].includes(item.movement_type)) {
      entry.returned += quantity;
    }
  });

  partRecords.forEach(item => {
    if (item.part_status !== "installed") return;

    const key = [item.part_id, item.technician_id, item.assignment_id].join("|");

    if (map.has(key)) {
      map.get(key).installed += Number(item.quantity || 0);
    }
  });

  return Array.from(map.values())
    .map(item => ({
      ...item,
      outstanding: Math.max(0, item.issued - item.returned - item.installed)
    }))
    .filter(item => item.issued > 0);
}

function renderOutstanding() {
  const items = getOutstandingParts();

  const html = items.length
    ? items.map(item => `
      <tr>
        <td>${safe(getTechnicianName(item.technician_id))}</td>
        <td>${safe(getPartName(item.part_id))}</td>
        <td>${safe(item.assignment_id)}</td>
        <td>${item.issued}</td>
        <td>${item.returned + item.installed}</td>
        <td><strong>${item.outstanding}</strong></td>
      </tr>
    `).join("")
    : '<tr><td colspan="6">No outstanding parts.</td></tr>';

  if ($("inventory-outstanding-rows")) {
    $("inventory-outstanding-rows").innerHTML = html;
  }

  if ($("inventory-return-outstanding-rows")) {
    $("inventory-return-outstanding-rows").innerHTML = html;
  }
}


/* =====================================================
   INVENTORY FORMS
===================================================== */

async function addInventoryPart(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const payload = {
    part_code: formValue(form, "part_code"),
    part_name: formValue(form, "part_name"),
    brand: formValue(form, "brand") || null,
    appliance_type: formValue(form, "appliance_type") || null,
    description: formValue(form, "description") || null,
    unit: formValue(form, "unit"),
    minimum_stock: Number(formValue(form, "minimum_stock") || 0)
  };

  const { error } = await db.from("inventory_parts").insert(payload);

  if (error) {
    inventoryNote("Part could not be added: " + error.message, true);
    return;
  }

  form.reset();
  inventoryNote("Part added successfully.");
  await loadInventory();
}

async function addInventorySupplier(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const payload = {
    supplier_name: formValue(form, "supplier_name"),
    contact_person: formValue(form, "contact_person") || null,
    phone: formValue(form, "phone") || null,
    email: formValue(form, "email") || null,
    address: formValue(form, "address") || null,
    gst_number: formValue(form, "gst_number") || null,
    notes: formValue(form, "notes") || null,
    is_active: true
  };

  const { error } = await db.from("inventory_suppliers").insert(payload);

  if (error) {
    inventoryNote("Supplier could not be added: " + error.message, true);
    return;
  }

  form.reset();
  inventoryNote("Supplier added successfully.");
  await loadInventory();
}

function updatePurchaseTotal() {
  const form = $("inventory-purchase-form");
  if (!form) return;

  const quantity = Number(formValue(form, "quantity") || 0);
  const unitCost = Number(formValue(form, "unit_cost") || 0);

  if ($("purchase-total")) {
    $("purchase-total").value = quantity > 0 ? money(quantity * unitCost) : "";
  }
}

async function addInventoryPurchase(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const quantity = Number(formValue(form, "quantity"));
  const unitCost = Number(formValue(form, "unit_cost"));

  if (!Number.isInteger(quantity) || quantity <= 0 ||
      !Number.isFinite(unitCost) || unitCost < 0) {
    setStatus("purchase-status", "Enter valid quantity and unit cost.", true);
    return;
  }

  const payload = {
    part_id: formValue(form, "part_id"),
    supplier_id: formValue(form, "supplier_id"),
    invoice_number: formValue(form, "invoice_number") || null,
    invoice_date: formValue(form, "invoice_date"),
    quantity,
    unit_cost: unitCost,
    total_cost: Number((quantity * unitCost).toFixed(2)),
    notes: formValue(form, "notes") || null,
    recorded_by: currentUserId
  };

  setStatus("purchase-status", "Saving purchase...");

  const { error } = await db.from("inventory_purchases").insert(payload);

  if (error) {
    setStatus("purchase-status", error.message, true);
    return;
  }

  form.reset();
  if ($("purchase-total")) $("purchase-total").value = "";

  setStatus("purchase-status", "Purchase saved. Stock movement is recorded by the database.");
  await loadInventory();
}

async function issueInventoryPart(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const payload = {
    p_part_id: formValue(form, "part_id"),
    p_technician_id: formValue(form, "technician_id"),
    p_assignment_id: formValue(form, "assignment_id"),
    p_quantity: Number(formValue(form, "quantity")),
    p_notes: formValue(form, "notes") || "Rental issue to technician"
  };

  if (!Number.isInteger(payload.p_quantity) || payload.p_quantity <= 0) {
    setStatus("issue-status", "Enter a valid quantity.", true);
    return;
  }

  setStatus("issue-status", "Issuing part...");

  const { error } = await db.rpc("sra_admin_issue_inventory_part", payload);

  if (error) {
    setStatus("issue-status", error.message, true);
    return;
  }

  form.reset();
  setStatus("issue-status", "Part issued successfully. Main stock has been reduced.");
  await loadInventory();
}

async function returnUnusedPart(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const payload = {
    p_part_id: formValue(form, "part_id"),
    p_technician_id: formValue(form, "technician_id"),
    p_assignment_id: formValue(form, "assignment_id"),
    p_quantity: Number(formValue(form, "quantity")),
    p_notes: formValue(form, "notes") ||
      "New / unused part returned and checked by Admin"
  };

  if (!Number.isInteger(payload.p_quantity) || payload.p_quantity <= 0) {
    setStatus("return-status", "Enter a valid quantity.", true);
    return;
  }

  if (!confirm("Confirm that the returned part is NEW / UNUSED and usable?")) return;

  setStatus("return-status", "Recording new / unused return...");

  const { error } = await db.rpc("sra_admin_record_inventory_return", payload);

  if (error) {
    setStatus("return-status", error.message, true);
    return;
  }

  form.reset();
  setStatus("return-status", "New / unused return recorded. Main usable stock has increased.");
  await loadInventory();
}

async function returnDefectivePart(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const payload = {
    p_part_id: formValue(form, "part_id"),
    p_technician_id: formValue(form, "technician_id"),
    p_assignment_id: formValue(form, "assignment_id"),
    p_quantity: Number(formValue(form, "quantity")),
    p_notes: formValue(form, "notes") || "Defective / damaged part returned"
  };

  if (!Number.isInteger(payload.p_quantity) || payload.p_quantity <= 0) {
    setStatus("defective-return-status", "Enter a valid quantity.", true);
    return;
  }

  if (!confirm("Confirm that this part is DEFECTIVE / DAMAGED?")) return;

  setStatus("defective-return-status", "Recording defective return...");

  const { error } = await db.rpc("sra_admin_record_inventory_defective_return", payload);

  if (error) {
    setStatus("defective-return-status", error.message, true);
    return;
  }

  form.reset();
  setStatus("defective-return-status",
    "Defective return recorded separately. Main usable stock has not increased.");
  await loadInventory();
}

async function createWarrantyClaim(event) {
  event.preventDefault();
  const form = event.currentTarget;

  const payload = {
    part_id: formValue(form, "part_id"),
    supplier_id: formValue(form, "supplier_id"),
    technician_id: formValue(form, "technician_id") || null,
    assignment_id: formValue(form, "assignment_id") || null,
    quantity: Number(formValue(form, "quantity")),
    warranty_reference: formValue(form, "warranty_reference") || null,
    sent_date: formValue(form, "sent_date") || null,
    status: "sent_to_supplier",
    replacement_quantity: 0,
    received_date: null,
    remarks: formValue(form, "remarks") || null,
    recorded_by: currentUserId
  };

  if (!Number.isInteger(payload.quantity) || payload.quantity <= 0) {
    setStatus("warranty-status", "Enter a valid quantity.", true);
    return;
  }

  setStatus("warranty-status", "Creating warranty claim...");

  const { error } = await db.from("inventory_warranty_claims").insert(payload);

  if (error) {
    setStatus("warranty-status", error.message, true);
    return;
  }

  form.reset();
  setStatus("warranty-status", "Warranty claim created. Update its status after supplier response.");
  await loadInventory();
}


/* =====================================================
   CSV EXPORTS
===================================================== */

function exportStock() {
  downloadCSV("SRA-Inventory-Stock.csv", stock);
}

function exportMovements() {
  downloadCSV("SRA-Inventory-Movements.csv", movements.map(item => ({
    date: item.created_at,
    part: getPartName(item.part_id),
    movement: item.movement_type,
    quantity: item.quantity,
    technician: getTechnicianName(item.technician_id),
    assignment: item.assignment_id,
    notes: item.notes
  })));
}

function exportPurchases() {
  downloadCSV("SRA-Inventory-Purchases.csv", purchases.map(item => ({
    date: item.invoice_date,
    invoice: item.invoice_number,
    part: getPartName(item.part_id),
    supplier: getSupplierName(item.supplier_id),
    quantity: item.quantity,
    unit_cost: item.unit_cost,
    total_cost: item.total_cost
  })));
}


/* =====================================================
   REFRESH ALL DATA
===================================================== */

async function refreshAll() {
  try {
    note("Refreshing Admin records...");

    await Promise.all([
  loadComplaints(),
  loadRequests(),
  loadTechnicians(),
  loadAssignments(),
  loadAdminReportsAndDocuments()
]);
   

    await loadInventory();

    renderComplaints();
    renderDashboard();

    note("Admin records refreshed successfully.");

  } catch (error) {
    note("Refresh error: " + error.message, true);
  }
}


/* =====================================================
   LOGIN / AUTHENTICATION
===================================================== */

async function checkAdminSession() {
  if (!db) return;

  const { data: { session }, error } = await db.auth.getSession();

  if (error || !session) {
    currentUserId = null;
    showDashboard(false);
    return;
  }

  const { data: profile, error: profileError } = await db
    .from("admin_profiles")
    .select("role")
    .eq("id", session.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== "admin") {
    await db.auth.signOut();
    currentUserId = null;
    showDashboard(false);
    return;
  }

  currentUserId = session.user.id;
  showDashboard(true);
  await refreshAll();
}

async function login(event) {
  event.preventDefault();

  if (!db) {
    $("login-status").textContent = "Supabase configuration is missing.";
    return;
  }

  const form = event.currentTarget;
  const email = formValue(form, "email");
  const password = formValue(form, "password");

  $("login-status").textContent = "Signing in...";

  const { data, error } = await db.auth.signInWithPassword({ email, password });

  if (error) {
    $("login-status").textContent = error.message;
    return;
  }

  const { data: profile, error: profileError } = await db
    .from("admin_profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== "admin") {
    await db.auth.signOut();
    $("login-status").textContent = "Access denied. Admin role is required.";
    return;
  }

  currentUserId = data.user.id;
  $("login-status").textContent = "Login successful.";
  showDashboard(true);
  await refreshAll();
}


/* =====================================================
   EVENT LISTENERS
===================================================== */

function setupEvents() {
  if ($("admin-login-form")) {
    $("admin-login-form").addEventListener("submit", login);
  }

  if ($("dashboard-tab")) {
    $("dashboard-tab").addEventListener("click", () => showSection("dashboard"));
  }

  document.querySelectorAll("[data-dashboard-filter]").forEach(button => {
    button.addEventListener("click", () => {
      applyDashboardFilter(button.dataset.dashboardFilter);
    });
  });

  if ($("manual-complaint-form")) {
    $("manual-complaint-form").addEventListener("submit", createManualComplaint);
  }

  if ($("complaints-tab")) {
    $("complaints-tab").addEventListener("click", () => {
      dashboardFilter = "all";
      showSection("complaints");
      switchComplaintView("open");
    });
  }

  if ($("requests-tab")) {
    $("requests-tab").addEventListener("click", () => showSection("requests"));
  }

  if ($("technicians-tab")) {
    $("technicians-tab").addEventListener("click", () => showSection("technicians"));
  }

  if ($("inventory-tab")) {
    $("inventory-tab").addEventListener("click", () => {
      showSection("inventory");
      showInventoryPanel("overview");
    });
  }

  if ($("settings-tab")) {
    $("settings-tab").addEventListener("click", () => showSection("settings"));
  }

  if ($("admin-password-form")) {
    $("admin-password-form").addEventListener("submit", changeAdminPassword);
  }

  if ($("open-tab")) {
    $("open-tab").addEventListener("click", () => {
      dashboardFilter = "all";
      switchComplaintView("open");
    });
  }

  if ($("all-tab")) {
    $("all-tab").addEventListener("click", () => {
      dashboardFilter = "all";
      switchComplaintView("all");
    });
  }

  if ($("complaint-rows")) {
    $("complaint-rows").addEventListener("click", async event => {
      const assignButton = event.target.closest("[data-assign]");
      const closeButton = event.target.closest("[data-final-close]");

      if (assignButton) {
        await assignTechnician(assignButton.dataset.assign);
      }

      if (closeButton) {
        await closeComplaint(closeButton.dataset.finalClose);
      }
    });
  }

  if ($("refresh-btn")) {
    $("refresh-btn").addEventListener("click", refreshAll);
  }

  if ($("logout-btn")) {
    $("logout-btn").addEventListener("click", async () => {
      await db.auth.signOut();
      currentUserId = null;
      showDashboard(false);
      note("You have signed out.");
    });
  }

  if ($("technician-create-form")) {
    $("technician-create-form").addEventListener("submit", createTechnician);
  }

  if ($("export-btn")) {
    $("export-btn").addEventListener("click", () => {
      downloadCSV("SRA-Complaints.csv", records);
    });
  }

  if ($("export-requests-btn")) {
    $("export-requests-btn").addEventListener("click", () => {
      downloadCSV("SRA-Connection-Requests.csv", requests);
    });
  }

  document.querySelectorAll(".inventory-subtabs button").forEach(button => {
    button.addEventListener("click", () => {
      showInventoryPanel(button.dataset.invPanel);
    });
  });

  const inventoryForms = [
    ["inventory-part-form", addInventoryPart],
    ["inventory-supplier-form", addInventorySupplier],
    ["inventory-purchase-form", addInventoryPurchase],
    ["inventory-issue-form", issueInventoryPart],
    ["inventory-return-form", returnUnusedPart],
    ["inventory-defective-return-form", returnDefectivePart],
    ["inventory-warranty-form", createWarrantyClaim]
  ];

  inventoryForms.forEach(([id, handler]) => {
    const form = $(id);
    if (form) form.addEventListener("submit", handler);
  });

  if ($("inventory-purchase-form")) {
    $("inventory-purchase-form").addEventListener("input", updatePurchaseTotal);
  }

  const assignmentFilters = [
    ["issue-technician", "issue-assignment"],
    ["return-technician", "return-assignment"],
    ["defective-technician", "defective-assignment"],
    ["warranty-technician", "warranty-assignment"]
  ];

  assignmentFilters.forEach(([technicianId, assignmentId]) => {
    const select = $(technicianId);

    if (select) {
      select.addEventListener("change", () => {
        populateAssignmentSelect(assignmentId, select.value);
      });
    }
  });

  const exports = [
    ["inventory-export-stock-btn", exportStock],
    ["inventory-export-movements-btn", exportMovements],
    ["inventory-export-purchases-btn", exportPurchases]
  ];

  exports.forEach(([id, handler]) => {
    const button = $(id);
    if (button) button.addEventListener("click", handler);
  });
}


/* =====================================================
   INITIALIZATION
===================================================== */

setupEvents();

if (!configured) {
  showDashboard(false);

  if ($("login-status")) {
    $("login-status").textContent =
      "Supabase configuration missing. Check config.js.";
  }
} else {
  checkAdminSession();
}
