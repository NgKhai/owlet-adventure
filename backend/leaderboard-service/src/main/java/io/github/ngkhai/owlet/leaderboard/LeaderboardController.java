package io.github.ngkhai.owlet.leaderboard;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class LeaderboardController {

    private final JdbcClient jdbc;

    LeaderboardController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/v1/leaderboards/{levelId}")
    Leaderboard getLeaderboard(
            @PathVariable("levelId") String levelId,
            @RequestParam("version") int version,
            @RequestParam(name = "limit", defaultValue = "20") int limit,
            @RequestParam(name = "offset", defaultValue = "0") int offset) {
        if (levelId.isBlank() || version < 1 || limit < 1 || limit > 100 || offset < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Expected a levelId, positive version, limit from 1 to 100 and nonnegative offset");
        }

        List<Entry> entries = jdbc.sql("""
                SELECT account_id, best_duration_ms,
                       RANK() OVER (ORDER BY best_duration_ms) AS rank
                FROM player_level_best
                WHERE level_id = :levelId AND level_version = :version
                ORDER BY best_duration_ms, account_id
                LIMIT :limit OFFSET :offset
                """)
                .param("levelId", levelId)
                .param("version", version)
                .param("limit", limit)
                .param("offset", offset)
                .query((row, rowNumber) -> new Entry(
                        row.getLong("rank"),
                        row.getObject("account_id", UUID.class),
                        row.getLong("best_duration_ms")))
                .list();
        return new Leaderboard(levelId, version, entries);
    }

    record Leaderboard(String levelId, int levelVersion, List<Entry> entries) {}

    record Entry(long rank, UUID accountId, long bestDurationMs) {}
}
