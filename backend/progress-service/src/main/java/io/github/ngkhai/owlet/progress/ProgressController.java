package io.github.ngkhai.owlet.progress;

import java.util.UUID;

import io.github.ngkhai.owlet.progress.ProgressService.PlayerProgress;
import io.github.ngkhai.owlet.progress.ProgressService.RunResult;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

@RestController
class ProgressController {

    private final ProgressService progress;
    private final SessionAuthentication authentication;

    ProgressController(ProgressService progress, SessionAuthentication authentication) {
        this.progress = progress;
        this.authentication = authentication;
    }

    @GetMapping("/v1/me/progress")
    ResponseEntity<PlayerProgress> currentProgress(@RequestHeader HttpHeaders headers) {
        return authentication.findAccount(headers)
                .map(account -> progressResponse(progress.progressFor(account.id())))
                .orElseGet(SessionAuthentication::unauthorized);
    }

    @PutMapping("/v1/me/runs/{runId}")
    ResponseEntity<PlayerProgress> saveRun(@RequestHeader HttpHeaders headers, @PathVariable UUID runId,
                                           @RequestBody JsonNode body) {
        return authentication.findAccount(headers)
                .map(account -> progressResponse(progress.saveRun(account.id(), runId, parseRun(body))))
                .orElseGet(SessionAuthentication::unauthorized);
    }

    private static RunResult parseRun(JsonNode body) {
        JsonNode levelId = body.path("levelId");
        JsonNode version = body.path("levelVersion");
        JsonNode duration = body.path("durationMs");
        if (!levelId.isString() || levelId.stringValue().isBlank()
                || !version.isIntegralNumber() || !version.canConvertToInt() || version.intValue() <= 0
                || !duration.isIntegralNumber() || !duration.canConvertToLong() || duration.longValue() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid run data");
        }
        return new RunResult(levelId.stringValue(), version.intValue(), duration.longValue());
    }

    private static ResponseEntity<PlayerProgress> progressResponse(PlayerProgress result) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }
}
