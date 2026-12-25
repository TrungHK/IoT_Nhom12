// CSDL tạm trong RAM, mô phỏng phần nhỏ API Firebase Realtime Database mà backend dùng:
// ref(path).once('value') / set / update / push / remove, orderByChild().startAt().endAt().limitToLast()
// và orderByKey().endAt().limitToFirst()
function createMemoryDb(initialData = {}) {
  let root = structuredClone(initialData);
  let pushCounter = 0;

  const split = (p) => String(p || '').split('/').filter(Boolean);
  const read = (p) => split(p).reduce((node, key) => (node == null ? undefined : node[key]), root);

  function write(p, value) {
    const keys = split(p);
    if (keys.length === 0) {
      root = value == null ? {} : structuredClone(value);
      return;
    }
    let node = root;
    for (const key of keys.slice(0, -1)) {
      if (node[key] === null || typeof node[key] !== 'object') node[key] = {};
      node = node[key];
    }
    const last = keys[keys.length - 1];
    if (value == null) delete node[last];
    else node[last] = structuredClone(value);
  }

  const snapshot = (value) => ({
    val: () => (value === undefined ? null : structuredClone(value)),
    exists: () => value !== undefined && value !== null,
    numChildren: () => (value && typeof value === 'object' ? Object.keys(value).length : 0)
  });

  function query(p, opts) {
    const valueOf = (key, item) => (opts.byKey ? key : item?.[opts.child]);
    return {
      startAt: (v) => query(p, { ...opts, start: v }),
      endAt: (v) => query(p, { ...opts, end: v }),
      limitToLast: (n) => query(p, { ...opts, last: n }),
      limitToFirst: (n) => query(p, { ...opts, first: n }),
      once: async () => {
        let rows = Object.entries(read(p) || {})
          .filter(([key, item]) => {
            const v = valueOf(key, item);
            return (opts.start === undefined || v >= opts.start) && (opts.end === undefined || v <= opts.end);
          })
          .sort((a, b) => (opts.byKey ? (a[0] < b[0] ? -1 : 1) : (valueOf(...a) ?? 0) - (valueOf(...b) ?? 0)));
        if (opts.last) rows = rows.slice(-opts.last);
        if (opts.first) rows = rows.slice(0, opts.first);
        return snapshot(rows.length ? Object.fromEntries(rows) : null);
      }
    };
  }

  function ref(p = '') {
    return {
      key: split(p).pop() || null,
      once: async () => snapshot(read(p)),
      set: async (value) => write(p, value),
      update: async (values) => {
        for (const [key, value] of Object.entries(values)) write(`${p}/${key}`, value);
      },
      remove: async () => write(p, null),
      push(value) {
        // Khóa tăng dần theo thời gian giống push-id của Firebase
        const key = `${Date.now().toString(36)}${String(pushCounter++).padStart(6, '0')}`;
        if (value !== undefined) write(`${p}/${key}`, value);
        return ref(`${p}/${key}`);
      },
      orderByChild: (child) => query(p, { child }),
      orderByKey: () => query(p, { byKey: true })
    };
  }

  return { ref };
}

module.exports = { createMemoryDb };
