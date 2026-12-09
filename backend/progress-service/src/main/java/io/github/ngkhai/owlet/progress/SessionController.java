package io.github.ngkhai.owlet.progress;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class SessionController {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern BEARER_TOKEN = Pattern.compile("(?i:Bearer) +([A-Za-z0-9_-]{43})");
    // Check BCrypt even for an unknown username to avoid a fast rejection path.
    private static final String UNKNOWN_ACCOUNT_HASH = AccountCredentials.PASSWORDS.encode(UUID.randomUUID().toString());

    private final JdbcClient jdbc;

    SessionController(JdbcClient jdbc) {
        this.jdbc = jdbc;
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
                .param("tokenHash", hashToken(token))
                .param("accountId", account.id())
                .param("expiresAt", expiresAt)
                .update();
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(new CreatedSession(token, expiresAt));
    }

    @GetMapping("/v1/sessions/current")
    ResponseEntity<CurrentAccount> current(@RequestHeader HttpHeaders headers) {
        var authorization = headers.get(HttpHeaders.AUTHORIZATION);
        if (authorization == null || authorization.size() != 1) {
            return unauthorizedSession();
        }
        var bearer = BEARER_TOKEN.matcher(authorization.getFirst());
        if (!bearer.matches()) {
            return unauthorizedSession();
        }

        return jdbc.sql("""
                SELECT account.id, account.username
                FROM session
                JOIN account ON account.id = session.account_id
                WHERE session.token_hash = :tokenHash AND session.expires_at > CURRENT_TIMESTAMP
                """)
                .param("tokenHash", hashToken(bearer.group(1)))
                .query((row, rowNumber) -> new CurrentAccount(row.getObject("id", UUID.class), row.getString("username")))
                .optional()
                .map(account -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(account))
                .orElseGet(SessionController::unauthorizedSession);
    }

    private static ResponseEntity<CurrentAccount> unauthorizedSession() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .header(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
                .cacheControl(CacheControl.noStore())
                .build();
    }

    private static ResponseStatusException invalidCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    private static byte[] hashToken(String token) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    private record Account(UUID id, String passwordHash) {}

    record LoginRequest(String username, String password) {}

    record CreatedSession(String token, OffsetDateTime expiresAt) {}

    record CurrentAccount(UUID id, String username) {}
}
