import type { Metadata } from "next";
import { Be_Vietnam_Pro, Lora } from "next/font/google";
import "./globals.css";
import { AssistantWidget } from "@/components/assistant/assistant-widget";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-be-vietnam-pro",
});

const lora = Lora({
  subsets: ["vietnamese"],
  weight: ["500", "600"],
  variable: "--font-lora",
});

export const metadata: Metadata = {
  title: "TutorConnect - Nền tảng đặt gia sư",
  description: "Tìm, đặt lịch và quản lý các buổi học gia sư đáng tin cậy.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${beVietnamPro.variable} ${lora.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col" suppressHydrationWarning>
        {children}
        <AssistantWidget />
      </body>
    </html>
  );
}
