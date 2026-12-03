import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cfg=window.SRA_CONFIG||{};const configured=!!(cfg.SUPABASE_URL&&cfg.SUPABASE_ANON_KEY);
const db=configured?createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY):null;
const $=id=>document.getElementById(id);let records=[];
function note(msg,kind=""){ $("admin-status").textContent=msg;$("admin-status").className=`notice ${kind}`;}
function safe(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function showDashboard(show){$("admin-login").hidden=show;$("admin-dashboard").hidden=!show;}
function render(){const open=records.filter(r=>r.status==="open");$("open-count").textContent=open.length;$("all-count").textContent=records.length;
 $("complaint-rows").innerHTML=open.length?open.map(r=>`<tr><td>${safe(new Date(r.created_at).toLocaleString())}</td><td>${safe(r.customer_name)}</td><td><a href="tel:${safe(r.phone)}">${safe(r.phone)}</a></td><td>${safe(r.issue_type)}</td><td><strong>${safe(r.address)}</strong><br>${safe(r.description)}</td><td><button class="small-btn" data-close="${safe(r.id)}">Close complaint</button></td></tr>`).join(""):`<tr><td colspan="6" class="empty-cell">No open complaints. You're all caught up.</td></tr>`;
}
async function load(){if(!db)return;note("Loading complaints…");const {data,error}=await db.from("complaints").select("*").order("created_at",{ascending:false});if(error){note(error.message,"error");return;}records=data||[];render();note("Complaint list updated.");}
$("admin-login-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const b=e.currentTarget.querySelector("button");b.disabled=true;
 try{if(!db)throw new Error("Add your Supabase URL and anon key in config.js first.");const {error}=await db.auth.signInWithPassword({email:f.get("email"),password:f.get("password")});if(error)throw error;
 const {data:profile,error:pe}=await db.from("admin_profiles").select("role").eq("id",(await db.auth.getUser()).data.user.id).maybeSingle();if(pe)throw pe;if(profile?.role!=="admin"){await db.auth.signOut();throw new Error("This account does not have Admin access.");}
 showDashboard(true);await load();
 }catch(err){$("login-status").textContent=err.message;$("login-status").className="form-note error";}finally{b.disabled=false;}
});
$("complaint-rows").addEventListener("click",async e=>{const b=e.target.closest("[data-close]");if(!b)return;if(!confirm("Close this complaint? It will leave the active list but remain available in CSV export."))return;b.disabled=true;
 const {error}=await db.from("complaints").update({status:"closed",closed_at:new Date().toISOString()}).eq("id",b.dataset.close);if(error){note(error.message,"error");b.disabled=false;return;}await load();
});
$("refresh-btn").addEventListener("click",load);
$("logout-btn").addEventListener("click",async()=>{await db?.auth.signOut();records=[];showDashboard(false);});
$("export-btn").addEventListener("click",()=>{if(!records.length){note("There are no complaint records to export.","error");return;}const cols=["id","created_at","closed_at","status","customer_name","phone","address","issue_type","description"];const quote=v=>`"${String(v??"").replace(/"/g,'""')}"`;const csv=[cols.join(","),...records.map(r=>cols.map(c=>quote(r[c])).join(","))].join("\r\n");const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`SRA-complaints-${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(url);});
if(!configured){$("login-status").textContent="Setup required: add your Supabase project URL and anon key in config.js, then create an Admin user and profile using the setup guide.";}
