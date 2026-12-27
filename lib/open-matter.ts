import type { Matter } from './types';

export function isOpenMatter(m: Pick<Matter,'status'|'archived'>) {
  return !m.archived && !/^(closed|file closed|archived|declined)$/i.test(m.status?.trim());
}
