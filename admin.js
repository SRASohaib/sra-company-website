
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/* =========================
   SUPABASE CONFIGURATION
========================= */

const cfg = window.SRA_CONFIG || {};

const configured = Boolean(
  cfg.SUPABASE_URL &&
  cfg.SUPABASE_ANON_KEY
);

const db = configured
  ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

const $ = id => document.getElementById(id);

let currentUserId = null;
let currentView = "open";

let records = [];
let requests = [];
let technicians = [];

let parts = [];
let suppliers = [];
let stock = [];
let purchases = [];
let movements = [];
let assignments = [];
let warrantyClaims = [];
let partRecords = [];


/* =========================
   COMMON HELPERS
========================= */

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

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN");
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
  element.className = isError
    ? "form-status error"
    : "form-status";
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
  $("admin-login").hidden = show;
  $("admin-dashboard").hidden = !show;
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


/* =========================
   MAIN ADMIN NAVIGATION
========================= */

function showSection(section) {
  const sections = {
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

  $("complaints-tab").classList.toggle("active", section === "complaints");
  $("requests-tab").classList.toggle("active", section === "requests");
  $("technicians-tab").classList.toggle("active", section === "technicians");
  $("inventory-tab").classList.toggle("active", section === "inventory");

  const settingsTab = $("settings-tab");
  if (settingsTab) {
    settingsTab.classList.toggle("active", section === "settings");
  }
}

function switchComplaintView(view) {
  currentView = view;

  $("open-tab").classList.toggle("active", view === "open");
  $("all-tab").classList.toggle("active", view === "all");

  renderComplaints();
}

function showInventoryPanel(panel) {
  document.querySelectorAll(".inventory-panel").forEach(element => {
    element.hidden = element.id !== `inv-panel-${panel}`;
  });

  document.querySelectorAll(".inventory-subtabs button").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.invPanel === panel
    );
  });
}


/* =========================
   COMPLAINTS
========================= */

function renderComplaints() {
  const open = records.filter(item => item.status === "open");

  $("open-count").textContent = open.length;
  $("all-count").textContent = records.length;

  const visible = currentView === "open" ? open : records;

  if (!visible.length) {
    $("complaint-rows").innerHTML =
      '<tr><td colspan="6">No complaints available.</td></tr>';
    return;
  }

  $("complaint-rows").innerHTML = visible.map(item => `
    <tr>
      <td>${safe(formatDate(item.created_at))}</td>
      <td>${safe(item.customer_name)}</td>
      <td><a href="tel:${safe(item.phone)}">${safe(item.phone)}</a></td>
      <td>${safe(item.issue_type)}</td>
      <td>
        <strong>${safe(item.address)}</strong><br>
        ${safe(item.description)}
      </td>
      <td>
        ${item.status === "open"
          ? `<button type="button" data-close="${safe(item.id)}">Close Complaint</button>`
          : `<span class="status-pill">Closed</span>`}
      </td>
    </tr>
  `).join("");
}

async function loadComplaints() {
  const { data, error } = await db
    .from("complaints")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;

  records = data || [];
  renderComplaints();
}


/* =========================
   MANUAL COMPLAINT REGISTRATION
========================= */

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
    setStatus(
      "manual-complaint-status",
      "Admin session not found. Please sign in again.",
      true
    );
    return;
  }

  if (
    !payload.customer_name ||
    !payload.phone ||
    !payload.address ||
    !payload.issue_type ||
    !payload.description
  ) {
    setStatus(
      "manual-complaint-status",
      "Please fill in all complaint details.",
      true
    );
    return;
  }

  if (payload.customer_name.length > 100) {
    setStatus(
      "manual-complaint-status",
      "Customer name is too long.",
      true
    );
    return;
  }

  if (!/^[6-9][0-9]{9}$/.test(payload.phone)) {
    setStatus(
      "manual-complaint-status",
      "Enter a valid 10-digit Indian mobile number.",
      true
    );
    return;
  }

  if (payload.address.length > 300) {
    setStatus(
      "manual-complaint-status",
      "Address is too long.",
      true
    );
    return;
  }

  if (payload.issue_type.length > 100) {
    setStatus(
      "manual-complaint-status",
      "Issue type is too long.",
      true
    );
    return;
  }

  if (payload.description.length > 1500) {
    setStatus(
      "manual-complaint-status",
      "Problem description is too long.",
      true
    );
    return;
  }

  if (submitButton) submitButton.disabled = true;

  setStatus(
    "manual-complaint-status",
    "Registering complaint..."
  );

  try {
    const { error } = await db
      .from("complaints")
      .insert(payload);

    if (error) throw error;

    form.reset();

    setStatus(
      "manual-complaint-status",
      "Complaint registered successfully. No customer notification was sent."
    );

    currentView = "open";

    try {
      await loadComplaints();
      switchComplaintView("open");
    } catch (refreshError) {
      note(
        "Complaint saved, but the list could not refresh: " +
        refreshError.message,
        true
      );
    }

  } catch (error) {
    setStatus(
      "manual-complaint-status",
      "Complaint registration failed: " + error.message,
      true
    );
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}


async function closeComplaint(id) {
  if (!confirm("Are you sure you want to close this complaint?")) {
    return;
  }

  const { error } = await db
    .from("complaints")
    .update({
      status: "closed",
      closed_at: new Date().toISOString()
    })
    .eq("id", id);

  if (error) {
    note("Could not close complaint: " + error.message, true);
    return;
  }

  note("Complaint status updated.");
  await loadComplaints();
}


/* =========================
   CONNECTION REQUESTS
========================= */

function renderRequests() {
  $("request-count").textContent = requests.length;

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


/* =========================
   TECHNICIANS
========================= */

function renderTechnicians() {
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

  const { data, error } = await db.functions.invoke(
    "admin-create-technician",
    { body: technicianData }
  );

  if (error) {
    $("technician-status").textContent = error.message;
    return;
  }

  if (data?.error) {
    $("technician-status").textContent = data.error;
    return;
  }

  $("technician-status").textContent =
    `Technician created successfully. Employee ID: ${technicianData.employee_id}`;

  form.reset();

  await loadTechnicians();
}


/* =========================
   ADMIN ACCOUNT SETTINGS
========================= */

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
    status.textContent =
      "New password must contain at least 12 characters.";
    return;
  }

  if (newPassword !== confirmPassword) {
    status.textContent =
      "New password and confirmation do not match.";
    return;
  }

  if (newPassword === currentPassword) {
    status.textContent =
      "New password must be different from current password.";
    return;
  }

  const submitButton = form.querySelector('[type="submit"]');

  if (submitButton) submitButton.disabled = true;

  try {
    status.textContent = "Verifying Admin account...";

    const {
      data: userData,
      error: userError
    } = await db.auth.getUser();

    if (
      userError ||
      !userData?.user ||
      userData.user.id !== currentUserId ||
      !userData.user.email
    ) {
      status.textContent =
        "Admin session could not be verified. Please sign in again.";
      return;
    }

    const { data: profile, error: profileError } = await db
      .from("admin_profiles")
      .select("role")
      .eq("id", currentUserId)
      .maybeSingle();

    if (
      profileError ||
      !profile ||
      profile.role !== "admin"
    ) {
      status.textContent =
        "Admin permission verification failed.";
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
      status.textContent =
        "Password could not be changed: " + updateError.message;
      return;
    }

    form.reset();

    status.textContent =
      "Admin password changed successfully.";

  } catch (error) {
    status.textContent =
      "Password update failed: " + error.message;
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}


/* =========================
   INVENTORY SELECT HELPERS
========================= */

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

function getPartCode(id) {
  return parts.find(item => item.id === id)?.part_code || "";
}

function getSupplierName(id) {
  return suppliers.find(item => item.id === id)?.supplier_name || id || "—";
}

function getTechnicianName(id) {
  const item = technicians.find(tech => tech.id === id);

  return item
    ? `${item.employee_id} — ${item.full_name}`
    : id || "—";
}

function getAssignmentLabel(item) {
  const complaint = item.complaint_id || item.id;

  return `${String(complaint).slice(0, 12)} — ${item.status || "Assignment"}`;
}

function populateAssignmentSelect(selectId, technicianId) {
  const available = assignments.filter(item => {
    const active = ["assigned", "in_progress"].includes(item.status);

    return active &&
      (!technicianId || item.technician_id === technicianId);
  });

  setOptions(
    selectId,
    available,
    "id",
    getAssignmentLabel,
    "Select active assignment"
  );
}

function populateInventorySelects() {
  const partLabel = item =>
    `${item.part_code} — ${item.part_name}`;

  const activeSuppliers = suppliers.filter(item => item.is_active);

  [
    "purchase-part",
    "issue-part",
    "return-part",
    "defective-part",
    "warranty-part"
  ].forEach(id => {
    setOptions(id, parts, "id", partLabel, "Select part");
  });

  [
    "purchase-supplier",
    "warranty-supplier"
  ].forEach(id => {
    setOptions(
      id,
      activeSuppliers,
      "id",
      item => item.supplier_name,
      "Select supplier"
    );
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

  populateAssignmentSelect("issue-assignment", $("issue-technician").value);
  populateAssignmentSelect("return-assignment", $("return-technician").value);
  populateAssignmentSelect("defective-assignment", $("defective-technician").value);
  populateAssignmentSelect("warranty-assignment", $("warranty-technician").value);
}


/* =========================
   INVENTORY DATA LOADING
========================= */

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
    "Parts",
    "Suppliers",
    "Stock",
    "Purchases",
    "Movements",
    "Assignments",
    "Warranty",
    "Technician part records"
  ];

  const errors = results
    .map((result, index) => result.error
      ? `${labels[index]}: ${result.error.message}`
      : null)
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

  inventoryNote("Inventory records loaded successfully.");
}


/* =========================
   INVENTORY RENDERING
========================= */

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
  const totalStock = stock.reduce(
    (sum, item) => sum + Number(item.available_stock || 0),
    0
  );

  const lowStock = stock.filter(item =>
    Number(item.available_stock || 0) <=
    Number(item.minimum_stock || 0)
  ).length;

  const outstanding = getOutstandingParts();

  const defective = movements
    .filter(item => item.movement_type === "defective_return")
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  $("inv-total-parts").textContent = parts.length;
  $("inv-total-stock").textContent = totalStock;
  $("inv-low-stock").textContent = lowStock;
  $("inv-suppliers-count").textContent =
    suppliers.filter(item => item.is_active).length;

  $("inv-outstanding-count").textContent =
    outstanding.reduce((sum, item) => sum + item.outstanding, 0);

  $("inv-defective-count").textContent = defective;
}

function renderStock() {
  if (!stock.length) {
    $("inventory-overview-rows").innerHTML =
      '<tr><td colspan="7">No stock records available.</td></tr>';
    return;
  }

  $("inventory-overview-rows").innerHTML = stock.map(item => {
    const low = Number(item.available_stock || 0) <=
      Number(item.minimum_stock || 0);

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


/* =========================
   TECHNICIAN OUTSTANDING PARTS
========================= */

function getOutstandingParts() {
  const map = new Map();

  movements.forEach(item => {
    if (!item.technician_id || !item.assignment_id) return;

    const key = [
      item.part_id,
      item.technician_id,
      item.assignment_id
    ].join("|");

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

    if (item.movement_type === "issue") {
      entry.issued += quantity;
    }

    if (
      item.movement_type === "return" ||
      item.movement_type === "defective_return"
    ) {
      entry.returned += quantity;
    }
  });

  partRecords.forEach(item => {
    if (item.part_status !== "installed") return;

    const key = [
      item.part_id,
      item.technician_id,
      item.assignment_id
    ].join("|");

    if (map.has(key)) {
      map.get(key).installed += Number(item.quantity || 0);
    }
  });

  return Array.from(map.values())
    .map(item => ({
      ...item,
      outstanding: Math.max(
        0,
        item.issued - item.returned - item.installed
      )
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

  $("inventory-outstanding-rows").innerHTML = html;
  $("inventory-return-outstanding-rows").innerHTML = html;
}


/* =========================
   ADD PART
========================= */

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

  const { error } = await db
    .from("inventory_parts")
    .insert(payload);

  if (error) {
    inventoryNote("Part could not be added: " + error.message, true);
    return;
  }

  form.reset();
  inventoryNote("Part added successfully.");

  await loadInventory();
}


/* =========================
   ADD SUPPLIER
========================= */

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

  const { error } = await db
    .from("inventory_suppliers")
    .insert(payload);

  if (error) {
    inventoryNote("Supplier could not be added: " + error.message, true);
    return;
  }

  form.reset();
  inventoryNote("Supplier added successfully.");

  await loadInventory();
}


/* =========================
   PURCHASE / STOCK IN
========================= */

function updatePurchaseTotal() {
  const form = $("inventory-purchase-form");

  const quantity = Number(formValue(form, "quantity") || 0);
  const unitCost = Number(formValue(form, "unit_cost") || 0);

  $("purchase-total").value =
    quantity > 0 ? money(quantity * unitCost) : "";
}

async function addInventoryPurchase(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const quantity = Number(formValue(form, "quantity"));
  const unitCost = Number(formValue(form, "unit_cost"));

  if (
    !Number.isInteger(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(unitCost) ||
    unitCost < 0
  ) {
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

  const { error } = await db
    .from("inventory_purchases")
    .insert(payload);

  if (error) {
    setStatus("purchase-status", error.message, true);
    return;
  }

  form.reset();
  $("purchase-total").value = "";

  setStatus(
    "purchase-status",
    "Purchase saved. Stock movement is recorded by the database."
  );

  await loadInventory();
}


/* =========================
   ISSUE PART TO TECHNICIAN
========================= */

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

  const { error } = await db.rpc(
    "sra_admin_issue_inventory_part",
    payload
  );

  if (error) {
    setStatus("issue-status", error.message, true);
    return;
  }

  form.reset();

  setStatus(
    "issue-status",
    "Part issued successfully. Main stock has been reduced."
  );

  await loadInventory();
}


/* =========================
   NEW / UNUSED RETURN
========================= */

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

  if (!confirm("Confirm that the returned part is NEW / UNUSED and usable?")) {
    return;
  }

  setStatus("return-status", "Recording new / unused return...");

  const { error } = await db.rpc(
    "sra_admin_record_inventory_return",
    payload
  );

  if (error) {
    setStatus("return-status", error.message, true);
    return;
  }

  form.reset();

  setStatus(
    "return-status",
    "New / unused return recorded. Main usable stock has increased."
  );

  await loadInventory();
}


/* =========================
   DEFECTIVE RETURN
========================= */

async function returnDefectivePart(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const payload = {
    p_part_id: formValue(form, "part_id"),
    p_technician_id: formValue(form, "technician_id"),
    p_assignment_id: formValue(form, "assignment_id"),
    p_quantity: Number(formValue(form, "quantity")),
    p_notes: formValue(form, "notes") ||
      "Defective / damaged part returned"
  };

  if (!Number.isInteger(payload.p_quantity) || payload.p_quantity <= 0) {
    setStatus("defective-return-status", "Enter a valid quantity.", true);
    return;
  }

  if (!confirm("Confirm that this part is DEFECTIVE / DAMAGED?")) {
    return;
  }

  setStatus("defective-return-status", "Recording defective return...");

  const { error } = await db.rpc(
    "sra_admin_record_inventory_defective_return",
    payload
  );

  if (error) {
    setStatus("defective-return-status", error.message, true);
    return;
  }

  form.reset();

  setStatus(
    "defective-return-status",
    "Defective return recorded separately. Main usable stock has not increased."
  );

  await loadInventory();
}


/* =========================
   WARRANTY CLAIM
========================= */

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

  const { error } = await db
    .from("inventory_warranty_claims")
    .insert(payload);

  if (error) {
    setStatus("warranty-status", error.message, true);
    return;
  }

  form.reset();

  setStatus(
    "warranty-status",
    "Warranty claim created. Update its status after supplier response."
  );

  await loadInventory();
}


/* =========================
   CSV EXPORTS
========================= */

function exportStock() {
  downloadCSV("SRA-Inventory-Stock.csv", stock);
}

function exportMovements() {
  downloadCSV(
    "SRA-Inventory-Movements.csv",
    movements.map(item => ({
      date: item.created_at,
      part: getPartName(item.part_id),
      movement: item.movement_type,
      quantity: item.quantity,
      technician: getTechnicianName(item.technician_id),
      assignment: item.assignment_id,
      notes: item.notes
    }))
  );
}

function exportPurchases() {
  downloadCSV(
    "SRA-Inventory-Purchases.csv",
    purchases.map(item => ({
      date: item.invoice_date,
      invoice: item.invoice_number,
      part: getPartName(item.part_id),
      supplier: getSupplierName(item.supplier_id),
      quantity: item.quantity,
      unit_cost: item.unit_cost,
      total_cost: item.total_cost
    }))
  );
}


/* =========================
   REFRESH ALL DATA
========================= */

async function refreshAll() {
  try {
    note("Refreshing Admin records...");

    await Promise.all([
      loadComplaints(),
      loadRequests(),
      loadTechnicians()
    ]);

    await loadInventory();

    note("Admin records refreshed successfully.");
  } catch (error) {
    note("Refresh error: " + error.message, true);
  }
}


/* =========================
   LOGIN / AUTHENTICATION
========================= */

async function checkAdminSession() {
  if (!db) return;

  const {
    data: { session },
    error
  } = await db.auth.getSession();

  if (error || !session) {
    showDashboard(false);
    return;
  }

  const { data: profile, error: profileError } = await db
    .from("admin_profiles")
    .select("role")
    .eq("id", session.user.id)
    .maybeSingle();

  if (
    profileError ||
    !profile ||
    profile.role !== "admin"
  ) {
    await db.auth.signOut();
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
    $("login-status").textContent =
      "Supabase configuration is missing.";
    return;
  }

  const form = event.currentTarget;

  const email = formValue(form, "email");
  const password = formValue(form, "password");

  $("login-status").textContent = "Signing in...";

  const { data, error } = await db.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    $("login-status").textContent = error.message;
    return;
  }

  const { data: profile, error: profileError } = await db
    .from("admin_profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();

  if (
    profileError ||
    !profile ||
    profile.role !== "admin"
  ) {
    await db.auth.signOut();

    $("login-status").textContent =
      "Access denied. Admin role is required.";

    return;
  }

  currentUserId = data.user.id;

  $("login-status").textContent = "Login successful.";

  showDashboard(true);

  await refreshAll();
}


/* =========================
   EVENT LISTENERS
========================= */

function setupEvents() {

  $("admin-login-form").addEventListener("submit", login);

  /* Manual Complaint Registration */

  const manualComplaintForm = $("manual-complaint-form");

  if (manualComplaintForm) {
    manualComplaintForm.addEventListener(
      "submit",
      createManualComplaint
    );
  }

  $("complaints-tab").addEventListener("click", () => {
    showSection("complaints");
  });

  $("requests-tab").addEventListener("click", () => {
    showSection("requests");
  });

  $("technicians-tab").addEventListener("click", () => {
    showSection("technicians");
  });

  $("inventory-tab").addEventListener("click", () => {
    showSection("inventory");
    showInventoryPanel("overview");
  });

  /* Admin Account Settings */

  const settingsTab = $("settings-tab");

  if (settingsTab) {
    settingsTab.addEventListener("click", () => {
      showSection("settings");
    });
  }

  const passwordForm = $("admin-password-form");

  if (passwordForm) {
    passwordForm.addEventListener(
      "submit",
      changeAdminPassword
    );
  }

  $("open-tab").addEventListener("click", () => {
    switchComplaintView("open");
  });

  $("all-tab").addEventListener("click", () => {
    switchComplaintView("all");
  });

  $("complaint-rows").addEventListener("click", async event => {
    const button = event.target.closest("[data-close]");

    if (button) {
      await closeComplaint(button.dataset.close);
    }
  });

  $("refresh-btn").addEventListener("click", refreshAll);

  $("logout-btn").addEventListener("click", async () => {
    await db.auth.signOut();

    currentUserId = null;

    showDashboard(false);
    note("You have signed out.");
  });

  $("technician-create-form").addEventListener(
    "submit",
    createTechnician
  );

  $("export-btn").addEventListener("click", () => {
    downloadCSV("SRA-Complaints.csv", records);
  });

  $("export-requests-btn").addEventListener("click", () => {
    downloadCSV("SRA-Connection-Requests.csv", requests);
  });


  /* Inventory sub-tabs */

  document.querySelectorAll(".inventory-subtabs button")
    .forEach(button => {
      button.addEventListener("click", () => {
        showInventoryPanel(button.dataset.invPanel);
      });
    });


  /* Inventory forms */

  $("inventory-part-form").addEventListener(
    "submit",
    addInventoryPart
  );

  $("inventory-supplier-form").addEventListener(
    "submit",
    addInventorySupplier
  );

  $("inventory-purchase-form").addEventListener(
    "submit",
    addInventoryPurchase
  );

  $("inventory-issue-form").addEventListener(
    "submit",
    issueInventoryPart
  );

  $("inventory-return-form").addEventListener(
    "submit",
    returnUnusedPart
  );

  $("inventory-defective-return-form").addEventListener(
    "submit",
    returnDefectivePart
  );

  $("inventory-warranty-form").addEventListener(
    "submit",
    createWarrantyClaim
  );


  /* Purchase total calculation */

  $("inventory-purchase-form").addEventListener(
    "input",
    updatePurchaseTotal
  );


  /* Assignment filters */

  $("issue-technician").addEventListener("change", () => {
    populateAssignmentSelect(
      "issue-assignment",
      $("issue-technician").value
    );
  });

  $("return-technician").addEventListener("change", () => {
    populateAssignmentSelect(
      "return-assignment",
      $("return-technician").value
    );
  });

  $("defective-technician").addEventListener("change", () => {
    populateAssignmentSelect(
      "defective-assignment",
      $("defective-technician").value
    );
  });

  $("warranty-technician").addEventListener("change", () => {
    populateAssignmentSelect(
      "warranty-assignment",
      $("warranty-technician").value
    );
  });


  /* Inventory exports */

  $("inventory-export-stock-btn").addEventListener(
    "click",
    exportStock
  );

  $("inventory-export-movements-btn").addEventListener(
    "click",
    exportMovements
  );

  $("inventory-export-purchases-btn").addEventListener(
    "click",
    exportPurchases
  );
}


/* =========================
   INITIALIZATION
========================= */

setupEvents();

if (!configured) {
  showDashboard(false);

  $("login-status").textContent =
    "Supabase configuration missing. Check config.js.";
} else {
  checkAdminSession();
}
