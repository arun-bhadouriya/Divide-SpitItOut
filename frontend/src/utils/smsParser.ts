export interface ParsedSmsExpense {
  rawText: string;
  amount: number | null;
  currency: string | null;
  description: string;
  category: 'general' | 'food' | 'travel' | 'utilities' | 'entertainment';
}

const CURRENCY_PATTERNS: Array<{ regex: RegExp; code: string }> = [
  { regex: /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i, code: 'INR' },
  { regex: /(?:\$|usd)\s*([\d,]+(?:\.\d{1,2})?)/i, code: 'USD' },
  { regex: /(?:€|eur)\s*([\d,]+(?:\.\d{1,2})?)/i, code: 'EUR' },
  { regex: /(?:£|gbp)\s*([\d,]+(?:\.\d{1,2})?)/i, code: 'GBP' },
  { regex: /([\d,]+(?:\.\d{1,2})?)\s*(?:inr|rs\.?|usd|eur|gbp)/i, code: '' },
];

function detectCategory(text: string): ParsedSmsExpense['category'] {
  const lower = text.toLowerCase();
  if (/(swiggy|zomato|uber eats|doordash|starbucks|cafe|coffee|restaurant|dining|pizza|burger|food|bakery|tea)/.test(lower)) {
    return 'food';
  }
  if (/(uber|ola|lyft|rapido|flight|indigo|airlines|train|irctc|metro|hotel|airbnb|fuel|petrol|shell|cab|taxi)/.test(lower)) {
    return 'travel';
  }
  if (/(electricity|water|gas|wifi|broadband|airtel|jio|vodafone|verizon|bill|recharge|utility|rent)/.test(lower)) {
    return 'utilities';
  }
  if (/(netflix|spotify|prime|hotstar|bookmyshow|cinema|movie|concert|theatre|ticket|gaming)/.test(lower)) {
    return 'entertainment';
  }
  return 'general';
}

function cleanMerchant(raw: string): string {
  return raw
    .replace(/\b(on|via|using|from|ref|txn|upi|avl|bal|balance|info)\b.*$/i, '')
    .replace(/[^a-zA-Z0-9\s&'.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSmsExpense(smsText: string): ParsedSmsExpense {
  const rawText = smsText.trim();
  let amount: number | null = null;
  let currency: string | null = null;

  for (const pattern of CURRENCY_PATTERNS) {
    const match = rawText.match(pattern.regex);
    if (match?.[1]) {
      const parsed = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        amount = parsed;
        if (pattern.code) {
          currency = pattern.code;
        } else {
          const upper = match[0].toUpperCase();
          if (upper.includes('INR') || upper.includes('RS')) currency = 'INR';
          else if (upper.includes('USD')) currency = 'USD';
          else if (upper.includes('EUR')) currency = 'EUR';
          else if (upper.includes('GBP')) currency = 'GBP';
        }
        break;
      }
    }
  }

  // Fallback: pick first standalone decimal/number after "paid/spent/debited"
  if (amount === null) {
    const fallback = rawText.match(/(?:paid|spent|debited|charged)\s+(?:of\s+)?([\d,]+(?:\.\d{1,2})?)/i);
    if (fallback?.[1]) {
      const parsed = Number(fallback[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        amount = parsed;
      }
    }
  }

  // Extract merchant / payee after "at <merchant>" or "to <merchant>"
  let description = '';
  const atMatch = rawText.match(/(?:\bat\b|\bto\b)\s+([A-Za-z0-9][A-Za-z0-9\s&'.-]{1,40})/i);
  if (atMatch?.[1]) {
    description = cleanMerchant(atMatch[1]);
  }

  if (!description) {
    description = 'SMS Expense';
  }

  const category = detectCategory(`${description} ${rawText}`);

  return {
    rawText,
    amount,
    currency,
    description,
    category,
  };
}
