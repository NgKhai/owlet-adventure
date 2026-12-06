package io.github.ngkhai.owlet.progress;

import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class LevelCatalogController {

    private final JdbcClient jdbc;

    LevelCatalogController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/v1/levels")
    List<LevelEntry> listLevels() {
        return jdbc.sql("""
                SELECT level_id, version, sort_order
                FROM level
                ORDER BY sort_order, level_id, version
                """)
                .query((row, rowNumber) -> new LevelEntry(
                        row.getString("level_id"),
                        row.getInt("version"),
                        row.getInt("sort_order")))
                .list();
    }

    record LevelEntry(String levelId, int version, int sortOrder) {}
}
