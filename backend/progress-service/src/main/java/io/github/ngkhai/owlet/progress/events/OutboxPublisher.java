package io.github.ngkhai.owlet.progress.events;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutionException;

import org.apache.kafka.clients.producer.ProducerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "owlet.outbox.publisher.enabled", havingValue = "true")
class OutboxPublisher {

    private static final Logger LOG = LoggerFactory.getLogger(OutboxPublisher.class);
    private static final String TOPIC = "owlet.gameplay.v1";

    private final JdbcClient jdbc;
    private final KafkaTemplate<String, String> kafka;

    OutboxPublisher(JdbcClient jdbc, KafkaTemplate<String, String> kafka) {
        this.jdbc = jdbc;
        this.kafka = kafka;
    }

    @Scheduled(fixedDelay = 5000)
    void publishPending() {
        var events = jdbc.sql("""
                SELECT event_id, account_id, event_type, payload
                FROM outbox
                WHERE published_at IS NULL AND event_type = 'LevelCompleted'
                ORDER BY created_at, event_id
                LIMIT 50
                """)
                .query((row, number) -> new Event(row.getObject("event_id", UUID.class),
                        row.getString("account_id"), row.getString("event_type"), row.getString("payload")))
                .list();

        for (Event event : events) {
            var record = new ProducerRecord<>(TOPIC, event.accountId(), event.payload());
            record.headers().add("eventType", event.type().getBytes(StandardCharsets.UTF_8));
            try {
                kafka.send(record).get();
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                return;
            } catch (ExecutionException | RuntimeException exception) {
                LOG.warn("Outbox event {} remains unpublished: {}", event.id(), exception.toString());
                return;
            }

            jdbc.sql("""
                    UPDATE outbox SET published_at = CURRENT_TIMESTAMP
                    WHERE event_id = :eventId AND published_at IS NULL
                    """)
                    .param("eventId", event.id())
                    .update();
        }
    }

    private record Event(UUID id, String accountId, String type, String payload) {}
}
