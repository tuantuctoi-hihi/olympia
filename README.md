# 🏆 Đường Lên Đỉnh Olympia — Web Game

Web game show tri thức đầy đủ 4 phần thi, chạy trên Node.js + Socket.IO + SQLite.

## 🚀 Cài đặt & Chạy

```bash
cd olympia
npm install
node server.js
```

Server sẽ chạy tại **http://localhost:3000**

---

## 📺 Các Giao Diện

| Đường dẫn | Vai trò | Mô tả |
|---|---|---|
| `/` | Trang chủ | Điều hướng vào các giao diện |
| `/admin` | **Quản Trị** | Nhập câu hỏi, import Excel, tạo phòng chơi |
| `/mc` | **MC / Người Dẫn** | Điều hành trò chơi toàn bộ |
| `/player` | **Thí Sinh** | Tham gia thi đấu, buzz, trả lời |
| `/audience` | **Khán Giả** | Theo dõi bảng điểm và câu hỏi live |

---

## 🎮 Quy Trình Tổ Chức Trò Chơi

### 1. Chuẩn bị câu hỏi (Admin)
- Vào `/admin` → Tab **Câu Hỏi**: thêm thủ công
- Hoặc Tab **Import Excel**: tải file `.xlsx` có 4 sheet

### 2. Tạo phòng chơi (Admin)
- Tab **Trò Chơi** → Nhập tên → **Tạo Phòng** → ghi lại **Mã Phòng** (VD: `AB3F9C12`)

### 3. MC vào điều hành
- Vào `/mc` → nhập mã phòng → điều hành

### 4. Thí sinh tham gia
- Vào `/player` → nhập mã phòng + tên → vào chờ

### 5. Khán giả theo dõi
- Vào `/audience` → nhập mã phòng → xem live

---

## 📊 Format File Excel Import

File Excel cần có **4 sheet** với tên sheet:

| Tên Sheet | Phần Thi |
|---|---|
| `khoiding` hoặc `Khởi động` | Khởi Động |
| `vuotcnv` hoặc `VCNV` | Vượt Chướng Ngại Vật |
| `tangtoc` hoặc `Tăng tốc` | Tăng Tốc |
| `vedich` hoặc `Về đích` | Về Đích |

Mỗi sheet có các cột:

| Cột | Bắt buộc | Ghi chú |
|---|---|---|
| `question` / `câu hỏi` | ✅ | Nội dung câu hỏi |
| `answer` / `đáp án` | ✅ | Đáp án chính xác |
| `options` / `lựa chọn` | ❌ | Cho Về Đích, dùng `\|` ngăn cách |
| `time_limit` / `thời gian` | ❌ | Giây (mặc định 15) |
| `score` / `điểm` | ❌ | Điểm câu hỏi (mặc định 10) |
| `hint` / `gợi ý` | ❌ | Gợi ý cho MC/thí sinh |

---

## 🎯 4 Phần Thi

### 1. Khởi Động 🟦
- Mỗi thí sinh trả lời **4 câu hỏi** trong **15 giây**/câu
- MC lần lượt hỏi từng người
- Có thể xem gợi ý khi hết giờ

### 2. Vượt Chướng Ngại Vật 🔷
- Đoán **từ khoá** ẩn sau các gợi ý
- MC nhấn "Hiện chữ cái" để tiết lộ dần dần
- Thí sinh đoán từ khoá đầy đủ

### 3. Tăng Tốc 🟩
- Nhiều câu hỏi nhanh, ai **buzz trước** được trả lời
- Thí sinh nhấn nút **BUZZ** to trên màn hình
- Hàng buzz hiển thị cho MC và khán giả

### 4. Về Đích 🟧
- Câu hỏi **trắc nghiệm 4 lựa chọn**
- Mỗi thí sinh leo thang điểm riêng
- MC điều khiển chọn người trả lời

---

## ⚙️ Cấu Hình

Mặc định chạy port **3000**. Thay đổi qua biến môi trường:

```bash
PORT=8080 node server.js
```

Database lưu tại: `olympia/db/olympia.db` (SQLite tự động tạo)

---

## 🏗️ Công Nghệ

- **Backend**: Node.js + Express + Socket.IO
- **Database**: SQLite (qua sql.js — không cần native bindings)
- **Excel Import**: xlsx
- **Frontend**: Vanilla JS + CSS (không framework)
- **Real-time**: WebSocket qua Socket.IO
