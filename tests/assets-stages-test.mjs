// Asset types, serial rules, copying and bulk registration; ticket stages; the maintenance record of
// a hardware ticket; the Serilog connection (against a small stand-in for a Seq server).
// Run against a fresh server on :3000 (admin@system.local seeded).
import http from 'node:http';
const BASE = process.env.BASE || 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const req = async (method, path, { token, body } = {}) => {
  const h = { 'content-type': 'application/json' };
  if (token) h.authorization = `Bearer ${token}`;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const short = (o) => String(JSON.stringify(o)).slice(0, 300);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const login = async (email, password) => (await req('POST', '/api/auth/login', { body: { email, password } })).data?.token;
const admin = await login('admin@system.local', 'Admin@2026!');
async function makeUser(email, fullName, role, userType, department) {
  const c = await req('POST', '/api/users', { token: admin, body: { email, userName: email, fullName, initialPassword: 'Passw0rd!2026xx', role, userType, department } });
  const uid = c.data?.data?.uid;
  await req('PATCH', `/api/users/${uid}`, { token: admin, body: { mustChangePassword: false } });
  await req('POST', '/api/auth/toggle-2fa', { token: admin, body: { userId: uid, enabled: false } });
  return { uid, token: await login(email, 'Passw0rd!2026xx') };
}
const tag = Date.now() % 100000;
const tech = await makeUser(`astech${tag}@test.local`, 'Tara Tech', 'Agent', 'Technical', 'Information Technology');
const emp = await makeUser(`asemp${tag}@test.local`, 'Emad Employee', 'Employee', 'Operational User', 'Finance');
check('test users signed in', admin && tech.token && emp.token);
let r;

console.log('\n=== Asset type ===');
r = await req('POST', '/api/asset-types', { token: tech.token, body: { nameEn: `NFC Scanner ${tag}`, nameAr: `ماسح NFC ${tag}`, codePrefix: 'NFC', category: 'electronic', icon: 'nfc' } });
const type = r.data?.data?.key;
check('a technical user adds the NFC scanner type', r.status === 201 && type, short(r.data));
r = await req('POST', '/api/asset-types', { token: emp.token, body: { nameEn: 'X', nameAr: 'س', codePrefix: 'XX', category: 'electronic', icon: 'nfc' } });
check('an employee cannot add a type', r.status === 403, short(r.data));

console.log('\n=== Serial rules ===');
const dev = (serialNumber, extra = {}) => ({ category: 'electronic', deviceType: type, brand: 'ACS', model: 'ACR122U', serialNumber, dateOfPurchase: '2026-10-01', warrantyStartDate: '2026-10-01', warrantyPeriod: '24 Months', department: 'Information Technology', status: 'Operational', ...extra });
r = await req('POST', '/api/devices', { token: tech.token, body: dev('SN-1', { ipAddress: '10.0.0.5', macAddress: 'AA:BB:CC:DD:EE:01', location: 'Room 4' }) });
const first = r.data?.data;
check('first device registered with the type prefix', r.status === 201 && /^NFC-\d+$/.test(first?.deviceCode), short(r.data));
r = await req('POST', '/api/devices', { token: tech.token, body: dev(' sn-1 ') });
check('same type, model and serial refused (case and spaces ignored)', r.status === 409 && r.data.code === 'DUPLICATE_SERIAL', short(r.data));
r = await req('POST', '/api/devices', { token: tech.token, body: dev('SN-1', { model: 'Other model' }) });
check('the same serial on another model is allowed', r.status === 201, short(r.data));

console.log('\n=== Copy and bulk ===');
const serials = Array.from({ length: 31 }, (_, i) => `NFC31-${i + 1}`);
r = await req('POST', '/api/devices/bulk', { token: tech.token, body: { sourceId: first.id, serials } });
const copies = r.data?.data || [];
check('31 copies of a device in one request', r.status === 201 && copies.length === 31, short(r.data));
check('copies have their own codes and serials', new Set(copies.map(c => c.deviceCode)).size === 31 && copies.every((c, i) => c.serialNumber === serials[i]));
check('copies keep the details but not the network addresses', copies.every(c => c.model === 'ACR122U' && c.location === 'Room 4' && !c.ipAddress && !c.macAddress), short(copies[0]));
const count = async () => (await req('GET', '/api/devices', { token: tech.token })).data.data.length;
const before = await count();
r = await req('POST', '/api/devices/bulk', { token: tech.token, body: { sourceId: first.id, serials: ['NEW-1', 'nfc31-7'] } });
check('one used serial refuses the whole request', r.status === 409 && r.data.code === 'DUPLICATE_SERIAL' && await count() === before, short(r.data));
r = await req('POST', '/api/devices/bulk', { token: tech.token, body: { sourceId: first.id, serials: ['A-1', 'a-1'] } });
check('a serial repeated in the list is refused', r.status === 409 && r.data.code === 'REPEATED_SERIAL', short(r.data));
r = await req('POST', '/api/devices/bulk', { token: tech.token, body: { serials: ['B-1', 'B-2'], device: dev(undefined) } });
check('bulk from the form values', r.status === 201 && r.data.count === 2, short(r.data));
const [a, b] = await Promise.all([1, 2].map(() => req('POST', '/api/devices', { token: tech.token, body: dev('RACE-1') })));
check('two simultaneous requests cannot both take a serial', [a.status, b.status].sort().join() === '201,409', `${a.status} ${b.status}`);
r = await req('PUT', `/api/devices/${copies[0].id}`, { token: tech.token, body: { serialNumber: 'NFC31-2' } });
check('editing to a used serial is refused', r.status === 409, short(r.data));
r = await req('PUT', `/api/devices/${copies[0].id}`, { token: tech.token, body: { serialNumber: 'NFC31-1', notes: 'ok' } });
check('saving a device with its own serial works', r.status === 200, short(r.data));
r = await req('POST', '/api/devices/bulk', { token: emp.token, body: { sourceId: first.id, serials: ['E-1'] } });
check('an employee cannot copy another department\'s device', r.status === 403, short(r.data));

console.log('\n=== Ticket stages ===');
r = await req('GET', '/api/ticket-stages', { token: emp.token });
check('everyone reads the six built-in stages in order', r.status === 200 && r.data.data.map(s => s.key).join() === 'New,Triaged,In Progress,Pending Review,Resolved,Closed', short(r.data));
check('stages need a sign-in', (await req('GET', '/api/ticket-stages')).status === 401);
const stageBody = { nameAr: 'بانتظار الشراء', nameEn: 'Purchasing', color: 'orange', status: 'In Progress' };
for (const [who, token] of [['technical user', tech.token], ['employee', emp.token]]) {
  r = await req('POST', '/api/ticket-stages', { token, body: stageBody });
  check(`a ${who} cannot add a stage`, r.status === 403, short(r.data));
}
r = await req('POST', '/api/ticket-stages', { token: admin, body: stageBody });
const added = r.data?.data?.find(s => s.nameEn === 'Purchasing');
check('an administrator adds a stage, placed before Resolved', r.status === 201 && r.data.data.map(s => s.key).join() === 'New,Triaged,In Progress,Pending Review,Purchasing,Resolved,Closed', short(r.data));
check('a repeated name is refused', (await req('POST', '/api/ticket-stages', { token: admin, body: stageBody })).status === 409);
let list = r.data.data;
const reordered = [list[0], added, ...list.slice(1).filter(s => s.id !== added.id)].map(s => s.id);
r = await req('PUT', '/api/ticket-stages/order', { token: admin, body: { ids: reordered } });
check('stages reordered', r.status === 200 && r.data.data[1].key === 'Purchasing', short(r.data));
check('an incomplete order is refused', (await req('PUT', '/api/ticket-stages/order', { token: admin, body: { ids: reordered.slice(1) } })).status === 400);
const resolved = list.find(s => s.key === 'Resolved');
check('a built-in stage cannot be deleted', (await req('DELETE', `/api/ticket-stages/${resolved.id}`, { token: admin })).status === 400);
check('the status of a built-in stage is fixed', (await req('PUT', `/api/ticket-stages/${resolved.id}`, { token: admin, body: { status: 'Open' } })).status === 400);
check('a built-in stage can be renamed', (await req('PUT', `/api/ticket-stages/${resolved.id}`, { token: admin, body: { nameAr: 'أُنجزت' } })).status === 200);

console.log('\n=== Hardware ticket: stage, status and maintenance ===');
const target = copies[4];
r = await req('POST', '/api/tickets', { token: tech.token, body: { title: 'القارئ لا يعمل', description: '<p>لا يقرأ <b>البطاقات</b></p>', ticketType: 'Hardware Maintenance', priorityStars: 2, hardwareDetails: { deviceId: target.id, deviceCode: target.deviceCode, assetType: 'NFC', serialOrBarcode: target.serialNumber } } });
const ticket = r.data?.data;
check('hardware ticket created', r.status === 201 && ticket?.ticketNo, short(r.data));
const maint = async () => (await req('GET', '/api/maintenance', { token: tech.token })).data.data;
let rec = (await maint()).filter(m => m.ticketNo === ticket.ticketNo);
check('a maintenance record is opened on the asset of the ticket', rec.length === 1 && Number(rec[0].assetId) === Number(target.id), short(rec));
check('its description is plain text', rec[0]?.maintenanceDescription === 'لا يقرأ البطاقات', short(rec[0]?.maintenanceDescription));
const total = (await maint()).length;
r = await req('POST', '/api/tickets', { token: tech.token, body: { title: 'جهاز غير مسجل', description: 'x', ticketType: 'Hardware Maintenance', priorityStars: 1, hardwareDetails: { assetType: 'Unknown', serialOrBarcode: 'ZZ' } } });
check('a ticket without a registered asset does not touch another asset', r.status === 201 && (await maint()).length === total, short(r.data));
const get = async (id) => (await req('GET', `/api/tickets/${id}`, { token: tech.token })).data.data;
const setStage = (stage, token = tech.token) => req('PUT', `/api/tickets/${ticket.id}`, { token, body: { stage } });
await setStage('Purchasing');
let t = await get(ticket.id);
check('a custom stage sets its status', t.stage === 'Purchasing' && t.status === 'In Progress', `${t.stage} ${t.status}`);
await setStage('Resolved'); t = await get(ticket.id);
check('Resolved sets the status and time', t.status === 'Resolved' && t.resolvedAt, short([t.status, t.resolvedAt]));
await setStage('Purchasing'); t = await get(ticket.id);
check('reopening clears the resolution time', t.status === 'In Progress' && !t.resolvedAt, short([t.status, t.resolvedAt]));
check('an unknown stage is refused', (await setStage('Nope')).status === 400);
check('an employee cannot move a ticket', [403, 404].includes((await setStage('Closed', emp.token)).status));
r = await req('DELETE', `/api/ticket-stages/${added.id}`, { token: admin });
check('a stage holding tickets cannot be deleted', r.status === 409, short(r.data));
r = await req('PUT', `/api/maintenance/${rec[0].id}`, { token: tech.token, body: { status: 'In Progress', diagnosis: 'كابل تالف' } });
check('the maintenance record is updated', r.status === 200, short(r.data));
const device = (await req('GET', '/api/devices', { token: tech.token })).data.data.find(d => d.id === target.id);
check('the asset is now under maintenance', device.status === 'Under Maintenance', device.status);
t = await get(ticket.id);
check('the ticket history shows the maintenance update', t.history.some(h => /Maintenance record updated/.test(h.action)), short(t.history));
r = await req('POST', '/api/maintenance', { token: tech.token, body: { assetId: Number(target.id), ticketNo: ticket.ticketNo, maintenanceType: 'Inspection', status: 'Completed', maintenanceDescription: 'فحص' } });
const linked = (await req('GET', `/api/maintenance?ticketId=${ticket.id}`, { token: tech.token })).data.data;
check('a record added from the ticket is linked to it', r.status === 201 && linked.length === 2, short(r.data));
check('an employee cannot update maintenance', (await req('PUT', `/api/maintenance/${rec[0].id}`, { token: emp.token, body: { status: 'Completed' } })).status === 403);
await setStage('Closed');
check('an empty custom stage can be deleted', (await req('DELETE', `/api/ticket-stages/${added.id}`, { token: admin })).status === 200);

console.log('\n=== Serilog connection ===');
const KEY = 'seq-key-123456';
const events = []; const formats = new Set(); let leaked = 0;
const seq = http.createServer((q, s) => {
  let body = ''; q.on('data', d => { body += d; });
  q.on('end', () => {
    if (!q.url.startsWith('/api/events/raw')) { s.writeHead(404); return s.end(); }
    if (q.headers['x-seq-apikey'] !== KEY) { s.writeHead(401); return s.end('{}'); }
    formats.add(q.headers['content-type']);
    for (const line of body.split('\n').filter(Boolean)) events.push(JSON.parse(line));
    s.writeHead(201, { 'content-type': 'application/json' }); s.end('{"MinimumLevelAccepted":null}');
  });
}).listen(0, '127.0.0.1');
const other = http.createServer((q, s) => { if (q.headers['x-seq-apikey']) leaked++; s.writeHead(200, { 'content-type': 'text/html' }); s.end('<html></html>'); }).listen(0, '127.0.0.1');
await sleep(200);
const url = `http://127.0.0.1:${seq.address().port}`;
const otherUrl = `http://127.0.0.1:${other.address().port}`;
check('only administrators read the connection', (await req('GET', '/api/system/serilog', { token: tech.token })).status === 403 && (await req('GET', '/api/system/serilog')).status === 401);
check('only administrators test it', (await req('POST', '/api/system/serilog/test', { token: tech.token, body: { url } })).status === 403);
const test = (body) => req('POST', '/api/system/serilog/test', { token: admin, body });
r = await test({ url, apiKey: KEY });
check('the test succeeds and sends a real event', r.data?.data?.ok === true && events.length === 1, short(r.data));
r = await test({ url, apiKey: 'wrong' });
check('a wrong key is reported', r.data?.data?.ok === false && /API/.test(r.data.data.message), short(r.data));
r = await test({ url: 'http://127.0.0.1:9' });
check('an unreachable server is reported', r.data?.data?.ok === false, short(r.data));
r = await test({ url: otherUrl });
check('a site that is not Seq is reported', r.data?.data?.ok === false && /Seq/.test(r.data.data.message), short(r.data));
check('other protocols are refused', (await test({ url: 'file:///etc/passwd' })).status === 400);
r = await req('PUT', '/api/system/serilog', { token: admin, body: { enabled: true, url, apiKey: KEY, minLevel: 'Information' } });
check('the connection is saved without returning the key', r.status === 200 && r.data.data.hasApiKey === true && !JSON.stringify(r.data).includes(KEY), short(r.data));
r = await test({ url });
check('the saved key is used when none is typed', r.data?.data?.ok === true, short(r.data));
await test({ url: otherUrl });
check('the saved key is never sent to another address', leaked === 0);
for (const token of [admin, emp.token]) {
  r = await req('GET', '/api/tickets/settings', { token });
  check('ticket settings do not contain the key', r.status === 200 && !JSON.stringify(r.data).includes(KEY), short(r.data));
}
await req('POST', '/api/devices', { token: tech.token, body: dev(`LOG-${tag}`) });
await req('POST', '/api/auth/login', { body: { email: 'admin@system.local', password: 'Secret-Typo-1!' } });
await req('POST', '/api/devices', { token: emp.token, body: dev('LOG-X') });
await sleep(3500);
const op = (path, code) => events.find(e => e.Path === path && e.StatusCode === code);
check('events arrive in the Serilog compact format', formats.has('application/vnd.serilog.clef') && events.every(e => e['@t'] && e['@mt']));
check('a successful operation is logged with its user', /astech/.test(op('/api/devices', 201)?.User || ''), short(events.slice(-6)));
check('a refused operation is logged as a warning', op('/api/devices', 403)?.['@l'] === 'Warning');
check('a failed sign-in is logged', !!op('/api/auth/login', 401));
check('passwords, tokens and keys are never logged', !/Secret-Typo|Passw0rd|seq-key-123456|eyJ[A-Za-z0-9_-]{10}/.test(JSON.stringify(events)));
await req('PUT', '/api/system/serilog', { token: admin, body: { enabled: true, url, minLevel: 'Error' } });
await sleep(2500); const n = events.length;
await req('PUT', `/api/devices/${copies[1].id}`, { token: tech.token, body: { notes: 'quiet' } });
await sleep(2800);
check('the lowest level is respected', events.length === n, `${n} -> ${events.length}`);
r = await req('PUT', '/api/system/serilog', { token: admin, body: { enabled: false, url: '', clearApiKey: true } });
check('the connection can be removed', r.status === 200 && r.data.data.hasApiKey === false && !r.data.data.url, short(r.data));
seq.close(); other.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
