package com.divide.transactions.service;

import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class TransactionParserService {

    public record ParsedTransaction(long amountCents, String currency, String merchant, String category) {}

    private static final Pattern OTP_OR_IGNORED = Pattern.compile(
            "\\b(otp|one time password|verification code|do not share|login code|cvv|credited|refunded|cashback|is due|minimum due|payment due|bill generated|statement ready|statement is ready|reward points)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern DEBIT_KEYWORDS = Pattern.compile(
            "\\b(debited|spent|paid|charged|sent|withdrawn|purchase|payment of|txn of|deducted|transferred|order total|receipt|you paid|total paid|transaction alert|card spend)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private record CurrencyPattern(Pattern pattern, String code) {}

    private static final List<CurrencyPattern> CURRENCY_PATTERNS = List.of(
            new CurrencyPattern(Pattern.compile("(?:₹|rs\\.?|inr)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "INR"),
            new CurrencyPattern(Pattern.compile("(?:\\$|usd)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "USD"),
            new CurrencyPattern(Pattern.compile("(?:€|eur)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "EUR"),
            new CurrencyPattern(Pattern.compile("(?:£|gbp)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "GBP"),
            new CurrencyPattern(Pattern.compile("(?:aed|cad|aud|sgd)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), ""),
            new CurrencyPattern(Pattern.compile("([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:rupees|inr|rs\\.?|dollars|usd|euros|eur|pounds|gbp|aed|cad|aud|sgd)", Pattern.CASE_INSENSITIVE), "")
    );

    private static final Pattern MERCHANT_PATTERN = Pattern.compile(
            "(?:\\bat\\b|\\bto\\b|\\bpaid to\\b|\\bmerchant[:\\s]+|\\btowards\\b|\\bfrom\\s+your\\s+order\\s+at\\b)\\s+([A-Za-z0-9][A-Za-z0-9\\s&'.-]{1,48})",
            Pattern.CASE_INSENSITIVE
    );

    public boolean isDebitTransaction(String text) {
        if (text == null || text.isBlank()) return false;
        if (OTP_OR_IGNORED.matcher(text).find()) return false;
        return DEBIT_KEYWORDS.matcher(text).find();
    }

    public Optional<ParsedTransaction> parseDebitSms(String rawText) {
        return parseDebitText(rawText, null, null);
    }

    public Optional<ParsedTransaction> parseDebitText(String rawText, String subject, String sender) {
        String cleanBody = stripHtml(rawText);
        String cleanSubject = subject == null ? "" : stripHtml(subject);
        String combined = (cleanSubject.isBlank() ? "" : cleanSubject + " ") + cleanBody;

        if (!isDebitTransaction(combined)) {
            return Optional.empty();
        }

        long amountCents = 0;
        String currency = "INR";

        for (CurrencyPattern cp : CURRENCY_PATTERNS) {
            Matcher m = cp.pattern().matcher(combined);
            if (m.find()) {
                String numStr = m.group(1).replace(",", "");
                BigDecimal val = new BigDecimal(numStr);
                if (val.compareTo(BigDecimal.ZERO) > 0) {
                    amountCents = val.multiply(BigDecimal.valueOf(100))
                            .setScale(0, RoundingMode.HALF_UP)
                            .longValueExact();
                    if (!cp.code().isEmpty()) {
                        currency = cp.code();
                    } else {
                        String upper = m.group(0).toUpperCase(Locale.ROOT);
                        if (upper.contains("USD") || upper.contains("DOLLAR")) currency = "USD";
                        else if (upper.contains("EUR") || upper.contains("EURO")) currency = "EUR";
                        else if (upper.contains("GBP") || upper.contains("POUND")) currency = "GBP";
                        else if (upper.contains("AED")) currency = "AED";
                        else if (upper.contains("CAD")) currency = "CAD";
                        else if (upper.contains("AUD")) currency = "AUD";
                        else if (upper.contains("SGD")) currency = "SGD";
                        else currency = "INR";
                    }
                    break;
                }
            }
        }

        if (amountCents <= 0) {
            return Optional.empty();
        }

        String merchant = "Card / UPI Spend";
        Matcher merchantMatcher = MERCHANT_PATTERN.matcher(combined);
        if (merchantMatcher.find()) {
            String cleaned = merchantMatcher.group(1)
                    .replaceAll("(?i)\\b(on|for|via|using|from|ref|txn|upi|avl|bal|balance|info|if not you|call)\\b.*$", "")
                    .replaceAll("[^a-zA-Z0-9\\s&'.-]", " ")
                    .replaceAll("\\s+", " ")
                    .trim();
            if (!cleaned.isBlank()) {
                merchant = cleaned;
            }
        } else if (sender != null && !sender.isBlank()) {
            String fromName = sender.replaceAll("<.*?>", "").replaceAll("[^a-zA-Z0-9\\s&'.-]", " ").replaceAll("\\s+", " ").trim();
            if (!fromName.isBlank() && fromName.length() <= 40) {
                merchant = fromName;
            }
        }

        String category = detectCategory((merchant + " " + combined).toLowerCase(Locale.ROOT));
        return Optional.of(new ParsedTransaction(amountCents, currency, merchant, category));
    }

    public static String stripHtml(String input) {
        if (input == null) return "";
        String stripped = input
                .replaceAll("(?is)<style.*?>.*?</style>", " ")
                .replaceAll("(?is)<script.*?>.*?</script>", " ")
                .replaceAll("<[^>]+>", " ")
                .replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&#8377;", "₹")
                .replaceAll("\\s+", " ")
                .trim();
        return stripped;
    }

    private String detectCategory(String lower) {
        if (lower.matches(".*\\b(swiggy|zomato|uber eats|doordash|starbucks|cafe|coffee|restaurant|dining|dinner|lunch|breakfast|ice cream|dessert|pizza|burger|food|bakery|tea|mcdonald|kfc|domino)\\b.*")) {
            return "food";
        }
        if (lower.matches(".*\\b(uber|ola|lyft|rapido|flight|indigo|airlines|train|irctc|metro|hotel|airbnb|fuel|petrol|shell|cab|taxi|booking|ticket|makemytrip)\\b.*")) {
            return "travel";
        }
        if (lower.matches(".*\\b(electricity|water|gas|wifi|broadband|airtel|jio|vodafone|verizon|bill|recharge|utility|rent)\\b.*")) {
            return "utilities";
        }
        if (lower.matches(".*\\b(netflix|spotify|prime|hotstar|bookmyshow|cinema|movie|concert|theatre|gaming|steam|playstation|apple\\.com/bill)\\b.*")) {
            return "entertainment";
        }
        return "general";
    }
}
