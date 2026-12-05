
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.SRA_CONFIG || {};

let db = null;

if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
  try {
    db = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  } catch (e) {
    console.error("Supabase setup error", e);
  }
}

function status(id, msg, kind = "") {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = msg;
    el.className = `form-note ${kind}`;
  }
}

async function submitForm(formId, table, statusId, payloadBuilder, successText) {
  const form = document.getElementById(formId);
  if (!form) return;

  form.addEventListener("submit", async ev => {
    ev.preventDefault();

    if (!form.reportValidity()) return;

    const btn = form.querySelector('button[type="submit"]');
    const originalText = btn.textContent;
    const data = Object.fromEntries(new FormData(form).entries());

    const payload = payloadBuilder(data);

    btn.disabled = true;
    btn.textContent = "Submitting...";

    try {
      if (!db) {
        throw new Error("Database is not connected. Please contact SRA COMPANY at 8539013399.");
      }

      const { data: callNumber, error } = await db.rpc(
  "register_sra_complaint",
  {
    p_customer_name: payload.customer_name,
    p_phone: payload.phone,
    p_address: payload.address,
    p_issue_type: payload.issue_type,
    p_description: payload.description
  }
);

if (error) throw error;

if (!callNumber) {
  throw new Error("Complaint registered, but Call ID could not be received. Please contact SRA COMPANY.");
}

form.reset();

status(
  statusId,
  `${successText} Your Call ID is: ${callNumber}`,
  "success"
);

    } catch (err) {
      console.error(err);
      status(statusId, err.message || "Could not submit. Please try again.", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });
}

// COMPLETE SERVICE BOOKING
submitForm(
  "booking-form",
  "complaints",
  "booking-status",
  d => ({
    customer_name: d.full_name.trim(),
    phone: d.phone.trim(),
    address: d.address.trim(),
    issue_type: `${d.service_type} - ${d.appliance}`,
    description: [
      `Appliance: ${d.appliance}`,
      `Service required: ${d.service_type}`,
      `Brand / Model: ${d.brand_model || "Not provided"}`,
      `AMC Plan: ${d.plan || "Not applicable"}`,
      `Preferred date: ${d.preferred_date || "Not specified"}`,
      `Preferred contact time: ${d.contact_time || "Anytime"}`,
      `Email: ${d.email || "Not provided"}`,
      `Customer description: ${d.description.trim()}`
    ].join("\n"),
    status: "open"
  }),
  "Thank you! Your service request has been registered successfully. Our team will contact you soon."
);

// CUSTOMER COMPLAINT REGISTRATION
submitForm(
  "complaint-form",
  "complaints",
  "complaint-status",
  d => ({
    customer_name: d.customer_name.trim(),
    phone: d.phone.trim(),
    address: d.address.trim(),
    issue_type: d.issue_type,
    description: d.description.trim(),
    status: "open"
  }),
  "Your complaint has been registered successfully. Our team will contact you soon."
);
