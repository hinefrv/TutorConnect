import { PrismaService } from '../prisma/prisma.service';
import { ReportContent, scrubRecording } from './report';

/** Quotes are pieces of the transcript, so they go when the transcript does. */
export async function scrubReport(prisma: PrismaService, recordingId: string) {
  const recording = await prisma.recording.findUnique({
    where: { id: recordingId },
    select: { lessonId: true },
  });
  if (!recording) return;
  const { lessonId } = recording;
  // What was indexed or generated from this transcript goes with it.
  const sourceKey = `transcript:${recordingId}`;
  await prisma.knowledgeChunk.deleteMany({ where: { sourceKey } });
  await prisma.studySet.deleteMany({
    where: { sourceKeys: { has: sourceKey } },
  });
  const report = await prisma.lessonReport.findUnique({ where: { lessonId } });
  if (!report) return;
  const scrub = (value: unknown) =>
    value ? scrubRecording(value as ReportContent, recordingId) : undefined;
  await prisma.lessonReport.update({
    where: { lessonId },
    data: {
      draft: scrub(report.draft),
      published: scrub(report.published),
      aiDraft: scrub(report.aiDraft),
    },
  });
  await prisma.summaryJob.updateMany({
    where: { lessonId },
    data: { sourceHash: null },
  });
}
