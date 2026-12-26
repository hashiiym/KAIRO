import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  FileUp,
  Download,
  Trash2,
  Search,
  Plus,
  ChevronDown,
  ChevronRight,
  X,
  Tv,
  MoreHorizontal,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import RetroWindow from './components/RetroWindow';
import { sound } from './utils/audio';
import { supabase } from './utils/storage';
import { requireAuthenticatedUser } from './utils/authGuard';
import ProgressBar from './components/ui/ProgressBar';
import RetroButton from './components/ui/RetroButton';
import DropdownMenu from './components/ui/DropdownMenu';
import EmptyState from './components/ui/EmptyState';
import ModuleNotesButton from './components/ui/ModuleNotesButton';
import ImportDropModal from './components/ImportDropModal';
import ConfirmDestructiveModal from './components/ConfirmDestructiveModal';
import { saveSyllabusSchedule } from './utils/studySchedule';
import { generateUuid } from './utils/csv';
import { importCurriculumCsvText } from './utils/curriculumImport';
import {
  clearLocalModuleNotesCache,
  deleteModuleNoteInSupabase,
  fetchModuleNotesFromSupabase,
  findNoteForModule,
  importModuleNotesCsvText,
  MODULE_NOTES_UPDATED_EVENT,
  readLocalModuleNotesCache,
  SAMPLE_MODULE_NOTES_CSV,
  upsertModuleNoteInSupabase,
} from './utils/moduleNotes';

export const INITIAL_SYLLABUS = [
  {
    id: 'syl-init-1',
    subject: 'COMPUTER ARCHITECTURE',
    module_name: 'Module 1: Processor Datapath & Control',
    topic: 'Single-Cycle vs Multi-Cycle Datapath Design',
    is_learned: true,
    is_revised: true,
  },
  {
    id: 'syl-init-2',
    subject: 'COMPUTER ARCHITECTURE',
    module_name: 'Module 1: Processor Datapath & Control',
    topic: 'ALU Control Logic & Microprogrammed Sequencers',
    is_learned: true,
    is_revised: false,
  },
  {
    id: 'syl-init-3',
    subject: 'COMPUTER ARCHITECTURE',
    module_name: 'Module 2: Pipelining & Hazards',
    topic: 'Structural, Data, and Control Hazard Classification',
    is_learned: true,
    is_revised: false,
  },
  {
    id: 'syl-init-4',
    subject: 'COMPUTER ARCHITECTURE',
    module_name: 'Module 2: Pipelining & Hazards',
    topic: 'Forwarding Paths & Branch Penalty Optimization',
    is_learned: false,
    is_revised: false,
  },
  {
    id: 'syl-init-5',
    subject: 'OPERATING SYSTEMS',
    module_name: 'Module 1: Process Synchronization',
    topic: 'Critical Section Problem & Peterson’s Algorithm',
    is_learned: true,
    is_revised: true,
  },
  {
    id: 'syl-init-6',
    subject: 'OPERATING SYSTEMS',
    module_name: 'Module 1: Process Synchronization',
    topic: 'Semaphores, Mutexes & Classic Synchronization Problems',
    is_learned: true,
    is_revised: false,
  },
  {
    id: 'syl-init-7',
    subject: 'OPERATING SYSTEMS',
    module_name: 'Module 2: Memory Management',
    topic: 'Multi-Level Paging, Segmentation & TLB Hit Rate',
    is_learned: false,
    is_revised: false,
  },
  {
    id: 'syl-init-8',
    subject: 'OPERATING SYSTEMS',
    module_name: 'Module 2: Memory Management',
    topic: 'Page Replacement Algorithms (LRU, Optimal, Clock)',
    is_learned: false,
    is_revised: false,
  },
  {
    id: 'syl-init-9',
    subject: 'DATABASE SYSTEMS',
    module_name: 'Module 1: Relational Normalization',
    topic: 'Functional Dependencies & Normal Forms (1NF to BCNF)',
    is_learned: true,
    is_revised: false,
  },
  {
    id: 'syl-init-10',
    subject: 'DATABASE SYSTEMS',
    module_name: 'Module 2: Transaction Processing',
    topic: 'ACID Properties, Conflict Serializability & 2PL',
    is_learned: false,
    is_revised: false,
  },
];

const LOCAL_STORAGE_KEY = 'retrocal_syllabus_v1';

export default function SyllabusDesk({
  isOpen = true,
  onClose,
  embedded = false,
  syllabusItems: externalSyllabusItems,
  onSyllabusChange,
  moduleNotes: externalModuleNotes,
  onOpenClassroom,
}) {
  const [internalSyllabusItems, setInternalSyllabusItems] = useState([]);
  const syllabusItems = externalSyllabusItems ?? internalSyllabusItems;
  const [internalModuleNotes, setInternalModuleNotes] = useState(() => readLocalModuleNotesCache());
  const moduleNotes = externalModuleNotes ?? internalModuleNotes;

  const [isLoading, setIsLoading] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('ALL');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [collapsedSubjects, setCollapsedSubjects] = useState({});
  const [collapsedModules, setCollapsedModules] = useState({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [importDropTarget, setImportDropTarget] = useState(null);
  const [isWipeConfirmOpen, setIsWipeConfirmOpen] = useState(false);
  const [editingNoteKey, setEditingNoteKey] = useState(null);
  const [noteUrlInput, setNoteUrlInput] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [savingScheduleIds, setSavingScheduleIds] = useState(() => new Set());
  const pendingScheduleIds = useRef(new Set());

  const [newSubject, setNewSubject] = useState('');
  const [newModule, setNewModule] = useState('');
  const [newTopic, setNewTopic] = useState('');

  const fileInputRef = useRef(null);
  const notesFileInputRef = useRef(null);
  const syllabusItemsRef = useRef(syllabusItems);
  syllabusItemsRef.current = syllabusItems;

  const updateLocalAndState = (updater) => {
    const next = typeof updater === 'function' ? updater(syllabusItemsRef.current || []) : updater;
    syllabusItemsRef.current = next;
    if (typeof onSyllabusChange === 'function') {
      onSyllabusChange(next);
    } else {
      setInternalSyllabusItems(next);
    }
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('retrocal_syllabus_updated', { detail: next }));
    } catch (e) {
      console.warn('Storage save error:', e);
    }
  };

  const fetchSyllabus = async () => {
    if (!syllabusItemsRef.current?.length) setIsLoading(true);
    try {
      if (supabase) {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError && userError.name !== 'AuthSessionMissingError') {
          setErrorMessage(`Supabase auth error: ${userError.message}`);
        }

        if (user?.id) {
          setAuthUser(user);
          const { data, error } = await supabase
            .from('syllabus')
            .select('*')
            .eq('user_id', user.id)
            .order('sort_order', { ascending: true });

          if (error) {
            setErrorMessage(`Failed to load syllabus from Supabase: ${error.message}`);
          } else if (Array.isArray(data)) {
            setErrorMessage('');
            updateLocalAndState(data);
            setIsLoading(false);
            return;
          }
        } else {
          setAuthUser(null);
        }
      }

      if (externalSyllabusItems && externalSyllabusItems.length > 0) {
        setIsLoading(false);
        return;
      }

      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            updateLocalAndState(parsed);
            setIsLoading(false);
            return;
          }
        } catch { }
      }

      updateLocalAndState(INITIAL_SYLLABUS);
    } catch (err) {
      console.warn('Syllabus load error:', err);
      setErrorMessage(err?.message || 'Error loading syllabus.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen && !embedded) return;

    fetchSyllabus();
    if (!externalModuleNotes) {
      fetchModuleNotesFromSupabase().then((res) => {
        if (res.ok) setInternalModuleNotes(res.notes);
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
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setAuthUser(null);
          clearLocalModuleNotesCache();
          if (!externalModuleNotes) setInternalModuleNotes([]);
          try {
            localStorage.removeItem(LOCAL_STORAGE_KEY);
          } catch { }
        }
        fetchSyllabus();
        if (!externalModuleNotes) {
          fetchModuleNotesFromSupabase().then((res) => {
            if (res.ok) setInternalModuleNotes(res.notes);
          });
        }
      });
      authSubscription = data?.subscription || null;
    }

    return () => {
      window.removeEventListener(MODULE_NOTES_UPDATED_EVENT, handleNotesUpdated);
      authSubscription?.unsubscribe();
    };
  }, [isOpen, embedded]);

  useEffect(() => {
    if (embedded || !isOpen || !onClose) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, embedded, onClose]);

  const handleToggleLearned = async (item) => {
    let authedUser = null;
    try {
      const auth = await requireAuthenticatedUser(supabase, 'update syllabus progress');
      authedUser = auth.user;
    } catch (err) {
      setErrorMessage(err?.message || 'Sign in required to save syllabus progress.');
      return;
    }

    const nextLearned = !item.is_learned;
    const { error } = await supabase
      .from('syllabus')
      .update({ is_learned: nextLearned })
      .eq('id', item.id)
      .eq('user_id', authedUser.id);
    if (error) {
      setErrorMessage(`Supabase update failed: ${error.message}`);
      return;
    }

    if (nextLearned) {
      sound.playComplete();
      if (item.is_revised) {
        sound.playCelebration();
        confetti({
          particleCount: 40,
          spread: 60,
          origin: { y: 0.7 },
          colors: ['#4B607F', '#F3701E', '#F7F0E8', '#1B1B1B'],
        });
      }
    } else {
      sound.playClick();
    }

    updateLocalAndState((prev) =>
      prev.map((s) => (s.id === item.id ? { ...s, is_learned: nextLearned } : s))
    );
  };

  const handleToggleRevised = async (item) => {
    let authedUser = null;
    try {
      const auth = await requireAuthenticatedUser(supabase, 'update syllabus revision status');
      authedUser = auth.user;
    } catch (err) {
      setErrorMessage(err?.message || 'Sign in required to save syllabus revisions.');
      return;
    }

    const nextRevised = !item.is_revised;
    const { error } = await supabase
      .from('syllabus')
      .update({ is_revised: nextRevised })
      .eq('id', item.id)
      .eq('user_id', authedUser.id);
    if (error) {
      setErrorMessage(`Supabase update failed: ${error.message}`);
      return;
    }

    if (nextRevised) {
      sound.playComplete();
      if (item.is_learned) {
        sound.playCelebration();
        confetti({
          particleCount: 45,
          spread: 60,
          origin: { y: 0.7 },
          colors: ['#4B607F', '#F3701E', '#F7F0E8', '#1B1B1B'],
        });
      }
    } else {
      sound.playClick();
    }

    updateLocalAndState((prev) =>
      prev.map((s) => (s.id === item.id ? { ...s, is_revised: nextRevised } : s))
    );
  };

  const handleSetScheduledDate = async (item, rawDate) => {
    const nextDate = rawDate && rawDate.trim() ? rawDate.trim() : null;
    if (pendingScheduleIds.current.has(item.id)) return;
    pendingScheduleIds.current.add(item.id);
    setSavingScheduleIds(new Set(pendingScheduleIds.current));
    setErrorMessage('');
    sound.playClick();

    try {
      const savedDate = supabase
        ? await saveSyllabusSchedule(supabase, item.id, nextDate)
        : nextDate;
      updateLocalAndState((prev) =>
        prev.map((s) => (s.id === item.id ? { ...s, scheduled_date: savedDate } : s))
      );
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to save study date.');
      console.error('Supabase scheduled_date update error:', err);
    } finally {
      pendingScheduleIds.current.delete(item.id);
      setSavingScheduleIds(new Set(pendingScheduleIds.current));
    }
  };

  const handleDeleteTopic = async (id, e) => {
    if (e) e.stopPropagation();
    let authedUser = null;
    try {
      const auth = await requireAuthenticatedUser(supabase, 'delete syllabus topics');
      authedUser = auth.user;
    } catch (err) {
      setErrorMessage(err?.message || 'Sign in required to delete syllabus topics.');
      return;
    }

    sound.playDelete();
    const { error } = await supabase
      .from('syllabus')
      .delete()
      .eq('id', id)
      .eq('user_id', authedUser.id);
    if (error) {
      setErrorMessage(`Supabase syllabus delete error: ${error.message}`);
      return;
    }

    updateLocalAndState((prev) => prev.filter((s) => s.id !== id));
  };

  const handleCsvImport = async (e) => {
    const file = e?.target?.files?.[0];
    if (!file) return;
    e.target.value = '';

    sound.playAdd();
    setErrorMessage('');
    setFeedbackMessage('');

    const currentItems = syllabusItemsRef.current || [];
    const maxOrder = currentItems.reduce(
      (max, item) =>
        typeof item.sort_order === 'number' && Number.isFinite(item.sort_order)
          ? Math.max(max, item.sort_order)
          : max,
      0
    );

    importCurriculumCsvFile(file, {
      tableName: 'syllabus',
      localStorageKey: LOCAL_STORAGE_KEY,
      eventName: 'retrocal_syllabus_updated',
      startingOrder: Math.max(maxOrder + 1, currentItems.length + 1),
      onError: (msg) => setErrorMessage(msg),
      onSuccess: (result) => {
        if (result.user) setAuthUser(result.user);
        sound.playComplete();
        const appliedRows = result.syncedFromCloud
          ? result.rows
          : [...currentItems, ...result.rows];
        updateLocalAndState(appliedRows);
        setFeedbackMessage(
          `Synced ${result.insertedCount} topics across ${result.subjectCount} subjects to Supabase.`
        );
        setTimeout(() => setFeedbackMessage(''), 6000);
      },
    });
  };

  const handleQuickAdd = async (e) => {
    e.preventDefault();
    if (!newTopic.trim()) return;

    sound.playAdd();
    setErrorMessage('');

    const currentItems = syllabusItemsRef.current || [];
    const maxOrder = currentItems.reduce(
      (max, item) =>
        typeof item.sort_order === 'number' && Number.isFinite(item.sort_order)
          ? Math.max(max, item.sort_order)
          : max,
      0
    );

    let user = null;
    try {
      const auth = await requireAuthenticatedUser(supabase, 'add syllabus topics');
      user = auth.user;
    } catch (authErr) {
      setErrorMessage(authErr?.message || 'Sign in required before adding syllabus topics.');
      return;
    }

    const newRecord = {
      id: generateUuid(),
      user_id: user.id,
      subject: (newSubject.trim() || 'GENERAL STUDIES').toUpperCase(),
      module_name: newModule.trim() || 'Module 1: Core Concepts',
      topic: newTopic.trim(),
      sort_order: Math.max(maxOrder + 1, currentItems.length + 1),
      is_learned: false,
      is_revised: false,
      scheduled_date: null,
      video_id: null,
    };

    const { error: insertError } = await supabase.from('syllabus').insert([newRecord]);
    if (insertError) {
      console.error('Supabase topic insert error:', insertError);
      setErrorMessage(`Supabase topic insert failed: ${insertError.message}`);
      return;
    }

    updateLocalAndState([...currentItems, newRecord]);
    setNewTopic('');
    setFeedbackMessage(`Added "${newRecord.topic}" under ${newRecord.subject}.`);
    setTimeout(() => setFeedbackMessage(''), 4000);
  };

  const handleDownloadTemplate = () => {
    sound.playClick();
    const csvContent = `Subject,Module,Topic
Computer Architecture,Module 1: Instruction Set Architectures,RISC vs CISC Principles
Computer Architecture,Module 1: Instruction Set Architectures,MIPS Register Formats and Addressing Modes
Computer Architecture,Module 2: Pipelining Hazards,Data Hazards and Forwarding Unit Logic
Operating Systems,Module 1: Concurrency and Deadlocks,Banker's Algorithm for Deadlock Avoidance
Operating Systems,Module 2: Memory Management,Inverted Page Tables and Translation Lookaside Buffers
Database Systems,Module 1: Normalization,Lossless Decomposition and Dependency Preservation`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'kairo_syllabus_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadNotesTemplate = () => {
    sound.playClick();
    const blob = new Blob([SAMPLE_MODULE_NOTES_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'kairo_module_notes_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleNotesCsvImport = (e) => {
    const file = e?.target?.files?.[0];
    if (!file) return;
    e.target.value = '';

    sound.playClick();
    setErrorMessage('');
    setFeedbackMessage('');

    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = event.target?.result;
      if (!text || typeof text !== 'string') return;
      const result = await importModuleNotesCsvText(text, syllabusItemsRef.current || []);
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      if (!externalModuleNotes) setInternalModuleNotes(result.notes);
      sound.playComplete();
      if (result.warnings?.length > 0) {
        setErrorMessage(
          `Imported ${result.upsertedCount} module notes, with warnings: ${result.warnings.join(' ')}`
        );
      } else {
        setFeedbackMessage(
          `Synced ${result.upsertedCount} module PDF note${result.upsertedCount === 1 ? '' : 's'} to Supabase.`
        );
        setTimeout(() => setFeedbackMessage(''), 6000);
      }
    };
    reader.readAsText(file);
  };

  const handleOpenModuleNoteEditor = (subject, moduleName, existingNote) => {
    sound.playClick();
    const modKey = `${subject}::${moduleName}`;
    if (editingNoteKey === modKey) {
      setEditingNoteKey(null);
      setNoteUrlInput('');
      return;
    }
    setErrorMessage('');
    setEditingNoteKey(modKey);
    setNoteUrlInput(existingNote?.notes_url || '');
  };

  const handleSaveModuleNote = async (e, subject, moduleName) => {
    e.preventDefault();
    if (isSavingNote) return;
    setIsSavingNote(true);
    setErrorMessage('');
    setFeedbackMessage('');

    try {
      const res = await upsertModuleNoteInSupabase({
        subject,
        module_name: moduleName,
        notes_url: noteUrlInput,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      if (!externalModuleNotes) setInternalModuleNotes(res.notes);
      sound.playComplete();
      setEditingNoteKey(null);
      setNoteUrlInput('');
      setFeedbackMessage(`Saved notes link for ${moduleName}.`);
      setTimeout(() => setFeedbackMessage(''), 4000);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleRemoveModuleNote = async (subject, moduleName) => {
    if (isSavingNote) return;
    setIsSavingNote(true);
    setErrorMessage('');
    setFeedbackMessage('');

    try {
      const res = await deleteModuleNoteInSupabase({ subject, module_name: moduleName });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      if (!externalModuleNotes) setInternalModuleNotes(res.notes);
      sound.playDelete();
      setEditingNoteKey(null);
      setNoteUrlInput('');
      setFeedbackMessage(`Removed notes link for ${moduleName}.`);
      setTimeout(() => setFeedbackMessage(''), 4000);
    } finally {
      setIsSavingNote(false);
    }
  };

  const executeWipeSyllabus = async () => {
    sound.playDelete();
    setErrorMessage('');

    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id) {
        const { error } = await supabase.from('syllabus').delete().eq('user_id', user.id);
        if (error) {
          setErrorMessage(`Supabase wipe error: ${error.message}`);
          return false;
        }
      }
    }

    updateLocalAndState([]);
    setFeedbackMessage('All syllabus records wiped.');
    setTimeout(() => setFeedbackMessage(''), 4000);
    return true;
  };

  const handleWipeSyllabus = async () => {
    setErrorMessage('');
    try {
      await requireAuthenticatedUser(supabase, 'wipe syllabus records');
    } catch (err) {
      setErrorMessage(err?.message || 'Sign in required to wipe syllabus.');
      return;
    }
    setIsWipeConfirmOpen(true);
  };

  const handleRestoreSample = () => {
    sound.playClick();
    updateLocalAndState(INITIAL_SYLLABUS);
    setFeedbackMessage('Loaded default syllabus demonstration.');
    setTimeout(() => setFeedbackMessage(''), 4000);
  };

  const toggleSubject = (subject) => {
    sound.playClick();
    setCollapsedSubjects((prev) => ({
      ...prev,
      [subject]: !prev[subject],
    }));
  };

  const toggleModule = (subject, moduleName) => {
    sound.playClick();
    const key = `${subject}::${moduleName}`;
    setCollapsedModules((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const filteredList = useMemo(() => {
    return syllabusItems.filter((item) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inSubj = (item.subject || '').toLowerCase().includes(q);
        const inMod = (item.module_name || '').toLowerCase().includes(q);
        const inTopic = (item.topic || '').toLowerCase().includes(q);
        if (!inSubj && !inMod && !inTopic) return false;
      }

      if (filterMode === 'LEARNED' && !item.is_learned) return false;
      if (filterMode === 'UNLEARNED' && item.is_learned) return false;
      if (filterMode === 'REVISED' && !item.is_revised) return false;
      if (filterMode === 'NEED_REVISION' && (!item.is_learned || item.is_revised)) return false;
      return true;
    });
  }, [syllabusItems, searchQuery, filterMode]);

  const groupedData = useMemo(() => {
    const map = {};
    filteredList.forEach((item) => {
      const subj = (item.subject || 'GENERAL STUDIES').trim();
      const mod = (item.module_name || 'Module 1: General').trim();
      if (!map[subj]) map[subj] = {};
      if (!map[subj][mod]) map[subj][mod] = [];
      map[subj][mod].push(item);
    });
    return map;
  }, [filteredList]);

  const totalTopics = syllabusItems.length;
  const learnedCount = syllabusItems.filter((s) => s.is_learned).length;
  const revisedCount = syllabusItems.filter((s) => s.is_revised).length;
  const learnedPct = totalTopics > 0 ? Math.round((learnedCount / totalTopics) * 100) : 0;
  const revisedPct = totalTopics > 0 ? Math.round((revisedCount / totalTopics) * 100) : 0;

  if (!embedded && !isOpen) return null;

  const content = (
    <RetroWindow
      title="SYLLABUS DESK"
      subtitle={`${totalTopics} TOPICS`}
      icon="📚"
      onClose={onClose}
      statusText={`Learned: ${learnedCount}/${totalTopics} (${learnedPct}%) · Revised: ${revisedCount}/${totalTopics} (${revisedPct}%)`}
      className={embedded ? '' : 'flex-1 flex flex-col overflow-hidden'}
      headerActions={
        <div className="flex items-center gap-1.5">
          <RetroButton
            variant="accent"
            size="xs"
            onClick={() => setShowAddForm((prev) => !prev)}
          >
            <Plus className="w-3 h-3" />
            <span>{showAddForm ? 'Hide Form' : 'New Topic'}</span>
          </RetroButton>

          <DropdownMenu
            align="right"
            widthClass="w-56"
            trigger={({ toggle, isOpen: menuOpen }) => (
              <button
                type="button"
                onClick={toggle}
                aria-expanded={menuOpen}
                aria-label="Syllabus actions"
                className="h-7 px-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] flex items-center gap-1 cursor-pointer text-[11px]"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
          >
            {({ close }) => (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    close();
                    setErrorMessage('');
                    setFeedbackMessage('');
                    try {
                      await requireAuthenticatedUser(supabase, 'import syllabus CSV');
                      setImportDropTarget('syllabus_csv');
                    } catch { }
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Import CSV…</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    close();
                    setErrorMessage('');
                    setFeedbackMessage('');
                    try {
                      await requireAuthenticatedUser(supabase, 'import module notes CSV');
                      setImportDropTarget('module_notes_csv');
                    } catch { }
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Import Notes CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    handleDownloadTemplate();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    handleDownloadNotesTemplate();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Notes Template</span>
                </button>
                <div className="border-t border-[var(--kairo-border-subtle)] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    close();
                    handleWipeSyllabus();
                  }}
                  className="w-full text-left px-3 py-1.5 text-[var(--kairo-danger)] hover:bg-[var(--kairo-danger)] hover:text-white flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Wipe Syllabus…</span>
                </button>
              </>
            )}
          </DropdownMenu>
        </div>
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        onChange={handleCsvImport}
        className="hidden"
      />
      <input
        ref={notesFileInputRef}
        type="file"
        accept=".csv"
        onChange={handleNotesCsvImport}
        className="hidden"
      />

      <div className="space-y-4 font-mono text-xs">
        {errorMessage && (
          <div
            role="alert"
            className="px-3 py-2 border-2 border-[var(--kairo-border-strong)] bg-[var(--kairo-danger)] text-white rounded-[var(--kairo-radius)] text-xs font-semibold flex items-center justify-between gap-2"
          >
            <span className="break-words">{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage('')}
              className="underline text-[11px] cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {feedbackMessage && (
          <div className="px-3 py-2 border border-[var(--kairo-border-strong)] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] text-xs font-semibold flex items-center justify-between gap-2">
            <span>{feedbackMessage}</span>
            <button
              type="button"
              onClick={() => setFeedbackMessage('')}
              className="underline text-[11px] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Compact Overall Progress Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3.5">
          <ProgressBar
            value={learnedPct}
            tone="primary"
            label="Step 1 · Learned [LRN]"
            meta={`${learnedCount}/${totalTopics} (${learnedPct}%)`}
          />
          <ProgressBar
            value={revisedPct}
            tone="accent"
            label="Step 2 · Revised [REV]"
            meta={`${revisedCount}/${totalTopics} (${revisedPct}%)`}
          />
        </div>

        {/* Add Topic Drawer */}
        {showAddForm && (
          <form
            onSubmit={handleQuickAdd}
            className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-3.5 space-y-3 shadow-[var(--kairo-shadow-sm)]"
          >
            <div className="font-pixel text-[11px] font-bold text-[var(--kairo-fg)]">
              NEW SYLLABUS TOPIC
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--kairo-muted)] mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  placeholder="e.g. COMPUTER NETWORKS"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  className="w-full border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 text-xs bg-[var(--kairo-surface)] uppercase font-mono outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--kairo-muted)] mb-1">
                  Module / Unit
                </label>
                <input
                  type="text"
                  placeholder="e.g. Module 1: Physical Layer"
                  value={newModule}
                  onChange={(e) => setNewModule(e.target.value)}
                  className="w-full border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 text-xs bg-[var(--kairo-surface)] font-mono outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--kairo-muted)] mb-1">
                  Topic Description
                </label>
                <input
                  type="text"
                  placeholder="e.g. Shannon Capacity Theorem"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  className="w-full border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1.5 text-xs bg-[var(--kairo-surface)] font-mono outline-none"
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <RetroButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowAddForm(false)}
              >
                Cancel
              </RetroButton>
              <RetroButton type="submit" variant="primary" size="sm">
                Add Topic
              </RetroButton>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5">
          <div className="flex items-center gap-1 flex-wrap">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'UNLEARNED', label: 'Pending' },
              { id: 'LEARNED', label: 'Learned' },
              { id: 'NEED_REVISION', label: 'Needs Rev' },
              { id: 'REVISED', label: 'Revised' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  sound.playClick();
                  setFilterMode(f.id);
                }}
                className={`px-2.5 py-1 text-[11px] font-semibold border rounded-[var(--kairo-radius)] cursor-pointer transition-colors duration-150 ${filterMode === f.id
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                    : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                  }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--kairo-muted)]" />
            <input
              type="text"
              placeholder="Search subject, module, topic…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search syllabus"
              className="w-full border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] pl-8 pr-3 py-1 text-xs bg-[var(--kairo-surface)] text-[var(--kairo-fg)] outline-none"
            />
          </div>
        </div>

        {/* Grouped Subject & Collapsible Module Tree */}
        {isLoading ? (
          <div className="p-8 text-center text-xs text-[var(--kairo-muted)]">
            Loading syllabus records…
          </div>
        ) : Object.keys(groupedData).length === 0 ? (
          <EmptyState
            icon={<BookOpen className="w-8 h-8" />}
            title="No syllabus topics found"
            description="Import a 3-column CSV (Subject, Module, Topic) or load our sample curriculum."
            actions={
              <>
                <RetroButton variant="primary" size="sm" onClick={handleRestoreSample}>
                  Load Sample Syllabus
                </RetroButton>
                <RetroButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                      fileInputRef.current.click();
                    }
                  }}
                >
                  Import CSV
                </RetroButton>
              </>
            }
          />
        ) : (
          <div className="space-y-4">
            {Object.entries(groupedData).map(([subject, modulesMap]) => {
              const isCollapsed = Boolean(collapsedSubjects[subject]);
              const subjectAllItems = syllabusItems.filter(
                (s) => (s.subject || '').toUpperCase() === subject.toUpperCase()
              );
              const subjectTotal = subjectAllItems.length;
              const subjectLearned = subjectAllItems.filter((s) => s.is_learned).length;
              const subjectRevised = subjectAllItems.filter((s) => s.is_revised).length;
              const subjLearnedPct =
                subjectTotal > 0 ? Math.round((subjectLearned / subjectTotal) * 100) : 0;
              const subjRevisedPct =
                subjectTotal > 0 ? Math.round((subjectRevised / subjectTotal) * 100) : 0;

              return (
                <div
                  key={subject}
                  className="border-[1.5px] border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] shadow-[var(--kairo-shadow-sm)] overflow-hidden"
                >
                  {/* Subject Header */}
                  <div
                    onClick={() => toggleSubject(subject)}
                    className="bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 shrink-0" />
                      )}
                      <span className="font-pixel text-xs font-bold tracking-wide truncate">
                        {subject}
                      </span>
                      <span className="text-[10px] bg-white/15 px-1.5 py-0.5 rounded-[2px] shrink-0">
                        {subjectTotal} topics
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-2 flex-wrap text-[11px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="px-2 py-0.5 rounded-[2px] bg-black/20">
                        LRN {subjectLearned}/{subjectTotal} ({subjLearnedPct}%)
                      </span>
                      <span className="px-2 py-0.5 rounded-[2px] bg-black/20">
                        REV {subjectRevised}/{subjectTotal} ({subjRevisedPct}%)
                      </span>
                      {onOpenClassroom && (
                        <button
                          type="button"
                          onClick={() => {
                            sound.playClick();
                            const firstUnlearned =
                              subjectAllItems.find((s) => !s.is_learned) || subjectAllItems[0];
                            onOpenClassroom(firstUnlearned || { subject });
                          }}
                          className="px-2 py-0.5 rounded-[var(--kairo-radius)] bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border border-[var(--kairo-border-strong)] font-semibold text-[11px] flex items-center gap-1 cursor-pointer hover:brightness-95"
                          title={`Open ${subject} in Classroom`}
                        >
                          <Tv className="w-3 h-3" />
                          <span>Classroom →</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Collapsible Modules */}
                  {!isCollapsed && (
                    <div className="divide-y divide-[var(--kairo-border-subtle)]">
                      {Object.entries(modulesMap).map(([moduleName, topics]) => {
                        const modKey = `${subject}::${moduleName}`;
                        const isModCollapsed = Boolean(collapsedModules[modKey]);
                        const moduleNote = findNoteForModule(moduleNotes, subject, moduleName);
                        const isEditingNote = editingNoteKey === modKey;
                        return (
                          <div key={moduleName}>
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => toggleModule(subject, moduleName)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  toggleModule(subject, moduleName);
                                }
                              }}
                              aria-expanded={!isModCollapsed}
                              className="w-full text-left bg-[var(--kairo-surface)] hover:bg-[var(--kairo-bg)] px-3.5 py-2 font-semibold text-xs flex items-center justify-between gap-2 border-b border-[var(--kairo-border-subtle)] cursor-pointer transition-colors duration-150"
                            >
                              <span className="flex items-center gap-1.5 text-[var(--kairo-fg)] min-w-0">
                                {isModCollapsed ? (
                                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--kairo-muted)]" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--kairo-muted)]" />
                                )}
                                <span className="truncate">{moduleName}</span>
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <ModuleNotesButton
                                  notesUrl={moduleNote?.notes_url}
                                  moduleName={moduleName}
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenModuleNoteEditor(subject, moduleName, moduleNote);
                                  }}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  title={
                                    moduleNote
                                      ? `Edit or remove notes PDF link for ${moduleName}`
                                      : `Add Google Drive PDF notes link for ${moduleName}`
                                  }
                                  className="px-1.5 py-0.5 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] rounded-[2px] font-mono text-[10px] font-medium cursor-pointer"
                                >
                                  {moduleNote ? 'Edit Note' : '+ Note'}
                                </button>
                                <span className="text-[11px] font-normal text-[var(--kairo-muted)]">
                                  {topics.length} {topics.length === 1 ? 'topic' : 'topics'}
                                </span>
                              </div>
                            </div>

                            {isEditingNote && (
                              <form
                                onSubmit={(e) => handleSaveModuleNote(e, subject, moduleName)}
                                className="px-3.5 py-2 bg-[var(--kairo-elevated)] border-b border-[var(--kairo-border-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-xs font-mono"
                              >
                                <input
                                  type="url"
                                  value={noteUrlInput}
                                  onChange={(e) => setNoteUrlInput(e.target.value)}
                                  placeholder="https://drive.google.com/file/d/.../view"
                                  aria-label={`Notes PDF URL for ${moduleName}`}
                                  required
                                  className="flex-1 border border-[var(--kairo-border-subtle)] focus:border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] px-2.5 py-1 text-xs bg-[var(--kairo-surface)] text-[var(--kairo-fg)] outline-none"
                                />
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <RetroButton
                                    type="submit"
                                    variant="primary"
                                    size="xs"
                                    disabled={isSavingNote}
                                  >
                                    {isSavingNote ? 'Saving…' : 'Save'}
                                  </RetroButton>
                                  {moduleNote && (
                                    <RetroButton
                                      type="button"
                                      variant="secondary"
                                      size="xs"
                                      disabled={isSavingNote}
                                      onClick={() => handleRemoveModuleNote(subject, moduleName)}
                                    >
                                      Remove
                                    </RetroButton>
                                  )}
                                  <RetroButton
                                    type="button"
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => {
                                      setEditingNoteKey(null);
                                      setNoteUrlInput('');
                                    }}
                                  >
                                    Cancel
                                  </RetroButton>
                                </div>
                              </form>
                            )}

                            {!isModCollapsed && (
                              <div className="divide-y divide-[var(--kairo-border-subtle)]">
                                {topics.map((item, idx) => {
                                  const isMastered = item.is_learned && item.is_revised;
                                  const schedVal = item.scheduled_date
                                    ? String(item.scheduled_date).slice(0, 10)
                                    : '';

                                  return (
                                    <div
                                      key={item.id || idx}
                                      className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono ${isMastered ? 'opacity-75' : 'hover:bg-[var(--kairo-surface)]'
                                        }`}
                                    >
                                      <div className="flex items-start gap-2 flex-1 min-w-0">
                                        <span className="text-[var(--kairo-muted)] text-[11px] mt-0.5 shrink-0">
                                          {idx + 1}.
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <span
                                            className={`break-words ${isMastered
                                                ? 'line-through text-[var(--kairo-muted)]'
                                                : 'text-[var(--kairo-fg)] font-medium'
                                              }`}
                                          >
                                            {item.topic}
                                          </span>
                                          {isMastered && (
                                            <span className="ml-2 text-[10px] font-semibold bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1.5 py-0.5 rounded-[2px]">
                                              MASTERED
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1.5 flex-wrap shrink-0 self-end sm:self-center">
                                        {/* Scheduled Date Control */}
                                        <input
                                          type="date"
                                          value={schedVal}
                                          disabled={savingScheduleIds.has(item.id)}
                                          aria-busy={savingScheduleIds.has(item.id)}
                                          onChange={(e) =>
                                            handleSetScheduledDate(item, e.target.value)
                                          }
                                          aria-label={`Scheduled date for ${item.topic}`}
                                          title="Schedule study date"
                                          className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] text-[var(--kairo-fg)] text-[10px] px-1.5 py-0.5 rounded-[2px] h-6 outline-none"
                                        />

                                        {/* Learned Toggle */}
                                        <button
                                          type="button"
                                          onClick={() => handleToggleLearned(item)}
                                          className={`px-2 py-0.5 h-6 border rounded-[var(--kairo-radius)] text-[10px] font-semibold cursor-pointer transition-colors duration-150 ${item.is_learned
                                              ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                                              : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                                            }`}
                                          title={
                                            item.is_learned ? 'Mark unlearned' : 'Mark learned'
                                          }
                                        >
                                          {item.is_learned ? '[✓] LRN' : '[ ] LRN'}
                                        </button>

                                        {/* Revised Toggle */}
                                        <button
                                          type="button"
                                          onClick={() => handleToggleRevised(item)}
                                          className={`px-2 py-0.5 h-6 border rounded-[var(--kairo-radius)] text-[10px] font-semibold cursor-pointer transition-colors duration-150 ${item.is_revised
                                              ? 'bg-[var(--kairo-accent)] text-[var(--kairo-accent-fg)] border-[var(--kairo-border-strong)]'
                                              : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                                            }`}
                                          title={
                                            item.is_revised ? 'Mark unrevised' : 'Mark revised'
                                          }
                                        >
                                          {item.is_revised ? '[✓] REV' : '[ ] REV'}
                                        </button>

                                        {onOpenClassroom && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              sound.playClick();
                                              onOpenClassroom(item);
                                            }}
                                            className="px-2 py-0.5 h-6 border border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)] hover:bg-[var(--kairo-primary)] hover:text-[var(--kairo-primary-fg)] rounded-[var(--kairo-radius)] text-[10px] cursor-pointer"
                                            title="Watch lecture in Classroom"
                                            aria-label={`Open ${item.topic} in Classroom`}
                                          >
                                            Watch
                                          </button>
                                        )}

                                        <button
                                          type="button"
                                          onClick={(e) => handleDeleteTopic(item.id, e)}
                                          className="p-1 text-[var(--kairo-muted)] hover:text-[var(--kairo-danger)] cursor-pointer"
                                          title="Delete topic"
                                          aria-label={`Delete ${item.topic}`}
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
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
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ImportDropModal
        isOpen={Boolean(importDropTarget)}
        onClose={() => setImportDropTarget(null)}
        target={importDropTarget || 'syllabus_csv'}
        onSwitchTarget={(nextTarget) => {
          if (nextTarget === 'syllabus_csv' || nextTarget === 'module_notes_csv') {
            setImportDropTarget(nextTarget);
          }
        }}
        onDownloadSample={
          importDropTarget === 'module_notes_csv'
            ? handleDownloadNotesTemplate
            : handleDownloadTemplate
        }
        onConfirmImport={async ({ text, target }) => {
          if (target === 'module_notes_csv') {
            const result = await importModuleNotesCsvText(text, syllabusItemsRef.current || []);
            if (!result.ok) return result;
            if (!externalModuleNotes) setInternalModuleNotes(result.notes);
            if (result.warnings?.length > 0) {
              setErrorMessage(
                `Imported ${result.upsertedCount} module notes, with warnings: ${result.warnings.join(' ')}`
              );
            } else {
              setFeedbackMessage(
                `Synced ${result.upsertedCount} module PDF note${result.upsertedCount === 1 ? '' : 's'} to Supabase.`
              );
              setTimeout(() => setFeedbackMessage(''), 6000);
            }
            return { ok: true };
          }

          const current = syllabusItemsRef.current || [];
          const maxOrder = current.reduce(
            (max, item) =>
              typeof item.sort_order === 'number' && Number.isFinite(item.sort_order)
                ? Math.max(max, item.sort_order)
                : max,
            0
          );
          const result = await importCurriculumCsvText(text, {
            tableName: 'syllabus',
            localStorageKey: LOCAL_STORAGE_KEY,
            eventName: 'retrocal_syllabus_updated',
            startingOrder: Math.max(maxOrder + 1, current.length + 1),
          });
          if (!result.ok) return result;
          const nextRows = result.syncedFromCloud ? result.rows : [...current, ...result.rows];
          updateLocalAndState(nextRows);
          setFeedbackMessage(
            `Synced ${result.insertedCount} syllabus topics across ${result.subjectCount} subjects to Supabase.`
          );
          setTimeout(() => setFeedbackMessage(''), 6000);
          return { ok: true };
        }}
      />

      <ConfirmDestructiveModal
        isOpen={isWipeConfirmOpen}
        onClose={() => setIsWipeConfirmOpen(false)}
        title="WIPE SYLLABUS"
        description="Permanently delete every academic topic in your Syllabus checklist? Download a backup first if needed."
        backupCategories={['syllabus', 'moduleNotes']}
        supabaseClient={supabase}
        authUserId={authUser?.id || 'anon'}
        localStateSnapshot={{ syllabus: syllabusItems, moduleNotes }}
        confirmButtonLabel="Wipe Syllabus"
        onConfirmDelete={executeWipeSyllabus}
      />
    </RetroWindow>
  );

  if (embedded) {
    return content;
  }

  return (
    <div
      className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-2 sm:p-4 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col">{content}</div>
    </div>
  );
}
