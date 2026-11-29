package com.divide.api;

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

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class DivideApiIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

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

    private record AuthUser(String id, String token) {}

    private AuthUser register(String name, String email) throws Exception {
        String body = """
                {
                  "name": "%s",
                  "email": "%s",
                  "password": "password123"
                }
                """.formatted(name, email);

        MvcResult result = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andReturn();

        JsonNode json = objectMapper.readTree(result.getResponse().getContentAsString());
        return new AuthUser(json.get("user").get("id").asText(), json.get("token").asText());
    }

    @Test
    void groupsMembersSubgroupsAndSearchWork() throws Exception {
        AuthUser alice = register("Alice", "alice@example.com");
        AuthUser bob = register("Bob", "bob@example.com");
        AuthUser charlie = register("Charlie", "charlie@example.com");

        // 1. Create group
        String createGroupBody = """
                {
                  "name": "Goa Trip",
                  "description": "Beach vacation",
                  "category": "TRIP",
                  "currency": "USD",
                  "memberIds": ["%s"]
                }
                """.formatted(bob.id());

        MvcResult groupRes = mockMvc.perform(post("/api/groups")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createGroupBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.group.name").value("Goa Trip"))
                .andReturn();

        String groupId = objectMapper.readTree(groupRes.getResponse().getContentAsString())
                .get("group").get("id").asText();

        // 2. Search groups for a userId
        mockMvc.perform(get("/api/groups")
                        .param("userId", bob.id())
                        .param("q", "Goa")
                        .header("Authorization", "Bearer " + bob.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.groups.length()").value(1))
                .andExpect(jsonPath("$.groups[0].id").value(groupId));

        // 3. Add member & fetch members
        mockMvc.perform(post("/api/groups/" + groupId + "/members")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + charlie.id() + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.members.length()").value(3));

        mockMvc.perform(get("/api/groups/" + groupId + "/members")
                        .header("Authorization", "Bearer " + bob.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.members.length()").value(3));

        // 4. Add subgroup & fetch subgroups
        mockMvc.perform(post("/api/groups/" + groupId + "/subgroups")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Day 1 - Scuba\",\"memberIds\":[\"" + bob.id() + "\"]}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.subgroup.parentGroupId").value(groupId));

        mockMvc.perform(get("/api/groups/" + groupId + "/subgroups")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subgroups.length()").value(1));
    }

    @Test
    void expensesSplitsBalancesSimplificationAndSettlementsWork() throws Exception {
        AuthUser alice = register("Alice", "alice2@example.com");
        AuthUser bob = register("Bob", "bob2@example.com");
        AuthUser charlie = register("Charlie", "charlie2@example.com");

        MvcResult groupRes = mockMvc.perform(post("/api/groups")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Apartment 4B",
                                  "category": "HOME",
                                  "memberIds": ["%s", "%s"]
                                }
                                """.formatted(bob.id(), charlie.id())))
                .andExpect(status().isCreated())
                .andReturn();

        String groupId = objectMapper.readTree(groupRes.getResponse().getContentAsString())
                .get("group").get("id").asText();

        // 5a. Equal split: Alice pays 90 -> 30 each
        mockMvc.perform(post("/api/groups/" + groupId + "/expenses")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "description": "Internet Bill",
                                  "amount": 90,
                                  "paidByUserId": "%s",
                                  "splitType": "EQUAL"
                                }
                                """.formatted(alice.id())))
                .andExpect(status().isCreated());

        // 5b. Exact split: Bob pays 60 -> Alice 10, Bob 20, Charlie 30
        mockMvc.perform(post("/api/groups/" + groupId + "/expenses")
                        .header("Authorization", "Bearer " + bob.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "description": "Groceries",
                                  "amount": 60,
                                  "paidByUserId": "%s",
                                  "splitType": "EXACT",
                                  "splits": [
                                    {"userId": "%s", "amount": 10},
                                    {"userId": "%s", "amount": 20},
                                    {"userId": "%s", "amount": 30}
                                  ]
                                }
                                """.formatted(bob.id(), alice.id(), bob.id(), charlie.id())))
                .andExpect(status().isCreated());

        // 5c. Percentage split: Charlie pays 100 -> Alice 50%, Bob 50%
        mockMvc.perform(post("/api/groups/" + groupId + "/expenses")
                        .header("Authorization", "Bearer " + charlie.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "description": "Electricity",
                                  "amount": 100,
                                  "paidByUserId": "%s",
                                  "splitType": "PERCENTAGE",
                                  "splits": [
                                    {"userId": "%s", "percentage": 50},
                                    {"userId": "%s", "percentage": 50}
                                  ]
                                }
                                """.formatted(charlie.id(), alice.id(), bob.id())))
                .andExpect(status().isCreated());

        // 6. Fetch all expenses
        mockMvc.perform(get("/api/groups/" + groupId + "/expenses")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expenses.length()").value(3))
                .andExpect(jsonPath("$.pagination.total").value(3));

        // Balances: Bob owes Charlie 40
        MvcResult balRes = mockMvc.perform(get("/api/groups/" + groupId + "/balances")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.simplifiedDebts.length()").value(1))
                .andExpect(jsonPath("$.simplifiedDebts[0].fromUserId").value(bob.id()))
                .andExpect(jsonPath("$.simplifiedDebts[0].toUserId").value(charlie.id()))
                .andExpect(jsonPath("$.simplifiedDebts[0].amountCents").value(4000))
                .andReturn();

        assertThat(balRes.getResponse().getStatus()).isEqualTo(200);

        // Settle up: Bob pays Charlie 40
        mockMvc.perform(post("/api/groups/" + groupId + "/settlements")
                        .header("Authorization", "Bearer " + bob.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "fromUserId": "%s",
                                  "toUserId": "%s",
                                  "amount": 40,
                                  "note": "Paid via UPI"
                                }
                                """.formatted(bob.id(), charlie.id())))
                .andExpect(status().isCreated());

        // After settlement, simplifiedDebts is empty
        mockMvc.perform(get("/api/groups/" + groupId + "/balances")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.simplifiedDebts.length()").value(0));

        // Activity log recorded
        mockMvc.perform(get("/api/groups/" + groupId + "/activity")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activities.length()").value(5));
    }

    @Test
    void emailInviteAndAcceptFlowWorks() throws Exception {
        AuthUser alice = register("Alice", "alice-inv@example.com");
        AuthUser dave = register("Dave", "dave-inv@example.com");

        MvcResult groupRes = mockMvc.perform(post("/api/groups")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Euro Trip\",\"category\":\"TRIP\"}"))
                .andExpect(status().isCreated())
                .andReturn();

        String groupId = objectMapper.readTree(groupRes.getResponse().getContentAsString())
                .get("group").get("id").asText();

        MvcResult inviteRes = mockMvc.perform(post("/api/groups/" + groupId + "/invites")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"dave-inv@example.com\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.invite.status").value("PENDING"))
                .andReturn();

        String token = objectMapper.readTree(inviteRes.getResponse().getContentAsString())
                .get("invite").get("token").asText();

        // Public preview works without auth
        mockMvc.perform(get("/api/invites/" + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.groupName").value("Euro Trip"))
                .andExpect(jsonPath("$.inviterName").value("Alice"));

        // Dave accepts invite
        mockMvc.perform(post("/api/invites/" + token + "/accept")
                        .header("Authorization", "Bearer " + dave.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.groupId").value(groupId));

        // Dave is now a member
        mockMvc.perform(get("/api/groups/" + groupId + "/members")
                        .header("Authorization", "Bearer " + dave.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.members.length()").value(2));
    }

    @Test
    void debitSmsFilterAndPendingTransactionsWork() throws Exception {
        AuthUser alice = register("Alice", "alice-sms@example.com");

        // OTP SMS should be ignored
        mockMvc.perform(post("/api/transactions/ingest")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rawText\":\"Your OTP is 482910 for login. Do not share.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ignored").value(true));

        // Credit SMS should be ignored
        mockMvc.perform(post("/api/transactions/ingest")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rawText\":\"Rs. 5000 credited to your A/c **1234\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ignored").value(true));

        // Debit SMS should be parsed and queued as PENDING
        MvcResult debitRes = mockMvc.perform(post("/api/transactions/ingest")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rawText\":\"Rs. 450.50 debited from A/c **1234 at Swiggy via UPI\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ignored").value(false))
                .andExpect(jsonPath("$.transaction.merchant").value("Swiggy"))
                .andExpect(jsonPath("$.transaction.category").value("food"))
                .andExpect(jsonPath("$.transaction.amountCents").value(45050))
                .andReturn();

        String txId = objectMapper.readTree(debitRes.getResponse().getContentAsString())
                .get("transaction").get("id").asText();

        // Listed in pending
        mockMvc.perform(get("/api/transactions/pending")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transactions.length()").value(1));

        // Dismiss removes from pending
        mockMvc.perform(post("/api/transactions/" + txId + "/dismiss")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transaction.status").value("DISMISSED"));

        mockMvc.perform(get("/api/transactions/pending")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transactions.length()").value(0));
    }
}
