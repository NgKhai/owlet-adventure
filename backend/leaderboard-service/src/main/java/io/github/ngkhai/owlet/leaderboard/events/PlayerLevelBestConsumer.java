package io.github.ngkhai.owlet.leaderboard.events;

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
class PlayerLevelBestConsumer {

    private static final Logger LOG = LoggerFactory.getLogger(PlayerLevelBestConsumer.class);
    private static final String GROUP = "player-level-best-v1";

    private final JdbcClient jdbc;
    private final JsonMapper json;

    PlayerLevelBestConsumer(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @KafkaListener(topics = "owlet.gameplay.v1", groupId = GROUP)
    void consume(ConsumerRecord<String, String> record) {
        if (!LevelCompletion.matches(record)) {
            return;
        }

        LevelCompletion event;
        UUID accountId;
        long durationMs;
        try {
            JsonNode body = LevelCompletion.readPayload(json, record.value());
            event = LevelCompletion.parse(body);
            JsonNode account = body.path("accountId");
            JsonNode duration = body.path("durationMs");
            if (!account.isString() || !duration.isIntegralNumber()
                    || !duration.canConvertToLong() || duration.longValue() < 0) {
                throw new IllegalArgumentException("Invalid LevelCompleted account or duration");
            }
            accountId = UUID.fromString(account.stringValue());
            durationMs = duration.longValue();
        } catch (JacksonException | IllegalArgumentException exception) {
            LOG.warn("Ignoring invalid LevelCompleted for personal best at partition {} offset {}: {}",
                    record.partition(), record.offset(), exception.getClass().getSimpleName());
            return;
        }

        jdbc.sql("""
                WITH accepted AS (
                    INSERT INTO processed_event (consumer, event_id)
                    VALUES (:consumer, :eventId)
                    ON CONFLICT (consumer, event_id) DO NOTHING
                    RETURNING event_id
                )
                INSERT INTO player_level_best AS best (level_id, level_version, account_id, best_duration_ms)
                SELECT :levelId, :levelVersion, :accountId, :durationMs FROM accepted
                ON CONFLICT (level_id, level_version, account_id) DO UPDATE
                SET best_duration_ms = EXCLUDED.best_duration_ms
                WHERE EXCLUDED.best_duration_ms < best.best_duration_ms
                """)
                .param("consumer", GROUP)
                .param("eventId", event.id())
                .param("levelId", event.levelId())
                .param("levelVersion", event.version())
                .param("accountId", accountId)
                .param("durationMs", durationMs)
                .update();
    }
}
