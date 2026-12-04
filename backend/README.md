# Owlet Adventure Backend

Ba ứng dụng Spring Boot dùng Java 21 và chung Maven Wrapper. Mỗi ứng dụng tạo một JAR chạy độc lập.

| Ứng dụng | Cổng mặc định | Health check |
|---|---:|---|
| progress-service | 8081 | http://localhost:8081/actuator/health |
| leaderboard-service | 8082 | http://localhost:8082/actuator/health |
| match-service | 8083 | http://localhost:8083/actuator/health |

Từ thư mục `backend/`, build cả ba ứng dụng trên Windows.

```powershell
.\mvnw.cmd verify
```

Trên Linux hoặc macOS, dùng `sh ./mvnw verify`. Sau lần build đầu, mở terminal riêng cho mỗi ứng dụng cần chạy.

```text
java -jar progress-service/target/progress-service-0.1.0-SNAPSHOT.jar
java -jar leaderboard-service/target/leaderboard-service-0.1.0-SNAPSHOT.jar
java -jar match-service/target/match-service-0.1.0-SNAPSHOT.jar
```

Health check trả về `{"status":"UP"}` khi ứng dụng đã khởi động. Có thể đặt biến môi trường `PORT` cho từng tiến trình để đổi cổng. Khung hiện tại chạy trực tiếp bằng JDK. PostgreSQL và Kafka sẽ được cấu hình cùng các tính năng dùng chúng.
