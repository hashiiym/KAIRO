import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Play,
  Check,
  RefreshCw,
  ArrowLeft,
  Link as LinkIcon,
  Tv,
  BookOpen,
  Calendar,
  X,
} from 'lucide-react';
import { format, addDays, parseISO } from 'date-fns';
import confetti from 'canvas-confetti';
import RetroWindow from './components/RetroWindow';
import { INITIAL_SYLLABUS } from './SyllabusDesk';
import { sound } from './utils/audio';
import { supabase } from './utils/storage';

const LOCAL_STORAGE_KEY = 'retrocal_syllabus_v1';

function normalizeAltIds(raw) {
  if (Array.isArray(raw)) return raw.filter((id) => typeof id === 'string' && id.trim());
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string' && id.trim());
    } catch {
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return [];
}

export function extractYouTubeVideoId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;

      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        const id = parts[1];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
  } catch {
    // Fallback regex below
  }

  const regexMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return regexMatch ? regexMatch[1] : null;
}

function sortTopicsByOrder(items) {
  return [...items].sort((a, b) => {
    const orderA = typeof a.sort_order === 'number' ? a.sort_order : Number.MAX_SAFE_INTEGER;
    const orderB = typeof b.sort_order === 'number' ? b.sort_order : Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;

    const modA = (a.module_name || '').toLowerCase();
    const modB = (b.module_name || '').toLowerCase();
    if (modA !== modB) return modA.localeCompare(modB, undefined, { numeric: true });

    return (a.topic || '').localeCompare(b.topic || '', undefined, { numeric: true });
  });
}

export default function CourseDesk({
  onClose,
  syllabusItems: externalSyllabusItems,
  onSyllabusChange,
  targetTopic,
}) {
  const [internalSyllabusItems, setInternalSyllabusItems] = useState([]);
  const syllabusItems = externalSyllabusItems ?? internalSyllabusItems;

  const [isLoading, setIsLoading] = useState(!externalSyllabusItems?.length);
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [activeTopicId, setActiveTopicId] = useState(null);
  const [collapsedModules, setCollapsedModules] = useState({});

  const [isFetchingVideo, setIsFetchingVideo] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [statusFeedback, setStatusFeedback] = useState('');
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  // Auto-Scheduler controls state
  const [showAutoScheduler, setShowAutoScheduler] = useState(false);
  const [scheduleStartDate, setScheduleStartDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [topicsPerDay, setTopicsPerDay] = useState(2);
  const [isScheduling, setIsScheduling] = useState(false);

  // Guard against duplicate in-flight YouTube fetches for the same topic
  const fetchingTopicIdsRef = useRef(new Set());
  const syllabusItemsRef = useRef(syllabusItems);
  syllabusItemsRef.current = syllabusItems;

  const saveLocalCache = (items) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
    } catch (e) {
      console.warn('CourseDesk localStorage sync warning:', e);
    }
  };

  const updateSyllabusItems = (updater) => {
    if (typeof onSyllabusChange === 'function') {
      const base = syllabusItemsRef.current || [];
      const next = typeof updater === 'function' ? updater(base) : updater;
      syllabusItemsRef.current = next;
      onSyllabusChange(next);
      saveLocalCache(next);
    } else {
      setInternalSyllabusItems((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        saveLocalCache(next);
        return next;
      });
    }
  };

  const showFeedback = (msg) => {
    setStatusFeedback(msg);
    setTimeout(() => {
      setStatusFeedback((curr) => (curr === msg ? '' : curr));
    }, 4500);
  };

  // Load syllabus items from Supabase (with local fallback matching SyllabusDesk)
  useEffect(() => {
    let isMounted = true;

    const loadSyllabus = async () => {
      setIsLoading(true);
      try {
        let userId = null;
        if (supabase) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          userId = session?.user?.id || null;

          let query = supabase
            .from('syllabus')
            .select('*')
            .order('sort_order', { ascending: true });
          if (userId) query = query.eq('user_id', userId);

          let { data, error } = await query;

          // Fallback if sort_order column is not yet present on table
          if (error) {
            let fallbackQuery = supabase
              .from('syllabus')
              .select('*')
              .order('subject', { ascending: true })
              .order('module_name', { ascending: true });
            if (userId) fallbackQuery = fallbackQuery.eq('user_id', userId);
            const fallbackRes = await fallbackQuery;
            data = fallbackRes.data;
            error = fallbackRes.error;
          }

          if (!error && Array.isArray(data) && data.length > 0) {
            if (!isMounted) return;
            updateSyllabusItems(data);
            setIsLoading(false);
            return;
          }
        }

        if (externalSyllabusItems && externalSyllabusItems.length > 0) {
          if (!isMounted) return;
          setIsLoading(false);
          return;
        }

        const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (saved) {
          try {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) {
              if (!isMounted) return;
              updateSyllabusItems(parsed);
              setIsLoading(false);
              return;
            }
          } catch {
            // fallback to initial demo data
          }
        }

        if (!isMounted) return;
        updateSyllabusItems(INITIAL_SYLLABUS);
      } catch (err) {
        console.error('CourseDesk load error:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadSyllabus();

    return () => {
      isMounted = false;
    };
  }, []);

  // Jump directly to a subject & topic when opened from Calendar [CLASS] badge
  useEffect(() => {
    if (!targetTopic?.subject) return;
    setSelectedSubject(targetTopic.subject);
    setCollapsedModules({});
    setVideoError('');
    setCustomUrlInput('');
    if (targetTopic.topicId) {
      setActiveTopicId(targetTopic.topicId);
    }
  }, [targetTopic]);

  // Group all syllabus rows by subject for Course Lobby (View 1)
  const courseSummaries = useMemo(() => {
    const groups = {};
    for (const item of syllabusItems) {
      const subj = (item.subject || 'GENERAL STUDIES').trim();
      if (!groups[subj]) {
        groups[subj] = [];
      }
      groups[subj].push(item);
    }

    return Object.entries(groups)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([subject, rawTopics]) => {
        const sorted = sortTopicsByOrder(rawTopics);
        const total = sorted.length;
        const learned = sorted.filter((t) => Boolean(t.is_learned)).length;
        const revised = sorted.filter((t) => Boolean(t.is_revised)).length;
        const learnedPct = total > 0 ? Math.round((learned / total) * 100) : 0;
        const revisedPct = total > 0 ? Math.round((revised / total) * 100) : 0;
        const nextUnlearned = sorted.find((t) => !t.is_learned) || sorted[0] || null;
        const moduleCount = new Set(sorted.map((t) => t.module_name || 'Module 1')).size;

        return {
          subject,
          topics: sorted,
          total,
          learned,
          revised,
          learnedPct,
          revisedPct,
          moduleCount,
          nextUnlearned,
        };
      });
  }, [syllabusItems]);

  // Active course modules & linear topic list for Classroom Split View (View 2)
  const activeCourse = useMemo(() => {
    if (!selectedSubject) return null;
    return courseSummaries.find((c) => c.subject === selectedSubject) || null;
  }, [courseSummaries, selectedSubject]);

  const groupedModules = useMemo(() => {
    if (!activeCourse) return [];
    const map = new Map();
    for (const item of activeCourse.topics) {
      const modName = item.module_name || 'Module 1: Core Concepts';
      if (!map.has(modName)) map.set(modName, []);
      map.get(modName).push(item);
    }
    return Array.from(map.entries()).map(([moduleName, topics]) => ({
      moduleName,
      topics,
    }));
  }, [activeCourse]);

  // Linear ordered list matching sidebar module -> topic hierarchy
  const linearTopics = useMemo(() => {
    return groupedModules.flatMap((m) => m.topics);
  }, [groupedModules]);

  const activeTopicIndex = useMemo(() => {
    if (!activeTopicId) return -1;
    return linearTopics.findIndex((t) => t.id === activeTopicId);
  }, [linearTopics, activeTopicId]);

  const activeTopic = useMemo(() => {
    if (activeTopicIndex >= 0) return linearTopics[activeTopicIndex];
    return null;
  }, [linearTopics, activeTopicIndex]);

  // Ensure the module containing the active topic is expanded
  useEffect(() => {
    if (!activeTopic) return;
    const modName = activeTopic.module_name || 'Module 1: Core Concepts';
    setCollapsedModules((prev) => {
      if (!prev[modName]) return prev;
      return { ...prev, [modName]: false };
    });
  }, [activeTopic]);

  // Persist partial topic update to local state, localStorage, and Supabase
  const persistTopicUpdate = async (topicId, updates) => {
    updateSyllabusItems((prev) =>
      prev.map((item) => (item.id === topicId ? { ...item, ...updates } : item))
    );

    if (supabase) {
      try {
        const { error } = await supabase.from('syllabus').update(updates).eq('id', topicId);
        if (error) {
          console.error('Supabase syllabus update error:', error);
        }
      } catch (err) {
        console.error('Failed to update syllabus row in Supabase:', err);
      }
    }
  };

  // Fetch-Once, Cache-Forever: when activeTopic has no video_id, call /api/youtube once
  useEffect(() => {
    if (!activeTopic) {
      setVideoError('');
      setIsFetchingVideo(false);
      return;
    }

    if (activeTopic.video_id) {
      setVideoError('');
      setIsFetchingVideo(false);
      return;
    }

    const topicId = activeTopic.id;
    if (fetchingTopicIdsRef.current.has(topicId)) return;

    let cancelled = false;
    fetchingTopicIdsRef.current.add(topicId);
    setIsFetchingVideo(true);
    setVideoError('');

    const fetchAndCacheVideo = async () => {
      try {
        const response = await fetch('/api/youtube', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject: activeTopic.subject,
            topic: activeTopic.topic,
          }),
        });

        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(payload?.error || `YouTube fetch failed (${response.status})`);
        }

        if (!Array.isArray(payload) || payload.length === 0) {
          if (!cancelled) {
            setVideoError('NO LECTURE VIDEOS FOUND FOR THIS TOPIC. PASTE A YOUTUBE URL BELOW.');
          }
          return;
        }

        const primaryId = payload[0]?.videoId;
        const altIds = payload
          .slice(1)
          .map((item) => item?.videoId)
          .filter((id) => typeof id === 'string' && id && id !== primaryId);

        if (!primaryId) {
          if (!cancelled) {
            setVideoError('INVALID VIDEO RESPONSE FROM SERVER. PASTE A YOUTUBE URL BELOW.');
          }
          return;
        }

        await persistTopicUpdate(topicId, {
          video_id: primaryId,
          alt_video_ids: altIds,
        });

        if (!cancelled) {
          showFeedback(`CACHED LECTURE VIDEO (${payload[0].channelTitle || 'YOUTUBE'})`);
        }
      } catch (err) {
        console.error('CourseDesk YouTube fetch error:', err);
        if (!cancelled) {
          setVideoError(
            err?.message || 'UNABLE TO FETCH VIDEO AUTOMATICALLY. PASTE A YOUTUBE URL BELOW.'
          );
        }
      } finally {
        fetchingTopicIdsRef.current.delete(topicId);
        if (!cancelled) setIsFetchingVideo(false);
      }
    };

    fetchAndCacheVideo();

    return () => {
      cancelled = true;
    };
  }, [activeTopic?.id, activeTopic?.video_id, retryNonce]);

  // View 1 -> View 2 handler
  const handleResumeClass = (course) => {
    sound.playClick();
    setSelectedSubject(course.subject);
    setCollapsedModules({});
    setVideoError('');
    setCustomUrlInput('');
    if (course.nextUnlearned) {
      setActiveTopicId(course.nextUnlearned.id);
    }
  };

  const handleBackToLobby = () => {
    sound.playClick();
    setSelectedSubject(null);
    setActiveTopicId(null);
    setVideoError('');
    setCustomUrlInput('');
  };

  const handleSelectTopic = (topicItem) => {
    sound.playClick();
    setVideoError('');
    setActiveTopicId(topicItem.id);
  };

  const toggleModuleCollapse = (moduleName) => {
    sound.playClick();
    setCollapsedModules((prev) => ({
      ...prev,
      [moduleName]: !prev[moduleName],
    }));
  };

  // Player Control Bar Actions
  const handlePrevTopic = () => {
    if (activeTopicIndex <= 0) return;
    sound.playClick();
    setVideoError('');
    setActiveTopicId(linearTopics[activeTopicIndex - 1].id);
  };

  const handleNextTopic = () => {
    if (activeTopicIndex < 0 || activeTopicIndex >= linearTopics.length - 1) return;
    sound.playClick();
    setVideoError('');
    setActiveTopicId(linearTopics[activeTopicIndex + 1].id);
  };

  const handleCompleteAndNext = async () => {
    if (!activeTopic) return;

    sound.playComplete();
    if (activeTopic.is_revised) {
      sound.playCelebration();
      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.7 },
        colors: ['#000000', '#666666', '#ffffff'],
      });
    }

    await persistTopicUpdate(activeTopic.id, { is_learned: true });

    if (activeTopicIndex >= 0 && activeTopicIndex < linearTopics.length - 1) {
      const nextItem = linearTopics[activeTopicIndex + 1];
      setVideoError('');
      setActiveTopicId(nextItem.id);
      showFeedback(`MARKED LEARNED → LOADED NEXT TOPIC`);
    } else {
      showFeedback(`COURSE COMPLETE! ALL TOPICS IN ${activeCourse?.subject} REVIEWED.`);
    }
  };

  const altVideoList = useMemo(() => {
    if (!activeTopic) return [];
    return normalizeAltIds(activeTopic.alt_video_ids).filter(
      (id) => id && id !== activeTopic.video_id
    );
  }, [activeTopic]);

  const handleSwapVideo = async () => {
    if (!activeTopic) return;
    if (altVideoList.length === 0) {
      sound.playClick();
      showFeedback('NO ALTERNATE VIDEOS CACHED. PASTE A CUSTOM YT URL INSTEAD.');
      return;
    }

    sound.playClick();
    const nextVideoId = altVideoList[0];
    const remaining = altVideoList.slice(1);
    const rotatedAltIds = activeTopic.video_id ? [...remaining, activeTopic.video_id] : remaining;

    setVideoError('');
    await persistTopicUpdate(activeTopic.id, {
      video_id: nextVideoId,
      alt_video_ids: rotatedAltIds,
    });
    showFeedback(`SWAPPED TO ALT LECTURE (${nextVideoId})`);
  };

  const handleSaveCustomUrl = async (e) => {
    e.preventDefault();
    if (!activeTopic) return;

    const extractedId = extractYouTubeVideoId(customUrlInput);
    if (!extractedId) {
      sound.playDelete();
      showFeedback('INVALID YOUTUBE URL. EXPECTED youtube.com/watch?v=... OR youtu.be/...');
      return;
    }

    sound.playAdd();
    const updatedAlts =
      activeTopic.video_id && activeTopic.video_id !== extractedId
        ? [activeTopic.video_id, ...altVideoList.filter((id) => id !== extractedId)]
        : altVideoList.filter((id) => id !== extractedId);

    setVideoError('');
    await persistTopicUpdate(activeTopic.id, {
      video_id: extractedId,
      alt_video_ids: updatedAlts,
    });
    setCustomUrlInput('');
    showFeedback(`SAVED CUSTOM VIDEO (${extractedId})`);
  };

  const handleRetryFetchVideo = () => {
    if (!activeTopic) return;
    sound.playClick();
    setVideoError('');
    fetchingTopicIdsRef.current.delete(activeTopic.id);
    setRetryNonce((n) => n + 1);
  };

  // Manual scheduled_date set/clear for a single topic
  const handleSetTopicDate = async (topicId, rawDate) => {
    const nextDate = rawDate && rawDate.trim() ? rawDate.trim() : null;
    sound.playClick();
    await persistTopicUpdate(topicId, { scheduled_date: nextDate });
    showFeedback(nextDate ? `SCHEDULED TOPIC FOR ${nextDate}` : 'CLEARED SCHEDULED DATE');
  };

  // Auto-Schedule all unlearned topics sequentially for the active subject
  const handleAutoSchedule = async (e) => {
    e.preventDefault();
    if (!activeCourse) return;

    const unlearnedTopics = linearTopics.filter((t) => !t.is_learned);
    if (unlearnedTopics.length === 0) {
      sound.playClick();
      showFeedback('ALL TOPICS ARE ALREADY LEARNED — NOTHING TO SCHEDULE.');
      return;
    }

    const perDay = Math.max(1, Math.min(20, Number(topicsPerDay) || 2));
    const parsedStart = scheduleStartDate ? parseISO(scheduleStartDate) : new Date();
    const baseDate = isNaN(parsedStart.getTime()) ? new Date() : parsedStart;

    setIsScheduling(true);
    try {
      const assignmentMap = new Map();
      const dateGroups = new Map();

      unlearnedTopics.forEach((topicItem, idx) => {
        const dayOffset = Math.floor(idx / perDay);
        const dateStr = format(addDays(baseDate, dayOffset), 'yyyy-MM-dd');
        assignmentMap.set(topicItem.id, dateStr);
        if (!dateGroups.has(dateStr)) dateGroups.set(dateStr, []);
        dateGroups.get(dateStr).push(topicItem.id);
      });

      // Update local React state & localStorage immediately
      updateSyllabusItems((prev) =>
        prev.map((item) =>
          assignmentMap.has(item.id)
            ? { ...item, scheduled_date: assignmentMap.get(item.id) }
            : item
        )
      );

      // Batch update in Supabase grouped by assigned date
      if (supabase) {
        const results = await Promise.all(
          Array.from(dateGroups.entries()).map(([dateStr, ids]) =>
            supabase.from('syllabus').update({ scheduled_date: dateStr }).in('id', ids)
          )
        );
        const firstErr = results.find((r) => r.error)?.error;
        if (firstErr) {
          console.error('Supabase auto-schedule batch error:', firstErr);
        }
      }

      sound.playComplete();
      const startStr = format(baseDate, 'yyyy-MM-dd');
      showFeedback(
        `AUTO-SCHEDULED ${unlearnedTopics.length} TOPICS FROM ${startStr} (${perDay}/DAY)`
      );
    } catch (err) {
      console.error('Auto-schedule error:', err);
      showFeedback('ERROR SCHEDULING TOPICS.');
    } finally {
      setIsScheduling(false);
    }
  };

  // Clear scheduled_date for all topics in the active subject
  const handleClearSubjectSchedule = async () => {
    if (!activeCourse) return;
    sound.playDelete();
    const subjectIds = activeCourse.topics.map((t) => t.id);
    const idSet = new Set(subjectIds);

    updateSyllabusItems((prev) =>
      prev.map((item) => (idSet.has(item.id) ? { ...item, scheduled_date: null } : item))
    );

    if (supabase && subjectIds.length > 0) {
      try {
        const { error } = await supabase
          .from('syllabus')
          .update({ scheduled_date: null })
          .in('id', subjectIds);
        if (error) console.error('Supabase clear schedule error:', error);
      } catch (err) {
        console.error('Clear schedule error:', err);
      }
    }

    showFeedback(`CLEARED ALL SCHEDULED DATES FOR ${activeCourse.subject}`);
  };

  // ── VIEW 1: COURSE LOBBY ───────────────────────────────────────────────────
  if (!selectedSubject || !activeCourse) {
    return (
      <RetroWindow
        title="COURSE PLAYER // CLASSROOM LOBBY"
        subtitle={`${courseSummaries.length} COURSES`}
        icon="📺"
        onClose={onClose}
        statusText={`CLASSROOM READY | ${syllabusItems.length} TOTAL TOPICS INDEXED`}
      >
        <div className="space-y-4 font-mono">
          {/* Lobby Banner */}
          <div className="border-2 border-black bg-neutral-100 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="font-pixel text-xs sm:text-sm font-bold flex items-center gap-2">
                <Tv className="w-4 h-4" />
                <span>RETROCAL LECTURE TERMINAL — COURSE LOBBY</span>
              </div>
              <p className="text-[11px] text-neutral-600 mt-0.5">
                Select a subject to resume from your next unlearned topic with cached YouTube lectures.
              </p>
            </div>
            <div className="text-[10px] font-pixel border border-black bg-white px-2 py-1 shrink-0">
              CACHE MODE: FETCH-ONCE
            </div>
          </div>

          {isLoading ? (
            <div className="border-2 border-black p-8 text-center font-pixel text-xs">
              LOADING COURSE DIRECTORY... _
            </div>
          ) : courseSummaries.length === 0 ? (
            <div className="border-2 border-black p-8 text-center space-y-2">
              <div className="font-pixel text-xs font-bold">NO COURSES FOUND IN SYLLABUS</div>
              <p className="text-xs text-neutral-600">
                Open [SYLLABUS] to import a CSV or add subjects and topics first.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {courseSummaries.map((course) => (
                <div
                  key={course.subject}
                  className="border-2 border-black bg-white shadow-[3px_3px_0px_#000] flex flex-col justify-between p-3.5"
                >
                  <div>
                    {/* Subject Card Header */}
                    <div className="flex items-start justify-between gap-2 border-b-2 border-black pb-2 mb-3">
                      <div>
                        <div className="text-[10px] font-mono text-neutral-500 uppercase">
                          {course.moduleCount} {course.moduleCount === 1 ? 'MODULE' : 'MODULES'}
                        </div>
                        <h3 className="font-pixel text-xs sm:text-sm font-bold leading-snug break-words">
                          {course.subject}
                        </h3>
                      </div>
                      <span className="border border-black bg-black text-white px-1.5 py-0.5 font-pixel text-[10px] shrink-0">
                        {course.total} TOPICS
                      </span>
                    </div>

                    {/* % Learned Progress Bar */}
                    <div className="mb-3">
                      <div className="flex items-center justify-between text-[10px] font-pixel mb-1">
                        <span>LEARNED</span>
                        <span>
                          {course.learned}/{course.total} ({course.learnedPct}%)
                        </span>
                      </div>
                      <div className="w-full h-3 border-2 border-black bg-white p-[1px]">
                        <div
                          className="h-full bg-black transition-all duration-300"
                          style={{ width: `${course.learnedPct}%` }}
                        />
                      </div>
                    </div>

                    {/* % Revised Progress Bar */}
                    <div className="mb-3">
                      <div className="flex items-center justify-between text-[10px] font-pixel mb-1">
                        <span>REVISED</span>
                        <span>
                          {course.revised}/{course.total} ({course.revisedPct}%)
                        </span>
                      </div>
                      <div className="w-full h-3 border-2 border-black bg-white p-[1px]">
                        <div
                          className="h-full bg-neutral-600 transition-all duration-300"
                          style={{
                            width: `${course.revisedPct}%`,
                            backgroundImage:
                              'repeating-linear-gradient(45deg, #000 0px, #000 2px, #fff 2px, #fff 4px)',
                          }}
                        />
                      </div>
                    </div>

                    {/* Next Up Preview */}
                    {course.nextUnlearned && (
                      <div className="border border-black bg-neutral-100 p-2 mb-3 text-[11px]">
                        <div className="text-[9px] font-pixel text-neutral-500 mb-0.5">
                          {course.learned === course.total ? 'REVIEW FROM START:' : 'NEXT UNLEARNED:'}
                        </div>
                        <div className="font-bold truncate">{course.nextUnlearned.topic}</div>
                      </div>
                    )}
                  </div>

                  {/* Resume Class CTA */}
                  <button
                    onClick={() => handleResumeClass(course)}
                    className="w-full border-2 border-black bg-black text-white hover:bg-white hover:text-black font-pixel text-xs py-2 px-3 shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer flex items-center justify-center gap-2 transition-none"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>[ RESUME CLASS ]</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </RetroWindow>
    );
  }

  // ── VIEW 2: CLASSROOM SPLIT VIEW ───────────────────────────────────────────
  return (
    <RetroWindow
      title={`CLASSROOM // ${activeCourse.subject}`}
      subtitle={`${activeCourse.learned}/${activeCourse.total} LEARNED`}
      icon="📺"
      onClose={onClose}
      headerActions={
        <button
          onClick={handleBackToLobby}
          className="retro-btn px-2 py-0.5 text-[9px] font-pixel"
          title="Return to Course Lobby"
        >
          ← LOBBY
        </button>
      }
      statusText={
        activeTopic
          ? `ACTIVE: ${activeTopic.module_name} > ${activeTopic.topic}`
          : `SUBJECT: ${activeCourse.subject}`
      }
    >
      <div className="font-mono space-y-3">
        {/* Top Classroom Sub-Bar */}
        <div className="border-2 border-black bg-neutral-100 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={handleBackToLobby}
              className="border border-black bg-white hover:bg-black hover:text-white px-2 py-1 font-pixel text-[10px] flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>COURSES</span>
            </button>
            <div className="min-w-0">
              <div className="text-[10px] text-neutral-500 truncate">
                {activeTopic?.module_name || 'MODULE'}
              </div>
              <div className="font-pixel text-xs font-bold truncate">
                {activeTopic?.topic || 'SELECT A TOPIC'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 text-[10px] font-pixel">
            <button
              onClick={() => {
                sound.playClick();
                setShowAutoScheduler((prev) => !prev);
              }}
              className={`border border-black px-2 py-0.5 flex items-center gap-1 cursor-pointer shadow-[1px_1px_0px_#000] ${
                showAutoScheduler
                  ? 'bg-black text-white font-bold'
                  : 'bg-white hover:bg-black hover:text-white'
              }`}
              title="Toggle Auto-Scheduler for unlearned topics"
            >
              <Calendar className="w-3 h-3" />
              <span>[ AUTO-SCHEDULE ]</span>
            </button>
            <span className="border border-black bg-white px-2 py-0.5">
              LEARNED: {activeCourse.learnedPct}%
            </span>
            <span className="border border-black bg-white px-2 py-0.5">
              REVISED: {activeCourse.revisedPct}%
            </span>
          </div>
        </div>

        {/* Compact Auto-Scheduler Bar */}
        {showAutoScheduler && (
          <form
            onSubmit={handleAutoSchedule}
            className="border-2 border-black bg-white p-2.5 shadow-[2px_2px_0px_#000] flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <label className="font-pixel text-[10px] uppercase">START DATE:</label>
                <input
                  type="date"
                  value={scheduleStartDate}
                  onChange={(e) => setScheduleStartDate(e.target.value)}
                  className="border-2 border-black px-1.5 py-0.5 text-[11px] font-mono bg-white"
                  required
                />
              </div>

              <div className="flex items-center gap-1.5">
                <label className="font-pixel text-[10px] uppercase">TOPICS / DAY:</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={topicsPerDay}
                  onChange={(e) =>
                    setTopicsPerDay(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                  }
                  className="border-2 border-black px-1.5 py-0.5 text-[11px] font-mono w-14 text-center bg-white"
                  required
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isScheduling}
                className="border-2 border-black bg-black text-white hover:bg-white hover:text-black px-3 py-1 font-pixel text-[10px] shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-50"
              >
                {isScheduling ? '[ SCHEDULING... ]' : '[ SCHEDULE UNLEARNED ]'}
              </button>
              <button
                type="button"
                onClick={handleClearSubjectSchedule}
                className="border border-black bg-white hover:bg-black hover:text-white px-2 py-1 font-pixel text-[10px] cursor-pointer"
                title="Clear scheduled dates for this subject"
              >
                [ CLEAR ]
              </button>
            </div>
          </form>
        )}

        {/* Status Feedback Toast */}
        {statusFeedback && (
          <div className="border-2 border-black bg-black text-white px-3 py-1.5 text-[11px] font-pixel flex items-center justify-between">
            <span>&gt; {statusFeedback}</span>
            <button
              onClick={() => setStatusFeedback('')}
              className="text-white hover:underline text-[10px] ml-2 cursor-pointer"
            >
              [OK]
            </button>
          </div>
        )}

        {/* Split Layout: 30% Sidebar / 70% Video Stage */}
        <div className="flex flex-col lg:flex-row gap-4 items-start">
          {/* LEFT SIDEBAR (30%): Collapsible Modules -> Topics */}
          <aside className="w-full lg:w-[30%] border-2 border-black bg-white shadow-[3px_3px_0px_#000] flex flex-col max-h-[640px]">
            <div className="border-b-2 border-black bg-black text-white px-3 py-2 flex items-center justify-between">
              <span className="font-pixel text-[11px] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>SYLLABUS INDEX</span>
              </span>
              <span className="text-[10px] font-mono">
                {activeTopicIndex >= 0 ? `${activeTopicIndex + 1}/${linearTopics.length}` : ''}
              </span>
            </div>

            <div className="overflow-y-auto divide-y divide-black">
              {groupedModules.map((mod) => {
                const isCollapsed = Boolean(collapsedModules[mod.moduleName]);
                const modLearned = mod.topics.filter((t) => t.is_learned).length;

                return (
                  <div key={mod.moduleName}>
                    {/* Module Accordion Header */}
                    <button
                      onClick={() => toggleModuleCollapse(mod.moduleName)}
                      className="w-full text-left px-2.5 py-2 bg-neutral-100 hover:bg-neutral-200 flex items-center justify-between gap-2 cursor-pointer border-b border-black"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="font-pixel text-[10px] font-bold truncate">
                          {mod.moduleName}
                        </span>
                      </div>
                      <span className="text-[9px] font-mono bg-white border border-black px-1 shrink-0">
                        {modLearned}/{mod.topics.length}
                      </span>
                    </button>

                    {/* Module Topics */}
                    {!isCollapsed && (
                      <div className="divide-y divide-neutral-300">
                        {mod.topics.map((topicItem) => {
                          const isActive = topicItem.id === activeTopic?.id;
                          const topicDate = topicItem.scheduled_date
                            ? String(topicItem.scheduled_date).slice(0, 10)
                            : '';
                          return (
                            <div
                              key={topicItem.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleSelectTopic(topicItem)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleSelectTopic(topicItem);
                                }
                              }}
                              className={`w-full text-left px-3 py-2 text-xs transition-none cursor-pointer flex flex-col gap-1.5 ${
                                isActive
                                  ? 'bg-black text-white'
                                  : 'bg-white text-black hover:bg-neutral-100'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className={`leading-snug text-[11px] ${
                                    isActive ? 'font-bold' : ''
                                  }`}
                                >
                                  {isActive ? '▶ ' : ''}
                                  {topicItem.topic}
                                </span>
                              </div>

                              {/* [LRN], [REV], and Manual Schedule Date Control */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-pixel">
                                <span
                                  className={`px-1 border ${
                                    isActive
                                      ? topicItem.is_learned
                                        ? 'border-white bg-white text-black font-bold'
                                        : 'border-neutral-500 text-neutral-400'
                                      : topicItem.is_learned
                                        ? 'border-black bg-black text-white font-bold'
                                        : 'border-neutral-400 text-neutral-400'
                                  }`}
                                >
                                  [LRN]
                                </span>
                                <span
                                  className={`px-1 border ${
                                    isActive
                                      ? topicItem.is_revised
                                        ? 'border-white bg-white text-black font-bold'
                                        : 'border-neutral-500 text-neutral-400'
                                      : topicItem.is_revised
                                        ? 'border-black bg-black text-white font-bold'
                                        : 'border-neutral-400 text-neutral-400'
                                  }`}
                                >
                                  [REV]
                                </span>
                                {topicItem.video_id && (
                                  <span
                                    className={`text-[9px] ${
                                      isActive ? 'text-neutral-300' : 'text-neutral-500'
                                    }`}
                                    title="Video cached"
                                  >
                                    [YT:OK]
                                  </span>
                                )}

                                <div
                                  className="ml-auto flex items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="date"
                                    value={topicDate}
                                    onChange={(e) => handleSetTopicDate(topicItem.id, e.target.value)}
                                    title="Set or update study date"
                                    className="border border-black bg-white text-black font-mono text-[9px] px-1 py-0 h-4 outline-none"
                                  />
                                  {topicDate && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleSetTopicDate(topicItem.id, null);
                                      }}
                                      className={`border px-1 h-4 flex items-center justify-center cursor-pointer ${
                                        isActive
                                          ? 'border-white text-white hover:bg-white hover:text-black'
                                          : 'border-black text-black hover:bg-black hover:text-white'
                                      }`}
                                      title="Clear scheduled date"
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>

          {/* MAIN VIDEO STAGE (70%) */}
          <section className="w-full lg:w-[70%] space-y-3">
            {/* Responsive 16:9 YouTube IFrame Stage */}
            <div className="border-2 border-black bg-black shadow-[4px_4px_0px_#000] aspect-video w-full relative overflow-hidden flex items-center justify-center">
              {isFetchingVideo ? (
                <div className="text-white text-center p-6 space-y-2">
                  <div className="font-pixel text-sm tracking-widest animate-pulse">
                    [ FETCHING LECTURE STREAM... ]
                  </div>
                  <div className="text-xs text-neutral-400">
                    QUERY: {activeTopic?.subject} — {activeTopic?.topic}
                  </div>
                </div>
              ) : activeTopic?.video_id ? (
                <iframe
                  key={activeTopic.video_id}
                  className="w-full h-full"
                  src={`https://www.youtube.com/embed/${activeTopic.video_id}?rel=0`}
                  title={activeTopic.topic}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : (
                <div className="text-white text-center p-6 max-w-md space-y-3">
                  <div className="font-pixel text-xs text-neutral-300 uppercase">
                    [ NO VIDEO STREAM LOADED ]
                  </div>
                  <p className="text-xs text-neutral-400">
                    {videoError || 'Paste any YouTube lecture URL below to bind it to this topic.'}
                  </p>
                  <button
                    onClick={handleRetryFetchVideo}
                    className="border border-white bg-black text-white hover:bg-white hover:text-black px-3 py-1 font-pixel text-[10px] cursor-pointer"
                  >
                    [ RETRY AUTO-FETCH ]
                  </button>
                </div>
              )}
            </div>

            {/* Player Control Bar */}
            <div className="border-2 border-black bg-white p-3 shadow-[3px_3px_0px_#000] space-y-3">
              {/* Primary Navigation & Actions Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={handlePrevTopic}
                    disabled={activeTopicIndex <= 0}
                    className={`border-2 border-black px-3 py-1.5 font-pixel text-[11px] shadow-[2px_2px_0px_#000] transition-none ${
                      activeTopicIndex <= 0
                        ? 'bg-neutral-200 text-neutral-400 border-neutral-400 shadow-none cursor-not-allowed'
                        : 'bg-white hover:bg-black hover:text-white cursor-pointer active:translate-x-[1px] active:translate-y-[1px]'
                    }`}
                  >
                    [ &lt; PREV ]
                  </button>
                  <button
                    onClick={handleNextTopic}
                    disabled={activeTopicIndex < 0 || activeTopicIndex >= linearTopics.length - 1}
                    className={`border-2 border-black px-3 py-1.5 font-pixel text-[11px] shadow-[2px_2px_0px_#000] transition-none ${
                      activeTopicIndex < 0 || activeTopicIndex >= linearTopics.length - 1
                        ? 'bg-neutral-200 text-neutral-400 border-neutral-400 shadow-none cursor-not-allowed'
                        : 'bg-white hover:bg-black hover:text-white cursor-pointer active:translate-x-[1px] active:translate-y-[1px]'
                    }`}
                  >
                    [ NEXT &gt; ]
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleSwapVideo}
                    disabled={!activeTopic || altVideoList.length === 0}
                    className={`border-2 border-black px-3 py-1.5 font-pixel text-[11px] flex items-center gap-1.5 shadow-[2px_2px_0px_#000] transition-none ${
                      !activeTopic || altVideoList.length === 0
                        ? 'bg-neutral-200 text-neutral-400 border-neutral-400 shadow-none cursor-not-allowed'
                        : 'bg-white hover:bg-black hover:text-white cursor-pointer active:translate-x-[1px] active:translate-y-[1px]'
                    }`}
                    title={
                      altVideoList.length > 0
                        ? `Cycle to next cached lecture (${altVideoList.length} alternate options)`
                        : 'No alternate video IDs cached for this topic'
                    }
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>[ ↻ SWAP VIDEO ]</span>
                    {altVideoList.length > 0 && (
                      <span className="text-[9px] opacity-75">({altVideoList.length})</span>
                    )}
                  </button>

                  <button
                    onClick={handleCompleteAndNext}
                    disabled={!activeTopic}
                    className="border-2 border-black bg-black text-white hover:bg-white hover:text-black px-3.5 py-1.5 font-pixel text-[11px] flex items-center gap-1.5 shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer transition-none"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>[ ✓ COMPLETE &amp; NEXT ]</span>
                  </button>
                </div>
              </div>

              {/* Paste Custom YouTube URL Row */}
              <form
                onSubmit={handleSaveCustomUrl}
                className="pt-2 border-t border-black flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-pixel shrink-0">
                  <LinkIcon className="w-3.5 h-3.5" />
                  <span>[ PASTE YT URL ]</span>
                </div>
                <input
                  type="text"
                  value={customUrlInput}
                  onChange={(e) => setCustomUrlInput(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                  className="flex-1 border-2 border-black px-2.5 py-1 text-xs font-mono bg-white outline-none focus:bg-neutral-50"
                />
                <button
                  type="submit"
                  className="border-2 border-black bg-white hover:bg-black hover:text-white px-3 py-1 font-pixel text-[10px] shadow-[2px_2px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] cursor-pointer shrink-0"
                >
                  [ SAVE VIDEO ]
                </button>
              </form>
            </div>
          </section>
        </div>
      </div>
    </RetroWindow>
  );
}
