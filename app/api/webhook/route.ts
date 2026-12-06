import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebaseAdmin';
import { inferCategoryAndMethod, parseLocalizedAmount, parseRawKeepText } from '@/lib/keepParser';
import { fetchDolarMepRate } from '@/lib/dolarApi';
import { checkRateLimit } from '@/lib/rateLimit';
import { Expense, PaymentMethod } from '@/lib/types';

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'unknown';
}

const LEDGER_ID = 'primary';

function parseAmountValue(raw: unknown): number {
  if (typeof raw === 'number') return Math.round(raw);
  if (typeof raw !== 'string') return 0;

  const parsed = parseLocalizedAmount(raw, false);
  return isNaN(parsed) ? 0 : Math.round(parsed);
}

function mapCardToMethod(cardName?: string, fallbackMethod: PaymentMethod = 'CREDITO'): PaymentMethod {
  if (!cardName) return fallbackMethod;
  const c = cardName.toLowerCase();

  const prepaidOrDebitKeywords = [
    'ripio',
    'personal',
    'mercado',
    'mp',
    'debito',
    'débito',
    'uala',
    'ualá',
    'lemon',
    'belo',
    'brubank',
    'prex',
    'cuenta',
  ];

  if (prepaidOrDebitKeywords.some((k) => c.includes(k))) {
    return 'CUENTA';
  }
  return 'CREDITO';
}

function formatMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'EFECTIVO':
      return 'Efectivo';
    case 'CUENTA':
      return 'En Cuenta';
    case 'CREDITO':
      return 'Crédito';
    case 'SUBE':
      return 'SUBE';
  }
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);

    // 0. General IP Rate Limit (30 requests / minute)
    const generalLimit = checkRateLimit(`webhook:${ip}`, 30, 60_000);
    if (!generalLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          notification: '⏳ Demasiadas peticiones. Esperá unos segundos.',
          error: 'Too many requests',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(generalLimit.retryAfterSec) },
        }
      );
    }

    const body = await request.json();

    // 1. Validate Webhook Secret
    const expectedSecret = process.env.WEBHOOK_SECRET;
    if (!expectedSecret) {
      return NextResponse.json(
        {
          success: false,
          notification: '⚠️ Falta configurar WEBHOOK_SECRET en Vercel',
          error: 'WEBHOOK_SECRET not configured on server',
        },
        { status: 500 }
      );
    }

    const authHeader = request.headers.get('authorization');
    const bearerSecret = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const providedSecret =
      request.headers.get('x-webhook-secret') || bearerSecret || body.secret;

    if (!providedSecret || providedSecret !== expectedSecret) {
      // Strict brute-force protection: max 5 invalid secret attempts per 5 minutes
      const authFailLimit = checkRateLimit(`webhook_auth_fail:${ip}`, 5, 5 * 60_000);
      if (!authFailLimit.allowed) {
        return NextResponse.json(
          {
            success: false,
            notification: '🚫 Demasiados intentos fallidos. Esperá 5 minutos.',
            error: 'Too many failed authentication attempts',
          },
          {
            status: 429,
            headers: { 'Retry-After': String(authFailLimit.retryAfterSec) },
          }
        );
      }

      return NextResponse.json(
        {
          success: false,
          notification: '🔒 Clave secreta incorrecta en el Atajo',
          error: 'Unauthorized: invalid webhook secret',
        },
        { status: 401 }
      );
    }

    // 2. Initialize Firebase Admin Firestore
    const db = getAdminFirestore();
    if (!db) {
      return NextResponse.json(
        {
          success: false,
          notification: '⚠️ Falta configurar FIREBASE_SERVICE_ACCOUNT_KEY en Vercel',
          error: 'Firebase Admin not configured on server',
        },
        { status: 500 }
      );
    }

    // 2.5 Fetch learned merchant rules (best-effort)
    let customRules: Record<string, any> | undefined;
    try {
      const rulesSnap = await db.doc('users/primary/settings/merchant_rules').get();
      if (rulesSnap.exists) {
        customRules = rulesSnap.data()?.rules;
      }
    } catch (err) {
      console.error('Error loading merchant_rules in webhook:', err);
    }

    // Determine Argentina local date (UTC-3)
    const nowAR = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const todayStr = nowAR.toISOString().split('T')[0];
    const yesterdayAR = new Date(nowAR.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayStr = yesterdayAR.toISOString().split('T')[0];

    let newExpense: Expense | null = null;

    // 3A. Natural Voice / Siri payload ({ text: "chino 4500 pesos en efectivo" })
    if (typeof body.text === 'string' && body.text.trim() && !body.merchant && !body.amount) {
      const mentionsUSD = /\b(?:u\$s|usd|d[oó]lares?|dol)\b/i.test(body.text);
      const mepRate = mentionsUSD ? await fetchDolarMepRate() : undefined;
      const parsed = parseRawKeepText(body.text, mepRate, customRules);

      if (parsed.length === 0) {
        return NextResponse.json(
          {
            success: false,
            notification: '🤔 No entendí el monto. Probá: "Chino 4500 efectivo"',
            error: 'Could not parse amount/title from text',
          },
          { status: 400 }
        );
      }

      const first = parsed[0];
      const siriTag = '🎙️ Siri';
      newExpense = {
        ...first,
        id: `siri-${Date.now()}`,
        date: todayStr,
        isConfirmed: true,
        source: 'NOTIFICATION',
        note: first.note ? `${siriTag} • ${first.note}` : siriTag,
      };
    } else {
      // 3B. Structured Apple Pay / Wallet payload ({ merchant, amount, card })
      const rawTitle = (body.merchant || body.title || 'Compra Apple Pay').toString().trim();
      const amount = parseAmountValue(body.amount);

      if (!amount || amount <= 0) {
        return NextResponse.json(
          {
            success: false,
            notification: '⚠️ No se recibió un monto válido desde Apple Pay',
            error: 'Invalid or missing amount',
          },
          { status: 400 }
        );
      }

      const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
      const inferred = inferCategoryAndMethod(title, customRules);
      const cardName = body.card ? body.card.toString().trim() : undefined;
      const finalMethod: PaymentMethod = body.method || mapCardToMethod(cardName, inferred.method);
      const walletNote = cardName ? `📲 Apple Pay (${cardName})` : '📲 Apple Pay';

      newExpense = {
        id: `applepay-${Date.now()}`,
        title,
        amount,
        currency: 'ARS',
        category: body.category || inferred.category,
        method: finalMethod,
        date: todayStr,
        isConfirmed: true,
        source: 'NOTIFICATION',
        note: body.note || walletNote,
      };
    }

    // 4. Smart Anti-Duplicate Shield (same amount + same title within 5 minutes)
    const expensesCol = db.collection('users').doc(LEDGER_ID).collection('expenses');
    const pendingCol = db.collection('users').doc(LEDGER_ID).collection('pending_expenses');
    const [recentSnap, pendingSnap] = await Promise.all([
      expensesCol.where('date', '>=', yesterdayStr).get(),
      pendingCol.where('date', '>=', yesterdayStr).get(),
    ]);
    const allRecentDocs = [...recentSnap.docs, ...pendingSnap.docs];
    const nowMs = Date.now();
    const FIVE_MINUTES_MS = 5 * 60 * 1000;

    const duplicateDoc = allRecentDocs.find((docSnap) => {
      const data = docSnap.data();
      const sameAmount =
        data.currency === 'ARS' &&
        Math.abs(Number(data.amount) - newExpense!.amount) < 1;
      if (!sameAmount) return false;

      const sameTitle =
        String(data.title || '').toLowerCase().trim() ===
        newExpense!.title.toLowerCase().trim();
      if (!sameTitle) return false;

      // Check timestamp embedded in webhook IDs (e.g. applepay-1796..., siri-1796...)
      const idMatch = String(docSnap.id).match(/-(\d{13})$/);
      if (idMatch) {
        const createdMs = Number(idMatch[1]);
        return nowMs - createdMs < FIVE_MINUTES_MS;
      }
      return false;
    });

    if (duplicateDoc) {
      const existing = duplicateDoc.data();
      return NextResponse.json({
        success: true,
        duplicate: true,
        notification: `⚠️ Ya estaba anotado: ${existing.title} — $${Number(existing.amount).toLocaleString('es-AR')} (no se duplicó)`,
        expense: existing,
      });
    }

    // 5. Persist to Pending Inbox so user can review/apply promos before confirming
    const pendingExpense: Expense = {
      ...newExpense,
      isConfirmed: false,
    };
    await pendingCol.doc(pendingExpense.id).set(pendingExpense);

    const formattedAmount = pendingExpense.amount.toLocaleString('es-AR');
    const notification = `⏳ Pendiente: ${pendingExpense.title} — $${formattedAmount} (Confirmalo en La Ratoneta)`;

    return NextResponse.json({
      success: true,
      duplicate: false,
      notification,
      expense: pendingExpense,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        notification: '❌ Error al guardar en La Ratoneta',
        error: error.message || 'Error al procesar webhook',
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  const isDbReady = Boolean(getAdminFirestore());
  const isSecretReady = Boolean(process.env.WEBHOOK_SECRET);

  return NextResponse.json({
    status: 'online',
    endpoint: '/api/webhook',
    configured: isDbReady && isSecretReady,
    firestoreAdmin: isDbReady,
    webhookSecret: isSecretReady,
    description: 'Webhook Fase 1 para Apple Pay y Siri (iOS Shortcuts)',
  });
}
