import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  getGatewayDb,
  getGatewayStats,
  listGatewayQueue,
  insertOrUpdateGatewayAttendance,
  markGatewayRecordsSynced,
  appendGatewayAudit,
  createSqliteBackup,
} from './lan-gateway/sqliteStore.ts';

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8')
);

const PORT = Number(process.env.PORT || 3000);
const LAN_GATEWAY_SECRET =
  process.env.LAN_GATEWAY_SECRET || crypto.randomBytes(32).toString('hex');

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

interface AuthedRequest extends Request {
  user?: VerifiedFirebaseUser;
}

let cachedCerts: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function fetchGoogleCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedCerts.expiresAt && Object.keys(cachedCerts.certs).length > 0) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase public certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: Date.now() + maxAgeMs };
  return certs;
}

function base64UrlDecode(str: string): Buffer {
  const pad = str.length % 4;
  const padded = pad ? str + '='.repeat(4 - pad) : str;
  return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key ID.');
  }
  const certs = await fetchGoogleCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(cert, base64UrlDecode(signatureB64));
  if (!valid) {
    throw new Error('Invalid token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = firebaseConfig.projectId as string;
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (!payload.sub || !payload.email || payload.email_verified !== true) {
    throw new Error('Verified email identity required.');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: true,
    name: payload.name || payload.email,
  };
}

function issueGatewaySessionToken(uid: string): { token: string; expiresAt: string } {
  const expiresAtMs = Date.now() + 15 * 60 * 1000;
  const payload = `${uid}.${expiresAtMs}`;
  const sig = crypto.createHmac('sha256', LAN_GATEWAY_SECRET).update(payload).digest('hex');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

async function requireGatewayAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'مطلوب رمز مصادقة صالح للوصول إلى البوابة المحلية.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(403).json({
      error: err instanceof Error ? err.message : 'فشل التحقق من صلاحية الجلسة.',
    });
  }
}

async function startServer() {
  getGatewayDb();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Public health probe (no sensitive data exposed)
  app.get('/api/gateway/health', (_req: Request, res: Response) => {
    const stats = getGatewayStats();
    res.json({
      status: 'online',
      service: 'Third Division LAN Gateway',
      timestamp: new Date().toISOString(),
      queueStats: stats,
    });
  });

  // Short-lived LAN Gateway session token issuance (requires verified Firebase ID token)
  app.post('/api/gateway/session', requireGatewayAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const session = issueGatewaySessionToken(user.uid);
    appendGatewayAudit(
      user.uid,
      user.email,
      'gateway_session_issued',
      'Issued short-lived 15m LAN Gateway session token',
      req.ip || 'local'
    );
    res.json({
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      gatewayMode: 'local-sqlite-relay',
      uid: user.uid,
    });
  });

  // Authenticated LAN Gateway status + queue snapshot
  app.get('/api/gateway/status', requireGatewayAuth, (_req: AuthedRequest, res: Response) => {
    const stats = getGatewayStats();
    const recent = listGatewayQueue(50);
    res.json({
      status: 'online',
      timestamp: new Date().toISOString(),
      stats,
      recent,
    });
  });

  // Receive attendance submission over LAN / Wi-Fi / Android / Web
  app.post('/api/gateway/attendance', requireGatewayAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const body = req.body as Record<string, unknown>;
    const required = [
      'uuid',
      'recordId',
      'sessionId',
      'employeeId',
      'jobNumber',
      'employeeName',
      'departmentId',
      'siteId',
      'date',
      'shift',
      'status',
      'clientRecordedAt',
    ];
    for (const key of required) {
      if (typeof body[key] !== 'string' || !String(body[key]).trim()) {
        res.status(400).json({ error: `الحقل المطلوب مفقود أو غير صالح: ${key}` });
        return;
      }
    }

    const validShifts = ['morning', 'evening', 'night'];
    const validStatuses = ['present', 'absent', 'late', 'leave', 'official_mission', 'suspended'];
    if (!validShifts.includes(String(body.shift)) || !validStatuses.includes(String(body.status))) {
      res.status(400).json({ error: 'قيمة الفترة أو حالة التحضير غير صالحة.' });
      return;
    }

    const result = insertOrUpdateGatewayAttendance({
      uuid: String(body.uuid).slice(0, 64),
      record_id: String(body.recordId).slice(0, 128),
      session_id: String(body.sessionId).slice(0, 128),
      employee_id: String(body.employeeId).slice(0, 128),
      job_number: String(body.jobNumber).slice(0, 40),
      employee_name: String(body.employeeName).slice(0, 140),
      department_id: String(body.departmentId).slice(0, 128),
      site_id: String(body.siteId).slice(0, 128),
      attendance_date: String(body.date).slice(0, 20),
      shift: body.shift as 'morning' | 'evening' | 'night',
      status: body.status as 'present' | 'absent' | 'late' | 'leave' | 'official_mission' | 'suspended',
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 300) : '',
      network_point_id: typeof body.networkPointId === 'string' ? body.networkPointId.slice(0, 128) : '',
      network_type: typeof body.networkType === 'string' ? body.networkType.slice(0, 24) : 'lan_gateway',
      recorded_by: user.uid,
      recorded_by_name: user.name,
      client_recorded_at: String(body.clientRecordedAt).slice(0, 40),
      gateway_received_at: new Date().toISOString(),
      synced_to_cloud_at: null,
      sync_state: 'pending',
      last_error: '',
      source_ip: req.ip || 'local',
    });

    appendGatewayAudit(
      user.uid,
      user.email,
      'gateway_attendance_received',
      `Record ${result.recordId} (${result.duplicate ? 'duplicate-ignored' : 'queued'})`,
      req.ip || 'local'
    );

    res.status(201).json({
      ok: true,
      duplicate: result.duplicate,
      recordId: result.recordId,
      stats: getGatewayStats(),
    });
  });

  // Mark gateway records synced to Firebase
  app.post('/api/gateway/sync-ack', requireGatewayAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const uuids = Array.isArray(req.body?.uuids)
      ? (req.body.uuids as unknown[]).filter((u): u is string => typeof u === 'string').slice(0, 200)
      : [];
    const updated = markGatewayRecordsSynced(uuids);
    appendGatewayAudit(
      user.uid,
      user.email,
      'gateway_sync_ack',
      `Marked ${updated} queued items synced to Firestore`,
      req.ip || 'local'
    );
    res.json({ ok: true, updated, stats: getGatewayStats() });
  });

  // Create SQLite local database backup
  app.post('/api/gateway/backup', requireGatewayAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const backup = createSqliteBackup();
    appendGatewayAudit(
      user.uid,
      user.email,
      'gateway_sqlite_backup',
      `Created SQLite backup ${backup.filename} (${backup.sizeBytes} bytes)`,
      req.ip || 'local'
    );
    res.json({ ok: true, ...backup });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Third Division Attendance & LAN Gateway running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
