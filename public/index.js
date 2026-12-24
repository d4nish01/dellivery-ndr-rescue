const $ = (id) => document.getElementById(id);

async function api(path, options) {
  const response = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

async function loadHealth() {
  try {
    const health = await api("/api/health");
    $("health").innerHTML = `<span class="dot"></span> ${health.evalHooks ? "eval hooks on" : "eval hooks off"} · ${health.llm ? "LLM on" : "deterministic engine"}`;
  } catch {
    $("health").className = "pill bad";
    $("health").textContent = "API unreachable";
  }
}

async function loadMetrics() {
  try {
    const m = await api("/api/ops/metrics");
    $("t-ndr").textContent = m.ndrTotal;
    $("t-rescued").textContent = m.rescued;
    $("t-rescued-hint").textContent = m.rescuedOfContacted;
    // A percentage off three conversations is noise; show the counts instead.
    $("t-rate").textContent = m.rescueRate === null ? `${m.rescued} / ${m.ndrContacted}` : `${Math.round(m.rescueRate * 100)}%`;
    $("t-rate-hint").textContent = m.rescueRate === null ? "sample too small for a rate" : `of ${m.ndrContacted} contacted`;
    $("t-cost").textContent = `₹${Number(m.costPerRescueInr).toFixed(2)}`;
    $("t-cost-hint").textContent = m.costBasis;
  } catch {
    /* metrics are optional on a cold database */
  }
}

async function loadNdr() {
  try {
    const data = await api("/api/ops/ndr?status=untouched");
    if (!data.rows.length) {
      $("ndr-list").innerHTML = `<div class="empty">No open events cached yet. Hit “Sync from TMS”.</div>`;
      return;
    }
    const rows = data.rows.slice(0, 8).map((row) => `
      <tr onclick="location.href='/chat.html?awb=${row.awb}'">
        <td class="mono">${row.awb}</td>
        <td>${row.brand}</td>
        <td><span class="badge amber">${row.reason_code.replaceAll("_", " ").toLowerCase()}</span></td>
        <td>${row.city}</td>
        <td>₹${row.cod_amount}</td>
      </tr>`).join("");
    $("ndr-list").innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>AWB</th><th>Brand</th><th>Reason</th><th>City</th><th>COD</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } catch (error) {
    $("ndr-list").innerHTML = `<div class="empty">Could not load events: ${error.message}</div>`;
  }
}

$("sync").addEventListener("click", async () => {
  $("sync").disabled = true;
  $("sync").textContent = "Syncing…";
  try {
    const result = await api("/api/sync", { method: "POST", body: JSON.stringify({ max_pages: 4 }) });
    await loadNdr();
    await loadMetrics();
    $("sync").textContent = `Synced ${result.events} events`;
  } catch (error) {
    $("sync").textContent = "Sync failed";
  } finally {
    setTimeout(() => { $("sync").disabled = false; $("sync").textContent = "Sync from TMS"; }, 2500);
  }
});

await loadHealth();
await loadMetrics();
await loadNdr();
