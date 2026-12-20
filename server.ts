import 'dotenv/config';
import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const RELEASE_DIR = path.resolve(process.cwd(), 'release');
const SIGNING_SECRET =
  process.env.AUTH_SIGNING_SECRET && process.env.AUTH_SIGNING_SECRET.length >= 16
    ? process.env.AUTH_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const app = express();
app.set('trust proxy', 1);

// ---------------------------------------------------------------------------
// Security Headers, Desktop CORS & Body Parsers
// ---------------------------------------------------------------------------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const origin = String(req.headers.origin || '');
  if (req.path.startsWith('/api/') && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-File-Name,X-File-Type,X-Nitro-Active');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

app.use(express.json({ limit: '2mb' }));

// ---------------------------------------------------------------------------
// In-Memory Stores for Email OTP Verification & Rate Limiting
// ---------------------------------------------------------------------------
interface OtpRecord {
  email: string;
  salt: string;
  codeHash: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
  used: boolean;
}

const otpStore = new Map<string, OtpRecord>();
const ipRateLimits = new Map<string, { count: number; resetAt: number }>();

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const OTP_MAX_ATTEMPTS = 5;

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = ipRateLimits.get(key);
  if (!entry || now > entry.resetAt) {
    ipRateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function hashCode(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signVerificationToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email: email.toLowerCase(), verifiedAt: Date.now(), exp: Date.now() + 15 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyEmailToken(token: string): { email: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.email || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) return null;
    return { email: String(decoded.email).toLowerCase() };
  } catch {
    return null;
  }
}

function getEmailProvider(): 'resend' | 'sendgrid' | null {
  if (process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim().length > 0) return 'resend';
  if (process.env.SENDGRID_API_KEY && process.env.SENDGRID_API_KEY.trim().length > 0) return 'sendgrid';
  return null;
}

function buildVerificationEmailHtml(code: string): string {
  const escapedCode = code.replace(/[^0-9]/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DASMAN - Verify Your Email</title>
</head>
<body style="margin:0;padding:0;background-color:#0e0f12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f4f4f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0e0f12;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="520" cellspacing="0" cellpadding="0" style="max-width:520px;width:100%;background-color:#17181f;border:1px solid #2a2c38;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#4c1d95 0%,#7c3aed 100%);padding:32px;text-align:center;">
              <div style="display:inline-block;width:52px;height:52px;border-radius:14px;background:#0e0f12;padding:10px;box-sizing:border-box;margin-bottom:12px;">
                <svg viewBox="0 0 32 32" width="32" height="32" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M16 2L28 9V23L16 30L4 23V9L16 2Z" fill="#7c3aed"/>
                  <path d="M16 6L24 10.6V21.4L16 26L8 21.4V10.6L16 6Z" fill="#0e0f12"/>
                  <path d="M13 11H16.5C19.5 11 21.5 13 21.5 16C21.5 19 19.5 21 16.5 21H13V11Z" fill="#a78bfa"/>
                </svg>
              </div>
              <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:0.12em;">DASMAN</h1>
              <p style="margin:6px 0 0;color:#ede9fe;font-size:13px;">Verify Your Email Address</p>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 32px;text-align:center;">
              <h2 style="margin:0 0 12px;color:#ffffff;font-size:20px;font-weight:700;">Welcome to DASMAN!</h2>
              <p style="margin:0 0 24px;color:#a1a1aa;font-size:15px;line-height:1.6;">
                Your verification code is:
              </p>
              <div style="display:inline-block;background-color:#0e0f12;border:1px solid #7c3aed;border-radius:12px;padding:16px 32px;margin-bottom:24px;">
                <span style="font-family:'JetBrains Mono',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:0.32em;color:#c4b5fd;">${escapedCode}</span>
              </div>
              <p style="margin:0 0 12px;color:#d4d4d8;font-size:14px;">
                This code will expire in <strong>5 minutes</strong>.
              </p>
              <p style="margin:0;color:#71717a;font-size:13px;line-height:1.5;">
                If you did not request this code, please ignore this email.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #262833;text-align:center;color:#52525b;font-size:12px;">
              &copy; ${new Date().getFullYear()} DASMAN Communication Platform
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildVerificationEmailText(code: string): string {
  return `Welcome to DASMAN!\n\nYour verification code is:\n\n${code}\n\nThis code will expire in 5 minutes.\n\nIf you did not request this code, please ignore this email.`;
}

async function sendEmailViaProvider(to: string, subject: string, html: string, text: string): Promise<void> {
  const provider = getEmailProvider();
  if (provider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY!.trim();
    const from = (process.env.RESEND_FROM_EMAIL || 'DASMAN <onboarding@resend.dev>').trim();
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`Resend API error (${response.status}): ${errBody.slice(0, 200)}`);
    }
    return;
  }

  if (provider === 'sendgrid') {
    const apiKey = process.env.SENDGRID_API_KEY!.trim();
    const fromEmail = (process.env.SENDGRID_FROM_EMAIL || '').trim();
    if (!fromEmail) {
      throw new Error('SENDGRID_FROM_EMAIL is required when using SendGrid.');
    }
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: fromEmail, name: 'DASMAN' },
        subject,
        content: [
          { type: 'text/plain', value: text },
          { type: 'text/html', value: html },
        ],
      }),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`SendGrid API error (${response.status}): ${errBody.slice(0, 200)}`);
    }
    return;
  }

  throw new Error('EMAIL_PROVIDER_NOT_CONFIGURED');
}

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------

// Authoritative server clock for Nitro expiration & timestamps
app.get('/api/server-time', (_req: Request, res: Response) => {
  res.json({ nowIso: new Date().toISOString(), nowMs: Date.now() });
});

// STUN / TURN ICE configuration (keeps TURN credentials strictly server-side)
app.get('/api/rtc-config', (_req: Request, res: Response) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ];
  let turnConfigured = false;

  if (process.env.ICE_SERVERS_JSON && process.env.ICE_SERVERS_JSON.trim()) {
    try {
      const custom = JSON.parse(process.env.ICE_SERVERS_JSON);
      if (Array.isArray(custom) && custom.length > 0) {
        iceServers.push(...custom);
        turnConfigured = custom.some((s) =>
          String(Array.isArray(s.urls) ? s.urls.join(',') : s.urls || '').toLowerCase().includes('turn')
        );
      }
    } catch {
      console.warn('Invalid ICE_SERVERS_JSON env var; falling back to defaults.');
    }
  } else if (process.env.TURN_URL && process.env.TURN_URL.trim()) {
    const turnUrls = process.env.TURN_URL.split(',').map((u) => u.trim()).filter(Boolean);
    if (turnUrls.length > 0) {
      iceServers.push({
        urls: turnUrls,
        ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME.trim() } : {}),
        ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL.trim() } : {}),
      });
      turnConfigured = true;
    }
  }

  res.json({ iceServers, turnConfigured });
});

app.get('/api/auth/email-config-status', (_req: Request, res: Response) => {
  const provider = getEmailProvider();
  res.json({ configured: provider !== null, provider });
});

const sendVerificationSchema = z.object({
  email: z.string().trim().email().max(254),
});

app.post('/api/auth/send-verification', async (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`otp-send:${ip}`, 10, 10 * 60 * 1000)) {
    res.status(429).json({ error: 'TOO_MANY_REQUESTS', message: 'Too many verification requests. Please try again later.' });
    return;
  }

  const parsed = sendVerificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'INVALID_EMAIL', message: 'Please provide a valid email address.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const provider = getEmailProvider();
  if (!provider) {
    res.status(503).json({
      error: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      message: 'Real email delivery requires RESEND_API_KEY or SENDGRID_API_KEY configured in server environment secrets.',
    });
    return;
  }

  const existing = otpStore.get(email);
  const now = Date.now();
  if (existing && now - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
    res.status(429).json({
      error: 'RESEND_COOLDOWN',
      retryAfterSec,
      message: `Please wait ${retryAfterSec} seconds before requesting a new code.`,
    });
    return;
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const record: OtpRecord = {
    email,
    salt,
    codeHash: hashCode(code, salt),
    expiresAt: now + OTP_TTL_MS,
    lastSentAt: now,
    attempts: 0,
    used: false,
  };

  try {
    await sendEmailViaProvider(
      email,
      'DASMAN - Verify Your Email',
      buildVerificationEmailHtml(code),
      buildVerificationEmailText(code)
    );
    otpStore.set(email, record);
    res.json({
      sent: true,
      expiresInSec: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSec: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to send verification email.';
    console.error('Email send failure:', message);
    res.status(502).json({ error: 'EMAIL_SEND_FAILED', message });
  }
});

const verifyCodeSchema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits.'),
});

app.post('/api/auth/verify-code', (req: Request, res: Response) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`otp-verify:${ip}`, 20, 10 * 60 * 1000)) {
    res.status(429).json({ error: 'TOO_MANY_REQUESTS', message: 'Too many verification attempts.' });
    return;
  }

  const parsed = verifyCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'INVALID_CODE_FORMAT', message: 'Please enter a valid 6-digit verification code.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const record = otpStore.get(email);
  if (!record) {
    res.status(400).json({ error: 'NO_ACTIVE_CODE', message: 'No active verification code found. Please request a new code.' });
    return;
  }
  if (record.used) {
    res.status(400).json({ error: 'CODE_ALREADY_USED', message: 'This verification code has already been used.' });
    return;
  }
  if (Date.now() > record.expiresAt) {
    otpStore.delete(email);
    res.status(400).json({ error: 'CODE_EXPIRED', message: 'This verification code has expired. Please request a new one.' });
    return;
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    otpStore.delete(email);
    res.status(429).json({ error: 'MAX_ATTEMPTS_EXCEEDED', message: 'Maximum verification attempts exceeded. Request a new code.' });
    return;
  }

  record.attempts += 1;
  const candidateHash = hashCode(parsed.data.code, record.salt);
  if (!safeEqualHex(candidateHash, record.codeHash)) {
    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - record.attempts);
    res.status(400).json({
      error: 'INCORRECT_CODE',
      remainingAttempts: remaining,
      message: `Incorrect verification code. ${remaining} attempt(s) remaining.`,
    });
    return;
  }

  record.used = true;
  otpStore.delete(email);
  const verificationToken = signVerificationToken(email);
  res.json({
    verified: true,
    verificationToken,
    message: 'Email verified successfully! Welcome to DASMAN.',
  });
});

app.post('/api/auth/validate-verification-token', (req: Request, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const result = verifyEmailToken(token);
  if (!result) {
    res.status(401).json({ valid: false });
    return;
  }
  res.json({ valid: true, email: result.email });
});

// Authoritative server-side Nitro clock & calculation
const nitroStatusSchema = z.object({
  expiresAtIso: z.string().nullable().optional(),
});

app.post('/api/nitro/status', (req: Request, res: Response) => {
  const parsed = nitroStatusSchema.safeParse(req.body);
  const nowMs = Date.now();
  const expiresAtIso = parsed.success ? parsed.data.expiresAtIso : null;
  if (!expiresAtIso) {
    res.json({ active: false, nowIso: new Date(nowMs).toISOString(), daysRemaining: 0 });
    return;
  }
  const expiresMs = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
    res.json({ active: false, nowIso: new Date(nowMs).toISOString(), daysRemaining: 0, expired: true });
    return;
  }
  const daysRemaining = Math.ceil((expiresMs - nowMs) / (24 * 60 * 60 * 1000));
  res.json({
    active: true,
    nowIso: new Date(nowMs).toISOString(),
    expiresAtIso: new Date(expiresMs).toISOString(),
    daysRemaining,
    expired: false,
  });
});

app.post('/api/nitro/compute-activation', (_req: Request, res: Response) => {
  const nowMs = Date.now();
  const expiresMs = nowMs + 365 * 24 * 60 * 60 * 1000;
  res.json({
    activatedAtIso: new Date(nowMs).toISOString(),
    expiresAtIso: new Date(expiresMs).toISOString(),
    daysRemaining: 365,
  });
});

// ---------------------------------------------------------------------------
// Secure File Upload & Retrieval (Images, Videos, Attachments)
// ---------------------------------------------------------------------------
const ALLOWED_MIME_MAP = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
  ['audio/mpeg', '.mp3'],
  ['audio/ogg', '.ogg'],
  ['audio/wav', '.wav'],
  ['audio/webm', '.webm'],
  ['application/pdf', '.pdf'],
  ['text/plain', '.txt'],
  ['application/zip', '.zip'],
]);

const INLINE_SAFE_EXTS = new Set(['.jpg', '.png', '.gif', '.webp', '.mp4', '.webm', '.mp3', '.ogg', '.wav']);
const MAX_SERVER_UPLOAD_MB = Math.min(Number(process.env.MAX_UPLOAD_MB || 50), 100);

app.post(
  '/api/upload',
  express.raw({ type: '*/*', limit: `${MAX_SERVER_UPLOAD_MB}mb` }),
  (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`upload:${ip}`, 40, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'UPLOAD_RATE_LIMITED', message: 'Upload limit exceeded. Please wait.' });
      return;
    }

    const mime = String(req.headers['x-file-type'] || req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const isNitro = req.headers['x-nitro-active'] === 'true';
    const rawName = String(req.headers['x-file-name'] || 'file');
    let decodedName = 'file';
    try {
      decodedName = decodeURIComponent(rawName).replace(/[^\w.\-\u0600-\u06FF ]/g, '_').slice(0, 120);
    } catch {
      decodedName = 'file';
    }

    const ext = ALLOWED_MIME_MAP.get(mime);
    if (!ext) {
      res.status(400).json({ error: 'UNSUPPORTED_FILE_TYPE', message: `File type "${mime || 'unknown'}" is not allowed.` });
      return;
    }

    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ error: 'EMPTY_FILE', message: 'No file content received.' });
      return;
    }

    const maxBytes = (isNitro ? 50 : 8) * 1024 * 1024;
    if (body.length > maxBytes) {
      res.status(413).json({
        error: 'FILE_TOO_LARGE',
        message: isNitro
          ? 'File exceeds the 50 MB Nitro upload limit.'
          : 'File exceeds the 8 MB standard limit. Activate free DASMAN Nitro for up to 50 MB uploads.',
      });
      return;
    }

    const filename = `${crypto.randomUUID()}${ext}`;
    const targetPath = path.resolve(UPLOAD_DIR, filename);
    if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(400).json({ error: 'INVALID_PATH' });
      return;
    }

    fs.writeFileSync(targetPath, body);
    const kind = mime.startsWith('image/')
      ? 'image'
      : mime.startsWith('video/')
        ? 'video'
        : mime.startsWith('audio/')
          ? 'audio'
          : 'file';

    res.status(201).json({
      url: `/api/uploads/${filename}`,
      name: decodedName,
      size: body.length,
      mimeType: mime,
      kind,
    });
  }
);

app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9_\-]+\.[a-zA-Z0-9]+$/.test(filename)) {
    res.status(400).json({ error: 'INVALID_FILENAME' });
    return;
  }
  const filePath = path.resolve(UPLOAD_DIR, filename);
  if (!filePath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'FILE_NOT_FOUND' });
    return;
  }
  const ext = path.extname(filename).toLowerCase();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', INLINE_SAFE_EXTS.has(ext) ? 'inline' : `attachment; filename="${filename}"`);
  res.sendFile(filePath);
});

// ---------------------------------------------------------------------------
// Real Windows Desktop Installer Route (Electron Builder output)
// ---------------------------------------------------------------------------
app.get('/api/download/windows/status', (_req: Request, res: Response) => {
  const installerPath = path.resolve(RELEASE_DIR, 'DASMAN-Setup.exe');
  const exists = installerPath.startsWith(RELEASE_DIR + path.sep) && fs.existsSync(installerPath);
  let sizeBytes = 0;
  let updatedAt: string | null = null;
  if (exists) {
    const stat = fs.statSync(installerPath);
    sizeBytes = stat.size;
    updatedAt = stat.mtime.toISOString();
  }
  res.json({
    available: exists,
    filename: 'DASMAN-Setup.exe',
    version: '1.0.0',
    sizeBytes,
    updatedAt,
    downloadUrl: exists ? '/api/download/windows' : null,
  });
});

app.get('/api/download/windows', (_req: Request, res: Response) => {
  const installerPath = path.resolve(RELEASE_DIR, 'DASMAN-Setup.exe');
  if (!installerPath.startsWith(RELEASE_DIR + path.sep) || !fs.existsSync(installerPath)) {
    res.status(404).json({
      available: false,
      error: 'INSTALLER_NOT_BUILT',
      message: 'DASMAN-Setup.exe has not been built on this host yet. Run `npm run electron:build` locally and upload the generated installer to release/DASMAN-Setup.exe.',
    });
    return;
  }
  res.download(installerPath, 'DASMAN-Setup.exe');
});

// ---------------------------------------------------------------------------
// HTTP + WebSocket Server (Presence, Typing, WebRTC Signaling, Call Rings)
// ---------------------------------------------------------------------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface ClientMeta {
  ws: WebSocket;
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  status: string;
  nitroActive: boolean;
  voiceRoomId: string | null;
  muted: boolean;
  deafened: boolean;
  serverMuted: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  speaking: boolean;
  lastPong: number;
}

const clients = new Map<WebSocket, ClientMeta>();
const userSockets = new Map<string, Set<WebSocket>>();

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastAll(payload: Record<string, unknown>, excludeWs?: WebSocket) {
  const raw = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(raw);
    }
  }
}

function getVoiceRoomParticipants(roomId: string) {
  const byUid = new Map<string, Record<string, unknown>>();
  for (const meta of clients.values()) {
    if (meta.voiceRoomId === roomId && meta.uid) {
      byUid.set(meta.uid, {
        uid: meta.uid,
        displayName: meta.displayName,
        username: meta.username,
        avatarUrl: meta.avatarUrl,
        nitroActive: meta.nitroActive,
        muted: meta.muted || meta.serverMuted,
        deafened: meta.deafened,
        serverMuted: meta.serverMuted,
        cameraOn: meta.cameraOn,
        screenSharing: meta.screenSharing,
        speaking: meta.speaking && !meta.muted && !meta.serverMuted,
      });
    }
  }
  return Array.from(byUid.values());
}

function broadcastVoiceRoom(roomId: string, payload: Record<string, unknown>, excludeWs?: WebSocket) {
  const raw = JSON.stringify(payload);
  for (const meta of clients.values()) {
    if (meta.voiceRoomId === roomId && meta.ws !== excludeWs && meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(raw);
    }
  }
}

function getOnlinePresenceSnapshot(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const meta of clients.values()) {
    if (meta.uid && meta.status !== 'invisible') {
      map[meta.uid] = meta.status;
    }
  }
  return map;
}

function getAllVoiceRoomsSummary(): Record<string, Array<Record<string, unknown>>> {
  const roomSets = new Map<string, Map<string, Record<string, unknown>>>();
  for (const meta of clients.values()) {
    if (!meta.voiceRoomId || !meta.uid) continue;
    let map = roomSets.get(meta.voiceRoomId);
    if (!map) {
      map = new Map();
      roomSets.set(meta.voiceRoomId, map);
    }
    map.set(meta.uid, {
      uid: meta.uid,
      displayName: meta.displayName,
      username: meta.username,
      avatarUrl: meta.avatarUrl,
      nitroActive: meta.nitroActive,
      muted: meta.muted || meta.serverMuted,
      deafened: meta.deafened,
      serverMuted: meta.serverMuted,
      cameraOn: meta.cameraOn,
      screenSharing: meta.screenSharing,
      speaking: meta.speaking && !meta.muted && !meta.serverMuted,
    });
  }
  const rooms: Record<string, Array<Record<string, unknown>>> = {};
  for (const [roomId, map] of roomSets.entries()) {
    rooms[roomId] = Array.from(map.values());
  }
  return rooms;
}

wss.on('connection', (ws: WebSocket) => {
  const meta: ClientMeta = {
    ws,
    uid: '',
    displayName: '',
    username: '',
    avatarUrl: '',
    status: 'online',
    nitroActive: false,
    voiceRoomId: null,
    muted: false,
    deafened: false,
    serverMuted: false,
    cameraOn: false,
    screenSharing: false,
    speaking: false,
    lastPong: Date.now(),
  };
  clients.set(ws, meta);

  ws.on('pong', () => {
    meta.lastPong = Date.now();
  });

  ws.on('message', (data) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    const type = String(msg.type || '');

    if (type === 'auth:identify') {
      const uid = String(msg.uid || '').slice(0, 128);
      if (!uid) return;
      meta.uid = uid;
      meta.displayName = String(msg.displayName || '').slice(0, 64);
      meta.username = String(msg.username || '').slice(0, 32);
      meta.avatarUrl = String(msg.avatarUrl || '').slice(0, 500);
      meta.status = ['online', 'idle', 'dnd', 'invisible'].includes(String(msg.status)) ? String(msg.status) : 'online';
      meta.nitroActive = Boolean(msg.nitroActive);

      let set = userSockets.get(uid);
      if (!set) {
        set = new Set();
        userSockets.set(uid, set);
      }
      set.add(ws);

      sendJson(ws, {
        type: 'presence:snapshot',
        presence: getOnlinePresenceSnapshot(),
        voiceRooms: getAllVoiceRoomsSummary(),
      });
      sendJson(ws, { type: 'auth:ok', uid: meta.uid });
      broadcastAll({
        type: 'presence:update',
        uid: meta.uid,
        status: meta.status === 'invisible' ? 'offline' : meta.status,
      });
      return;
    }

    if (!meta.uid) return;

    if (type === 'presence:set') {
      const next = String(msg.status || 'online');
      if (!['online', 'idle', 'dnd', 'invisible'].includes(next)) return;
      meta.status = next;
      broadcastAll({
        type: 'presence:update',
        uid: meta.uid,
        status: next === 'invisible' ? 'offline' : next,
      });
      return;
    }

    if (type === 'profile:refresh') {
      if (typeof msg.displayName === 'string') meta.displayName = msg.displayName.slice(0, 64);
      if (typeof msg.avatarUrl === 'string') meta.avatarUrl = msg.avatarUrl.slice(0, 500);
      if (typeof msg.nitroActive === 'boolean') meta.nitroActive = msg.nitroActive;
      if (meta.voiceRoomId) {
        broadcastAll({
          type: 'voice:rooms-update',
          voiceRooms: getAllVoiceRoomsSummary(),
        });
      }
      return;
    }

    if (type === 'typing:start' || type === 'typing:stop') {
      const channelKey = String(msg.channelKey || '').slice(0, 200);
      if (!channelKey) return;
      broadcastAll(
        {
          type,
          channelKey,
          uid: meta.uid,
          displayName: meta.displayName,
        },
        ws
      );
      return;
    }

    if (type === 'voice:join') {
      const roomId = String(msg.roomId || '').slice(0, 200);
      if (!roomId) return;
      // Remove any stale socket for the same uid in another/same room
      for (const other of clients.values()) {
        if (other !== meta && other.uid === meta.uid && other.voiceRoomId) {
          const prevRoom = other.voiceRoomId;
          other.voiceRoomId = null;
          if (prevRoom !== roomId) {
            broadcastVoiceRoom(prevRoom, { type: 'voice:peer-left', roomId: prevRoom, uid: meta.uid });
          }
        }
      }
      if (meta.voiceRoomId && meta.voiceRoomId !== roomId) {
        const oldRoom = meta.voiceRoomId;
        meta.voiceRoomId = null;
        broadcastVoiceRoom(oldRoom, { type: 'voice:peer-left', roomId: oldRoom, uid: meta.uid });
      }
      meta.voiceRoomId = roomId;
      meta.muted = Boolean(msg.muted);
      meta.deafened = Boolean(msg.deafened);
      meta.cameraOn = Boolean(msg.cameraOn);
      meta.screenSharing = Boolean(msg.screenSharing);
      meta.speaking = false;

      const participants = getVoiceRoomParticipants(roomId);
      sendJson(ws, { type: 'voice:joined', roomId, participants });
      broadcastVoiceRoom(
        roomId,
        {
          type: 'voice:peer-joined',
          roomId,
          participant: {
            uid: meta.uid,
            displayName: meta.displayName,
            username: meta.username,
            avatarUrl: meta.avatarUrl,
            nitroActive: meta.nitroActive,
            muted: meta.muted || meta.serverMuted,
            deafened: meta.deafened,
            serverMuted: meta.serverMuted,
            cameraOn: meta.cameraOn,
            screenSharing: meta.screenSharing,
            speaking: meta.speaking,
          },
        },
        ws
      );
      broadcastAll({ type: 'voice:rooms-update', voiceRooms: getAllVoiceRoomsSummary() });
      return;
    }

    if (type === 'voice:leave') {
      if (!meta.voiceRoomId) return;
      const oldRoom = meta.voiceRoomId;
      meta.voiceRoomId = null;
      meta.cameraOn = false;
      meta.screenSharing = false;
      meta.speaking = false;
      meta.serverMuted = false;
      broadcastVoiceRoom(oldRoom, { type: 'voice:peer-left', roomId: oldRoom, uid: meta.uid });
      broadcastAll({ type: 'voice:rooms-update', voiceRooms: getAllVoiceRoomsSummary() });
      return;
    }

    if (type === 'voice:state' && meta.voiceRoomId) {
      if (typeof msg.muted === 'boolean') meta.muted = msg.muted;
      if (typeof msg.deafened === 'boolean') meta.deafened = msg.deafened;
      if (typeof msg.cameraOn === 'boolean') meta.cameraOn = msg.cameraOn;
      if (typeof msg.screenSharing === 'boolean') meta.screenSharing = msg.screenSharing;
      if (typeof msg.speaking === 'boolean') meta.speaking = msg.speaking && !meta.muted && !meta.serverMuted;
      broadcastVoiceRoom(meta.voiceRoomId, {
        type: 'voice:peer-state',
        roomId: meta.voiceRoomId,
        uid: meta.uid,
        muted: meta.muted || meta.serverMuted,
        deafened: meta.deafened,
        serverMuted: meta.serverMuted,
        cameraOn: meta.cameraOn,
        screenSharing: meta.screenSharing,
        speaking: meta.speaking,
      });
      broadcastAll({ type: 'voice:rooms-update', voiceRooms: getAllVoiceRoomsSummary() });
      return;
    }

    if (type === 'voice:admin-mute') {
      const targetUid = String(msg.targetUid || '').slice(0, 128);
      const roomId = String(msg.roomId || meta.voiceRoomId || '').slice(0, 200);
      const mutedVal = Boolean(msg.muted);
      const targetSet = userSockets.get(targetUid);
      if (!targetSet || !roomId) return;
      for (const targetWs of targetSet) {
        const tm = clients.get(targetWs);
        if (tm && tm.voiceRoomId === roomId) {
          tm.serverMuted = mutedVal;
          if (mutedVal) tm.speaking = false;
          sendJson(targetWs, { type: 'voice:server-muted', roomId, muted: mutedVal, byUid: meta.uid });
          broadcastVoiceRoom(roomId, {
            type: 'voice:peer-state',
            roomId,
            uid: tm.uid,
            muted: tm.muted || tm.serverMuted,
            deafened: tm.deafened,
            serverMuted: tm.serverMuted,
            cameraOn: tm.cameraOn,
            screenSharing: tm.screenSharing,
            speaking: tm.speaking,
          });
        }
      }
      broadcastAll({ type: 'voice:rooms-update', voiceRooms: getAllVoiceRoomsSummary() });
      return;
    }

    if (type === 'voice:admin-disconnect') {
      const targetUid = String(msg.targetUid || '').slice(0, 128);
      const roomId = String(msg.roomId || meta.voiceRoomId || '').slice(0, 200);
      const targetSet = userSockets.get(targetUid);
      if (!targetSet || !roomId) return;
      for (const targetWs of targetSet) {
        const tm = clients.get(targetWs);
        if (tm && tm.voiceRoomId === roomId) {
          tm.voiceRoomId = null;
          tm.speaking = false;
          tm.cameraOn = false;
          tm.screenSharing = false;
          tm.serverMuted = false;
          sendJson(targetWs, { type: 'voice:force-disconnect', roomId, byUid: meta.uid });
          broadcastVoiceRoom(roomId, { type: 'voice:peer-left', roomId, uid: tm.uid });
        }
      }
      broadcastAll({ type: 'voice:rooms-update', voiceRooms: getAllVoiceRoomsSummary() });
      return;
    }

    if ((type === 'voice:offer' || type === 'voice:answer' || type === 'voice:ice') && meta.voiceRoomId) {
      const targetUid = String(msg.targetUid || '').slice(0, 128);
      if (!targetUid) return;
      const targetSet = userSockets.get(targetUid);
      if (!targetSet) return;
      for (const targetWs of targetSet) {
        const targetMeta = clients.get(targetWs);
        if (targetMeta && targetMeta.voiceRoomId === meta.voiceRoomId) {
          sendJson(targetWs, {
            type,
            roomId: meta.voiceRoomId,
            fromUid: meta.uid,
            sdp: msg.sdp,
            candidate: msg.candidate,
          });
        }
      }
      return;
    }

    if (type === 'call:ring' || type === 'call:decline' || type === 'call:accept' || type === 'call:cancel') {
      const targetUid = String(msg.targetUid || '').slice(0, 128);
      const roomId = String(msg.roomId || '').slice(0, 200);
      const targetSet = userSockets.get(targetUid);
      if (!targetSet) return;
      for (const targetWs of targetSet) {
        sendJson(targetWs, {
          type,
          fromUid: meta.uid,
          fromName: meta.displayName,
          fromAvatar: meta.avatarUrl,
          roomId,
        });
      }
      return;
    }

    if (type === 'notify:message') {
      const targetUid = String(msg.targetUid || '').slice(0, 128);
      const targetSet = userSockets.get(targetUid);
      if (!targetSet) return;
      for (const targetWs of targetSet) {
        sendJson(targetWs, {
          type: 'notify:message',
          fromUid: meta.uid,
          fromName: meta.displayName,
          threadId: String(msg.threadId || ''),
          preview: String(msg.preview || '').slice(0, 120),
        });
      }
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    if (meta.uid) {
      const set = userSockets.get(meta.uid);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(meta.uid);
          broadcastAll({ type: 'presence:update', uid: meta.uid, status: 'offline' });
        }
      }
    }
    if (meta.voiceRoomId) {
      const oldRoom = meta.voiceRoomId;
      // Only broadcast peer-left if no other socket for this uid is still in that room
      let stillInRoom = false;
      for (const other of clients.values()) {
        if (other.uid === meta.uid && other.voiceRoomId === oldRoom) {
          stillInRoom = true;
          break;
        }
      }
      if (!stillInRoom) {
        broadcastVoiceRoom(oldRoom, { type: 'voice:peer-left', roomId: oldRoom, uid: meta.uid });
      }
      broadcastAll({ type: 'voice:rooms-update', voiceRooms: getAllVoiceRoomsSummary() });
    }
  });
});

const heartbeat = setInterval(() => {
  const now = Date.now();
  for (const [ws, meta] of clients.entries()) {
    if (now - meta.lastPong > 60000) {
      ws.terminate();
      continue;
    }
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    }
  }
}, 25000);

wss.on('close', () => clearInterval(heartbeat));

// ---------------------------------------------------------------------------
// Vite Dev Middleware or Production Static Serving
// ---------------------------------------------------------------------------
async function start() {
  if (NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DASMAN server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start DASMAN server:', err);
  process.exit(1);
});
