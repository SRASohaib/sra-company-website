
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.SRA_CONFIG || {};

if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
  throw new Error("Supabase configuration missing. Check config.js");
}

const db = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);

const BUCKET = "sra-service-documents";
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const DOCUMENT_CATEGORIES = [
  ["serial_model", "Serial Number / Model Photo"],
  ["purchase_bill", "Purchase Bill"],
  ["warranty_card", "Warranty Card"],
  ["before_repair", "Before Repair Photos"],
  ["during_repair", "During Repair Photos"],
  ["after_repair", "After Repair Photos"],
  ["damaged_parts", "Damaged Parts Photos"],
  ["replaced_parts", "Replaced Parts Photos"],
  ["payment_receipt", "Payment Receipt"],
  ["customer_signature", "Customer Signature"],
  ["other", "Other Documents"]
];

let currentUser = null;
let technicianProfile = null;
let selectedCallFilter = "all";
let selectedInventoryFilter = "all";

function message(elementId, text, isError = false) {
  const el = $(elementId);
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "#dc2626" : "inherit";
}

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function showLogin() {
  $("technician-login").hidden = false;
  $("technician-dashboard").hidden = true;
}

function showDashboard() {
  $("technician-login").hidden = true;
  $("technician-dashboard").hidden = false;
}

function categoryName(value) {
  return DOCUMENT_CATEGORIES.find(item => item[0] === value)?.[1] || value;
}

function renderCallStats(assignments) {
  const active = assignments.filter(item =>
    ["assigned", "in_progress"].includes(item.status)
  );

  const pending = assignments.filter(item =>
    ["submitted", "pending_verification"].includes(item.status)
  );

  const closed = assignments.filter(item =>
    item.status === "closed"
  );

  $("tech-count-open").textContent = active.length;
  $("tech-count-pending").textContent = pending.length;
  $("tech-count-closed").textContent = closed.length;
  $("tech-count-total").textContent = assignments.length;
}

function applyCallFilter(assignments) {
  if (selectedCallFilter === "open") {
    return assignments.filter(item =>
      ["assigned", "in_progress"].includes(item.status)
    );
  }

  if (selectedCallFilter === "pending") {
    return assignments.filter(item =>
      ["submitted", "pending_verification"].includes(item.status)
    );
  }

  if (selectedCallFilter === "closed") {
    return assignments.filter(item => item.status === "closed");
  }

  return assignments;
}

function setActiveFilter(selector, attribute, value) {
  document.querySelectorAll(selector).forEach(button => {
    button.classList.toggle(
      "active",
      button.getAttribute(attribute) === value
    );
  });
}

// ===============================
// TECHNICIAN INVENTORY
// ===============================

async function loadTechnicianInventory() {
  const list = $("technician-inventory-list");
  if (!list || !currentUser) return;

  list.innerHTML = "<p>Loading your inventory...</p>";

  try {
    const [movementResult, recordResult] = await Promise.all([
      db.from("inventory_movements")
        .select("id, part_id, movement_type, quantity, assignment_id, reference_number, notes, created_at")
        .eq("technician_id", currentUser.id)
        .order("created_at", { ascending: false }),

      db.from("technician_part_records")
        .select("id, movement_id, assignment_id, part_id, quantity, part_status, warranty_reference, warranty_date, remarks, recorded_at")
        .eq("technician_id", currentUser.id)
        .order("recorded_at", { ascending: false })
    ]);

    if (movementResult.error) throw movementResult.error;
    if (recordResult.error) throw recordResult.error;

    const movements = movementResult.data || [];
    const records = recordResult.data || [];

    const partIds = [...new Set([
      ...movements.map(row => row.part_id),
      ...records.map(row => row.part_id)
    ].filter(Boolean))];

    let parts = [];

    if (partIds.length) {
      const { data, error } = await db
        .from("inventory_parts")
        .select("id, part_code, part_name, brand, appliance_type, unit")
        .in("id", partIds);

      if (error) throw error;
      parts = data || [];
    }

    const partMap = new Map(
      parts.map(part => [part.id, part])
    );

    const grouped = new Map();

    movements.forEach(move => {
      const key = move.part_id;

      if (!grouped.has(key)) {
        grouped.set(key, {
          issued: 0,
          returnedMovement: 0,
          defectiveMovement: 0
        });
      }

      const group = grouped.get(key);
      const qty = Number(move.quantity || 0);

      if (move.movement_type === "issue") {
        group.issued += qty;
      }

      if (move.movement_type === "return") {
        group.returnedMovement += qty;
      }

      if (move.movement_type === "defective_return") {
        group.defectiveMovement += qty;
      }
    });

    const recordTotals = new Map();

    records.forEach(record => {
      const key = record.part_id;

      if (!recordTotals.has(key)) {
        recordTotals.set(key, {
          installed: 0,
          returned: 0,
          damaged: 0,
          missing: 0,
          warranty: 0
        });
      }

      const group = recordTotals.get(key);
      const qty = Number(record.quantity || 0);

      if (record.part_status === "installed") {
        group.installed += qty;
      }

      if (record.part_status === "returned") {
        group.returned += qty;
      }

      if (record.part_status === "damaged") {
        group.damaged += qty;
      }

      if (record.part_status === "missing") {
        group.missing += qty;
      }

      if (record.part_status === "warranty_sent") {
        group.warranty += qty;
      }
    });

    const totals = {
      issued: 0,
      returned: 0,
      installed: 0,
      damaged: 0,
      missing: 0,
      warranty: 0,
      withMe: 0
    };

    const rows = [];

    grouped.forEach((group, partId) => {
      const part = partMap.get(partId);
      const status = recordTotals.get(partId) || {};
      const installed = Number(status.installed || 0);
      const returned = Math.max(
        group.returnedMovement,
        Number(status.returned || 0)
      );
      const damaged = Math.max(
        group.defectiveMovement,
        Number(status.damaged || 0)
      );
      const missing = Number(status.missing || 0);
      const warranty = Number(status.warranty || 0);
      const outstanding = Math.max(
        0,
        group.issued - returned - damaged - installed - missing - warranty
      );

      totals.issued += group.issued;
      totals.returned += returned;
      totals.installed += installed;
      totals.damaged += damaged;
      totals.missing += missing;
      totals.warranty += warranty;
      totals.withMe += outstanding;

      rows.push({
        part,
        issued: group.issued,
        outstanding,
        returned,
        installed,
        damaged,
        missing,
        warranty
      });
    });

    $("tech-stock-with-me").textContent = totals.withMe;
    $("tech-stock-issued").textContent = totals.issued;
    $("tech-stock-installed").textContent = totals.installed;
    $("tech-stock-returned").textContent = totals.returned;
    $("tech-stock-damaged").textContent = totals.damaged;
    $("tech-stock-warranty").textContent = totals.warranty;

    const filtered = rows.filter(row => {
      if (selectedInventoryFilter === "issued") {
        return row.issued > 0;
      }

      if (selectedInventoryFilter === "installed") {
        return row.installed > 0;
      }

      if (selectedInventoryFilter === "returned") {
        return row.returned > 0;
      }

      if (selectedInventoryFilter === "damaged") {
        return row.damaged > 0;
      }

      if (selectedInventoryFilter === "missing") {
        return row.missing > 0;
      }

      if (selectedInventoryFilter === "warranty_sent") {
        return row.warranty > 0;
      }

      return row.outstanding > 0 || row.issued > 0;
    });

    if (!filtered.length) {
      list.innerHTML = "<p>No parts found in this category.</p>";
      return;
    }

    list.innerHTML = filtered.map(row => {
      const name = row.part?.part_name || "Inventory part";
      const code = row.part?.part_code || "—";
      const brand = row.part?.brand || "—";
      const unit = row.part?.unit || "pcs";

      return `
        <div class="tech-inventory-item">
          <strong>${safe(name)}</strong>
          <p>Part Code: ${safe(code)} | Brand: ${safe(brand)}</p>
          <p>
            Issued: ${row.issued} ${safe(unit)} |
            With Me: ${row.outstanding} ${safe(unit)}
          </p>
          <p>
            Installed: ${row.installed} |
            Returned: ${row.returned} |
            Damaged: ${row.damaged} |
            Missing: ${row.missing} |
            Warranty Sent: ${row.warranty}
          </p>
        </div>
      `;
    }).join("");

  } catch (error) {
    console.error("Technician inventory error:", error);
    list.innerHTML =
      `<p>Inventory load nahi ho paaya: ${safe(error.message)}</p>`;
  }
}

// ===============================
// LOGIN
// ===============================

async function technicianLogin(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const employeeId = form.employee_id.value.trim().toUpperCase();
  const password = form.password.value;

  if (!employeeId || !password) {
    message(
      "technician-login-status",
      "Employee ID aur password bhariye.",
      true
    );
    return;
  }

  const button = $("technician-login-button");
  button.disabled = true;
  button.textContent = "Signing in...";

  try {
    const { data, error } = await db.functions.invoke(
      "technician-login",
      {
        body: {
          employee_id: employeeId,
          password
        }
      }
    );

    if (error) throw error;

    if (
      !data?.session?.access_token ||
      !data?.session?.refresh_token
    ) {
      throw new Error(data?.error || "Login session nahi mila.");
    }

    const { error: sessionError } = await db.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token
    });

    if (sessionError) throw sessionError;

    currentUser = (await db.auth.getUser()).data.user;

    if (!currentUser) {
      throw new Error("Technician account verify nahi ho saka.");
    }

    await loadTechnicianProfile();

    if (!technicianProfile || !technicianProfile.is_active) {
      await db.auth.signOut();
      throw new Error(
        "Technician account inactive hai. Admin se sampark karein."
      );
    }

    showDashboard();
    await loadAssignments();

  } catch (error) {
    console.error("Technician login error:", error);
    message(
      "technician-login-status",
      error.message || "Login failed.",
      true
    );
  } finally {
    button.disabled = false;
    button.textContent = "Sign In";
  }
}

async function loadTechnicianProfile() {
  const { data, error } = await db
    .from("technician_profiles")
    .select("id, employee_id, full_name, is_active")
    .eq("id", currentUser.id)
    .single();

  if (error) throw error;

  technicianProfile = data;

  $("technician-welcome").textContent =
    `Welcome, ${technicianProfile.full_name}`;
}

// ===============================
// LOAD ASSIGNMENTS
// ===============================

// ===============================
// LOAD PARTS ISSUED TO TECHNICIAN
// ===============================

async function loadIssuedPartOptions(assignmentIds) {
  const resultMap = new Map();

  if (!currentUser || !assignmentIds.length) {
    return resultMap;
  }

  const { data: movements, error: movementError } = await db
    .from("inventory_movements")
    .select("id, part_id, assignment_id, quantity")
    .eq("technician_id", currentUser.id)
    .eq("movement_type", "issue")
    .in("assignment_id", assignmentIds);

  if (movementError) throw movementError;

  const issuedParts = movements || [];

  if (!issuedParts.length) return resultMap;

  const movementIds = issuedParts.map(item => item.id);
  const partIds = [...new Set(issuedParts.map(item => item.part_id))];

  const [recordResult, partResult] = await Promise.all([
    db.from("technician_part_records")
      .select("movement_id, quantity")
      .in("movement_id", movementIds),

    db.from("inventory_parts")
      .select("id, part_code, part_name, brand, unit")
      .in("id", partIds)
  ]);

  if (recordResult.error) throw recordResult.error;
  if (partResult.error) throw partResult.error;

  const recordedTotals = new Map();

  (recordResult.data || []).forEach(record => {
    recordedTotals.set(
      record.movement_id,
      (recordedTotals.get(record.movement_id) || 0) +
      Number(record.quantity || 0)
    );
  });

  const partMap = new Map(
    (partResult.data || []).map(part => [part.id, part])
  );

  issuedParts.forEach(move => {
    const part = partMap.get(move.part_id);
    const remaining = Math.max(
      0,
      Number(move.quantity || 0) -
      (recordedTotals.get(move.id) || 0)
    );

    if (!resultMap.has(move.assignment_id)) {
      resultMap.set(move.assignment_id, []);
    }

    if (remaining > 0 && part) {
      resultMap.get(move.assignment_id).push({
        movementId: move.id,
        remaining,
        partCode: part.part_code || "—",
        partName: part.part_name || "Inventory Part",
        brand: part.brand || "",
        unit: part.unit || "pcs"
      });
    }
  });

  return resultMap;
}

async function loadAssignments() {
  const container = $("technician-assignment-list");

  container.innerHTML = "<p>Loading assignments...</p>";
  message("technician-status", "");

  await loadTechnicianInventory();

  try {
    const { data: assignmentData, error } = await db
      .from("technician_assignments")
      .select(
        "id, complaint_id, status, assigned_at, admin_instructions"
      )
      .eq("technician_id", currentUser.id)
      .order("assigned_at", { ascending: false });

    if (error) throw error;

    const allAssignments = assignmentData || [];

    renderCallStats(allAssignments);

    const visibleAssignments = applyCallFilter(allAssignments);

    const filterLabels = {
      all: "Showing all service calls.",
      open: "Showing open calls.",
      pending: "Showing pending calls.",
      closed: "Showing closed calls."
    };

    $("technician-call-filter-note").textContent =
      filterLabels[selectedCallFilter];

    if (!visibleAssignments.length) {
      container.innerHTML =
        "<p>No service calls found in this category.</p>";
      return;
    }

    const complaintIds = [...new Set(
      visibleAssignments.map(item => item.complaint_id)
    )];

    const { data: complaintData, error: complaintError } = await db
      .from("complaints")
      .select("*")
      .in("id", complaintIds);

    if (complaintError) throw complaintError;

    const complaintMap = new Map(
      (complaintData || []).map(item => [item.id, item])
    );

const issuedPartsByAssignment = await loadIssuedPartOptions(
  visibleAssignments
    .filter(item => ["assigned", "in_progress"].includes(item.status))
    .map(item => item.id)
);

    container.innerHTML = visibleAssignments.map(assignment => {
      const complaint = complaintMap.get(assignment.complaint_id);

      if (!complaint) return "";

      const status = assignment.status.replaceAll("_", " ");
      const customer = complaint.customer_name || "Customer";
      const phone = complaint.phone || "";
      const address = complaint.address || "";
      const appliance =
        complaint.appliance || complaint.issue_type || "";
      const description =
        complaint.description || complaint.problem || "";

      let action = "";

      if (assignment.status === "assigned") {
        action = `
          <button type="button" class="btn btn-primary"
            data-start-assignment="${safe(assignment.id)}">
            Start Work
          </button>
        `;
      } else if (assignment.status === "in_progress") {
        action = "<p><strong>Work in progress</strong></p>";
      } else if (assignment.status === "submitted") {
        action =
          "<p>Report submitted. Waiting for Admin review.</p>";
      } else if (assignment.status === "pending_verification") {
        action =
          "<p>Waiting for Admin verification.</p>";
      }

      const canUpload = [
        "assigned",
        "in_progress"
      ].includes(assignment.status);

      const categoryOptions = DOCUMENT_CATEGORIES.map(
        ([value, label]) =>
          `<option value="${safe(value)}">${safe(label)}</option>`
      ).join("");

      const issuedPartOptions = (
        issuedPartsByAssignment.get(assignment.id) || []
      ).map(part => `
        <option value="${safe(part.movementId)}">
          ${safe(part.partCode)} - ${safe(part.partName)}
          (Available: ${part.remaining} ${safe(part.unit)})
        </option>
      `).join("");

      const partStatusForm = ["assigned", "in_progress"].includes(
        assignment.status
      ) ? `
        <section style="margin-top:16px;padding:16px;border:1px solid #cbd5e1;border-radius:10px;">
          <h3>Parts Used / Damaged / Missing</h3>
          ${
            issuedPartOptions
              ? `
                <form data-part-status-form="${safe(assignment.id)}">
                  <label><strong>Issued Part Code *</strong></label>
                  <select name="movement_id" required
                    style="display:block;width:100%;padding:10px;margin:8px 0 14px;">
                    <option value="">Select issued part</option>
                    ${issuedPartOptions}
                  </select>

                  <label><strong>Quantity *</strong></label>
                  <input name="quantity" type="number" min="1" step="1"
                    required placeholder="Enter quantity"
                    style="display:block;width:100%;padding:10px;margin:8px 0 14px;">

                  <label><strong>Part Status *</strong></label>
                  <select name="part_status" required
                    style="display:block;width:100%;padding:10px;margin:8px 0 14px;">
                    <option value="">Select status</option>
                    <option value="installed">Installed / Used</option>
                    <option value="damaged">Damaged</option>
                    <option value="missing">Missing / Lost</option>
                    <option value="returned">Returned to Admin</option>
                    <option value="warranty_sent">Sent for Warranty</option>
                  </select>

                  <label><strong>Reason / Remarks</strong></label>
                  <textarea name="remarks" rows="2"
                    placeholder="Reason or additional details"
                    style="display:block;width:100%;padding:10px;margin:8px 0 14px;"></textarea>

                  <button type="submit" class="btn btn-primary">
                    Save Part Record
                  </button>
                  <p data-part-message="${safe(assignment.id)}"></p>
                </form>
              `
              : "<p>Admin ne abhi is Call ID ke liye koi part issue nahi kiya hai.</p>"
          }
        </section>
      ` : "";

      const reportForm =
        assignment.status === "in_progress" ? `
        <section style="margin-top:20px;padding:16px;border:1px solid #cbd5e1;border-radius:10px;">
          <h3>Service Work Report</h3>
          <p>
            Repair complete karne ke baad report bhariye
            aur Admin verification ke liye submit kijiye.
          </p>

          <form data-work-report="${safe(assignment.id)}"
            data-complaint-id="${safe(assignment.complaint_id)}">

            <label><strong>Work Performed / Repair Details *</strong></label>
            <textarea name="work_performed" required rows="4"
              placeholder="Kya checking aur repair kiya? Details likhiye."
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;"></textarea>

            <label><strong>Service Result *</strong></label>
            <select name="service_result" required
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;">
              <option value="">Select result</option>
              <option value="repaired_working">Repaired - Working Properly</option>
              <option value="part_replaced">Part Replaced - Working</option>
              <option value="temporary_solution">Temporary Solution</option>
              <option value="not_repaired">Not Repaired</option>
              <option value="customer_declined">Customer Declined Repair</option>
              <option value="needs_follow_up">Further Visit Required</option>
            </select>

            <label><strong>Parts Used (Part name and quantity)</strong></label>
            <textarea name="parts_used" rows="3"
              placeholder="Example: Capacitor - 1, Wire - 2"
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;"></textarea>

            <label><strong>Labour Charge (₹)</strong></label>
            <input name="labour_charge" type="number" min="0"
              step="0.01" value="0"
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;">

            <label><strong>Parts Charge (₹)</strong></label>
            <input name="parts_charge" type="number" min="0"
              step="0.01" value="0"
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;">

            <label><strong>Payment Status *</strong></label>
            <select name="payment_status" required
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;">
              <option value="">Select payment status</option>
              <option value="paid">Paid</option>
              <option value="partial">Partially Paid</option>
              <option value="pending">Payment Pending</option>
              <option value="not_applicable">No Payment Required</option>
            </select>

            <label><strong>Amount Received (₹)</strong></label>
            <input name="payment_amount" type="number" min="0"
              step="0.01" value="0"
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;">

            <label><strong>Customer Remarks</strong></label>
            <textarea name="customer_remarks" rows="3"
              placeholder="Customer feedback ya remarks"
              style="display:block;width:100%;padding:10px;margin:8px 0 14px;"></textarea>

            <button type="submit" class="btn btn-primary">
              Submit for Admin Verification
            </button>

            <p data-report-message="${safe(assignment.id)}"></p>
          </form>
        </section>
      ` : "";

      
return `
  <details class="tech-assignment"
    style="margin-bottom:12px;padding:14px;border:1px solid #ddd;border-radius:12px;">

        <summary style="display:flex;justify-content:space-between;align-items:center;gap:10px;cursor:pointer;list-style:none;">
      <span style="min-width:0;overflow-wrap:anywhere;">
        <strong>${safe(customer)}</strong>
        <br>
        <small>Call ID: ${safe(complaint.call_number || "Generating...")}</small>
      </span>
      <strong style="font-size:25px;flex-shrink:0;">＋</strong>
    </summary>

    <div style="margin-top:16px;">
      <h3>${safe(appliance || "Service Complaint")}</h3>

      <p><strong>Call ID:</strong> ${safe(complaint.call_number || "Generating...")}</p>
      <p><strong>Customer:</strong> ${safe(customer)}</p>
      <p><strong>Phone:</strong> ${safe(phone)}</p>
      <p><strong>Address:</strong> ${safe(address)}</p>
      <p><strong>Problem:</strong> ${safe(description)}</p>
      <p><strong>Status:</strong> ${safe(status)}</p>

      <p><strong>Admin Instructions:</strong>
        ${safe(assignment.admin_instructions || "None")}
      </p>
      ${action}
      ${partStatusForm}
      ${reportForm}

      <section style="margin-top:20px;padding:15px;border:1px solid #ddd;border-radius:10px;">
        <h3>Photos & Documents</h3>
        <p>Serial number, bill, warranty card, work photos aur PDF documents upload karein.</p>

        ${canUpload ? `
          <label><strong>Document Category</strong></label>
          <select data-document-category="${safe(assignment.id)}"
            style="display:block;width:100%;padding:10px;margin:8px 0 14px;">
            ${categoryOptions}
          </select>

          <label><strong>Select Multiple Photos / PDF Files</strong></label>
          <input type="file" multiple
            accept="image/jpeg,image/png,image/webp,application/pdf"
            data-document-files="${safe(assignment.id)}"
            style="display:block;width:100%;margin:10px 0;">

          <button type="button" class="btn btn-primary"
            data-upload-assignment="${safe(assignment.id)}"
            data-complaint-id="${safe(assignment.complaint_id)}">
            Upload Selected Files
          </button>

          <p data-upload-message="${safe(assignment.id)}"></p>
        ` : `
          <p>Upload disabled. Report submitted or waiting for Admin verification.</p>
        `}

        <div data-document-list="${safe(assignment.id)}">
          Loading documents...
        </div>
      </section>
    </div>
  </details>
`;

    }).join("");

    await Promise.all(
      visibleAssignments.map(async assignment => {
        if (complaintMap.has(assignment.complaint_id)) {
          await loadAssignmentDocuments(assignment.id);
        }
      })
    );

  } catch (error) {
    console.error("Assignment loading error:", error);
    container.innerHTML =
      "<p>Assignments load nahi ho paaye.</p>";
    message("technician-status", error.message, true);
  }
}

async function submitPartStatus(form, assignmentId) {
  const messageEl = form.querySelector("[data-part-message]");
  const button = form.querySelector('button[type="submit"]');

  const movementId = form.elements.namedItem("movement_id").value;
  const quantity = Number(form.elements.namedItem("quantity").value);
  const partStatus = form.elements.namedItem("part_status").value;
  const remarks = form.elements.namedItem("remarks").value.trim();

  if (!movementId || !Number.isInteger(quantity) || quantity <= 0 || !partStatus) {
    messageEl.textContent = "Please fill all required fields correctly.";
    return;
  }

  button.disabled = true;
  button.textContent = "Saving...";

  try {
    const { data, error } = await db.rpc(
      "sra_technician_record_part_status",
      {
        p_movement_id: movementId,
        p_quantity: quantity,
        p_part_status: partStatus,
        p_warranty_reference: null,
        p_warranty_date: null,
        p_remarks: remarks || null
      }
    );

    if (error) throw error;

    messageEl.textContent = "Part record saved successfully.";
    messageEl.style.color = "green";
    form.reset();

    await loadAssignments();
  } catch (error) {
    console.error("Part record error:", error);
    messageEl.textContent = error.message || "Unable to save part record.";
    messageEl.style.color = "red";
    button.disabled = false;
    button.textContent = "Save Part Record";
  }
}

// ===============================
// SERVICE WORK REPORT
// ===============================

async function submitWorkReport(form, assignmentId) {
  const statusEl = document.querySelector(
    `[data-report-message="${assignmentId}"]`
  );

  const button = form.querySelector('button[type="submit"]');

  const getValue = (name) =>
    form.elements.namedItem(name)?.value?.trim() || "";

  const workPerformed = getValue("work_performed");
  const serviceResult = getValue("service_result");
  const partsUsed = getValue("parts_used");
  const paymentStatus = getValue("payment_status");
  const customerRemarks = getValue("customer_remarks");

  const labourCharge = Number(getValue("labour_charge") || 0);
  const partsCharge = Number(getValue("parts_charge") || 0);
  const paymentAmount = Number(getValue("payment_amount") || 0);

  if (!workPerformed || !serviceResult || !paymentStatus) {
    statusEl.textContent = "Required fields bhariye.";
    statusEl.style.color = "#dc2626";
    return;
  }

  if (
    !Number.isFinite(labourCharge) ||
    !Number.isFinite(partsCharge) ||
    !Number.isFinite(paymentAmount) ||
    labourCharge < 0 ||
    partsCharge < 0 ||
    paymentAmount < 0
  ) {
    statusEl.textContent =
      "Charges aur payment amount sahi bhariye.";
    statusEl.style.color = "#dc2626";
    return;
  }

  button.disabled = true;
  statusEl.textContent = "Report submit ho rahi hai...";
  statusEl.style.color = "inherit";

  try {
    const { data: existingReport, error: checkError } = await db
      .from("technician_reports")
      .select("id, status")
      .eq("assignment_id", assignmentId)
      .eq("technician_id", currentUser.id)
      .maybeSingle();

    if (checkError) throw checkError;

    if (!existingReport) {
      const reportData = {
        work_performed: workPerformed,
        service_result: serviceResult,
        parts_used: partsUsed,
        labour_charge: labourCharge,
        parts_charge: partsCharge,
        total_charge: labourCharge + partsCharge,
        payment_status: paymentStatus,
        payment_amount: paymentAmount,
        customer_remarks: customerRemarks,
        submitted_by_employee:
          technicianProfile?.employee_id || null,
        report_created_at: new Date().toISOString()
      };

      const { error: insertError } = await db
        .from("technician_reports")
        .insert({
          assignment_id: assignmentId,
          complaint_id: form.dataset.complaintId,
          technician_id: currentUser.id,
          report_data: reportData,
          status: "submitted"
        });

      if (insertError) throw insertError;
    }

    const { data: submitResult, error: submitError } =
      await db.rpc(
        "sra_technician_submit_assignment",
        { p_assignment_id: assignmentId }
      );

    if (submitError) throw submitError;

    if (submitResult !== true) {
      throw new Error(
        "Report Admin verification ke liye submit nahi ho paayi."
      );
    }

    statusEl.textContent =
      "Report successfully Admin verification ke liye submit ho gayi.";
    statusEl.style.color = "#15803d";

    await loadAssignments();

  } catch (error) {
    console.error("Work report submission error:", error);

    statusEl.textContent =
      `Submission error: ${error.message}. Agar report save ho chuki hai, dobara submit karne par system verification process retry karega.`;

    statusEl.style.color = "#dc2626";
    button.disabled = false;
  }
}

// ===============================
// DOCUMENTS
// ===============================

async function loadAssignmentDocuments(assignmentId) {
  const container = document.querySelector(
    `[data-document-list="${assignmentId}"]`
  );

  if (!container) return;

  try {
    const { data, error } = await db
      .from("service_documents")
      .select(
        "id, category, file_name, storage_path, mime_type, file_size, created_at"
      )
      .eq("assignment_id", assignmentId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    if (!data?.length) {
      container.innerHTML =
        "<p>No photos or documents uploaded yet.</p>";
      return;
    }

    const documentRows = await Promise.all(
      data.map(async file => {
        const { data: signed, error: signedError } =
          await db.storage
            .from(BUCKET)
            .createSignedUrl(file.storage_path, 3600);

        if (signedError) {
          console.error("Document link error:", signedError);

          return `
            <div style="padding:10px;border-bottom:1px solid #ddd;">
              <strong>${safe(categoryName(file.category))}</strong>
              <p>${safe(file.file_name)}</p>
              <small>Preview link unavailable.</small>
            </div>
          `;
        }

        const url = signed.signedUrl;
        const isImage = file.mime_type?.startsWith("image/");

        return `
          <div style="padding:12px 0;border-bottom:1px solid #ddd;">
            <strong>${safe(categoryName(file.category))}</strong>
            <p>${safe(file.file_name)}</p>

            ${isImage ? `
              <a href="${safe(url)}" target="_blank" rel="noopener">
                <img src="${safe(url)}"
                  alt="${safe(file.file_name)}"
                  style="max-width:150px;max-height:130px;object-fit:contain;border-radius:6px;">
              </a>
            ` : `
              <p>
                <a href="${safe(url)}" target="_blank" rel="noopener">
                  View PDF Document
                </a>
              </p>
            `}

            <p>
              <a href="${safe(url)}" target="_blank"
                rel="noopener" download="${safe(file.file_name)}">
                View / Download
              </a>
            </p>

            <small>${new Date(file.created_at).toLocaleString()}</small>
          </div>
        `;
      })
    );

    container.innerHTML = `
      <h4>Uploaded Files (${data.length})</h4>
      ${documentRows.join("")}
    `;

  } catch (error) {
    console.error("Document loading error:", error);

    container.innerHTML =
      `<p style="color:#dc2626;">Documents load nahi hue: ${safe(error.message)}</p>`;
  }
}

async function uploadAssignmentFiles(
  assignmentId,
  complaintId,
  button
) {
  const fileInput = document.querySelector(
    `[data-document-files="${assignmentId}"]`
  );

  const categoryInput = document.querySelector(
    `[data-document-category="${assignmentId}"]`
  );

  const statusEl = document.querySelector(
    `[data-upload-message="${assignmentId}"]`
  );

  const files = Array.from(fileInput?.files || []);
  const category = categoryInput?.value;

  if (!files.length) {
    statusEl.textContent =
      "Pehle photos ya PDF select kijiye.";
    statusEl.style.color = "#dc2626";
    return;
  }

  for (const file of files) {
    const validType = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf"
    ].includes(file.type);

    if (!validType) {
      statusEl.textContent =
        `${file.name}: Sirf JPG, PNG, WEBP aur PDF allowed hain.`;
      statusEl.style.color = "#dc2626";
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      statusEl.textContent =
        `${file.name}: File 10 MB se chhoti honi chahiye.`;
      statusEl.style.color = "#dc2626";
      return;
    }
  }

  button.disabled = true;
  statusEl.textContent = "Files upload ho rahi hain...";
  statusEl.style.color = "inherit";

  let uploadedCount = 0;

  try {
    for (const file of files) {
      const extension = file.name.includes(".")
        ? file.name.split(".").pop().toLowerCase()
        : "file";

      const uniqueName =
        `${crypto.randomUUID()}.${extension}`;

      const storagePath =
        `${complaintId}/${assignmentId}/${uniqueName}`;

      const { error: uploadError } = await db.storage
        .from(BUCKET)
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false
        });

      if (uploadError) throw uploadError;

      const { error: recordError } = await db
        .from("service_documents")
        .insert({
          complaint_id: complaintId,
          assignment_id: assignmentId,
          uploaded_by: currentUser.id,
          category,
          file_name: file.name,
          storage_path: storagePath,
          mime_type: file.type,
          file_size: file.size
        });

      if (recordError) {
        await db.storage.from(BUCKET).remove([storagePath]);
        throw recordError;
      }

      uploadedCount++;
    }

    fileInput.value = "";

    statusEl.textContent =
      `${uploadedCount} file(s) successfully upload ho gayi.`;
    statusEl.style.color = "#15803d";

    await loadAssignmentDocuments(assignmentId);

  } catch (error) {
    console.error("Document upload error:", error);

    statusEl.textContent =
      `${uploadedCount} file(s) upload hui. Error: ${error.message}`;
    statusEl.style.color = "#dc2626";

    await loadAssignmentDocuments(assignmentId);

  } finally {
    button.disabled = false;
  }
}

// ===============================
// START ASSIGNMENT
// ===============================

async function startAssignment(assignmentId) {
  if (!confirm(
    "Kya aap is complaint par work start karna chahte hain?"
  )) {
    return;
  }

  message("technician-status", "Starting work...");

  try {
    const { error } = await db.rpc(
      "sra_technician_start_assignment",
      { p_assignment_id: assignmentId }
    );

    if (error) throw error;

    message(
      "technician-status",
      "Work successfully started."
    );

    await loadAssignments();

  } catch (error) {
    console.error("Start assignment error:", error);
    message("technician-status", error.message, true);
  }
}

// ===============================
// LOGOUT
// ===============================

async function technicianLogout() {
  await db.auth.signOut();

  currentUser = null;
  technicianProfile = null;

  showLogin();
  $("technician-login-form").reset();

  message(
    "technician-login-status",
    "You have signed out."
  );
}

// ===============================
// EVENTS
// ===============================

function setupEvents() {
  $("technician-login-form")
    .addEventListener("submit", technicianLogin);

  $("technician-refresh")
    .addEventListener("click", loadAssignments);

  $("technician-logout")
    .addEventListener("click", technicianLogout);

  document.querySelectorAll("[data-call-filter]")
    .forEach(button => {
      button.addEventListener("click", () => {
        selectedCallFilter = button.dataset.callFilter;

        setActiveFilter(
          "[data-call-filter]",
          "data-call-filter",
          selectedCallFilter
        );

        loadAssignments();
      });
    });

  document.querySelectorAll("[data-inventory-filter]")
    .forEach(button => {
      button.addEventListener("click", () => {
        selectedInventoryFilter =
          button.dataset.inventoryFilter;

        setActiveFilter(
          "[data-inventory-filter]",
          "data-inventory-filter",
          selectedInventoryFilter
        );

        loadTechnicianInventory();
      });
    });

  $("technician-assignment-list")
    .addEventListener("submit", event => {
      const partForm = event.target.closest("[data-part-status-form]");
      if (partForm) {
        event.preventDefault();
        submitPartStatus(partForm, partForm.dataset.partStatusForm);
        return;
      }

      const reportForm = event.target.closest("[data-work-report]");
      if (!reportForm) return;

      event.preventDefault();

      submitWorkReport(
        reportForm,
        reportForm.dataset.workReport
      );
    });

  $("technician-assignment-list")
    .addEventListener("click", event => {
      const startButton =
        event.target.closest("[data-start-assignment]");

      if (startButton) {
        startAssignment(
          startButton.dataset.startAssignment
        );
        return;
      }

      const uploadButton =
        event.target.closest("[data-upload-assignment]");

      if (uploadButton) {
        uploadAssignmentFiles(
          uploadButton.dataset.uploadAssignment,
          uploadButton.dataset.complaintId,
          uploadButton
        );
      }
    });
}

// ===============================
// INITIALIZE
// ===============================

async function initialize() {
  setupEvents();

  const {
    data: { session }
  } = await db.auth.getSession();

  if (session?.user) {
    currentUser = session.user;

    try {
      await loadTechnicianProfile();

      if (!technicianProfile?.is_active) {
        await db.auth.signOut();
        showLogin();
        return;
      }

      showDashboard();
      await loadAssignments();

    } catch (error) {
      console.error(error);
      await db.auth.signOut();
      showLogin();
    }
  } else {
    showLogin();
  }
}

initialize().catch(error => {
  console.error("Technician portal initialization failed:", error);
  showLogin();
  message(
    "technician-login-status",
    error.message || "Technician portal initialize nahi ho paaya.",
    true
  );
});
