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
      var paid = sum(p, function (x) { return x.amount; });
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
        lastFollowup: f.length ? f[f.length - 1] : null
      };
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
      total += Math.max(0, inv.amount - paidBefore);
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
    var c = r.customer, inv = r.inv, t = today();
    var greet = 'Dear ' + (c.contact || 'Accounts Payable Team') + ',';
    var sign = '\n\nKind regards,\n\n' + settings.senderName + '\n' + settings.senderTitle + '\n' + settings.companyName + '\n' + settings.companyPhone + ' | ' + settings.companyEmail;
    var block = '\n\n  Invoice number:  ' + inv.id +
      '\n  Invoice date:    ' + fmtDate(inv.invoiceDate) +
      '\n  Due date:        ' + fmtDate(inv.dueDate) +
      '\n  Service:         ' + inv.description +
      (inv.shipmentRef ? '\n  Shipment ref:    ' + inv.shipmentRef : '') +
      (inv.poNumber ? '\n  Your PO:         ' + inv.poNumber : '') +
      '\n  Invoice amount:  ' + fmtHKD(inv.amount) +
      (r.paid > 0 ? '\n  Received so far: ' + fmtHKD(r.paid) : '') +
      '\n  Balance due:     ' + fmtHKD(r.outstanding);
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
          body = greet + '\n\nOur records show that the invoice below is now ' + plural(r.daysOverdue, 'day') + ' past its due date and ' + (r.paid > 0 ? 'a balance of ' + fmtHKD(r.outstanding) + ' remains outstanding.' : 'remains unpaid.');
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
        else if (type === 'handling_charge') mid = 'Thank you for raising your concern about the additional handling charges' + (d.amountInDispute ? ' of ' + fmtHKD(d.amountInDispute) : '') + '. We have reviewed the signed quotation and the terminal and warehouse records for this shipment, and we are sharing them for your review. [Attach supporting documents]' +
          (d.amountInDispute && r.outstanding > d.amountInDispute ? '\n\nWhile this part is being reviewed, would you be able to release the undisputed balance of ' + fmtHKD(round2(r.outstanding - d.amountInDispute)) + '?' : '');
        else if (type === 'incorrect_amount') mid = 'Thank you for letting us know that the invoiced amount does not match your expectation. We are checking the rate confirmation and booking details now and will come back to you with either supporting evidence or a corrected invoice / credit note.';
        else if (type) mid = 'Thank you for sharing your concern about this invoice. We take it seriously and would like to understand the details so that we can agree a fair resolution. Could we arrange a short call this week?';
        else mid = 'I wanted to check whether there is any question about the invoice below that may be holding up payment. If so, please share the details and I will look into it straight away.';
        body = greet + '\n\n' + mid + block + '\n\nPlease let me know if you need anything else from us.' + (type ? ' We appreciate your patience while we resolve this together.' : '');
        break;
      case 'broken_promise':
        if (missedP) {
          subj = 'Invoice ' + inv.id + ' – payment promised for ' + fmtDate(missedP.promisedDate) + ' not yet received';
          body = greet + '\n\nThank you for your earlier confirmation that ' + fmtHKD(missedP.amount) + ' would be paid by ' + fmtDate(missedP.promisedDate) + '. As of today we have not yet received this payment.';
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
          body = greet + '\n\nThank you for your payment of ' + fmtHKD(last.amount) + ' received on ' + fmtDate(last.date) + ' towards the invoice below.' + block +
            '\n\nCould you please let me know when the remaining balance of ' + fmtHKD(r.outstanding) + ' will be paid? If it helps, we are happy to discuss a short payment schedule.';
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
  function parseCSV(text) {
    var rows = [], row = [], field = '', q = false, i = 0;
    text = String(text).replace(/^﻿/, '');
    while (i < text.length) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(field); field = ''; }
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
      if (it.paid > 0) {
        s.counters.pay++;
        s.payments.push({ id: 'PAY' + pad(s.counters.pay, 4), invoiceId: inv.id, date: it.invoiceDate, amount: it.paid, method: 'Imported opening balance', reference: 'CSV import', ts: nowStamp() });
      }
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
    pad: pad, today: today, setToday: function (d) { TODAY_OVERRIDE = d; }, addDays: addDays, diffDays: diffDays, isDateStr: isDateStr,
    fmtDate: fmtDate, weekStart: weekStart, monthStart: monthStart, monthEnd: monthEnd, round2: round2, sum: sum, esc: esc, plural: plural, fmtHKD: fmtHKD,
    generateDemoData: generateDemoData, buildContext: buildContext, computeRisk: computeRisk, recommend: recommend, overdueAsAt: overdueAsAt,
    periodStats: periodStats, generateEmail: generateEmail, parseCSV: parseCSV, toCSV: toCSV, validateInvoiceCSV: validateInvoiceCSV,
    applyInvoiceImport: applyInvoiceImport, invoicesCSV: invoicesCSV, categoryOf: categoryOf, byDate: byDate, nowStamp: nowStamp
  };
  global.ARCore = Core;
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;

  /* =========================================================
   * 7. USER INTERFACE
   * ======================================================= */
  if (typeof document === 'undefined') return; // allows the core to be tested outside a browser

  var C = Core;
  var state = null, ctx = null, storageOK = true;
  var ui = {
    route: 'overview',
    inv: { q: '', ageing: 'all', risk: 'all', customer: 'all', sort: 'days_desc' },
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
    var groups = [['', ['overview']], ['Recovery work', ['invoices', 'assistant', 'customers', 'promises', 'disputes']], ['Insights', ['reports']], ['', ['settings']]];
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
    var isDefault = !f.q && f.ageing === 'all' && f.risk === 'all' && f.customer === 'all';
    var custOpts = [['all', 'All customers']].concat(state.customers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return [c.id, c.name]; }));
    var filters = '<div class="filters">' +
      '<div class="search-field">' + icon('search') + '<input id="inv-q" type="search" placeholder="Search invoice ID, customer, PO or service" value="' + esc(f.q) + '" data-bind="inv.q" aria-label="Search invoices"></div>' +
      '<select id="inv-ageing" data-bind="inv.ageing" aria-label="Filter by overdue period">' + options([['all', 'All invoices'], ['open', 'All unpaid'], ['overdue', 'All overdue'], ['current', 'Current (not yet due)'], ['1-30', '1–30 days overdue'], ['31-60', '31–60 days overdue'], ['61-90', '61–90 days overdue'], ['90+', '90+ days overdue'], ['paid', 'Paid']], f.ageing) + '</select>' +
      '<select id="inv-risk" data-bind="inv.risk" aria-label="Filter by risk">' + options([['all', 'All risk levels'], ['Critical', 'Critical'], ['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low'], ['Settled', 'Settled (paid)']], f.risk) + '</select>' +
      '<select id="inv-cust" data-bind="inv.customer" aria-label="Filter by customer">' + options(custOpts, f.customer) + '</select>' +
      '<select id="inv-sort" data-bind="inv.sort" aria-label="Sort invoices">' + options([['days_desc', 'Sort: most days overdue'], ['days_asc', 'Sort: fewest days overdue'], ['out_desc', 'Sort: largest outstanding'], ['out_asc', 'Sort: smallest outstanding'], ['risk_desc', 'Sort: highest risk'], ['date_desc', 'Sort: newest invoice']], f.sort) + '</select>' +
      btn('Clear filters', 'inv-clear', { kind: 'ghost', disabled: isDefault }) + '</div>';
    var total = C.sum(list, function (r) { return r.outstanding; });
    var summary = '<p class="table-summary">Showing <strong>' + list.length + '</strong> of ' + ctx.rows.length + ' invoices · Outstanding in view: <strong>' + money(total) + '</strong></p>';
    var table;
    if (!state.invoices.length) table = empty('No invoices yet', 'Import a CSV file or load the demo data from Settings.', btn('Import invoices (CSV)', 'import-csv', { kind: 'primary', icon: 'upload' }));
    else if (!list.length) table = empty('No invoices match these filters', 'Try a different search or clear the filters.', btn('Clear filters', 'inv-clear', { kind: 'secondary' }));
    else {
      table = '<div class="table-wrap"><table class="table table-click table-invoices"><thead><tr><th>Invoice / customer</th><th>Due date</th><th class="num">Amount / paid</th>' + sortHead('Outstanding', 'out') + sortHead('Days overdue', 'days') + '<th>Risk</th><th>Recovery status</th><th>Recommended action</th></tr></thead><tbody>' +
        list.map(function (r) {
          return '<tr data-action="open-invoice" data-id="' + r.id + '" tabindex="0"><td class="cell-inv"><span class="inv-id">' + esc(r.id) + '</span><span class="inv-cust">' + esc(r.customer.name) + '</span></td><td class="cell-date">' + fmtDate(r.dueDate) + '<span class="sub">Issued ' + fmtDate(r.invoiceDate) + '</span></td><td class="num cell-amt">' + money(r.amount) + '<span class="sub">Paid ' + money(r.paid) + '</span></td><td class="num"><strong>' + money(r.outstanding) + '</strong></td><td class="num">' + daysText(r) + '</td><td>' + riskBadge(r.risk.category, r.isPaid ? null : r.risk.score) + '</td><td>' + statusBadge(r.status) + '</td><td class="wrap rec-cell">' + esc(r.recommendation.title) + '</td></tr>';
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
      (inv.reviewedDate ? '<dt>Last reviewed</dt><dd>' + fmtDate(inv.reviewedDate) + '</dd>' : '') + '</dl></section>' +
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
        return '<tr data-action="open-invoice" data-id="' + r.id + '" tabindex="0"><td class="mono">' + r.id + '</td><td>' + fmtDate(r.invoiceDate) + '</td><td>' + fmtDate(r.dueDate) + '</td><td class="num">' + money(r.amount) + '</td><td class="num"><strong>' + money(r.outstanding) + '</strong></td><td class="num">' + daysText(r) + '</td><td>' + statusBadge(r.status) + '</td></tr>';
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

  // Test hooks (used by automated checks; harmless for normal use)
  global.ARDesk = {
    getState: function () { return state; }, getContext: function () { return ctx; }, ui: ui,
    importText: function (text, name) { handleImportText(text, name || 'test.csv'); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
