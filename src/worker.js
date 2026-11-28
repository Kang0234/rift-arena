/* =====================================================================
   裂界竞技场 · RIFT ARENA — Cloudflare Worker
   一个 Worker 同时提供：静态页面（由 build.mjs 内联注入）+ /api/* 账号接口
   ===================================================================== */

const PAGE_HTML = __PAGE_HTML__;

const SESSION_COOKIE = 'ra_sess';
const SESSION_TTL = 60 * 60 * 24 * 30;

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

const bad = (msg, code = 'BAD_REQUEST', status = 400) => json({ ok: false, error: msg, code }, status);

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

function randomHex(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, saltB64) {
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return b64(bits);
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- Cloudflare Turnstile ---------- */
async function verifyTurnstile(env, token, ip) {
  if (!token) return { ok: false, reason: 'MISSING_TOKEN' };
  const secret = env.TURNSTILE_SECRET || '1x0000000000000000000000000000000AA';
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const j = await r.json();
    return j.success ? { ok: true } : { ok: false, reason: (j['error-codes'] || []).join(',') || 'FAILED' };
  } catch {
    return { ok: false, reason: 'VERIFY_UNAVAILABLE' };
  }
}

/* ---------- 会话 ---------- */
const sessionCookie = (value, maxAge = SESSION_TTL) =>
  `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

async function currentUser(env, request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const now = Math.floor(Date.now() / 1000);
  return await env.DB.prepare(
    `SELECT u.id, u.username, u.username_lower, u.created_at, u.wins, u.losses, s.expires
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires > ?`
  ).bind(token, now).first();
}

const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  wins: u.wins || 0,
  losses: u.losses || 0,
  createdAt: u.created_at,
});

const validUsername = (n) => /^[A-Za-z0-9_\u4e00-\u9fa5]{3,16}$/.test(n);
const readJson = async (req) => { try { return await req.json(); } catch { return {}; } };
const clientIp = (req) => req.headers.get('cf-connecting-ip') || '';

/* ---------- 接口 ---------- */
async function apiRegister(request, env) {
  const { username, password, token } = await readJson(request);
  if (typeof username !== 'string' || !validUsername(username))
    return bad('用户名需 3–16 位，可用中英文、数字、下划线', 'BAD_USERNAME');
  if (typeof password !== 'string' || password.length < 6 || password.length > 72)
    return bad('密码至少 6 位（最长 72 位）', 'BAD_PASSWORD');

  const ts = await verifyTurnstile(env, token, clientIp(request));
  if (!ts.ok) return bad('人机验证未通过，请重试', 'TURNSTILE_FAILED', 403);

  const lower = username.toLowerCase();
  if (await env.DB.prepare('SELECT id FROM users WHERE username_lower = ?').bind(lower).first())
    return bad('该用户名已被占用', 'USERNAME_TAKEN', 409);

  const salt = randomHex(16);
  const pass_hash = await hashPassword(password, btoa(salt));
  const now = Math.floor(Date.now() / 1000);

  let res;
  try {
    res = await env.DB.prepare(
      `INSERT INTO users (username, username_lower, pass_hash, pass_salt, created_at, wins, losses)
       VALUES (?, ?, ?, ?, ?, 0, 0)`
    ).bind(username, lower, pass_hash, salt, now).run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) return bad('该用户名已被占用', 'USERNAME_TAKEN', 409);
    return bad('注册失败，请稍后再试', 'DB_ERROR', 500);
  }

  const id = res.meta.last_row_id;
  const sess = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token, user_id, created_at, expires) VALUES (?, ?, ?, ?)')
    .bind(sess, id, now, now + SESSION_TTL).run();

  return json({ ok: true, user: publicUser({ id, username, created_at: now, wins: 0, losses: 0 }) },
    200, { 'set-cookie': sessionCookie(sess) });
}

async function apiLogin(request, env) {
  const { username, password, token } = await readJson(request);
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password)
    return bad('请输入用户名和密码', 'EMPTY_FIELDS');

  const ts = await verifyTurnstile(env, token, clientIp(request));
  if (!ts.ok) return bad('人机验证未通过，请重试', 'TURNSTILE_FAILED', 403);

  const row = await env.DB.prepare('SELECT * FROM users WHERE username_lower = ?')
    .bind(username.toLowerCase()).first();
  if (!row) return bad('用户名或密码不正确', 'BAD_CREDENTIALS', 401);

  const now = Math.floor(Date.now() / 1000);
  if (row.fail_until && row.fail_until > now)
    return bad(`尝试次数过多，请 ${row.fail_until - now} 秒后再试`, 'RATE_LIMITED', 429);

  const hash = await hashPassword(password, btoa(row.pass_salt));
  if (!safeEqual(hash, row.pass_hash)) {
    const n = (row.fail_count || 0) + 1;
    const lock = n >= 5 ? now + Math.min(300, 30 * (n - 4)) : 0;
    await env.DB.prepare('UPDATE users SET fail_count = ?, fail_until = ? WHERE id = ?')
      .bind(n, lock, row.id).run();
    return bad('用户名或密码不正确', 'BAD_CREDENTIALS', 401);
  }

  await env.DB.prepare('UPDATE users SET fail_count = 0, fail_until = 0, last_login = ? WHERE id = ?')
    .bind(now, row.id).run();

  const sess = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token, user_id, created_at, expires) VALUES (?, ?, ?, ?)')
    .bind(sess, row.id, now, now + SESSION_TTL).run();

  return json({ ok: true, user: publicUser(row) }, 200, { 'set-cookie': sessionCookie(sess) });
}

async function apiLogout(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}

async function apiMe(request, env) {
  const u = await currentUser(env, request);
  if (!u) return json({ ok: false, user: null }, 401);
  return json({ ok: true, user: publicUser(u) });
}

async function apiResult(request, env) {
  const u = await currentUser(env, request);
  if (!u) return json({ ok: false, error: 'NOT_LOGGED_IN' }, 401);
  const { win } = await readJson(request);
  if (typeof win !== 'boolean') return bad('缺少结果字段', 'BAD_PAYLOAD');
  await env.DB.prepare(
    win ? 'UPDATE users SET wins = wins + 1 WHERE id = ?' : 'UPDATE users SET losses = losses + 1 WHERE id = ?'
  ).bind(u.id).run();
  const fresh = await env.DB.prepare('SELECT wins, losses FROM users WHERE id = ?').bind(u.id).first();
  return json({ ok: true, wins: fresh.wins, losses: fresh.losses });
}

const ROUTES = {
  '/api/register': { POST: apiRegister },
  '/api/login': { POST: apiLogin },
  '/api/logout': { POST: apiLogout },
  '/api/me': { GET: apiMe },
  '/api/result': { POST: apiResult },
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = ROUTES[url.pathname];

    if (route) {
      const fn = route[request.method];
      if (!fn) return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
      try {
        return await fn(request, env);
      } catch (e) {
        return json({ ok: false, error: 'SERVER_ERROR', detail: String(e).slice(0, 160) }, 500);
      }
    }

    if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'NOT_FOUND' }, 404);

    if (url.pathname === '/' || url.pathname === '/index.html') {
      return new Response(PAGE_HTML, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-cache',
          'x-frame-options': 'SAMEORIGIN',
        },
      });
    }
    if (url.pathname === '/healthz') return new Response('ok');
    return new Response('Not Found', { status: 404 });
  },
};
