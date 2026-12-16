package io.github.ngkhai.owlet.leaderboard.events;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnProperty(name = "owlet.leaderboard.consumer.enabled", havingValue = "true")
class LevelStatsConsumer {

    private static final Logger LOG = LoggerFactory.getLogger(LevelStatsConsumer.class);
    private static final String GROUP = "level-stats-v1";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    LevelStatsConsumer(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @KafkaListener(topics = "owlet.gameplay.v1", groupId = GROUP)
    void consume(ConsumerRecord<String, String> record) {
        var type = record.headers().lastHeader("eventType");
        if (type == null || type.value() == null
                || !"LevelCompleted".equals(new String(type.value(), StandardCharsets.UTF_8))) {
            return;
        }

        LevelCompletion event;
        try {
            event = parse(record.value());
        } catch (JacksonException | IllegalArgumentException exception) {
            LOG.warn("Ignoring invalid LevelCompleted at partition {} offset {}: {}",
                    record.partition(), record.offset(), exception.getClass().getSimpleName());
            return;
        }

        // The counter advances only if the event marker is inserted in the same statement.
        jdbc.sql("""
                WITH accepted AS (
                    INSERT INTO processed_event (consumer, event_id)
                    VALUES (:consumer, :eventId)
                    ON CONFLICT (consumer, event_id) DO NOTHING
                    RETURNING event_id
                )
                INSERT INTO level_stats AS stats (level_id, level_version, completed_runs)
                SELECT :levelId, :levelVersion, 1 FROM accepted
                ON CONFLICT (level_id, level_version) DO UPDATE
                SET completed_runs = stats.completed_runs + EXCLUDED.completed_runs
                """)
                .param("consumer", GROUP)
                .param("eventId", event.id())
                .param("levelId", event.levelId())
                .param("levelVersion", event.version())
                .update();
    }

    private LevelCompletion parse(String value) {
        if (value == null) {
            throw new IllegalArgumentException("Missing LevelCompleted payload");
        }
        JsonNode body = json.readTree(value);
        if (body == null || !body.isObject()) {
            throw new IllegalArgumentException("Expected a LevelCompleted JSON object");
        }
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

    private record LevelCompletion(UUID id, String levelId, int version) {}
}
