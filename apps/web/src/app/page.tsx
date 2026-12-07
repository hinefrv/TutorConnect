import Image from "next/image";
import Link from "next/link";
import { FeaturedTutorsSection } from "@/components/discovery/featured-tutors-section";
import { EditorialFooter } from "@/components/discovery/public-shell";
import { LandingHeader } from "@/components/landing-header";

const popularSubjects = ["Toán THPT", "IELTS 7.0+", "Tiếng Anh giao tiếp", "Vật lý 12"];

const processSteps = [
  {
    number: "01",
    title: "Tìm & lọc theo nhu cầu",
    description:
      "Chọn môn học, cấp lớp, khu vực hoặc hình thức học online và mức học phí phù hợp với ngân sách gia đình.",
  },
  {
    number: "02",
    title: "So sánh hồ sơ & đánh giá thật",
    description:
      "Xem chứng chỉ sư phạm, kinh nghiệm giảng dạy đã xác minh và nhận xét thực tế từ các học viên trước đó.",
  },
  {
    number: "03",
    title: "Chọn khung giờ rảnh & đặt lịch",
    description:
      "Chọn trực tiếp khung giờ còn trống trên lịch tuần của gia sư mà không cần chờ đợi phản hồi qua lại.",
  },
  {
    number: "04",
    title: "Học, nhắn tin & theo dõi thanh toán minh bạch",
    description:
      "Trao đổi mục tiêu bài học trước buổi dạy, theo dõi trạng thái lịch học và thanh toán rõ ràng theo từng buổi.",
  },
];

const studentBenefits = [
  "Hồ sơ gia sư có đối chiếu căn cước và bằng cấp trước khi duyệt hiển thị",
  "Học phí niêm yết công khai theo giờ, không phụ phí ẩn",
  "Đặt lịch, nhắn tin và theo dõi thanh toán tập trung trong một tài khoản",
];

const tutorBenefits = [
  "Tự quyết định mức học phí theo giờ, môn dạy và khu vực nhận lớp",
  "Quản lý lịch rảnh hàng tuần và yêu cầu đặt lịch tập trung",
  "Theo dõi ví thu nhập và gửi yêu cầu rút tiền minh bạch",
];

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <LandingHeader />

      <main className="flex-1">
        <section className="mx-auto max-w-[1280px] px-5 pb-16 pt-12 sm:px-8 lg:px-20 lg:pb-24 lg:pt-20">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[55fr_45fr] lg:gap-12">
            <div className="flex min-w-0 flex-col gap-6">
              <h1 className="font-headline text-[34px] font-semibold leading-[1.16] tracking-[-0.02em] text-[var(--on-surface)] text-balance sm:text-[44px] lg:text-[52px]">
                Tìm đúng gia sư, học đúng nhịp độ của bạn.
              </h1>

              <p className="max-w-xl text-base leading-7 text-[var(--on-surface-variant)] sm:text-[17px]">
                Kết nối với gia sư đã xác minh hồ sơ theo môn học, cấp học và khung giờ rảnh thực tế. Học phí minh bạch trước khi đặt lịch.
              </p>

              <form
                action="/tutors"
                className="mt-1 flex flex-col gap-2 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-2 shadow-[var(--shadow-panel)] sm:flex-row sm:items-center"
                id="search"
                role="search"
              >
                <label className="min-w-0 flex-1 px-3 py-1.5">
                  <span className="mb-1 block text-xs font-medium text-[var(--on-surface-variant)]">Môn học</span>
                  <input
                    className="w-full border-0 bg-transparent p-0 text-[15px] text-[var(--on-surface)] outline-none placeholder:text-[var(--on-surface-variant)]/70"
                    name="q"
                    placeholder="Toán lớp 9, IELTS, Vật lý..."
                    type="search"
                  />
                </label>

                <div aria-hidden="true" className="hidden h-10 w-px bg-[var(--outline-variant)] sm:block" />

                <label className="px-3 py-1.5 sm:w-44">
                  <span className="mb-1 block text-xs font-medium text-[var(--on-surface-variant)]">Cấp học</span>
                  <select
                    className="w-full cursor-pointer border-0 bg-transparent p-0 text-[15px] text-[var(--on-surface)] outline-none"
                    name="level"
                  >
                    <option value="">Tất cả cấp học</option>
                    <option value="PRIMARY">Tiểu học</option>
                    <option value="LOWER_SECONDARY">Cấp 2 (THCS)</option>
                    <option value="HIGH_SCHOOL">Cấp 3 (THPT)</option>
                    <option value="UNIVERSITY">Đại học</option>
                    <option value="EXAM_PREP">Luyện thi</option>
                  </select>
                </label>

                <button
                  className="inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--primary)] px-6 py-3 text-[15px] font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)] focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none"
                  type="submit"
                >
                  Tìm gia sư
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--on-surface-variant)]">
                <span>Phổ biến:</span>
                {popularSubjects.map((subject, index) => (
                  <span className="inline-flex items-center gap-2.5" key={subject}>
                    {index > 0 ? <span aria-hidden="true">·</span> : null}
                    <Link
                      className="underline-offset-4 transition-colors hover:text-[var(--primary)] hover:underline"
                      href={`/tutors?q=${encodeURIComponent(subject)}`}
                    >
                      {subject}
                    </Link>
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container)] lg:aspect-[5/6]">
                <Image
                  alt="Gia sư và học viên Việt Nam cùng trao đổi bài học dưới ánh sáng tự nhiên"
                  className="object-cover"
                  fill
                  priority
                  sizes="(min-width: 1024px) 42vw, 100vw"
                  src="/landding.png"
                  unoptimized
                />
              </div>
            </div>
          </div>
        </section>

        <FeaturedTutorsSection />

        <section className="border-t border-[var(--outline-variant)]" id="how-it-works">
          <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8 lg:px-20 lg:py-24">
            <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-span-5">
                <h2 className="font-headline text-3xl font-semibold tracking-tight text-[var(--on-surface)] lg:text-4xl">
                  Đặt lịch học trong 4 bước rõ ràng
                </h2>
                <p className="max-w-sm text-[15px] leading-6 text-[var(--on-surface-variant)]">
                  Mọi thông tin về bằng cấp, khung giờ trống và học phí đều được hiển thị trước khi bạn xác nhận buổi học.
                </p>
              </div>

              <ol className="divide-y divide-[var(--outline-variant)] border-y border-[var(--outline-variant)] lg:col-span-7">
                {processSteps.map((step) => (
                  <li className="flex items-baseline gap-6 py-6" key={step.number}>
                    <span className="font-headline shrink-0 text-[26px] font-semibold tabular-nums text-[var(--on-surface-variant)]">
                      {step.number}
                    </span>
                    <div className="flex flex-col gap-1">
                      <h3 className="text-xl font-semibold text-[var(--on-surface)]">{step.title}</h3>
                      <p className="text-[15px] leading-6 text-[var(--on-surface-variant)]">{step.description}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="border-t border-[var(--outline-variant)] bg-[var(--surface-container)]" id="resources">
          <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8 lg:px-20 lg:py-24">
            <div className="grid grid-cols-1 divide-y divide-[var(--outline-variant)] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div className="flex flex-col justify-between gap-6 pb-10 lg:pb-0 lg:pr-12">
                <div className="flex flex-col gap-4">
                  <h2 className="font-headline text-[26px] font-semibold leading-snug text-[var(--on-surface)]">
                    Dành cho Học viên & Phụ huynh
                  </h2>
                  <p className="max-w-prose text-[15px] leading-6 text-[var(--on-surface-variant)]">
                    Tìm người đồng hành phù hợp với tính cách và mục tiêu học tập, không qua trung tâm môi giới phức tạp.
                  </p>
                  <ul className="flex flex-col gap-2.5 pt-1 text-[15px] text-[var(--on-surface)]">
                    {studentBenefits.map((item) => (
                      <li key={item}>— {item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <Link
                    className="inline-flex items-center justify-center rounded-full bg-[var(--primary)] px-6 py-2.5 text-[15px] font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)]"
                    href="/tutors"
                  >
                    Tìm gia sư ngay
                  </Link>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-6 pt-10 lg:pl-12 lg:pt-0">
                <div className="flex flex-col gap-4">
                  <h2 className="font-headline text-[26px] font-semibold leading-snug text-[var(--on-surface)]">
                    Dành cho Gia sư
                  </h2>
                  <p className="max-w-prose text-[15px] leading-6 text-[var(--on-surface-variant)]">
                    Xây dựng hồ sơ giảng dạy chuyên nghiệp, chủ động sắp xếp lịch rảnh và kết nối trực tiếp với học viên nghiêm túc.
                  </p>
                  <ul className="flex flex-col gap-2.5 pt-1 text-[15px] text-[var(--on-surface)]">
                    {tutorBenefits.map((item) => (
                      <li key={item}>— {item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <Link
                    className="inline-flex items-center justify-center rounded-full border border-[var(--primary)] bg-transparent px-6 py-2.5 text-[15px] font-medium text-[var(--primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-fixed)]"
                    href="/register"
                  >
                    Tạo hồ sơ gia sư
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <EditorialFooter />
    </div>
  );
}
