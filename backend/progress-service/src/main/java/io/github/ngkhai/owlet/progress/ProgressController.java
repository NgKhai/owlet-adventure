package io.github.ngkhai.owlet.progress;

import java.util.List;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ProgressController {

    private final JdbcClient jdbc;
    private final SessionAuthentication authentication;

    ProgressController(JdbcClient jdbc, SessionAuthentication authentication) {
        this.jdbc = jdbc;
        this.authentication = authentication;
    }

    @GetMapping("/v1/me/progress")
    ResponseEntity<PlayerProgress> currentProgress(@RequestHeader HttpHeaders headers) {
        return authentication.findAccount(headers)
                .map(account -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(progressFor(account.id())))
                .orElseGet(SessionAuthentication::unauthorized);
    }

    private PlayerProgress progressFor(UUID accountId) {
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
    record PlayerProgress(List<String> clearedLevelIds, List<String> unlockedLevelIds, String nextLevelId,
                          boolean campaignCompleted) {}
}
