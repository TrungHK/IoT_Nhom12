const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const { getDbMode } = require('./config/firebase');
const { isConnected } = require('./config/mqtt');

const app = express();
app.use(cors());
app.use(express.json());

// Kiểm tra server còn sống (không cần đăng nhập)
app.get('/health', (req, res) => {
  res.json({ status: 'OK', database: getDbMode(), mqttConnected: isConnected(), timestamp: new Date().toISOString() });
});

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
