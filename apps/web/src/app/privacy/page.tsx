import type { Metadata } from "next";
import { PublicShell } from "@/components/discovery/public-shell";

export const metadata: Metadata = {
  title: "Quyền riêng tư và ghi âm · TutorConnect",
  description: "TutorConnect ghi âm, lưu trữ, chia sẻ và xoá dữ liệu học tập như thế nào.",
};

// Every statement here describes what the code does today. Change both together
// (see docs/privacy-and-consent.md).
const sections: Array<{ title: string; items: string[] }> = [
  {
    title: "Đồng ý ghi âm",
    items: [
      "Chỉ ghi âm hoặc tải âm thanh lên khi cả gia sư và phía học viên (học viên hoặc người được cấp quyền tham gia buổi học) đã đồng ý cho đúng buổi học đó.",
      "Âm thanh được chép thành văn bản trên máy chủ TutorConnect, không gửi cho dịch vụ bên ngoài.",
      "Gửi bản chép lời cho dịch vụ AI (Claude của Anthropic) để tóm tắt là một đồng ý riêng, cũng cần cả hai phía.",
      "Người theo dõi (ví dụ phụ huynh chỉ có quyền xem) không thể bật ghi âm, bật micro từ xa hay đồng ý thay người trong buổi học.",
    ],
  },
  {
    title: "Ai được xem",
    items: [
      "Bản ghi và bản chép lời: người trong buổi học. Người theo dõi chỉ xem được khi có quyền xem hồ sơ bài giảng và hệ thống đang cho phép; mỗi lượt mở được ghi lại để học viên thấy.",
      "Quản trị viên chỉ thấy trạng thái vận hành (dung lượng, tác vụ, lỗi), không nghe được bản ghi và không đọc được bản chép lời.",
      "Giấy tờ xác minh của gia sư: chỉ chính gia sư và quản trị viên; mỗi lần quản trị viên mở đều ghi nhật ký.",
      "Tệp đính kèm tin nhắn: chỉ người trong cuộc trò chuyện.",
    ],
  },
  {
    title: "Thời hạn lưu",
    items: [
      "Âm thanh bị xoá tự động sau thời hạn do quản trị viên đặt (mặc định 30 ngày, trong khoảng 1–365 ngày).",
      "Bản chép lời bị xoá tự động sau thời hạn riêng (mặc định 365 ngày; quản trị viên có thể tắt tự xoá).",
      "Lượt tải lên bỏ dở quá 7 ngày bị xoá.",
      "Hồ sơ bài giảng đã công bố, lịch học, thanh toán, tin nhắn và nhật ký được giữ lại cho đến khi có yêu cầu xử lý; hệ thống chưa tự xoá các dữ liệu này.",
    ],
  },
  {
    title: "Rút đồng ý và xoá",
    items: [
      "Rút đồng ý ghi âm dừng ngay việc ghi, tải lên, chép lời và tóm tắt đang chờ. Bản ghi đã lưu vẫn còn cho đến khi bị xoá hoặc hết hạn.",
      "Người trong buổi học có thể xoá bản ghi: âm thanh, bản chép lời, trích dẫn trong báo cáo, dữ liệu tìm kiếm và bộ ôn tập sinh ra từ bản ghi đó đều bị xoá.",
      "Nội dung đã gửi cho dịch vụ AI trước khi rút đồng ý không thể thu hồi từ phía TutorConnect.",
      "Quyền của phụ huynh hoặc người theo dõi có thể bị thu hồi bất cứ lúc nào và mất hiệu lực ngay ở lượt truy cập tiếp theo.",
    ],
  },
  {
    title: "Trợ lý AI",
    items: [
      "Câu hỏi bạn gửi cho trợ lý, cùng dữ liệu của chính bạn cần để trả lời, được gửi tới Claude. Đừng nhập mật khẩu, số thẻ hay giấy tờ tuỳ thân.",
      "Khi bạn hỏi đáp hoặc tạo bộ ôn tập, các đoạn tài liệu học, nhật ký bài giảng đã công bố và ghi chú của chính bạn có thể được gửi tới Claude mà không hỏi thêm.",
      "Bản chép lời chỉ được gửi tới Claude khi cả hai phía đã đồng ý dùng AI cho buổi học đó.",
    ],
  },
  {
    title: "Giới hạn hiện tại",
    items: [
      "Đây là đồ án môn học; chính sách này chưa được luật sư thẩm định và thanh toán trong hệ thống là thanh toán mô phỏng.",
      "Chưa có chức năng tự xoá tài khoản. Muốn xoá dữ liệu, hãy liên hệ quản trị viên.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <PublicShell>
      <main className="mx-auto w-full max-w-[760px] px-5 py-10 sm:px-8 lg:py-14">
        <h1 className="text-3xl font-bold text-[var(--on-surface)]">Quyền riêng tư và ghi âm</h1>
        <p className="mt-3 text-sm text-[var(--on-surface-variant)]">Phiên bản điều khoản ghi âm: 2026-12.</p>
        {sections.map((section) => (
          <section className="mt-8" key={section.title}>
            <h2 className="text-xl font-semibold text-[var(--on-surface)]">{section.title}</h2>
            <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 leading-7 text-[var(--on-surface-variant)]">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </PublicShell>
  );
}
