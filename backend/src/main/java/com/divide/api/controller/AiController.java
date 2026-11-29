package com.divide.api.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/ai")
public class AiController {

    private static final Logger log = LoggerFactory.getLogger(AiController.class);

    public record ParseExpensesRequest(@NotBlank String text) {}
    public record ParsedExpenseItem(String description, Double amount, String category) {}

    private final String geminiApiKey;
    private final String geminiModel;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public AiController(
            @Value("${app.gemini.api-key:}") String geminiApiKey,
            @Value("${app.gemini.model:gemini-2.0-flash}") String geminiModel,
            ObjectMapper objectMapper
    ) {
        this.geminiApiKey = geminiApiKey;
        this.geminiModel = geminiModel;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
    }

    @PostMapping("/parse-expenses")
    public Map<String, Object> parseExpenses(@Valid @RequestBody ParseExpensesRequest req) {
        if (geminiApiKey == null || geminiApiKey.isBlank()) {
            return Map.of("usedAi", false, "expenses", List.of());
        }

        try {
            String prompt = """
                    Extract every expense from the user's spoken/written text into a JSON array.
                    Rules:
                    - Return ONLY a JSON array of objects with keys: "description" (string), "amount" (number or null), "category" (one of: "general", "food", "travel", "utilities", "entertainment").
                    - If the user corrects themselves (e.g. "450, wait make it 500"), use the corrected value.
                    - If there are multiple expenses, return multiple objects in the array.
                    - Clean up filler words from description (e.g. "Spend 450 on dinner" -> description: "Dinner", amount: 450, category: "food").
                    User text: %s
                    """.formatted(req.text());

            Map<String, Object> payload = Map.of(
                    "contents", List.of(Map.of(
                            "parts", List.of(Map.of("text", prompt))
                    )),
                    "generationConfig", Map.of(
                            "responseMimeType", "application/json",
                            "temperature", 0.1
                    )
            );

            String endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"
                    + geminiModel + ":generateContent?key=" + geminiApiKey;

            HttpRequest httpReq = HttpRequest.newBuilder()
                    .uri(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(12))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
                    .build();

            HttpResponse<String> response = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 400) {
                log.warn("Gemini API returned status {}", response.statusCode());
                return Map.of("usedAi", false, "expenses", List.of());
            }

            JsonNode root = objectMapper.readTree(response.body());
            String jsonText = root.path("candidates").path(0).path("content").path("parts").path(0).path("text").asText("");
            if (jsonText.isBlank()) {
                return Map.of("usedAi", false, "expenses", List.of());
            }

            JsonNode arr = objectMapper.readTree(jsonText);
            List<ParsedExpenseItem> items = new ArrayList<>();
            if (arr.isArray()) {
                for (JsonNode node : arr) {
                    String desc = node.path("description").asText("").trim();
                    Double amt = node.hasNonNull("amount") ? node.get("amount").asDouble() : null;
                    String cat = node.path("category").asText("general").toLowerCase();
                    if (!List.of("general", "food", "travel", "utilities", "entertainment").contains(cat)) {
                        cat = "general";
                    }
                    if (!desc.isEmpty()) {
                        items.add(new ParsedExpenseItem(desc, amt, cat));
                    }
                }
            }

            return Map.of("usedAi", !items.isEmpty(), "expenses", items);
        } catch (Exception ex) {
            log.warn("Gemini parse fallback triggered: {}", ex.getMessage());
            return Map.of("usedAi", false, "expenses", List.of());
        }
    }
}
