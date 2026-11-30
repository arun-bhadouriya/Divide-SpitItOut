package com.divide.api;

import com.divide.api.model.PasswordResetToken;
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

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.springframework.mock.web.MockMultipartFile;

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
    void securityRoleChecksInvitesEmailMatchAndUserPrivacyWork() throws Exception {
        AuthUser alice = register("Alice", "alice-sec@example.com");
        AuthUser bob = register("Bob", "bob-sec@example.com");
        AuthUser eve = register("Eve", "eve-sec@example.com");

        // User search requires >= 2 chars and never dumps all users on empty query
        mockMvc.perform(get("/api/users/search")
                        .param("q", "")
                        .header("Authorization", "Bearer " + eve.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.users.length()").value(0));

        // Unrelated user cannot view Alice's profile
        mockMvc.perform(get("/api/users/" + alice.id())
                        .header("Authorization", "Bearer " + eve.token()))
                .andExpect(status().isForbidden());

        MvcResult groupRes = mockMvc.perform(post("/api/groups")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sec Group\",\"memberIds\":[\"" + bob.id() + "\"]}"))
                .andExpect(status().isCreated())
                .andReturn();
        String groupId = objectMapper.readTree(groupRes.getResponse().getContentAsString())
                .get("group").get("id").asText();

        // Non-admin Bob cannot update group or add someone as ADMIN
        mockMvc.perform(patch("/api/groups/" + groupId)
                        .header("Authorization", "Bearer " + bob.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Hacked Name\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/groups/" + groupId + "/members")
                        .header("Authorization", "Bearer " + bob.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + eve.id() + "\",\"role\":\"ADMIN\"}"))
                .andExpect(status().isForbidden());

        // Email-targeted invite cannot be accepted by a different user
        MvcResult invRes = mockMvc.perform(post("/api/groups/" + groupId + "/invites")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"bob2@example.com\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String inviteToken = objectMapper.readTree(invRes.getResponse().getContentAsString())
                .get("invite").get("token").asText();
        String inviteId = objectMapper.readTree(invRes.getResponse().getContentAsString())
                .get("invite").get("id").asText();

        mockMvc.perform(post("/api/invites/" + inviteToken + "/accept")
                        .header("Authorization", "Bearer " + eve.token()))
                .andExpect(status().isForbidden());

        // Revoke invite works and subsequent accept returns 410 GONE
        mockMvc.perform(delete("/api/groups/" + groupId + "/invites/" + inviteId)
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/invites/" + inviteToken + "/accept")
                        .header("Authorization", "Bearer " + bob.token()))
                .andExpect(status().isGone());

        // Last admin cannot be removed
        mockMvc.perform(delete("/api/groups/" + groupId + "/members/" + alice.id())
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isBadRequest());
    }

    @Test
    void multiCurrencyBalancesExpenseUpdateArchiveAndMediaUploadWork() throws Exception {
        AuthUser alice = register("Alice", "alice-adv@example.com");
        AuthUser bob = register("Bob", "bob-adv@example.com");

        // Ingest key generation + revocation
        mockMvc.perform(post("/api/auth/ingest-key")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ingestKey").isNotEmpty());

        mockMvc.perform(delete("/api/auth/ingest-key")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revoked").value(true));

        // Media upload & fetch via GridFS
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "avatar.png",
                "image/png",
                new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47}
        );
        MvcResult uploadRes = mockMvc.perform(multipart("/api/media/upload")
                        .file(file)
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isCreated())
                .andReturn();
        String mediaUrl = objectMapper.readTree(uploadRes.getResponse().getContentAsString())
                .get("url").asText();

        mockMvc.perform(get(mediaUrl))
                .andExpect(status().isOk());

        // Update profile with uploaded /api/media/{id} avatarUrl
        mockMvc.perform(patch("/api/users/me")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"avatarUrl\":\"" + mediaUrl + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.avatarUrl").value(mediaUrl));

        // Group with simplifyDebts=false and multi-currency expenses
        MvcResult groupRes = mockMvc.perform(post("/api/groups")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Direct Debt Group",
                                  "currency": "USD",
                                  "simplifyDebts": false,
                                  "memberIds": ["%s"]
                                }
                                """.formatted(bob.id())))
                .andExpect(status().isCreated())
                .andReturn();
        String groupId = objectMapper.readTree(groupRes.getResponse().getContentAsString())
                .get("group").get("id").asText();

        // Admin can patch group with uploaded mediaUrl and >500-char HTTPS imageUrl
        mockMvc.perform(patch("/api/groups/" + groupId)
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Direct Debt Group\",\"imageUrl\":\"" + mediaUrl + "\",\"simplifyDebts\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.group.imageUrl").value(mediaUrl));

        String longHttpsUrl = "https://example.com/images/cover.jpg?token=" + "a".repeat(600);
        mockMvc.perform(patch("/api/groups/" + groupId)
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"imageUrl\":\"" + longHttpsUrl + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.group.imageUrl").value(longHttpsUrl));

        MvcResult expRes = mockMvc.perform(post("/api/groups/" + groupId + "/expenses")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "description": "USD Dinner",
                                  "amount": 50,
                                  "currency": "USD",
                                  "paidByUserId": "%s",
                                  "splitType": "EQUAL"
                                }
                                """.formatted(alice.id())))
                .andExpect(status().isCreated())
                .andReturn();
        String expenseId = objectMapper.readTree(expRes.getResponse().getContentAsString())
                .get("expense").get("id").asText();

        // Update expense rejecting 0.001 (rounds to 0 cents)
        mockMvc.perform(patch("/api/groups/" + groupId + "/expenses/" + expenseId)
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amount\": 0.001}"))
                .andExpect(status().isBadRequest());

        // Add EUR expense in same group
        mockMvc.perform(post("/api/groups/" + groupId + "/expenses")
                        .header("Authorization", "Bearer " + bob.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "description": "EUR Coffee",
                                  "amount": 20,
                                  "currency": "EUR",
                                  "paidByUserId": "%s",
                                  "splitType": "EQUAL"
                                }
                                """.formatted(bob.id())))
                .andExpect(status().isCreated());

        // Multi-currency balances separated by currency
        mockMvc.perform(get("/api/groups/" + groupId + "/balances")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.simplifyDebts").value(false))
                .andExpect(jsonPath("$.currencyBalances.length()").value(2));

        // Cannot remove member or archive group while unsettled
        mockMvc.perform(delete("/api/groups/" + groupId + "/members/" + bob.id())
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isConflict());

        mockMvc.perform(delete("/api/groups/" + groupId)
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isConflict());

        // Settle both USD and EUR balances, then archive succeeds
        mockMvc.perform(post("/api/groups/" + groupId + "/settlements")
                        .header("Authorization", "Bearer " + bob.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fromUserId\":\"" + bob.id() + "\",\"toUserId\":\"" + alice.id() + "\",\"amount\":25,\"currency\":\"USD\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/groups/" + groupId + "/settlements")
                        .header("Authorization", "Bearer " + alice.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fromUserId\":\"" + alice.id() + "\",\"toUserId\":\"" + bob.id() + "\",\"amount\":10,\"currency\":\"EUR\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(delete("/api/groups/" + groupId)
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isOk());
    }

    @Test
    void passwordResetAndChangePasswordRevokeOldSessions() throws Exception {
        AuthUser alice = register("Alice", "alice.reset@example.com");

        // Anti-enumeration: unknown email still returns 200
        mockMvc.perform(post("/api/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"nobody@example.com\"}"))
                .andExpect(status().isOk());

        // Real user forgot-password stores a hashed reset token
        mockMvc.perform(post("/api/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"alice.reset@example.com\"}"))
                .andExpect(status().isOk());

        assertThat(mongoTemplate.findAll(PasswordResetToken.class)).hasSize(1);

        // Insert deterministic code + token to verify 6-digit code brute-force protection & reset
        mongoTemplate.dropCollection(PasswordResetToken.class);
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        String rawToken = "test_reset_token_abc123";
        String rawCode = "654321";

        PasswordResetToken prt = new PasswordResetToken();
        prt.setUserId(alice.id());
        prt.setEmail("alice.reset@example.com");
        prt.setTokenHash(HexFormat.of().formatHex(md.digest(rawToken.getBytes(StandardCharsets.UTF_8))));
        prt.setCodeHash(HexFormat.of().formatHex(md.digest((alice.id() + ":" + rawCode).getBytes(StandardCharsets.UTF_8))));
        prt.setExpiresAt(Instant.now().plus(15, ChronoUnit.MINUTES));
        mongoTemplate.insert(prt);

        // Wrong code fails (400)
        mockMvc.perform(post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"alice.reset@example.com\",\"code\":\"000000\",\"newPassword\":\"newpass123\"}"))
                .andExpect(status().isBadRequest());

        // Correct 6-digit code resets password
        mockMvc.perform(post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"alice.reset@example.com\",\"code\":\"654321\",\"newPassword\":\"newpass123\"}"))
                .andExpect(status().isOk());

        // Old JWT is immediately revoked (401)
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + alice.token()))
                .andExpect(status().isUnauthorized());

        // Re-using same token fails (400)
        mockMvc.perform(post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + rawToken + "\",\"newPassword\":\"another123\"}"))
                .andExpect(status().isBadRequest());

        // Login with new password succeeds
        MvcResult loginRes = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"alice.reset@example.com\",\"password\":\"newpass123\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String token2 = objectMapper.readTree(loginRes.getResponse().getContentAsString()).get("token").asText();

        // Change password with wrong current password fails (400)
        mockMvc.perform(post("/api/auth/change-password")
                        .header("Authorization", "Bearer " + token2)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"wrongpass\",\"newPassword\":\"finalpass123\"}"))
                .andExpect(status().isBadRequest());

        // Change password succeeds, issues token3, and revokes token2
        MvcResult changeRes = mockMvc.perform(post("/api/auth/change-password")
                        .header("Authorization", "Bearer " + token2)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"newpass123\",\"newPassword\":\"finalpass123\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String token3 = objectMapper.readTree(changeRes.getResponse().getContentAsString()).get("token").asText();

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token2))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token3))
                .andExpect(status().isOk());
    }
}
