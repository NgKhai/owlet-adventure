package io.github.ngkhai.owlet.progress;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Pattern;

import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

final class AccountCredentials {

    private static final Pattern USERNAME = Pattern.compile("[a-z0-9_]{3,24}");
    static final BCryptPasswordEncoder PASSWORDS = new BCryptPasswordEncoder();

    private AccountCredentials() {}

    static String normalizeUsername(String username) {
        return username == null ? "" : username.strip().toLowerCase(Locale.ROOT);
    }

    static boolean valid(String username, String password) {
        return USERNAME.matcher(username).matches()
                && password != null
                && !password.isBlank()
                && password.indexOf(0) < 0
                && password.codePointCount(0, password.length()) >= 12
                && StandardCharsets.UTF_8.newEncoder().canEncode(password)
                && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }
}
