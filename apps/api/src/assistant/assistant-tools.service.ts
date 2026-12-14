import { Injectable } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { SubjectLevel, TeachingMode, UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { BookingsService } from '../bookings/bookings.service';
import { normalizeSearchText } from '../common/search-text';
import { PaymentsService } from '../payments/payments.service';
import { ReviewsService } from '../reviews/reviews.service';
import { SubjectsService } from '../subjects/subjects.service';
import { TutorSearchSort } from '../tutors/dto/discovery/search-tutors.dto';
import { TutorsService } from '../tutors/tutors.service';
import { WalletService } from '../wallet/wallet.service';
import { formatRange, vnDayStart, vnParts } from './assistant.format';

export type TutorCard = Awaited<
  ReturnType<TutorsService['searchPublicTutors']>
>['items'][number];

type Input = Record<string, unknown>;

/** Collects the tutors a turn has looked at, so the UI can render their cards. */
export type ToolContext = {
  user: AuthenticatedUser | null;
  seenTutors: Map<string, TutorCard>;
};

const DAY_MS = 24 * 60 * 60 * 1000;
// The marketplace is small; filters that the SQL search lacks run in memory.
const SEARCH_SCAN_LIMIT = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Search conditions that may be loosened; the subject itself is never dropped.
const RELAXABLE = [
  'availability',
  'maxPrice',
  'minPrice',
  'level',
  'district',
  'city',
  'teachingMode',
  'minRating',
  'minExperienceYears',
  'keyword',
];

const SORTS = [
  'RELEVANCE',
  'RATING_DESC',
  'PRICE_ASC',
  'PRICE_DESC',
  'EXPERIENCE_DESC',
  'SESSIONS_DESC',
  'NEWEST',
];

const filterProperties = {
  subject: {
    type: 'string',
    description:
      'Tên môn học. Cách gọi tắt: "Văn" là Ngữ văn, "Anh" là Tiếng Anh, "Lý", "Hóa", "Sử", "Địa", "Sinh", "Tin" là các môn tương ứng ("gia sư Văn" nghĩa là gia sư dạy Ngữ văn, không phải tên người).',
  },
  level: {
    type: 'string',
    enum: Object.values(SubjectLevel),
    description:
      'Trình độ lớp dạy: PRIMARY tiểu học, LOWER_SECONDARY lớp 6-9, HIGH_SCHOOL lớp 10-12, UNIVERSITY dành cho sinh viên đại học, EXAM_PREP luyện thi (gồm ôn thi vào lớp 10, thi THPT, thi đại học, IELTS). Gia sư chỉ ghi một trình độ cho mỗi môn, nên bỏ trống nếu khách không yêu cầu rõ.',
  },
  city: { type: 'string', description: 'Tỉnh/thành phố.' },
  district: { type: 'string', description: 'Quận/huyện.' },
  teachingMode: {
    type: 'string',
    enum: Object.values(TeachingMode),
    description: 'ONLINE, OFFLINE, hoặc BOTH (chỉ gia sư dạy cả hai).',
  },
  minPrice: { type: 'number', description: 'Học phí tối thiểu, VND/giờ.' },
  maxPrice: { type: 'number', description: 'Học phí tối đa, VND/giờ.' },
  minRating: { type: 'number', description: 'Điểm đánh giá tối thiểu 0-5.' },
  minExperienceYears: { type: 'number' },
  keyword: {
    type: 'string',
    description:
      'Từ khóa ngắn khớp với tên, tiêu đề hoặc giới thiệu (vd "IELTS"). Mọi từ đều phải xuất hiện, nên chỉ dùng khi các bộ lọc khác không diễn đạt được.',
  },
} as const;

function tool(
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = [],
): Anthropic.Tool {
  return {
    name,
    description,
    input_schema: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
  };
}

const PUBLIC_TOOLS: Anthropic.Tool[] = [
  tool(
    'search_tutors',
    'Tìm và lọc gia sư đã được duyệt, có thể lọc theo lịch trống (availability). Trả về tổng số khớp và danh sách rút gọn.',
    {
      ...filterProperties,
      sort: { type: 'string', enum: SORTS },
      limit: { type: 'integer', description: 'Số kết quả, 1-10 (mặc định 5).' },
      availability: {
        type: 'object',
        description:
          'Chỉ giữ gia sư còn khung giờ trống thỏa điều kiện (giờ Việt Nam). Mặc định xét 14 ngày tới.',
        properties: {
          dateFrom: { type: 'string', description: 'YYYY-MM-DD' },
          dateTo: {
            type: 'string',
            description: 'YYYY-MM-DD, tính cả ngày này',
          },
          weekdays: {
            type: 'array',
            items: { type: 'integer' },
            description: '0=Chủ nhật, 1=Thứ 2, ..., 6=Thứ 7',
          },
          timeFrom: {
            type: 'string',
            description: 'HH:MM, bắt đầu không sớm hơn',
          },
          timeTo: {
            type: 'string',
            description: 'HH:MM, kết thúc không muộn hơn',
          },
        },
      },
    },
  ),
  tool(
    'get_tutor_details',
    'Hồ sơ đầy đủ, đánh giá của học viên và lịch trống sắp tới của 1-4 gia sư. Dùng khi hỏi sâu về một gia sư hoặc so sánh nhiều gia sư.',
    { tutorIds: { type: 'array', items: { type: 'string' } } },
    ['tutorIds'],
  ),
  tool(
    'get_tutor_availability',
    'Các khung giờ còn trống của một gia sư trong khoảng ngày (tối đa 60 ngày, mặc định 14 ngày tới).',
    {
      tutorId: { type: 'string' },
      dateFrom: { type: 'string', description: 'YYYY-MM-DD' },
      dateTo: { type: 'string', description: 'YYYY-MM-DD' },
    },
    ['tutorId'],
  ),
  tool(
    'get_tutor_statistics',
    'Thống kê trên gia sư đã duyệt khớp bộ lọc: số lượng, học phí thấp nhất/trung bình/trung vị/cao nhất, đánh giá, kinh nghiệm, phân bố theo môn, thành phố, hình thức dạy.',
    filterProperties,
  ),
  tool('list_subjects', 'Danh sách môn học nền tảng đang hỗ trợ.'),
];

const ACCOUNT_TOOLS: Anthropic.Tool[] = [
  tool(
    'get_my_bookings',
    'Lịch học/lịch dạy của chính người đang đăng nhập, kèm trạng thái thanh toán và đánh giá.',
    {
      status: {
        type: 'string',
        enum: ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED'],
      },
      upcomingOnly: { type: 'boolean' },
    },
  ),
  tool(
    'get_my_payments',
    'Lịch sử thanh toán của chính người đang đăng nhập (học viên: đã trả; gia sư: được nhận).',
  ),
];

const TUTOR_TOOLS: Anthropic.Tool[] = [
  tool(
    'get_my_tutor_account',
    'Dành cho gia sư đang đăng nhập: trạng thái xét duyệt, thông tin hồ sơ, khung giờ đã mở trong tuần này và số dư ví.',
  ),
];

@Injectable()
export class AssistantToolsService {
  constructor(
    private readonly tutors: TutorsService,
    private readonly subjects: SubjectsService,
    private readonly reviews: ReviewsService,
    private readonly bookings: BookingsService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
  ) {}

  definitionsFor(user: AuthenticatedUser | null) {
    if (user?.role === UserRole.STUDENT) {
      return [...PUBLIC_TOOLS, ...ACCOUNT_TOOLS];
    }
    if (user?.role === UserRole.TUTOR) {
      return [...PUBLIC_TOOLS, ...ACCOUNT_TOOLS, ...TUTOR_TOOLS];
    }
    return PUBLIC_TOOLS;
  }

  async run(
    name: string,
    input: Input,
    context: ToolContext,
  ): Promise<unknown> {
    // Permission is decided here from the session, never from model input.
    if (!this.definitionsFor(context.user).some((item) => item.name === name)) {
      return { error: 'Công cụ này không khả dụng cho người dùng hiện tại.' };
    }

    switch (name) {
      case 'search_tutors':
        return this.searchTutors(input, context);
      case 'get_tutor_details':
        return this.tutorDetails(input, context);
      case 'get_tutor_availability':
        return this.tutorAvailability(input, context);
      case 'get_tutor_statistics':
        return this.statistics(input);
      case 'list_subjects':
        return (await this.subjects.listSubjects()).map((subject) => ({
          name: subject.name,
          category: subject.category,
        }));
      case 'get_my_bookings':
        return this.myBookings(input, context.user!);
      case 'get_my_payments':
        return this.myPayments(context.user!);
      case 'get_my_tutor_account':
        return this.myTutorAccount(context.user!);
      default:
        return { error: 'Công cụ không tồn tại.' };
    }
  }

  /** Current public data for tutors referenced earlier in the conversation. */
  async findPublicTutors(ids: string[]) {
    const results = await Promise.all(
      ids.map((id) => this.tutors.getPublicTutor(id).catch(() => null)),
    );
    return results.filter((tutor) => tutor !== null);
  }

  private async matchTutors(input: Input) {
    let subjectId: string | undefined;
    const subjectName = normalizeSearchText(text(input.subject));

    if (subjectName) {
      const all = await this.subjects.listSubjects();
      const match =
        all.find((s) => normalizeSearchText(s.name) === subjectName) ??
        all.find((s) => {
          const name = normalizeSearchText(s.name);
          return name.includes(subjectName) || subjectName.includes(name);
        });

      if (!match) {
        return {
          unknownSubject: text(input.subject),
          availableSubjects: all.map((s) => s.name),
        };
      }
      subjectId = match.id;
    }

    const sort = text(input.sort);
    const { items } = await this.tutors.searchPublicTutors({
      subjectId,
      q: text(input.keyword),
      level: oneOf(input.level, Object.values(SubjectLevel)),
      city: text(input.city),
      district: text(input.district),
      teachingMode: oneOf(input.teachingMode, Object.values(TeachingMode)),
      minPrice: num(input.minPrice),
      maxPrice: num(input.maxPrice),
      minRating: num(input.minRating),
      sort: oneOf(sort, Object.values(TutorSearchSort)),
      page: 1,
      pageSize: SEARCH_SCAN_LIMIT,
    });

    const minExperience = num(input.minExperienceYears);
    const matched = minExperience
      ? items.filter((t) => (t.experienceYears ?? 0) >= minExperience)
      : items;

    if (sort === 'EXPERIENCE_DESC') {
      matched.sort(
        (a, b) => (b.experienceYears ?? 0) - (a.experienceYears ?? 0),
      );
    } else if (sort === 'SESSIONS_DESC') {
      matched.sort((a, b) => b.totalSessions - a.totalSessions);
    }

    return { tutors: matched };
  }

  private async searchTutors(input: Input, context: ToolContext) {
    const result = await this.matchWithAvailability(input);
    if (!result.tutors) return result;

    const limit = Math.min(Math.max(num(input.limit) ?? 5, 1), 10);
    const shown = result.tutors.slice(0, limit);
    shown.forEach((tutor) => context.seenTutors.set(tutor.id, tutor));

    return {
      totalMatches: result.tutors.length,
      returned: shown.length,
      tutors: shown.map((tutor) => ({
        ...compactTutor(tutor),
        matchingOpenSlots: result.slotsByTutor.get(tutor.id)?.slice(0, 5),
      })),
      ...(result.tutors.length
        ? {}
        : { ifOneConditionIsDropped: await this.nearMisses(input, context) }),
    };
  }

  private async matchWithAvailability(input: Input) {
    const result = await this.matchTutors(input);
    if (!result.tutors) return result;

    let tutors = result.tutors;
    const slotsByTutor = new Map<string, string[]>();

    if (input.availability && typeof input.availability === 'object') {
      const slots = await this.openSlots(
        tutors.map((t) => t.id),
        input.availability as Input,
      );
      for (const slot of slots) {
        const list = slotsByTutor.get(slot.tutorProfileId) ?? [];
        list.push(formatRange(slot.startsAt, slot.endsAt));
        slotsByTutor.set(slot.tutorProfileId, list);
      }
      tutors = tutors.filter((t) => slotsByTutor.has(t.id));
    }

    return { tutors, slotsByTutor };
  }

  /**
   * When nothing matches, reports what each single relaxation would return, so
   * the model can suggest one without guessing through repeated searches.
   */
  private async nearMisses(input: Input, context: ToolContext) {
    const options: unknown[] = [];
    const active = RELAXABLE.filter((key) => input[key] !== undefined);
    const examples = (tutors: TutorCard[]) =>
      tutors.slice(0, 2).map((tutor) => {
        context.seenTutors.set(tutor.id, tutor);
        return compactTutor(tutor);
      });

    for (const key of active) {
      const relaxed = await this.matchWithAvailability({
        ...input,
        [key]: undefined,
      });
      if (relaxed.tutors?.length) {
        options.push({
          dropped: [key],
          totalMatches: relaxed.tutors.length,
          examples: examples(relaxed.tutors),
        });
      }
    }

    // Several conditions block at once: loosen them one after another.
    const loosened: Input = { ...input };
    for (let i = 0; !options.length && i < active.length; i++) {
      loosened[active[i]] = undefined;
      const relaxed = await this.matchWithAvailability(loosened);
      if (relaxed.tutors?.length) {
        options.push({
          dropped: active.slice(0, i + 1),
          totalMatches: relaxed.tutors.length,
          examples: examples(relaxed.tutors),
        });
      }
    }

    return options;
  }

  private async openSlots(tutorIds: string[], filter: Input) {
    if (!tutorIds.length) return [];

    const from = date(filter.dateFrom) ?? new Date();
    const until = date(filter.dateTo);
    const to = new Date(
      Math.min(
        until ? until.getTime() + DAY_MS : from.getTime() + 14 * DAY_MS,
        from.getTime() + 60 * DAY_MS,
      ),
    );
    const weekdays = Array.isArray(filter.weekdays) ? filter.weekdays : [];
    const timeFrom = time(filter.timeFrom);
    const timeTo = time(filter.timeTo);

    const slots = await this.tutors.listOpenSlots(tutorIds, from, to);

    return slots.filter((slot) => {
      const start = vnParts(slot.startsAt);
      return (
        (!weekdays.length || weekdays.includes(start.weekday)) &&
        (!timeFrom || start.time >= timeFrom) &&
        (!timeTo || vnParts(slot.endsAt).time <= timeTo)
      );
    });
  }

  private async tutorDetails(input: Input, context: ToolContext) {
    const ids = (Array.isArray(input.tutorIds) ? input.tutorIds : [])
      .filter((id): id is string => typeof id === 'string' && UUID.test(id))
      .slice(0, 4);
    const found = await this.findPublicTutors(ids);

    if (!found.length) {
      return { error: 'Không tìm thấy gia sư với ID đã cho.' };
    }

    return Promise.all(
      found.map(async (tutor) => {
        context.seenTutors.set(tutor.id, tutor);
        const [reviews, slots] = await Promise.all([
          this.reviews.listForTutor(tutor.id),
          this.openSlots([tutor.id], {}),
        ]);

        return {
          ...compactTutor(tutor),
          bio: tutor.bio,
          verifiedDocuments: tutor.verifiedDocuments.map((d) => d.type),
          // The service returns at most the 20 latest; names are left out.
          recentReviews: reviews
            .slice(0, 8)
            .map((r) => ({ rating: r.rating, comment: r.comment })),
          recentReviewCount: reviews.length,
          openSlotsNext14Days: slots.length,
          nextOpenSlots: slots
            .slice(0, 6)
            .map((s) => formatRange(s.startsAt, s.endsAt)),
        };
      }),
    );
  }

  private async tutorAvailability(input: Input, context: ToolContext) {
    const [tutor] = await this.findPublicTutors(
      typeof input.tutorId === 'string' && UUID.test(input.tutorId)
        ? [input.tutorId]
        : [],
    );
    if (!tutor) return { error: 'Không tìm thấy gia sư với ID đã cho.' };

    context.seenTutors.set(tutor.id, tutor);
    const slots = await this.openSlots([tutor.id], input);

    return {
      tutor: tutor.fullName,
      totalOpenSlots: slots.length,
      slots: slots.slice(0, 30).map((s) => formatRange(s.startsAt, s.endsAt)),
    };
  }

  private async statistics(input: Input) {
    const result = await this.matchTutors(input);
    if (!result.tutors) return result;

    const tutors = result.tutors;
    const prices = numbers(tutors.map((t) => t.hourlyRate));
    const ratings = numbers(tutors.map((t) => t.ratingAvg)).filter(
      (r) => r > 0,
    );
    const experience = numbers(tutors.map((t) => t.experienceYears));

    return {
      tutorCount: tutors.length,
      hourlyRateVnd: summarize(prices),
      rating: summarize(ratings),
      experienceYears: summarize(experience),
      bySubject: countBy(
        tutors.flatMap((t) => [
          ...new Set(t.subjects.map((s) => s.subject.name)),
        ]),
      ),
      byCity: countBy(tutors.map((t) => t.locationCity ?? 'Chưa rõ')),
      byTeachingMode: countBy(tutors.map((t) => t.teachingMode)),
    };
  }

  private async myBookings(input: Input, user: AuthenticatedUser) {
    const all = await this.bookings.listMine(user);
    const now = new Date().toISOString();
    const matched = all.filter(
      (b) =>
        (!input.status || b.status === input.status) &&
        (!input.upcomingOnly || (b.endsAt > now && b.status !== 'CANCELLED')),
    );
    const shown = input.upcomingOnly
      ? matched.slice(0, 15)
      : matched.slice(-15).reverse();

    return {
      total: matched.length,
      bookings: shown.map((b) => ({
        link: `/bookings/${b.id}`,
        time: formatRange(b.startsAt, b.endsAt),
        isPast: b.endsAt <= now,
        status: b.status,
        counterpart:
          user.role === UserRole.TUTOR ? b.student.fullName : b.tutor.fullName,
        teachingMode: b.teachingMode,
        amountVnd: Number(b.grossAmountSnapshot),
        paymentStatus: b.payment?.status ?? 'NOT_CREATED',
        reviewed: Boolean(b.review),
      })),
    };
  }

  private async myPayments(user: AuthenticatedUser) {
    const all = await this.payments.listMine(user);
    const paid = all.filter((p) => p.status === 'PAID');
    const isTutor = user.role === UserRole.TUTOR;
    const amountOf = (p: (typeof all)[number]) =>
      Number(isTutor ? p.tutorPayoutAmount : p.amount);

    return {
      total: all.length,
      paidCount: paid.length,
      paidTotalVnd: paid.reduce((sum, p) => sum + amountOf(p), 0),
      latest: all.slice(0, 15).map((p) => ({
        link: `/payments/${p.id}`,
        lessonTime: formatRange(p.booking.startsAt, p.booking.endsAt),
        counterpart: isTutor ? p.payer.fullName : p.tutor.fullName,
        amountVnd: amountOf(p),
        status: p.status,
        payoutStatus: p.payoutStatus,
      })),
    };
  }

  private async myTutorAccount(user: AuthenticatedUser) {
    const [profile, availability, wallet] = await Promise.all([
      this.tutors.getMyProfile(user),
      this.tutors.getMyAvailability(user),
      this.wallet.getMine(user),
    ]);

    return {
      verificationStatus: profile.verificationStatus,
      rejectionReason: profile.rejectionReason,
      headline: profile.headline,
      hourlyRateVnd: profile.hourlyRate,
      experienceYears: profile.experienceYears,
      subjects: profile.subjects.map((s) => `${s.subject.name} (${s.level})`),
      thisWeekSlots: availability.slots.map((s) => ({
        time: formatRange(s.startsAt, s.endsAt),
        booked: s.isBooked,
      })),
      wallet: {
        availableVnd: Number(wallet.availableBalance),
        withdrawnVnd: Number(wallet.withdrawnBalance),
        // Bank account details are deliberately left out.
        recentWithdrawals: wallet.withdrawals.map((w) => ({
          amountVnd: Number(w.amount),
          status: w.status,
        })),
      },
    };
  }
}

function compactTutor(tutor: Omit<TutorCard, 'verified'>) {
  return {
    id: tutor.id,
    name: tutor.fullName,
    headline: tutor.headline,
    bioExcerpt: tutor.bioExcerpt,
    subjects: tutor.subjects.map((s) => `${s.subject.name} (${s.level})`),
    hourlyRateVnd: tutor.hourlyRate ? Number(tutor.hourlyRate) : null,
    ratingAvg: Number(tutor.ratingAvg),
    completedSessions: tutor.totalSessions,
    experienceYears: tutor.experienceYears,
    teachingMode: tutor.teachingMode,
    location: [tutor.locationDistrict, tutor.locationCity]
      .filter(Boolean)
      .join(', '),
  };
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, 100)
    : undefined;
}

function num(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function oneOf<T extends string>(value: unknown, allowed: T[]) {
  return allowed.find((item) => item === value);
}

function date(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }
  const parsed = vnDayStart(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function time(value: unknown) {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value)
    ? value
    : undefined;
}

function numbers(values: Array<string | number | null>) {
  return values
    .filter((v) => v !== null)
    .map(Number)
    .sort((a, b) => a - b);
}

function summarize(sorted: number[]) {
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  const total = sorted.reduce((a, b) => a + b, 0);

  return {
    min: sorted[0],
    average: Math.round((total / sorted.length) * 100) / 100,
    median,
    max: sorted[sorted.length - 1],
  };
}

function countBy(values: string[]) {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}
