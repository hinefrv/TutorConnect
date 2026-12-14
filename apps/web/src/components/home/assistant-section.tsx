"use client";

import { Icon } from "@/components/ui";
import { Reveal } from "./reveal";
import { openAssistant } from "./slides";

const questions = [
  "Tìm gia sư Toán cấp 3, học phí dưới 300.000đ",
  "So sánh các gia sư Tiếng Anh giúp mình",
  "Cách đặt lịch học như thế nào?",
  "Gia sư Vật lý nào còn lịch rảnh cuối tuần?",
];

export function AssistantSection() {
  return (
    <section className="bg-[var(--surface-container)] py-[var(--home-section)]" id="ai-assistant">
      <div className="home-container grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <Reveal>
          <h2 className="home-title">Hỏi bằng lời của bạn, trợ lý AI tìm giúp</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-[var(--on-surface-variant)]">
            Trợ lý tra cứu hồ sơ, học phí và lịch trống đang có trên TutorConnect. AI vẫn có thể nhầm, nên hãy mở hồ sơ để kiểm tra trước khi đặt.
          </p>
          <button className="home-btn home-btn-solid mt-7" onClick={() => openAssistant()} type="button">
            Mở trợ lý AI
            <Icon className="!text-[20px]" name="auto_awesome" />
          </button>
        </Reveal>

        <Reveal delay={120}>
          <div className="rounded-[2rem] bg-white p-5 shadow-[0_40px_70px_-45px_rgb(11_43_31/0.5)] sm:p-7">
            <div className="flex items-center gap-3 border-b border-[var(--outline-variant)] pb-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary)] text-white">
                <Icon fill name="auto_awesome" />
              </span>
              <div>
                <p className="font-semibold">Trợ lý TutorConnect</p>
                <p className="text-xs text-[var(--on-surface-variant)]">Chọn một câu hỏi mẫu để bắt đầu</p>
              </div>
            </div>
            <ul className="flex flex-col items-end gap-2.5 pt-5">
              {questions.map((question) => (
                <li key={question}>
                  <button
                    className="rounded-[18px] rounded-br-md border border-[var(--outline-variant)] bg-[var(--surface)] px-4 py-2.5 text-left text-sm transition hover:-translate-x-1.5 hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-white"
                    onClick={() => openAssistant(question)}
                    type="button"
                  >
                    {question}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
