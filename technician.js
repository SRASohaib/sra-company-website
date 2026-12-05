

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.SRA_CONFIG || {};

if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
  throw new Error("Supabase configuration missing. Check config.js");
}

const db = createClient(
  cfg.SUPABASE_URL,
  cfg.SUPABASE_ANON_KEY
);

const $ = (id) => document.getElementById(id);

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
    // Employee ID is securely resolved by the Edge Function.
    const { data, error } = await db.functions.invoke("technician-login", {
      body: {
        employee_id: employeeId,
        password
      }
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
    message(
      "technician-login-status",
      error.message || "Login failed. Details check kijiye.",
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

    if (!assignmentData || assignmentData.length === 0) {
      container.innerHTML = "<p>No active assignments found.</p>";
      return;
    }

    const complaintIds = [
      ...new Set(assignmentData.map(item => item.complaint_id))
    ];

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
          <button
            type="button"
            class="btn btn-primary"
            data-start-assignment="${safe(assignment.id)}"
          >
            Start Work
          </button>
        `;
      } else if (assignment.status === "in_progress") {
        action = "<p><strong>Work in progress</strong></p>";
      } else if (assignment.status === "submitted") {
        action = "<p>Report submitted. Waiting for Admin review.</p>";
      } else if (assignment.status === "pending_verification") {
        action = "<p>Waiting for Admin verification.</p>";
      }

      return `
        <article class="tech-assignment">
          <h3>${safe(appliance || "Service Complaint")}</h3>
          <p><strong>Complaint ID:</strong> ${safe(assignment.complaint_id)}</p>
          <p><strong>Customer:</strong> ${safe(customer)}</p>
          <p><strong>Phone:</strong> ${safe(phone)}</p>
          <p><strong>Address:</strong> ${safe(address)}</p>
          <p><strong>Problem:</strong> ${safe(description)}</p>
          <p><strong>Status:</strong> ${safe(status)}</p>
          <p><strong>Admin Instructions:</strong> ${safe(assignment.admin_instructions || "None")}</p>
          ${action}
        </article>
      `;
    }).join("");

  } catch (error) {
    console.error("Assignment loading error:", error);
    container.innerHTML = "<p>Assignments load nahi ho paaye.</p>";
    message("technician-status", error.message, true);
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
      {
        p_assignment_id: assignmentId
      }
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
      const button = event.target.closest("[data-start-assignment]");
      if (!button) return;

      startAssignment(button.dataset.startAssignment);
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
