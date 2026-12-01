# Owlet Adventure

Owlet Adventure là game platformer 2D chơi đơn với đồ họa pixel. Bạn di chuyển qua **5 màn**, nhảy qua địa hình và bẫy, chiến đấu với kẻ địch rồi mở màn tiếp theo. Repository chứa bản desktop viết bằng **Java Swing** và bản trình duyệt viết bằng **TypeScript, Phaser 3 và Vite**.

![Gameplay bản web ở màn 1, với thuyền, vách đá, bẫy gai và thanh máu](docs/images/gameplay-level-1.png)

## Chạy game

### Trình duyệt

Cần **Node.js 24** và npm. Từ thư mục gốc của repo:

```sh
cd web-phaser
npm ci
npm run dev
```

Mở địa chỉ Vite in trong terminal, thường là [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Trong cùng thư mục, `npm run build` tạo bản tĩnh trong `dist/`.

### Java desktop

Cài **JDK 21** và thêm `java`, `javac` vào `PATH`. Chạy từ thư mục gốc trong **CMD hoặc PowerShell**:

```bat
javac -d out -sourcepath src src/main/MainClass.java
java -cp "out;res" main.MainClass
```

Trên macOS hoặc Linux, dùng `java -cp "out:res" main.MainClass` ở dòng thứ hai. Thư mục `res` phải nằm trên classpath để Java tải bản đồ, ảnh và âm thanh.

## Điều khiển

| Phím hoặc chuột | Thao tác |
| --- | --- |
| `A` / `D` | Đi trái / phải |
| `Space` | Nhảy |
| Chuột trái | Đánh thường |
| Chuột phải | Tung đòn mạnh khi đủ năng lượng |
| `Esc` | Tạm dừng hoặc tiếp tục khi đang chơi |

![Gameplay bản web ở màn 5, với nền nổi, kẻ địch và thùng vật phẩm](docs/images/gameplay-level-5.png)

## Cấu trúc dự án

| Vị trí | Vai trò |
| --- | --- |
| [`src/main/`](src/main/) | Điểm vào `MainClass`, vòng lặp game, cửa sổ Swing và chuyển đổi tọa độ khi resize. |
| [`src/gamestates/`](src/gamestates/) và [`src/ui/`](src/ui/) | Menu, Options, Credits, trạng thái chơi và giao diện tạm dừng, thua, qua màn. |
| [`src/levels/`](src/levels/), [`src/entities/`](src/entities/) và [`src/objects/`](src/objects/) | Tải màn, điều khiển nhân vật, hành vi kẻ địch, bẫy, vật phẩm và đạn. |
| [`res/`](res/) | Bản đồ, sprite, hình giao diện, nhạc và hiệu ứng âm thanh của bản Java. |
| [`web-phaser/src/`](web-phaser/src/) | `main.ts` kết nối Phaser với các module gameplay như `player.ts`, `movement.ts`, `collision.ts`, `enemy.ts` và `objects.ts`. |
| [`web-phaser/assets/`](web-phaser/assets/) và [`web-phaser/test/`](web-phaser/test/) | Tài nguyên được dùng trên web và các ca kiểm thử, trong đó có fixture Java để đối chiếu. |

**Vòng lặp game.** Java cập nhật gameplay ở 200 bước/giây. Bản web giữ bước mô phỏng 5 ms và để Phaser vẽ theo nhịp trình duyệt. Hai bản dùng khung logic 1664×896, giữ tỷ lệ và căn giữa khi đổi kích thước cửa sổ.

**Dữ liệu màn chơi.** Các ảnh PNG trong [`res/lvls/`](res/lvls/) là bản đồ dữ liệu. Kênh đỏ mã hóa ô địa hình, kênh xanh lá xác định kẻ địch hoặc điểm xuất phát, và kênh xanh dương xác định vật thể. [`Level.java`](src/levels/Level.java) và [`level.ts`](web-phaser/src/level.ts) đọc cùng định dạng để hai bản dùng chung dữ liệu màn.

**Phạm vi hiện tại.** Hai bản chạy độc lập ở phía người chơi. Repo hiện chưa có backend, tài khoản, lưu tiến độ trực tuyến hay multiplayer. Mã Java là mốc đối chiếu cho bản web. Một số cảnh có thể vẫn lệch pixel khi render ở các kích thước cửa sổ khác nhau.

## Kiểm thử bản web

Từ `web-phaser/`, chạy `npm test`. Bộ test cần cả Node.js và JDK, với `java` và `javac` trong `PATH`. Hãy chạy từ bản clone đầy đủ vì một số test dùng `src/` và `res/` của bản Java. Các ca đối chiếu bao phủ dữ liệu của năm màn, chuyển động, va chạm, chiến đấu và một số quy tắc lấy mẫu ảnh.

## Ghi công

- Tham khảo mã nền Java từ [Platformer Tutorial của Kaarin Gaming](https://www.kaaringaming.com/platformer-tutorial).
- Đồ họa pixel từ bộ [Pirate Bomb của Pixel Frog](https://pixelfrog-assets.itch.io/pirate-bomb), phát hành theo CC0.
