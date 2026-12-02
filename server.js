import "dotenv/config";
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data", "products.json");
const { ADMIN_USER, ADMIN_PASS } = process.env;
const SESSION_COOKIE = "admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const sessions = new Map();

if (!ADMIN_USER || !ADMIN_PASS) {
  throw new Error("ADMIN_USER and ADMIN_PASS must be set in .env or the environment");
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

/* ---------- Admin login ---------- */
function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function sessionToken(req) {
  const cookies = (req.headers.cookie || "").split(";").map((part) => part.trim());
  const cookie = cookies.find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? cookie.slice(SESSION_COOKIE.length + 1) : "";
}

function setSessionCookie(res, req, value, maxAge) {
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`);
}

app.get("/login", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.sendFile(path.join(__dirname, "public", "login.html"));
});
app.get("/style.css", (req, res) => res.sendFile(path.join(__dirname, "public", "style.css")));
app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== "string" || typeof password !== "string" ||
      !safeEqual(username, ADMIN_USER) || !safeEqual(password, ADMIN_PASS)) {
    return res.status(401).json({ error: "Invalid username or password" });
  }

  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { expiresAt: now + SESSION_TTL_MS });
  setSessionCookie(res, req, token, SESSION_TTL_MS / 1000);
  res.set("Cache-Control", "no-store").json({ ok: true });
});

app.use((req, res, next) => {
  const token = sessionToken(req);
  const session = sessions.get(token);
  if (session && session.expiresAt > Date.now()) {
    res.set("Cache-Control", "no-store");
    return next();
  }
  if (session) sessions.delete(token);

  if (req.path === "/api" || req.path.startsWith("/api/")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  res.redirect("/login");
});

app.post("/api/logout", (req, res) => {
  sessions.delete(sessionToken(req));
  setSessionCookie(res, req, "", 0);
  res.status(204).end();
});

/* ---------- JSON file storage (serialized, atomic writes) ---------- */
let queue = Promise.resolve();
const withLock = (fn) => (queue = queue.then(fn, fn));

async function readAll() {
  try { return JSON.parse(await fs.readFile(DATA_FILE, "utf8")); }
  catch (e) { if (e.code === "ENOENT") return []; throw e; }
}
async function writeAll(list) {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(list, null, 2));
  await fs.rename(tmp, DATA_FILE);
}

/* ---------- Validation ---------- */
function clean(body) {
  const b = body || {};
  const errors = {};
  const name = typeof b.name === "string" ? b.name.trim() : "";
  const description = typeof b.description === "string" ? b.description.trim() : "";
  const image = typeof b.image === "string" ? b.image.trim() : "";
  const price = Number(b.price);
  if (!name) errors.name = "Name is required";
  if (!description) errors.description = "Description is required";
  if (b.price === "" || b.price == null || !Number.isFinite(price) || price < 0) errors.price = "Enter a valid price";
  return { errors, value: { name, description, image, price } };
}
const bad = (res, errors) => res.status(400).json({ error: "Validation failed", errors });

/* ---------- REST API ---------- */
app.get("/api/products", async (req, res, next) => {
  try { res.json(await readAll()); } catch (e) { next(e); }
});

app.get("/api/products/:id", async (req, res, next) => {
  try {
    const p = (await readAll()).find((x) => x.id === Number(req.params.id));
    p ? res.json(p) : res.status(404).json({ error: "Not found" });
  } catch (e) { next(e); }
});

app.post("/api/products", (req, res, next) => {
  const { errors, value } = clean(req.body);
  if (Object.keys(errors).length) return bad(res, errors);
  withLock(async () => {
    const list = await readAll();
    const item = { id: list.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0) + 1, ...value };
    list.push(item);
    await writeAll(list);
    res.status(201).json(item);
  }).catch(next);
});

app.put("/api/products/:id", (req, res, next) => {
  const { errors, value } = clean(req.body);
  if (Object.keys(errors).length) return bad(res, errors);
  withLock(async () => {
    const list = await readAll();
    const i = list.findIndex((x) => x.id === Number(req.params.id));
    if (i === -1) return res.status(404).json({ error: "Not found" });
    list[i] = { id: list[i].id, ...value };
    await writeAll(list);
    res.json(list[i]);
  }).catch(next);
});

app.delete("/api/products/:id", (req, res, next) => {
  withLock(async () => {
    const list = await readAll();
    const next_ = list.filter((x) => x.id !== Number(req.params.id));
    if (next_.length === list.length) return res.status(404).json({ error: "Not found" });
    await writeAll(next_);
    res.status(204).end();
  }).catch(next);
});

// Replace the whole list (used by "Import JSON")
app.put("/api/products", (req, res, next) => {
  const input = req.body;
  if (!Array.isArray(input)) return res.status(400).json({ error: "Body must be an array" });
  const seen = new Set();
  const out = [];
  for (const [i, p] of input.entries()) {
    const { errors, value } = clean(p);
    const id = Number(p && p.id);
    if (Object.keys(errors).length || !Number.isInteger(id) || seen.has(id))
      return res.status(400).json({ error: `Invalid product at index ${i} (needs unique integer id, name, description, image, price)` });
    seen.add(id);
    out.push({ id, ...value });
  }
  withLock(async () => { await writeAll(out); res.json(out); }).catch(next);
});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

/* ---------- Static dashboard ---------- */
app.use(express.static(path.join(__dirname, "public")));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.type === "entity.parse.failed" ? 400 : 500).json({ error: err.type === "entity.parse.failed" ? "Invalid JSON" : "Server error" });
});

app.listen(PORT, () => console.log(`Product admin running on http://localhost:${PORT}`));
