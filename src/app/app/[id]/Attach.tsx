"use client";

import { followFileError } from "@/copy/follow";
import { PaperUpload } from "@/ui/PaperUpload";
import { attach } from "../actions";

/** Adds files to a request from the phone: a photo of a paper, or a PDF. Picking them sends them. */
export function Attach({ clientId, more }: { clientId: number; /** The request already has files: the button is a small plus beside them. */ more: boolean }) {
  return <PaperUpload send={attach.bind(null, clientId)} name="ملفات المعاملة" look={more ? "more" : "soft"} label="أرفق ملفاً" error={followFileError} />;
}
