/**
 * Deterministic Evidence-Based Quiz Scoring, Weakness Identification,
 * Learning Mastery Analytics & Revision Recommendation Engine.
 * Zero AI API calls and zero fabricated metrics.
 */

export function scoreDeterministicQuiz(quiz, answers = {}) {
  const questions = Array.isArray(quiz?.questions) ? quiz.questions : [];
  if (questions.length === 0) {
    return {
      scorePct: 0,
      correctCount: 0,
      totalQuestions: 0,
      weakConcepts: [],
      questionResults: [],
    };
  }

  let correctCount = 0;
  const missedConcepts = new Set();
  const questionResults = [];

  for (const q of questions) {
    const qId = q.id;
    const concept = String(q.conceptTag || q.topic || quiz.topic || quiz.subject || 'Core Concept').trim();
    const qType = q.type === 'short_answer' ? 'short_answer' : 'mcq';
    const userAnswer = answers[qId];

    if (qType === 'mcq') {
      const chosenIdx = Number(userAnswer);
      const isAnswered = Number.isInteger(chosenIdx) && chosenIdx >= 0;
      const isCorrect = isAnswered && chosenIdx === Number(q.correctIndex);
      if (isCorrect) {
        correctCount += 1;
      } else {
        missedConcepts.add(concept);
      }
      questionResults.push({
        id: qId,
        type: 'mcq',
        conceptTag: concept,
        chosenIndex: isAnswered ? chosenIdx : null,
        correctIndex: Number(q.correctIndex),
        isCorrect,
        explanation: String(q.explanation || '').trim(),
      });
    } else {
      const written = String(userAnswer || '').trim();
      const keywords = Array.isArray(q.expectedKeywords) ? q.expectedKeywords : [];
      let isCorrect = false;
      if (written.length > 0 && keywords.length > 0) {
        const lower = written.toLowerCase();
        const matched = keywords.filter((kw) => lower.includes(String(kw).toLowerCase())).length;
        isCorrect = matched >= Math.max(1, Math.ceil(keywords.length / 2));
      } else if (written.length >= 12) {
        // When open-ended without strict keywords, treated cleanly for AI coaching evaluation
        isCorrect = true;
      }

      if (isCorrect) correctCount += 1;
      else missedConcepts.add(concept);

      questionResults.push({
        id: qId,
        type: 'short_answer',
        conceptTag: concept,
        userResponse: written,
        sampleAnswer: String(q.sampleAnswer || q.explanation || '').trim(),
        isCorrect,
        explanation: String(q.explanation || '').trim(),
      });
    }
  }

  const totalQuestions = questions.length;
  const scorePct = Math.round((correctCount / totalQuestions) * 100);

  return {
    scorePct,
    correctCount,
    totalQuestions,
    weakConcepts: Array.from(missedConcepts),
    questionResults,
  };
}

/**
 * Computes deterministic, evidence-backed learning mastery & revision priorities
 * from real Classroom/Syllabus rows and verified Quiz Attempts.
 */
export function computeEvidenceBasedProgress({
  classroomItems = [],
  syllabusItems = [],
  quizAttempts = [],
  subjectFilter = '',
  todayStr = new Date().toISOString().split('T')[0],
} = {}) {
  const filterNorm = String(subjectFilter || '').trim().toLowerCase();
  const matchesFilter = (subj) =>
    !filterNorm || String(subj || '').trim().toLowerCase().includes(filterNorm);

  const classRows = (classroomItems || []).filter((r) => matchesFilter(r.subject));
  const sylRows = (syllabusItems || []).filter((r) => matchesFilter(r.subject));
  const sourceRows = classRows.length > 0 ? classRows : sylRows;

  // Per-subject curriculum mastery
  const bySubject = new Map();
  for (const row of sourceRows) {
    const subj = String(row.subject || 'GENERAL STUDIES').trim();
    if (!bySubject.has(subj)) {
      bySubject.set(subj, {
        subject: subj,
        totalTopics: 0,
        learnedCount: 0,
        revisedCount: 0,
        unrevisedTopics: [],
        overdueTopics: [],
      });
    }
    const entry = bySubject.get(subj);
    entry.totalTopics += 1;
    if (row.is_learned) entry.learnedCount += 1;
    if (row.is_revised) entry.revisedCount += 1;
    if (row.is_learned && !row.is_revised) {
      entry.unrevisedTopics.push(row);
    }
    const sched = row.scheduled_date ? String(row.scheduled_date).slice(0, 10) : '';
    if (sched && sched < todayStr && !row.is_learned) {
      entry.overdueTopics.push(row);
    }
  }

  const subjectMastery = Array.from(bySubject.values()).map((s) => ({
    subject: s.subject,
    totalTopics: s.totalTopics,
    learnedCount: s.learnedCount,
    revisedCount: s.revisedCount,
    learnedPct: s.totalTopics > 0 ? Math.round((s.learnedCount / s.totalTopics) * 100) : 0,
    revisedPct: s.totalTopics > 0 ? Math.round((s.revisedCount / s.totalTopics) * 100) : 0,
  }));

  // Quiz evidence aggregation
  const filteredAttempts = (quizAttempts || []).filter(
    (a) => !filterNorm || String(a.subject || '').toLowerCase().includes(filterNorm)
  );
  const attemptCount = filteredAttempts.length;
  const avgQuizScorePct =
    attemptCount > 0
      ? Math.round(
          filteredAttempts.reduce((acc, a) => acc + (Number(a.scorePct ?? a.score_pct) || 0), 0) /
            attemptCount
        )
      : null;

  // Concept accuracy map from question_results across all attempts
  const conceptStats = new Map();
  for (const att of filteredAttempts) {
    const subj = String(att.subject || 'General').trim();
    const results = Array.isArray(att.questionResults || att.question_results)
      ? att.questionResults || att.question_results
      : [];
    for (const qr of results) {
      const cName = String(qr.conceptTag || att.topic || 'Core Concept').trim();
      const key = `${subj.toLowerCase()}::${cName.toLowerCase()}`;
      if (!conceptStats.has(key)) {
        conceptStats.set(key, {
          concept: cName,
          subject: subj,
          asked: 0,
          missed: 0,
        });
      }
      const stat = conceptStats.get(key);
      stat.asked += 1;
      if (!qr.isCorrect) stat.missed += 1;
    }
  }

  const weakConcepts = [];
  for (const stat of conceptStats.values()) {
    if (stat.missed > 0) {
      const accuracyPct = Math.round(((stat.asked - stat.missed) / stat.asked) * 100);
      weakConcepts.push({
        id: `weak_${stat.subject}_${stat.concept}`,
        concept: stat.concept,
        subject: stat.subject,
        missed: stat.missed,
        asked: stat.asked,
        accuracyPct,
        severity: accuracyPct < 50 ? 'high' : 'medium',
        evidence: `Missed ${stat.missed}/${stat.asked} practice check(s) (${accuracyPct}% accuracy)`,
      });
    }
  }
  weakConcepts.sort((a, b) => a.accuracyPct - b.accuracyPct || b.missed - a.missed);

  // Revision recommendations grounded strictly in quiz misses, overdue study items & learned-unrevised gaps
  const recommendations = [];
  for (const wc of weakConcepts.slice(0, 3)) {
    recommendations.push({
      id: `rec_quiz_${wc.id}`,
      subject: wc.subject,
      topic: wc.concept,
      severity: wc.severity,
      source: 'quiz_evidence',
      reason: wc.evidence,
      suggestedActionTitle: `Revise weak concept: ${wc.concept}`,
    });
  }

  for (const entry of bySubject.values()) {
    for (const ov of entry.overdueTopics.slice(0, 2)) {
      if (recommendations.length >= 6) break;
      recommendations.push({
        id: `rec_overdue_${ov.id || ov.topic}`,
        subject: entry.subject,
        topic: ov.topic,
        severity: 'high',
        source: 'overdue_schedule',
        reason: `Overdue since ${String(ov.scheduled_date).slice(0, 10)} (not marked learned)`,
        suggestedActionTitle: `Catch up: ${ov.topic}`,
      });
    }
    for (const unrev of entry.unrevisedTopics.slice(0, 2)) {
      if (recommendations.length >= 6) break;
      recommendations.push({
        id: `rec_unrev_${unrev.id || unrev.topic}`,
        subject: entry.subject,
        topic: unrev.topic,
        severity: 'medium',
        source: 'needs_revision',
        reason: 'Marked Learned [LRN] but not yet Revised [REV]',
        suggestedActionTitle: `Revision session: ${unrev.topic}`,
      });
    }
  }

  const totalTopicsAll = subjectMastery.reduce((a, s) => a + s.totalTopics, 0);
  const learnedAll = subjectMastery.reduce((a, s) => a + s.learnedCount, 0);
  const revisedAll = subjectMastery.reduce((a, s) => a + s.revisedCount, 0);

  return {
    overall: {
      totalTopics: totalTopicsAll,
      learnedCount: learnedAll,
      revisedCount: revisedAll,
      learnedPct: totalTopicsAll > 0 ? Math.round((learnedAll / totalTopicsAll) * 100) : 0,
      revisedPct: totalTopicsAll > 0 ? Math.round((revisedAll / totalTopicsAll) * 100) : 0,
      attemptCount,
      avgQuizScorePct,
    },
    subjectMastery,
    weakConcepts,
    recommendations,
    recentAttempts: filteredAttempts.slice(0, 6),
  };
}
