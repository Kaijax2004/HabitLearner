const http = require('http');

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const options = {
      hostname: 'localhost',
      port: 6666,
      path,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data ? Buffer.byteLength(data) : 0,
      }
    };
    if (token) options.headers['Authorization'] = `Bearer ${token}`;
    const req = http.request(options, (res) => {
      let chunks = '';
      res.on('data', (d) => { chunks += d; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: chunks ? JSON.parse(chunks) : {} });
        } catch (e) {
          resolve({ status: res.statusCode, body: chunks });
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  const ts = Date.now();
  const name = `Alice_${ts}`;
  const email = `alice_${ts}@example.com`;
  const password = 'Passw0rd!';

  const reg = await request('POST', '/api/auth/register', { name, email, password });
  console.log('register:', reg);
  if (reg.status !== 201 || !reg.body?.success) {
    console.error('register failed');
    process.exit(1);
  }
  const token = reg.body.data.token;

  const profile = await request('GET', '/api/auth/profile', null, token);
  console.log('profile:', profile);
  if (profile.status !== 200 || !profile.body?.success) {
    console.error('profile failed');
    process.exit(1);
  }

  const overview = await request('GET', '/api/stats/overview', null, token);
  console.log('stats overview:', overview);
  if (overview.status !== 200 || !overview.body?.success) {
    console.error('stats overview failed');
    process.exit(1);
  }

  const createHabit = await request('POST', '/api/habits', {
    name: '阅读',
    icon: '📚',
    category: '学习',
    frequency: 'daily',
    target: 1
  }, token);
  console.log('create habit:', createHabit);
  if (createHabit.status !== 201 || !createHabit.body?.success) {
    console.error('create habit failed');
    process.exit(1);
  }
  const habitId = createHabit.body.data.id;

  const checkIn = await request('POST', `/api/habits/${habitId}/check-in`, { comment: { title: '开始', content: '第一天' } }, token);
  console.log('check-in:', checkIn);
  if (checkIn.status !== 200 || !checkIn.body?.success) {
    console.error('check-in failed');
    process.exit(1);
  }

  console.log('smoke test passed');
  process.exit(0);
})();