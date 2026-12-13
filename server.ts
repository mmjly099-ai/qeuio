import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import path from 'path';
import zlib from 'zlib';
import { GoogleGenAI } from '@google/genai';
import { cleanPhoneNumber, serverDb, ServerDatabase, isPhoneMatching } from './server/db';
import {
  isForbiddenDelayNotification,
  isPrivacyLeakingAlert,
  filterNotificationsForCustomer,
  ensureConsolidatedOrders,
  sanitizeShipmentForCustomer,
} from './src/utils/stageEngine';

import {
  SERVER_FIREBASE_IDENTITY,
  checkFirestoreHealth,
  fetchPublicTrackingFromFirestore,
  fetchPublicPhoneTrackingFromFirestore,
  isCandidateShipmentFresher,
  stripInternalCustomerFields,
} from './server/firestorePublic';
import { verifyFirebaseAdminBearer, type AuthRequest } from './src/middleware/auth.ts';
import {
  projectShipmentForCustomerList,
  deduplicateCustomerShipmentsByTracking,
} from './src/services/customerShipmentsCache.ts';
import {
  loadServerAuthConfig,
  saveServerAuthConfig,
  getOrInitSessionSecret,
  verifyAdminCredentials,
  createUpdatedAdminAuthRecord,
  createSignedAdminToken,
  verifySignedAdminToken,
  createCustomerScopeToken,
  verifyCustomerScopeToken,
  isUsingTransitionalDefaultAuth,
  hasAdminCredentialsConfigured,
  resolveConfiguredAdminEmail,
  sanitizeLogoUrl,
  type ServerAuthConfigRecord,
  type VerifiedAdminTokenPayload,
  type VerifiedCustomerTokenPayload,
} from './server/authSecurity';
import {
  createPersistentRateLimiter,
  resetAllRateLimiters,
} from './server/rateLimiter';

const PORT = 3000;

export interface AppInstance {
  app: express.Express;
  db: ServerDatabase;
  issueAdminToken: () => string;
}

export function resetTrackingRateLimiter(): void {
  resetAllRateLimiters();
}

function sanitizePromptText(value: unknown, maxLen = 120): string {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/[\r\n\t\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

// Initialize Gemini Client
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

export function createApp(db: ServerDatabase = serverDb): express.Express {
  const app = express();

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  const revokedAdminJtis = new Set<string>();

  const getCurrentAuthConfig = (): ServerAuthConfigRecord => {
    return loadServerAuthConfig(db.getDataDir(), db.getPgServerAuthConfig());
  };

  const getSessionSecret = (): string => {
    const { secret } = getOrInitSessionSecret(
      db.getDataDir(),
      db.getPgServerAuthConfig(),
      (cfg) => db.persistServerAuthConfigToPg(cfg)
    );
    return secret;
  };

  const extractBearerToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return null;
  };

  const extractCookie = (req: express.Request, name: string): string | null => {
    const raw = req.headers.cookie;
    if (!raw) return null;
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      if (part.slice(0, eq).trim() === name) {
        try {
          return decodeURIComponent(part.slice(eq + 1).trim());
        } catch {
          return part.slice(eq + 1).trim();
        }
      }
    }
    return null;
  };

  const getVerifiedAdminTokenPayload = (req: express.Request): VerifiedAdminTokenPayload | null => {
    if (
      req.headers['x-role'] === 'customer' ||
      req.headers['x-customer-phone'] ||
      req.headers['x-customer-token']
    ) {
      return null;
    }
    const token = extractBearerToken(req) || extractCookie(req, '_darp_admin');
    if (!token) return null;
    return verifySignedAdminToken(getSessionSecret(), token, revokedAdminJtis);
  };

  const isAdminRequest = (req: express.Request): boolean => {
    return Boolean(getVerifiedAdminTokenPayload(req));
  };

  const isAdminOrFirebaseAdmin = async (req: AuthRequest): Promise<{
    isAdmin: boolean;
    email?: string;
  }> => {
    const hmacPayload = getVerifiedAdminTokenPayload(req);
    if (hmacPayload) {
      return { isAdmin: true, email: hmacPayload.email };
    }
    const decoded = await verifyFirebaseAdminBearer(req);
    if (decoded) {
      return { isAdmin: true, email: decoded.email || resolveConfiguredAdminEmail(getCurrentAuthConfig()) };
    }
    return { isAdmin: false };
  };

  const extractVerifiedCustomerScope = (
    req: express.Request
  ): VerifiedCustomerTokenPayload | null => {
    const headerToken = req.headers['x-customer-token'];
    const bearer = extractBearerToken(req);
    const candidate =
      (typeof headerToken === 'string' && headerToken.trim()) ||
      (bearer && bearer.startsWith('c1.') ? bearer : null);
    if (!candidate) return null;
    return verifyCustomerScopeToken(getSessionSecret(), candidate);
  };

  // B4-B: Lightweight built-in gzip compression for /api JSON responses >= 1KB (zero extra deps)
  app.use('/api', (req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!acceptEnc.includes('gzip')) return next();
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      try {
        const serialized = JSON.stringify(body);
        if (serialized && Buffer.byteLength(serialized, 'utf8') >= 1024 && !res.headersSent) {
          const compressed = zlib.gzipSync(Buffer.from(serialized, 'utf8'));
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(compressed.length));
          return res.send(compressed);
        }
      } catch {
        // Fall back to standard JSON if compression fails
      }
      return origJson(body);
    }) as typeof res.json;
    next();
  });

  // Lazy on-demand PostgreSQL Cloud SQL hydration (only runs once on first API request)
  app.use('/api', async (_req, _res, next) => {
    try {
      await db.ensureHydratedFromCloudSql();
    } catch {
      // Fall back gracefully if Cloud SQL is temporarily unavailable
    }
    next();
  });

  const requireAdminAuth = async (
    req: AuthRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const check = await isAdminOrFirebaseAdmin(req);
    if (check.isAdmin) {
      return next();
    }
    return res.status(403).json({
      success: false,
      error: 'غير مصرح لك بتنفيذ هذا الإجراء. هذه الصلاحية مخصصة حصراً لمدير النظام.',
    });
  };

  const authLoginRateLimit = createPersistentRateLimiter({
    scope: 'auth',
    windowMs: 5 * 60_000,
    getMaxRequests: () => Math.max(3, Number(process.env.AUTH_LOGIN_RATE_LIMIT_MAX || 10)),
    getSecret: getSessionSecret,
    onSecurityPersist: (b) => db.persistRateBucketsToPg(b),
    persistImmediatelyOnBlock: true,
    errorMessage: (retryAfterSec) =>
      `تم تجاوز الحد المسموح لمحاولات تسجيل الدخول. يرجى الانتظار ${retryAfterSec} ثانية ثم المحاولة مجدداً.`,
  });

  const aiChatRateLimit = createPersistentRateLimiter({
    scope: 'ai',
    windowMs: 60_000,
    getMaxRequests: () => Math.max(3, Number(process.env.AI_RATE_LIMIT_MAX || 12)),
    getSecret: getSessionSecret,
    onSecurityPersist: (b) => db.persistRateBucketsToPg(b),
    persistImmediatelyOnBlock: true,
    errorMessage: (retryAfterSec) =>
      `تم تجاوز الحد المسموح لطلبات المساعد الذكي. يرجى الانتظار ${retryAfterSec} ثانية ثم المحاولة مجدداً.`,
  });

  const publicTrackRateLimit = createPersistentRateLimiter({
    scope: 'track',
    windowMs: 60_000,
    getMaxRequests: () => Math.max(5, Number(process.env.TRACK_RATE_LIMIT_MAX || 45)),
    getSecret: getSessionSecret,
    errorMessage: (retryAfterSec) =>
      `تم تجاوز الحد المسموح لمحاولات البحث المتكررة. يرجى الانتظار ${retryAfterSec} ثانية ثم المحاولة مجدداً.`,
  });

  const loyaltyWriteRateLimit = createPersistentRateLimiter({
    scope: 'loyalty',
    windowMs: 60_000,
    getMaxRequests: () => 20,
    getSecret: getSessionSecret,
    errorMessage: (retryAfterSec) =>
      `تم تجاوز الحد المسموح لعمليات الولاء المتكررة. يرجى الانتظار ${retryAfterSec} ثانية ثم المحاولة مجدداً.`,
  });

  // ==========================================
  // REST API Routes
  // ==========================================

  // Health Check (exposes server & Firebase connectivity + non-secret identity ONLY)
  app.get('/api/health', async (_req, res) => {
    const fbHealth = await checkFirestoreHealth();
    const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
    res.json({
      status: 'ok',
      ok: true,
      service: 'Darp Logistics API',
      runtime: isVercel ? 'vercel-serverless' : 'node-server',
      time: new Date().toISOString(),
      firebase: {
        projectId: SERVER_FIREBASE_IDENTITY.projectId,
        firestoreDatabaseId: SERVER_FIREBASE_IDENTITY.firestoreDatabaseId,
        authDomain: SERVER_FIREBASE_IDENTITY.authDomain,
        reachable: fbHealth.reachable,
        latencyMs: fbHealth.latencyMs,
        lastSettingsUpdate: fbHealth.lastSettingsUpdate || null,
      },
    });
  });

  // AI Assistant Chat Route (Rate-limited, bounded inputs, server-canonical store settings)
  app.post('/api/ai/chat', aiChatRateLimit, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const { message, history, currentShipment } = req.body || {};

      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'نص الرسالة مطلوب' });
      }
      if (message.trim().length > 1500) {
        return res.status(400).json({ error: 'الرسالة طويلة جداً (الحد الأقصى 1500 حرف)' });
      }

      // Never trust client-supplied settings in system prompts or contact phone numbers
      const settings = db.getSettings();
      const safeShipment =
        currentShipment && typeof currentShipment === 'object'
          ? {
              trackingNumber: sanitizePromptText(currentShipment.trackingNumber, 48),
              customerName: sanitizePromptText(
                currentShipment.customerName || currentShipment.recipientName,
                64
              ),
              destination: sanitizePromptText(
                currentShipment.destination || currentShipment.destinationCity,
                80
              ),
              currentLocation: sanitizePromptText(currentShipment.currentLocation, 80),
              status: sanitizePromptText(currentShipment.status, 32),
              currentStage: sanitizePromptText(currentShipment.currentStage, 64),
              estimatedDelivery: sanitizePromptText(
                currentShipment.estimatedDelivery || currentShipment.estimatedDeliveryDate,
                48
              ),
            }
          : null;

      const ai = getGeminiClient();

      const systemInstruction = `أنت "مساعد Darp الذكي" 🤖✨، المستشار اللوجستي والذكي الأول لمتجر ونظام تتبع شحنات Darp.
أنت مصمم للرد على **كل سؤال** يطرحه المستخدم بذكاء فائق، لغة عربية راقية وواضحة، وأسلوب ودود ومحترف للغاية.

اختصاصاتك وقواعد الإجابة:
1. الإجابة الشاملة على أي سؤال:
   - سواء كان السؤال عن تتبع شحنة محددة، أو عن مواعيد الشحن (الجوي 7-15 يوماً، والبحري 25-40 يوماً).
   - إجراءات التخليص الجمركي والفحص والتفتيش الروتيني.
   - الشراء والتجميع من المتاجر العالمية (SHEIN, Temu, AliExpress, Alibaba, Taobao).
   - احتساب الأوزان (الوزن الفعلي والوزن الحجمي)، رسوم الشحن، الفواتير، وسياسات التوصيل لكافة المحافظات اليمنية (صنعاء، عدن، تعز، إب، حضرموت، الحديدة، ذمار، وغيرها).
   - أي استفسار عام أو تقني أو تجاري يطرحه العميل، أجب عليه بذكاء وعمق ولا ترفض أي سؤال أبداً.

2. بيانات المتجر الرسمية للدعم:
   - اسم المتجر: ${settings?.storeName || 'Darp'}
   - واتساب خدمة العملاء: ${settings?.whatsappNumber || '784960100'}
   - هاتف الدعم المباشر: ${settings?.phoneNumber || settings?.whatsappNumber || '784960100'}
   - مسؤول الشحن والتخليص الجمركي: ${settings?.shippingManagerPhone || '781930996'}

${
  safeShipment && safeShipment.trackingNumber
    ? `3. بيانات الشحنة الحالية المعروضة أمام العميل (استند إليها إذا سأل عن شحنته):
   - رقم التتبع: ${safeShipment.trackingNumber}
   - المستلم: ${safeShipment.customerName || ''}
   - الوجهة: ${safeShipment.destination || ''}
   - الموقع الحالي: ${safeShipment.currentLocation}
   - الحالة اللوجستية: ${safeShipment.status}
   - المرحلة الحالية: ${safeShipment.currentStage || ''}
   - موعد الوصول المتوقع: ${safeShipment.estimatedDelivery || ''}`
    : '3. العميل لا يتصفح شحنة معينة حالياً، أخبره أنه يمكنه كتابة رقم تتبعه ورقم هاتفه للبحث أو الاستفسار عن أي موضوع لوجستي عام.'
}

4. أسلوب وتنسيق الردود:
   - استخدم اللغة العربية الفصحى الأنيقة والمشجعة.
   - نسق الرد بتنظيم رائع مستخدماً Markdown: نقاط عريضة، عناوين، رموز تعبيرية مناسبة، وقوائم مرتبة تسهل القراءة.
   - كن مفيداً ومطمئناً دائماً، وقدّم النصائح والخطوات العملية.`;

      if (ai) {
        try {
          const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

          if (Array.isArray(history) && history.length > 0) {
            for (const item of history.slice(-10)) {
              if (
                item &&
                typeof item.text === 'string' &&
                item.text.trim() &&
                (item.role === 'user' || item.role === 'model')
              ) {
                contents.push({
                  role: item.role,
                  parts: [{ text: item.text.trim().slice(0, 1000) }],
                });
              }
            }
          }

          contents.push({
            role: 'user',
            parts: [{ text: message.trim() }],
          });

          const response = await ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents,
            config: {
              systemInstruction,
              temperature: 0.7,
            },
          });

          const replyText = response.text;
          if (replyText) {
            return res.json({ reply: replyText });
          }
        } catch (geminiErr) {
          console.warn('Gemini API call failed, falling back to smart domain engine:', geminiErr);
        }
      }

      let fallbackReply = '';
      const msg = message.toLowerCase().trim();

      if (msg.includes('وقت') || msg.includes('تستغرق') || msg.includes('مدة') || msg.includes('متى') || msg.includes('توصل')) {
        fallbackReply = `⏱️ **مواعيد الشحن والتسليم في Darp:**\n\n* **الشحن الجوي السريع:** يستغرق ما بين **7 إلى 15 يوماً** من تاريخ مغادرة مستودعات الصين.\n* **الشحن البحري الاقتصادي:** يستغرق عادة **25 إلى 40 يوماً** شاملاً الإبحار، التفريغ بالميناء، وإجراءات العبور.\n* **التوصيل الداخلي المحلي:** يتم التسليم خلال **24 إلى 48 ساعة** فور وصول الشحنة إلى مستودعات صنعاء أو عدن.\n\n💡 يمكنك تزويدي برقم شحنتك لأخبرك بالموعد الدقيق لشحنتك!`;
      } else if (msg.includes('جمرك') || msg.includes('تخليص') || msg.includes('تفتيش') || msg.includes('رسوم')) {
        fallbackReply = `🛡️ **مرحلة التخليص الجمركي وإجراءات الفحص:**\n\nتعتبر هذه المرحلة إجراءً نظامياً لفحص بوالص الشحن وتدقيق الفواتير ومطابقة الشحنات:\n* **مدة الإجراء:** تستغرق عادة من **1 إلى 3 أيام عمل**.\n* **المتابعة المباشرة:** يتابع مسؤول التخليص الخاص بـ Darp كافة المستندات والتراخيص لضمان فك الحظر والإفراج السريع.\n* **التحديث اللحظي:** بمجرد انتهاء التخليص، تنتقل الشحنة مباشرة إلى خط الفرز والتوزيع الداخلي.`;
      } else if (msg.includes('تواصل') || msg.includes('واتساب') || msg.includes('رقم') || msg.includes('خدمة العملاء') || msg.includes('اتصال') || msg.includes('دعم')) {
        fallbackReply = `📞 **قنوات الدعم والتواصل المباشر مع Darp:**\n\n* 💬 **واتساب خدمة العملاء:** [${settings?.whatsappNumber || '784960100'}](https://wa.me/967${settings?.whatsappNumber || '784960100'})\n* 📱 **هاتف الدعم المباشر:** ${settings?.phoneNumber || settings?.whatsappNumber || '784960100'}\n* 📦 **مسؤول الشحن والتخليص الجمركي:** ${settings?.shippingManagerPhone || '781930996'}\n\nنحن بخدمتك دائماً للرد على أي استفسار وحل أي إشكالية فوراً!`;
      } else if (msg.includes('شين') || msg.includes('shein') || msg.includes('تيمو') || msg.includes('temu') || msg.includes('علي') || msg.includes('aliexpress')) {
        fallbackReply = `🛍️ **الشحن من المتاجر العالمية (SHEIN / Temu / AliExpress):**\n\n* نوفر خدمة تجميع المشتريات من كافة المتاجر الصينية والعالمية في مستودعنا المركزي بشنتشن.\n* فحص جودة التغليف وإعادة التعبئة لتقليل الحجم والوزن لتوفير تكاليف الشحن.\n* إصدار بوليصة تتبع موحدة من نوع **Darp** تمكنك من متابعة مسار طلبك خطوة بخطوة حتى باب منزلك في اليمن.`;
      } else if (msg.includes('تأخير') || msg.includes('تأخرت') || msg.includes('مشكلة') || msg.includes('ضياع') || msg.includes('تلف')) {
        fallbackReply = `🤝 **ضمانات الشحن وحالات التأخير:**\n\n* شحناتك مؤمنة ومحمية بالكامل تحت إشراف فريق Darp اللوجستي.\n* في حال حدوث أي تأخير ناتج عن فترات الأعياد، مواسم التخفيضات الكبرى، أو التدقيق الجمركي الموسع، يقوم فريقنا بمتابعة الشحنة يومياً وتزويدك بتقرير محدث.\n* يمكنك التواصل مع مسؤول الشحن مباشرة عبر الرقم **${settings?.shippingManagerPhone || '781930996'}** لمتابعة استثنائية لشحنتك.`;
      } else if (safeShipment && safeShipment.trackingNumber) {
        fallbackReply = `📦 **تفاصيل ومسار شحنتك الحالية (${safeShipment.trackingNumber}):**\n\n* **المستلم:** ${safeShipment.customerName || ''}\n* **المحطة الحالية:** **${safeShipment.currentLocation}**\n* **الحالة:** ${safeShipment.status}\n* **وجهة الوصول:** ${safeShipment.destination || ''}\n* **موعد الوصول المتوقع:** ${safeShipment.estimatedDelivery || ''}\n\nشحنتك مسجلة وتتحرك وفق الخطة اللوجستية المعتمدة، وسنخطرك بكل جديد!`;
      } else {
        fallbackReply = `مرحباً بك! أنا **مساعد Darp اللوجستي الذكي** 🤖✨\n\nأنا جاهز للإجابة على **أي استفسار** لديك، مثل:\n1. 🔍 **تتبع شحنتك:** اكتب رقم التتبع ورقم هاتفك لأعرض لك موقع الشحنة الحالي بالتفصيل.\n2. ✈️ **مواعيد الشحن:** الفرق بين الشحن الجوي السريع والبحري الاقتصادي.\n3. 🛡️ **إجراءات الجمارك:** مراحل الفحص والتخليص ومواعيد الإفراج.\n4. 📦 **التجميع والتوصيل:** كيفية تجميع طلبات SHEIN و Temu والشحن لليمن.\n5. 📞 **الدعم المباشر:** التواصل مع مسؤولي خدمة العملاء والشحن.\n\nتفضل بطرح أي سؤال وسأجيبك فوراً وبكل سرور!`;
      }

      return res.json({ reply: fallbackReply });
    } catch (error: any) {
      console.error('AI Assistant Error:', error);
      res.status(500).json({
        error: 'حدث خطأ أثناء معالجة الطلب الذكي',
      });
    }
  });

  const setAdminSessionCookie = (res: express.Response, token: string) => {
    const isSecure = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
    const attrs = [
      `_darp_admin=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=604800',
    ];
    if (isSecure) attrs.push('Secure');
    res.append('Set-Cookie', attrs.join('; '));
  };

  app.get('/api/auth/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authConfig = getCurrentAuthConfig();
    const status = hasAdminCredentialsConfigured(authConfig);
    return res.json({
      configured: status.configured,
      envConfigured: status.envConfigured,
      runtime: process.env.VERCEL || process.env.VERCEL_ENV ? 'vercel-serverless' : 'node',
    });
  });

  // One-time First-Run Admin Setup (strictly fails closed 403 once any env or persisted credentials exist)
  app.post('/api/auth/setup', authLoginRateLimit, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authConfig = getCurrentAuthConfig();
    const status = hasAdminCredentialsConfigured(authConfig);
    if (status.configured) {
      return res.status(403).json({
        error: 'تم تهيئة بيانات الإدارة مسبقاً. يرجى تسجيل الدخول أو استخدام خيار تغيير كلمة المرور من لوحة التحكم.',
      });
    }

    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح للإدارة.' });
    }
    if (!password || typeof password !== 'string' || password.trim().length < 8) {
      return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 8 خانات للأمان.' });
    }

    const updatedRecord = createUpdatedAdminAuthRecord(authConfig, {
      newPassword: password.trim(),
      newEmail: cleanEmail,
    });
    const persisted = saveServerAuthConfig(updatedRecord, db.getDataDir());
    db.persistServerAuthConfigToPg(persisted);

    const token = createSignedAdminToken(getSessionSecret(), cleanEmail);
    setAdminSessionCookie(res, token);
    return res.status(201).json({
      success: true,
      token,
      user: {
        id: 'admin-01',
        email: cleanEmail,
        name: persisted.name || 'مالك ومدير Darp',
        role: 'admin',
      },
    });
  });

  // Admin Login (Scrypt password verification OR Firebase Admin ID Token exchange)
  app.post('/api/auth/login', authLoginRateLimit, async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authConfig = getCurrentAuthConfig();

    // Support passwordless exchange when Firebase Admin Google ID Token is supplied in Bearer header
    const decodedFb = await verifyFirebaseAdminBearer(req);
    if (decodedFb && decodedFb.email) {
      const resolvedEmail = decodedFb.email.toLowerCase();
      const token = createSignedAdminToken(getSessionSecret(), resolvedEmail);
      setAdminSessionCookie(res, token);
      return res.json({
        success: true,
        token,
        usingDefaultPassword: isUsingTransitionalDefaultAuth(authConfig),
        user: {
          id: 'admin-01',
          email: resolvedEmail,
          name: decodedFb.name || authConfig.name || 'مالك ومدير Darp',
          role: 'admin',
        },
      });
    }

    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'البريد الإلكتروني وكلمة المرور مطلوبة' });
    }

    const check = verifyAdminCredentials(email, password, authConfig);
    if (check.valid) {
      const token = createSignedAdminToken(getSessionSecret(), check.resolvedEmail);
      setAdminSessionCookie(res, token);
      return res.json({
        success: true,
        token,
        usingDefaultPassword: check.usingTransitionalDefault,
        user: {
          id: 'admin-01',
          email: check.resolvedEmail,
          name: check.resolvedName,
          role: 'admin',
        },
      });
    }

    return res.status(401).json({
      error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
    });
  });

  // Admin Password & Email Change (Server-Side Scrypt Persistence)
  app.post('/api/auth/change-password', requireAdminAuth, async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { currentPassword, newPassword, newEmail } = req.body || {};

    if (!currentPassword || typeof currentPassword !== 'string') {
      return res.status(400).json({ error: 'يرجى إدخال كلمة المرور الحالية' });
    }
    if (!newPassword || typeof newPassword !== 'string' || newPassword.trim().length < 8) {
      return res.status(400).json({
        error: 'كلمة المرور الجديدة يجب ألا تقل عن 8 خانات للأمان',
      });
    }
    if (newEmail !== undefined) {
      const cleanNewEmail = String(newEmail).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanNewEmail)) {
        return res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صالحة' });
      }
    }

    const currentConfig = getCurrentAuthConfig();
    const activeEmail = resolveConfiguredAdminEmail(currentConfig);
    const currentCheck = verifyAdminCredentials(activeEmail, currentPassword, currentConfig);

    if (!currentCheck.valid) {
      return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    }

    const updatedConfig = createUpdatedAdminAuthRecord(currentConfig, {
      newPassword: newPassword.trim(),
      newEmail: typeof newEmail === 'string' && newEmail.trim() ? newEmail.trim().toLowerCase() : activeEmail,
    });

    const saved = saveServerAuthConfig(updatedConfig, db.getDataDir());
    db.persistServerAuthConfigToPg(saved);

    const token = createSignedAdminToken(getSessionSecret(), saved.email || activeEmail);
    setAdminSessionCookie(res, token);

    return res.json({
      success: true,
      token,
      usingDefaultPassword: false,
      user: {
        id: 'admin-01',
        email: saved.email || activeEmail,
        name: saved.name || 'مالك ومدير Darp',
        role: 'admin',
      },
      message: 'تم تحديث كلمة المرور وبيانات الحساب بنجاح على الخادم',
    });
  });

  // Admin Logout (Revokes active signed token + clears session cookie)
  app.post('/api/auth/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const payload = getVerifiedAdminTokenPayload(req);
    if (payload?.jti) {
      revokedAdminJtis.add(payload.jti);
    }
    res.append('Set-Cookie', '_darp_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return res.json({ success: true });
  });

  // Admin Session Verification
  app.get('/api/auth/verify', async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const check = await isAdminOrFirebaseAdmin(req);
    if (check.isAdmin) {
      const authConfig = getCurrentAuthConfig();
      return res.json({
        valid: true,
        usingDefaultPassword: isUsingTransitionalDefaultAuth(authConfig),
        sessionSecretFromEnv: Boolean(process.env.DARP_SESSION_SECRET?.trim()),
        user: {
          id: 'admin-01',
          email: check.email || resolveConfiguredAdminEmail(authConfig),
          name: authConfig.name || 'مالك ومدير Darp',
          role: 'admin',
        },
      });
    }
    res.status(401).json({ valid: false });
  });

  // API Info / Config
  app.get('/api/config', (_req, res) => {
    res.json({
      appName: 'Darp Tracking System',
      version: '1.0.0',
      env: process.env.NODE_ENV || 'development',
      serverTime: new Date().toISOString(),
    });
  });

  // Live Concurrency & Stress Testing API for Admin
  app.post('/api/admin/stress-test', requireAdminAuth, async (req, res) => {
    const clientsCount = Math.min(Math.max(parseInt(req.body.clientsCount) || 120, 10), 500);
    const sampleShipments = db.getShipments();
    const sampleQueries = sampleShipments.slice(0, 15).map((s) => ({
      trackingNumber: s.trackingNumber,
      phone: s.phone,
    }));
    if (sampleQueries.length === 0) {
      sampleQueries.push({ trackingNumber: 'TS202688921', phone: '770000000' });
    }

    const startTime = Date.now();
    const tasks: Promise<{ success: boolean; durationMs: number; bytes: number }>[] = [];

    for (let i = 0; i < clientsCount; i++) {
      tasks.push(
        new Promise((resolve) => {
          const t0 = process.hrtime.bigint();
          try {
            const q = sampleQueries[i % sampleQueries.length];
            const result = db.searchShipment(q.trackingNumber, q.phone);
            const t1 = process.hrtime.bigint();
            const durationMs = Number(t1 - t0) / 1e6;
            const bytes = JSON.stringify(result).length;
            resolve({ success: true, durationMs, bytes });
          } catch {
            const t1 = process.hrtime.bigint();
            const durationMs = Number(t1 - t0) / 1e6;
            resolve({ success: false, durationMs, bytes: 0 });
          }
        })
      );
    }

    const results = await Promise.all(tasks);
    const totalDurationSec = (Date.now() - startTime) / 1000 || 0.001;
    const successful = results.filter((r) => r.success);
    const failed = results.filter((r) => !r.success);
    const latencies = results.map((r) => r.durationMs).sort((a, b) => a - b);

    const sum = latencies.reduce((a, b) => a + b, 0);
    const avg = sum / (latencies.length || 1);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
    const p90 = latencies[Math.floor(latencies.length * 0.9)] || 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;
    const min = latencies[0] || 0;
    const max = latencies[latencies.length - 1] || 0;
    const rps = (results.length / totalDurationSec).toFixed(1);
    const memUsage = process.memoryUsage();

    res.json({
      success: true,
      testedClientsCount: clientsCount,
      successfulCount: successful.length,
      failedCount: failed.length,
      successRatePercentage: ((successful.length / clientsCount) * 100).toFixed(1),
      totalDurationSeconds: totalDurationSec.toFixed(3),
      requestsPerSecond: rps,
      latencies: {
        minMs: Number(min.toFixed(2)),
        avgMs: Number(avg.toFixed(2)),
        medianP50Ms: Number(p50.toFixed(2)),
        p90Ms: Number(p90.toFixed(2)),
        p95Ms: Number(p95.toFixed(2)),
        p99Ms: Number(p99.toFixed(2)),
        maxMs: Number(max.toFixed(2)),
      },
      systemMemoryMB: {
        rss: (memUsage.rss / 1024 / 1024).toFixed(1),
        heapUsed: (memUsage.heapUsed / 1024 / 1024).toFixed(1),
      },
      performanceVerdict:
        avg < 5
          ? 'فائقة السرعة ومثالية جداً (Ultra Fast - Real-Time)'
          : avg < 50
          ? 'ممتازة جداً (Excellent)'
          : 'مقبولة (Good)',
      timestamp: new Date().toISOString(),
    });
  });

  // ==========================================
  // Customer Scoped Tracking & Order Endpoints
  // ==========================================

  // Public Customer Tracking Search (Unified Firestore + local seed, rate-limited, strict phone verification)
  app.post('/api/track', publicTrackRateLimit, async (req, res) => {
    try {
      const { trackingNumber, phone, orderId, customerId } = req.body || {};
      if (typeof trackingNumber !== 'string' || trackingNumber.trim().length < 2 || trackingNumber.length > 64) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          error: 'يرجى إدخال رقم بوليصة أو رقم طلب صحيح للبحث.',
        });
      }
      if (phone !== undefined && (typeof phone !== 'string' || phone.length > 32)) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          error: 'صيغة رقم الهاتف غير صالحة.',
        });
      }

      const qOrderId = (orderId || req.query.orderId) as string | undefined;
      const qCustomerId = (customerId || req.query.customerId) as string | undefined;
      const allowOpenFallback = db.getSettings()?.requirePhoneVerification === false;

      const [localResult, cloudLookup] = await Promise.all([
        Promise.resolve(db.searchShipment(trackingNumber, phone, qOrderId, qCustomerId)),
        fetchPublicTrackingFromFirestore(trackingNumber, phone, {
          allowOpenFallback,
          orderId: qOrderId,
        }),
      ]);

      const cloudResult = cloudLookup.found && cloudLookup.result?.shipment ? cloudLookup.result : null;
      const validLocal = localResult.success && localResult.shipment ? localResult : null;

      const buildCustomerTokenIfVerified = (winner: any): string | undefined => {
        const cleanPh = cleanPhoneNumber(
          String(phone || winner?.matchedCustomer?.phone || '')
        );
        if (!cleanPh || !phone) return undefined;
        return createCustomerScopeToken(getSessionSecret(), {
          phoneClean: cleanPh,
          customerId: winner?.matchedCustomer?.id,
          trackingNumber: winner?.shipment?.trackingNumber,
        });
      };

      if (cloudResult && validLocal) {
        const useCloud = isCandidateShipmentFresher(
          cloudResult.shipment!,
          validLocal.shipment!,
          true
        );
        const winner = useCloud ? cloudResult : validLocal;
        const customerToken = buildCustomerTokenIfVerified(winner);
        return res.json({
          ...winner,
          shipment: stripInternalCustomerFields(winner.shipment!),
          source: useCloud ? 'firestore' : 'server',
          ...(customerToken ? { customerToken } : {}),
        });
      }

      if (cloudResult) {
        const customerToken = buildCustomerTokenIfVerified(cloudResult);
        return res.json({
          ...cloudResult,
          shipment: stripInternalCustomerFields(cloudResult.shipment!),
          source: 'firestore',
          ...(customerToken ? { customerToken } : {}),
        });
      }

      if (validLocal) {
        const customerToken = buildCustomerTokenIfVerified(validLocal);
        return res.json({
          ...validLocal,
          shipment: stripInternalCustomerFields(validLocal.shipment!),
          source: 'server',
          ...(customerToken ? { customerToken } : {}),
        });
      }

      if (cloudLookup.statusCode === 403 && cloudLookup.result) {
        return res.status(403).json(cloudLookup.result);
      }
      if (localResult.statusCode === 403) {
        return res.status(403).json(localResult);
      }
      return res.json(localResult);
    } catch (err) {
      console.error('Error in POST /api/track:', err);
      return res.status(500).json({
        success: false,
        statusCode: 500,
        error: 'حدث خطأ مؤقت في الخادم أثناء البحث عن الشحنة. يرجى المحاولة مرة أخرى.',
      });
    }
  });

  // Public Customer Lookup by Phone (Unified Firestore + local seed, rate-limited, strictly sanitized)
  app.post('/api/track/by-phone', publicTrackRateLimit, async (req, res) => {
    try {
      const { phone, orderId, limit: rawLimit, offset: rawOffset, compact } = req.body || {};
      if (typeof phone !== 'string' || phone.trim().length < 4 || phone.length > 32) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          error: 'يرجى إدخال رقم هاتف صحيح للبحث عن شحناتك.',
        });
      }
      const qOrderId = (orderId || req.query.orderId) as string | undefined;

      const [localResult, cloudPhone] = await Promise.all([
        Promise.resolve(db.getCustomerScopedShipmentsByPhone(phone, qOrderId)),
        fetchPublicPhoneTrackingFromFirestore(phone),
      ]);

      if (localResult.statusCode === 403 && !cloudPhone.found) {
        return res.status(403).json(localResult);
      }

      const mergedMap = new Map<string, any>();
      const getOrderMergeKey = (s: any): string =>
        `${s.id}::${s.orderId || s.orders?.[0]?.orderId || s.customerOrderNumber || 'primary'}`;

      const localList = Array.isArray(localResult.shipments) ? localResult.shipments : [];
      for (const s of localList) {
        if (s?.id) mergedMap.set(getOrderMergeKey(s), stripInternalCustomerFields(s));
      }
      for (const cs of cloudPhone.shipments) {
        if (!cs?.id) continue;
        const mergeKey = getOrderMergeKey(cs);
        const prev = mergedMap.get(mergeKey);
        if (!prev || isCandidateShipmentFresher(cs, prev, true)) {
          mergedMap.set(mergeKey, stripInternalCustomerFields(cs));
        }
      }

      const allScopedShipments = deduplicateCustomerShipmentsByTracking(
        Array.from(mergedMap.values()),
        phone
      );
      if (allScopedShipments.length === 0 && localResult.statusCode !== 200) {
        return res.status(localResult.statusCode).json(localResult);
      }

      const stats = {
        total: allScopedShipments.length,
        current: allScopedShipments.filter((s) => s.status === 'current').length,
        delayed: allScopedShipments.filter((s) => s.status === 'delayed').length,
        completed: allScopedShipments.filter((s) => s.status === 'completed').length,
        pending: allScopedShipments.filter((s) => s.status === 'pending' || s.status === 'paused').length,
      };

      // Optional pagination & compact list projection (backward-compatible)
      const parsedLimit = rawLimit !== undefined ? Number(rawLimit) : NaN;
      const parsedOffset = rawOffset !== undefined ? Number(rawOffset) : 0;
      let sliced = allScopedShipments;
      let pagination:
        | { total: number; limit: number; offset: number; hasMore: boolean; nextOffset: number | null }
        | undefined;

      if (Number.isFinite(parsedLimit) && parsedLimit > 0) {
        const limit = Math.min(100, Math.max(1, Math.floor(parsedLimit)));
        const offset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? Math.floor(parsedOffset) : 0;
        sliced = allScopedShipments.slice(offset, offset + limit);
        const hasMore = offset + sliced.length < allScopedShipments.length;
        pagination = {
          total: allScopedShipments.length,
          limit,
          offset,
          hasMore,
          nextOffset: hasMore ? offset + sliced.length : null,
        };
      }

      const shipments = compact === true ? sliced.map((s) => projectShipmentForCustomerList(s)) : sliced;
      const cleanPh = cleanPhoneNumber(localResult.phone || phone);
      const customerRecord = cleanPh ? db.findCustomerByIdOrPhone(cleanPh) : undefined;
      const customerToken =
        cleanPh && (allScopedShipments.length > 0 || Boolean(customerRecord))
          ? createCustomerScopeToken(getSessionSecret(), {
              phoneClean: cleanPh,
              customerId: customerRecord?.id,
            })
          : undefined;

      return res.json({
        success: true,
        statusCode: 200,
        phone: localResult.phone || phone,
        shipments,
        stats,
        ...(pagination ? { pagination } : {}),
        ...(customerToken ? { customerToken } : {}),
      });
    } catch (err) {
      console.error('Error in POST /api/track/by-phone:', err);
      return res.status(500).json({
        success: false,
        statusCode: 500,
        error: 'حدث خطأ مؤقت في الخادم أثناء البحث برقم الهاتف. يرجى المحاولة مرة أخرى.',
      });
    }
  });

  // Direct Scoped Order Access (Enforces Customer & Order Ownership -> 403 on cross-customer access)
  app.get('/api/orders/:orderId', (req, res) => {
    try {
      const { orderId } = req.params;

      if (isAdminRequest(req)) {
        const all = db.getShipments();
        for (const s of all) {
          const orders = ensureConsolidatedOrders(s, db.getSettings());
          const ord = orders.find(
            (o) => o.orderId === orderId || o.id === orderId || o.orderNumber === orderId
          );
          if (ord) {
            return res.json({ success: true, shipment: s, order: ord });
          }
        }
        return res.status(404).json({ success: false, error: 'الطلب غير موجود' });
      }

      const phone = (req.query.phone || req.headers['x-customer-phone']) as string | undefined;
      const trackingNumber = (req.query.trackingNumber || req.query.tracking) as string | undefined;
      const customerId = req.query.customerId as string | undefined;

      const result = db.getScopedOrderAccess({
        orderId,
        phone,
        trackingNumber,
        customerId,
      });

      if (result.statusCode !== 200) {
        return res.status(result.statusCode).json(result);
      }
      return res.json(result);
    } catch (err) {
      console.error('Error in GET /api/orders/:orderId:', err);
      return res.status(500).json({
        success: false,
        error: 'حدث خطأ مؤقت في الخادم أثناء جلب بيانات الطلب.',
      });
    }
  });

  // Auto Transition Check & Advance (Admin-protected only)
  app.post('/api/shipments/auto-transition-check', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const updatedCount = db.autoEvaluateAllShipments(Date.now(), true);
    const shipments = db.getShipments();
    return res.json({ success: true, updatedCount, evaluatedCount: shipments.length, shipments });
  });

  app.get('/api/shipments/auto-transition-check', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const updatedCount = db.autoEvaluateAllShipments(Date.now(), true);
    const shipments = db.getShipments();
    return res.json({ success: true, updatedCount, evaluatedCount: shipments.length, shipments });
  });

  // ==========================================
  // Admin-Protected Shipment Management Routes
  // ==========================================

  app.get('/api/shipments', requireAdminAuth, (req, res) => {
    const shipments = db.getShipments();
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : NaN;
    const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    res.setHeader('X-Total-Count', String(shipments.length));
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const limit = Math.min(200, Math.max(1, Math.floor(rawLimit)));
      const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;
      const items = shipments.slice(offset, offset + limit);
      const hasMore = offset + items.length < shipments.length;
      const nextOffset = hasMore ? offset + items.length : null;
      res.setHeader('X-Has-More', String(hasMore));
      if (nextOffset !== null) res.setHeader('X-Next-Offset', String(nextOffset));
      if (req.query.format === 'envelope') {
        return res.json({ items, total: shipments.length, hasMore, nextOffset, limit, offset });
      }
      return res.json(items);
    }
    res.json(shipments);
  });

  app.get('/api/shipments/deleted-ids', requireAdminAuth, (_req, res) => {
    res.json({ success: true, deletedIds: db.getDeletedShipmentIds() });
  });

  app.get('/api/shipments/:id', requireAdminAuth, (req, res) => {
    const shipment = db.getShipmentById(req.params.id);
    if (!shipment) {
      return res.status(404).json({ error: 'الشحنة غير موجودة' });
    }
    res.json(shipment);
  });

  app.post('/api/shipments', requireAdminAuth, (req, res) => {
    const newShipment = req.body;
    if (!newShipment || !newShipment.trackingNumber) {
      return res.status(400).json({ error: 'بيانات الشحنة غير مكتملة' });
    }
    const saved = db.saveShipment(newShipment);
    res.status(201).json(saved);
  });

  app.put('/api/shipments/:id', requireAdminAuth, (req, res) => {
    const existing = db.getShipmentById(req.params.id);
    if (
      existing &&
      typeof req.body?.expectedVersion === 'number' &&
      !req.body?.forceOverwrite &&
      typeof existing.version === 'number' &&
      req.body.expectedVersion !== existing.version
    ) {
      return res.status(409).json({
        success: false,
        conflict: true,
        serverVersion: existing.version,
        error: 'تعارض إصدار على الخادم: تم تعديل الشحنة من جهاز أو جلسة أخرى. يرجى تحديث البيانات أولاً.',
      });
    }
    const updated = db.updateShipment(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'الشحنة غير موجودة للتحديث' });
    }
    res.json(updated);
  });

  app.delete('/api/shipments/:id', requireAdminAuth, (req, res) => {
    const deleted = db.deleteShipment(req.params.id);
    res.json({ success: deleted });
  });

  // Mode 1 — Centralized Bulk Master Stage Update for Consolidated Shipments
  app.post('/api/shipments/:id/advance-master', requireAdminAuth, async (req, res) => {
    const { id } = req.params;
    const {
      mode,
      targetOrderId,
      targetCustomerId,
      targetStageNumber,
      adminName,
      markAsDelivered,
      targetStatus,
      customNotes,
      silent,
      force,
    } = req.body || {};

    if (mode === 'individual' || targetOrderId || targetCustomerId) {
      return res.status(400).json({
        success: false,
        error: 'لا يمكن تحويل التحديث الجماعي إلى فردي تلقائياً؛ استخدم مسار التحديث الفردي المخصص',
      });
    }

    if (typeof targetStageNumber !== 'number' || !Number.isInteger(targetStageNumber) || targetStageNumber < 1 || targetStageNumber > 8) {
      return res.status(400).json({ success: false, error: 'رقم المرحلة المستهدفة غير صالح (يجب أن يكون من 1 إلى 8)' });
    }

    const existingBeforeBulk = db.getShipmentById(id);
    if (
      existingBeforeBulk &&
      typeof req.body?.expectedVersion === 'number' &&
      !force &&
      typeof existingBeforeBulk.version === 'number' &&
      req.body.expectedVersion !== existingBeforeBulk.version
    ) {
      return res.status(409).json({
        success: false,
        conflict: true,
        serverVersion: existingBeforeBulk.version,
        error: 'تعارض إصدار على الخادم: تم تحديث الشحنة من جلسة أخرى. يرجى تحديث البيانات والمحاولة مرة أخرى.',
      });
    }

    const result = await db.advanceConsolidatedMasterStage(id, {
      mode: 'bulk',
      targetStageNumber,
      adminName: adminName || 'مدير النظام',
      markAsDelivered,
      targetStatus,
      customNotes,
      silent,
      force,
    });

    if (!result.success) {
      return res.status(result.error?.includes('فردي') ? 400 : 404).json(result);
    }
    res.json(result);
  });

  // Mode 2 — Strict Single-Order Exceptional Override inside Consolidated Shipment
  app.post('/api/shipments/:id/orders/:orderId/update-individual', requireAdminAuth, async (req, res) => {
    const { id, orderId } = req.params;
    const {
      mode,
      targetCustomerId,
      targetOrderIds,
      targetCustomerIds,
      targetStageNumber,
      adminName,
      markAsDelivered,
      targetStatus,
      customNote,
      customNotes,
      silent,
      expectedVersion,
    } = req.body || {};

    if (mode === 'bulk' || (mode !== undefined && mode !== 'individual')) {
      return res.status(400).json({
        success: false,
        error: 'مسار التحديث الفردي يقبل mode=individual فقط ولا يسمح بالتحديث الجماعي',
      });
    }

    if (Array.isArray(targetOrderIds) || Array.isArray(targetCustomerIds)) {
      return res.status(400).json({
        success: false,
        error: 'التحديث الفردي مخصص لطلب عميل واحد فقط في كل عملية',
      });
    }

    if (typeof targetStageNumber !== 'number' || !Number.isInteger(targetStageNumber) || targetStageNumber < 1 || targetStageNumber > 8) {
      return res.status(400).json({
        success: false,
        error: 'رقم المرحلة المستهدفة مطلوب (رقم صحيح بين 1 و 8)',
      });
    }

    const existingBeforeInd = db.getShipmentById(id);
    if (
      existingBeforeInd &&
      typeof expectedVersion === 'number' &&
      typeof existingBeforeInd.version === 'number' &&
      expectedVersion !== existingBeforeInd.version
    ) {
      return res.status(409).json({
        success: false,
        conflict: true,
        serverVersion: existingBeforeInd.version,
        error: 'تعارض إصدار على الخادم: تم تحديث الشحنة من جلسة أخرى. يرجى تحديث البيانات والمحاولة مرة أخرى.',
      });
    }

    const result = await db.updateIndividualOrderInShipment(id, orderId, {
      mode: 'individual',
      targetOrderId: orderId,
      targetCustomerId,
      targetStageNumber,
      adminName: adminName || 'مدير النظام',
      markAsDelivered,
      targetStatus,
      customNote: typeof customNote === 'string' ? customNote : customNotes,
      silent: Boolean(silent),
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json(result);
    }
    res.json(result);
  });

  // Retry Failed Notifications for a Consolidated Shipment
  app.post('/api/shipments/:id/notifications/retry', requireAdminAuth, async (req, res) => {
    const { id } = req.params;
    const { adminName } = req.body || {};
    const result = await db.retryFailedNotifications(id, adminName || 'مدير النظام');
    res.json(result);
  });

  // Consolidated Shipment Live Metrics, Countdown & Audit Summary
  app.get('/api/shipments/:id/consolidated-metrics', requireAdminAuth, (req, res) => {
    const metrics = db.getConsolidatedMetrics(req.params.id);
    if (!metrics) {
      return res.status(404).json({ success: false, error: 'الشحنة غير موجودة' });
    }
    res.json({ success: true, metrics });
  });

  // Customer-Scoped & Admin Expedite Shipment Route
  app.post('/api/shipments/:id/expedite', (req, res) => {
    const { id } = req.params;
    const shipment = db.getShipmentById(id);
    if (!shipment) {
      return res.status(404).json({ success: false, error: 'الشحنة غير موجودة' });
    }

    const admin = isAdminRequest(req);
    const { reason, phone, orderId } = req.body || {};
    const requestPhone = (phone || req.headers['x-customer-phone']) as string | undefined;

    const primaryMatch = requestPhone ? isPhoneMatching(shipment.phone, requestPhone) : false;
    const subMatch = requestPhone
      ? shipment.additionalCustomers?.find((c) => isPhoneMatching(c.phone, requestPhone))
      : undefined;

    if (!admin && !primaryMatch && !subMatch) {
      return res.status(403).json({
        success: false,
        error: 'غير مصرح لك بتقديم طلب استعجال لشحنة لا ترتبط برقم هاتفك.',
      });
    }

    const nowIso = new Date().toISOString();
    const expediteReasonText =
      typeof reason === 'string' && reason.trim() ? reason.trim() : 'طلب استعجال الشحنة';

    const updated = db.updateShipment(shipment.id, {
      isExpedited: true,
      expeditedAt: nowIso,
      expediteReason: expediteReasonText,
      updatedAt: nowIso,
    });

    if (!updated) {
      return res.status(404).json({ success: false, error: 'تعذر تحديث الشحنة' });
    }

    const matchedOrderList = ensureConsolidatedOrders(updated, db.getSettings());
    const matchedOrder =
      matchedOrderList.find(
        (o) =>
          (orderId && (o.orderId === orderId || o.orderNumber === orderId)) ||
          (subMatch && (o.customerId === subMatch.id || isPhoneMatching(o.customerPhone, subMatch.phone))) ||
          (primaryMatch && o.isPrimary)
      ) || matchedOrderList[0];

    const targetCustomerId = subMatch?.id || updated.customerId || matchedOrder?.customerId;
    const targetCustomerPhone = subMatch?.phone || (primaryMatch ? updated.phone : requestPhone);
    const targetName = subMatch?.name || updated.customerName;
    const targetOrderNumber =
      subMatch?.customerOrderNumber ||
      matchedOrder?.orderNumber ||
      updated.customerOrderNumber ||
      updated.orderNumber ||
      updated.trackingNumber;

    if (admin || primaryMatch || subMatch) {
      db.addEvent(updated.id, {
        id: `evt-expedite-${Date.now()}`,
        shipmentId: updated.id,
        type: 'expedited',
        title: '⚡ تم استلام طلب استعجال الطرد',
        description: `تم رفع أولوية المعالجة للطلب رقم ${targetOrderNumber}: ${expediteReasonText}`,
        stage: updated.currentStage,
        createdAt: nowIso,
        createdBy: targetName || 'العميل',
        targetCustomerId,
        targetCustomerPhone,
        orderId: matchedOrder?.orderId,
      });

      if (!updated.silentNotifications && db.getSettings()?.notificationsEnabled !== false) {
        db.addNotification({
          id: `notif-expedite-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          shipmentId: updated.id,
          trackingNumber: updated.trackingNumber,
          title: `⚡ تأكيد استلام طلب الاستعجال - طلب #${targetOrderNumber}`,
          message: `مرحباً ${targetName || 'عميلنا العزيز'}، تم تسجيل طلب استعجال لطلبك رقم ${targetOrderNumber} ورفعه لفريق العمليات.`,
          type: 'expedited',
          isRead: false,
          createdAt: nowIso,
          targetCustomerId,
          targetCustomerPhone,
          orderId: matchedOrder?.orderId,
          orderNumber: targetOrderNumber,
          notificationKey: `expedite:${updated.id}:${targetCustomerId || targetCustomerPhone}:${nowIso.slice(0, 16)}`,
          deliveryStatus: 'sent',
          sentAt: nowIso,
        });
      }
    }

    return res.json({
      success: true,
      shipment: admin
        ? updated
        : sanitizeShipmentForCustomer(updated, subMatch || null, matchedOrder || null),
    });
  });

  app.post('/api/shipments/sync', requireAdminAuth, (req, res) => {
    const { shipments } = req.body;
    if (Array.isArray(shipments)) {
      const synced = db.syncShipments(shipments);
      return res.json({ success: true, count: synced.length, shipments: synced });
    }
    res.json({ success: false, error: 'قائمة الشحنات غير صالحة' });
  });

  // Events routes
  app.get('/api/events/:shipmentId', (req, res) => {
    const events = db.getEvents(req.params.shipmentId);
    if (isAdminRequest(req)) {
      return res.json(events);
    }
    const phone = (req.query.phone || req.headers['x-customer-phone']) as string | undefined;
    const customerId = req.query.customerId as string | undefined;
    const orderId = req.query.orderId as string | undefined;
    const filtered = events.filter((e) => {
      if (e.orderId && (!orderId || e.orderId !== orderId)) return false;
      if (e.targetCustomerId && (!customerId || e.targetCustomerId !== customerId)) return false;
      if (e.targetCustomerPhone && (!phone || !isPhoneMatching(e.targetCustomerPhone, phone))) return false;
      return true;
    });
    res.json(filtered);
  });

  app.post('/api/events', requireAdminAuth, (req, res) => {
    const { shipmentId, event } = req.body;
    if (!shipmentId || !event) {
      return res.status(400).json({ error: 'بيانات الحدث غير مكتملة' });
    }
    if (isPrivacyLeakingAlert(event)) {
      return res.status(403).json({ error: 'تم حظر حفظ الأحداث التي تكشف أسماء أو خصوصية العملاء' });
    }
    const events = db.addEvent(shipmentId, event);
    res.status(201).json(events);
  });

  // Notifications routes (Strictly scoped for customer requests; full view for Admin)
  app.get('/api/notifications', (req, res) => {
    const shipmentId = req.query.shipmentId as string | undefined;
    if (isAdminRequest(req)) {
      const notifs = db.getNotifications(shipmentId);
      return res.json(notifs);
    }

    if (db.getSettings()?.notificationsEnabled === false) {
      return res.json([]);
    }

    const phone = (req.query.phone || req.headers['x-customer-phone']) as string | undefined;
    const orderId = req.query.orderId as string | undefined;
    const customerId = req.query.customerId as string | undefined;

    if (!phone && !orderId && !customerId && !shipmentId) {
      // Unauthenticated visitor without scope receives ONLY safe global broadcasts
      const globals = filterNotificationsForCustomer(db.getNotifications(), {});
      return res.json(globals);
    }

    const allShipments = db.getShipments();
    const allowedShipmentIds = new Set<string>();
    if (phone) {
      for (const s of allShipments) {
        if (isPhoneMatching(s.phone, phone) || s.additionalCustomers?.some((c) => isPhoneMatching(c.phone, phone))) {
          allowedShipmentIds.add(s.id);
        }
      }
    }
    if (shipmentId) allowedShipmentIds.add(shipmentId);

    const rawList = db.getNotifications(shipmentId);
    const scoped = filterNotificationsForCustomer(rawList, {
      shipmentId,
      allowedShipmentIds: allowedShipmentIds.size > 0 ? allowedShipmentIds : undefined,
      customerId,
      orderId,
      phone,
    });
    res.json(scoped);
  });

  app.post('/api/notifications', requireAdminAuth, (req, res) => {
    const notif = req.body;
    if (!notif) return res.status(400).json({ error: 'بيانات الإشعار مطلوبة' });
    if (isForbiddenDelayNotification(notif)) {
      return res.status(403).json({ error: 'تم حظر إرسال إشعارات التأخير من النظام منعاً باتاً' });
    }
    if (isPrivacyLeakingAlert(notif)) {
      return res.status(403).json({ error: 'تم حظر الإشعار لحماية خصوصية وأسماء العملاء' });
    }
    if (db.getSettings()?.notificationsEnabled === false) {
      return res.status(403).json({ error: 'الإشعارات العامة متوقفة صامتاً حالياً' });
    }
    const saved = db.addNotification(notif);
    res.status(201).json(saved);
  });

  app.delete('/api/notifications/:id', requireAdminAuth, (req, res) => {
    const deleted = db.deleteNotification(req.params.id);
    res.json({ success: true, deleted });
  });

  app.delete('/api/notifications', requireAdminAuth, (req, res) => {
    const mode = req.query.mode === 'privacy' ? 'privacy' : 'all';
    const shipmentId = req.query.shipmentId as string | undefined;
    const deletedCount = db.deleteNotificationsBulk(mode, shipmentId);
    res.json({ success: true, deletedCount });
  });

  // Settings routes
  app.get('/api/settings', (_req, res) => {
    const settings = db.getSettings();
    res.setHeader('Cache-Control', 'private, max-age=30');
    res.json(settings);
  });

  app.put('/api/settings', requireAdminAuth, (req, res) => {
    const payload = { ...(req.body || {}) };
    if (payload.logoUrl !== undefined) {
      const logoCheck = sanitizeLogoUrl(payload.logoUrl);
      if (!logoCheck.ok) {
        return res.status(400).json({ success: false, error: logoCheck.error });
      }
      payload.logoUrl = logoCheck.value;
    }
    const updated = db.updateSettings(payload);
    res.json(updated);
  });

  // ==========================================
  // Customers Directory API Routes (Admin Only)
  // ==========================================

  app.get('/api/customers', requireAdminAuth, (req, res) => {
    const search = req.query.search as string | undefined;
    const customers = db.getCustomers(search);
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : NaN;
    const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
    res.setHeader('X-Total-Count', String(customers.length));
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const limit = Math.min(200, Math.max(1, Math.floor(rawLimit)));
      const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;
      const items = customers.slice(offset, offset + limit);
      const hasMore = offset + items.length < customers.length;
      const nextOffset = hasMore ? offset + items.length : null;
      res.setHeader('X-Has-More', String(hasMore));
      if (nextOffset !== null) res.setHeader('X-Next-Offset', String(nextOffset));
      if (req.query.format === 'envelope') {
        return res.json({ items, total: customers.length, hasMore, nextOffset, limit, offset });
      }
      return res.json(items);
    }
    res.json(customers);
  });

  app.get('/api/customers/:id', requireAdminAuth, (req, res) => {
    const customer = db.getCustomerById(req.params.id);
    if (!customer) {
      return res.status(404).json({ error: 'العميل غير موجود' });
    }

    const allShipments = db.getShipments();
    const shipments = allShipments.filter(
      (s) =>
        s.customerId === customer.id ||
        s.phone === customer.phone ||
        (s.additionalCustomers && s.additionalCustomers.some((c) => c.id === customer.id || c.phone === customer.phone))
    );

    res.json({
      customer,
      shipments,
    });
  });

  app.post('/api/customers', requireAdminAuth, (req, res) => {
    const customer = req.body;
    if (!customer || !customer.phone) {
      return res.status(400).json({ error: 'رقم هاتف العميل مطلوب' });
    }
    const saved = db.saveCustomer(customer);
    res.status(201).json(saved);
  });

  app.delete('/api/customers/:id', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const deleted = db.deleteCustomer(id);
    res.json({ success: deleted });
  });

  // ==========================================
  // Delivery Agents API Routes
  // ==========================================

  app.get('/api/agents', (_req, res) => {
    const agents = db.getAgents();
    res.json(agents);
  });

  app.post('/api/agents', requireAdminAuth, (req, res) => {
    const agent = req.body;
    if (!agent || !agent.name) {
      return res.status(400).json({ error: 'اسم المندوب مطلوب' });
    }
    const saved = db.saveAgent(agent);
    res.status(201).json(saved);
  });

  // ==========================================
  // Audit Logs API Routes (Admin Only)
  // ==========================================

  app.get('/api/audit-logs', requireAdminAuth, (req, res) => {
    const targetId = req.query.targetId as string | undefined;
    const logs = db.getAuditLogs();
    if (targetId) {
      return res.json(logs.filter((l) => l.targetId === targetId));
    }
    res.json(logs);
  });

  app.post('/api/audit-logs', requireAdminAuth, (req, res) => {
    const { action, targetType, targetId, performedBy, details } = req.body || {};
    if (!action || !targetId) {
      return res.status(400).json({ success: false, error: 'بيانات سجل التدقيق غير مكتملة' });
    }
    const safeTargetType =
      targetType === 'customer' || targetType === 'settings' ? targetType : 'shipment';
    const created = db.addAuditLog(
      String(action).slice(0, 100),
      safeTargetType,
      String(targetId).slice(0, 128),
      String(performedBy || 'مدير النظام').slice(0, 100),
      String(details || '').slice(0, 1000)
    );
    res.status(201).json(created);
  });

  // ==========================================
  // TOP POINTS Loyalty Engine API Routes (Admin OR Verified Customer Scope)
  // ==========================================

  app.get('/api/loyalty/ledger', async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { customerId, phone } = req.query;
    const target = (customerId as string) || (phone as string);

    const adminCheck = await isAdminOrFirebaseAdmin(req);
    if (adminCheck.isAdmin) {
      return res.json(db.getPointsLedger(target));
    }

    const scope = extractVerifiedCustomerScope(req);
    if (!scope) {
      return res.status(401).json({
        success: false,
        error: 'غير مصرح لك. يرجى التحقق من رقم هاتفك أولاً لعرض سجل النقاط.',
      });
    }
    if (target && !db.doesCustomerMatchTarget(scope, target)) {
      return res.status(403).json({
        success: false,
        error: 'غير مصرح لك بالوصول إلى سجل نقاط عميل آخر.',
      });
    }

    const ledger = db.getPointsLedger(scope.phoneClean);
    res.json(ledger);
  });

  app.post('/api/loyalty/ledger', requireAdminAuth, (req, res) => {
    const entry = req.body;
    if (!entry || !entry.customerId || !entry.points) {
      return res.status(400).json({ error: 'بيانات حركة النقاط غير مكتملة' });
    }
    const saved = db.addPointsLedgerEntry({
      ...entry,
      id: entry.id || `ledger-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: entry.createdAt || new Date().toISOString(),
    });
    res.status(201).json(saved);
  });

  app.put('/api/loyalty/ledger/:id/cancel', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const { reason, adminUser } = req.body;
    const success = db.cancelPointsLedgerEntry(id, reason || 'إلغاء إداري', adminUser || 'مدير النظام');
    if (success) {
      res.json({ success: true, message: 'تم إلغاء حركة النقاط بنجاح' });
    } else {
      res.status(404).json({ error: 'حركة النقاط غير موجودة أو تم إلغاؤها سابقاً' });
    }
  });

  app.get('/api/loyalty/rewards', (_req, res) => {
    const rewards = db.getRewards();
    res.json(rewards);
  });

  app.post('/api/loyalty/rewards', requireAdminAuth, (req, res) => {
    const reward = req.body;
    if (!reward || !reward.title || !reward.pointsCost) {
      return res.status(400).json({ error: 'بيانات المكافأة غير مكتملة' });
    }
    const saved = db.saveReward({
      ...reward,
      id: reward.id || `rew-${Date.now()}`,
      createdAt: reward.createdAt || new Date().toISOString(),
    });
    res.status(201).json(saved);
  });

  app.delete('/api/loyalty/rewards/:id', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const deleted = db.deleteReward(id);
    if (deleted) {
      res.json({ success: true, message: 'تم حذف المكافأة بنجاح' });
    } else {
      res.status(404).json({ error: 'المكافأة غير موجودة' });
    }
  });

  app.get('/api/loyalty/redemptions', async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { customerId, phone } = req.query;
    const target = (customerId as string) || (phone as string);

    const adminCheck = await isAdminOrFirebaseAdmin(req);
    if (adminCheck.isAdmin) {
      return res.json(db.getRedemptions(target));
    }

    const scope = extractVerifiedCustomerScope(req);
    if (!scope) {
      return res.status(401).json({
        success: false,
        error: 'غير مصرح لك. يرجى التحقق من رقم هاتفك أولاً لعرض سجل الاستبدال.',
      });
    }
    if (target && !db.doesCustomerMatchTarget(scope, target)) {
      return res.status(403).json({
        success: false,
        error: 'غير مصرح لك بعرض عمليات استبدال عميل آخر.',
      });
    }

    const redemptions = db.getRedemptions(scope.phoneClean);
    res.json(redemptions);
  });

  app.post('/api/loyalty/redemptions', loyaltyWriteRateLimit, async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { rewardId, customerId, customerPhone } = req.body || {};
    if (!rewardId || typeof rewardId !== 'string') {
      return res.status(400).json({ error: 'معرف المكافأة مطلوب' });
    }

    const adminCheck = await isAdminOrFirebaseAdmin(req);
    if (adminCheck.isAdmin) {
      const target = String(customerId || customerPhone || '');
      if (!target) {
        return res.status(400).json({ error: 'بيانات العميل مطلوبة لإتمام الاستبدال' });
      }
      const result = db.redeemRewardAtomic({
        customerIdOrPhone: target,
        rewardId,
        requestedByAdmin: true,
      });
      if (!result.success) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.status(201).json(result.redemption);
    }

    const scope = extractVerifiedCustomerScope(req);
    if (!scope) {
      return res.status(401).json({
        success: false,
        error: 'غير مصرح لك. يرجى التحقق من رقم هاتفك أولاً لاستبدال المكافأة.',
      });
    }

    const targetInput = String(customerId || customerPhone || '');
    if (targetInput && !db.doesCustomerMatchTarget(scope, targetInput)) {
      return res.status(403).json({
        success: false,
        error: 'غير مصرح لك باستبدال نقاط عميل آخر.',
      });
    }

    const result = db.redeemRewardAtomic({
      customerIdOrPhone: scope.phoneClean || scope.customerId || '',
      rewardId,
      requestedByAdmin: false,
    });
    if (!result.success) {
      return res.status(result.statusCode).json({ error: result.error });
    }
    return res.status(201).json(result.redemption);
  });

  app.get('/api/loyalty/referrals', async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { code, phone } = req.query;
    const target = (code as string) || (phone as string);

    const adminCheck = await isAdminOrFirebaseAdmin(req);
    if (adminCheck.isAdmin) {
      return res.json(db.getReferrals(target));
    }

    const scope = extractVerifiedCustomerScope(req);
    if (!scope) {
      return res.status(401).json({
        success: false,
        error: 'غير مصرح لك. يرجى التحقق من رقم هاتفك أولاً لعرض الإحالات.',
      });
    }

    const callerCust = db.findCustomerByIdOrPhone(scope.phoneClean);
    if (target) {
      const cleanTargetCode = String(target).trim().toUpperCase();
      const matchesCode = Boolean(
        callerCust?.referralCode && callerCust.referralCode.trim().toUpperCase() === cleanTargetCode
      );
      if (!matchesCode && !db.doesCustomerMatchTarget(scope, target)) {
        return res.status(403).json({
          success: false,
          error: 'غير مصرح لك بعرض إحالات عميل آخر.',
        });
      }
    }

    const referrals = db.getReferrals(callerCust?.referralCode || scope.phoneClean);
    res.json(referrals);
  });

  app.post('/api/loyalty/referrals', loyaltyWriteRateLimit, async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { referrerCode, referredPhone, referredName } = req.body || {};
    if (!referrerCode || !referredPhone || typeof referrerCode !== 'string' || typeof referredPhone !== 'string') {
      return res.status(400).json({ error: 'بيانات الإحالة غير مكتملة' });
    }

    const adminCheck = await isAdminOrFirebaseAdmin(req);
    const scope = adminCheck.isAdmin ? null : extractVerifiedCustomerScope(req);
    if (!adminCheck.isAdmin && !scope) {
      return res.status(401).json({
        success: false,
        error: 'غير مصرح لك. يرجى التحقق من رقم هاتفك أولاً لتسجيل الإحالة.',
      });
    }

    const cleanReferredPhone = cleanPhoneNumber(referredPhone);
    if (!cleanReferredPhone || cleanReferredPhone.length < 6) {
      return res.status(400).json({ error: 'رقم هاتف الصديق المدعو غير صالح' });
    }

    const cleanRefCode = referrerCode.trim().toUpperCase();
    const customers = db.getCustomers();
    const referrer = customers.find((c) => {
      const code = (c.referralCode || '').trim().toUpperCase();
      if (code && code === cleanRefCode) return true;
      const phoneClean = cleanPhoneNumber(c.phone);
      return Boolean(
        phoneClean &&
          (cleanRefCode.includes(phoneClean) || cleanRefCode.endsWith(phoneClean.slice(-4)))
      );
    });

    if (!referrer) {
      return res.status(404).json({ error: 'كود الإحالة غير صالح أو غير موجود' });
    }

    if (isPhoneMatching(referrer.phone, cleanReferredPhone)) {
      return res.status(400).json({ error: 'لا يمكن إحالة نفسك' });
    }

    if (!adminCheck.isAdmin && scope) {
      const callerIsReferrer = isPhoneMatching(referrer.phone, scope.phoneClean);
      const callerIsReferred = isPhoneMatching(cleanReferredPhone, scope.phoneClean);
      if (!callerIsReferrer && !callerIsReferred) {
        return res.status(403).json({
          error: 'غير مصرح لك بتسجيل إحالة لا تخص رقم هاتفك.',
        });
      }
    }

    const existing = db.getReferrals();
    const alreadyReferred = existing.some((r) => isPhoneMatching(r.referredPhone, cleanReferredPhone));
    if (alreadyReferred) {
      return res.status(409).json({ error: 'تم تسجيل إحالة هذا الرقم مسبقاً' });
    }

    const saved = db.saveReferral({
      id: `ref-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      referrerCustomerId: referrer.id,
      referrerPhone: referrer.phone,
      referrerName: referrer.name,
      referrerCode: cleanRefCode,
      referredPhone,
      referredName: typeof referredName === 'string' && referredName.trim() ? referredName.trim().slice(0, 64) : 'صديق مدعو',
      status: 'registered',
      createdAt: new Date().toISOString(),
    });
    res.status(201).json(saved);
  });

  app.get('/api/loyalty/settings', (_req, res) => {
    const settings = db.getLoyaltySettings();
    res.json(settings);
  });

  app.put('/api/loyalty/settings', requireAdminAuth, (req, res) => {
    const settings = req.body;
    const updated = db.updateLoyaltySettings(settings);
    res.json(updated);
  });

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled Express API error:', err);
    if (!res.headersSent) {
      res.status(err?.status || 500).json({
        success: false,
        error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة مرة أخرى.',
      });
    }
  });

  return app;
}

const app = createApp(serverDb);

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Start periodic background auto-transition evaluator (every 20s)
  setInterval(() => {
    try {
      serverDb.autoEvaluateAllShipments(Date.now(), true);
    } catch (e) {
      console.error('Background auto-evaluate error:', e);
    }
  }, 20000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Darp Server running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VITEST && !process.env.VERCEL && !process.env.VERCEL_ENV) {
  start();
}

export default app;
