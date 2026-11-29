package com.divide.transactions;

import com.divide.transactions.security.JwtService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class TransactionServiceIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MongoTemplate mongoTemplate;

    @BeforeEach
    void cleanDb() {
        for (String name : mongoTemplate.getCollectionNames()) {
            mongoTemplate.dropCollection(name);
        }
    }

    @Test
    void filtersOtpsAndCreditsAndQueuesDebitNotifications() throws Exception {
        String token = jwtService.generateTestToken("user-123");

        mockMvc.perform(get("/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.service").value("divide-transaction-service"));

        // OTP ignored
        mockMvc.perform(post("/api/transactions/ingest")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rawText\":\"Your OTP is 123456. Do not share.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ignored").value(true));

        // Credit ignored
        mockMvc.perform(post("/api/transactions/ingest")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rawText\":\"Rs. 5000 credited to A/c 1234\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ignored").value(true));

        // Debit queued
        MvcResult res = mockMvc.perform(post("/api/transactions/ingest")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rawText\":\"Rs. 450.50 debited from A/c **1234 at Swiggy via UPI\",\"source\":\"ANDROID_NOTIFICATION\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ignored").value(false))
                .andExpect(jsonPath("$.transaction.merchant").value("Swiggy"))
                .andExpect(jsonPath("$.transaction.category").value("food"))
                .andReturn();

        String txId = objectMapper.readTree(res.getResponse().getContentAsString())
                .get("transaction").get("id").asText();

        mockMvc.perform(get("/api/transactions/pending")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transactions.length()").value(1));

        mockMvc.perform(post("/api/transactions/" + txId + "/dismiss")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transaction.status").value("DISMISSED"));
    }
}
