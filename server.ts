import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 10;

interface HashedCodeRecord {
  salt: string;
  hash: Buffer;
}

function hashAccessCode(code: string, salt?: string): HashedCodeRecord {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(code, actualSalt, 64);
  return { salt: actualSalt, hash };
}

function verifyAccessCode(candidate: string, record: HashedCodeRecord): boolean {
  const candidateHash = crypto.scryptSync(candidate, record.salt, 64);
  if (candidateHash.length !== record.hash.length) return false;
  return crypto.timingSafeEqual(candidateHash, record.hash);
}

type TeamMember = 'Ramiro' | 'Miguel' | 'Nahuel' | 'Marketing';

const AREA_LABELS: Record<TeamMember, string> = {
  Ramiro: 'Panel General',
  Miguel: 'Empresas',
  Nahuel: 'Cobranzas',
  Marketing: 'Marketing',
};

const VALID_MEMBERS: TeamMember[] = ['Ramiro', 'Miguel', 'Nahuel', 'Marketing'];

function isValidMember(value: unknown): value is TeamMember {
  return typeof value === 'string' && (VALID_MEMBERS as string[]).includes(value);
}

const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const DEFAULT_AREA_CODES: Record<TeamMember, string> = {
  Ramiro: (process.env.APP_CODE_RAMIRO || '').trim() || 'ramirobonus',
  Miguel: (process.env.APP_CODE_EMPRESAS || '').trim() || 'miguelbonus',
  Nahuel: (process.env.APP_CODE_COBRANZAS || '').trim() || 'nahuelbonus',
  Marketing: (process.env.APP_CODE_MARKETING || '').trim() || 'claudiobonus',
};

const areaCodeRecords: Record<TeamMember, HashedCodeRecord> = {
  Ramiro: hashAccessCode(DEFAULT_AREA_CODES.Ramiro),
  Miguel: hashAccessCode(DEFAULT_AREA_CODES.Miguel),
  Nahuel: hashAccessCode(DEFAULT_AREA_CODES.Nahuel),
  Marketing: hashAccessCode(DEFAULT_AREA_CODES.Marketing),
};

// Revoked token IDs (logout) and rate-limit buckets
const revokedTokenIds = new Map<string, number>();
const loginAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = loginAttemptsByIp.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    return false;
  }
  return bucket.count >= RATE_LIMIT_MAX_ATTEMPTS;
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const bucket = loginAttemptsByIp.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    loginAttemptsByIp.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    bucket.count += 1;
  }
}

function clearAttempts(ip: string): void {
  loginAttemptsByIp.delete(ip);
}

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp <= now) {
      revokedTokenIds.delete(jti);
    }
  }
}

function signSessionToken(member: TeamMember): {
  token: string;
  member: TeamMember;
  expiresAt: number;
} {
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const payload = {
    sub: 'bonus-ticket-team',
    member,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: expiresAt,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return {
    token: `${encodedPayload}.${signature}`,
    member,
    expiresAt,
  };
}

function verifySessionToken(
  token: string
): { valid: true; member: TeamMember; jti: string; exp: number } | { valid: false } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return { valid: false };

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) return { valid: false };
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return { valid: false };

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      sub?: string;
      member?: unknown;
      jti?: string;
      exp?: number;
    };
    if (
      parsed.sub !== 'bonus-ticket-team' ||
      !isValidMember(parsed.member) ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return { valid: false };
    }
    if (Date.now() >= parsed.exp) return { valid: false };
    pruneRevokedTokens();
    if (revokedTokenIds.has(parsed.jti)) return { valid: false };
    return { valid: true, member: parsed.member, jti: parsed.jti, exp: parsed.exp };
  } catch {
    return { valid: false };
  }
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesión requerida. Ingresá con el código de tu área.' });
    return;
  }
  const result = verifySessionToken(token);
  if (!result.valid) {
    res.status(401).json({ error: 'Tu sesión venció o no es válida. Volvé a iniciar sesión.' });
    return;
  }
  res.locals.authMember = result.member;
  next();
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'bonus-ticket-hub' });
  });

  app.get('/api/auth/status', (_req, res) => {
    res.json({ configured: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return res.status(429).json({
        error: 'Demasiados intentos fallidos. Esperá unos minutos antes de volver a intentar.',
      });
    }

    const { member, code } = req.body as { member?: unknown; code?: unknown };
    if (!isValidMember(member)) {
      return res.status(400).json({ error: 'Seleccioná un área válida para ingresar.' });
    }

    if (typeof code !== 'string' || !code.trim() || code.length > 128) {
      recordFailedAttempt(ip);
      return res.status(400).json({ error: 'Ingresá el código de acceso para continuar.' });
    }

    const activeRecord = areaCodeRecords[member];
    const matches = verifyAccessCode(code.trim(), activeRecord);
    if (!matches) {
      recordFailedAttempt(ip);
      return res.status(401).json({
        error: `Código incorrecto para ${AREA_LABELS[member]}. Verificá e intentá nuevamente.`,
      });
    }

    clearAttempts(ip);
    const session = signSessionToken(member);
    return res.json(session);
  });

  app.get('/api/auth/verify', (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ authenticated: false });
    }
    const result = verifySessionToken(token);
    if (!result.valid) {
      return res.status(401).json({ authenticated: false });
    }
    return res.json({ authenticated: true, member: result.member, expiresAt: result.exp });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      const result = verifySessionToken(token);
      if (result.valid) {
        revokedTokenIds.set(result.jti, result.exp);
      }
    }
    return res.json({ ok: true });
  });

  app.post('/api/marketing/analyze-screenshots', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (authMember !== 'Marketing' && authMember !== 'Ramiro') {
      return res.status(403).json({ error: 'No tenés permisos para analizar reportes de Marketing.' });
    }
    try {
      const { images, periodLabel, brandName } = req.body as {
        images?: Array<{ mimeType: string; data: string; name?: string }>;
        periodLabel?: string;
        brandName?: string;
      };

      const safeBrand =
        (brandName || 'Bonus Ticket').toString().trim().slice(0, 80) || 'Bonus Ticket';

      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({
          error: 'Subí al menos una captura de pantalla de Meta Business Suite, LinkedIn o Google Analytics.',
        });
      }

      if (images.length > 8) {
        return res.status(400).json({
          error: 'Podés analizar hasta 8 capturas por lote.',
        });
      }

      const ai = createGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            'No hay una clave de Gemini configurada en el servidor. Verificá GEMINI_API_KEY en Settings > Secrets.',
        });
      }

      const imageParts = images.map((img) => ({
        inlineData: {
          mimeType: img.mimeType || 'image/png',
          data: img.data,
        },
      }));

      const textPart = {
        text: `Sos analista senior de Marketing Digital B2B para la empresa "${safeBrand}".
Analizá estas capturas de pantalla de métricas (Meta Business Suite, Instagram Insights, LinkedIn Analytics o Google Analytics)${periodLabel ? ` correspondientes al período "${periodLabel}"` : ''}.
Extraé con máxima precisión los números visibles (si alguna métrica no aparece en ninguna captura, devolvé 0). Si hay varias capturas complementarias (ej. Resumen + Interacciones + Visitas), consolidá los valores sin duplicar.
Luego redactá:
1) Un análisis ejecutivo breve y claro en español profesional (orientado a Dirección / Liderazgo) destacando rendimiento, tendencias y puntos fuertes.
2) Tres recomendaciones concretas para la próxima semana de contenido y campañas de ${safeBrand}.`,
      };

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: { parts: [...imageParts, textPart] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              alcance: {
                type: Type.NUMBER,
                description: 'Cuentas alcanzadas / Alcance total',
              },
              visualizaciones: {
                type: Type.NUMBER,
                description: 'Visualizaciones o impresiones totales',
              },
              visitasPerfil: {
                type: Type.NUMBER,
                description: 'Visitas al perfil de Instagram / Facebook',
              },
              interacciones: {
                type: Type.NUMBER,
                description: 'Interacciones totales con el contenido',
              },
              clicsEnlace: {
                type: Type.NUMBER,
                description: 'Clics en el enlace / toques en el sitio web',
              },
              nuevosSeguidores: {
                type: Type.NUMBER,
                description: 'Nuevos seguidores netos del período',
              },
              analisisEjecutivo: {
                type: Type.STRING,
                description: 'Resumen ejecutivo claro en español de Argentina (máximo 120 palabras).',
              },
              recomendaciones: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 acciones concretas recomendadas para el equipo de Marketing.',
              },
            },
            required: [
              'alcance',
              'visualizaciones',
              'visitasPerfil',
              'interacciones',
              'clicsEnlace',
              'nuevosSeguidores',
              'analisisEjecutivo',
              'recomendaciones',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        return res.status(502).json({
          error: 'El modelo no devolvió datos legibles. Probá con capturas más nítidas.',
        });
      }

      const parsed = JSON.parse(rawText);
      return res.json({
        alcance: Number(parsed.alcance) || 0,
        visualizaciones: Number(parsed.visualizaciones) || 0,
        visitasPerfil: Number(parsed.visitasPerfil) || 0,
        interacciones: Number(parsed.interacciones) || 0,
        clicsEnlace: Number(parsed.clicsEnlace) || 0,
        nuevosSeguidores: Number(parsed.nuevosSeguidores) || 0,
        analisisEjecutivo: String(parsed.analisisEjecutivo || ''),
        recomendaciones: Array.isArray(parsed.recomendaciones)
          ? parsed.recomendaciones.map((item: unknown) => String(item))
          : [],
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/marketing/analyze-screenshots:', message);

      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        return res.status(403).json({
          error:
            'La API Key de Gemini no es válida o no tiene permisos. Revisala en Settings > Secrets.',
        });
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        return res.status(429).json({
          error:
            'Se alcanzó el límite de cuota de Gemini API. Esperá unos minutos o revisá tu clave en Settings > Secrets.',
        });
      }
      return res.status(500).json({
        error: `No se pudieron analizar las capturas: ${message}`,
      });
    }
  });

  // Google Calendar API — Etapa 2: verificación segura de conexión (disponible para todas las áreas autenticadas)
  app.get('/api/calendar/connection-check', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({
        error: 'Sesión de área no válida. Volvé a ingresar con tu PIN.',
      });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';

    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    try {
      const [userInfoRes, calListRes] = await Promise.all([
        fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        }),
        fetch(
          'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=50',
          {
            headers: { Authorization: `Bearer ${googleAccessToken}` },
          }
        ),
      ]);

      if (userInfoRes.status === 401 || calListRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (calListRes.status === 403) {
        const errBody = (await calListRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const detail = errBody.error?.message || 'Permisos insuficientes en Google Calendar API.';
        return res.status(403).json({
          error: `Google Calendar rechazó el acceso (${detail}). Verificá que Google Calendar API esté habilitada y que hayas aceptado los permisos al conectar.`,
        });
      }

      if (!calListRes.ok) {
        return res.status(502).json({
          error: `Google Calendar devolvió un error inesperado (HTTP ${calListRes.status}). Intentá nuevamente.`,
        });
      }

      const userInfo = userInfoRes.ok
        ? ((await userInfoRes.json().catch(() => ({}))) as {
            email?: string;
            verified_email?: boolean;
          })
        : {};

      const calList = (await calListRes.json().catch(() => ({}))) as {
        items?: Array<{
          id?: string;
          summary?: string;
          description?: string;
          primary?: boolean;
          accessRole?: string;
          timeZone?: string;
          backgroundColor?: string;
        }>;
      };

      const calendars = (Array.isArray(calList.items) ? calList.items : [])
        .filter((item) => typeof item.id === 'string' && item.id.length > 0)
        .map((item) => ({
          id: String(item.id),
          summary: String(item.summary || item.id),
          description: item.description ? String(item.description) : undefined,
          primary: Boolean(item.primary),
          accessRole: String(item.accessRole || 'reader'),
          timeZone: item.timeZone ? String(item.timeZone) : undefined,
          backgroundColor: item.backgroundColor ? String(item.backgroundColor) : undefined,
        }));

      const primaryCal = calendars.find((c) => c.primary);
      const email = String(userInfo.email || primaryCal?.id || '');

      return res.json({
        connected: true,
        email,
        verifiedEmail: Boolean(userInfo.verified_email),
        calendars,
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/calendar/connection-check:', message);
      return res.status(502).json({
        error: 'No se pudo establecer comunicación con Google Calendar API. Verificá tu conexión.',
      });
    }
  });

  // Google Calendar API — Etapa 3: crear calendario institucional secundario
  app.post('/api/calendar/calendars', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({ error: 'Sesión de área no válida.' });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    const body = (req.body || {}) as {
      summary?: unknown;
      description?: unknown;
      timeZone?: unknown;
    };
    const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 160) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
    const timeZone =
      typeof body.timeZone === 'string' && body.timeZone.trim()
        ? body.timeZone.trim().slice(0, 80)
        : 'America/Argentina/Tucuman';

    if (!summary) {
      return res.status(400).json({ error: 'El nombre del calendario es obligatorio.' });
    }

    try {
      const createRes = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${googleAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          summary,
          description,
          timeZone,
        }),
      });

      if (createRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (createRes.status === 403) {
        const errBody = (await createRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(403).json({
          error: `Google Calendar no permitió crear el calendario (${errBody.error?.message || 'permisos insuficientes'}). Reconectá aceptando todos los permisos.`,
        });
      }

      if (!createRes.ok) {
        return res.status(502).json({
          error: `No se pudo crear el calendario en Google Calendar (HTTP ${createRes.status}).`,
        });
      }

      const created = (await createRes.json().catch(() => ({}))) as {
        id?: string;
        summary?: string;
        description?: string;
        timeZone?: string;
      };

      if (!created.id) {
        return res.status(502).json({
          error: 'Google Calendar no devolvió el identificador del calendario creado.',
        });
      }

      return res.json({
        calendar: {
          id: String(created.id),
          summary: String(created.summary || summary),
          description: created.description ? String(created.description) : description,
          primary: false,
          accessRole: 'owner',
          timeZone: String(created.timeZone || timeZone),
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/calendar/calendars:', message);
      return res.status(502).json({
        error: 'Error de red al crear el calendario en Google Calendar API.',
      });
    }
  });

  // Google Calendar API — Etapa 3: inspeccionar ACLs reales de los calendarios asociados
  app.post('/api/calendar/acl/inspect', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({ error: 'Sesión de área no válida.' });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    const body = (req.body || {}) as { calendarIds?: unknown };
    const rawIds = Array.isArray(body.calendarIds) ? body.calendarIds : [];
    const calendarIds = Array.from(
      new Set(
        rawIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim())
          .filter((id) => id.length > 0 && id.length <= 260)
      )
    ).slice(0, 6);

    if (calendarIds.length === 0) {
      return res.json({
        accountEmail: '',
        calendarsAcl: {},
        checkedAt: new Date().toISOString(),
      });
    }

    try {
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${googleAccessToken}` },
      });
      if (userInfoRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }
      const userInfo = userInfoRes.ok
        ? ((await userInfoRes.json().catch(() => ({}))) as { email?: string })
        : {};

      const results = await Promise.all(
        calendarIds.map(async (calendarId) => {
          const aclRes = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/acl?maxResults=100`,
            {
              headers: { Authorization: `Bearer ${googleAccessToken}` },
            }
          );

          if (aclRes.status === 401) {
            return { calendarId, expired: true as const };
          }

          if (aclRes.status === 403) {
            return {
              calendarId,
              expired: false as const,
              item: {
                ok: false,
                rules: [],
                error:
                  'La cuenta conectada no es propietaria de este calendario y no puede leer su lista de accesos (ACL).',
              },
            };
          }

          if (aclRes.status === 404) {
            return {
              calendarId,
              expired: false as const,
              item: {
                ok: false,
                rules: [],
                error: 'No se encontró este calendario en Google Calendar (pudo haber sido eliminado).',
              },
            };
          }

          if (!aclRes.ok) {
            return {
              calendarId,
              expired: false as const,
              item: {
                ok: false,
                rules: [],
                error: `Google Calendar devolvió HTTP ${aclRes.status} al consultar permisos.`,
              },
            };
          }

          const aclData = (await aclRes.json().catch(() => ({}))) as {
            items?: Array<{
              id?: string;
              role?: string;
              scope?: { type?: string; value?: string };
            }>;
          };

          const rules = (Array.isArray(aclData.items) ? aclData.items : []).map((rule) => ({
            id: String(rule.id || ''),
            role: String(rule.role || 'none'),
            scopeType: String(rule.scope?.type || ''),
            scopeValue: String(rule.scope?.value || '').trim().toLowerCase(),
          }));

          return {
            calendarId,
            expired: false as const,
            item: {
              ok: true,
              rules,
            },
          };
        })
      );

      if (results.some((r) => r.expired)) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      const calendarsAcl: Record<
        string,
        {
          ok: boolean;
          rules: Array<{ id: string; role: string; scopeType: string; scopeValue: string }>;
          error?: string;
        }
      > = {};

      for (const entry of results) {
        if (!entry.expired) {
          calendarsAcl[entry.calendarId] = entry.item;
        }
      }

      return res.json({
        accountEmail: String(userInfo.email || '').trim().toLowerCase(),
        calendarsAcl,
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/calendar/acl/inspect:', message);
      return res.status(502).json({
        error: 'No se pudieron consultar los permisos (ACL) en Google Calendar API.',
      });
    }
  });

  // Google Calendar API — Etapa 3: otorgar permiso compartido (ACL) a un responsable
  app.post('/api/calendar/acl/grant', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({ error: 'Sesión de área no válida.' });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    const body = (req.body || {}) as {
      calendarId?: unknown;
      email?: unknown;
      role?: unknown;
    };

    const calendarId =
      typeof body.calendarId === 'string' ? body.calendarId.trim().slice(0, 260) : '';
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const role = body.role === 'reader' ? 'reader' : 'writer';

    if (!calendarId) {
      return res.status(400).json({ error: 'Falta el identificador del calendario.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'El correo electrónico ingresado no es válido.' });
    }

    try {
      const grantRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/acl?sendNotifications=true`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            role,
            scope: {
              type: 'user',
              value: email,
            },
          }),
        }
      );

      if (grantRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (grantRes.status === 403) {
        const errBody = (await grantRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(403).json({
          error: `No tenés permisos de propietario sobre este calendario para compartirlo (${errBody.error?.message || 'acceso denegado'}).`,
        });
      }

      if (grantRes.status === 404) {
        return res.status(404).json({
          error: 'El calendario seleccionado no existe o ya no está disponible en Google Calendar.',
        });
      }

      if (!grantRes.ok) {
        const errBody = (await grantRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(502).json({
          error:
            errBody.error?.message ||
            `No se pudo compartir el calendario en Google Calendar (HTTP ${grantRes.status}).`,
        });
      }

      const createdRule = (await grantRes.json().catch(() => ({}))) as {
        id?: string;
        role?: string;
        scope?: { type?: string; value?: string };
      };

      return res.json({
        rule: {
          id: String(createdRule.id || `user:${email}`),
          role: String(createdRule.role || role),
          scopeType: String(createdRule.scope?.type || 'user'),
          scopeValue: String(createdRule.scope?.value || email).trim().toLowerCase(),
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/calendar/acl/grant:', message);
      return res.status(502).json({
        error: 'Error de red al compartir el calendario en Google Calendar API.',
      });
    }
  });

  // Google Calendar API — Etapa 4: crear evento real (opcional por tarjeta) con control anti-duplicados
  app.post('/api/calendar/events', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({ error: 'Sesión de área no válida.' });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    const body = (req.body || {}) as {
      planTaskId?: unknown;
      calendarId?: unknown;
      calendarKey?: unknown;
      summary?: unknown;
      description?: unknown;
      date?: unknown;
      startTime?: unknown;
      endTime?: unknown;
      allDay?: unknown;
      timeZone?: unknown;
      reminderMinutes?: unknown;
      attendees?: unknown;
    };

    const planTaskId =
      typeof body.planTaskId === 'string' ? body.planTaskId.trim().slice(0, 128) : '';
    const calendarId =
      typeof body.calendarId === 'string' ? body.calendarId.trim().slice(0, 260) : '';
    const calendarKey =
      typeof body.calendarKey === 'string' &&
      ['empresas', 'cobranzas', 'marketing', 'compartidas'].includes(body.calendarKey)
        ? body.calendarKey
        : 'compartidas';
    const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 200) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '';
    const date = typeof body.date === 'string' ? body.date.trim() : '';
    const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '09:00';
    const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : '10:00';
    const allDay = Boolean(body.allDay);
    const timeZone =
      typeof body.timeZone === 'string' && body.timeZone.trim()
        ? body.timeZone.trim().slice(0, 80)
        : 'America/Argentina/Tucuman';
    const reminderMinutes = Number.isFinite(Number(body.reminderMinutes))
      ? Math.max(-1, Math.min(40320, Math.round(Number(body.reminderMinutes))))
      : 30;

    const rawAttendees = Array.isArray(body.attendees) ? body.attendees : [];
    const attendees = Array.from(
      new Set(
        rawAttendees
          .filter((a): a is string => typeof a === 'string')
          .map((a) => a.trim().toLowerCase().slice(0, 160))
          .filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a))
      )
    ).slice(0, 10);

    if (!planTaskId) {
      return res.status(400).json({ error: 'Falta el identificador de la tarea.' });
    }
    if (!calendarId) {
      return res.status(400).json({
        error: 'Seleccioná un calendario institucional asociado en Datos y Cloud.',
      });
    }
    if (!summary) {
      return res.status(400).json({ error: 'El título del evento es obligatorio.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'La fecha del evento no tiene un formato válido.' });
    }
    if (!allDay) {
      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
        return res.status(400).json({ error: 'El horario de inicio o fin no es válido.' });
      }
      if (endTime <= startTime) {
        return res.status(400).json({
          error: 'La hora de finalización debe ser posterior a la hora de inicio.',
        });
      }
    }

    const addOneDayYmd = (ymd: string): string => {
      const [y, m, d] = ymd.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + 1));
      return dt.toISOString().slice(0, 10);
    };

    const startPayload = allDay
      ? { date }
      : { dateTime: `${date}T${startTime}:00-03:00`, timeZone };
    const endPayload = allDay
      ? { date: addOneDayYmd(date) }
      : { dateTime: `${date}T${endTime}:00-03:00`, timeZone };

    try {
      // Anti-duplication lookup by extendedProperties.private.bonusTicketTaskId
      const lookupUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        calendarId
      )}/events?privateExtendedProperty=${encodeURIComponent(
        `bonusTicketTaskId=${planTaskId}`
      )}&showDeleted=false&maxResults=1`;

      const lookupRes = await fetch(lookupUrl, {
        headers: { Authorization: `Bearer ${googleAccessToken}` },
      });

      if (lookupRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (lookupRes.ok) {
        const lookupData = (await lookupRes.json().catch(() => ({}))) as {
          items?: Array<{
            id?: string;
            status?: string;
            htmlLink?: string;
            summary?: string;
            start?: { date?: string; dateTime?: string; timeZone?: string };
            end?: { date?: string; dateTime?: string; timeZone?: string };
          }>;
        };
        const existingEvent = (lookupData.items || []).find(
          (ev) => ev.id && ev.status !== 'cancelled'
        );
        if (existingEvent && existingEvent.id) {
          const existingAllDay = Boolean(existingEvent.start?.date && !existingEvent.start?.dateTime);
          return res.json({
            event: {
              id: String(existingEvent.id),
              htmlLink: String(existingEvent.htmlLink || ''),
              summary: String(existingEvent.summary || summary),
              startIso: String(
                existingEvent.start?.dateTime || existingEvent.start?.date || date
              ),
              endIso: String(existingEvent.end?.dateTime || existingEvent.end?.date || date),
              allDay: existingAllDay,
              timeZone: String(existingEvent.start?.timeZone || timeZone),
            },
            reused: true,
          });
        }
      }

      const eventBody: Record<string, unknown> = {
        summary,
        description,
        start: startPayload,
        end: endPayload,
        reminders:
          reminderMinutes >= 0
            ? {
                useDefault: false,
                overrides: [{ method: 'popup', minutes: reminderMinutes }],
              }
            : { useDefault: true },
        extendedProperties: {
          private: {
            bonusTicketTaskId: planTaskId,
            bonusTicketCalendarKey: calendarKey,
          },
        },
      };

      if (attendees.length > 0) {
        eventBody.attendees = attendees.map((email) => ({ email }));
      }

      const sendUpdates = attendees.length > 0 ? 'all' : 'none';
      const createRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          calendarId
        )}/events?sendUpdates=${sendUpdates}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(eventBody),
        }
      );

      if (createRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (createRes.status === 403) {
        const errBody = (await createRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(403).json({
          error: `No tenés permisos de escritura sobre este calendario (${errBody.error?.message || 'acceso denegado'}). Verificá tus permisos en Datos y Cloud.`,
        });
      }

      if (createRes.status === 404) {
        return res.status(404).json({
          error:
            'El calendario destino no existe o ya no está accesible para esta cuenta. Revisá la asociación en Datos y Cloud.',
        });
      }

      if (!createRes.ok) {
        const errBody = (await createRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(502).json({
          error:
            errBody.error?.message ||
            `No se pudo crear el evento en Google Calendar (HTTP ${createRes.status}).`,
        });
      }

      const created = (await createRes.json().catch(() => ({}))) as {
        id?: string;
        htmlLink?: string;
        summary?: string;
        start?: { date?: string; dateTime?: string; timeZone?: string };
        end?: { date?: string; dateTime?: string; timeZone?: string };
      };

      if (!created.id) {
        return res.status(502).json({
          error: 'Google Calendar no devolvió el identificador del evento creado.',
        });
      }

      return res.json({
        event: {
          id: String(created.id),
          htmlLink: String(created.htmlLink || ''),
          summary: String(created.summary || summary),
          startIso: String(
            created.start?.dateTime || created.start?.date || (allDay ? date : `${date}T${startTime}:00-03:00`)
          ),
          endIso: String(
            created.end?.dateTime ||
              created.end?.date ||
              (allDay ? addOneDayYmd(date) : `${date}T${endTime}:00-03:00`)
          ),
          allDay,
          timeZone: String(created.start?.timeZone || timeZone),
        },
        reused: false,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/calendar/events:', message);
      return res.status(502).json({
        error: 'Error de red al crear el evento en Google Calendar API.',
      });
    }
  });

  // Google Calendar API — Etapa 6: editar / reprogramar evento existente en el mismo googleEventId (con soporte de traslado de calendario y recuperación 404/410)
  app.patch('/api/calendar/events/:eventId', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({ error: 'Sesión de área no válida.' });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    const eventId = String(req.params.eventId || '').trim().slice(0, 260);
    if (!eventId) {
      return res.status(400).json({ error: 'Falta el identificador del evento en Google Calendar.' });
    }

    const body = (req.body || {}) as {
      planTaskId?: unknown;
      calendarId?: unknown;
      targetCalendarId?: unknown;
      calendarKey?: unknown;
      summary?: unknown;
      description?: unknown;
      date?: unknown;
      startTime?: unknown;
      endTime?: unknown;
      allDay?: unknown;
      timeZone?: unknown;
      reminderMinutes?: unknown;
      attendees?: unknown;
      hadPreviousAttendees?: unknown;
    };

    const planTaskId =
      typeof body.planTaskId === 'string' ? body.planTaskId.trim().slice(0, 128) : '';
    const sourceCalendarId =
      typeof body.calendarId === 'string' ? body.calendarId.trim().slice(0, 260) : '';
    const targetCalendarId =
      typeof body.targetCalendarId === 'string' && body.targetCalendarId.trim()
        ? body.targetCalendarId.trim().slice(0, 260)
        : sourceCalendarId;
    const calendarKey =
      typeof body.calendarKey === 'string' &&
      ['empresas', 'cobranzas', 'marketing', 'compartidas'].includes(body.calendarKey)
        ? body.calendarKey
        : 'compartidas';
    const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 200) : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '';
    const date = typeof body.date === 'string' ? body.date.trim() : '';
    const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '09:00';
    const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : '10:00';
    const allDay = Boolean(body.allDay);
    const timeZone =
      typeof body.timeZone === 'string' && body.timeZone.trim()
        ? body.timeZone.trim().slice(0, 80)
        : 'America/Argentina/Tucuman';
    const reminderMinutes = Number.isFinite(Number(body.reminderMinutes))
      ? Math.max(-1, Math.min(40320, Math.round(Number(body.reminderMinutes))))
      : 30;
    const hadPreviousAttendees = Boolean(body.hadPreviousAttendees);

    const rawAttendees = Array.isArray(body.attendees) ? body.attendees : [];
    const attendees = Array.from(
      new Set(
        rawAttendees
          .filter((a): a is string => typeof a === 'string')
          .map((a) => a.trim().toLowerCase().slice(0, 160))
          .filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a))
      )
    ).slice(0, 10);

    if (!sourceCalendarId) {
      return res.status(400).json({ error: 'Falta el identificador del calendario origen.' });
    }
    if (!summary) {
      return res.status(400).json({ error: 'El título del evento es obligatorio.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'La fecha del evento no tiene un formato válido.' });
    }
    if (!allDay) {
      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
        return res.status(400).json({ error: 'El horario de inicio o fin no es válido.' });
      }
      if (endTime <= startTime) {
        return res.status(400).json({
          error: 'La hora de finalización debe ser posterior a la hora de inicio.',
        });
      }
    }

    const addOneDayYmd = (ymd: string): string => {
      const [y, m, d] = ymd.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + 1));
      return dt.toISOString().slice(0, 10);
    };

    try {
      let effectiveCalendarId = sourceCalendarId;
      let moved = false;

      if (targetCalendarId && targetCalendarId !== sourceCalendarId) {
        const moveUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          sourceCalendarId
        )}/events/${encodeURIComponent(eventId)}/move?destination=${encodeURIComponent(
          targetCalendarId
        )}&sendUpdates=${attendees.length > 0 || hadPreviousAttendees ? 'all' : 'none'}`;

        const moveRes = await fetch(moveUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        });

        if (moveRes.status === 401) {
          return res.status(401).json({
            code: 'GOOGLE_TOKEN_EXPIRED',
            error:
              'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
          });
        }

        if (moveRes.status === 404 || moveRes.status === 410) {
          return res.status(404).json({
            code: 'GOOGLE_EVENT_NOT_FOUND',
            error:
              'Este evento ya no existe en Google Calendar (posiblemente fue eliminado directamente desde Google Calendar). Podés desvincularlo o volver a crearlo.',
          });
        }

        if (moveRes.status === 403) {
          const errBody = (await moveRes.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          return res.status(403).json({
            error: `No tenés permisos para mover el evento al calendario destino (${errBody.error?.message || 'acceso denegado'}).`,
          });
        }

        if (!moveRes.ok) {
          const errBody = (await moveRes.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          return res.status(502).json({
            error:
              errBody.error?.message ||
              `No se pudo mover el evento al nuevo calendario (HTTP ${moveRes.status}).`,
          });
        }

        effectiveCalendarId = targetCalendarId;
        moved = true;
      }

      // Explicitly nullify opposite start/end field when toggling between allDay and timed
      const startPayload = allDay
        ? { date, dateTime: null }
        : { date: null, dateTime: `${date}T${startTime}:00-03:00`, timeZone };
      const endPayload = allDay
        ? { date: addOneDayYmd(date), dateTime: null }
        : { date: null, dateTime: `${date}T${endTime}:00-03:00`, timeZone };

      const patchBody: Record<string, unknown> = {
        summary,
        description,
        start: startPayload,
        end: endPayload,
        attendees: attendees.map((email) => ({ email })),
        reminders:
          reminderMinutes >= 0
            ? {
                useDefault: false,
                overrides: [{ method: 'popup', minutes: reminderMinutes }],
              }
            : { useDefault: true },
        extendedProperties: {
          private: {
            ...(planTaskId ? { bonusTicketTaskId: planTaskId } : {}),
            bonusTicketCalendarKey: calendarKey,
          },
        },
      };

      const sendUpdates = attendees.length > 0 || hadPreviousAttendees ? 'all' : 'none';
      const patchRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          effectiveCalendarId
        )}/events/${encodeURIComponent(eventId)}?sendUpdates=${sendUpdates}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${googleAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(patchBody),
        }
      );

      if (patchRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (patchRes.status === 404 || patchRes.status === 410) {
        return res.status(404).json({
          code: 'GOOGLE_EVENT_NOT_FOUND',
          error:
            'Este evento ya no existe en Google Calendar (posiblemente fue eliminado directamente desde Google Calendar). Podés desvincularlo o volver a crearlo.',
        });
      }

      if (patchRes.status === 403) {
        const errBody = (await patchRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(403).json({
          error: `No tenés permisos para modificar este evento (${errBody.error?.message || 'acceso denegado'}).`,
        });
      }

      if (!patchRes.ok) {
        const errBody = (await patchRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(502).json({
          error:
            errBody.error?.message ||
            `No se pudo actualizar el evento en Google Calendar (HTTP ${patchRes.status}).`,
        });
      }

      const updated = (await patchRes.json().catch(() => ({}))) as {
        id?: string;
        status?: string;
        htmlLink?: string;
        summary?: string;
        start?: { date?: string; dateTime?: string; timeZone?: string };
        end?: { date?: string; dateTime?: string; timeZone?: string };
      };

      if (updated.status === 'cancelled') {
        return res.status(404).json({
          code: 'GOOGLE_EVENT_NOT_FOUND',
          error:
            'El evento figura como cancelado/eliminado en Google Calendar. Podés desvincularlo o volver a crearlo.',
        });
      }

      return res.json({
        event: {
          id: String(updated.id || eventId),
          htmlLink: String(updated.htmlLink || ''),
          summary: String(updated.summary || summary),
          startIso: String(
            updated.start?.dateTime ||
              updated.start?.date ||
              (allDay ? date : `${date}T${startTime}:00-03:00`)
          ),
          endIso: String(
            updated.end?.dateTime ||
              updated.end?.date ||
              (allDay ? addOneDayYmd(date) : `${date}T${endTime}:00-03:00`)
          ),
          allDay,
          timeZone: String(updated.start?.timeZone || timeZone),
          calendarId: effectiveCalendarId,
        },
        moved,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en PATCH /api/calendar/events/:eventId:', message);
      return res.status(502).json({
        error: 'Error de red al actualizar el evento en Google Calendar API.',
      });
    }
  });

  // Google Calendar API — Etapa 6: eliminar evento real de Google Calendar (con recuperación segura ante 404/410)
  app.delete('/api/calendar/events/:eventId', requireAuth, async (req, res) => {
    const authMember = res.locals.authMember as TeamMember | undefined;
    if (!authMember) {
      return res.status(401).json({ error: 'Sesión de área no válida.' });
    }

    const rawGoogleToken = req.headers['x-google-access-token'];
    const googleAccessToken =
      typeof rawGoogleToken === 'string' ? rawGoogleToken.trim() : '';
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return res.status(401).json({
        code: 'GOOGLE_TOKEN_EXPIRED',
        error: 'No se recibió un token válido de Google Calendar. Conectá o reconectá la cuenta.',
      });
    }

    const eventId = String(req.params.eventId || '').trim().slice(0, 260);
    const body = (req.body || {}) as { calendarId?: unknown; notifyAttendees?: unknown };
    const queryCalId = typeof req.query.calendarId === 'string' ? req.query.calendarId : '';
    const calendarId =
      typeof body.calendarId === 'string' && body.calendarId.trim()
        ? body.calendarId.trim().slice(0, 260)
        : queryCalId.trim().slice(0, 260);
    const notifyAttendees = Boolean(body.notifyAttendees);

    if (!eventId || !calendarId) {
      return res.status(400).json({
        error: 'Faltan el identificador del evento y del calendario para eliminar.',
      });
    }

    try {
      const sendUpdates = notifyAttendees ? 'all' : 'none';
      const deleteRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          calendarId
        )}/events/${encodeURIComponent(eventId)}?sendUpdates=${sendUpdates}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        }
      );

      if (deleteRes.status === 401) {
        return res.status(401).json({
          code: 'GOOGLE_TOKEN_EXPIRED',
          error:
            'La sesión de autorización con Google Calendar venció o fue revocada. Reconectá la cuenta.',
        });
      }

      if (deleteRes.status === 404 || deleteRes.status === 410) {
        return res.json({ deleted: true, alreadyGone: true });
      }

      if (deleteRes.status === 403) {
        const errBody = (await deleteRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(403).json({
          error: `No tenés permisos para eliminar este evento en Google Calendar (${errBody.error?.message || 'acceso denegado'}).`,
        });
      }

      if (!deleteRes.ok && deleteRes.status !== 204) {
        const errBody = (await deleteRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        return res.status(502).json({
          error:
            errBody.error?.message ||
            `No se pudo eliminar el evento de Google Calendar (HTTP ${deleteRes.status}).`,
        });
      }

      return res.json({ deleted: true, alreadyGone: false });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en DELETE /api/calendar/events/:eventId:', message);
      return res.status(502).json({
        error: 'Error de red al eliminar el evento en Google Calendar API.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bonus Ticket server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
