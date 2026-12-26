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
  SlidersHorizontal,
  List,
  Info,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  Sparkles,
} from 'lucide-react';
import { format, addDays, parseISO } from 'date-fns';
import confetti from 'canvas-confetti';
import RetroWindow from './components/RetroWindow';
import { emitKaiAchievement } from './utils/kaiBehavior';
import { INITIAL_SYLLABUS } from './SyllabusDesk';
import { sound } from './utils/audio';
import { supabase } from './utils/storage';
import { getAccessToken, requireAuthenticatedUser } from './utils/authGuard';
import ProgressBar from './components/ui/ProgressBar';
import RetroButton from './components/ui/RetroButton';
import EmptyState from './components/ui/EmptyState';
import Modal from './components/ui/Modal';
import ModuleNotesButton from './components/ui/ModuleNotesButton';
import {
  fetchModuleNotesFromSupabase,
  findNoteForModule,
  MODULE_NOTES_UPDATED_EVENT,
  readLocalModuleNotesCache,
} from './utils/moduleNotes';

const LOCAL_STORAGE_KEY = 'retrocal_classroom_v1';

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
    // Fallback regex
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

function getSubjectMonogram(subject) {
  const words = String(subject || 'CR')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return String(words[0] || 'CR')
    .slice(0, 2)
    .toUpperCase();
}

export default function CourseDesk({
  onClose,
  classroomItems: externalClassroomItems,
  onClassroomChange,
  syllabusItems: externalSyllabusItems,
  onSyllabusChange,
  moduleNotes: externalModuleNotes,
  targetTopic,
  onAskKaiLecture,
}) {
  const providedItems = externalClassroomItems ?? externalSyllabusItems;
  const onItemsChange = onClassroomChange ?? onSyllabusChange;

  const [internalSyllabusItems, setInternalSyllabusItems] = useState([]);
  const syllabusItems = providedItems ?? internalSyllabusItems;
  const [internalModuleNotes, setInternalModuleNotes] = useState(() => readLocalModuleNotesCache());
  const moduleNotes = externalModuleNotes ?? internalModuleNotes;

  const [isLoading, setIsLoading] = useState(!providedItems?.length);
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [activeTopicId, setActiveTopicId] = useState(null);
  const [collapsedModules, setCollapsedModules] = useState({});
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showDesktopOutline, setShowDesktopOutline] = useState(true);
  const [isTheatreMode, setIsTheatreMode] = useState(false);

  const [isFetchingVideo, setIsFetchingVideo] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [statusFeedback, setStatusFeedback] = useState('');
  const [showVideoSettings, setShowVideoSettings] = useState(false);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  // Auto-Scheduler Modal state
  const [showAutoScheduler, setShowAutoScheduler] = useState(false);
  const [scheduleStartDate, setScheduleStartDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [topicsPerDay, setTopicsPerDay] = useState(2);
  const [isScheduling, setIsScheduling] = useState(false);

  const fetchingTopicIdsRef = useRef(new Set());
  const syllabusItemsRef = useRef(syllabusItems);
  syllabusItemsRef.current = syllabusItems;

  const saveLocalCache = (items) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
      window.dispatchEvent(new CustomEvent('retrocal_classroom_updated', { detail: items }));
    } catch (e) {
      console.warn('CourseDesk localStorage sync warning:', e);
    }
  };

  const updateSyllabusItems = (updater) => {
    if (typeof onItemsChange === 'function') {
      const base = syllabusItemsRef.current || [];
      const next = typeof updater === 'function' ? updater(base) : updater;
      syllabusItemsRef.current = next;
      onItemsChange(next);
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

  // Load classroom items from Supabase `classroom` table (fallback to local cache / seed)
  useEffect(() => {
    let isMounted = true;

    const loadClassroom = async () => {
      if (!syllabusItemsRef.current || syllabusItemsRef.current.length === 0) {
        setIsLoading(true);
      }
      try {
        if (supabase) {
          const {
            data: { user },
            error: userError,
          } = await supabase.auth.getUser();

          if (!userError && user?.id) {
            const { data, error } = await supabase
              .from('classroom')
              .select('*')
              .eq('user_id', user.id)
              .order('sort_order', { ascending: true });

            if (!error && Array.isArray(data)) {
              if (!isMounted) return;
              updateSyllabusItems(data);
              setIsLoading(false);
              return;
            }
            if (error) {
              console.warn('CourseDesk Supabase classroom load warning:', error.message);
            }
          }
        }

        if (providedItems && providedItems.length > 0) {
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
          } catch {}
        }

        if (!isMounted) return;
        updateSyllabusItems(INITIAL_SYLLABUS);
      } catch (err) {
        console.error('CourseDesk load error:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadClassroom();

    if (!externalModuleNotes) {
      fetchModuleNotesFromSupabase().then((res) => {
        if (isMounted && res.ok) setInternalModuleNotes(res.notes);
      });
    }

    const handleNotesUpdated = (e) => {
      if (!externalModuleNotes && Array.isArray(e?.detail)) {
        setInternalModuleNotes(e.detail);
      }
    };
    window.addEventListener(MODULE_NOTES_UPDATED_EVENT, handleNotesUpdated);

    let authSubscription = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange(() => {
        loadClassroom();
        if (!externalModuleNotes) {
          fetchModuleNotesFromSupabase().then((res) => {
            if (isMounted && res.ok) setInternalModuleNotes(res.notes);
          });
        }
      });
      authSubscription = data?.subscription || null;
    }

    return () => {
      isMounted = false;
      window.removeEventListener(MODULE_NOTES_UPDATED_EVENT, handleNotesUpdated);
      authSubscription?.unsubscribe();
    };
  }, []);

  // Jump directly to a subject & topic when opened from Calendar [CLASS] or Syllabus
  useEffect(() => {
    if (!targetTopic?.subject) return;
    setSelectedSubject(targetTopic.subject);
    setCollapsedModules({});
    setVideoError('');
    setCustomUrlInput('');
    const currentItems = syllabusItemsRef.current || [];
    const subjectItems = currentItems.filter(
      (i) => (i.subject || '').trim().toLowerCase() === targetTopic.subject.trim().toLowerCase()
    );
    if (targetTopic.topicId && subjectItems.some((i) => i.id === targetTopic.topicId)) {
      setActiveTopicId(targetTopic.topicId);
    } else if (targetTopic.topicName) {
      const matched = subjectItems.find(
        (i) => (i.topic || '').trim().toLowerCase() === targetTopic.topicName.trim().toLowerCase()
      );
      setActiveTopicId(matched?.id || null);
    } else if (targetTopic.topicId) {
      setActiveTopicId(targetTopic.topicId);
    }
  }, [targetTopic]);

  const courseSummaries = useMemo(() => {
    const groups = {};
    for (const item of syllabusItems) {
      const subj = (item.subject || 'GENERAL STUDIES').trim();
      if (!groups[subj]) groups[subj] = [];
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
          monogram: getSubjectMonogram(subject),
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

  const linearTopics = useMemo(() => groupedModules.flatMap((m) => m.topics), [groupedModules]);

  const activeTopicIndex = useMemo(() => {
    if (!activeTopicId) return -1;
    return linearTopics.findIndex((t) => t.id === activeTopicId);
  }, [linearTopics, activeTopicId]);

  const activeTopic = useMemo(() => {
    if (activeTopicIndex >= 0) return linearTopics[activeTopicIndex];
    return null;
  }, [linearTopics, activeTopicIndex]);

  // If user jumped to a subject without specifying topicId, open first unlearned topic
  useEffect(() => {
    if (activeCourse && !activeTopicId && activeCourse.nextUnlearned) {
      setActiveTopicId(activeCourse.nextUnlearned.id);
    }
  }, [activeCourse, activeTopicId]);

  // Expand module containing the active topic
  useEffect(() => {
    if (!activeTopic) return;
    const modName = activeTopic.module_name || 'Module 1: Core Concepts';
    setCollapsedModules((prev) => {
      if (!prev[modName]) return prev;
      return { ...prev, [modName]: false };
    });
  }, [activeTopic]);

  const persistTopicUpdate = async (topicId, updates) => {
    let authedUser = null;
    try {
      const auth = await requireAuthenticatedUser(supabase, 'save classroom progress or schedule');
      authedUser = auth.user;
    } catch (authErr) {
      showFeedback(authErr?.message || 'Sign in required to update Classroom progress.');
      return false;
    }

    const prevItem = syllabusItems.find((item) => item.id === topicId);
    const { error } = await supabase
      .from('classroom')
      .update(updates)
      .eq('id', topicId)
      .eq('user_id', authedUser.id);
    if (error) {
      console.error('Supabase classroom update error:', error);
      showFeedback(`Cloud sync error: ${error.message}`);
      return false;
    }

    updateSyllabusItems((prev) =>
      prev.map((item) => (item.id === topicId ? { ...item, ...updates } : item))
    );

    if (updates?.is_learned === true && !prevItem?.is_learned) {
      const subjectItems = syllabusItems.filter(
        (i) => i.subject === prevItem?.subject
      );
      const courseCompleted =
        subjectItems.length > 0 &&
        subjectItems.every((i) => i.id === topicId || Boolean(i.is_learned));
      emitKaiAchievement({
        type: 'celebrate',
        reason: courseCompleted ? 'course_milestone' : 'topic_learned',
        dedupKey: courseCompleted ? `course:${prevItem?.subject}` : `classroom:${topicId}`,
        major: Boolean(courseCompleted),
      });
    }
    return true;
  };

  const handleToggleLearned = async (topicItem) => {
    if (!topicItem) return;
    const nextLearned = !topicItem.is_learned;
    if (nextLearned) {
      sound.playComplete();
      if (topicItem.is_revised) {
        sound.playCelebration();
        confetti({
          particleCount: 35,
          spread: 55,
          origin: { y: 0.7 },
          colors: ['#4B607F', '#F3701E', '#F7F0E8', '#1B1B1B'],
        });
      }
    } else {
      sound.playClick();
    }
    await persistTopicUpdate(topicItem.id, { is_learned: nextLearned });
  };

  const handleToggleRevised = async (topicItem) => {
    if (!topicItem) return;
    const nextRevised = !topicItem.is_revised;
    if (nextRevised) {
      sound.playComplete();
      if (topicItem.is_learned) {
        sound.playCelebration();
        confetti({
          particleCount: 35,
          spread: 55,
          origin: { y: 0.7 },
          colors: ['#4B607F', '#F3701E', '#F7F0E8', '#1B1B1B'],
        });
      }
    } else {
      sound.playClick();
    }
    await persistTopicUpdate(topicItem.id, { is_revised: nextRevised });
  };

  // Fetch-Once, Cache-Forever YouTube Lecture lookup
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
        const token = await getAccessToken(supabase);
        if (!token) {
          if (!cancelled) {
            setVideoError('Sign in required to fetch YouTube lectures automatically or save custom links.');
          }
          return;
        }

        const response = await fetch('/api/youtube', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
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
            setVideoError('No lecture videos found automatically. Open Video Settings to paste a YouTube URL.');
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
            setVideoError('Invalid video response received. Open Video Settings to paste a YouTube URL.');
          }
          return;
        }

        await persistTopicUpdate(topicId, {
          video_id: primaryId,
          alt_video_ids: altIds,
        });

        if (!cancelled) {
          showFeedback(`Cached lecture from ${payload[0].channelTitle || 'YouTube'}`);
        }
      } catch (err) {
        console.error('CourseDesk YouTube fetch error:', err);
        if (!cancelled) {
          setVideoError(
            err?.message || 'Unable to fetch video automatically. Use Video Settings to paste a YouTube URL.'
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

  const handleResumeClass = (course) => {
    sound.playClick();
    setSelectedSubject(course.subject);
    setCollapsedModules({});
    setVideoError('');
    setCustomUrlInput('');
    setShowVideoSettings(false);
    setMobileSidebarOpen(false);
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
    setShowVideoSettings(false);
    setMobileSidebarOpen(false);
  };

  const handleSelectTopic = (topicItem) => {
    sound.playClick();
    setVideoError('');
    setActiveTopicId(topicItem.id);
    setMobileSidebarOpen(false);
  };

  const toggleModuleCollapse = (moduleName) => {
    sound.playClick();
    setCollapsedModules((prev) => ({
      ...prev,
      [moduleName]: !prev[moduleName],
    }));
  };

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
        colors: ['#4B607F', '#F3701E', '#F7F0E8', '#1B1B1B'],
      });
    }

    await persistTopicUpdate(activeTopic.id, { is_learned: true });

    if (activeTopicIndex >= 0 && activeTopicIndex < linearTopics.length - 1) {
      const nextItem = linearTopics[activeTopicIndex + 1];
      setVideoError('');
      setActiveTopicId(nextItem.id);
      showFeedback('Topic marked learned → loaded next lecture');
    } else {
      showFeedback(`Course complete! All topics in ${activeCourse?.subject} finished.`);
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
      showFeedback('No alternate videos cached. Paste a custom YouTube URL in Video Settings.');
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
    showFeedback(`Swapped to alternate lecture (${nextVideoId})`);
  };

  const handleSaveCustomUrl = async (e) => {
    e.preventDefault();
    if (!activeTopic) return;

    const extractedId = extractYouTubeVideoId(customUrlInput);
    if (!extractedId) {
      sound.playDelete();
      showFeedback('Invalid YouTube URL. Expected youtube.com/watch?v=... or youtu.be/...');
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
    setShowVideoSettings(false);
    showFeedback(`Saved custom video (${extractedId})`);
  };

  const handleRetryFetchVideo = async () => {
    if (!activeTopic) return;
    try {
      await requireAuthenticatedUser(supabase, 'fetch lecture videos');
    } catch {
      return;
    }
    sound.playClick();
    setVideoError('');
    fetchingTopicIdsRef.current.delete(activeTopic.id);
    setRetryNonce((n) => n + 1);
  };

  const handleSetTopicDate = async (topicId, rawDate) => {
    const nextDate = rawDate && rawDate.trim() ? rawDate.trim() : null;
    sound.playClick();
    await persistTopicUpdate(topicId, { scheduled_date: nextDate });
    showFeedback(nextDate ? `Scheduled topic for ${nextDate}` : 'Cleared scheduled date');
  };

  // Live preview for Auto-Scheduler dialog
  const schedulePreview = useMemo(() => {
    if (!activeCourse) return { count: 0, items: [], endDate: null };
    const unlearned = linearTopics.filter((t) => !t.is_learned);
    if (unlearned.length === 0) return { count: 0, items: [], endDate: null };

    const perDay = Math.max(1, Math.min(20, Number(topicsPerDay) || 2));
    const parsedStart = scheduleStartDate ? parseISO(scheduleStartDate) : new Date();
    const baseDate = isNaN(parsedStart.getTime()) ? new Date() : parsedStart;

    const previewItems = unlearned.map((t, idx) => {
      const dayOffset = Math.floor(idx / perDay);
      const dateStr = format(addDays(baseDate, dayOffset), 'yyyy-MM-dd');
      return { id: t.id, topic: t.topic, dateStr };
    });

    return {
      count: unlearned.length,
      startStr: format(baseDate, 'yyyy-MM-dd'),
      endStr: previewItems[previewItems.length - 1]?.dateStr || format(baseDate, 'yyyy-MM-dd'),
      items: previewItems,
    };
  }, [activeCourse, linearTopics, scheduleStartDate, topicsPerDay]);

  const handleAutoSchedule = async (e) => {
    e.preventDefault();
    if (!activeCourse) return;

    if (schedulePreview.count === 0) {
      sound.playClick();
      showFeedback('All topics are already learned — nothing to schedule.');
      return;
    }

    setIsScheduling(true);
    try {
      const { user } = await requireAuthenticatedUser(supabase, 'auto-schedule lectures');
      const assignmentMap = new Map();
      const dateGroups = new Map();

      schedulePreview.items.forEach(({ id, dateStr }) => {
        assignmentMap.set(id, dateStr);
        if (!dateGroups.has(dateStr)) dateGroups.set(dateStr, []);
        dateGroups.get(dateStr).push(id);
      });

      const results = await Promise.all(
        Array.from(dateGroups.entries()).map(([dateStr, ids]) =>
          supabase
            .from('classroom')
            .update({ scheduled_date: dateStr })
            .in('id', ids)
            .eq('user_id', user.id)
        )
      );
      const firstErr = results.find((r) => r.error)?.error;
      if (firstErr) {
        throw new Error(firstErr.message);
      }

      updateSyllabusItems((prev) =>
        prev.map((item) =>
          assignmentMap.has(item.id)
            ? { ...item, scheduled_date: assignmentMap.get(item.id) }
            : item
        )
      );

      sound.playComplete();
      setShowAutoScheduler(false);
      showFeedback(
        `Scheduled ${schedulePreview.count} topics (${schedulePreview.startStr} → ${schedulePreview.endStr})`
      );
    } catch (err) {
      console.error('Auto-schedule error:', err);
      showFeedback('Error scheduling topics.');
    } finally {
      setIsScheduling(false);
    }
  };

  const handleClearSubjectSchedule = async () => {
    if (!activeCourse) return;
    let user = null;
    try {
      const auth = await requireAuthenticatedUser(supabase, 'clear lecture schedule');
      user = auth.user;
    } catch {
      return;
    }

    sound.playDelete();
    const subjectIds = activeCourse.topics.map((t) => t.id);
    const idSet = new Set(subjectIds);

    if (subjectIds.length > 0) {
      const { error } = await supabase
        .from('classroom')
        .update({ scheduled_date: null })
        .in('id', subjectIds)
        .eq('user_id', user.id);
      if (error) {
        showFeedback(`Cloud sync error: ${error.message}`);
        return;
      }
    }

    updateSyllabusItems((prev) =>
      prev.map((item) => (idSet.has(item.id) ? { ...item, scheduled_date: null } : item))
    );

    setShowAutoScheduler(false);
    showFeedback(`Cleared scheduled dates for ${activeCourse.subject}`);
  };

  // Shared Sidebar Content (used in desktop column & mobile collapsible drawer)
  const renderSidebarContent = () => (
    <>
      <div className="shrink-0 border-b border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-3 py-2 flex items-center justify-between gap-2">
        <span className="font-pixel text-[11px] flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5" />
          <span>COURSE OUTLINE</span>
        </span>
        <span className="text-[11px] font-mono opacity-90">
          {activeTopicIndex >= 0 ? `${activeTopicIndex + 1}/${linearTopics.length}` : ''}
        </span>
      </div>

      {/* Subject Progress Summary inside Sidebar */}
      <div className="shrink-0 p-2.5 border-b border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] space-y-2">
        <ProgressBar
          value={activeCourse.learnedPct}
          tone="primary"
          label="Learned"
          meta={`${activeCourse.learned}/${activeCourse.total}`}
          height="h-2"
        />
        <ProgressBar
          value={activeCourse.revisedPct}
          tone="accent"
          label="Revised"
          meta={`${activeCourse.revised}/${activeCourse.total}`}
          height="h-2"
        />
      </div>

      {/* Collapsible Modules -> Topics */}
      <div className="overflow-y-auto divide-y divide-[var(--kairo-border-subtle)] flex-1 min-h-0">
        {groupedModules.map((mod) => {
          const isCollapsed = Boolean(collapsedModules[mod.moduleName]);
          const modLearned = mod.topics.filter((t) => t.is_learned).length;
          const moduleNote = findNoteForModule(moduleNotes, activeCourse.subject, mod.moduleName);

          return (
            <div key={mod.moduleName}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => toggleModuleCollapse(mod.moduleName)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleModuleCollapse(mod.moduleName);
                  }
                }}
                aria-expanded={!isCollapsed}
                className="w-full text-left px-3 py-2 bg-[var(--kairo-surface)] hover:bg-[var(--kairo-bg)] flex items-center justify-between gap-2 cursor-pointer border-b border-[var(--kairo-border-subtle)] transition-colors duration-150"
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--kairo-muted)]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--kairo-muted)]" />
                  )}
                  <span className="text-xs font-semibold truncate text-[var(--kairo-fg)]">
                    {mod.moduleName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <ModuleNotesButton
                    notesUrl={moduleNote?.notes_url}
                    moduleName={mod.moduleName}
                    compact
                  />
                  <span className="text-[10px] font-mono text-[var(--kairo-muted)]">
                    {modLearned}/{mod.topics.length}
                  </span>
                </div>
              </div>

              {!isCollapsed && (
                <div className="divide-y divide-[var(--kairo-border-subtle)]">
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
                        className={`w-full text-left px-3 py-2 text-xs transition-colors duration-150 cursor-pointer flex flex-col gap-1.5 ${
                          isActive
                            ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                            : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] hover:bg-[var(--kairo-surface)]'
                        }`}
                      >
                        <div className="leading-snug text-xs font-medium">
                          {isActive ? '▶ ' : ''}
                          {topicItem.topic}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleLearned(topicItem);
                            }}
                            aria-pressed={Boolean(topicItem.is_learned)}
                            title={topicItem.is_learned ? 'Mark as not learned' : 'Mark as learned'}
                            className={`px-1.5 py-0.5 border rounded-[2px] font-semibold cursor-pointer transition-colors duration-150 ${
                              isActive
                                ? topicItem.is_learned
                                  ? 'border-white bg-white text-[#1B1B1B]'
                                  : 'border-white/40 text-white/75 hover:border-white hover:text-white'
                                : topicItem.is_learned
                                  ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                                  : 'border-[var(--kairo-border-subtle)] text-[var(--kairo-muted)] hover:border-[var(--kairo-border-strong)] hover:text-[var(--kairo-fg)]'
                            }`}
                          >
                            [LRN]
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleRevised(topicItem);
                            }}
                            aria-pressed={Boolean(topicItem.is_revised)}
                            title={topicItem.is_revised ? 'Mark as not revised' : 'Mark as revised'}
                            className={`px-1.5 py-0.5 border rounded-[2px] font-semibold cursor-pointer transition-colors duration-150 ${
                              isActive
                                ? topicItem.is_revised
                                  ? 'border-[var(--kairo-accent)] bg-[var(--kairo-accent)] text-[#1B1B1B]'
                                  : 'border-white/40 text-white/75 hover:border-white hover:text-white'
                                : topicItem.is_revised
                                  ? 'border-[var(--kairo-border-strong)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)]'
                                  : 'border-[var(--kairo-border-subtle)] text-[var(--kairo-muted)] hover:border-[var(--kairo-border-strong)] hover:text-[var(--kairo-fg)]'
                            }`}
                          >
                            [REV]
                          </button>

                          {/* Manual Scheduled Date Control */}
                          <div
                            className="ml-auto flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="date"
                              value={topicDate}
                              onChange={(e) => handleSetTopicDate(topicItem.id, e.target.value)}
                              aria-label={`Scheduled date for ${topicItem.topic}`}
                              title="Set or update study date"
                              className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] font-mono text-[10px] px-1 py-0 h-5 rounded-[2px] outline-none"
                            />
                            {topicDate && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSetTopicDate(topicItem.id, null);
                                }}
                                className={`border px-1 h-5 rounded-[2px] flex items-center justify-center cursor-pointer ${
                                  isActive
                                    ? 'border-white/60 text-white hover:bg-white hover:text-[#1B1B1B]'
                                    : 'border-[var(--kairo-border-subtle)] text-[var(--kairo-muted)] hover:border-[var(--kairo-border-strong)] hover:text-[var(--kairo-fg)]'
                                }`}
                                title="Clear scheduled date"
                                aria-label={`Clear scheduled date for ${topicItem.topic}`}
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
    </>
  );

  // ── VIEW 1: COURSE LOBBY ───────────────────────────────────────────────────
  if (!selectedSubject || !activeCourse) {
    return (
      <RetroWindow
        title="CLASSROOM LOBBY"
        subtitle={`${courseSummaries.length} COURSES`}
        icon="📺"
        onClose={onClose}
        statusText={`${syllabusItems.length} topics indexed · Fetch-once video caching active`}
      >
        <div className="space-y-5 font-mono">
          {isLoading ? (
            <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-8 text-center text-xs text-[var(--kairo-muted)]">
              Loading course directory…
            </div>
          ) : courseSummaries.length === 0 ? (
            <EmptyState
              icon={<Tv className="w-9 h-9" />}
              title="No courses in Classroom"
              description="Use File → Import Classroom CSV to import lecture courses and video playlists first."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {courseSummaries.map((course) => (
                <div
                  key={course.subject}
                  className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow-sm)] flex flex-col justify-between p-4 h-full"
                >
                  <div className="space-y-3">
                    {/* Compact Subject Emblem + Title + Counts */}
                    <div className="flex items-start gap-3 pb-3 border-b border-[var(--kairo-border-subtle)]">
                      <div className="w-10 h-10 shrink-0 rounded-[var(--kairo-radius)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border border-[var(--kairo-border-strong)] flex items-center justify-center font-pixel text-xs font-bold">
                        {course.monogram}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-pixel text-xs sm:text-[13px] font-bold leading-snug break-words text-[var(--kairo-fg)]">
                          {course.subject}
                        </h3>
                        <div className="text-[11px] text-[var(--kairo-muted)] mt-0.5">
                          {course.moduleCount} {course.moduleCount === 1 ? 'module' : 'modules'} ·{' '}
                          {course.total} topics
                        </div>
                      </div>
                    </div>

                    {/* Learned (slate blue) & Revised (orange) Progress Bars */}
                    <div className="space-y-2.5">
                      <ProgressBar
                        value={course.learnedPct}
                        tone="primary"
                        label="Learned"
                        meta={`${course.learned}/${course.total} (${course.learnedPct}%)`}
                      />
                      <ProgressBar
                        value={course.revisedPct}
                        tone="accent"
                        label="Revised"
                        meta={`${course.revised}/${course.total} (${course.revisedPct}%)`}
                      />
                    </div>

                    {/* Next Unlearned Topic */}
                    {course.nextUnlearned && (
                      <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] p-2.5 text-xs">
                        <div className="text-[10px] font-semibold text-[var(--kairo-muted)] uppercase mb-0.5">
                          {course.learned === course.total ? 'Review from start' : 'Next up'}
                        </div>
                        <div className="font-semibold truncate text-[var(--kairo-fg)]">
                          {course.nextUnlearned.topic}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Resume Class Primary CTA */}
                  <div className="pt-4">
                    <RetroButton
                      variant="primary"
                      size="md"
                      onClick={() => handleResumeClass(course)}
                      className="w-full"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Resume Class</span>
                    </RetroButton>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Subtle Caching Info Footer */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kairo-muted)] pt-1 border-t border-[var(--kairo-border-subtle)]">
            <span
              className="inline-flex items-center gap-1.5"
              title="Selected lectures are fetched once via /api/youtube and cached in Supabase (video_id + alt_video_ids) so quota is never spent twice."
            >
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Lectures are cached automatically per topic after the first lookup.</span>
            </span>
          </div>
        </div>
      </RetroWindow>
    );
  }

  // ── VIEW 2: CLASSROOM SPLIT VIEW ───────────────────────────────────────────
  const isDesktopSidebarVisible = showDesktopOutline && !isTheatreMode;

  return (
    <RetroWindow
      title={`CLASSROOM // ${activeCourse.subject}`}
      subtitle={`${activeCourse.learned}/${activeCourse.total} LEARNED`}
      icon="📺"
      onClose={onClose}
      bodyClassName="p-3 sm:p-3.5"
      headerActions={
        <div className="flex items-center gap-1.5">
          <div className="hidden lg:flex items-center gap-1.5">
            <RetroButton
              variant={isDesktopSidebarVisible ? 'secondary' : 'primary'}
              size="xs"
              onClick={() => {
                if (isTheatreMode) {
                  setIsTheatreMode(false);
                  setShowDesktopOutline(true);
                } else {
                  setShowDesktopOutline((prev) => !prev);
                }
              }}
              aria-pressed={isDesktopSidebarVisible}
              title={isDesktopSidebarVisible ? 'Hide Course Outline' : 'Show Course Outline'}
            >
              {isDesktopSidebarVisible ? (
                <PanelLeftClose className="w-3 h-3" />
              ) : (
                <PanelLeftOpen className="w-3 h-3" />
              )}
              <span>{isDesktopSidebarVisible ? 'Hide Outline' : 'Show Outline'}</span>
            </RetroButton>
            <RetroButton
              variant={isTheatreMode ? 'primary' : 'secondary'}
              size="xs"
              onClick={() => setIsTheatreMode((prev) => !prev)}
              aria-pressed={isTheatreMode}
              title={isTheatreMode ? 'Exit Theatre Mode' : 'Theatre Mode — expand player & collapse outline'}
            >
              {isTheatreMode ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              <span>{isTheatreMode ? 'Exit Theatre' : 'Theatre'}</span>
            </RetroButton>
          </div>
          <div className="hidden md:inline-flex">
            <RetroButton
              variant="secondary"
              size="xs"
              onClick={() => setShowAutoScheduler(true)}
              title="Auto-schedule unlearned topics"
            >
              <Calendar className="w-3 h-3" />
              <span>Auto-Schedule</span>
            </RetroButton>
          </div>
          {onAskKaiLecture && activeTopic && (
            <RetroButton
              variant="accent"
              size="xs"
              onClick={() =>
                onAskKaiLecture({
                  subject: activeTopic.subject,
                  moduleName: activeTopic.module_name,
                  topic: activeTopic.topic,
                })
              }
              title="Ask KAI Skill Coach about this lecture"
            >
              <Sparkles className="w-3 h-3" />
              <span className="hidden sm:inline">Ask KAI</span>
            </RetroButton>
          )}
          <RetroButton variant="secondary" size="xs" onClick={handleBackToLobby}>
            <ArrowLeft className="w-3 h-3" />
            <span>Lobby</span>
          </RetroButton>
        </div>
      }
      statusText={
        activeTopic
          ? `${activeTopic.module_name} · ${activeTopic.topic}${
              activeTopic.scheduled_date ? ` · Scheduled ${String(activeTopic.scheduled_date).slice(0, 10)}` : ''
            }`
          : activeCourse.subject
      }
    >
      <div className="font-mono space-y-2.5 min-w-0">
        {/* Feedback Toast */}
        {statusFeedback && (
          <div className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] px-3 py-1.5 text-xs flex items-center justify-between gap-2">
            <span>{statusFeedback}</span>
            <button
              type="button"
              onClick={() => setStatusFeedback('')}
              className="underline text-[11px] cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Desktop Split Layout (Sidebar optional/collapsible without unmounting iframe) */}
        <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-start min-w-0">
          {/* LEFT SIDEBAR (~29%) */}
          {isDesktopSidebarVisible && (
            <aside className="hidden lg:flex w-full lg:w-[29%] lg:shrink-0 min-w-0 min-h-0 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow-sm)] flex-col lg:max-h-[min(600px,calc(100dvh-345px))] overflow-hidden">
              {renderSidebarContent()}
            </aside>
          )}

          {/* MAIN LECTURE AREA */}
          <section className="w-full lg:flex-1 min-w-0 min-h-0">
            <div
              className={`kairo-player-shell flex flex-col space-y-2 ${
                isTheatreMode ? 'kairo-player-shell--theatre' : ''
              }`}
            >
              {/* Compact Unbordered Lecture Heading (below video on mobile, above video on md+) */}
              <div className="order-2 md:order-1 px-0.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-mono text-[var(--kairo-muted)] truncate">
                    {activeTopic?.module_name || 'Module'}
                  </div>
                  <h3 className="text-sm sm:text-[15px] font-bold text-[var(--kairo-fg)] leading-snug break-words">
                    {activeTopic?.topic || 'Select a topic from the course outline'}
                  </h3>
                </div>
                {activeTopic?.scheduled_date && (
                  <span className="px-2 py-0.5 text-[11px] font-semibold border border-[var(--kairo-primary)] bg-[var(--kairo-elevated)] text-[var(--kairo-primary)] rounded-[var(--kairo-radius)] shrink-0">
                    Scheduled: {String(activeTopic.scheduled_date).slice(0, 10)}
                  </span>
                )}
              </div>

              {/* Responsive 16:9 YouTube Player Stage (pinned at top on mobile <768px) */}
              <div
                data-testid="classroom-player-box"
                className="order-1 md:order-2 kairo-player-stage border-2 border-[var(--kairo-border-strong)] bg-[#1B1B1B] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow)] overflow-hidden"
              >
                {isFetchingVideo ? (
                  <div className="absolute inset-0 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
                    <div className="text-[#F7F0E8] text-center space-y-2 max-w-md">
                      <div className="font-pixel text-xs tracking-wider animate-pulse">
                        FETCHING LECTURE STREAM…
                      </div>
                      <div className="text-xs opacity-75 break-words">
                        {activeTopic?.subject} — {activeTopic?.topic}
                      </div>
                    </div>
                  </div>
                ) : activeTopic?.video_id ? (
                  <iframe
                    key={activeTopic.video_id}
                    className="absolute inset-0 w-full h-full block border-0"
                    src={`https://www.youtube.com/embed/${activeTopic.video_id}?rel=0`}
                    title={activeTopic.topic}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
                    <div className="text-[#F7F0E8] text-center max-w-md space-y-2.5">
                      <div className="font-pixel text-xs text-[#F3701E] uppercase">
                        NO VIDEO STREAM LOADED
                      </div>
                      <p className="text-xs opacity-85 leading-relaxed break-words">
                        {videoError || 'No lecture video is bound to this topic yet.'}
                      </p>
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <RetroButton variant="secondary" size="sm" onClick={handleRetryFetchVideo}>
                          Retry Auto-Fetch
                        </RetroButton>
                        <RetroButton
                          variant="accent"
                          size="sm"
                          onClick={() => setShowVideoSettings(true)}
                        >
                          Paste YouTube URL
                        </RetroButton>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Player Control Bar */}
              <div className="order-3 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] px-2.5 py-2 space-y-2">
                {/* Mobile 2-Row Grid Control Bar (< 768px) */}
                <div className="md:hidden space-y-2">
                  {/* Row 1: [ < Prev ] [ ✓ Complete & Next ] [ Next > ] */}
                  <div className="grid grid-cols-[auto_1fr_auto] gap-1.5 items-stretch">
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="px-2.5 text-xs"
                      onClick={handlePrevTopic}
                      disabled={activeTopicIndex <= 0}
                    >
                      &lt; Prev
                    </RetroButton>
                    <RetroButton
                      variant="accent"
                      size="sm"
                      className="w-full px-2 text-xs"
                      onClick={handleCompleteAndNext}
                      disabled={!activeTopic}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>Complete &amp; Next</span>
                    </RetroButton>
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="px-2.5 text-xs"
                      onClick={handleNextTopic}
                      disabled={activeTopicIndex < 0 || activeTopicIndex >= linearTopics.length - 1}
                    >
                      Next &gt;
                    </RetroButton>
                  </div>

                  {/* Row 2: [ Swap Video ] [ Video Settings ] [ Auto-Schedule ] */}
                  <div className="grid grid-cols-3 gap-1.5 items-stretch">
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="w-full px-1.5 text-[11px]"
                      onClick={handleSwapVideo}
                      disabled={!activeTopic || altVideoList.length === 0}
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        Swap {altVideoList.length > 0 ? `(${altVideoList.length})` : ''}
                      </span>
                    </RetroButton>
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="w-full px-1.5 text-[11px]"
                      onClick={() => setShowVideoSettings((v) => !v)}
                      aria-expanded={showVideoSettings}
                    >
                      <SlidersHorizontal className="w-3 h-3 shrink-0" />
                      <span className="truncate">Settings</span>
                    </RetroButton>
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="w-full px-1.5 text-[11px]"
                      onClick={() => setShowAutoScheduler(true)}
                    >
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span className="truncate">Schedule</span>
                    </RetroButton>
                  </div>
                </div>

                {/* Desktop 1-Row Control Bar (>= 768px, unchanged layout) */}
                <div className="hidden md:flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="px-1.5 text-[11px] 2xl:px-2.5 2xl:text-xs"
                      onClick={handlePrevTopic}
                      disabled={activeTopicIndex <= 0}
                    >
                      &lt; Prev
                    </RetroButton>
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="px-1.5 text-[11px] 2xl:px-2.5 2xl:text-xs"
                      onClick={handleNextTopic}
                      disabled={activeTopicIndex < 0 || activeTopicIndex >= linearTopics.length - 1}
                    >
                      Next &gt;
                    </RetroButton>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="px-1.5 text-[11px] 2xl:px-2.5 2xl:text-xs"
                      onClick={() => setShowVideoSettings((v) => !v)}
                      aria-expanded={showVideoSettings}
                      title="Replace or bind a custom YouTube URL"
                    >
                      <SlidersHorizontal className="w-3 h-3 shrink-0" />
                      <span>Video Settings</span>
                    </RetroButton>

                    <RetroButton
                      variant="secondary"
                      size="sm"
                      className="px-1.5 text-[11px] 2xl:px-2.5 2xl:text-xs"
                      onClick={handleSwapVideo}
                      disabled={!activeTopic || altVideoList.length === 0}
                      title={
                        altVideoList.length > 0
                          ? `Cycle to next cached lecture (${altVideoList.length} alternate options)`
                          : 'No alternate video IDs cached for this topic'
                      }
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span>Swap Video {altVideoList.length > 0 ? `(${altVideoList.length})` : ''}</span>
                    </RetroButton>

                    {/* Primary Orange Complete & Next CTA */}
                    <RetroButton
                      variant="accent"
                      size="sm"
                      className="px-2 text-[11px] 2xl:px-3 2xl:text-xs"
                      onClick={handleCompleteAndNext}
                      disabled={!activeTopic}
                    >
                      <Check className="w-3 h-3 shrink-0" />
                      <span>Complete &amp; Next</span>
                    </RetroButton>
                  </div>
                </div>

                {/* Manual YouTube URL Replacement inside Video Settings */}
                {showVideoSettings && (
                  <form
                    onSubmit={handleSaveCustomUrl}
                    className="pt-2 border-t border-[var(--kairo-border-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                  >
                    <label className="flex items-center gap-1.5 text-xs font-semibold shrink-0 text-[var(--kairo-fg)]">
                      <LinkIcon className="w-3.5 h-3.5" />
                      <span>Paste YouTube URL:</span>
                    </label>
                    <input
                      type="text"
                      value={customUrlInput}
                      onChange={(e) => setCustomUrlInput(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                      className="flex-1 min-h-[40px] md:min-h-0 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 text-base md:text-xs font-mono bg-[var(--kairo-surface)] text-[var(--kairo-fg)] outline-none"
                    />
                    <RetroButton type="submit" variant="primary" size="sm">
                      Save Video
                    </RetroButton>
                  </form>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Mobile & Tablet Collapsible Outline Drawer (below video & controls on < lg, collapsed by default) */}
        <div className="lg:hidden space-y-2">
          <RetroButton
            variant="secondary"
            size="sm"
            onClick={() => setMobileSidebarOpen((v) => !v)}
            className="w-full justify-between"
            aria-expanded={mobileSidebarOpen}
          >
            <span className="flex items-center gap-2">
              <List className="w-4 h-4" />
              <span>
                {mobileSidebarOpen ? 'Hide Outline' : 'Show Outline'} (
                {activeTopicIndex >= 0 ? `${activeTopicIndex + 1}/${linearTopics.length}` : ''})
              </span>
            </span>
            {mobileSidebarOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </RetroButton>

          {mobileSidebarOpen && (
            <aside className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] flex flex-col max-h-[380px] min-h-0 overflow-hidden">
              {renderSidebarContent()}
            </aside>
          )}
        </div>
      </div>

      {/* Auto-Schedule Dialog with Live Schedule Preview */}
      <Modal
        isOpen={showAutoScheduler}
        onClose={() => setShowAutoScheduler(false)}
        maxWidth="max-w-md"
      >
        <RetroWindow
          title="AUTO-SCHEDULE TOPICS"
          subtitle={activeCourse.subject}
          onClose={() => setShowAutoScheduler(false)}
        >
          <form onSubmit={handleAutoSchedule} className="space-y-4 font-mono text-xs">
            <p className="text-[var(--kairo-muted)] leading-relaxed">
              Sequentially assigns dates to all unlearned topics ({schedulePreview.count} remaining) in{' '}
              <strong>{activeCourse.subject}</strong>.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1 text-[11px]">Start Date</label>
                <input
                  type="date"
                  value={scheduleStartDate}
                  onChange={(e) => setScheduleStartDate(e.target.value)}
                  className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  required
                />
              </div>

              <div>
                <label className="block font-semibold mb-1 text-[11px]">Topics Per Day</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={topicsPerDay}
                  onChange={(e) =>
                    setTopicsPerDay(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                  }
                  className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  required
                />
              </div>
            </div>

            {/* Schedule Preview */}
            <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3 space-y-2">
              <div className="font-semibold text-[11px] flex items-center justify-between">
                <span>Schedule Preview</span>
                {schedulePreview.count > 0 && (
                  <span className="text-[var(--kairo-primary)]">
                    {schedulePreview.startStr} → {schedulePreview.endStr}
                  </span>
                )}
              </div>

              {schedulePreview.count === 0 ? (
                <div className="text-[11px] text-[var(--kairo-muted)]">
                  All topics in this subject are already marked learned.
                </div>
              ) : (
                <div className="max-h-36 overflow-y-auto divide-y divide-[var(--kairo-border-subtle)] text-[11px]">
                  {schedulePreview.items.slice(0, 6).map((row) => (
                    <div key={row.id} className="py-1 flex items-center justify-between gap-2">
                      <span className="truncate">{row.topic}</span>
                      <span className="shrink-0 font-semibold text-[var(--kairo-primary)]">
                        {row.dateStr}
                      </span>
                    </div>
                  ))}
                  {schedulePreview.items.length > 6 && (
                    <div className="pt-1 text-[10px] text-[var(--kairo-muted)]">
                      +{schedulePreview.items.length - 6} more topics scheduled…
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kairo-border-subtle)]">
              <RetroButton
                type="button"
                variant="danger"
                size="sm"
                onClick={handleClearSubjectSchedule}
              >
                Clear All Dates
              </RetroButton>

              <div className="flex items-center gap-2">
                <RetroButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowAutoScheduler(false)}
                >
                  Cancel
                </RetroButton>
                <RetroButton
                  type="submit"
                  variant="accent"
                  size="sm"
                  disabled={isScheduling || schedulePreview.count === 0}
                >
                  {isScheduling ? 'Scheduling…' : 'Apply Schedule'}
                </RetroButton>
              </div>
            </div>
          </form>
        </RetroWindow>
      </Modal>
    </RetroWindow>
  );
}
