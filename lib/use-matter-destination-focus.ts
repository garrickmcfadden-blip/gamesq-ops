'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Consume explicit selection requests after the destination DOM has committed. */
export function useMatterDestinationFocus(activeView: string) {
  const [request, setRequest] = useState(0);
  const consumed = useRef(0);
  const task = useRef<string>();

  useEffect(() => {
    if (request === consumed.current) return;
    consumed.current = request;
    // If navigation superseded the request, consume it without stealing focus later.
    if (activeView !== 'mission') return;
    const match = task.current && document.getElementById('workspace-task-' + task.current);
    if (match) {
      match.focus({preventScroll:true});
      match.scrollIntoView({block:'center'});
      return;
    }
    const destination = document.getElementById('matter-workspace-title')
      ?? document.getElementById('workspace-content');
    destination?.focus();
  }, [activeView, request]);

  return useCallback((id?:string) => {
    task.current = id;
    setRequest(previous => previous + 1);
  }, []);
}
