# SRA COMPANY — Customer Website + Basic Admin Portal

A mobile-friendly, multi-page customer website for SRA COMPANY. The public site is the main product; the only staff-facing page is a small Admin complaint desk.

## Included pages
- `index.html` — home / brand landing page
- `about.html` — about SRA COMPANY
- `plans.html` — Basic, Premium and Royal pricing + service coverage
- `services.html` — installation, maintenance and support
- `booking.html` — customer connection request
- `complaint.html` — customer complaint form
- `contact.html` — contact information
- `admin.html` — protected Admin sign-in, active complaints, close action and CSV export

No Backend Team or Technician portal is included.

## Business terms shown on the site
- Purifier product price: ₹0 under subscription offer.
- Standard installation fee: ₹0.
- Suggested monthly prices: Basic ₹299, Premium ₹399, Royal ₹599.
- Annual registration: Basic ₹499, Premium ₹699, Royal ₹999.
- Normal failures of internal filters, external candles, RO membrane, pump, SMPS, solenoid and other normal purifier components are covered under subscription.
- Only customer-caused physical damage to plastic body/cover/casing may be chargeable, after technician inspection, photo evidence and Admin approval. Customer must be told the approved charge before work begins.

**Important:** Prices and coverage are the current suggested business terms. Confirm them before publishing if they have changed.

## Preview without setup
Open `index.html` in a browser. The pages and design can be previewed. The forms deliberately do not pretend to save data: until Supabase is connected, they show a setup message and provide the company phone number. Admin login also remains unavailable until configured.

## Enable shared live data (free Supabase starter tier may be available; limits can change)
1. Create a project at https://supabase.com/.
2. In the Supabase dashboard, open **SQL Editor**, paste and run `supabase/schema.sql`.
3. Open **Project Settings → API** (or API Keys) and copy the Project URL and public anon/publishable key.
4. Put those two values into `config.js`:
   ```js
   window.SRA_CONFIG = {
     SUPABASE_URL: "https://YOUR-PROJECT.supabase.co",
     SUPABASE_ANON_KEY: "YOUR_PUBLIC_ANON_KEY"
   };
   ```
   Only the public anon/publishable key belongs here. Never use the `service_role` / secret key.
5. In **Authentication → Users**, create the Admin account using an email and strong password.
6. Copy that user's UUID. In **SQL Editor**, run the following after replacing the UUID:
   ```sql
   insert into public.admin_profiles (id, role)
   values ('PASTE-ADMIN-USER-UUID-HERE', 'admin');
   ```
7. Deploy the website to a static host (for example GitHub Pages) over HTTPS. Keep all website files and folders together, including `config.js`, `common.js`, `forms.js`, `admin.js`, `style.css`, and `supabase/`.
8. Test one booking and one complaint. Then sign into `/admin.html`, verify only open complaints show, close one, refresh, and export CSV. Closed records remain in the database and in the export.

## Data and security notes
- Customer forms insert records into Supabase; they do not expose a public listing of customer data.
- Admin sign-in uses Supabase Auth. Admin reads/updates are restricted by row-level security to users with an `admin_profiles` row.
- Closing a complaint sets its status to `closed`; it disappears from the active list but is retained for CSV export.
- Connection requests are stored centrally. This simple Admin page intentionally does not display bookings, because the requested Admin scope is complaints only.
- No payment gateway, automated WhatsApp delivery, technician scheduling, or customer account/login system is included in this version.
- Add spam protection / CAPTCHA, privacy notice and a verified service-area policy before public launch. Review database security policies before handling real customer data.

## Technical checks
This is a static HTML/CSS/JavaScript project; no Node.js install or build step is required. Supabase client is loaded from the `esm.sh` CDN when forms/Admin modules run, so an internet connection is required for live database features.
