// OpenAPI contract for the routes registered in routes.js and app.js.
const string = (description, example) => ({ type: 'string', description, ...(example === undefined ? {} : { example }) });
const integer = (description, example) => ({ type: 'integer', format: 'int64', description, example });
const enumeration = (values, example) => ({ type: 'string', enum: values, example });
const gate = enumeration(['entry', 'exit'], 'entry');
const uid = string('UID thẻ, 4–20 ký tự chữ hoặc số', 'E34B192A');
const object = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const card = object({
  uid, cardType: enumeration(['resident', 'guest'], 'resident'),
  ownerName: string('Tên chủ thẻ, bắt buộc với thẻ cư dân', 'Nguyễn Văn An'),
  licensePlate: string('Biển số', '29A-123.45'), apartment: string('Căn hộ', 'P1204'),
  phone: string('Số điện thoại', '0912345678'), status: enumeration(['active', 'blocked'], 'active'),
  expiresAt: integer('Hạn thẻ khách tính bằng Unix ms, mặc định cuối ngày', 1893456000000)
}, ['uid']);
const user = object({
  fullName: string('Họ tên', 'Nguyễn Minh Quân'), email: string('Email đăng nhập', 'manager@example.com'),
  password: { type: 'string', format: 'password', minLength: 8, writeOnly: true },
  role: enumeration(['admin', 'manager', 'staff'], 'staff')
}, ['fullName', 'email', 'password']);
const updateUser = object({
  fullName: string('Họ tên', 'Nguyễn Minh Quân'), role: enumeration(['admin', 'manager', 'staff'], 'staff'),
  status: enumeration(['active', 'locked'], 'active')
});
const response = description => ({ description, content: { 'application/json': { schema: {
  type: 'object', properties: { success: { type: 'boolean' }, data: {}, message: { type: 'string' }, pagination: { type: 'object', additionalProperties: true } }
} } } });
const param = (name, schema, description) => ({ name, in: 'path', required: true, schema, description });
const query = (name, schema, description) => ({ name, in: 'query', required: false, schema, description });
const json = schema => ({ required: true, content: { 'application/json': { schema } } });
function operation(tag, summary, roles, options = {}) {
  const { body, parameters, publicAccess, camera, created } = options;
  return {
    tags: [tag], summary, description: roles ? `Vai trò: ${roles}.` : undefined,
    security: publicAccess ? [] : camera ? [{ cameraKey: [] }] : [{ bearerAuth: [] }],
    ...(parameters ? { parameters } : {}), ...(body ? { requestBody: json(body) } : {}),
    responses: {
      [created ? '201' : '200']: response('Thành công'),
      ...(publicAccess ? {} : { '400': response('Dữ liệu không hợp lệ'), '401': response('Thiếu hoặc sai thông tin đăng nhập'), '403': response('Không đủ quyền'), '404': response('Không tìm thấy') }),
      '500': response('Lỗi máy chủ')
    }
  };
}
const managerStaff = 'manager, staff';
const staff = 'staff';
const manager = 'manager';
const admin = 'admin';
const uidParam = [param('uid', uid, 'UID cần cập nhật')];
const timeRange = [query('from', { type: 'integer', format: 'int64' }, 'Unix ms bắt đầu'), query('to', { type: 'integer', format: 'int64' }, 'Unix ms kết thúc')];
module.exports = {
  openapi: '3.0.3',
  info: { title: 'Smart Parking REST API', version: '1.0.0', description: 'Tài liệu và công cụ thử API. Khi chạy ở chế độ RAM phát triển, nhập demo-token-manager, demo-token-staff hoặc demo-token-admin trong Authorize. Khi dùng Firebase, nhập ID token hợp lệ. Các thao tác ghi thay đổi dữ liệu của môi trường đang chạy.' },
  servers: [{ url: '/', description: 'Máy chủ đang mở' }],
  tags: ['Hệ thống', 'Tài khoản đăng nhập', 'Bãi đỗ', 'Thẻ', 'Thiết bị', 'Camera', 'Báo cáo', 'Quản trị tài khoản'].map(name => ({ name })),
  components: { securitySchemes: {
    bearerAuth: { type: 'http', scheme: 'bearer', description: 'Firebase ID token hoặc demo-token-manager / demo-token-staff / demo-token-admin ở chế độ dev.' },
    cameraKey: { type: 'apiKey', in: 'header', name: 'X-Camera-Key' }
  } },
  paths: {
    '/health': { get: operation('Hệ thống', 'Kiểm tra trạng thái server', null, { publicAccess: true }) },
    '/api/auth/me': { get: operation('Tài khoản đăng nhập', 'Xem tài khoản hiện tại', 'admin, manager, staff') },
    '/api/parking/status': { get: operation('Bãi đỗ', 'Xem trạng thái bãi', managerStaff) },
    '/api/parking/logs': { get: operation('Bãi đỗ', 'Tra cứu lịch sử', managerStaff, { parameters: [
      query('page', { type: 'integer', minimum: 1, default: 1 }, 'Trang'),
      query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 50 }, 'Số bản ghi'),
      query('gate', gate, 'Cổng'), query('q', { type: 'string' }, 'UID, biển số hoặc chủ xe'),
      ...timeRange, query('plateCheck', { type: 'string' }, 'Kết quả kiểm tra biển, ví dụ MISMATCH')
    ] }) },
    '/api/parking/verify': { post: operation('Bãi đỗ', 'Xác thực thẻ và ghi lượt', staff, { body: object({
      gate, uid, skipPlateCheck: { type: 'boolean', default: false, description: 'Chỉ dùng sau khi nhân viên đã đối chiếu' }
    }, ['gate', 'uid']) }) },
    '/api/parking/barrier': { post: operation('Bãi đỗ', 'Điều khiển cổng thủ công', staff, { body: object({
      gate, action: enumeration(['OPEN', 'CLOSE'], 'OPEN'), licensePlate: string('Biển số', '29A-123.45'), note: string('Ghi chú')
    }, ['gate']) }) },
    '/api/cards': {
      get: operation('Thẻ', 'Danh sách thẻ', managerStaff),
      post: operation('Thẻ', 'Thêm hoặc cập nhật thẻ', managerStaff, { body: card, created: true })
    },
    '/api/cards/{uid}/toggle': { patch: operation('Thẻ', 'Đảo trạng thái khóa thẻ', manager, { parameters: uidParam }) },
    '/api/cards/{uid}': { delete: operation('Thẻ', 'Xóa thẻ', manager, { parameters: uidParam }) },
    '/api/devices': { get: operation('Thiết bị', 'Xem trạng thái thiết bị và OCR', staff) },
    '/api/camera/{gate}/snapshot': { post: { ...operation('Camera', 'Gửi ảnh JPEG từ camera', null, {
      camera: true, created: true, parameters: [param('gate', gate, 'Cổng'), query('requestId', { type: 'string' }, 'Mã yêu cầu chụp')]
    }), requestBody: { required: true, content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } } } },
    '/api/camera/snapshots/{id}': { get: {
      ...operation('Camera', 'Xem ảnh đã lưu', managerStaff, { parameters: [param('id', { type: 'string' }, 'Mã ảnh')] }),
      responses: { '200': { description: 'Ảnh JPEG', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } }, '401': response('Thiếu token'), '403': response('Không đủ quyền'), '404': response('Không tìm thấy ảnh') }
    } },
    '/api/reports/summary': { get: operation('Báo cáo', 'Thống kê hoạt động', manager, { parameters: timeRange }) },
    '/api/users': {
      get: operation('Quản trị tài khoản', 'Danh sách tài khoản', admin),
      post: operation('Quản trị tài khoản', 'Tạo tài khoản', admin, { body: user, created: true })
    },
    '/api/users/{uid}': {
      patch: operation('Quản trị tài khoản', 'Cập nhật tài khoản', admin, { parameters: [param('uid', { type: 'string' }, 'UID tài khoản')], body: updateUser }),
      delete: operation('Quản trị tài khoản', 'Xóa tài khoản', admin, { parameters: [param('uid', { type: 'string' }, 'UID tài khoản')] })
    }
  }
};
