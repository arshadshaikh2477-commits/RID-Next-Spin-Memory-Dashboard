(() => {
  const app = document.getElementById("app");
  let hourlyChart = null;
  const state = {
    memory: null,
    dailySpins: [],
    dailyRecords: [],
    dailyReport: null,
    dailyFileName: "",
    mode: "top8",
    manualNumbers: [],
    previousSpin: null,
    analyses: null,
    page: 1,
    pageSize: 100,
    explorerNumber: 1,
    busy: false,
    message: ""
  };

  const formatNumber = value => Number(value || 0).toLocaleString();
  const formatPercent = value => `${Number(value || 0).toFixed(2)}%`;
  const modeLabel = mode => ({ top8: "Top 8", top16: "Top 16", top21: "Top 21", manual: "Manual Set" }[mode] || mode);
  const escapeHtml = value => String(value ?? "").replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]));

  function countEligibleTransitions(spins, previousSpin = null) {
    const valid = RIDNextSpinEngine.validateSpins(spins);
    let count = 0;
    if (Number.isInteger(previousSpin) && previousSpin >= 1 && previousSpin <= 36 && valid.length && valid[0] !== 0) count += 1;
    for (let i = 0; i < valid.length - 1; i += 1) {
      if (valid[i] !== 0 && valid[i + 1] !== 0) count += 1;
    }
    return count;
  }

  function computeHourly(active) {
    if (!active || !active.transitions?.length) return null;
    const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, label: `${String(hour).padStart(2, '0')}:00`, tested: 0, passed: 0 }));
    let hasTimestamp = false;
    active.transitions.forEach(item => {
      if (Number.isInteger(item.hour) && item.hour >= 0 && item.hour <= 23) {
        hasTimestamp = true;
        buckets[item.hour].tested += 1;
        if (item.passed) buckets[item.hour].passed += 1;
      }
    });
    if (!hasTimestamp) return null;
    buckets.forEach(bucket => {
      bucket.failed = bucket.tested - bucket.passed;
      bucket.passRate = bucket.tested ? (bucket.passed / bucket.tested) * 100 : 0;
    });
    return buckets;
  }

  function getBestSixHours(hourly) {
    return (hourly || [])
      .filter(bucket => bucket.tested > 0)
      .sort((a, b) =>
        b.passRate - a.passRate ||
        b.passed - a.passed ||
        b.tested - a.tested ||
        a.hour - b.hour
      )
      .slice(0, 6);
  }

  function render() {
    const active = state.analyses?.[state.mode] || null;
    const memoryBadge = state.memory
      ? `<span class="badge good">Memory ready: ${formatNumber(state.memory.transitionCount)} non-zero transitions</span>`
      : `<span class="badge warn">Historical memory not loaded</span>`;
    const dailyBadge = state.dailySpins.length
      ? `<span class="badge good">Today's file: ${formatNumber(state.dailySpins.length)} imported spins</span>`
      : `<span class="badge">Today's data not loaded</span>`;

    app.innerHTML = `
      <main class="app-shell">
        <section class="hero">
          <div class="brand-row">
            <div class="logo">RID</div>
            <div><h1>Next-Spin Memory Dashboard</h1></div>
          </div>
          <p>Build permanent transition memory from your previous 8–9 months of spins, then test today's results as if you had played the historical Top 8, Top 16, Top 21, or a manually selected number set after every non-zero spin.</p>
          <div class="status-row">${memoryBadge}${dailyBadge}<span class="badge">Immediate next-spin method</span><span class="badge warn">0 excluded</span><span class="badge">Six best hours highlighted</span></div>
        </section>

        <section class="section grid two">
          ${renderHistoricalImporter()}
          ${renderDailyImporter()}
        </section>

        ${state.message ? `<div class="section info-strip ${state.message.startsWith("Error:") ? "error" : "success"}">${escapeHtml(state.message)}</div>` : ""}

        <section class="section panel">
          <div class="panel-head">
            <div>
              <h2><span class="step">3</span>Select the test filter</h2>
              <p>For Top 8/16/21, the predicted set changes automatically according to the current spin. Manual mode uses one fixed set for every transition.</p>
            </div>
          </div>
          <div class="filters">
            ${["top8", "top16", "top21", "manual"].map(mode => `<button class="filter-btn ${state.mode === mode ? "active" : ""}" data-mode="${mode}">${modeLabel(mode)}</button>`).join("")}
          </div>
          ${renderManualSelector()}
        </section>

        ${renderResults(active)}
        ${renderHourlyGraph(active)}
        ${renderComparison()}
        ${renderExplorer()}
        ${renderDetails(active)}
        ${renderByNumber(active)}

        <footer>RID Next-Spin Memory Dashboard v0.1.4 · Number 0 is excluded from all calculations · The 24-hour chart groups transitions by the hour of the current spin in today's file.</footer>
      </main>`;

    bindEvents();
    drawHourlyChart(active);
  }

  function renderHistoricalImporter() {
    const m = state.memory;
    return `<section class="panel">
      <div class="panel-head">
        <div>
          <h2><span class="step">1</span>Historical memory</h2>
          <p>Upload the approximately 300,000 historical spins once. The dashboard builds a 36×36 memory for numbers 1–36. Any transition containing 0 is excluded without joining the numbers on either side of it.</p>
        </div>
      </div>
      <div class="upload-box">
        <div class="file-row">
          <input id="historyFile" class="file-input" type="file" accept=".xlsx,.xls,.xlsm,.csv,.txt" />
          <button id="buildMemory" class="btn primary" ${state.busy ? "disabled" : ""}>Build & Save Memory</button>
        </div>
        <div class="progress-wrap ${state.busy ? "visible" : ""}"><div class="progress-track"><div class="progress-bar"></div></div><div class="progress-text">Reading and processing data… Large files may take several seconds.</div></div>
        <div class="action-row">
          <button id="exportMemory" class="btn secondary small" ${m ? "" : "disabled"}>Export Memory Backup</button>
          <label class="btn secondary small" for="importMemory">Import Memory Backup</label>
          <input id="importMemory" class="hidden" type="file" accept=".json" />
          <button id="clearMemory" class="btn danger small" ${m ? "" : "disabled"}>Clear Saved Memory</button>
        </div>
      </div>
      <div class="info-strip ${m ? "success" : ""}">
        ${m ? `<strong>${escapeHtml(m.sourceFile)}</strong><br>${formatNumber(m.spinCount)} imported spins · ${formatNumber(m.zeroSpinCount)} zero results excluded · ${formatNumber(m.transitionCount)} analyzed transitions · saved ${new Date(m.createdAt).toLocaleString()}` : `No memory is stored yet. Upload the historical file to prepare the dashboard.`}
      </div>
    </section>`;
  }

  function renderDailyImporter() {
    const timestamped = Number(state.dailyReport?.timestampedRecords || 0);
    return `<section class="panel">
      <div class="panel-head">
        <div>
          <h2><span class="step">2</span>Today's spin file</h2>
          <p>Upload today's file. Only direct transitions where both numbers are between 1 and 36 are tested. Number 0 and transitions touching it are excluded.</p>
        </div>
      </div>
      <div class="upload-box">
        <div class="file-row">
          <input id="dailyFile" class="file-input" type="file" accept=".xlsx,.xls,.xlsm,.csv,.txt" />
          <button id="loadDaily" class="btn primary" ${state.busy ? "disabled" : ""}>Load Today's Data</button>
        </div>
        <div class="controls" style="margin-top:13px">
          <label class="checkbox-row"><input id="usePrevious" type="checkbox" ${Number.isInteger(state.previousSpin) ? "checked" : ""}> Include yesterday's final spin so today's first result can also be tested</label>
          <input id="previousSpin" class="input small" type="number" min="1" max="36" placeholder="1–36" value="${Number.isInteger(state.previousSpin) ? state.previousSpin : ""}" ${Number.isInteger(state.previousSpin) ? "" : "disabled"}>
        </div>
      </div>
      <div class="info-strip ${state.dailySpins.length ? "success" : ""}">
        ${state.dailySpins.length ? `<strong>${escapeHtml(state.dailyFileName)}</strong><br>${formatNumber(state.dailySpins.length)} imported spins · ${formatNumber(state.dailySpins.filter(n => n === 0).length)} zero results excluded · ${formatNumber(state.analyses?.top8?.summary.total || countEligibleTransitions(state.dailySpins, state.previousSpin))} testable transitions · ${formatNumber(timestamped)} timestamped rows for hourly graph` : `No daily data is loaded yet.`}
      </div>
    </section>`;
  }

  function renderManualSelector() {
    return `<div class="manual-panel ${state.mode === "manual" ? "visible" : ""}">
      <div class="manual-head">
        <div><strong>Manual number set</strong><div class="help">Selected: ${state.manualNumbers.length} numbers</div></div>
        <div class="action-row" style="margin:0">
          <button id="selectAllManual" class="btn secondary small">Select All</button>
          <button id="clearManual" class="btn secondary small">Clear</button>
        </div>
      </div>
      <div class="number-grid">${Array.from({ length: 36 }, (_, index) => index + 1).map(number => `<button class="number-chip ${state.manualNumbers.includes(number) ? "selected" : ""}" data-manual-number="${number}">${number}</button>`).join("")}</div>
    </div>`;
  }

  function renderResults(active) {
    const s = active?.summary;
    return `<section class="section panel">
      <div class="panel-head">
        <div><h2>${modeLabel(state.mode)} result</h2><p>${state.mode === "manual" ? "Pass = today's next number was inside your fixed manual set." : `Pass = today's actual next number was inside the historical ${modeLabel(state.mode)} list belonging to the current number.`}</p></div>
      </div>
      <div class="stats-grid">
        <div class="stat-card"><div class="label">Transitions tested</div><div class="value">${formatNumber(s?.total)}</div><div class="sub">From today's chronological spins</div></div>
        <div class="stat-card hit"><div class="label">Passed</div><div class="value">${formatNumber(s?.passed)}</div><div class="sub">Inside the selected prediction set</div></div>
        <div class="stat-card miss"><div class="label">Failed</div><div class="value">${formatNumber(s?.failed)}</div><div class="sub">Outside the selected prediction set</div></div>
        <div class="stat-card rate"><div class="label">Pass rate</div><div class="value">${formatPercent(s?.passRate)}</div><div class="sub">Longest pass: ${formatNumber(s?.longestPass)} · miss: ${formatNumber(s?.longestFail)}</div></div>
      </div>
      ${!state.memory || !state.dailySpins.length ? `<div class="empty">Load historical memory and today's data to see results.</div>` : ""}
    </section>`;
  }

  function renderHourlyGraph(active) {
    if (!active || !state.dailySpins.length) return "";
    const hourly = computeHourly(active);
    if (!hourly) {
      return `<section class="section panel"><div class="panel-head"><div><h2>24-hour graph (${modeLabel(state.mode)})</h2><p>This graph appears when today's uploaded file contains readable timestamps.</p></div></div><div class="empty">No valid timestamps were detected in today's file, so the hourly graph cannot be drawn.</div></section>`;
    }
    const bestSix = getBestSixHours(hourly);
    const bestSixHours = new Set(bestSix.map(bucket => bucket.hour));
    const best = bestSix[0] || null;
    return `<section class="section panel">
      <div class="panel-head">
        <div><h2>24-hour graph (${modeLabel(state.mode)})</h2><p>The timeline runs from 00:00 through 23:00 and ends at 00:01. The point above 01:00 represents 00:00–00:59, and the final point above 00:01 represents 23:00–23:59. The six best individual hours are highlighted in red.</p></div>
      </div>
      <div class="stats-grid" style="margin-bottom:14px">
        <div class="stat-card rate"><div class="label">Best hour</div><div class="value">${best ? best.label : '—'}</div><div class="sub">Highest hourly pass rate</div></div>
        <div class="stat-card hit"><div class="label">Best hour passed</div><div class="value">${best ? formatNumber(best.passed) : '0'}</div><div class="sub">Passed transitions in that hour</div></div>
        <div class="stat-card"><div class="label">Best hour tested</div><div class="value">${best ? formatNumber(best.tested) : '0'}</div><div class="sub">Transitions tested in that hour</div></div>
        <div class="stat-card rate"><div class="label">Best hour rate</div><div class="value">${best ? formatPercent(best.passRate) : '0.00%'}</div><div class="sub">Pass rate for the best hour</div></div>
      </div>
      <div class="best-six-strip"><strong>Six best hours:</strong> ${bestSix.length ? bestSix.map((bucket, index) => `<span class="best-six-chip">#${index + 1} ${bucket.label} · ${formatPercent(bucket.passRate)} (${formatNumber(bucket.passed)}/${formatNumber(bucket.tested)})</span>`).join("") : '<span class="muted">No tested hours available.</span>'}</div>
      <div class="chart-wrap"><canvas id="hourlyChart" height="120"></canvas></div>
      <div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>Hour</th><th>Tested</th><th>Passed</th><th>Failed</th><th>Pass rate</th><th>Highlight</th></tr></thead><tbody>${hourly.map(bucket => `<tr class="${bestSixHours.has(bucket.hour) ? 'best-hour-row' : ''}"><td class="pair">${bucket.label}</td><td>${formatNumber(bucket.tested)}</td><td>${formatNumber(bucket.passed)}</td><td>${formatNumber(bucket.failed)}</td><td>${formatPercent(bucket.passRate)}</td><td>${bestSixHours.has(bucket.hour) ? '<span class="best-hour-badge">BEST 6</span>' : '—'}</td></tr>`).join("")}</tbody></table></div>
    </section>`;
  }

  function renderComparison() {
    if (!state.analyses) return "";
    const rows = ["top8", "top16", "top21", "manual"].map(mode => {
      const s = state.analyses[mode].summary;
      return `<tr><td><strong>${modeLabel(mode)}</strong></td><td>${formatNumber(s.total)}</td><td>${formatNumber(s.passed)}</td><td>${formatNumber(s.failed)}</td><td>${formatPercent(s.passRate)}</td><td>${formatNumber(s.longestPass)}</td><td>${formatNumber(s.longestFail)}</td></tr>`;
    }).join("");
    return `<section class="section panel"><div class="panel-head"><div><h2>All-filter comparison</h2><p>All filters are calculated from the same daily transitions.</p></div></div><div class="table-wrap"><table><thead><tr><th>Filter</th><th>Tested</th><th>Passed</th><th>Failed</th><th>Pass Rate</th><th>Longest Pass</th><th>Longest Fail</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }

  function renderExplorer() {
    if (!state.memory) return "";
    const list = state.memory.rankings[state.explorerNumber];
    const total = state.memory.sourceAppearances[state.explorerNumber];
    return `<section class="section panel">
      <div class="panel-head"><div><h2>Historical next-number memory</h2><p>Inspect the full 1–36 non-zero ranking used by the filters for any starting number.</p></div><select id="explorerNumber" class="select">${Array.from({ length: 36 }, (_, index) => index + 1).map(n => `<option value="${n}" ${n === state.explorerNumber ? "selected" : ""}>After ${n}</option>`).join("")}</select></div>
      <div class="info-strip"><strong>${formatNumber(total)}</strong> valid historical transitions started with ${state.explorerNumber}.</div>
      <div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>Rank</th><th>Pair</th><th>Immediate appearances</th><th>Historical percentage</th><th>Included in</th></tr></thead><tbody>${list.map((item, index) => `<tr><td class="rank">#${index + 1}</td><td class="pair">${state.explorerNumber} → ${item.number}</td><td>${formatNumber(item.count)}</td><td>${formatPercent(item.rate)}</td><td>${index < 8 ? "Top 8, 16 & 21" : index < 16 ? "Top 16 & 21" : index < 21 ? "Top 21" : "Outside Top 21"}</td></tr>`).join("")}</tbody></table></div>
    </section>`;
  }

  function renderDetails(active) {
    if (!active || !active.transitions.length) return "";
    const totalPages = Math.max(1, Math.ceil(active.transitions.length / state.pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * state.pageSize;
    const items = active.transitions.slice(start, start + state.pageSize);
    return `<section class="section panel">
      <div class="panel-head"><div><h2>Transition-by-transition results</h2><p>Every current spin is matched with the immediately following spin from today's file.</p></div><select id="pageSize" class="select"><option value="50" ${state.pageSize === 50 ? "selected" : ""}>50 rows</option><option value="100" ${state.pageSize === 100 ? "selected" : ""}>100 rows</option><option value="250" ${state.pageSize === 250 ? "selected" : ""}>250 rows</option></select></div>
      <div class="table-wrap"><table><thead><tr><th>#</th><th>Today's pair</th><th>Hour</th><th>Historical rank</th><th>Historical count</th><th>Historical %</th><th>Prediction set</th><th>Outcome</th></tr></thead><tbody>${items.map(item => `<tr><td>${item.index}${item.boundary ? "*" : ""}</td><td class="pair">${item.current} → ${item.next}</td><td>${escapeHtml(item.hourLabel || 'Unknown')}</td><td class="rank">#${item.historicalRank}</td><td>${formatNumber(item.historicalCount)}</td><td>${formatPercent(item.historicalRate)}</td><td class="muted">${item.predicted.join(", ") || "No numbers selected"}</td><td><span class="status-pill ${item.passed ? "pass" : "fail"}">${item.passed ? "PASS" : "FAIL"}</span></td></tr>`).join("")}</tbody></table></div>
      <div class="pagination"><span>Rows ${formatNumber(start + 1)}–${formatNumber(Math.min(start + state.pageSize, active.transitions.length))} of ${formatNumber(active.transitions.length)}${Number.isInteger(state.previousSpin) ? " · * boundary transition" : ""}</span><div class="action-row" style="margin:0"><button id="prevPage" class="btn secondary small" ${state.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${state.page} / ${totalPages}</span><button id="nextPage" class="btn secondary small" ${state.page >= totalPages ? "disabled" : ""}>Next</button></div></div>
    </section>`;
  }

  function renderByNumber(active) {
    if (!active || !active.byStartingNumber.length) return "";
    return `<section class="section panel"><div class="panel-head"><div><h2>Performance by starting number</h2><p>Shows how the selected filter performed whenever each number appeared as the current spin.</p></div></div><div class="table-wrap"><table><thead><tr><th>Starting number</th><th>Transitions</th><th>Passed</th><th>Failed</th><th>Pass rate</th></tr></thead><tbody>${active.byStartingNumber.map(row => `<tr><td class="pair">${row.number}</td><td>${formatNumber(row.total)}</td><td>${formatNumber(row.passed)}</td><td>${formatNumber(row.failed)}</td><td>${formatPercent(row.passRate)}</td></tr>`).join("")}</tbody></table></div></section>`;
  }

  function drawHourlyChart(active) {
    const canvas = document.getElementById('hourlyChart');
    if (!canvas || !window.Chart) {
      if (hourlyChart) { hourlyChart.destroy(); hourlyChart = null; }
      return;
    }
    const hourly = computeHourly(active);
    if (!hourly) {
      if (hourlyChart) { hourlyChart.destroy(); hourlyChart = null; }
      return;
    }
    if (hourlyChart) hourlyChart.destroy();

    const bestSixHours = new Set(getBestSixHours(hourly).map(bucket => bucket.hour));
    const timelineLabels = [
      '00:00',
      ...Array.from({ length: 23 }, (_, index) => `${String(index + 1).padStart(2, '0')}:00`),
      '23:00',
      '00:01'
    ];

    // The first point is the day-start baseline. Hour 00 is plotted above 01:00,
    // hour 01 above 02:00, and hour 23 above the final 00:01 label.
    const timelineData = [0, ...hourly.map(bucket => Number(bucket.passRate.toFixed(2)))];
    const timelinePointBackground = ['rgba(147,197,253,0.45)', ...hourly.map(bucket => bestSixHours.has(bucket.hour) ? '#ef4444' : '#93c5fd')];
    const timelinePointBorder = ['rgba(96,165,250,0.55)', ...hourly.map(bucket => bestSixHours.has(bucket.hour) ? '#fecaca' : '#60a5fa')];
    const timelinePointRadius = [2, ...hourly.map(bucket => bestSixHours.has(bucket.hour) ? 7 : 4)];
    const timelinePointHoverRadius = [4, ...hourly.map(bucket => bestSixHours.has(bucket.hour) ? 9 : 6)];
    const timelinePointBorderWidth = [1, ...hourly.map(bucket => bestSixHours.has(bucket.hour) ? 2 : 1)];

    const ctx = canvas.getContext('2d');
    hourlyChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: timelineLabels,
        datasets: [{
          label: `${modeLabel(state.mode)} pass rate`,
          data: timelineData,
          borderColor: '#60a5fa',
          backgroundColor: 'rgba(96,165,250,0.18)',
          pointBackgroundColor: timelinePointBackground,
          pointBorderColor: timelinePointBorder,
          pointRadius: timelinePointRadius,
          pointHoverRadius: timelinePointHoverRadius,
          pointBorderWidth: timelinePointBorderWidth,
          tension: 0.25,
          fill: true,
          spanGaps: true
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { left: 0, right: 0 } },
        plugins: {
          legend: { labels: { color: '#dbeafe' } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const index = items?.[0]?.dataIndex ?? 0;
                if (index === 0) return '00:00 · Day start';
                const bucket = hourly[index - 1];
                const endLabel = index === 24 ? '00:01' : `${String(index).padStart(2, '0')}:00`;
                return `${bucket.label}–${endLabel}`;
              },
              label: (context) => {
                if (context.dataIndex === 0) return 'Day-start baseline: 0%';
                const bucket = hourly[context.dataIndex - 1];
                return `${modeLabel(state.mode)}: ${formatPercent(bucket.passRate)} · Passed ${formatNumber(bucket.passed)} / ${formatNumber(bucket.tested)}`;
              }
            }
          }
        },
        scales: {
          x: {
            offset: false,
            bounds: 'ticks',
            ticks: {
              color: '#cbd5e1',
              autoSkip: false,
              maxRotation: 0,
              minRotation: 0,
              font: { size: 11 },
              padding: 8
            },
            grid: { color: 'rgba(148,163,184,0.12)', offset: false }
          },
          y: {
            beginAtZero: true,
            max: 100,
            ticks: { color: '#cbd5e1', callback: value => `${value}%` },
            grid: { color: 'rgba(148,163,184,0.12)' }
          }
        }
      }
    });
  }

  function setBusy(value, message = "") {
    state.busy = value;
    if (message) state.message = message;
    render();
  }

  function recalculate() {
    state.page = 1;
    if (!state.memory || !state.dailyRecords.length) { state.analyses = null; return; }
    state.analyses = RIDNextSpinEngine.analyzeAll(state.memory, state.dailyRecords, state.manualNumbers, state.previousSpin);
  }

  async function buildHistoricalMemory() {
    const input = document.getElementById("historyFile");
    const file = input?.files?.[0];
    if (!file) { state.message = "Error: Choose the historical data file first."; render(); return; }
    setBusy(true);
    await new Promise(resolve => setTimeout(resolve, 50));
    try {
      const parsed = await RIDFileParser.readFile(file);
      const memory = RIDNextSpinEngine.buildMemory(parsed.records, { sourceFile: file.name, importReport: parsed.report });
      await RIDMemoryStore.save(memory);
      state.memory = memory;
      recalculate();
      state.message = `Historical memory saved: ${formatNumber(memory.spinCount)} imported spins, ${formatNumber(memory.zeroSpinCount)} zero results excluded, and ${formatNumber(memory.transitionCount)} analyzed transitions.`;
    } catch (error) {
      state.message = `Error: ${error.message || error}`;
    } finally {
      state.busy = false;
      render();
    }
  }

  async function loadDaily() {
    const input = document.getElementById("dailyFile");
    const file = input?.files?.[0];
    if (!file) { state.message = "Error: Choose today's spin file first."; render(); return; }
    setBusy(true);
    await new Promise(resolve => setTimeout(resolve, 50));
    try {
      const parsed = await RIDFileParser.readFile(file);
      if (parsed.spins.length < 2) throw new Error("Today's file needs at least two valid spins.");
      state.dailySpins = parsed.spins;
      state.dailyRecords = parsed.records;
      state.dailyReport = parsed.report;
      state.dailyFileName = file.name;
      recalculate();
      const zeroCount = parsed.spins.filter(number => number === 0).length;
      state.message = `Today's file loaded: ${formatNumber(parsed.spins.length)} imported spins, ${formatNumber(zeroCount)} zero results excluded, ${formatNumber(state.analyses?.top8?.summary.total || 0)} transitions tested, and ${formatNumber(parsed.report.timestampedRecords || 0)} timestamped rows available for the 24-hour graph.`;
    } catch (error) {
      state.message = `Error: ${error.message || error}`;
    } finally {
      state.busy = false;
      render();
    }
  }

  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function bindEvents() {
    document.getElementById("buildMemory")?.addEventListener("click", buildHistoricalMemory);
    document.getElementById("loadDaily")?.addEventListener("click", loadDaily);

    document.querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => {
      state.mode = button.dataset.mode;
      state.page = 1;
      render();
    }));

    document.querySelectorAll("[data-manual-number]").forEach(button => button.addEventListener("click", () => {
      const number = Number(button.dataset.manualNumber);
      state.manualNumbers = state.manualNumbers.includes(number) ? state.manualNumbers.filter(n => n !== number) : [...state.manualNumbers, number].sort((a, b) => a - b);
      recalculate(); render();
    }));

    document.getElementById("selectAllManual")?.addEventListener("click", () => { state.manualNumbers = Array.from({ length: 36 }, (_, index) => index + 1); recalculate(); render(); });
    document.getElementById("clearManual")?.addEventListener("click", () => { state.manualNumbers = []; recalculate(); render(); });

    document.getElementById("usePrevious")?.addEventListener("change", event => {
      state.previousSpin = event.target.checked ? 1 : null;
      const previousInput = document.getElementById('previousSpin');
      if (previousInput) previousInput.disabled = !event.target.checked;
      recalculate(); render();
    });
    document.getElementById("previousSpin")?.addEventListener("change", event => {
      const value = Number(event.target.value);
      state.previousSpin = Number.isInteger(value) && value >= 1 && value <= 36 ? value : null;
      recalculate(); render();
    });

    document.getElementById("exportMemory")?.addEventListener("click", () => {
      if (state.memory) downloadJson(state.memory, `RID-memory-${new Date().toISOString().slice(0, 10)}.json`);
    });
    document.getElementById("importMemory")?.addEventListener("change", async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const raw = JSON.parse(await file.text());
        const memory = RIDNextSpinEngine.hydrateMemory(raw);
        await RIDMemoryStore.save(memory);
        state.memory = memory;
        recalculate();
        state.message = `Memory backup imported: ${formatNumber(memory.spinCount)} spins; zero excluded from ${formatNumber(memory.transitionCount)} analyzed transitions.`;
      } catch (error) { state.message = `Error: ${error.message || error}`; }
      render();
    });
    document.getElementById("clearMemory")?.addEventListener("click", async () => {
      if (!confirm("Clear the historical memory saved in this browser?")) return;
      await RIDMemoryStore.clear();
      state.memory = null; state.analyses = null; state.message = "Historical memory cleared."; render();
    });

    document.getElementById("explorerNumber")?.addEventListener("change", event => { state.explorerNumber = Number(event.target.value); render(); });
    document.getElementById("pageSize")?.addEventListener("change", event => { state.pageSize = Number(event.target.value); state.page = 1; render(); });
    document.getElementById("prevPage")?.addEventListener("click", () => { state.page = Math.max(1, state.page - 1); render(); });
    document.getElementById("nextPage")?.addEventListener("click", () => { state.page += 1; render(); });
  }

  async function init() {
    render();
    try {
      const saved = await RIDMemoryStore.load();
      if (saved) {
        state.memory = RIDNextSpinEngine.hydrateMemory(saved);
        await RIDMemoryStore.save(state.memory);
        state.message = `Saved historical memory restored automatically: ${formatNumber(state.memory.transitionCount)} non-zero transitions; 0 excluded.`;
      }
    } catch (error) {
      state.message = `Error: Could not restore saved memory. ${error.message || error}`;
    }
    render();
  }

  init();
})();
