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
  { regex: /([\d,]+(?:\.\d{1,2})?)\s*(?:rupees|inr|rs\.?|dollars|usd|euros|eur|pounds|gbp)/i, code: '' },
];

function detectCategory(text: string): ParsedSmsExpense['category'] {
  const lower = text.toLowerCase();
  if (/(swiggy|zomato|uber eats|doordash|starbucks|cafe|coffee|restaurant|dining|dinner|lunch|breakfast|ice cream|dessert|pizza|burger|food|bakery|tea)/.test(lower)) {
    return 'food';
  }
  if (/(uber|ola|lyft|rapido|flight|indigo|airlines|train|irctc|metro|hotel|airbnb|fuel|petrol|shell|cab|taxi|booking|ticket)/.test(lower)) {
    return 'travel';
  }
  if (/(electricity|water|gas|wifi|broadband|airtel|jio|vodafone|verizon|bill|recharge|utility|rent|due)/.test(lower)) {
    return 'utilities';
  }
  if (/(netflix|spotify|prime|hotstar|bookmyshow|cinema|movie|concert|theatre|gaming)/.test(lower)) {
    return 'entertainment';
  }
  return 'general';
}

function cleanMerchant(raw: string): string {
  return raw
    .replace(/\b(on|for|via|using|from|ref|txn|upi|avl|bal|balance|info)\b.*$/i, '')
    .replace(/[^a-zA-Z0-9\s&'.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Web Speech API frequently formats thousands with spaces, e.g. "4 000" or "50 000".
 * Collapse those digit groups into "4000" / "50000" before parsing amounts.
 */
function normalizeSpokenNumbers(text: string): string {
  return text.replace(/\b(\d{1,3}(?:\s\d{3})+)\b/g, (match) => match.replace(/\s+/g, ''));
}

function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function parseSmsExpense(smsText: string): ParsedSmsExpense {
  const rawText = normalizeSpokenNumbers(smsText.trim());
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
          if (upper.includes('INR') || upper.includes('RS') || upper.includes('RUPEE')) currency = 'INR';
          else if (upper.includes('USD') || upper.includes('DOLLAR')) currency = 'USD';
          else if (upper.includes('EUR') || upper.includes('EURO')) currency = 'EUR';
          else if (upper.includes('GBP') || upper.includes('POUND')) currency = 'GBP';
        }
        break;
      }
    }
  }

  if (amount === null) {
    const fallback = rawText.match(/(?:paid|spent|spend|debited|charged)\s+(?:of\s+)?([\d,]+(?:\.\d{1,2})?)/i);
    if (fallback?.[1]) {
      const parsed = Number(fallback[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        amount = parsed;
      }
    }
  }

  let description = '';
  // Match bank SMS "at Swiggy" / "to Zomato" only when it looks like a bank alert,
  // avoiding false matches inside natural spoken sentences like "along with that ...".
  if (!/\b(rupees|dollars|euros|bucks|i\s+think|i\s+had|spend|spent)\b/i.test(rawText)) {
    const atMatch = rawText.match(/(?:\bat\b|\bto\b)\s+([A-Za-z0-9][A-Za-z0-9\s&'.-]{1,40})/i);
    if (atMatch?.[1]) {
      description = cleanMerchant(atMatch[1]);
    }
  }

  if (!description) {
    description = 'SMS Expense';
  }

  return {
    rawText,
    amount,
    currency,
    description,
    category: detectCategory(`${description} ${rawText}`),
  };
}

export function parseSpokenExpense(transcript: string): ParsedSmsExpense {
  const rawText = normalizeSpokenNumbers(transcript.trim());
  const base = parseSmsExpense(rawText);

  let amount = base.amount;
  if (amount === null) {
    const numMatch = rawText.match(/(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);
    if (numMatch?.[1]) {
      const n = Number(numMatch[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) amount = n;
    }
  }

  let description = base.description;
  if (description === 'SMS Expense') {
    let cleanedDesc = rawText
      .replace(/(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/gi, ' ')
      .replace(/\b(rupees|dollars|euros|pounds|bucks|rs|inr|usd|eur|gbp)\b/gi, ' ')
      .replace(/\b(i|we|think|have|has|had|did|got|made|make|spent|spend|paid|pay|bought|buy|booked|book|ordered|order|some|also|along|with|that|while|then|and|add|expense)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Strip leading/trailing prepositions & articles (e.g. "on zomato" -> "zomato", "due of for this month" -> "due for this month")
    cleanedDesc = cleanedDesc
      .replace(/^(?:for|on|at|to|of|a|an|the)\s+/i, '')
      .replace(/^(?:for|on|at|to|of|a|an|the)\s+/i, '')
      .replace(/\s+(?:for|on|at|to|of|a|an|the)\s*$/i, '')
      .replace(/\bof\s+(?=for\b)/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    description = capitalizeFirst(cleanedDesc) || 'Voice Expense';
  }

  return {
    rawText,
    amount,
    currency: base.currency,
    description,
    category: detectCategory(`${description} ${rawText}`),
  };
}

export function parseSpokenExpenses(transcript: string): ParsedSmsExpense[] {
  const normalized = normalizeSpokenNumbers(transcript.trim());
  if (!normalized) return [];

  // Step 1: Split ONLY on natural multi-expense clause boundaries
  const primaryClauses = normalized
    .split(
      /\s*(?:,|;|\balong\s+with\s+that\b|\balong\s+with\b|\bin\s+addition\s+to\b|\bwhile\s+also\b|\band\s+also\b|\bwhile\b|\band\s+(?=(?:\d+|₹|rs\.?|inr|\$|usd|spent|spend|paid|pay|bought|booked|did|had|got|ordered|i\s+have|i\s+think|for)\b)|\bthen\s+(?=(?:\d+|spent|spend|paid|pay|bought|booked|did|had|got|ordered)\b))\s*/i
    )
    .map((c) => c.trim())
    .filter(Boolean);

  // Step 2: If a clause STILL contains 2+ numbers (e.g. "Spend 4001 food 5001 clothes"
  // or "ice cream 4000 rupees coaching 50000"), split by amount-first vs item-first pattern.
  const clauses: string[] = [];
  const numRegex = /(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})?/gi;

  for (const clause of primaryClauses) {
    const matches = clause.match(numRegex);
    if (matches && matches.length > 1) {
      const strippedLead = clause
        .replace(/^(?:i|we)?\s*(?:spent|spend|paid|pay|bought|buy|booked|book|had|did)\s+/i, '')
        .trim();
      const startsWithNumber = /^(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)?\s*\d/i.test(strippedLead);

      if (startsWithNumber) {
        // Pattern: "Spend 4001 food 5001 clothes" -> split right BEFORE the 2nd+ number
        const parts = clause
          .split(/\s+(?=(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)?\s*\d+(?:,\d{3})*(?:\.\d{1,2})?\b)/i)
          .map((p) => p.trim())
          .filter(Boolean);
        // Merge any pure-verb prefix (e.g. "Spend") onto the first number chunk
        if (parts.length > 1 && !/\d/.test(parts[0])) {
          parts[1] = `${parts[0]} ${parts[1]}`;
          parts.shift();
        }
        clauses.push(...parts);
      } else {
        // Pattern: "ice cream 4000 rupees coaching 50000" -> split right AFTER number (+ currency)
        const parts = clause
          .split(/(?<=\d(?:\s*(?:rupees|rs\.?|inr|dollars|usd|euros|eur|pounds|gbp|bucks))?)\s+(?=[A-Za-z])/i)
          .map((p) => p.trim())
          .filter(Boolean);
        clauses.push(...parts);
      }
    } else {
      clauses.push(clause);
    }
  }

  const parsedAll = clauses.map((clause) => parseSpokenExpense(clause));
  const withAmounts = parsedAll.filter((item) => item.amount !== null);

  if (withAmounts.length > 0) {
    return withAmounts;
  }

  return parsedAll.length > 0 ? parsedAll : [parseSpokenExpense(normalized)];
}
