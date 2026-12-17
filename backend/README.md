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

Trên Linux hoặc macOS, dùng `sh ./mvnw verify`. Sau lần build đầu, khởi động PostgreSQL trước khi chạy `progress-service`. Mở terminal riêng cho mỗi ứng dụng cần chạy.

```text
java -jar progress-service/target/progress-service-0.1.0-SNAPSHOT.jar
java -jar leaderboard-service/target/leaderboard-service-0.1.0-SNAPSHOT.jar
java -jar match-service/target/match-service-0.1.0-SNAPSHOT.jar
```

Health check trả về `{"status":"UP"}` khi ứng dụng đã khởi động. Có thể đặt biến môi trường `PORT` cho từng tiến trình để đổi cổng.

## PostgreSQL local

Từ thư mục `backend/`, mở Docker Desktop rồi chạy:

```text
docker compose up -d --wait
docker compose exec -T postgres psql -U owlet_progress -d owlet_progress -c "SELECT 1;"
```

Database `owlet_progress` có địa chỉ `127.0.0.1:5432`. Mật khẩu mặc định `owlet_local` dành cho local. Có thể đặt biến `OWLET_POSTGRES_PASSWORD` trước lần khởi tạo volume đầu tiên.

Khi `progress-service` khởi động, Flyway tạo bảng `level` và nạp 5 màn. Có thể kiểm tra từ thư mục `backend/`:

```text
docker compose exec -T postgres psql -U owlet_progress -d owlet_progress -c "SELECT level_id, version, sort_order FROM level ORDER BY sort_order;"
```

Sau khi `progress-service` khởi động, gọi `GET http://localhost:8081/v1/levels` để đọc danh mục từ PostgreSQL. API trả một mảng JSON theo thứ tự màn, với các trường `levelId`, `version` và `sortOrder`.

`progress-service` dùng cùng biến mật khẩu `OWLET_POSTGRES_PASSWORD` với Compose. Với PostgreSQL trên máy khác, có thể cấu hình JDBC URL bằng `OWLET_PROGRESS_DB_URL` và tên người dùng bằng `OWLET_PROGRESS_DB_USER`.

## Kafka local

Profile `kafka` chạy một broker Apache Kafka ở chế độ KRaft. Client trên máy dùng `127.0.0.1:9092`. Container cùng mạng Compose dùng `kafka:19092`. Topic và message được giữ trong volume `kafka-data`. [Ví dụ Compose của Apache Kafka](https://github.com/apache/kafka/blob/4.1.2/docker/examples/docker-compose-files/single-node/plaintext/docker-compose.yml)

Từ thư mục `backend/`, chạy broker và tạo topic.

```powershell
docker compose --profile kafka up -d --wait kafka
docker compose --profile kafka exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:19092 --create --if-not-exists --topic owlet.gameplay.v1 --partitions 1 --replication-factor 1
```

Gửi và đọc đúng một message thử bằng offset mới nhất của partition 0.

```powershell
$latest = docker compose --profile kafka exec -T kafka /opt/kafka/bin/kafka-get-offsets.sh --bootstrap-server kafka:19092 --topic owlet.gameplay.v1 --time -1
$offset = ($latest.Trim() -split ':')[-1]
'{"type":"SmokeTest","message":"owlet-kafka-local"}' | docker compose --profile kafka exec -T kafka /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server kafka:19092 --topic owlet.gameplay.v1
docker compose --profile kafka exec -T kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:19092 --topic owlet.gameplay.v1 --partition 0 --offset $offset --max-messages 1 --timeout-ms 15000
```

Dừng riêng broker bằng `docker compose --profile kafka stop kafka`.

### Publisher của progress-service

Bật publisher khi chạy `progress-service` với topic `owlet.gameplay.v1` đã tạo. Từ thư mục `backend/` trong PowerShell:

```powershell
$env:OWLET_OUTBOX_PUBLISHER_ENABLED = 'true'
java -jar progress-service/target/progress-service-0.1.0-SNAPSHOT.jar
```

Publisher kết nối `127.0.0.1:9092` theo mặc định. Dùng `OWLET_KAFKA_BOOTSTRAP_SERVERS` để đổi địa chỉ. Mỗi lượt quét đọc tối đa 50 sự kiện `LevelCompleted` đang chờ. Kafka key là ID tài khoản, header `eventType` là `LevelCompleted` và value là JSON từ outbox. Publisher điền `published_at` sau khi Kafka xác nhận gửi với `acks=all`. [Spring Kafka và KafkaTemplate](https://docs.spring.io/spring-kafka/reference/4.0/kafka/sending-messages.html)

Để thử gửi bù, giữ `progress-service` chạy, dừng Kafka rồi lưu một lượt thắng mới. API vẫn trả tiến độ và `published_at` của lượt mới còn `NULL`. Bật broker lại, đối chiếu `eventId` và `runId` trên topic, rồi kiểm tra `published_at` trong PostgreSQL.

```powershell
docker compose exec -T postgres psql -U owlet_progress -d owlet_progress -c "SELECT event_id, run_id, created_at, published_at FROM outbox ORDER BY created_at DESC LIMIT 5;"
```

Publisher mặc định tắt. Khi gửi thất bại, nó giữ sự kiện và thử lại sau 5 giây. Nếu tiến trình dừng sau khi Kafka nhận nhưng trước khi PostgreSQL ghi nhận, cùng `eventId` có thể được phát lại.

Từ thư mục `backend/`, chạy truy vấn PostgreSQL chỉ đọc để xem số event chờ phát và tuổi tính bằng giây của event cũ nhất.

```powershell
Get-Content -Raw ./ops/outbox-backlog.sql | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -P null=NULL -U owlet_progress -d owlet_progress -f -
```

`pending_events` đếm các dòng chưa có `published_at`. Khi hàng đợi trống, `pending_events` là `0` và `oldest_pending_age_seconds` là `NULL`.

### Consumer thống kê lượt thắng

`leaderboard-service` dùng database `owlet_leaderboard` riêng trên PostgreSQL local. Tạo role và database một lần từ thư mục `backend/`:

```powershell
docker compose up -d --wait postgres
@'
CREATE ROLE owlet_leaderboard LOGIN PASSWORD 'owlet_local';
CREATE DATABASE owlet_leaderboard OWNER owlet_leaderboard;
'@ | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U owlet_progress -d postgres
```

Flyway tạo `processed_event`, `level_stats` và `player_level_best` khi service khởi động. Cấu hình kết nối qua `OWLET_LEADERBOARD_DB_URL`, `OWLET_LEADERBOARD_DB_USER` và `OWLET_LEADERBOARD_DB_PASSWORD`. Khi topic đã sẵn sàng, bật hai consumer:

```powershell
$env:OWLET_LEADERBOARD_CONSUMER_ENABLED = 'true'
java -jar leaderboard-service/target/leaderboard-service-0.1.0-SNAPSHOT.jar
```

Consumer group `level-stats-v1` đọc `owlet.gameplay.v1`. Một câu SQL ghi dấu `eventId` và tăng số lượt thắng theo `(level_id, level_version)`. Offset được commit sau khi SQL thành công. Consumer thử lại khi ghi database thất bại. [Chế độ commit offset của Spring Kafka](https://docs.spring.io/spring-kafka/reference/4.0/kafka/receiving-messages/message-listener-container.html)

Group `player-level-best-v1` đọc cùng topic với offset riêng. Với mỗi `(level_id, level_version, account_id)`, group ghi dấu sự kiện và chỉ cập nhật `best_duration_ms` khi có thời gian nhanh hơn. Khi khởi chạy lần đầu, group đọc lại các sự kiện còn được Kafka lưu.

```powershell
docker compose exec -T postgres psql -U owlet_leaderboard -d owlet_leaderboard -c "SELECT level_id, level_version, completed_runs FROM level_stats ORDER BY level_id, level_version;"
```

### API tổng lượt thắng

Gọi `GET /v1/level-stats/{levelId}?version={version}` trên `leaderboard-service` (cổng mặc định `8082`).

```powershell
curl.exe "http://localhost:8082/v1/level-stats/level-01?version=1"
```

```json
{"levelId":"level-01","levelVersion":1,"completedRuns":3}
```

API đọc trực tiếp từ `level_stats`. Nếu bảng chưa có dòng cho mã màn và phiên bản được yêu cầu, API trả HTTP `200` với `completedRuns: 0`. Tham số `version` bắt buộc là số nguyên dương, nếu thiếu hoặc không hợp lệ API trả HTTP `400`. Khi consumer đang chạy, số liệu cập nhật sau khi consumer xử lý sự kiện.

### API bảng xếp hạng theo màn

Gọi `GET /v1/leaderboards/{levelId}?version={version}` trên `leaderboard-service` (cổng mặc định `8082`). API đọc kỷ lục đã được consumer lưu vào `player_level_best`.

```powershell
curl.exe "http://localhost:8082/v1/leaderboards/level-01?version=1&limit=20&offset=0"
```

```json
{
  "levelId": "level-01",
  "levelVersion": 1,
  "entries": [
    {"rank": 1, "accountId": "00000000-0000-4000-8000-000000000001", "bestDurationMs": 10000},
    {"rank": 1, "accountId": "00000000-0000-4000-8000-000000000002", "bestDurationMs": 10000},
    {"rank": 3, "accountId": "00000000-0000-4000-8000-000000000003", "bestDurationMs": 12000}
  ]
}
```

Cùng thời gian thì cùng hạng. API dùng `accountId` để giữ thứ tự ổn định giữa các dòng đồng hạng và tính hạng trên toàn bộ bảng trước khi phân trang. `limit` mặc định là 20 và nhận giá trị từ 1 đến 100. `offset` là số dòng bỏ qua, mặc định là 0. Trang hoặc cặp màn và phiên bản chưa có dữ liệu trả `200` với `entries: []`. Thiếu `version` hoặc truyền tham số phân trang hay phiên bản không hợp lệ trả `400`.

## Đăng nhập

Gửi JSON gồm `username` và `password` tới `POST /v1/sessions`. Thông tin đúng trả HTTP `201` cùng `token` và `expiresAt` (UTC, sau một giờ). Sai thông tin trả `401`. Phản hồi chứa token có `Cache-Control: no-store`, còn PostgreSQL lưu bản băm SHA-256 của token.

Gửi `Authorization: Bearer <token>` tới `GET /v1/sessions/current`. Phiên còn hiệu lực trả HTTP `200` cùng `id` và `username` của tài khoản. Thiếu token, token không hợp lệ hoặc hết hạn đều trả `401`.

Gửi `DELETE /v1/sessions/current` cùng Bearer token để đăng xuất. Thu hồi thành công trả `204`. Token thiếu, hết hạn hoặc đã thu hồi trả `401`. Các phiên khác của cùng tài khoản vẫn dùng được.

## Đọc tiến độ

Gửi cùng Bearer token tới `GET /v1/me/progress`. Tài khoản mới nhận HTTP `200` với dữ liệu sau.

```json
{
  "clearedLevelIds": [],
  "unlockedLevelIds": ["level-01"],
  "nextLevelId": "level-01",
  "campaignCompleted": false
}
```

Danh sách màn theo thứ tự danh mục. Các màn đã thắng và màn chưa thắng đầu tiên được mở. Khi đã thắng đủ các màn, `nextLevelId` là `null` và `campaignCompleted` là `true`. Flyway V4 tạo bảng `level_clear` để lưu lần hoàn thành đầu tiên theo tài khoản và mã màn, kèm phiên bản đã chơi.

## Ghi lượt qua màn

Gửi `PUT /v1/me/runs/{runId}` cùng Bearer token. Client tạo một UUID cho mỗi lượt và dùng lại UUID đó khi gửi lại kết quả. Ví dụ nội dung yêu cầu khi qua màn đầu.

```json
{"levelId":"level-01","levelVersion":1,"durationMs":12400}
```

| HTTP | Kết quả |
|---|---|
| `200` | Trả tiến độ hiện tại, cùng định dạng với `GET /v1/me/progress`. Gửi lại cùng UUID và nội dung chỉ lưu một lượt cho tài khoản. |
| `400` | UUID hoặc dữ liệu sai định dạng, hoặc mã màn và phiên bản không có trong danh mục. |
| `401` | Phiên đăng nhập thiếu, không hợp lệ hoặc hết hạn. |
| `409` | Màn còn khóa, hoặc UUID đã được dùng với kết quả khác trong cùng tài khoản. |

Flyway V5 tạo bảng `solo_run`. Backend lưu lượt và đánh dấu qua màn trong cùng giao dịch PostgreSQL. Chơi lại với UUID mới lưu thêm lượt và giữ thời điểm thắng đầu tiên.

Flyway V6 tạo bảng `outbox`. Mỗi lượt mới ghi một sự kiện `LevelCompleted` cùng giao dịch với lượt chơi và tiến độ. Sự kiện chờ phát có `published_at` là `NULL`. Gửi lại cùng UUID và nội dung giữ nguyên sự kiện đã có.

`docker compose down` dừng và gỡ container, giữ dữ liệu trong volume `owlet-backend_postgres-data`. Tùy chọn `-v` xóa volume và dữ liệu.
