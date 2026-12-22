'use strict';

const crypto = require('node:crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createClient } = require('@supabase/supabase-js');

const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SMS_ENCRYPTION_KEY'];
for (const key of required) if (!process.env[key]) console.error('Missing environment variable:', key);
const configured = required.every(key => Boolean(process.env[key]));
const app = express();
const PORT = Number(process.env.PORT || 3030);
const ORIGIN = process.env.SMS_APP_ORIGIN || 'https://scanzybwoy123.github.io';
const db = configured ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) : null;
const auth = configured ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } }) : null;

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: (origin, cb) => cb(null, !origin || origin === ORIGIN), methods: ['GET','POST','DELETE','OPTIONS'], allowedHeaders: ['Authorization','Content-Type','X-Device-Token'] }));
app.use(express.json({ limit: '32kb' }));
app.use(rateLimit({ windowMs: 60000, limit: 50, standardHeaders: 'draft-7', legacyHeaders: false }));

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const encrypt = value => {
  const key = Buffer.from(process.env.SMS_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) throw new Error('SMS_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return { ciphertext: data.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
};
const mask = value => String(value || '').replace(/\b\d{4,8}\b/g, '[OTP]');
const decrypt = row => {
  const key = Buffer.from(process.env.SMS_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) throw new Error('Invalid encryption key');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(row.body_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.body_tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(row.body_ciphertext, 'base64')), decipher.final()]).toString('utf8');
};
const audit = async (ownerId, deviceId, eventType, metadata = {}) => {
  const { error } = await db.from('sms_audit_logs').insert({ owner_id:ownerId, device_id:deviceId || null, event_type:eventType, metadata });
  if (error) console.error('SMS audit write failed:', eventType, error.code || 'unknown');
};

async function owner(req, res, next) {
  if (!configured) return res.status(503).json({ error: 'SMS runtime is not configured.' });
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Owner sign-in required.' });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data?.user?.id) return res.status(401).json({ error: 'Invalid owner session.' });
  req.ownerId = data.user.id;
  next();
}
async function device(req, res, next) {
  if (!configured) return res.status(503).json({ error: 'SMS runtime is not configured.' });
  const token = req.get('X-Device-Token') || '';
  if (!token) return res.status(401).json({ error: 'Device token required.' });
  const { data, error } = await db.from('sms_devices').select('id,owner_id,device_name,revoked_at').eq('token_hash', sha(token)).maybeSingle();
  if (error || !data || data.revoked_at) return res.status(401).json({ error: 'Device not authorized.' });
  req.device = data;
  next();
}

app.get('/health', (_req,res) => res.json({ ok: true, service: 'byteharbor-sms-runtime', configured }));
app.get('/ready', (_req,res) => res.status(configured ? 200 : 503).json({ ok: configured, databaseConfigured: configured }));

app.post('/api/pairing-codes', owner, async (req,res) => {
  const deviceName = String(req.body?.deviceName || '').trim().slice(0,80);
  const kind = req.body?.kind;
  if (!deviceName || !['android','gsm-modem'].includes(kind)) return res.status(400).json({ error: 'Valid deviceName and kind are required.' });
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now()+10*60*1000).toISOString();
  const { error } = await db.from('sms_pairing_codes').insert({ owner_id:req.ownerId, code_hash:sha(code), device_name:deviceName, device_kind:kind, expires_at:expiresAt });
  if (error) return res.status(500).json({ error:'Could not create pairing code.' });
  res.status(201).json({ code, expiresAt, note:'Share only with your own device. Code expires in 10 minutes and can be used once.' });
});

app.post('/api/device/pair', async (req,res) => {
  if (!configured) return res.status(503).json({ error:'SMS runtime is not configured.' });
  const code = String(req.body?.code || '').trim().toUpperCase();
  const deviceId = crypto.randomUUID(), token = crypto.randomBytes(32).toString('base64url');
  if (!/^[A-F0-9]{8}$/.test(code)) return res.status(400).json({ error:'Invalid pairing code.' });
  const { data, error } = await db.rpc('sms_claim_pairing_code', { p_code_hash:sha(code), p_device_id:deviceId, p_token_hash:sha(token) });
  if (error) return res.status(500).json({ error:'Could not complete device pairing.' });
  if (!data || data.length === 0) return res.status(400).json({ error:'Pairing code is invalid, expired, or already used.' });
  res.status(201).json({ deviceId, deviceToken:token, warning:'Store this token securely. It is shown once.' });
});

app.post('/api/device/heartbeat', device, async (req,res) => {
  await db.from('sms_devices').update({ last_seen_at:new Date().toISOString() }).eq('id',req.device.id);
  res.json({ ok:true, deviceId:req.device.id });
});

app.post('/api/device/messages', device, async (req,res) => {
  const m=req.body||{};
  if (!['inbound','outbound'].includes(m.direction) || typeof m.body!=='string' || m.body.length>5000 || typeof m.phoneNumber!=='string' || m.phoneNumber.length>40) return res.status(400).json({ error:'Invalid SMS record.' });
  if (m.consentConfirmed !== true) return res.status(403).json({ error:'Device owner consent confirmation is required.' });
  let protectedBody;
  try { protectedBody=encrypt(m.body); } catch { return res.status(503).json({ error:'Message encryption is not configured correctly.' }); }
  const { error } = await db.from('sms_messages').insert({
    owner_id:req.device.owner_id, device_id:req.device.id, external_id:String(m.messageId||crypto.randomUUID()).slice(0,120),
    direction:m.direction, phone_number:m.phoneNumber, body_ciphertext:protectedBody.ciphertext,
    body_iv:protectedBody.iv, body_tag:protectedBody.tag, preview:mask(m.body),
    received_at:m.timestamp ? new Date(m.timestamp).toISOString() : new Date().toISOString(),
    is_otp:/\b\d{4,8}\b/.test(m.body)
  });
  if (error && error.code!=='23505') return res.status(500).json({ error:'Could not store SMS record.' });
  await db.from('sms_devices').update({ last_seen_at:new Date().toISOString() }).eq('id',req.device.id);
  if (!error) await audit(req.device.owner_id, req.device.id, m.direction === 'inbound' ? 'sms_received' : 'sms_sent', { is_otp:/\\b\\d{4,8}\\b/.test(m.body) });
  res.status(202).json({ accepted:true, maskedPreview:mask(m.body) });
});

app.get('/api/messages', owner, async (req,res) => {
  const rawLimit = Number(req.query.limit || 50);
  const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
  const { data, error } = await db.from('sms_messages')
    .select('id,device_id,direction,phone_number,preview,is_otp,received_at,body_ciphertext,body_iv,body_tag')
    .eq('owner_id', req.ownerId)
    .order('received_at', { ascending:false })
    .limit(limit);
  if (error) return res.status(500).json({ error:'Could not load SMS history.' });
  const reveal = req.query.reveal === 'true';
  const messages = (data || []).map(row => {
    const item = { id:row.id, deviceId:row.device_id, direction:row.direction, phoneNumber:row.phone_number, preview:row.preview, isOtp:row.is_otp, receivedAt:row.received_at };
    if (reveal) {
      try { item.body = decrypt(row); } catch { item.body = null; }
    }
    return item;
  });
  if (reveal) await audit(req.ownerId, null, 'message_body_revealed', { count:messages.length });
  res.json({ messages });
});

app.get('/api/devices', owner, async (req,res) => {
  const { data,error }=await db.from('sms_devices').select('id,device_name,device_kind,last_seen_at,created_at,revoked_at').eq('owner_id',req.ownerId).order('created_at',{ascending:false});
  if(error) return res.status(500).json({error:'Could not load devices.'});
  res.json({ devices:data||[] });
});
app.delete('/api/devices/:id', owner, async (req,res) => {
  const { data,error }=await db.from('sms_devices').update({revoked_at:new Date().toISOString()}).eq('id',req.params.id).eq('owner_id',req.ownerId).is('revoked_at',null).select('id').maybeSingle();
  if(error) return res.status(500).json({error:'Could not revoke device.'});
  if(!data) return res.status(404).json({error:'Device not found.'});
  await audit(req.ownerId, data.id, 'device_revoked');
  res.json({revoked:true,deviceId:data.id});
});

app.use((err,_req,res,_next)=>{ if(err?.message==='Origin not allowed') return res.status(403).json({error:'Origin not allowed.'}); res.status(500).json({error:'Internal server error.'}); });
app.listen(PORT,'0.0.0.0',()=>console.log('ByteHarbor SMS runtime listening on '+PORT));