const $ = (id) => document.getElementById(id);
let selected = null;

const REASON_LABEL = {
  CUSTOMER_NOT_REACHABLE: "not reachable",
  ADDRESS_ISSUE: "address issue",
  FUTURE_DELIVERY_REQUESTED: "future delivery",
  CUSTOMER_REFUSED: "refused",
  COD_NOT_READY: "COD not ready",
};
const OUTCOME_BADGE = {
  reattempt: ["green", "re-attempt booked"],
  address_update: ["green", "address fixed"],
  prepaid: ["green", "prepaid link sent"],
  rto: ["red", "return marked"],
  opt_out: ["amber", "opted out"],
  close_politely: ["amber", "closed politely"],
  no_promise: ["amber", "no promise made"],
  redirect: ["blue", "redirected"],
  no_reply: ["amber", "no reply"],
};

async function api(path, options) {
  const response = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  const text = await response.text();
  if (!response.ok) throw new Error(text || response.status);
  return text ? JSON.parse(text) : {};
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2200);
}

function time(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function badge(outcome) {
  if (!outcome) return `<span class="badge">in progress</span>`;
  const [tone, label] = OUTCOME_BADGE[outcome] ?? ["", outcome];
  return `<span class="badge ${tone}">${label}</span>`;
}

async function loadMetrics() {
  try {
    const m = await api("/api/ops/metrics");
    $("m-total").textContent = m.ndrTotal;
    $("m-contacted").textContent = m.ndrContacted;
    $("m-rescued").textContent = m.rescued;
    $("m-rto").textContent = m.outcomes.rto ?? 0;
    $("m-actions").textContent = m.tmsActions;
    $("m-reconciled").textContent = m.tmsReconciled;
    $("m-rescued-hint").textContent = m.rescuedOfContacted;
    $("m-cost").textContent = `₹${Number(m.costPerRescueInr).toFixed(2)}`;
    $("m-cost-hint").textContent = m.costBasis;
  } catch { /* ignore */ }
}

async function loadList() {
  const params = new URLSearchParams();
  if ($("f-reason").value) params.set("reason", $("f-reason").value);
  if ($("f-status").value) params.set("status", $("f-status").value);
  if ($("f-city").value) params.set("city", $("f-city").value);
  if ($("f-q").value.trim()) params.set("q", $("f-q").value.trim());

  const data = await api(`/api/ops/ndr?${params.toString()}`);
  const cities = [...new Set(data.rows.map((r) => r.city).filter(Boolean))].sort();
  const citySelect = $("f-city");
  if (citySelect.options.length <= 1) {
    for (const city of cities) citySelect.insertAdjacentHTML("beforeend", `<option value="${city}">${city}</option>`);
  }

  if (!data.rows.length) {
    $("list").innerHTML = `<div class="empty">No events match these filters. Try “Sync TMS”.</div>`;
    return;
  }

  $("list").innerHTML = `
    <div class="table-wrap">
    <table>
      <thead><tr><th>AWB</th><th>Brand</th><th>Reason</th><th>City</th><th>COD</th><th>Outcome</th></tr></thead>
      <tbody>
        ${data.rows.map((row) => `
          <tr data-awb="${row.awb}" class="${selected === row.awb ? "selected" : ""}">
            <td class="mono">${row.awb}</td>
            <td>${row.brand ?? ""}</td>
            <td><span class="badge amber">${REASON_LABEL[row.reason_code] ?? row.reason_code}</span></td>
            <td>${row.city ?? ""}</td>
            <td>₹${row.cod_amount ?? 0}</td>
            <td>${row.conversation_id ? badge(row.outcome) : `<span class="muted">not contacted</span>`}</td>
          </tr>`).join("")}
      </tbody>
    </table>
    </div>`;

  for (const tr of document.querySelectorAll("tbody tr")) {
    tr.addEventListener("click", () => openRow(tr.dataset.awb, data.rows.find((r) => r.awb === tr.dataset.awb)));
  }
}

async function openRow(awb, row) {
  selected = awb;
  for (const tr of document.querySelectorAll("tbody tr")) tr.classList.toggle("selected", tr.dataset.awb === awb);
  const drawer = $("drawer");

  if (!row?.conversation_id) {
    drawer.innerHTML = `
      <div class="card-head"><h2 class="mono">${awb}</h2><div class="spacer"></div>${badge(null)}</div>
      <div class="card-body">
        <p class="sub">No conversation yet for this event.</p>
        <button class="primary" id="start">Start a conversation</button>
      </div>`;
    $("start").addEventListener("click", async () => {
      try {
        await api("/api/conversations", { method: "POST", body: JSON.stringify({ awb }) });
        toast("Conversation opened");
        await loadList();
        const refreshed = await api(`/api/ops/ndr?q=${awb}`);
        const found = refreshed.rows.find((r) => r.awb === awb);
        if (found) openRow(awb, found);
      } catch (error) {
        toast("Could not start: " + error.message.slice(0, 80));
      }
    });
    return;
  }

  const data = await api(`/api/ops/conversations/${row.conversation_id}`);
  const c = data.conversation;
  const messages = data.messages.map((m) => `
    <div class="msg ${m.role}">
      ${escapeHtml(m.text)}
      <span class="meta">${m.role} · ${time(m.created_at)}</span>
    </div>`).join("");

  const actions = data.actions.length
    ? data.actions.map((a) => `
      <li>
        <span class="marker"></span>
        <div>
          <div class="what">${a.action} · ${a.status}${a.attempts > 1 ? ` · ${a.attempts} attempts` : ""}</div>
          <div class="detail mono">${a.idempotency_key.slice(0, 26)}…</div>
        </div>
      </li>`).join("")
    : `<li><span class="marker" style="background:#98a2b3;box-shadow:none"></span><div class="detail">No write-back yet</div></li>`;

  const timeline = data.timeline
    ? data.timeline.events.map((e) => `
      <li>
        <span class="marker"></span>
        <div>
          <div class="what">${e.event}</div>
          <div class="detail">${escapeHtml(e.detail ?? "")} <span class="when">${new Date(e.at).toLocaleString("en-IN")}</span></div>
        </div>
      </li>`).join("")
    : `<li><span class="detail">TMS timeline unavailable right now</span></li>`;

  drawer.innerHTML = `
    <div class="card-head">
      <div>
        <h2 class="mono" style="margin:0">${c.awb}</h2>
        <div class="muted" style="font-size:13px">${c.brand ?? ""} · ${REASON_LABEL[c.reason_code] ?? c.reason_code} · ${c.language}</div>
      </div>
      <div class="spacer"></div>
      ${badge(c.outcome)}
      <span class="badge ${c.handed_off ? "blue" : ""}">${c.handed_off ? "ops handling" : "agent handling"}</span>
    </div>
    <div class="card-body">
      <div class="thread">${messages || `<div class="empty">No messages yet</div>`}</div>
    </div>
    <div class="section">
      <h3>Write-backs to the TMS</h3>
      <ul class="timeline">${actions}</ul>
    </div>
    <div class="section">
      <h3>Courier timeline</h3>
      <ul class="timeline">${timeline}</ul>
    </div>
    <div class="composer">
      <textarea id="ops-text" placeholder="Reply as the desk…"></textarea>
      <button class="primary" id="ops-send">Send</button>
    </div>
    <div class="section" style="display:flex;gap:8px">
      <button id="takeover" class="${c.handed_off ? "" : "primary"}">${c.handed_off ? "Return to agent" : "Take over"}</button>
      <button id="close" class="danger">Close conversation</button>
    </div>`;

  $("ops-send").addEventListener("click", async () => {
    const text = $("ops-text").value.trim();
    if (!text) return;
    await api(`/api/ops/conversations/${c.id}/messages`, { method: "POST", body: JSON.stringify({ text }) });
    $("ops-text").value = "";
    openRow(awb, row);
  });

  $("takeover").addEventListener("click", async () => {
    await api(`/api/ops/conversations/${c.id}/takeover`, { method: "POST", body: JSON.stringify({ on: !c.handed_off }) });
    toast(c.handed_off ? "Returned to the agent" : "You have taken over");
    openRow(awb, row);
  });

  $("close").addEventListener("click", async () => {
    await api(`/api/ops/conversations/${c.id}/close`, { method: "POST", body: "{}" });
    toast("Conversation closed");
    await loadList();
    openRow(awb, row);
  });
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

$("f-reason").addEventListener("change", loadList);
$("f-status").addEventListener("change", loadList);
$("f-city").addEventListener("change", loadList);
$("f-q").addEventListener("input", () => { clearTimeout(window.__q); window.__q = setTimeout(loadList, 250); });
$("f-sync").addEventListener("click", async () => {
  $("f-sync").disabled = true;
  try {
    const result = await api("/api/sync", { method: "POST", body: JSON.stringify({ max_pages: 4 }) });
    toast(`Synced ${result.events} events`);
    await loadMetrics();
    await loadList();
  } catch {
    toast("Sync failed");
  } finally {
    $("f-sync").disabled = false;
  }
});

setInterval(() => { $("clock").textContent = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }); }, 1000);

await loadMetrics();
await loadList();

// Deep link: /ops.html?awb=... opens that conversation straight away.
const wanted = new URLSearchParams(location.search).get("awb");
if (wanted) {
  const found = await api(`/api/ops/ndr?q=${encodeURIComponent(wanted)}`);
  const row = found.rows.find((r) => r.awb === wanted) ?? found.rows[0];
  if (row) openRow(row.awb, row);
}
