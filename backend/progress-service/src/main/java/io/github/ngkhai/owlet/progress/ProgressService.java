package io.github.ngkhai.owlet.progress;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class ProgressService {

    private final JdbcClient jdbc;

    ProgressService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public PlayerProgress saveRun(UUID accountId, UUID runId, RunResult run) {
        // Serialize progress writes for this account through validation and commit.
        jdbc.sql("SELECT id FROM account WHERE id = :accountId FOR NO KEY UPDATE")
                .param("accountId", accountId)
                .query(UUID.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));

        var saved = jdbc.sql("""
                SELECT level_id, level_version, duration_ms
                FROM solo_run
                WHERE account_id = :accountId AND run_id = :runId
                """)
                .param("accountId", accountId)
                .param("runId", runId)
                .query((row, rowNumber) -> new RunResult(row.getString("level_id"), row.getInt("level_version"),
                        row.getLong("duration_ms")))
                .optional();
        if (saved.isPresent()) {
            if (!saved.get().equals(run)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Run ID already has a different result");
            }
            return progressFor(accountId);
        }

        boolean knownLevel = jdbc.sql("""
                SELECT EXISTS (SELECT 1 FROM level WHERE level_id = :levelId AND version = :version)
                """)
                .param("levelId", run.levelId())
                .param("version", run.levelVersion())
                .query(Boolean.class)
                .single();
        if (!knownLevel) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown level or version");
        }
        if (!progressFor(accountId).unlockedLevelIds().contains(run.levelId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Level is locked");
        }

        jdbc.sql("""
                INSERT INTO solo_run (account_id, run_id, level_id, level_version, duration_ms)
                VALUES (:accountId, :runId, :levelId, :version, :durationMs)
                """)
                .param("accountId", accountId)
                .param("runId", runId)
                .param("levelId", run.levelId())
                .param("version", run.levelVersion())
                .param("durationMs", run.durationMs())
                .update();
        jdbc.sql("""
                INSERT INTO level_clear (account_id, level_id, level_version)
                VALUES (:accountId, :levelId, :version)
                ON CONFLICT (account_id, level_id) DO NOTHING
                """)
                .param("accountId", accountId)
                .param("levelId", run.levelId())
                .param("version", run.levelVersion())
                .update();
        jdbc.sql("""
                INSERT INTO outbox (event_id, account_id, run_id, event_type, payload, created_at)
                SELECT :eventId, account_id, run_id, 'LevelCompleted',
                    jsonb_build_object(
                        'eventId', CAST(:eventId AS uuid),
                        'schemaVersion', 1,
                        'accountId', account_id,
                        'runId', run_id,
                        'levelId', level_id,
                        'levelVersion', level_version,
                        'durationMs', duration_ms,
                        'occurredAt', received_at
                    ),
                    received_at
                FROM solo_run
                WHERE account_id = :accountId AND run_id = :runId
                """)
                .param("eventId", UUID.randomUUID())
                .param("accountId", accountId)
                .param("runId", runId)
                .update();

        return progressFor(accountId);
    }

    PlayerProgress progressFor(UUID accountId) {
        List<LevelProgress> levels = jdbc.sql("""
                SELECT catalog.level_id, level_clear.level_id IS NOT NULL AS cleared
                FROM (
                    SELECT DISTINCT ON (level_id) level_id, sort_order
                    FROM level
                    ORDER BY level_id, version DESC
                ) catalog
                LEFT JOIN level_clear ON level_clear.level_id = catalog.level_id
                    AND level_clear.account_id = :accountId
                ORDER BY catalog.sort_order, catalog.level_id
                """)
                .param("accountId", accountId)
                .query((row, rowNumber) -> new LevelProgress(row.getString("level_id"), row.getBoolean("cleared")))
                .list();

        List<String> cleared = levels.stream().filter(LevelProgress::cleared).map(LevelProgress::id).toList();
        String next = levels.stream().filter(level -> !level.cleared()).map(LevelProgress::id).findFirst().orElse(null);
        List<String> unlocked = levels.stream()
                .filter(level -> level.cleared() || level.id().equals(next))
                .map(LevelProgress::id)
                .toList();

        return new PlayerProgress(cleared, unlocked, next, !levels.isEmpty() && next == null);
    }

    private record LevelProgress(String id, boolean cleared) {}
    record RunResult(String levelId, int levelVersion, long durationMs) {}
    record PlayerProgress(List<String> clearedLevelIds, List<String> unlockedLevelIds, String nextLevelId,
                          boolean campaignCompleted) {}
}
