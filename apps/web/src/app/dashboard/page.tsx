"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Avatar, Badge, Icon } from "@/components/ui";
import { getCurrentUser, PublicUser } from "@/lib/api";
import { clearTokens, getAccessToken } from "@/lib/auth-storage";
import { Booking, getMyBookings } from "@/lib/booking-api";
import { PublicTutorCard, searchPublicTutors } from "@/lib/discovery-api";
import { Conversation, ensureConversation, getConversations } from "@/lib/message-api";
import { createPayment, getMyPayments, mockConfirmPayment, Payment } from "@/lib/payment-api";
import { useHasMounted } from "@/lib/use-has-mounted";

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMoney(value: string | null) {
  const amount = Number(value || 0);
  return amount ? `${new Intl.NumberFormat("vi-VN").format(amount)}đ` : "Liên hệ";
}

function formatRelativeTime(value: string) {
  const diffMinutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (diffMinutes < 1) return "Vừa xong";
  if (diffMinutes < 60) return `${diffMinutes} phút`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} giờ`;
  return new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function bookingSubject(booking: Booking) {
  const first = booking.tutor.headline?.split("-")[0]?.trim();
  return first || "Buổi học TutorConnect";
}

function firstName(fullName?: string) {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "bạn";
}

function bookingBadge(booking: Booking, payment?: Payment) {
  if (payment?.status === "PAID") {
    return { label: "Đã thanh toán", tone: "success" as const };
  }
  if (booking.status === "CONFIRMED") {
    return { label: "Chờ thanh toán", tone: "warning" as const };
  }
  if (booking.status === "PENDING") {
    return { label: "Chờ gia sư duyệt", tone: "neutral" as const };
  }
  if (booking.status === "COMPLETED") {
    return { label: "Đã hoàn thành", tone: "success" as const };
  }
  return { label: booking.status, tone: "neutral" as const };
}

export default function DashboardPage() {
  const hasMounted = useHasMounted();
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [payments, setPayments] = useState<Record<string, Payment>>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [recommendedTutors, setRecommendedTutors] = useState<PublicTutorCard[]>([]);
  const [message, setMessage] = useState("");
  const [payingBookingId, setPayingBookingId] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!hasMounted) return;

    const token = getAccessToken();

    if (!token) {
      router.replace("/auth/login");
      return;
    }

    Promise.all([
      getCurrentUser(token),
      getMyBookings(token),
      getMyPayments(token),
      searchPublicTutors({ pageSize: "6" }),
      getConversations(token).catch(() => []),
    ])
      .then(([current, bookingItems, paymentItems, tutors, conversationItems]) => {
        if (current.user.role === "ADMIN" || current.user.role === "SUPER_ADMIN") {
          router.replace("/admin/dashboard");
          return;
        }

        if (current.user.role === "TUTOR") {
          router.replace("/tutor/dashboard");
          return;
        }

        setUser(current.user);
        setBookings(bookingItems);
        setPayments(
          paymentItems.reduce<Record<string, Payment>>((acc, payment) => {
            acc[payment.bookingId] = payment;
            return acc;
          }, {}),
        );
        setRecommendedTutors(tutors.items);
        setConversations(conversationItems);
      })
      .catch(() => {
        clearTokens();
        router.replace("/auth/login");
      })
      .finally(() => setIsLoading(false));
  }, [hasMounted, router]);

  const upcomingBookings = useMemo(
    () =>
      bookings
        .filter((booking) => booking.status !== "CANCELLED" && new Date(booking.startsAt) >= new Date())
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [bookings],
  );
  const nextBooking = upcomingBookings[0] || null;
  const nextPayment = nextBooking ? payments[nextBooking.id] : undefined;

  async function reloadBookings(token: string) {
    const [bookingItems, paymentItems] = await Promise.all([getMyBookings(token), getMyPayments(token)]);
    setBookings(bookingItems);
    setPayments(
      paymentItems.reduce<Record<string, Payment>>((acc, payment) => {
        acc[payment.bookingId] = payment;
        return acc;
      }, {}),
    );
  }

  async function handleMockPayment(bookingId: string) {
    const token = getAccessToken();
    if (!token) return;

    setMessage("");
    setPayingBookingId(bookingId);
    try {
      const payment = await createPayment(token, bookingId, "MOCK");
      const paidPayment = await mockConfirmPayment(token, payment.id);
      await reloadBookings(token);
      setMessage("Thanh toán thử nghiệm thành công.");
      router.push(`/payments/success?paymentId=${paidPayment.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể thanh toán.");
    } finally {
      setPayingBookingId("");
    }
  }

  async function handleMessageTutor(bookingId: string) {
    const token = getAccessToken();
    if (!token) return;

    setMessage("");
    try {
      const conversation = await ensureConversation(token, bookingId);
      router.push(`/messages?conversationId=${conversation.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể mở tin nhắn.");
    }
  }

  if (!hasMounted) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--surface)] text-sm text-[var(--on-surface-variant)]">
        Đang mở dashboard...
      </main>
    );
  }

  const nextStatus = nextBooking ? bookingBadge(nextBooking, nextPayment) : null;

  return (
    <RoleDashboardShell active="dashboard" role="student">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-8">
        <header className="flex flex-col justify-between gap-4 pb-1 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-3xl font-semibold tracking-tight text-[var(--on-surface)] lg:text-4xl">
              Chào {firstName(user?.fullName)},
            </h1>
            <p className="text-[15px] text-[var(--on-surface-variant)]">
              {upcomingBookings.length
                ? `Bạn có ${upcomingBookings.length} buổi học sắp tới hoặc đang chờ xác nhận.`
                : "Theo dõi lịch học, tin nhắn và tìm gia sư phù hợp tại đây."}
            </p>
          </div>
          <Link
            className="inline-flex items-center justify-center self-start whitespace-nowrap rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-medium text-[var(--on-primary)] transition-colors duration-[var(--duration-base)] hover:bg-[var(--primary-container)] sm:self-auto"
            href="/tutors"
          >
            Đặt lịch mới
          </Link>
        </header>

        {message ? (
          <p className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] px-4 py-3 text-sm font-medium text-[var(--on-surface)]">
            {message}
          </p>
        ) : null}

        <section
          aria-label="Buổi học tiếp theo"
          className="relative overflow-hidden rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-6"
        >
          <div aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-[var(--primary)]" />

          <div className="flex flex-col gap-4 pl-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--on-surface-variant)]">
                Buổi học tiếp theo
              </span>
              {nextStatus ? <Badge tone={nextStatus.tone}>{nextStatus.label}</Badge> : null}
            </div>

            {nextBooking ? (
              <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
                <div className="flex items-center gap-4">
                  <Avatar className="h-16 w-16 rounded-xl" name={nextBooking.tutor.fullName} size="lg" src={nextBooking.tutor.avatarUrl} />
                  <div className="flex flex-col gap-1">
                    <h2 className="text-xl font-semibold text-[var(--on-surface)]">
                      {nextBooking.tutor.fullName} · {bookingSubject(nextBooking)}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-[var(--on-surface-variant)]">
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Icon className="text-[17px]" name="schedule" />
                        {formatDateTime(nextBooking.startsAt)} –{" "}
                        {new Date(nextBooking.endsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon className="text-[17px]" name={nextBooking.teachingMode === "OFFLINE" ? "location_on" : "videocam"} />
                        {nextBooking.teachingMode === "OFFLINE" ? "Trực tiếp" : "Online"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <button
                    className="inline-flex items-center justify-center rounded-full border border-[var(--outline-variant)] bg-transparent px-5 py-2 text-sm font-medium text-[var(--on-surface)] transition-colors hover:border-[var(--primary)]"
                    onClick={() => handleMessageTutor(nextBooking.id)}
                    type="button"
                  >
                    Nhắn tin gia sư
                  </button>
                  {nextBooking.status === "CONFIRMED" && nextPayment?.status !== "PAID" ? (
                    <button
                      className="inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                      disabled={payingBookingId === nextBooking.id}
                      onClick={() => handleMockPayment(nextBooking.id)}
                      type="button"
                    >
                      {payingBookingId === nextBooking.id ? "Đang xử lý..." : "Thanh toán ngay"}
                    </button>
                  ) : null}
                  <Link
                    className="inline-flex items-center justify-center rounded-full bg-[var(--primary)] px-5 py-2 text-sm font-medium text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-container)]"
                    href={`/bookings/${nextBooking.id}`}
                  >
                    Xem chi tiết
                  </Link>
                </div>
              </div>
            ) : (
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-xl font-semibold text-[var(--on-surface)]">Chưa có buổi học sắp tới</h2>
                  <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
                    Tìm gia sư phù hợp và chọn khung giờ rảnh để bắt đầu học.
                  </p>
                </div>
                <Link
                  className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary)] px-6 py-2.5 text-sm font-medium text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-container)]"
                  href="/tutors"
                >
                  Tìm gia sư ngay
                </Link>
              </div>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[60fr_40fr]">
          <section className="flex min-w-0 flex-col gap-4" id="bookings">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-headline text-[26px] font-semibold text-[var(--on-surface)]">Lịch học sắp tới & Chờ xác nhận</h2>
              <Link className="whitespace-nowrap text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline" href="/bookings">
                Xem tất cả
              </Link>
            </div>

            {isLoading ? (
              <div className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-6 text-sm text-[var(--on-surface-variant)]">
                Đang tải lịch học...
              </div>
            ) : upcomingBookings.length ? (
              <div className="divide-y divide-[var(--outline-variant)] rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
                {upcomingBookings.slice(0, 5).map((booking) => {
                  const payment = payments[booking.id];
                  const status = bookingBadge(booking, payment);
                  const canPay = booking.status === "CONFIRMED" && payment?.status !== "PAID";

                  return (
                    <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center" key={booking.id}>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-[17px] font-semibold text-[var(--on-surface)]">
                          {booking.tutor.fullName} · {bookingSubject(booking)}
                        </span>
                        <span className="text-sm tabular-nums text-[var(--on-surface-variant)]">
                          {formatDateTime(booking.startsAt)} –{" "}
                          {new Date(booking.endsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} ·{" "}
                          {booking.teachingMode === "OFFLINE" ? "Trực tiếp" : "Online"}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        <Badge tone={status.tone}>{status.label}</Badge>
                        {canPay ? (
                          <button
                            className="whitespace-nowrap text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline disabled:opacity-50"
                            disabled={payingBookingId === booking.id}
                            onClick={() => handleMockPayment(booking.id)}
                            type="button"
                          >
                            {payingBookingId === booking.id ? "Đang xử lý..." : "Thanh toán ngay"}
                          </button>
                        ) : (
                          <Link
                            className="whitespace-nowrap text-sm font-medium text-[var(--on-surface-variant)] underline-offset-4 hover:text-[var(--primary)] hover:underline"
                            href={`/bookings/${booking.id}`}
                          >
                            Chi tiết
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-8 text-center">
                <h3 className="text-base font-semibold text-[var(--on-surface)]">Bạn chưa có lịch học nào</h3>
                <p className="mt-1.5 text-sm text-[var(--on-surface-variant)]">Chọn gia sư và đặt một khung giờ rảnh để bắt đầu.</p>
                <Link
                  className="mt-4 inline-flex rounded-full bg-[var(--primary)] px-5 py-2 text-sm font-medium text-[var(--on-primary)]"
                  href="/tutors"
                >
                  Tìm gia sư ngay
                </Link>
              </div>
            )}
          </section>

          <aside className="flex min-w-0 flex-col gap-8">
            <section className="flex flex-col gap-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-headline text-[26px] font-semibold text-[var(--on-surface)]">Tin nhắn gần đây</h2>
                <Link className="whitespace-nowrap text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline" href="/messages">
                  Mở hộp thư
                </Link>
              </div>

              <div className="divide-y divide-[var(--outline-variant)] rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
                {conversations.length ? (
                  conversations.slice(0, 3).map((conversation) => (
                    <Link
                      className="flex items-start gap-3 p-4 transition-colors hover:bg-[var(--surface)]"
                      href={`/messages?conversationId=${conversation.id}`}
                      key={conversation.id}
                    >
                      <Avatar name={conversation.otherParticipant?.fullName || "Gia sư"} size="md" />
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-medium text-[var(--on-surface)]">
                            {conversation.otherParticipant?.fullName || "Cuộc trò chuyện"}
                          </span>
                          <span className="shrink-0 text-xs text-[var(--on-surface-variant)]">
                            {formatRelativeTime(conversation.lastMessage?.createdAt || conversation.updatedAt)}
                          </span>
                        </div>
                        <p className="line-clamp-1 text-sm text-[var(--on-surface-variant)]">
                          {conversation.lastMessage?.body || "Mở hộp thư để trao đổi chi tiết buổi học."}
                        </p>
                      </div>
                    </Link>
                  ))
                ) : (
                  <div className="p-5 text-sm text-[var(--on-surface-variant)]">
                    Chưa có tin nhắn nào. Bạn có thể nhắn tin với gia sư sau khi tạo lịch học.
                  </div>
                )}
              </div>
            </section>

            <section className="flex flex-col gap-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-headline text-[26px] font-semibold text-[var(--on-surface)]">Gia sư gợi ý cho bạn</h2>
                <Link className="whitespace-nowrap text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline" href="/tutors">
                  Xem tất cả
                </Link>
              </div>

              <div className="divide-y divide-[var(--outline-variant)] rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
                {recommendedTutors.slice(0, 3).map((tutor) => (
                  <div className="flex items-center justify-between gap-3 p-4" key={tutor.id}>
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar className="rounded-lg" name={tutor.fullName} size="md" src={tutor.avatarUrl} />
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium text-[var(--on-surface)]">{tutor.fullName}</span>
                        <span className="truncate text-xs tabular-nums text-[var(--on-surface-variant)]">
                          {tutor.subjects[0]?.subject.name || "Gia sư 1-1"} · {formatMoney(tutor.hourlyRate)}/giờ
                        </span>
                      </div>
                    </div>
                    <Link
                      className="shrink-0 text-xs font-medium text-[var(--primary)] underline-offset-4 hover:underline"
                      href={`/tutors/${tutor.id}`}
                    >
                      Xem hồ sơ
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </RoleDashboardShell>
  );
}
