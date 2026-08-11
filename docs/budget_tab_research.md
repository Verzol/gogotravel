# Research: UI/UX Design cho Tab Budget trong Ứng dụng Gogotravel

## 1. Tổng quan & Mục tiêu
Tính năng **Budget (Ngân sách & Chi phí)** trong một ứng dụng du lịch thường là nơi "nhạy cảm" và dễ gây bối rối nhất cho người dùng, đặc biệt là khi đi du lịch nhóm. Mục tiêu của tab Budget trong Gogotravel là:
- Mang lại trải nghiệm ghi nhận chi phí **nhanh chóng, ít thao tác nhất có thể** (để không làm gián đoạn trải nghiệm du lịch).
- Giữ sự **minh bạch và công bằng** khi chia sẻ chi phí (split bills) giữa các thành viên.
- Cung cấp **cái nhìn tổng quan, trực quan** về tình hình tài chính của chuyến đi.

*(Nghiên cứu này được tổng hợp và phân tích dựa trên user journey của các ứng dụng hàng đầu như Wanderlog, Splitwise và các case study về Travel App UX trên Medium/Behance).*

---

## 2. Hành trình Người dùng (User Journey)
Hành trình sử dụng tab Budget cần được thiết kế sát với thực tế đi du lịch nhóm (đặc biệt phù hợp với thói quen "góp quỹ chung" của người Việt), bao gồm 4 bước chính:

### Bước 1: Tham khảo & Lên Plan Tổng Quát (Estimate & Plan)
*Đây là lúc nhóm bắt đầu bàn bạc để chốt chi phí dự kiến.*
- **Tham khảo giá & Lập kế hoạch:** Người dùng có thể tìm kiếm, tham khảo giá các dịch vụ (khách sạn, vé tham quan, ăn uống) và thêm vào một bản kế hoạch dự toán (Draft Plan).
- **Hệ thống tự động Split (Chia tiền dự tính):** Dựa trên bản kế hoạch tổng quát, hệ thống tính toán ngay chi phí dự kiến cho mỗi thành viên. Nhóm nhìn vào con số này để "chốt" ngân sách và chuẩn bị tiền.

### Bước 2: Chi tiêu các khoản trả trước (Pre-trip Expenses)
*Sau khi chốt plan, nhóm bắt đầu đặt cọc các dịch vụ quan trọng.*
- **Thanh toán vé, phòng:** Ghi nhận các khoản lớn cần trả trước chuyến đi như vé máy bay, tiền cọc khách sạn.
- **Xác nhận người chi trả:** Hệ thống ghi nhận rõ ràng ai là người đã đứng ra thanh toán (ứng trước) khoản này cho cả nhóm để làm cơ sở bù trừ sau này.

### Bước 3: Trong chuyến đi (During Trip) - Quản lý Quỹ Chung & Chi Ứng
*Thói quen phổ biến nhất là đóng một cục tiền vào quỹ chung cho "Thủ quỹ" cầm, tuy nhiên sẽ luôn phát sinh các khoản cá nhân phải tự ứng.*
- **Đóng Quỹ Chung (Shared Fund):** Các thành viên chuyển khoản góp quỹ. Thủ quỹ có tính năng "Tick xác nhận" để đánh dấu người A, người B đã đóng quỹ thành công (để biết quỹ hiện có bao nhiêu, của những ai).
- **Chi tiêu từ Quỹ Chung:** Khi đi ăn uống chung, thủ quỹ ghi lại hóa đơn trừ thẳng vào quỹ chung, không cần rườm rà chia nhỏ.
- **Chi Ứng Trước (Personal Advances):** Trong trường hợp quỹ chung hết tiền mặt, hoặc có người vô tình trả tiền thay cho nhóm (hoặc trả hộ 1-2 thành viên khác), app cho phép ghi nhận khoản "Ứng trước" này một cách nhanh chóng. Tính năng này giải quyết trọn vẹn sự linh hoạt của thực tế.

### Bước 4: Tất toán & Quyết toán (Settle Up & Post-Trip)
*Kết thúc chuyến đi, nhóm ngồi lại xem quỹ chung còn dư hay thiếu, ai nợ ai.*
- **Bù trừ tự động (Smart Calculation):** Hệ thống tự động đối soát tổng chi phí từ lúc bắt đầu (các khoản trả trước) + các khoản quỹ chung + các khoản ứng trước cá nhân.
- **Debt Summary (Bảng tóm tắt nợ nần):** Chỉ ra rõ ràng quỹ chung còn dư bao nhiêu (chia lại cho mọi người) hay bị âm (mọi người phải đóng thêm). Nếu có các khoản cá nhân nợ nhau (trả hộ), hệ thống gợi ý cách chuyển khoản ít thao tác nhất (Debt Simplification).
- **Xác nhận Tất Toán:** Các thành viên bấm nút xác nhận đã chuyển khoản/nhận tiền xong, chính thức đóng (close) sổ ngân sách của chuyến đi.

---

## 3. UI/UX Best Practices (Gợi ý Thiết kế Giao diện & Trải nghiệm)

### 3.1. Bố cục (Layout) Tab Budget
Nên chia Tab Budget làm 2 Sub-tabs (Tabs con) để tránh quá tải thông tin:
1. **Overview / Analytics:** Hiển thị biểu đồ dạng Donut/Pie Chart về cơ cấu chi tiêu theo danh mục. Hiển thị Progress bar của ngân sách.
2. **Expenses / Splits:** Danh sách (List view) liệt kê các khoản đã chi theo dòng thời gian (Chronological order). Tại đây có cả section "Debt Summary" (Ai nợ ai).

### 3.2. Tâm lý học màu sắc & Tương tác
- **Màu sắc cảm xúc:** Tiền bạc là vấn đề căng thẳng. Hãy dùng các gam màu dịu (Pastel, Xanh lá, Xanh dương nhạt) để làm mềm mại giao diện. 
- **Cảnh báo thông minh (Smart Alerts):** Khi người dùng chi tiêu đạt 80% ngân sách, thanh Progress Bar chuyển từ Xanh sang Vàng. Nếu vượt ngân sách, chuyển sang Đỏ. *Lưu ý: Không bao giờ block (khóa) người dùng thêm chi phí mới kể cả khi họ vượt ngân sách, chỉ dùng UI để cảnh báo.*
- **Empty States (Trạng thái trống):** Lần đầu tiên vào tab Budget, đừng để màn hình trắng. Hãy dùng một hình ảnh minh họa (illustration) dễ thương với lời kêu gọi hành động (Call to action): *"Chuyến đi này chưa có chi phí nào. Hãy thêm hóa đơn đầu tiên của bạn!"*.
- **Micro-interactions:** Thêm một chút hiệu ứng rung nhẹ (haptic feedback) hoặc âm thanh nhỏ ("Ting!") khi nhấn lưu một khoản chi phí, tạo cảm giác hoàn thành và tin cậy.

---

## 4. Các tính năng "Wow Factor" cho lộ trình phát triển (Nice-to-have)
Nếu muốn Gogotravel vượt trội hơn các app thông thường, có thể cân nhắc các tính năng sau trong tương lai:
- **Scan hóa đơn bằng AI (Receipt OCR):** Người dùng chỉ cần chụp ảnh hóa đơn nhà hàng, AI tự động bóc tách từng món ăn và giá tiền, sau đó cho phép gán (tag) từng món cho từng thành viên tương ứng.
- **Quỹ chung (Shared Trip Wallet):** Các thành viên "góp lúa" vào một quỹ ảo trên app trước chuyến đi, sau đó mọi chi phí sẽ trừ dần vào quỹ này thay vì ghi nợ lẫn nhau.
- **Tích hợp thanh toán Deep-link:** Bấm nút "Trả nợ" sẽ mở thẳng app Momo/ZaloPay với số tiền và nội dung chuyển khoản được điền sẵn.
