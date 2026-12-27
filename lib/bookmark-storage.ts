import { REVIEW_BOOKMARK_KEY, saveReviewBookmark } from './review-bookmark';
import type { CheckSession } from './file-review';

// The browser slot is optional. It never participates in a case write.
// Clear or sign-out must win even when a previous digest finishes late.
let generation=0;
export function clearReviewBookmark() {
  generation++;
  try { window.sessionStorage.removeItem(REVIEW_BOOKMARK_KEY); return true; }
  catch { return false; }
}
export function readReviewBookmark() {
  try { return window.sessionStorage.getItem(REVIEW_BOOKMARK_KEY); }
  catch { return null; }
}
export async function storeReviewBookmark(session:CheckSession, viewer:string, today:string) {
  const version=++generation;
  try {
    const text=await saveReviewBookmark(session,viewer,today);
    if(version!==generation) return false;
    window.sessionStorage.setItem(REVIEW_BOOKMARK_KEY,text);
    if(readReviewBookmark()!==text) throw Error('Browser storage unavailable');
    return true;
  } catch {
    if(version===generation) clearReviewBookmark();
    return false;
  }
}
