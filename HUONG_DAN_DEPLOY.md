# Hướng Dẫn Triển Khai & Kết Nối Web Trắc Nghiệm Trực Tuyến

Ứng dụng chạy hoàn toàn miễn phí theo mô hình **Serverless** gồm:
- **Frontend (GitHub Pages)**: `index.html`, `admin.html`, `style.css`, `app.js`, `questions.json`
- **Backend & Cơ sở dữ liệu (Google Sheets + Google Apps Script)**: `google_apps_script.gs`

---

## 1. Tạo bảng tính Google Sheets chuẩn cột

1. Truy cập [Google Sheets](https://sheets.google.com) và tạo một bảng tính mới (ví dụ đặt tên: `QuanLy_TracNghiem_Online`).
2. Tạo 2 trang tính (sheet) bắt buộc ở thanh dưới cùng (đặt **đúng tên viết hoa không dấu**):

### Sheet 1: `CAUHOI` (Dòng 1 là tiêu đề cột)

| STT | CauHoi | A | B | C | D | DapAnDung | GiaiThich |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Đơn vị nhỏ nhất biểu diễn thông tin là gì? | Byte | Bit | KB | MB | B | 1 Byte = 8 Bit |

### Sheet 2: `KETQUA` (Dòng 1 là tiêu đề cột)

| ThoiGianNop | HoTen | Lop | SoCauDung | TongCau | Diem | ThoiGianLamBai | ChiTietBaiLam |
| --- | --- | --- | --- | --- | --- | --- | --- |

### Sheet 3 (Tùy chọn): `CAUHINH`

Nếu muốn đổi tên bài thi, thời gian làm bài hoặc bật/tắt xáo trộn trực tiếp trên Google Sheets mà không cần sửa code, tạo thêm sheet `CAUHINH`:

| Khoa | GiaTri |
| --- | --- |
| TenBaiThi | Kiểm Tra Trắc Nghiệm 15 Phút |
| MoTa | Học sinh điền đúng họ tên và lớp trước khi làm bài. |
| ThoiGianPhut | 15 |
| XaoTronCauHoi | TRUE |
| XaoTronDapAn | TRUE |
| ChoXemDapAn | TRUE |
| DanhSachLop | 6A, 6B, 6C, 7A, 7B |

> **Mẹo nhanh:** Bạn không cần gõ tay từng cột! Sau khi dán code ở Bước 2, chỉ cần chạy hàm `khoiTaoSheetMau` một lần để tự động sinh đủ cả 3 sheet chuẩn cấu trúc.

---

## 2. Dán mã Apps Script & Xuất bản Web App

1. Trong file Google Sheets vừa tạo, chọn menu **Tiện ích mở rộng (Extensions)** → **Apps Script**.
2. Xóa toàn bộ đoạn code mẫu `function myFunction() {}` đang có.
3. Mở file `google_apps_script.gs` trong thư mục dự án, sao chép toàn bộ nội dung và dán vào trình soạn thảo Apps Script, sau đó nhấn **Lưu (Ctrl + S)**.
4. *(Tùy chọn)* Ở thanh công cụ phía trên, chọn hàm `khoiTaoSheetMau` rồi nhấn **Chạy (Run)** → cấp quyền truy cập để tự tạo sẵn các sheet `CAUHOI`, `KETQUA`, `CAUHINH`.
5. Nhấn nút **Triển khai (Deploy)** ở góc phải trên → chọn **Triển khai mới (New deployment)**.
6. Ở biểu tượng bánh răng *Chọn loại*, chọn **Ứng dụng web (Web app)** và cấu hình đúng 2 mục quan trọng:
   - **Thực thi dưới tên (Execute as):** `Tôi (Me)`
   - **Người có quyền truy cập (Who has access):** `Bất kỳ ai (Anyone)`
7. Nhấn **Triển khai (Deploy)** → Cấp quyền truy cập Google (nếu hiện cảnh báo *"Google chưa xác minh ứng dụng này"*, chọn **Nâng cao (Advanced)** → **Đi tới ... (không an toàn)** → **Cho phép**).
8. Sao chép đường link **URL ứng dụng web** (có dạng `https://script.google.com/macros/s/.../exec`).

---

## 3. Gắn link API vào `app.js` và link Sheets vào `admin.html`

1. Mở file `app.js`, tìm dòng `GOOGLE_SCRIPT_URL` ở đầu file và dán URL Web App vào:
   ```js
   GOOGLE_SCRIPT_URL: "https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec",
   ```
2. Mở file `admin.html`, tìm dòng `GOOGLE_SHEET_URL` trong thẻ `<script>` và dán URL bảng tính Google Sheets của bạn vào để dùng nút mở nhanh:
   ```js
   GOOGLE_SHEET_URL: "https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit"
   ```
3. Đẩy thay đổi lên GitHub để GitHub Pages tự động cập nhật:
   ```powershell
   git add app.js admin.html
   git commit -m "Cap nhat URL Google Apps Script va Google Sheets"
   git push
   ```

---

## 4. Cách sử dụng trang giáo viên (`admin.html`) để chia sẻ mã QR

1. Mở link trang giáo viên: `https://<username>.github.io/web-trac-nghiem-online/admin.html`.
2. Ô **Đường dẫn bài thi** sẽ tự động lấy đúng link trang học sinh.
3. Nhập tên lớp vào ô **Tên lớp** (ví dụ: `6A`). Link tự động đổi thành `...?lop=6A` và mã QR tự cập nhật tức thì.
4. Chọn thao tác phù hợp:
   - **Sao chép đường link**: Gửi nhanh vào nhóm Zalo / Messenger của lớp.
   - **Phóng to toàn màn hình**: Hiển thị mã QR lớn (`450x450px`) kèm đường link chữ to trên nền trắng để chiếu lên Tivi/máy chiếu cho cả lớp quét.
   - **Tải ảnh QR (.png)**: Tải ảnh mã QR sắc nét để in giấy hoặc chèn vào slide PowerPoint.

---

## 5. Xử lý sự cố thường gặp

- **Học sinh vẫn thấy bộ câu hỏi mẫu (`questions.json`):** Kiểm tra lại xem `GOOGLE_SCRIPT_URL` trong `app.js` đã kết thúc bằng `/exec` chưa, và sheet `CAUHOI` đã có ít nhất 1 câu hỏi chưa.
- **Sửa code trong Apps Script nhưng web không cập nhật:** Mỗi lần sửa code `.gs`, cần vào **Triển khai → Quản lý triển khai → Chỉnh sửa (biểu tượng cây bút) → Phiên bản mới (New version) → Triển khai**. URL `/exec` sẽ giữ nguyên.
- **Nộp bài báo lỗi mạng:** Học sinh chỉ cần nhấn nút **Thử gửi lại** ngay trên màn hình kết quả mà không cần làm lại bài.
