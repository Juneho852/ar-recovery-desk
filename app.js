/*
 * AR Recovery Desk — functional sales prototype (demo only).
 * Plain JavaScript, no frameworks, no internet access, no AI model.
 * All customers, invoices and people are fictional.
 * Data is stored in this browser's localStorage.
 */
(function (global) {
  'use strict';

  /* =========================================================
   * 1. CONSTANTS
   * ======================================================= */
  var STORAGE_KEY = 'arRecoveryDesk.data.v1';
  var DATA_VERSION = 1;
  var HKD_PER_USD = 7.8; // fixed demo rate (HKD is pegged near 7.80)

  var DISPUTE_TYPES = {
    missing_pod: 'Missing proof of delivery',
    missing_po: 'Missing purchase order',
    incorrect_amount: 'Incorrect invoice amount',
    handling_charge: 'Handling charge dispute',
    approval_pending: 'Customer approval pending',
    other: 'Other dispute'
  };
  var DISPUTE_STATUSES = {
    open: 'Open – not started',
    in_review: 'Under internal review',
    awaiting_customer: 'Waiting for customer',
    resolved: 'Resolved'
  };
  var SCENARIOS = {
    friendly: 'Friendly payment reminder',
    overdue: 'Overdue payment reminder',
    approval_pending: 'Payment approval pending',
    missing_pod: 'Missing proof of delivery',
    invoice_dispute: 'Invoice dispute',
    broken_promise: 'Broken payment promise',
    partial_payment: 'Partial payment received',
    escalation: 'Escalation to finance manager'
  };
  var CHANNELS = { email: 'Email', phone: 'Phone call', whatsapp: 'WhatsApp message', meeting: 'Meeting / visit' };
  var OUTCOMES = {
    responded: 'Customer responded',
    no_response: 'No response',
    promise: 'Customer promised payment',
    dispute: 'Customer raised an issue'
  };
  var BUCKETS = [
    { key: 'current', label: 'Current (not yet due)' },
    { key: '1-30', label: '1–30 days overdue' },
    { key: '31-60', label: '31–60 days overdue' },
    { key: '61-90', label: '61–90 days overdue' },
    { key: '90+', label: 'More than 90 days overdue' }
  ];
  var RISK_FACTORS = [
    { key: 'daysOverdue', label: 'Days overdue' },
    { key: 'balance', label: 'Outstanding balance' },
    { key: 'brokenPromises', label: 'Broken payment promises' },
    { key: 'unanswered', label: 'Unanswered follow-ups' },
    { key: 'disputes', label: 'Active disputes' },
    { key: 'missingDocs', label: 'Missing documents' },
    { key: 'history', label: 'Historical payment behaviour' }
  ];
  var DEFAULT_SETTINGS = {
    companyName: 'Harbour Logistics Limited',
    companyAddress: 'Unit 1808, 18/F, Harbourfront Tower, 8 Container Port Road, Kwai Chung, Hong Kong',
    brNumber: '7xxxxxxx (fictional)',
    companyEmail: 'ar@harbourlogistics.example',
    companyPhone: '+852 2000 0000',
    senderName: 'Finance Manager',
    senderTitle: 'Accounts Receivable',
    currency: 'HKD',
    defaultTerms: 30,
    riskWeights: { daysOverdue: 35, balance: 15, brokenPromises: 20, unanswered: 10, disputes: 8, missingDocs: 5, history: 15 },
    riskThresholds: { medium: 30, high: 55, critical: 75 }
  };

  /* =========================================================
   * 2. SMALL HELPERS (dates, numbers, text)
   * ======================================================= */
  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
  var TODAY_OVERRIDE = null;
  function localToday() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function today() { return TODAY_OVERRIDE || localToday(); }
  function dayNum(s) { var p = s.split('-').map(Number); return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 864e5); }
  function fromDayNum(n) {
    var d = new Date(n * 864e5);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function addDays(s, n) { return fromDayNum(dayNum(s) + n); }
  function diffDays(a, b) { return dayNum(a) - dayNum(b); }
  function isDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(s) {
    if (!s) return '—';
    var p = s.split('-').map(Number);
    return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0];
  }
  function weekStart(s) { var n = dayNum(s); var dow = (new Date(n * 864e5).getUTCDay() + 6) % 7; return fromDayNum(n - dow); }
  function monthStart(s) { return s.slice(0, 8) + '01'; }
  function monthEnd(s) { var p = s.split('-').map(Number); return fromDayNum(Math.round(Date.UTC(p[0], p[1], 0) / 864e5)); }
  function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
  function sum(arr, fn) { var t = 0; for (var i = 0; i < arr.length; i++) t += fn ? fn(arr[i]) : arr[i]; return round2(t); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function fmtHKD(n) {
    return 'HKD ' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  /* Formats an HKD-equivalent figure in the invoice's own currency (imported invoices may be USD, CNY, etc.). */
  function fmtInv(r, hkd) {
    var cur = (r && r.currency) || 'HKD', fx = (r && r.fx) || 1;
    if (cur === 'HKD') return fmtHKD(hkd);
    var v = round2(hkd / fx);
    if (r && r.inv && r.inv.origOutstanding != null && !r.payments.length && Math.abs(hkd - r.outstanding) < 0.005) v = r.outstandingOrig;
    if (r && r.inv && r.inv.origAmount != null && Math.abs(hkd - r.amount) < 0.005) v = r.inv.origAmount;
    return cur + ' ' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function nowStamp() { return Date.now(); }

  /* =========================================================
   * 3. FICTIONAL DEMO DATA
   * ======================================================= */
  var OWNERS = ['Grace Wong', 'Daniel Cheung', 'Priscilla Ho', 'Marcus Leung'];
  var CUSTOMER_SEED = [
    ['Kowloon Bay Electronics Trading Ltd', 'Ms. Carmen Lau', 'AP Supervisor', 'large', 'good', 30, 'Kowloon Bay'],
    ['Tsuen Wan Garment Sourcing Co. Ltd', 'Mr. Kelvin Chan', 'Finance Manager', 'medium', 'average', 45, 'Tsuen Wan'],
    ['Pearl Delta Furniture Exports Ltd', 'Ms. Winnie Tsang', 'Accounts Officer', 'large', 'slow', 60, 'Kwun Tong'],
    ['Victoria Harbour Wine Importers Ltd', 'Mr. Edmund Yip', 'Financial Controller', 'medium', 'good', 30, 'Wong Chuk Hang'],
    ['Lantau Medical Supplies Ltd', 'Ms. Fiona Kwok', 'AP Executive', 'medium', 'chronic', 45, 'Tung Chung'],
    ['Sai Kung Seafood Distribution Ltd', 'Mr. Raymond Siu', 'Owner', 'small', 'average', 30, 'Sai Kung'],
    ['Kwai Chung Auto Parts Ltd', 'Ms. Agnes Mak', 'Accounts Payable Lead', 'medium', 'slow', 45, 'Kwai Chung'],
    ['Harbourfront Toys Manufacturing Ltd', 'Mr. Vincent Lo', 'Finance Director', 'large', 'average', 60, 'Hung Hom'],
    ['Mong Kok Mobile Accessories Ltd', 'Ms. Jessie Fung', 'Office Manager', 'small', 'chronic', 30, 'Mong Kok'],
    ['Cheung Sha Wan Textiles Ltd', 'Mr. Henry Ng', 'AP Supervisor', 'medium', 'good', 45, 'Cheung Sha Wan'],
    ['Tai Po Precision Components Ltd', 'Ms. Queenie Lam', 'Accountant', 'medium', 'average', 30, 'Tai Po'],
    ['Aberdeen Marine Equipment Ltd', 'Mr. Patrick Choi', 'Finance Manager', 'large', 'slow', 60, 'Aberdeen'],
    ['Shatin Bio Lab Supplies Ltd', 'Ms. Ivy Leung', 'Procurement & AP', 'small', 'good', 30, 'Sha Tin'],
    ['Yau Tong Paper Products Ltd', 'Mr. Simon Kwan', 'Accounts Officer', 'medium', 'average', 45, 'Yau Tong'],
    ['Tsim Sha Tsui Luxury Retail Group Ltd', 'Ms. Natalie Ho', 'Group Financial Controller', 'large', 'good', 60, 'Tsim Sha Tsui'],
    ['Wan Chai Printing & Packaging Ltd', 'Mr. Albert Yeung', 'Director', 'small', 'chronic', 30, 'Wan Chai'],
    ['Fanling Fresh Produce Ltd', 'Ms. Sandy Chow', 'Bookkeeper', 'small', 'average', 30, 'Fanling'],
    ['Sheung Wan Dried Goods Trading Co. Ltd', 'Mr. Gordon Tam', 'Owner', 'small', 'slow', 45, 'Sheung Wan'],
    ['Tuen Mun Building Materials Ltd', 'Ms. Rebecca Wu', 'AP Executive', 'large', 'average', 60, 'Tuen Mun'],
    ['Quarry Bay Office Solutions Ltd', 'Mr. Terence Ma', 'Finance Manager', 'medium', 'good', 30, 'Quarry Bay'],
    ['Chai Wan Cold Chain Foods Ltd', 'Ms. Eva Cheng', 'Senior Accountant', 'large', 'slow', 45, 'Chai Wan'],
    ['Kennedy Town Coffee Roasters Ltd', 'Mr. Oscar Lee', 'Operations & Finance', 'small', 'good', 30, 'Kennedy Town'],
    ['Discovery Bay Sports Gear Ltd', 'Ms. Michelle Poon', 'AP Officer', 'medium', 'average', 45, 'Discovery Bay'],
    ['Lok Ma Chau Cross-Border Trading Ltd', 'Mr. Benson Hui', 'General Manager', 'medium', 'chronic', 60, 'Lok Ma Chau'],
    ['Stonecutters Industrial Chemicals Ltd', 'Ms. Doris Kong', 'Financial Controller', 'large', 'good', 45, 'Tsing Yi']
  ];
  var SERVICES = [
    'Ocean freight FCL 1x40\'HQ Yantian to Rotterdam, incl. THC and documentation',
    'Ocean freight FCL 2x20\'GP Hong Kong to Los Angeles, incl. origin charges',
    'LCL consolidation Hong Kong to Singapore, 6.2 cbm',
    'Air freight HKG to FRA, 420 kg chargeable weight',
    'Air freight HKG to LAX, 1,150 kg chargeable weight',
    'Cross-border trucking Hong Kong to Shenzhen, 3 trips',
    'Warehouse storage and handling, Kwai Chung DC (monthly)',
    'Customs clearance, documentation and inspection fees',
    'Sea-air via Dubai to London, 2.8 tonnes',
    'Cold-chain trucking and reefer plug-in charges',
    'Pick, pack and local delivery – 38 orders',
    'Ocean freight FCL 1x40\' Hong Kong to Sydney, incl. DG surcharge'
  ];
  var METHODS = ['Bank transfer (CHATS)', 'FPS', 'Cheque', 'Telegraphic transfer'];

  function slug(name) { return name.toLowerCase().replace(/co\.|ltd|limited|&/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 22); }

  function generateDemoData(t) {
    t = t || today();
    var rnd = mulberry32(852026);
    var int = function (a, b) { return a + Math.floor(rnd() * (b - a + 1)); };
    var pick = function (arr) { return arr[Math.floor(rnd() * arr.length)]; };

    var customers = CUSTOMER_SEED.map(function (c, i) {
      return {
        id: 'C' + pad(i + 1, 3), name: c[0], contact: c[1], contactTitle: c[2], size: c[3], behaviour: c[4],
        terms: c[5], district: c[6], owner: OWNERS[i % OWNERS.length],
        email: 'accounts@' + slug(c[0]) + '.example',
        phone: '+852 ' + int(2100, 3999) + ' ' + pad(int(0, 9999), 4)
      };
    });

    // 100 invoice dates spread across the last ~6 months; 4 invoices per customer
    var owners = [];
    customers.forEach(function (c, i) { for (var k = 0; k < 4; k++) owners.push(i); });
    for (var s = owners.length - 1; s > 0; s--) { var r = Math.floor(rnd() * (s + 1)); var tmp = owners[s]; owners[s] = owners[r]; owners[r] = tmp; }

    var invoices = [];
    for (var j = 0; j < 100; j++) {
      var c = customers[owners[j]];
      var daysAgo = 2 + Math.round(j * 1.78) + int(0, 1);
      var invDate = addDays(t, -daysAgo);
      var range = c.size === 'large' ? [65000, 285000] : c.size === 'medium' ? [18000, 95000] : [3000, 26000];
      var amount = Math.round(int(range[0], range[1]) / 10) * 10;
      invoices.push({
        id: '', customerId: c.id, invoiceDate: invDate, dueDate: addDays(invDate, c.terms), terms: c.terms,
        amount: amount, description: pick(SERVICES),
        poNumber: 'PO-' + int(10000, 99999), shipmentRef: 'HBL-HL' + int(100000, 999999),
        reviewedDate: null, source: 'demo'
      });
    }
    invoices.sort(function (a, b) { return a.invoiceDate < b.invoiceDate ? -1 : a.invoiceDate > b.invoiceDate ? 1 : 0; });
    invoices.forEach(function (inv, k) { inv.id = 'HL-' + inv.invoiceDate.slice(2, 4) + inv.invoiceDate.slice(5, 7) + '-' + pad(k + 1, 4); });

    var payments = [], followups = [], promises = [], disputes = [];
    var seq = { pay: 0, fu: 0, pr: 0, d: 0 };
    function addPayment(inv, date, amount, ref) {
      payments.push({ id: 'PAY' + pad(++seq.pay, 4), invoiceId: inv.id, date: date, amount: round2(amount), method: pick(METHODS), reference: ref || 'REF' + int(100000, 999999) });
    }
    function addFollowup(inv, date, channel, scenario, outcome, note, by) {
      followups.push({ id: 'F' + pad(++seq.fu, 4), invoiceId: inv.id, date: date, channel: channel, scenario: scenario, outcome: outcome, note: note, by: by || custOf(inv).owner, ts: 0 });
    }
    function addPromise(inv, created, promised, amount, status, resolved, contact, note) {
      promises.push({ id: 'P' + pad(++seq.pr, 3), invoiceId: inv.id, createdDate: created, promisedDate: promised, amount: round2(amount), contact: contact || custOf(inv).contact, notes: note || '', status: status, resolvedDate: resolved || null, resolutionNote: '', ts: 0 });
    }
    function addDispute(inv, type, status, opened, resolved, amt, notes) {
      disputes.push({ id: 'D' + pad(++seq.d, 3), invoiceId: inv.id, type: type, status: status, openedDate: opened, resolvedDate: resolved || null, amountInDispute: round2(amt || 0), notes: notes, ts: 0 });
    }
    function custOf(inv) { return customers[Number(inv.customerId.slice(1)) - 1]; }

    // ---- 3a. base payment behaviour
    var B = { good: [-7, 8, 0.1], average: [-2, 38, 0.32], slow: [10, 65, 0.55], chronic: [30, 100, 0.7] };
    var paidDate = {};
    invoices.forEach(function (inv) {
      var b = B[custOf(inv).behaviour];
      if (rnd() < b[2]) return; // stays unpaid
      var pd = addDays(inv.dueDate, int(b[0], b[1]));
      if (diffDays(pd, inv.invoiceDate) < 3) pd = addDays(inv.invoiceDate, 3);
      if (diffDays(pd, t) <= -1) paidDate[inv.id] = pd;
    });

    var used = {};
    function od(inv) { return diffDays(t, inv.dueDate); }
    function pickFrom(list, n, test) {
      var out = [], seenCust = {};
      for (var pass = 0; pass < 2 && out.length < n; pass++) {
        for (var i = 0; i < list.length && out.length < n; i++) {
          var inv = list[i];
          if (used[inv.id] || !test(inv)) continue;
          if (pass === 0 && seenCust[inv.customerId]) continue;
          used[inv.id] = true; seenCust[inv.customerId] = true; out.push(inv);
        }
      }
      return out;
    }
    var unpaidOverdue = invoices.filter(function (i) { return !paidDate[i.id] && od(i) > 0; }).sort(function (a, b) { return od(b) - od(a); });
    var unpaidNotDue = invoices.filter(function (i) { return !paidDate[i.id] && od(i) <= 0; });
    var paidRecent = invoices.filter(function (i) { return paidDate[i.id] && diffDays(t, paidDate[i.id]) <= 50 && diffDays(paidDate[i.id], i.invoiceDate) > 14; });

    // ---- 3b. scripted real-world situations
    // Escalation: the oldest unpaid invoice
    pickFrom(unpaidOverdue, 1, function (i) { return od(i) > 90; }).forEach(function (inv) {
      addFollowup(inv, addDays(inv.dueDate, 7), 'email', 'friendly', 'responded', 'Customer said payment would be processed in the next run.');
      addFollowup(inv, addDays(inv.dueDate, 30), 'email', 'overdue', 'no_response', 'Overdue reminder sent. No reply.');
      addFollowup(inv, addDays(inv.dueDate, 52), 'phone', 'overdue', 'no_response', 'Called AP line twice, voicemail only.');
      addFollowup(inv, addDays(inv.dueDate, 75), 'email', 'overdue', 'no_response', 'Second written reminder. No reply.');
    });
    // Missing proof of delivery
    var podStatus = ['open', 'in_review', 'awaiting_customer'];
    pickFrom(unpaidOverdue, 3, function (i) { return od(i) >= 8 && od(i) <= 80; }).forEach(function (inv, k) {
      var opened = addDays(inv.dueDate, 3);
      addFollowup(inv, addDays(inv.dueDate, 2), 'email', 'friendly', 'dispute', 'Customer replied they cannot release payment without a signed POD.');
      var notes = [{ date: opened, text: 'Customer AP requires signed proof of delivery before approving payment.' }];
      if (k >= 1) notes.push({ date: addDays(opened, 2), text: 'Requested signed POD from trucking subcontractor.' });
      if (k === 2) notes.push({ date: addDays(opened, 5), text: 'POD received and emailed to customer. Waiting for confirmation.' });
      addDispute(inv, 'missing_pod', podStatus[k], opened, null, inv.amount, notes);
    });
    // Missing purchase order
    ['open', 'awaiting_customer'].forEach(function (st) {
      pickFrom(unpaidOverdue, 1, function (i) { return od(i) >= 5 && od(i) <= 70; }).forEach(function (inv) {
        var opened = addDays(inv.dueDate, 4);
        var notes = [{ date: opened, text: 'Customer system rejects invoices without a valid PO number. Original booking had no PO.' }];
        if (st === 'awaiting_customer') notes.push({ date: addDays(opened, 3), text: 'Asked customer procurement to raise PO retrospectively.' });
        inv.poNumber = '';
        addDispute(inv, 'missing_po', st, opened, null, inv.amount, notes);
      });
    });
    // Handling charge disputes
    ['open', 'in_review', 'awaiting_customer'].forEach(function (st) {
      pickFrom(unpaidOverdue, 1, function (i) { return od(i) >= 5 && od(i) <= 85; }).forEach(function (inv) {
        var opened = addDays(inv.dueDate, 2);
        var amt = Math.round(inv.amount * (0.08 + rnd() * 0.08) / 10) * 10;
        var notes = [{ date: opened, text: 'Customer disputes additional terminal handling and waiting time charges (' + fmtHKD(amt) + '). Rest of invoice is not disputed.' }];
        if (st !== 'open') notes.push({ date: addDays(opened, 4), text: 'Pulled warehouse gate-in records and signed quotation to support the charge.' });
        if (st === 'awaiting_customer') notes.push({ date: addDays(opened, 6), text: 'Evidence sent. Customer reviewing with their operations team.' });
        addDispute(inv, 'handling_charge', st, opened, null, amt, notes);
      });
    });
    // Incorrect invoice amount
    ['in_review', 'open'].forEach(function (st) {
      pickFrom(unpaidOverdue, 1, function (i) { return od(i) >= 3 && od(i) <= 60; }).forEach(function (inv) {
        var opened = addDays(inv.dueDate, 1);
        var amt = Math.round(inv.amount * 0.12 / 10) * 10;
        var notes = [{ date: opened, text: 'Customer says the quoted rate was lower than the invoiced rate. Difference about ' + fmtHKD(amt) + '.' }];
        if (st === 'in_review') notes.push({ date: addDays(opened, 2), text: 'Checking rate sheet and booking confirmation with sales team.' });
        addDispute(inv, 'incorrect_amount', st, opened, null, amt, notes);
      });
    });
    // Internal payment approval pending at customer
    pickFrom(unpaidOverdue, 3, function (i) { return od(i) >= 1 && od(i) <= 45; }).forEach(function (inv) {
      var opened = addDays(inv.dueDate, 1);
      addFollowup(inv, opened, 'email', 'friendly', 'responded', 'Customer confirmed invoice is correct but waiting for director approval.');
      addDispute(inv, 'approval_pending', 'awaiting_customer', opened, null, 0, [{ date: opened, text: 'Invoice accepted. Waiting for internal sign-off at customer before the next payment run.' }]);
    });
    // Other dispute
    pickFrom(unpaidOverdue, 1, function (i) { return od(i) >= 10 && od(i) <= 70; }).forEach(function (inv) {
      var opened = addDays(inv.dueDate, 5);
      addDispute(inv, 'other', 'open', opened, null, Math.round(inv.amount * 0.05 / 10) * 10, [{ date: opened, text: 'Customer says cargo arrived 4 days late and asks for a goodwill discount on storage.' }]);
    });
    // Broken promises (customer promised and missed the date)
    pickFrom(unpaidOverdue, 4, function (i) { return od(i) >= 22; }).forEach(function (inv, k) {
      var c1 = addDays(t, -Math.min(od(inv) - 3, 30));
      addFollowup(inv, c1, 'phone', 'overdue', 'promise', 'Customer promised to pay in full.');
      addPromise(inv, c1, addDays(c1, 7), inv.amount, 'broken', addDays(c1, 9), null, 'Promised full payment by transfer.');
      if (k < 2) {
        var c2 = addDays(c1, 10);
        addFollowup(inv, c2, 'phone', 'broken_promise', 'promise', 'Second promise given after first date was missed.');
        addPromise(inv, c2, addDays(c2, 5), inv.amount, 'broken', addDays(c2, 7), null, 'Customer blamed bank cut-off time.');
      }
      if (k === 2) {
        var c3 = addDays(t, -2);
        addFollowup(inv, c3, 'phone', 'broken_promise', 'promise', 'Customer apologised and gave a new date.');
        addPromise(inv, c3, addDays(t, 4), inv.amount, 'pending', null, null, 'New date after missed promise.');
      }
    });
    // Upcoming payment promises
    [1, 3, 5, 9, 13].forEach(function (off) {
      pickFrom(unpaidNotDue.concat(unpaidOverdue), 1, function (i) { return diffDays(t, i.invoiceDate) > 20; }).forEach(function (inv) {
        var c = addDays(t, -int(1, 5));
        addFollowup(inv, c, 'phone', od(inv) > 0 ? 'overdue' : 'friendly', 'promise', 'Customer committed to a payment date.');
        addPromise(inv, c, addDays(t, off), inv.amount, 'pending', null, null, 'Promised via phone call.');
      });
    });
    // Promise date has passed but not yet marked
    [2, 4].forEach(function (off) {
      pickFrom(unpaidOverdue, 1, function (i) { return od(i) >= 10; }).forEach(function (inv) {
        var c = addDays(t, -off - 6);
        addFollowup(inv, c, 'email', 'overdue', 'promise', 'Customer replied with a payment date.');
        addPromise(inv, c, addDays(t, -off), inv.amount, 'pending', null, null, 'Promised by email.');
      });
    });
    // Customers not responding
    pickFrom(unpaidOverdue, 4, function (i) { return od(i) >= 30; }).forEach(function (inv) {
      addFollowup(inv, addDays(inv.dueDate, 5), 'email', 'friendly', 'no_response', 'Reminder sent. No reply.');
      addFollowup(inv, addDays(inv.dueDate, 16), 'email', 'overdue', 'no_response', 'Overdue reminder sent. No reply.');
      addFollowup(inv, addDays(inv.dueDate, 27), 'phone', 'overdue', 'no_response', 'Called main line, contact unavailable.');
    });
    // Partial payments
    pickFrom(unpaidOverdue.concat(unpaidNotDue), 6, function (i) { return diffDays(t, i.invoiceDate) > 12; }).forEach(function (inv) {
      var share = 0.3 + rnd() * 0.3;
      var d = addDays(t, -int(2, Math.min(30, diffDays(t, inv.invoiceDate) - 5)));
      addPayment(inv, d, Math.round(inv.amount * share / 10) * 10, null);
      addFollowup(inv, addDays(d, -3), 'email', od(inv) > 0 ? 'overdue' : 'friendly', 'responded', 'Customer will pay in instalments.');
    });
    // Resolved disputes on invoices that were later paid
    var resolvedTypes = ['handling_charge', 'missing_pod', 'incorrect_amount'];
    pickFrom(paidRecent, 3, function () { return true; }).forEach(function (inv, k) {
      var pd = paidDate[inv.id];
      var opened = addDays(inv.dueDate, 1);
      if (diffDays(pd, opened) < 6) opened = addDays(pd, -8);
      if (diffDays(opened, inv.invoiceDate) < 1) opened = addDays(inv.invoiceDate, 1);
      var resolved = addDays(pd, -2);
      addDispute(inv, resolvedTypes[k], 'resolved', opened, resolved, Math.round(inv.amount * 0.1 / 10) * 10, [
        { date: opened, text: 'Issue raised by customer: ' + DISPUTE_TYPES[resolvedTypes[k]].toLowerCase() + '.' },
        { date: resolved, text: 'Resolved. Supporting documents accepted by customer.' }
      ]);
    });
    // Fulfilled promises
    pickFrom(paidRecent, 4, function () { return true; }).forEach(function (inv) {
      var pd = paidDate[inv.id];
      var c = addDays(pd, -9);
      if (diffDays(c, inv.invoiceDate) < 1) c = addDays(inv.invoiceDate, 1);
      addFollowup(inv, c, 'phone', 'overdue', 'promise', 'Customer promised payment.');
      addPromise(inv, c, addDays(pd, -int(0, 1)), inv.amount, 'fulfilled', pd, null, 'Promised by phone.');
    });

    // ---- 3c. full payments, then ordinary follow-up history
    invoices.forEach(function (inv) {
      if (paidDate[inv.id]) {
        addPayment(inv, paidDate[inv.id], inv.amount, null);
        var late = diffDays(paidDate[inv.id], inv.dueDate);
        if (late > 7 && !followups.some(function (f) { return f.invoiceId === inv.id; })) {
          addFollowup(inv, addDays(inv.dueDate, 5), 'email', 'friendly', 'responded', 'Customer acknowledged and scheduled payment.');
        }
      } else if (od(inv) > 4 && !followups.some(function (f) { return f.invoiceId === inv.id; })) {
        var n = Math.min(3, 1 + Math.floor(od(inv) / 25));
        for (var q = 0; q < n; q++) {
          var d = addDays(inv.dueDate, 4 + q * 18);
          if (diffDays(t, d) < 1) break;
          var answered = rnd() < 0.7;
          addFollowup(inv, d, q === 0 ? 'email' : pick(['email', 'phone']), q === 0 ? 'friendly' : 'overdue',
            answered ? 'responded' : 'no_response',
            answered ? pick(['Customer acknowledged and is checking with their AP team.', 'Customer said payment is in the next batch.', 'Contact asked for a copy of the invoice; resent.']) : 'No reply received.');
        }
      }
    });
    // Make the partially-paid flag consistent: partial payments must not exceed the invoice
    payments.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    followups.sort(function (a, b) { return a.date < b.date ? -1 : 1; });

    return {
      version: DATA_VERSION, seededOn: t,
      settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      customers: customers, invoices: invoices, payments: payments, followups: followups,
      promises: promises, disputes: disputes,
      counters: { pay: seq.pay, fu: seq.fu, pr: seq.pr, d: seq.d, c: customers.length }
    };
  }

  /* =========================================================
   * 4. CALCULATIONS — every figure comes from the data set
   * ======================================================= */
  function groupBy(arr, key) {
    var m = {};
    arr.forEach(function (x) { (m[x[key]] = m[x[key]] || []).push(x); });
    return m;
  }
  function byDate(field) { return function (a, b) { var x = a[field] || '', y = b[field] || ''; if (x !== y) return x < y ? -1 : 1; return (a.ts || 0) - (b.ts || 0); }; }

  function bucketOf(days, isPaid) {
    if (isPaid) return 'paid';
    if (days <= 0) return 'current';
    if (days <= 30) return '1-30';
    if (days <= 60) return '31-60';
    if (days <= 90) return '61-90';
    return '90+';
  }
  function categoryOf(score, th) {
    if (score >= th.critical) return 'Critical';
    if (score >= th.high) return 'High';
    if (score >= th.medium) return 'Medium';
    return 'Low';
  }

  function computeRisk(r, cust, settings) {
    var w = settings.riskWeights, factors = [];
    function add(key, frac, detail) {
      var pts = Math.round(clamp(frac, 0, 1) * (Number(w[key]) || 0));
      factors.push({ key: key, label: RISK_FACTORS.filter(function (f) { return f.key === key; })[0].label, points: pts, max: Number(w[key]) || 0, detail: detail });
    }
    if (r.isPaid) return { score: 0, category: 'Settled', factors: [] };
    var d = r.daysOverdue;
    add('daysOverdue', d <= 0 ? 0 : d <= 15 ? 0.2 : d <= 30 ? 0.4 : d <= 60 ? 0.62 : d <= 90 ? 0.83 : 1,
      d <= 0 ? 'Not yet due (due in ' + plural(-r.daysToDueNeg, 'day') + ')' : d + ' days past the due date');
    var o = r.outstanding;
    add('balance', o < 10000 ? 0.1 : o < 50000 ? 0.35 : o < 100000 ? 0.6 : o < 200000 ? 0.8 : 1,
      fmtHKD(o) + ' still outstanding');
    var otherBroken = cust.brokenPromises - r.brokenCount;
    add('brokenPromises', r.brokenCount * 0.5 + otherBroken * 0.2,
      r.brokenCount || otherBroken ? plural(r.brokenCount, 'broken promise') + ' on this invoice, ' + otherBroken + ' on other invoices of this customer' : 'No broken promises');
    add('unanswered', r.unanswered / 3,
      r.unanswered ? plural(r.unanswered, 'follow-up') + ' in a row with no reply' : 'Customer has replied to the latest follow-up (or none sent yet)');
    var dsp = r.activeDispute, frac = 0, txt = 'No active dispute';
    if (dsp && dsp.type !== 'missing_pod' && dsp.type !== 'missing_po') {
      frac = dsp.type === 'approval_pending' ? 0.4 : 1;
      txt = DISPUTE_TYPES[dsp.type] + ' – adds delay risk only. A dispute is not treated as bad faith.';
    }
    add('disputes', frac, txt);
    add('missingDocs', r.missingDocs.length ? 1 : 0, r.missingDocs.length ? 'Missing: ' + r.missingDocs.join(', ') + ' (payment usually waits for this)' : 'No missing documents');
    var h = cust.avgDelay, hf, ht;
    if (cust.paidCount === 0) { hf = 0.3; ht = 'No paid invoices yet, so history is unknown'; }
    else {
      hf = h <= 5 ? 0 : h <= 15 ? 0.3 : h <= 30 ? 0.6 : h <= 45 ? 0.8 : 1;
      ht = 'Pays on average ' + h + ' days late across ' + plural(cust.paidCount, 'paid invoice') + (cust.lateCount ? ' (' + cust.lateCount + ' paid more than 15 days late)' : '');
    }
    add('history', hf, ht);
    var score = clamp(sum(factors, function (f) { return f.points; }), 0, 100);
    return { score: Math.round(score), category: categoryOf(score, settings.riskThresholds), factors: factors };
  }

  /* The Demo Recovery Intelligence rules. Ordered from most specific to most general. */
  function recommend(r, cust) {
    var t = today(), reasons = [];
    function rec(key, title, detail, scenario, days, tone) {
      return { key: key, title: title, detail: detail, scenario: scenario, followUpDate: addDays(t, days), tone: tone || 'neutral', reasons: reasons };
    }
    if (r.isPaid) { reasons.push('Invoice is fully paid.'); return rec('none', 'No action needed', 'This invoice is fully settled. No follow-up is required.', null, 0, 'positive'); }
    var d = r.activeDispute;
    if (d) {
      reasons.push('Active issue: ' + DISPUTE_TYPES[d.type] + ' (' + DISPUTE_STATUSES[d.status].toLowerCase() + ').');
      reasons.push('Payment reminders are paused while the issue is open. Sending reminders now would damage the relationship and rarely speeds up payment.');
      if (d.type === 'missing_pod') {
        if (d.status === 'open') return rec('get_pod', 'Obtain the proof of delivery – do not send a payment reminder', 'Ask operations or the trucking subcontractor for the signed POD, then send it to ' + cust.contact + '. The customer will not approve payment without it.', 'missing_pod', 2, 'attention');
        if (d.status === 'in_review') return rec('chase_pod', 'Chase the POD internally, then send it to the customer', 'The POD is being retrieved. Follow up with operations today. Once received, send it using the "Missing proof of delivery" email.', 'missing_pod', 2, 'attention');
        return rec('confirm_pod', 'Ask the customer to confirm the POD and schedule payment', 'The POD has been sent. Politely ask the customer to confirm receipt and give a payment date.', 'missing_pod', 3, 'attention');
      }
      if (d.type === 'missing_po') {
        if (d.status === 'awaiting_customer') return rec('confirm_po', 'Wait for the purchase order, then reissue the invoice', 'The customer is raising a PO. Check back on the follow-up date and reissue the invoice with the PO number.', 'invoice_dispute', 4, 'attention');
        return rec('get_po', 'Request the purchase order number – do not send a payment reminder', 'The customer\'s system cannot pay without a PO. Ask procurement for the PO number and reissue the invoice.', 'invoice_dispute', 2, 'attention');
      }
      if (d.type === 'incorrect_amount') {
        if (d.status === 'awaiting_customer') return rec('amount_wait', 'Customer is reviewing the corrected amount', 'Give the customer time to review. Follow up gently on the follow-up date.', 'invoice_dispute', 4, 'attention');
        return rec('amount_check', 'Verify the invoice amount internally before contacting the customer', 'Check the rate sheet and booking confirmation. Either issue a credit note for the difference or send evidence that the amount is correct.', 'invoice_dispute', 3, 'attention');
      }
      if (d.type === 'handling_charge') {
        if (d.status === 'open') return rec('hc_evidence', 'Send evidence for the handling charges and ask for the undisputed amount', 'Share the signed quotation and gate-in records. Ask the customer to pay the undisputed ' + fmtHKD(round2(r.outstanding - d.amountInDispute)) + ' now.', 'invoice_dispute', 3, 'attention');
        if (d.status === 'in_review') return rec('hc_review', 'Finish the internal review of the handling charges', 'Confirm with operations whether the charges are valid, then reply to the customer with evidence or a credit note.', 'invoice_dispute', 2, 'attention');
        return rec('hc_wait', 'Customer is reviewing the evidence', 'Follow up politely and ask for the undisputed amount to be paid meanwhile.', 'invoice_dispute', 4, 'attention');
      }
      if (d.type === 'approval_pending') {
        return rec('approval', 'Confirm the approval stage and the next payment run date', 'The invoice is accepted but waiting for sign-off. A gentle check-in is appropriate; escalation is not.', 'approval_pending', 5, 'attention');
      }
      return rec('other_dispute', 'Review the dispute notes and call the customer', 'Understand the customer\'s concern before any payment reminder. Agree a resolution and record it on the Dispute Management page.', 'invoice_dispute', 3, 'attention');
    }
    var pp = r.pendingPromise;
    if (pp) {
      if (pp.promisedDate >= t) {
        reasons.push('Customer promised ' + fmtHKD(pp.amount) + ' by ' + fmtDate(pp.promisedDate) + '.');
        return rec('wait_promise', 'Wait for the promised payment – no reminder needed yet', 'Check the bank account on ' + fmtDate(pp.promisedDate) + '. If the money has not arrived the next working day, contact the customer.', null, diffDays(pp.promisedDate, t) + 1, 'neutral');
      }
      reasons.push('Promise date ' + fmtDate(pp.promisedDate) + ' has passed and the promise is still open.');
      return rec('check_promise', 'Check whether the promised payment arrived', 'Look for the payment in the bank account. If it arrived, record it and mark the promise fulfilled. If not, mark it broken and send the "Broken payment promise" email.', 'broken_promise', 1, 'alert');
    }
    if (r.unanswered) reasons.push(plural(r.unanswered, 'follow-up') + ' in a row without a reply.');
    if (r.brokenCount) reasons.push(plural(r.brokenCount, 'broken promise') + ' on this invoice.');
    if (r.daysOverdue > 0) reasons.push(r.daysOverdue + ' days overdue.');
    if (r.daysOverdue > 90 || r.brokenCount >= 2 || (r.unanswered >= 3 && r.daysOverdue > 45)) {
      return rec('escalate', 'Escalate to the customer\'s finance manager', 'Normal reminders have not worked. Write to a senior contact, propose a firm payment date and consider pausing new bookings until the account is settled.', 'escalation', 3, 'alert');
    }
    if (r.brokenCount >= 1) {
      return rec('broken', 'Follow up on the broken promise', 'Call the customer, refer to the missed date and ask for a new firm date. Send the "Broken payment promise" email as a written record.', 'broken_promise', 2, 'alert');
    }
    if (r.paid > 0) {
      reasons.push(fmtHKD(r.paid) + ' already received.');
      return rec('partial', 'Thank the customer and request the remaining balance', 'Acknowledge the part payment and ask for the remaining ' + fmtHKD(r.outstanding) + ' by a specific date.', 'partial_payment', 5, 'neutral');
    }
    if (r.unanswered >= 2) {
      return rec('change_channel', 'Change channel – call the customer instead of emailing', 'Emails are not being answered. Phone ' + cust.contact + ' on ' + cust.phone + ' and send the overdue reminder as a written follow-up.', 'overdue', 2, 'alert');
    }
    if (r.daysOverdue <= 0) {
      if (-r.daysToDueNeg <= 7) {
        reasons.push('Due in ' + plural(-r.daysToDueNeg, 'day') + '.');
        return rec('pre_due', 'Send a friendly reminder before the due date', 'A courteous reminder a few days before the due date helps the invoice get into the next payment run.', 'friendly', Math.max(1, -r.daysToDueNeg + 1), 'neutral');
      }
      reasons.push('Not due until ' + fmtDate(r.dueDate) + '.');
      return rec('monitor', 'No action yet – monitor until close to the due date', 'The invoice is not due. A friendly reminder will be suggested 7 days before ' + fmtDate(r.dueDate) + '.', null, Math.max(1, -r.daysToDueNeg - 7), 'neutral');
    }
    if (r.daysOverdue <= 15) return rec('friendly', 'Send a friendly payment reminder', 'The invoice is only recently overdue. A friendly reminder is usually enough.', 'friendly', 5, 'neutral');
    if (r.daysOverdue <= 45) return rec('overdue', 'Send an overdue payment reminder', 'Send a clear reminder with the balance and ask for a payment date.', 'overdue', 4, 'attention');
    return rec('call', 'Call the customer and send an overdue reminder', 'The invoice is well past due. Call to get a firm payment date, then confirm it in writing.', 'overdue', 3, 'alert');
  }

  function statusOf(r) {
    if (r.isPaid) return { label: 'Paid', tone: 'positive' };
    var d = r.activeDispute;
    if (d) {
      if (d.type === 'approval_pending') return { label: 'Approval pending', tone: 'attention' };
      if (d.type === 'missing_pod' || d.type === 'missing_po') return { label: 'Awaiting documents', tone: 'attention' };
      return { label: 'In dispute', tone: 'attention' };
    }
    if (r.pendingPromise) return r.pendingPromise.promisedDate >= today() ? { label: 'Promise to pay', tone: 'info' } : { label: 'Promise date passed', tone: 'alert' };
    if (r.brokenCount) return { label: 'Promise broken', tone: 'alert' };
    if (r.unanswered >= 2) return { label: 'No response', tone: 'alert' };
    if (r.recommendation.key === 'escalate') return { label: 'Escalation needed', tone: 'alert' };
    if (r.paid > 0) return { label: 'Partially paid', tone: 'info' };
    if (r.daysOverdue <= 0) return { label: 'Not yet due', tone: 'neutral' };
    if (r.unanswered >= 2) return { label: 'No response', tone: 'alert' };
    if (r.followups.length) return { label: 'In follow-up', tone: 'neutral' };
    return { label: 'Not contacted', tone: 'neutral' };
  }

  function buildContext(s) {
    var t = today();
    var pays = groupBy(s.payments, 'invoiceId'), fus = groupBy(s.followups, 'invoiceId'),
      prs = groupBy(s.promises, 'invoiceId'), dss = groupBy(s.disputes, 'invoiceId');
    var custById = {};
    s.customers.forEach(function (c) { custById[c.id] = c; });
    var rows = s.invoices.map(function (inv) {
      var p = (pays[inv.id] || []).slice().sort(byDate('date'));
      var f = (fus[inv.id] || []).slice().sort(byDate('date'));
      var pr = (prs[inv.id] || []).slice().sort(byDate('createdDate'));
      var ds = (dss[inv.id] || []).slice().sort(byDate('openedDate'));
      var paid = round2(sum(p, function (x) { return x.amount; }) + (Number(inv.priorSettled) || 0));
      var outstanding = round2(Math.max(0, inv.amount - paid));
      var isPaid = outstanding <= 0.004;
      var daysOverdue = isPaid ? 0 : Math.max(0, diffDays(t, inv.dueDate));
      var active = null;
      for (var i = ds.length - 1; i >= 0; i--) { if (ds[i].status !== 'resolved') { active = ds[i]; break; } }
      var pending = null;
      for (var k = pr.length - 1; k >= 0; k--) { if (pr[k].status === 'pending') { pending = pr[k]; break; } }
      var unanswered = 0;
      for (var u = f.length - 1; u >= 0; u--) { if (f[u].outcome === 'no_response') unanswered++; else break; }
      var missing = [];
      if (!isPaid && active && active.type === 'missing_pod') missing.push('Proof of delivery (POD)');
      if (!isPaid && active && active.type === 'missing_po') missing.push('Purchase order (PO)');
      return {
        inv: inv, id: inv.id, customerId: inv.customerId, customer: custById[inv.customerId] || { name: 'Unknown customer', contact: '', owner: '—' },
        invoiceDate: inv.invoiceDate, dueDate: inv.dueDate, amount: inv.amount,
        payments: p, followups: f, promises: pr, disputes: ds,
        paid: paid, outstanding: outstanding, isPaid: isPaid,
        paidDate: isPaid && p.length ? p[p.length - 1].date : null,
        daysOverdue: daysOverdue, daysToDueNeg: Math.min(0, diffDays(t, inv.dueDate)),
        bucket: bucketOf(daysOverdue, isPaid),
        activeDispute: isPaid ? null : active, pendingPromise: isPaid ? null : pending,
        brokenCount: pr.filter(function (x) { return x.status === 'broken'; }).length,
        unanswered: isPaid ? 0 : unanswered, missingDocs: missing,
        lastFollowup: f.length ? f[f.length - 1] : null,
        currency: inv.currency || 'HKD', fx: Number(inv.fxRate) || 1,
        priorSettled: Number(inv.priorSettled) || 0
      };
    });
    rows.forEach(function (r) {
      // Figures in the invoice's own currency. Imported balances are shown exactly as in the source report until a new payment is recorded.
      r.amountOrig = r.inv.origAmount != null ? r.inv.origAmount : round2(r.amount / r.fx);
      r.outstandingOrig = (r.inv.origOutstanding != null && !r.payments.length) ? (r.isPaid ? 0 : r.inv.origOutstanding) : round2(r.outstanding / r.fx);
    });
    var rowsByCust = groupBy(rows, 'customerId');
    var custRows = s.customers.map(function (c) {
      var list = rowsByCust[c.id] || [];
      var paidList = list.filter(function (r) { return r.isPaid && r.paidDate; });
      var delays = paidList.map(function (r) { return Math.max(0, diffDays(r.paidDate, r.dueDate)); });
      var open = list.filter(function (r) { return !r.isPaid; });
      var overdue = open.filter(function (r) { return r.daysOverdue > 0; });
      return {
        c: c, id: c.id, name: c.name, invoices: list,
        outstanding: sum(open, function (r) { return r.outstanding; }),
        overdue: sum(overdue, function (r) { return r.outstanding; }),
        overdueCount: overdue.length, openCount: open.length,
        paidCount: paidList.length,
        avgDelay: delays.length ? Math.round(sum(delays) / delays.length) : 0,
        lateCount: delays.filter(function (x) { return x > 15; }).length,
        brokenPromises: sum(list, function (r) { return r.brokenCount; }),
        activeDisputes: list.filter(function (r) { return r.activeDispute; }).length
      };
    });
    var custMap = {};
    custRows.forEach(function (cr) { custMap[cr.id] = cr; });
    rows.forEach(function (r) {
      var cr = custMap[r.customerId] || { brokenPromises: r.brokenCount, avgDelay: 0, paidCount: 0, lateCount: 0 };
      r.risk = computeRisk(r, cr, s.settings);
      r.recommendation = recommend(r, r.customer);
      r.status = statusOf(r);
    });
    custRows.forEach(function (cr) {
      var open = cr.invoices.filter(function (r) { return !r.isPaid; });
      var top = open.reduce(function (m, r) { return r.risk.score > m ? r.risk.score : m; }, 0);
      cr.riskScore = top;
      cr.riskLevel = open.length ? categoryOf(top, s.settings.riskThresholds) : 'Low';
    });
    var invMap = {};
    rows.forEach(function (r) { invMap[r.id] = r; });
    return { today: t, rows: rows, inv: invMap, customers: custRows, cust: custMap };
  }

  /* Overdue balance as at a given date (uses invoice dates, due dates and payment dates). */
  function overdueAsAt(s, date) {
    var pays = groupBy(s.payments, 'invoiceId');
    var total = 0;
    s.invoices.forEach(function (inv) {
      if (inv.invoiceDate > date || inv.dueDate >= date) return;
      var paidBefore = sum((pays[inv.id] || []).filter(function (p) { return p.date < date; }), function (p) { return p.amount; });
      total += Math.max(0, inv.amount - paidBefore - (Number(inv.priorSettled) || 0));
    });
    return round2(total);
  }

  function periodStats(s, ctx, from, to) {
    var inRange = function (d) { return d && d >= from && d <= to; };
    var paysIn = s.payments.filter(function (p) { return inRange(p.date); });
    var recovered = ctx.rows.filter(function (r) { return r.isPaid && inRange(r.paidDate) && r.daysOverdue === 0 && r.paidDate > r.dueDate; });
    var settled = ctx.rows.filter(function (r) { return r.isPaid && inRange(r.paidDate); });
    var endDate = to > ctx.today ? ctx.today : to;
    return {
      from: from, to: to,
      openingOverdue: overdueAsAt(s, from),
      cashReceived: sum(paysIn, function (p) { return p.amount; }),
      paymentCount: paysIn.length,
      closingOverdue: endDate === ctx.today ? sum(ctx.rows.filter(function (r) { return !r.isPaid && r.daysOverdue > 0; }), function (r) { return r.outstanding; }) : overdueAsAt(s, addDays(endDate, 1)),
      closingDate: endDate,
      invoicesRecovered: recovered.length,
      invoicesSettled: settled.length,
      disputesResolved: s.disputes.filter(function (d) { return d.status === 'resolved' && inRange(d.resolvedDate); }).length,
      promisesFulfilled: s.promises.filter(function (p) { return p.status === 'fulfilled' && inRange(p.resolvedDate); }).length,
      promisesBroken: s.promises.filter(function (p) { return p.status === 'broken' && inRange(p.resolvedDate); }).length,
      promisesMade: s.promises.filter(function (p) { return inRange(p.createdDate); }),
      followups: s.followups.filter(function (f) { return inRange(f.date); }),
      payments: paysIn
    };
  }

  /* =========================================================
   * 5. EMAIL TEMPLATES (rule-based, editable, never sent)
   * ======================================================= */
  function generateEmail(scenario, r, settings) {
    var F = function (v) { return fmtInv(r, v); };
    var c = r.customer, inv = r.inv, t = today();
    var greet = 'Dear ' + (c.contact || 'Accounts Payable Team') + ',';
    var sign = '\n\nKind regards,\n\n' + settings.senderName + '\n' + settings.senderTitle + '\n' + settings.companyName + '\n' + settings.companyPhone + ' | ' + settings.companyEmail;
    var block = '\n\n  Invoice number:  ' + inv.id +
      '\n  Invoice date:    ' + fmtDate(inv.invoiceDate) +
      '\n  Due date:        ' + fmtDate(inv.dueDate) +
      '\n  Service:         ' + inv.description +
      (inv.shipmentRef ? '\n  Shipment ref:    ' + inv.shipmentRef : '') +
      (inv.poNumber ? '\n  Your PO:         ' + inv.poNumber : '') +
      '\n  Invoice amount:  ' + F(inv.amount) +
      (r.paid > 0 ? '\n  Received so far: ' + F(r.paid) : '') +
      '\n  Balance due:     ' + F(r.outstanding);
    // Only facts recorded in the data are mentioned. Nothing is invented.
    var brokenP = r.promises.filter(function (p) { return p.status === 'broken'; }).pop();
    var latePending = r.pendingPromise && r.pendingPromise.promisedDate < t ? r.pendingPromise : null;
    var missedP = latePending || brokenP || null;
    var d = r.activeDispute;
    var contacted = r.followups.length;
    var reply = addDays(t, 5);
    var dueText = r.daysOverdue > 0 ? 'was due for payment on ' + fmtDate(inv.dueDate) : 'falls due on ' + fmtDate(inv.dueDate);
    var subj, body;
    switch (scenario) {
      case 'friendly':
        subj = 'Friendly reminder: invoice ' + inv.id + (r.daysOverdue > 0 ? ' was due on ' : ' is due on ') + fmtDate(inv.dueDate);
        body = greet + '\n\nI hope you are well. This is a friendly reminder that the invoice below ' + dueText + '.' + block +
          '\n\nIf payment has already been arranged, thank you, and please ignore this message. If you need a copy of the invoice or any shipping documents, just let me know and I will send them straight away.';
        break;
      case 'overdue':
        if (r.daysOverdue > 0) {
          subj = 'Overdue payment: invoice ' + inv.id + ' – ' + plural(r.daysOverdue, 'day') + ' past due';
          body = greet + '\n\nOur records show that the invoice below is now ' + plural(r.daysOverdue, 'day') + ' past its due date and ' + (r.paid > 0 ? 'a balance of ' + F(r.outstanding) + ' remains outstanding.' : 'remains unpaid.');
        } else {
          subj = 'Payment reminder: invoice ' + inv.id + ' due on ' + fmtDate(inv.dueDate);
          body = greet + '\n\nThis is a reminder that the invoice below falls due on ' + fmtDate(inv.dueDate) + '. It is not yet overdue.';
        }
        body += block + '\n\nCould you please arrange payment, or let me know the expected payment date, by ' + fmtDate(reply) + '? If there is any issue with the invoice or supporting documents that is holding up payment, please tell me so that we can resolve it quickly.' +
          '\n\nPayment can be made by bank transfer (CHATS) or FPS to the account shown on the invoice.';
        break;
      case 'approval_pending':
        subj = 'Invoice ' + inv.id + ' – checking on payment approval';
        body = greet + '\n\n' + (d && d.type === 'approval_pending'
          ? 'Thank you for confirming that invoice ' + inv.id + ' is in order and is going through your internal approval process.'
          : 'I am writing to check whether the invoice below has been approved for payment on your side.') + block +
          '\n\nCould you let me know which stage the approval has reached and which payment run it is expected to be included in? If anything further is needed from our side to help the approval, such as copies of the bill of lading or delivery records, I will be happy to provide it.';
        break;
      case 'missing_pod':
        var podIssue = d && d.type === 'missing_pod';
        var sent = podIssue && d.status === 'awaiting_customer';
        subj = 'Proof of delivery for invoice ' + inv.id + (inv.shipmentRef ? ' (' + inv.shipmentRef + ')' : '');
        if (sent) body = greet + '\n\nFurther to our earlier message, please find attached the signed proof of delivery (POD) for the shipment covered by the invoice below. [Attach POD before sending]' + block + '\n\nCould you please confirm that the POD meets your requirements and let me know the expected payment date?';
        else if (podIssue) body = greet + '\n\nThank you for letting us know that a signed proof of delivery (POD) is needed before the invoice below can be approved. We are retrieving the signed POD from our delivery team and will send it to you by ' + fmtDate(addDays(t, 2)) + '.' + block + '\n\nIf any other documents are required for approval, please let me know now so that we can send everything together.';
        else body = greet + '\n\nTo help with processing the invoice below, please find attached the signed proof of delivery (POD) for this shipment. [Attach POD before sending]' + block + '\n\nIf any other documents are needed for approval, please let me know and I will send them straight away.';
        break;
      case 'invoice_dispute':
        var type = d ? d.type : null;
        subj = 'Invoice ' + inv.id + ' – ' + (type === 'missing_po' ? 'purchase order reference' : type === 'handling_charge' ? 'handling charges query' : type === 'incorrect_amount' ? 'invoice amount query' : type ? 'your query' : 'any questions on this invoice');
        var mid;
        if (type === 'missing_po') mid = 'We understand that your system requires a purchase order (PO) number before the invoice can be processed. Could you please share the PO number for this shipment? We will then reissue the invoice with the PO reference.';
        else if (type === 'handling_charge') mid = 'Thank you for raising your concern about the additional handling charges' + (d.amountInDispute ? ' of ' + F(d.amountInDispute) : '') + '. We have reviewed the signed quotation and the terminal and warehouse records for this shipment, and we are sharing them for your review. [Attach supporting documents]' +
          (d.amountInDispute && r.outstanding > d.amountInDispute ? '\n\nWhile this part is being reviewed, would you be able to release the undisputed balance of ' + F(round2(r.outstanding - d.amountInDispute)) + '?' : '');
        else if (type === 'incorrect_amount') mid = 'Thank you for letting us know that the invoiced amount does not match your expectation. We are checking the rate confirmation and booking details now and will come back to you with either supporting evidence or a corrected invoice / credit note.';
        else if (type) mid = 'Thank you for sharing your concern about this invoice. We take it seriously and would like to understand the details so that we can agree a fair resolution. Could we arrange a short call this week?';
        else mid = 'I wanted to check whether there is any question about the invoice below that may be holding up payment. If so, please share the details and I will look into it straight away.';
        body = greet + '\n\n' + mid + block + '\n\nPlease let me know if you need anything else from us.' + (type ? ' We appreciate your patience while we resolve this together.' : '');
        break;
      case 'broken_promise':
        if (missedP) {
          subj = 'Invoice ' + inv.id + ' – payment promised for ' + fmtDate(missedP.promisedDate) + ' not yet received';
          body = greet + '\n\nThank you for your earlier confirmation that ' + F(missedP.amount) + ' would be paid by ' + fmtDate(missedP.promisedDate) + '. As of today we have not yet received this payment.';
        } else {
          subj = 'Invoice ' + inv.id + ' – request for a payment date';
          body = greet + '\n\nWe have not yet received payment for the invoice below, and we do not have a payment date on record.';
        }
        body += block + '\n\nCould you please check with your team and confirm a firm payment date by ' + fmtDate(addDays(t, 2)) + '? If the payment has already been made, please send us the remittance advice so that we can trace it.';
        break;
      case 'partial_payment':
        var last = r.payments[r.payments.length - 1];
        if (last) {
          subj = 'Thank you for your payment – remaining balance on invoice ' + inv.id;
          body = greet + '\n\nThank you for your payment of ' + F(last.amount) + ' received on ' + fmtDate(last.date) + ' towards the invoice below.' + block +
            '\n\nCould you please let me know when the remaining balance of ' + F(r.outstanding) + ' will be paid? If it helps, we are happy to discuss a short payment schedule.';
        } else if (r.paid > 0) {
          subj = 'Remaining balance on invoice ' + inv.id;
          body = greet + '\n\nOur records show that ' + F(r.paid) + ' has been received towards the invoice below and ' + F(r.outstanding) + ' remains outstanding.' + block +
            '\n\nCould you please let me know when the remaining balance will be paid? If it helps, we are happy to discuss a short payment schedule.';
        } else {
          subj = 'Invoice ' + inv.id + ' – option to pay in instalments';
          body = greet + '\n\nWe have not yet received any payment towards the invoice below.' + block +
            '\n\nIf paying the full amount at once is difficult, we are happy to discuss a short instalment plan. Could you let me know what would work for you?';
        }
        break;
      case 'escalation':
        subj = 'Overdue account – request for your assistance (invoice ' + inv.id + ')';
        body = 'Dear Finance Manager,\n\nI am writing to ask for your help with the ' + (r.daysOverdue > 0 ? 'overdue ' : '') + 'balance on the ' + c.name + ' account. ' +
          (contacted >= 2 ? 'Despite ' + plural(contacted, 'previous follow-up') + ' with ' + (c.contact || 'your team') + ', the invoice below ' : 'The invoice below ') +
          (r.daysOverdue > 0 ? 'remains unpaid ' + plural(r.daysOverdue, 'day') + ' after its due date.' : 'falls due on ' + fmtDate(inv.dueDate) + '.') + block +
          (r.brokenCount ? '\n\n' + plural(r.brokenCount, 'payment promise has', 'payment promises have') + ' been missed on this invoice.' : '') +
          '\n\nWe value our relationship with ' + c.name + ' and would like to resolve this without disruption. Could you please confirm a payment date by ' + fmtDate(addDays(t, 3)) + '? If we cannot agree a date, we may need to place new bookings on hold until the account is brought up to date.' +
          '\n\nIf there is any issue with the invoice that we are not aware of, please tell me and I will look into it personally.';
        break;
      default:
        subj = 'Invoice ' + inv.id; body = greet + block;
    }
    return { subject: subj, body: body + sign };
  }

  /* =========================================================
   * 6. CSV
   * ======================================================= */
  function parseCSV(text, delim) {
    delim = delim || ',';
    var rows = [], row = [], field = '', q = false, i = 0;
    text = String(text).replace(/^﻿/, '');
    while (i < text.length) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = ''; rows.push(row); row = [];
      } else field += ch;
      i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }
  function toCSV(rows) {
    return rows.map(function (r) {
      return r.map(function (v) {
        v = v == null ? '' : String(v);
        if (/^[=+\-@]/.test(v) && isNaN(Number(v))) v = "'" + v; // avoid spreadsheet formula injection
        return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    }).join('\r\n');
  }
  var CSV_REQUIRED = ['invoice_id', 'customer_name', 'invoice_date', 'amount'];
  var CSV_OPTIONAL = ['due_date', 'payment_terms', 'amount_paid', 'description', 'po_number'];

  /* Validates rows of an invoice CSV. Returns { valid:[], errors:[], duplicates:[], newCustomers:[] } */
  function validateInvoiceCSV(text, s) {
    var out = { valid: [], errors: [], duplicates: [], newCustomers: [], fatal: null };
    var rows = parseCSV(text);
    if (!rows.length) { out.fatal = 'The file is empty.'; return out; }
    var head = rows[0].map(function (h) { return h.trim().toLowerCase().replace(/\s+/g, '_'); });
    var missing = CSV_REQUIRED.filter(function (h) { return head.indexOf(h) < 0; });
    if (missing.length) { out.fatal = 'The file is missing required column(s): ' + missing.join(', ') + '. Required columns are: ' + CSV_REQUIRED.join(', ') + '.'; return out; }
    if (rows.length < 2) { out.fatal = 'The file has a header row but no invoices.'; return out; }
    var existing = {}; s.invoices.forEach(function (i) { existing[i.id.toLowerCase()] = true; });
    var custByName = {}; s.customers.forEach(function (c) { custByName[c.name.trim().toLowerCase()] = c; });
    var seen = {}, newCust = {};
    for (var n = 1; n < rows.length; n++) {
      var rec = {}; head.forEach(function (h, k) { rec[h] = (rows[n][k] || '').trim(); });
      var errs = [], line = n + 1;
      var id = rec.invoice_id;
      if (!id) errs.push('invoice_id is empty');
      else if (!/^[A-Za-z0-9\-_/]{2,30}$/.test(id)) errs.push('invoice_id "' + id + '" may only contain letters, numbers, - _ / (max 30)');
      else if (seen[id.toLowerCase()]) errs.push('invoice_id "' + id + '" appears twice in this file');
      if (!rec.customer_name) errs.push('customer_name is empty');
      else if (rec.customer_name.length > 80) errs.push('customer_name is too long');
      if (!isDateStr(rec.invoice_date)) errs.push('invoice_date must be a real date written as YYYY-MM-DD');
      var amount = Number(String(rec.amount).replace(/,/g, ''));
      if (!rec.amount || !isFinite(amount) || amount <= 0) errs.push('amount must be a number greater than 0');
      else if (amount > 100000000) errs.push('amount is unrealistically large');
      var paid = rec.amount_paid ? Number(String(rec.amount_paid).replace(/,/g, '')) : 0;
      if (!isFinite(paid) || paid < 0) errs.push('amount_paid must be 0 or a positive number');
      else if (isFinite(amount) && paid > amount) errs.push('amount_paid cannot be more than amount');
      var terms = rec.payment_terms ? Number(rec.payment_terms) : null;
      if (rec.payment_terms && (!isFinite(terms) || terms < 0 || terms > 365 || Math.round(terms) !== terms)) errs.push('payment_terms must be a whole number of days (e.g. 30)');
      var due = rec.due_date;
      if (due && !isDateStr(due)) errs.push('due_date must be a real date written as YYYY-MM-DD');
      if (!due && isDateStr(rec.invoice_date)) { terms = terms != null ? terms : Number(s.settings.defaultTerms) || 30; due = addDays(rec.invoice_date, terms); }
      if (isDateStr(due) && isDateStr(rec.invoice_date) && due < rec.invoice_date) errs.push('due_date is before invoice_date');
      if (isDateStr(rec.invoice_date) && rec.invoice_date > today()) errs.push('invoice_date is in the future');
      if (errs.length) { out.errors.push({ line: line, id: id || '(blank)', messages: errs }); continue; }
      seen[id.toLowerCase()] = true;
      var item = {
        id: id, customerName: rec.customer_name, invoiceDate: rec.invoice_date, dueDate: due,
        terms: terms != null ? terms : diffDays(due, rec.invoice_date), amount: round2(amount), paid: round2(paid),
        description: rec.description || 'Imported invoice', poNumber: rec.po_number || ''
      };
      if (existing[id.toLowerCase()]) out.duplicates.push(item); else out.valid.push(item);
      var key = rec.customer_name.trim().toLowerCase();
      if (!custByName[key] && !newCust[key]) { newCust[key] = true; out.newCustomers.push(rec.customer_name.trim()); }
    }
    return out;
  }

  function applyInvoiceImport(s, result, replaceDuplicates) {
    var custByName = {}; s.customers.forEach(function (c) { custByName[c.name.trim().toLowerCase()] = c; });
    var items = result.valid.concat(replaceDuplicates ? result.duplicates : []);
    var added = 0, replaced = 0;
    items.forEach(function (it) {
      var key = it.customerName.trim().toLowerCase();
      var cust = custByName[key];
      if (!cust) {
        s.counters.c = (s.counters.c || s.customers.length) + 1;
        cust = { id: 'C' + pad(s.counters.c, 3), name: it.customerName.trim(), contact: 'Accounts Payable Team', contactTitle: '', size: 'medium', behaviour: 'average', terms: it.terms, district: '', owner: OWNERS[s.counters.c % OWNERS.length], email: '', phone: '' };
        s.customers.push(cust); custByName[key] = cust;
      }
      var idx = -1;
      s.invoices.forEach(function (x, k) { if (x.id.toLowerCase() === it.id.toLowerCase()) idx = k; });
      var inv = { id: idx >= 0 ? s.invoices[idx].id : it.id, customerId: cust.id, invoiceDate: it.invoiceDate, dueDate: it.dueDate, terms: it.terms, amount: it.amount, description: it.description, poNumber: it.poNumber, shipmentRef: '', reviewedDate: null, source: 'import' };
      if (idx >= 0) {
        var oldId = s.invoices[idx].id;
        s.invoices[idx] = inv; replaced++;
        // replacing an invoice resets its payment position to what the file says
        s.payments = s.payments.filter(function (p) { return p.invoiceId !== oldId; });
      } else { s.invoices.push(inv); added++; }
      // Amount already paid before the import is kept as an opening position, never as cash received in the app.
      if (it.paid > 0) { inv.priorSettled = it.paid; inv.origAmount = it.amount; inv.origOutstanding = round2(it.amount - it.paid); inv.currency = 'HKD'; inv.fxRate = 1; }
    });
    return { added: added, replaced: replaced };
  }

  function invoicesCSV(ctx, rows) {
    var out = [['invoice_id', 'customer_name', 'invoice_date', 'due_date', 'payment_terms', 'amount', 'amount_paid', 'outstanding', 'days_overdue', 'ageing', 'risk_score', 'risk_category', 'recovery_status', 'recommended_action', 'description', 'po_number', 'currency']];
    rows.forEach(function (r) {
      out.push([r.id, r.customer.name, r.invoiceDate, r.dueDate, r.inv.terms, r.amount.toFixed(2), r.paid.toFixed(2), r.outstanding.toFixed(2), r.daysOverdue, r.bucket, r.risk.score, r.risk.category, r.status.label, r.recommendation.title, r.inv.description, r.inv.poNumber, 'HKD']);
    });
    return toCSV(out);
  }

  /* Exposed for the user interface (and for automated checks). */
  var Core = {
    STORAGE_KEY: STORAGE_KEY, DATA_VERSION: DATA_VERSION, HKD_PER_USD: HKD_PER_USD,
    DISPUTE_TYPES: DISPUTE_TYPES, DISPUTE_STATUSES: DISPUTE_STATUSES, SCENARIOS: SCENARIOS, CHANNELS: CHANNELS, OUTCOMES: OUTCOMES,
    BUCKETS: BUCKETS, RISK_FACTORS: RISK_FACTORS, DEFAULT_SETTINGS: DEFAULT_SETTINGS, OWNERS: OWNERS, METHODS: METHODS,
    pad: pad, fmtInv: fmtInv, today: today, setToday: function (d) { TODAY_OVERRIDE = d; }, addDays: addDays, diffDays: diffDays, isDateStr: isDateStr,
    fmtDate: fmtDate, weekStart: weekStart, monthStart: monthStart, monthEnd: monthEnd, round2: round2, sum: sum, esc: esc, plural: plural, fmtHKD: fmtHKD,
    generateDemoData: generateDemoData, buildContext: buildContext, computeRisk: computeRisk, recommend: recommend, overdueAsAt: overdueAsAt,
    periodStats: periodStats, generateEmail: generateEmail, parseCSV: parseCSV, toCSV: toCSV, validateInvoiceCSV: validateInvoiceCSV,
    applyInvoiceImport: applyInvoiceImport, invoicesCSV: invoicesCSV, categoryOf: categoryOf, byDate: byDate, nowStamp: nowStamp
  };
  global.ARCore = Core;
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
/*
 * AR Recovery Desk — Data Import engine (runs entirely in this browser).
 * Reads a CSV export, maps its columns, checks every record, and prepares
 * an import plan with a reconciliation. Nothing is sent anywhere.
 */
(function (global) {
  'use strict';
  var C = global.ARCore;
  var round2 = C.round2, pad = C.pad;

  /* ---------- Reference data ---------- */
  // HKD per 1 unit of each currency. Indicative demo rates only: the user can edit them before importing.
  var FX_DEFAULT = {
    HKD: 1, USD: 7.8, CNY: 1.08, EUR: 8.45, GBP: 9.85, SGD: 5.8, JPY: 0.052, AUD: 5.1, CAD: 5.65, NZD: 4.65,
    CHF: 8.85, TWD: 0.24, MOP: 0.97, MYR: 1.75, THB: 0.22, KRW: 0.0056, INR: 0.093, PHP: 0.135, IDR: 0.00049, VND: 0.0003, AED: 2.12
  };
  var CURRENCY_ALIASES = {
    'HK$': 'HKD', 'HK': 'HKD', 'US$': 'USD', 'US': 'USD', 'RMB': 'CNY', 'CNH': 'CNY', 'NT$': 'TWD', 'NTD': 'TWD', 'S$': 'SGD',
    'A$': 'AUD', 'C$': 'CAD', '£': 'GBP', '€': 'EUR', 'MOP$': 'MOP', 'RM': 'MYR', '円': 'JPY', '元': 'CNY', '港幣': 'HKD', '港元': 'HKD'
  };
  var SOURCES = {
    xero: { label: 'Xero', report: 'Aged Receivables Detail', steps: ['In Xero, open Accounting → Reports.', 'Open "Aged Receivables Detail" (not the Summary).', 'Pick the "as at" date you want, ageing by due date.', 'Click Export → "Excel" or "Google Sheet", then save it as CSV (see help below).'] },
    quickbooks: { label: 'QuickBooks', report: 'A/R Aging Detail', steps: ['In QuickBooks Online, open Reports.', 'Search for "A/R Aging Detail" (Accounts receivable ageing detail).', 'Set the report date, then Run report.', 'Click Export → "Export to Excel", then save it as CSV. Or use Export to CSV if offered.'] },
    excel: { label: 'Excel / CSV', report: 'your own invoice list', steps: ['Download the AR Recovery Desk CSV template below, or use your own spreadsheet.', 'Keep one row per unpaid invoice with at least: customer, invoice number, invoice date, due date, currency and amount outstanding.', 'In Excel choose File → Save As → "CSV UTF-8 (Comma delimited)".'] },
    documents: { label: 'Document Centre', report: 'invoice documents checked and approved by you', steps: [] },
    other: { label: 'Other accounting system', report: 'an aged receivables detail report', steps: ['In your accounting system, find the aged receivables (debtors ageing) DETAIL report, listing each unpaid invoice.', 'Export it as CSV, or export to Excel and save as CSV.', 'Do not export supplier bills / accounts payable.'] }
  };

  var IMPORT_FIELDS = [
    { key: 'customer_name', label: 'Customer name', req: true, syn: ['customer', 'customername', 'contact', 'contactname', 'client', 'clientname', 'name', 'debtor', 'debtorname', 'accountname', 'customerfullname', 'billto'] },
    { key: 'invoice_number', label: 'Invoice number', req: true, syn: ['invoicenumber', 'invoiceno', 'invoice#', 'invoicenum', 'invoice', 'number', 'num', 'no', 'reference', 'invoiceref', 'invoicereference', 'docnumber', 'documentnumber', 'documentno', 'ref', 'refno'] },
    { key: 'invoice_date', label: 'Invoice date', req: true, syn: ['invoicedate', 'date', 'transactiondate', 'issuedate', 'txndate', 'documentdate', 'dateissued'] },
    { key: 'due_date', label: 'Due date', req: true, syn: ['duedate', 'paymentdue', 'paymentduedate', 'due', 'datedue'] },
    { key: 'currency', label: 'Currency', req: true, syn: ['currency', 'currencycode', 'curr', 'ccy', 'cur'] },
    { key: 'outstanding_amount', label: 'Amount outstanding', req: true, syn: ['amountdue', 'outstanding', 'balancedue', 'amountoutstanding', 'remainingbalance', 'openbalance', 'invoiceamountdue', 'outstandingamount', 'amountremaining', 'balance', 'due amount', 'outstandingbalance', 'opentotal'] },
    { key: 'original_invoice_amount', label: 'Original invoice amount', syn: ['total', 'invoicetotal', 'grossamount', 'originalamount', 'originalinvoiceamount', 'invoiceamount', 'totalamount', 'gross', 'amount', 'invoicevalue'] },
    { key: 'amount_paid', label: 'Amount paid', syn: ['amountpaid', 'paid', 'paidamount', 'invoiceamountpaid', 'paymentsapplied', 'paidtodate', 'totalpaid'] },
    { key: 'invoice_status', label: 'Invoice status', syn: ['status', 'invoicestatus', 'state', 'paymentstatus'] },
    { key: 'transaction_type', label: 'Transaction type', syn: ['type', 'transactiontype', 'doctype', 'documenttype', 'invoicetype', 'txntype', 'transtype'] },
    { key: 'customer_id', label: 'Customer ID / account code', syn: ['customerid', 'contactid', 'accountnumber', 'customercode', 'clientid', 'customerno', 'customernumber', 'debtorcode', 'contactcode'] },
    { key: 'customer_email', label: 'Customer email', syn: ['email', 'customeremail', 'emailaddress', 'contactemail', 'billingemail'] },
    { key: 'customer_contact', label: 'Customer contact person', syn: ['contactperson', 'attention', 'customercontact', 'attn', 'contactfullname', 'primarycontact'] },
    { key: 'payment_terms', label: 'Payment terms', syn: ['terms', 'paymentterms', 'creditterms', 'termsdays'] },
    { key: 'last_payment_date', label: 'Last payment date', syn: ['lastpaymentdate', 'lastpaid', 'datepaid', 'lastpaiddate', 'paymentdate'] },
    { key: 'last_payment_amount', label: 'Last payment amount', syn: ['lastpaymentamount', 'lastpayment', 'lastamountpaid'] },
    { key: 'purchase_order_number', label: 'Purchase order number', syn: ['ponumber', 'purchaseorder', 'purchaseordernumber', 'po', 'po#', 'pono', 'customerpo', 'poref'] },
    { key: 'account_owner', label: 'Account owner', syn: ['accountowner', 'owner', 'salesperson', 'accountmanager', 'salesrep', 'rep', 'collector', 'creditcontroller'] },
    { key: 'dispute_status', label: 'Dispute status', syn: ['disputestatus', 'dispute', 'disputed', 'query', 'querystatus'] },
    { key: 'notes', label: 'Notes', syn: ['notes', 'note', 'memo', 'comments', 'comment', 'description', 'invoicedescription'] }
  ];
  var FIELD = {}; IMPORT_FIELDS.forEach(function (f) { FIELD[f.key] = f; });
  var REQUIRED = IMPORT_FIELDS.filter(function (f) { return f.req; }).map(function (f) { return f.key; });
  var AMOUNT_FIELDS = ['original_invoice_amount', 'outstanding_amount', 'amount_paid', 'last_payment_amount'];
  // Column names that only appear in line-item (one row per product/service) exports.
  var LINE_ITEM_HEADERS = ['lineamount', 'linetotal', 'lineitem', 'item', 'itemcode', 'inventoryitemcode', 'quantity', 'qty', 'unitamount', 'unitprice', 'accountcode', 'taxtype', 'taxamount', 'trackingoption1', 'trackingname1', 'productservice', 'product', 'sku', 'linedescription'];
  var LINE_LEVEL_AMOUNTS = ['lineamount', 'linetotal', 'unitamount', 'unitprice', 'amountline'];
  var AP_WORDS = /(accpay|bill|supplier|vendor|purchase invoice|payable|creditor)/i;

  /* ---------- Small helpers ---------- */
  function normHeader(h) { return String(h == null ? '' : h).replace(/^﻿/, '').toLowerCase().replace(/[^a-z0-9#]/g, ''); }
  function normCustomer(name) {
    var s = String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9一-鿿]+/g, ' ').trim();
    var w = s.split(' ').filter(Boolean).map(function (x) {
      return ({ limited: 'ltd', company: 'co', corporation: 'corp', incorporated: 'inc', intl: 'international', hongkong: 'hk' })[x] || x;
    });
    while (w.length > 1 && ['ltd', 'co', 'corp', 'inc', 'llc', 'plc', 'the'].indexOf(w[w.length - 1]) >= 0) w.pop();
    return w.join(' ').replace(/\bhong kong\b/g, 'hk');
  }
  function isBlank(v) { return v == null || String(v).trim() === ''; }

  function detectDelimiter(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 15);
    var best = ',', bestScore = -1;
    [',', ';', '\t', '|'].forEach(function (d) {
      var counts = lines.map(function (l) { var n = 0, q = false; for (var i = 0; i < l.length; i++) { if (l[i] === '"') q = !q; else if (!q && l[i] === d) n++; } return n; });
      var nonzero = counts.filter(function (n) { return n > 0; });
      if (!nonzero.length) return;
      var mode = {}; nonzero.forEach(function (n) { mode[n] = (mode[n] || 0) + 1; });
      var top = Math.max.apply(null, Object.keys(mode).map(function (k) { return mode[k]; }));
      var score = top * 10 + nonzero.length;
      if (score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }

  // Returns null when blank, NaN when unreadable, otherwise a number.
  function parseMoney(v) {
    if (isBlank(v)) return null;
    var s = String(v).trim(), neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
    if (/\bCR$/i.test(s)) { neg = true; s = s.replace(/\s*CR$/i, ''); }
    s = s.replace(/^[A-Za-z]{2,3}\$?\s*|[A-Za-z]{3}$/g, '').replace(/[\s$€£¥ ]/g, '');
    if (/^-/.test(s)) { neg = !neg; s = s.slice(1); }
    if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^\d+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else return NaN;
    var n = Number(s);
    if (!isFinite(n)) return NaN;
    return round2(neg ? -n : n);
  }

  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function ymd(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d);
    if (y < 100) y += 2000;
    if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
    var dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (d > dim) return null;
    return y + '-' + pad(m, 2) + '-' + pad(d, 2);
  }
  // order: 'DMY' or 'MDY' for numeric dates such as 03/04/2026.
  function parseDate(v, order) {
    if (isBlank(v)) return null;
    var s = String(v).trim().replace(/T.*$/, '').replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?$/i, '');
    var m;
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) return ymd(m[1], m[2], m[3]);
    if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})$/))) return order === 'MDY' ? ymd(m[3], m[1], m[2]) : ymd(m[3], m[2], m[1]);
    if ((m = s.match(/^(\d{1,2})[-\s\/.]?([A-Za-z]{3,9})[-\s\/.,]*(\d{2}|\d{4})$/))) { var mo = MONTHS[m[2].toLowerCase().slice(0, m[2].length > 3 && m[2].toLowerCase().slice(0, 4) === 'sept' ? 4 : 3)]; return mo ? ymd(m[3], mo, m[1]) : null; }
    if ((m = s.match(/^([A-Za-z]{3,9})[-\s\/.]?(\d{1,2})(st|nd|rd|th)?[,\s\/.-]+(\d{2}|\d{4})$/))) { var mo2 = MONTHS[m[1].toLowerCase().slice(0, 3)]; return mo2 ? ymd(m[4], mo2, m[2]) : null; }
    if ((m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/))) return ymd(m[1], m[2], m[3]);
    if (/^\d{5}(\.\d+)?$/.test(s)) { // Excel serial date number
      var n = Math.floor(Number(s));
      if (n > 32000 && n < 73000) { var dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }
    }
    return null;
  }
  // Look at all numeric dates and decide day-first or month-first.
  function detectDateOrder(values) {
    var dmy = 0, mdy = 0, numeric = 0;
    values.forEach(function (v) {
      var m = String(v || '').trim().match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})/);
      if (!m) return; numeric++;
      if (Number(m[1]) > 12 && Number(m[2]) <= 12) dmy++;
      if (Number(m[2]) > 12 && Number(m[1]) <= 12) mdy++;
    });
    if (!numeric) return { order: 'DMY', certain: true, numeric: 0 };
    if (dmy && !mdy) return { order: 'DMY', certain: true, numeric: numeric };
    if (mdy && !dmy) return { order: 'MDY', certain: true, numeric: numeric };
    if (mdy && dmy) return { order: 'DMY', certain: false, mixed: true, numeric: numeric };
    return { order: 'DMY', certain: false, numeric: numeric };
  }
  function parseTerms(v) {
    if (isBlank(v)) return null;
    var s = String(v).toLowerCase();
    if (/cod|cash on delivery|on receipt|immediate/.test(s)) return 0;
    var m = s.match(/(\d{1,3})/);
    if (!m) return null;
    var n = Number(m[1]);
    return n <= 365 ? n : null;
  }
  function normCurrency(v) {
    if (isBlank(v)) return null;
    var s = String(v).trim();
    if (CURRENCY_ALIASES[s]) return CURRENCY_ALIASES[s];
    var u = s.toUpperCase();
    if (CURRENCY_ALIASES[u]) return CURRENCY_ALIASES[u];
    if (/^[A-Z]{3}$/.test(u)) return u;
    return '';
  }

  /* ---------- Step 2: reading the file ---------- */
  function decodeBuffer(buf, encoding) {
    var bytes = new Uint8Array(buf), used = encoding || 'auto', note = '';
    if (!encoding || encoding === 'auto') {
      if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) used = 'utf-8';
      else if (bytes[0] === 0xFF && bytes[1] === 0xFE) used = 'utf-16le';
      else if (bytes[0] === 0xFE && bytes[1] === 0xFF) used = 'utf-16be';
      else {
        try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''), encoding: 'utf-8', note: '' }; }
        catch (e) { used = 'windows-1252'; note = 'This file is not UTF-8, so it was read as Western (Windows-1252). If names with Chinese characters look wrong, choose "Big5" or "GB18030" under File encoding.'; }
      }
    }
    var text;
    try { text = new TextDecoder(used).decode(bytes); }
    catch (e) { text = new TextDecoder('utf-8').decode(bytes); note = 'Your browser cannot read the "' + used + '" encoding, so UTF-8 was used.'; used = 'utf-8'; }
    return { text: text.replace(/^﻿/, ''), encoding: used, note: note };
  }
  // Recognise a binary/Excel/PDF file that was given a .csv name, or other non-CSV content.
  function looksBinary(buf) {
    var b = new Uint8Array(buf.slice ? buf.slice(0, 8) : buf);
    if (b[0] === 0x50 && b[1] === 0x4B) return 'This file is a compressed Excel (.xlsx) or zip file, not a CSV.';
    if (b[0] === 0xD0 && b[1] === 0xCF) return 'This file is an older Excel (.xls) file, not a CSV.';
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'This file is a PDF, not a CSV.';
    return '';
  }

  function scoreHeaderRow(cells) {
    var n = 0, seen = {};
    cells.forEach(function (c) {
      var h = normHeader(c);
      if (!h || seen[h]) return;
      IMPORT_FIELDS.forEach(function (f) { if (f.syn.indexOf(h) >= 0 || normHeader(f.key) === h) { if (!seen[h]) n++; seen[h] = 1; } });
    });
    return n;
  }
  function autoMap(headers) {
    var map = {}, used = {};
    var H = headers.map(normHeader);
    function take(f, col) { map[f.key] = col; used[col] = true; }
    // 1) exact canonical names (template) 2) exact synonyms in priority order 3) header starting with a synonym
    IMPORT_FIELDS.forEach(function (f) { var c = H.indexOf(normHeader(f.key)); if (c >= 0 && !used[c]) take(f, c); });
    IMPORT_FIELDS.forEach(function (f) {
      if (map[f.key] != null) return;
      for (var i = 0; i < f.syn.length; i++) { var c = H.indexOf(f.syn[i]); if (c >= 0 && !used[c]) { take(f, c); return; } }
    });
    IMPORT_FIELDS.forEach(function (f) {
      if (map[f.key] != null) return;
      for (var c = 0; c < H.length; c++) {
        if (used[c] || !H[c]) continue;
        for (var i = 0; i < f.syn.length; i++) { if (f.syn[i].length >= 4 && H[c].indexOf(f.syn[i]) === 0 && LINE_LEVEL_AMOUNTS.indexOf(H[c]) < 0) { take(f, c); return; } }
      }
    });
    IMPORT_FIELDS.forEach(function (f) { if (map[f.key] == null) map[f.key] = -1; });
    return map;
  }

  function prepareFile(text) {
    var delim = detectDelimiter(text);
    return prepareRows(C.parseCSV(text, delim), delim);
  }
  // Works on rows from a CSV file or from an Excel worksheet.
  function prepareRows(rows, delim) {
    rows = rows.map(function (r) { return r.map(function (c) { return c == null ? '' : String(c); }); });
    while (rows.length && rows[rows.length - 1].every(isBlank)) rows.pop();
    var notices = [];
    if (!rows.length) return { error: 'The file is empty.' };
    var headerIdx = 0, best = -1;
    for (var i = 0; i < Math.min(25, rows.length); i++) {
      var sc = scoreHeaderRow(rows[i]);
      if (sc > best) { best = sc; headerIdx = i; }
      if (sc >= 4) break;
    }
    if (best < 2) return { error: 'Could not find a header row with column names such as "Customer", "Invoice Number" and "Due Date" in the first 25 rows. Please check this is an invoice list or aged receivables detail report saved as CSV.' };
    var headers = rows[headerIdx].map(function (h, k) { return String(h || '').trim() || ('Column ' + (k + 1)); });
    var width = headers.length;
    rows.forEach(function (r) { if (r.length > width) width = r.length; });
    while (headers.length < width) headers.push('Column ' + (headers.length + 1));
    // Report date from the lines above the header, e.g. "As at 30 November 2026"
    var reportDate = '';
    rows.slice(0, headerIdx).forEach(function (r) {
      var line = r.join(' ');
      var m = line.match(/(?:as at|as of|ending|at)\s+([0-9A-Za-z ,\/.-]{6,24})/i);
      if (m && !reportDate) { var d = parseDate(m[1].trim().replace(/[,.]$/, '').replace(/,/g, ' ').replace(/\s+/g, ' '), 'DMY'); if (d) reportDate = d; }
    });
    if (headerIdx > 0) notices.push('The first ' + C.plural(headerIdx, 'line') + ' of the file (report title' + (reportDate ? ', date' : '') + ') were skipped. Column names were found on line ' + (headerIdx + 1) + '.');
    var H = headers.map(normHeader);
    var lineCols = H.filter(function (h) { return LINE_ITEM_HEADERS.indexOf(h) >= 0; });
    var apHeader = headers.filter(function (h) { return /^(supplier|vendor|bill)/i.test(h.trim()); });
    if (apHeader.length) notices.push('Warning: this file has columns named ' + apHeader.map(function (h) { return '"' + h + '"'; }).join(', ') + '. It may be an Accounts Payable (supplier bills) report. AR Recovery Desk only needs money your customers owe you.');
    var title = rows.slice(0, headerIdx).map(function (r) { return r.join(' '); }).join(' ');
    if (/payable|aged payables|supplier/i.test(title)) notices.push('Warning: the report title mentions payables or suppliers. Please export the Aged RECEIVABLES Detail report instead.');
    return { rows: rows, headerIdx: headerIdx, headers: headers, mapping: autoMap(headers), reportDate: reportDate, delimiter: delim, notices: notices, lineItemCols: lineCols };
  }

  /* ---------- Step 4: analysis ---------- */
  function dataRowsOf(file) {
    var out = [];
    for (var i = file.headerIdx + 1; i < file.rows.length; i++) out.push({ line: i + 1, cells: file.rows[i] });
    return out;
  }
  function cell(cells, col) { return col >= 0 && col < cells.length ? String(cells[col] == null ? '' : cells[col]).trim() : ''; }

  function dateValues(file, mapping) {
    var vals = [];
    dataRowsOf(file).forEach(function (r) { ['invoice_date', 'due_date', 'last_payment_date'].forEach(function (k) { if (mapping[k] >= 0) vals.push(cell(r.cells, mapping[k])); }); });
    return vals;
  }

  /*
   * opts: { file, mapping, source, defaultCurrency, dateOrder, reportDate, fxRates, skip (line→true),
   *         dupChoice ('skip'|'update'|'review'), dupPerRecord (recordId→'skip'|'update'), state }
   */
  function analyse(opts) {
    var file = opts.file, map = opts.mapping, st = opts.state, src = opts.source || 'other';
    var order = opts.dateOrder || 'DMY', skip = opts.skip || {}, fx = opts.fxRates || {};
    var H = file.headers.map(normHeader);
    var hasLineItems = (file.lineItemCols || []).length > 0;
    var computeOutstanding = map.outstanding_amount < 0 && map.original_invoice_amount >= 0 && map.amount_paid >= 0;
    var stats = { dataRows: 0, blank: 0, summaryRows: 0, headingRows: 0, dupRows: 0, userSkipped: 0 };
    var fileTotals = [];
    var rows = [], seen = {}, group = '';
    var res = { records: [], errors: [], notices: [], stats: stats };

    dataRowsOf(file).forEach(function (r) {
      var cells = r.cells.map(function (x) { return x == null ? '' : String(x); });
      var filled = cells.filter(function (x) { return x.trim() !== ''; });
      if (!filled.length) { stats.blank++; return; }
      stats.dataRows++;
      var firstText = filled[0].trim();
      var custCell = cell(cells, map.customer_name), numCell = cell(cells, map.invoice_number);
      if (/^(grand\s+)?total\b|^total$|^合計|^總計/i.test(firstText) && !(numCell && custCell && !/^total/i.test(custCell))) {
        stats.summaryRows++; group = '';
        var tv = parseMoney(cell(cells, map.outstanding_amount));
        if (/^(grand\s+)?total$|^grand total|^total\s*(ar|receivable|aged|all)/i.test(firstText) && tv != null && !isNaN(tv)) fileTotals.push({ line: r.line, value: tv, label: firstText, currency: normCurrency(cell(cells, map.currency)) || '' });
        return;
      }
      if (filled.length === 1 && !numCell && isNaN(parseMoney(firstText))) {
        group = firstText; stats.headingRows++; return;
      }
      var sig = cells.map(function (x) { return x.trim(); }).join('\u0001');
      var row = { line: r.line, cells: cells, groupName: group };
      if (seen[sig]) { row.dupOf = seen[sig]; stats.dupRows++; }
      else seen[sig] = r.line;
      if (skip[r.line]) { row.userSkip = true; stats.userSkipped++; }
      rows.push(row);
    });

    // Group rows that belong to the same invoice (line-item exports repeat the invoice on each line).
    var groups = {}, orderKeys = [], numCustomers = {};
    rows.forEach(function (row) {
      var cust = cell(row.cells, map.customer_name) || row.groupName || '';
      var num = cell(row.cells, map.invoice_number);
      row.custRaw = cust; row.custFromHeading = !cell(row.cells, map.customer_name) && !!row.groupName;
      var key = row.dupOf ? 'dup:' + row.line : (num ? num.toLowerCase() + '|' + normCustomer(cust) : 'line:' + row.line);
      if (!groups[key]) { groups[key] = []; orderKeys.push(key); }
      groups[key].push(row);
      if (num && !row.dupOf) { var nk = num.toLowerCase(); numCustomers[nk] = numCustomers[nk] || {}; numCustomers[nk][normCustomer(cust)] = cust; }
    });

    var existingByNum = {}, existingByKey = {}, custByNorm = {}, custByRef = {}, custSpelling = {};
    st.invoices.forEach(function (inv) { existingByNum[inv.id.toLowerCase()] = inv; if (inv.importKey) existingByKey[inv.importKey] = inv; });
    st.customers.forEach(function (c) { custByNorm[normCustomer(c.name)] = c; if (c.sourceRef) custByRef[c.sourceRef] = c; });
    var custById = {}; st.customers.forEach(function (c) { custById[c.id] = c; });

    orderKeys.forEach(function (key) {
      var g = groups[key], first = g[0];
      var rec = { id: 'r' + first.line, lines: g.map(function (x) { return x.line; }), firstLine: first.line, errors: [], warnings: [], fixes: [], rowCount: g.length };
      res.records.push(rec);
      function err(reason, fix) { rec.errors.push(reason); rec.fixes.push(fix || ''); }
      function warn(t) { rec.warnings.push(t); }
      function val(k) { return cell(first.cells, map[k]); }
      rec.number = val('invoice_number');
      rec.customer = first.custRaw.replace(/\s+/g, ' ').trim();
      rec.customerKey = normCustomer(rec.customer);
      rec.customerRef = val('customer_id');
      rec.userSkip = g.every(function (x) { return x.userSkip; });
      if (first.dupOf) { rec.kind = 'dup_row'; rec.dupOf = first.dupOf; }
      if (first.custFromHeading) warn('Customer name taken from the group heading "' + rec.customer + '" above this row.');

      // Combine fields across rows of the same invoice
      var amounts = {};
      AMOUNT_FIELDS.forEach(function (k) {
        if (map[k] < 0) { amounts[k] = null; return; }
        var vals = g.map(function (x) { return parseMoney(cell(x.cells, map[k])); });
        var readable = vals.filter(function (v) { return v !== null; });
        if (vals.some(function (v) { return v !== null && isNaN(v); })) { amounts[k] = NaN; return; }
        if (!readable.length) { amounts[k] = null; return; }
        if (g.length === 1) { amounts[k] = readable[0]; return; }
        var lineLevel = LINE_LEVEL_AMOUNTS.indexOf(H[map[k]]) >= 0;
        var distinct = readable.filter(function (v, i) { return readable.indexOf(v) === i; });
        if (lineLevel) amounts[k] = round2(C.sum(readable, function (v) { return v; }));
        else if (distinct.length === 1) amounts[k] = distinct[0];
        else { amounts[k] = NaN; rec.lineConflict = true; }
      });
      if (g.length > 1 && !rec.lineConflict) warn('This invoice appears on ' + g.length + ' rows (one per line item). They were combined into one invoice; invoice totals repeated on each row were counted once.');
      if (rec.lineConflict) err('Invoice appears on ' + g.length + ' rows (lines ' + rec.lines.join(', ') + ') with different amounts' + (hasLineItems ? '' : ' and no line-item columns') + ', so the true balance is unclear.', 'Export the "Aged Receivables Detail" report (one row per invoice) instead of a line-item or transaction export.');
      ['invoice_date', 'due_date'].forEach(function (k) {
        if (g.length < 2 || map[k] < 0) return;
        var ds = g.map(function (x) { return cell(x.cells, map[k]); }).filter(Boolean);
        if (ds.some(function (d) { return d !== ds[0]; })) err('Rows for this invoice show different ' + FIELD[k].label.toLowerCase() + 's.', 'Check the invoice in your accounting system and export one row per invoice.');
      });

      rec.original = amounts.original_invoice_amount;
      rec.paidSource = amounts.amount_paid;
      rec.outstanding = computeOutstanding ? (isNaN(rec.original) || isNaN(rec.paidSource) || rec.original == null ? NaN : round2(rec.original - (rec.paidSource || 0))) : amounts.outstanding_amount;
      if (computeOutstanding && !isNaN(rec.outstanding)) warn('Amount outstanding calculated as original amount minus amount paid, because the file has no outstanding column.');
      rec.lastPaymentAmount = amounts.last_payment_amount;
      rec.status = val('invoice_status'); rec.type = val('transaction_type');
      rec.email = val('customer_email'); rec.contact = val('customer_contact');
      rec.po = val('purchase_order_number'); rec.owner = val('account_owner');
      rec.dispute = val('dispute_status'); rec.notes = g.map(function (x) { return cell(x.cells, map.notes); }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join(' | ');
      rec.termsRaw = val('payment_terms'); rec.terms = parseTerms(rec.termsRaw);

      // Currency
      var curRaw = val('currency');
      if (map.currency < 0 || !curRaw) { rec.currency = opts.defaultCurrency || ''; if (map.currency >= 0 && rec.currency) warn('No currency on this row, so the default currency ' + rec.currency + ' was used.'); }
      else rec.currency = normCurrency(curRaw);
      if (!rec.currency) { err('Invalid or unclear currency "' + curRaw + '".', 'Use a 3-letter currency code such as HKD, USD or CNY.'); rec.currency = '???'; }

      // Dates
      var invDRaw = val('invoice_date'), dueRaw = val('due_date');
      rec.invoiceDate = parseDate(invDRaw, order); rec.dueDate = parseDate(dueRaw, order);
      rec.lastPaymentDate = parseDate(val('last_payment_date'), order);
      if (val('last_payment_date') && !rec.lastPaymentDate) warn('Last payment date "' + val('last_payment_date') + '" could not be read and was ignored.');

      // Classification: things that are not ordinary unpaid customer invoices
      var typeText = (rec.type + ' ' + rec.status).toLowerCase();
      if (AP_WORDS.test(rec.type) || /^(bill|accpay)/i.test(rec.number)) rec.kind = rec.kind || 'payable';
      else if (/credit|cr note|refund|overpay|prepay|^payment|receive payment/.test(typeText) || /^(cn|crn|cr)[-_ ]?\d/i.test(rec.number)) rec.kind = rec.kind || 'credit';
      if (!rec.kind && /\b(paid|void|voided|deleted|draft|cancel+ed|written off|write-off)\b/.test(String(rec.status).toLowerCase()) && !/partial/.test(String(rec.status).toLowerCase())) rec.kind = 'not_outstanding';

      // Validation
      if (!rec.customer) err('Missing customer name.', 'Add the customer name in the file, or remove this row.');
      if (!rec.number) err('Missing invoice number.', 'Add the invoice number in the file.');
      else if (/^[0-9.]+e\+?\d+$/i.test(rec.number)) err('Invoice number "' + rec.number + '" looks like Excel changed it into scientific notation.', 'In Excel, format the column as Text before saving as CSV, or export again from your accounting system.');
      else if (rec.number.length > 40 || /[\r\n\t]/.test(rec.number) || !/[A-Za-z0-9]/.test(rec.number)) err('Invalid invoice reference "' + rec.number.slice(0, 40) + '".', 'Invoice numbers should be short references such as INV-1001.');
      if (rec.number && numCustomers[rec.number.toLowerCase()] && Object.keys(numCustomers[rec.number.toLowerCase()]).length > 1 && rec.kind !== 'dup_row') {
        var names = Object.keys(numCustomers[rec.number.toLowerCase()]).map(function (k) { return numCustomers[rec.number.toLowerCase()][k] || '(blank)'; });
        err('The same invoice number is used for different customers in this file (' + names.join(' / ') + ').', 'Check which customer the invoice belongs to and correct the file.');
      }
      if (!invDRaw) err('Missing invoice date.', 'Add the invoice date (for example ' + C.today() + ').');
      else if (!rec.invoiceDate) err('Invalid invoice date "' + invDRaw + '".', 'Use a real date, e.g. ' + C.today() + ' or ' + C.fmtDate(C.today()) + '.');
      if (!dueRaw) {
        if (rec.invoiceDate && rec.terms != null) { rec.dueDate = C.addDays(rec.invoiceDate, rec.terms); warn('Due date missing: calculated as invoice date + ' + rec.terms + ' days from the payment terms ("' + rec.termsRaw + '").'); }
        else err('Missing due date.', map.payment_terms >= 0 ? 'Add the due date or readable payment terms (e.g. "Net 30").' : 'Add the due date, or map a payment terms column so it can be calculated.');
      } else if (!rec.dueDate) err('Invalid due date "' + dueRaw + '".', 'Use a real date, e.g. ' + C.today() + ' or ' + C.fmtDate(C.today()) + '.');
      if (rec.invoiceDate && rec.dueDate && rec.dueDate < rec.invoiceDate) warn('Due date is before the invoice date. Please check the file.');
      if (rec.invoiceDate && C.diffDays(rec.invoiceDate, C.today()) > 31) warn('Invoice date is more than a month in the future.');
      if (rec.terms == null && rec.invoiceDate && rec.dueDate) rec.terms = Math.max(0, C.diffDays(rec.dueDate, rec.invoiceDate));

      var outRaw = map.outstanding_amount >= 0 ? val('outstanding_amount') : '';
      if (rec.outstanding === null) err('Missing amount outstanding.', 'Add the amount still owed on this invoice.');
      else if (isNaN(rec.outstanding)) { if (!rec.lineConflict) err('Invalid amount "' + (outRaw || val('original_invoice_amount')) + '".', 'Use numbers only, e.g. 12500.00 (currency symbols and commas are fine).'); }
      if (rec.original != null && isNaN(rec.original) && !rec.lineConflict) err('Invalid original amount "' + val('original_invoice_amount') + '".', 'Use numbers only, e.g. 12500.00.');
      if (rec.paidSource != null && isNaN(rec.paidSource) && !rec.lineConflict) err('Invalid amount paid "' + val('amount_paid') + '".', 'Use numbers only.');
      var outOK = typeof rec.outstanding === 'number' && !isNaN(rec.outstanding);
      if (outOK && rec.outstanding < 0 && !rec.kind) {
        if (rec.original != null && rec.original < 0) rec.kind = 'credit';
        else err('Negative outstanding balance (' + rec.outstanding.toFixed(2) + '). A negative balance is a credit or overpayment, not money owed.', 'If this is a credit note it should be marked as such; otherwise check the balance in your accounting system.');
      }
      if (outOK && rec.outstanding === 0 && !rec.kind) rec.kind = 'not_outstanding';
      if (outOK && rec.outstanding > 0) {
        if (rec.original == null) {
          rec.original = round2(rec.outstanding + (rec.paidSource > 0 ? rec.paidSource : 0));
          warn('Original invoice amount not in file: ' + (rec.paidSource > 0 ? 'taken as outstanding + amount paid.' : 'taken as equal to the outstanding amount.'));
        } else if (typeof rec.original === 'number' && !isNaN(rec.original) && rec.outstanding > rec.original + 0.01) {
          err('Outstanding amount (' + rec.outstanding.toFixed(2) + ') is larger than the original invoice amount (' + rec.original.toFixed(2) + ').', 'Check which column holds the original total and which holds the balance due.');
        }
        if (rec.paidSource != null && !isNaN(rec.paidSource) && typeof rec.original === 'number' && !computeOutstanding && Math.abs(rec.original - rec.paidSource - rec.outstanding) > 0.01)
          warn('Original amount minus amount paid does not equal the outstanding amount. The outstanding amount from the file is used.');
      }

      // Customer matching and spelling consistency
      if (rec.customerKey) {
        if (!custSpelling[rec.customerKey]) custSpelling[rec.customerKey] = rec.customer;
        else if (custSpelling[rec.customerKey] !== rec.customer) warn('Customer name "' + rec.customer + '" is spelled differently from "' + custSpelling[rec.customerKey] + '" elsewhere in the file. They will be treated as the same customer.');
        var match = (rec.customerRef && custByRef[src + ':' + rec.customerRef]) || custByNorm[rec.customerKey];
        if (match) { rec.matchCustomerId = match.id; if (match.name !== rec.customer && !first.custFromHeading) warn('Will be added to existing customer "' + match.name + '".'); }
      }
      rec.importKey = src + '|' + (rec.customerRef ? 'id:' + rec.customerRef.toLowerCase() : rec.customerKey) + '|' + (rec.number || '').toLowerCase();
      rec.fx = rec.currency === 'HKD' ? 1 : Number(fx[rec.currency]) || 0;

      // Category
      if (rec.kind === 'dup_row') { rec.category = 'dup_row'; return; }
      if (rec.kind) { rec.category = 'excluded_rule'; rec.ruleReason = ({ credit: 'Credit note, refund or negative balance – not an invoice to chase', not_outstanding: 'Not outstanding (paid, void, draft or zero balance)', payable: 'Supplier bill (accounts payable) – not money owed to you' })[rec.kind]; return; }
      if (rec.errors.length) { rec.category = 'invalid'; return; }
      if (rec.currency !== 'HKD' && !(rec.fx > 0)) { err('No exchange rate entered for ' + rec.currency + '.', 'Enter the HKD rate for ' + rec.currency + ' in the exchange rate box above.'); rec.category = 'invalid'; return; }
      var ex = existingByKey[rec.importKey] || existingByNum[(rec.number || '').toLowerCase()];
      if (ex) {
        var exCust = custById[ex.customerId];
        rec.existingId = ex.id;
        rec.sameCustomer = !!exCust && (normCustomer(exCust.name) === rec.customerKey || ex.importKey === rec.importKey);
        rec.dupReason = rec.sameCustomer ? 'Invoice ' + ex.id + ' for ' + (exCust ? exCust.name : 'this customer') + ' already exists in AR Recovery Desk' + (ex.importId ? ' (imported ' + (ex.importDate || '') + ')' : '') + '.' : 'Invoice number ' + ex.id + ' already exists for a DIFFERENT customer (' + (exCust ? exCust.name : 'unknown') + '). It cannot be updated automatically.';
        var choice = (opts.dupPerRecord || {})[rec.id] || (opts.dupChoice === 'review' ? '' : opts.dupChoice || 'skip');
        if (choice === 'update' && !rec.sameCustomer) choice = '';
        rec.dupAction = choice;
        rec.category = choice === 'update' ? 'update' : choice === 'skip' ? 'skip_dup' : 'review';
        if (rec.userSkip) rec.category = 'excluded_user';
        return;
      }
      rec.category = rec.userSkip ? 'excluded_user' : 'new';
    });

    // Errors table and summary
    res.records.forEach(function (rec) {
      if (rec.category === 'invalid') rec.errors.forEach(function (e, i) { res.errors.push({ row: rec.lines.join(', '), number: rec.number || '—', customer: rec.customer || '—', reason: e, fix: rec.fixes[i] }); });
    });
    var cats = {}; res.records.forEach(function (r) { cats[r.category] = (cats[r.category] || 0) + 1; });
    res.counts = cats;
    var planned = res.records.filter(function (r) { return r.category === 'new' || r.category === 'update'; });
    res.planned = planned;
    var custs = {}; res.records.forEach(function (r) { if (r.customerKey) custs[r.customerKey] = 1; });
    var newCusts = {}; planned.forEach(function (r) { if (r.category === 'new' && !r.matchCustomerId) newCusts[r.customerRef ? 'id:' + r.customerRef : r.customerKey] = 1; });
    res.summary = {
      sourceRecords: res.records.length, dataRows: stats.dataRows,
      valid: res.records.filter(function (r) { return ['new', 'update', 'skip_dup', 'review', 'excluded_user'].indexOf(r.category) >= 0; }).length,
      invalid: cats.invalid || 0,
      duplicates: (cats.skip_dup || 0) + (cats.update || 0) + (cats.review || 0) + (cats.dup_row || 0) + res.records.filter(function (r) { return r.category === 'excluded_user' && r.existingId; }).length,
      excludedRule: cats.excluded_rule || 0, toCreate: cats['new'] || 0, toUpdate: cats.update || 0, review: cats.review || 0, skipDup: cats.skip_dup || 0,
      userExcluded: cats.excluded_user || 0, dupRows: cats.dup_row || 0,
      customers: Object.keys(custs).length, newCustomers: Object.keys(newCusts).length
    };
    res.reconciliation = reconcileBefore(res.records, fileTotals);
    res.fileTotals = fileTotals;
    res.computeOutstanding = computeOutstanding;
    return res;
  }

  var CAT_LABELS = {
    'new': 'To import (new)', update: 'To update existing', skip_dup: 'Duplicates skipped', review: 'Duplicates waiting for your review',
    excluded_user: 'Excluded by you', invalid: 'Rejected – errors', excluded_rule: 'Not imported – credit notes, paid/void or supplier bills',
    dup_row: 'Repeated identical rows', unreadable: 'Amount unreadable'
  };
  function reconcileBefore(records, fileTotals) {
    var cur = {}, unreadable = 0;
    records.forEach(function (r) {
      var c = r.currency || '???';
      cur[c] = cur[c] || { source: 0, parts: {}, records: 0 };
      cur[c].records++;
      if (typeof r.outstanding !== 'number' || isNaN(r.outstanding)) { unreadable++; cur[c].parts.unreadable = cur[c].parts.unreadable || 0; return; }
      cur[c].source = round2(cur[c].source + r.outstanding);
      cur[c].parts[r.category] = round2((cur[c].parts[r.category] || 0) + r.outstanding);
    });
    var lines = Object.keys(cur).sort().map(function (k) {
      var x = cur[k], toImport = round2((x.parts['new'] || 0) + (x.parts.update || 0));
      var other = round2(Object.keys(x.parts).reduce(function (a, p) { return p === 'new' || p === 'update' ? a : a + x.parts[p]; }, 0));
      return { currency: k, source: x.source, toImport: toImport, excluded: other, parts: x.parts, balanced: Math.abs(x.source - toImport - other) < 0.005, records: x.records };
    });
    var fileCheck = null;
    if (fileTotals.length === 1 && lines.length === 1) {
      var ft = fileTotals[0];
      fileCheck = { label: ft.label, line: ft.line, value: ft.value, computed: lines[0].source, matches: Math.abs(ft.value - lines[0].source) < 0.01 };
    }
    return { lines: lines, unreadable: unreadable, fileCheck: fileCheck };
  }

  /* ---------- Commit ---------- */
  var DISPUTE_MAP = [[/pod|proof of delivery/i, 'missing_pod'], [/\bpo\b|purchase order/i, 'missing_po'], [/amount|price|rate|overcharg/i, 'incorrect_amount'], [/handling|surcharge|demurrage|storage/i, 'handling_charge'], [/approv/i, 'approval_pending']];
  function disputeType(t) { for (var i = 0; i < DISPUTE_MAP.length; i++) if (DISPUTE_MAP[i][0].test(t)) return DISPUTE_MAP[i][1]; return 'other'; }
  function isActiveDispute(t) { return t && !/^(no|none|n|false|0|-|nil|n\/a|na|resolved|closed|settled|not disputed)$/i.test(t.trim()); }

  // meta: { fileName, fileSize, source, reportDate, fxRates, importId, ts }
  function commitImport(s, analysis, meta) {
    s.imports = s.imports || [];
    s.counters = s.counters || {};
    var today = C.today();
    var created = [], updated = [], custCreated = [], notes = [];
    var custByNorm = {}, custByRef = {};
    s.customers.forEach(function (c) { custByNorm[normCustomer(c.name)] = c; if (c.sourceRef) custByRef[c.sourceRef] = c; });
    var byId = {}; s.invoices.forEach(function (inv) { byId[inv.id.toLowerCase()] = inv; });
    var payByInv = {}; s.payments.forEach(function (p) { payByInv[p.invoiceId] = round2((payByInv[p.invoiceId] || 0) + p.amount); });
    var planned = { byCurrency: {}, count: 0 };
    analysis.planned.forEach(function (r) {
      var fxr = r.currency === 'HKD' ? 1 : Number(meta.fxRates[r.currency]);
      var amountHKD = round2(r.original * fxr), outHKD = round2(r.outstanding * fxr);
      planned.byCurrency[r.currency] = round2((planned.byCurrency[r.currency] || 0) + r.outstanding);
      planned.count++;
      var ref = r.customerRef ? meta.source + ':' + r.customerRef : '';
      var forced = r.forceCustomerId ? s.customers.filter(function (c) { return c.id === r.forceCustomerId; })[0] : null;
      var cust = forced || (ref && custByRef[ref]) || custByNorm[r.customerKey];
      if (!cust) {
        s.counters.c = Math.max(s.counters.c || 0, s.customers.length) + 1;
        cust = { id: 'C' + pad(s.counters.c, 3), name: r.customer, contact: r.contact || 'Accounts Payable Team', contactTitle: '', size: 'medium', behaviour: 'average', terms: r.terms != null ? r.terms : 30, district: '', owner: r.owner || 'Unassigned', email: r.email || '', phone: '', source: meta.source, sourceRef: ref, importId: meta.importId };
        s.customers.push(cust); custByNorm[r.customerKey] = cust; if (ref) custByRef[ref] = cust; custCreated.push(cust.id);
      } else {
        if (!cust.email && r.email) cust.email = r.email;
        if (ref && !cust.sourceRef) { cust.sourceRef = ref; custByRef[ref] = cust; }
      }
      var fields = {
        customerId: cust.id, invoiceDate: r.invoiceDate, dueDate: r.dueDate, terms: r.terms != null ? r.terms : 30,
        amount: amountHKD, currency: r.currency, fxRate: fxr, origAmount: r.original, origOutstanding: r.outstanding,
        description: r.notes || '', poNumber: r.po || '', source: meta.source, importId: meta.importId, importKey: r.importKey,
        importDate: today, reportDate: meta.reportDate || '', sourceFile: meta.fileName, sourceRow: r.lines.join(','),
        sourceStatus: r.status || '', notes: r.notes || '', lastPaymentDate: r.lastPaymentDate || null, lastPaymentAmount: r.lastPaymentAmount != null && !isNaN(r.lastPaymentAmount) ? r.lastPaymentAmount : null
      };
      if (r.evidence) fields.evidence = r.evidence;
      var inv;
      if (r.category === 'update') {
        inv = byId[r.existingId.toLowerCase()];
        var appPaid = payByInv[inv.id] || 0;
        var settled = round2(amountHKD - outHKD - appPaid);
        if (settled < 0) { notes.push('Invoice ' + inv.id + ': payments recorded in this app (' + C.fmtHKD(appPaid) + ') are more than the source report shows as paid. App payments were kept, so its balance differs from the source.'); settled = 0; }
        Object.keys(fields).forEach(function (k) { inv[k] = fields[k]; });
        inv.priorSettled = settled; inv.updatedByImport = meta.importId;
        updated.push(inv.id);
      } else {
        inv = fields; inv.id = r.number; inv.shipmentRef = ''; inv.reviewedDate = null;
        inv.priorSettled = round2(amountHKD - outHKD);
        s.invoices.push(inv); byId[inv.id.toLowerCase()] = inv; created.push(inv.id);
      }
      if (isActiveDispute(r.dispute)) {
        var hasOpen = s.disputes.some(function (d) { return d.invoiceId === inv.id && d.status !== 'resolved'; });
        if (!hasOpen) {
          s.counters.d = (s.counters.d || 0) + 1;
          s.disputes.push({ id: 'D' + pad(s.counters.d, 3), invoiceId: inv.id, type: disputeType(r.dispute), status: 'open', openedDate: meta.reportDate || today, resolvedDate: null, amountInDispute: outHKD, notes: [{ date: today, text: 'Imported from ' + (SOURCES[meta.source] || SOURCES.other).label + ' file: dispute status "' + r.dispute + '".', ts: meta.ts }], ts: meta.ts, importId: meta.importId });
        }
      }
    });
    var cats = analysis.counts;
    var rec = {
      id: meta.importId, fileName: meta.fileName, fileSize: meta.fileSize, source: meta.source, sourceLabel: (SOURCES[meta.source] || SOURCES.other).label,
      importDate: today, ts: meta.ts, reportDate: meta.reportDate || '', fxRates: meta.fxRates,
      recordsInFile: analysis.records.length, dataRows: analysis.stats.dataRows,
      invoicesImported: created.length, invoicesUpdated: updated.length, customersCreated: custCreated.length,
      duplicatesSkipped: (cats.skip_dup || 0) + (cats.review || 0) + (cats.dup_row || 0), rejected: cats.invalid || 0,
      excludedRule: cats.excluded_rule || 0, excludedUser: cats.excluded_user || 0,
      invoiceIds: created, updatedIds: updated, customerIds: custCreated,
      planned: planned, sourceTotals: analysis.reconciliation.lines.map(function (l) { return { currency: l.currency, source: l.source, toImport: l.toImport, excluded: l.excluded }; }),
      notes: notes, status: 'Pending check'
    };
    s.imports.push(rec);
    return rec;
  }

  // After the import: read back what the app now holds and compare it with the plan.
  function reconcileAfter(s, rec) {
    var ctx = C.buildContext(s);
    var ids = rec.invoiceIds.concat(rec.updatedIds), found = 0, byCur = {};
    ids.forEach(function (id) {
      var r = ctx.inv[id]; if (!r) return; found++;
      byCur[r.currency] = round2((byCur[r.currency] || 0) + r.outstandingOrig);
    });
    var lines = Object.keys(rec.planned.byCurrency).sort().map(function (c) {
      var exp = rec.planned.byCurrency[c], got = byCur[c] || 0;
      return { currency: c, expected: exp, imported: got, matches: Math.abs(exp - got) < 0.005 };
    });
    var hkdTotal = round2(C.sum(ids, function (id) { return ctx.inv[id] ? ctx.inv[id].outstanding : 0; }));
    var ok = found === rec.planned.count && lines.every(function (l) { return l.matches; });
    var reasons = [];
    if (found !== rec.planned.count) reasons.push(rec.planned.count + ' invoices were planned but ' + found + ' are in the app.');
    lines.forEach(function (l) { if (!l.matches) reasons.push(l.currency + ': expected ' + l.expected.toFixed(2) + ' outstanding but the app shows ' + l.imported.toFixed(2) + '.'); });
    rec.notes.forEach(function (n) { reasons.push(n); });
    return { ok: ok, found: found, lines: lines, hkdTotal: hkdTotal, reasons: reasons };
  }

  function templateCSV() {
    var t = C.today();
    return C.toCSV([
      ['customer_name', 'invoice_number', 'invoice_date', 'due_date', 'currency', 'outstanding_amount', 'original_invoice_amount', 'amount_paid', 'invoice_status', 'customer_email', 'customer_contact', 'payment_terms', 'last_payment_date', 'last_payment_amount', 'purchase_order_number', 'account_owner', 'dispute_status', 'notes'],
      ['Example Trading Limited', 'INV-10001', C.addDays(t, -50), C.addDays(t, -20), 'HKD', '18500.00', '18500.00', '0', 'Awaiting payment', 'ap@example.com', 'Ms Chan', 'Net 30', '', '', 'PO-7781', 'Grace Wong', '', 'Sea freight HKG-SIN'],
      ['Example Trading Limited', 'INV-10002', C.addDays(t, -20), C.addDays(t, 10), 'USD', '1200.00', '2000.00', '800.00', 'Partially paid', 'ap@example.com', 'Ms Chan', 'Net 30', C.addDays(t, -5), '800.00', 'PO-7790', 'Grace Wong', 'Missing proof of delivery', 'Air freight HKG-LAX']
    ]);
  }

  C.Import = {
    FX_DEFAULT: FX_DEFAULT, SOURCES: SOURCES, IMPORT_FIELDS: IMPORT_FIELDS, FIELD: FIELD, REQUIRED: REQUIRED, CAT_LABELS: CAT_LABELS,
    normHeader: normHeader, normCustomer: normCustomer, detectDelimiter: detectDelimiter, parseMoney: parseMoney, parseDate: parseDate,
    detectDateOrder: detectDateOrder, parseTerms: parseTerms, normCurrency: normCurrency, decodeBuffer: decodeBuffer, looksBinary: looksBinary,
    prepareFile: prepareFile, prepareRows: prepareRows, autoMap: autoMap, dateValues: dateValues, analyse: analyse, commitImport: commitImport, reconcileAfter: reconcileAfter,
    templateCSV: templateCSV, cell: cell, dataRowsOf: dataRowsOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
/*
 * AR Recovery Desk — small built-in Excel (.xlsx) reader.
 * An .xlsx file is a zip of XML files. This reads the worksheets' stored values
 * inside the browser, using the browser's own unzip support. No library, no network.
 */
(function (global) {
  'use strict';
  var C = global.ARCore;

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function unzipIndex(buf) {
    var b = new Uint8Array(buf), eocd = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) { if (u32(b, i) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('This file is not a valid Excel workbook (it may be damaged).');
    var count = u16(b, eocd + 10), off = u32(b, eocd + 16), files = {};
    for (var k = 0; k < count; k++) {
      if (u32(b, off) !== 0x02014b50) throw new Error('This Excel file is damaged and cannot be read.');
      var method = u16(b, off + 10), csize = u32(b, off + 20), nlen = u16(b, off + 28), elen = u16(b, off + 30), clen = u16(b, off + 32), lho = u32(b, off + 42);
      var name = new TextDecoder().decode(b.subarray(off + 46, off + 46 + nlen));
      var dataStart = lho + 30 + u16(b, lho + 26) + u16(b, lho + 28);
      files[name] = { method: method, data: b.subarray(dataStart, dataStart + csize), flags: u16(b, off + 8) };
      off += 46 + nlen + elen + clen;
    }
    return files;
  }
  function inflate(entry) {
    if (entry.flags & 1) return Promise.reject(new Error('This Excel file is password-protected. Open it in Excel, remove the password, save and add it again.'));
    if (entry.method === 0) return Promise.resolve(entry.data);
    if (entry.method !== 8) return Promise.reject(new Error('This Excel file uses a compression method that cannot be read.'));
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser is too old to open Excel files. Please update it, or save the file as CSV.'));
    var stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function xml(files, name) {
    var e = files[name];
    if (!e) return Promise.resolve(null);
    return inflate(e).then(function (bytes) { return new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml'); });
  }
  function kids(node, local) { var out = []; if (!node) return out; for (var c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && c.localName === local) out.push(c); return out; }
  function all(node, local) { return node ? [].filter.call(node.getElementsByTagName('*'), function (n) { return n.localName === local; }) : []; }
  function textOf(si) { // shared string, ignoring phonetic guides
    var t = ''; all(si, 't').forEach(function (n) { var p = n.parentNode; if (p && p.localName === 'rPh') return; t += n.textContent; }); return t;
  }
  function colIndex(ref) { var m = /^([A-Z]+)/.exec(ref || ''), n = 0; if (!m) return -1; for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64); return n - 1; }
  var DATE_IDS = [14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58];
  function isDateFormat(id, code) {
    if (DATE_IDS.indexOf(id) >= 0) return true;
    if (!code) return false;
    var c = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
    return /[dy]/i.test(c) || (/m/i.test(c) && !/[h:s0#?]/i.test(c));
  }
  function serialToDate(n, d1904) {
    var ms = Math.round((n + (d1904 ? 1462 : 0)) * 86400000) + Date.UTC(1899, 11, 30);
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + C.pad(d.getUTCMonth() + 1, 2) + '-' + C.pad(d.getUTCDate(), 2);
  }
  function numText(v) { var n = Number(v); if (!isFinite(n)) return String(v); return String(parseFloat(n.toFixed(10))); }

  function read(buf, maxRows) {
    maxRows = maxRows || 20000;
    var files;
    try { files = unzipIndex(buf); } catch (e) { return Promise.reject(e); }
    if (files['EncryptedPackage'] || !files['xl/workbook.xml']) return Promise.reject(new Error(files['EncryptedPackage'] ? 'This Excel file is password-protected. Open it in Excel, remove the password, save and add it again.' : 'This file is not an Excel workbook (.xlsx).'));
    var wb, rels, sst = [], fmts = [], d1904 = false;
    return Promise.all([xml(files, 'xl/workbook.xml'), xml(files, 'xl/_rels/workbook.xml.rels'), xml(files, 'xl/sharedStrings.xml'), xml(files, 'xl/styles.xml')]).then(function (r) {
      wb = r[0]; rels = r[1];
      if (r[2]) sst = kids(r[2].documentElement, 'si').map(textOf);
      if (r[3]) {
        var custom = {}; all(r[3], 'numFmt').forEach(function (n) { custom[n.getAttribute('numFmtId')] = n.getAttribute('formatCode'); });
        var cellXfs = all(r[3], 'cellXfs')[0];
        fmts = kids(cellXfs, 'xf').map(function (x) { var id = Number(x.getAttribute('numFmtId') || 0); return isDateFormat(id, custom[id]); });
      }
      var pr = all(wb, 'workbookPr')[0]; d1904 = !!pr && /^(1|true)$/.test(pr.getAttribute('date1904') || '');
      var target = {}; all(rels, 'Relationship').forEach(function (n) { target[n.getAttribute('Id')] = n.getAttribute('Target'); });
      var sheets = all(wb, 'sheet').map(function (n) {
        var rid = n.getAttribute('r:id') || n.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        var t = target[rid] || ''; t = t.replace(/^\//, ''); if (t.indexOf('xl/') !== 0) t = 'xl/' + t;
        return { name: n.getAttribute('name'), hidden: /hidden/i.test(n.getAttribute('state') || ''), path: t };
      });
      return Promise.all(sheets.map(function (sh) {
        return xml(files, sh.path).then(function (doc) {
          var rows = [], truncated = false, merged = all(doc, 'mergeCell').length;
          if (doc) all(doc, 'row').forEach(function (rn) {
            var rIdx = Number(rn.getAttribute('r')) - 1; if (!(rIdx >= 0)) rIdx = rows.length;
            if (rIdx >= maxRows) { truncated = true; return; }
            var row = rows[rIdx] = rows[rIdx] || [];
            var next = 0;
            kids(rn, 'c').forEach(function (c) {
              var ci = colIndex(c.getAttribute('r')); if (ci < 0) ci = next; next = ci + 1;
              var t = c.getAttribute('t') || 'n', v = kids(c, 'v')[0], val = '';
              if (t === 's') val = v ? (sst[Number(v.textContent)] || '') : '';
              else if (t === 'inlineStr') val = textOf(kids(c, 'is')[0]);
              else if (t === 'str') val = v ? v.textContent : '';
              else if (t === 'b') val = v ? (v.textContent === '1' ? 'TRUE' : 'FALSE') : '';
              else if (t === 'e') val = v ? v.textContent : '';
              else if (t === 'd') val = v ? v.textContent.slice(0, 10) : '';
              else if (v) { var s = Number(c.getAttribute('s') || 0); val = fmts[s] && isFinite(Number(v.textContent)) ? serialToDate(Number(v.textContent), d1904) : numText(v.textContent); }
              row[ci] = val;
            });
          });
          for (var i = 0; i < rows.length; i++) { rows[i] = rows[i] || []; for (var j = 0; j < rows[i].length; j++) if (rows[i][j] == null) rows[i][j] = ''; }
          var formulasNoValue = doc ? all(doc, 'f').filter(function (f) { var v = kids(f.parentNode, 'v')[0]; return !v || v.textContent === ''; }).length : 0;
          return { name: sh.name, hidden: sh.hidden, rows: rows, truncated: truncated, merged: merged, formulasNoValue: formulasNoValue };
        });
      }));
    }).then(function (sheets) { return { sheets: sheets }; });
  }

  C.XLSX = { read: read, serialToDate: serialToDate, isDateFormat: isDateFormat };
})(typeof window !== 'undefined' ? window : globalThis);
/*
 * AR Recovery Desk — document classification, field extraction and validation (Stage 5).
 * Works on text lines that came from OCR or from a PDF's own text.
 * Rules only: nothing is guessed. A field that is not on the document stays empty.
 */
(function (global) {
  'use strict';
  var C = global.ARCore, IM = C.Import;

  var DOC_TYPES = {
    invoice: 'Customer invoice',
    credit_note: 'Credit note',
    statement: 'Statement of account',
    ageing_report: 'Aged receivables / ageing report',
    receipt: 'Payment receipt or remittance',
    purchase_order: 'Purchase order',
    supplier_bill: 'Supplier bill (money you owe)',
    unknown: 'Unknown document'
  };
  var FIELDS = [
    { key: 'invoice_number', label: 'Invoice number', req: true },
    { key: 'customer_name', label: 'Customer name', req: true },
    { key: 'invoice_date', label: 'Invoice date', req: true },
    { key: 'due_date', label: 'Due date', req: true },
    { key: 'currency', label: 'Currency', req: true },
    { key: 'original_amount', label: 'Invoice total (original amount)', req: true },
    { key: 'outstanding_amount', label: 'Amount outstanding (balance due)', req: false },
    { key: 'amount_paid', label: 'Amount paid', req: false },
    { key: 'payment_terms', label: 'Payment terms', req: false },
    { key: 'po_number', label: 'Purchase order number', req: false },
    { key: 'customer_contact', label: 'Customer contact', req: false },
    { key: 'customer_email', label: 'Customer email', req: false },
    { key: 'issuer', label: 'Issued by (letterhead)', req: false }
  ];

  function norm(t) { return String(t || '').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim(); }
  var AMT = /(?:HK\$|US\$|RMB|HKD|USD|CNY|EUR|GBP|SGD|\$|€|£|¥)?\s*\(?-?\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})|(?:HK\$|US\$|HKD|USD|\$)?\s*\(?-?\d+\.\d{2}\)?/g;
  function amountsIn(t) {
    var out = [], m; AMT.lastIndex = 0;
    while ((m = AMT.exec(t))) { var v = IM.parseMoney(m[0].trim().replace(/(\d)\s(?=\d{3}\b)/g, '$1,')); if (typeof v === 'number' && !isNaN(v)) out.push({ v: v, raw: m[0].trim(), idx: m.index }); }
    return out;
  }
  function lastAmount(t) { var a = amountsIn(t); return a.length ? a[a.length - 1] : null; }
  function dateIn(t, order) {
    var pats = [/\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}/, /\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}/, /\d{1,2}[\s-]+[A-Za-z]{3,9}[\s,-]+\d{2,4}/, /[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}/, /\d{4}年\d{1,2}月\d{1,2}日/];
    for (var i = 0; i < pats.length; i++) { var m = t.match(pats[i]); if (m) { var d = IM.parseDate(m[0].replace(/,/g, ' ').replace(/\s+/g, ' '), order || 'DMY'); return { raw: m[0], value: d }; } }
    return null;
  }

  function classify(lines, settings) {
    var all = lines.map(function (l) { return norm(l.text); }), up = all.join('\n').toUpperCase(), top = all.slice(0, 15).join('\n').toUpperCase();
    var reasons = [], type = 'unknown', company = norm(settings && settings.companyName).toUpperCase();
    var has = function (re, where) { return re.test(where || up); };
    if (has(/AGED (RECEIVABLES|DEBTORS)|A\/R AGING|AR AGEING|AGEING (REPORT|SUMMARY|DETAIL)|DEBTORS AGEING/)) { type = 'ageing_report'; reasons.push('Mentions an aged receivables / ageing report'); }
    else if (has(/CREDIT NOTE|CREDIT MEMO|貸記單/, top)) { type = 'credit_note'; reasons.push('Title says "Credit note"'); }
    else if (has(/STATEMENT OF ACCOUNT|ACCOUNT STATEMENT|月結單|STATEMENT\b/, top)) { type = 'statement'; reasons.push('Title says "Statement"'); }
    else if (has(/OFFICIAL RECEIPT|PAYMENT RECEIPT|REMITTANCE ADVICE|\bRECEIPT\b|收據/, top)) { type = 'receipt'; reasons.push('Title says receipt / remittance'); }
    else if (has(/PURCHASE ORDER\b(?!\s*(NO|NUMBER|#|:))/, top) && !has(/INVOICE/, top)) { type = 'purchase_order'; reasons.push('Title says "Purchase order"'); }
    else if (has(/TAX INVOICE|COMMERCIAL INVOICE|\bINVOICE\b|發票|發票編號/)) { type = 'invoice'; reasons.push('Mentions "Invoice"'); }
    if (type === 'invoice' && company) {
      // If our own company is the one being billed, this is a supplier bill, not money owed to us.
      var billIdx = all.findIndex(function (t) { return /^(bill(ed)? to|invoice to|sold to|customer|to)\b/i.test(t); });
      var billBlock = billIdx >= 0 ? all.slice(billIdx, billIdx + 3).join(' ').toUpperCase() : '';
      var head = all.slice(0, 3).join(' ').toUpperCase();
      if (billBlock.indexOf(company) >= 0 && head.indexOf(company) < 0) { type = 'supplier_bill'; reasons.push('"' + settings.companyName + '" appears as the party being billed, so this is a bill you owe'); }
      else if (head.indexOf(company) >= 0) reasons.push('Issued by ' + settings.companyName);
      else reasons.push('Issuer could not be confirmed as ' + settings.companyName);
    }
    return { type: type, label: DOC_TYPES[type], reasons: reasons };
  }

  // Look for "Label: value" on the same line, or the value on the next line.
  function findLabel(lines, re, pick, opts) {
    opts = opts || {};
    var hits = [];
    lines.forEach(function (l, i) {
      var t = norm(l.text), m = t.match(re);
      if (!m) return;
      var rest = t.slice(m.index + m[0].length).replace(/^[\s:：#.\-]+/, '');
      var v = rest ? pick(rest, l) : null;
      if (!rest && opts.nextLine && lines[i + 1]) { var n = norm(lines[i + 1].text); if (n) { v = pick(n, lines[i + 1]); if (v) v.lineObj = lines[i + 1]; } }
      if (v && ((v.value != null && v.value !== '') || v.invalid)) { v.lineObj = v.lineObj || l; hits.push(v); }
    });
    return hits;
  }
  function mk(value, raw, lineObj, extra) {
    var r = { value: value, raw: raw, src: lineObj ? lineObj.src : '', page: lineObj ? lineObj.page || 1 : null, conf: lineObj && lineObj.conf != null ? lineObj.conf : null, line: lineObj ? norm(lineObj.text) : '' };
    if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
    return r;
  }
  function settle(hits) {
    if (!hits.length) return null;
    var distinct = hits.filter(function (h, i) { return hits.findIndex(function (x) { return String(x.value) === String(h.value); }) === i; });
    hits.forEach(function (h) { delete h.lineObj; });
    var f = distinct[0]; f.status = distinct.length > 1 ? 'conflict' : 'found';
    if (distinct.length > 1) f.alternatives = distinct.slice(1).map(function (h) { return h.value; });
    return f;
  }

  function extract(lines, settings, opts) {
    opts = opts || {};
    var order = opts.dateOrder || 'DMY';
    lines = lines.filter(function (l) { return norm(l.text); });
    var F = {};
    var idRe = function (s) { var m = s.match(/^([A-Z0-9][A-Z0-9\-\/._]{1,30}[A-Z0-9])/i); return m && /\d/.test(m[1]) ? m[1] : null; };
    F.invoice_number = settle(findLabel(lines, /\b(tax\s+)?invoice\s*(no\.?|number|num|#|ref(erence)?)|\binv\s*(no\.?|#)|發票編號|發票號碼/i, function (s, l) { var v = idRe(s); return v ? mk(v, v, l) : null; }, { nextLine: true }));
    F.invoice_date = settle(findLabel(lines, /\b(invoice\s+date|date\s+of\s+invoice|issue\s+date|date\s+issued|發票日期)|^date\b/i, function (s, l) { var d = dateIn(s, order); return d && d.value ? mk(d.value, d.raw, l) : d ? mk('', d.raw, l, { invalid: true }) : null; }, { nextLine: true }));
    F.due_date = settle(findLabel(lines, /\b(due\s+date|payment\s+due(\s+date)?|due\s+on|pay\s+by|到期日)/i, function (s, l) { var d = dateIn(s, order); return d && d.value ? mk(d.value, d.raw, l) : d ? mk('', d.raw, l, { invalid: true }) : null; }, { nextLine: true }));
    F.payment_terms = settle(findLabel(lines, /\b(payment\s+terms|credit\s+terms|terms)\b/i, function (s, l) { var n = IM.parseTerms(s); return n != null ? mk(s.slice(0, 30), s.slice(0, 30), l, { days: n }) : null; }));
    F.po_number = settle(findLabel(lines, /\b(p\.?\s?o\.?\s*(no\.?|number|#)|purchase\s+order\s*(no\.?|number|#)?|customer\s+po)/i, function (s, l) { var v = idRe(s); return v ? mk(v, v, l) : null; }));
    F.customer_name = settle(findLabel(lines, /^(bill(ed)?\s+to|invoice\s+to|sold\s+to|customer(\s+name)?|client|客戶(名稱)?)\b|^(bill(ed)?\s+to|customer|客戶)[:：]/i, function (s, l) {
      var v = s.replace(/\s{2,}.*$/, '').trim(); if (!v || /^(attn|attention|address)/i.test(v) || v.length < 3) return null; return mk(v, v, l);
    }, { nextLine: true }));
    F.customer_contact = settle(findLabel(lines, /^(attn|attention|contact)\b\.?/i, function (s, l) { var v = s.split(/,/)[0].trim(); return v ? mk(v, v, l) : null; }));
    var emails = []; lines.forEach(function (l) { var m = norm(l.text).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i); if (m) emails.push(mk(m[0], m[0], l)); });
    F.customer_email = emails.length ? settle(emails) : null;
    // Amounts: total vs. balance due are different things and are kept apart.
    var totalHits = [], dueHits = [], paidHits = [];
    lines.forEach(function (l) {
      var t = norm(l.text), a = lastAmount(t); if (!a) return;
      if (/\b(sub\s*-?\s*total|total\s+tax|tax\s+total|vat|gst)\b/i.test(t)) return;
      if (/\b(balance\s+due|amount\s+due|amount\s+outstanding|outstanding\s+balance|balance\s+outstanding|total\s+due|amount\s+payable\s+now|尚欠)/i.test(t)) dueHits.push(mk(a.v, a.raw, l));
      else if (/\b(amount\s+paid|less\s+payment|payments?\s+received|paid\s+to\s+date|deposit\s+received)\b/i.test(t)) paidHits.push(mk(Math.abs(a.v), a.raw, l));
      else if (/\b(grand\s+total|invoice\s+total|total\s+amount|total(\s+(hkd|usd|cny|rmb|eur|gbp))?|總額|合計)\b/i.test(t)) totalHits.push(mk(a.v, a.raw, l));
    });
    var pref = totalHits.filter(function (h) { return /grand\s+total|invoice\s+total|total\s+amount/i.test(h.line); });
    F.original_amount = settle(pref.length ? pref : totalHits.length ? [totalHits[totalHits.length - 1]] : []);
    F.outstanding_amount = settle(dueHits);
    F.amount_paid = settle(paidHits);
    // Currency: explicit codes or symbols near amounts
    var curCount = {};
    lines.forEach(function (l) {
      var t = norm(l.text).toUpperCase();
      [['HKD', /\bHKD\b|HK\$|港幣|港元/], ['USD', /\bUSD\b|US\$/], ['CNY', /\bCNY\b|\bRMB\b|人民幣/], ['EUR', /\bEUR\b|€/], ['GBP', /\bGBP\b|£/], ['SGD', /\bSGD\b|S\$/], ['JPY', /\bJPY\b/]].forEach(function (c) { if (c[1].test(t)) { curCount[c[0]] = curCount[c[0]] || { n: 0, l: l }; curCount[c[0]].n++; } });
    });
    var curs = Object.keys(curCount).sort(function (a, b) { return curCount[b].n - curCount[a].n; });
    F.currency = curs.length ? mk(curs[0], curs[0], curCount[curs[0]].l, { status: curs.length > 1 ? 'conflict' : 'found', alternatives: curs.slice(1) }) : null;
    var first = lines[0]; F.issuer = first ? mk(norm(first.text), norm(first.text), first, { status: 'found' }) : null;

    // Due date from terms (marked as calculated, needs checking)
    if (!F.due_date && F.invoice_date && F.invoice_date.value && F.payment_terms) {
      F.due_date = { value: C.addDays(F.invoice_date.value, F.payment_terms.days), raw: '', src: 'calculated', status: 'calculated', note: 'Calculated: invoice date + ' + F.payment_terms.days + ' days (' + F.payment_terms.value + ')' };
    }
    // Line items check
    var items = [], inTable = false, totalLine = F.original_amount ? F.original_amount.line : null;
    lines.forEach(function (l) {
      var t = norm(l.text);
      if (/\b(description|details|item|particulars|service)\b/i.test(t) && /amount|hkd|usd|price/i.test(t)) { inTable = true; return; }
      if (!inTable) return;
      if (t === totalLine || /\b(total|balance|paid|due|tax|vat)\b/i.test(t)) { inTable = false; return; }
      var a = lastAmount(t); if (a && /[A-Za-z一-鿿]/.test(t.slice(0, a.idx))) items.push(a.v);
    });
    var issues = [];
    var add = function (level, field, msg) { issues.push({ level: level, field: field, msg: msg }); };
    FIELDS.forEach(function (f) {
      var v = F[f.key];
      if (!v) { F[f.key] = { value: '', status: 'missing' }; if (f.req) add('error', f.key, f.label + ' was not found on the document. It must be entered by a person (it is never guessed).'); return; }
      if (!v.status) v.status = 'found';
      if (v.invalid) { v.status = 'invalid'; add('error', f.key, f.label + ' "' + v.raw + '" is not a real date.'); }
      if (v.status === 'conflict') add('warning', f.key, f.label + ': different values found on the document (' + [v.value].concat(v.alternatives || []).join(' / ') + '). Please choose the right one.');
      if (v.status === 'calculated') add('warning', f.key, v.note + '. Please check against the document.');
      if (v.conf != null && v.conf < 70 && v.status !== 'missing') add('warning', f.key, f.label + ' comes from a line OCR read with only ' + v.conf + '% confidence. Check it carefully.');
    });
    if (F.outstanding_amount.status === 'missing') add('info', 'outstanding_amount', 'The document does not state a balance due. The amount outstanding is NOT assumed to equal the invoice total: it comes from an ageing report or is entered by a person.');
    if (F.invoice_date.value && F.due_date.value && F.due_date.value < F.invoice_date.value) add('error', 'due_date', 'Due date is before the invoice date.');
    if (typeof F.original_amount.value === 'number' && F.original_amount.value <= 0) add('error', 'original_amount', 'Invoice total is zero or negative.');
    if (typeof F.outstanding_amount.value === 'number' && typeof F.original_amount.value === 'number' && F.outstanding_amount.value > F.original_amount.value + 0.005) add('error', 'outstanding_amount', 'Balance due is larger than the invoice total.');
    if (typeof F.amount_paid.value === 'number' && typeof F.original_amount.value === 'number' && typeof F.outstanding_amount.value === 'number' && Math.abs(F.original_amount.value - F.amount_paid.value - F.outstanding_amount.value) > 0.01) add('warning', 'amount_paid', 'Total minus amount paid does not equal the balance due on the document.');
    var itemsCheck = null;
    if (items.length && typeof F.original_amount.value === 'number') {
      var s = C.round2(C.sum(items, function (x) { return x; }));
      itemsCheck = { count: items.length, sum: s, matches: Math.abs(s - F.original_amount.value) < 0.01 };
      if (!itemsCheck.matches) add('warning', 'original_amount', 'The ' + items.length + ' line amounts add up to ' + s.toFixed(2) + ', not the total ' + F.original_amount.value.toFixed(2) + '. One of the numbers may have been misread, or there are charges not listed.');
    }
    var found = FIELDS.filter(function (f) { return f.req && F[f.key].status !== 'missing'; }).length;
    return { fields: F, issues: issues, itemsCheck: itemsCheck, requiredFound: found, requiredTotal: FIELDS.filter(function (f) { return f.req; }).length, verified: false };
  }

  function analyseDocument(lines, settings, opts) {
    var cls = classify(lines, settings);
    var ex = extract(lines, settings, opts);
    ex.type = cls.type; ex.typeLabel = cls.label; ex.typeReasons = cls.reasons;
    var note = {
      credit_note: 'A credit note reduces what a customer owes. It is never imported as a debt to chase.',
      statement: 'A statement lists several invoices. Use an ageing report (Excel/CSV) to import balances, or add the individual invoices.',
      ageing_report: 'This looks like an ageing report. Ageing reports are best imported from Excel or CSV, which are read exactly rather than by OCR.',
      receipt: 'A receipt or remittance is evidence of a payment. It is not recorded as cash received automatically; record payments in Invoice Management after checking.',
      purchase_order: 'A purchase order is not an invoice and creates no balance.',
      supplier_bill: 'This is a bill your company owes (accounts payable). AR Recovery Desk only tracks money customers owe you, so it will not be imported.',
      unknown: 'The document type could not be recognised. A person must confirm what it is before anything is used.'
    }[cls.type];
    if (note) ex.issues.unshift({ level: cls.type === 'unknown' ? 'warning' : 'info', field: 'type', msg: note });
    ex.importable = cls.type === 'invoice' && !ex.issues.some(function (i) { return i.level === 'error'; });
    return ex;
  }

  // Re-check the values after a person has corrected them (Stage 6).
  function validateValues(type, v) {
    var issues = [], add = function (level, field, msg) { issues.push({ level: level, field: field, msg: msg }); };
    if (type !== 'invoice') add('error', 'type', 'Only customer invoices can be approved for import. This document is marked as: ' + (DOC_TYPES[type] || type) + '.');
    FIELDS.forEach(function (f) { if (f.req && (v[f.key] === '' || v[f.key] == null)) add('error', f.key, f.label + ' is empty. Enter it from the document.'); });
    ['invoice_date', 'due_date'].forEach(function (k) { if (v[k] && !C.isDateStr(v[k])) add('error', k, 'Not a valid date.'); });
    if (v.invoice_date && v.due_date && v.due_date < v.invoice_date) add('error', 'due_date', 'Due date is before the invoice date.');
    ['original_amount', 'outstanding_amount', 'amount_paid'].forEach(function (k) { if (v[k] !== '' && v[k] != null && (typeof v[k] !== 'number' || isNaN(v[k]))) add('error', k, 'Not a valid amount.'); });
    if (typeof v.original_amount === 'number' && v.original_amount <= 0) add('error', 'original_amount', 'Invoice total must be more than zero.');
    if (typeof v.outstanding_amount === 'number' && v.outstanding_amount < 0) add('error', 'outstanding_amount', 'Amount outstanding cannot be negative.');
    if (typeof v.outstanding_amount === 'number' && typeof v.original_amount === 'number' && v.outstanding_amount > v.original_amount + 0.005) add('error', 'outstanding_amount', 'Amount outstanding is larger than the invoice total.');
    if (typeof v.amount_paid === 'number' && typeof v.original_amount === 'number' && typeof v.outstanding_amount === 'number' && Math.abs(v.original_amount - v.amount_paid - v.outstanding_amount) > 0.01) add('warning', 'amount_paid', 'Total minus amount paid does not equal the amount outstanding.');
    if (v.currency && !/^[A-Z]{3}$/.test(v.currency)) add('error', 'currency', 'Use a 3-letter currency code.');
    if (v.outstanding_amount === '' || v.outstanding_amount == null) add('info', 'outstanding_amount', 'No amount outstanding yet. It will come from a matching ageing report (Stage 7) or must be entered by you; it is never assumed to equal the total.');
    return issues;
  }

  C.DocX = { validateValues: validateValues, DOC_TYPES: DOC_TYPES, FIELDS: FIELDS, classify: classify, extract: extract, analyseDocument: analyseDocument, amountsIn: amountsIn, dateIn: dateIn };
})(typeof window !== 'undefined' ? window : globalThis);
  /* =========================================================
   * DOCUMENT CENTRE — Stage 7: duplicate detection and matching
   * Compares invoice documents with each other, with ageing report rows
   * and with invoices already in the app. Pure functions, no DOM.
   * Nothing is merged or overwritten here: uncertain results are left
   * for a person to decide.
   * ======================================================= */
(function (global) {
  'use strict';
  var C = global.ARCore, IM = C.Import;
    function numKey(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
    // Characters OCR often confuses. Used only to suggest a *possible* match, never a sure one.
    function looseKey(s) { return numKey(s).replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2'); }
    function bigrams(s) { var out = {}, n = 0; s = s.replace(/\s+/g, ''); for (var i = 0; i < s.length - 1; i++) { var b = s.substr(i, 2); out[b] = (out[b] || 0) + 1; n++; } return { m: out, n: n }; }
    function similarity(a, b) {
      var x = IM.normCustomer(a), y = IM.normCustomer(b);
      if (!x || !y) return 0;
      if (x === y) return 1;
      var A = bigrams(x), B = bigrams(y), common = 0;
      Object.keys(A.m).forEach(function (k) { if (B.m[k]) common += Math.min(A.m[k], B.m[k]); });
      var dice = A.n + B.n ? 2 * common / (A.n + B.n) : 0;
      var shorter = x.length < y.length ? x : y, longer = shorter === x ? y : x;
      if (shorter.length >= 6 && longer.indexOf(shorter) >= 0) dice = Math.max(dice, 0.8);
      return Math.round(dice * 100) / 100;
    }
    var SAME = 1, POSSIBLE = 0.6;

    function matchCustomer(name, customers) {
      if (!String(name || '').trim()) return { status: 'missing', candidates: [] };
      var scored = customers.map(function (c) { return { c: c, score: similarity(name, c.name) }; }).filter(function (s) { return s.score >= POSSIBLE; })
        .sort(function (a, b) { return b.score - a.score; });
      if (scored.length && scored[0].score >= SAME) return { status: 'existing', customer: scored[0].c, score: 1, candidates: scored.slice(0, 3) };
      if (scored.length) return { status: 'possible', customer: scored[0].c, score: scored[0].score, candidates: scored.slice(0, 3) };
      return { status: 'new', candidates: [] };
    }
    function amt(v) { return typeof v === 'number' && !isNaN(v) ? v : null; }
    function sameAmt(a, b) { return a != null && b != null && Math.abs(a - b) < 0.005; }
    function diff(field, label, a, b, level, note) { return { field: field, label: label, doc: a, other: b, level: level, note: note || '' }; }

    // Compare document details with an ageing report row.
    function compareReport(d, r) {
      var out = [];
      var cs = similarity(d.customer_name, r.customer);
      if (cs < SAME) out.push(diff('customer_name', 'Customer', d.customer_name, r.customer, cs >= POSSIBLE ? 'review' : 'conflict', cs >= POSSIBLE ? 'Names are similar but not the same.' : 'Different customer names.'));
      if (d.currency && r.currency && d.currency !== r.currency) out.push(diff('currency', 'Currency', d.currency, r.currency, 'conflict'));
      if (d.invoice_date && r.invoiceDate && d.invoice_date !== r.invoiceDate) out.push(diff('invoice_date', 'Invoice date', d.invoice_date, r.invoiceDate, 'conflict'));
      if (d.due_date && r.dueDate && d.due_date !== r.dueDate) out.push(diff('due_date', 'Due date', d.due_date, r.dueDate, 'review', 'Due dates differ. The document may show a calculated date.'));
      var total = amt(d.original_amount), rOrig = r.originalFromFile ? amt(r.original) : null, rOut = amt(r.outstanding);
      if (total != null && rOrig != null && !sameAmt(total, rOrig)) out.push(diff('original_amount', 'Invoice total', total, rOrig, 'conflict'));
      if (total != null && rOut != null && rOut > total + 0.005) out.push(diff('outstanding_amount', 'Amount outstanding', amt(d.outstanding_amount), rOut, 'conflict', 'The report balance is larger than the invoice total on the document.'));
      else if (amt(d.outstanding_amount) != null && rOut != null && !sameAmt(amt(d.outstanding_amount), rOut)) out.push(diff('outstanding_amount', 'Amount outstanding', amt(d.outstanding_amount), rOut, 'info', 'Balances differ. A payment may have been received after the document was issued; the ageing report is usually newer.'));
      return out;
    }
    function compareApp(d, a) {
      var out = [];
      var cs = similarity(d.customer_name, a.customerName);
      if (cs < SAME) out.push(diff('customer_name', 'Customer', d.customer_name, a.customerName, cs >= POSSIBLE ? 'review' : 'conflict'));
      if (d.currency && a.currency && d.currency !== a.currency) out.push(diff('currency', 'Currency', d.currency, a.currency, 'conflict'));
      if (d.invoice_date && a.invoiceDate && d.invoice_date !== a.invoiceDate) out.push(diff('invoice_date', 'Invoice date', d.invoice_date, a.invoiceDate, 'conflict'));
      if (d.due_date && a.dueDate && d.due_date !== a.dueDate) out.push(diff('due_date', 'Due date', d.due_date, a.dueDate, 'review'));
      if (amt(d.original_amount) != null && a.amount != null && !sameAmt(amt(d.original_amount), a.amount)) out.push(diff('original_amount', 'Invoice total', amt(d.original_amount), a.amount, 'conflict'));
      return out;
    }

    /*
     * input = {
     *   docs:    [{ id, name, approved, values:{invoice_number, customer_name, ...}, decisions:{report:{key,choice}, customer:{name,choice,customerId}} }],
     *   reports: [{ key, docId, fileName, sheet, line, number, customer, currency, invoiceDate, dueDate, original, originalFromFile, outstanding, kind, errors:[] }],
     *   invoices:[{ id, customerName, currency, amount, outstanding, invoiceDate, dueDate }],
     *   customers:[{ id, name }]
     * }
     */
    function run(input) {
      var reports = input.reports || [], invoices = input.invoices || [], customers = input.customers || [];
      var byNum = {}, byLoose = {};
      reports.forEach(function (r) { var k = numKey(r.number); if (!k) return; (byNum[k] = byNum[k] || []).push(r); (byLoose[looseKey(r.number)] = byLoose[looseKey(r.number)] || []).push(r); });
      var appByNum = {}; invoices.forEach(function (a) { appByNum[numKey(a.id)] = a; });
      var docByNum = {}; input.docs.forEach(function (d) { var k = numKey(d.values.invoice_number); if (k) (docByNum[k] = docByNum[k] || []).push(d); });
      var usedRows = {};

      var results = input.docs.map(function (d) {
        var v = d.values, k = numKey(v.invoice_number), dec = d.decisions || {};
        var res = { id: d.id, name: d.name, approved: !!d.approved, number: v.invoice_number || '', customerName: v.customer_name || '', currency: v.currency || '', total: amt(v.original_amount), notes: [] };

        // 1. Same invoice in other documents of this session
        var others = k ? (docByNum[k] || []).filter(function (o) { return o.id !== d.id; }) : [];
        res.duplicates = others.map(function (o) {
          var same = similarity(o.values.customer_name, v.customer_name) >= SAME && sameAmt(amt(o.values.original_amount), amt(v.original_amount)) && (o.values.currency || '') === (v.currency || '');
          return { id: o.id, name: o.name, same: same };
        });

        // 2. Already in AR Recovery Desk?
        var a = k ? appByNum[k] : null;
        if (a) { var ad = compareApp(v, a); res.app = { status: ad.length ? 'different' : 'same', inv: a, diffs: ad }; }
        else res.app = { status: 'none' };

        // 3. Ageing report rows
        var cands = k ? (byNum[k] || []) : [], loose = false;
        if (!cands.length && k) { cands = byLoose[looseKey(v.invoice_number)] || []; loose = cands.length > 0; }
        var R = { status: 'none', candidates: cands, loose: loose };
        if (!k) R.status = 'no_number';
        else if (cands.length === 1) {
          var r = cands[0], ds = compareReport(v, r);
          R.row = r; R.diffs = ds;
          var conflicts = ds.filter(function (x) { return x.level === 'conflict'; }), review = ds.filter(function (x) { return x.level === 'review'; });
          if (loose) R.status = 'possible', R.reason = 'The invoice number only matches if some characters were misread (for example O and 0).';
          else if (ds.some(function (x) { return x.field === 'customer_name'; })) R.status = 'possible', R.reason = 'Same invoice number, but the customer name is not the same.';
          else if (conflicts.length) R.status = 'differences', R.reason = 'Same invoice number and customer, but ' + conflicts.map(function (x) { return x.label.toLowerCase(); }).join(', ') + ' ' + (conflicts.length > 1 ? 'differ' : 'differs') + '.';
          else if (review.length) R.status = 'differences', R.reason = review.map(function (x) { return x.note || x.label + ' differs.'; }).join(' ');
          else R.status = 'matched';
        } else if (cands.length > 1) { R.status = 'possible'; R.reason = 'The ageing reports have ' + cands.length + ' rows with this invoice number.'; }
        // A person's decision
        if (dec.report && dec.report.choice) {
          var chosen = cands.filter(function (r) { return r.key === dec.report.key; })[0];
          if (dec.report.choice === 'confirm' && chosen) { R.status = 'confirmed'; R.row = chosen; R.diffs = compareReport(v, chosen); }
          else if (dec.report.choice === 'reject' && (chosen || !cands.length || cands.some(function (r) { return r.key === dec.report.key; }))) { R.status = 'rejected'; R.row = null; }
        }
        R.needsDecision = R.status === 'possible' || R.status === 'differences';
        if (R.row && (R.status === 'matched' || R.status === 'confirmed')) usedRows[R.row.key] = true;
        if (R.row && R.status === 'differences') usedRows[R.row.key] = true;
        res.report = R;

        // 4. Customer in the app
        var M = matchCustomer(v.customer_name, customers);
        if (dec.customer && dec.customer.name === v.customer_name && dec.customer.choice) {
          if (dec.customer.choice === 'existing') { var cc = customers.filter(function (c) { return c.id === dec.customer.customerId; })[0]; if (cc) M = { status: 'confirmed_existing', customer: cc, score: M.score, candidates: M.candidates }; }
          else if (dec.customer.choice === 'new') M = { status: 'confirmed_new', candidates: M.candidates, score: M.score };
        }
        M.needsDecision = M.status === 'possible';
        res.customer = M;

        // 5. Which balance would be used. Never the invoice total.
        var useReport = R.row && (R.status === 'matched' || R.status === 'confirmed');
        if (useReport && amt(R.row.outstanding) != null) res.outstanding = { value: R.row.outstanding, src: 'report', label: 'From ageing report', where: R.row.fileName + (R.row.sheet ? ' [' + R.row.sheet + ']' : '') + ', row ' + R.row.line };
        else if (amt(v.outstanding_amount) != null) res.outstanding = { value: v.outstanding_amount, src: 'document', label: 'From the document (balance due)', where: d.name };
        else res.outstanding = { value: null, src: 'none', label: 'Unknown', where: '', note: 'The document shows no balance due and no ageing report row was matched. The total is not assumed to be outstanding.' };

        // Overall
        var needs = [];
        if (R.needsDecision) needs.push('report');
        if (M.needsDecision) needs.push('customer');
        if (res.app.status !== 'none') needs.push('app');
        if (res.duplicates.length) needs.push('duplicate');
        res.needs = needs;
        if (res.app.status !== 'none') res.overall = res.app.status === 'same' ? { label: 'Already in AR Recovery Desk', tone: 'neutral' } : { label: 'Already in app with different details', tone: 'alert' };
        else if (res.duplicates.length) res.overall = { label: res.duplicates.every(function (x) { return x.same; }) ? 'Duplicate copy of another document' : 'Same number as another document', tone: 'attention' };
        else if (needs.length) res.overall = { label: 'Needs your decision', tone: 'attention' };
        else if (res.outstanding.src === 'none') res.overall = { label: 'Balance unknown', tone: 'attention' };
        else if (R.status === 'matched' || R.status === 'confirmed') res.overall = { label: R.status === 'confirmed' ? 'Matched (confirmed by you)' : 'Matched to ageing report', tone: 'positive' };
        else res.overall = { label: 'Not in any ageing report', tone: 'info' };
        return res;
      });

      var unmatched = reports.filter(function (r) { return !usedRows[r.key] && !results.some(function (x) { return x.report.candidates.indexOf(r) >= 0; }); });
      var summary = {
        documents: results.length,
        matched: results.filter(function (x) { return x.report.status === 'matched' || x.report.status === 'confirmed'; }).length,
        needDecision: results.filter(function (x) { return x.report.needsDecision || x.customer.needsDecision; }).length,
        duplicates: results.filter(function (x) { return x.duplicates.length; }).length,
        inApp: results.filter(function (x) { return x.app.status !== 'none'; }).length,
        reportRows: reports.length, reportRowsWithoutDocument: unmatched.length
      };
      return { results: results, unmatchedRows: unmatched, summary: summary };
    }

    C.Match = { numKey: numKey, looseKey: looseKey, similarity: similarity, matchCustomer: matchCustomer, compareReport: compareReport, run: run, SAME: SAME, POSSIBLE: POSSIBLE };
})(typeof window !== 'undefined' ? window : globalThis);

  /* =========================================================
   * 7. USER INTERFACE
   * ======================================================= */
  if (typeof document === 'undefined') return; // allows the core to be tested outside a browser

  var C = Core;
  var state = null, ctx = null, storageOK = true;
  var ui = {
    route: 'overview',
    inv: { q: '', ageing: 'all', risk: 'all', customer: 'all', sort: 'days_desc', importId: '' },
    asst: { id: '', recShown: {}, draft: null },
    cust: { q: '', sort: 'overdue_desc' },
    prom: {},
    disp: { type: 'all', status: 'active' },
    rep: { period: 'this_month', from: '', to: '', view: 'summary' },
    search: '', notifOpen: false
  };
  var ROUTES = [
    ['overview', 'Overview', 'overview'],
    ['invoices', 'Invoice Management', 'invoices'],
    ['assistant', 'Recovery Assistant', 'assistant'],
    ['customers', 'Customer Accounts', 'customers'],
    ['promises', 'Promise-to-Pay', 'promise'],
    ['disputes', 'Dispute Management', 'dispute'],
    ['reports', 'Recovery Reports', 'reports'],
    ['documents', 'Document Centre', 'folder'],
    ['import', 'Data Import', 'upload'],
    ['settings', 'Settings', 'settings']
  ];

  var ICONS = {
    overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    invoices: '<path d="M6 2.5h8.5L19 7v14.5H6z"/><path d="M14 2.5V7h5"/><path d="M9 12.5h7M9 16.5h7"/>',
    assistant: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    customers: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.9.7 3.1 2.4 3.5 5.2"/>',
    promise: '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><path d="M8.5 15l2.3 2.3 4.7-4.6"/>',
    dispute: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.3v.2"/>',
    reports: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9"/><path d="M10.2 20.5a2 2 0 0 0 3.6 0"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 21h16"/>',
    folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 8.7V18.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M3 10h18"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    sheet: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6L20.5 8.5"/><path d="M20.5 3.5v5h-5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.2"/>',
    cash: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    note: '<path d="M4 4h16v12l-4 4H4z"/><path d="M16 20v-4h4M8 9h8M8 13h5"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    warn: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.3v.2"/>'
  };
  function icon(n, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICONS[n] || '') + '</svg>';
  }
  var esc = C.esc, fmtDate = C.fmtDate, plural = C.plural;

  /* ---------- storage ---------- */
  function mergeSettings(s) {
    var d = JSON.parse(JSON.stringify(C.DEFAULT_SETTINGS));
    s = s || {};
    Object.keys(d).forEach(function (k) {
      if (s[k] === undefined) return;
      if (typeof d[k] === 'object') Object.keys(d[k]).forEach(function (kk) { if (s[k] && s[k][kk] !== undefined && isFinite(Number(s[k][kk]))) d[k][kk] = Number(s[k][kk]); });
      else d[k] = s[k];
    });
    return d;
  }
  function isValidState(s) {
    return s && s.version === C.DATA_VERSION && ['customers', 'invoices', 'payments', 'followups', 'promises', 'disputes'].every(function (k) { return Array.isArray(s[k]); });
  }
  function loadState() {
    var raw = null;
    try { raw = global.localStorage.getItem(C.STORAGE_KEY); } catch (e) { storageOK = false; }
    if (raw) {
      try {
        var s = JSON.parse(raw);
        if (isValidState(s)) { s.settings = mergeSettings(s.settings); s.counters = s.counters || {}; return { s: s, seeded: false }; }
      } catch (e) { /* fall through to fresh seed */ }
      return { s: C.generateDemoData(), seeded: true, recovered: true };
    }
    return { s: C.generateDemoData(), seeded: true };
  }
  function save() {
    try { global.localStorage.setItem(C.STORAGE_KEY, JSON.stringify(state)); storageOK = true; return true; }
    catch (e) { storageOK = false; toast('Could not save to this browser\'s storage. Changes will be lost when you close the page.', 'error'); return false; }
  }
  function commit(msg, type) { save(); render(); if (msg) toast(msg, type || 'success'); }
  function nextId(kind, prefix, width) {
    state.counters[kind] = (state.counters[kind] || 0) + 1;
    var id = prefix + C.pad(state.counters[kind], width);
    return id;
  }

  /* ---------- formatting ---------- */
  function money(hkd, dp) {
    var cur = state.settings.currency === 'USD' ? 'USD' : 'HKD';
    var v = cur === 'USD' ? hkd / C.HKD_PER_USD : hkd;
    var f = new Intl.NumberFormat('en-US', { minimumFractionDigits: dp === 0 ? 0 : 2, maximumFractionDigits: dp === 0 ? 0 : 2 }).format(v);
    return (cur === 'USD' ? 'US$' : 'HK$') + f;
  }
  function badge(text, tone) { return '<span class="badge badge-' + (tone || 'neutral') + '">' + esc(text) + '</span>'; }
  function riskBadge(cat, score) {
    if (cat === 'Settled') return '<span class="badge badge-positive">Settled</span>';
    var tone = { Low: 'low', Medium: 'medium', High: 'high', Critical: 'critical' }[cat] || 'neutral';
    return '<span class="badge badge-risk badge-' + tone + '"><span class="dot"></span>' + esc(cat) + (score != null ? ' · ' + score : '') + '</span>';
  }
  function statusBadge(st) { return badge(st.label, st.tone); }
  function daysText(r) {
    if (r.isPaid) return '<span class="muted">Paid</span>';
    if (r.daysOverdue > 0) return '<strong class="' + (r.daysOverdue > 60 ? 'text-red' : '') + '">' + r.daysOverdue + '</strong>';
    return '<span class="muted">Due in ' + (-r.daysToDueNeg) + 'd</span>';
  }
  function pageHeader(title, text, actions) {
    return '<header class="page-head"><div><h1>' + esc(title) + '</h1><p class="page-intro">' + text + '</p></div>' + (actions ? '<div class="page-actions">' + actions + '</div>' : '') + '</header>';
  }
  function btn(label, action, opts) {
    opts = opts || {};
    var attrs = ' data-action="' + action + '"';
    if (opts.id) attrs += ' data-id="' + esc(opts.id) + '"';
    if (opts.arg) attrs += ' data-arg="' + esc(opts.arg) + '"';
    if (opts.domId) attrs += ' id="' + opts.domId + '"';
    if (opts.disabled) attrs += ' disabled aria-disabled="true"';
    if (opts.title) attrs += ' title="' + esc(opts.title) + '"';
    return '<button type="button" class="btn btn-' + (opts.kind || 'secondary') + (opts.small ? ' btn-sm' : '') + '"' + attrs + '>' + (opts.icon ? icon(opts.icon) : '') + '<span>' + esc(label) + '</span></button>';
  }
  function card(title, body, opts) {
    opts = opts || {};
    return '<section class="card ' + (opts.cls || '') + '">' + (title ? '<div class="card-head"><h2>' + esc(title) + '</h2>' + (opts.side || '') + '</div>' : '') + '<div class="card-body">' + body + '</div></section>';
  }
  function empty(title, text, action, ic) {
    if (!ic) ic = /invoice/i.test(title) ? 'invoices' : /promise/i.test(title) ? 'promise' : /dispute|issue/i.test(title) ? 'dispute' : /customer/i.test(title) ? 'customers' : /report|activity|nothing to report/i.test(title) ? 'reports' : 'info';
    return '<div class="empty"><span class="empty-badge">' + icon(ic, 'empty-ic') + '</span>' + '<p class="empty-title">' + esc(title) + '</p><p class="empty-text">' + text + '</p>' + (action || '') + '</div>';
  }
  function kpi(label, value, sub, tone, action, size) {
    value = String(value).replace(/^(HK\$|US\$)/, '<span class="cur">$1</span>');
    var tag = action ? 'button type="button" data-action="' + action.a + '" data-arg="' + esc(action.arg || '') + '"' : 'div';
    return '<' + tag + ' class="kpi' + (size ? ' kpi-' + size : '') + (tone ? ' kpi-' + tone : '') + (action ? ' kpi-link' : '') + '"><span class="kpi-label">' + esc(label) + (action ? icon('chevron', 'kpi-go') : '') + '</span><span class="kpi-value">' + value + '</span>' + (sub ? '<span class="kpi-sub">' + sub + '</span>' : '') + '</' + (action ? 'button' : 'div') + '>';
  }
  function demoTag() { return '<span class="intel-tag">' + icon('assistant') + 'Demo Recovery Intelligence</span>'; }
  function options(list, sel) {
    return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }
  function field(label, control, hint, idFor) {
    return '<div class="field"><label' + (idFor ? ' for="' + idFor + '"' : '') + '>' + esc(label) + '</label>' + control + (hint ? '<p class="hint">' + hint + '</p>' : '') + '</div>';
  }
  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }

  /* ---------- toasts ---------- */
  function toast(msg, type) {
    var root = document.getElementById('toasts');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'success');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = icon(type === 'error' ? 'warn' : type === 'info' ? 'info' : 'check') + '<span>' + esc(msg) + '</span>';
    root.appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 300); }, type === 'error' ? 6000 : 3800);
  }

  /* ---------- modal ---------- */
  var modalStack = [];
  function openModal(title, body, footer, size) {
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-backdrop" data-backdrop="1"><div class="modal ' + (size || '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<div class="modal-head"><h2 id="modal-title">' + esc(title) + '</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">' + icon('close') + '</button></div>' +
      '<div class="modal-body">' + body + '</div>' + (footer ? '<div class="modal-foot">' + footer + '</div>' : '') + '</div></div>';
    root.classList.add('open');
    document.body.classList.add('modal-open');
    var first = root.querySelector('.modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea');
    (first || root.querySelector('.modal')).focus && setTimeout(function () { (first || root.querySelector('[data-action=close-modal]')).focus(); }, 30);
  }
  function closeModal() {
    var root = document.getElementById('modal-root');
    root.innerHTML = ''; root.classList.remove('open'); document.body.classList.remove('modal-open');
    modalStack = [];
  }
  function confirmBox(title, message, confirmLabel, onYes, danger) {
    pendingConfirm = onYes;
    openModal(title, '<p class="confirm-text">' + message + '</p>',
      btn('Cancel', 'close-modal') + btn(confirmLabel, 'confirm-yes', { kind: danger ? 'danger' : 'primary' }), 'modal-sm');
  }
  var pendingConfirm = null;
  function formError(msg) {
    var box = document.getElementById('form-error');
    if (box) { box.textContent = msg; box.hidden = false; box.scrollIntoView && box.scrollIntoView({ block: 'nearest' }); }
    else toast(msg, 'error');
  }
  var formErrorBox = '<div id="form-error" class="form-error" role="alert" hidden></div>';

  /* ---------- downloads & clipboard ---------- */
  function download(filename, text, mime) {
    var blob = new Blob(['﻿' + text], { type: (mime || 'text/csv') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
  }
  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    }
    if (navigator.clipboard && global.isSecureContext !== false) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  /* ---------- activity feed (derived from the records) ---------- */
  function activities(limit) {
    var items = [];
    function push(date, ts, kind, text, invId) { items.push({ date: date, ts: ts || 0, kind: kind, text: text, invId: invId }); }
    state.payments.forEach(function (p) {
      var r = ctx.inv[p.invoiceId]; if (!r) return;
      push(p.date, p.ts, 'payment', 'Payment of ' + money(p.amount) + ' received from ' + r.customer.name + ' for ' + p.invoiceId, p.invoiceId);
    });
    state.followups.forEach(function (f) {
      var r = ctx.inv[f.invoiceId]; if (!r) return;
      push(f.date, f.ts, f.outcome === 'no_response' ? 'noreply' : 'followup', C.CHANNELS[f.channel] + ' follow-up with ' + r.customer.name + ' on ' + f.invoiceId + ' – ' + C.OUTCOMES[f.outcome].toLowerCase(), f.invoiceId);
    });
    state.promises.forEach(function (p) {
      var r = ctx.inv[p.invoiceId]; if (!r) return;
      push(p.createdDate, p.ts, 'promise', r.customer.name + ' promised ' + money(p.amount) + ' by ' + fmtDate(p.promisedDate) + ' (' + p.invoiceId + ')', p.invoiceId);
      if (p.status !== 'pending' && p.resolvedDate) push(p.resolvedDate, p.resolvedTs || p.ts, p.status === 'broken' ? 'broken' : 'payment', 'Promise ' + (p.status === 'broken' ? 'broken' : 'fulfilled') + ': ' + r.customer.name + ', ' + p.invoiceId, p.invoiceId);
    });
    state.disputes.forEach(function (d) {
      var r = ctx.inv[d.invoiceId]; if (!r) return;
      push(d.openedDate, d.ts, 'dispute', C.DISPUTE_TYPES[d.type] + ' logged for ' + d.invoiceId + ' (' + r.customer.name + ')', d.invoiceId);
      if (d.status === 'resolved' && d.resolvedDate) push(d.resolvedDate, d.resolvedTs || d.ts, 'payment', 'Issue resolved on ' + d.invoiceId + ': ' + C.DISPUTE_TYPES[d.type].toLowerCase(), d.invoiceId);
    });
    state.invoices.forEach(function (inv) {
      if (inv.reviewedDate) push(inv.reviewedDate, inv.reviewedTs, 'review', 'Recovery plan reviewed for ' + inv.id, inv.id);
    });
    items.sort(function (a, b) { if (a.date !== b.date) return a.date < b.date ? 1 : -1; return (b.ts || 0) - (a.ts || 0); });
    return items.slice(0, limit || 10);
  }

  /* ---------- notifications ---------- */
  function notifications() {
    var t = ctx.today, list = [];
    ctx.rows.forEach(function (r) {
      var p = r.pendingPromise;
      if (p && p.promisedDate < t) list.push({ tone: 'alert', text: 'Promise date passed: ' + r.customer.name + ' promised ' + money(p.amount) + ' by ' + fmtDate(p.promisedDate) + '. Mark it fulfilled or broken.', route: 'promises' });
      else if (p && p.promisedDate === t) list.push({ tone: 'attention', text: 'Promise due today: ' + r.customer.name + ', ' + money(p.amount) + ' (' + r.id + ').', route: 'promises' });
    });
    state.promises.forEach(function (p) {
      if (p.status === 'broken' && p.resolvedDate && C.diffDays(t, p.resolvedDate) <= 14) {
        var r = ctx.inv[p.invoiceId];
        if (r && !r.isPaid) list.push({ tone: 'alert', text: 'Broken promise: ' + r.customer.name + ' missed ' + fmtDate(p.promisedDate) + ' on ' + r.id + '.', inv: r.id });
      }
    });
    var crit = ctx.rows.filter(function (r) { return r.risk.category === 'Critical' && !r.inv.reviewedDate; });
    if (crit.length) list.push({ tone: 'alert', text: plural(crit.length, 'critical invoice') + ' not yet reviewed in the Recovery Assistant.', route: 'invoices', risk: 'Critical' });
    var newDisp = state.disputes.filter(function (d) { return d.status === 'open' && ctx.inv[d.invoiceId] && !ctx.inv[d.invoiceId].isPaid; });
    if (newDisp.length) list.push({ tone: 'attention', text: plural(newDisp.length, 'issue') + ' not yet started on the Dispute Management page.', route: 'disputes' });
    return list;
  }

  /* ---------- shell rendering ---------- */
  function renderShell() {
    var byKey = {}; ROUTES.forEach(function (r) { byKey[r[0]] = r; });
    var counts = {};
    if (ctx) {
      var late = state.promises.filter(function (p) { var r = ctx.inv[p.invoiceId]; return p.status === 'pending' && r && !r.isPaid && p.promisedDate < ctx.today; }).length;
      var openD = ctx.rows.filter(function (r) { return r.activeDispute; }).length;
      if (late) counts.promises = [late, 'alert', late + ' promise date' + (late === 1 ? '' : 's') + ' passed'];
      if (openD) counts.disputes = [openD, 'neutral', openD + ' open issue' + (openD === 1 ? '' : 's')];
    }
    var groups = [['', ['overview']], ['Recovery work', ['invoices', 'assistant', 'customers', 'promises', 'disputes']], ['Insights', ['reports']], ['Data', ['documents', 'import']], ['', ['settings']]];
    var nav = groups.map(function (g, gi) {
      return '<div class="nav-group' + (gi === groups.length - 1 ? ' nav-group-end' : '') + '">' + (g[0] ? '<p class="nav-label">' + g[0] + '</p>' : '') + g[1].map(function (k) {
        var r = byKey[k], c = counts[k];
        return '<a href="#' + r[0] + '" class="nav-item' + (ui.route === r[0] ? ' active' : '') + '"' + (ui.route === r[0] ? ' aria-current="page"' : '') + ' data-nav="' + r[0] + '">' + icon(r[2]) + '<span class="nav-text">' + r[1] + '</span>' + (c ? '<span class="nav-count nav-count-' + c[1] + '" title="' + c[2] + '"><span class="sr-only">' + c[2] + ': </span>' + c[0] + '</span>' : '') + '</a>';
      }).join('') + '</div>';
    }).join('');
    document.getElementById('nav').innerHTML = nav;
    document.getElementById('company-name').textContent = state.settings.companyName;
    var n = notifications();
    var bc = document.getElementById('notif-count');
    bc.textContent = n.length; bc.hidden = n.length === 0;
    document.getElementById('notif-btn').setAttribute('aria-label', 'Notifications (' + n.length + ')');
    var panel = document.getElementById('notif-panel');
    panel.hidden = !ui.notifOpen;
    if (ui.notifOpen) {
      panel.innerHTML = '<div class="pop-head">Notifications<span class="muted">In-app demo alerts only</span></div>' + (n.length ? n.map(function (x, i) {
        return '<button type="button" class="pop-item" data-action="notif-go" data-arg="' + i + '"><span class="dot dot-' + x.tone + '"></span><span>' + esc(x.text) + '</span></button>';
      }).join('') : '<p class="pop-empty">You are all caught up. No alerts right now.</p>');
    }
    var banner = document.getElementById('storage-banner');
    banner.hidden = storageOK;
  }

  /* Copies each column heading onto its cells so tables can be shown as cards on phones. */
  function labelTables(root) {
    root.querySelectorAll('table.table:not(.table-mini)').forEach(function (t) {
      var heads = [].map.call(t.querySelectorAll('thead th'), function (th) { return th.textContent.replace(/[↓↑↕]/g, '').trim(); });
      t.querySelectorAll('tbody tr, tfoot tr').forEach(function (tr) {
        [].forEach.call(tr.children, function (td, i) { if (heads[i]) td.setAttribute('data-label', heads[i]); });
      });
      t.classList.add('table-cards');
    });
  }
  function render() {
    ctx = C.buildContext(state);
    var active = document.activeElement, focusId = active && active.id, selStart = null, selEnd = null;
    try { if (focusId && active.selectionStart != null) { selStart = active.selectionStart; selEnd = active.selectionEnd; } } catch (e) { /* not a text field */ }
    renderShell();
    var main = document.getElementById('page');
    var fn = PAGES[ui.route] || PAGES.overview;
    main.innerHTML = fn();
    labelTables(main);
    scheduleDocSave();
    document.title = (ROUTES.filter(function (r) { return r[0] === ui.route; })[0] || ROUTES[0])[1] + ' · AR Recovery Desk';
    if (focusId && focusId !== 'global-search') {
      var el = document.getElementById(focusId);
      if (el && el !== document.activeElement) {
        el.focus();
        try { if (selStart != null) el.setSelectionRange(selStart, selEnd); } catch (e) { /* ignore */ }
      }
    }
  }

  /* =========================================================
   * PAGE 1 — OVERVIEW
   * ======================================================= */
  function promisesDueWeek() {
    var ws = C.weekStart(ctx.today), we = C.addDays(ws, 6);
    return state.promises.filter(function (p) {
      var r = ctx.inv[p.invoiceId];
      return p.status === 'pending' && r && !r.isPaid && p.promisedDate >= ws && p.promisedDate <= we;
    });
  }
  function pageOverview() {
    var open = ctx.rows.filter(function (r) { return !r.isPaid; });
    var overdue = open.filter(function (r) { return r.daysOverdue > 0; });
    var totalOut = C.sum(open, function (r) { return r.outstanding; });
    var totalOver = C.sum(overdue, function (r) { return r.outstanding; });
    var ms = C.monthStart(ctx.today);
    var monthPays = state.payments.filter(function (p) { return p.date >= ms && p.date <= ctx.today; });
    var collected = C.sum(monthPays, function (p) { return p.amount; });
    var highCust = ctx.customers.filter(function (c) { return c.riskLevel === 'High' || c.riskLevel === 'Critical'; });
    var week = promisesDueWeek();
    var monthName = fmtDate(ms).split(' ').slice(1).join(' ');

    if (!state.invoices.length) {
      return pageHeader('Overview', 'A live summary of money owed to ' + esc(state.settings.companyName) + '.') +
        card('', empty('There is no data yet', 'Load the fictional demo data to explore the system, or import your own invoice CSV on the Invoice Management page.', btn('Load demo data', 'reset-demo', { kind: 'primary', icon: 'refresh' })));
    }

    var overPct = totalOut ? Math.round(totalOver / totalOut * 100) : 0;
    var split = '<span class="split" aria-hidden="true"><i class="split-cur" style="width:' + (100 - overPct) + '%"></i><i class="split-over" style="width:' + overPct + '%"></i></span><span class="split-key"><span><i class="k-cur"></i>Not yet due ' + (100 - overPct) + '%</span><span><i class="k-over"></i>Overdue ' + overPct + '%</span></span>';
    var kpis = '<div class="kpi-grid kpi-hero">' +
      kpi('Total outstanding receivables', money(totalOut, 0), plural(open.length, 'open invoice') + split, null, { a: 'go-invoices', arg: 'open' }, 'lg') +
      kpi('Total overdue receivables', money(totalOver, 0), overPct + '% of outstanding is past due', 'alert', { a: 'go-invoices', arg: 'overdue' }, 'lg') +
      kpi('Collected this month', money(collected, 0), plural(monthPays.length, 'payment') + ' received in ' + monthName + ' (cash only)', 'positive', { a: 'go', arg: 'reports' }, 'lg') +
      '</div><div class="kpi-grid kpi-secondary">' +
      kpi('Overdue invoices', String(overdue.length), 'Past their due date and not fully paid', null, { a: 'go-invoices', arg: 'overdue' }) +
      kpi('High-risk customers', String(highCust.length), 'Customers rated High or Critical', highCust.length ? 'alert' : null, { a: 'go', arg: 'customers' }) +
      kpi('Promises due this week', String(week.length), money(C.sum(week, function (p) { return p.amount; }), 0) + ' promised – not yet cash', 'attention', { a: 'go', arg: 'promises' }) +
      '</div>';

    // Ageing chart
    var buckets = C.BUCKETS.map(function (b) {
      var list = open.filter(function (r) { return r.bucket === b.key; });
      return { key: b.key, label: b.label, amount: C.sum(list, function (r) { return r.outstanding; }), count: list.length };
    });
    var max = Math.max.apply(null, buckets.map(function (b) { return b.amount; }).concat([1]));
    var ageing = '<div class="ageing" role="list">' + buckets.map(function (b) {
      var pct = totalOut ? Math.round(b.amount / totalOut * 100) : 0;
      return '<button type="button" class="ageing-row" role="listitem" data-action="go-invoices" data-arg="' + b.key + '" title="Show these invoices">' +
        '<span class="ageing-label">' + esc(b.label) + '<small>' + plural(b.count, 'invoice') + '</small></span>' +
        '<span class="ageing-track"><span class="ageing-bar bar-' + b.key.replace('+', 'p') + '" style="width:' + Math.max(b.amount ? 2 : 0, b.amount / max * 100).toFixed(1) + '%"></span></span>' +
        '<span class="ageing-val">' + money(b.amount, 0) + '<small>' + pct + '%</small></span></button>';
    }).join('') + '</div><p class="foot-note">Click a row to see those invoices. Percentages are shares of total outstanding.</p>';

    var top5 = ctx.customers.filter(function (c) { return c.overdue > 0; }).sort(function (a, b) { return b.overdue - a.overdue; }).slice(0, 5);
    var topHtml = top5.length ? '<ol class="rank">' + top5.map(function (c, i) {
      return '<li><button type="button" class="rank-row" data-action="open-customer" data-id="' + c.id + '"><span class="rank-n">' + (i + 1) + '</span><span class="rank-main"><strong>' + esc(c.name) + '</strong><small>' + plural(c.overdueCount, 'overdue invoice') + ' · ' + esc(c.c.owner) + '</small></span><span class="rank-val">' + money(c.overdue, 0) + '</span></button></li>';
    }).join('') + '</ol>' : empty('No overdue customers', 'Every customer is up to date.');

    var risky = open.slice().sort(function (a, b) { return b.risk.score - a.risk.score; }).slice(0, 5);
    var riskHtml = risky.length ? '<ul class="list">' + risky.map(function (r) {
      return '<li><button type="button" class="list-row" data-action="open-invoice" data-id="' + r.id + '"><span class="list-main"><strong>' + esc(r.customer.name) + '</strong><small>' + r.id + ' · ' + money(r.outstanding, 0) + ' · ' + (r.daysOverdue ? r.daysOverdue + ' days overdue' : 'not yet due') + '</small><small class="rec-line">' + esc(r.recommendation.title) + '</small></span>' + riskBadge(r.risk.category, r.risk.score) + '</button></li>';
    }).join('') + '</ul>' : empty('No open invoices', 'There is nothing at risk right now.');

    var soon = state.promises.filter(function (p) { var r = ctx.inv[p.invoiceId]; return p.status === 'pending' && r && !r.isPaid && p.promisedDate <= C.addDays(ctx.today, 14); })
      .sort(function (a, b) { return a.promisedDate < b.promisedDate ? -1 : 1; }).slice(0, 6);
    var soonHtml = soon.length ? '<ul class="list">' + soon.map(function (p) {
      var r = ctx.inv[p.invoiceId], late = p.promisedDate < ctx.today;
      return '<li><button type="button" class="list-row" data-action="go" data-arg="promises"><span class="list-main"><strong>' + esc(r.customer.name) + '</strong><small>' + p.invoiceId + ' · promised ' + money(p.amount, 0) + '</small></span>' + badge(late ? 'Overdue ' + fmtDate(p.promisedDate) : fmtDate(p.promisedDate), late ? 'alert' : p.promisedDate === ctx.today ? 'attention' : 'info') + '</button></li>';
    }).join('') + '</ul><p class="foot-note">Promises are not cash. They count only when the payment is recorded.</p>' : empty('No promises due in the next 14 days', 'Record a promise on the Promise-to-Pay page when a customer commits to a date.', btn('Go to Promise-to-Pay', 'go', { arg: 'promises', small: true }));

    var acts = activities(10);
    var actHtml = acts.length ? '<ul class="feed">' + acts.map(function (a) {
      return '<li class="feed-item feed-' + a.kind + '"><span class="feed-dot"></span><span class="feed-text">' + esc(a.text) + '</span><span class="feed-date">' + fmtDate(a.date) + '</span></li>';
    }).join('') + '</ul>' : empty('No activity yet', 'Payments, follow-ups and promises will appear here.');

    return pageHeader('Overview', 'A live summary of money owed to ' + esc(state.settings.companyName) + '. Every figure is calculated from the invoice, payment and promise records. Today is ' + fmtDate(ctx.today) + '.') +
      kpis +
      '<div class="grid-2-1">' + card('Invoice ageing', ageing, { side: '<span class="muted small">Outstanding ' + money(totalOut, 0) + '</span>' }) + card('Top 5 customers by overdue amount', topHtml) + '</div>' +
      '<div class="grid-2">' + card('Highest-risk accounts', riskHtml, { side: btn('Open Recovery Assistant', 'go', { arg: 'assistant', small: true, kind: 'ghost' }) }) + card('Payment promises due soon', soonHtml) + '</div>' +
      card('Recent recovery activities', actHtml);
  }

  /* =========================================================
   * PAGE 2 — INVOICE MANAGEMENT
   * ======================================================= */
  function filteredInvoices() {
    var f = ui.inv, q = f.q.toLowerCase();
    var list = ctx.rows.filter(function (r) {
      if (q && (r.id + ' ' + r.customer.name + ' ' + r.inv.description + ' ' + (r.inv.poNumber || '') + ' ' + r.status.label).toLowerCase().indexOf(q) < 0) return false;
      if (f.ageing === 'open' && r.isPaid) return false;
      if (f.ageing === 'overdue' && !(r.daysOverdue > 0)) return false;
      if (['current', '1-30', '31-60', '61-90', '90+', 'paid'].indexOf(f.ageing) >= 0 && r.bucket !== f.ageing) return false;
      if (f.risk !== 'all' && r.risk.category !== f.risk) return false;
      if (f.customer !== 'all' && r.customerId !== f.customer) return false;
      if (f.importId && r.inv.importId !== f.importId && r.inv.updatedByImport !== f.importId) return false;
      return true;
    });
    var s = f.sort;
    list.sort(function (a, b) {
      if (s === 'out_desc') return b.outstanding - a.outstanding || b.daysOverdue - a.daysOverdue;
      if (s === 'out_asc') return a.outstanding - b.outstanding;
      if (s === 'days_asc') return (a.isPaid - b.isPaid) || a.daysOverdue - b.daysOverdue || a.dueDate.localeCompare(b.dueDate);
      if (s === 'risk_desc') return b.risk.score - a.risk.score;
      if (s === 'date_desc') return b.invoiceDate.localeCompare(a.invoiceDate);
      return (a.isPaid - b.isPaid) || b.daysOverdue - a.daysOverdue || a.dueDate.localeCompare(b.dueDate);
    });
    return list;
  }
  function sortHead(label, key) {
    var desc = key + '_desc', asc = key + '_asc', cur = ui.inv.sort;
    var state_ = cur === desc ? 'descending' : cur === asc ? 'ascending' : 'none';
    return '<th class="num" aria-sort="' + state_ + '"><button type="button" class="th-sort" data-action="inv-sort" data-arg="' + (cur === desc ? asc : desc) + '">' + label + '<span class="sort-ind">' + (cur === desc ? '↓' : cur === asc ? '↑' : '↕') + '</span></button></th>';
  }
  function pageInvoices() {
    var list = filteredInvoices();
    var f = ui.inv;
    var isDefault = !f.q && f.ageing === 'all' && f.risk === 'all' && f.customer === 'all' && !f.importId;
    var custOpts = [['all', 'All customers']].concat(state.customers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return [c.id, c.name]; }));
    var filters = '<div class="filters">' +
      '<div class="search-field">' + icon('search') + '<input id="inv-q" type="search" placeholder="Search invoice ID, customer, PO or service" value="' + esc(f.q) + '" data-bind="inv.q" aria-label="Search invoices"></div>' +
      '<select id="inv-ageing" data-bind="inv.ageing" aria-label="Filter by overdue period">' + options([['all', 'All invoices'], ['open', 'All unpaid'], ['overdue', 'All overdue'], ['current', 'Current (not yet due)'], ['1-30', '1–30 days overdue'], ['31-60', '31–60 days overdue'], ['61-90', '61–90 days overdue'], ['90+', '90+ days overdue'], ['paid', 'Paid']], f.ageing) + '</select>' +
      '<select id="inv-risk" data-bind="inv.risk" aria-label="Filter by risk">' + options([['all', 'All risk levels'], ['Critical', 'Critical'], ['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low'], ['Settled', 'Settled (paid)']], f.risk) + '</select>' +
      '<select id="inv-cust" data-bind="inv.customer" aria-label="Filter by customer">' + options(custOpts, f.customer) + '</select>' +
      '<select id="inv-sort" data-bind="inv.sort" aria-label="Sort invoices">' + options([['days_desc', 'Sort: most days overdue'], ['days_asc', 'Sort: fewest days overdue'], ['out_desc', 'Sort: largest outstanding'], ['out_asc', 'Sort: smallest outstanding'], ['risk_desc', 'Sort: highest risk'], ['date_desc', 'Sort: newest invoice']], f.sort) + '</select>' +
      btn('Clear filters', 'inv-clear', { kind: 'ghost', disabled: isDefault }) + '</div>' +
      (f.importId ? '<p class="filter-chip-row"><span class="filter-chip">' + icon('upload') + 'Showing invoices from import ' + esc(f.importId) + '<button type="button" class="chip-x" data-action="inv-import-clear" aria-label="Stop filtering by import ' + esc(f.importId) + '">' + icon('close') + '</button></span></p>' : '');
    var total = C.sum(list, function (r) { return r.outstanding; });
    var summary = '<p class="table-summary">Showing <strong>' + list.length + '</strong> of ' + ctx.rows.length + ' invoices · Outstanding in view: <strong>' + money(total) + '</strong></p>';
    var table;
    if (!state.invoices.length) table = empty('No invoices yet', 'Import a CSV file or load the demo data from Settings.', btn('Import invoices (CSV)', 'import-csv', { kind: 'primary', icon: 'upload' }));
    else if (!list.length) table = empty('No invoices match these filters', 'Try a different search or clear the filters.', btn('Clear filters', 'inv-clear', { kind: 'secondary' }));
    else {
      table = '<div class="table-wrap"><table class="table table-click table-invoices"><thead><tr><th>Invoice / customer</th><th>Due date</th><th class="num">Amount / paid</th>' + sortHead('Outstanding', 'out') + sortHead('Days overdue', 'days') + '<th>Risk</th><th>Recovery status</th><th>Recommended action</th></tr></thead><tbody>' +
        list.map(function (r) {
          return '<tr data-action="open-invoice" data-id="' + r.id + '" tabindex="0"><td class="cell-inv"><span class="inv-id">' + esc(r.id) + '</span><span class="inv-cust">' + esc(r.customer.name) + '</span></td><td class="cell-date">' + fmtDate(r.dueDate) + '<span class="sub">Issued ' + fmtDate(r.invoiceDate) + '</span></td><td class="num cell-amt">' + money(r.amount) + '<span class="sub">Paid ' + money(r.paid) + '</span></td><td class="num"><strong>' + money(r.outstanding) + '</strong>' + (r.currency !== 'HKD' ? '<span class="sub">' + esc(C.fmtInv(r, r.outstanding)) + '</span>' : '') + '</td><td class="num">' + daysText(r) + '</td><td>' + riskBadge(r.risk.category, r.isPaid ? null : r.risk.score) + '</td><td>' + statusBadge(r.status) + '</td><td class="wrap rec-cell">' + esc(r.recommendation.title) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return pageHeader('Invoice Management', 'Every invoice in one table. Search, filter and sort, then click a row to see the full invoice history. Risk scores and recommended actions come from the transparent Demo Recovery Intelligence rules.',
      btn('Import invoices (CSV)', 'import-csv', { icon: 'upload' }) + btn('Export invoices (CSV)', 'export-invoices', { icon: 'download', disabled: !list.length })) +
      card('', filters + summary + table, { cls: 'card-flush' });
  }

  /* Invoice detail */
  function overdueReason(r) {
    var d = r.activeDispute;
    if (r.isPaid) return 'Invoice is fully paid.';
    if (d) {
      var last = d.notes.length ? d.notes[d.notes.length - 1].text : '';
      return C.DISPUTE_TYPES[d.type] + '. ' + last;
    }
    if (r.pendingPromise) return 'Customer has promised ' + C.fmtHKD(r.pendingPromise.amount) + ' by ' + fmtDate(r.pendingPromise.promisedDate) + '.';
    if (r.brokenCount) return 'Customer promised to pay and missed the date (' + plural(r.brokenCount, 'broken promise') + ').';
    if (r.unanswered >= 2) return 'Customer is not responding (' + plural(r.unanswered, 'follow-up') + ' in a row without a reply).';
    if (r.paid > 0) return 'Customer has paid part of the invoice and the balance is still open.';
    if (r.daysOverdue <= 0) return 'Not overdue yet.';
    var cr = ctx.cust[r.customerId];
    if (cr && cr.avgDelay > 20) return 'No specific reason recorded. This customer usually pays late (average ' + cr.avgDelay + ' days after the due date).';
    if (r.lastFollowup) return 'No specific reason recorded yet. Last contact: ' + C.OUTCOMES[r.lastFollowup.outcome].toLowerCase() + ' on ' + fmtDate(r.lastFollowup.date) + '.';
    return 'No reason recorded yet. The customer has not been contacted about this invoice.';
  }
  function riskBreakdown(r) {
    if (r.isPaid) return '<p class="muted">Paid invoices have no recovery risk.</p>';
    return '<div class="risk-score"><div class="risk-dial risk-' + r.risk.category.toLowerCase() + '"><span>' + r.risk.score + '</span><small>/100</small></div><div>' + riskBadge(r.risk.category) +
      '<p class="small muted">Score = sum of the points below (capped at 100). Bands: Low under ' + state.settings.riskThresholds.medium + ', Medium ' + state.settings.riskThresholds.medium + '–' + (state.settings.riskThresholds.high - 1) + ', High ' + state.settings.riskThresholds.high + '–' + (state.settings.riskThresholds.critical - 1) + ', Critical ' + state.settings.riskThresholds.critical + '+.</p></div></div>' +
      '<ul class="factors">' + r.risk.factors.map(function (f) {
        return '<li><div class="factor-top"><span>' + esc(f.label) + '</span><strong>+' + f.points + ' <small>of ' + f.max + '</small></strong></div><div class="factor-track"><span style="width:' + (f.max ? f.points / f.max * 100 : 0) + '%"></span></div><p class="small muted">' + esc(f.detail) + '</p></li>';
      }).join('') + '</ul>';
  }
  function historyList(items, emptyText) {
    return items.length ? '<ul class="hist">' + items.join('') + '</ul>' : '<p class="muted small">' + emptyText + '</p>';
  }
  function followupItems(r) {
    return r.followups.slice().reverse().map(function (f) {
      return '<li><span class="hist-date">' + fmtDate(f.date) + '</span><span><strong>' + esc(C.CHANNELS[f.channel] || f.channel) + '</strong>' + (f.scenario ? ' · ' + esc(C.SCENARIOS[f.scenario] || f.scenario) : '') + ' · ' + badge(C.OUTCOMES[f.outcome] || f.outcome, f.outcome === 'no_response' ? 'alert' : 'neutral') + '<br><span class="muted">' + esc(f.note || '') + (f.by ? ' — ' + esc(f.by) : '') + '</span></span></li>';
    });
  }
  function promiseItems(r) {
    return r.promises.slice().reverse().map(function (p) {
      var tone = p.status === 'fulfilled' ? 'positive' : p.status === 'broken' ? 'alert' : p.promisedDate < ctx.today ? 'alert' : 'info';
      var label = p.status === 'pending' && p.promisedDate < ctx.today ? 'Pending – date passed' : p.status.charAt(0).toUpperCase() + p.status.slice(1);
      return '<li><span class="hist-date">' + fmtDate(p.createdDate) + '</span><span>Promised <strong>' + money(p.amount) + '</strong> by ' + fmtDate(p.promisedDate) + ' · ' + badge(label, tone) + (p.notes ? '<br><span class="muted">' + esc(p.notes) + '</span>' : '') + (p.resolutionNote ? '<br><span class="muted">' + esc(p.resolutionNote) + '</span>' : '') + (p.history || []).map(function (h) { return '<br><span class="muted">' + fmtDate(h.date) + ': ' + esc(h.text) + '</span>'; }).join('') + '</span></li>';
    });
  }
  function paymentItems(r) {
    return r.payments.slice().reverse().map(function (p) {
      return '<li><span class="hist-date">' + fmtDate(p.date) + '</span><span><strong>' + money(p.amount) + '</strong> · ' + esc(p.method) + (p.reference ? ' · ref ' + esc(p.reference) : '') + '</span></li>';
    });
  }
  function disputeBlock(r) {
    if (!r.disputes.length) return '<p class="muted small">No disputes or document issues recorded.</p>';
    return r.disputes.slice().reverse().map(function (d) {
      return '<div class="dispute-box"><div class="dispute-top"><strong>' + esc(C.DISPUTE_TYPES[d.type]) + '</strong>' + badge(C.DISPUTE_STATUSES[d.status], d.status === 'resolved' ? 'positive' : 'attention') + '</div><p class="small muted">Opened ' + fmtDate(d.openedDate) + (d.resolvedDate ? ' · resolved ' + fmtDate(d.resolvedDate) : '') + (d.amountInDispute ? ' · amount in question ' + money(d.amountInDispute) : '') + '</p>' +
        historyList(d.notes.slice().reverse().map(function (n) { return '<li><span class="hist-date">' + fmtDate(n.date) + '</span><span>' + esc(n.text) + '</span></li>'; }), 'No notes.') + '</div>';
    }).join('');
  }
  function recBlock(r, showWhy) {
    var rc = r.recommendation;
    return '<div class="rec rec-' + rc.tone + '"><div class="rec-head">' + demoTag() + '</div><p class="rec-title">' + esc(rc.title) + '</p><p class="rec-detail">' + esc(rc.detail) + '</p>' +
      (rc.key !== 'none' ? '<p class="rec-meta"><span>Suggested follow-up date: <strong>' + fmtDate(rc.followUpDate) + '</strong></span>' + (rc.scenario ? '<span>Suggested email: <strong>' + esc(C.SCENARIOS[rc.scenario]) + '</strong></span>' : '<span>No email needed right now</span>') + '</p>' : '') +
      (showWhy && rc.reasons.length ? '<div class="rec-why"><p class="small"><strong>Why:</strong></p><ul>' + rc.reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') + '</div>';
  }
  function openInvoice(id) {
    var r = ctx.inv[id];
    if (!r) { toast('That invoice no longer exists.', 'error'); return; }
    var c = r.customer, inv = r.inv;
    var body = '<div class="detail-head"><div><p class="eyebrow">' + esc(c.name) + '</p><p class="detail-amount">' + money(r.outstanding) + ' <small>outstanding of ' + money(r.amount) + '</small></p></div><div class="detail-badges">' + statusBadge(r.status) + riskBadge(r.risk.category, r.isPaid ? null : r.risk.score) + '</div></div>' +
      '<div class="detail-grid">' +
      '<section><h3>Invoice information</h3><dl class="dl">' +
      '<dt>Invoice ID</dt><dd class="mono">' + esc(inv.id) + '</dd><dt>Invoice date</dt><dd>' + fmtDate(inv.invoiceDate) + '</dd><dt>Due date</dt><dd>' + fmtDate(inv.dueDate) + ' (' + inv.terms + '-day terms)</dd>' +
      '<dt>Days overdue</dt><dd>' + (r.isPaid ? 'Paid on ' + fmtDate(r.paidDate) : r.daysOverdue > 0 ? r.daysOverdue + ' days' : 'Not yet due') + '</dd>' +
      '<dt>Service</dt><dd>' + esc(inv.description) + '</dd><dt>Shipment ref</dt><dd>' + esc(inv.shipmentRef || '—') + '</dd><dt>Customer PO</dt><dd>' + (inv.poNumber ? esc(inv.poNumber) : '<span class="text-red">Not provided</span>') + '</dd>' +
      '<dt>Invoice amount</dt><dd>' + money(r.amount) + '</dd><dt>Amount paid</dt><dd>' + money(r.paid) + '</dd><dt>Outstanding</dt><dd><strong>' + money(r.outstanding) + '</strong></dd>' +
      (inv.reviewedDate ? '<dt>Last reviewed</dt><dd>' + fmtDate(inv.reviewedDate) + '</dd>' : '') + importedInfo(r) + '</dl></section>' +
      '<section><h3>Customer information</h3><dl class="dl"><dt>Customer</dt><dd><button type="button" class="link" data-action="open-customer" data-id="' + c.id + '">' + esc(c.name) + '</button></dd><dt>Contact</dt><dd>' + esc(c.contact) + (c.contactTitle ? ', ' + esc(c.contactTitle) : '') + '</dd><dt>Email</dt><dd>' + esc(c.email || '—') + '</dd><dt>Phone</dt><dd>' + esc(c.phone || '—') + '</dd><dt>Account owner</dt><dd>' + esc(c.owner) + '</dd><dt>Usual payment delay</dt><dd>' + (ctx.cust[c.id] && ctx.cust[c.id].paidCount ? ctx.cust[c.id].avgDelay + ' days after due date' : 'No history') + '</dd></dl>' +
      '<h3>Recommended next action</h3>' + recBlock(r, true) + '</section>' +
      '</div>' +
      '<div class="detail-grid">' +
      '<section><h3>Payment history</h3>' + historyList(paymentItems(r), 'No payments received yet.') + '</section>' +
      '<section><h3>Previous follow-ups</h3>' + historyList(followupItems(r), 'No follow-ups recorded yet.') + '</section>' +
      '<section><h3>Dispute status</h3>' + disputeBlock(r) + '<h3>Missing documents</h3>' + (r.missingDocs.length ? '<ul class="plain">' + r.missingDocs.map(function (m) { return '<li>' + icon('warn', 'ic-inline text-amber') + esc(m) + '</li>'; }).join('') + '</ul>' : '<p class="muted small">No missing documents.</p>') + '</section>' +
      '<section><h3>Payment promise history</h3>' + historyList(promiseItems(r), 'No payment promises recorded.') + '</section>' +
      '</div>' +
      '<details class="risk-details"><summary>Why this risk score? (' + (r.isPaid ? 'settled' : r.risk.score + '/100') + ')</summary>' + riskBreakdown(r) + '</details>';
    var foot = btn('Close', 'close-modal', { kind: 'ghost' }) +
      (r.isPaid ? '' : btn('Log or update issue', r.activeDispute ? 'update-dispute' : 'new-dispute', { id: r.activeDispute ? r.activeDispute.id : r.id })) +
      (r.isPaid ? '' : btn('Record promise', 'new-promise', { id: r.id })) +
      (r.isPaid ? '' : btn('Record payment', 'new-payment', { id: r.id, icon: 'cash' })) +
      btn('Open in Recovery Assistant', 'assist-invoice', { id: r.id, kind: 'primary', icon: 'arrow', disabled: r.isPaid, title: r.isPaid ? 'Paid invoices need no recovery action' : '' });
    openModal('Invoice ' + inv.id, body, foot, 'modal-lg');
  }

  /* =========================================================
   * PAGE 3 — RECOVERY ASSISTANT
   * ======================================================= */
  function pageAssistant() {
    var open = ctx.rows.filter(function (r) { return !r.isPaid; }).sort(function (a, b) { return b.risk.score - a.risk.score; });
    var id = ui.asst.id;
    var r = id && ctx.inv[id];
    if (r && r.isPaid) { r = null; }
    var head = pageHeader('Recovery Assistant', 'Pick an unpaid invoice to see its full situation, a transparent risk score, the recommended next step and a ready-to-edit email. ' +
      'Everything here is produced by fixed rules and templates (<strong>Demo Recovery Intelligence</strong>). No AI model is used and no email is ever sent from this app.');
    var picker = '<div class="picker"><label for="asst-select" class="picker-label">Invoice</label><select id="asst-select" data-bind="asst.id">' +
      '<option value="">Choose an unpaid invoice…</option>' + open.map(function (x) {
        return '<option value="' + x.id + '"' + (r && x.id === r.id ? ' selected' : '') + '>' + esc(x.id + ' · ' + x.customer.name + ' · ' + C.fmtHKD(x.outstanding) + ' · ' + x.risk.category + ' ' + x.risk.score) + '</option>';
      }).join('') + '</select></div>';
    if (!open.length) return head + card('', empty('No unpaid invoices', 'Every invoice is paid, so there is nothing to recover. Load the demo data in Settings to try the assistant.'));
    if (!r) {
      var quick = open.slice(0, 6).map(function (x) {
        return '<button type="button" class="quick" data-action="assist-invoice" data-id="' + x.id + '"><span><strong>' + esc(x.customer.name) + '</strong><small>' + x.id + ' · ' + money(x.outstanding, 0) + '</small></span>' + riskBadge(x.risk.category, x.risk.score) + '</button>';
      }).join('');
      return head + card('', picker + '<div class="assist-empty"><p class="empty-title">Start by choosing an invoice</p><p class="empty-text">Use the list above, or pick one of the highest-risk invoices below.</p><div class="quick-grid">' + quick + '</div></div>');
    }
    var cr = ctx.cust[r.customerId];
    var shown = !!ui.asst.recShown[r.id];
    var draft = ui.asst.draft && ui.asst.draft.id === r.id ? ui.asst.draft : null;
    var scenario = ui.asst.scenario || (draft ? draft.scenario : (r.recommendation.scenario || (r.daysOverdue > 0 ? 'overdue' : 'friendly')));
    var aggressive = r.activeDispute && ['overdue', 'escalation', 'broken_promise'].indexOf(scenario) >= 0;

    var paidHist = cr.invoices.filter(function (x) { return x.isPaid; }).sort(function (a, b) { return b.paidDate.localeCompare(a.paidDate); }).slice(0, 5);
    var histHtml = '<div class="mini-kpis"><div><span>' + (cr.paidCount ? cr.avgDelay + ' days' : '—') + '</span><small>Average delay after due date</small></div><div><span>' + cr.paidCount + '</span><small>Invoices paid in demo period</small></div><div><span>' + cr.lateCount + '</span><small>Paid 15+ days late</small></div><div><span>' + cr.brokenPromises + '</span><small>Broken promises (all invoices)</small></div></div>' +
      (paidHist.length ? '<div class="table-wrap"><table class="table table-mini"><thead><tr><th>Invoice</th><th>Due</th><th>Paid</th><th class="num">Days late</th></tr></thead><tbody>' + paidHist.map(function (x) {
        var late = C.diffDays(x.paidDate, x.dueDate);
        return '<tr><td class="mono">' + x.id + '</td><td>' + fmtDate(x.dueDate) + '</td><td>' + fmtDate(x.paidDate) + '</td><td class="num">' + (late > 0 ? late : 'On time') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted small">No paid invoices yet for this customer.</p>');

    var summary = '<div class="kpi-grid kpi-grid-4">' +
      kpi('Outstanding balance', money(r.outstanding), 'of ' + money(r.amount) + (r.paid ? ' · ' + money(r.paid) + ' paid' : '')) +
      kpi('Days overdue', r.daysOverdue > 0 ? String(r.daysOverdue) : '0', r.daysOverdue > 0 ? 'Due ' + fmtDate(r.dueDate) : 'Due in ' + (-r.daysToDueNeg) + ' days', r.daysOverdue > 60 ? 'alert' : r.daysOverdue > 0 ? 'attention' : null) +
      kpi('Risk score', r.risk.score + '<small>/100</small>', r.risk.category + ' risk', { Low: 'positive', Medium: 'attention', High: 'alert', Critical: 'alert' }[r.risk.category]) +
      kpi('Recovery status', esc(r.status.label), r.inv.reviewedDate ? 'Reviewed ' + fmtDate(r.inv.reviewedDate) : 'Not yet reviewed') + '</div>';

    var info = '<dl class="dl dl-2"><dt>Customer</dt><dd><button type="button" class="link" data-action="open-customer" data-id="' + r.customerId + '">' + esc(r.customer.name) + '</button></dd><dt>Contact</dt><dd>' + esc(r.customer.contact) + ' · ' + esc(r.customer.phone || '') + '</dd><dt>Invoice</dt><dd><button type="button" class="link mono" data-action="open-invoice" data-id="' + r.id + '">' + r.id + '</button> · ' + fmtDate(r.invoiceDate) + '</dd><dt>Service</dt><dd>' + esc(r.inv.description) + '</dd><dt>Account owner</dt><dd>' + esc(r.customer.owner) + '</dd></dl>';

    var recCard = shown ? recBlock(r, true) : '<div class="rec-placeholder"><p>Click <strong>Generate recommendation</strong> to apply the recovery rules to this invoice.</p></div>';
    var recActions = '<div class="btn-row">' + btn(shown ? 'Refresh recommendation' : 'Generate recommendation', 'gen-rec', { kind: shown ? 'secondary' : 'primary', icon: 'assistant', id: r.id }) + btn('Mark as reviewed', 'mark-reviewed', { id: r.id, icon: 'check' }) + '</div>';

    var scenOpts = Object.keys(C.SCENARIOS).map(function (k) { return [k, C.SCENARIOS[k] + (k === r.recommendation.scenario ? '  (suggested)' : '')]; });
    var emailCard = '<div class="email-tools"><div class="field"><label for="asst-scenario">Email scenario</label><select id="asst-scenario" data-bind="asst.scenario">' + options(scenOpts, scenario) + '</select></div>' + btn(draft ? 'Regenerate draft' : 'Generate email draft', 'gen-email', { kind: draft ? 'secondary' : 'primary', icon: 'mail', id: r.id }) + '</div>' +
      (aggressive ? '<div class="callout callout-attention">' + icon('warn') + '<span>This invoice has an active issue (' + esc(C.DISPUTE_TYPES[r.activeDispute.type]) + '). A "' + esc(C.SCENARIOS[scenario]) + '" email is <strong>not recommended</strong> while it is being resolved. The suggested scenario is "' + esc(C.SCENARIOS[r.recommendation.scenario] || 'Invoice dispute') + '".</span></div>' : '') +
      (draft ? '<div class="email-sheet"><div class="email-row"><span class="email-k">To</span><span class="email-v">' + esc(draft.scenario === 'escalation' ? 'Finance Manager, ' + r.customer.name : r.customer.contact) + (r.customer.email ? ' <span class="muted">&lt;' + esc(r.customer.email) + '&gt;</span>' : '') + '</span></div>' +
        '<div class="email-row"><label class="email-k" for="email-subject">Subject</label><input id="email-subject" class="email-subject" type="text" value="' + esc(draft.subject) + '" data-draft="subject"></div>' +
        '<label class="sr-only" for="email-body">Message (you can edit this)</label><textarea id="email-body" class="email-body" rows="20" data-draft="body">' + esc(draft.body) + '</textarea>' +
        '<div class="email-foot"><span class="badge badge-neutral">Draft · not sent</span><span class="muted small">' + esc(C.SCENARIOS[draft.scenario]) + ' template · edit freely</span></div></div>' +
        '<p class="hint">' + icon('info', 'ic-inline') + 'This app does not send emails. Copy the draft into your own email program, then click <strong>Record follow-up</strong> to log it.</p>'
        : '<div class="rec-placeholder"><p>Choose a scenario and click <strong>Generate email draft</strong>. The draft uses this invoice\'s real figures and dates.</p></div>') +
      '<div class="btn-row">' + btn('Copy email', 'copy-email', { icon: 'copy', disabled: !draft, kind: draft ? 'primary' : 'secondary' }) + btn('Record follow-up', 'record-followup', { id: r.id, icon: 'note' }) + '</div>';

    return head + card('', picker, { cls: 'card-tight' }) + summary +
      '<div class="assist-layout"><div class="assist-main">' +
      card('Reason the invoice is overdue', '<p class="reason">' + esc(overdueReason(r)) + '</p>' + (r.missingDocs.length ? '<p class="small"><strong>Missing documents:</strong> ' + esc(r.missingDocs.join(', ')) + '</p>' : ''), { cls: 'card-reason' }) +
      card('Invoice summary', info) +
      card('Risk score', riskBreakdown(r)) +
      card('Customer payment history', histHtml) +
      card('Previous contact history', historyList(followupItems(r).slice(0, 6), 'No previous contact recorded.') + (r.promises.length ? '<h3 class="mt">Payment promises</h3>' + historyList(promiseItems(r), '') : '')) +
      '</div><div class="assist-side">' +
      card('Recommended next action & follow-up date', recCard + recActions, { cls: 'card-action' }) +
      card('Follow-up email draft', emailCard, { side: '<span class="muted small">Template-based · never sent</span>' }) +
      '</div></div>';
  }

  /* =========================================================
   * PAGE 4 — CUSTOMER ACCOUNTS
   * ======================================================= */
  function pageCustomers() {
    var q = ui.cust.q.toLowerCase();
    var rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
    var list = ctx.customers.filter(function (c) { return !q || (c.name + ' ' + c.c.owner + ' ' + c.c.contact).toLowerCase().indexOf(q) >= 0; });
    var s = ui.cust.sort;
    list.sort(function (a, b) {
      if (s === 'out_desc') return b.outstanding - a.outstanding;
      if (s === 'risk_desc') return rank[b.riskLevel] - rank[a.riskLevel] || b.riskScore - a.riskScore;
      if (s === 'delay_desc') return b.avgDelay - a.avgDelay;
      if (s === 'name') return a.name.localeCompare(b.name);
      return b.overdue - a.overdue || b.outstanding - a.outstanding;
    });
    var filters = '<div class="filters"><div class="search-field">' + icon('search') + '<input id="cust-q" type="search" placeholder="Search customer, contact or account owner" value="' + esc(ui.cust.q) + '" data-bind="cust.q" aria-label="Search customers"></div>' +
      '<select id="cust-sort" data-bind="cust.sort" aria-label="Sort customers">' + options([['overdue_desc', 'Sort: largest overdue balance'], ['out_desc', 'Sort: largest total outstanding'], ['risk_desc', 'Sort: highest risk'], ['delay_desc', 'Sort: slowest payers'], ['name', 'Sort: name A–Z']], s) + '</select></div>';
    var table = !state.customers.length ? empty('No customers yet', 'Customers are created automatically when you import invoices or load the demo data.')
      : !list.length ? empty('No customers match your search', 'Try a different name.', btn('Clear search', 'cust-clear')) :
        '<div class="table-wrap"><table class="table table-click"><thead><tr><th>Customer</th><th class="num">Total outstanding</th><th class="num">Overdue balance</th><th class="num">Overdue invoices</th><th class="num">Avg. payment delay</th><th class="num">Broken promises</th><th>Risk level</th><th>Account owner</th></tr></thead><tbody>' +
        list.map(function (c) {
          return '<tr data-action="open-customer" data-id="' + c.id + '" tabindex="0"><td class="wrap"><strong>' + esc(c.name) + '</strong><br><small class="muted">' + esc(c.c.contact) + '</small></td><td class="num">' + money(c.outstanding) + '</td><td class="num"><strong>' + money(c.overdue) + '</strong></td><td class="num">' + c.overdueCount + '</td><td class="num">' + (c.paidCount ? c.avgDelay + ' days' : '<span class="muted">No history</span>') + '</td><td class="num">' + (c.brokenPromises ? '<strong class="text-red">' + c.brokenPromises + '</strong>' : '0') + '</td><td>' + (c.openCount ? riskBadge(c.riskLevel, c.riskScore) : badge('No open balance', 'positive')) + '</td><td>' + esc(c.c.owner) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    return pageHeader('Customer Accounts', 'Each customer\'s balance, payment behaviour and risk in one place. "Average payment delay" is how many days after the due date the customer paid, averaged over their paid invoices. Click a customer to see their full history.',
      btn('Export customers (CSV)', 'export-customers', { icon: 'download', disabled: !list.length })) +
      card('', filters + '<p class="table-summary">Showing <strong>' + list.length + '</strong> of ' + ctx.customers.length + ' customers</p>' + table, { cls: 'card-flush' });
  }
  function openCustomer(id) {
    var cr = ctx.cust[id];
    if (!cr) { toast('That customer no longer exists.', 'error'); return; }
    var c = cr.c;
    var invs = cr.invoices.slice().sort(function (a, b) { return b.invoiceDate.localeCompare(a.invoiceDate); });
    var fus = [], prs = [];
    invs.forEach(function (r) {
      r.followups.forEach(function (f) { fus.push({ f: f, r: r }); });
      r.promises.forEach(function (p) { prs.push({ p: p, r: r }); });
    });
    fus.sort(function (a, b) { return b.f.date.localeCompare(a.f.date); });
    prs.sort(function (a, b) { return b.p.createdDate.localeCompare(a.p.createdDate); });
    var body = '<div class="detail-head"><div><p class="eyebrow">' + esc(c.contact) + (c.contactTitle ? ' · ' + esc(c.contactTitle) : '') + ' · ' + esc(c.email || 'no email') + ' · ' + esc(c.phone || 'no phone') + '</p><p class="detail-amount">' + money(cr.outstanding) + ' <small>outstanding · ' + money(cr.overdue) + ' overdue</small></p></div><div class="detail-badges">' + (cr.openCount ? riskBadge(cr.riskLevel, cr.riskScore) : badge('No open balance', 'positive')) + badge('Owner: ' + c.owner, 'neutral') + '</div></div>' +
      '<div class="mini-kpis"><div><span>' + cr.invoices.length + '</span><small>Invoices</small></div><div><span>' + cr.overdueCount + '</span><small>Overdue invoices</small></div><div><span>' + (cr.paidCount ? cr.avgDelay + ' days' : '—') + '</span><small>Average payment delay</small></div><div><span>' + cr.brokenPromises + '</span><small>Broken promises</small></div><div><span>' + cr.activeDisputes + '</span><small>Open issues</small></div></div>' +
      '<h3>Invoices</h3>' + (invs.length ? '<div class="table-wrap"><table class="table table-click table-mini"><thead><tr><th>Invoice</th><th>Invoice date</th><th>Due date</th><th class="num">Amount</th><th class="num">Outstanding</th><th class="num">Days overdue</th><th>Status</th></tr></thead><tbody>' + invs.map(function (r) {
        return '<tr data-action="open-invoice" data-id="' + r.id + '" tabindex="0"><td class="mono">' + r.id + '</td><td>' + fmtDate(r.invoiceDate) + '</td><td>' + fmtDate(r.dueDate) + '</td><td class="num">' + money(r.amount) + '</td><td class="num"><strong>' + money(r.outstanding) + '</strong>' + (r.currency !== 'HKD' ? '<span class="sub">' + esc(C.fmtInv(r, r.outstanding)) + '</span>' : '') + '</td><td class="num">' + daysText(r) + '</td><td>' + statusBadge(r.status) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">No invoices.</p>') +
      '<div class="detail-grid"><section><h3>Follow-up history</h3>' + historyList(fus.map(function (x) {
        var f = x.f;
        return '<li><span class="hist-date">' + fmtDate(f.date) + '</span><span><span class="mono">' + f.invoiceId + '</span> · <strong>' + esc(C.CHANNELS[f.channel] || f.channel) + '</strong> · ' + badge(C.OUTCOMES[f.outcome] || f.outcome, f.outcome === 'no_response' ? 'alert' : 'neutral') + '<br><span class="muted">' + esc(f.note || '') + '</span></span></li>';
      }), 'No follow-ups recorded.') + '</section><section><h3>Payment promises</h3>' + historyList(prs.map(function (x) {
        var p = x.p, tone = p.status === 'fulfilled' ? 'positive' : p.status === 'broken' ? 'alert' : 'info';
        return '<li><span class="hist-date">' + fmtDate(p.createdDate) + '</span><span><span class="mono">' + p.invoiceId + '</span> · ' + money(p.amount) + ' by ' + fmtDate(p.promisedDate) + ' · ' + badge(p.status, tone) + '</span></li>';
      }), 'No promises recorded.') + '</section></div>';
    openModal(c.name, body, btn('Close', 'close-modal', { kind: 'ghost' }) + btn('Show invoices in table', 'cust-invoices', { id: c.id, kind: 'primary', icon: 'arrow' }), 'modal-lg');
  }

  /* =========================================================
   * PAGE 5 — PROMISE-TO-PAY
   * ======================================================= */
  function openInvoiceOptions(sel, filterFn) {
    return ctx.rows.filter(function (r) { return !r.isPaid && (!filterFn || filterFn(r)); })
      .sort(function (a, b) { return a.customer.name.localeCompare(b.customer.name) || a.id.localeCompare(b.id); })
      .map(function (r) { return '<option value="' + r.id + '"' + (r.id === sel ? ' selected' : '') + '>' + esc(r.id + ' · ' + r.customer.name + ' · ' + C.fmtHKD(r.outstanding) + ' outstanding') + '</option>'; }).join('');
  }
  function promiseRow(p, withActions) {
    var r = ctx.inv[p.invoiceId];
    var t = ctx.today, diff = C.diffDays(p.promisedDate, t);
    var when = p.status !== 'pending' ? badge(p.status === 'fulfilled' ? 'Fulfilled ' + fmtDate(p.resolvedDate) : 'Broken ' + fmtDate(p.resolvedDate), p.status === 'fulfilled' ? 'positive' : 'alert')
      : diff < 0 ? badge(plural(-diff, 'day') + ' overdue', 'alert') : diff === 0 ? badge('Due today', 'attention') : badge('In ' + plural(diff, 'day'), 'info');
    return '<tr><td class="mono"><button type="button" class="link" data-action="open-invoice" data-id="' + p.invoiceId + '">' + p.invoiceId + '</button></td><td class="wrap">' + esc(r.customer.name) + '</td><td class="num"><strong>' + money(p.amount) + '</strong></td><td>' + fmtDate(p.promisedDate) + '</td><td>' + when + '</td><td class="wrap">' + esc(p.contact || '') + (p.notes ? '<br><small class="muted">' + esc(p.notes) + '</small>' : '') + (r.isPaid && p.status === 'pending' ? '<br><small class="text-amber">Invoice is already fully paid</small>' : '') + '</td>' +
      (withActions ? '<td class="actions">' + btn('Edit', 'promise-edit', { id: p.id, small: true, kind: 'ghost' }) + btn('Fulfilled', 'promise-fulfil', { id: p.id, small: true, icon: 'check' }) + btn('Broken', 'promise-broken', { id: p.id, small: true, kind: 'danger-ghost' }) + '</td>' : '') + '</tr>';
  }
  function promiseTable(list, withActions, emptyTitle, emptyText) {
    if (!list.length) return empty(emptyTitle, emptyText);
    return '<div class="table-wrap"><table class="table"><thead><tr><th>Invoice</th><th>Customer</th><th class="num">Promised amount</th><th>Promised date</th><th>Timing</th><th>Contact & notes</th>' + (withActions ? '<th>Update</th>' : '') + '</tr></thead><tbody>' + list.map(function (p) { return promiseRow(p, withActions); }).join('') + '</tbody></table></div>';
  }
  function pagePromises() {
    var t = ctx.today;
    var valid = state.promises.filter(function (p) { return ctx.inv[p.invoiceId]; });
    var pend = valid.filter(function (p) { return p.status === 'pending'; });
    var upcoming = pend.filter(function (p) { return p.promisedDate >= t; }).sort(function (a, b) { return a.promisedDate.localeCompare(b.promisedDate); });
    var late = pend.filter(function (p) { return p.promisedDate < t; }).sort(function (a, b) { return a.promisedDate.localeCompare(b.promisedDate); });
    var hist = valid.filter(function (p) { return p.status !== 'pending'; }).sort(function (a, b) { return (b.resolvedDate || '').localeCompare(a.resolvedDate || '') || (b.resolvedTs || 0) - (a.resolvedTs || 0); }).slice(0, 25);
    var d30 = C.addDays(t, -30);
    var week = promisesDueWeek();
    var kpis = '<div class="kpi-grid kpi-grid-5">' +
      kpi('Promised, not yet received', money(C.sum(pend, function (p) { return p.amount; }), 0), plural(pend.length, 'open promise') + ' · not counted as cash', 'attention') +
      kpi('Due this week', String(week.length), money(C.sum(week, function (p) { return p.amount; }), 0) + ' promised (Mon–Sun)') +
      kpi('Promise date passed', String(late.length), late.length ? 'Check the bank and update these' : 'Nothing to check', late.length ? 'alert' : null) +
      kpi('Fulfilled (last 30 days)', String(valid.filter(function (p) { return p.status === 'fulfilled' && p.resolvedDate >= d30; }).length), 'Payment received as promised', 'positive') +
      kpi('Broken (last 30 days)', String(valid.filter(function (p) { return p.status === 'broken' && p.resolvedDate >= d30; }).length), 'Promised date was missed', 'alert') + '</div>';
    var hasOpen = ctx.rows.some(function (r) { return !r.isPaid && !r.pendingPromise; });
    var form = hasOpen ? '<form id="promise-form" class="form-grid" onsubmit="return false">' + formErrorBox +
      field('Invoice', '<select id="pf-invoice"><option value="">Choose an unpaid invoice…</option>' + openInvoiceOptions('', function (r) { return !r.pendingPromise; }) + '</select>', 'Only unpaid invoices without an open promise are listed.', 'pf-invoice') +
      field('Promised payment date', '<input id="pf-date" type="date" min="' + t + '" value="' + C.addDays(t, 7) + '">', 'Today or later.', 'pf-date') +
      field('Promised amount (HKD)', '<input id="pf-amount" type="number" min="0.01" step="0.01" placeholder="Leave blank for the full balance">', 'Must not be more than the outstanding balance.', 'pf-amount') +
      field('Customer contact', '<input id="pf-contact" type="text" maxlength="80" placeholder="Leave blank to use the invoice contact">', '', 'pf-contact') +
      '<div class="field span-2"><label for="pf-notes">Contact notes</label><textarea id="pf-notes" rows="2" maxlength="500" placeholder="e.g. Spoke with AP, payment in Thursday\'s run"></textarea></div>' +
      '<div class="span-2 btn-row">' + btn('Save promise', 'save-promise-form', { kind: 'primary', icon: 'check' }) + '</div></form>'
      : empty('No invoice available for a new promise', 'All unpaid invoices already have an open promise, or there are no unpaid invoices.');
    return pageHeader('Promise-to-Pay', 'Record when a customer commits to pay, then mark the promise fulfilled or broken. <strong>A promise is never counted as money collected</strong> – it only becomes cash when you record the payment.') +
      kpis +
      card('Record a new payment promise', form) +
      card('Overdue promises – please update', promiseTable(late, true, 'No overdue promises', 'Every promise with a past date has been marked fulfilled or broken.'), { side: late.length ? badge(late.length + ' to check', 'alert') : '' }) +
      card('Upcoming payment promises', promiseTable(upcoming, true, 'No upcoming promises', 'Use the form above when a customer gives you a payment date.')) +
      card('Promise history', promiseTable(hist, false, 'No completed promises yet', 'Fulfilled and broken promises will be listed here.'));
  }

  /* =========================================================
   * PAGE 6 — DISPUTE MANAGEMENT
   * ======================================================= */
  function pageDisputes() {
    var f = ui.disp, t = ctx.today;
    var all = state.disputes.filter(function (d) { return ctx.inv[d.invoiceId]; });
    var active = all.filter(function (d) { return d.status !== 'resolved' && !ctx.inv[d.invoiceId].isPaid; });
    var chips = '<div class="chips">' + Object.keys(C.DISPUTE_TYPES).map(function (k) {
      var n = active.filter(function (d) { return d.type === k; }).length;
      return '<button type="button" class="chip' + (f.type === k ? ' chip-on' : '') + '" data-action="disp-type" data-arg="' + k + '"' + (f.type === k ? ' aria-pressed="true"' : ' aria-pressed="false"') + '><span>' + esc(C.DISPUTE_TYPES[k]) + '</span><strong>' + n + '</strong></button>';
    }).join('') + '</div>';
    var list = all.filter(function (d) {
      if (f.type !== 'all' && d.type !== f.type) return false;
      var paid = ctx.inv[d.invoiceId].isPaid;
      if (f.status === 'active') return d.status !== 'resolved' && !paid;
      if (f.status === 'all') return true;
      return d.status === f.status;
    }).sort(function (a, b) { return a.openedDate.localeCompare(b.openedDate); });
    var filters = '<div class="filters">' +
      '<select id="disp-type" data-bind="disp.type" aria-label="Filter by issue type">' + options([['all', 'All issue types']].concat(Object.keys(C.DISPUTE_TYPES).map(function (k) { return [k, C.DISPUTE_TYPES[k]]; })), f.type) + '</select>' +
      '<select id="disp-status" data-bind="disp.status" aria-label="Filter by status">' + options([['active', 'Active issues only'], ['all', 'All issues incl. resolved'], ['open', DISPUTE_STATUS_LABEL('open')], ['in_review', DISPUTE_STATUS_LABEL('in_review')], ['awaiting_customer', DISPUTE_STATUS_LABEL('awaiting_customer')], ['resolved', 'Resolved']], f.status) + '</select>' +
      btn('Clear filters', 'disp-clear', { kind: 'ghost', disabled: f.type === 'all' && f.status === 'active' }) + '</div>';
    var table = !list.length ? empty(all.length ? 'No issues match these filters' : 'No disputes recorded', all.length ? 'Try another issue type or status.' : 'When a customer raises a problem with an invoice, log it here so the recommendations change.', all.length ? btn('Clear filters', 'disp-clear') : btn('Log a new issue', 'new-dispute', { kind: 'primary', icon: 'plus' })) :
      '<div class="table-wrap"><table class="table"><thead><tr><th>Invoice</th><th>Customer</th><th>Issue</th><th class="num">Amount in question</th><th class="num">Outstanding</th><th>Opened</th><th>Status</th><th>Latest note</th><th>What to do now</th><th></th></tr></thead><tbody>' +
      list.map(function (d) {
        var r = ctx.inv[d.invoiceId];
        var last = d.notes.length ? d.notes[d.notes.length - 1] : null;
        return '<tr><td class="mono"><button type="button" class="link" data-action="open-invoice" data-id="' + r.id + '">' + r.id + '</button></td><td class="wrap">' + esc(r.customer.name) + '</td><td class="wrap">' + esc(C.DISPUTE_TYPES[d.type]) + '</td><td class="num">' + (d.amountInDispute ? money(d.amountInDispute) : '—') + '</td><td class="num">' + money(r.outstanding) + '</td><td>' + fmtDate(d.openedDate) + '<br><small class="muted">' + (d.status === 'resolved' ? 'Resolved ' + fmtDate(d.resolvedDate) : C.diffDays(t, d.openedDate) + ' days open') + '</small></td><td>' + badge(C.DISPUTE_STATUSES[d.status], d.status === 'resolved' ? 'positive' : d.status === 'open' ? 'alert' : 'attention') + '</td><td class="wrap note-cell">' + (last ? esc(last.text) : '—') + '</td><td class="wrap rec-cell">' + (r.activeDispute && r.activeDispute.id === d.id ? esc(r.recommendation.title) : r.isPaid ? 'Invoice paid' : esc(r.recommendation.title)) + '</td><td>' + btn('Update', 'update-dispute', { id: d.id, small: true }) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    return pageHeader('Dispute Management', 'Invoices that are held up by a document, an approval or a disagreement. A dispute is not treated as bad faith: while an issue is open, the system recommends fixing the issue instead of sending payment reminders. Update the status and the recommendation changes automatically.',
      btn('Log a new issue', 'new-dispute', { kind: 'primary', icon: 'plus', disabled: !ctx.rows.some(function (r) { return !r.isPaid && !r.activeDispute; }) })) +
      card('Active issues by type', chips) + card('', filters + '<p class="table-summary">Showing <strong>' + list.length + '</strong> of ' + all.length + ' issues</p>' + table, { cls: 'card-flush' });
  }
  function DISPUTE_STATUS_LABEL(k) { return C.DISPUTE_STATUSES[k]; }
  function previewRecommendation(r, type, status) {
    var fake = Object.assign({}, r);
    fake.activeDispute = status === 'resolved' ? null : Object.assign({}, r.activeDispute || { notes: [], amountInDispute: 0 }, { type: type, status: status });
    fake.missingDocs = fake.activeDispute && (type === 'missing_pod' || type === 'missing_po') ? ['x'] : [];
    return C.recommend(fake, r.customer);
  }
  function disputeForm(d, r) {
    var types = Object.keys(C.DISPUTE_TYPES).map(function (k) { return [k, C.DISPUTE_TYPES[k]]; });
    var stats = Object.keys(C.DISPUTE_STATUSES).map(function (k) { return [k, C.DISPUTE_STATUSES[k]]; });
    var pv = r ? previewRecommendation(r, d ? d.type : 'missing_pod', d ? d.status : 'open') : null;
    return formErrorBox + '<div class="form-grid">' +
      (d ? '' : field('Invoice', '<select id="df-invoice" data-live="dispute-preview"><option value="">Choose an unpaid invoice…</option>' + openInvoiceOptions(r ? r.id : '', function (x) { return !x.activeDispute; }) + '</select>', '', 'df-invoice')) +
      field('Issue type', '<select id="df-type" data-live="dispute-preview">' + options(types, d ? d.type : 'missing_pod') + '</select>', '', 'df-type') +
      field('Status', '<select id="df-status" data-live="dispute-preview">' + options(stats, d ? d.status : 'open') + '</select>', '', 'df-status') +
      field('Amount in question (HKD)', '<input id="df-amount" type="number" min="0" step="0.01" value="' + (d ? d.amountInDispute : '') + '" placeholder="0 if not about money">', 'Optional. Used to suggest paying the undisputed part.', 'df-amount') +
      '<div class="field span-2"><label for="df-note">' + (d ? 'Add a note' : 'What did the customer say?') + '</label><textarea id="df-note" rows="3" maxlength="600" placeholder="' + (d ? 'e.g. POD received from trucker and emailed to customer' : 'e.g. Customer needs signed POD before approving') + '"></textarea></div>' +
      '</div><div id="rec-preview" class="rec-preview">' + (pv ? previewHtml(pv) : '<p class="muted small">Choose an invoice to preview the recommendation.</p>') + '</div>';
  }
  function previewHtml(rc) { return '<p class="small muted">Recommendation after saving ' + demoTag() + '</p><p class="rec-title">' + esc(rc.title) + '</p><p class="small">' + esc(rc.detail) + '</p>'; }

  /* =========================================================
   * PAGE 7 — RECOVERY REPORTS
   * ======================================================= */
  function reportRange() {
    var t = ctx.today, p = ui.rep.period, ws = C.weekStart(t);
    if (p === 'this_week') return [ws, C.addDays(ws, 6), 'This week'];
    if (p === 'last_week') return [C.addDays(ws, -7), C.addDays(ws, -1), 'Last week'];
    if (p === 'last_month') { var lm = C.monthStart(C.addDays(C.monthStart(t), -1)); return [lm, C.monthEnd(lm), 'Last month']; }
    if (p === 'last_30') return [C.addDays(t, -29), t, 'Last 30 days'];
    if (p === 'last_90') return [C.addDays(t, -89), t, 'Last 90 days'];
    if (p === 'custom' && C.isDateStr(ui.rep.from) && C.isDateStr(ui.rep.to) && ui.rep.from <= ui.rep.to) return [ui.rep.from, ui.rep.to, 'Custom period'];
    return [C.monthStart(t), C.monthEnd(t), 'This month'];
  }
  function customerActivity(st) {
    var map = {};
    function row(cid) { return map[cid] = map[cid] || { cid: cid, cash: 0, pays: 0, fus: 0, promised: 0, made: 0, fulfilled: 0, broken: 0 }; }
    st.payments.forEach(function (p) { var r = ctx.inv[p.invoiceId]; if (!r) return; var x = row(r.customerId); x.cash += p.amount; x.pays++; });
    st.followups.forEach(function (f) { var r = ctx.inv[f.invoiceId]; if (!r) return; row(r.customerId).fus++; });
    st.promisesMade.forEach(function (p) { var r = ctx.inv[p.invoiceId]; if (!r) return; var x = row(r.customerId); x.made++; x.promised += p.amount; });
    state.promises.forEach(function (p) {
      var r = ctx.inv[p.invoiceId]; if (!r || !p.resolvedDate || p.resolvedDate < st.from || p.resolvedDate > st.to) return;
      if (p.status === 'fulfilled') row(r.customerId).fulfilled++;
      if (p.status === 'broken') row(r.customerId).broken++;
    });
    return Object.keys(map).map(function (k) {
      var x = map[k], cr = ctx.cust[k];
      x.name = cr ? cr.name : k; x.outstanding = cr ? cr.outstanding : 0; x.overdue = cr ? cr.overdue : 0; x.cash = C.round2(x.cash); x.promised = C.round2(x.promised);
      return x;
    }).sort(function (a, b) { return b.cash - a.cash || b.fus - a.fus; });
  }
  function weeklyRows(n) {
    var ws = C.weekStart(ctx.today), out = [];
    for (var i = n - 1; i >= 0; i--) {
      var from = C.addDays(ws, -7 * i), to = C.addDays(from, 6);
      var st = C.periodStats(state, ctx, from, to);
      out.push({ from: from, to: to, st: st, current: i === 0 });
    }
    return out;
  }
  function pageReports() {
    if (!state.invoices.length) return pageHeader('Recovery Reports', 'Cash received, promises and balances for any period.') + card('', empty('Nothing to report yet', 'Load the demo data or import invoices first.', btn('Load demo data', 'reset-demo', { kind: 'primary' })));
    var rg = reportRange();
    var st = C.periodStats(state, ctx, rg[0], rg[1]);
    var open = ctx.rows.filter(function (r) { return !r.isPaid; });
    var pendingPromises = state.promises.filter(function (p) { return p.status === 'pending' && ctx.inv[p.invoiceId] && !ctx.inv[p.invoiceId].isPaid; });
    var controls = '<div class="filters">' +
      '<div class="seg" role="tablist" aria-label="Report view">' + [['summary', 'Period summary'], ['weekly', 'Weekly report']].map(function (v) { return '<button type="button" role="tab" aria-selected="' + (ui.rep.view === v[0]) + '" class="seg-btn' + (ui.rep.view === v[0] ? ' on' : '') + '" data-action="rep-view" data-arg="' + v[0] + '">' + v[1] + '</button>'; }).join('') + '</div>' +
      (ui.rep.view === 'summary' ? '<select id="rep-period" data-bind="rep.period" aria-label="Report period">' + options([['this_week', 'This week'], ['last_week', 'Last week'], ['this_month', 'This month'], ['last_month', 'Last month'], ['last_30', 'Last 30 days'], ['last_90', 'Last 90 days'], ['custom', 'Custom dates…']], ui.rep.period) + '</select>' +
        (ui.rep.period === 'custom' ? '<label class="inline-field">From <input id="rep-from" type="date" value="' + esc(ui.rep.from) + '" data-bind="rep.from" data-event="change"></label><label class="inline-field">To <input id="rep-to" type="date" value="' + esc(ui.rep.to) + '" data-bind="rep.to" data-event="change"></label>' : '') : '') +
      '<span class="spacer"></span>' + (ui.rep.view === 'summary' ? btn('Export report (CSV)', 'export-report', { icon: 'download' }) : btn('Export weekly report (CSV)', 'export-weekly', { icon: 'download' })) + btn('Export invoices (CSV)', 'export-invoices-all', { icon: 'download', kind: 'ghost' }) + '</div>';
    var badCustom = ui.rep.period === 'custom' && rg[2] !== 'Custom period';
    var three = '<div class="money-types">' +
      '<div class="mtype mtype-cash"><span class="mtype-label">' + icon('cash') + 'Cash actually received</span><span class="mtype-value">' + money(st.cashReceived) + '</span><span class="mtype-sub">' + plural(st.paymentCount, 'payment') + ' recorded between ' + fmtDate(st.from) + ' and ' + fmtDate(st.to) + '</span></div>' +
      '<div class="mtype mtype-promise"><span class="mtype-label">' + icon('promise') + 'Customer payment promises</span><span class="mtype-value">' + money(C.sum(pendingPromises, function (p) { return p.amount; })) + '</span><span class="mtype-sub">' + plural(pendingPromises.length, 'open promise') + ' today. <strong>Not cash</strong> – never counted as collected.</span></div>' +
      '<div class="mtype mtype-out"><span class="mtype-label">' + icon('invoices') + 'Amounts still outstanding</span><span class="mtype-value">' + money(C.sum(open, function (r) { return r.outstanding; })) + '</span><span class="mtype-sub">' + plural(open.length, 'unpaid invoice') + ' today, of which ' + money(C.sum(open.filter(function (r) { return r.daysOverdue > 0; }), function (r) { return r.outstanding; })) + ' is overdue</span></div></div>';
    if (ui.rep.view === 'weekly') {
      var weeks = weeklyRows(8);
      var maxCash = Math.max.apply(null, weeks.map(function (w) { return w.st.cashReceived; }).concat([1]));
      var chart = '<div class="wchart" role="img" aria-label="Cash received per week for the last 8 weeks">' + weeks.map(function (w) {
        var h = w.st.cashReceived / maxCash * 100;
        return '<div class="wcol"><span class="wval">' + money(w.st.cashReceived, 0) + '</span><span class="wbar-wrap"><span class="wbar' + (w.current ? ' wbar-cur' : '') + '" style="height:' + Math.max(w.st.cashReceived ? 2 : 0, h).toFixed(1) + '%"></span></span><span class="wlab">' + fmtDate(w.from).split(' ').slice(0, 2).join(' ') + '</span></div>';
      }).join('') + '</div><p class="foot-note">Cash received per week (Monday to Sunday). The current week is still in progress.</p>';
      var wt = '<div class="table-wrap"><table class="table"><thead><tr><th>Week</th><th class="num">Cash received</th><th class="num">Payments</th><th class="num">Invoices recovered</th><th class="num">Follow-ups</th><th class="num">Promises made (not cash)</th><th class="num">Fulfilled</th><th class="num">Broken</th><th class="num">Disputes resolved</th></tr></thead><tbody>' +
        weeks.slice().reverse().map(function (w) {
          return '<tr><td>' + fmtDate(w.from) + ' – ' + fmtDate(w.to) + (w.current ? ' ' + badge('In progress', 'info') : '') + '</td><td class="num"><strong>' + money(w.st.cashReceived) + '</strong></td><td class="num">' + w.st.paymentCount + '</td><td class="num">' + w.st.invoicesRecovered + '</td><td class="num">' + w.st.followups.length + '</td><td class="num">' + money(C.sum(w.st.promisesMade, function (p) { return p.amount; })) + ' <small class="muted">(' + w.st.promisesMade.length + ')</small></td><td class="num">' + w.st.promisesFulfilled + '</td><td class="num">' + w.st.promisesBroken + '</td><td class="num">' + w.st.disputesResolved + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      return pageHeader('Recovery Reports', 'Weekly view of collection work for the last 8 weeks. Cash, promises and outstanding balances are always shown separately.') + card('', controls, { cls: 'card-tight' }) + three + card('Cash received by week', chart) + card('Weekly report', wt, { cls: 'card-flush' });
    }
    var ca = customerActivity(st);
    var kpis = '<div class="kpi-grid kpi-grid-4">' +
      kpi('Opening overdue balance', money(st.openingOverdue, 0), 'Overdue at the start of ' + fmtDate(st.from)) +
      kpi('Payments received in period', money(st.cashReceived, 0), plural(st.paymentCount, 'payment') + ' · cash only', 'positive') +
      kpi(st.closingDate === ctx.today ? 'Current overdue balance' : 'Overdue balance at period end', money(st.closingOverdue, 0), 'As at ' + fmtDate(st.closingDate), 'alert') +
      kpi('Invoices recovered', String(st.invoicesRecovered), 'Overdue invoices fully paid in period') +
      kpi('Disputes resolved', String(st.disputesResolved), 'Issues marked resolved in period') +
      kpi('Promises fulfilled', String(st.promisesFulfilled), 'Paid as promised', 'positive') +
      kpi('Broken promises', String(st.promisesBroken), 'Promised date missed', st.promisesBroken ? 'alert' : null) +
      kpi('Follow-ups made', String(st.followups.length), 'Calls, emails and messages logged') + '</div>';
    var tot = { cash: C.sum(ca, function (x) { return x.cash; }), fus: C.sum(ca, function (x) { return x.fus; }), promised: C.sum(ca, function (x) { return x.promised; }) };
    var table = ca.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>Customer</th><th class="num">Cash received</th><th class="num">Payments</th><th class="num">Follow-ups</th><th class="num">Promised in period (not cash)</th><th class="num">Fulfilled</th><th class="num">Broken</th><th class="num">Still outstanding today</th></tr></thead><tbody>' +
      ca.map(function (x) {
        return '<tr><td class="wrap"><button type="button" class="link" data-action="open-customer" data-id="' + x.cid + '">' + esc(x.name) + '</button></td><td class="num"><strong>' + money(x.cash) + '</strong></td><td class="num">' + x.pays + '</td><td class="num">' + x.fus + '</td><td class="num">' + money(x.promised) + '</td><td class="num">' + x.fulfilled + '</td><td class="num">' + (x.broken ? '<strong class="text-red">' + x.broken + '</strong>' : '0') + '</td><td class="num">' + money(x.outstanding) + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td>Total</td><td class="num">' + money(tot.cash) + '</td><td class="num">' + st.paymentCount + '</td><td class="num">' + tot.fus + '</td><td class="num">' + money(tot.promised) + '</td><td class="num">' + st.promisesFulfilled + '</td><td class="num">' + st.promisesBroken + '</td><td class="num">' + money(C.sum(ca, function (x) { return x.outstanding; })) + '</td></tr></tfoot></table></div>'
      : empty('No collection activity in this period', 'Try a longer period such as "Last 90 days".');
    return pageHeader('Recovery Reports', 'Results for <strong>' + esc(rg[2].toLowerCase()) + '</strong>: ' + fmtDate(st.from) + ' to ' + fmtDate(st.to) + '. Only recorded payments count as cash collected. Promises are shown separately and never added to collections.') +
      card('', controls + (badCustom ? '<p class="form-error">Choose a valid "From" and "To" date (From must be on or before To). Showing this month meanwhile.</p>' : ''), { cls: 'card-tight' }) + three + kpis +
      card('Collection activity by customer', table, { cls: 'card-flush' });
  }

  /* =========================================================
   * PAGE 8 — SETTINGS
   * ======================================================= */
  function pageSettings() {
    var s = state.settings;
    var profile = '<div class="form-grid">' +
      field('Company name', '<input id="st-name" type="text" maxlength="80" value="' + esc(s.companyName) + '">', '', 'st-name') +
      field('Business registration no.', '<input id="st-br" type="text" maxlength="40" value="' + esc(s.brNumber) + '">', '', 'st-br') +
      '<div class="field span-2"><label for="st-address">Address</label><input id="st-address" type="text" maxlength="160" value="' + esc(s.companyAddress) + '"></div>' +
      field('Accounts email', '<input id="st-email" type="email" maxlength="80" value="' + esc(s.companyEmail) + '">', 'Used in email signatures only.', 'st-email') +
      field('Phone', '<input id="st-phone" type="text" maxlength="40" value="' + esc(s.companyPhone) + '">', '', 'st-phone') +
      field('Email sign-off name', '<input id="st-sender" type="text" maxlength="60" value="' + esc(s.senderName) + '">', '', 'st-sender') +
      field('Email sign-off title', '<input id="st-title" type="text" maxlength="60" value="' + esc(s.senderTitle) + '">', '', 'st-title') +
      '</div><div class="btn-row">' + btn('Save company profile', 'save-profile', { kind: 'primary', icon: 'check' }) + '</div>';
    var prefs = '<div class="form-grid">' +
      field('Display currency', '<select id="st-currency">' + options([['HKD', 'HKD – Hong Kong dollar'], ['USD', 'USD – US dollar']], s.currency) + '</select>', 'Invoices are stored in HKD. USD shows a converted view at a fixed demo rate of 7.80 HKD = 1 USD. Forms and emails always use HKD.', 'st-currency') +
      field('Default payment terms', '<select id="st-terms">' + options([[30, '30 days'], [45, '45 days'], [60, '60 days']], s.defaultTerms) + '</select>', 'Used when an imported invoice has no due date or terms.', 'st-terms') +
      '</div><div class="btn-row">' + btn('Save preferences', 'save-prefs', { kind: 'primary', icon: 'check' }) + '</div>';
    var w = s.riskWeights, th = s.riskThresholds;
    var risk = '<p class="small muted">Each factor adds up to its maximum points. The total is capped at 100. A higher maximum makes that factor matter more. Disputes are deliberately low-weighted because a dispute is not proof of bad faith.</p><div class="form-grid form-grid-4">' +
      C.RISK_FACTORS.map(function (f) { return field(f.label + ' (max pts)', '<input id="rw-' + f.key + '" type="number" min="0" max="60" step="1" value="' + w[f.key] + '">', '', 'rw-' + f.key); }).join('') +
      '</div><h3 class="mt">Risk category thresholds</h3><div class="form-grid form-grid-4">' +
      field('Medium starts at', '<input id="rt-medium" type="number" min="1" max="98" step="1" value="' + th.medium + '">', '', 'rt-medium') +
      field('High starts at', '<input id="rt-high" type="number" min="2" max="99" step="1" value="' + th.high + '">', '', 'rt-high') +
      field('Critical starts at', '<input id="rt-critical" type="number" min="3" max="100" step="1" value="' + th.critical + '">', 'Below Medium is Low.', 'rt-critical') +
      '</div>' + formErrorBox.replace('form-error"', 'form-error" data-scope="risk"') + '<div class="btn-row">' + btn('Save risk settings', 'save-risk', { kind: 'primary', icon: 'check' }) + btn('Restore default risk settings', 'risk-defaults', { kind: 'ghost' }) + '</div>';
    var counts = state.invoices.length + ' invoices, ' + state.customers.length + ' customers, ' + state.payments.length + ' payments, ' + state.followups.length + ' follow-ups, ' + state.promises.length + ' promises, ' + state.disputes.length + ' disputes';
    var data = '<p class="small">Your data is stored only in this browser on this computer (localStorage). Nothing is uploaded anywhere. <br><strong>Currently stored:</strong> ' + counts + '.' + (state.seededOn ? ' Demo data created on ' + fmtDate(state.seededOn) + '.' : '') + '</p>' +
      (storageOK ? '' : '<p class="form-error">This browser is blocking storage, so changes will be lost when the page is closed.</p>') +
      '<div class="data-actions">' +
      '<div><h3>Export</h3><p class="small muted">Download copies of the data.</p><div class="btn-col">' + btn('Export all demo data (JSON backup)', 'export-json', { icon: 'download' }) + btn('Export invoices (CSV)', 'export-invoices-all', { icon: 'download', disabled: !state.invoices.length }) + '</div></div>' +
      '<div><h3>Import</h3><p class="small muted">Add invoices from a CSV file. You will see a check before anything is saved.</p><div class="btn-col">' + btn('Import invoices (CSV)', 'import-csv', { icon: 'upload' }) + '</div></div>' +
      '<div><h3>Reset</h3><p class="small muted">Go back to the original fictional demo data. All your changes will be lost.</p><div class="btn-col">' + btn('Reset demo data', 'reset-demo', { kind: 'danger', icon: 'refresh' }) + btn('Remove all data (start empty)', 'clear-data', { kind: 'danger-ghost' }) + '</div></div></div>';
    return pageHeader('Settings', 'Company details, currency, payment terms, how the risk score is calculated, and tools to export, import or reset the demo data.') +
      '<div class="grid-2">' + card('Demo company profile', profile) + card('Currency & payment terms', prefs) + '</div>' +
      card('Risk score settings', risk) + card('Demo data', data) +
      '<p class="foot-note center">AR Recovery Desk is a functional sales prototype with fictional data. It is not production software, does not send emails, and does not use any AI model.</p>';
  }

  var PAGES = { overview: pageOverview, invoices: pageInvoices, assistant: pageAssistant, customers: pageCustomers, promises: pagePromises, disputes: pageDisputes, reports: pageReports, settings: pageSettings };

  /* =========================================================
   * FORMS IN MODALS
   * ======================================================= */
  function methodOptions() { return options(C.METHODS.map(function (m) { return [m, m]; }), C.METHODS[0]); }
  function paymentModal(r, promise) {
    var t = ctx.today;
    var amount = promise ? Math.min(promise.amount, r.outstanding) : r.outstanding;
    var pend = promise || r.pendingPromise;
    var body = formErrorBox + '<p class="small muted">Record money that has actually arrived in the bank. This is the only way an amount counts as collected.</p><div class="form-grid">' +
      field('Payment date', '<input id="pm-date" type="date" min="' + r.invoiceDate + '" max="' + t + '" value="' + t + '">', 'Cannot be in the future.', 'pm-date') +
      field('Amount received (HKD)', '<input id="pm-amount" type="number" min="0.01" step="0.01" max="' + r.outstanding + '" value="' + amount.toFixed(2) + '">', 'Outstanding: ' + C.fmtHKD(r.outstanding), 'pm-amount') +
      field('Payment method', '<select id="pm-method">' + methodOptions() + '</select>', '', 'pm-method') +
      field('Bank reference', '<input id="pm-ref" type="text" maxlength="40" placeholder="Optional">', '', 'pm-ref') + '</div>' +
      (pend ? '<label class="check"><input id="pm-fulfil" type="checkbox" checked> Mark the open promise (' + C.fmtHKD(pend.amount) + ' by ' + fmtDate(pend.promisedDate) + ') as fulfilled</label>' : '');
    openModal('Record payment · ' + r.id, body, btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Save payment', 'save-payment', { kind: 'primary', id: r.id, icon: 'check', arg: pend ? pend.id : '' }), 'modal-md');
  }
  function savePayment(id, promiseId) {
    var r = ctx.inv[id]; if (!r) return;
    var date = val('pm-date'), amount = C.round2(Number(val('pm-amount')));
    if (!C.isDateStr(date)) return formError('Please enter a valid payment date.');
    if (date > ctx.today) return formError('The payment date cannot be in the future.');
    if (date < r.invoiceDate) return formError('The payment date cannot be before the invoice date (' + fmtDate(r.invoiceDate) + ').');
    if (!(amount > 0)) return formError('Please enter an amount greater than 0.');
    if (amount > r.outstanding + 0.001) return formError('The amount is more than the outstanding balance of ' + C.fmtHKD(r.outstanding) + '. Overpayments are not supported in this demo.');
    var ts = C.nowStamp();
    state.payments.push({ id: nextId('pay', 'PAY', 4), invoiceId: id, date: date, amount: amount, method: val('pm-method') || C.METHODS[0], reference: val('pm-ref'), ts: ts });
    var fulfil = document.getElementById('pm-fulfil');
    if (promiseId && fulfil && fulfil.checked) {
      var p = state.promises.filter(function (x) { return x.id === promiseId; })[0];
      if (p) { p.status = 'fulfilled'; p.resolvedDate = date; p.resolvedTs = ts; p.resolutionNote = 'Payment of ' + C.fmtHKD(amount) + ' recorded.'; }
    }
    var left = C.round2(r.outstanding - amount);
    closeModal();
    commit('Payment of ' + C.fmtHKD(amount) + ' recorded. ' + (left <= 0 ? 'Invoice ' + id + ' is now fully paid.' : 'Remaining balance: ' + C.fmtHKD(left) + '.'));
  }
  function promiseModal(r) {
    if (r.pendingPromise) {
      openModal('Open promise already exists', '<p class="confirm-text">' + esc(r.customer.name) + ' already promised ' + C.fmtHKD(r.pendingPromise.amount) + ' by ' + fmtDate(r.pendingPromise.promisedDate) + ' for ' + r.id + '. Please mark that promise fulfilled or broken on the Promise-to-Pay page before recording a new one.</p>',
        btn('Close', 'close-modal', { kind: 'ghost' }) + btn('Go to Promise-to-Pay', 'go', { kind: 'primary', arg: 'promises' }), 'modal-sm');
      return;
    }
    var t = ctx.today;
    var body = formErrorBox + '<div class="form-grid">' +
      field('Promised payment date', '<input id="pr-date" type="date" min="' + t + '" value="' + C.addDays(t, 7) + '">', 'Today or later.', 'pr-date') +
      field('Promised amount (HKD)', '<input id="pr-amount" type="number" min="0.01" step="0.01" value="' + r.outstanding.toFixed(2) + '">', 'Outstanding: ' + C.fmtHKD(r.outstanding), 'pr-amount') +
      field('Customer contact', '<input id="pr-contact" type="text" maxlength="80" value="' + esc(r.customer.contact) + '">', '', 'pr-contact') +
      '<div class="field span-2"><label for="pr-notes">Contact notes</label><textarea id="pr-notes" rows="2" maxlength="500"></textarea></div></div>' +
      '<p class="hint">' + icon('info', 'ic-inline') + 'A promise is not money received. It will not change collected totals.</p>';
    openModal('Record payment promise · ' + r.id, body, btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Save promise', 'save-promise', { kind: 'primary', id: r.id, icon: 'check' }), 'modal-md');
  }
  function addPromise(id, date, amountRaw, contact, notes) {
    var r = ctx.inv[id];
    if (!r) return formError('Please choose an invoice.');
    if (r.isPaid) return formError('This invoice is already fully paid.');
    if (r.pendingPromise) return formError('This invoice already has an open promise. Mark it fulfilled or broken first.');
    if (!C.isDateStr(date)) return formError('Please enter a valid promised date.');
    if (date < ctx.today) return formError('The promised date cannot be in the past.');
    var amount = amountRaw === '' ? r.outstanding : C.round2(Number(amountRaw));
    if (!(amount > 0)) return formError('Please enter a promised amount greater than 0.');
    if (amount > r.outstanding + 0.001) return formError('The promised amount is more than the outstanding balance of ' + C.fmtHKD(r.outstanding) + '.');
    state.promises.push({ id: nextId('pr', 'P', 3), invoiceId: id, createdDate: ctx.today, promisedDate: date, amount: amount, contact: contact || r.customer.contact, notes: notes, status: 'pending', resolvedDate: null, resolutionNote: '', ts: C.nowStamp() });
    closeModal();
    commit('Promise saved: ' + C.fmtHKD(amount) + ' by ' + fmtDate(date) + '. It is tracked separately from cash received.');
    return true;
  }
  function fulfilModal(p) {
    var r = ctx.inv[p.invoiceId];
    if (r.isPaid) {
      confirmBox('Mark promise fulfilled', 'Invoice ' + r.id + ' is already fully paid, so no new payment is needed. Mark this promise as fulfilled?', 'Mark fulfilled', function () {
        p.status = 'fulfilled'; p.resolvedDate = ctx.today; p.resolvedTs = C.nowStamp(); p.resolutionNote = 'Invoice already fully paid.';
        closeModal(); commit('Promise marked as fulfilled.');
      });
      return;
    }
    paymentModal(r, p);
    var title = document.getElementById('modal-title'); if (title) title.textContent = 'Mark promise fulfilled · record the payment';
    var fu = document.getElementById('pm-fulfil'); if (fu) { fu.checked = true; fu.disabled = true; }
  }
  function brokenModal(p) {
    var r = ctx.inv[p.invoiceId];
    openModal('Mark promise as broken', formErrorBox + '<p class="confirm-text">' + esc(r.customer.name) + ' promised ' + C.fmtHKD(p.amount) + ' by ' + fmtDate(p.promisedDate) + ' for ' + r.id + '. Mark this promise as broken?</p>' +
      '<div class="field"><label for="pb-note">Note (optional)</label><textarea id="pb-note" rows="2" maxlength="300" placeholder="e.g. No payment received; customer not answering"></textarea></div>' +
      '<p class="hint">The risk score will rise and the recommendation will change to a broken-promise follow-up.</p>',
      btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Mark as broken', 'save-broken', { kind: 'danger', id: p.id }), 'modal-sm');
  }
  function followupModal(r) {
    var draft = ui.asst.draft && ui.asst.draft.id === r.id ? ui.asst.draft : null;
    var body = formErrorBox + '<div class="form-grid">' +
      field('Date', '<input id="fu-date" type="date" min="' + r.invoiceDate + '" max="' + ctx.today + '" value="' + ctx.today + '">', '', 'fu-date') +
      field('Channel', '<select id="fu-channel">' + options(Object.keys(C.CHANNELS).map(function (k) { return [k, C.CHANNELS[k]]; }), 'email') + '</select>', '', 'fu-channel') +
      field('Email scenario used', '<select id="fu-scenario">' + options([['', 'None / not an email']].concat(Object.keys(C.SCENARIOS).map(function (k) { return [k, C.SCENARIOS[k]]; })), draft ? draft.scenario : (r.recommendation.scenario || '')) + '</select>', '', 'fu-scenario') +
      field('Outcome', '<select id="fu-outcome">' + options(Object.keys(C.OUTCOMES).map(function (k) { return [k, C.OUTCOMES[k]]; }), 'no_response') + '</select>', 'Choose "No response" if you are still waiting for a reply.', 'fu-outcome') +
      '<div class="field span-2"><label for="fu-note">Note</label><textarea id="fu-note" rows="3" maxlength="600">' + esc(draft ? 'Sent "' + draft.subject + '" from my own mailbox.' : '') + '</textarea></div></div>' +
      '<p class="hint">' + icon('info', 'ic-inline') + 'This only records what you did. AR Recovery Desk never sends emails or messages.</p>';
    openModal('Record follow-up · ' + r.id, body, btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Save follow-up', 'save-followup', { kind: 'primary', id: r.id, icon: 'check' }), 'modal-md');
  }

  /* =========================================================
   * CSV IMPORT / EXPORT
   * ======================================================= */
  var importResult = null;
  var SAMPLE_CSV = 'invoice_id,customer_name,invoice_date,due_date,amount,amount_paid,description,po_number\r\n' +
    'IMP-0001,Kowloon Bay Electronics Trading Ltd,' + '{d60}' + ',' + '{d30}' + ',48500.00,0,Air freight HKG to SIN 600 kg,PO-77120\r\n' +
    'IMP-0002,Golden Bauhinia Garments Ltd,' + '{d45}' + ',' + '{d0}' + ',23800.00,10000.00,LCL consolidation Hong Kong to Manila,PO-55102\r\n';
  function sampleCSV() {
    var t = ctx.today;
    return SAMPLE_CSV.replace('{d60}', C.addDays(t, -60)).replace('{d30}', C.addDays(t, -30)).replace('{d45}', C.addDays(t, -45)).replace('{d0}', C.addDays(t, 0));
  }
  function importModal() {
    importResult = null;
    var body = '<p>Upload a <strong>.csv</strong> file (you can save one from Excel or Numbers with "Save as CSV").</p>' +
      '<div class="callout">' + icon('info') + '<div><strong>Required columns:</strong> invoice_id, customer_name, invoice_date (YYYY-MM-DD), amount<br><strong>Optional columns:</strong> due_date, payment_terms, amount_paid, description, po_number<br><span class="small muted">Amounts are in HKD. If due_date is blank, the default payment terms in Settings are used. New customer names are added automatically.</span></div></div>' +
      '<p class="small">Nothing is saved until you have checked the results and clicked Import. Existing invoices are never replaced without your confirmation.</p>' +
      '<div id="import-preview"></div>';
    openModal('Import invoices from CSV', body, btn('Download sample CSV', 'download-sample', { icon: 'download', kind: 'ghost' }) + btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Choose CSV file…', 'choose-csv', { icon: 'upload' }) + btn('Import', 'do-import', { kind: 'primary', domId: 'import-go', disabled: true }), 'modal-md');
  }
  function handleImportText(text, name) {
    var box = document.getElementById('import-preview');
    if (!box) return;
    var res = C.validateInvoiceCSV(text, state);
    importResult = res;
    var go = document.getElementById('import-go');
    if (res.fatal) {
      box.innerHTML = '<div class="callout callout-alert">' + icon('warn') + '<span><strong>' + esc(name) + ' cannot be imported.</strong> ' + esc(res.fatal) + '</span></div>';
      go.disabled = true; return;
    }
    var html = '<div class="import-sum"><div><strong>' + res.valid.length + '</strong><span>new invoices ready</span></div><div><strong>' + res.duplicates.length + '</strong><span>already exist</span></div><div><strong class="' + (res.errors.length ? 'text-red' : '') + '">' + res.errors.length + '</strong><span>rows with errors (skipped)</span></div></div>';
    if (res.newCustomers.length) html += '<p class="small"><strong>New customers that will be created:</strong> ' + esc(res.newCustomers.join(', ')) + '</p>';
    if (res.duplicates.length) html += '<label class="check check-warn"><input id="imp-replace" type="checkbox"> Replace the ' + plural(res.duplicates.length, 'existing invoice') + ' with the same ID (' + esc(res.duplicates.map(function (d) { return d.id; }).slice(0, 6).join(', ')) + (res.duplicates.length > 6 ? '…' : '') + '). Their payment records will be replaced by the file\'s figures.</label>';
    if (res.errors.length) html += '<div class="err-list"><p class="small"><strong>Rows that will be skipped:</strong></p><ul>' + res.errors.slice(0, 30).map(function (e) { return '<li>Line ' + e.line + ' (' + esc(e.id) + '): ' + esc(e.messages.join('; ')) + '</li>'; }).join('') + (res.errors.length > 30 ? '<li>…and ' + (res.errors.length - 30) + ' more</li>' : '') + '</ul></div>';
    if (!res.valid.length && !res.duplicates.length) html += '<p class="form-error">There are no valid rows to import. Please fix the errors above and try again.</p>';
    box.innerHTML = '<h3>Check results for ' + esc(name) + '</h3>' + html;
    go.disabled = !(res.valid.length || res.duplicates.length);
  }
  function doImport() {
    if (!importResult) return;
    var rep = document.getElementById('imp-replace');
    var replace = !!(rep && rep.checked);
    if (!importResult.valid.length && !replace) return formError('All valid rows already exist. Tick the "Replace" box to overwrite them, or cancel.');
    function run() {
      var out = C.applyInvoiceImport(state, importResult, replace);
      importResult = null;
      closeModal();
      ui.inv = { q: '', ageing: 'all', risk: 'all', customer: 'all', sort: 'date_desc' };
      location.hash = 'invoices';
      commit('Import complete: ' + plural(out.added, 'invoice') + ' added' + (out.replaced ? ', ' + out.replaced + ' replaced' : '') + '. All dashboards have been updated.');
    }
    if (replace && importResult.duplicates.length) {
      var res = importResult;
      confirmBox('Replace existing invoices?', 'You are about to overwrite ' + plural(res.duplicates.length, 'existing invoice') + ' (' + esc(res.duplicates.map(function (d) { return d.id; }).join(', ')) + '). This cannot be undone except by resetting the demo. Continue?', 'Yes, import and replace', function () { importResult = res; run(); }, true);
      return;
    }
    run();
  }
  function stamp() { return ctx.today; }
  function exportInvoices(rows, label) {
    if (!rows.length) { toast('There are no invoices to export.', 'error'); return; }
    download('ar-recovery-desk-invoices-' + (label || 'all') + '-' + stamp() + '.csv', C.invoicesCSV(ctx, rows));
    toast('Exported ' + plural(rows.length, 'invoice') + ' to CSV. Check your Downloads folder.');
  }
  function exportReport() {
    var rg = reportRange(), st = C.periodStats(state, ctx, rg[0], rg[1]);
    var pend = state.promises.filter(function (p) { return p.status === 'pending' && ctx.inv[p.invoiceId] && !ctx.inv[p.invoiceId].isPaid; });
    var open = ctx.rows.filter(function (r) { return !r.isPaid; });
    var rows = [['AR Recovery Desk – Recovery report (DEMO DATA, fictional)'], ['Company', state.settings.companyName], ['Period', st.from + ' to ' + st.to], ['Currency', 'HKD'], [],
      ['Metric', 'Value'],
      ['Opening overdue balance', st.openingOverdue.toFixed(2)],
      ['Cash actually received in period', st.cashReceived.toFixed(2)],
      ['Number of payments in period', st.paymentCount],
      ['Overdue balance at ' + st.closingDate, st.closingOverdue.toFixed(2)],
      ['Invoices recovered', st.invoicesRecovered],
      ['Disputes resolved', st.disputesResolved],
      ['Payment promises fulfilled', st.promisesFulfilled],
      ['Broken promises', st.promisesBroken],
      ['Follow-ups made', st.followups.length],
      ['Open customer promises today (NOT cash)', C.sum(pend, function (p) { return p.amount; }).toFixed(2)],
      ['Amounts still outstanding today', C.sum(open, function (r) { return r.outstanding; }).toFixed(2)],
      [], ['Collection activity by customer'],
      ['customer', 'cash_received', 'payments', 'follow_ups', 'promised_in_period_not_cash', 'promises_fulfilled', 'promises_broken', 'outstanding_today']];
    customerActivity(st).forEach(function (x) { rows.push([x.name, x.cash.toFixed(2), x.pays, x.fus, x.promised.toFixed(2), x.fulfilled, x.broken, x.outstanding.toFixed(2)]); });
    download('ar-recovery-report-' + st.from + '-to-' + st.to + '.csv', C.toCSV(rows));
    toast('Recovery report exported to CSV. Check your Downloads folder.');
  }
  function exportWeekly() {
    var rows = [['AR Recovery Desk – Weekly recovery report (DEMO DATA, fictional)'], ['Currency', 'HKD'], [],
      ['week_start', 'week_end', 'cash_received', 'payments', 'invoices_recovered', 'follow_ups', 'promises_made_not_cash', 'promises_made_count', 'promises_fulfilled', 'promises_broken', 'disputes_resolved']];
    weeklyRows(8).forEach(function (w) {
      rows.push([w.from, w.to, w.st.cashReceived.toFixed(2), w.st.paymentCount, w.st.invoicesRecovered, w.st.followups.length, C.sum(w.st.promisesMade, function (p) { return p.amount; }).toFixed(2), w.st.promisesMade.length, w.st.promisesFulfilled, w.st.promisesBroken, w.st.disputesResolved]);
    });
    download('ar-weekly-recovery-report-' + stamp() + '.csv', C.toCSV(rows));
    toast('Weekly report exported to CSV. Check your Downloads folder.');
  }

  /* =========================================================
   * ACTIONS (every button maps to one of these)
   * ======================================================= */
  function go(route) { if (location.hash.slice(1) === route) { render(); } else location.hash = route; }
  function resetUiFilters() {
    ui.inv = { q: '', ageing: 'all', risk: 'all', customer: 'all', sort: 'days_desc' };
    ui.asst = { id: '', recShown: {}, draft: null, scenario: '' };
    ui.cust = { q: '', sort: 'overdue_desc' };
    ui.disp = { type: 'all', status: 'active' };
  }
  function findPromise(id) { return state.promises.filter(function (p) { return p.id === id; })[0]; }
  function findDispute(id) { return state.disputes.filter(function (d) { return d.id === id; })[0]; }

  var ACTIONS = {
    'go': function (id, arg) { closeModal(); go(arg); },
    'go-invoices': function (id, arg) {
      closeModal();
      ui.inv = { q: '', ageing: arg || 'all', risk: 'all', customer: 'all', sort: arg === 'current' ? 'out_desc' : 'days_desc' };
      go('invoices');
    },
    'nav-toggle': function () { document.body.classList.toggle('nav-open'); },
    'close-modal': closeModal,
    'confirm-yes': function () { var f = pendingConfirm; pendingConfirm = null; if (f) f(); else closeModal(); },
    'open-invoice': function (id) { openInvoice(id); },
    'open-customer': function (id) { openCustomer(id); },
    'cust-invoices': function (id) { closeModal(); ui.inv = { q: '', ageing: 'all', risk: 'all', customer: id, sort: 'days_desc' }; go('invoices'); },
    'inv-sort': function (id, arg) { ui.inv.sort = arg; render(); },
    'inv-clear': function () { ui.inv = { q: '', ageing: 'all', risk: 'all', customer: 'all', sort: ui.inv.sort }; render(); },
    'cust-clear': function () { ui.cust.q = ''; render(); },
    'disp-type': function (id, arg) { ui.disp.type = ui.disp.type === arg ? 'all' : arg; ui.disp.status = 'active'; render(); },
    'disp-clear': function () { ui.disp = { type: 'all', status: 'active' }; render(); },
    'rep-view': function (id, arg) { ui.rep.view = arg; render(); },
    'notif-toggle': function () { ui.notifOpen = !ui.notifOpen; renderShell(); },
    'notif-go': function (id, arg) {
      var n = notifications()[Number(arg)]; ui.notifOpen = false; renderShell();
      if (!n) return;
      if (n.inv) { openInvoice(n.inv); return; }
      if (n.risk) { ui.inv = { q: '', ageing: 'all', risk: n.risk, customer: 'all', sort: 'days_desc' }; }
      go(n.route);
    },
    'search-all': function () { var q = document.getElementById('global-search').value.trim(); hideSearch(); ui.inv = { q: q, ageing: 'all', risk: 'all', customer: 'all', sort: 'days_desc' }; go('invoices'); },

    // Recovery assistant
    'assist-invoice': function (id) {
      closeModal();
      if (ui.asst.id !== id) { ui.asst.draft = null; ui.asst.scenario = ''; }
      ui.asst.id = id; go('assistant'); window.scrollTo(0, 0);
    },
    'gen-rec': function (id) {
      var r = ctx.inv[id]; if (!r) return;
      ui.asst.recShown[id] = true; ui.asst.scenario = '';
      render();
      toast('Recommendation generated by the demo rules: ' + r.recommendation.title, 'info');
    },
    'gen-email': function (id) {
      var r = ctx.inv[id]; if (!r) return;
      var sc = val('asst-scenario') || r.recommendation.scenario || 'friendly';
      var e = C.generateEmail(sc, r, state.settings);
      ui.asst.draft = { id: id, scenario: sc, subject: e.subject, body: e.body };
      ui.asst.scenario = sc;
      render();
      toast('Email draft created from the "' + C.SCENARIOS[sc] + '" template. You can edit it before copying.', 'info');
    },
    'copy-email': function () {
      var d = ui.asst.draft; if (!d) return;
      var text = 'Subject: ' + d.subject + '\n\n' + d.body;
      copyText(text).then(function (ok) {
        if (ok) toast('Email copied. Paste it into your own email program – nothing has been sent.');
        else { var b = document.getElementById('email-body'); if (b) { b.focus(); b.select(); } toast('Your browser blocked automatic copying. The message is selected – press Cmd+C to copy it.', 'error'); }
      });
    },
    'mark-reviewed': function (id) {
      var inv = state.invoices.filter(function (i) { return i.id === id; })[0]; if (!inv) return;
      inv.reviewedDate = ctx.today; inv.reviewedTs = C.nowStamp();
      commit('Invoice ' + id + ' marked as reviewed today.');
    },
    'record-followup': function (id) { var r = ctx.inv[id]; if (r) followupModal(r); },
    'save-followup': function (id) {
      var r = ctx.inv[id]; if (!r) return;
      var date = val('fu-date');
      if (!C.isDateStr(date)) return formError('Please enter a valid date.');
      if (date > ctx.today) return formError('The follow-up date cannot be in the future.');
      if (date < r.invoiceDate) return formError('The follow-up date cannot be before the invoice date.');
      var note = val('fu-note');
      var outcome = val('fu-outcome');
      state.followups.push({ id: nextId('fu', 'F', 4), invoiceId: id, date: date, channel: val('fu-channel'), scenario: val('fu-scenario'), outcome: outcome, note: note, by: state.settings.senderName, ts: C.nowStamp() });
      closeModal();
      commit('Follow-up recorded for ' + id + '.');
      if (outcome === 'promise') { promiseModal(ctx.inv[id]); toast('Now record the promised date and amount.', 'info'); }
      if (outcome === 'dispute') { openDisputeNew(id); toast('Now log the issue the customer raised.', 'info'); }
    },

    // Payments & promises
    'new-payment': function (id) { var r = ctx.inv[id]; if (r && !r.isPaid) paymentModal(r, null); },
    'save-payment': function (id, arg) { savePayment(id, arg); },
    'new-promise': function (id) { var r = ctx.inv[id]; if (r && !r.isPaid) promiseModal(r); },
    'save-promise': function (id) { addPromise(id, val('pr-date'), val('pr-amount'), val('pr-contact'), val('pr-notes')); },
    'save-promise-form': function () { addPromise(val('pf-invoice'), val('pf-date'), val('pf-amount'), val('pf-contact'), val('pf-notes')); },
    'promise-fulfil': function (id) { var p = findPromise(id); if (p) fulfilModal(p); },
    'promise-broken': function (id) { var p = findPromise(id); if (p) brokenModal(p); },
    'promise-edit': function (id) {
      var p = findPromise(id); if (!p || p.status !== 'pending') return;
      var r = ctx.inv[p.invoiceId];
      var body = formErrorBox + '<p class="small muted">' + esc(r.customer.name) + ' · ' + p.invoiceId + ' · outstanding ' + C.fmtHKD(r.outstanding) + ' · recorded ' + fmtDate(p.createdDate) + '</p><div class="form-grid">' +
        field('Promised payment date', '<input id="pe-date" type="date" value="' + p.promisedDate + '">', 'A new date must be today or later.', 'pe-date') +
        field('Promised amount (HKD)', '<input id="pe-amount" type="number" min="0.01" step="0.01" value="' + p.amount.toFixed(2) + '">', '', 'pe-amount') +
        field('Customer contact', '<input id="pe-contact" type="text" maxlength="80" value="' + esc(p.contact || '') + '">', '', 'pe-contact') +
        '<div class="field span-2"><label for="pe-notes">Contact notes</label><textarea id="pe-notes" rows="2" maxlength="500">' + esc(p.notes || '') + '</textarea></div></div>' +
        '<p class="hint">' + icon('info', 'ic-inline') + 'Editing a promise does not record any payment.</p>';
      openModal('Edit payment promise', body, btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Save changes', 'save-promise-edit', { kind: 'primary', id: p.id, icon: 'check' }), 'modal-md');
    },
    'save-promise-edit': function (id) {
      var p = findPromise(id); if (!p) return;
      var r = ctx.inv[p.invoiceId];
      var date = val('pe-date'), amount = C.round2(Number(val('pe-amount')));
      if (!C.isDateStr(date)) return formError('Please enter a valid promised date.');
      if (date !== p.promisedDate && date < ctx.today) return formError('A new promised date cannot be in the past.');
      if (!(amount > 0)) return formError('Please enter a promised amount greater than 0.');
      if (amount > r.outstanding + 0.001) return formError('The promised amount is more than the outstanding balance of ' + C.fmtHKD(r.outstanding) + '.');
      var changes = [];
      if (date !== p.promisedDate) changes.push('date ' + fmtDate(p.promisedDate) + ' → ' + fmtDate(date));
      if (amount !== p.amount) changes.push('amount ' + C.fmtHKD(p.amount) + ' → ' + C.fmtHKD(amount));
      var contact = val('pe-contact'), notes = val('pe-notes');
      if (!changes.length && contact === (p.contact || '') && notes === (p.notes || '')) return formError('Nothing has changed.');
      p.promisedDate = date; p.amount = amount; p.contact = contact || r.customer.contact; p.notes = notes;
      if (changes.length) p.history = (p.history || []).concat([{ date: ctx.today, text: 'Edited: ' + changes.join(', ') }]);
      closeModal(); commit('Promise updated' + (changes.length ? ': ' + changes.join(', ') : '') + '.');
    },
    'save-broken': function (id) {
      var p = findPromise(id); if (!p) return;
      p.status = 'broken'; p.resolvedDate = ctx.today; p.resolvedTs = C.nowStamp(); p.resolutionNote = val('pb-note') || 'Payment not received by promised date.';
      closeModal(); commit('Promise marked as broken. The risk score and recommendation for ' + p.invoiceId + ' have been updated.', 'info');
    },

    // Disputes
    'new-dispute': function (id) { openDisputeNew(id && ctx.inv[id] ? id : ''); },
    'update-dispute': function (id) {
      var d = findDispute(id); if (!d) return;
      var r = ctx.inv[d.invoiceId];
      openModal('Update issue · ' + d.invoiceId, '<p class="small muted">' + esc(r.customer.name) + ' · opened ' + fmtDate(d.openedDate) + '</p>' + disputeForm(d, r) +
        '<h3 class="mt">Notes so far</h3>' + historyList(d.notes.slice().reverse().map(function (n) { return '<li><span class="hist-date">' + fmtDate(n.date) + '</span><span>' + esc(n.text) + '</span></li>'; }), 'No notes yet.'),
        btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Save update', 'save-dispute', { kind: 'primary', id: d.id, icon: 'check' }), 'modal-md');
    },
    'save-dispute': function (id) {
      var d = findDispute(id); if (!d) return;
      var type = val('df-type'), status = val('df-status'), note = val('df-note'), amt = val('df-amount');
      var amount = amt === '' ? 0 : Number(amt);
      if (!isFinite(amount) || amount < 0) return formError('Amount in question must be 0 or more.');
      var r = ctx.inv[d.invoiceId];
      if (amount > r.amount) return formError('Amount in question cannot be more than the invoice amount.');
      var changes = [];
      if (type !== d.type) changes.push('Type changed to ' + C.DISPUTE_TYPES[type] + '.');
      if (status !== d.status) changes.push('Status changed from "' + C.DISPUTE_STATUSES[d.status] + '" to "' + C.DISPUTE_STATUSES[status] + '".');
      if (!changes.length && !note && C.round2(amount) === d.amountInDispute) return formError('Nothing has changed. Change the status or add a note.');
      var ts = C.nowStamp();
      d.type = type; d.amountInDispute = C.round2(amount);
      if (status === 'resolved' && d.status !== 'resolved') { d.resolvedDate = ctx.today; d.resolvedTs = ts; }
      if (status !== 'resolved') d.resolvedDate = null;
      d.status = status;
      if (changes.length || note) d.notes.push({ date: ctx.today, text: (changes.join(' ') + (note ? ' ' + note : '')).trim(), ts: ts });
      closeModal();
      ctx = C.buildContext(state);
      commit('Issue updated. New recommendation: ' + ctx.inv[d.invoiceId].recommendation.title);
    },
    'save-dispute-new': function () {
      var id = val('df-invoice'), r = ctx.inv[id];
      if (!r) return formError('Please choose an invoice.');
      if (r.activeDispute) return formError('This invoice already has an active issue. Update that one instead.');
      var note = val('df-note');
      if (!note) return formError('Please describe the issue in a few words.');
      var amt = val('df-amount'), amount = amt === '' ? 0 : Number(amt);
      if (!isFinite(amount) || amount < 0) return formError('Amount in question must be 0 or more.');
      if (amount > r.amount) return formError('Amount in question cannot be more than the invoice amount.');
      var status = val('df-status');
      var ts = C.nowStamp();
      state.disputes.push({ id: nextId('d', 'D', 3), invoiceId: id, type: val('df-type'), status: status, openedDate: ctx.today, resolvedDate: status === 'resolved' ? ctx.today : null, resolvedTs: ts, amountInDispute: C.round2(amount), notes: [{ date: ctx.today, text: note, ts: ts }], ts: ts });
      closeModal();
      ctx = C.buildContext(state);
      commit('Issue logged for ' + id + '. Recommendation: ' + ctx.inv[id].recommendation.title);
    },

    // CSV & data
    'import-csv': function () { importModal(); },
    'choose-csv': function () { var f = document.getElementById('csv-file'); f.value = ''; f.click(); },
    'download-sample': function () { download('sample-invoices-import.csv', sampleCSV()); toast('Sample CSV downloaded. Check your Downloads folder.'); },
    'do-import': doImport,
    'export-invoices': function () { exportInvoices(filteredInvoices(), 'filtered'); },
    'export-invoices-all': function () { exportInvoices(ctx.rows, 'all'); },
    'export-customers': function () {
      var rows = [['customer_name', 'contact', 'total_outstanding', 'overdue_balance', 'overdue_invoices', 'avg_payment_delay_days', 'broken_promises', 'risk_level', 'risk_score', 'account_owner', 'currency']];
      ctx.customers.forEach(function (c) { rows.push([c.name, c.c.contact, c.outstanding.toFixed(2), c.overdue.toFixed(2), c.overdueCount, c.paidCount ? c.avgDelay : '', c.brokenPromises, c.openCount ? c.riskLevel : 'No open balance', c.riskScore, c.c.owner, 'HKD']); });
      download('ar-recovery-desk-customers-' + stamp() + '.csv', C.toCSV(rows));
      toast('Exported ' + plural(ctx.customers.length, 'customer') + ' to CSV. Check your Downloads folder.');
    },
    'export-report': exportReport,
    'export-weekly': exportWeekly,
    'export-json': function () {
      download('ar-recovery-desk-backup-' + stamp() + '.json', JSON.stringify(state, null, 2), 'application/json');
      toast('All demo data exported as a JSON backup file. Check your Downloads folder.');
    },
    'reset-demo': function () {
      confirmBox('Reset demo data?', 'This replaces everything with the original fictional demo data (25 customers, 100 invoices). Any payments, promises, notes, imports and settings you changed will be lost.', 'Reset demo data', function () {
        state = C.generateDemoData(); resetUiFilters(); closeModal();
        commit('Demo data has been reset to the original fictional data set.');
      }, true);
    },
    'clear-data': function () {
      confirmBox('Remove all data?', 'This deletes all customers, invoices, payments, promises and disputes so you can see the empty screens or import your own CSV. Your settings are kept. You can bring the demo back with "Reset demo data".', 'Remove all data', function () {
        var keep = state.settings;
        state = { version: C.DATA_VERSION, seededOn: null, settings: keep, customers: [], invoices: [], payments: [], followups: [], promises: [], disputes: [], counters: {} };
        resetUiFilters(); closeModal();
        commit('All data removed. Use "Reset demo data" to load the demo again.', 'info');
      }, true);
    },

    // Settings
    'save-profile': function () {
      var name = val('st-name');
      if (!name) { toast('Company name cannot be empty.', 'error'); return; }
      var email = val('st-email');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Please enter a valid email address, or leave it blank.', 'error'); return; }
      var s = state.settings;
      s.companyName = name; s.brNumber = val('st-br'); s.companyAddress = val('st-address'); s.companyEmail = email; s.companyPhone = val('st-phone');
      s.senderName = val('st-sender') || 'Finance Manager'; s.senderTitle = val('st-title');
      commit('Company profile saved.');
    },
    'save-prefs': function () {
      var cur = val('st-currency'), terms = Number(val('st-terms'));
      if (['HKD', 'USD'].indexOf(cur) < 0 || [30, 45, 60].indexOf(terms) < 0) { toast('Please choose a valid currency and payment terms.', 'error'); return; }
      state.settings.currency = cur; state.settings.defaultTerms = terms;
      commit('Preferences saved. Amounts are now shown in ' + cur + '.');
    },
    'save-risk': function () {
      var w = {}, bad = null;
      C.RISK_FACTORS.forEach(function (f) {
        var v = Number(val('rw-' + f.key));
        if (val('rw-' + f.key) === '' || !isFinite(v) || v < 0 || v > 60 || Math.round(v) !== v) bad = f.label + ' must be a whole number from 0 to 60.';
        w[f.key] = v;
      });
      var th = { medium: Number(val('rt-medium')), high: Number(val('rt-high')), critical: Number(val('rt-critical')) };
      ['medium', 'high', 'critical'].forEach(function (k) { if (!isFinite(th[k]) || th[k] < 1 || th[k] > 100 || Math.round(th[k]) !== th[k]) bad = bad || 'Thresholds must be whole numbers from 1 to 100.'; });
      if (!bad && !(th.medium < th.high && th.high < th.critical)) bad = 'Thresholds must go up: Medium < High < Critical.';
      if (bad) { var box = document.querySelector('[data-scope=risk]'); if (box) { box.textContent = bad; box.hidden = false; } toast(bad, 'error'); return; }
      state.settings.riskWeights = w; state.settings.riskThresholds = th;
      commit('Risk settings saved. All risk scores have been recalculated.');
    },
    'risk-defaults': function () {
      state.settings.riskWeights = JSON.parse(JSON.stringify(C.DEFAULT_SETTINGS.riskWeights));
      state.settings.riskThresholds = JSON.parse(JSON.stringify(C.DEFAULT_SETTINGS.riskThresholds));
      commit('Default risk settings restored. All risk scores have been recalculated.');
    }
  };
  function openDisputeNew(id) {
    var r = id ? ctx.inv[id] : null;
    if (r && r.activeDispute) { ACTIONS['update-dispute'](r.activeDispute.id); return; }
    openModal('Log a new issue', disputeForm(null, r), btn('Cancel', 'close-modal', { kind: 'ghost' }) + btn('Save issue', 'save-dispute-new', { kind: 'primary', icon: 'check' }), 'modal-md');
  }

  /* ---------- global search ---------- */
  function hideSearch() { var b = document.getElementById('search-results'); if (b) { b.hidden = true; b.innerHTML = ''; } }
  function showSearch(q) {
    var box = document.getElementById('search-results');
    q = q.trim().toLowerCase();
    if (q.length < 2) { hideSearch(); return; }
    var custs = ctx.customers.filter(function (c) { return c.name.toLowerCase().indexOf(q) >= 0 || c.c.contact.toLowerCase().indexOf(q) >= 0; }).slice(0, 4);
    var invs = ctx.rows.filter(function (r) { return (r.id + ' ' + r.customer.name + ' ' + (r.inv.poNumber || '')).toLowerCase().indexOf(q) >= 0; }).slice(0, 6);
    var html = '';
    if (custs.length) html += '<p class="pop-group">Customers</p>' + custs.map(function (c) { return '<button type="button" class="pop-item" data-action="open-customer" data-id="' + c.id + '">' + icon('customers') + '<span>' + esc(c.name) + '<small>' + money(c.outstanding, 0) + ' outstanding</small></span></button>'; }).join('');
    if (invs.length) html += '<p class="pop-group">Invoices</p>' + invs.map(function (r) { return '<button type="button" class="pop-item" data-action="open-invoice" data-id="' + r.id + '">' + icon('invoices') + '<span>' + esc(r.id) + ' · ' + esc(r.customer.name) + '<small>' + money(r.outstanding, 0) + ' outstanding · ' + esc(r.status.label) + '</small></span></button>'; }).join('');
    if (!html) html = '<p class="pop-empty">No customers or invoices match "' + esc(q) + '".</p>';
    else html += '<button type="button" class="pop-all" data-action="search-all">See all matching invoices</button>';
    box.innerHTML = html; box.hidden = false;
  }

  /* ---------- event wiring ---------- */
  function setPath(path, value) {
    var parts = path.split('.'); var obj = ui;
    for (var i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
    obj[parts[parts.length - 1]] = value;
  }
  function onBind(el) {
    var path = el.getAttribute('data-bind');
    if (path === 'asst.id') { ui.asst.id = el.value; ui.asst.draft = null; ui.asst.scenario = ''; render(); return; }
    if (path === 'asst.scenario') { ui.asst.scenario = el.value; render(); return; }
    setPath(path, el.value);
    if (path === 'rep.period' && el.value === 'custom' && !ui.rep.from) { ui.rep.from = C.monthStart(ctx.today); ui.rep.to = ctx.today; }
    render();
  }
  function init() {
    var loaded = loadState();
    state = loaded.s;
    ui.route = (location.hash || '#overview').slice(1);
    if (!PAGES[ui.route]) ui.route = 'overview';
    if (loaded.seeded) save();
    render();
    startDocStore();
    if (loaded.recovered) toast('Saved data could not be read, so fresh demo data was loaded.', 'error');
    else if (loaded.seeded) toast('Welcome! Fictional demo data has been created and saved in this browser.', 'info');

    window.addEventListener('hashchange', function () {
      var r = location.hash.slice(1) || 'overview';
      ui.route = PAGES[r] ? r : 'overview';
      ui.notifOpen = false; document.body.classList.remove('nav-open');
      closeModal(); render(); window.scrollTo(0, 0);
      var main = document.getElementById('page'); if (main) main.focus({ preventScroll: true });
    });
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (ui.notifOpen && !t.closest('#notif-panel') && !t.closest('#notif-btn')) { ui.notifOpen = false; renderShell(); }
      if (!t.closest('.global-search')) hideSearch();
      if (t.matches && t.matches('[data-backdrop]')) { closeModal(); return; }
      if (t.closest('.nav-item')) { document.body.classList.remove('nav-open'); }
      var el = t.closest('[data-action]');
      if (!el || el.disabled) return;
      var fn = ACTIONS[el.getAttribute('data-action')];
      if (fn) { e.preventDefault(); fn(el.getAttribute('data-id'), el.getAttribute('data-arg'), el); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (document.getElementById('modal-root').classList.contains('open')) closeModal();
        else if (ui.notifOpen) { ui.notifOpen = false; renderShell(); }
        hideSearch(); document.body.classList.remove('nav-open');
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr[data-action]')) { e.preventDefault(); e.target.click(); }
      if (e.key === 'Enter' && e.target.id === 'global-search') { e.preventDefault(); ACTIONS['search-all'](); }
    });
    document.addEventListener('input', function (e) {
      var el = e.target;
      if (el.id === 'global-search') { showSearch(el.value); return; }
      if (el.hasAttribute('data-draft') && ui.asst.draft) { ui.asst.draft[el.getAttribute('data-draft')] = el.value; return; }
      if (el.hasAttribute('data-bind') && el.tagName === 'INPUT' && el.type === 'search') onBind(el);
    });
    document.addEventListener('change', function (e) {
      var el = e.target;
      if (el.hasAttribute('data-bind') && !(el.tagName === 'INPUT' && el.type === 'search')) onBind(el);
      if (el.getAttribute('data-live') === 'dispute-preview') {
        var id = document.getElementById('df-invoice') ? val('df-invoice') : null;
        var title = document.getElementById('modal-title').textContent;
        var invId = id || title.split('· ')[1];
        var r = ctx.inv[invId];
        var box = document.getElementById('rec-preview');
        if (r && box) box.innerHTML = previewHtml(previewRecommendation(r, val('df-type'), val('df-status')));
        else if (box) box.innerHTML = '<p class="muted small">Choose an invoice to preview the recommendation.</p>';
      }
      if (el.id === 'csv-file' && el.files && el.files[0]) {
        var file = el.files[0];
        if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') { var b = document.getElementById('import-preview'); if (b) b.innerHTML = '<div class="callout callout-alert">' + icon('warn') + '<span>"' + esc(file.name) + '" is not a .csv file. Please choose a CSV file.</span></div>'; return; }
        if (file.size > 5 * 1024 * 1024) { toast('That file is larger than 5 MB. Please use a smaller CSV.', 'error'); return; }
        var reader = new FileReader();
        reader.onload = function () { handleImportText(String(reader.result), file.name); };
        reader.onerror = function () { toast('The file could not be read.', 'error'); };
        reader.readAsText(file);
      }
    });
    window.addEventListener('storage', function (e) {
      if (e.key === C.STORAGE_KEY && e.newValue) {
        try { var s = JSON.parse(e.newValue); if (isValidState(s)) { s.settings = mergeSettings(s.settings); state = s; render(); toast('Data was updated in another tab.', 'info'); } } catch (err) { /* ignore */ }
      }
    });
  }


  /* =========================================================
   * PAGE 9 — DATA IMPORT (wizard, history, undo)
   * Everything runs in this browser. Files are never uploaded.
   * ======================================================= */
  var IM = C.Import;
  var BACKUP_KEY = 'arRecoveryDesk.backup.v1';
  var MAX_FILE = 10 * 1024 * 1024;
  var PAGE_SIZE = 50;
  var DATA_WARNING = '<strong>Data protection:</strong> AR Recovery Desk is a demo prototype. It has no login, no user accounts or access control, no server-side backup and no production-grade security. Imported data is kept unencrypted in this browser\'s storage on this computer, where anyone using this browser can see it. It is not suitable for unrestricted confidential financial data: use test or anonymised data where possible.';
  function newImp() {
    return { step: 1, source: '', file: null, fileError: '', encoding: 'auto', decoded: null, prep: null, mapping: null, mapAuto: null,
      defaultCurrency: 'HKD', dateOrder: 'DMY', dateInfo: null, reportDate: '', skip: {}, dupChoice: 'skip', dupPer: {},
      fx: impFxDefaults(), analysis: null, dirty: true, filter: 'all', page: 0, ack: false, result: null };
  }
  function impFxDefaults() {
    var saved = state && state.importSettings && state.importSettings.fxRates, out = {};
    Object.keys(IM.FX_DEFAULT).forEach(function (k) { out[k] = saved && Number(saved[k]) > 0 ? Number(saved[k]) : IM.FX_DEFAULT[k]; });
    if (saved) Object.keys(saved).forEach(function (k) { if (!(k in out) && Number(saved[k]) > 0) out[k] = Number(saved[k]); });
    return out;
  }
  var imp = null;
  function I() { if (!imp) imp = newImp(); return imp; }

  function fmtSize(n) { return n < 1024 ? n + ' bytes' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; }
  function fmtCur(cur, v) { return (cur || '') + ' ' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function curList(obj) { return Object.keys(obj).sort().map(function (k) { return fmtCur(k, obj[k]); }).join(' · '); }

  function impAnalysis() {
    var m = I();
    if (!m.prep) return null;
    if (m.dirty || !m.analysis) {
      m.analysis = IM.analyse({ file: m.prep, mapping: m.mapping, source: m.source, defaultCurrency: m.defaultCurrency, dateOrder: m.dateOrder,
        reportDate: m.reportDate, fxRates: m.fx, skip: m.skip, dupChoice: m.dupChoice, dupPerRecord: m.dupPer, state: state });
      m.dirty = false;
    }
    return m.analysis;
  }
  function mappingProblems() {
    var m = I(), probs = [];
    if (!m.mapping) return ['No file'];
    IM.REQUIRED.forEach(function (k) {
      if (m.mapping[k] >= 0) return;
      if (k === 'currency') return; // default currency is used and shown
      if (k === 'outstanding_amount' && m.mapping.original_invoice_amount >= 0 && m.mapping.amount_paid >= 0) return;
      probs.push(IM.FIELD[k].label);
    });
    if (m.mapping.customer_name >= 0 && m.mapping.customer_name === m.mapping.invoice_number) probs.push('Customer name and invoice number cannot use the same column');
    return probs;
  }
  function maxStep() {
    var m = I();
    if (!m.source) return 1;
    if (!m.prep) return 2;
    if (mappingProblems().length) return 3;
    return 4;
  }

  /* ---------- reading a file ---------- */
  function loadImpFile(file) {
    var m = I();
    m.fileError = '';
    if (!file) return;
    var name = file.name || 'file';
    var fail = function (msg) { m.fileError = msg; m.file = null; m.prep = null; m.analysis = null; render(); };
    if (/\.(xlsx|xlsm|xls|xlsb|ods|numbers)$/i.test(name)) return fail('"' + name + '" is a spreadsheet file. This demo reads CSV files only. Open it in Excel and choose File → Save As → "CSV UTF-8 (Comma delimited) (.csv)", then upload the .csv file.');
    if (/\.pdf$/i.test(name)) return fail('"' + name + '" is a PDF. PDF reports cannot be imported. In your accounting system, export the report as CSV (or as Excel, then save it as CSV).');
    if (!/\.(csv|txt)$/i.test(name)) return fail('"' + name + '" is not a CSV file. Please choose a file ending in .csv.');
    if (file.size > MAX_FILE) return fail('"' + name + '" is ' + fmtSize(file.size) + '. The limit is 10 MB. Export a shorter date range or fewer columns.');
    if (!file.size) return fail('"' + name + '" is empty.');
    var reader = new FileReader();
    reader.onload = function () {
      var bin = IM.looksBinary(reader.result);
      if (bin) return fail(bin + ' Please save it as CSV first (in Excel: File → Save As → CSV UTF-8).');
      m.file = { name: name, size: file.size, buf: reader.result };
      m.encoding = 'auto';
      prepareImpFile();
      m.step = 2;
      render();
    };
    reader.onerror = function () { fail('The file could not be read by the browser. Please try again.'); };
    reader.readAsArrayBuffer(file);
  }
  function prepareImpFile() {
    var m = I();
    m.decoded = IM.decodeBuffer(m.file.buf, m.encoding);
    if (/\u0000/.test(m.decoded.text.slice(0, 2000)) && m.encoding === 'auto') m.decoded.note = 'This file contains unreadable characters. If it looks wrong, try "UTF-16" under File encoding, or save it again as "CSV UTF-8".';
    var p = IM.prepareFile(m.decoded.text);
    m.analysis = null; m.dirty = true; m.skip = {}; m.dupPer = {}; m.page = 0; m.filter = 'all'; m.ack = false;
    if (p.error) { m.prep = null; m.fileError = p.error; return; }
    m.fileError = '';
    m.prep = p;
    m.mapping = JSON.parse(JSON.stringify(p.mapping)); m.mapAuto = JSON.parse(JSON.stringify(p.mapping));
    m.reportDate = p.reportDate || '';
    m.dateInfo = IM.detectDateOrder(IM.dateValues(p, m.mapping));
    m.dateOrder = m.dateInfo.order;
    var bad = (m.decoded.text.match(/�/g) || []).length;
    if (bad && !m.decoded.note) m.decoded.note = bad + ' character(s) could not be read with this encoding. If customer names look wrong, choose a different File encoding.';
  }

  /* ---------- page ---------- */
  function stepper(cur) {
    var names = ['Choose source', 'Upload CSV', 'Match columns', 'Check & import'], max = maxStep();
    return '<ol class="imp-steps" aria-label="Import steps">' + names.map(function (n, i) {
      var k = i + 1, cls = k === cur ? 'on' : k < cur ? 'done' : '';
      var inner = '<span class="imp-step-n">' + (k < cur ? icon('check') : k) + '</span><span class="imp-step-t">' + n + '</span>';
      return '<li class="' + cls + '"' + (k === cur ? ' aria-current="step"' : '') + '>' + (k !== cur && k <= max ? '<button type="button" data-action="imp-go" data-arg="' + k + '">' + inner + '</button>' : '<span class="imp-step-x">' + inner + '</span>') + '</li>';
    }).join('') + '</ol>';
  }
  function navRow(back, next) { return '<div class="imp-nav">' + (back || '<span></span>') + (next || '') + '</div>'; }

  function pageImport() {
    var m = I();
    var head = pageHeader('Data Import', 'Bring in unpaid customer invoices from Xero, QuickBooks or a spreadsheet (CSV). Everything happens inside this browser: your file is not uploaded or sent anywhere.',
      m.result || m.step > 1 ? btn('Start a new import', 'imp-restart', { icon: 'refresh' }) : '');
    var body;
    if (m.result) body = resultView();
    else {
      var s = Math.min(m.step, maxStep());
      m.step = s;
      body = stepper(s) + [null, step1, step2, step3, step4][s]();
    }
    return head + body + historyCard();
  }

  function step1() {
    var m = I();
    var cards = Object.keys(IM.SOURCES).filter(function (k) { return k !== 'documents'; }).map(function (k) {
      var s = IM.SOURCES[k], on = m.source === k;
      return '<button type="button" class="imp-src' + (on ? ' on' : '') + '" data-action="imp-source" data-arg="' + k + '" aria-pressed="' + on + '"><span class="imp-src-t">' + esc(s.label) + '</span><span class="imp-src-s">Use: ' + esc(s.report) + '</span>' + (on ? icon('check', 'imp-src-ic') : '') + '</button>';
    }).join('');
    var info = '';
    if (m.source) {
      var s = IM.SOURCES[m.source];
      info = '<div class="grid-2 imp-info"><div><h3>How to export from ' + esc(s.label) + '</h3><ol class="imp-ol">' + s.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' +
        (m.source === 'xero' ? '<p class="small muted">If you export Xero\'s invoice list instead (one row per line item), the wizard combines the lines of each invoice so nothing is counted twice. The Aged Receivables Detail report is still the most reliable choice.</p>' : '') +
        '</div><div><h3>What to include</h3><ul class="imp-ul"><li><strong>Only money customers owe you</strong> (accounts receivable): one row per unpaid invoice.</li><li><strong>Do not export supplier bills</strong> or accounts payable. They are not needed and will be left out.</li><li>Credit notes, paid and void invoices are recognised and not imported as debts.</li><li>Multiple currencies are fine: each invoice keeps its own currency.</li></ul>' +
        '<div class="btn-row">' + btn('Download AR Recovery Desk CSV template', 'imp-template', { icon: 'download' }) + '</div>' +
        '<details class="imp-help"><summary>I only have an Excel (.xlsx) file</summary><p>This demo reads CSV files only (it cannot read .xlsx or PDF). Open the file in Excel, choose <strong>File → Save As</strong>, pick <strong>"CSV UTF-8 (Comma delimited) (.csv)"</strong> and save. In Google Sheets use <strong>File → Download → Comma-separated values (.csv)</strong>. Mac Numbers: <strong>File → Export To → CSV</strong>.</p></details></div></div>';
    }
    return card('Step 1 · Where does your data come from?', '<div class="imp-sources">' + cards + '</div>' + info +
      '<div class="callout callout-attention">' + icon('warn') + '<span>' + DATA_WARNING + '</span></div>' +
      navRow('', btn('Next: upload CSV file', 'imp-go', { arg: '2', kind: 'primary', icon: 'arrow', disabled: !m.source, title: m.source ? '' : 'Choose where your data comes from first' })));
  }

  function step2() {
    var m = I(), html = '';
    if (!m.file) {
      html += '<div class="imp-drop" id="imp-drop" tabindex="0" role="button" aria-label="Drop a CSV file here, or press Enter to browse" data-action="imp-browse">' + icon('upload', 'imp-drop-ic') +
        '<p class="imp-drop-t">Drag and drop your CSV file here</p><p class="muted small">or</p>' + btn('Browse files', 'imp-browse', { kind: 'primary' }) +
        '<p class="hint">CSV files only (.csv), up to 10 MB. Excel (.xlsx) and PDF files cannot be read: save them as CSV first.</p></div>';
    } else {
      var p = m.prep;
      html += '<div class="imp-file">' + icon('invoices', 'imp-file-ic') + '<div class="imp-file-main"><p class="imp-file-name">' + esc(m.file.name) + '</p><p class="muted small">' + fmtSize(m.file.size) +
        (p ? ' · ' + plural(p.rows.length - p.headerIdx - 1, 'data row') + ' · column names on line ' + (p.headerIdx + 1) + (p.delimiter ? ' · separated by ' + ({ ',': 'commas', ';': 'semicolons', '\t': 'tabs', '|': 'vertical bars' })[p.delimiter] : '') + ' · read as ' + esc(m.decoded.encoding.toUpperCase()) : '') + '</p></div>' +
        '<div class="imp-file-act">' + btn('Replace file', 'imp-browse', { small: true }) + btn('Remove', 'imp-remove', { small: true, kind: 'ghost' }) + '</div></div>' +
        (m.file.buf ? '<div class="form-grid imp-enc">' : '<p class="muted small">Sent here from the Document Centre. To use a different worksheet, go back to the Document Centre.</p><div hidden>') + field('File encoding', '<select id="imp-encoding" data-imp="encoding">' + options([['auto', 'Automatic (recommended)'], ['utf-8', 'UTF-8'], ['windows-1252', 'Western (Windows-1252)'], ['big5', 'Traditional Chinese (Big5)'], ['gb18030', 'Simplified Chinese (GB18030)'], ['utf-16le', 'UTF-16']], m.encoding) + '</select>', 'Change this only if names or symbols look wrong in the preview.', 'imp-encoding') + '</div>';
      if (m.decoded && m.decoded.note) html += '<div class="callout callout-attention">' + icon('info') + '<span>' + esc(m.decoded.note) + '</span></div>';
      if (p) p.notices.forEach(function (n) { html += '<div class="callout' + (/^Warning/.test(n) ? ' callout-attention' : '') + '">' + icon(/^Warning/.test(n) ? 'warn' : 'info') + '<span>' + esc(n) + '</span></div>'; });
      if (p) html += '<div class="callout">' + icon('check') + '<span>File read successfully. Next, check that its columns are matched correctly.</span></div>';
    }
    if (m.fileError) html += '<div class="callout callout-alert" role="alert">' + icon('warn') + '<span>' + esc(m.fileError) + '</span></div>';
    html += '<input type="file" id="imp-file" accept=".csv,text/csv,.txt" class="sr-only" tabindex="-1" aria-hidden="true">';
    return card('Step 2 · Upload your CSV file', html + navRow(btn('Back', 'imp-go', { arg: '1', kind: 'ghost' }), btn('Next: match columns', 'imp-go', { arg: '3', kind: 'primary', icon: 'arrow', disabled: !m.prep, title: m.prep ? '' : 'Upload a CSV file first' })));
  }

  function samples(col) {
    var m = I(), out = [];
    if (col < 0) return '';
    var rows = IM.dataRowsOf(m.prep);
    for (var i = 0; i < rows.length && out.length < 3; i++) { var v = IM.cell(rows[i].cells, col); if (v && out.indexOf(v) < 0) out.push(v); }
    return out.map(function (v) { return '<span class="imp-sample">' + esc(v.length > 28 ? v.slice(0, 27) + '…' : v) + '</span>'; }).join('');
  }
  function step3() {
    var m = I(), p = m.prep, map = m.mapping;
    var used = {}; IM.IMPORT_FIELDS.forEach(function (f) { if (map[f.key] >= 0) used[map[f.key]] = (used[map[f.key]] || []).concat(f.label); });
    var colOpts = [['-1', '— Not in my file —']].concat(p.headers.map(function (h, i) { return [String(i), h]; }));
    var rows = IM.IMPORT_FIELDS.map(function (f) {
      var c = map[f.key], status;
      if (c >= 0) status = (used[c].length > 1 ? '<span class="text-amber">Same column as ' + esc(used[c].filter(function (x) { return x !== f.label; }).join(', ')) + '</span>' : m.mapAuto[f.key] === c ? '<span class="imp-ok">' + icon('check', 'ic-inline') + 'Detected</span>' : '<span class="imp-ok">' + icon('check', 'ic-inline') + 'Chosen by you</span>');
      else if (f.key === 'currency') status = '<span class="text-amber">Not in file: every invoice uses the default currency (' + esc(m.defaultCurrency) + ')</span>';
      else if (f.key === 'outstanding_amount' && map.original_invoice_amount >= 0 && map.amount_paid >= 0) status = '<span class="text-amber">Not in file: will be calculated as original amount − amount paid</span>';
      else if (f.req) status = '<strong class="text-red">Required: please choose a column</strong>';
      else status = '<span class="muted">Not used</span>';
      return '<tr><td class="wrap"><strong>' + esc(f.label) + '</strong> ' + (f.req ? badge('Required', 'info') : '') + '</td><td><select data-imp-map="' + f.key + '" aria-label="Column for ' + esc(f.label) + '">' + options(colOpts, String(c)) + '</select></td><td class="wrap">' + (samples(c) || '<span class="muted">—</span>') + '</td><td class="wrap">' + status + '</td></tr>';
    }).join('');
    var di = m.dateInfo || {};
    var dateHint = di.mixed ? '<span class="text-red">Your file mixes day-first and month-first dates. Rows that do not fit the chosen style will be shown as errors.</span>' :
      di.certain && di.numeric ? 'Detected from your file: ' + (di.order === 'DMY' ? 'day first' : 'month first') + '.' :
      di.numeric ? '<span class="text-amber">Could not tell from your file (every day is 12 or less). Day first is assumed, as usual in Hong Kong. Please check a date in the preview.</span>' : 'Your dates are written in an unambiguous format.';
    var settings = '<div class="form-grid form-grid-3">' +
      field('Default currency', '<select id="imp-defcur" data-imp="defaultCurrency">' + options(Object.keys(m.fx).sort().map(function (k) { return [k, k]; }), m.defaultCurrency) + '</select>', map.currency >= 0 ? 'Used only for rows with an empty currency cell.' : 'Your file has no currency column, so this currency is used for every invoice.', 'imp-defcur') +
      field('Date style in this file', '<select id="imp-dateorder" data-imp="dateOrder">' + options([['DMY', 'Day first: 31/12/2026 (Hong Kong, UK)'], ['MDY', 'Month first: 12/31/2026 (US)']], m.dateOrder) + '</select>', dateHint, 'imp-dateorder') +
      field('Report date ("as at")', '<input id="imp-repdate" type="date" data-imp="reportDate" value="' + esc(m.reportDate) + '">', m.prep.reportDate ? 'Found in the file title: ' + fmtDate(m.prep.reportDate) + '.' : 'The date the report was run. Optional, but recommended so you know how current the balances are.', 'imp-repdate') + '</div>';
    // first 10 records preview
    var dr = IM.dataRowsOf(p).filter(function (r) { return r.cells.some(function (x) { return String(x || '').trim(); }); }).slice(0, 10);
    var keys = ['customer_name', 'invoice_number', 'invoice_date', 'due_date', 'currency', 'outstanding_amount'];
    var prev = '<div class="table-wrap"><table class="table table-imp"><thead><tr><th>Import</th><th class="num">Line</th>' + keys.map(function (k) { return '<th>' + esc(IM.FIELD[k].label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      dr.map(function (r) {
        return '<tr' + (m.skip[r.line] ? ' class="imp-skipped"' : '') + '><td><input type="checkbox" data-imp-skip="' + r.line + '"' + (m.skip[r.line] ? '' : ' checked') + ' aria-label="Import line ' + r.line + '"></td><td class="num">' + r.line + '</td>' +
          keys.map(function (k) { var v = map[k] >= 0 ? IM.cell(r.cells, map[k]) : ''; return '<td>' + (v ? esc(v) : '<span class="muted">—</span>') + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
    var probs = mappingProblems();
    return card('Step 3 · Match your columns', '<p class="muted">The wizard matched your column names automatically. Check each line, and use the drop-downs to correct anything that is wrong. Fields marked Required are needed to import an invoice.</p>' +
      '<div class="table-wrap"><table class="table table-map"><thead><tr><th>AR Recovery Desk field</th><th>Column in your file</th><th>Example values from your file</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div>') +
      card('Import settings', settings) +
      card('Preview: first ' + dr.length + ' records', '<p class="muted small">Untick a row to leave it out. Every record is checked in detail on the next step, where you can also include or exclude rows.</p>' + prev +
        (probs.length ? '<div class="callout callout-alert" role="alert">' + icon('warn') + '<span>Before you continue: ' + esc(probs.join('; ')) + '.</span></div>' : '') +
        navRow(btn('Back', 'imp-go', { arg: '2', kind: 'ghost' }), btn('Next: check data', 'imp-go', { arg: '4', kind: 'primary', icon: 'arrow', disabled: probs.length > 0, title: probs.length ? 'Choose a column for every required field first' : '' })));
  }

  var FILTERS = [['all', 'All records'], ['new', 'Will be imported (new)'], ['update', 'Will update existing invoices'], ['warn', 'Imported with warnings'], ['dup', 'Potential duplicates'], ['invalid', 'Invalid (not imported)'], ['rule', 'Credit notes, paid, void, supplier bills'], ['user', 'Excluded by you']];
  function filterRec(r, f) {
    if (f === 'all') return true;
    if (f === 'new' || f === 'update') return r.category === f;
    if (f === 'warn') return (r.category === 'new' || r.category === 'update') && r.warnings.length > 0;
    if (f === 'dup') return ['skip_dup', 'review', 'update', 'dup_row'].indexOf(r.category) >= 0 || (r.category === 'excluded_user' && r.existingId);
    if (f === 'invalid') return r.category === 'invalid';
    if (f === 'rule') return r.category === 'excluded_rule';
    if (f === 'user') return r.category === 'excluded_user';
    return true;
  }
  var CAT_BADGE = { 'new': ['Import', 'positive'], update: ['Update existing', 'info'], skip_dup: ['Duplicate – skip', 'neutral'], review: ['Duplicate – needs review', 'attention'], excluded_user: ['Excluded by you', 'neutral'], invalid: ['Invalid', 'alert'], excluded_rule: ['Not imported', 'neutral'], dup_row: ['Repeated row', 'neutral'] };
  function amountText(r) { return typeof r.outstanding === 'number' && !isNaN(r.outstanding) ? fmtCur(r.currency, r.outstanding) : '<span class="text-red">Unreadable</span>'; }

  function step4() {
    var m = I(), a = impAnalysis(), S = a.summary;
    var srcTot = {}; a.reconciliation.lines.forEach(function (l) { srcTot[l.currency] = l.source; });
    var tiles = '<div class="kpi-grid imp-tiles">' +
      kpi('Records in file', String(S.sourceRecords), plural(a.stats.dataRows, 'data row') + (a.stats.summaryRows ? ' · ' + plural(a.stats.summaryRows, 'total row') + ' ignored' : '')) +
      kpi('Valid records', String(S.valid), S.toCreate + ' new · ' + S.toUpdate + ' to update', 'positive') +
      kpi('Potential duplicates', String(S.duplicates), S.duplicates ? 'never overwritten unless you choose' : 'none found', S.duplicates ? 'attention' : '') +
      kpi('Invalid records', String(S.invalid), S.invalid ? 'will not be imported' : 'none', S.invalid ? 'alert' : '') +
      kpi('Not imported by rule', String(S.excludedRule), 'credit notes, paid/void, supplier bills') +
      kpi('Customers', String(S.customers), S.newCustomers + ' new to AR Recovery Desk') + '</div>' +
      '<p class="imp-total">Total outstanding in file: <strong>' + esc(curList(srcTot)) + '</strong>' + (a.reconciliation.unreadable ? ' <span class="text-red">(' + plural(a.reconciliation.unreadable, 'amount') + ' unreadable)</span>' : '') + '</p>';

    // exchange rates
    var curs = {}; a.records.forEach(function (r) { if (r.currency && r.currency !== 'HKD' && r.currency !== '???') curs[r.currency] = 1; });
    var fxCard = '';
    if (Object.keys(curs).length) {
      fxCard = card('Exchange rates for HKD totals', '<p class="muted small">Your file has invoices in ' + Object.keys(curs).sort().join(', ') + '. Each invoice keeps its original currency and amount. These rates are only used to show HKD totals on the dashboard and reports. The figures below are indicative demo rates: replace them with your own.</p><div class="imp-fx">' +
        Object.keys(curs).sort().map(function (c) { return '<label class="inline-field">1 ' + esc(c) + ' = HK$ <input type="number" min="0" step="any" inputmode="decimal" data-imp-fx="' + esc(c) + '" value="' + esc(String(m.fx[c] || '')) + '" aria-label="HKD per 1 ' + esc(c) + '"></label>'; }).join('') + '</div>');
    }

    // duplicates
    var dups = a.records.filter(function (r) { return r.existingId; });
    var dupRows = a.records.filter(function (r) { return r.category === 'dup_row'; });
    var dupCard = '';
    if (dups.length || dupRows.length) {
      var seg = '<div class="seg" role="radiogroup" aria-label="What to do with duplicates">' + [['skip', 'Skip duplicates'], ['update', 'Update existing'], ['review', 'Review one by one']].map(function (o) {
        return '<button type="button" role="radio" aria-checked="' + (m.dupChoice === o[0]) + '" class="seg-btn' + (m.dupChoice === o[0] ? ' on' : '') + '" data-action="imp-dup" data-arg="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div>';
      var explain = { skip: 'Invoices that already exist are left exactly as they are. Nothing is overwritten.', update: 'Existing invoices for the same customer get the new balance, dates and details from this file. Payments, promises, follow-ups and issues already recorded in AR Recovery Desk are kept. Invoice numbers that belong to a different customer are never updated.', review: 'Choose an action for each duplicate below. Any you leave undecided are not imported.' }[m.dupChoice];
      dupCard = card('Potential duplicates (' + (dups.length + dupRows.length) + ')', (dups.length ? seg + '<p class="muted small imp-dup-ex">' + explain + ' The duplicate check uses source system + customer + invoice number.</p>' +
        '<div class="table-wrap"><table class="table table-imp"><thead><tr><th class="num">Line</th><th>Invoice</th><th>Customer in file</th><th class="num">Outstanding in file</th><th>Why it is a duplicate</th><th>Action</th></tr></thead><tbody>' +
        dups.map(function (r) {
          var opts = [['', 'Decide later (not imported)'], ['skip', 'Skip – keep existing']];
          if (r.sameCustomer) opts.push(['update', 'Update existing invoice']);
          return '<tr><td class="num">' + r.lines.join(', ') + '</td><td><strong>' + esc(r.number) + '</strong></td><td class="wrap">' + esc(r.customer) + '</td><td class="num">' + amountText(r) + '</td><td class="wrap">' + esc(r.dupReason) + '</td><td><select data-imp-dupper="' + r.id + '" aria-label="Action for ' + esc(r.number) + '">' + options(opts, r.dupAction || '') + '</select></td></tr>';
        }).join('') + '</tbody></table></div>' : '') +
        (dupRows.length ? '<p class="small"><strong>Repeated rows in the file:</strong> ' + dupRows.map(function (r) { return 'line ' + r.firstLine + ' is identical to line ' + r.dupOf; }).join('; ') + '. Repeated rows are left out so the invoice is not counted twice.</p>' : ''));
    }

    // errors
    var errCard = '';
    if (a.errors.length) {
      errCard = card('Invalid records (' + S.invalid + ')', '<div class="callout callout-alert">' + icon('warn') + '<span>These records will <strong>not</strong> be imported. Nothing is deleted from your file: correct them in your accounting system or spreadsheet and import again. Each problem is listed with a suggested correction.</span></div>' +
        '<div class="table-wrap"><table class="table table-imp"><thead><tr><th class="num">Line</th><th>Invoice number</th><th>Customer</th><th>Error</th><th>Suggested correction</th></tr></thead><tbody>' +
        a.errors.slice(0, 100).map(function (e) { return '<tr><td class="num">' + esc(e.row) + '</td><td>' + esc(e.number) + '</td><td class="wrap">' + esc(e.customer) + '</td><td class="wrap">' + esc(e.reason) + '</td><td class="wrap">' + esc(e.fix) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        (a.errors.length > 100 ? '<p class="small muted">Showing the first 100 of ' + a.errors.length + ' problems. Download the list to see them all.</p>' : '') +
        '<div class="btn-row">' + btn('Download error list (CSV)', 'imp-errors-csv', { icon: 'download' }) + '</div>');
    }

    // all records (paginated)
    var list = a.records.filter(function (r) { return filterRec(r, m.filter); });
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (m.page >= pages) m.page = pages - 1;
    var slice = list.slice(m.page * PAGE_SIZE, (m.page + 1) * PAGE_SIZE);
    var recTable = slice.length ? '<div class="table-wrap"><table class="table table-imp"><thead><tr><th>Import</th><th class="num">Line</th><th>Invoice</th><th>Customer</th><th>Due date</th><th class="num">Outstanding</th><th>Result</th><th>Notes</th></tr></thead><tbody>' +
      slice.map(function (r) {
        var can = ['new', 'update', 'excluded_user', 'review', 'skip_dup'].indexOf(r.category) >= 0;
        var checked = r.category === 'new' || r.category === 'update';
        var b = CAT_BADGE[r.category] || ['', 'neutral'];
        var notes = (r.category === 'invalid' ? r.errors : []).concat(r.category === 'excluded_rule' ? [r.ruleReason] : []).concat(r.category === 'review' || r.category === 'skip_dup' ? [r.dupReason] : []).concat(r.warnings);
        return '<tr' + (checked ? '' : ' class="imp-skipped"') + '><td>' + (can && r.category !== 'review' && r.category !== 'skip_dup' ? '<input type="checkbox" data-imp-rec="' + r.id + '"' + (checked ? ' checked' : '') + ' aria-label="Import ' + esc(r.number || 'line ' + r.firstLine) + '">' : '<span class="muted" title="Not importable">—</span>') + '</td><td class="num">' + r.lines.join(', ') + '</td><td><strong>' + esc(r.number || '—') + '</strong></td><td class="wrap">' + esc(r.customer || '—') + '</td><td>' + (r.dueDate ? fmtDate(r.dueDate) : '<span class="muted">—</span>') + '</td><td class="num">' + amountText(r) + '</td><td>' + badge(b[0], b[1]) + '</td><td class="wrap note-cell">' + esc(notes.join(' ')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : empty('No records in this view', 'Choose a different filter above.');
    var pager = pages > 1 ? '<div class="imp-pager">' + btn('Previous', 'imp-page', { arg: String(m.page - 1), small: true, disabled: m.page === 0 }) + '<span class="muted small">Page ' + (m.page + 1) + ' of ' + pages + ' · ' + list.length + ' records</span>' + btn('Next', 'imp-page', { arg: String(m.page + 1), small: true, disabled: m.page >= pages - 1 }) + '</div>' : '<p class="muted small">' + plural(list.length, 'record') + '</p>';
    var recCard = card('All records', '<div class="filters"><select id="imp-filter" data-imp="filter" aria-label="Show records">' + options(FILTERS, m.filter) + '</select>' +
      '<span class="muted small">Invalid records are already excluded automatically.</span></div>' +
      '<p class="muted small">Untick a record to leave it out of this import. Invalid records, credit notes, paid, void and supplier bills cannot be ticked: they are always left out, and they are still counted in the reconciliation below.</p>' + recTable + pager);

    // reconciliation
    var R = a.reconciliation;
    var recon = '<div class="table-wrap"><table class="table table-imp"><thead><tr><th>Currency</th><th class="num">Total outstanding in file</th><th class="num">To be imported</th><th class="num">Not imported</th><th>Check</th></tr></thead><tbody>' +
      R.lines.map(function (l) {
        var parts = Object.keys(l.parts).filter(function (k) { return k !== 'new' && k !== 'update' && l.parts[k]; }).map(function (k) { return esc(IM.CAT_LABELS[k] || k) + ': ' + fmtCur(l.currency, l.parts[k]); });
        return '<tr><td><strong>' + esc(l.currency === '???' ? 'Unknown currency' : l.currency) + '</strong></td><td class="num">' + fmtCur(l.currency === '???' ? '' : l.currency, l.source) + '</td><td class="num"><strong>' + fmtCur(l.currency === '???' ? '' : l.currency, l.toImport) + '</strong></td><td class="num">' + fmtCur(l.currency === '???' ? '' : l.currency, l.excluded) + (parts.length ? '<span class="sub">' + parts.join('<br>') + '</span>' : '') + '</td><td>' + (l.balanced ? badge('Adds up', 'positive') : badge('Does not add up', 'alert')) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (R.fileCheck ? '<div class="callout' + (R.fileCheck.matches ? '' : ' callout-alert') + '">' + icon(R.fileCheck.matches ? 'check' : 'warn') + '<span>The file\'s own "' + esc(R.fileCheck.label) + '" line (line ' + R.fileCheck.line + ') shows ' + fmtCur('', R.fileCheck.value) + '. The rows add up to ' + fmtCur('', R.fileCheck.computed) + '. ' + (R.fileCheck.matches ? 'They match.' : 'They do NOT match: some rows may be missing, repeated or unreadable. Please check the file before importing.') + '</span></div>' : '') +
      (R.unreadable ? '<div class="callout callout-alert">' + icon('warn') + '<span>' + plural(R.unreadable, 'record') + ' had an amount that could not be read, so ' + (R.unreadable === 1 ? 'it is' : 'they are') + ' not included in any total above. See the invalid records list.</span></div>' : '') +
      '<p class="muted small">Every amount in the file is accounted for: what will be imported plus what is left out equals the total in the file, for each currency separately. Currencies are never added together here.</p>';
    var reconCard = card('Reconciliation before import', recon);

    // confirm
    var planned = a.planned.length;
    var pendingReview = S.review;
    var plannedTot = {}; a.planned.forEach(function (r) { plannedTot[r.currency] = C.round2((plannedTot[r.currency] || 0) + r.outstanding); });
    var confirm = card('Confirm import', '<div class="callout callout-attention">' + icon('warn') + '<span>' + DATA_WARNING + '</span></div>' +
      '<ul class="imp-ul"><li><strong>' + plural(S.toCreate, 'new invoice') + '</strong>' + (S.toUpdate ? ' and <strong>' + plural(S.toUpdate, 'existing invoice') + ' updated</strong>' : '') + ' · outstanding ' + esc(curList(plannedTot) || '0') + '</li>' +
      '<li>' + plural(S.newCustomers, 'new customer') + ' will be created.</li>' +
      (pendingReview ? '<li class="text-amber">' + plural(pendingReview, 'duplicate') + ' still waiting for your decision will not be imported.</li>' : '') +
      '<li>Amounts already paid before this import are kept as an opening balance. They are not recorded as new cash received and do not count as "collected this month".</li>' +
      '<li>A backup of your current data is saved first, so you can undo this import from Import history.</li></ul>' +
      '<label class="check imp-ack"><input type="checkbox" data-imp="ack"' + (m.ack ? ' checked' : '') + '> I understand the data protection notice above and that this data will be stored only in this browser.</label>' +
      navRow(btn('Back', 'imp-go', { arg: '3', kind: 'ghost' }), btn(planned ? 'Import ' + plural(planned, 'invoice') : 'Nothing to import', 'imp-commit', { kind: 'primary', icon: 'upload', disabled: !planned || !m.ack, title: !planned ? 'No records are selected for import' : !m.ack ? 'Tick the box to confirm you have read the data protection notice' : '' })));

    return card('Step 4 · Check your data', tiles) + fxCard + errCard + dupCard + recCard + reconCard + confirm;
  }

  /* ---------- result and history ---------- */
  function findImport(id) { return (state.imports || []).filter(function (x) { return x.id === id; })[0]; }
  function backupInfo() { try { var raw = global.localStorage.getItem(BACKUP_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
  function canUndo(rec) {
    if (!rec || rec.status === 'Rolled back') return false;
    var live = (state.imports || []).filter(function (x) { return x.status !== 'Rolled back'; });
    if (!live.length || live[live.length - 1].id !== rec.id) return false;
    var b = backupInfo();
    return !!(b && b.importId === rec.id);
  }
  function resultView() {
    var rec = findImport(I().result);
    if (!rec) { I().result = null; return step1(); }
    var A = rec.after || { ok: false, lines: [], reasons: ['No reconciliation found.'] };
    var head = A.ok ? '<div class="callout">' + icon('check') + '<span><strong>Import complete and reconciled.</strong> Every planned invoice is in AR Recovery Desk and the outstanding totals match the file exactly, currency by currency.</span></div>'
      : '<div class="callout callout-alert" role="alert">' + icon('warn') + '<span><strong>The import finished, but the totals do NOT match what was planned.</strong> Please review the differences below' + (canUndo(rec) ? ' or undo this import' : '') + '.<br>' + A.reasons.map(esc).join('<br>') + '</span></div>';
    var srcOut = {}; (rec.sourceTotals || []).forEach(function (l) { srcOut[l.currency] = l.source; });
    var dl = '<dl class="dl dl-2"><dt>File</dt><dd>' + esc(rec.fileName) + '</dd><dt>Source</dt><dd>' + esc(rec.sourceLabel) + '</dd>' +
      '<dt>Import date</dt><dd>' + fmtDate(rec.importDate) + '</dd><dt>Report date</dt><dd>' + (rec.reportDate ? fmtDate(rec.reportDate) : '<span class="muted">Not given</span>') + '</dd>' +
      '<dt>Invoices imported</dt><dd><strong>' + rec.invoicesImported + '</strong> new' + (rec.invoicesUpdated ? ' · ' + rec.invoicesUpdated + ' updated' : '') + '</dd><dt>Customers created</dt><dd>' + rec.customersCreated + '</dd>' +
      '<dt>Duplicates skipped</dt><dd>' + rec.duplicatesSkipped + '</dd><dt>Records rejected (errors)</dt><dd>' + rec.rejected + '</dd>' +
      '<dt>Not imported by rule</dt><dd>' + rec.excludedRule + ' (credit notes, paid, void, supplier bills)</dd><dt>Excluded by you</dt><dd>' + rec.excludedUser + '</dd>' +
      '<dt>Outstanding imported</dt><dd><strong>' + esc(curList(rec.planned.byCurrency) || '0') + '</strong></dd><dt>Total outstanding in file</dt><dd>' + esc(curList(srcOut)) + '</dd></dl>';
    var table = '<div class="table-wrap"><table class="table table-imp"><thead><tr><th>Currency</th><th class="num">Outstanding in file</th><th class="num">Planned to import</th><th class="num">Now in AR Recovery Desk</th><th>Check</th></tr></thead><tbody>' +
      A.lines.map(function (l) { return '<tr><td><strong>' + esc(l.currency) + '</strong></td><td class="num">' + fmtCur(l.currency, srcOut[l.currency] || 0) + '</td><td class="num">' + fmtCur(l.currency, l.expected) + '</td><td class="num">' + fmtCur(l.currency, l.imported) + '</td><td>' + (l.matches ? badge('Matches', 'positive') : badge('Mismatch', 'alert')) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="muted small">Records in file: ' + rec.recordsInFile + ' · planned: ' + rec.planned.count + ' · found in the app after import: ' + A.found + ' · skipped: ' + rec.duplicatesSkipped + ' · rejected: ' + rec.rejected + ' · not imported by rule: ' + rec.excludedRule + ' · excluded by you: ' + rec.excludedUser + '. Differences between "Outstanding in file" and "Planned" are the records left out, as listed on the check step.</p>' +
      (A.hkdTotal != null ? '<p class="small">Shown on the dashboard in HKD as ' + money(A.hkdTotal) + (Object.keys(rec.planned.byCurrency).some(function (c) { return c !== 'HKD'; }) ? ' (foreign currencies converted at the rates you entered)' : '') + '.</p>' : '');
    return card('Import ' + esc(rec.id) + ' · summary', head + dl + '<h3>Reconciliation after import</h3>' + table +
      '<div class="btn-row">' + btn('View imported invoices', 'imp-view', { id: rec.id, kind: 'primary', icon: 'arrow' }) + btn('Download import summary', 'imp-summary', { id: rec.id, icon: 'download' }) +
      (canUndo(rec) ? btn('Undo this import', 'imp-undo', { id: rec.id, kind: 'danger-ghost', icon: 'refresh' }) : '') + btn('Start another import', 'imp-restart', { kind: 'ghost' }) + '</div>');
  }
  function statusBadgeImp(s) { return badge(s, s === 'Reconciled' ? 'positive' : s === 'Rolled back' ? 'neutral' : 'alert'); }
  function historyCard() {
    var list = (state.imports || []).slice().reverse();
    if (!list.length) return card('Import history', empty('No imports yet', 'Imports you complete will be listed here, with a summary you can download and an option to undo the most recent one.', '', 'upload'));
    return card('Import history', '<div class="table-wrap"><table class="table table-imp"><thead><tr><th>Import</th><th>File name</th><th>Source</th><th>Import date</th><th class="num">Invoices</th><th class="num">Outstanding imported</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
      list.map(function (x) {
        return '<tr><td><strong>' + esc(x.id) + '</strong></td><td class="wrap">' + esc(x.fileName) + '</td><td>' + esc(x.sourceLabel) + '</td><td>' + fmtDate(x.importDate) + (x.reportDate ? '<span class="sub">Report ' + fmtDate(x.reportDate) + '</span>' : '') + '</td><td class="num">' + x.invoicesImported + (x.invoicesUpdated ? ' + ' + x.invoicesUpdated + ' upd.' : '') + '</td><td class="num">' + esc(curList(x.planned.byCurrency) || '0') + '</td><td>' + statusBadgeImp(x.status) + '</td><td><div class="actions">' +
          btn('Summary', 'imp-summary', { id: x.id, small: true, icon: 'download' }) + (x.status !== 'Rolled back' ? btn('View', 'imp-view', { id: x.id, small: true }) : '') + (x.source === 'documents' ? (x.status !== 'Rolled back' ? btn('Roll back', 'doc-imp-rollback', { id: x.id, small: true, kind: 'danger-ghost' }) : '') : canUndo(x) ? btn('Undo', 'imp-undo', { id: x.id, small: true, kind: 'danger-ghost' }) : '') + '</div></td></tr>';
      }).join('') + '</tbody></table></div><p class="muted small">Only the most recent file import can be undone. Undo puts all data back exactly as it was just before that import. Imports from the Document Centre are rolled back one by one instead, keeping everything else.</p>');
  }
  function summaryCSV(rec) {
    var A = rec.after || { lines: [], reasons: [] };
    var srcOut = {}; (rec.sourceTotals || []).forEach(function (l) { srcOut[l.currency] = l.source; });
    var rows = [['AR Recovery Desk – import summary (demo prototype)', ''], ['Import', rec.id], ['File name', rec.fileName], ['Source system', rec.sourceLabel], ['Import date', rec.importDate], ['Report date', rec.reportDate || 'not given'], ['Status', rec.status],
      ['Records in file', rec.recordsInFile], ['Invoices imported (new)', rec.invoicesImported], ['Invoices updated', rec.invoicesUpdated], ['Customers created', rec.customersCreated], ['Duplicates skipped', rec.duplicatesSkipped],
      ['Rejected (errors)', rec.rejected], ['Not imported by rule', rec.excludedRule], ['Excluded by user', rec.excludedUser], ['', ''], ['Currency', 'Outstanding in file', 'Planned to import', 'In app after import', 'Matches']];
    A.lines.forEach(function (l) { rows.push([l.currency, (srcOut[l.currency] || 0).toFixed(2), l.expected.toFixed(2), l.imported.toFixed(2), l.matches ? 'yes' : 'NO']); });
    Object.keys(srcOut).forEach(function (c) { if (!rec.planned.byCurrency[c]) rows.push([c, srcOut[c].toFixed(2), '0.00', '0.00', 'nothing imported']); });
    if (A.reasons.length) { rows.push(['', '']); A.reasons.forEach(function (r) { rows.push(['Note', r]); }); }
    rows.push(['', '']); rows.push(['Exchange rates used (HKD per unit)', Object.keys(rec.planned.byCurrency).filter(function (c) { return c !== 'HKD'; }).map(function (c) { return c + ' ' + rec.fxRates[c]; }).join('; ') || 'HKD only']);
    rows.push(['Invoices created', rec.invoiceIds.join(' ')]); rows.push(['Invoices updated', rec.updatedIds.join(' ')]);
    return C.toCSV(rows);
  }

  function importedInfo(r) {
    var inv = r.inv, out = '';
    if (r.currency !== 'HKD') out += '<dt>Invoice currency</dt><dd>' + esc(C.fmtInv(r, r.amount)) + ' · outstanding ' + esc(C.fmtInv(r, r.outstanding)) + '<span class="sub muted"> HKD shown at 1 ' + esc(r.currency) + ' = HK$' + r.fx + '</span></dd>';
    if (inv.importId && inv.evidence) {
      var ev = inv.evidence;
      out += '<dt>Imported</dt><dd>' + esc(inv.importId) + ' · from the Document Centre on ' + fmtDate(inv.importDate) + '</dd>' +
        '<dt>Invoice details</dt><dd>' + badge(ev.detailsFrom, 'info') + ' read from "' + esc(ev.docName) + '", checked and approved by you on ' + fmtDate(String(ev.approvedAt || '').slice(0, 10)) + (ev.edits ? ' · ' + plural(ev.edits, 'correction') + ' made by you' : '') + '</dd>' +
        '<dt>Amount outstanding</dt><dd>' + badge(ev.outstandingFrom, ev.outstandingFrom === 'From ageing report' ? 'info' : 'neutral') + ' ' + esc(ev.outstandingWhere || '') + '</dd>' +
        '<dt>Customer</dt><dd>' + esc(ev.customerNote || '') + '</dd>';
      if (r.priorSettled > 0) out += '<dt>Paid before import</dt><dd>' + money(r.priorSettled) + ' <span class="muted small">(invoice total minus the balance outstanding; an opening balance, not cash recorded here)</span></dd>';
    } else if (inv.importId) {
      out += '<dt>Imported</dt><dd>' + esc(inv.importId) + ' · ' + esc((IM.SOURCES[inv.source] || IM.SOURCES.other).label) + ' file "' + esc(inv.sourceFile || '') + '" (line ' + esc(inv.sourceRow || '') + ') on ' + fmtDate(inv.importDate) + (inv.reportDate ? ' · report as at ' + fmtDate(inv.reportDate) : '') + '</dd>';
      if (r.priorSettled > 0) out += '<dt>Paid before import</dt><dd>' + money(r.priorSettled) + ' <span class="muted small">(opening balance from the source file, not cash recorded here)</span></dd>';
      if (inv.lastPaymentDate || inv.lastPaymentAmount != null) out += '<dt>Last payment (source)</dt><dd>' + (inv.lastPaymentDate ? fmtDate(inv.lastPaymentDate) : '—') + (inv.lastPaymentAmount != null ? ' · ' + esc(fmtCur(r.currency, inv.lastPaymentAmount)) : '') + '</dd>';
      if (inv.sourceStatus) out += '<dt>Status in source</dt><dd>' + esc(inv.sourceStatus) + '</dd>';
      if (inv.notes) out += '<dt>Notes from source</dt><dd>' + esc(inv.notes) + '</dd>';
    }
    return out;
  }

  /* ---------- actions ---------- */
  function goStep(n) { var m = I(); n = Math.max(1, Math.min(Number(n) || 1, maxStep())); m.step = n; render(); window.scrollTo(0, 0); }
  ACTIONS['imp-source'] = function (id, arg) { var m = I(); m.source = arg; m.dirty = true; render(); };
  ACTIONS['imp-go'] = function (id, arg) { goStep(arg); };
  ACTIONS['imp-template'] = function () { download('ar-recovery-desk-import-template.csv', IM.templateCSV()); toast('Template downloaded. Fill it in, save as CSV and upload it in step 2.', 'info'); };
  ACTIONS['imp-browse'] = function () { var f = document.getElementById('imp-file'); if (f) { f.value = ''; f.click(); } };
  ACTIONS['imp-remove'] = function () { var m = I(); m.file = null; m.prep = null; m.decoded = null; m.fileError = ''; m.analysis = null; m.mapping = null; render(); };
  ACTIONS['imp-restart'] = function () { var src = I().source; imp = newImp(); imp.source = src; render(); window.scrollTo(0, 0); };
  ACTIONS['imp-dup'] = function (id, arg) { var m = I(); m.dupChoice = arg; m.dupPer = {}; m.dirty = true; render(); };
  ACTIONS['imp-page'] = function (id, arg) { I().page = Math.max(0, Number(arg) || 0); render(); var t = document.getElementById('imp-filter'); if (t) t.scrollIntoView({ block: 'start' }); };
  ACTIONS['imp-noop'] = function () {};
  ACTIONS['imp-errors-csv'] = function () {
    var a = impAnalysis(); if (!a) return;
    download('import-errors.csv', C.toCSV([['line', 'invoice_number', 'customer', 'error', 'suggested_correction']].concat(a.errors.map(function (e) { return [e.row, e.number, e.customer, e.reason, e.fix]; }))));
  };
  ACTIONS['imp-commit'] = function () {
    var m = I(), a = impAnalysis();
    if (!a || !a.planned.length || !m.ack) return;
    var bad = a.planned.filter(function (r) { return r.currency !== 'HKD' && !(Number(m.fx[r.currency]) > 0); });
    if (bad.length) { toast('Enter an exchange rate for ' + bad[0].currency + ' first.', 'error'); return; }
    var snapshot = JSON.stringify(state);
    var n = (state.imports || []).length + 1, importId = 'IMP-' + C.pad(n, 3), ts = Date.now();
    try { global.localStorage.setItem(BACKUP_KEY, '{"importId":"' + importId + '","ts":' + ts + ',"state":' + snapshot + '}'); }
    catch (e) {
      openModal('Import cancelled', '<p>A safety backup could not be saved in this browser (storage is full or blocked), so nothing was imported and your data has not changed.</p><p class="muted small">Try importing fewer records, or remove old data with Settings → Remove all data.</p>', btn('Close', 'close-modal', { kind: 'primary' }), 'modal-sm');
      return;
    }
    var rec;
    try {
      state.importSettings = { fxRates: m.fx };
      rec = IM.commitImport(state, a, { fileName: m.file.name, fileSize: m.file.size, source: m.source, reportDate: m.reportDate, fxRates: JSON.parse(JSON.stringify(m.fx)), importId: importId, ts: ts });
      rec.after = IM.reconcileAfter(state, rec);
      rec.status = rec.after.ok ? 'Reconciled' : 'Mismatch – check';
    } catch (err) {
      state = JSON.parse(snapshot); try { global.localStorage.removeItem(BACKUP_KEY); } catch (e2) { /* ignore */ }
      render(); toast('Something went wrong, so the import was cancelled. Your data has not changed.', 'error'); return;
    }
    if (!save()) {
      state = JSON.parse(snapshot); try { global.localStorage.removeItem(BACKUP_KEY); } catch (e3) { /* ignore */ }
      render();
      openModal('Import cancelled', '<p>The imported data is too large to save in this browser\'s storage, so the import was cancelled and your previous data was kept unchanged.</p>', btn('Close', 'close-modal', { kind: 'primary' }), 'modal-sm');
      return;
    }
    m.result = rec.id;
    render(); window.scrollTo(0, 0);
    if (rec.after.ok) toast('Import complete: ' + plural(rec.invoicesImported, 'invoice') + ' imported' + (rec.invoicesUpdated ? ', ' + rec.invoicesUpdated + ' updated' : '') + '. Totals reconciled.');
    else toast('Import finished but the totals do not match. Please review the summary.', 'error');
  };
  ACTIONS['imp-view'] = function (id) {
    ui.inv = { q: '', ageing: 'all', risk: 'all', customer: 'all', sort: ui.inv.sort, importId: id };
    if (location.hash === '#invoices') render(); else location.hash = '#invoices';
  };
  ACTIONS['inv-import-clear'] = function () { ui.inv.importId = ''; render(); };
  ACTIONS['imp-summary'] = function (id) { var rec = findImport(id); if (rec) download('import-summary-' + rec.id + '.csv', summaryCSV(rec)); };
  ACTIONS['imp-undo'] = function (id) {
    var rec = findImport(id);
    if (!canUndo(rec)) { toast('Only the most recent import can be undone, and its backup must still be in this browser.', 'error'); return; }
    confirmBox('Undo import ' + esc(id) + '?', 'This puts all your data back exactly as it was just before this import on ' + fmtDate(rec.importDate) + '. The ' + plural(rec.invoicesImported, 'invoice') + ' and ' + plural(rec.customersCreated, 'customer') + ' it created are removed' + (rec.invoicesUpdated ? ', and the ' + plural(rec.invoicesUpdated, 'updated invoice') + ' go back to their previous values' : '') + '. <strong>Anything you changed after the import (payments, promises, notes) is also undone.</strong> The import stays in the history marked "Rolled back".', 'Undo import', function () {
      var b = backupInfo();
      if (!b || b.importId !== id) { closeModal(); toast('The backup for this import was not found, so nothing was changed.', 'error'); return; }
      var hist = JSON.parse(JSON.stringify(state.imports || []));
      hist.forEach(function (x) { if (x.id === id) { x.status = 'Rolled back'; x.rolledBackOn = C.today(); } });
      var restored = b.state; restored.imports = hist;
      restored.settings = mergeSettings(restored.settings); restored.counters = restored.counters || {};
      state = restored;
      if (ui.inv.importId === id) ui.inv.importId = '';
      closeModal();
      if (save()) { try { global.localStorage.removeItem(BACKUP_KEY); } catch (e) { /* ignore */ } }
      I().result = null;
      commit('Import ' + id + ' was undone. Your data is back to how it was before the import.');
    }, true);
  };

  /* ---------- inputs, file picker and drag & drop ---------- */
  function impChange(el) {
    var m = I();
    if (el.id === 'imp-file') { if (el.files && el.files[0]) loadImpFile(el.files[0]); return true; }
    var k = el.getAttribute('data-imp');
    if (k) {
      if (k === 'ack') { m.ack = el.checked; render(); return true; }
      if (k === 'encoding') { m.encoding = el.value; if (m.file) prepareImpFile(); render(); return true; }
      if (k === 'filter') { m.filter = el.value; m.page = 0; render(); return true; }
      m[k] = el.value; m.dirty = true; render(); return true;
    }
    var mk = el.getAttribute('data-imp-map');
    if (mk) {
      m.mapping[mk] = Number(el.value); m.dirty = true;
      if (/date/.test(mk)) { m.dateInfo = IM.detectDateOrder(IM.dateValues(m.prep, m.mapping)); m.dateOrder = m.dateInfo.order; }
      render(); return true;
    }
    var sk = el.getAttribute('data-imp-skip');
    if (sk) { if (el.checked) delete m.skip[sk]; else m.skip[sk] = true; m.dirty = true; render(); return true; }
    var rk = el.getAttribute('data-imp-rec');
    if (rk) {
      var rec = (m.analysis.records || []).filter(function (r) { return r.id === rk; })[0];
      if (rec) rec.lines.forEach(function (ln) { if (el.checked) delete m.skip[ln]; else m.skip[ln] = true; });
      m.dirty = true; render(); return true;
    }
    var fk = el.getAttribute('data-imp-fx');
    if (fk) { var v = Number(el.value); if (v > 0) m.fx[fk] = v; else { delete m.fx[fk]; } m.dirty = true; render(); return true; }
    var dk = el.getAttribute('data-imp-dupper');
    if (dk) { m.dupPer[dk] = el.value || ''; if (!el.value) m.dupPer[dk] = 'review'; m.dirty = true; render(); return true; }
    return false;
  }
  document.addEventListener('change', function (e) { if (ui.route === 'import' && e.target && e.target.getAttribute) impChange(e.target); });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.id === 'imp-drop') { e.preventDefault(); ACTIONS['imp-browse'](); }
  });
  function inDrop(t) { return t && t.closest && t.closest('#imp-drop'); }
  ['dragenter', 'dragover'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (ui.route !== 'import') return;
      e.preventDefault();
      var z = document.getElementById('imp-drop');
      if (z) z.classList.toggle('drag', !!inDrop(e.target));
    });
  });
  document.addEventListener('dragleave', function (e) { var z = document.getElementById('imp-drop'); if (z && !inDrop(e.relatedTarget)) z.classList.remove('drag'); });
  document.addEventListener('drop', function (e) {
    if (ui.route !== 'import') return;
    e.preventDefault();
    var z = document.getElementById('imp-drop'); if (z) z.classList.remove('drag');
    if (!inDrop(e.target)) { toast('Drop the file on the dashed box to upload it.', 'info'); return; }
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadImpFile(f);
  });

  PAGES['import'] = pageImport;

  /* =========================================================
   * PAGE 10 — DOCUMENT CENTRE (Stage 1: navigation and upload)
   * Files stay inside this browser. Nothing is uploaded or sent.
   * ======================================================= */
  var DOC_MAX = 20 * 1024 * 1024, DOC_MAX_FILES = 50;
  var DOC_KINDS = {
    image: { label: 'Image', icon: 'image', next: 'Text reading (OCR) is added in Stage 2.' },
    pdf: { label: 'PDF', icon: 'invoices', next: 'Ready to read.' },
    excel: { label: 'Excel', icon: 'sheet', next: 'Ready to read.' },
    csv: { label: 'CSV', icon: 'sheet', next: 'Ready to read.' },
    unsupported: { label: 'Not supported', icon: 'warn', next: '' }
  };
  var docs = { files: [], seq: 0, notice: '', verifyId: '' };

  // Decide the type from the first bytes of the file, not only from its name.
  function sniffDoc(name, bytes) {
    var ext = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
    var b = bytes, hex = function (i) { return b[i]; };
    var isJpeg = hex(0) === 0xFF && hex(1) === 0xD8 && hex(2) === 0xFF;
    var isPng = hex(0) === 0x89 && hex(1) === 0x50 && hex(2) === 0x4E && hex(3) === 0x47;
    var isWebp = hex(0) === 0x52 && hex(1) === 0x49 && hex(2) === 0x46 && hex(3) === 0x46 && hex(8) === 0x57 && hex(9) === 0x45 && hex(10) === 0x42 && hex(11) === 0x50;
    var isPdf = hex(0) === 0x25 && hex(1) === 0x50 && hex(2) === 0x44 && hex(3) === 0x46;
    var isZip = hex(0) === 0x50 && hex(1) === 0x4B;
    var isOle = hex(0) === 0xD0 && hex(1) === 0xCF;
    var isHeic = hex(4) === 0x66 && hex(5) === 0x74 && hex(6) === 0x79 && hex(7) === 0x70 && /^hei|^mif|^hevc/.test(String.fromCharCode(b[8], b[9], b[10], b[11]));
    var textLike = true;
    for (var i = 0; i < b.length; i++) { if (b[i] === 0) { textLike = false; break; } }
    var R = function (kind, reason) { return { kind: kind, ext: ext, reason: reason || '' }; };
    if (['jpg', 'jpeg', 'png', 'webp'].indexOf(ext) >= 0) {
      if ((ext === 'png' && isPng) || ((ext === 'jpg' || ext === 'jpeg') && isJpeg) || (ext === 'webp' && isWebp)) return R('image');
      if (isJpeg || isPng || isWebp) return R('image'); // wrong extension but a real image
      return R('unsupported', 'The name ends in .' + ext + ' but the file is not a readable image.');
    }
    if (isHeic || ext === 'heic' || ext === 'heif') return R('unsupported', 'iPhone HEIC photos cannot be read. On your iPhone or Mac, export or share the photo as JPG, then add it again.');
    if (ext === 'pdf') return isPdf ? R('pdf') : R('unsupported', 'The name ends in .pdf but the file is not a PDF.');
    if (ext === 'xlsx' || ext === 'xlsm') return isZip ? R('excel') : R('unsupported', 'The name ends in .' + ext + ' but the file is not an Excel workbook.');
    if ((ext === 'xlsx' || ext === 'xlsm') && isOle) return R('unsupported', 'This Excel file is password-protected (encrypted). Open it in Excel, remove the password (File → Info → Protect Workbook), save, and add it again.');
    if (ext === 'xls' || isOle) return R('unsupported', 'Old Excel 97–2003 (.xls) files cannot be read. In Excel choose File → Save As → Excel Workbook (.xlsx) or CSV UTF-8, then add it again.');
    if (ext === 'numbers' || ext === 'ods') return R('unsupported', 'Please export this spreadsheet as Excel (.xlsx) or CSV first.');
    if (ext === 'csv' || ext === 'txt') return textLike && !isZip && !isPdf ? R('csv') : R('unsupported', 'The name ends in .' + ext + ' but the file is not plain text.');
    if (isPdf) return R('pdf');
    if (isJpeg || isPng || isWebp) return R('image');
    if (ext === 'doc' || ext === 'docx') return R('unsupported', 'Word documents are not supported. Save it as PDF, then add the PDF.');
    return R('unsupported', 'This file type is not supported. Use JPG, PNG, WEBP, PDF, Excel (.xlsx) or CSV.');
  }

  function addDocFiles(list) {
    var files = [].slice.call(list || []);
    if (!files.length) return;
    var msgs = [], pending = files.length;
    var done = function () { if (--pending === 0) { docs.notice = msgs.join(' '); render(); } };
    files.forEach(function (f) {
      if (docs.files.length >= DOC_MAX_FILES) { msgs.push('"' + f.name + '" was not added: the list holds at most ' + DOC_MAX_FILES + ' files.'); return done(); }
      if (docs.files.some(function (x) { return x.name === f.name && x.size === f.size; })) { msgs.push('"' + f.name + '" is already in the list.'); return done(); }
      var item = { id: 'doc' + (++docs.seq), name: f.name, size: f.size, file: f, added: Date.now(), url: '' };
      if (!f.size) { item.kind = 'unsupported'; item.reason = 'The file is empty.'; docs.files.push(item); return done(); }
      if (f.size > DOC_MAX) { item.kind = 'unsupported'; item.reason = 'The file is ' + fmtSize(f.size) + '. The limit is 20 MB per file.'; docs.files.push(item); return done(); }
      var rd = new FileReader();
      rd.onload = function () {
        var s = sniffDoc(f.name, new Uint8Array(rd.result));
        item.kind = s.kind; item.reason = s.reason; item.ext = s.ext;
        if (item.kind === 'image' || item.kind === 'pdf') { try { item.url = URL.createObjectURL(f); } catch (e) { item.url = ''; } }
        docs.files.push(item); done();
      };
      rd.onerror = function () { item.kind = 'unsupported'; item.reason = 'The browser could not read this file.'; docs.files.push(item); done(); };
      rd.readAsArrayBuffer(f.slice(0, 16));
    });
  }
  function removeDoc(id) {
    if (docs.verifyId === id) docs.verifyId = '';
    OCR.queue = OCR.queue.filter(function (x) { return x.id !== id; });
    docs.files = docs.files.filter(function (x) {
      if (x.id === id) { try { if (x.url) URL.revokeObjectURL(x.url); (x.ocr && x.ocr.pages || []).forEach(function (p) { URL.revokeObjectURL(p.url); }); } catch (e) { /* ignore */ } }
      return x.id !== id;
    });
  }

  /* ---------- Stage 2: reading images with Tesseract.js (offline copy in vendor/tesseract) ---------- */
  var OCR = { lib: null, worker: null, lang: '', busy: false, queue: [], langChoice: 'eng' };
  var OCR_LANGS = [['eng', 'English'], ['eng+chi_tra', 'English + Traditional Chinese (slower)']];
  function ocrAvailable() { return location.protocol === 'http:' || location.protocol === 'https:'; }
  function vendorUrl(path) { return new URL('vendor/' + path, location.href).href; }
  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = resolve; s.onerror = function () { reject(new Error('The OCR files were not found next to index.html (folder "vendor/tesseract"). Upload the whole folder, including "vendor".')); };
      document.head.appendChild(s);
    });
  }
  function ocrProgress(item) {
    var el = document.getElementById('prog-' + item.id);
    if (el) { el.querySelector('.doc-bar span').style.width = Math.round((item.ocr.progress || 0) * 100) + '%'; el.querySelector('.doc-prog-t').textContent = item.ocr.statusText; }
  }
  var OCR_STEP = { 'loading tesseract core': 'Starting the OCR engine', 'initializing tesseract': 'Starting the OCR engine', 'initialized tesseract': 'OCR engine ready', 'loading language traineddata': 'Loading language data', 'loaded language traineddata': 'Language data loaded', 'initializing api': 'Preparing', 'initialized api': 'Prepared', 'recognizing text': 'Reading text' };
  function getOcrWorker(lang) {
    if (OCR.worker && OCR.lang === lang) return Promise.resolve(OCR.worker);
    var old = OCR.worker; OCR.worker = null;
    return Promise.resolve(old ? old.terminate() : null).then(function () {
      return global.Tesseract ? null : loadScriptOnce(vendorUrl('tesseract/tesseract.min.js'));
    }).then(function () {
      return global.Tesseract.createWorker(lang.split('+'), 1, {
        workerPath: vendorUrl('tesseract/worker.min.js'), corePath: vendorUrl('tesseract/core'), langPath: vendorUrl('tesseract/lang'),
        gzip: true, cacheMethod: 'none', workerBlobURL: false,
        logger: function (m) { var it = OCR.current; if (!it || !it.ocr || it.kind === 'pdf') return; it.ocr.progress = m.status === 'recognizing text' ? 0.3 + 0.7 * (m.progress || 0) : Math.min(0.3, (m.progress || 0) * 0.3); it.ocr.statusText = (OCR_STEP[m.status] || 'Working') + '…'; ocrProgress(it); }
      });
    }).then(function (w) { OCR.worker = w; OCR.lang = lang; return w; });
  }
  function linesFrom(data) {
    var out = [];
    (data.blocks || []).forEach(function (b) { (b.paragraphs || []).forEach(function (p) { (p.lines || []).forEach(function (l) { var t = (l.text || '').replace(/\s+$/, ''); if (t.trim()) out.push({ text: t, conf: Math.round(l.confidence || 0) }); }); }); });
    return out;
  }
  function queueOcr(item) {
    if (!item || (item.kind !== 'image' && item.kind !== 'pdf') || !ocrAvailable()) return;
    if (item.ocr && item.ocr.status === 'running') return;
    if (OCR.queue.indexOf(item) >= 0) return;
    item.ocr = { status: 'queued', progress: 0, statusText: 'Waiting…' };
    OCR.queue.push(item); runOcrQueue(); render();
  }
  function runOcrQueue() {
    if (OCR.busy || !OCR.queue.length) return;
    var item = OCR.queue.shift();
    if (!findDoc(item.id)) { runOcrQueue(); return; }
    OCR.busy = true; OCR.current = item;
    var lang = OCR.langChoice, t0 = Date.now();
    item.ocr = { status: 'running', progress: 0, statusText: 'Starting the OCR engine…', lang: lang };
    render();
    var job = item.kind === 'pdf' ? readPdf(item, lang) : getOcrWorker(lang).then(function (w) { return w.recognize(item.file, {}, { text: true, blocks: true }); }).then(function (res) {
      var d = res.data;
      return { text: d.text || '', confidence: Math.round(d.confidence || 0), lines: linesFrom(d).map(function (l) { l.src = 'ocr'; return l; }), pages: null };
    });
    job.then(function (r) {
      item.ocr = { status: 'done', text: r.text, confidence: r.confidence, lines: r.lines, pages: r.pages, note: r.note || '', lang: lang, ms: Date.now() - t0, readAt: new Date().toISOString(), verified: false };
      runExtraction(item);
    }).catch(function (e) {
      item.ocr = { status: 'error', error: (e && e.message) || String(e), lang: lang };
    }).then(function () {
      OCR.busy = false; OCR.current = null;
      scheduleDocSave();
      if (ui.route === 'documents') render();
      if (item.ocr.status === 'done') toast('Text read from "' + item.name + '". Please check it: OCR can make mistakes.', 'info');
      else toast('Could not read "' + item.name + '": ' + item.ocr.error, 'error');
      runOcrQueue();
    });
  }
  /* ---------- Stage 3: PDFs with PDF.js (offline copy in vendor/pdfjs) ---------- */
  var PDF = { lib: null, maxPages: 30 };
  function loadPdfjs() {
    if (PDF.lib) return Promise.resolve(PDF.lib);
    return import(vendorUrl('pdfjs/pdf.min.mjs')).then(function (lib) {
      lib.GlobalWorkerOptions.workerSrc = vendorUrl('pdfjs/pdf.worker.min.mjs');
      PDF.lib = lib; return lib;
    }, function () { throw new Error('The PDF reader files were not found next to index.html (folder "vendor/pdfjs"). Upload the whole folder, including "vendor".'); });
  }
  // Put text pieces that sit on the same line back together, left to right.
  function pdfLines(items) {
    var rows = [];
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || it.height || 10;
      var row = rows.filter(function (r) { return Math.abs(r.y - y) < h * 0.5; })[0];
      if (!row) { row = { y: y, parts: [] }; rows.push(row); }
      row.parts.push({ x: x, s: it.str, w: it.width || 0 });
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows.map(function (r) {
      r.parts.sort(function (a, b) { return a.x - b.x; });
      var out = '', end = null;
      r.parts.forEach(function (p) { if (end !== null && p.x - end > 2) out += p.x - end > 18 ? '    ' : ' '; out += p.s; end = p.x + p.w; });
      return out.replace(/\s+$/, '');
    });
  }
  function canvasBlob(canvas) { return new Promise(function (res) { canvas.toBlob(function (b) { res(b); }, 'image/png'); }); }
  function renderPage(page, scale) {
    var vp = page.getViewport({ scale: scale }), c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    var cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
    return page.render({ canvasContext: cx, viewport: vp }).promise.then(function () { return canvasBlob(c); });
  }
  function readPdf(item, lang) {
    var setP = function (p, t) { item.ocr.progress = p; item.ocr.statusText = t; ocrProgress(item); };
    var doc, pages = [], n;
    return loadPdfjs().then(function (lib) {
      setP(0.02, 'Opening PDF…');
      return item.file.arrayBuffer().then(function (buf) {
        return lib.getDocument({ data: new Uint8Array(buf), cMapUrl: vendorUrl('pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: vendorUrl('pdfjs/standard_fonts/'),
          wasmUrl: vendorUrl('pdfjs/wasm/'), iccUrl: vendorUrl('pdfjs/iccs/'), isEvalSupported: false, enableXfa: false }).promise;
      });
    }).catch(function (e) {
      if (e && e.name === 'PasswordException') throw new Error('This PDF is password-protected. Open it, remove the password (or print it to a new PDF) and add it again.');
      if (e && /Invalid PDF|InvalidPDF/i.test(e.name + e.message)) throw new Error('This PDF is damaged or not a real PDF, so it cannot be read.');
      throw e;
    }).then(function (d) {
      doc = d; n = Math.min(doc.numPages, PDF.maxPages);
      var chain = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (pn) {
        chain = chain.then(function () { return doc.getPage(pn); }).then(function (page) {
          var base = (pn - 1) / n;
          setP(base + 0.05 / n, 'Page ' + pn + ' of ' + n + ': looking for text…');
          return page.getTextContent().then(function (tc) {
            var lines = pdfLines(tc.items), chars = lines.join('').replace(/\s/g, '').length;
            return renderPage(page, chars >= 25 ? 1.3 : 2.5).then(function (blob) {
              var url = URL.createObjectURL(blob);
              if (chars >= 25) { pages.push({ n: pn, method: 'text', url: url, blob: blob, lines: lines.map(function (t) { return { text: t, conf: null, src: 'pdftext', page: pn }; }) }); return; }
              setP(base + 0.3 / n, 'Page ' + pn + ' of ' + n + ': scanned page, reading with OCR…');
              return getOcrWorker(lang).then(function (w) { return w.recognize(blob, {}, { text: true, blocks: true }); }).then(function (res) {
                pages.push({ n: pn, method: 'ocr', url: url, blob: blob, confidence: Math.round(res.data.confidence || 0), lines: linesFrom(res.data).map(function (l) { l.src = 'ocr'; l.page = pn; return l; }) });
              });
            });
          }).then(function () { page.cleanup(); });
        });
      })(i);
      return chain;
    }).then(function () {
      var total = doc.numPages;
      try { if (typeof doc.destroy === 'function') doc.destroy(); else if (doc.loadingTask) doc.loadingTask.destroy(); } catch (e) { /* ignore */ }
      var lines = [].concat.apply([], pages.map(function (p) { return p.lines; }));
      var ocrPages = pages.filter(function (p) { return p.method === 'ocr'; });
      var conf = ocrPages.length ? Math.round(C.sum(ocrPages, function (p) { return p.confidence; }) / ocrPages.length) : null;
      return { text: pages.map(function (p) { return p.lines.map(function (l) { return l.text; }).join('\n'); }).join('\n\n'), confidence: conf, lines: lines, pages: pages,
        note: total > n ? 'Only the first ' + n + ' of ' + total + ' pages were read. Split long PDFs into smaller files.' : '' };
    });
  }
  function srcBadges(o) {
    if (!o.pages) return badge('From document (OCR)', 'info');
    var t = o.pages.filter(function (p) { return p.method === 'text'; }).length, k = o.pages.length - t;
    return (t ? badge('From PDF text: ' + plural(t, 'page'), 'info') + ' ' : '') + (k ? badge('From scanned page (OCR): ' + plural(k, 'page'), 'info') : '');
  }

  /* ---------- Stage 4: Excel and CSV ---------- */
  function sheetScore(rows) { var best = 0; for (var i = 0; i < Math.min(25, rows.length); i++) { var n = 0, seen = {}; rows[i].forEach(function (c) { var h = IM.normHeader(c); if (!h || seen[h]) return; seen[h] = 1; IM.IMPORT_FIELDS.forEach(function (f) { if (f.syn.indexOf(h) >= 0 || IM.normHeader(f.key) === h) n++; }); }); best = Math.max(best, n); } return best; }
  function readSheet(item, restore) {
    item.sheet = { status: 'running' }; if (!restore) render();
    var job = item.kind === 'excel' ? item.file.arrayBuffer().then(function (buf) { return C.XLSX.read(buf); })
      : item.file.arrayBuffer().then(function (buf) {
        var d = IM.decodeBuffer(buf);
        return { sheets: [{ name: 'CSV file', hidden: false, rows: C.parseCSV(d.text, IM.detectDelimiter(d.text)), encoding: d.encoding, note: d.note }] };
      });
    job.then(function (wb) {
      var sheets = wb.sheets.map(function (sh) { while (sh.rows.length && sh.rows[sh.rows.length - 1].every(function (c) { return !String(c).trim(); })) sh.rows.pop(); sh.score = sheetScore(sh.rows); return sh; });
      if (!sheets.length || sheets.every(function (sh) { return !sh.rows.length; })) throw new Error('The file has no data in any worksheet.');
      var sel = 0; sheets.forEach(function (sh, i) { if (!sh.hidden && (sh.score > sheets[sel].score || sheets[sel].hidden)) sel = i; });
      item.sheet = { status: 'done', sheets: sheets, sel: -1, readAt: new Date().toISOString() };
      if (restore && sheets[restore.sel]) sel = restore.sel;
      selectSheet(item, sel);
      if (restore) { if (restore.mapping && item.sheet.mapping) { item.sheet.mapping = restore.mapping; sheetCheck(item); } return; }
      toast('"' + item.name + '" read: ' + (sheets.length > 1 ? sheets.length + ' worksheets found, "' + sheets[sel].name + '" selected.' : plural(sheets[0].rows.length, 'row') + '.'), 'info');
    }).catch(function (e) {
      item.sheet = { status: 'error', error: (e && e.message) || String(e) };
      if (!restore) toast('Could not read "' + item.name + '": ' + item.sheet.error, 'error');
    }).then(function () { if (ui.route === 'documents') render(); });
  }
  function selectSheet(item, i) {
    var S = item.sheet, sh = S.sheets[i];
    S.sel = i;
    var prep = sh.rows.length ? IM.prepareRows(sh.rows) : { error: 'This worksheet is empty.' };
    S.prep = prep.error ? null : prep; S.error = prep.error || '';
    S.mapping = prep.error ? null : JSON.parse(JSON.stringify(prep.mapping));
    sheetCheck(item);
  }
  function sheetStatus(x) {
    var S = x.sheet; if (!S) return null;
    if (S.status === 'running') return '<span class="muted">Reading…</span>';
    if (S.status === 'error') return '<span class="text-red">Reading failed: ' + esc(S.error) + '</span>';
    var sh = S.sheets[S.sel];
    var K = S.check;
    var chk = K ? '<br>' + badge(K.label, K.type === 'ageing_report' ? 'info' : 'neutral') + ' <span class="small">' + K.summary.sourceRecords + ' records · ' + K.summary.valid + ' valid' + (K.summary.invalid ? ' · <span class="text-red">' + K.summary.invalid + ' with problems</span>' : '') + (K.summary.excludedRule ? ' · ' + K.summary.excludedRule + ' credit notes/paid/void' : '') + (K.missingRequired.length ? ' · <span class="text-red">missing columns: ' + esc(K.missingRequired.map(function (k) { return IM.FIELD[k].label; }).join(', ')) + '</span>' : '') + '</span>' : '';
    return badge('From spreadsheet / ageing report', 'info') + ' <span class="muted small">' + (S.sheets.length > 1 ? 'Worksheet "' + esc(sh.name) + '" of ' + S.sheets.length + ' · ' : '') +
      (S.prep ? plural(S.prep.rows.length - S.prep.headerIdx - 1, 'data row') + ' · column names on row ' + (S.prep.headerIdx + 1) + ' · ' + IM.REQUIRED.filter(function (k) { return S.mapping[k] >= 0; }).length + ' of ' + IM.REQUIRED.length + ' required columns matched' : '<span class="text-red">' + esc(S.error) + '</span>') + '</span>' + chk;
  }
  function sheetChecksHtml(K) {
    if (!K) return '';
    var Sm = K.summary;
    return '<h3>Checks: ' + esc(K.label) + '</h3><p class="small">' + Sm.sourceRecords + ' records · <strong>' + Sm.valid + ' valid</strong> · ' + Sm.invalid + ' with problems · ' + Sm.duplicates + ' possible duplicates · ' + Sm.excludedRule + ' credit notes, paid, void or supplier bills · ' + Sm.customers + ' customers</p>' +
      '<p class="small">Total outstanding in this sheet: <strong>' + esc(K.recon.map(function (l) { return l.currency + ' ' + l.source.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }).join(' · ')) + '</strong> (each currency kept separate)</p>' +
      (K.missingRequired.length ? '<div class="callout callout-alert">' + icon('warn') + '<span>Required columns not found: ' + esc(K.missingRequired.map(function (k) { return IM.FIELD[k].label; }).join(', ')) + '. Choose them above.</span></div>' : '') +
      (K.errors.length ? '<div class="table-wrap"><table class="table table-imp"><thead><tr><th class="num">Row</th><th>Invoice</th><th>Problem</th><th>Suggested correction</th></tr></thead><tbody>' + K.errors.slice(0, 20).map(function (er) { return '<tr><td class="num">' + esc(er.row) + '</td><td>' + esc(er.number) + '</td><td class="wrap">' + esc(er.reason) + '</td><td class="wrap">' + esc(er.fix) + '</td></tr>'; }).join('') + '</tbody></table></div>' + (K.errorCount > 20 ? '<p class="muted small">Showing 20 of ' + K.errorCount + ' problems. The Data Import wizard lists them all.</p>' : '') : '<p class="imp-ok">' + icon('check', 'ic-inline') + 'No row problems found.</p>') +
      '<p class="muted small">Duplicate handling against invoices already in the app, and the final reconciliation, happen in the Data Import wizard before anything is saved.</p>';
  }
  function openSheet(id) {
    var x = findDoc(id); if (!x || !x.sheet || x.sheet.status !== 'done') return;
    var S = x.sheet, sh = S.sheets[S.sel], P = S.prep;
    var sheetSel = S.sheets.length > 1 ? field('Worksheet', '<select id="doc-sheet" data-doc-sheet="' + x.id + '">' + options(S.sheets.map(function (w, i) { return [String(i), w.name + (w.hidden ? ' (hidden)' : '') + ' – ' + plural(w.rows.length, 'row')]; }), String(S.sel)) + '</select>', 'The worksheet that looks most like an invoice list was chosen automatically.', 'doc-sheet') : '';
    var notes = [];
    if (sh.truncated) notes.push('Only the first 20,000 rows of this worksheet were read.');
    if (sh.formulasNoValue) notes.push(plural(sh.formulasNoValue, 'formula cell') + ' had no saved result and are shown as empty. Open the file in Excel, save it, and add it again.');
    if (sh.merged) notes.push('This worksheet has ' + plural(sh.merged, 'merged cell area') + '. Merged cells show their value only in the first cell; please check the preview.');
    if (sh.note) notes.push(sh.note);
    var body = '<p>' + badge('From spreadsheet / ageing report', 'info') + ' <span class="muted small">Values are copied exactly as stored in the file (not OCR). Nothing is imported from this screen.</span></p>' + sheetSel +
      notes.map(function (n) { return '<div class="callout callout-attention">' + icon('info') + '<span>' + esc(n) + '</span></div>'; }).join('');
    if (!P) body += '<div class="callout callout-alert">' + icon('warn') + '<span>' + esc(S.error) + '</span></div>';
    else {
      P.notices.forEach(function (n) { body += '<div class="callout' + (/^Warning/.test(n) ? ' callout-attention' : '') + '">' + icon('info') + '<span>' + esc(n) + '</span></div>'; });
      var colOpts = [['-1', '— Not in this sheet —']].concat(P.headers.map(function (h, i) { return [String(i), h]; }));
      var data = IM.dataRowsOf(P);
      var sample = function (c) { var out = []; for (var i = 0; i < data.length && out.length < 2; i++) { var v = IM.cell(data[i].cells, c); if (v && out.indexOf(v) < 0) out.push(v); } return out.map(function (v) { return '<span class="imp-sample">' + esc(v) + '</span>'; }).join(''); };
      body += '<h3>Columns matched automatically</h3><div class="table-wrap"><table class="table table-imp table-map"><thead><tr><th>Field</th><th>Column in this sheet</th><th>Examples</th></tr></thead><tbody>' +
        IM.IMPORT_FIELDS.map(function (f) {
          var c = S.mapping[f.key];
          return '<tr><td class="wrap"><strong>' + esc(f.label) + '</strong> ' + (f.req ? badge('Required', 'info') : '') + '</td><td><select data-doc-map="' + f.key + '" data-doc-id="' + x.id + '" aria-label="Column for ' + esc(f.label) + '">' + options(colOpts, String(c)) + '</select>' + (c < 0 && f.req ? '<span class="sub text-red">Not found' + (f.key === 'currency' ? ': a default currency is chosen when importing' : '') + '</span>' : '') + '</td><td class="wrap">' + (c >= 0 ? sample(c) : '<span class="muted">—</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      var keys = ['customer_name', 'invoice_number', 'invoice_date', 'due_date', 'currency', 'outstanding_amount', 'original_invoice_amount'];
      body += '<h3>Preview: first ' + Math.min(10, data.length) + ' rows' + (P.reportDate ? ' · report date ' + fmtDate(P.reportDate) : '') + '</h3><div class="table-wrap"><table class="table table-imp"><thead><tr><th class="num">Row</th>' + keys.map(function (k) { return '<th>' + esc(IM.FIELD[k].label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        data.filter(function (r) { return r.cells.some(function (c) { return String(c).trim(); }); }).slice(0, 10).map(function (r) { return '<tr><td class="num">' + r.line + '</td>' + keys.map(function (k) { var v = S.mapping[k] >= 0 ? IM.cell(r.cells, S.mapping[k]) : ''; return '<td>' + (v ? esc(v) : '<span class="muted">—</span>') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
        sheetChecksHtml(S.check);
    }
    openModal(x.name + (S.sheets.length > 1 ? ' · ' + sh.name : ''), body, btn('Close', 'close-modal') + btn('Check and import in Data Import', 'doc-to-import', { id: x.id, kind: 'primary', icon: 'arrow', disabled: !P }), 'modal-lg');
  }

  /* ---------- Stage 5: classification, extraction, missing fields, validation ---------- */
  function runExtraction(item) {
    try { item.ex = C.DocX.analyseDocument(item.ocr.lines, state.settings, { dateOrder: 'DMY' }); }
    catch (e) { item.ex = { error: (e && e.message) || String(e) }; }
  }
  function sheetCheck(item) {
    var S = item.sheet; if (!S || !S.prep) { if (S) S.check = null; return; }
    var a = IM.analyse({ file: S.prep, mapping: S.mapping, source: 'excel', defaultCurrency: 'HKD', dateOrder: IM.detectDateOrder(IM.dateValues(S.prep, S.mapping)).order, reportDate: S.prep.reportDate, fxRates: IM.FX_DEFAULT, skip: {}, dupChoice: 'skip', state: state });
    var hasOut = S.mapping.outstanding_amount >= 0;
    S.check = { type: hasOut ? 'ageing_report' : 'invoice_list', label: hasOut ? 'Aged receivables / ageing report' : 'Invoice list without balances', summary: a.summary, errors: a.errors.slice(0, 50), errorCount: a.errors.length, recon: a.reconciliation.lines,
      records: a.records.map(function (r) { return { line: r.firstLine, number: r.number, customer: r.customer, currency: r.currency, invoiceDate: r.invoiceDate, dueDate: r.dueDate, original: r.original, originalFromFile: S.mapping.original_invoice_amount >= 0, outstanding: r.outstanding, kind: r.kind || '', errors: r.errors.slice() }; }),
      missingRequired: IM.REQUIRED.filter(function (k) { return S.mapping[k] < 0 && !(k === 'currency') && !(k === 'outstanding_amount' && S.mapping.original_invoice_amount >= 0 && S.mapping.amount_paid >= 0); }) };
  }
  var FIELD_STATUS = { found: ['Found', 'positive'], missing: ['Not found', 'alert'], conflict: ['Different values', 'attention'], calculated: ['Calculated', 'attention'], invalid: ['Invalid', 'alert'] };
  function fieldSource(v) {
    if (!v || v.status === 'missing') return '<span class="muted">Not on the document</span>';
    if (v.src === 'calculated') return 'Calculated by the app';
    if (v.src === 'pdftext') return 'PDF text' + (v.page ? ', page ' + v.page : '');
    if (v.src === 'ocr') return 'OCR' + (v.page ? ', page ' + v.page : '') + (v.conf != null ? ' · <span class="' + (v.conf < 70 ? 'text-amber' : '') + '">' + v.conf + '% confidence</span>' : '');
    return esc(v.src || '');
  }
  function fmtField(k, v) {
    if (!v || v.value === '' || v.value == null) return '<span class="muted">—</span>';
    if (/_date$/.test(k)) return esc(fmtDate(v.value));
    if (typeof v.value === 'number') return esc(v.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    return esc(String(v.value));
  }
  function issueList(issues) {
    if (!issues.length) return '<p class="imp-ok">' + icon('check', 'ic-inline') + 'No problems found.</p>';
    return '<ul class="doc-issues">' + issues.map(function (i) { return '<li class="doc-issue-' + i.level + '">' + icon(i.level === 'info' ? 'info' : 'warn', 'ic-inline') + '<span><strong>' + ({ error: 'Must fix', warning: 'Check', info: 'Note' })[i.level] + ':</strong> ' + esc(i.msg) + '</span></li>'; }).join('') + '</ul>';
  }
  function exStatus(x) {
    var e = x.ex; if (!e) return '';
    if (e.error) return '<br><span class="text-red small">Could not check details: ' + esc(e.error) + '</span>';
    var errs = e.issues.filter(function (i) { return i.level === 'error'; }).length, warns = e.issues.filter(function (i) { return i.level === 'warning'; }).length;
    return '<br>' + (x.ver ? verStatusBadge(x) + ' ' : '') + badge(e.typeLabel, e.type === 'invoice' ? 'info' : 'neutral') + ' <span class="small">' + e.requiredFound + ' of ' + e.requiredTotal + ' required details found' + (errs ? ' · <span class="text-red">' + plural(errs, 'problem') + ' to fix</span>' : '') + (warns ? ' · <span class="text-amber">' + plural(warns, 'item') + ' to check</span>' : '') + '</span>';
  }
  function openDetails(id) {
    var x = findDoc(id); if (!x || !x.ex || x.ex.error) return;
    var e = x.ex;
    var rows = C.DocX.FIELDS.map(function (f) {
      var v = e.fields[f.key], st = FIELD_STATUS[v.status] || ['', 'neutral'];
      return '<tr><td class="wrap"><strong>' + esc(f.label) + '</strong> ' + (f.req ? badge('Required', 'info') : '') + '</td><td class="wrap">' + fmtField(f.key, v) + (v.alternatives && v.alternatives.length ? '<span class="sub">Also found: ' + esc(v.alternatives.join(', ')) + '</span>' : '') + (v.raw && v.raw !== String(v.value) ? '<span class="sub">As written: "' + esc(v.raw) + '"</span>' : '') + '</td><td class="wrap">' + fieldSource(v) + '</td><td>' + badge(st[0], st[1]) + '</td></tr>';
    }).join('');
    var body = '<p>' + badge('Not checked by a person', 'attention') + ' <span class="muted small">Picked out automatically by fixed rules from the ' + (x.ocr.pages && x.ocr.pages.every(function (p) { return p.method === 'text'; }) ? 'PDF text' : 'text read') + '. Nothing is filled in by guesswork: anything not on the document stays empty.</span></p>' +
      '<h3>Document type: ' + esc(e.typeLabel) + '</h3><p class="muted small">' + esc(e.typeReasons.join('. ') || 'No clear title found.') + '</p>' +
      '<h3>Details found</h3><div class="table-wrap"><table class="table table-imp"><thead><tr><th>Detail</th><th>Value</th><th>Where it came from</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (e.itemsCheck ? '<p class="small">' + (e.itemsCheck.matches ? '<span class="imp-ok">' + icon('check', 'ic-inline') + plural(e.itemsCheck.count, 'line amount') + ' add up to the total.</span>' : '<span class="text-amber">' + plural(e.itemsCheck.count, 'line amount') + ' add up to ' + e.itemsCheck.sum.toFixed(2) + ', which is not the total.</span>') + '</p>' : '') +
      '<h3>Checks</h3>' + issueList(e.issues) +
      '<p class="muted small">Check and correct these details beside the original document with <strong>Check details</strong>. Nothing is imported or approved from here.</p>';
    openModal('Details · ' + x.name, body, btn('View text', 'doc-text', { id: x.id }) + btn('Close', 'close-modal') + btn('Check details beside the document', 'doc-verify', { id: x.id, kind: 'primary', icon: 'arrow' }), 'modal-lg');
  }

  function confTone(c) { return c >= 85 ? 'positive' : c >= 60 ? 'attention' : 'alert'; }
  function ocrStatus(x) {
    var o = x.ocr;
    if (!o) return null;
    if (o.status === 'queued' || o.status === 'running') return '<div class="doc-prog" id="prog-' + x.id + '"><div class="doc-bar"><span style="width:' + Math.round((o.progress || 0) * 100) + '%"></span></div><span class="doc-prog-t small muted">' + esc(o.statusText || 'Working…') + '</span></div>';
    if (o.status === 'error') return '<span class="text-red">Reading failed: ' + esc(o.error) + '</span>';
    return (o.pages ? srcBadges(o) : badge('Text read (OCR)', 'info')) + ' ' + (o.confidence != null ? badge(o.confidence + '% OCR confidence', confTone(o.confidence)) : '') + ' <span class="muted small">' + plural(o.lines.length, 'line') + ' · not yet checked by a person</span>' + (o.note ? '<br><span class="text-amber small">' + esc(o.note) + '</span>' : '');
  }

  function pageDocuments() {
    if (docs.verifyId) { var vx = findDoc(docs.verifyId); if (vx && vx.ver) return pageVerify(vx); docs.verifyId = ''; }
    var n = docs.files.length, ok = docs.files.filter(function (x) { return x.kind !== 'unsupported'; }).length;
    var counts = {}; docs.files.forEach(function (x) { counts[x.kind] = (counts[x.kind] || 0) + 1; });
    var stage = '<div class="callout">' + icon('info') + '<span><strong>How it works.</strong> Add documents and read them: photos and scans with OCR, PDFs (text directly, scanned pages with OCR), and Excel or CSV ageing reports. The app recognises the document type and picks out the details; then use <strong>Check details</strong> to compare them with the original, correct them and approve. Add an ageing report as well and the <strong>Matching and duplicates</strong> section below compares them. Approved invoices with a known balance can then be imported under <strong>Import approved invoices</strong>. Documents, checks and decisions are saved in this browser, so they are still here after a refresh.</span></div>';
    var drop = '<div class="imp-drop" id="doc-drop" tabindex="0" role="button" aria-label="Drop documents here, or press Enter to browse" data-action="doc-browse">' + icon('folder', 'imp-drop-ic') +
      '<p class="imp-drop-t">Drag and drop invoices or ageing reports here</p><p class="muted small">or</p>' + btn('Browse files', 'doc-browse', { kind: 'primary' }) +
      '<p class="hint">You can add several files at once. Up to 20 MB each.</p></div>' +
      '<input type="file" id="doc-file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf,.xlsx,.xlsm,.csv,image/jpeg,image/png,image/webp,application/pdf,text/csv" class="sr-only" tabindex="-1" aria-hidden="true">' +
      '<div class="doc-types">' +
      '<div>' + icon('image') + '<p><strong>Photos and scans</strong><br><span class="muted small">JPG, JPEG, PNG, WEBP</span></p></div>' +
      '<div>' + icon('invoices') + '<p><strong>PDF</strong><br><span class="muted small">Text PDFs and scanned PDFs</span></p></div>' +
      '<div>' + icon('sheet') + '<p><strong>Excel</strong><br><span class="muted small">.xlsx workbooks (not old .xls)</span></p></div>' +
      '<div>' + icon('sheet') + '<p><strong>CSV</strong><br><span class="muted small">Ageing reports, invoice lists</span></p></div></div>';
    var privacy = '<div class="callout callout-attention">' + icon('warn') + '<span><strong>Your documents stay on this computer.</strong> They are opened inside this browser only and are never uploaded or sent to any outside service or AI. ' + DATA_WARNING.replace('<strong>Data protection:</strong> ', '') + '</span></div>' +
      (ocrAvailable() ? '' : '<div class="callout callout-attention">' + icon('info') + '<span><strong>Reading text from images and PDFs is switched off here</strong> because the app was opened by double-clicking the file, and browsers block the OCR engine and PDF reader in that case. Adding and previewing documents still works. To read documents, open the app from its web address, for example your GitHub Pages link.</span></div>');
    var notice = docs.notice ? '<div class="callout callout-attention" role="status">' + icon('info') + '<span>' + esc(docs.notice) + '</span></div>' : '';
    var listBody;
    if (!n) listBody = empty('No documents added yet', 'Add invoice photos, PDFs, Excel workbooks or CSV ageing reports above. Nothing leaves your computer.', '', 'folder');
    if (!n) listBody += docStorageNote();
    else {
      var imgs = docs.files.filter(function (x) { return x.kind === 'image' || x.kind === 'pdf'; });
      var unread = imgs.filter(function (x) { return !x.ocr || x.ocr.status === 'error'; });
      listBody = '<div class="filters doc-ocr-bar"><label class="inline-field" for="doc-lang">OCR language <select id="doc-lang" data-doc="lang"' + (OCR.busy ? ' disabled' : '') + '>' + options(OCR_LANGS, OCR.langChoice) + '</select></label>' +
        btn('Read all images and PDFs (' + unread.length + ')', 'doc-read-all', { kind: 'primary', icon: 'image', disabled: !ocrAvailable() || !unread.length, title: !ocrAvailable() ? 'Open the app from its web address to use OCR' : unread.length ? '' : 'No unread images' }) + '</div>' +
        '<p class="table-summary"><strong>' + n + '</strong> ' + (n === 1 ? 'file' : 'files') + ' · ' + ok + ' supported' + (n - ok ? ' · <span class="text-red">' + (n - ok) + ' not supported</span>' : '') +
        ['image', 'pdf', 'excel', 'csv'].filter(function (k) { return counts[k]; }).map(function (k) { return ' · ' + counts[k] + ' ' + DOC_KINDS[k].label; }).join('') + '</p>' +
        '<div class="table-wrap"><table class="table table-imp table-docs"><thead><tr><th>Preview</th><th>File name</th><th>Type</th><th class="num">Size</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
        docs.files.map(function (x) {
          var K = DOC_KINDS[x.kind];
          var thumb = x.kind === 'image' && x.url ? '<img class="doc-thumb" src="' + x.url + '" alt="Preview of ' + esc(x.name) + '">' : '<span class="doc-thumb doc-thumb-ic">' + icon(K.icon) + '</span>';
          var status = x.kind === 'unsupported' ? '<span class="text-red">' + esc(x.reason) + '</span>' : sheetStatus(x) || (ocrStatus(x) ? ocrStatus(x) + exStatus(x) : '') || (badge('Added', 'positive') + ' <span class="muted small">' + esc(x.kind === 'image' ? (ocrAvailable() ? 'Ready to read.' : 'OCR needs the web address.') : x.kind === 'pdf' ? (ocrAvailable() ? 'Ready to read. Text PDFs are read directly; scanned pages use OCR.' : 'PDF reading needs the web address.') : 'Ready to read.') + '</span>');
          var running = x.ocr && (x.ocr.status === 'running' || x.ocr.status === 'queued');
          var isSheet = x.kind === 'excel' || x.kind === 'csv';
          var canRead = isSheet ? !(x.sheet && x.sheet.status === 'running') : (x.kind === 'image' || x.kind === 'pdf') && ocrAvailable() && !running;
          var canView = x.kind !== 'unsupported' && x.kind !== 'excel';
          return '<tr><td>' + thumb + '</td><td class="wrap"><strong>' + esc(x.name) + '</strong></td><td>' + badge(K.label, x.kind === 'unsupported' ? 'alert' : 'info') + '</td><td class="num">' + fmtSize(x.size) + '</td><td class="wrap">' + status + '</td><td><div class="actions">' +
            btn('View', 'doc-view', { id: x.id, small: true, disabled: !canView, title: canView ? '' : x.kind === 'excel' ? 'Click Read document, then Open, to see the worksheet' : 'This file cannot be opened' }) +
            (x.ex && !x.ex.error ? btn(x.ver && x.ver.status !== 'draft' ? 'Open check' : 'Check details', 'doc-verify', { id: x.id, small: true, kind: 'primary' }) + btn('Details', 'doc-details', { id: x.id, small: true }) : '') +
            (x.ocr && x.ocr.status === 'done' ? btn('View text', 'doc-text', { id: x.id, small: true }) : '') +
            (x.sheet && x.sheet.status === 'done' ? btn('Open', 'doc-sheet-open', { id: x.id, small: true, kind: 'primary' }) : '') +
            btn((x.ocr && x.ocr.status === 'done') || (x.sheet && x.sheet.status === 'done') ? 'Read again' : 'Read document', 'doc-read', { id: x.id, small: true, disabled: !canRead, title: canRead ? '' : x.kind === 'unsupported' ? 'This file type is not supported' : running ? 'Reading…' : 'Open the app from its web address to use OCR' }) +
            btn('Remove', 'doc-remove', { id: x.id, small: true, kind: 'ghost' }) + '</div></td></tr>';
        }).join('') + '</tbody></table></div>' +
        docStorageNote() +
        '<div class="btn-row">' + btn('Remove all', 'doc-clear', { kind: 'danger-ghost' }) + '</div>';
    }
    return pageHeader('Document Centre', 'Add invoice documents and ageing reports from your customers or accounting system. Everything is processed inside this browser and never sent anywhere.') +
      stage + card('Add documents', drop + privacy + notice) + card('Your documents', listBody) + matchCard() + docImportCard() + docHistoryCard();
  }

  function findDoc(id) { return docs.files.filter(function (x) { return x.id === id; })[0]; }
  ACTIONS['doc-browse'] = function () { var f = document.getElementById('doc-file'); if (f) { f.value = ''; f.click(); } };
  ACTIONS['doc-remove'] = function (id) { var x = findDoc(id); removeDoc(id); docs.notice = ''; render(); if (x) toast('"' + x.name + '" removed from the list.', 'info'); };
  ACTIONS['doc-clear'] = function () {
    confirmBox('Remove all documents?', 'This removes ' + plural(docs.files.length, 'file') + ' from the list and deletes the copies saved in this browser, with their checks and decisions. Your original files on your computer are not touched. Invoices already imported stay in AR Recovery Desk.', 'Remove all', function () {
      docs.files.slice().forEach(function (x) { removeDoc(x.id); }); docs.notice = ''; closeModal(); render();
    }, true);
  };
  ACTIONS['doc-read'] = function (id) { var x = findDoc(id); if (x && (x.kind === 'excel' || x.kind === 'csv')) readSheet(x); else queueOcr(x); };
  ACTIONS['doc-sheet-open'] = function (id) { openSheet(id); };
  ACTIONS['doc-details'] = function (id) { openDetails(id); };
  ACTIONS['doc-to-import'] = function (id) {
    var x = findDoc(id); if (!x || !x.sheet || !x.sheet.prep) return;
    var S = x.sheet, sh = S.sheets[S.sel], src = imp && imp.source;
    imp = newImp(); imp.source = src || 'excel';
    imp.file = { name: x.name + (S.sheets.length > 1 ? ' [' + sh.name + ']' : ''), size: x.size, buf: null, sheet: x.kind === 'excel' ? sh.name : '' };
    imp.decoded = { encoding: x.kind === 'excel' ? 'Excel worksheet' : (sh.encoding || 'utf-8'), note: sh.note || '' };
    imp.prep = S.prep; imp.mapping = JSON.parse(JSON.stringify(S.mapping)); imp.mapAuto = JSON.parse(JSON.stringify(S.prep.mapping));
    imp.reportDate = S.prep.reportDate || '';
    imp.dateInfo = IM.detectDateOrder(IM.dateValues(S.prep, imp.mapping)); imp.dateOrder = imp.dateInfo.order;
    imp.step = 3; closeModal();
    location.hash = '#import';
  };
  ACTIONS['doc-read-all'] = function () { docs.files.forEach(function (x) { if ((x.kind === 'image' || x.kind === 'pdf') && (!x.ocr || x.ocr.status === 'error')) queueOcr(x); }); };
  ACTIONS['doc-copy-text'] = function (id) { var x = findDoc(id); if (x && x.ocr) copyText(x.ocr.text); };
  ACTIONS['doc-text'] = function (id) {
    var x = findDoc(id); if (!x || !x.ocr || x.ocr.status !== 'done') return;
    var o = x.ocr, low = o.lines.filter(function (l) { return l.conf != null && l.conf < 60; }).length;
    if (o.pages) {
      var pg = '<div class="doc-pages">' + o.pages.map(function (p) {
        return '<section class="doc-page"><h3>Page ' + p.n + ' ' + (p.method === 'text' ? badge('From PDF text', 'info') : badge('From scanned page (OCR) · ' + p.confidence + '%', confTone(p.confidence))) + '</h3><div class="doc-verify"><div class="doc-verify-img"><img src="' + p.url + '" alt="Page ' + p.n + ' of ' + esc(x.name) + '"></div><div class="doc-verify-text">' +
          (p.lines.length ? '<ol class="ocr-lines">' + p.lines.map(function (l) { return '<li class="' + (l.conf != null && l.conf < 60 ? 'ocr-low' : '') + '"><span class="ocr-l">' + esc(l.text) + '</span>' + (l.conf != null ? '<span class="ocr-c">' + l.conf + '%</span>' : '') + '</li>'; }).join('') + '</ol>' : '<p class="muted">No text found on this page.</p>') + '</div></div></section>';
      }).join('') + '</div>';
      openModal('Text read from ' + x.name, '<p>' + srcBadges(o) + ' ' + badge('Not checked by a person', 'attention') + '</p><p class="muted small">"From PDF text" means the characters stored inside the PDF were copied exactly. "From scanned page (OCR)" means the page is a picture and its text was recognised by OCR, which can make mistakes' + (low ? '; <strong class="text-amber">' + plural(low, 'line') + ' below 60% confidence are highlighted</strong>' : '') + '. Read on this computer in ' + (o.ms / 1000).toFixed(1) + ' s.' + (o.note ? ' <strong class="text-amber">' + esc(o.note) + '</strong>' : '') + '</p>' + pg +
        '<p class="muted small">Nothing read here is used or approved automatically: picking out invoice details and checking them against the original happens in Stages 5 and 6.</p>', btn('Copy text', 'doc-copy-text', { id: x.id, icon: 'copy' }) + btn('Close', 'close-modal', { kind: 'primary' }), 'modal-lg');
      return;
    }
    var body = '<div class="doc-verify"><div class="doc-verify-img">' + (x.url ? '<img src="' + x.url + '" alt="Original document: ' + esc(x.name) + '">' : '') + '</div><div class="doc-verify-text">' +
      '<p>' + srcBadges(o) + ' ' + badge('Not checked by a person', 'attention') + ' ' + badge(o.confidence + '% average confidence', confTone(o.confidence)) + '</p>' +
      '<p class="muted small">Read on this computer in ' + (o.ms / 1000).toFixed(1) + ' s · language: ' + esc((OCR_LANGS.filter(function (l) { return l[0] === o.lang; })[0] || ['', o.lang])[1]) + (low ? ' · <strong class="text-amber">' + plural(low, 'line') + ' below 60% confidence are highlighted</strong>' : '') + '</p>' +
      (o.lines.length ? '<ol class="ocr-lines">' + o.lines.map(function (l) { return '<li class="' + (l.conf < 60 ? 'ocr-low' : '') + '"><span class="ocr-l">' + esc(l.text) + '</span><span class="ocr-c">' + l.conf + '%</span></li>'; }).join('') + '</ol>' : '<p class="muted">No text was found in this image. Try a sharper, straighter photo with good light.</p>') +
      '<p class="muted small">This is raw text only. Nothing read by OCR is used or approved automatically: picking out invoice details and checking them against the original happens in Stages 5 and 6.</p></div></div>';
    openModal('Text read from ' + x.name, body, btn('Copy text', 'doc-copy-text', { id: x.id, icon: 'copy' }) + btn('Close', 'close-modal', { kind: 'primary' }), 'modal-lg');
  };
  ACTIONS['doc-view'] = function (id) {
    var x = findDoc(id); if (!x) return;
    var foot = btn('Close', 'close-modal', { kind: 'primary' });
    if (x.kind === 'image') { openModal(x.name, '<div class="doc-preview"><img src="' + x.url + '" alt="' + esc(x.name) + '"></div>', foot, 'modal-lg'); return; }
    if (x.kind === 'pdf') { openModal(x.name, '<div class="doc-preview"><iframe src="' + x.url + '" title="' + esc(x.name) + '"></iframe></div><p class="muted small">Shown with your browser\'s own PDF viewer. If it stays blank, your browser does not show PDFs inside pages; the file can still be read in Stage 3.</p>', foot, 'modal-lg'); return; }
    if (x.kind === 'csv') {
      var rd = new FileReader();
      rd.onload = function () {
        var t = IM.decodeBuffer(rd.result).text.split(/\r?\n/).slice(0, 25).join('\n');
        openModal(x.name, '<p class="muted small">First 25 lines, exactly as in the file:</p><pre class="doc-text">' + esc(t) + '</pre>', foot, 'modal-lg');
      };
      rd.readAsArrayBuffer(x.file.slice(0, 200000));
    }
  };
  document.addEventListener('change', function (e) {
    if (ui.route === 'documents' && e.target && e.target.getAttribute && e.target.getAttribute('data-doc') === 'lang') { OCR.langChoice = e.target.value; render(); return; }
    var dsh = e.target && e.target.getAttribute && e.target.getAttribute('data-doc-sheet');
    if (dsh) { var xs = findDoc(dsh); if (xs) { selectSheet(xs, Number(e.target.value)); render(); openSheet(dsh); } return; }
    var dmap = e.target && e.target.getAttribute && e.target.getAttribute('data-doc-map');
    if (dmap) { var xm = findDoc(e.target.getAttribute('data-doc-id')); if (xm && xm.sheet && xm.sheet.mapping) { xm.sheet.mapping[dmap] = Number(e.target.value); sheetCheck(xm); render(); openSheet(xm.id); } return; }
    if (ui.route === 'documents' && e.target && e.target.id === 'doc-file' && e.target.files) addDocFiles(e.target.files);
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.id === 'doc-drop') { e.preventDefault(); ACTIONS['doc-browse'](); }
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (ui.route !== 'documents') return;
      e.preventDefault();
      var z = document.getElementById('doc-drop');
      if (z) z.classList.toggle('drag', !!(e.target.closest && e.target.closest('#doc-drop')));
    });
  });
  document.addEventListener('drop', function (e) {
    if (ui.route !== 'documents') return;
    e.preventDefault();
    var z = document.getElementById('doc-drop'); if (z) z.classList.remove('drag');
    if (!(e.target.closest && e.target.closest('#doc-drop'))) { toast('Drop the files on the dashed box to add them.', 'info'); return; }
    if (e.dataTransfer && e.dataTransfer.files) addDocFiles(e.dataTransfer.files);
  });

  PAGES['documents'] = pageDocuments;

  /* =========================================================
   * DOCUMENT CENTRE — Stage 6: human verification screen
   * The original document is shown beside the details. A person must
   * check every required detail; nothing read by OCR is approved automatically.
   * ======================================================= */
  var DX = C.DocX;
  var AMOUNT_KEYS = ['original_amount', 'outstanding_amount', 'amount_paid'];
  var SRC_LABEL = { ocr: 'OCR', pdftext: 'PDF text', calculated: 'Calculated by the app', person: 'Entered by you', none: 'Not on the document' };

  function startVerification(x) {
    if (x.ver) return x.ver;
    var e = x.ex, values = {}, sources = {}, meta = {};
    DX.FIELDS.forEach(function (f) {
      var v = e.fields[f.key] || { value: '', status: 'missing' };
      values[f.key] = v.status === 'invalid' ? '' : v.value;
      sources[f.key] = v.status === 'missing' || v.status === 'invalid' ? 'none' : v.src === 'calculated' ? 'calculated' : v.src || 'ocr';
      meta[f.key] = { raw: v.raw || '', line: v.line || '', page: v.page || null, conf: v.conf != null ? v.conf : null, status: v.status, alternatives: v.alternatives || [] };
    });
    x.ver = { type: e.type, values: values, original: JSON.parse(JSON.stringify(values)), sources: sources, meta: meta, checked: {}, edits: [], status: 'draft', page: 1, zoom: 'fit' };
    return x.ver;
  }
  function verIssues(x) { return DX.validateValues(x.ver.type, x.ver.values); }
  function uncheckedRequired(x) { return DX.FIELDS.filter(function (f) { return f.req && !x.ver.checked[f.key]; }); }
  function canApprove(x) { return !verIssues(x).some(function (i) { return i.level === 'error'; }) && !uncheckedRequired(x).length && !(x.ver.values.outstanding_amount !== '' && x.ver.values.outstanding_amount != null && !x.ver.checked.outstanding_amount); }
  function verStatusBadge(x) {
    if (!x.ver) return '';
    if (x.ver.status === 'approved') return badge('Approved by you', 'positive');
    if (x.ver.status === 'rejected') return badge('Rejected by you', 'neutral');
    return badge('Waiting for your check', 'attention');
  }

  function viewerHtml(x) {
    var V = x.ver, pages = x.ocr.pages, src, nav = '';
    if (pages && pages.length) {
      var p = pages[Math.min(V.page, pages.length) - 1]; src = p.url;
      if (pages.length > 1) nav = '<div class="ver-pages">' + btn('Previous page', 'ver-page', { id: x.id, arg: String(V.page - 1), small: true, disabled: V.page <= 1 }) + '<span class="small">Page ' + V.page + ' of ' + pages.length + ' · ' + (p.method === 'text' ? 'PDF text' : 'scanned (OCR)') + '</span>' + btn('Next page', 'ver-page', { id: x.id, arg: String(V.page + 1), small: true, disabled: V.page >= pages.length }) + '</div>';
    } else src = x.url;
    var zoom = '<div class="seg ver-zoom" role="radiogroup" aria-label="Zoom">' + [['fit', 'Fit'], ['100', '100%'], ['150', '150%']].map(function (z) { return '<button type="button" role="radio" aria-checked="' + (V.zoom === z[0]) + '" class="seg-btn' + (V.zoom === z[0] ? ' on' : '') + '" data-action="ver-zoom" data-id="' + x.id + '" data-arg="' + z[0] + '">' + z[1] + '</button>'; }).join('') + '</div>';
    return '<div class="ver-viewer card"><div class="ver-viewer-bar"><strong class="small">Original document</strong>' + zoom + '</div>' + nav +
      '<div class="ver-canvas ver-zoom-' + V.zoom + '">' + (src ? '<img src="' + src + '" alt="Original document ' + esc(x.name) + (pages ? ', page ' + V.page : '') + '">' : '<p class="muted">Preview not available.</p>') + '</div></div>';
  }
  function srcChip(x, k) {
    var s = x.ver.sources[k], m = x.ver.meta[k];
    var txt = SRC_LABEL[s] || s;
    if ((s === 'ocr' || s === 'pdftext') && m.page) txt += ', page ' + m.page;
    if (s === 'ocr' && m.conf != null) txt += ' · ' + m.conf + '%';
    var tone = s === 'person' ? 'info' : s === 'none' ? 'alert' : s === 'calculated' || (s === 'ocr' && m.conf != null && m.conf < 70) ? 'attention' : 'neutral';
    return badge(txt, tone);
  }
  function inputFor(x, f) {
    var v = x.ver.values[f.key], dis = x.ver.status !== 'draft' ? ' disabled' : '', id = 'ver-' + f.key;
    if (/_date$/.test(f.key)) return '<input id="' + id + '" type="date" data-ver="' + f.key + '" value="' + esc(v || '') + '"' + dis + '>';
    if (f.key === 'currency') return '<select id="' + id + '" data-ver="currency"' + dis + '>' + options([['', '— choose —']].concat(Object.keys(IM.FX_DEFAULT).sort().map(function (c) { return [c, c]; })), v || '') + '</select>';
    if (AMOUNT_KEYS.indexOf(f.key) >= 0) return '<input id="' + id + '" type="text" inputmode="decimal" data-ver="' + f.key + '" value="' + (typeof v === 'number' ? v.toFixed(2) : esc(v || '')) + '" placeholder="' + (f.key === 'outstanding_amount' ? 'Leave empty if not on the document' : '') + '"' + dis + '>';
    return '<input id="' + id + '" type="text" data-ver="' + f.key + '" value="' + esc(v || '') + '"' + dis + '>';
  }
  function pageVerify(x) {
    var V = x.ver, issues = verIssues(x), byField = {};
    issues.forEach(function (i) { (byField[i.field] = byField[i.field] || []).push(i); });
    var locked = V.status !== 'draft';
    var typeSel = field('Document type', '<select id="ver-type" data-ver="type"' + (locked ? ' disabled' : '') + '>' + options(Object.keys(DX.DOC_TYPES).map(function (k) { return [k, DX.DOC_TYPES[k]]; }), V.type) + '</select>', 'Detected automatically: ' + esc(x.ex.typeLabel) + '. ' + esc(x.ex.typeReasons.join('. ')) + (byField.type || []).map(function (i) { return '<br><span class="' + (i.level === 'error' ? 'text-red' : 'text-amber') + '">' + esc(i.msg) + '</span>'; }).join(''), 'ver-type');
    var rows = DX.FIELDS.map(function (f) {
      var m = V.meta[f.key], changed = V.sources[f.key] === 'person';
      var help = [];
      if (m.line && !changed) help.push('Found in: "' + esc(m.line.length > 70 ? m.line.slice(0, 69) + '…' : m.line) + '"');
      if (changed) help.push('Changed by you. Read from document: ' + (V.original[f.key] === '' ? 'nothing' : '"' + esc(String(V.original[f.key])) + '"'));
      if (m.status === 'conflict' && m.alternatives.length) help.push('<span class="text-amber">Also found on the document: ' + esc(m.alternatives.join(', ')) + '</span>');
      if (m.status === 'invalid') help.push('<span class="text-red">Written as "' + esc(m.raw) + '", which is not a real date</span>');
      (byField[f.key] || []).forEach(function (i) { help.push('<span class="' + (i.level === 'error' ? 'text-red' : i.level === 'warning' ? 'text-amber' : 'muted') + '">' + esc(i.msg) + '</span>'); });
      var hasVal = V.values[f.key] !== '' && V.values[f.key] != null;
      var chk = '<label class="ver-check"><input type="checkbox" data-ver-check="' + f.key + '"' + (V.checked[f.key] ? ' checked' : '') + (locked || !hasVal ? ' disabled' : '') + '> Checked</label>';
      return '<div class="ver-row' + (f.req && !V.checked[f.key] ? ' ver-todo' : '') + (V.checked[f.key] ? ' ver-done' : '') + '"><div class="ver-row-head"><label for="ver-' + f.key + '"><strong>' + esc(f.label) + '</strong>' + (f.req ? ' <span class="ver-req">Required</span>' : '') + '</label>' + srcChip(x, f.key) + '</div>' +
        '<div class="ver-row-body">' + inputFor(x, f) + chk + '</div>' + (help.length ? '<p class="ver-help small">' + help.join('<br>') + '</p>' : '') + '</div>';
    }).join('');
    var todo = uncheckedRequired(x), errs = issues.filter(function (i) { return i.level === 'error' && !/is empty/.test(i.msg); });
    var summary = locked ? (V.status === 'approved' ? '<div class="callout">' + icon('check') + '<span><strong>Approved by you</strong> on ' + esc(new Date(V.approvedAt).toLocaleString()) + '. These details are now marked "Checked by a person". They are not imported yet: matching and import come in the next stages.</span></div>' : '<div class="callout callout-attention">' + icon('info') + '<span><strong>Rejected by you</strong>' + (V.rejectReason ? ': ' + esc(V.rejectReason) : '') + '. This document will not be used.</span></div>')
      : '<div class="callout' + (todo.length || errs.length ? ' callout-attention' : '') + '">' + icon(todo.length || errs.length ? 'info' : 'check') + '<span>' + (todo.length ? 'Compare each detail with the document on the left, correct it if needed, and tick <strong>Checked</strong>. Still to check: ' + esc(todo.map(function (f) { return f.label; }).join(', ')) + '.' : errs.length ? 'All required details are ticked, but there ' + (errs.length === 1 ? 'is 1 problem' : 'are ' + errs.length + ' problems') + ' to fix.' : 'Everything required has been checked. You can approve these details.') + '</span></div>';
    var actions = locked ? btn('Reopen to edit', 'ver-reopen', { id: x.id, icon: 'refresh' }) :
      btn('Reject document', 'ver-reject', { id: x.id, kind: 'danger-ghost' }) + btn('Approve details', 'ver-approve', { id: x.id, kind: 'primary', icon: 'check', disabled: !canApprove(x), title: canApprove(x) ? '' : 'Tick every required detail and fix the problems first' });
    return pageHeader('Check document', esc(x.name) + ' · Compare the details with the original, correct anything that is wrong, and approve. Nothing is approved automatically.', btn('Back to Document Centre', 'ver-close', { icon: 'arrow' })) +
      '<div class="ver-layout">' + viewerHtml(x) + '<div class="ver-form card"><div class="card-body">' + typeSel +
      '<p class="small ver-legend">' + badge('OCR', 'neutral') + ' read from a picture (can contain mistakes) · ' + badge('PDF text', 'neutral') + ' copied from the PDF · ' + badge('Entered by you', 'info') + ' typed or corrected by you · ' + badge('Not on the document', 'alert') + ' never guessed</p>' +
      summary + rows + '<div class="imp-nav">' + btn('Back', 'ver-close', { kind: 'ghost' }) + '<div class="btn-row ver-actions">' + actions + '</div></div></div></div></div>';
  }

  function verChange(el) {
    var x = findDoc(docs.verifyId); if (!x || !x.ver || x.ver.status !== 'draft') return false;
    var V = x.ver, k = el.getAttribute('data-ver');
    if (k === 'type') { V.type = el.value; render(); return true; }
    if (k) {
      var raw = el.value.trim(), val = raw;
      if (AMOUNT_KEYS.indexOf(k) >= 0) { val = raw === '' ? '' : IM.parseMoney(raw); if (raw !== '' && (val === null || isNaN(val))) val = NaN; }
      var before = V.values[k];
      if (String(before) === String(val)) return true;
      V.values[k] = val;
      V.edits.push({ field: k, from: before, to: val, at: new Date().toISOString() });
      V.sources[k] = String(V.original[k]) === String(val) ? (V.meta[k].status === 'missing' ? 'none' : (x.ex.fields[k].src === 'calculated' ? 'calculated' : x.ex.fields[k].src)) : 'person';
      V.checked[k] = false; // any change must be ticked again by the person
      render(); return true;
    }
    var ck = el.getAttribute('data-ver-check');
    if (ck) { V.checked[ck] = el.checked; render(); return true; }
    return false;
  }
  document.addEventListener('change', function (e) { if (ui.route === 'documents' && docs.verifyId && e.target && e.target.getAttribute) verChange(e.target); });

  ACTIONS['doc-verify'] = function (id) { var x = findDoc(id); if (!x || !x.ex || x.ex.error) return; startVerification(x); docs.verifyId = id; closeModal(); render(); window.scrollTo(0, 0); };
  ACTIONS['ver-close'] = function () { docs.verifyId = ''; render(); window.scrollTo(0, 0); };
  ACTIONS['ver-page'] = function (id, arg) { var x = findDoc(id); if (x && x.ver) { x.ver.page = Math.max(1, Number(arg) || 1); render(); } };
  ACTIONS['ver-zoom'] = function (id, arg) { var x = findDoc(id); if (x && x.ver) { x.ver.zoom = arg; render(); } };
  ACTIONS['ver-approve'] = function (id) {
    var x = findDoc(id); if (!x || !x.ver || !canApprove(x)) return;
    x.ver.status = 'approved'; x.ver.approvedAt = new Date().toISOString();
    if (x.ex) x.ex.verified = true;
    if (x.ocr) x.ocr.verified = true;
    render(); toast('Details approved for "' + x.name + '". They are not imported yet.');
  };
  ACTIONS['ver-reopen'] = function (id) { var x = findDoc(id); if (!x || !x.ver) return; x.ver.status = 'draft'; x.ver.approvedAt = null; x.ver.rejectReason = ''; if (x.ex) x.ex.verified = false; if (x.ocr) x.ocr.verified = false; render(); };
  ACTIONS['ver-reject'] = function (id) {
    var x = findDoc(id); if (!x) return;
    openModal('Reject this document?', field('Reason (optional)', '<input id="ver-reason" type="text" placeholder="For example: duplicate copy, not our invoice, unreadable">', '', 'ver-reason') + '<p class="muted small">The document stays in the list but will not be used. You can reopen it later.</p>',
      btn('Cancel', 'close-modal') + btn('Reject document', 'ver-reject-yes', { id: id, kind: 'danger' }), 'modal-sm');
  };
  ACTIONS['ver-reject-yes'] = function (id) { var x = findDoc(id); if (!x || !x.ver) return; x.ver.rejectReason = val('ver-reason'); x.ver.status = 'rejected'; closeModal(); render(); };
  /* =========================================================
   * DOCUMENT CENTRE — Stage 7: duplicate detection and matching (screens)
   * Shows how each invoice document compares with other documents, ageing
   * report rows and invoices already in the app. Uncertain matches and
   * similar customer names are left for the person to decide.
   * Nothing is imported, merged or overwritten here.
   * ======================================================= */
  var MT = C.Match;
  function fmtAmt(cur, v) { return typeof v === 'number' && !isNaN(v) ? (cur ? cur + ' ' : '') + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''; }
  function docValues(x) {
    if (x.ver) return x.ver.values;
    var o = {}; DX.FIELDS.forEach(function (f) { var v = x.ex.fields[f.key]; o[f.key] = v && v.status !== 'missing' && v.status !== 'invalid' ? v.value : ''; }); return o;
  }
  function docType(x) { return x.ver ? x.ver.type : x.ex.type; }
  function matchInput() {
    var invDocs = docs.files.filter(function (x) { return x.ex && !x.ex.error && docType(x) === 'invoice' && !(x.ver && x.ver.status === 'rejected'); });
    var reports = [];
    docs.files.forEach(function (x) {
      var S = x.sheet; if (!S || S.status !== 'done' || !S.check || !S.check.records) return;
      var sh = S.sheets[S.sel];
      S.check.records.forEach(function (r) { if (r.number) reports.push({ key: x.id + ':' + S.sel + ':' + r.line, docId: x.id, fileName: x.name, sheet: S.sheets.length > 1 ? sh.name : '', line: r.line, number: r.number, customer: r.customer, currency: r.currency, invoiceDate: r.invoiceDate, dueDate: r.dueDate, original: r.original, originalFromFile: r.originalFromFile, outstanding: r.outstanding, kind: r.kind, errors: r.errors }); });
    });
    var invoices = ctx.rows.map(function (r) { return { id: r.id, customerName: r.customer.name, currency: r.currency, amount: r.amountOrig, outstanding: r.isPaid ? 0 : r.outstandingOrig, invoiceDate: r.invoiceDate, dueDate: r.dueDate }; });
    return {
      docs: invDocs.map(function (x) { return { id: x.id, name: x.name, approved: !!(x.ver && x.ver.status === 'approved'), values: docValues(x), src: x.ocr && x.ocr.pages && x.ocr.pages.every(function (p) { return p.method === 'text'; }) ? 'PDF text' : 'OCR', decisions: x.match || {} }; }),
      reports: reports, invoices: invoices, customers: state.customers.map(function (c) { return { id: c.id, name: c.name }; })
    };
  }
  function runMatch() { var inp = matchInput(); var out = MT.run(inp); out.input = inp; docs.lastMatch = out; return out; }
  var REPORT_STATUS = {
    matched: ['Matched', 'positive'], confirmed: ['Matched (confirmed by you)', 'positive'], differences: ['Matched with differences', 'attention'],
    possible: ['Possible match – your decision', 'attention'], rejected: ['Not the same (your decision)', 'neutral'], none: ['Not in ageing report', 'neutral'], no_number: ['No invoice number', 'alert']
  };
  var CUST_STATUS = {
    existing: ['Existing customer', 'positive'], possible: ['Similar name – your decision', 'attention'], 'new': ['New customer', 'info'],
    missing: ['No customer name', 'alert'], confirmed_existing: ['Existing customer (confirmed by you)', 'positive'], confirmed_new: ['New customer (your decision)', 'info']
  };
  function matchCard() {
    var hasDocs = docs.files.some(function (x) { return x.ex && !x.ex.error; }), hasRep = docs.files.some(function (x) { return x.sheet && x.sheet.check; });
    if (!hasDocs && !hasRep) return '';
    var M = runMatch(), S = M.summary;
    var body = '<p class="muted small">Each customer invoice document is compared with the other documents, with the rows of any ageing report you added, and with the invoices already in AR Recovery Desk. Nothing is imported, merged or overwritten here. When the app is not sure, it asks you.</p>';
    if (!M.results.length) body += '<p class="muted">No customer invoice documents to match yet. Read an invoice photo or PDF above. Supplier bills, credit notes, rejected documents and other types are not matched.</p>';
    else {
      body += '<p class="table-summary"><strong>' + S.documents + '</strong> invoice ' + (S.documents === 1 ? 'document' : 'documents') + ' · ' + S.matched + ' matched to an ageing report' + (S.needDecision ? ' · <strong class="text-amber">' + S.needDecision + ' need your decision</strong>' : '') + (S.duplicates ? ' · <span class="text-amber">' + S.duplicates + ' with the same number as another document</span>' : '') + (S.inApp ? ' · ' + S.inApp + ' already in AR Recovery Desk' : '') + '</p>' +
        '<div class="table-wrap"><table class="table table-imp table-match"><thead><tr><th>Document</th><th>Invoice</th><th>Customer</th><th>Ageing report</th><th class="num">Outstanding to use</th><th>Result</th><th></th></tr></thead><tbody>' +
        M.results.map(function (r) {
          var R = r.report, rs = REPORT_STATUS[R.status], cs = CUST_STATUS[r.customer.status];
          return '<tr data-match-row="' + r.id + '"><td class="wrap"><strong>' + esc(r.name) + '</strong><br>' + (r.approved ? badge('Approved by you', 'positive') : badge('Not yet checked', 'attention')) + '</td>' +
            '<td>' + (r.number ? esc(r.number) : '<span class="muted">—</span>') + '<span class="sub">' + (fmtAmt(r.currency, r.total) ? 'Total ' + fmtAmt(r.currency, r.total) : '') + '</span></td>' +
            '<td class="wrap">' + (r.customerName ? esc(r.customerName) : '<span class="muted">—</span>') + '<br>' + badge(cs[0], cs[1]) + (r.customer.customer && r.customer.status !== 'existing' && r.customer.status !== 'confirmed_new' ? '<span class="sub">' + (r.customer.status === 'possible' ? 'Similar to: ' : '') + esc(r.customer.customer.name) + '</span>' : '') + '</td>' +
            '<td class="wrap">' + badge(rs[0], rs[1]) + (R.row ? '<span class="sub">' + esc(R.row.fileName) + ', row ' + R.row.line + '</span>' : '') + '</td>' +
            '<td class="num">' + (r.outstanding.value != null ? fmtAmt(r.currency, r.outstanding.value) + '<span class="sub">' + esc(r.outstanding.label) + '</span>' : '<span class="text-amber">Unknown</span><span class="sub">Not assumed from the total</span>') + '</td>' +
            '<td class="wrap">' + badge(r.overall.label, r.overall.tone) + (r.duplicates.length ? '<span class="sub">Also in: ' + esc(r.duplicates.map(function (d) { return d.name; }).join(', ')) + '</span>' : '') + '</td>' +
            '<td>' + btn(r.needs.length ? 'Decide' : 'Compare', 'match-open', { id: r.id, small: true, kind: r.needs.length ? 'primary' : 'secondary' }) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (S.reportRows) body += '<p class="small">' + plural(S.reportRows, 'invoice row') + ' in your ageing reports' + (S.reportRowsWithoutDocument ? ' · ' + S.reportRowsWithoutDocument + ' without a matching document ' + btn('Show', 'match-unmatched', { small: true, kind: 'ghost' }) : '') + '</p>';
    else if (M.results.length) body += '<p class="muted small">No ageing report added. Add an Excel or CSV ageing report above and click <strong>Read document</strong> to compare balances.</p>';
    body += '<div class="callout">' + icon('info') + '<span><strong>Where the numbers come from.</strong> "From ageing report" means the balance was copied exactly from your spreadsheet. "From the document" means it was read from the invoice by OCR or from PDF text. The invoice total is never used as the amount outstanding. Importing approved invoices comes in Stage 8.</span></div>';
    return card('Matching and duplicates', body, { cls: 'match-card' });
  }

  function cmpCell(v, kind, cur) {
    if (v === '' || v == null || (typeof v === 'number' && isNaN(v))) return '<span class="muted">—</span>';
    if (kind === 'date') return esc(fmtDate(v));
    if (kind === 'amt') return esc(fmtAmt(cur, v));
    return esc(v);
  }
  function openMatch(id) {
    var M = runMatch(), r = M.results.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    var x = findDoc(id), v = docValues(x), R = r.report, row = R.row || (R.candidates.length === 1 ? R.candidates[0] : null), a = r.app.inv;
    var diffs = {}; (R.diffs || []).concat(r.app.diffs || []).forEach(function (d) { diffs[d.field] = diffs[d.field] === 'conflict' ? 'conflict' : d.level; });
    var srcName = M.input.docs.filter(function (d) { return d.id === id; })[0].src;
    var rowsDef = [
      ['invoice_number', 'Invoice number', v.invoice_number, row && row.number, a && a.id, ''],
      ['customer_name', 'Customer', v.customer_name, row && row.customer, a && a.customerName, ''],
      ['invoice_date', 'Invoice date', v.invoice_date, row && row.invoiceDate, a && a.invoiceDate, 'date'],
      ['due_date', 'Due date', v.due_date, row && row.dueDate, a && a.dueDate, 'date'],
      ['currency', 'Currency', v.currency, row && row.currency, a && a.currency, ''],
      ['original_amount', 'Invoice total', v.original_amount, row && row.originalFromFile ? row.original : '', a && a.amount, 'amt'],
      ['amount_paid', 'Amount paid', v.amount_paid, '', '', 'amt'],
      ['outstanding_amount', 'Amount outstanding', v.outstanding_amount, row && row.outstanding, a && a.outstanding, 'amt']
    ];
    var cur = v.currency || (row && row.currency) || '';
    var table = '<div class="table-wrap"><table class="table table-imp table-cmp"><thead><tr><th>Detail</th><th>From the document<br>' + badge(srcName === 'PDF text' ? 'PDF text' : 'OCR', 'info') + ' ' + (r.approved ? badge('Approved by you', 'positive') : badge('Not yet checked', 'attention')) + '</th><th>From ageing report' + (row ? '<br><span class="muted small">' + esc(row.fileName) + (row.sheet ? ' [' + esc(row.sheet) + ']' : '') + ', row ' + row.line + '</span>' : '') + '</th><th>Already in AR Recovery Desk</th></tr></thead><tbody>' +
      rowsDef.map(function (d) {
        var lvl = diffs[d[0]], cls = lvl === 'conflict' ? ' class="cmp-conflict"' : lvl === 'review' ? ' class="cmp-review"' : '';
        return '<tr' + cls + '><th scope="row">' + esc(d[1]) + (lvl === 'conflict' ? ' ' + badge('Different', 'alert') : lvl === 'review' ? ' ' + badge('Check', 'attention') : lvl === 'info' ? ' ' + badge('Differs', 'neutral') : '') + '</th><td>' + cmpCell(d[2], d[5], cur) + '</td><td>' + (row ? cmpCell(d[3], d[5], row.currency) : '<span class="muted">No row</span>') + (d[0] === 'original_amount' && row && !row.originalFromFile ? '<span class="sub muted">Not in this report</span>' : '') + '</td><td>' + (a ? cmpCell(d[4], d[5], a.currency) : '<span class="muted">Not in app</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var notes = (R.diffs || []).concat(r.app.diffs || []).filter(function (d) { return d.note; }).map(function (d) { return d.label + ': ' + d.note; }).filter(function (t, i, arr) { return arr.indexOf(t) === i; });
    var body = table + (notes.length ? '<ul class="small">' + notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '');

    // Ageing report decision
    body += '<h3>Ageing report</h3>';
    if (R.status === 'possible' || R.status === 'differences') {
      body += '<div class="callout callout-attention">' + icon('info') + '<span>' + esc(R.reason || '') + ' Is this the same invoice?</span></div>';
      if (R.candidates.length > 1) body += '<p class="small">Rows with this number:</p><ul class="small">' + R.candidates.map(function (c) { return '<li>' + esc(c.fileName) + ', row ' + c.line + ': ' + esc(c.customer) + ' · ' + esc(fmtAmt(c.currency, c.outstanding)) + ' ' + btn('This row', 'match-report', { id: id, arg: 'confirm@' + c.key, small: true }) + '</li>'; }).join('') + '</ul>';
      body += '<div class="btn-row">' + (R.candidates.length === 1 ? btn('Yes, same invoice', 'match-report', { id: id, arg: 'confirm@' + R.candidates[0].key, kind: 'primary', small: true }) : '') + btn('No, not the same', 'match-report', { id: id, arg: 'reject@' + (R.candidates[0] ? R.candidates[0].key : ''), small: true }) + '</div>';
    } else if (R.status === 'confirmed' || R.status === 'rejected') {
      body += '<p class="small">' + (R.status === 'confirmed' ? 'You confirmed this is the same invoice as row ' + R.row.line + ' of ' + esc(R.row.fileName) + '.' : 'You decided the ageing report row is a different invoice.') + ' ' + btn('Undo my decision', 'match-report', { id: id, arg: 'clear@', small: true, kind: 'ghost' }) + '</p>';
    } else if (R.status === 'matched') body += '<p class="small">' + icon('check', 'ic-inline') + 'Same invoice number, customer, currency, dates and amounts as row ' + R.row.line + ' of ' + esc(R.row.fileName) + '.</p>';
    else body += '<p class="small muted">' + (R.status === 'no_number' ? 'The document has no invoice number, so it cannot be matched. Add it on the Check details screen.' : 'No ageing report row has this invoice number.') + '</p>';

    // Customer decision
    var CU = r.customer;
    body += '<h3>Customer</h3>';
    if (CU.status === 'possible') {
      body += '<div class="callout callout-attention">' + icon('info') + '<span>"' + esc(r.customerName) + '" is similar to ' + (CU.candidates.length > 1 ? 'these customers' : 'an existing customer') + ' but not the same. The app never merges customers by itself. Which is right?</span></div><div class="btn-row">' +
        CU.candidates.map(function (c) { return btn('Same as ' + c.c.name, 'match-cust', { id: id, arg: 'existing@' + c.c.id, small: true }); }).join('') + btn('No, a new customer', 'match-cust', { id: id, arg: 'new@', small: true, kind: 'primary' }) + '</div>';
    } else if (CU.status === 'confirmed_existing' || CU.status === 'confirmed_new') {
      body += '<p class="small">' + (CU.status === 'confirmed_existing' ? 'You confirmed this is the existing customer ' + esc(CU.customer.name) + '.' : 'You decided this is a new customer.') + ' ' + btn('Undo my decision', 'match-cust', { id: id, arg: 'clear@', small: true, kind: 'ghost' }) + '</p>';
    } else if (CU.status === 'existing') body += '<p class="small">' + icon('check', 'ic-inline') + 'Same name as the existing customer ' + esc(CU.customer.name) + '.</p>';
    else if (CU.status === 'new') body += '<p class="small">No customer with a similar name is in the app. It would be added as a new customer.</p>';
    else body += '<p class="small text-red">The document has no customer name. Add it on the Check details screen.</p>';

    // Already in app / duplicates
    if (r.app.status !== 'none') body += '<h3>Already in AR Recovery Desk</h3><div class="callout ' + (r.app.status === 'same' ? '' : 'callout-alert') + '">' + icon(r.app.status === 'same' ? 'info' : 'warn') + '<span>Invoice ' + esc(r.app.inv.id) + ' is already in the app' + (r.app.status === 'same' ? ' with the same details.' : ' with different details (marked above).') + ' It will not be overwritten. When importing you will choose whether to skip it or update it.</span></div>';
    if (r.duplicates.length) body += '<h3>Same invoice number in other documents</h3><ul class="small">' + r.duplicates.map(function (d) { return '<li>' + esc(d.name) + ': ' + (d.same ? 'same customer, currency and total – probably a second copy.' : '<span class="text-amber">different customer, currency or total – please check.</span>') + '</li>'; }).join('') + '</ul><p class="muted small">Only one of them can be imported. Reject the extra copy on its Check details screen.</p>';

    body += '<h3>Amount outstanding that would be used</h3><p>' + (r.outstanding.value != null ? '<strong>' + esc(fmtAmt(r.currency || cur, r.outstanding.value)) + '</strong> ' + badge(r.outstanding.label, r.outstanding.src === 'report' ? 'info' : 'neutral') + ' <span class="muted small">' + esc(r.outstanding.where) + '</span>' : '<span class="text-amber">' + esc(r.outstanding.note) + '</span>') + '</p>';
    openModal('Compare: ' + (r.number || x.name), body, (r.approved ? '' : btn('Check details', 'doc-verify', { id: id })) + btn('Close', 'close-modal', { kind: 'primary' }), 'modal-lg');
  }
  ACTIONS['match-open'] = function (id) { openMatch(id); };
  ACTIONS['match-report'] = function (id, arg) {
    var x = findDoc(id); if (!x) return;
    var p = String(arg || '').split('@'), choice = p[0], key = p.slice(1).join('@');
    x.match = x.match || {};
    if (choice === 'clear') delete x.match.report; else x.match.report = { choice: choice, key: key, at: new Date().toISOString() };
    render(); openMatch(id);
  };
  ACTIONS['match-cust'] = function (id, arg) {
    var x = findDoc(id); if (!x) return;
    var p = String(arg || '').split('@'), choice = p[0];
    x.match = x.match || {};
    if (choice === 'clear') delete x.match.customer; else x.match.customer = { choice: choice, customerId: p[1] || '', name: docValues(x).customer_name, at: new Date().toISOString() };
    render(); openMatch(id);
  };
  ACTIONS['match-unmatched'] = function () {
    var M = runMatch();
    openModal('Ageing report rows without a document', '<p class="muted small">These invoices are in your ageing report, but no invoice document with the same number was added. That is normal: an ageing report can be imported on its own through Data Import.</p><div class="table-wrap"><table class="table table-imp"><thead><tr><th>File</th><th class="num">Row</th><th>Invoice</th><th>Customer</th><th class="num">Outstanding</th></tr></thead><tbody>' +
      M.unmatchedRows.slice(0, 200).map(function (r) { return '<tr><td class="wrap">' + esc(r.fileName) + '</td><td class="num">' + r.line + '</td><td>' + esc(r.number) + '</td><td class="wrap">' + esc(r.customer) + '</td><td class="num">' + esc(fmtAmt(r.currency, r.outstanding)) + '</td></tr>'; }).join('') + '</tbody></table></div>' + (M.unmatchedRows.length > 200 ? '<p class="muted small">Showing 200 of ' + M.unmatchedRows.length + '.</p>' : ''), btn('Close', 'close-modal', { kind: 'primary' }), 'modal-lg');
  };
  /* =========================================================
   * DOCUMENT CENTRE — Stage 8: reconciliation and import of approved invoices
   * Only invoices a person approved can be imported. Every open question
   * (similar customer, uncertain report match, unknown balance, duplicate
   * copy) must be answered first. Existing invoices are skipped unless the
   * person explicitly chooses to update them. Uses the same safety backup,
   * history and undo as Data Import.
   * ======================================================= */
  docs.imp = { skip: {}, dup: {}, fx: {}, ack: false, result: '' };
  function importLive(id) { return (state.imports || []).some(function (r) { return r.id === id && r.status !== 'Rolled back'; }); }
  function docFx() { var o = {}; [IM.FX_DEFAULT, (state.importSettings || {}).fxRates || {}, docs.imp.fx].forEach(function (src) { Object.keys(src).forEach(function (k) { o[k] = src[k]; }); }); return o; }
  function custNote(r) {
    var c = r.customer;
    if (c.status === 'existing') return 'Existing customer ' + c.customer.name + ' (same name)';
    if (c.status === 'confirmed_existing') return 'Existing customer ' + c.customer.name + ' (confirmed by you)';
    if (c.status === 'confirmed_new') return 'New customer (your decision; a similar name exists)';
    if (c.status === 'possible') return 'Similar to ' + c.customer.name + ' – your decision';
    if (c.status === 'missing') return 'No customer name';
    return 'New customer';
  }
  function docImportPlan() {
    var M = runMatch(), fx = docFx(), P = { rows: [], waiting: 0, approved: 0 };
    M.results.forEach(function (r) {
      var x = findDoc(r.id);
      if (!r.approved) { P.waiting++; return; }
      P.approved++;
      var row = { r: r, x: x, blockers: [] };
      if (x.imported && importLive(x.imported.importId)) { row.status = 'imported'; P.rows.push(row); return; }
      var b = row.blockers;
      if (r.customer.status === 'possible') b.push('Decide whether this is a new customer or the similar existing one.');
      if (r.customer.status === 'missing') b.push('The customer name is empty.');
      if (r.report.needsDecision) b.push('Decide whether the ageing report row is the same invoice.');
      if (r.outstanding.src === 'none') b.push('Balance unknown. Add an ageing report that lists this invoice, or enter the balance due on the Check details screen.');
      else if (!(r.outstanding.value > 0)) b.push('Nothing outstanding (balance is 0), so there is nothing to recover.');
      else if (r.total != null && r.outstanding.value > r.total + 0.005) b.push('The balance is larger than the invoice total.');
      var dupApproved = r.duplicates.filter(function (d) { var o = findDoc(d.id); return o && o.ver && o.ver.status === 'approved' && !(o.imported && importLive(o.imported.importId)); });
      if (dupApproved.length) b.push('Another approved document has the same invoice number (' + dupApproved.map(function (d) { return d.name; }).join(', ') + '). Reject the extra copy first.');
      if (r.currency && r.currency !== 'HKD' && !(Number(fx[r.currency]) > 0)) b.push('Enter an exchange rate for ' + r.currency + ' below.');
      if (b.length) row.status = 'blocked';
      else if (docs.imp.skip[r.id]) row.status = 'excluded';
      else if (r.app.status !== 'none') row.status = docs.imp.dup[r.id] === 'update' ? 'update' : 'skip';
      else row.status = 'new';
      P.rows.push(row);
    });
    P.planned = P.rows.filter(function (w) { return w.status === 'new' || w.status === 'update'; });
    var cur = {};
    P.planned.forEach(function (w) {
      var c = w.r.currency || 'HKD', o = cur[c] = cur[c] || { total: 0, out: 0, fromReport: 0, fromDoc: 0, n: 0 };
      o.n++; o.total += w.r.total || 0; o.out += w.r.outstanding.value;
      if (w.r.outstanding.src === 'report') o.fromReport += w.r.outstanding.value; else o.fromDoc += w.r.outstanding.value;
    });
    Object.keys(cur).forEach(function (c) { ['total', 'out', 'fromReport', 'fromDoc'].forEach(function (k) { cur[c][k] = Math.round(cur[c][k] * 100) / 100; }); });
    P.byCurrency = cur; P.fx = fx;
    return P;
  }
  var DIMP_STATUS = { 'new': ['Ready to import', 'positive'], update: ['Will update the existing invoice', 'attention'], skip: ['Skipped: already in app', 'neutral'], excluded: ['Excluded by you', 'neutral'], blocked: ['Needs attention', 'alert'], imported: ['Imported', 'positive'] };

  function docImportCard() {
    var hasInv = docs.files.some(function (x) { return x.ex && !x.ex.error; });
    if (!hasInv) return '';
    var P = docImportPlan(), body = '';
    if (docs.imp.result) {
      var rec = findImport(docs.imp.result);
      if (rec) {
        var A = rec.after || { ok: false, reasons: [], lines: [] };
        body += '<div class="callout ' + (rec.status === 'Rolled back' ? '' : A.ok ? '' : 'callout-alert') + '" role="status">' + icon(A.ok ? 'check' : 'warn') + '<span>' +
          (rec.status === 'Rolled back' ? '<strong>Import ' + esc(rec.id) + ' was undone.</strong> Your data is back to how it was before it.' :
            '<strong>Import ' + esc(rec.id) + (A.ok ? ' complete and reconciled.' : ' finished, but the totals do not match.') + '</strong> ' + plural(rec.invoicesImported, 'invoice') + ' added' + (rec.invoicesUpdated ? ', ' + rec.invoicesUpdated + ' updated' : '') + ', ' + plural(rec.customersCreated, 'new customer') + '. ' +
            A.lines.map(function (l) { return l.currency + ' ' + fmtAmt('', l.expected) + ' planned, ' + fmtAmt('', l.imported) + ' now in the app ' + (l.matches ? '(matches)' : '(DIFFERENT)'); }).join(' · ') + (A.reasons.length && !A.ok ? '<br>' + A.reasons.map(esc).join('<br>') : '')) + '</span></div>' +
          (rec.status !== 'Rolled back' ? '<div class="btn-row">' + btn('View imported invoices', 'imp-view', { id: rec.id, kind: 'primary', icon: 'arrow' }) + btn('Roll back this import', 'doc-imp-rollback', { id: rec.id, kind: 'danger-ghost', icon: 'refresh' }) + '</div>' : '');
      }
    }
    if (!P.approved) {
      body += '<p class="muted">No approved invoices yet. Open <strong>Check details</strong> on an invoice, tick each detail and approve it. Only approved invoices can be imported.' + (P.waiting ? ' ' + plural(P.waiting, 'invoice document') + ' ' + (P.waiting === 1 ? 'is' : 'are') + ' waiting for your check.' : '') + '</p>';
      return card('Import approved invoices', body, { cls: 'dimp-card' });
    }
    var cnt = function (s) { return P.rows.filter(function (w) { return w.status === s; }).length; };
    body += '<p class="table-summary"><strong>' + P.approved + '</strong> approved · <strong>' + P.planned.length + ' ready to import</strong>' + (cnt('blocked') ? ' · <span class="text-red">' + cnt('blocked') + ' need attention</span>' : '') + (cnt('skip') ? ' · ' + cnt('skip') + ' already in app (skipped)' : '') + (cnt('excluded') ? ' · ' + cnt('excluded') + ' excluded by you' : '') + (cnt('imported') ? ' · ' + cnt('imported') + ' imported' : '') + (P.waiting ? ' · ' + P.waiting + ' not yet approved (not included)' : '') + '</p>';
    body += '<div class="table-wrap"><table class="table table-imp table-dimp"><thead><tr><th>Include</th><th>Document</th><th>Invoice</th><th>Customer</th><th class="num">Invoice total</th><th class="num">Outstanding to import</th><th>Status</th></tr></thead><tbody>' +
      P.rows.map(function (w) {
        var r = w.r, st = DIMP_STATUS[w.status];
        var inc = w.status === 'new' || w.status === 'update' || w.status === 'excluded' ? '<input type="checkbox" data-dimp-skip="' + r.id + '"' + (w.status !== 'excluded' ? ' checked' : '') + ' aria-label="Include ' + esc(r.number) + '">' : '';
        var stCell = badge(st[0], st[1]);
        if (w.status === 'blocked') stCell += '<ul class="dimp-why">' + w.blockers.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' + btn('Compare and decide', 'match-open', { id: r.id, small: true });
        if (r.app.status !== 'none' && w.status !== 'blocked' && w.status !== 'imported' && w.status !== 'excluded') stCell += '<br><select data-dimp-dup="' + r.id + '" aria-label="What to do with existing invoice ' + esc(r.number) + '">' + options([['skip', 'Skip: keep the invoice already in the app'], ['update', 'Update the app\'s invoice with these approved details']], w.status === 'update' ? 'update' : 'skip') + '</select>' + (r.app.status === 'different' ? '<span class="sub text-amber">The app\'s invoice has different details. ' + btn('Compare', 'match-open', { id: r.id, small: true, kind: 'ghost' }) + '</span>' : '');
        if (w.status === 'imported') stCell += '<span class="sub">' + esc(w.x.imported.importId) + '</span>';
        return '<tr><td>' + inc + '</td><td class="wrap"><strong>' + esc(r.name) + '</strong></td><td>' + esc(r.number) + '</td><td class="wrap">' + esc(r.customerName) + '<span class="sub">' + esc(custNote(r)) + '</span></td>' +
          '<td class="num">' + esc(fmtAmt(r.currency, r.total)) + '<span class="sub">From the document</span></td>' +
          '<td class="num">' + (r.outstanding.value != null ? esc(fmtAmt(r.currency, r.outstanding.value)) + '<span class="sub">' + esc(r.outstanding.label) + '</span>' : '<span class="text-amber">Unknown</span>') + '</td><td class="wrap">' + stCell + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var curs = Object.keys(P.byCurrency).sort();
    if (curs.length) {
      body += '<h3>Reconciliation before import</h3><div class="table-wrap"><table class="table table-imp"><thead><tr><th>Currency</th><th class="num">Invoices</th><th class="num">Invoice totals</th><th class="num">Outstanding to import</th><th class="num">of which from ageing report</th><th class="num">of which from documents</th><th class="num">Paid before import</th></tr></thead><tbody>' +
        curs.map(function (c) { var o = P.byCurrency[c]; return '<tr><td><strong>' + esc(c) + '</strong></td><td class="num">' + o.n + '</td><td class="num">' + fmtAmt('', o.total) + '</td><td class="num"><strong>' + fmtAmt('', o.out) + '</strong></td><td class="num">' + fmtAmt('', o.fromReport) + '</td><td class="num">' + fmtAmt('', o.fromDoc) + '</td><td class="num">' + fmtAmt('', Math.round((o.total - o.out) * 100) / 100) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        '<p class="muted small">Each currency is kept separate. "Paid before import" is the invoice total minus the balance. It is stored as an opening balance and is <strong>not</strong> counted as cash collected in this app. Payment promises are never counted as cash.</p>';
      var foreign = curs.filter(function (c) { return c !== 'HKD'; });
      if (foreign.length) body += '<div class="filters">' + foreign.map(function (c) { return '<label class="inline-field">1 ' + esc(c) + ' = HK$ <input type="text" inputmode="decimal" class="input-sm" data-dimp-fx="' + esc(c) + '" value="' + esc(String(P.fx[c] || '')) + '"></label>'; }).join('') + '</div><p class="muted small">Exchange rates are only used to show HKD totals on the dashboard. Invoices keep their own currency.</p>';
      body += '<label class="check"><input type="checkbox" data-dimp-ack' + (docs.imp.ack ? ' checked' : '') + '> I have compared these invoices with the original documents and want to add them to AR Recovery Desk.</label>' +
        '<div class="btn-row">' + btn('Import ' + plural(P.planned.length, 'invoice'), 'doc-imp-commit', { kind: 'primary', icon: 'upload', disabled: !docs.imp.ack, title: docs.imp.ack ? '' : 'Tick the box above first' }) + '</div>' +
        '<p class="muted small">A safety backup is made first. You can roll the import back later under Document import history.</p>';
    } else body += '<p class="muted small">Nothing is ready to import yet. Resolve the points marked "Needs attention" above.</p>';
    return card('Import approved invoices', body, { cls: 'dimp-card' });
  }

  ACTIONS['doc-imp-commit'] = function () {
    var P = docImportPlan();
    if (!docs.imp.ack || !P.planned.length) return;
    var snapshot = JSON.stringify(state);
    var n = (state.imports || []).length + 1, importId = 'IMP-' + C.pad(n, 3), ts = Date.now();
    try { global.localStorage.setItem(BACKUP_KEY, '{"importId":"' + importId + '","ts":' + ts + ',"state":' + snapshot + '}'); }
    catch (e) { openModal('Import cancelled', '<p>A safety backup could not be saved in this browser, so nothing was imported and your data has not changed.</p>', btn('Close', 'close-modal', { kind: 'primary' }), 'modal-sm'); return; }
    var records = P.planned.map(function (w) {
      var r = w.r, v = docValues(w.x), c = r.customer;
      var terms = v.invoice_date && v.due_date ? Math.max(0, C.diffDays(v.due_date, v.invoice_date)) : null;
      return {
        category: w.status, existingId: r.app.inv ? r.app.inv.id : '', number: r.app.inv ? r.app.inv.id : String(v.invoice_number).trim(),
        customer: String(v.customer_name).trim(), customerKey: IM.normCustomer(v.customer_name), customerRef: '',
        forceCustomerId: (c.status === 'existing' || c.status === 'confirmed_existing') ? c.customer.id : '',
        currency: r.currency || 'HKD', original: r.total, outstanding: r.outstanding.value,
        invoiceDate: v.invoice_date, dueDate: v.due_date, terms: terms, contact: v.customer_contact || '', email: v.customer_email || '', po: v.po_number || '',
        notes: '', status: '', lines: [1], importKey: 'doc:' + MT.numKey(v.invoice_number), lastPaymentDate: null, lastPaymentAmount: null, dispute: '', owner: '',
        evidence: {
          docName: w.x.name, detailsFrom: M_SRC(w.x), approvedAt: w.x.ver.approvedAt, edits: w.x.ver.edits.length,
          outstandingFrom: r.outstanding.src === 'report' ? 'From ageing report' : 'From the document (balance due)', outstandingWhere: r.outstanding.where, customerNote: custNote(r)
        }
      };
    });
    var excluded = P.rows.filter(function (w) { return w.status === 'skip' || w.status === 'excluded'; });
    var lines = Object.keys(P.byCurrency).map(function (c) { return { currency: c, source: P.byCurrency[c].out, toImport: P.byCurrency[c].out, excluded: 0 }; });
    var analysis = { planned: records, records: records.concat(excluded), stats: { dataRows: records.length + excluded.length }, counts: { skip_dup: P.rows.filter(function (w) { return w.status === 'skip'; }).length, excluded_user: P.rows.filter(function (w) { return w.status === 'excluded'; }).length }, reconciliation: { lines: lines } };
    var before = {}; P.planned.forEach(function (w) { if (w.status === 'update' && w.r.app.inv) { var cur = state.invoices.filter(function (i) { return i.id === w.r.app.inv.id; })[0]; if (cur) before[cur.id] = JSON.parse(JSON.stringify(cur)); } });
    var rec;
    try {
      rec = IM.commitImport(state, analysis, { fileName: 'Document Centre: ' + plural(records.length, 'approved document'), fileSize: 0, source: 'documents', reportDate: '', fxRates: P.fx, importId: importId, ts: ts });
      rec.after = IM.reconcileAfter(state, rec);
      rec.status = rec.after.ok ? 'Reconciled' : 'Mismatch – check';
      rec.beforeUpdated = before;
      rec.documents = P.planned.map(function (w) { return { name: w.x.name, invoice: w.r.number }; });
    } catch (err) {
      state = JSON.parse(snapshot); try { global.localStorage.removeItem(BACKUP_KEY); } catch (e2) { /* ignore */ }
      render(); toast('Something went wrong, so the import was cancelled. Your data has not changed.', 'error'); return;
    }
    if (!save()) {
      state = JSON.parse(snapshot); try { global.localStorage.removeItem(BACKUP_KEY); } catch (e3) { /* ignore */ }
      render(); toast('The data could not be saved in this browser, so the import was cancelled. Nothing changed.', 'error'); return;
    }
    P.planned.forEach(function (w) { w.x.imported = { importId: importId, invoiceId: w.r.app.inv ? w.r.app.inv.id : String(docValues(w.x).invoice_number).trim() }; });
    docs.imp.result = importId; docs.imp.ack = false;
    render();
    if (rec.after.ok) toast('Import ' + importId + ' complete: ' + plural(rec.invoicesImported, 'invoice') + ' added' + (rec.invoicesUpdated ? ', ' + rec.invoicesUpdated + ' updated' : '') + '. Totals reconciled.');
    else toast('Import finished but the totals do not match. Please review.', 'error');
  };
  function M_SRC(x) { return x.ocr && x.ocr.pages && x.ocr.pages.every(function (p) { return p.method === 'text'; }) ? 'PDF text' : 'OCR'; }
  document.addEventListener('change', function (e) {
    if (ui.route !== 'documents' || docs.verifyId || !e.target || !e.target.getAttribute) return;
    var t = e.target, k;
    if ((k = t.getAttribute('data-dimp-skip'))) { if (t.checked) delete docs.imp.skip[k]; else docs.imp.skip[k] = true; render(); }
    else if ((k = t.getAttribute('data-dimp-dup'))) { docs.imp.dup[k] = t.value; render(); }
    else if ((k = t.getAttribute('data-dimp-fx'))) { var v = IM.parseMoney(t.value); docs.imp.fx[k] = v > 0 ? v : ''; render(); }
    else if (t.hasAttribute('data-dimp-ack')) { docs.imp.ack = t.checked; render(); }
  });
  /* =========================================================
   * DOCUMENT CENTRE — Stage 9: saved documents (IndexedDB), document
   * import history and rollback.
   * Documents are saved only inside this browser on this computer.
   * Nothing is uploaded. Remove a document to delete its saved copy.
   * ======================================================= */
  var DOCDB = { name: 'arRecoveryDesk.documents', db: null, state: 'opening', error: '', sigs: {}, timer: null, saving: false, again: false, usage: null, restoredCount: 0 };
  function idbOpen() {
    return new Promise(function (res, rej) {
      var idb = null; try { idb = global.indexedDB; } catch (e) { idb = null; }
      if (!idb) { rej(new Error('This browser does not allow saving documents here.')); return; }
      var rq; try { rq = idb.open(DOCDB.name, 1); } catch (e) { rej(e); return; }
      rq.onupgradeneeded = function () { var db = rq.result; if (!db.objectStoreNames.contains('documents')) db.createObjectStore('documents', { keyPath: 'id' }); };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error || new Error('Browser storage could not be opened.')); };
      rq.onblocked = function () { rej(new Error('Browser storage is in use by another tab of this app. Close other tabs and reload.')); };
    });
  }
  function idbRun(mode, fn) {
    return new Promise(function (res, rej) {
      var tx; try { tx = DOCDB.db.transaction('documents', mode); } catch (e) { rej(e); return; }
      var out = fn(tx.objectStore('documents'));
      tx.oncomplete = function () { res(out && 'result' in out ? out.result : out); };
      tx.onerror = function () { rej(tx.error || new Error('Saving failed.')); };
      tx.onabort = function () { rej(tx.error || new Error('Saving was cancelled. The browser storage may be full.')); };
    });
  }
  function docSig(x) {
    return JSON.stringify([x.name, x.kind, x.ocr && x.ocr.status, x.ocr && x.ocr.readAt, x.ex && x.ex.verified, x.ver || null, x.match || null, x.imported || null,
      x.sheet && x.sheet.status, x.sheet && x.sheet.sel, x.sheet && x.sheet.mapping]);
  }
  function serialiseDoc(x) {
    var o = x.ocr, ocr = null;
    if (o && o.status === 'done') {
      ocr = {}; Object.keys(o).forEach(function (k) { if (k !== 'pages') ocr[k] = o[k]; });
      ocr.pages = o.pages ? o.pages.map(function (p) { return { n: p.n, method: p.method, confidence: p.confidence, lines: p.lines, blob: p.blob || null }; }) : null;
    } else if (o && o.status === 'error') ocr = { status: 'error', error: o.error, lang: o.lang };
    return {
      id: x.id, name: x.name, size: x.size, kind: x.kind, ext: x.ext || '', reason: x.reason || '', added: x.added, file: x.file,
      ocr: ocr, ex: x.ex || null, ver: x.ver || null, match: x.match || null, imported: x.imported || null,
      sheet: x.sheet && x.sheet.status === 'done' ? { sel: x.sheet.sel, mapping: x.sheet.mapping } : null, savedAt: new Date().toISOString(), v: 1
    };
  }
  function scheduleDocSave() {
    if (!DOCDB.db) return;
    clearTimeout(DOCDB.timer);
    DOCDB.timer = setTimeout(syncDocs, 300);
  }
  function syncDocs() {
    if (!DOCDB.db) return Promise.resolve();
    if (DOCDB.saving) { DOCDB.again = true; return Promise.resolve(); }
    var keep = docs.files.filter(function (x) { return x.kind !== 'unsupported' && x.file; });
    var ids = {}, puts = [];
    keep.forEach(function (x) { ids[x.id] = true; var s = docSig(x); if (DOCDB.sigs[x.id] !== s) puts.push({ x: x, sig: s }); });
    var dels = Object.keys(DOCDB.sigs).filter(function (id) { return !ids[id]; });
    if (!puts.length && !dels.length) return Promise.resolve();
    DOCDB.saving = true;
    return idbRun('readwrite', function (st) {
      puts.forEach(function (p) { st.put(serialiseDoc(p.x)); });
      dels.forEach(function (id) { st['delete'](id); });
    }).then(function () {
      puts.forEach(function (p) { DOCDB.sigs[p.x.id] = p.sig; });
      dels.forEach(function (id) { delete DOCDB.sigs[id]; });
      var hadError = !!DOCDB.error; DOCDB.error = '';
      return storageUsage().then(function () { if (hadError && ui.route === 'documents') render(); });
    }).catch(function (e) {
      DOCDB.error = 'Some documents could not be saved in this browser (' + ((e && e.message) || 'storage error') + '). They stay available until you close this page. Remove large files you no longer need and try again.';
      if (ui.route === 'documents') render();
    }).then(function () {
      DOCDB.saving = false;
      if (DOCDB.again) { DOCDB.again = false; scheduleDocSave(); }
    });
  }
  function storageUsage() {
    return idbRun('readonly', function (st) { return st.getAll(); }).then(function (list) {
      var bytes = 0;
      (list || []).forEach(function (r) { bytes += r.size || 0; if (r.ocr && r.ocr.pages) r.ocr.pages.forEach(function (p) { if (p.blob) bytes += p.blob.size; }); });
      DOCDB.usage = { count: (list || []).length, bytes: bytes };
      var el = document.getElementById('doc-store-usage');
      if (el) el.textContent = usageText();
    }).catch(function () { /* usage is informational only */ });
  }
  function usageText() { return DOCDB.usage ? plural(DOCDB.usage.count, 'document') + ' saved, about ' + fmtSize(DOCDB.usage.bytes) : ''; }
  function docStorageNote() {
    if (DOCDB.state === 'opening') return '<p class="muted small">Opening the document storage in this browser…</p>';
    if (DOCDB.state === 'off') return '<div class="callout callout-attention">' + icon('info') + '<span><strong>Documents are not saved in this browser.</strong> ' + esc(DOCDB.error) + ' Your documents stay in the list until you close or refresh this page.</span></div>';
    return (DOCDB.error ? '<div class="callout callout-alert" role="alert">' + icon('warn') + '<span>' + esc(DOCDB.error) + '</span></div>' : '') +
      '<p class="muted small">' + icon('check', 'ic-inline') + 'Saved in this browser on this computer only, with your checks and decisions, so they are still here after a refresh. <span id="doc-store-usage">' + esc(usageText()) + '</span>. Nothing is uploaded. Click <strong>Remove</strong> to delete a document\'s saved copy. Files over 20 MB and unsupported files are not saved.</p>';
  }
  function restoreDocs() {
    return idbRun('readonly', function (st) { return st.getAll(); }).then(function (list) {
      list = (list || []).sort(function (a, b) { return (a.added || 0) - (b.added || 0); });
      var have = {}; docs.files.forEach(function (x) { have[x.id] = true; });
      var n = 0;
      list.forEach(function (r) {
        if (have[r.id] || !r.file) return;
        var file; try { file = new File([r.file], r.name, { type: r.file.type || '' }); } catch (e) { file = r.file; }
        var item = { id: r.id, name: r.name, size: r.size, kind: r.kind, ext: r.ext, reason: r.reason, added: r.added, file: file, url: '', ex: r.ex, ver: r.ver, match: r.match, imported: r.imported, restored: true };
        if (item.kind === 'image' || item.kind === 'pdf') { try { item.url = URL.createObjectURL(file); } catch (e) { item.url = ''; } }
        if (r.ocr) {
          item.ocr = r.ocr;
          if (r.ocr.pages) item.ocr.pages = r.ocr.pages.map(function (p) { var q = { n: p.n, method: p.method, confidence: p.confidence, lines: p.lines, blob: p.blob }; try { q.url = p.blob ? URL.createObjectURL(p.blob) : ''; } catch (e) { q.url = ''; } return q; });
        }
        if (r.ver && item.ver.status === 'draft' && !item.ver.page) item.ver.page = 1;
        docs.files.push(item); n++;
        var num = Number(String(r.id).replace(/\D/g, '')) || 0; if (num > docs.seq) docs.seq = num;
        if (r.sheet && (item.kind === 'excel' || item.kind === 'csv')) readSheet(item, r.sheet);
        DOCDB.sigs[r.id] = docSig(item);
      });
      // Records saved by an older page without their file are dropped from the signature list so they get cleaned up.
      list.forEach(function (r) { if (!DOCDB.sigs[r.id] && !have[r.id]) DOCDB.sigs[r.id] = 'stale'; });
      DOCDB.restoredCount = n;
      if (n) docs.notice = plural(n, 'document') + ' restored from this browser, with your checks and decisions.';
    });
  }
  function startDocStore() {
    idbOpen().then(function (db) {
      DOCDB.db = db; DOCDB.state = 'on';
      db.onversionchange = function () { db.close(); DOCDB.db = null; DOCDB.state = 'off'; DOCDB.error = 'The app was updated in another tab. Reload this page.'; };
      return restoreDocs().then(storageUsage);
    }).catch(function (e) {
      DOCDB.db = null; DOCDB.state = 'off'; DOCDB.error = (e && e.message) || 'Browser storage is not available.';
    }).then(function () {
      if (ui.route === 'documents') render();
      scheduleDocSave();
    });
  }

  /* ---------- Document import history and rollback ---------- */
  function docImports() { return (state.imports || []).filter(function (r) { return r.source === 'documents'; }); }
  // What would stop a rollback of this import without losing later work?
  function rollbackProblems(rec) {
    var probs = [], acts = [['payments', 'payment'], ['promises', 'promise to pay'], ['followups', 'follow-up'], ['disputes', 'dispute']];
    var byId = {}; state.invoices.forEach(function (i) { byId[i.id] = i; });
    (rec.invoiceIds || []).forEach(function (id) {
      var inv = byId[id]; if (!inv) return;
      if (inv.importId !== rec.id || (inv.updatedByImport && inv.updatedByImport !== rec.id)) { probs.push('Invoice ' + id + ' was changed by a later import.'); return; }
      acts.forEach(function (a) { var n = (state[a[0]] || []).filter(function (x) { return x.invoiceId === id && x.importId !== rec.id; }).length; if (n) probs.push('Invoice ' + id + ' has ' + plural(n, a[1]) + ' recorded after the import.'); });
    });
    (rec.updatedIds || []).forEach(function (id) {
      var inv = byId[id];
      if (!inv) probs.push('Invoice ' + id + ' no longer exists.');
      else if (inv.updatedByImport !== rec.id) probs.push('Invoice ' + id + ' was updated again after this import.');
      else if (!rec.beforeUpdated || !rec.beforeUpdated[id]) probs.push('The earlier version of invoice ' + id + ' was not kept, so it cannot be restored.');
    });
    return probs;
  }
  function rollbackDocImport(rec) {
    var snapshot = JSON.stringify(state);
    try {
      var created = {}; (rec.invoiceIds || []).forEach(function (id) { created[id] = true; });
      state.invoices = state.invoices.filter(function (i) { return !created[i.id]; });
      state.disputes = (state.disputes || []).filter(function (d) { return !(created[d.invoiceId] && d.importId === rec.id); });
      state.invoices = state.invoices.map(function (i) { return rec.beforeUpdated && rec.beforeUpdated[i.id] && i.updatedByImport === rec.id ? JSON.parse(JSON.stringify(rec.beforeUpdated[i.id])) : i; });
      var used = {}; state.invoices.forEach(function (i) { used[i.customerId] = true; });
      var custRemoved = (rec.customerIds || []).filter(function (id) { return !used[id]; });
      state.customers = state.customers.filter(function (c) { return custRemoved.indexOf(c.id) < 0; });
      rec.status = 'Rolled back'; rec.rolledBackOn = C.today(); rec.rollbackMode = 'Rolled back from the Document Centre';
      rec.rollbackNote = plural((rec.invoiceIds || []).length, 'invoice') + ' removed, ' + plural((rec.updatedIds || []).length, 'invoice') + ' restored to the earlier version, ' + plural(custRemoved.length, 'customer') + ' removed.';
    } catch (e) { state = JSON.parse(snapshot); return 'Something went wrong, so nothing was changed.'; }
    if (!save()) { state = JSON.parse(snapshot); return 'The change could not be saved in this browser, so nothing was changed.'; }
    // Any safety backup was taken before this rollback and is now out of date, so it is cleared.
    try { global.localStorage.removeItem(BACKUP_KEY); } catch (e) { /* ignore */ }
    return '';
  }
  ACTIONS['doc-imp-rollback'] = function (id) {
    var rec = findImport(id); if (!rec || rec.status === 'Rolled back') return;
    var probs = rollbackProblems(rec);
    if (probs.length) {
      openModal('Import ' + esc(id) + ' cannot be rolled back safely', '<p>Rolling it back now would lose work recorded since:</p><ul>' + probs.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul><p class="muted small">Nothing was changed. Remove or move that work first, then try again.</p>', btn('Close', 'close-modal', { kind: 'primary' }), 'modal-sm');
      return;
    }
    confirmBox('Roll back import ' + esc(id) + '?', 'This removes the ' + plural((rec.invoiceIds || []).length, 'invoice') + ' it added' + ((rec.updatedIds || []).length ? ', puts the ' + plural(rec.updatedIds.length, 'invoice') + ' it updated back to their earlier version' : '') + ', and removes customers it created that have no other invoices. Everything else stays as it is. The documents stay in the Document Centre and can be imported again.', 'Roll back', function () {
      closeModal();
      var err = rollbackDocImport(rec);
      if (err) { toast(err, 'error'); return; }
      if (ui.inv.importId === id) ui.inv.importId = '';
      render(); toast('Import ' + id + ' rolled back. ' + rec.rollbackNote);
    }, true);
  };
  function docHistoryCard() {
    var list = docImports().slice().reverse();
    if (!list.length) return '';
    return card('Document import history', '<div class="table-wrap"><table class="table table-imp table-dhist"><thead><tr><th>Import</th><th>Date</th><th>Documents</th><th class="num">Invoices</th><th class="num">Outstanding imported</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
      list.map(function (r) {
        var outs = Object.keys((r.planned || {}).byCurrency || {}).sort().map(function (c) { return fmtAmt(c, r.planned.byCurrency[c]); }).join(' · ');
        return '<tr><td><strong>' + esc(r.id) + '</strong></td><td>' + fmtDate(r.importDate) + (r.rolledBackOn ? '<span class="sub">Rolled back ' + fmtDate(r.rolledBackOn) + '</span>' : '') + '</td><td class="wrap small">' + esc((r.documents || []).map(function (d) { return d.name; }).join(', ')) + '</td>' +
          '<td class="num">' + r.invoicesImported + ' new' + (r.invoicesUpdated ? '<span class="sub">' + r.invoicesUpdated + ' updated</span>' : '') + '</td><td class="num">' + esc(outs || '—') + '</td><td>' + statusBadgeImp(r.status) + (r.rollbackNote ? '<span class="sub">' + esc(r.rollbackNote) + '</span>' : '') + '</td>' +
          '<td><div class="actions">' + (r.status !== 'Rolled back' ? btn('View invoices', 'imp-view', { id: r.id, small: true }) + btn('Roll back', 'doc-imp-rollback', { id: r.id, small: true, kind: 'danger-ghost' }) : '') + btn('Summary', 'imp-summary', { id: r.id, small: true, icon: 'download' }) + '</div></td></tr>';
      }).join('') + '</tbody></table></div><p class="muted small">Any document import can be rolled back, as long as no payments, promises, follow-ups or disputes were recorded on its invoices afterwards and no later import changed them. Rolling back removes only what that import added or changed; everything else you did since stays. Imports from Excel or CSV files are listed under Data Import.</p>');
  }
  // Test hooks (used by automated checks; harmless for normal use)
  global.ARDesk = {
    getState: function () { return state; }, getContext: function () { return ctx; }, ui: ui,
    importText: function (text, name) { handleImportText(text, name || 'test.csv'); },
    imp: function () { return imp; }, docs: function () { return docs; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
