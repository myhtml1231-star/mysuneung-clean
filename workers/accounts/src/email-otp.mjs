// First-party 6-digit email OTP verification via Cloudflare Email Sending + D1.
import {
  HttpError,
  fail,
  hash,
  equal,
  cookie,
  LOGIN_COOKIE,
  originGuard,
  readBody,
  privateJSON,
  rateLimit,
  verifyIdentity,
  verifyUnverifiedIdentity
} from './security.mjs';

export const OTP_SENDER_EMAIL = 'auth@mysuneung.com';
export const OTP_SENDER_NAME = '마이 수능';
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
const LOGO_URL = 'https://mysuneung.com/account-assets/site-logo-20261119.png';

function randomSixDigitCode() {
  // Rejection sampling avoids modulo bias across 000000..999999.
  const limit = Math.floor(0x100000000 / 1000000) * 1000000;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return String(buf[0] % 1000000).padStart(6, '0');
  }
}

async function hashOtp(env, uid, email, code) {
  return hash((env.RATE_SALT || 'development-only') + ':email-otp-v1:' + uid + ':' + email.toLowerCase() + ':' + code);
}

function requireLoginCsrf(request) {
  const nonce = cookie(request, LOGIN_COOKIE);
  const provided = request.headers.get('X-MSN-Login-CSRF');
  if (!nonce || !provided || !equal(nonce, provided) || !/^[-\w]{43}$/.test(nonce)) {
    fail(403, 'LOGIN_CSRF', '로그인 화면을 새로고침한 뒤 다시 시도해 주세요.');
  }
}

export function buildOtpEmail({ code, email }) {
  const spaced = code.slice(0, 3) + ' ' + code.slice(3);
  const subject = `[마이 수능] 이메일 인증번호 ${code}`;
  const text = [
    '마이 수능 이메일 인증번호 안내',
    '',
    `인증번호 6자리: ${code}`,
    '',
    '마이 수능 로그인/회원가입 화면에 위 숫자 6자리를 입력해 주세요.',
    '인증번호는 발송 시점부터 10분 동안 유효합니다.',
    '',
    '마이 수능은 이메일 인증 시 별도의 링크 클릭이나 비밀번호 입력을 요구하지 않습니다.',
    `수신 이메일: ${email}`,
    '본인이 요청하지 않았다면 이 메일을 무시해 주세요.'
  ].join('\n');

  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>마이 수능 이메일 인증번호</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f3ee;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#2c2219;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f3ee;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#ffffff;border:1px solid #e6ddd0;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 20px;background-color:#faf6ef;border-bottom:1px solid #eee6d9;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">
                    <img src="${LOGO_URL}" alt="마이 수능" width="46" height="46" style="display:block;width:46px;height:46px;border-radius:12px;border:1px solid #e2d7c5;background-color:#eae2d3;">
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:18px;font-weight:800;color:#4f3824;letter-spacing:-0.02em;line-height:1.25;">마이 수능</div>
                    <div style="font-size:12px;color:#7d6956;margin-top:2px;">mysuneung.com · 공식 이메일 인증</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 10px;font-size:21px;font-weight:800;color:#241c15;letter-spacing:-0.02em;line-height:1.4;">이메일 인증번호 6자리</h1>
              <p style="margin:0 0 22px;font-size:14px;color:#5c4f42;line-height:1.7;">
                마이 수능 화면에 아래 인증번호 6자리를 입력해 주세요.<br>
                링크를 누를 필요 없이 숫자만 입력하면 인증이 완료됩니다.
              </p>
              <div style="background-color:#faf6ef;border:1px solid #e3d8c7;border-radius:14px;padding:22px 16px;text-align:center;margin:0 0 22px;">
                <div style="font-size:12px;font-weight:700;color:#7d6956;margin-bottom:8px;">인증번호 (10분간 유효)</div>
                <div style="font-size:34px;font-weight:800;color:#241c15;letter-spacing:0.22em;font-variant-numeric:tabular-nums;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">${spaced}</div>
              </div>
              <p style="margin:0;font-size:12.5px;color:#7d6f62;line-height:1.7;">
                • 보안을 위해 인증번호는 타인에게 공유하지 마세요.<br>
                • 본인이 요청하지 않은 메일이라면 그대로 무시하셔도 안전합니다.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#fbf9f6;border-top:1px solid #f0e9de;font-size:11.5px;color:#938577;line-height:1.6;">
              발신: 마이 수능 (auth@mysuneung.com) · 본 메일은 이메일 인증 요청에 따라 자동 발송되었습니다.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

export async function isEmailVerifiedInDb(env, uid, email) {
  if (!env?.DB || !uid || !email) return false;
  try {
    const row = await env.DB.prepare(
      'SELECT 1 AS ok FROM account_verified_emails WHERE firebase_uid=? AND email=?'
    ).bind(uid, email.toLowerCase()).first();
    return Boolean(row?.ok);
  } catch {
    return false;
  }
}

export async function verifyIdentityWithEmailOtp(token, env, keyset) {
  try {
    return await verifyIdentity(token, env, keyset);
  } catch (e) {
    if (!(e instanceof HttpError) || e.code !== 'EMAIL_NOT_VERIFIED' || !env?.DB) throw e;
    const identity = await verifyUnverifiedIdentity(token, env, keyset);
    if (await isEmailVerifiedInDb(env, identity.uid, identity.email)) {
      return { ...identity, email_verified: true };
    }
    throw e;
  }
}

export async function handleEmailOtpRoute(request, env, route, deps = {}) {
  const verifyUnverified = deps.verifyUnverifiedIdentity || verifyUnverifiedIdentity;
  originGuard(request, env);
  if (request.method !== 'POST') fail(405, 'METHOD_NOT_ALLOWED', '허용되지 않은 요청 방식입니다.');

  if (route === 'email-otp/send') {
    await rateLimit(request, env, 'email-otp-send', 6, 300);
    requireLoginCsrf(request);
    const body = await readBody(request, 16000);
    const identity = await verifyUnverified(body.id_token, env);
    if (identity.provider !== 'password') {
      fail(400, 'OTP_NOT_NEEDED', 'Google 계정은 별도의 이메일 인증번호가 필요하지 않아요.');
    }
    const email = identity.email.toLowerCase();
    if (identity.email_verified === true || await isEmailVerifiedInDb(env, identity.uid, email)) {
      return privateJSON({ ok: true, already_verified: true });
    }
    const now = Date.now();
    const existing = await env.DB.prepare(
      'SELECT last_sent_at FROM account_email_otps WHERE firebase_uid=?'
    ).bind(identity.uid).first();
    if (existing && now - existing.last_sent_at < OTP_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_COOLDOWN_MS - (now - existing.last_sent_at)) / 1000);
      fail(429, 'OTP_COOLDOWN', `인증번호는 ${waitSec}초 뒤에 다시 받을 수 있어요.`);
    }
    if (!env.EMAIL || typeof env.EMAIL.send !== 'function') {
      fail(503, 'EMAIL_SERVICE_UNAVAILABLE', '이메일 발송 연결을 확인하고 있어요. 잠시 후 다시 시도해 주세요.');
    }
    const code = randomSixDigitCode();
    const codeHash = await hashOtp(env, identity.uid, email, code);
    const mail = buildOtpEmail({ code, email: identity.email });
    try {
      await env.EMAIL.send({
        to: identity.email,
        from: { email: OTP_SENDER_EMAIL, name: OTP_SENDER_NAME },
        replyTo: { email: OTP_SENDER_EMAIL, name: OTP_SENDER_NAME },
        subject: mail.subject,
        html: mail.html,
        text: mail.text
      });
    } catch (err) {
      console.error('EMAIL_OTP_SEND_FAILED', err?.code || err?.name || 'Error');
      fail(502, 'EMAIL_SEND_FAILED', '인증번호 메일을 보내지 못했어요. 이메일 주소를 확인하고 잠시 후 다시 시도해 주세요.');
    }
    await env.DB.prepare(
      `INSERT INTO account_email_otps(firebase_uid,email,code_hash,expires_at,attempts,last_sent_at)
       VALUES(?,?,?,?,0,?)
       ON CONFLICT(firebase_uid) DO UPDATE SET
         email=excluded.email,
         code_hash=excluded.code_hash,
         expires_at=excluded.expires_at,
         attempts=0,
         last_sent_at=excluded.last_sent_at`
    ).bind(identity.uid, email, codeHash, now + OTP_TTL_MS, now).run();

    return privateJSON({
      ok: true,
      expires_in: Math.floor(OTP_TTL_MS / 1000),
      cooldown: Math.floor(OTP_COOLDOWN_MS / 1000)
    });
  }

  if (route === 'email-otp/verify') {
    await rateLimit(request, env, 'email-otp-verify', 15, 300);
    requireLoginCsrf(request);
    const body = await readBody(request, 16000);
    const identity = await verifyUnverified(body.id_token, env);
    const email = identity.email.toLowerCase();
    if (identity.email_verified === true || await isEmailVerifiedInDb(env, identity.uid, email)) {
      return privateJSON({ ok: true, verified: true });
    }
    const code = String(body.code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) {
      fail(400, 'INVALID_OTP_FORMAT', '6자리 숫자로 된 인증번호를 입력해 주세요.');
    }
    const now = Date.now();
    const row = await env.DB.prepare(
      'SELECT * FROM account_email_otps WHERE firebase_uid=? AND email=?'
    ).bind(identity.uid, email).first();
    if (!row || row.expires_at <= now) {
      if (row) await env.DB.prepare('DELETE FROM account_email_otps WHERE firebase_uid=?').bind(identity.uid).run();
      fail(400, 'OTP_EXPIRED', '인증번호가 만료됐어요. 인증번호를 다시 받아 주세요.');
    }
    if (row.attempts >= OTP_MAX_ATTEMPTS) {
      await env.DB.prepare('DELETE FROM account_email_otps WHERE firebase_uid=?').bind(identity.uid).run();
      fail(429, 'OTP_TOO_MANY_ATTEMPTS', '입력 횟수를 초과했어요. 인증번호를 다시 받아 주세요.');
    }
    const expected = await hashOtp(env, identity.uid, email, code);
    if (!equal(expected, row.code_hash)) {
      const nextAttempts = row.attempts + 1;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await env.DB.prepare('DELETE FROM account_email_otps WHERE firebase_uid=?').bind(identity.uid).run();
        fail(429, 'OTP_TOO_MANY_ATTEMPTS', '입력 횟수를 초과했어요. 인증번호를 다시 받아 주세요.');
      }
      await env.DB.prepare(
        'UPDATE account_email_otps SET attempts=? WHERE firebase_uid=?'
      ).bind(nextAttempts, identity.uid).run();
      fail(400, 'INVALID_OTP', `인증번호가 일치하지 않아요. (남은 횟수 ${OTP_MAX_ATTEMPTS - nextAttempts}회)`);
    }
    await env.DB.batch([
      env.DB.prepare(
        'INSERT OR REPLACE INTO account_verified_emails(firebase_uid,email,verified_at) VALUES(?,?,?)'
      ).bind(identity.uid, email, now),
      env.DB.prepare('DELETE FROM account_email_otps WHERE firebase_uid=?').bind(identity.uid)
    ]);
    return privateJSON({ ok: true, verified: true });
  }

  fail(404, 'NOT_FOUND', '요청한 기능을 찾을 수 없습니다.');
}

export function emailOtpOverlay(application) {
  return {
    ...application,
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.pathname === '/api/account/email-otp/send' || url.pathname === '/api/account/email-otp/verify') {
        try {
          return await handleEmailOtpRoute(request, env, url.pathname.slice('/api/account/'.length));
        } catch (e) {
          if (e instanceof HttpError) {
            return privateJSON(
              { ok: false, code: e.code, error: e.message },
              e.status,
              e.status === 429 ? { 'Retry-After': '60' } : {}
            );
          }
          console.error('EMAIL_OTP_REQUEST_FAILED', e?.name || 'Error');
          return privateJSON(
            { ok: false, code: 'TEMPORARY_FAILURE', error: '이메일 인증 처리 중 일시적인 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
            503
          );
        }
      }
      return application.fetch(request, env, ctx);
    },
    async scheduled(event, env, ctx) {
      if (env?.DB) {
        try {
          await env.DB.prepare('DELETE FROM account_email_otps WHERE expires_at<?').bind(Date.now()).run();
        } catch {}
      }
      if (typeof application.scheduled === 'function') {
        return application.scheduled(event, env, ctx);
      }
    }
  };
}
