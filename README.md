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
Change the company profile and email signature, switch the display currency between HKD and USD (USD is converted at a fixed demo rate of 7.80), set default payment terms, and adjust how much each risk factor counts. You can also export data, import invoices, and reset the demo.

## 4. Importing invoices from a CSV file

1. Go to **Invoice Management** (or Settings) and click **Import invoices (CSV)**.
2. Click **Choose CSV file…** and pick a file, for example `sample-invoices.csv` from this folder.
3. The app checks every row and shows you how many are ready, which ones already exist and which have errors, before anything is saved.
4. Click **Import**. Existing invoices are only replaced if you tick the "Replace" box **and** confirm.

Required columns: `invoice_id, customer_name, invoice_date, amount`. Optional columns: `due_date, payment_terms, amount_paid, description, po_number`. Dates must be written as YYYY-MM-DD (for example 2026-11-30). Amounts are in HKD.

## 5. How the risk score works (0–100)

Each unpaid invoice gets points from 7 factors. The default maximum points for each are: days overdue 35, outstanding balance 15, broken promises 20, unanswered follow-ups 10, active disputes 8, missing documents 5, and payment history 15. The total is capped at 100.

The categories are **Low** (under 30), **Medium** (30–54), **High** (55–74) and **Critical** (75 and over). Every invoice shows exactly which factors added points and why. Disputes carry only a small weight because a dispute is not treated as bad faith. You can change all of these numbers in Settings.

## 6. How to reset the demo

Go to **Settings → Demo data → Reset demo data** and confirm. Everything goes back to the original 25 customers and 100 invoices. **Remove all data (start empty)** clears everything so you can see the empty screens or start from your own CSV.

## 7. How to share the demo (free options)

- **Send the folder:** right-click the folder, choose **Compress**, and email or AirDrop the .zip. The other person unzips it and double-clicks index.html. Each person gets their own copy of the demo data.
- **Shared drive:** put the zipped folder on Google Drive, iCloud Drive, OneDrive or Dropbox and share the link. People should download it and open index.html on their own computer, because opening it inside the drive's preview won't work.
- **Free public web link (optional):** free static hosting services such as GitHub Pages, Netlify (free plan) or Cloudflare Pages can host these four files without a server or database. Each visitor's data stays in their own browser. These services need a free account. Ask me if you want step-by-step help.
- **Screen share:** open the app on your Mac and share your screen in Zoom, Teams or Google Meet.

## 8. Things to know (limitations)

- Prototype only: no logins, no user permissions, no audit trail, no backups beyond the JSON export, and no server.
- Data lives in one browser on one computer. Clearing browser data deletes it.
- No emails, WhatsApp messages or notifications are ever sent.
- The demo dates move with today's date, so the invoices always look current.
- Overpayments, credit notes and multiple currencies per invoice are not supported.
