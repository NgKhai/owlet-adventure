package io.github.ngkhai.owlet.leaderboard.events;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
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
        if (!LevelCompletion.matches(record)) {
            return;
        }

        LevelCompletion event;
        try {
            event = LevelCompletion.parse(LevelCompletion.readPayload(json, record.value()));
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
}
