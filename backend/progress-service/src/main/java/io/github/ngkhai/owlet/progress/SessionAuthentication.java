package io.github.ngkhai.owlet.progress;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class SessionAuthentication {

    private static final Pattern BEARER_TOKEN = Pattern.compile("(?i:Bearer) +([A-Za-z0-9_-]{43})");

    private final JdbcClient jdbc;

    SessionAuthentication(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    Optional<CurrentAccount> findAccount(HttpHeaders headers) {
        var tokenHash = bearerHash(headers);
        if (tokenHash.isEmpty()) {
            return Optional.empty();
        }

        return jdbc.sql("""
                SELECT account.id, account.username
                FROM session
                JOIN account ON account.id = session.account_id
                WHERE session.token_hash = :tokenHash AND session.expires_at > CURRENT_TIMESTAMP
                """)
                .param("tokenHash", tokenHash.get())
                .query((row, rowNumber) -> new CurrentAccount(row.getObject("id", UUID.class), row.getString("username")))
                .optional();
    }

    boolean revoke(HttpHeaders headers) {
        var tokenHash = bearerHash(headers);
        return tokenHash.isPresent() && jdbc.sql("""
                DELETE FROM session WHERE token_hash = :tokenHash AND expires_at > CURRENT_TIMESTAMP
                """)
                .param("tokenHash", tokenHash.get())
                .update() == 1;
    }

    private static Optional<byte[]> bearerHash(HttpHeaders headers) {
        var authorization = headers.get(HttpHeaders.AUTHORIZATION);
        if (authorization == null || authorization.size() != 1) {
            return Optional.empty();
        }
        var bearer = BEARER_TOKEN.matcher(authorization.getFirst());
        return bearer.matches() ? Optional.of(hashToken(bearer.group(1))) : Optional.empty();
    }

    static <T> ResponseEntity<T> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .header(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
                .cacheControl(CacheControl.noStore())
                .build();
    }

    static byte[] hashToken(String token) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    record CurrentAccount(UUID id, String username) {}
}
