package io.github.ngkhai.owlet.leaderboard;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class LevelStatsController {

    private final JdbcClient jdbc;

    LevelStatsController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/v1/level-stats/{levelId}")
    LevelStats getLevelStats(@PathVariable("levelId") String levelId, @RequestParam("version") int version) {
        if (levelId.isBlank() || version < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "levelId must not be blank and version must be positive");
        }

        long completedRuns = jdbc.sql("""
                SELECT completed_runs
                FROM level_stats
                WHERE level_id = :levelId AND level_version = :version
                """)
                .param("levelId", levelId)
                .param("version", version)
                .query(Long.class)
                .optional()
                .orElse(0L);
        return new LevelStats(levelId, version, completedRuns);
    }

    record LevelStats(String levelId, int levelVersion, long completedRuns) {}
}
