# Lọc dữ liệu trước khi dùng AI

Một tệp `loc-du-lieu.html`, mở bằng Chrome hoặc Edge (bản 109 trở lên), không cần cài đặt hay kết nối mạng.
Mọi ví dụ trong thư mục này đều là dữ liệu bịa.

> **Không đưa danh mục thật, văn bản thật hay tệp `.ldl` vào kho mã này.**

## Cách dùng
1. Chép `loc-du-lieu.html` vào máy nội bộ.
2. Thẻ **Danh mục**: tải tệp mẫu, điền bằng Excel, nhập vào, rồi lưu thành tệp có mật khẩu. Xoá tệp Excel chưa mã hoá.
3. Thẻ **Lọc văn bản**: dán chữ hoặc mở tệp, xem lại, xác nhận, rồi sao chép bản đã lọc.
4. Thẻ **Khôi phục**: dán câu trả lời của AI để thay mã về nội dung thật.

## Quy tắc
- Có dấu chỉ độ mật, dấu lưu hành nội bộ hoặc mục "Cấm": không tạo bản đã lọc.
- Mục "Che" và dữ liệu cá nhân: thay bằng mã như `[NGUOI_1]`.
- Chưa nạp danh mục, hoặc văn bản dùng phông TCVN3/VNI: không cho xuất.

## Giới hạn
- Không đọc PDF, ảnh, bản quét, dấu mực, chữ viết tay, tệp `.doc`/`.xls` cũ.
- Có thể bỏ sót tên hoặc địa chỉ viết khác thường, và không hiểu nội dung suy ra từ ngữ cảnh. Người dùng phải đọc lại.
- Mã hoá bảo vệ tệp danh mục, không bảo vệ khi máy đã nhiễm mã độc hoặc khi danh mục đang mở.

## Sửa mã
`node --test test/*.test.js` để kiểm thử, `node build.js` để đóng gói lại.
