import React, { useEffect, useMemo, useState } from 'react';
import { EmptyState } from './components/layout/EmptyState';
import { ExchangeDetailsPane } from './components/layout/ExchangeDetailsPane';
import { MemoizedRequestsPane } from './components/layout/RequestsPane';
import { SessionsSidebar } from './components/layout/SessionsSidebar';
import { useAnnotations } from './hooks/useAnnotations';
import { useResizablePanels } from './hooks/useResizablePanels';
import { useSessionListPreferences } from './hooks/useSessionListPreferences';
import { useSessions } from './hooks/useSessions';
import { useTheme } from './hooks/useTheme';
import { stringToColor } from './utils/ui';

// API Base URL - static JSON files served from ./api/*.json
const API_BASE = '';

type MobilePane = 'sessions' | 'requests' | 'details';

const App: React.FC = () => {
  const { isDarkMode, toggleTheme } = useTheme();
  const { isNewestFirst, toggleSortOrder } = useSessionListPreferences();
  const [systemPromptFilter, setSystemPromptFilter] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  const [mobilePane, setMobilePane] = useState<MobilePane>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('session')
      ? 'details'
      : 'sessions'
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const {
    sessionsWidth,
    requestsWidth,
    isSessionsCollapsed,
    setIsSessionsCollapsed,
    isRequestsCollapsed,
    setIsRequestsCollapsed,
    startResizingSessions,
    startResizingRequests,
  } = useResizablePanels();

  const {
    sessionList,
    currentSession,
    isLoadingList,
    isLoadingSession,
    loadingExchangeSequenceId,
    watchStatus,
    selectedSessionId,
    setSelectedSessionId,
    selectedExchangeId,
    setSelectedExchangeId,
    deleteSession,
    selectedExchange: currentExchange,
  } = useSessions({ apiBase: API_BASE, pollMs: 2000, isNewestFirst });

  const { annotations, setAnnotations, ensureLoaded, updateSessionNote, updateRequestNote } = useAnnotations({
    apiBase: API_BASE,
  });

  // Ensure annotations are loaded when session changes (fallback)
  useEffect(() => {
    if (!selectedSessionId) return;
    if (annotations[selectedSessionId]) return;
    void ensureLoaded(selectedSessionId);
  }, [annotations, ensureLoaded, selectedSessionId]);

  const filteredExchanges = useMemo(() => {
    if (!currentSession) return [];
    if (!systemPromptFilter) return currentSession.exchanges;
    return currentSession.exchanges.filter(
      (ex) => stringToColor(ex.systemPromptKey) === systemPromptFilter
    );
  }, [currentSession, systemPromptFilter]);

  const handleDeleteSession = async (sessionId: string) => {
    const deleted = await deleteSession(sessionId);
    if (deleted) {
      setAnnotations((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    }

    return deleted;
  };

  const handleSelectSession = (sessionId: string) => {
    setSelectedSessionId(sessionId);
    if (isMobile) setMobilePane('requests');
  };

  const handleSelectExchange = (exchangeId: string) => {
    setSelectedExchangeId(exchangeId);
    if (isMobile) setMobilePane('details');
  };

  return (
    <div
      className={`${
        isDarkMode ? 'dark' : ''
      } h-dvh w-full flex flex-col md:flex-row bg-gray-50 dark:bg-[#0f172a] text-slate-900 dark:text-slate-200 overflow-hidden font-sans selection:bg-blue-200 dark:selection:bg-blue-500/30 transition-colors duration-200`}
    >
      {sessionList.length === 0 ? (
        <EmptyState
          isDarkMode={isDarkMode}
          isLoadingList={isLoadingList}
          onToggleTheme={toggleTheme}
          outputDir={watchStatus?.output_dir ?? null}
          isDefaultOutputDir={watchStatus?.is_default_output_dir ?? false}
          isRecording={watchStatus?.active ?? false}
          recordingSessionId={watchStatus?.session_id ?? null}
          watchMode={watchStatus?.mode ?? null}
        />
      ) : (
        <>
          {isMobile && (
            <nav className="flex-shrink-0 border-b border-gray-200 dark:border-slate-800 bg-white dark:bg-[#0b1120] px-2 py-1.5 flex items-center gap-1">
              {(
                [
                  { id: 'sessions', label: `Sessions (${sessionList.length})` },
                  { id: 'requests', label: `Requests (${filteredExchanges.length})` },
                  { id: 'details', label: 'Details' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMobilePane(tab.id)}
                  className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium truncate transition-colors ${
                    mobilePane === tab.id
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-800/70'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          )}

          {(!isMobile || mobilePane === 'sessions') && (
            <SessionsSidebar
              width={isMobile ? ('100%' as unknown as number) : sessionsWidth}
              isCollapsed={isMobile ? false : isSessionsCollapsed}
              setIsCollapsed={setIsSessionsCollapsed}
              onStartResize={startResizingSessions}
              sessionList={sessionList}
              selectedSessionId={selectedSessionId}
              onSelectSession={handleSelectSession}
              isDarkMode={isDarkMode}
              onToggleTheme={toggleTheme}
              isNewestFirst={isNewestFirst}
              onToggleSortOrder={toggleSortOrder}
              annotations={annotations}
              onUpdateSessionNote={updateSessionNote}
              onDeleteSession={handleDeleteSession}
              appVersion={watchStatus?.version}
              appCommit={watchStatus?.commit || __BUILD_COMMIT__ || null}
            />
          )}

          {(!isMobile || mobilePane === 'requests') && (
            <MemoizedRequestsPane
              width={isMobile ? ('100%' as unknown as number) : requestsWidth}
              isCollapsed={isMobile ? false : isRequestsCollapsed}
              setIsCollapsed={setIsRequestsCollapsed}
              onStartResize={startResizingRequests}
              currentSessionName={currentSession?.name}
              filteredExchanges={filteredExchanges}
              isLoadingSession={isLoadingSession}
              selectedExchangeId={selectedExchangeId}
              onSelectExchange={handleSelectExchange}
              systemPromptFilter={systemPromptFilter}
              setSystemPromptFilter={setSystemPromptFilter}
              selectedSessionId={selectedSessionId}
              annotations={annotations}
              onUpdateRequestNote={updateRequestNote}
            />
          )}

          {(!isMobile || mobilePane === 'details') && (
            <ExchangeDetailsPane
              currentExchange={currentExchange}
              sessionExchanges={filteredExchanges}
              isLoadingSession={isLoadingSession}
              isLoadingExchangeDetails={
                !!currentExchange &&
                ((!currentExchange.hasFullDetails && currentExchange.id === selectedExchangeId) ||
                  loadingExchangeSequenceId === currentExchange.sequenceId)
              }
            />
          )}
        </>
      )}
    </div>
  );
};

export default App;
