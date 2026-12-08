# AR Recovery Desk – demo prototype

AR Recovery Desk is a browser-based demo of an accounts receivable recovery desk for a fictional Hong Kong freight forwarder, **Harbour Logistics Limited**.

> **Important:** This is a working sales prototype, not production software. All customers, invoices, people and amounts are made up. It does not send emails, does not use any AI model, and does not connect to the internet. It keeps data only in your own browser.

---

## 1. Which file to open

Open **index.html**. It contains the complete application (design and program), so it works on its own even if it is the only file you downloaded.

| File | What it is |
|---|---|
| **index.html** | **Open this one.** The whole application in one file. |
| styles.css, app.js | Readable copies of the design and program that are already inside index.html. They are not needed to run the app. |
| sample-invoices.csv | 8 example invoices for trying the import feature. |
| README.md | This guide. |
| ar-recovery-desk.zip | All of the above in one download. |

## 2. How to run it on your Mac

1. Download **index.html** (or the zip, then double-click the zip to unpack it) into your *Downloads* or *Documents* folder.
2. Double-click **index.html**. It opens in your default browser (Safari or Chrome).
   - If it opens in another program, right-click index.html, choose **Open With**, then pick **Google Chrome** or **Safari**.
   - If you see a plain page saying the app could not start, open the file in an up-to-date Chrome or Safari from your Downloads folder, not from inside an email or Google Drive preview.
3. That's it. No installation, no internet connection, no account and no payment are needed.

The first time it opens, the app creates the fictional demo data and saves it in that browser. Next time you open index.html in the **same browser**, your changes are still there.

Tips:
- Use a normal browser window, not a private window, or your changes won't be saved.
- Safari and Chrome keep separate data. Changes made in one won't show in the other.

## 3. How to use each feature

**The left menu** switches between the 8 pages. **The search box** at the top finds customers and invoices (type at least 2 letters, press Enter to see all matching invoices). **The bell** shows in-app reminders, such as promises whose date has passed. Nothing is sent to anyone.

### Overview
The headline numbers: total owed, how much is overdue, cash collected this month, overdue invoice count, high-risk customers and promises due this week. Every number is calculated from the invoice and payment records. Click any number, any ageing bar or any customer to jump to the details.

### Invoice Management
A table of all 100 invoices. Use the search box and the drop-downs to filter by overdue period, risk level and customer, and to sort by outstanding amount or days overdue (you can also click the "Outstanding" and "Days overdue" column headings). **Click any row** to open the invoice: its details, customer, payments, follow-ups, disputes, missing documents, promises and the recommended next action. From there you can **Record payment**, **Record promise**, **Log or update issue**, or **Open in Recovery Assistant**.

### Recovery Assistant
1. Pick an unpaid invoice from the list (or click one of the highest-risk invoices shown).
2. Read the summary, payment history, contact history, the reason it is overdue and the risk score with its breakdown.
3. Click **Generate recommendation** to see the next action and follow-up date.
4. Choose an email scenario (the suggested one is marked) and click **Generate email draft**. You can edit the subject and message.
5. Click **Copy email** and paste it into your own email program. The app never sends it.
6. Click **Record follow-up** to log what you did, and **Mark as reviewed** when you have checked the invoice.

Recommendations come from simple, visible rules labelled **"Demo Recovery Intelligence"**, not from AI. If an invoice has an open dispute, the app suggests fixing the issue instead of chasing payment, and warns you if you pick a firm reminder or escalation email.

### Customer Accounts
One row per customer showing balance, overdue amount, average payment delay, broken promises, risk level and account owner. Click a customer to see all of their invoices, follow-ups and promises.

### Promise-to-Pay
Use the form to record a customer's promised date and amount. Click **Edit** to change an open promise's date, amount or notes. Promises whose date has passed appear under **Overdue promises**. Click **Fulfilled** to record the actual payment, or **Broken** if the money did not arrive. A promise is never counted as cash. Only a recorded payment is.

### Dispute Management
Lists invoices held up by missing proof of delivery, a missing purchase order, an incorrect amount, a handling-charge dispute, a pending approval or another issue. Click **Update** to change the status or add a note. The recommendation changes straight away, and a preview shows the new advice before you save. **Log a new issue** adds a dispute to any unpaid invoice.

### Recovery Reports
Choose a period (this week, last month, custom dates and so on) to see the opening overdue balance, cash received, current overdue balance, invoices recovered, disputes resolved and promises fulfilled or broken, plus activity by customer. The **Weekly report** tab shows the last 8 weeks. Cash received, open promises and amounts still outstanding are always shown in three separate boxes. Use the **Export** buttons to download CSV files that open in Excel or Numbers.

### Settings
Change the company profile and email signature, switch the display currency between HKD and USD (USD is converted at a fixed demo rate of 7.80), set default payment terms, and adjust how much each risk factor counts. You can also export data, import invoices, and reset the demo. Resetting the demo also clears the import history.

## 4. Data Import (Xero, QuickBooks, Excel/CSV)

Click **Data Import** in the sidebar (under "Data"). A 4-step wizard brings in unpaid customer invoices. Everything happens inside your browser: the file is never uploaded or sent anywhere.

1. **Choose source**: Xero, QuickBooks, Excel/CSV or other. The screen explains which report to export (Xero: *Aged Receivables Detail*; QuickBooks: *A/R Aging Detail*). Do not export supplier bills (accounts payable). You can download the AR Recovery Desk CSV template here.
2. **Upload CSV**: drag the file onto the dashed box or click **Browse files**. Only CSV files can be read. Excel (.xlsx) and PDF files are refused with instructions to save as CSV (in Excel: File → Save As → CSV UTF-8).
3. **Match columns**: the wizard recognises common column names (Contact, Client, Invoice #, Amount Due, Balance Due, Open Balance and so on). Correct anything with the drop-downs, set the default currency, the date style (day-first or month-first) and the report date. Untick rows you don't want.
4. **Check & import**: you see records in the file, valid, potential duplicates, invalid, excluded by rule and customers; a list of errors with suggested corrections (downloadable); duplicate handling (**Skip**, **Update existing**, or **Review one by one**; nothing is ever overwritten unless you choose); exchange rates for foreign currencies; and a reconciliation showing that what is imported plus what is left out equals the total in the file, currency by currency. Tick the data-protection box and click **Import**.

After the import you get a summary and a second reconciliation (file total vs. what is now in the app). It says "Reconciled" only when they match. **Import history** lists every import with a downloadable summary. The most recent import can be undone with **Undo**: a backup is saved automatically before every import.

Rules the importer follows: only outstanding balances are imported; amounts paid before the import are kept as an opening balance, never as cash received this month; credit notes, paid, void and draft invoices and supplier bills are left out (and still counted in the reconciliation); every invoice keeps its own currency; line-item exports (one row per product) are combined into one invoice; dispute status text becomes an open issue; payment promises are never created from a file.

**Test files** are in the `test-data` folder: valid file, duplicates, Xero line items, missing customer names, missing due dates, multiple currencies, partially paid, credit notes/negatives, invalid dates, and a large file with 2,500 invoices.

**Quick test in 2 minutes:**
1. Double-click `index.html`, click **Data Import**.
2. Click **Excel / CSV**, then **Next: upload CSV file**.
3. Drag `test-data/01-valid-standard.csv` onto the dashed box, click **Next: match columns**, then **Next: check data**.
4. You should see 20 records, 20 valid, 0 duplicates, 0 invalid, and "Adds up" in the reconciliation.
5. Tick the box at the bottom and click **Import 20 invoices**. You should see "Import complete and reconciled".
6. Click **View imported invoices**: Invoice Management shows only those 20 invoices.
7. Go back to **Data Import** and click **Undo** in Import history, then confirm. Your data returns to how it was.
8. Repeat with `02-duplicate-invoice-numbers.csv` after importing file 01 to see duplicate handling, and `06-multiple-currencies.csv` to see currencies and exchange rates.

The older quick importer (**Import invoices (CSV)** on Invoice Management and Settings) still works for the simple `sample-invoices.csv` format: required columns `invoice_id, customer_name, invoice_date, amount`, dates as YYYY-MM-DD, amounts in HKD.

## 4b. Document Centre

Click **Document Centre** in the sidebar (under "Data"). It was built and tested in 10 stages; each stage is described below.

**Typical workflow:** add invoice photos/PDFs and your ageing report → **Read all images and PDFs** and **Read document** on the report → **Check details** on each invoice, tick every detail and approve → answer any questions under **Matching and duplicates** → tick the box under **Import approved invoices** and click **Import** → if needed, **Roll back** under **Document import history**.

**Stage 1 (done):** add invoice photos (JPG, PNG, WEBP), PDFs, Excel workbooks (.xlsx) or CSV ageing reports by dragging them onto the dashed box or clicking **Browse files**. Each file is checked by its actual content, not just its name. Old .xls files, iPhone HEIC photos, Word files, empty files and files over 20 MB are refused with an explanation. Click **View** to preview images, PDFs and CSVs.

**Stage 2 (done):** click **Read document** (or **Read all images**) to read the text in a photo or scanned image with OCR. Choose **English** or **English + Traditional Chinese** first. Click **View text** to see the original image beside the text that was read, with a confidence score for each line (lines under 60% are highlighted). OCR text is always labelled "From document (OCR)" and "Not checked by a person". Nothing read by OCR is used or approved automatically.

**Stage 3 (done):** PDFs can be read too. For each page, the app first looks for real text stored inside the PDF and copies it exactly (labelled "From PDF text"). If a page is only a picture (a scan), it is read with OCR (labelled "From scanned page (OCR)", with a confidence score). Mixed PDFs are handled page by page. **View text** shows each page image beside its text. Password-protected and damaged PDFs are refused with an explanation, and only the first 30 pages of a long PDF are read. The PDF reader is PDF.js by Mozilla (free and open source, Apache 2.0 licence), also stored in the `vendor` folder.

**Stage 4 (done):** Excel (.xlsx) and CSV files can be read, and this works even when you open `index.html` by double-clicking. Click **Read document**, then **Open**. The app lists every worksheet (hidden ones are marked), picks the one that looks like an invoice list, finds the row with the column names (skipping report titles) and the report date, and matches the columns automatically (you can correct them). Excel dates and numbers are copied exactly as stored, never guessed. Formula cells without a saved result and merged cells are pointed out. Spreadsheet values are labelled "From spreadsheet / ageing report", separate from OCR text. **Check and import in Data Import** sends the chosen worksheet to the Data Import wizard, which checks, reconciles and imports it with undo. The Excel reader is built into the app (no extra library). Old .xls files and password-protected workbooks cannot be read.

**Stage 5 (done):** after a document is read, the app works out what it is (customer invoice, credit note, statement, ageing report, receipt, purchase order, or a supplier bill addressed to your own company) and picks out the invoice number, customer, invoice date, due date, currency, total, balance due, amount paid, terms, PO number, contact and email using fixed rules. Click **Details** to see each value, where it came from (PDF text or OCR, with page and confidence) and its status: Found, Not found, Different values, Calculated or Invalid. Missing details are left empty and listed, never guessed. The invoice total is never treated as the amount outstanding: a balance due is only used if the document states one. The app also checks that the line amounts add up to the total, which catches many OCR misreads. For Excel/CSV, every row is checked (missing fields, bad dates and amounts, credit notes, totals per currency). Nothing is approved or imported at this stage.

**Stage 6 (done):** click **Check details** on a read document to open the verification screen. The original image or PDF page is shown on the left (with page buttons and zoom) and the extracted details on the right. Each detail shows where it came from (OCR, PDF text, calculated, or changed by you). You must compare each required detail with the document and tick **Checked**; changing a value removes the tick. **Approve details** only becomes available when every required detail is ticked and there are no errors. Only customer invoices can be approved; supplier bills, credit notes and other types are blocked. You can also reject a document with a reason, or reopen an approved one. Approving does not import anything yet; that comes in Stage 8.

**Stage 7 (done):** when invoice documents and an ageing report are both in the Document Centre, the **Matching and duplicates** section compares them. For each customer invoice document it shows: whether another document has the same invoice number (a second copy, or the same number with different details); whether the invoice is already in AR Recovery Desk (it is never overwritten); which ageing report row matches; and whether the customer is an existing one, a new one, or only similar to an existing one. Similar customer names and uncertain report matches (different customer name, different amounts, several rows with the same number, or numbers that only match if OCR misread O/0 or I/1) are never accepted automatically: click **Compare and decide** to see the document, the report row and the app side by side and choose. The balance that would be used is labelled "From ageing report" (copied from your spreadsheet) or "From the document" (the balance due read by OCR or PDF text). If neither exists it stays Unknown: the invoice total is never used as the balance. Try it with `doc-samples/ageing-report-for-matching.csv`. Nothing is imported at this stage.

**Stage 8 (done):** the **Import approved invoices** section lists every invoice you approved. An invoice can only be imported when nothing is left open: the customer question is answered, any uncertain ageing report match is decided, the balance is known (from the ageing report or the balance due printed on the document), and no second approved copy exists. Invoices already in AR Recovery Desk are skipped unless you choose "Update" for that row. A reconciliation table shows, per currency, the invoice totals, the outstanding to import (split into from ageing report / from documents) and the amount paid before import. You tick a confirmation box, then click **Import**. A safety backup is taken first, the totals are checked again after the import, and you can undo it from the same place or from Data Import → Import history. Each imported invoice's detail shows where its details came from (OCR or PDF text, approved by you) and where its balance came from. Amounts paid before the import are stored as an opening balance and are not counted as cash collected; payment promises are never counted as cash.

**Stage 9 (done):** documents are now saved inside this browser (IndexedDB storage on this computer), together with the text that was read, your checks, corrections, approvals and matching decisions. After a refresh or restart they are still in the Document Centre, without reading them again. Nothing is uploaded. **Remove** deletes a document's saved copy and **Remove all** deletes them all; your original files are never touched. Unsupported files and files over 20 MB are not saved. If the browser does not allow storage (for example some private windows), the Document Centre still works and says that documents will not be kept. The **Document import history** lists each import from the Document Centre with its documents, invoices and amounts. **Roll back** removes only what that import added or changed (invoices it created, customers it created that have no other invoices, and earlier versions of invoices it updated are put back). It refuses, and explains why, if payments, promises, follow-ups or disputes were recorded on those invoices afterwards, so later work is never lost silently.

**Important:** OCR only works when the app is opened from a web address, for example your GitHub Pages link. Browsers block the OCR engine and PDF reader when `index.html` is opened by double-clicking. The rest of the app works either way. The OCR engine (Tesseract.js, free and open source, Apache 2.0 licence) and its English and Traditional Chinese language files and the PDF reader are included in the `vendor` folder (about 21 MB in total) and run entirely in your browser: no internet service, account, API key or payment is used. When you update GitHub Pages, upload the `vendor` folder too.

For testing on your Mac without GitHub Pages, ask Claude to start a local preview address for you.

Sample documents for testing are in the `doc-samples` folder.

**Stage 10 (done):** every test suite was run again on the finished app, from the web address and from a double-clicked `index.html`: the original features, the Data Import wizard, OCR, PDF reading, spreadsheets, extraction, verification, matching, importing, saved documents and rollback, plus a final sweep that opens every page and dialog with all sample files loaded (desktop and phone width), checks labels and layout, checks that file names and spreadsheet values containing code are shown as plain text, and confirms that nothing is sent outside the browser.

## 5. How the risk score works (0–100)

Each unpaid invoice gets points from 7 factors. The default maximum points for each are: days overdue 35, outstanding balance 15, broken promises 20, unanswered follow-ups 10, active disputes 8, missing documents 5, and payment history 15. The total is capped at 100.

The categories are **Low** (under 30), **Medium** (30–54), **High** (55–74) and **Critical** (75 and over). Every invoice shows exactly which factors added points and why. Disputes carry only a small weight because a dispute is not treated as bad faith. You can change all of these numbers in Settings.

## 6. How to reset the demo

Go to **Settings → Demo data → Reset demo data** and confirm. Everything goes back to the original 25 customers and 100 invoices. **Remove all data (start empty)** clears everything so you can see the empty screens or start from your own CSV.

## 7. How to share the demo (free options)

- **Send the folder:** right-click the folder, choose **Compress**, and email or AirDrop the .zip. The other person unzips it and double-clicks index.html. Each person gets their own copy of the demo data.
- **Shared drive:** put the zipped folder on Google Drive, iCloud Drive, OneDrive or Dropbox and share the link. People should download it and open index.html on their own computer, because opening it inside the drive's preview won't work.
- **Free public web link (optional):** free static hosting services such as GitHub Pages, Netlify (free plan) or Cloudflare Pages can host these files without a server or database. Each visitor's data stays in their own browser. These services need a free account. Ask me if you want step-by-step help.
- **Screen share:** open the app on your Mac and share your screen in Zoom, Teams or Google Meet.

## 8. Things to know (limitations)

- Prototype only: no logins, no user permissions, no audit trail, no backups beyond the JSON export, and no server.
- Data lives in one browser on one computer. Clearing browser data deletes it.
- No emails, WhatsApp messages or notifications are ever sent.
- The demo dates move with today's date, so the invoices always look current.
- Overpayments and credit notes are not tracked (the importer leaves credit notes out and lists them). Foreign-currency invoices are shown in HKD using exchange rates you enter at import time; they are not live rates.
- The Data Import wizard reads CSV files directly; Excel workbooks go through the Document Centre (Read document → Open → Check and import in Data Import). Invoices from PDFs and photos are imported through the Document Centre after you check and approve them. Only the most recent file import can be undone; Document Centre imports can be rolled back individually unless later work was recorded on their invoices.
- OCR can misread characters, especially on photos, handwriting, stamps or low-quality scans. That is why every detail must be checked by a person before approval. Extraction uses fixed rules, not AI, so unusual invoice layouts may leave fields empty for you to fill in.
- Customer matching compares spelling only. It cannot know that two very different names are the same company, and it never merges similar names without asking you.
- Saved documents live in this one browser (IndexedDB). They are not a backup, do not sync between devices, and are deleted if you clear browser data. The OCR files (about 21 MB in `vendor/`) must be uploaded with the app for OCR to work on your web address.
- Imported data is stored unencrypted in this browser. Do not import confidential customer data you are not allowed to keep on this computer.
