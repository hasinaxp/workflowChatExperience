/* ════════════════════════════════════════════════
   FinOps Copilot — Chat Workflow Engine
   ════════════════════════════════════════════════ */

const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

const chatFeed   = $('#chatFeed');
const chatForm   = $('#chatForm');
const chatInput  = $('#chatInput');
const themeBtn   = $('#themeToggle');
const debugToggle = $('#debugToggle');
let debugMode = false;

/* ── Helpers ── */
function fmt(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
}

function pct(n) {
  const sign = n >= 0 ? '+' : '';
  return sign + n.toFixed(1) + '%';
}

function cls(n) {
  return n >= 0 ? 'positive' : 'negative';
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function scrollBottom() {
  chatFeed.parentElement.scrollTop = chatFeed.parentElement.scrollHeight;
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

/* ── DOM builders ── */

function createMsg(role) {
  const article = document.createElement('article');
  article.className = `msg msg--${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'msg__avatar';
  avatar.textContent = role === 'assistant' ? 'F' : 'U';

  const body = document.createElement('div');
  body.className = 'msg__body';

  const content = document.createElement('div');
  content.className = 'msg__content' + (role === 'assistant' ? ' rich-text gap-md' : '');
  body.appendChild(content);

  article.appendChild(avatar);
  article.appendChild(body);
  return { article, content };
}

/* ── Progress block (collapsible, each step is its own expandable accordion with detail) ── */

function createProgressBlock(label) {
  const block = document.createElement('div');
  block.className = 'progress-block';

  const toggle = document.createElement('button');
  toggle.className = 'progress-block__toggle';
  toggle.type = 'button';
  toggle.innerHTML = `<span>${label}</span>
    <span class="progress-block__summary"></span>
    <span class="progress-block__chevron">▼</span>`;
  toggle.addEventListener('click', () => {
    block.classList.toggle('progress-block--collapsed');
  });

  const body = document.createElement('div');
  body.className = 'progress-block__body';

  const list = document.createElement('div');
  list.className = 'progress-list';
  body.appendChild(list);

  block.appendChild(toggle);
  block.appendChild(body);

  return {
    el: block,
    list,
    _steps: [],

    /**
     * Add a new step. Returns index.
     * detailHTML (optional) — rich HTML to show inside the expandable detail panel.
     */
    addStep(text, detailHTML) {
      const step = document.createElement('div');
      step.className = 'progress-step progress-step--running' + (debugMode ? '' : ' progress-step--detail-closed');

      const header = document.createElement('button');
      header.type = 'button';
      header.className = 'progress-step__header';
      header.innerHTML = `<span class="progress-dot"></span>
        <span class="progress-step__text">${text}</span>
        <span class="progress-step__duration"></span>
        ${detailHTML !== undefined ? '<span class="progress-step__chevron">▼</span>' : ''}`;

      step.appendChild(header);

      // Detail panel (collapsed by default, shown after step completes)
      const detail = document.createElement('div');
      detail.className = 'progress-step__detail';
      step.appendChild(detail);

      // Toggle detail on header click
      header.addEventListener('click', () => {
        step.classList.toggle('progress-step--detail-closed');
      });

      list.appendChild(step);
      this._steps.push({ el: step, header, detail, detailHTML, start: performance.now() });
      scrollBottom();
      return this._steps.length - 1;
    },

    /**
     * Mark a step as completed. Injects detailHTML into the detail panel.
     */
    completeStep(index, status = 'success') {
      const s = this._steps[index];
      if (!s) return;
      const elapsed = ((performance.now() - s.start) / 1000).toFixed(1);

      // Update status classes (keep detail-closed state)
      const wasClosed = s.el.classList.contains('progress-step--detail-closed');
      s.el.className = `progress-step progress-step--${status}${wasClosed ? ' progress-step--detail-closed' : ''}`;
      s.header.querySelector('.progress-step__duration').textContent = elapsed + 's';

      // Inject detail content
      if (s.detailHTML) {
        s.detail.innerHTML = s.detailHTML;
        if (debugMode) {
          s.el.classList.remove('progress-step--detail-closed');
        }
      }

      this._updateSummary();
      scrollBottom();
    },

    _updateSummary() {
      const summary = toggle.querySelector('.progress-block__summary');
      summary.innerHTML = this._steps.map(s => {
        let color = 'var(--dot-pending)';
        if (s.el.classList.contains('progress-step--success')) color = 'var(--dot-success)';
        else if (s.el.classList.contains('progress-step--failure')) color = 'var(--dot-failure)';
        else if (s.el.classList.contains('progress-step--running')) color = 'var(--dot-running)';
        return `<span class="progress-block__summary-dot" style="background:${color}"></span>`;
      }).join('');
    },

    /** Collapse the whole outer block */
    collapse() {
      // Collapse individual step details first
      this._steps.forEach(s => s.el.classList.add('progress-step--detail-closed'));
      block.classList.add('progress-block--collapsed');
    }
  };
}

/* ── Table card builder ── */

function downloadTableCSV(tableEl, filename) {
  const rows = [];
  tableEl.querySelectorAll('tr').forEach(tr => {
    const cells = [];
    tr.querySelectorAll('th, td').forEach(cell => {
      cells.push('"' + cell.textContent.trim().replace(/"/g, '""') + '"');
    });
    rows.push(cells.join(','));
  });
  const csv = rows.join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.replace(/[^a-z0-9]/gi, '_').toLowerCase() + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function createTableCard(title, badge, headers, rows, options = {}) {
  const card = document.createElement('div');
  card.className = 'table-card';

  let headerHTML = '';
  if (title) {
    headerHTML = `<div class="table-card__header">
      <span class="table-card__title">${title}</span>
      <div class="table-card__actions">
        ${badge ? `<span class="table-card__badge">${badge}</span>` : ''}
        <button class="table-card__download" type="button" title="Download as CSV">\u2193 CSV</button>
      </div>
    </div>`;
  }

  const ths = headers.map(h => {
    const isNum = h.startsWith('$') || h.startsWith('#');
    const label = h.replace(/^[\$#]/, '');
    return `<th${isNum ? ' class="num"' : ''}>${label}</th>`;
  }).join('');

  const trs = rows.map(row => {
    const highlight = row._highlight ? ' class="row-highlight"' : '';
    const cells = headers.map((h, i) => {
      const isNum = h.startsWith('$') || h.startsWith('#');
      const raw = row[i];
      let className = isNum ? 'num' : '';
      if (typeof raw === 'object' && raw !== null && raw._cls) {
        className += ' ' + raw._cls;
        return `<td class="${className}">${raw.v}</td>`;
      }
      return `<td class="${className}">${raw}</td>`;
    }).join('');
    return `<tr${highlight}>${cells}</tr>`;
  }).join('');

  card.innerHTML = `${headerHTML}
    <div class="table-wrap">
      <table class="table">
        <thead><tr>${ths}</tr></thead>
        <tbody>${trs}</tbody>
      </table>
    </div>`;

  const dlBtn = card.querySelector('.table-card__download');
  if (dlBtn) {
    dlBtn.addEventListener('click', () => {
      downloadTableCSV(card.querySelector('.table'), title || 'export');
    });
  }

  return card;
}



/* ── Streaming text ── */

async function streamText(container, text, speed = 12) {
  const p = document.createElement('p');
  p.className = 'streaming-cursor';
  container.appendChild(p);
  scrollBottom();

  for (let i = 0; i < text.length; i++) {
    p.textContent += text[i];
    if (i % 3 === 0) {
      scrollBottom();
      await delay(speed);
    }
  }
  p.classList.remove('streaming-cursor');
}

async function streamHTML(container, html, delayMs = 300) {
  await delay(delayMs);
  const div = document.createElement('div');
  div.innerHTML = html;
  while (div.firstChild) {
    container.appendChild(div.firstChild);
  }
  scrollBottom();
}

/* ── Skeleton loader ── */

function showSkeleton(container, type = 'table') {
  const sk = document.createElement('div');
  sk.className = `skeleton skeleton--${type}`;
  container.appendChild(sk);
  scrollBottom();
  return sk;
}

/* ════════════════════════════════════════════════
   WORKFLOW: PnL Analysis Demo
   ════════════════════════════════════════════════ */

function miniTable(headers, rows) {
  const ths = headers.map(h => {
    const isNum = h.startsWith('$') || h.startsWith('#');
    return `<th${isNum ? ' class="num"' : ''}>${h.replace(/^[\$#]/, '')}</th>`;
  }).join('');
  const trs = rows.map(row => {
    const highlight = row._highlight ? ' class="row-highlight"' : '';
    const cells = headers.map((h, i) => {
      const isNum = h.startsWith('$') || h.startsWith('#');
      const raw = row[i];
      let cn = isNum ? 'num' : '';
      if (typeof raw === 'object' && raw !== null && raw._cls) {
        cn += ' ' + raw._cls;
        return `<td class="${cn}">${raw.v}</td>`;
      }
      return `<td class="${cn}">${raw}</td>`;
    }).join('');
    return `<tr${highlight}>${cells}</tr>`;
  }).join('');
  return `<div class="table-card"><div class="table-wrap"><table class="table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div></div>`;
}

const v = (val, isGood) => ({ v: val, _cls: isGood ? 'positive' : 'negative' });

async function runPnlWorkflow(userQuery) {
  const { article, content } = createMsg('assistant');
  chatFeed.appendChild(article);
  scrollBottom();

  const progress = createProgressBlock('Analyzing request…');
  content.appendChild(progress.el);

  /* Step 1 — Parse */
  const s0 = progress.addStep('Parsing query parameters…',
    `<div class="step-reasoning">
      <strong>Extracted parameters:</strong><br>
      Account: <strong>Northern Trust</strong> · Bundle: <strong>Alpha</strong> · Period: <strong>Q1 2026 (Jan 1 – Mar 31)</strong><br>
      Currency: USD · Reporting basis: IFRS · Consolidation: Full
    </div>
    ${miniTable(
      ['Parameter', 'Value'],
      [['Custodian', 'Northern Trust'], ['Bundle', 'Alpha'], ['Start Date', '2026-01-01'], ['End Date', '2026-03-31'], ['Currency', 'USD'], ['Basis', 'IFRS Consolidated']]
    )}`);
  await delay(700);
  progress.completeStep(s0, 'success');

  /* Step 2 — Connect */
  const s1 = progress.addStep('Connecting to custodian data source…',
    `<div class="step-reasoning">
      Authenticated via service principal <strong>svc-finops-prod</strong>.<br>
      Endpoint: <code>custodian-api.atlas.internal/v2</code> · Latency: 42ms · TLS 1.3
    </div>
    ${miniTable(
      ['Source', 'Status', 'Latency'],
      [['GL Ledger', '<span class="highlight-good">Connected</span>', '42ms'],
       ['Budget Cube', '<span class="highlight-good">Connected</span>', '38ms'],
       ['Cost Center Map', '<span class="highlight-good">Connected</span>', '29ms']]
    )}`);
  await delay(900);
  progress.completeStep(s1, 'success');

  /* Step 3 — Fetch */
  const s2 = progress.addStep('Fetching position-level transactions…',
    `<div class="step-reasoning">
      Retrieved <strong>24,817 transactions</strong> across 6 cost centers.<br>
      Date range validated. No gaps detected in the ledger sequence.
    </div>
    ${miniTable(
      ['Cost Center', '#Transactions', '$Total Volume'],
      [['CC-110 Sales', '8,412', fmt(4950000)],
       ['CC-205 Operations', '6,203', fmt(3120000)],
       ['CC-310 Marketing', '3,891', fmt(1840000)],
       ['CC-415 G&A', '2,744', fmt(980000)],
       ['CC-520 R&D', '2,105', fmt(815000)],
       ['CC-630 Engineering', '1,462', fmt(690000)]]
    )}`);
  await delay(1100);
  progress.completeStep(s2, 'success');

  /* Step 4 — Aggregate */
  const s3 = progress.addStep('Aggregating PnL by line item…',
    `<div class="step-reasoning">
      Grouped transactions into standard P&L line items. Applied intercompany elimination rules.
      <strong>5 line items</strong> with material variances identified.
    </div>
    ${miniTable(
      ['Line Item', '$Actual', '$Budget', '$Variance', '$Var %'],
      [['Revenue', fmt(12850000), fmt(12100000), v(fmt(750000), true), v(pct(6.2), true)],
       ['Cost of Revenue', fmt(6980000), fmt(6720000), v(fmt(-260000), false), v(pct(-3.9), false)],
       ['Gross Profit', fmt(5870000), fmt(5380000), v(fmt(490000), true), v(pct(9.1), true)],
       ['SG&A', fmt(2550000), fmt(2340000), v(fmt(-210000), false), v(pct(-9.0), false)],
       ['R&D', fmt(412000), fmt(395000), v(fmt(-17000), false), v(pct(-4.3), false)],
       ['Depreciation', fmt(189000), fmt(192000), v(fmt(3000), true), v(pct(1.6), true)],
       ['<strong>EBITDA</strong>', '<strong>' + fmt(3320000) + '</strong>', '<strong>' + fmt(3040000) + '</strong>', v('<strong>' + fmt(280000) + '</strong>', true), v('<strong>' + pct(9.2) + '</strong>', true)],
       ['<strong>Net Income</strong>', '<strong>' + fmt(2718000) + '</strong>', '<strong>' + fmt(2453000) + '</strong>', v('<strong>' + fmt(265000) + '</strong>', true), v('<strong>' + pct(10.8) + '</strong>', true)]]
    )}`);
  await delay(900);
  progress.completeStep(s3, 'success');

  /* Step 5 — Variance analysis */
  const s4 = progress.addStep('Running variance analysis…',
    `<div class="step-reasoning">
      Applied ±5% materiality threshold. <span class="highlight-bad">2 critical overruns</span> detected,
      <span class="highlight-good">3 favorable</span> items identified.
    </div>
    ${miniTable(
      ['Department', 'Account', '$Actual', '$Budget', '$Variance', 'Status'],
      [['EMEA Sales', 'Discount Allowances', fmt(892000), fmt(640000), v(fmt(-252000), false), '⚠ Over budget'],
       ['Data Platform', 'Cloud Infrastructure', fmt(318000), fmt(232000), v(fmt(-86000), false), '⚠ Over budget'],
       ['Operations', 'Temp Labor', fmt(405000), fmt(390000), v(fmt(-15000), false), 'Monitoring'],
       ['Marketing', 'Digital Spend', fmt(212000), fmt(248000), v(fmt(36000), true), '✓ Under budget'],
       ['G&A', 'Travel & Events', fmt(78000), fmt(120000), v(fmt(42000), true), '✓ Under budget'],
       ['Engineering', 'Contractor Svcs', fmt(195000), fmt(200000), v(fmt(5000), true), '✓ On track']]
    )}`);
  await delay(800);
  progress.completeStep(s4, 'success');

  /* Step 6 — Generate insights */
  const s5 = progress.addStep('Generating narrative insights…',
    `<div class="step-reasoning">
      Synthesized findings from aggregation + variance passes. Identified <strong>2 action items</strong> and <strong>2 positive signals</strong>.
    </div>`);
  await delay(600);
  progress.completeStep(s5, 'success');

  // Auto-collapse progress block
  await delay(500);
  progress.collapse();

  /* ── Final output: markdown response + tables ── */
  await streamText(content,
    'Here is the PnL analysis for Bundle Alpha under Northern Trust, Q1 2026 (Jan 1 – Mar 31).');

  await streamHTML(content, `
    <h2>Overall Assessment</h2>
    <p>Bundle Alpha closed Q1 with a net income of <span class="highlight-good">$2.72M</span>,
    exceeding budget by <span class="highlight-good">10.8%</span>. Revenue growth was driven primarily by strong volume
    in the APAC and Americas regions.</p>

    <h3>Areas of Concern</h3>
    <ul>
      <li><span class="highlight-bad">EMEA discount allowances</span> exceeded budget by <span class="highlight-bad">$252K (39.4%)</span>.
        The regional sales team applied aggressive pricing on 3 enterprise renewals without escalation.
        <em>Recommendation: reinstate deal-desk approval for discounts exceeding 12%.</em></li>
      <li><span class="highlight-bad">Cloud infrastructure</span> costs ran <span class="highlight-bad">$86K over budget</span>,
        primarily from unscheduled analytics workloads. Rightsizing and idle-shutdown policies are
        recommended by end of April.</li>
    </ul>

    <h3>Positive Signals</h3>
    <ul>
      <li><span class="highlight-good">Marketing</span> came in $36K under budget while maintaining lead pipeline targets — strong efficiency.</li>
      <li><span class="highlight-good">Operations automation</span> initiative saved an estimated $110K in labor costs, already above the quarterly target.</li>
    </ul>
  `, 200);

  content.appendChild(createTableCard('PnL Summary', 'Q1 2026',
    ['Line Item', '$Actual', '$Budget', '$Variance', '$Var %'],
    [['Revenue', fmt(12850000), fmt(12100000), v(fmt(750000), true), v(pct(6.2), true)],
     ['Cost of Revenue', fmt(6980000), fmt(6720000), v(fmt(-260000), false), v(pct(-3.9), false)],
     ['Gross Profit', fmt(5870000), fmt(5380000), v(fmt(490000), true), v(pct(9.1), true)],
     ['SG&A', fmt(2550000), fmt(2340000), v(fmt(-210000), false), v(pct(-9.0), false)],
     ['R&D', fmt(412000), fmt(395000), v(fmt(-17000), false), v(pct(-4.3), false)],
     ['Depreciation', fmt(189000), fmt(192000), v(fmt(3000), true), v(pct(1.6), true)],
     ['<strong>EBITDA</strong>', '<strong>' + fmt(3320000) + '</strong>', '<strong>' + fmt(3040000) + '</strong>', v('<strong>' + fmt(280000) + '</strong>', true), v('<strong>' + pct(9.2) + '</strong>', true)],
     ['<strong>Net Income</strong>', '<strong>' + fmt(2718000) + '</strong>', '<strong>' + fmt(2453000) + '</strong>', v('<strong>' + fmt(265000) + '</strong>', true), v('<strong>' + pct(10.8) + '</strong>', true)]]
  ));
  scrollBottom();
  await delay(200);

  content.appendChild(createTableCard('Variance Flags', '±5% threshold',
    ['Department', 'Account', '$Actual', '$Budget', '$Variance', 'Status'],
    [['EMEA Sales', 'Discount Allowances', fmt(892000), fmt(640000), v(fmt(-252000), false), '⚠ Over budget'],
     ['Data Platform', 'Cloud Infrastructure', fmt(318000), fmt(232000), v(fmt(-86000), false), '⚠ Over budget'],
     ['Marketing', 'Digital Spend', fmt(212000), fmt(248000), v(fmt(36000), true), '✓ Under budget'],
     ['G&A', 'Travel & Events', fmt(78000), fmt(120000), v(fmt(42000), true), '✓ Under budget']]
  ));
  scrollBottom();

  await streamHTML(content, `
    <hr>
    <p><strong>Next steps:</strong> I can drill deeper into any line item, run a month-over-month trend,
    or generate a board-ready summary. Just ask.</p>
  `, 200);
}

/* ════════════════════════════════════════════════
   WORKFLOW: Variance Analysis Demo
   ════════════════════════════════════════════════ */

async function runVarianceWorkflow(userQuery) {
  const { article, content } = createMsg('assistant');
  chatFeed.appendChild(article);
  scrollBottom();

  const progress = createProgressBlock('Running variance analysis…');
  content.appendChild(progress.el);

  const s0 = progress.addStep('Identifying accounts with significant deviations…',
    `<div class="step-reasoning">
      Scanned <strong>148 accounts</strong> across 4 custodians. Applied ±5% materiality threshold.
      <span class="highlight-bad">12 accounts breached threshold</span>.
    </div>
    ${miniTable(
      ['Custodian', '#Accounts', '#Flagged'],
      [['Northern Trust', '42', '4'], ['State Street', '38', '3'], ['BNY Mellon', '35', '3'], ['JP Morgan', '33', '2']]
    )}`);
  await delay(800);
  progress.completeStep(s0, 'success');

  const s1 = progress.addStep('Pulling historical actuals for comparison…',
    `<div class="step-reasoning">
      Loaded 12-month trailing actuals for flagged accounts. Baseline period: Feb 2025 – Jan 2026.
    </div>
    ${miniTable(
      ['Account', '$12M Avg', '$Current', '$Delta'],
      [['EMEA Discounts', fmt(620000), fmt(892000), v(fmt(-272000), false)],
       ['Cloud Infra', fmt(210000), fmt(318000), v(fmt(-108000), false)],
       ['FX Translation', fmt(98000), fmt(142000), v(fmt(-44000), false)]]
    )}`);
  await delay(700);
  progress.completeStep(s1, 'success');

  const s2 = progress.addStep('Computing period-over-period deltas…',
    `<div class="step-reasoning">
      Calculated MoM and QoQ deltas. <span class="highlight-bad">EMEA Discounts</span> showed +39.4% spike vs budget — largest deviation.
    </div>`);
  await delay(600);
  progress.completeStep(s2, 'success');

  const s3 = progress.addStep('Ranking by materiality threshold…',
    `<div class="step-reasoning">
      Ranked by absolute variance magnitude. Top 2 overruns account for <span class="highlight-bad">71% of total unfavorable variance</span>.
    </div>
    ${miniTable(
      ['Custodian', 'Account', '$Actual', '$Budget', '$Var %', 'Materiality'],
      [['Northern Trust', 'EMEA Discounts', fmt(892000), fmt(640000), v(pct(-39.4), false), 'Critical'],
       ['Northern Trust', 'Cloud Infra', fmt(318000), fmt(232000), v(pct(-37.1), false), 'High'],
       ['State Street', 'FX Translation', fmt(142000), fmt(105000), v(pct(-35.2), false), 'High'],
       ['BNY Mellon', 'Legal Fees', fmt(89000), fmt(72000), v(pct(-23.6), false), 'Medium'],
       ['JP Morgan', 'Settlement Costs', fmt(64000), fmt(55000), v(pct(-16.4), false), 'Medium'],
       ['State Street', 'Marketing', fmt(48000), fmt(68000), v(pct(29.4), true), 'Favorable'],
       ['Northern Trust', 'T&E', fmt(78000), fmt(120000), v(pct(35.0), true), 'Favorable']]
    )}`);
  await delay(700);
  progress.completeStep(s3, 'success');

  const s4 = progress.addStep('Formatting results…',
    `<div class="step-reasoning">Compiled final report with KPIs and narrative summary.</div>`);
  await delay(400);
  progress.completeStep(s4, 'success');

  await delay(400);
  progress.collapse();

  await streamText(content,
    'Variance analysis across all custodian accounts for January 2026. Showing accounts that exceeded the ±5% materiality threshold.');

  await streamHTML(content, `
    <h2>Summary</h2>
    <p>Of <strong>148 accounts</strong> analyzed across 4 custodians, <span class="highlight-bad">12 breached the ±5% materiality threshold</span>.
    The two largest overruns — EMEA discount allowances and cloud infrastructure — account for
    <span class="highlight-bad">71% of total unfavorable variance</span>.</p>

    <h3>Key Findings</h3>
    <ul>
      <li><span class="highlight-bad">EMEA Discounts</span> — $252K over budget (39.4%), largest single overrun</li>
      <li><span class="highlight-bad">Cloud Infrastructure</span> — $86K over budget (37.1%), unplanned analytics workloads</li>
      <li><span class="highlight-good">Marketing & T&E</span> — combined $78K under budget, offsetting overruns</li>
      <li>Net position: <span class="highlight-good">+$94K favorable</span> overall</li>
    </ul>
  `, 200);

  content.appendChild(createTableCard('Flagged Accounts', '±5% threshold',
    ['Custodian', 'Account', '$Actual', '$Budget', '$Var %', 'Materiality'],
    [['Northern Trust', 'EMEA Discounts', fmt(892000), fmt(640000), v(pct(-39.4), false), 'Critical'],
     ['Northern Trust', 'Cloud Infra', fmt(318000), fmt(232000), v(pct(-37.1), false), 'High'],
     ['State Street', 'FX Translation', fmt(142000), fmt(105000), v(pct(-35.2), false), 'High'],
     ['BNY Mellon', 'Legal Fees', fmt(89000), fmt(72000), v(pct(-23.6), false), 'Medium'],
     ['JP Morgan', 'Settlement Costs', fmt(64000), fmt(55000), v(pct(-16.4), false), 'Medium'],
     ['State Street', 'Marketing', fmt(48000), fmt(68000), v(pct(29.4), true), 'Favorable'],
     ['Northern Trust', 'T&E', fmt(78000), fmt(120000), v(pct(35.0), true), 'Favorable']]
  ));
  scrollBottom();

  await streamHTML(content, `
    <hr>
    <p>Would you like me to generate action items for the flagged accounts, or trace the root cause on a specific line?</p>
  `, 200);
}

/* ════════════════════════════════════════════════
   WORKFLOW: Margin Comparison Demo
   ════════════════════════════════════════════════ */

async function runMarginWorkflow(userQuery) {
  const { article, content } = createMsg('assistant');
  chatFeed.appendChild(article);
  scrollBottom();

  const progress = createProgressBlock('Comparing margin trends…');
  content.appendChild(progress.el);

  const s0 = progress.addStep('Loading Bundle Gamma historical data…',
    `<div class="step-reasoning">
      Retrieved <strong>6 monthly snapshots</strong> (Oct 2025 – Mar 2026) for Bundle Gamma.
      Revenue range: ${fmt(3980000)} – ${fmt(4820000)}.
    </div>
    ${miniTable(
      ['Month', '$Revenue', '$COGS', '$Gross Profit'],
      [['Oct 2025', fmt(4120000), fmt(3005000), fmt(1115000)],
       ['Nov 2025', fmt(4350000), fmt(3140000), fmt(1210000)],
       ['Dec 2025', fmt(3980000), fmt(2910000), fmt(1070000)],
       ['Jan 2026', fmt(4510000), fmt(3193000), fmt(1317000)],
       ['Feb 2026', fmt(4680000), fmt(3295000), fmt(1385000)],
       ['Mar 2026', fmt(4820000), fmt(3385000), fmt(1435000)]]
    )}`);
  await delay(800);
  progress.completeStep(s0, 'success');

  const s1 = progress.addStep('Loading Bundle Delta historical data…',
    `<div class="step-reasoning">
      Retrieved <strong>6 monthly snapshots</strong> for Bundle Delta.
      Revenue range: ${fmt(3710000)} – ${fmt(4230000)}. <span class="highlight-warn">COGS trending upward.</span>
    </div>
    ${miniTable(
      ['Month', '$Revenue', '$COGS', '$Gross Profit'],
      [['Oct 2025', fmt(3890000), fmt(2995000), fmt(895000)],
       ['Nov 2025', fmt(3920000), fmt(3035000), fmt(885000)],
       ['Dec 2025', fmt(3710000), fmt(2879000), fmt(831000)],
       ['Jan 2026', fmt(4010000), fmt(3135000), fmt(875000)],
       ['Feb 2026', fmt(4100000), fmt(3219000), fmt(881000)],
       ['Mar 2026', fmt(4230000), fmt(3329000), fmt(901000)]]
    )}`);
  await delay(750);
  progress.completeStep(s1, 'success');

  const s2 = progress.addStep('Aligning time periods…',
    `<div class="step-reasoning">
      Both bundles have complete data for the 6-month window. No missing periods. Calendar aligned.
    </div>`);
  await delay(500);
  progress.completeStep(s2, 'success');

  const s3 = progress.addStep('Computing gross and net margins…',
    `<div class="step-reasoning">
      Gamma average margin: <span class="highlight-good">28.4%</span> (+1.2 pts trend).<br>
      Delta average margin: <span class="highlight-bad">22.1%</span> (−0.8 pts trend).<br>
      Spread widening from 4.1 pts to 8.5 pts.
    </div>
    ${miniTable(
      ['Month', '$Gamma Margin %', '$Delta Margin %', '$Spread'],
      [['Oct 2025', '27.1%', '23.0%', v('4.1 pts', true)],
       ['Nov 2025', '27.8%', '22.6%', v('5.2 pts', true)],
       ['Dec 2025', '26.9%', '22.4%', v('4.5 pts', true)],
       ['Jan 2026', '29.2%', '21.8%', v('7.4 pts', true)],
       ['Feb 2026', '29.6%', '21.5%', v('8.1 pts', true)],
       ['Mar 2026', '29.8%', '21.3%', v('8.5 pts', true)]]
    )}`);
  await delay(700);
  progress.completeStep(s3, 'success');

  const s4 = progress.addStep('Building comparison matrix…',
    `<div class="step-reasoning">Final comparison table compiled. Ready to render summary.</div>`);
  await delay(400);
  progress.completeStep(s4, 'success');

  await delay(400);
  progress.collapse();

  await streamText(content,
    'Margin comparison for Bundle Gamma vs Bundle Delta over the last 6 months (Oct 2025 – Mar 2026).');

  await streamHTML(content, `
    <h2>Analysis</h2>
    <h3>Bundle Gamma — Expanding</h3>
    <p><span class="highlight-good">Consistent margin expansion</span> over the period,
    climbing from 27.1% to 29.8% — a <span class="highlight-good">+2.7 pt improvement</span> driven by
    favorable product mix and renegotiated vendor terms in Q1.</p>

    <h3>Bundle Delta — Compressing</h3>
    <p><span class="highlight-bad">Margin compression of -1.7 pts</span>,
    primarily due to rising input costs in the materials segment and an unfavorable FX translation
    impact from EUR-denominated contracts.</p>

    <h3>Observations</h3>
    <ul>
      <li>Gamma avg margin: <span class="highlight-good">28.4%</span> (+1.2 pts trend)</li>
      <li>Delta avg margin: <span class="highlight-bad">22.1%</span> (−0.8 pts trend)</li>
      <li>Spread <span class="highlight-warn">widened from 4.1 pts to 8.5 pts</span> — divergent operational efficiency</li>
    </ul>
  `, 200);

  content.appendChild(createTableCard('Monthly Margin Comparison', 'Oct 2025 – Mar 2026',
    ['Month', '$Gamma Margin %', '$Delta Margin %', '$Spread'],
    [['Oct 2025', '27.1%', '23.0%', v('4.1 pts', true)],
     ['Nov 2025', '27.8%', '22.6%', v('5.2 pts', true)],
     ['Dec 2025', '26.9%', '22.4%', v('4.5 pts', true)],
     ['Jan 2026', '29.2%', '21.8%', v('7.4 pts', true)],
     ['Feb 2026', '29.6%', '21.5%', v('8.1 pts', true)],
     ['Mar 2026', '29.8%', '21.3%', v('8.5 pts', true)]]
  ));
  scrollBottom();

  await streamHTML(content, `
    <hr>
    <p>Recommend a deep-dive into Delta's cost structure to identify corrective actions. I can break this down by cost center or vendor if needed.</p>
  `, 200);
}

// 

/* ════════════════════════════════════════════════
   WORKFLOW: Failure demo (shows red dots)
   ════════════════════════════════════════════════ */

async function runFailureDemo(userQuery) {
  const { article, content } = createMsg('assistant');
  chatFeed.appendChild(article);
  scrollBottom();

  const progress = createProgressBlock('Processing request…');
  content.appendChild(progress.el);

  /* Step 1 — Parse */
  const s0 = progress.addStep('Parsing parameters…',
    `<div class="step-reasoning">Extracted account and date parameters from query. Validated format.</div>`);
  await delay(500);
  progress.completeStep(s0, 'success');

  /* Step 2 — Auth failure */
  const s1 = progress.addStep('Authenticating with custodian API…',
    `<div class="step-reasoning">
      <strong>Error: OAuth token expired</strong><br>
      Service principal <code>svc-finops-prod</code> token expired at 08:47 UTC.
      Attempting re-authentication via Azure AD.
    </div>
    ${miniTable(
      ['Credential', 'Status', 'Detail'],
      [['svc-finops-prod', 'Expired', 'Token TTL exceeded by 27 min'],
       ['svc-finops-fallback', 'Attempting…', 'Azure AD refresh grant']]
    )}`);
  await delay(1000);
  progress.completeStep(s1, 'failure');

  /* Step 3 — Re-auth */
  const s2 = progress.addStep('Re-authenticating with fallback credentials…',
    `<div class="step-reasoning">
      Fallback service principal <code>svc-finops-fallback</code> authenticated successfully.
      New token issued, valid for 3600s.
    </div>`);
  await delay(700);
  progress.completeStep(s2, 'success');

  /* Step 4 — Connection refused */
  const s3 = progress.addStep('Connecting to primary data source…',
    `<div class="step-reasoning">
      <strong>Error: Connection refused</strong><br>
      Primary endpoint <code>custodian-api.atlas.internal:443</code> returned ECONNREFUSED.
      Upstream maintenance window may be in effect (scheduled 08:00–10:00 UTC).
    </div>
    ${miniTable(
      ['Endpoint', 'Status', 'Error Code'],
      [['custodian-api.atlas.internal:443', 'Refused', 'ECONNREFUSED'],
       ['custodian-api-dr.atlas.internal:443', 'Queued', '—']]
    )}`);
  await delay(1200);
  progress.completeStep(s3, 'failure');

  /* Step 5 — Rate limited */
  const s4 = progress.addStep('Failing over to disaster recovery endpoint…',
    `<div class="step-reasoning">
      <strong>Error: Rate limited</strong><br>
      DR endpoint returned HTTP 429. Current rate: 312 req/min (limit: 300). Backoff: 8s.
    </div>
    ${miniTable(
      ['Endpoint', 'Status', 'Detail'],
      [['custodian-api-dr.atlas.internal:443', 'Rate Limited', 'HTTP 429 — retry after 8s']]
    )}`);
  await delay(900);
  progress.completeStep(s4, 'failure');

  /* Step 6 — Retry succeeds */
  const s5 = progress.addStep('Retrying with exponential backoff (attempt 2/3)…',
    `<div class="step-reasoning">
      Connected to DR endpoint after 8s backoff. Latency: 340ms (elevated).
      Retrieved <strong>14,208 of 18,204 expected records</strong>. Partial dataset.
    </div>
    ${miniTable(
      ['Source', 'Status', 'Records', 'Expected', 'Coverage'],
      [['DR Endpoint', 'Connected', '14,208', '18,204', '78.1%']]
    )}`);
  await delay(1100);
  progress.completeStep(s5, 'success');

  /* Step 7 — Validation issues */
  const s6 = progress.addStep('Validating data integrity…',
    `<div class="step-reasoning">
      <strong>Warning: Schema mismatch on 3 records</strong><br>
      Records from cost center CC-630 contain null values in the <code>settlement_date</code> field.
      These records have been excluded from aggregation.
    </div>
    ${miniTable(
      ['Check', 'Result', 'Detail'],
      [['Record count', 'Partial', '14,208 / 18,204 (78.1%)'],
       ['Schema validation', 'Warning', '3 records with null settlement_date'],
       ['Date range', 'Pass', 'Jan 1 – Jan 31, 2026'],
       ['Currency normalization', 'Pass', 'All values in USD'],
       ['Duplicate detection', 'Pass', '0 duplicates found']]
    )}`);
  await delay(800);
  progress.completeStep(s6, 'failure');

  /* Step 8 — Generate with warnings */
  const s7 = progress.addStep('Generating report from available data…',
    `<div class="step-reasoning">
      Report compiled with degraded dataset. Confidence level: <strong>Medium</strong>.
      Missing data from CC-630 Engineering may affect totals.
    </div>`);
  await delay(600);
  progress.completeStep(s7, 'success');

  await delay(300);
  progress.collapse();

  await streamText(content,
    'Analysis completed with significant data quality issues. Multiple infrastructure failures were encountered during processing.');

  await streamHTML(content, `
    <h2>Incident Summary</h2>
    <p>This request encountered <strong>3 failures</strong> during execution. The primary API endpoint was unavailable
    due to a scheduled maintenance window, and the disaster recovery endpoint was initially rate-limited.</p>

    <h3>Failures Encountered</h3>
    <ul>
      <li><strong>Authentication failure</strong> — OAuth token for <code>svc-finops-prod</code> had expired. Resolved via fallback service principal.</li>
      <li><strong>Primary API unavailable</strong> — <code>custodian-api.atlas.internal</code> returned ECONNREFUSED. Likely caused by scheduled maintenance (08:00–10:00 UTC).</li>
      <li><strong>DR rate limiting</strong> — Disaster recovery endpoint returned HTTP 429. Resolved after 8s exponential backoff.</li>
    </ul>

    <h3>Data Quality Impact</h3>
    <ul>
      <li>Retrieved <strong>14,208 of 18,204 expected records</strong> (78.1% coverage)</li>
      <li><strong>3 records excluded</strong> due to null <code>settlement_date</code> values in CC-630</li>
      <li>Results from Engineering cost center may be incomplete</li>
      <li>Confidence level: <strong>Medium</strong> — recommend re-running after maintenance window closes</li>
    </ul>
  `, 200);

  content.appendChild(createTableCard('Error Log', 'This session',
    ['Timestamp', 'Severity', 'Component', 'Message'],
    [['09:14:02 UTC', 'ERROR', 'Auth', 'OAuth token expired — svc-finops-prod'],
     ['09:14:03 UTC', 'INFO', 'Auth', 'Fallback auth successful — svc-finops-fallback'],
     ['09:14:04 UTC', 'ERROR', 'Network', 'ECONNREFUSED — custodian-api.atlas.internal:443'],
     ['09:14:05 UTC', 'ERROR', 'Network', 'HTTP 429 — custodian-api-dr.atlas.internal:443'],
     ['09:14:13 UTC', 'WARN', 'Network', 'Connected to DR after backoff — latency 340ms'],
     ['09:14:14 UTC', 'WARN', 'Data', 'Partial dataset: 14,208 / 18,204 records'],
     ['09:14:15 UTC', 'WARN', 'Validation', '3 records excluded — null settlement_date in CC-630']]
  ));
  scrollBottom();

  await streamHTML(content, `
    <hr>
    <p><strong>Recommended actions:</strong> Wait for the maintenance window to close (est. 10:00 UTC),
    then re-run this analysis for a complete dataset. I can also attempt to pull the missing CC-630
    records from the replicated cache if you need preliminary results now.</p>
  `, 200);
}

/* ════════════════════════════════════════════════
   ROUTER — pick workflow based on input
   ════════════════════════════════════════════════ */

function routeWorkflow(text) {
  const lower = text.toLowerCase();
  if (lower.includes('variance'))                        return runVarianceWorkflow;
  if (lower.includes('margin') || lower.includes('compare')) return runMarginWorkflow;
  if (lower.includes('error') || lower.includes('fail'))     return runFailureDemo;
  return runPnlWorkflow; // default
}

/* ════════════════════════════════════════════════
   EVENT WIRING
   ════════════════════════════════════════════════ */

let isProcessing = false;

async function handleSubmit(text) {
  if (isProcessing || !text.trim()) return;
  isProcessing = true;

  // Hide starter suggestions after first message
  const sugg = $('#starterSuggestions');
  if (sugg) sugg.remove();

  // User bubble
  const { article: userArticle, content: userContent } = createMsg('user');
  userContent.textContent = text;
  chatFeed.appendChild(userArticle);
  scrollBottom();

  // Route to workflow
  const workflow = routeWorkflow(text);
  await workflow(text);

  isProcessing = false;
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  chatInput.style.height = 'auto';
  handleSubmit(text);
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.dispatchEvent(new Event('submit'));
  }
});

chatInput.addEventListener('input', () => autoGrow(chatInput));

// Suggestion chips
document.addEventListener('click', (e) => {
  const chip = e.target.closest('.suggestion-chip');
  if (!chip) return;
  const prompt = chip.dataset.prompt;
  if (prompt) handleSubmit(prompt);
});

// Theme toggle
if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    const isDark = document.documentElement.dataset.theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'light' : 'dark';
    themeBtn.textContent = isDark ? 'Dark mode' : 'Light mode';
  });
}

// Debug toggle
debugToggle.addEventListener('click', () => {
  debugMode = !debugMode;
  debugToggle.classList.toggle('debug-toggle--on', debugMode);
});

// Keyboard shortcut: Ctrl/Cmd+K to focus input
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
    e.preventDefault();
    chatInput.focus();
  }
});
