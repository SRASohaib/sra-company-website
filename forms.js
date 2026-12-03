import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cfg=window.SRA_CONFIG||{};
let db=null;
if(cfg.SUPABASE_URL&&cfg.SUPABASE_ANON_KEY){try{db=createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);}catch(e){console.error("Supabase setup error",e);}}
function status(id,msg,kind=""){const el=document.getElementById(id);if(el){el.textContent=msg;el.className=`form-note ${kind}`;}}
async function submitForm(formId,table,statusId,payloadBuilder,successText){
 const form=document.getElementById(formId);if(!form)return;
 form.addEventListener("submit",async ev=>{ev.preventDefault();const btn=form.querySelector('button[type="submit"]');if(!form.reportValidity())return;
 const data=Object.fromEntries(new FormData(form).entries());const payload=payloadBuilder(data);
 btn.disabled=true;btn.textContent="Submitting…";
 try{
  if(!db)throw new Error("Website database is not connected yet. Please call SRA COMPANY at 8539013399 to submit your request.");
  const {error}=await db.from(table).insert(payload);if(error)throw error;
  form.reset();status(statusId,successText,"success");
 }catch(err){console.error(err);status(statusId,err.message||"Could not submit. Please try again or call 8539013399.","error");}
 finally{btn.disabled=false;btn.textContent=formId==="booking-form"?"Submit Connection Request →":"Register Complaint →";}
 });
}
submitForm("booking-form","connection_requests","booking-status",d=>({full_name:d.full_name.trim(),phone:d.phone.trim(),email:d.email.trim()||null,plan:d.plan,address:d.address.trim(),contact_time:d.contact_time||"Anytime"}),"Thank you! Your connection request has been received. Our team will contact you to confirm the details.");
submitForm("complaint-form","complaints","complaint-status",d=>({customer_name:d.customer_name.trim(),phone:d.phone.trim(),address:d.address.trim(),issue_type:d.issue_type,description:d.description.trim(),status:"open"}),"Your complaint has been registered successfully. Our team will contact you soon.");
