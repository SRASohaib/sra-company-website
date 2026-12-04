
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.SRA_CONFIG || {};
const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);

const db = configured
  ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

const $ = id => document.getElementById(id);

let records = [];
let requests = [];
let technicians = [];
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
  const sections = {
    complaints: "complaints-section",
    requests: "requests-section",
    technicians: "technicians-section"
  };

  Object.entries(sections).forEach(([key, id]) => {
    $(id).hidden = key !== section;
  });

  $("complaints-tab").classList.toggle("active", section === "complaints");
  $("requests-tab").classList.toggle("active", section === "requests");
  $("technicians-tab").classList.toggle("active", section === "technicians");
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

// Display technicians
function renderTechnicians() {
  if (!technicians.length) {
    $("technician-rows").innerHTML = `
      <tr>
        <td colspan="5" class="empty-cell">
          No technicians registered yet.
        </td>
      </tr>`;
    return;
  }

  $("technician-rows").innerHTML = technicians.map(t => `
    <tr>
      <td>${safe(t.employee_id)}</td>
      <td>${safe(t.full_name)}</td>
      <td><a href="tel:${safe(t.phone)}">${safe(t.phone)}</a></td>
      <td>${t.is_active
        ? '<span>Active</span>'
        : '<span>Inactive</span>'}</td>
      <td>${safe(formatDate(t.created_at))}</td>
    </tr>
  `).join("");
}

// Load technicians
async function loadTechnicians() {
  if (!db) return;

  const { data, error } = await db
    .from("technician_profiles")
    .select("employee_id, full_name, phone, is_active, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    $("technician-status").textContent =
      "Could not load technicians: " + error.message;
    $("technician-status").className = "form-note error";
    return;
  }

  technicians = data || [];
  renderTechnicians();
}

// Load customer records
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
    note("Customer records updated successfully.");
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

    await Promise.all([
      load(),
      loadTechnicians()
    ]);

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

$("technicians-tab").addEventListener("click", () => {
  showSection("technicians");
  loadTechnicians();
});

// Create technician account
$("technician-create-form").addEventListener("submit", async e => {
  e.preventDefault();

  if (!db) {
    $("technician-status").textContent = "Supabase is not configured.";
    $("technician-status").className = "form-note error";
    return;
  }

  const form = e.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector('button[type="submit"]');

  const technicianData = {
    employee_id: String(data.get("employee_id") || "").trim(),
    full_name: String(data.get("full_name") || "").trim(),
    phone: String(data.get("phone") || "").trim(),
    email: String(data.get("email") || "").trim(),
    password: String(data.get("password") || "")
  };

  if (technicianData.password.length < 12) {
    $("technician-status").textContent =
      "Password must contain at least 12 characters.";
    $("technician-status").className = "form-note error";
    return;
  }

  button.disabled = true;
  $("technician-status").textContent = "Creating technician account…";
  $("technician-status").className = "form-note";

  try {
    const { data: result, error } = await db.functions.invoke(
      "admin-create-technician",
      { body: technicianData }
    );

    if (error) {
      let message = error.message || "Technician account creation failed.";

      try {
        const response = error.context;
        if (response && typeof response.json === "function") {
          const details = await response.json();
          if (details.error) message = details.error;
        }
      } catch (_) {}

      throw new Error(message);
    }

    if (!result?.success) {
      throw new Error(result?.error || "Technician account creation failed.");
    }

    $("technician-status").textContent =
      "Technician account created successfully. Employee ID: " +
      result.employee_id;

    $("technician-status").className = "form-note success";

    form.reset();

    await loadTechnicians();

  } catch (err) {
    $("technician-status").textContent = err.message;
    $("technician-status").className = "form-note error";
  } finally {
    button.disabled = false;
  }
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
$("refresh-btn").addEventListener("click", async () => {
  await Promise.all([
    load(),
    loadTechnicians()
  ]);
});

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
  technicians = [];

  $("technician-rows").innerHTML = "";
  $("technician-status").textContent = "";

  showDashboard(false);

  $("login-status").textContent = "You have signed out.";
});

// Initial configuration check
if (!configured) {
  $("login-status").textContent =
    "Setup required: configure your Supabase URL and key in config.js.";
}
