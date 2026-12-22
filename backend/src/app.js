const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const camera = require('./controllers/cameraController');
const { getDbMode } = require('./config/firebase');
const { isConnected } = require('./config/mqtt');
const { asyncRoute } = require('./utils');
const swaggerUi = require('swagger-ui-express');
const openapi = require('./openapi');

const app = express();
app.use(cors());
app.use(express.json());

// Tài liệu tương tác dùng cùng origin với API đang chạy.
app.get('/api-docs/openapi.json', (req, res) => res.json(openapi));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapi, {
  swaggerOptions: { persistAuthorization: false },
  customSiteTitle: 'Smart Parking REST API'
}));

// Kiểm tra server còn sống (không cần đăng nhập)
app.get('/health', (req, res) => {
  res.json({ status: 'OK', database: getDbMode(), mqttConnected: isConnected(), timestamp: new Date().toISOString() });
});

// ESP32-CAM gửi ảnh biển số (thiết bị dùng khóa camera, không dùng token đăng nhập)
app.post(
  '/api/camera/:gate/snapshot',
  camera.cameraAuth,
  express.raw({ type: ['image/jpeg', 'application/octet-stream'], limit: '3mb' }),
  asyncRoute(camera.upload)
);

app.use('/api', routes);

app.use((req, res) => res.status(404).json({ success: false, message: 'Không tìm thấy API' }));

// Lỗi chung: lỗi có mã (httpError) trả nguyên thông báo, lỗi khác trả 500
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  const status = error.status || (error.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error('[API]', error);
  res.status(status).json({ success: false, message: status >= 500 ? 'Lỗi máy chủ' : error.message });
});

module.exports = app;
