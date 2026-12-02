// Security regression test (findings of the penetration test). Run against a FRESH database with
// the production build on port 3000:  node tests/security-test.mjs
const B = 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (n, c, e = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, String(e).slice(0, 300)); } };
const req = async (m, p, t, b, h = {}) => {
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}), ...h }, body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b) });
  const txt = await r.text(); let d = null; try { d = JSON.parse(txt); } catch {}
  return { s: r.status, d, txt, h: r.headers };
};
const login = async (e, p) => (await req('POST', '/api/auth/login', null, { email: e, password: p })).d?.token;
const admin = await login('admin@system.local', 'Admin@2026!');
const PW = 'Sec!Test#Passw0rd26';
async function user(name, extra) {
  const email = `${name}${Date.now() % 100000}@sec.test`;
  const c = await req('POST', '/api/users', admin, { email, userName: email, fullName: name, initialPassword: PW, role: 'Employee', department: 'Finance', userType: 'Employee', ...extra });
  await req('PATCH', `/api/users/${c.d.data.uid}`, admin, { mustChangePassword: false });
  await req('POST', '/api/auth/toggle-2fa', admin, { userId: c.d.data.uid, enabled: false });
  return login(email, PW);
}
const emp = await user('secemp');
const tech = await user('sectech', { userType: 'Technical User', department: 'IT' });

console.log('\n=== headers and CORS ===');
const page = await req('GET', '/');
check('security headers on pages', page.h.get('x-content-type-options') === 'nosniff' && page.h.get('x-frame-options') === 'SAMEORIGIN' && !!page.h.get('referrer-policy'));
check('Content-Security-Policy blocks inline scripts', /script-src 'self'(;|$)/.test(page.h.get('content-security-policy') || ''), page.h.get('content-security-policy'));
check('X-Powered-By removed', !page.h.get('x-powered-by'));
const evil = await req('GET', '/api/health', null, undefined, { origin: 'http://evil.example' });
check('other web sites may not call the API with credentials', evil.h.get('access-control-allow-origin') !== 'http://evil.example');

console.log('\n=== input handling ===');
check('malformed JSON is a 400, not a server error', (await req('POST', '/api/tickets', emp, '{"title":')).s === 400);
check('non-text login fields are rejected (400)', (await req('POST', '/api/auth/login', null, { email: { $ne: '' }, password: { $ne: '' } })).s === 400);
check('non-text ticket fields are rejected (400)', (await req('POST', '/api/tickets', emp, { title: ['a'], description: { a: 1 } })).s === 400);
const big = await req('POST', '/api/auth/login', null, JSON.stringify({ email: 'a@b.c', password: 'x'.repeat(3 * 1024 * 1024) }));
check('anonymous requests cannot send large bodies (413)', big.s === 413, big.s);

console.log('\n=== stored XSS in ticket descriptions ===');
const tk = await req('POST', '/api/tickets', emp, { title: 'xss', description: '<p onclick="x()">Hi <b>there</b><img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">l</a><div style="text-align: center; background:url(x)">c</div></p>', ticketType: 'Incident', priority: 'Low' });
const desc = tk.d?.data?.description || '';
check('scripts, handlers, images and links are removed', !/onerror|onclick|<script|<img|javascript:|<a /i.test(desc), desc);
check('editor formatting is kept', desc.includes('<b>there</b>') && /text-align:\s*center/.test(desc) && !/background/.test(desc), desc);
const id = tk.d.data.id;
const upd = await req('PUT', `/api/tickets/${id}`, tech, { description: '<p>ok</p><svg onload=alert(1)>' });
check('updates are sanitized too', upd.s === 200 && !/svg|onload/i.test(upd.d?.data?.description || ''), upd.txt);

console.log('\n=== uploaded files are never served as pages ===');
const html = await req('POST', `/api/tickets/${id}/attachments`, emp, { fileName: 'e.html', fileType: 'text/html', dataUrl: 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') });
for (const p of [html.d.data.dataUrl, html.d.data.dataUrl.replace('/api/tickets-archive', '/tickets-archive')]) {
  const g = await req('GET', p, emp);
  check(`HTML attachment is a download (${p.split('/')[1]})`, g.s === 200 && !/html/.test(g.h.get('content-type') || '') && /^attachment/.test(g.h.get('content-disposition') || '') && g.h.get('x-content-type-options') === 'nosniff', `${g.s} ${g.h.get('content-type')} ${g.h.get('content-disposition')}`);
}
const svg = await req('POST', `/api/tickets/${id}/attachments`, emp, { fileName: 'e.svg', dataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64') });
const gs = await req('GET', svg.d.data.dataUrl, emp);
check('SVG attachment is a download', !/svg/.test(gs.h.get('content-type') || '') && /^attachment/.test(gs.h.get('content-disposition') || ''), gs.h.get('content-type'));
const png = await req('POST', `/api/tickets/${id}/attachments`, emp, { fileName: 'e.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
const gp = await req('GET', png.d.data.dataUrl, emp);
check('images still open inline, sandboxed', /^image\/png/.test(gp.h.get('content-type') || '') && /^inline/.test(gp.h.get('content-disposition') || '') && /sandbox/.test(gp.h.get('content-security-policy') || ''));

console.log('\n=== request documents ===');
check('employees cannot list request documents', (await req('GET', '/api/ticket-requests', emp)).s === 403);
check('employees cannot upload request documents', (await req('POST', '/api/ticket-requests/upload', emp, { fileName: 'a.pdf', fileData: 'data:application/pdf;base64,JVBERi0=' })).s === 403);
check('technical staff can list them', (await req('GET', '/api/ticket-requests', tech)).s === 200);
check('HTML upload rejected even for technical staff', (await req('POST', '/api/ticket-requests/upload', tech, { fileName: 'a.html', fileData: 'data:text/html;base64,PHNjcmlwdD4=' })).s === 400);
const okUp = await req('POST', '/api/ticket-requests/upload', tech, { fileName: 'a.pdf', fileData: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64') });
const gd = await req('GET', okUp.d.data.fileUrl, emp);
check('PDF request document opens inline', okUp.s === 201 && /^application\/pdf/.test(gd.h.get('content-type') || '') && /^inline/.test(gd.h.get('content-disposition') || ''));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
