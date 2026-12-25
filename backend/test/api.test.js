// Kiểm thử REST API theo từng vai trò (dùng CSDL trong RAM + token demo, không cần Firebase/MQTT)
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const { useMemoryDb, getDb } = require('../src/config/firebase');
const { TOPICS, setMqttClient } = require('../src/config/mqtt');
const { sampleData } = require('../src/config/sampleData');

let server;
let baseUrl;
let published = [];

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
test.beforeEach(() => {
  useMemoryDb(sampleData());
  published = [];
  setMqttClient({ connected: true, publish: (topic, message) => published.push({ topic, payload: JSON.parse(message) }) });
});

async function call(method, path, { role, token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (role || token) headers.Authorization = `Bearer ${token || `demo-token-${role}`}`;
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

test('UC01: đăng nhập bằng token, sai token bị từ chối', async () => {
  assert.equal((await call('GET', '/api/auth/me')).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { token: 'token-gia' })).status, 401);
  const me = await call('GET', '/api/auth/me', { role: 'staff' });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.role, 'staff');
  assert.equal(me.body.data.email, 'staff@smartparking.vn');
  assert.equal((await call('GET', '/health')).body.database, 'memory');
});

test('Phân quyền theo sơ đồ use case', async () => {
  const cases = [
    ['GET', '/api/parking/status', 'manager', 200], ['GET', '/api/parking/status', 'admin', 403],
    ['GET', '/api/cards', 'staff', 200], ['GET', '/api/cards', 'admin', 403],
    ['GET', '/api/reports/summary', 'manager', 200], ['GET', '/api/reports/summary', 'staff', 403],
    ['GET', '/api/devices', 'staff', 200], ['GET', '/api/devices', 'manager', 403],
    ['GET', '/api/users', 'admin', 200], ['GET', '/api/users', 'manager', 403],
    ['PATCH', '/api/cards/E34B192A/toggle', 'staff', 403], ['DELETE', '/api/cards/E34B192A', 'staff', 403]
  ];
  for (const [method, path, role, expected] of cases) {
    assert.equal((await call(method, path, { role })).status, expected, `${role} ${method} ${path}`);
  }
});

test('UC02–UC04: trạng thái bãi đỗ', async () => {
  const res = await call('GET', '/api/parking/status', { role: 'staff' });
  assert.equal(res.body.data.totalSlots, 4);
  assert.equal(res.body.data.slots.length, 4);
});

test('UC06/UC07: quản lý đăng ký, khóa, xóa thẻ thành viên (không lưu biển số)', async () => {
  const created = await call('POST', '/api/cards', {
    role: 'manager',
    body: { uid: 'c1 d2 e3 f4', cardType: 'resident', ownerName: 'Phạm Văn C', licensePlate: '29a-111.22', apartment: 'P0301' }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.uid, 'C1D2E3F4');
  assert.equal(created.body.data.licensePlate, undefined);
  assert.equal(created.body.data.expiresAt, null);
  assert.ok(published.some((m) => m.topic === TOPICS.cardsSync && m.payload.uids.includes('C1D2E3F4')));

  assert.equal((await call('POST', '/api/cards', { role: 'manager', body: { uid: 'C1D2E3F4', cardType: 'resident' } })).status, 400, 'thiếu tên chủ xe');
  assert.equal((await call('POST', '/api/cards', { role: 'manager', body: { uid: '!!', ownerName: 'X' } })).status, 400, 'UID sai');

  const cards = (await call('GET', '/api/cards', { role: 'manager' })).body.data;
  assert.equal(cards.C1D2E3F4.ownerName, 'Phạm Văn C');

  const toggled = await call('PATCH', '/api/cards/C1D2E3F4/toggle', { role: 'manager' });
  assert.equal(toggled.body.status, 'blocked');
  assert.equal((await call('PATCH', '/api/cards/C1D2E3F4/toggle', { role: 'manager' })).body.status, 'active');
  assert.equal((await call('DELETE', '/api/cards/C1D2E3F4', { role: 'manager' })).status, 200);
  assert.equal((await call('DELETE', '/api/cards/C1D2E3F4', { role: 'manager' })).status, 404);
});

test('UC08/UC09: chỉ quản lý thêm được thẻ Guest; nhân viên chỉ cập nhật biển số cho thẻ Guest đã có', async () => {
  const guest = await call('POST', '/api/cards', { role: 'manager', body: { uid: '11223344', cardType: 'guest' } });
  assert.equal(guest.status, 201);
  assert.equal(guest.body.data.ownerName, 'Khách vãng lai');
  assert.equal(guest.body.data.licensePlate, '');
  assert.equal(guest.body.data.expiresAt, null);

  assert.equal((await call('POST', '/api/cards', { role: 'staff', body: { uid: '99887766', cardType: 'guest' } })).status, 403, 'nhân viên không được thêm thẻ Guest mới');
  const updated = await call('POST', '/api/cards', { role: 'staff', body: { uid: 'GUEST001', cardType: 'guest', licensePlate: '30F-999.11' } });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.licensePlate, '30F-999.11');
  assert.equal((await call('POST', '/api/cards', { role: 'staff', body: { uid: '55667788', cardType: 'resident', ownerName: 'X' } })).status, 403);
  assert.equal((await call('POST', '/api/cards', { role: 'staff', body: { uid: 'E34B192A', cardType: 'guest' } })).status, 403, 'không ghi đè thẻ cư dân');
});

test('UC10/UC11: nhân viên xác thực thẻ trên web, mở cổng thủ công, xem lịch sử (UC05)', async () => {
  const ok = await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'entry', uid: 'A18C339F' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.allowed, true);
  assert.equal(ok.body.data.log.source, 'web');
  assert.equal(ok.body.data.log.by, 'staff@smartparking.vn');
  assert.ok(published.some((m) => m.topic === TOPICS.barrierCmd && m.payload.gate === 'entry' && m.payload.action === 'OPEN'));

  const again = await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'entry', uid: 'A18C339F' } });
  assert.equal(again.body.data.reason, 'ALREADY_INSIDE');
  assert.equal((await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'cong-sau', uid: 'A18C339F' } })).status, 400);

  const manual = await call('POST', '/api/parking/barrier', { role: 'staff', body: { gate: 'exit', action: 'OPEN', licensePlate: '30e-888.88', note: 'Đầu đọc lỗi' } });
  assert.equal(manual.status, 200);
  assert.equal((await call('POST', '/api/parking/barrier', { role: 'staff', body: { gate: 'exit', action: 'BAY' } })).status, 400);

  const all = (await call('GET', '/api/parking/logs', { role: 'manager' })).body;
  assert.equal(all.pagination.total, 3);
  assert.equal(all.data[0].source, 'manual', 'mới nhất trước');
  const exits = (await call('GET', '/api/parking/logs?gate=exit', { role: 'manager' })).body.data;
  assert.deepEqual(exits.map((l) => l.licensePlate), ['30E-888.88']);
  const search = (await call('GET', '/api/parking/logs?q=bình', { role: 'staff' })).body.data;
  assert.equal(search.length, 2);
  assert.equal((await call('GET', '/api/parking/logs?gate=abc', { role: 'staff' })).status, 400);
  assert.equal((await call('GET', '/api/parking/logs?from=200&to=100', { role: 'staff' })).status, 400);
});

test('UC12: trạng thái thiết bị', async () => {
  let device = (await call('GET', '/api/devices', { role: 'staff' })).body.data;
  assert.equal(device.esp32Online, false);
  assert.equal(device.mqttConnected, true);
  await getDb().ref('parking/device').update({ lastSeen: Date.now(), ipAddress: '192.168.1.50' });
  device = (await call('GET', '/api/devices', { role: 'staff' })).body.data;
  assert.equal(device.esp32Online, true);
  assert.equal(device.ipAddress, '192.168.1.50');
});

test('UC13: báo cáo thống kê', async () => {
  await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'entry', uid: 'E34B192A' } });
  await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'entry', uid: 'GUEST001' } });
  await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'exit', uid: 'GUEST001' } });
  await call('POST', '/api/parking/verify', { role: 'staff', body: { gate: 'entry', uid: 'FFFF0000' } });

  const report = (await call('GET', '/api/reports/summary', { role: 'manager' })).body.data;
  assert.deepEqual(
    { ...report.traffic, peakHour: undefined, avgDurationMs: undefined },
    { total: 4, entries: 2, exits: 1, rejected: 1, residents: 1, guests: 1, avgDurationMinutes: 0, peakHour: undefined, avgDurationMs: undefined }
  );
  assert.equal(report.hourly.reduce((sum, h) => sum + h.entries, 0), 2);
  assert.equal(report.daily.length, 1);
  assert.equal(report.cards.active, 3);
  assert.equal(report.cards.inside, 1);
  assert.equal(report.occupancy.totalSlots, 4);
  assert.equal((await call('GET', '/api/reports/summary?from=10&to=5', { role: 'manager' })).status, 400);
});

test('UC13: thời gian gửi trung bình dưới 1 phút vẫn được tính', async () => {
  // Hai lượt ra 20 giây và 30 giây ở một khoảng thời gian riêng (không lẫn với các test khác)
  const logs = getDb().ref('parking/logs');
  await logs.push({ gate: 'exit', result: 'SUCCESS', cardType: 'guest', durationMs: 20000, timestamp: 1000 });
  await logs.push({ gate: 'exit', result: 'SUCCESS', cardType: 'guest', durationMs: 30000, timestamp: 2000 });
  const { traffic } = (await call('GET', '/api/reports/summary?from=0&to=5000', { role: 'manager' })).body.data;
  assert.equal(traffic.exits, 2);
  assert.equal(traffic.avgDurationMs, 25000);
  assert.equal(traffic.avgDurationMinutes, 0);
});

test('UC14/UC15: quản trị viên tạo, đổi vai trò, khóa, xóa tài khoản', async () => {
  const created = await call('POST', '/api/users', {
    role: 'admin',
    body: { fullName: 'Phạm Thu Trang', email: 'Trang@Example.com', password: '12345678', role: 'staff' }
  });
  assert.equal(created.status, 201);
  const { uid } = created.body.data;
  assert.equal(created.body.data.email, 'trang@example.com');

  assert.equal((await call('POST', '/api/users', { role: 'admin', body: { fullName: 'X', email: 'trang@example.com', password: '12345678' } })).status, 409);
  assert.equal((await call('POST', '/api/users', { role: 'admin', body: { fullName: 'X', email: 'x@example.com', password: '123' } })).status, 400);

  assert.equal((await call('PATCH', `/api/users/${uid}`, { role: 'admin', body: { role: 'manager' } })).body.data.role, 'manager');
  assert.equal((await call('PATCH', `/api/users/${uid}`, { role: 'admin', body: { role: 'boss' } })).status, 400);
  assert.equal((await call('PATCH', `/api/users/${uid}`, { role: 'admin', body: { status: 'locked' } })).body.data.status, 'locked');
  assert.equal((await call('PATCH', '/api/users/demo-admin-01', { role: 'admin', body: { status: 'locked' } })).status, 400, 'không tự khóa mình');
  assert.equal((await call('PATCH', '/api/users/demo-admin-01', { role: 'admin', body: { role: 'staff' } })).status, 400, 'không tự hạ quyền');
  assert.equal((await call('DELETE', '/api/users/demo-admin-01', { role: 'admin' })).status, 400);

  const audit = Object.values((await getDb().ref('parking/auditLogs').once('value')).val());
  assert.deepEqual(audit.map((a) => a.action), ['user.create', 'user.update', 'user.update']);

  assert.equal((await call('DELETE', `/api/users/${uid}`, { role: 'admin' })).status, 200);
  assert.equal((await call('DELETE', `/api/users/${uid}`, { role: 'admin' })).status, 404);
});

test('Tài khoản bị khóa không dùng được API', async () => {
  await call('PATCH', '/api/users/demo-staff-01', { role: 'admin', body: { status: 'locked' } });
  assert.equal((await call('GET', '/api/auth/me', { role: 'staff' })).status, 403);
});

test('Ghi chú sự cố đặc biệt: chỉ nhân viên bãi đỗ thao tác', async () => {
  assert.equal((await call('GET', '/api/incidents', { role: 'admin' })).status, 403);
  assert.equal((await call('GET', '/api/incidents', { role: 'manager' })).status, 403);
  const created = await call('POST', '/api/incidents', {
    role: 'staff',
    body: { type: 'lost_card', licensePlate: '29a-555.66', cardUid: 'guest001', customerName: 'Nguyễn B', description: 'Khách báo mất thẻ gửi xe' }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.licensePlate, '29A-555.66');
  assert.equal(created.body.data.cardUid, 'GUEST001');
  assert.equal(created.body.data.status, 'open');

  const { id } = created.body.data;
  const resolved = await call('PATCH', `/api/incidents/${id}`, {
    role: 'staff',
    body: { status: 'resolved', resolutionNote: 'Đã đối chiếu giấy tờ và cho xe ra' }
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.data.status, 'resolved');
  assert.ok(resolved.body.data.resolvedAt > 0);

  const list = await call('GET', '/api/incidents?status=resolved&type=lost_card', { role: 'staff' });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);

  assert.equal((await call('DELETE', `/api/incidents/${id}`, { role: 'manager' })).status, 403);
  assert.equal((await call('DELETE', `/api/incidents/${id}`, { role: 'staff' })).status, 200);
});

test('Quản lý nhân viên bãi đỗ: chỉ quản lý thao tác được trên role staff', async () => {
  assert.equal((await call('GET', '/api/staff', { role: 'staff' })).status, 403);
  assert.equal((await call('GET', '/api/staff', { role: 'admin' })).status, 403);

  const created = await call('POST', '/api/staff', {
    role: 'manager',
    body: { fullName: 'Lê Minh Tú', email: 'tu.nv@smartparking.vn', password: '12345678', employeeCode: 'nv01', phone: '0911223344', shift: 'morning', note: 'Cổng vào' }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.role, 'staff');
  assert.equal(created.body.data.employeeCode, 'NV01');
  const { uid } = created.body.data;

  const list = await call('GET', '/api/staff', { role: 'manager' });
  assert.equal(list.status, 200);
  assert.ok(list.body.data.every((u) => u.role === 'staff'));
  assert.ok(list.body.data.some((u) => u.uid === uid));

  const updated = await call('PATCH', `/api/staff/${uid}`, {
    role: 'manager',
    body: { shift: 'night', status: 'locked', note: 'Nghỉ phép' }
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.shift, 'night');
  assert.equal(updated.body.data.status, 'locked');

  // Quản lý không được sửa hoặc xóa admin / manager khác
  assert.equal((await call('PATCH', '/api/staff/demo-admin-01', { role: 'manager', body: { status: 'locked' } })).status, 403);
  assert.equal((await call('DELETE', '/api/staff/demo-admin-01', { role: 'manager' })).status, 403);

  assert.equal((await call('DELETE', `/api/staff/${uid}`, { role: 'manager' })).status, 200);
});

test('Audit log: chỉ quản trị viên xem được nhật ký thao tác', async () => {
  assert.equal((await call('GET', '/api/audit-logs', { role: 'manager' })).status, 403);
  assert.equal((await call('GET', '/api/audit-logs', { role: 'staff' })).status, 403);

  await call('POST', '/api/staff', {
    role: 'manager',
    body: { fullName: 'NV Audit', email: 'audit.nv@smartparking.vn', password: '12345678' }
  });
  const res = await call('GET', '/api/audit-logs?action=staff.create&q=audit.nv', { role: 'admin' });
  assert.equal(res.status, 200);
  assert.equal(res.body.pagination.total, 1);
  assert.equal(res.body.data[0].action, 'staff.create');
  assert.equal(res.body.data[0].actorEmail, 'manager@smartparking.vn');
});
