// Kiểm thử đọc và so sánh biển số Việt Nam (hàm thuần, không cần OCR thật)
const test = require('node:test');
const assert = require('node:assert/strict');
const { toPlate, formatPlate, readPlate, comparePlates, normalizePlate } = require('../src/plate');

// Vùng chữ giống kết quả EasyOCR: box = [x1, y1, x2, y2]
const det = (text, box, confidence = 0.9) => ({ text, confidence, box });

test('toPlate: chuẩn hóa và sửa nhầm chữ ↔ số theo vị trí', () => {
  assert.equal(toPlate('30F-999.11'), '30F99911');
  assert.equal(toPlate('29-H1 234.56'), '29H123456');
  assert.equal(toPlate('51LD-088.16'), '51LD08816');
  assert.equal(toPlate('3OF-999.I1'), '30F99911', 'O→0 ở mã tỉnh, I→1 ở phần số');
  assert.equal(toPlate('51G-I23.4S'), '51G12345');
  assert.equal(toPlate('298-123.45'), '29B12345', 'ký tự thứ 3 phải là chữ: 8→B');
  assert.equal(toPlate('VIET NAM'), '');
  assert.equal(toPlate('123'), '');
  assert.equal(toPlate('00B-1012'), '', 'không có mã tỉnh dưới 11 – hay gặp khi ảnh bị lật ngang');
  assert.equal(normalizePlate(' 29a-123.45 '), '29A12345');
});

test('formatPlate: hiển thị đúng dạng biển ô tô và xe máy', () => {
  assert.equal(formatPlate('30F99911'), '30F-999.11');
  assert.equal(formatPlate('29H123456'), '29H1-234.56');
  assert.equal(formatPlate('29A1234'), '29A-1234');
  assert.equal(formatPlate(''), '');
});

test('readPlate: biển 1 dòng, biển 2 dòng, bỏ chữ không phải biển số', () => {
  assert.equal(readPlate([det('30F-999.11', [200, 400, 500, 460])]).plate, '30F99911');

  // Biển xe máy 2 dòng: OCR trả 2 vùng chữ trên/dưới
  const motorbike = readPlate([det('234.56', [320, 440, 470, 490], 0.95), det('29-H1', [330, 380, 460, 430], 0.88)]);
  assert.equal(motorbike.plate, '29H123456');
  assert.equal(motorbike.confidence, 0.92);

  // Biển 1 dòng bị tách làm 2 vùng trái/phải
  assert.equal(readPlate([det('30F-', [200, 400, 300, 460]), det('999.11', [310, 402, 480, 462])]).plate, '30F99911');

  // Biển 2 dòng bị tách làm 3 vùng (gặp thật khi thử EasyOCR): "29A" / "123." + "45"
  const threeParts = [det('123.', [327, 433, 420, 480]), det('45', [425, 435, 470, 481]), det('29A', [345, 380, 450, 428])];
  assert.equal(readPlate(threeParts).plate, '29A12345');

  // Chữ khác trong ảnh (logo, nhãn dán) không làm sai kết quả
  const noisy = readPlate([det('TOYOTA', [300, 100, 500, 150], 0.99), det('51G-123.45', [250, 400, 550, 460], 0.8)]);
  assert.equal(noisy.plate, '51G12345');

  const none = readPlate([det('HELLO', [0, 0, 100, 40])]);
  assert.deepEqual(none, { plate: '', confidence: 0, text: 'HELLO' });
  assert.equal(readPlate([]).plate, '');
});

test('comparePlates: trùng, lệch 1 ký tự (OCR đọc sai), khác hẳn', () => {
  assert.equal(comparePlates('30F99911', '30F99911'), 'MATCH');
  assert.equal(comparePlates('30F99911', '30F99917'), 'SIMILAR');
  assert.equal(comparePlates('30F99911', '30F9991'), 'SIMILAR');
  assert.equal(comparePlates('30F99911', '51G12345'), 'MISMATCH');
});
