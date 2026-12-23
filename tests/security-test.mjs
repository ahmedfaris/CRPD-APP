// Security regression test (findings of the penetration test). Run against a FRESH database with
// the production build on port 3000:  node tests/security-test.mjs
const B = process.env.BASE || 'http://localhost:3000';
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
check('HTML attachment refused', html.s === 400, html.txt);
const svg = await req('POST', `/api/tickets/${id}/attachments`, emp, { fileName: 'e.svg', dataUrl: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64') });
check('SVG attachment refused', svg.s === 400, svg.txt);
const fakePdf = await req('POST', `/api/tickets/${id}/attachments`, emp, { fileName: 'e.pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('<html><script>alert(1)</script></html>').toString('base64') });
check('a web page renamed to .pdf is refused', fakePdf.s === 400, fakePdf.txt);
const badNew = await req('POST', '/api/tickets', emp, { title: 'bad', description: 'x', ticketType: 'Incident', priority: 'Low', attachments: [{ fileName: 'x.html', dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' }] });
check('new ticket with an HTML attachment refused', badNew.s === 400, badNew.txt);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const pdf = await req('POST', `/api/tickets/${id}/attachments`, emp, { fileName: 'report.pdf', fileType: 'application/pdf', dataUrl: 'data:application/pdf;base64,' + PDF.toString('base64') });
check('PDF attachment accepted', pdf.s === 201 && /\.pdf$/.test(pdf.d?.data?.dataUrl || ''), pdf.txt);
const gpdf = await req('GET', pdf.d?.data?.dataUrl || '/x', emp);
check('PDF opens inline as application/pdf', gpdf.s === 200 && /^application\/pdf/.test(gpdf.h.get('content-type') || '') && /^inline/.test(gpdf.h.get('content-disposition') || '') && gpdf.txt.startsWith('%PDF-'), `${gpdf.s} ${gpdf.h.get('content-type')} ${gpdf.h.get('content-disposition')}`);
const withPdf = await req('POST', '/api/tickets', emp, { title: 'pdf on create', description: 'x', ticketType: 'Incident', priority: 'Low', attachments: [{ id: 'a1', fileName: 'r.pdf', fileType: 'application/pdf', fileSize: '1 KB', dataUrl: 'data:application/pdf;base64,' + PDF.toString('base64'), uploadedAt: new Date().toISOString(), uploadedBy: 'secemp' }] });
check('new ticket with a PDF attachment', withPdf.s === 201 && /\.pdf$/.test(withPdf.d?.data?.attachments?.[0]?.dataUrl || ''), withPdf.txt);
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

console.log('\n=== user administration: delete feedback and precise targeting ===');
// Blocked deletes must return a JSON error the screen can show, never a silent "nothing happened".
const selfDel = await req('DELETE', `/api/users/${(await req('GET', '/api/auth/me', admin)).d?.data?.uid || 'admin_uid_seed'}`, admin);
check('deleting your own account is refused with a message', selfDel.s === 400 && !!selfDel.d?.error, selfDel);
check('deleting a user that does not exist is 404', (await req('DELETE', '/api/users/usr_does_not_exist_zzz', admin)).s === 404);

// An ordinary (unreferenced) account deletes and is really gone.
const victimEmail = `victim${Date.now() % 100000}@sec.test`;
const victim = (await req('POST', '/api/users', admin, { email: victimEmail, userName: victimEmail, fullName: 'Victim', initialPassword: PW, role: 'Employee', department: 'Finance' })).d.data;
const victimDel = await req('DELETE', `/api/users/${victim.uid}`, admin);
check('an unreferenced user is deleted (200)', victimDel.s === 200 && victimDel.d?.success === true, victimDel);
const stillThere = (await req('GET', '/api/users', admin)).d?.data?.some(u => u.uid === victim.uid);
check('the deleted user no longer appears in the list', stillThere === false);

// Changing one user's password must never touch another account.
const mkUser = async name => {
  const email = `${name}${Date.now() % 100000}@sec.test`;
  const u = (await req('POST', '/api/users', admin, { email, userName: email, fullName: name, initialPassword: PW, role: 'Employee', department: 'Finance' })).d.data;
  await req('PATCH', `/api/users/${u.uid}`, admin, { mustChangePassword: false });
  await req('POST', '/api/auth/toggle-2fa', admin, { userId: u.uid, enabled: false });
  return { ...u, email };
};
const one = await mkUser('pwone');
const two = await mkUser('pwtwo');
const NEWPW = 'Changed!Passw0rd26';
await req('PATCH', `/api/users/${one.uid}`, admin, { password: NEWPW });
check('the edited user logs in with the new password', !!(await login(one.email, NEWPW)));
check('the edited user\'s old password stops working', !(await login(one.email, PW)));
check('a different user keeps their own password (not changed)', !!(await login(two.email, PW)));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
