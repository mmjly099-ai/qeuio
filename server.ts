import express from 'express';
import crypto from 'crypto';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { serverDb, ServerDatabase, isPhoneMatching } from './server/db';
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

const PORT = 3000;
const SESSION_SECRET =
  process.env.DARP_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AppInstance {
  app: express.Express;
  db: ServerDatabase;
  issueAdminToken: () => string;
}

function signAdminToken(payload: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 24);
}

function createSignedAdminToken(): string {
  const payload = `ts-${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;
  const sig = signAdminToken(payload);
  return `${payload}.${sig}`;
}

function isValidSignedAdminToken(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expected = signAdminToken(payload);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

// Sliding-window in-memory rate limiter for public tracking lookup endpoints
const trackingRateBuckets = new Map<string, number[]>();

export function resetTrackingRateLimiter(): void {
  trackingRateBuckets.clear();
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function createTrackingRateLimiter(options?: { windowMs?: number; maxRequests?: number }) {
  const windowMs = options?.windowMs ?? 60_000;
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const maxRequests =
      options?.maxRequests ??
      Math.max(5, Number(process.env.TRACK_RATE_LIMIT_MAX || 45));
    const ip = getClientIp(req);
    const now = Date.now();
    const prev = trackingRateBuckets.get(ip) || [];
    const recent = prev.filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        statusCode: 429,
        retryAfterSec,
        error: `تم تجاوز الحد المسموح لمحاولات البحث المتكررة. يرجى الانتظار ${retryAfterSec} ثانية ثم المحاولة مجدداً.`,
      });
    }
    recent.push(now);
    trackingRateBuckets.set(ip, recent);
    if (trackingRateBuckets.size > 2000) {
      for (const [k, list] of trackingRateBuckets.entries()) {
        if (list.length === 0 || now - list[list.length - 1] >= windowMs) {
          trackingRateBuckets.delete(k);
        }
      }
    }
    next();
  };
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

  const activeSessions = new Set<string>();

  const extractBearerToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return null;
  };

  const isAdminRequest = (req: express.Request): boolean => {
    if (req.headers['x-role'] === 'customer' || req.headers['x-customer-phone']) {
      return false;
    }
    const token = extractBearerToken(req);
    if (!token) return false;
    return activeSessions.has(token) || isValidSignedAdminToken(token);
  };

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
    if (isAdminRequest(req)) {
      return next();
    }
    const decoded = await verifyFirebaseAdminBearer(req);
    if (decoded) {
      return next();
    }
    return res.status(403).json({
      success: false,
      error: 'غير مصرح لك بتنفيذ هذا الإجراء. هذه الصلاحية مخصصة حصراً لمدير النظام.',
    });
  };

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

  // AI Assistant Chat Route
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { message, history, currentShipment, settings } = req.body;

      if (!message || typeof message !== 'string') {
        return res.status(400).json({ error: 'نص الرسالة مطلوب' });
      }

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
   - هاتف الدعم المباشر: ${settings?.supportPhone || '784960100'}
   - مسؤول الشحن والتخليص الجمركي: ${settings?.shippingOfficerNumber || '775210943'}

${
  currentShipment
    ? `3. بيانات الشحنة الحالية المعروضة أمام العميل (استند إليها إذا سأل عن شحنته):
   - رقم التتبع: ${currentShipment.trackingNumber}
   - المستلم: ${currentShipment.customerName || currentShipment.recipientName || ''} (${currentShipment.phone || currentShipment.recipientPhone || ''})
   - الوجهة: ${currentShipment.destination || currentShipment.destinationCity || ''}
   - الموقع الحالي: ${currentShipment.currentLocation}
   - الحالة اللوجستية: ${currentShipment.status}
   - المرحلة الحالية: ${currentShipment.currentStage || ''}
   - موعد الوصول المتوقع: ${currentShipment.estimatedDelivery || currentShipment.estimatedDeliveryDate || ''}`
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
              if (item && item.text && (item.role === 'user' || item.role === 'model')) {
                contents.push({
                  role: item.role,
                  parts: [{ text: item.text }],
                });
              }
            }
          }

          contents.push({
            role: 'user',
            parts: [{ text: message }],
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
        fallbackReply = `📞 **قنوات الدعم والتواصل المباشر مع Darp:**\n\n* 💬 **واتساب خدمة العملاء:** [${settings?.whatsappNumber || '784960100'}](https://wa.me/967${settings?.whatsappNumber || '784960100'})\n* 📱 **هاتف الدعم المباشر:** ${settings?.supportPhone || '784960100'}\n* 📦 **مسؤول الشحن والتخليص الجمركي:** ${settings?.shippingOfficerNumber || '775210943'}\n\nنحن بخدمتك دائماً للرد على أي استفسار وحل أي إشكالية فوراً!`;
      } else if (msg.includes('شين') || msg.includes('shein') || msg.includes('تيمو') || msg.includes('temu') || msg.includes('علي') || msg.includes('aliexpress')) {
        fallbackReply = `🛍️ **الشحن من المتاجر العالمية (SHEIN / Temu / AliExpress):**\n\n* نوفر خدمة تجميع المشتريات من كافة المتاجر الصينية والعالمية في مستودعنا المركزي بشنتشن.\n* فحص جودة التغليف وإعادة التعبئة لتقليل الحجم والوزن لتوفير تكاليف الشحن.\n* إصدار بوليصة تتبع موحدة من نوع **Darp** تمكنك من متابعة مسار طلبك خطوة بخطوة حتى باب منزلك في اليمن.`;
      } else if (msg.includes('تأخير') || msg.includes('تأخرت') || msg.includes('مشكلة') || msg.includes('ضياع') || msg.includes('تلف')) {
        fallbackReply = `🤝 **ضمانات الشحن وحالات التأخير:**\n\n* شحناتك مؤمنة ومحمية بالكامل تحت إشراف فريق Darp اللوجستي.\n* في حال حدوث أي تأخير ناتج عن فترات الأعياد، مواسم التخفيضات الكبرى، أو التدقيق الجمركي الموسع، يقوم فريقنا بمتابعة الشحنة يومياً وتزويدك بتقرير محدث.\n* يمكنك التواصل مع مسؤول الشحن مباشرة عبر الرقم **${settings?.shippingOfficerNumber || '775210943'}** لمتابعة استثنائية لشحنتك.`;
      } else if (currentShipment) {
        fallbackReply = `📦 **تفاصيل ومسار شحنتك الحالية (${currentShipment.trackingNumber}):**\n\n* **المستلم:** ${currentShipment.customerName || currentShipment.recipientName || ''}\n* **المحطة الحالية:** **${currentShipment.currentLocation}**\n* **الحالة:** ${currentShipment.status}\n* **وجهة الوصول:** ${currentShipment.destination || currentShipment.destinationCity || ''}\n* **موعد الوصول المتوقع:** ${currentShipment.estimatedDelivery || currentShipment.estimatedDeliveryDate || ''}\n\nشحنتك مسجلة وتتحرك وفق الخطة اللوجستية المعتمدة، وسنخطرك بكل جديد!`;
      } else {
        fallbackReply = `مرحباً بك! أنا **مساعد Darp اللوجستي الذكي** 🤖✨\n\nأنا جاهز للإجابة على **أي استفسار** لديك، مثل:\n1. 🔍 **تتبع شحنتك:** اكتب رقم التتبع ورقم هاتفك لأعرض لك موقع الشحنة الحالي بالتفصيل.\n2. ✈️ **مواعيد الشحن:** الفرق بين الشحن الجوي السريع والبحري الاقتصادي.\n3. 🛡️ **إجراءات الجمارك:** مراحل الفحص والتخليص ومواعيد الإفراج.\n4. 📦 **التجميع والتوصيل:** كيفية تجميع طلبات SHEIN و Temu والشحن لليمن.\n5. 📞 **الدعم المباشر:** التواصل مع مسؤولي خدمة العملاء والشحن.\n\nتفضل بطرح أي سؤال وسأجيبك فوراً وبكل سرور!`;
      }

      return res.json({ reply: fallbackReply });
    } catch (error: any) {
      console.error('AI Assistant Error:', error);
      res.status(500).json({
        error: 'حدث خطأ أثناء معالجة الطلب الذكي',
        details: error?.message,
      });
    }
  });

  // Admin Login
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'البريد الإلكتروني وكلمة المرور مطلوبة' });
    }

    const cleanEmail = String(email).toLowerCase().trim();
    const isOwnerEmail = cleanEmail === 'mmjly099@gmail.com';
    const isValidPass = password === 'masnaamasnaa';

    if (isOwnerEmail && isValidPass) {
      const token = createSignedAdminToken();
      activeSessions.add(token);
      return res.json({
        success: true,
        token,
        user: {
          id: 'admin-01',
          email: 'mmjly099@gmail.com',
          name: 'مالك ومدير Darp',
          role: 'admin',
        },
      });
    }

    return res.status(401).json({
      error: 'الدخول للوحة الإدارة مخصص حصرياً لحساب المالك (mmjly099@gmail.com)',
    });
  });

  // Admin Session Verification
  app.get('/api/auth/verify', (req, res) => {
    if (isAdminRequest(req)) {
      return res.json({ valid: true });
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

  const publicTrackRateLimit = createTrackingRateLimiter();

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

      if (cloudResult && validLocal) {
        const useCloud = isCandidateShipmentFresher(
          cloudResult.shipment!,
          validLocal.shipment!,
          true
        );
        const winner = useCloud ? cloudResult : validLocal;
        return res.json({
          ...winner,
          shipment: stripInternalCustomerFields(winner.shipment!),
          source: useCloud ? 'firestore' : 'server',
        });
      }

      if (cloudResult) {
        return res.json({
          ...cloudResult,
          shipment: stripInternalCustomerFields(cloudResult.shipment!),
          source: 'firestore',
        });
      }

      if (validLocal) {
        return res.json({
          ...validLocal,
          shipment: stripInternalCustomerFields(validLocal.shipment!),
          source: 'server',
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
      const { phone, orderId } = req.body || {};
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
      const localList = Array.isArray(localResult.shipments) ? localResult.shipments : [];
      for (const s of localList) {
        if (s?.id) mergedMap.set(s.id, stripInternalCustomerFields(s));
      }
      for (const cs of cloudPhone.shipments) {
        if (!cs?.id) continue;
        const prev = mergedMap.get(cs.id);
        if (!prev || isCandidateShipmentFresher(cs, prev, true)) {
          mergedMap.set(cs.id, stripInternalCustomerFields(cs));
        }
      }

      const shipments = Array.from(mergedMap.values());
      if (shipments.length === 0 && localResult.statusCode !== 200) {
        return res.status(localResult.statusCode).json(localResult);
      }

      const stats = {
        total: shipments.length,
        current: shipments.filter((s) => s.status === 'current').length,
        delayed: shipments.filter((s) => s.status === 'delayed').length,
        completed: shipments.filter((s) => s.status === 'completed').length,
        pending: shipments.filter((s) => s.status === 'pending' || s.status === 'paused').length,
      };

      return res.json({
        success: true,
        statusCode: 200,
        phone: localResult.phone || phone,
        shipments,
        stats,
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

  // Auto Transition Check & Advance (Public triggers evaluation safely without leaking raw shipments)
  app.post('/api/shipments/auto-transition-check', (req, res) => {
    const updatedCount = db.autoEvaluateAllShipments();
    if (isAdminRequest(req)) {
      const shipments = db.getShipments();
      return res.json({ success: true, updatedCount, evaluatedCount: shipments.length, shipments });
    }
    return res.json({ success: true, updatedCount });
  });

  app.get('/api/shipments/auto-transition-check', (req, res) => {
    const updatedCount = db.autoEvaluateAllShipments();
    if (isAdminRequest(req)) {
      const shipments = db.getShipments();
      return res.json({ success: true, updatedCount, evaluatedCount: shipments.length, shipments });
    }
    return res.json({ success: true, updatedCount });
  });

  // ==========================================
  // Admin-Protected Shipment Management Routes
  // ==========================================

  app.get('/api/shipments', requireAdminAuth, (_req, res) => {
    const shipments = db.getShipments();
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

  // Upload / Update Delivery Invoice File (Admin only)
  const handleUploadDeliveryInvoiceFile = (req: express.Request, res: express.Response) => {
    const { id } = req.params;
    const {
      image,
      file,
      pdf,
      fileDataUrl,
      deliveryDate,
      recipientName,
      recipientPhone,
      notes,
      markAsDelivered,
      targetCustomerId,
      fileType,
      fileName,
      fileSize,
      user,
    } = req.body;
    const rawFile = image || file || pdf || fileDataUrl;
    if (!rawFile) {
      return res.status(400).json({ error: 'ملف أو صورة فاتورة تسليم الطلب مطلوبة' });
    }
    const result = db.uploadDeliveryInvoiceImage(
      id,
      rawFile,
      {
        deliveryDate,
        recipientName,
        recipientPhone,
        notes,
        markAsDelivered,
        targetCustomerId,
        fileType,
        fileName,
        fileSize,
      },
      user
    );
    if (!result.success) {
      return res.status(400).json(result);
    }
    res.json(result);
  };

  app.post('/api/shipments/:id/delivery-invoice-image', requireAdminAuth, handleUploadDeliveryInvoiceFile);
  app.post('/api/shipments/:id/delivery-invoice-file', requireAdminAuth, handleUploadDeliveryInvoiceFile);

  app.delete('/api/shipments/:id/delivery-invoice-image', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const result = db.removeDeliveryInvoiceImage(id, req.body?.user);
    res.json(result);
  });

  // Order Invoice API Routes (Admin only)
  app.post('/api/shipments/:id/order-invoice', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const { fileDataUrl, file, fileType, fileName, fileSize, notes, user } = req.body;
    const rawFile = fileDataUrl || file;
    if (!rawFile) {
      return res.status(400).json({ error: 'ملف أو صورة فاتورة الطلب مطلوب' });
    }
    const result = db.uploadOrderInvoice(id, rawFile, { fileType, fileName, fileSize, notes }, user);
    if (!result.success) {
      return res.status(400).json(result);
    }
    res.json(result);
  });

  app.delete('/api/shipments/:id/order-invoice', requireAdminAuth, (req, res) => {
    const { id } = req.params;
    const user = req.body?.user;
    const result = db.removeOrderInvoice(id, user);
    res.json(result);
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
    res.json(settings);
  });

  app.put('/api/settings', requireAdminAuth, (req, res) => {
    const updated = db.updateSettings(req.body);
    res.json(updated);
  });

  // ==========================================
  // Delivery Invoices API Routes
  // ==========================================

  app.get('/api/invoices', requireAdminAuth, (req, res) => {
    const { customerId, shipmentId, trackingNumber, agentId, paymentStatus, paymentMethod, search } = req.query;
    const invoices = db.getInvoices({
      customerId: customerId as string,
      shipmentId: shipmentId as string,
      trackingNumber: trackingNumber as string,
      agentId: agentId as string,
      paymentStatus: paymentStatus as string,
      paymentMethod: paymentMethod as string,
      search: search as string,
    });
    res.json(invoices);
  });

  app.get('/api/invoices/:id', (req, res) => {
    const invoice = db.getInvoiceById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ error: 'فاتورة التسليم غير موجودة' });
    }
    if (!isAdminRequest(req)) {
      const phone = (req.query.phone || req.headers['x-customer-phone']) as string | undefined;
      if (!phone || (!isPhoneMatching(invoice.customerPhone, phone) && !isPhoneMatching(invoice.recipientPhone, phone))) {
        return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى فاتورة عميل آخر.' });
      }
    }
    res.json(invoice);
  });

  app.get('/api/invoices/shipment/:shipmentId', (req, res) => {
    const phone = (req.query.phone || req.headers['x-customer-phone']) as string | undefined;
    if (!isAdminRequest(req) && !phone) {
      return res.status(403).json({ error: 'مطلوب رقم هاتف العميل للتحقق من ملكية الفاتورة' });
    }
    const invoice = db.getInvoiceByShipmentId(req.params.shipmentId, phone);
    if (!invoice) {
      return res.status(404).json({ error: 'لا توجد فاتورة تسليم لهذه الشحنة' });
    }
    res.json(invoice);
  });

  app.post('/api/invoices', requireAdminAuth, (req, res) => {
    const { user, ...invoiceData } = req.body;
    const result = db.createDeliveryInvoice(invoiceData, user);
    if (!result.success) {
      return res.status(400).json({ error: result.error, invoice: result.invoice });
    }
    res.status(201).json(result);
  });

  // ==========================================
  // Customers Directory API Routes (Admin Only)
  // ==========================================

  app.get('/api/customers', requireAdminAuth, (req, res) => {
    const search = req.query.search as string | undefined;
    const customers = db.getCustomers(search);
    res.json(customers);
  });

  app.get('/api/customers/:id', requireAdminAuth, (req, res) => {
    const customer = db.getCustomerById(req.params.id);
    if (!customer) {
      return res.status(404).json({ error: 'العميل غير موجود' });
    }

    const invoices = db.getInvoicesByCustomerId(customer.id);
    const allShipments = db.getShipments();
    const shipments = allShipments.filter(
      (s) =>
        s.customerId === customer.id ||
        s.phone === customer.phone ||
        (s.additionalCustomers && s.additionalCustomers.some((c) => c.id === customer.id || c.phone === customer.phone))
    );

    res.json({
      customer,
      invoices,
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

  // ==========================================
  // Delivery Invoices & Operations Reports (Admin Only)
  // ==========================================

  app.get('/api/reports/invoices', requireAdminAuth, (_req, res) => {
    const invoices = db.getInvoices();
    const totalInvoices = invoices.length;
    const totalAmount = invoices.reduce((acc, i) => acc + (i.totalAmount || 0), 0);
    const totalPaid = invoices.reduce((acc, i) => acc + (i.paidAmount || 0), 0);
    const totalRemaining = invoices.reduce((acc, i) => acc + (i.remainingAmount || 0), 0);
    const totalDeliveryFees = invoices.reduce((acc, i) => acc + (i.deliveryFee || 0), 0);

    const byPaymentMethod: Record<string, number> = {};
    const byPaymentStatus: Record<string, number> = { paid: 0, partial: 0, unpaid: 0 };
    const byAgent: Record<string, { count: number; totalAmount: number; totalPaid: number }> = {};

    invoices.forEach((inv) => {
      byPaymentMethod[inv.paymentMethod] = (byPaymentMethod[inv.paymentMethod] || 0) + 1;
      if (inv.paymentStatus in byPaymentStatus) {
        byPaymentStatus[inv.paymentStatus] += 1;
      }

      const agent = inv.agentName || 'غير محدد';
      if (!byAgent[agent]) {
        byAgent[agent] = { count: 0, totalAmount: 0, totalPaid: 0 };
      }
      byAgent[agent].count += 1;
      byAgent[agent].totalAmount += inv.totalAmount || 0;
      byAgent[agent].totalPaid += inv.paidAmount || 0;
    });

    res.json({
      totalInvoices,
      totalAmount,
      totalPaid,
      totalRemaining,
      totalDeliveryFees,
      byPaymentMethod,
      byPaymentStatus,
      byAgent,
    });
  });

  // ==========================================
  // TOP POINTS Loyalty Engine API Routes
  // ==========================================

  app.get('/api/loyalty/ledger', (req, res) => {
    const { customerId, phone } = req.query;
    const target = (customerId as string) || (phone as string);
    if (!isAdminRequest(req) && !target) {
      return res.status(403).json({ error: 'مطلوب تحديد رقم هاتف العميل أو معرفه' });
    }
    const ledger = db.getPointsLedger(target);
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

  app.get('/api/loyalty/redemptions', (req, res) => {
    const { customerId, phone } = req.query;
    const target = (customerId as string) || (phone as string);
    if (!isAdminRequest(req) && !target) {
      return res.status(403).json({ error: 'مطلوب تحديد العميل' });
    }
    const redemptions = db.getRedemptions(target);
    res.json(redemptions);
  });

  app.post('/api/loyalty/redemptions', (req, res) => {
    const redemption = req.body;
    if (!redemption || !redemption.rewardId || !redemption.customerId) {
      return res.status(400).json({ error: 'بيانات الاستبدال غير مكتملة' });
    }
    const saved = db.saveRedemption({
      ...redemption,
      id: redemption.id || `red-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: redemption.createdAt || new Date().toISOString(),
    });
    res.status(201).json(saved);
  });

  app.get('/api/loyalty/referrals', (req, res) => {
    const { code, phone } = req.query;
    const target = (code as string) || (phone as string);
    if (!isAdminRequest(req) && !target) {
      return res.status(403).json({ error: 'مطلوب كود الإحالة أو الهاتف' });
    }
    const referrals = db.getReferrals(target);
    res.json(referrals);
  });

  app.post('/api/loyalty/referrals', (req, res) => {
    const referral = req.body;
    if (!referral || !referral.referrerCode || !referral.referredPhone) {
      return res.status(400).json({ error: 'بيانات الإحالة غير مكتملة' });
    }
    const saved = db.saveReferral({
      ...referral,
      id: referral.id || `ref-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: referral.createdAt || new Date().toISOString(),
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
      serverDb.autoEvaluateAllShipments();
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
