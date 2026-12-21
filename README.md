# Ropar District 103 Teachers Portal

A web portal + Google Apps Script backend designed for the **103 Teachers of Ropar (Rupnagar) District** to showcase **what teachers make possible** alongside a searchable directory, district analytics, and an Admin Portal connected directly to your Google Sheet.

## Files
- `index.html`, `styles.css`, `app.js` — Frontend web portal (works immediately in Demo Mode or with CSV/TSV import, and connects live to Google Sheets via Apps Script).
- `appscript/Code.gs` — Google Apps Script backend tailored to your exact 52-column sheet (`token`, `submitted_at`, ..., `id`) plus an `Impact_Stories` tab for showcasing teacher initiatives.

---

## Step-by-Step: Connect Your Google Sheet & Enable Admin

1. **Open your Google Sheet** containing the 103 Ropar teachers data (with columns `token` through `id`).
2. Click **Extensions → Apps Script**.
3. Replace the contents of `Code.gs` with the code from `appscript/Code.gs`.
4. Check `CONFIG.DATA_SHEET_NAME` at the top of `Code.gs`:
   - If your tab is named something other than `Sheet1` (e.g., `Responses` or `Ropar`), update `'Sheet1'` to match your tab name.
   - Change `DEFAULT_ADMIN_PIN: 'ropar2026'` to your preferred Admin PIN (or use the **Ropar Portal Admin → Set Admin PIN** menu inside your Google Sheet after refreshing).
5. Click **Deploy → New deployment**:
   - **Select type**: `Web app`
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
6. Click **Deploy**, authorize the script, and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
7. Open `index.html` in your browser, click **Connect Sheet** (top right), paste the Web App URL, and click **Save & Sync**.

### Privacy & Admin Mode
- **Public View**: Automatically hides `aadhar`, `dob`, and personal `contact` from the public API (`?action=public`).
- **Admin Portal**: Entering your Admin PIN unlocks full teacher records, lets you update teacher `status` directly in the Google Sheet, and lets you publish or remove **"What Teachers Make Possible"** stories in the `Impact_Stories` tab.
