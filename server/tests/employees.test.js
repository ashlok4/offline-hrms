import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createCtx, expectError, API, PNG, JPG, WEBP } from './helpers.js';

let c;
beforeAll(() => { c = createCtx(); });
afterAll(() => c.cleanup());

const NEW = { first_name: 'Test', last_name: 'Person', email: 'test.person@hrms.test', hire_date: '2026-02-02' };

describe('GET /employees (list)', () => {
  it('Admin/HR: paged envelope, default sort last_name, shape', async () => {
    const r = await c.as('hr').get('/employees');
    expect(r.status).toBe(200);
    expect(r.body.meta).toEqual({ page: 1, pageSize: 20, total: 27 });
    expect(r.body.data).toHaveLength(20);
    const names = r.body.data.map((e) => e.last_name.toLowerCase());
    expect([...names].sort()).toEqual(names);
    expect(r.body.data[0]).toEqual(expect.objectContaining({
      id: expect.any(Number), employee_code: expect.any(String), first_name: expect.any(String), last_name: expect.any(String),
      full_name: expect.any(String), email: expect.any(String), hire_date: expect.any(String), status: expect.stringMatching(/active|inactive/),
      department_name: expect.anything(), created_at: expect.any(String), updated_at: expect.any(String),
    }));
    expect(r.body.data[0]).toHaveProperty('photo_url');
    expect(r.body.data[0]).toHaveProperty('manager_id');
  });
  it('paging, q search, filters and sort', async () => {
    const p2 = await c.as('admin').get('/employees?page=2&pageSize=10&sort=id');
    expect(p2.body.meta).toEqual({ page: 2, pageSize: 10, total: 27 });
    expect(p2.body.data.map((e) => e.id)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    const desc = await c.as('admin').get('/employees?sort=-id&pageSize=3');
    expect(desc.body.data.map((e) => e.id)).toEqual([27, 26, 25]);
    const q = await c.as('admin').get('/employees?q=KAVYA');
    expect(q.body.data.map((e) => e.employee_code)).toEqual(['E0003']);
    const byCode = await c.as('admin').get('/employees?q=e0010');
    expect(byCode.body.data.map((e) => e.employee_code)).toEqual(['E0010']);
    const inactive = await c.as('admin').get('/employees?status=inactive');
    expect(inactive.body.meta.total).toBe(2);
    const mgr = await c.as('admin').get(`/employees?manager_id=${c.idOf('E0003')}`);
    expect(mgr.body.data.map((e) => e.employee_code).sort()).toEqual(['E0004', 'E0005', 'E0006', 'E0026']);
    const dept = await c.as('admin').get('/employees?department_id=1&pageSize=100');
    expect(dept.body.data.length).toBeGreaterThan(5);
    expect(dept.body.data.every((e) => e.department_name === 'Engineering')).toBe(true);
  });
  it('invalid query -> 400 (page 0, pageSize 101, unknown sort, bad status)', async () => {
    for (const qs of ['page=0', 'pageSize=101', 'pageSize=0', 'sort=password', 'status=gone', 'page=abc']) {
      expectError(await c.as('admin').get(`/employees?${qs}`), 400, 'VALIDATION_ERROR');
    }
  });
});

describe('GET /employees/:id', () => {
  it('Admin/HR any; 404 unknown; 400 bad id', async () => {
    const r = await c.as('hr').get(`/employees/${c.idOf('E0004')}`);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ employee_code: 'E0004', full_name: 'Rohan Iyer', department_name: 'Engineering', designation_title: 'Senior Engineer', manager_name: 'Kavya Menon', status: 'active' });
    expectError(await c.as('hr').get('/employees/99999'), 404, 'NOT_FOUND');
    expectError(await c.as('hr').get('/employees/0'), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').get('/employees/1.5'), 400, 'VALIDATION_ERROR');
  });
  it('Employee: own profile only', async () => {
    const own = await c.as('E0006').get(`/employees/${c.idOf('E0006')}`);
    expect(own.status).toBe(200);
    expectError(await c.as('E0006').get(`/employees/${c.idOf('E0007')}`), 403, 'FORBIDDEN');
    expectError(await c.as('E0006').get('/employees/99999'), 403, 'FORBIDDEN'); // never leak existence: 403 not 404 (or at least not 200)
  });
});

describe('POST /employees', () => {
  it('creates with auto employee_code, defaults, relations', async () => {
    const r = await c.as('hr').post('/employees', { ...NEW, department_id: 1, designation_id: 5, manager_id: c.idOf('E0003'), phone: '+91-9000012345', address: '1 Demo Street' });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ first_name: 'Test', last_name: 'Person', full_name: 'Test Person', status: 'active', department_name: 'Engineering', manager_name: 'Kavya Menon', photo_url: null });
    expect(r.body.data.employee_code).toMatch(/^E\d{4}$/);
    expect(JSON.stringify(r.body)).not.toMatch(/photo_path/);
  });
  it('accepts explicit employee_code and optional nulls', async () => {
    const r = await c.as('admin').post('/employees', { first_name: 'Code', last_name: 'Given', email: 'code.given@hrms.test', hire_date: '2026-03-02', employee_code: 'X9001', phone: null, address: null, date_of_birth: null, department_id: null, manager_id: null });
    expect(r.status).toBe(201);
    expect(r.body.data.employee_code).toBe('X9001');
  });
  it('validation errors -> 400 with details naming the field', async () => {
    const bad = [
      [{ ...NEW, email: 'not-an-email' }, 'email'],
      [{ ...NEW, first_name: '' }, 'first_name'],
      [{ ...NEW, last_name: undefined }, 'last_name'],
      [{ ...NEW, hire_date: '2026-13-40' }, 'hire_date'],
      [{ ...NEW, hire_date: '10/03/2026' }, 'hire_date'],
      [{ ...NEW, first_name: 'x'.repeat(101) }, 'first_name'],
      [{ ...NEW, status: 'retired' }, 'status'],
      [{ ...NEW, phone: 'p'.repeat(31) }, 'phone'],
      [{ ...NEW, department_id: 99999 }, 'department_id'],
      [{ ...NEW, designation_id: 99999 }, 'designation_id'],
      [{ ...NEW, manager_id: 99999 }, 'manager_id'],
    ];
    for (const [body, field] of bad) {
      const r = await c.as('hr').post('/employees', { ...body, email: body.email === 'not-an-email' ? body.email : `v.${Math.random().toString(36).slice(2)}@hrms.test` });
      expectError(r, 400, 'VALIDATION_ERROR');
      expect(JSON.stringify(r.body.error.details ?? r.body.error.message)).toContain(field);
    }
  });
  it('duplicate email (case-insensitive) or employee_code -> 409 CONFLICT', async () => {
    expectError(await c.as('hr').post('/employees', { ...NEW, email: 'TEST.PERSON@hrms.test' }), 409, 'CONFLICT');
    expectError(await c.as('hr').post('/employees', { ...NEW, email: 'other.one@hrms.test', employee_code: 'E0003' }), 409, 'CONFLICT');
  });
});

describe('PATCH /employees/:id', () => {
  it('Admin/HR can update any field; response is the full Employee', async () => {
    const id = c.idOf('E0011');
    const r = await c.as('hr').patch(`/employees/${id}`, { phone: '+91-9111111111', department_id: 3, status: 'active', last_name: 'Joshi-Rao' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ id, phone: '+91-9111111111', department_name: 'Finance', last_name: 'Joshi-Rao', full_name: 'Anita Joshi-Rao' });
  });
  it('empty body -> 400; unknown id -> 404; duplicate email -> 409', async () => {
    const id = c.idOf('E0011');
    expectError(await c.as('hr').patch(`/employees/${id}`, {}), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').patch('/employees/99999', { phone: '1' }), 404, 'NOT_FOUND');
    expectError(await c.as('hr').patch(`/employees/${id}`, { email: c.emailOf('E0012') }), 409, 'CONFLICT');
  });
  it('Employee may edit own phone/address only', async () => {
    const id = c.idOf('E0012');
    const ok = await c.as('E0012').patch(`/employees/${id}`, { phone: '+91-9222222222', address: '5 Sample Road' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ phone: '+91-9222222222', address: '5 Sample Road' });
    for (const body of [{ first_name: 'Hacker' }, { status: 'inactive' }, { manager_id: 1 }, { department_id: 2 }, { email: 'x@hrms.test' }, { phone: '1', hire_date: '2020-01-01' }]) {
      expectError(await c.as('E0012').patch(`/employees/${id}`, body), 403, 'FORBIDDEN');
    }
    const after = await c.as('hr').get(`/employees/${id}`);
    expect(after.body.data.first_name).toBe('Sameer');       // nothing from the rejected bodies applied
    expect(after.body.data.phone).toBe('+91-9222222222');
  });
  it('Employee cannot edit someone else', async () => {
    expectError(await c.as('E0012').patch(`/employees/${c.idOf('E0013')}`, { phone: '1' }), 403, 'FORBIDDEN');
  });
  it('manager_id: self / nonexistent -> 400; cycles (direct and longer) -> 400; valid reassignment ok', async () => {
    const a = c.idOf('E0004'), b = c.idOf('E0007'); // E0007 reports to E0004
    expectError(await c.as('hr').patch(`/employees/${a}`, { manager_id: a }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').patch(`/employees/${a}`, { manager_id: 99999 }), 400, 'VALIDATION_ERROR');
    expectError(await c.as('hr').patch(`/employees/${a}`, { manager_id: b }), 400, 'VALIDATION_ERROR');           // A manages B, B manages A
    // longer chain: E0003 -> E0004 -> E0007 ; making E0003 report to E0007 closes a loop
    expectError(await c.as('hr').patch(`/employees/${c.idOf('E0003')}`, { manager_id: b }), 400, 'VALIDATION_ERROR');
    const ok = await c.as('hr').patch(`/employees/${b}`, { manager_id: c.idOf('E0005') });
    expect(ok.status).toBe(200); expect(ok.body.data.manager_name).toBe('Meera Nair');
    const clear = await c.as('hr').patch(`/employees/${b}`, { manager_id: null });
    expect(clear.status).toBe(200); expect(clear.body.data.manager_id).toBeNull();
    await c.as('hr').patch(`/employees/${b}`, { manager_id: a });
  });
});

describe('DELETE /employees/:id (soft delete)', () => {
  it('Admin/HR: 204, status inactive, user deactivated, record kept; manager reports get manager_id NULL', async () => {
    const mgr = c.idOf('E0010'); // head of sales with reports
    const reports = c.db.prepare('SELECT id FROM employees WHERE manager_id = ?').all(mgr).map((r) => r.id);
    expect(reports.length).toBeGreaterThan(0);
    const r = await c.as('hr').delete(`/employees/${mgr}`);
    expect(r.status).toBe(204); expect(r.text).toBe('');
    const after = await c.as('hr').get(`/employees/${mgr}`);
    expect(after.status).toBe(200); expect(after.body.data.status).toBe('inactive');
    expect(c.db.prepare('SELECT is_active FROM users WHERE employee_id = ?').get(mgr).is_active).toBe(0);
    for (const rid of reports) expect(c.db.prepare('SELECT manager_id FROM employees WHERE id = ?').get(rid).manager_id).toBeNull();
    expectError(await c.anon.post('/auth/login', { email: c.emailOf('E0010'), password: c.passwordOf('E0010') }), 401, 'INVALID_CREDENTIALS');
  });
  it('self-deactivation -> 409; unknown -> 404; Employee -> 403', async () => {
    expectError(await c.as('hr').delete('/employees/2'), 409, 'CONFLICT');
    expectError(await c.as('hr').delete('/employees/99999'), 404, 'NOT_FOUND');
    expectError(await c.as('E0006').delete(`/employees/${c.idOf('E0006')}`), 403, 'FORBIDDEN');
  });
});

describe('departments & designations', () => {
  for (const [kind, field, sortOk] of [['departments', 'name', 'employee_count'], ['designations', 'title', 'employee_count']]) {
    describe(kind, () => {
      it('readable by any user, default pageSize 100, employee_count present', async () => {
        const r = await c.as('E0006').get(`/employees/${kind}`);
        expect(r.status).toBe(200);
        expect(r.body.meta.pageSize).toBe(100);
        expect(r.body.data[0]).toEqual(expect.objectContaining({ id: expect.any(Number), [field]: expect.any(String), employee_count: expect.any(Number) }));
        const names = r.body.data.map((d) => d[field].toLowerCase());
        expect([...names].sort()).toEqual(names);
        const s = await c.as('E0006').get(`/employees/${kind}?sort=-${sortOk}`);
        const counts = s.body.data.map((d) => d.employee_count);
        expect([...counts].sort((a, b) => b - a)).toEqual(counts);
      });
      it('CRUD with duplicate (case-insensitive) and in-use protection', async () => {
        const body = { [field]: 'Zeta Unit', description: 'temp' };
        const cr = await c.as('hr').post(`/employees/${kind}`, body);
        expect(cr.status).toBe(201);
        const id = cr.body.data.id;
        expect(cr.body.data).toMatchObject({ [field]: 'Zeta Unit', employee_count: 0 });
        expectError(await c.as('hr').post(`/employees/${kind}`, { [field]: 'zeta unit' }), 409, 'CONFLICT');
        expectError(await c.as('hr').post(`/employees/${kind}`, { [field]: '' }), 400, 'VALIDATION_ERROR');
        expectError(await c.as('hr').post(`/employees/${kind}`, { [field]: 'x'.repeat(101) }), 400, 'VALIDATION_ERROR');
        const g = await c.as('E0006').get(`/employees/${kind}/${id}`);
        expect(g.status).toBe(200);
        const p = await c.as('hr').patch(`/employees/${kind}/${id}`, { [field]: 'Zeta Unit 2' });
        expect(p.status).toBe(200); expect(p.body.data[field]).toBe('Zeta Unit 2');
        expectError(await c.as('hr').patch(`/employees/${kind}/${id}`, { [field]: kind === 'departments' ? 'Sales' : 'Engineer' }), 409, 'CONFLICT');
        expectError(await c.as('hr').patch(`/employees/${kind}/99999`, { [field]: 'Q' }), 404, 'NOT_FOUND');
        // in use -> 409
        const col = kind === 'departments' ? 'department_id' : 'designation_id';
        c.db.prepare(`UPDATE employees SET ${col} = ? WHERE id = ?`).run(id, c.idOf('E0020'));
        expectError(await c.as('hr').delete(`/employees/${kind}/${id}`), 409, 'CONFLICT');
        c.db.prepare(`UPDATE employees SET ${col} = NULL WHERE id = ?`).run(c.idOf('E0020'));
        const del = await c.as('hr').delete(`/employees/${kind}/${id}`);
        expect(del.status).toBe(204);
        expectError(await c.as('hr').get(`/employees/${kind}/${id}`), 404, 'NOT_FOUND');
      });
    });
  }
  it('route order: /employees/departments is not captured by /employees/:id', async () => {
    const r = await c.as('hr').get('/employees/departments');
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.data)).toBe(true);
  });
});

describe('photo upload', () => {
  const upload = (who, id, buf, name = 'p.png', type = 'image/png') =>
    c.token(who).then((t) => request(c.app).post(`${API}/employees/${id}/photo`).set('Authorization', `Bearer ${t}`).attach('photo', buf, { filename: name, contentType: type }));

  it('Employee uploads own photo (png): 200 with photo_url, random filename stored, served to owner only (+Admin/HR)', async () => {
    const id = c.idOf('E0005');
    const r = await upload('E0005', id, PNG);
    expect(r.status).toBe(200);
    expect(r.body.data.photo_url).toMatch(/^\/api\/v1\/uploads\/[a-f0-9]{32}\.png$/);
    const file = r.body.data.photo_url.split('/').pop();
    expect(fs.existsSync(path.join(c.uploadsDir, file))).toBe(true);
    const own = await request(c.app).get(r.body.data.photo_url).set('Authorization', `Bearer ${await c.token('E0005')}`);
    expect(own.status).toBe(200);
    expect(own.headers['content-type']).toMatch(/image\/png/);
    expect(own.headers['x-content-type-options']).toBe('nosniff');
    expect((await request(c.app).get(r.body.data.photo_url).set('Authorization', `Bearer ${await c.token('hr')}`)).status).toBe(200);
    expectError(await request(c.app).get(r.body.data.photo_url).set('Authorization', `Bearer ${await c.token('E0006')}`), 403, 'FORBIDDEN');
    expectError(await request(c.app).get(r.body.data.photo_url), 401, 'UNAUTHENTICATED');
  });
  it('replacing deletes the previous file; jpeg and webp accepted; client mimetype/extension ignored', async () => {
    const id = c.idOf('E0005');
    const first = (await c.as('E0005').get(`/employees/${id}`)).body.data.photo_url.split('/').pop();
    const r = await upload('E0005', id, JPG, 'evil.exe', 'application/octet-stream');
    expect(r.status).toBe(200);
    expect(r.body.data.photo_url).toMatch(/\.jpg$/);
    expect(fs.existsSync(path.join(c.uploadsDir, first))).toBe(false);
    const w = await upload('hr', id, WEBP, 'x.txt', 'text/plain');
    expect(w.status).toBe(200); expect(w.body.data.photo_url).toMatch(/\.webp$/);
  });
  it('rejects non-images / signature mismatch -> 400; >2MB -> 413; missing file -> 400', async () => {
    const id = c.idOf('E0005');
    expectError(await upload('E0005', id, Buffer.from('<?php echo 1; ?>'), 'shell.png', 'image/png'), 400, 'VALIDATION_ERROR');
    expectError(await upload('E0005', id, Buffer.from('GIF89a' + 'x'.repeat(50)), 'a.png', 'image/png'), 400, 'VALIDATION_ERROR');
    expectError(await upload('E0005', id, Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 10)]), 'big.png'), 413, 'PAYLOAD_TOO_LARGE');
    const none = await request(c.app).post(`${API}/employees/${id}/photo`).set('Authorization', `Bearer ${await c.token('E0005')}`).field('x', 'y');
    expectError(none, 400, 'VALIDATION_ERROR');
  });
  it('Employee cannot upload/delete for others (403); Admin/HR can; DELETE removes file -> 204', async () => {
    const other = c.idOf('E0006');
    expectError(await upload('E0005', other, PNG), 403, 'FORBIDDEN');
    expectError(await c.as('E0005').delete(`/employees/${other}/photo`), 403, 'FORBIDDEN');
    const ok = await upload('hr', other, PNG);
    expect(ok.status).toBe(200);
    const file = ok.body.data.photo_url.split('/').pop();
    const del = await c.as('hr').delete(`/employees/${other}/photo`);
    expect(del.status).toBe(204);
    expect(fs.existsSync(path.join(c.uploadsDir, file))).toBe(false);
    expect((await c.as('hr').get(`/employees/${other}`)).body.data.photo_url).toBeNull();
  });
  it('uploads route only serves valid generated filenames (path traversal / odd names -> 404)', async () => {
    for (const name of ['..%2F..%2Fpackage.json', 'abc.png', 'A'.repeat(32) + '.png', 'a'.repeat(32) + '.gif']) {
      const r = await c.as('admin').get(`/uploads/${name}`);
      expect([404, 400]).toContain(r.status);
    }
  });
});
