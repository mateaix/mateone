import type { AnnotationStroke } from './imageAnnotation';

export interface ImageAnnotationDraft {
  strokes: AnnotationStroke[];
  redoStack: AnnotationStroke[];
}

export const EMPTY_IMAGE_ANNOTATION_DRAFT: ImageAnnotationDraft = {
  strokes: [],
  redoStack: [],
};

export function getImageDraftKey(
  item: { src?: string } | null | undefined,
  index: number,
): string {
  return item?.src ? item.src : `idx:${index}`;
}

export function getDraftForImage(
  drafts: Record<string, ImageAnnotationDraft>,
  key: string,
): ImageAnnotationDraft {
  return drafts[key] ?? EMPTY_IMAGE_ANNOTATION_DRAFT;
}

export function saveDraftForImage(
  drafts: Record<string, ImageAnnotationDraft>,
  key: string,
  draft: ImageAnnotationDraft,
): Record<string, ImageAnnotationDraft> {
  if (draft.strokes.length === 0 && draft.redoStack.length === 0) {
    if (!(key in drafts)) return drafts;
    const next = { ...drafts };
    delete next[key];
    return next;
  }
  return {
    ...drafts,
    [key]: draft,
  };
}

export function clearDraftForImage(
  drafts: Record<string, ImageAnnotationDraft>,
  key: string,
): Record<string, ImageAnnotationDraft> {
  if (!(key in drafts)) return drafts;
  const next = { ...drafts };
  delete next[key];
  return next;
}

export function countAnnotatedImages(
  drafts: Record<string, ImageAnnotationDraft>,
): number {
  let count = 0;
  for (const draft of Object.values(drafts)) {
    if (draft.strokes.length > 0) count += 1;
  }
  return count;
}
