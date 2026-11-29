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
}
