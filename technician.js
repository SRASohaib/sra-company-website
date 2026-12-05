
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

async function technicianLogin(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const employeeId = form.employee_id.value.trim().toUpperCase();
  const password = form.password.value;

  if (!employeeId || !password) {
    message("technician-login-status", "Employee ID aur password bhariye.", true);
    return;
  }

  const button = $("technician-login-button");
  button.disabled = true;
  button.textContent = "Signing in...";

  try {
    const { data, error } = await db.functions.invoke("technician-login", {
      body: { employee_id: employeeId, password }
    });

    if (error) throw error;

    if (!data?.session?.access_token || !data?.session?.refresh_token) {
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
      throw new Error("Technician account inactive hai. Admin se sampark karein.");
    }

    showDashboard();
    await loadAssignments();

  } catch (error) {
    console.error("Technician login error:", error);
    message("technician-login-status", error.message || "Login failed.", true);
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
  $("technician-welcome").textContent = `Welcome, ${technicianProfile.full_name}`;
}

async function loadAssignments() {
  const container = $("technician-assignment-list");

  container.innerHTML = "<p>Loading assignments...</p>";
  message("technician-status", "");

  try {
    const { data: assignmentData, error } = await db
      .from("technician_assignments")
      .select("id, complaint_id, status, assigned_at, admin_instructions")
      .eq("technician_id", currentUser.id)
      .in("status", [
        "assigned",
        "in_progress",
        "submitted",
        "pending_verification"
      ])
      .order("assigned_at", { ascending: false });

    if (error) throw error;

    if (!assignmentData?.length) {
      container.innerHTML = "<p>No active assignments found.</p>";
      return;
    }

    const complaintIds = [...new Set(
      assignmentData.map(item => item.complaint_id)
    )];

    const { data: complaintData, error: complaintError } = await db
      .from("complaints")
      .select("*")
      .in("id", complaintIds);

    if (complaintError) throw complaintError;

    const complaintMap = new Map(
      (complaintData || []).map(item => [item.id, item])
    );

    container.innerHTML = assignmentData.map(assignment => {
      const complaint = complaintMap.get(assignment.complaint_id);
      if (!complaint) return "";

      const status = assignment.status.replaceAll("_", " ");
      const customer = complaint.customer_name || "Customer";
      const phone = complaint.phone || "";
      const address = complaint.address || "";
      const appliance = complaint.appliance || complaint.issue_type || "";
      const description = complaint.description || complaint.problem || "";

      let action = "";

      if (assignment.status === "assigned") {
        action = `
          <button type="button" class="btn btn-primary"
            data-start-assignment="${safe(assignment.id)}">
            Start Work
          </button>`;
      } else if (assignment.status === "in_progress") {
        action = "<p><strong>Work in progress</strong></p>";
      } else if (assignment.status === "submitted") {
        action = "<p>Report submitted. Waiting for Admin review.</p>";
      } else if (assignment.status === "pending_verification") {
        action = "<p>Waiting for Admin verification.</p>";
      }

      const canUpload = ["assigned", "in_progress"].includes(assignment.status);

      const categoryOptions = DOCUMENT_CATEGORIES.map(([value, label]) =>
        `<option value="${safe(value)}">${safe(label)}</option>`
      ).join("");

      return `
        <article class="tech-assignment" style="margin-bottom:22px;">
          <h3>${safe(appliance || "Service Complaint")}</h3>

          <p><strong>Complaint ID:</strong> ${safe(assignment.complaint_id)}</p>
          <p><strong>Customer:</strong> ${safe(customer)}</p>
          <p><strong>Phone:</strong> ${safe(phone)}</p>
          <p><strong>Address:</strong> ${safe(address)}</p>
          <p><strong>Problem:</strong> ${safe(description)}</p>
          <p><strong>Status:</strong> ${safe(status)}</p>
          <p><strong>Admin Instructions:</strong>
            ${safe(assignment.admin_instructions || "None")}
          </p>

          ${action}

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
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                data-document-files="${safe(assignment.id)}"
                style="display:block;width:100%;margin:10px 0;"
              />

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
        </article>
      `;
    }).join("");

    await Promise.all(
      assignmentData.map(async assignment => {
        if (complaintMap.has(assignment.complaint_id)) {
          await loadAssignmentDocuments(assignment.id);
        }
      })
    );

  } catch (error) {
    console.error("Assignment loading error:", error);
    container.innerHTML = "<p>Assignments load nahi ho paaye.</p>";
    message("technician-status", error.message, true);
  }
}

async function loadAssignmentDocuments(assignmentId) {
  const container = document.querySelector(
    `[data-document-list="${assignmentId}"]`
  );

  if (!container) return;

  try {
    const { data, error } = await db
      .from("service_documents")
      .select("id, category, file_name, storage_path, mime_type, file_size, created_at")
      .eq("assignment_id", assignmentId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    if (!data?.length) {
      container.innerHTML = "<p>No photos or documents uploaded yet.</p>";
      return;
    }

    const documentRows = await Promise.all(data.map(async file => {
      const { data: signed, error: signedError } = await db.storage
        .from(BUCKET)
        .createSignedUrl(file.storage_path, 3600);

      if (signedError) {
        console.error("Document link error:", signedError);
        return `
          <div style="padding:10px;border-bottom:1px solid #ddd;">
            <strong>${safe(categoryName(file.category))}</strong>
            <p>${safe(file.file_name)}</p>
            <small>Preview link unavailable.</small>
          </div>`;
      }

      const url = signed.signedUrl;
      const isImage = file.mime_type?.startsWith("image/");

      return `
        <div style="padding:12px 0;border-bottom:1px solid #ddd;">
          <strong>${safe(categoryName(file.category))}</strong>
          <p>${safe(file.file_name)}</p>
          ${isImage ? `
            <a href="${safe(url)}" target="_blank" rel="noopener">
              <img src="${safe(url)}" alt="${safe(file.file_name)}"
                style="max-width:150px;max-height:130px;object-fit:contain;border-radius:6px;">
            </a>
          ` : `
            <p><a href="${safe(url)}" target="_blank" rel="noopener">
              View PDF Document
            </a></p>
          `}
          <p>
            <a href="${safe(url)}" target="_blank" rel="noopener" download="${safe(file.file_name)}">
              View / Download
            </a>
          </p>
          <small>${new Date(file.created_at).toLocaleString()}</small>
        </div>`;
    }));

    container.innerHTML = `
      <h4>Uploaded Files (${data.length})</h4>
      ${documentRows.join("")}
    `;

  } catch (error) {
    console.error("Document loading error:", error);
    container.innerHTML = `<p style="color:#dc2626;">Documents load nahi hue: ${safe(error.message)}</p>`;
  }
}

async function uploadAssignmentFiles(assignmentId, complaintId, button) {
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
    statusEl.textContent = "Pehle photos ya PDF select kijiye.";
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
      statusEl.textContent = `${file.name}: Sirf JPG, PNG, WEBP aur PDF allowed hain.`;
      statusEl.style.color = "#dc2626";
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      statusEl.textContent = `${file.name}: File 10 MB se chhoti honi chahiye.`;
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

async function startAssignment(assignmentId) {
  if (!confirm("Kya aap is complaint par work start karna chahte hain?")) {
    return;
  }

  message("technician-status", "Starting work...");

  try {
    const { error } = await db.rpc(
      "sra_technician_start_assignment",
      { p_assignment_id: assignmentId }
    );

    if (error) throw error;

    message("technician-status", "Work successfully started.");
    await loadAssignments();

  } catch (error) {
    console.error("Start assignment error:", error);
    message("technician-status", error.message, true);
  }
}

async function technicianLogout() {
  await db.auth.signOut();

  currentUser = null;
  technicianProfile = null;

  showLogin();
  $("technician-login-form").reset();
  message("technician-login-status", "You have signed out.");
}

function setupEvents() {
  $("technician-login-form")
    .addEventListener("submit", technicianLogin);

  $("technician-refresh")
    .addEventListener("click", loadAssignments);

  $("technician-logout")
    .addEventListener("click", technicianLogout);

  $("technician-assignment-list")
    .addEventListener("click", event => {
      const startButton = event.target.closest("[data-start-assignment]");

      if (startButton) {
        startAssignment(startButton.dataset.startAssignment);
        return;
      }

      const uploadButton = event.target.closest("[data-upload-assignment]");

      if (uploadButton) {
        uploadAssignmentFiles(
          uploadButton.dataset.uploadAssignment,
          uploadButton.dataset.complaintId,
          uploadButton
        );
      }
    });
}

async function initialize() {
  setupEvents();

  const { data: { session } } = await db.auth.getSession();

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

initialize();
