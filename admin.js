
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.SRA_CONFIG || {};
const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
const db = configured
  ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

const $ = id => document.getElementById(id);

let records = [];
let requests = [];
let currentView = "open";

function note(msg, kind = "") {
  $("admin-status").textContent = msg;
  $("admin-status").className = `notice ${kind}`;
}

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function showDashboard(show) {
  $("admin-login").hidden = show;
  $("admin-dashboard").hidden = !show;
}

function showSection(section) {
  const complaints = section === "complaints";

  $("complaints-section").hidden = !complaints;
  $("requests-section").hidden = complaints;

  $("complaints-tab").classList.toggle("active", complaints);
  $("requests-tab").classList.toggle("active", !complaints);
}

// Complaint tabs
function switchView(view) {
  currentView = view;

  $("open-tab").classList.toggle("active", view === "open");
  $("all-tab").classList.toggle("active", view === "all");

  $("open-tab").setAttribute("aria-pressed", String(view === "open"));
  $("all-tab").setAttribute("aria-pressed", String(view === "all"));

  renderComplaints();
}

// Display complaints
function renderComplaints() {
  const open = records.filter(r => r.status === "open");

  $("open-count").textContent = open.length;
  $("all-count").textContent = records.length;

  const visible = currentView === "open" ? open : records;

  if (!visible.length) {
    $("complaint-rows").innerHTML = `
      <tr>
        <td colspan="6" class="empty-cell">
          ${currentView === "open"
            ? "No open complaints."
            : "No complaint records available yet."}
        </td>
      </tr>`;
    return;
  }

  $("complaint-rows").innerHTML = visible.map(r => `
    <tr>
      <td>${safe(formatDate(r.created_at))}</td>
      <td>${safe(r.customer_name)}</td>
      <td><a href="tel:${safe(r.phone)}">${safe(r.phone)}</a></td>
      <td>${safe(r.issue_type)}</td>
      <td>
        <strong>${safe(r.address)}</strong><br>
        ${safe(r.description)}
      </td>
      <td>
        ${r.status === "open"
          ? `<button type="button" class="small-btn" data-close="${safe(r.id)}">
               Close complaint
             </button>`
          : `<span class="muted">Closed</span><br>
             <small>${safe(formatDate(r.closed_at))}</small>`}
      </td>
    </tr>
  `).join("");
}

// Display connection requests
function renderRequests() {
  $("request-count").textContent = requests.length;

  if (!requests.length) {
    $("request-rows").innerHTML = `
      <tr>
        <td colspan="7" class="empty-cell">
          No connection requests available yet.
        </td>
      </tr>`;
    return;
  }

  $("request-rows").innerHTML = requests.map(r => `
    <tr>
      <td>${safe(formatDate(r.created_at))}</td>
      <td>${safe(r.full_name)}</td>
      <td><a href="tel:${safe(r.phone)}">${safe(r.phone)}</a></td>
      <td>${safe(r.email || "—")}</td>
      <td>${safe(r.plan)}</td>
      <td>${safe(r.address)}</td>
      <td>${safe(r.contact_time || "Anytime")}</td>
    </tr>
  `).join("");
}

// Load both database tables
async function load() {
  if (!db) {
    note("Supabase is not configured.", "error");
    return;
  }

  note("Loading customer records…");

  const [complaintResult, requestResult] = await Promise.all([
    db.from("complaints")
      .select("*")
      .order("created_at", { ascending: false }),

    db.from("connection_requests")
      .select("*")
      .order("created_at", { ascending: false })
  ]);

  if (complaintResult.error) {
    note("Complaints: " + complaintResult.error.message, "error");
  } else {
    records = complaintResult.data || [];
    renderComplaints();
  }

  if (requestResult.error) {
    note("Connection Requests: " + requestResult.error.message, "error");
  } else {
    requests = requestResult.data || [];
    renderRequests();
  }

  if (!complaintResult.error && !requestResult.error) {
    note("Complaints and connection requests updated successfully.");
  }
}

// Login
$("admin-login-form").addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector("button");

  button.disabled = true;

  try {
    if (!db) {
      throw new Error("Supabase URL and key are missing in config.js.");
    }

    const { error } = await db.auth.signInWithPassword({
      email: data.get("email"),
      password: data.get("password")
    });

    if (error) throw error;

    const { data: userData, error: userError } = await db.auth.getUser();
    if (userError) throw userError;

    if (!userData.user) {
      throw new Error("User session not found.");
    }

    const { data: profile, error: profileError } = await db
      .from("admin_profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (profileError) throw profileError;

    if (profile?.role !== "admin") {
      await db.auth.signOut();
      throw new Error("This account does not have Admin access.");
    }

    showDashboard(true);
    showSection("complaints");
    switchView("open");

    await load();

  } catch (err) {
    $("login-status").textContent = err.message;
    $("login-status").className = "form-note error";
  } finally {
    button.disabled = false;
  }
});

// Main section navigation
$("complaints-tab").addEventListener("click", () => {
  showSection("complaints");
});

$("requests-tab").addEventListener("click", () => {
  showSection("requests");
});

// Complaint filters
$("open-tab").addEventListener("click", () => switchView("open"));
$("all-tab").addEventListener("click", () => switchView("all"));

// Close complaint
$("complaint-rows").addEventListener("click", async e => {
  const button = e.target.closest("[data-close]");
  if (!button) return;

  if (!confirm("Close this complaint? It will remain available in All Records and CSV export.")) {
    return;
  }

  button.disabled = true;

  const { error } = await db
    .from("complaints")
    .update({
      status: "closed",
      closed_at: new Date().toISOString()
    })
    .eq("id", button.dataset.close);

  if (error) {
    note(error.message, "error");
    button.disabled = false;
    return;
  }

  await load();
});

// Refresh
$("refresh-btn").addEventListener("click", load);

// CSV export helper
function exportCSV(rows, columns, filename) {
  if (!rows.length) {
    note("There are no records to export.", "error");
    return;
  }

  const quote = value =>
    `"${String(value ?? "").replace(/"/g, '""')}"`;

  const csv = [
    columns.join(","),
    ...rows.map(row =>
      columns.map(col => quote(row[col])).join(",")
    )
  ].join("\r\n");

  const blob = new Blob(
    ["\ufeff" + csv],
    { type: "text/csv;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();

  URL.revokeObjectURL(url);
  note("CSV export generated successfully.");
}

// Export complaints
$("export-btn").addEventListener("click", () => {
  exportCSV(
    records,
    [
      "id", "created_at", "closed_at", "status",
      "customer_name", "phone", "address",
      "issue_type", "description"
    ],
    `SRA-complaints-${new Date().toISOString().slice(0, 10)}.csv`
  );
});

// Export connection requests
$("export-requests-btn").addEventListener("click", () => {
  exportCSV(
    requests,
    [
      "id", "created_at", "full_name", "phone",
      "email", "plan", "address", "contact_time"
    ],
    `SRA-connection-requests-${new Date().toISOString().slice(0, 10)}.csv`
  );
});

// Logout
$("logout-btn").addEventListener("click", async () => {
  await db?.auth.signOut();

  records = [];
  requests = [];

  showDashboard(false);

  $("login-status").textContent = "You have signed out.";
});

// Initial configuration check
if (!configured) {
  $("login-status").textContent =
    "Setup required: configure your Supabase URL and key in config.js.";
}
