const $ = (id) => document.getElementById(id);
let conversationId = null;
let closed = false;

async function api(path, options) {
  const response = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  const text = await response.text();
  if (!response.ok) throw new Error(text || String(response.status));
  return text ? JSON.parse(text) : {};
}

function bubble(role, text, at = new Date()) {
  const el = document.createElement("div");
  el.className = `bubble ${role}`;
  el.textContent = text;
  const time = document.createElement("span");
  time.className = "time";
  time.textContent = at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  el.appendChild(time);
  $("thread").appendChild(el);
  $("thread").scrollTop = $("thread").scrollHeight;
  return el;
}

function typing() {
  const el = document.createElement("div");
  el.className = "bubble agent typing";
  el.innerHTML = `<span class="typing-dots"><span></span><span></span><span></span></span>`;
  $("thread").appendChild(el);
  $("thread").scrollTop = $("thread").scrollHeight;
  return el;
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2200);
}

async function pickAwb() {
  const data = await api("/api/ops/ndr?status=untouched");
  if (!data.rows.length) return null;
  return data.rows[0].awb;
}

async function start() {
  $("thread").innerHTML = "";
  $("banner").innerHTML = "";
  closed = false;
  const params = new URLSearchParams(location.search);
  let awb = params.get("awb");
  if (!awb) {
    awb = await pickAwb();
    if (!awb) {
      $("thread").innerHTML = `<div class="empty">No open NDR events cached. Open the ops console and hit “Sync TMS” first.</div>`;
      return;
    }
    history.replaceState({}, "", `/chat.html?awb=${awb}`);
  }

  try {
    const conversation = await api("/api/conversations", { method: "POST", body: JSON.stringify({ awb }) });
    conversationId = conversation.id;
    $("who").textContent = `Dellivery · ${awb.slice(-6)}`;
    $("status").textContent = `${conversation.reason_code.replaceAll("_", " ").toLowerCase()} · ${conversation.language}`;
    $("lang-pill").textContent = `language: ${conversation.language}`;
    const thread = await api(`/api/conversations/${conversation.id}`);
    if (thread.messages.length) {
      for (const m of thread.messages) bubble(m.role === "customer" ? "customer" : "agent", m.text, new Date(m.created_at));
    } else {
      for (const reply of conversation.replies) bubble("agent", reply);
    }
    if (thread.conversation.status === "closed") markClosed(thread.conversation.outcome);
    if (thread.conversation.handed_off) {
      $("banner").innerHTML = `<div class="banner">Handed to the ops desk.</div>`;
      closed = true;
    }
  } catch (error) {
    $("thread").innerHTML = `<div class="empty">Could not open a conversation: ${error.message.slice(0, 120)}</div>`;
  }
}

function markClosed(outcome) {
  closed = true;
  const labels = {
    reattempt: "Re-attempt booked. The courier will come in the chosen slot.",
    address_update: "Address fixed and a new attempt booked.",
    prepaid: "Payment link sent.",
    rto: "Return marked. Nothing else is needed.",
    opt_out: "Opted out. No further messages will be sent.",
    close_politely: "Conversation closed.",
  };
  $("banner").innerHTML = `<div class="banner ${outcome === "reattempt" || outcome === "address_update" || outcome === "prepaid" ? "good" : ""}">${labels[outcome] ?? "Conversation closed."}</div>`;
}

async function send() {
  const text = $("text").value.trim();
  if (!text || !conversationId || closed) return;
  $("text").value = "";
  bubble("customer", text);
  const dots = typing();
  try {
    const result = await api(`/api/conversations/${conversationId}/messages`, { method: "POST", body: JSON.stringify({ text }) });
    dots.remove();
    for (const reply of result.replies) bubble("agent", reply);
    if (!result.replies.length && result.status !== "active") markClosed(result.outcome);
    if (result.status === "closed") markClosed(result.outcome);
    if (result.status === "handed_off") {
      $("banner").innerHTML = `<div class="banner">Handed to the ops desk.</div>`;
      closed = true;
    }
  } catch (error) {
    dots.remove();
    toast("Send failed: " + error.message.slice(0, 80));
  }
}

$("send").addEventListener("click", send);
$("text").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    send();
  }
});
$("restart").addEventListener("click", () => {
  history.replaceState({}, "", "/chat.html");
  start();
});

await start();
