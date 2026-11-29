// Self-service password change with OTP, and switching between accounts signed in on one browser.
// Run against a fresh server on :3000 (admin@system.local seeded).
import crypto from 'crypto';
const BASE = process.env.BASE || 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const req = async (method, path, { token, body, cookie } = {}) => {
  const h = { 'content-type': 'application/json' };
  if (token) h.authorization = `Bearer ${token}`;
  if (cookie) h.cookie = cookie;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, setCookie: r.headers.get('set-cookie') || '' };
};
const short = (o) => String(JSON.stringify(o)).slice(0, 200);
// RFC 6238 TOTP, as an authenticator app computes it
function totp(secret, offset = 0) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = ''; for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const counter = Math.floor(Date.now() / 1000 / 30) + offset;
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const login = async (email, password) => (await req('POST', '/api/auth/login', { body: { email, password } })).data;
const admin = (await login('admin@system.local', 'Admin@2026!')).token;
const tag = Date.now() % 100000;
async function makeUser(email, fullName) {
  const c = await req('POST', '/api/users', { token: admin, body: { email, userName: email, fullName, initialPassword: 'Passw0rd!2026xx', role: 'Employee', userType: 'Operational User', department: 'Finance' } });
  const uid = c.data?.data?.uid;
  await req('PATCH', `/api/users/${uid}`, { token: admin, body: { mustChangePassword: false } });
  await req('POST', '/api/auth/toggle-2fa', { token: admin, body: { userId: uid, enabled: false } });
  return uid;
}
const emailA = `otp.a${tag}@test.local`, emailB = `otp.b${tag}@test.local`;
await makeUser(emailA, 'Amal OTP'); await makeUser(emailB, 'Basim OTP');
let a = await login(emailA, 'Passw0rd!2026xx');
check('user A signs in', !!a.token, short(a));
let tokA = a.token;

console.log('\n=== password change needs current password and OTP ===');
let r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'Passw0rd!2026xx', newPassword: 'NewPassw0rd!2026' } });
check('without OTP -> 400 OTP_REQUIRED', r.status === 400 && r.data.code === 'OTP_REQUIRED' && r.data.otpEnrolled === false, short(r.data));
r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'wrong', newPassword: 'NewPassw0rd!2026', otpCode: '123456' } });
check('wrong current password -> 400 BAD_CURRENT_PASSWORD', r.status === 400 && r.data.code === 'BAD_CURRENT_PASSWORD', short(r.data));
r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'Passw0rd!2026xx', newPassword: 'NewPassw0rd!2026', otpCode: '123456' } });
check('no authenticator linked and no setup -> OTP_SETUP_REQUIRED', r.status === 400 && r.data.code === 'OTP_SETUP_REQUIRED', short(r.data));
const setup = await req('POST', '/api/auth/otp/setup', { token: tokA });
check('OTP setup gives a secret and a signed setup token', setup.status === 200 && setup.data.enrolled === false && /^[A-Z2-7]{16,}$/.test(setup.data.secret) && setup.data.setupToken, short(setup.data));
const secret = setup.data.secret;
r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'Passw0rd!2026xx', newPassword: 'NewPassw0rd!2026', otpCode: totp(secret, 5), otpSetupToken: setup.data.setupToken } });
check('wrong OTP -> 400 BAD_OTP', r.status === 400 && r.data.code === 'BAD_OTP', short(r.data));
// a setup token issued to another user cannot be used
const b0 = await login(emailB, 'Passw0rd!2026xx');
const setupB = await req('POST', '/api/auth/otp/setup', { token: b0.token });
r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'Passw0rd!2026xx', newPassword: 'NewPassw0rd!2026', otpCode: totp(setupB.data.secret), otpSetupToken: setupB.data.setupToken } });
check("another user's setup token is refused", r.status === 400 && r.data.code === 'OTP_SETUP_REQUIRED', short(r.data));
r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'Passw0rd!2026xx', newPassword: 'weak', otpCode: totp(secret), otpSetupToken: setup.data.setupToken } });
check('weak new password refused', r.status === 400, short(r.data));
r = await req('POST', '/api/auth/change-password', { token: tokA, body: { currentPassword: 'Passw0rd!2026xx', newPassword: 'NewPassw0rd!2026', otpCode: totp(secret), otpSetupToken: setup.data.setupToken } });
check('correct current password + OTP -> password changed', r.status === 200 && r.data.success && r.data.token, short(r.data));
const tokA2 = r.data.token;
check('the old session no longer works', (await req('POST', '/api/auth/sync', { token: tokA })).status === 401);
check('the new session works', (await req('POST', '/api/auth/sync', { token: tokA2 })).status === 200);
check('old password no longer signs in', !(await login(emailA, 'Passw0rd!2026xx')).token);
a = await login(emailA, 'NewPassw0rd!2026');
check('new password signs in (sign-in 2FA policy unchanged)', !!a.token && !a.requires2FA, short(a));
let tokA3 = a.token;
const setup2 = await req('POST', '/api/auth/otp/setup', { token: tokA3 });
check('authenticator now linked to the account', setup2.data.enrolled === true, short(setup2.data));
r = await req('POST', '/api/auth/change-password', { token: tokA3, body: { currentPassword: 'NewPassw0rd!2026', newPassword: 'NewPassw0rd!2026', otpCode: totp(secret) } });
check('same password refused', r.status === 400 && r.data.code === 'SAME_PASSWORD', short(r.data));
r = await req('POST', '/api/auth/change-password', { token: tokA3, body: { currentPassword: 'NewPassw0rd!2026', newPassword: 'Third#Passw0rd26', otpCode: totp(secret) } });
check('second change uses the linked authenticator', r.status === 200, short(r.data));
tokA3 = r.data.token;

console.log('\n=== brute force ===');
let last;
for (let i = 0; i < 6; i++) last = await req('POST', '/api/auth/change-password', { token: tokA3, body: { currentPassword: 'Third#Passw0rd26', newPassword: 'Fourth#Passw0rd26', otpCode: '000000' } });
check('after 5 wrong codes -> 429', last.status === 429 && last.data.code === 'TOO_MANY_ATTEMPTS', `${last.status} ${short(last.data)}`);
last = await req('POST', '/api/auth/change-password', { token: tokA3, body: { currentPassword: 'Third#Passw0rd26', newPassword: 'Fourth#Passw0rd26', otpCode: totp(secret) } });
check('blocked even with the right code during the wait', last.status === 429);

console.log('\n=== forced first-login change ===');
const cUid = await makeUser(`otp.c${tag}@test.local`, 'Coded First');
await req('PATCH', `/api/users/${cUid}`, { token: admin, body: { mustChangePassword: true } });
const c = await login(`otp.c${tag}@test.local`, 'Passw0rd!2026xx');
r = await req('POST', '/api/auth/change-password', { token: c.token, body: { newPassword: 'FirstLogin#Pass26' } });
check('forced change after sign-in still works without OTP', r.status === 200, short(r.data));

console.log('\n=== switching accounts ===');
const b = await login(emailB, 'Passw0rd!2026xx');
r = await req('POST', '/api/auth/switch-session', { token: b.token });
check('switch with a valid session of another account', r.status === 200 && r.data.data?.email === emailB, short(r.data));
const cookie = (r.setCookie.match(/^[^;]+/) || [''])[0];
check('the session cookie is set to that account', !!cookie, r.setCookie);
const viaCookie = await req('POST', '/api/auth/sync', { cookie });
check('cookie-only requests now act as that account', viaCookie.data?.data?.email === emailB, short(viaCookie.data));
check('switch with an ended session -> 401', (await req('POST', '/api/auth/switch-session', { token: tokA })).status === 401);
check('switch with no token -> 401', (await req('POST', '/api/auth/switch-session')).status === 401);
check('a 2FA challenge token is not a session', (await req('POST', '/api/auth/switch-session', { token: 'x.y.z' })).status === 401);
check('OTP setup needs a session', (await req('POST', '/api/auth/otp/setup')).status === 401);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
