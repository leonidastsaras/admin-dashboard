const $ = (id) => document.getElementById(id);
const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" }).format(n);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let products = [];
let editingId = null, deletingId = null, toastTimer;

/* ---------- API ---------- */
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || "Request failed"); e.details = data.errors; throw e; }
  return data;
}
async function refresh() {
  try { products = await api("GET", "/api/products"); render(); }
  catch (e) { toast("Could not load products: " + e.message); }
}

function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
}

/* ---------- Render ---------- */
function render() {
  const q = $("search").value.trim().toLowerCase();
  const list = products.filter((p) => (p.name + " " + p.description).toLowerCase().includes(q));
  $("rows").innerHTML = list.length ? list.map((p) => `
    <tr>
      <td>${esc(p.id)}</td>
      <td><div class="thumb"><span>${esc((p.name || "?")[0].toUpperCase())}</span>${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</div></td>
      <td><strong>${esc(p.name)}</strong></td>
      <td>${esc(p.description)}</td>
      <td class="r">${money(p.price)}</td>
      <td class="r"><button class="link" data-edit="${esc(p.id)}">Edit</button><button class="link del" data-del="${esc(p.id)}">Delete</button></td>
    </tr>`).join("") : `<tr><td colspan="6" class="empty">No products found</td></tr>`;
  const total = products.reduce((s, p) => s + Number(p.price || 0), 0);
  $("sCount").textContent = products.length;
  $("sAvg").textContent = products.length ? money(total / products.length) : "—";
  $("sTotal").textContent = money(total);
  $("jsonOut").textContent = JSON.stringify(products, null, 2);
}

/* ---------- Tabs & dialogs ---------- */
document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === b));
  $("pProducts").hidden = b.dataset.tab !== "products";
  $("pJson").hidden = b.dataset.tab !== "json";
}));
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

/* Run an async action with the button disabled to prevent double submits */
async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

/* ---------- Create / edit ---------- */
function openForm(p) {
  editingId = p ? p.id : null;
  $("formTitle").textContent = p ? "Edit product #" + p.id : "New product";
  $("fName").value = p ? p.name : ""; $("fDesc").value = p ? p.description : "";
  $("fImg").value = p ? p.image : ""; $("fPrice").value = p ? p.price : "";
  ["eName", "eDesc", "ePrice"].forEach((id) => ($(id).textContent = ""));
  $("formDlg").showModal(); $("fName").focus();
}
$("addBtn").addEventListener("click", () => openForm(null));
$("saveBtn").addEventListener("click", (e) => busy(e.currentTarget, async () => {
  const payload = { name: $("fName").value, description: $("fDesc").value, image: $("fImg").value, price: $("fPrice").value };
  try {
    if (editingId == null) await api("POST", "/api/products", payload);
    else await api("PUT", "/api/products/" + editingId, payload);
    toast(editingId == null ? "Product created" : "Product updated");
    $("formDlg").close(); await refresh();
  } catch (err) {
    const d = err.details || {};
    $("eName").textContent = d.name || ""; $("eDesc").textContent = d.description || ""; $("ePrice").textContent = d.price || "";
    if (!err.details) toast(err.message);
  }
}));

/* ---------- Delete ---------- */
$("rows").addEventListener("click", (e) => {
  const ed = e.target.closest("[data-edit]"), dl = e.target.closest("[data-del]");
  if (ed) openForm(products.find((p) => String(p.id) === ed.dataset.edit));
  if (dl) {
    const p = products.find((x) => String(x.id) === dl.dataset.del);
    deletingId = p.id; $("delMsg").textContent = "“" + p.name + "” will be permanently removed.";
    $("delDlg").showModal();
  }
});
$("confirmDel").addEventListener("click", (e) => busy(e.currentTarget, async () => {
  try { await api("DELETE", "/api/products/" + deletingId); $("delDlg").close(); toast("Product deleted"); await refresh(); }
  catch (err) { toast(err.message); }
}));

$("search").addEventListener("input", render);

/* ---------- JSON: copy, download, import ---------- */
$("copyBtn").addEventListener("click", () => {
  const text = JSON.stringify(products, null, 2);
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast("Copied to clipboard"), () => toast("Copy not available"));
  else toast("Copy not available");
});
$("dlBtn").addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(products, null, 2)], { type: "application/json" }));
  a.download = "products.json"; a.click();
});
$("importBtn").addEventListener("click", () => { $("impText").value = ""; $("impDlg").showModal(); });
$("doImport").addEventListener("click", (e) => busy(e.currentTarget, async () => {
  try {
    await api("PUT", "/api/products", JSON.parse($("impText").value));
    $("impDlg").close(); toast("JSON imported"); await refresh();
  } catch (err) { toast("Import failed: " + err.message); }
}));

$("logoutBtn").addEventListener("click", async () => {
  try {
    await api("POST", "/api/logout");
    location.replace("/login");
  } catch (err) {
    toast("Could not log out: " + err.message);
  }
});

refresh();
