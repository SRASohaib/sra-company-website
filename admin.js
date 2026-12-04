
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.SRA_CONFIG || {};

const configured = !!(
  cfg.SUPABASE_URL &&
  cfg.SUPABASE_ANON_KEY
);

const db = configured
  ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

const $ = id => document.getElementById(id);

let records = [];
let currentView = "open";

function note(msg, kind = "") {
  $("admin-status").textContent = msg;
  $("admin-status").className = `notice ${kind}`;
}

function safe(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function showDashboard(show) {
  $("admin-login").hidden = show;
  $("admin-dashboard").hidden = !show;
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString();
}

// Switch between Open Complaints and All Records
function switchView(view) {
  currentView = view;

  $("open-tab").classList.toggle(
    "active",
    view === "open"
  );

  $("all-tab").classList.toggle(
    "active",
    view === "all"
  );

  $("open-tab").setAttribute(
    "aria-pressed",
    String(view === "open")
  );

  $("all-tab").setAttribute(
    "aria-pressed",
    String(view === "all")
  );

  render();
}

// Render complaint records
function render() {
  const open = records.filter(
    r => r.status === "open"
  );

  $("open-count").textContent = open.length;
  $("all-count").textContent = records.length;

  const visibleRecords = currentView === "open"
    ? open
    : records;

  if (!visibleRecords.length) {
    $("complaint-rows").innerHTML = `
      <tr>
        <td colspan="6" class="empty-cell">
          ${
            currentView === "open"
              ? "No open complaints. You're all caught up."
              : "No complaint records available yet."
          }
        </td>
      </tr>
    `;
    return;
  }

  $("complaint-rows").innerHTML = visibleRecords.map(r => `
    <tr>
      <td>${safe(formatDate(r.created_at))}</td>

      <td>${safe(r.customer_name)}</td>

      <td>
        <a href="tel:${safe(r.phone)}">
          ${safe(r.phone)}
        </a>
      </td>

      <td>${safe(r.issue_type)}</td>

      <td>
        <strong>${safe(r.address)}</strong>
        <br>
        ${safe(r.description)}
      </td>

      <td>
        ${
          r.status === "open"
            ? `<button class="small-btn" data-close="${safe(r.id)}">
                 Close complaint
               </button>`
            : `<span class="muted">Closed</span>
               <br>
               <small>${safe(formatDate(r.closed_at))}</small>`
        }
      </td>
    </tr>
  `).join("");
}

// Load all complaints from Supabase
async function load() {
  if (!db) {
    note("Supabase is not configured.", "error");
    return;
  }

  note("Loading complaints…");

  const { data, error } = await db
    .from("complaints")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    note(error.message, "error");
    return;
  }

  records = data || [];

  render();

  note("Complaint records updated successfully.");
}

// Login
$("admin-login-form").addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const f = new FormData(form);
  const button = form.querySelector("button");

  button.disabled = true;

  try {
    if (!db) {
      throw new Error(
        "Supabase URL and key are missing in config.js."
      );
    }

    const { error } = await db.auth.signInWithPassword({
      email: f.get("email"),
      password: f.get("password")
    });

    if (error) throw error;

    const { data: userData, error: userError } =
      await db.auth.getUser();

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

    currentView = "open";

    switchView("open");

    await load();

  } catch (err) {
    $("login-status").textContent = err.message;
    $("login-status").className = "form-note error";

  } finally {
    button.disabled = false;
  }
});

// Tab click events
$("open-tab").addEventListener("click", () => {
  switchView("open");
});

$("all-tab").addEventListener("click", () => {
  switchView("all");
});

// Close complaint
$("complaint-rows").addEventListener("click", async e => {
  const button = e.target.closest("[data-close]");

  if (!button) return;

  if (!confirm(
    "Close this complaint? It will remain available in All Records and CSV export."
  )) return;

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

// Logout
$("logout-btn").addEventListener("click", async () => {
  await db?.auth.signOut();

  records = [];
  currentView = "open";

  showDashboard(false);

  $("login-status").textContent = "You have signed out.";
});

// Export all records as CSV
$("export-btn").addEventListener("click", () => {

  if (!records.length) {
    note("There are no complaint records to export.", "error");
    return;
  }

  const cols = [
    "id",
    "created_at",
    "closed_at",
    "status",
    "customer_name",
    "phone",
    "address",
    "issue_type",
    "description"
  ];

  const quote = value =>
    `"${String(value ?? "").replace(/"/g, '""')}"`;

  const csv = [
    cols.join(","),
    ...records.map(record =>
      cols.map(col => quote(record[col])).join(",")
    )
  ].join("\r\n");

  const blob = new Blob(
    ["\ufeff" + csv],
    { type: "text/csv;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");

  a.href = url;

  a.download =
    `SRA-complaints-${new Date().toISOString().slice(0, 10)}.csv`;

  document.body.appendChild(a);
  a.click();
  a.remove();

  URL.revokeObjectURL(url);

  note("CSV export generated successfully.");
});

// Initial configuration check
if (!configured) {
  $("login-status").textContent =
    "Setup required: configure your Supabase URL and key in config.js.";
}
