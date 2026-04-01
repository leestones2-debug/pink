'use strict';
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
const db = new Database('./pink_smm.db');

/* ══════════════════════════════════════
   DB INIT
══════════════════════════════════════ */
db.exec(`
PRAGMA journal_mode=WAL;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT DEFAULT 'user',
  balance REAL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  api_id INTEGER,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  platform TEXT NOT NULL,
  description TEXT DEFAULT '',
  rate REAL NOT NULL,
  min_qty INTEGER DEFAULT 100,
  max_qty INTEGER DEFAULT 1000000,
  active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  service_id INTEGER NOT NULL,
  api_order_id TEXT,
  link TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  charge REAL NOT NULL,
  status TEXT DEFAULT 'pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(service_id) REFERENCES services(id)
);
CREATE TABLE IF NOT EXISTS charge_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'manual',
  status TEXT DEFAULT 'pending',
  note TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
`);

// 기본 설정
[
  ['api_key',''],['api_endpoint','https://smmfollows.com/api/v2'],
  ['margin_rate','50'],['exchange_rate','1380'],
  ['site_name','PINK SMM'],['kakao_link','https://open.kakao.com/o/sphCuRed']
].forEach(([k,v]) => db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run(k,v));

// 기본 관리자
if (!db.prepare("SELECT id FROM users WHERE role='admin'").get()) {
  db.prepare('INSERT OR IGNORE INTO users(username,email,password,role,balance) VALUES(?,?,?,?,?)').run(
    'admin','admin@pink-smm.kr', bcrypt.hashSync('admin1234',10), 'admin', 0
  );
}

// 기본 서비스
if (!db.prepare('SELECT id FROM services LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO services(api_id,name,category,platform,description,rate,min_qty,max_qty) VALUES(?,?,?,?,?,?,?,?)');
  [
    [1,'YouTube Views — Standard','YouTube','youtube','빠른 시작·안전 처리. 광고 기반 실제 조회수',0.50,1000,1000000],
    [2,'YouTube Views — High Retention','YouTube','youtube','고유지율 조회수. 시청시간 포함',1.20,500,500000],
    [3,'YouTube Subscribers — Real','YouTube','youtube','실계정 구독자. 드롭 보상 포함',2.50,100,50000],
    [4,'YouTube Likes','YouTube','youtube','빠른 좋아요. 즉시 시작',0.80,50,100000],
    [5,'YouTube Watch Time Hours','YouTube','youtube','수익화 4,000시간 달성용 시청시간',5.00,100,10000],
    [6,'TikTok Followers — Real','TikTok','tiktok','실계정 팔로워. 빠른 처리',1.80,100,100000],
    [7,'TikTok Views — Fast','TikTok','tiktok','즉시 시작. 대용량 처리 가능',0.20,1000,5000000],
    [8,'TikTok Likes','TikTok','tiktok','빠른 좋아요 증가',0.40,100,500000],
    [9,'TikTok Shares','TikTok','tiktok','바이럴 공유 증가',0.60,100,100000],
    [10,'Instagram Followers — Real','Instagram','instagram','실계정 팔로워. 드롭 보상',1.50,100,100000],
    [11,'Instagram Likes — Fast','Instagram','instagram','즉시 좋아요 증가',0.30,50,500000],
    [12,'Instagram Reel Views','Instagram','instagram','릴스 조회수 증가',0.25,1000,10000000],
    [13,'Instagram Story Views','Instagram','instagram','스토리 조회수',0.35,100,1000000],
    [14,'Facebook Page Likes','Facebook','other','페이스북 페이지 좋아요',1.00,100,50000],
    [15,'Twitter/X Followers','Twitter/X','other','X 팔로워 증가. 수익화 지원',2.00,100,100000],
    [16,'Telegram Channel Members','Telegram','other','텔레그램 채널 멤버',1.50,100,100000],
    [17,'Naver Blog Views','Naver','naver','네이버 블로그 방문수 증가',2.00,100,100000],
    [18,'Naver Place Saves','Naver','naver','네이버 플레이스 저장 증가',3.00,50,50000],
  ].forEach(r => ins.run(...r));
}

/* ══════════════════════════════════════
   MIDDLEWARE
══════════════════════════════════════ */
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname,'public')));
app.use(session({ secret:'pink-smm-2024', resave:false, saveUninitialized:false, cookie:{maxAge:7*24*3600*1000} }));

const auth = (req,res,next) => req.session.userId ? next() : res.status(401).json({error:'로그인이 필요합니다'});
const adminOnly = (req,res,next) => req.session.role==='admin' ? next() : res.status(403).json({error:'관리자 권한 필요'});

const getSetting = k => { const r=db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r?r.value:''; };
const sellPrice = (rate,qty) => rate/1000*qty * parseFloat(getSetting('exchange_rate')||1380) * (1+parseFloat(getSetting('margin_rate')||50)/100);

/* ══════════════════════════════════════
   AUTH API
══════════════════════════════════════ */
app.post('/api/register', (req,res) => {
  const {username,email,password} = req.body;
  if (!username||!email||!password) return res.json({error:'모든 항목을 입력하세요'});
  if (password.length < 6) return res.json({error:'비밀번호는 6자 이상'});
  try {
    const hash = bcrypt.hashSync(password,10);
    const r = db.prepare('INSERT INTO users(username,email,password) VALUES(?,?,?)').run(username,email,hash);
    const user = db.prepare('SELECT id,username,email,role,balance FROM users WHERE id=?').get(r.lastInsertRowid);
    req.session.userId=user.id; req.session.role=user.role;
    res.json({ok:true,user});
  } catch(e) {
    res.json({error: e.message.includes('UNIQUE') ? '이미 사용 중인 이메일/닉네임입니다' : '오류 발생'});
  }
});

app.post('/api/login', (req,res) => {
  const {email,password} = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!user||!bcrypt.compareSync(password,user.password)) return res.json({error:'이메일 또는 비밀번호 불일치'});
  req.session.userId=user.id; req.session.role=user.role;
  res.json({ok:true, user:{id:user.id,username:user.username,email:user.email,role:user.role,balance:user.balance}});
});

app.post('/api/logout', (req,res) => { req.session.destroy(); res.json({ok:true}); });

app.get('/api/me', auth, (req,res) => {
  const u = db.prepare('SELECT id,username,email,role,balance,created_at FROM users WHERE id=?').get(req.session.userId);
  res.json(u);
});

/* ══════════════════════════════════════
   SERVICES API
══════════════════════════════════════ */
app.get('/api/services', (req,res) => {
  const {platform} = req.query;
  const margin = parseFloat(getSetting('margin_rate')||50);
  const exRate = parseFloat(getSetting('exchange_rate')||1380);
  const sql = platform&&platform!=='all'
    ? 'SELECT * FROM services WHERE active=1 AND platform=? ORDER BY category,id'
    : 'SELECT * FROM services WHERE active=1 ORDER BY category,id';
  const rows = platform&&platform!=='all'
    ? db.prepare(sql).all(platform)
    : db.prepare(sql).all();
  res.json(rows.map(s=>({...s, sell_per_k: Math.round(s.rate/1000*1000*exRate*(1+margin/100)) })));
});

/* ══════════════════════════════════════
   ORDERS API
══════════════════════════════════════ */
app.post('/api/orders', auth, async (req,res) => {
  const {service_id,link,quantity} = req.body;
  if (!service_id||!link||!quantity) return res.json({error:'모든 항목 입력 필요'});
  const svc = db.prepare('SELECT * FROM services WHERE id=? AND active=1').get(service_id);
  if (!svc) return res.json({error:'서비스를 찾을 수 없습니다'});
  const qty = parseInt(quantity);
  if (qty<svc.min_qty) return res.json({error:`최소 ${svc.min_qty.toLocaleString()}개 이상`});
  if (qty>svc.max_qty) return res.json({error:`최대 ${svc.max_qty.toLocaleString()}개까지`});
  const charge = sellPrice(svc.rate,qty);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.session.userId);
  if (user.balance < charge) return res.json({error:`잔액 부족. 현재 ₩${Math.floor(user.balance).toLocaleString()}`});

  // 잔액 차감
  db.prepare('UPDATE users SET balance=balance-? WHERE id=?').run(charge, user.id);

  // API 주문
  let apiId = null;
  const apiKey = getSetting('api_key');
  if (apiKey && svc.api_id) {
    try {
      const r = await fetch(getSetting('api_endpoint'), {
        method:'POST',
        body: new URLSearchParams({key:apiKey,action:'add',service:svc.api_id,link,quantity:qty}),
        headers:{'Content-Type':'application/x-www-form-urlencoded'}
      });
      const d = await r.json();
      if (d.order) apiId = String(d.order);
    } catch(e) { console.error('SMM API Error:',e.message); }
  }

  const r = db.prepare('INSERT INTO orders(user_id,service_id,api_order_id,link,quantity,charge) VALUES(?,?,?,?,?,?)').run(user.id,svc.id,apiId,link,qty,charge);
  res.json({ok:true, order_id:r.lastInsertRowid, charge:Math.round(charge)});
});

app.get('/api/orders', auth, (req,res) => {
  const orders = db.prepare(`
    SELECT o.*, s.name as svc_name, s.platform, s.category
    FROM orders o JOIN services s ON o.service_id=s.id
    WHERE o.user_id=? ORDER BY o.created_at DESC
  `).all(req.session.userId);
  res.json(orders);
});

/* ══════════════════════════════════════
   CHARGE API
══════════════════════════════════════ */
app.post('/api/charge-requests', auth, (req,res) => {
  const {amount,note} = req.body;
  if (!amount||amount<5000) return res.json({error:'최소 ₩5,000 이상'});
  db.prepare('INSERT INTO charge_requests(user_id,amount,note) VALUES(?,?,?)').run(req.session.userId,parseFloat(amount),note||'');
  res.json({ok:true});
});

app.get('/api/charge-requests', auth, (req,res) => {
  res.json(db.prepare('SELECT * FROM charge_requests WHERE user_id=? ORDER BY created_at DESC').all(req.session.userId));
});

/* ══════════════════════════════════════
   ADMIN API
══════════════════════════════════════ */
app.get('/api/admin/stats', adminOnly, (req,res) => {
  res.json({
    users: db.prepare("SELECT COUNT(*) as c FROM users WHERE role!='admin'").get().c,
    orders: db.prepare('SELECT COUNT(*) as c FROM orders').get().c,
    revenue: Math.round(db.prepare("SELECT COALESCE(SUM(charge),0) as t FROM orders WHERE status!='cancelled'").get().t),
    pending_charges: db.prepare("SELECT COUNT(*) as c FROM charge_requests WHERE status='pending'").get().c,
    recent_orders: db.prepare(`SELECT o.*,u.username,s.name as svc_name FROM orders o JOIN users u ON o.user_id=u.id JOIN services s ON o.service_id=s.id ORDER BY o.created_at DESC LIMIT 8`).all(),
    order_by_status: db.prepare("SELECT status,COUNT(*) as c FROM orders GROUP BY status").all()
  });
});

app.get('/api/admin/users', adminOnly, (req,res) => {
  res.json(db.prepare("SELECT u.*,(SELECT COUNT(*) FROM orders WHERE user_id=u.id) as order_count FROM users ORDER BY created_at DESC").all());
});

app.put('/api/admin/users/:id/balance', adminOnly, (req,res) => {
  const delta = parseFloat(req.body.delta);
  if (isNaN(delta)) return res.json({error:'금액 입력 필요'});
  db.prepare('UPDATE users SET balance=MAX(0,balance+?) WHERE id=?').run(delta,req.params.id);
  res.json({ok:true, balance: db.prepare('SELECT balance FROM users WHERE id=?').get(req.params.id).balance});
});

app.get('/api/admin/orders', adminOnly, (req,res) => {
  const {status} = req.query;
  const sql = status&&status!=='all'
    ? `SELECT o.*,u.username,s.name as svc_name,s.platform FROM orders o JOIN users u ON o.user_id=u.id JOIN services s ON o.service_id=s.id WHERE o.status=? ORDER BY o.created_at DESC LIMIT 100`
    : `SELECT o.*,u.username,s.name as svc_name,s.platform FROM orders o JOIN users u ON o.user_id=u.id JOIN services s ON o.service_id=s.id ORDER BY o.created_at DESC LIMIT 100`;
  res.json(status&&status!=='all' ? db.prepare(sql).all(status) : db.prepare(sql).all());
});

app.put('/api/admin/orders/:id', adminOnly, (req,res) => {
  db.prepare('UPDATE orders SET status=? WHERE id=?').run(req.body.status, req.params.id);
  res.json({ok:true});
});

app.get('/api/admin/charges', adminOnly, (req,res) => {
  res.json(db.prepare('SELECT cr.*,u.username,u.email FROM charge_requests cr JOIN users u ON cr.user_id=u.id ORDER BY cr.created_at DESC').all());
});

app.put('/api/admin/charges/:id', adminOnly, (req,res) => {
  const {action} = req.body;
  const cr = db.prepare('SELECT * FROM charge_requests WHERE id=?').get(req.params.id);
  if (!cr) return res.json({error:'없음'});
  if (action==='approve') {
    db.prepare("UPDATE charge_requests SET status='approved' WHERE id=?").run(cr.id);
    db.prepare('UPDATE users SET balance=balance+? WHERE id=?').run(cr.amount, cr.user_id);
    return res.json({ok:true});
  }
  if (action==='reject') {
    db.prepare("UPDATE charge_requests SET status='rejected' WHERE id=?").run(cr.id);
    return res.json({ok:true});
  }
  res.json({error:'unknown action'});
});

app.get('/api/admin/services', adminOnly, (req,res) => {
  const margin = parseFloat(getSetting('margin_rate')||50);
  const exRate = parseFloat(getSetting('exchange_rate')||1380);
  res.json(db.prepare('SELECT * FROM services ORDER BY category,id').all().map(s=>({...s,sell_per_k:Math.round(s.rate/1000*1000*exRate*(1+margin/100))})));
});

app.post('/api/admin/services', adminOnly, (req,res) => {
  const {api_id,name,category,platform,description,rate,min_qty,max_qty} = req.body;
  const r = db.prepare('INSERT INTO services(api_id,name,category,platform,description,rate,min_qty,max_qty) VALUES(?,?,?,?,?,?,?,?)').run(api_id||null,name,category,platform,description||'',parseFloat(rate),parseInt(min_qty)||100,parseInt(max_qty)||1000000);
  res.json({ok:true,id:r.lastInsertRowid});
});

app.put('/api/admin/services/:id', adminOnly, (req,res) => {
  const {name,category,platform,description,rate,min_qty,max_qty,active} = req.body;
  db.prepare('UPDATE services SET name=?,category=?,platform=?,description=?,rate=?,min_qty=?,max_qty=?,active=? WHERE id=?').run(name,category,platform,description||'',parseFloat(rate),parseInt(min_qty),parseInt(max_qty),active?1:0,req.params.id);
  res.json({ok:true});
});

app.delete('/api/admin/services/:id', adminOnly, (req,res) => {
  db.prepare('UPDATE services SET active=0 WHERE id=?').run(req.params.id);
  res.json({ok:true});
});

app.get('/api/admin/settings', adminOnly, (req,res) => {
  const rows = db.prepare('SELECT * FROM settings').all();
  const obj = {};
  rows.forEach(r => { obj[r.key] = r.key==='api_key'&&r.value ? '••••••••' : r.value; });
  res.json(obj);
});

app.put('/api/admin/settings', adminOnly, (req,res) => {
  const upd = db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)');
  Object.entries(req.body).forEach(([k,v]) => upd.run(k,String(v)));
  res.json({ok:true});
});

app.post('/api/admin/sync', adminOnly, async (req,res) => {
  const key = getSetting('api_key'), ep = getSetting('api_endpoint');
  if (!key) return res.json({error:'API 키 설정 필요'});
  try {
    const r = await fetch(ep,{method:'POST',body:new URLSearchParams({key,action:'services'}),headers:{'Content-Type':'application/x-www-form-urlencoded'}});
    const data = await r.json();
    if (!Array.isArray(data)) return res.json({error:'API 오류: '+JSON.stringify(data).slice(0,80)});
    const ins = db.prepare('INSERT OR REPLACE INTO services(api_id,name,category,platform,description,rate,min_qty,max_qty,active) VALUES(?,?,?,?,?,?,?,?,1)');
    data.forEach(s => ins.run(s.service,s.name,s.category||'Other',detectPlatform((s.name||'')+' '+(s.category||'')),s.type||'',parseFloat(s.rate||0),parseInt(s.min||100),parseInt(s.max||1000000)));
    res.json({ok:true,count:data.length});
  } catch(e) { res.json({error:e.message}); }
});

function detectPlatform(n) {
  n = n.toLowerCase();
  if (n.includes('youtube')) return 'youtube';
  if (n.includes('tiktok')) return 'tiktok';
  if (n.includes('instagram')) return 'instagram';
  if (n.includes('naver')||n.includes('kakao')) return 'naver';
  return 'other';
}

app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));

const PORT = process.env.PORT||3000;
app.listen(PORT, () => console.log(`\n🩷 PINK SMM Panel → http://localhost:${PORT}\n   Admin: admin@pink-smm.kr / admin1234\n`));
