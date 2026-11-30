package com.divide.transactions;

import com.divide.transactions.security.JwtService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.bson.Document;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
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

    @Test
    void deduplicatesIngestSupportsScopedIngestKeyAndValidatesGroupOnMarkAdded() throws Exception {
        String rawKey = "div_ing_test_scoped_key_12345";
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        String hash = HexFormat.of().formatHex(md.digest(rawKey.getBytes(StandardCharsets.UTF_8)));

        Document userDoc = new Document("_id", "user-scoped-1").append("ingestKeyHash", hash);
        mongoTemplate.insert(userDoc, "users");

        Document groupDoc = new Document("_id", "grp-1")
                .append("archived", false)
                .append("members", List.of(new Document("userId", "user-scoped-1")));
        mongoTemplate.insert(groupDoc, "groups");

        String smsBody = "{\"rawText\":\"Rs. 320 debited at Zomato via UPI\",\"source\":\"ANDROID\"}";

        // Scoped ingest key can ingest
        MvcResult first = mockMvc.perform(post("/api/transactions/ingest")
                        .header("X-Ingest-Key", rawKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(smsBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ignored").value(false))
                .andReturn();
        String txId = objectMapper.readTree(first.getResponse().getContentAsString())
                .get("transaction").get("id").asText();

        // Duplicate within 5 minutes is ignored
        mockMvc.perform(post("/api/transactions/ingest")
                        .header("X-Ingest-Key", rawKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(smsBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ignored").value(true))
                .andExpect(jsonPath("$.duplicate").value(true));

        // Scoped ingest key CANNOT read pending inbox (403 Forbidden)
        mockMvc.perform(get("/api/transactions/pending")
                        .header("X-Ingest-Key", rawKey))
                .andExpect(status().isForbidden());

        String userJwt = jwtService.generateTestToken("user-scoped-1");

        // markAdded rejects non-member group
        mockMvc.perform(post("/api/transactions/" + txId + "/mark-added")
                        .header("Authorization", "Bearer " + userJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"groupId\":\"nonexistent-group\"}"))
                .andExpect(status().isForbidden());

        // markAdded succeeds for valid member group and blocks re-dismissal (409 Conflict)
        mockMvc.perform(post("/api/transactions/" + txId + "/mark-added")
                        .header("Authorization", "Bearer " + userJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"groupId\":\"grp-1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transaction.status").value("ADDED"));

        mockMvc.perform(post("/api/transactions/" + txId + "/dismiss")
                        .header("Authorization", "Bearer " + userJwt))
                .andExpect(status().isConflict());
    }

    @Test
    void ingestsForwardedEmailsUpdatesTransactionAndListsHistory() throws Exception {
        Document userDoc = new Document("_id", "user-email-1").append("emailAlias", "div_abc123def456");
        mongoTemplate.insert(userDoc, "users");

        String emailPayload = """
                {
                  "alias": "div_abc123def456",
                  "from": "alerts@icicibank.com",
                  "subject": "Transaction Alert",
                  "htmlBody": "<p>INR 740.00 spent on ICICI Card at <b>Swiggy</b></p>",
                  "messageId": "<msg-1@icicibank.com>"
                }
                """;

        // Wrong worker secret rejected (401)
        mockMvc.perform(post("/api/transactions/ingest/email")
                        .header("X-Email-Worker-Secret", "wrong-secret")
                        .header("X-Email-Alias", "div_abc123def456")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(emailPayload))
                .andExpect(status().isUnauthorized());

        // Valid worker secret + alias succeeds
        MvcResult res = mockMvc.perform(post("/api/transactions/ingest/email")
                        .header("X-Email-Worker-Secret", "test-email-worker-secret-123")
                        .header("X-Email-Alias", "div_abc123def456@ingest.divide.app")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(emailPayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ignored").value(false))
                .andExpect(jsonPath("$.transaction.source").value("EMAIL"))
                .andExpect(jsonPath("$.transaction.merchant").value("Swiggy"))
                .andExpect(jsonPath("$.transaction.amountCents").value(74000))
                .andReturn();

        String txId = objectMapper.readTree(res.getResponse().getContentAsString())
                .get("transaction").get("id").asText();

        String userJwt = jwtService.generateTestToken("user-email-1");
        mockMvc.perform(patch("/api/transactions/" + txId)
                        .header("Authorization", "Bearer " + userJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"merchant\":\"Swiggy Instamart\",\"category\":\"food\",\"amountCents\":75000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transaction.merchant").value("Swiggy Instamart"))
                .andExpect(jsonPath("$.transaction.amountCents").value(75000));

        mockMvc.perform(get("/api/transactions?status=PENDING")
                        .header("Authorization", "Bearer " + userJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transactions.length()").value(1));
    }
}
