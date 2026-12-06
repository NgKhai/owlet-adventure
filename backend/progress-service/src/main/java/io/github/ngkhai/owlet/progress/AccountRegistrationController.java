package io.github.ngkhai.owlet.progress;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AccountRegistrationController {

    private static final Pattern USERNAME = Pattern.compile("[a-z0-9_]{3,24}");

    private final JdbcClient jdbc;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();

    AccountRegistrationController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @PostMapping("/v1/accounts")
    @ResponseStatus(HttpStatus.CREATED)
    CreatedAccount register(@RequestBody RegistrationRequest request) {
        String username = request.username() == null ? "" : request.username().strip().toLowerCase(Locale.ROOT);
        String password = request.password();
        if (!USERNAME.matcher(username).matches() || !validPassword(password)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }

        UUID id = jdbc.sql("""
                INSERT INTO account (username, password_hash)
                VALUES (:username, :passwordHash)
                ON CONFLICT (username) DO NOTHING
                RETURNING id
                """)
                .param("username", username)
                .param("passwordHash", passwords.encode(password))
                .query(UUID.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        return new CreatedAccount(id, username);
    }

    private static boolean validPassword(String password) {
        return password != null
                && !password.isBlank()
                && password.indexOf(0) < 0
                && password.codePointCount(0, password.length()) >= 12
                && StandardCharsets.UTF_8.newEncoder().canEncode(password)
                && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    record RegistrationRequest(String username, String password) {}

    record CreatedAccount(UUID id, String username) {}
}
