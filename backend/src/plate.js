// Biển số xe Việt Nam: ghép kết quả OCR thành biển số, chuẩn hóa và so sánh biển lúc vào / lúc ra.
//
// Dạng chuẩn hóa chỉ gồm chữ in hoa và số, bỏ "-", "." và khoảng trắng:
//   ô tô 1 dòng  "30F-999.11"      → "30F99911"
//   ô tô 2 dòng  "51LD" / "123.45" → "51LD12345"
//   xe máy       "29-H1" / "234.56"→ "29H123456"
// Mẫu chung: 2 số mã tỉnh (từ 11 trở lên) + 1–2 chữ cái sê-ri + 4–6 chữ số.
const PLATE_PATTERN = /^(1[1-9]|[2-9]\d)[A-Z]{1,2}\d{4,6}$/;

// OCR hay nhầm chữ ↔ số giống nhau. Biết vị trí nào phải là số, vị trí nào phải là chữ thì sửa lại được.
const TO_DIGIT = { O: '0', D: '0', Q: '0', U: '0', I: '1', L: '1', J: '1', Z: '2', A: '4', S: '5', G: '6', T: '7', B: '8' };
const TO_LETTER = { 0: 'D', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };
// Chữ không bao giờ có trên biển số VN: gặp ở vị trí thứ 4 thì chắc chắn là số bị đọc nhầm
const NEVER_LETTER = { I: '1', J: '1', O: '0', Q: '0', W: '0' };

// "30f-999.11" → "30F99911" (dùng cho cả biển số người dùng nhập và chữ OCR đọc được)
const normalizePlate = (value) => String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

// Sửa nhầm lẫn theo vị trí: 2 ký tự đầu là số, ký tự thứ 3 là chữ, từ ký tự thứ 5 trở đi là số.
// Ký tự thứ 4 có thể là chữ (sê-ri 2 chữ "LD") hoặc số (xe máy "H1") nên chỉ sửa chữ không thể có trên biển.
function fixByPosition(text) {
  return [...text]
    .map((ch, i) => {
      if (i < 2 || i >= 4) return TO_DIGIT[ch] || ch;
      if (i === 2) return TO_LETTER[ch] || ch;
      return NEVER_LETTER[ch] || ch;
    })
    .join('');
}

// Chuỗi OCR → biển số hợp lệ đã chuẩn hóa, hoặc '' nếu không ra được biển số
function toPlate(text) {
  const raw = normalizePlate(text);
  if (raw.length < 7 || raw.length > 10) return '';
  const fixed = fixByPosition(raw);
  return PLATE_PATTERN.test(fixed) ? fixed : '';
}

// Hiển thị: "30F99911" → "30F-999.11", "29H123456" → "29H1-234.56"
function formatPlate(plate) {
  const m = /^(\d{2}[A-Z]{1,2})(\d{4,6})$/.exec(plate || '');
  if (!m) return plate || '';
  let [, series, number] = m;
  if (number.length === 6) {
    series += number[0]; // xe máy: số đầu thuộc sê-ri ("H1")
    number = number.slice(1);
  }
  return `${series}-${number.length === 5 ? `${number.slice(0, 3)}.${number.slice(3)}` : number}`;
}

// Hai vùng chữ có thể là 2 phần của một biển: dòng dưới của biển 2 dòng, hoặc phần bên phải của biển 1 dòng
function isNeighbor(a, b) {
  const [ax1, ay1, ax2, ay2] = a.box;
  const [bx1, by1, bx2, by2] = b.box;
  const height = Math.max(ay2 - ay1, by2 - by1, 1);
  const overlapX = Math.min(ax2, bx2) - Math.max(ax1, bx1);
  const overlapY = Math.min(ay2, by2) - Math.max(ay1, by1);
  const below = by1 >= ay1 + height * 0.4 && by1 - ay2 < height * 1.2 && overlapX > 0;
  const rightOf = bx1 >= ax1 && bx1 - ax2 < height * 1.5 && overlapY > height * 0.3;
  return below || rightOf;
}

// Kết quả OCR [{ text, confidence, box: [x1, y1, x2, y2] }] → { plate, confidence, text }
// OCR có thể cắt một biển thành 1–3 vùng chữ (VD "29A" / "123." / "45"), nên thử mọi chuỗi 1–3 vùng
// đứng liền nhau, chọn chuỗi ra biển số hợp lệ có độ tin cậy trung bình cao nhất.
function readPlate(detections = []) {
  const items = detections
    .filter((d) => d && typeof d.text === 'string' && Array.isArray(d.box) && d.box.length === 4)
    .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);

  const candidates = [];
  const add = (chain) =>
    candidates.push({
      text: chain.map((d) => d.text).join(' '),
      confidence: chain.reduce((sum, d) => sum + (Number(d.confidence) || 0), 0) / chain.length
    });
  for (const a of items) {
    add([a]);
    for (const b of items) {
      if (b === a || !isNeighbor(a, b)) continue;
      add([a, b]);
      for (const c of items) if (c !== a && c !== b && isNeighbor(b, c)) add([a, b, c]);
    }
  }

  let best = null;
  for (const candidate of candidates) {
    const plate = toPlate(candidate.text);
    if (!plate) continue;
    if (!best || candidate.confidence > best.confidence || (candidate.confidence === best.confidence && plate.length > best.plate.length)) {
      best = { plate, confidence: Math.round(candidate.confidence * 100) / 100, text: candidate.text };
    }
  }
  return best || { plate: '', confidence: 0, text: items.map((d) => d.text).join(' ') };
}

// Số ký tự khác nhau tối thiểu giữa 2 chuỗi (thêm / bớt / thay)
function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

// So 2 biển số đã chuẩn hóa: MATCH (trùng) | SIMILAR (lệch 1 ký tự – thường do OCR đọc sai) | MISMATCH
function comparePlates(a, b) {
  if (a === b) return 'MATCH';
  return editDistance(a, b) <= 1 ? 'SIMILAR' : 'MISMATCH';
}

module.exports = { PLATE_PATTERN, normalizePlate, toPlate, formatPlate, readPlate, comparePlates, editDistance };
