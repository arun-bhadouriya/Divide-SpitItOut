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
            "\\b(otp|one time password|verification code|do not share|login code|cvv|credited|refunded|cashback|is due|minimum due|payment due|bill generated)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern DEBIT_KEYWORDS = Pattern.compile(
            "\\b(debited|spent|paid|charged|sent|withdrawn|purchase|payment of|txn of)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private record CurrencyPattern(Pattern pattern, String code) {}

    private static final List<CurrencyPattern> CURRENCY_PATTERNS = List.of(
            new CurrencyPattern(Pattern.compile("(?:₹|rs\\.?|inr)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "INR"),
            new CurrencyPattern(Pattern.compile("(?:\\$|usd)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "USD"),
            new CurrencyPattern(Pattern.compile("(?:€|eur)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "EUR"),
            new CurrencyPattern(Pattern.compile("(?:£|gbp)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "GBP"),
            new CurrencyPattern(Pattern.compile("([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:rupees|inr|rs\\.?|dollars|usd|euros|eur|pounds|gbp)", Pattern.CASE_INSENSITIVE), "")
    );

    private static final Pattern MERCHANT_PATTERN = Pattern.compile(
            "(?:\\bat\\b|\\bto\\b)\\s+([A-Za-z0-9][A-Za-z0-9\\s&'.-]{1,40})",
            Pattern.CASE_INSENSITIVE
    );

    public boolean isDebitTransaction(String text) {
        if (text == null || text.isBlank()) return false;
        if (OTP_OR_IGNORED.matcher(text).find()) return false;
        return DEBIT_KEYWORDS.matcher(text).find();
    }

    public Optional<ParsedTransaction> parseDebitSms(String rawText) {
        if (!isDebitTransaction(rawText)) {
            return Optional.empty();
        }

        long amountCents = 0;
        String currency = "INR";

        for (CurrencyPattern cp : CURRENCY_PATTERNS) {
            Matcher m = cp.pattern().matcher(rawText);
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
        Matcher merchantMatcher = MERCHANT_PATTERN.matcher(rawText);
        if (merchantMatcher.find()) {
            String cleaned = merchantMatcher.group(1)
                    .replaceAll("(?i)\\b(on|for|via|using|from|ref|txn|upi|avl|bal|balance|info)\\b.*$", "")
                    .replaceAll("[^a-zA-Z0-9\\s&'.-]", " ")
                    .replaceAll("\\s+", " ")
                    .trim();
            if (!cleaned.isBlank()) {
                merchant = cleaned;
            }
        }

        String category = detectCategory((merchant + " " + rawText).toLowerCase(Locale.ROOT));
        return Optional.of(new ParsedTransaction(amountCents, currency, merchant, category));
    }

    private String detectCategory(String lower) {
        if (lower.matches(".*\\b(swiggy|zomato|uber eats|doordash|starbucks|cafe|coffee|restaurant|dining|dinner|lunch|breakfast|ice cream|dessert|pizza|burger|food|bakery|tea)\\b.*")) {
            return "food";
        }
        if (lower.matches(".*\\b(uber|ola|lyft|rapido|flight|indigo|airlines|train|irctc|metro|hotel|airbnb|fuel|petrol|shell|cab|taxi|booking|ticket)\\b.*")) {
            return "travel";
        }
        if (lower.matches(".*\\b(electricity|water|gas|wifi|broadband|airtel|jio|vodafone|verizon|bill|recharge|utility|rent)\\b.*")) {
            return "utilities";
        }
        if (lower.matches(".*\\b(netflix|spotify|prime|hotstar|bookmyshow|cinema|movie|concert|theatre|gaming)\\b.*")) {
            return "entertainment";
        }
        return "general";
    }
}
