package com.divide.api.service;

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
            "\\b(otp|one time password|verification code|do not share|login code|cvv)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern DEBIT_KEYWORDS = Pattern.compile(
            "\\b(debited|spent|paid|charged|sent|withdrawn|purchase|payment of|txn of)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern CREDIT_ONLY = Pattern.compile(
            "\\b(credited|received|refund|cashback|deposited)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private record CurrencyPattern(Pattern pattern, String code) {}

    private static final List<CurrencyPattern> CURRENCY_PATTERNS = List.of(
            new CurrencyPattern(Pattern.compile("(?:₹|rs\\.?|inr)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "INR"),
            new CurrencyPattern(Pattern.compile("(?:\\$|usd)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "USD"),
            new CurrencyPattern(Pattern.compile("(?:€|eur)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "EUR"),
            new CurrencyPattern(Pattern.compile("(?:£|gbp)\\s*([\\d,]+(?:\\.\\d{1,2})?)", Pattern.CASE_INSENSITIVE), "GBP")
    );

    private static final Pattern MERCHANT_PATTERN = Pattern.compile(
            "(?:\\bat\\b|\\bto\\b)\\s+([A-Za-z0-9][A-Za-z0-9\\s&'.-]{1,40})",
            Pattern.CASE_INSENSITIVE
    );

    public boolean isDebitTransaction(String text) {
        if (text == null || text.isBlank()) return false;
        if (OTP_OR_IGNORED.matcher(text).find()) return false;
        if (DEBIT_KEYWORDS.matcher(text).find()) return true;
        return !CREDIT_ONLY.matcher(text).find() && false;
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
                    currency = cp.code();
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
                    .replaceAll("(?i)\\b(on|via|using|from|ref|txn|upi|avl|bal|balance|info)\\b.*$", "")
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
        if (lower.matches(".*\\b(swiggy|zomato|doordash|starbucks|cafe|coffee|restaurant|pizza|burger|food)\\b.*")) {
            return "food";
        }
        if (lower.matches(".*\\b(uber|ola|lyft|rapido|flight|indigo|train|irctc|metro|hotel|airbnb|fuel|petrol|cab)\\b.*")) {
            return "travel";
        }
        if (lower.matches(".*\\b(electricity|water|gas|wifi|broadband|airtel|jio|bill|recharge|rent)\\b.*")) {
            return "utilities";
        }
        if (lower.matches(".*\\b(netflix|spotify|prime|hotstar|bookmyshow|cinema|movie|concert)\\b.*")) {
            return "entertainment";
        }
        return "general";
    }
}
