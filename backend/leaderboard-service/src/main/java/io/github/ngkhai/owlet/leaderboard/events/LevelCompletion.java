package io.github.ngkhai.owlet.leaderboard.events;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

record LevelCompletion(UUID id, String levelId, int version) {

    static boolean matches(ConsumerRecord<String, String> record) {
        var type = record.headers().lastHeader("eventType");
        return type != null && type.value() != null
                && "LevelCompleted".equals(new String(type.value(), StandardCharsets.UTF_8));
    }

    static JsonNode readPayload(JsonMapper json, String value) {
        if (value == null) {
            throw new IllegalArgumentException("Missing LevelCompleted payload");
        }
        JsonNode body = json.readTree(value);
        if (body == null || !body.isObject()) {
            throw new IllegalArgumentException("Expected a LevelCompleted JSON object");
        }
        return body;
    }

    static LevelCompletion parse(JsonNode body) {
        JsonNode schema = body.path("schemaVersion");
        JsonNode eventId = body.path("eventId");
        JsonNode levelId = body.path("levelId");
        JsonNode version = body.path("levelVersion");
        if (!schema.isIntegralNumber() || !schema.canConvertToInt() || schema.intValue() != 1
                || !eventId.isString() || !levelId.isString() || levelId.stringValue().isBlank()
                || !version.isIntegralNumber() || !version.canConvertToInt() || version.intValue() <= 0) {
            throw new IllegalArgumentException("Invalid LevelCompleted v1 payload");
        }
        return new LevelCompletion(UUID.fromString(eventId.stringValue()), levelId.stringValue(), version.intValue());
    }
}
