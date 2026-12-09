package io.github.ngkhai.owlet.progress;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AccountRegistrationController {

    private final JdbcClient jdbc;

    AccountRegistrationController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @PostMapping("/v1/accounts")
    @ResponseStatus(HttpStatus.CREATED)
    CreatedAccount register(@RequestBody RegistrationRequest request) {
        String username = AccountCredentials.normalizeUsername(request.username());
        String password = request.password();
        if (!AccountCredentials.valid(username, password)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }

        UUID id = jdbc.sql("""
                INSERT INTO account (username, password_hash)
                VALUES (:username, :passwordHash)
                ON CONFLICT (username) DO NOTHING
                RETURNING id
                """)
                .param("username", username)
                .param("passwordHash", AccountCredentials.PASSWORDS.encode(password))
                .query(UUID.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        return new CreatedAccount(id, username);
    }

    record RegistrationRequest(String username, String password) {}

    record CreatedAccount(UUID id, String username) {}
}
