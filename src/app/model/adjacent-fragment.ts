/** 0085-FEAT: the Responder's getAdjacentFragment reply — where the neighbouring fragment lives. */
export interface AdjacentFragment {
  id: number;
  pageId: number;
  diaryId: number;
  year: number;
  month: number;
  day: number;
}

export interface AdjacentFragmentReply {
  fragment: AdjacentFragment | null;
}
