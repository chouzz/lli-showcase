import { useCallback, useRef, useState } from 'react';
import type { AnnotationData } from '../types';

export function useAnnotations(options: { apiBase: string }) {
  const { apiBase } = options;

  const [annotations, setAnnotations] = useState<Record<string, AnnotationData>>({});
  const loadedSessionsRef = useRef<Set<string>>(new Set());
  const latestSessionNotesRef = useRef<Record<string, string>>({});
  const inFlightFetchesRef = useRef<Map<string, Promise<AnnotationData | null>>>(new Map());

  const fetchAnnotationsRaw = useCallback(
    async (sessionId: string): Promise<AnnotationData | null> => {
      const existingFetch = inFlightFetchesRef.current.get(sessionId);
      if (existingFetch) return existingFetch;

      const promise = (async () => {
        try {
          const res = await fetch(`${apiBase}/api/sessions/${sessionId}/annotations.json`);
          if (res.ok) {
            const data = (await res.json()) as AnnotationData;
            loadedSessionsRef.current.add(sessionId);
            const draftNote = latestSessionNotesRef.current[sessionId];
            const merged = draftNote !== undefined ? { ...data, session_note: draftNote } : data;
            setAnnotations((prev) => ({ ...prev, [sessionId]: merged }));
            return merged;
          }
        } catch (error) {
          console.error('Failed to fetch annotations', error);
        } finally {
          inFlightFetchesRef.current.delete(sessionId);
        }
        return null;
      })();

      inFlightFetchesRef.current.set(sessionId, promise);
      return promise;
    },
    [apiBase]
  );

  const fetchAnnotations = useCallback(
    async (sessionId: string) => {
      const data = await fetchAnnotationsRaw(sessionId);
      return data ?? ({ session_note: '', requests: {} } satisfies AnnotationData);
    },
    [fetchAnnotationsRaw]
  );

  // Batch fetch annotations for multiple sessions
  const fetchAllAnnotations = useCallback(
    async (sessionIds: string[]) => {
      const results: Record<string, AnnotationData> = {};

      // Fetch all annotations in parallel
      const fetchPromises = sessionIds.map(async (sessionId) => {
        try {
          const res = await fetch(`${apiBase}/api/sessions/${sessionId}/annotations.json`);
          if (res.ok) {
            const data = (await res.json()) as AnnotationData;
            results[sessionId] = data;
          } else {
            results[sessionId] = { session_note: '', requests: {} };
          }
        } catch (error) {
          console.error(`Failed to fetch annotations for ${sessionId}`, error);
          results[sessionId] = { session_note: '', requests: {} };
        }
      });

      await Promise.all(fetchPromises);

      // Update state with all fetched annotations
      setAnnotations((prev) => ({ ...prev, ...results }));
      return results;
    },
    [apiBase]
  );

  const ensureLoaded = async (sessionId: string) => {
    if (loadedSessionsRef.current.has(sessionId) && annotations[sessionId]) {
      return annotations[sessionId];
    }
    return await fetchAnnotations(sessionId);
  };

  const updateSessionNote = (_sessionId: string, _note: string) => {
    // Read-only static showcase mode
  };

  const updateRequestNote = (_sessionId: string, _sequenceId: string, _note: string) => {
    // Read-only static showcase mode
  };

  return {
    annotations,
    setAnnotations,
    ensureLoaded,
    fetchAnnotations,
    fetchAllAnnotations,
    updateSessionNote,
    updateRequestNote,
  };
}
