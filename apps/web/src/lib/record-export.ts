import { formatClock } from "./lesson-api";
import { NOTES, RecordView, ReportContent, SECTIONS } from "./record-api";

/** The lesson as a Markdown document, for copying, downloading and printing. */
export function toMarkdown(record: RecordView, content: ReportContent | null, draft: boolean, withTranscript: boolean) {
  const { lesson } = record;
  const lines = [
    `# Buổi học ${lesson.subject ?? ""}`.trim(),
    "",
    `- Gia sư: ${lesson.tutorName}`,
    `- Học viên: ${lesson.learnerName}`,
    `- Ngày học: ${new Date(lesson.startedAt ?? lesson.startsAt).toLocaleString("vi-VN")}`,
    ...(lesson.durationMinutes === null ? [] : [`- Thời lượng: ${lesson.durationMinutes} phút`]),
    ...(draft ? ["", "> Bản nháp, gia sư chưa xác nhận."] : []),
  ];
  if (content) {
    for (const [key, title] of SECTIONS) {
      if (!content[key].length) continue;
      lines.push("", `## ${title}`, "");
      for (const item of content[key]) {
        lines.push(`- ${item.text}${item.at === null ? "" : ` (${formatClock(item.at)})`}`);
      }
    }
    for (const [key, title] of NOTES) {
      if (content[key]) lines.push("", `## ${title}`, "", content[key]);
    }
  }
  if (withTranscript) {
    record.recordings.forEach((recording, index) => {
      if (!recording.segments.length) return;
      lines.push("", `## Bản chép lời ${index + 1} (máy tạo, có thể sai)`, "");
      for (const segment of recording.segments) {
        lines.push(`[${formatClock(segment.startMs / 1000)}] ${segment.text}  `);
      }
    });
  }
  return `${lines.join("\n")}\n`;
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Printing (and "save as PDF") from a clean window holding only the text. */
export function print(text: string) {
  const page = window.open("", "_blank", "width=800,height=900");
  if (!page) return false;
  const body = page.document.createElement("pre");
  body.style.cssText = "white-space:pre-wrap;font:14px/1.6 system-ui,sans-serif";
  body.textContent = text;
  page.document.title = "Buổi học";
  page.document.body.append(body);
  page.print();
  return true;
}
