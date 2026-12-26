// Toàn bộ REST API và quyền truy cập, theo sơ đồ Use Case:
//   Quản lý bãi đỗ (manager): UC01–UC09, UC13
//   Nhân viên bãi đỗ (staff): UC01–UC05, UC09–UC12
//   Quản trị viên (admin):    UC01, UC14, UC15
const express = require('express');
const { authenticate, allowRoles } = require('./middleware/auth');
const { asyncRoute: r } = require('./utils');
const parking = require('./controllers/parkingController');
const cards = require('./controllers/cardController');
const reports = require('./controllers/reportController');
const users = require('./controllers/userController');
const camera = require('./controllers/cameraController');
const incidents = require('./controllers/incidentController');

const router = express.Router();
const managerOrStaff = allowRoles('manager', 'staff');
const manager = allowRoles('manager');
const staff = allowRoles('staff');
const admin = allowRoles('admin');

router.use(authenticate);

router.get('/auth/me', (req, res) => res.json({ success: true, data: req.user })); //    UC01

router.get('/parking/status', managerOrStaff, r(parking.getStatus)); //                  UC02–UC04
router.get('/parking/logs', managerOrStaff, r(parking.getLogs)); //                      UC05
router.post('/parking/verify', staff, r(parking.verifyCard)); //                         UC10, UC11
router.post('/parking/barrier', staff, r(parking.triggerBarrier)); //                    UC11
router.get('/devices', staff, r(parking.getDevices)); //                                 UC12
router.get('/camera/snapshots/:id', staff, r(camera.getSnapshot)); //                    ảnh biển số vào/ra (chỉ staff)
router.get('/camera/:gate/stream', staff, r(camera.stream)); //                          luồng video MJPEG trực tiếp (chỉ staff)

router.get('/cards', managerOrStaff, r(cards.list)); //                                  UC06, UC08
router.post('/cards', managerOrStaff, r(cards.upsert)); //                               UC07, UC09 (staff: chỉ thẻ khách)
router.patch('/cards/:uid/toggle', manager, r(cards.toggle)); //                         UC06, UC08
router.patch('/cards/:uid/entry-plate', staff, r(cards.setEntryPlate)); //               nhập biển số thủ công khi OCR lỗi (chỉ staff)
router.delete('/cards/:uid', manager, r(cards.remove)); //                               UC06, UC08

router.get('/reports/summary', manager, r(reports.summary)); //                         UC13

router.get('/incidents', staff, r(incidents.list)); //                                  Ghi chú sự cố (mất thẻ...)
router.post('/incidents', staff, r(incidents.create));
router.patch('/incidents/:id', staff, r(incidents.update));
router.delete('/incidents/:id', staff, r(incidents.remove));

router.get('/staff', manager, r(users.listStaff)); //                                   Quản lý nhân viên bãi đỗ
router.post('/staff', manager, r(users.createStaff));
router.patch('/staff/:uid', manager, r(users.updateStaff));
router.delete('/staff/:uid', manager, r(users.removeStaff));

router.get('/users', admin, r(users.list)); //                                           UC14
router.post('/users', admin, r(users.create)); //                                        UC14
router.patch('/users/:uid', admin, r(users.update)); //                                  UC14, UC15
router.delete('/users/:uid', admin, r(users.remove)); //                                 UC14
router.get('/audit-logs', admin, r(users.listAuditLogs)); //                             Nhật ký thao tác quản trị

module.exports = router;
