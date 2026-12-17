// Run: npm test
const test = require("node:test");
const assert = require("node:assert");
const { checkPassword, sessionCookie, isAuthed } = require("./auth");

const env = { APP_PASSWORD: "hunter2", SESSION_SECRET: "s".repeat(32) };
const cookieOf = (setCookie) => setCookie.split(";")[0];

test("password check", () => {
  assert.ok(checkPassword("hunter2", env));
  assert.ok(!checkPassword("hunter3", env));
  assert.ok(!checkPassword("", { ...env, APP_PASSWORD: "" }));
});

test("session cookie", () => {
  const c = cookieOf(sessionCookie(true, env));
  assert.ok(isAuthed(`a=1; ${c}`, env));
  assert.ok(!isAuthed("", env));
  assert.ok(!isAuthed(c, { ...env, SESSION_SECRET: "x".repeat(32) }), "wrong secret");
  assert.ok(!isAuthed(c.replace(/=(\d)/, "=9"), env), "tampered expiry");
  assert.ok(!isAuthed(c, env, Date.now() + 31 * 864e5), "expired");
});
