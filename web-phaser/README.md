# Owlet Adventure — bản web

Cần Node.js 24 và npm. Từ thư mục gốc của project:

```sh
cd web-phaser
npm ci
npm run dev
```

Mở địa chỉ được in trong terminal (mặc định là http://127.0.0.1:5173/).

Để thử đăng ký, khởi động PostgreSQL và `progress-service` theo [hướng dẫn backend](../backend/README.md), rồi chọn **SIGN IN** và **Create an account**. Vite chuyển yêu cầu `POST /v1/accounts` tới backend tại `127.0.0.1:8081`. Khi phục vụ bản build trên máy chủ, cấu hình reverse proxy cùng origin cho đường dẫn này. Bạn có thể chọn **PLAY** ngay từ menu khi backend đang dừng.

Chọn **SIGN IN** để đăng nhập với tài khoản đã tạo. Web xác minh phiên qua `GET /v1/sessions/current` và hiển thị tên tài khoản ở menu. Token chỉ nằm trong bộ nhớ của tab. Khi phiên hết hạn hoặc bạn tải lại trang, game trở về chế độ khách. Reverse proxy của bản triển khai cần chuyển tiếp cả `/v1/sessions` và `/v1/sessions/current`.

Khi chơi bằng tài khoản, game gửi kết quả lúc qua màn. Sau khi tải lại trang và đăng nhập, **Continue** mở màn chưa thắng đầu tiên theo tiến độ máy chủ. Các kết quả đang chờ được giữ trong bộ nhớ trình duyệt theo từng tài khoản để gửi lại khi mở menu, đăng nhập hoặc kết nối trở lại. Reverse proxy cần chuyển tiếp thêm `/v1/me/progress` và `/v1/me/runs/*` qua HTTPS.

Chọn **Sign Out** để trở về chế độ khách. Phaser giữ các lượt đang chờ cho đúng tài khoản và yêu cầu backend thu hồi phiên hiện tại. Nếu mất kết nối, Phaser vẫn đăng xuất trên tab và báo rằng chưa xác nhận thu hồi phiên máy chủ.

Khung và nút đăng ký dùng sprite menu của game. Hai sprite viền ô nhập đến từ bộ [Pixemith Free Pixel UI Pack](https://arslaneren-dev.itch.io/free-pixel-ui-pack) của ArslanEren-Dev. Giấy phép CC0 gốc nằm trong `assets/registration-ui/`.

Điều khiển: **A/D** để di chuyển, **Space** để nhảy, chuột trái để đánh, chuột phải để dùng đòn mạnh và **Esc** để tạm dừng.

```sh
npm run build
npm test
```

Lệnh test cần thêm JDK với `java` và `javac` trong PATH, cùng thư mục source Java và `res` ở project gốc để đối chiếu hành vi.
