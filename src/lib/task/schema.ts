import { z } from "zod";

import {
  assigneeSchema,
  dueDateSchema,
  idSchema,
  prioritySchema,
  tagSchema,
} from "@/lib/board/schema";

// The shape of GET /api/v2/tasks/{id} (TaskDto in taskbuddy-api): one task,
// everything about it but the contents of its files.

const count = z.number().int().nonnegative();

export const checklistItemSchema = z.object({
  id: idSchema,
  text: z.string(),
  done: z.boolean(),
});

export const attachmentSchema = z.object({
  id: idSchema,
  fileName: z.string(),
  mimeType: z.string(),
  /** In bytes, as the old app recorded it at the upload; null when it did not
   * (or recorded a size below zero: a file is not refused for its size). */
  size: z
    .number()
    .int()
    .nullable()
    .transform((size) => (size !== null && size < 0 ? null : size)),
});

export const taskSchema = z.object({
  id: idSchema,
  title: z.string(),
  /** Plain text from the old app's text field. */
  description: z.string().nullable(),
  /** HTML from the old app's editor (Quill 2): shown only once it is sanitised. */
  content: z.string().nullable(),
  statusId: idSchema.nullable(),
  priority: prioritySchema.nullable(),
  dueDate: dueDateSchema,
  tags: z.array(tagSchema),
  /** The user's boards the task is on. */
  boardIds: z.array(idSchema),
  commentCount: count,
  attachments: z.array(attachmentSchema),
  assignee: assigneeSchema.nullable(),
  /** The whole checklist, top first. */
  checklist: z.object({
    done: count,
    total: count,
    items: z.array(checklistItemSchema),
  }),
  /** Instants ("2026-12-08T10:15:30.123Z"), not shown yet. */
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

export type Task = z.output<typeof taskSchema>;
export type Attachment = z.output<typeof attachmentSchema>;
