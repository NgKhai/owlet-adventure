package io.github.ngkhai.owlet.progress;

import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class SessionController {

    private static final SecureRandom RANDOM = new SecureRandom();
    // Check BCrypt even for an unknown username to avoid a fast rejection path.
    private static final String UNKNOWN_ACCOUNT_HASH = AccountCredentials.PASSWORDS.encode(UUID.randomUUID().toString());

    private final JdbcClient jdbc;
    private final SessionAuthentication authentication;

    SessionController(JdbcClient jdbc, SessionAuthentication authentication) {
        this.jdbc = jdbc;
        this.authentication = authentication;
    }

    @PostMapping("/v1/sessions")
    ResponseEntity<CreatedSession> login(@RequestBody LoginRequest request) {
        String username = AccountCredentials.normalizeUsername(request.username());
        String password = request.password();
        if (!AccountCredentials.valid(username, password)) {
            throw invalidCredentials();
        }

        Account account = jdbc.sql("SELECT id, password_hash FROM account WHERE username = :username")
                .param("username", username)
                .query((row, rowNumber) -> new Account(row.getObject("id", UUID.class), row.getString("password_hash")))
                .optional()
                .orElse(null);
        String hash = account == null ? UNKNOWN_ACCOUNT_HASH : account.passwordHash();
        if (!AccountCredentials.PASSWORDS.matches(password, hash) || account == null) {
            throw invalidCredentials();
        }

        byte[] random = new byte[32];
        RANDOM.nextBytes(random);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        OffsetDateTime expiresAt = OffsetDateTime.now(ZoneOffset.UTC).plusHours(1);
        jdbc.sql("""
                INSERT INTO session (token_hash, account_id, expires_at)
                VALUES (:tokenHash, :accountId, :expiresAt)
                """)
                .param("tokenHash", SessionAuthentication.hashToken(token))
                .param("accountId", account.id())
                .param("expiresAt", expiresAt)
                .update();
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(new CreatedSession(token, expiresAt));
    }

    @GetMapping("/v1/sessions/current")
    ResponseEntity<SessionAuthentication.CurrentAccount> current(@RequestHeader HttpHeaders headers) {
        return authentication.findAccount(headers)
                .map(account -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(account))
                .orElseGet(SessionAuthentication::unauthorized);
    }

    @DeleteMapping("/v1/sessions/current")
    ResponseEntity<Void> signOut(@RequestHeader HttpHeaders headers) {
        return authentication.revoke(headers)
                ? ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build()
                : SessionAuthentication.unauthorized();
    }

    private static ResponseStatusException invalidCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    private record Account(UUID id, String passwordHash) {}

    record LoginRequest(String username, String password) {}

    record CreatedSession(String token, OffsetDateTime expiresAt) {}

}
