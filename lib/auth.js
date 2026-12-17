// Password login for the web app: a signed, expiring session cookie.
// Env: APP_PASSWORD (the login password), SESSION_SECRET (random, 32+ chars).
const crypto = require("crypto");

const COOKIE = "invoice_session";
const MAX_AGE = 30 * 24 * 60 * 60; // seconds

const sign = (value, secret) =>
  crypto.createHmac("sha256", secret).update(value).digest("base64url");

// Constant-time string compare (hash first so lengths always match).
const safeEqual = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a)).digest(),
    crypto.createHash("sha256").update(String(b)).digest(),
  );

function checkPassword(password, env = process.env) {
  return Boolean(env.APP_PASSWORD) && safeEqual(password, env.APP_PASSWORD);
}

// Set-Cookie value for a new session. `secure` is false only for http://localhost.
function sessionCookie(secure, env = process.env, now = Date.now()) {
  const exp = String(Math.floor(now / 1000) + MAX_AGE);
  const value = `${exp}.${sign(exp, env.SESSION_SECRET)}`;
  return `${COOKIE}=${value}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
}

const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`;

// True when the Cookie header carries a valid, unexpired session.
function isAuthed(cookieHeader, env = process.env, now = Date.now()) {
  if (!env.SESSION_SECRET || !env.APP_PASSWORD) return false;
  const match = (cookieHeader || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!match) return false;
  const [exp, mac] = match[1].split(".");
  if (!exp || !mac || !safeEqual(mac, sign(exp, env.SESSION_SECRET))) return false;
  return Number(exp) * 1000 > now;
}

module.exports = { checkPassword, sessionCookie, clearCookie, isAuthed };
