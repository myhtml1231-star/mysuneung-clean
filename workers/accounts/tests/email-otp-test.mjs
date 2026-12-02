import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { generateKeyPair, SignJWT } from 'jose';
import { createHandler } from '../src/admin_base.mjs';
import { handleEmailOtpRoute, verifyIdentityWithEmailOtp, OTP_SENDER_EMAIL, OTP_SENDER_NAME } from '../src/email-otp.mjs';
import { LOGIN_COOKIE, verifyUnverifiedIdentity } from '../src/security.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function makeD1() {
  const raw = new DatabaseSync(':memory:');
  const migDir = path.join(ROOT, 'migrations');
  for (const f of fs.readdirSync(migDir).filter(x => x.endsWith('.sql')).sort()) {
    raw.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
  const prepare = sql => {
    let args = [];
    const stmt = {
      bind(...a) { args = a; return stmt; },
      async first() { return raw.prepare(sql).get(...args) ?? null; },
      async all() { return { results: raw.prepare(sql).all(...args) }; },
      async run() { return { meta: raw.prepare(sql).run(...args) }; }
    };
    return stmt;
  };
  return { raw, prepare, async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}

const DB = makeD1();
const sent = [];
const env = {
  DB,
  SITE_ORIGIN: 'https://mysuneung.com',
  FIREBASE_PROJECT_ID: 'mysuneung',
  RATE_SALT: 'unit-test-salt',
  EMAIL: {
    async send(msg) {
      sent.push(msg);
      return { messageId: 'test-msg-' + sent.length };
    }
  }
};

const { privateKey, publicKey } = await generateKeyPair('RS256');
const now = Math.floor(Date.now() / 1000);
const makeToken = (overrides = {}) =>
  new SignJWT({
    sub: 'otp-user-1',
    aud: 'mysuneung',
    iss: 'https://securetoken.google.com/mysuneung',
    exp: now + 3600,
    iat: now,
    auth_time: now,
    email: 'Student@Example.com',
    email_verified: false,
    firebase: { sign_in_provider: 'password' },
    ...overrides
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .sign(privateKey);

const nonce = 'a'.repeat(43);
const reqHeaders = {
  Origin: 'https://mysuneung.com',
  'Content-Type': 'application/json',
  Cookie: `${LOGIN_COOKIE}=${nonce}`,
  'X-MSN-Login-CSRF': nonce
};

const deps = { verifyUnverifiedIdentity: (t, e) => verifyUnverifiedIdentity(t, e, publicKey) };
const tests = [];
const run = async (name, fn) => { await fn(); tests.push(name); };

try {
  const token = await makeToken();

  await run('unverified password token fails before OTP verification', async () => {
    await assert.rejects(() => verifyIdentityWithEmailOtp(token, env, publicKey), { code: 'EMAIL_NOT_VERIFIED' });
  });

  let code = '';
  await run('send OTP dispatches branded 마이 수능 email with logo and 6-digit code', async () => {
    const res = await handleEmailOtpRoute(
      new Request('https://mysuneung.com/api/account/email-otp/send', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({ id_token: token })
      }),
      env,
      'email-otp/send',
      deps
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].from, { email: OTP_SENDER_EMAIL, name: OTP_SENDER_NAME });
    assert.ok(sent[0].html.includes('https://mysuneung.com/account-assets/site-logo-20261119.png'));
    assert.ok(!sent[0].html.includes('<a '), 'OTP email should not contain clickable phishing-style links');
    const m = sent[0].text.match(/인증번호 6자리:\s*(\d{6})/);
    assert.ok(m, '6-digit code should appear in plain text');
    code = m[1];
  });

  await run('resend within cooldown is rate-limited', async () => {
    await assert.rejects(
      () =>
        handleEmailOtpRoute(
          new Request('https://mysuneung.com/api/account/email-otp/send', {
            method: 'POST',
            headers: reqHeaders,
            body: JSON.stringify({ id_token: token })
          }),
          env,
          'email-otp/send',
          deps
        ),
      { code: 'OTP_COOLDOWN' }
    );
  });

  await run('wrong 6-digit code is rejected and increments attempts', async () => {
    const wrong = code === '000000' ? '111111' : '000000';
    await assert.rejects(
      () =>
        handleEmailOtpRoute(
          new Request('https://mysuneung.com/api/account/email-otp/verify', {
            method: 'POST',
            headers: reqHeaders,
            body: JSON.stringify({ id_token: token, code: wrong })
          }),
          env,
          'email-otp/verify',
          deps
        ),
      { code: 'INVALID_OTP' }
    );
  });

  await run('correct 6-digit code verifies email and unlocks admin_base session creation', async () => {
    const res = await handleEmailOtpRoute(
      new Request('https://mysuneung.com/api/account/email-otp/verify', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({ id_token: token, code })
      }),
      env,
      'email-otp/verify',
      deps
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.verified, true);

    const verified = await verifyIdentityWithEmailOtp(token, env, publicKey);
    assert.equal(verified.uid, 'otp-user-1');
    assert.equal(verified.email_verified, true);

    const handler = createHandler({ verifyIdentity: (t, e) => verifyIdentityWithEmailOtp(t, e, publicKey) });
    const sessionRes = await handler.fetch(
      new Request('https://mysuneung.com/api/account/session', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          id_token: token,
          over14: true,
          accept_privacy: true,
          consent_version: '2026-09-27.accounts.v1',
          name: '수험생'
        })
      }),
      env
    );
    assert.equal(sessionRes.status, 200);
    const sdata = await sessionRes.json();
    assert.equal(sdata.ok, true);
    assert.equal(sdata.user.email, 'Student@Example.com');
  });

  await run('already verified user gets already_verified without resending email', async () => {
    const res = await handleEmailOtpRoute(
      new Request('https://mysuneung.com/api/account/email-otp/send', {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({ id_token: token })
      }),
      env,
      'email-otp/send',
      deps
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.already_verified, true);
    assert.equal(sent.length, 1);
  });

  console.log('EMAIL_OTP_PASS', tests.length);
} finally {
  DB.raw.close();
}
