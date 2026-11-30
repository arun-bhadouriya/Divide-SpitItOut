package com.divide.transactions;

import com.divide.transactions.service.TransactionParserService;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

class TransactionParserServiceTest {

    private final TransactionParserService parser = new TransactionParserService();

    @Test
    void parsesPrefixAndSuffixCurrenciesAndDetectsCategories() {
        Optional<TransactionParserService.ParsedTransaction> inr =
                parser.parseDebitSms("Rs. 1,250.50 debited at Uber via UPI");
        assertThat(inr).isPresent();
        assertThat(inr.get().amountCents()).isEqualTo(125050L);
        assertThat(inr.get().currency()).isEqualTo("INR");
        assertThat(inr.get().merchant()).isEqualTo("Uber");
        assertThat(inr.get().category()).isEqualTo("travel");

        Optional<TransactionParserService.ParsedTransaction> suffixUsd =
                parser.parseDebitSms("Paid 45.25 dollars at Starbucks");
        assertThat(suffixUsd).isPresent();
        assertThat(suffixUsd.get().amountCents()).isEqualTo(4525L);
        assertThat(suffixUsd.get().currency()).isEqualTo("USD");
        assertThat(suffixUsd.get().category()).isEqualTo("food");
    }

    @Test
    void ignoresOtpsCreditsCashbacksAndDueReminders() {
        assertThat(parser.parseDebitSms("Your OTP is 839201. Do not share.")).isEmpty();
        assertThat(parser.parseDebitSms("Rs. 5000 credited to your A/c")).isEmpty();
        assertThat(parser.parseDebitSms("Cashback of Rs. 50 sent to your wallet")).isEmpty();
        assertThat(parser.parseDebitSms("Your credit card payment of Rs. 3200 is due tomorrow")).isEmpty();
    }

    @Test
    void parsesHtmlEmailReceiptsAndMultiCurrencyAlerts() {
        Optional<TransactionParserService.ParsedTransaction> email = parser.parseDebitText(
                "<div><p>Thank you! You paid <strong>₹1,899.00</strong> at Zomato via HDFC Credit Card.</p></div>",
                "Transaction Alert: Card Spend",
                "alerts@hdfcbank.net"
        );
        assertThat(email).isPresent();
        assertThat(email.get().amountCents()).isEqualTo(189900L);
        assertThat(email.get().currency()).isEqualTo("INR");
        assertThat(email.get().merchant()).isEqualTo("Zomato");
        assertThat(email.get().category()).isEqualTo("food");

        Optional<TransactionParserService.ParsedTransaction> aed = parser.parseDebitText(
                "Card charged AED 125.50 at Emirates Booking",
                "Purchase Alert",
                null
        );
        assertThat(aed).isPresent();
        assertThat(aed.get().amountCents()).isEqualTo(12550L);
        assertThat(aed.get().currency()).isEqualTo("AED");
        assertThat(aed.get().category()).isEqualTo("travel");
    }
}
