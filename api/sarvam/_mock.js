/**
 * Deterministic Mock Development Generator for Sarvam Skill Coach (0 credits).
 * Outputs OpenAI/Sarvam-shaped completions that traverse the exact same normalization,
 * schema validation, and UI confirmation pathways as live Sarvam 105B responses.
 */

export function generateMockSarvamCompletion({
  turns = [],
  profile = {},
  contextData = '',
  simulateState = '',
  timezone = 'Asia/Kolkata',
}) {
  const sim = String(simulateState || '').trim().toLowerCase();
  if (sim === 'timeout') {
    throw Object.assign(new Error('[MOCK] Simulated Sarvam API timeout after 22s.'), {
      status: 504,
      code: 'mock_timeout',
    });
  }
  if (sim === 'auth_error') {
    throw Object.assign(new Error('[MOCK] Authentication required to access Skill Coach.'), {
      status: 401,
      code: 'mock_auth_error',
    });
  }
  if (sim === 'rate_limit') {
    throw Object.assign(new Error('[MOCK] Rate limit exceeded (429). Retry shortly.'), {
      status: 429,
      code: 'mock_rate_limit',
    });
  }
  if (sim === 'insufficient_credits') {
    throw Object.assign(
      new Error('[MOCK] Protected reserve threshold reached (402). Live call blocked.'),
      { status: 402, code: 'mock_insufficient_credits' }
    );
  }

  const lastUserText = String(turns[turns.length - 1]?.content || '').trim();
  const lower = lastUserText.toLowerCase();
  const lang = String(profile?.language || 'en').toLowerCase();
  const subject = profile?.subject || 'Core Programming';
  const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: timezone });
  const tomorrowIso = new Date(Date.now() + 86400_000).toLocaleDateString('en-CA', {
    timeZone: timezone,
  });

  // 1. Task creation proposal test case
  if (/\b(task|remind|create|todo|to-do|practice session)\b/i.test(lower)) {
    const hasExplicitDate = /\b(today|tomorrow|\d{4}-\d{2}-\d{2})\b/i.test(lower);
    const resolvedDate = /\btoday\b/i.test(lower)
      ? todayIso
      : /\btomorrow\b/i.test(lower)
        ? tomorrowIso
        : '';
    const timeMatch = lower.match(/\b(\d{1,2})\s*(am|pm)\b/i);
    let resolvedTime = '';
    if (timeMatch) {
      let h = Number(timeMatch[1]);
      if (timeMatch[2].toLowerCase() === 'pm' && h < 12) h += 12;
      if (timeMatch[2].toLowerCase() === 'am' && h === 12) h = 0;
      resolvedTime = `${String(h).padStart(2, '0')}:00`;
    }

    return {
      id: `mock-${Date.now()}`,
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content: hasExplicitDate
              ? `[MOCK MODE · 0 CREDITS] I prepared a study task proposal for **${subject}**. Review the details below and click **Confirm** to save it to Task Desk & Calendar.`
              : `[MOCK MODE · 0 CREDITS] I drafted a task for **${subject}**, leaving the date unspecified since none was given. Pick a date below before confirming.`,
            tool_calls: [
              {
                id: 'call_mock_task_1',
                type: 'function',
                function: {
                  name: 'propose_task',
                  arguments: JSON.stringify({
                    title: `${subject}: Focused Practice Session`,
                    ...(resolvedDate ? { date: resolvedDate } : {}),
                    ...(resolvedTime ? { time: resolvedTime } : {}),
                    priority: 'HIGH',
                    tag: '#STUDY',
                    notes: `Generated from prompt: "${lastUserText.slice(0, 80)}"`,
                  }),
                },
              },
            ],
          },
        },
      ],
    };
  }

  // 2. Topic scheduling proposal test case
  if (/\b(schedule|reschedule|move|plan topic|book lecture)\b/i.test(lower)) {
    return {
      id: `mock-${Date.now()}`,
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content: `[MOCK MODE · 0 CREDITS] Here is a proposed study session update for your **${subject}** syllabus/classroom schedule. Confirm when ready.`,
            tool_calls: [
              {
                id: 'call_mock_sched_1',
                type: 'function',
                function: {
                  name: 'propose_schedule_topic',
                  arguments: JSON.stringify({
                    subject: subject.toUpperCase(),
                    topic: profile?.objective || 'Next Unlearned Topic',
                    scheduled_date: tomorrowIso,
                  }),
                },
              },
            ],
          },
        },
      ],
    };
  }

  // 3. Practice question / quiz
  if (/\b(quiz|practice|question|test me)\b/i.test(lower)) {
    return {
      id: `mock-${Date.now()}`,
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content:
              lang === 'ml'
                ? `[MOCK MODE · 0 CREDITS]\n\n### ചെറിയ പരിശീലന ചോദ്യം (${subject})\nഒരു microcontroller-ൽ hardware register-ലെ ഒരു specific bit മാറ്റാൻ (without changing other bits) നിങ്ങൾ ഏത് C bitwise operator ഉപയോഗിക്കും?\n\n1. \`&\` (AND)\n2. \`|\` (OR)\n3. \`+\`\n\nനിങ്ങളുടെ ഉത്തരം പറയൂ, ഞാൻ വിശദീകരിക്കാം!`
                : `[MOCK MODE · 0 CREDITS]\n\n### Quick Practice Check (${subject})\nSuppose you want to set bit 3 of an 8-bit control register \`PORTB\` without altering the other 7 bits.\n\n1. Why is \`PORTB = (1 << 3);\` risky?\n2. Which operator pattern safely preserves existing bits?\n\nReply with your reasoning and KAI will review it!`,
          },
        },
      ],
    };
  }

  // 4. Malayalam or Manglish tutoring
  if (lang === 'ml' || lang === 'manglish' || /[\u0D00-\u0D7F]|malayalam|manglish/i.test(lower)) {
    return {
      id: `mock-${Date.now()}`,
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content:
              lang === 'ml'
                ? `[MOCK MODE · 0 CREDITS]\n\nനമസ്കാരം! ഞാൻ **KAI (KAI-01)** ആണ്.\n\n**${subject}** ലളിതമായി മനസ്സിലാക്കാം:\n- ഒരു വലിയ ആശയം ചെറിയ ഘട്ടങ്ങളായി തിരിക്കുക.\n- ആദ്യം അടിസ്ഥാന ആശയം ("Why") മനസ്സിലാക്കിയ ശേഷം ചെറിയ ഉദാഹരണം ചെയ്തു നോക്കുക.\n\nനിങ്ങൾക്ക് **ലളിതമായ ഉദാഹരണം** വേണോ, അതോ ഒരു **ചെറിയ ചോദ്യം** ചോദിക്കട്ടെ?`
                : `[MOCK MODE · 0 CREDITS]\n\nHi! Njan **KAI (KAI-01)** aanu — ningalude Skill Coach.\n\n**${subject}** study cheyyumpol step-by-step aayi povaam:\n- First core intuition manasilakkuka (real-world analogy).\n- Pinne oru small example solve cheyth check cheyyaam.\n\nExplain simpler venno, allengil oru practice question tharatte?`,
          },
        },
      ],
    };
  }

  // 4b. Document-aware grounded Q&A when an uploaded document excerpt is present
  const docMatch = String(contextData || '').match(/\[DOC · ([^·\]]+) · Page (\d+)[^\]]*\]:\n([\s\S]{1,220})/);
  if (docMatch && !/\b(task|schedule|remind|quiz|practice)\b/i.test(lower)) {
    const [, docName, pageNum, snippet] = docMatch;
    return {
      id: `mock-${Date.now()}`,
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content: `[MOCK MODE · 0 CREDITS]\n\nBased on **${docName} (Page ${pageNum})**:\n> ${snippet.split('\n').slice(0, 2).join(' ')}\n\nKAI can break any of these syllabus topics into intuitive analogies, examples, or a short practice check—just ask!`,
          },
        },
      ],
    };
  }

  // 5. Simpler / Example explanation or standard progressive English coaching
  const wantsSimple = /\b(simple|simply|simpler|eli5|easy|analogy|example)\b/i.test(lower);
  return {
    id: `mock-${Date.now()}`,
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    choices: [
      {
        message: {
          content: wantsSimple
            ? `[MOCK MODE · 0 CREDITS]\n\n### Simple Analogy (${subject})\nThink of memory like labeled hostel lockers:\n- **Value:** What is stored inside the locker.\n- **Pointer:** A sticky note holding the **locker number** instead of the item itself.\n\nWant a 2-minute practice question or should we schedule a study task for ${todayIso}?`
            : `[MOCK MODE · 0 CREDITS]\n\nHello! I'm **KAI**, your Skill Coach for **${subject}** (${profile?.level || 'beginner'} level).\n\n1. **Core Idea:** Break "${lastUserText.slice(0, 60)}" into inputs, state change, and observable output.\n2. **Next Step:** Ask for a **simpler analogy**, an **example**, a **practice question**, or tell me to **create a study task**.`,
        },
      },
    ],
  };
}

export function generateMockQuizCompletion({
  profile = {},
  topic = '',
  weakConcepts = [],
  contextData = '',
} = {}) {
  const lang = String(profile?.language || 'en').toLowerCase();
  const subject = profile?.subject || 'Embedded Systems & C';
  const focusTopic = topic || weakConcepts[0] || 'Bitwise Operations & Memory Addressing';
  const pageMatch = String(contextData || '').match(/Page (\d+)/i);
  const sourcePage = pageMatch ? Number(pageMatch[1]) : null;

  const isMl = lang === 'ml';
  const isMix = lang === 'manglish';

  const questions = [
    {
      id: 'mq_1',
      type: 'mcq',
      conceptTag: focusTopic,
      prompt: isMl
        ? `${focusTopic}-ൽ existing bits മാറ്റാതെ bit 3 മാത്രം SET ചെയ്യാൻ ഏത് C operator ഉപയോഗിക്കുന്നു?`
        : isMix
          ? `${focusTopic}-ൽ other bits clear aakkathe oru single bit set cheyyaan ethu operator aanu safe?`
          : `In ${focusTopic}, which bitwise expression safely sets bit 3 of PORTB without altering other bits?`,
      options: [
        'PORTB |= (1 << 3);',
        'PORTB &= (1 << 3);',
        'PORTB = (1 << 3);',
        'PORTB ^= 0x00;',
      ],
      correctIndex: 0,
      explanation: isMl
        ? 'OR operator (`|=`) bit 3 മാത്രം 1 ആക്കുകയും ബാക്കി bits അതേപടി നിലനിർത്തുകയും ചെയ്യുന്നു.'
        : 'Bitwise OR (`|=`) sets only bit 3 to 1 while leaving all other register bits intact.',
    },
    {
      id: 'mq_2',
      type: 'mcq',
      conceptTag: 'Interrupt Latency & ISR Safety',
      prompt: isMl
        ? 'ഒരു Interrupt Service Routine (ISR)-നും main loop-നും ഇടയിൽ share ചെയ്യുന്ന variable-ന് ഏത് keyword നിർബന്ധമാണ്?'
        : 'Which C qualifier prevents the compiler from caching a shared ISR flag in a CPU register?',
      options: ['static', 'volatile', 'register', 'extern'],
      correctIndex: 1,
      explanation:
        '`volatile` informs the compiler that the variable may change asynchronously inside hardware or an ISR.',
    },
    {
      id: 'mq_3',
      type: 'short_answer',
      conceptTag: 'Practical Debugging',
      prompt: isMl
        ? 'ഒരു pointer-ഉം ordinary variable-ഉം തമ്മിലുള്ള പ്രധാന വ്യത്യാസം ഒരു വാക്യത്തിൽ എഴുതൂ.'
        : 'In one short sentence, explain why forgetting `&` or passing a value instead of an address fails to swap two variables in C.',
      expectedKeywords: ['address', 'copy', 'pointer', 'memory', 'value'],
      sampleAnswer:
        'Passing by value copies the data instead of its memory address, so changes inside the function do not update the caller variable.',
      explanation:
        'A function needs the memory address (pointer) to modify the caller variable directly rather than a local copy.',
    },
  ];

  return {
    id: `mock-quiz-${Date.now()}`,
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    choices: [
      {
        message: {
          content: JSON.stringify({
            title: `${focusTopic} Practice Check`,
            subject,
            topic: focusTopic,
            sourcePage,
            questions,
          }),
        },
      },
    ],
  };
}

export function generateMockQuizEvaluationFeedback({
  deterministicResult,
  profile = {},
} = {}) {
  const lang = String(profile?.language || 'en').toLowerCase();
  const pct = deterministicResult?.scorePct ?? 0;
  const weak = deterministicResult?.weakConcepts || [];

  if (lang === 'ml') {
    return weak.length > 0
      ? `[MOCK MODE · 0 CREDITS] നല്ല ശ്രമം! സ്കോർ: ${pct}%. **${weak.join(', ')}** എന്നീ ആശയങ്ങളിൽ അല്പം കൂടി ശ്രദ്ധിക്കാം. താഴെയുള്ള Revision button വഴി ഒരു study session plan ചെയ്യൂ.`
      : `[MOCK MODE · 0 CREDITS] മികച്ച പ്രകടനം (${pct}%)! അടിസ്ഥാന ആശയങ്ങൾ വ്യക്തമായി മനസ്സിലാക്കിയിട്ടുണ്ട്.`;
  }
  if (lang === 'manglish') {
    return weak.length > 0
      ? `[MOCK MODE · 0 CREDITS] Nalla attempt! Score: ${pct}%. **${weak.join(', ')}** kooduthal revise cheythal strong aavum—next oru quick revision task confirm cheyyaam.`
      : `[MOCK MODE · 0 CREDITS] Super performance (${pct}%)! Concepts ellam solid aanu.`;
  }
  return weak.length > 0
    ? `[MOCK MODE · 0 CREDITS] Solid effort (${pct}%). You handled the core concepts well, and **${weak.join(', ')}** stood out for quick review. Review the explanations below or schedule a targeted revision task!`
    : `[MOCK MODE · 0 CREDITS] Excellent work (${pct}%)! All tested concepts look solid—consider marking the topic Revised in Classroom.`;
}

export function generateMockLearningPlanCompletion({
  profile = {},
  goalPrompt = '',
  planConfig = {},
  weakConcepts = [],
  contextData = '',
} = {}) {
  const lang = String(profile?.language || 'en').toLowerCase();
  const promptText = String(goalPrompt || profile?.objective || '').trim();
  const cleanGoal = promptText || `${profile?.subject || 'Embedded Systems'} Structured Study Plan`;
  const dailyMinutes = Math.max(15, Math.min(180, Number(planConfig?.dailyMinutes || profile?.dailyMinutes) || 45));
  const weakList = (Array.isArray(weakConcepts) ? weakConcepts : []).filter(Boolean).slice(0, 3);
  const weakPrimary = weakList[0] || '';
  const slotDur = Math.min(60, dailyMinutes);
  const hasDocRef = /\[DOC\s*·/i.test(String(contextData || ''));

  const isMl = lang === 'ml';
  const isMix = lang === 'manglish';

  const isQuizFix = /weak|quiz|score|last/i.test(promptText);
  const isMicro = /microcontroller|stm32|embedded|gpio|timer|uart/i.test(promptText + ' ' + (profile?.subject || ''));

  const milestones = [];

  if (weakPrimary) {
    milestones.push({
      title: isMl
        ? `ദുർബല ആശയം ശക്തിപ്പെടുത്തൽ: ${weakPrimary}`
        : `Targeted Repair & Drill: ${weakPrimary}`,
      activityType: 'Revise',
      durationMinutes: Math.min(slotDur, 45),
      prerequisites: [],
      expectedOutcome: `Resolve recent quiz gap in ${weakPrimary} before advancing.`,
      weaknessRef: weakPrimary,
      topicHint: weakPrimary,
      rationaleNote: 'Extra revision time allocated due to missed quiz evidence.',
    });
  }

  if (isQuizFix && weakList.length > 1) {
    for (const w of weakList.slice(1)) {
      milestones.push({
        title: `Guided Practice: ${w}`,
        activityType: 'Practise',
        durationMinutes: Math.min(slotDur, 40),
        prerequisites: weakPrimary ? [weakPrimary] : [],
        expectedOutcome: `Achieve >=80% accuracy on ${w} problems.`,
        weaknessRef: w,
        topicHint: w,
        rationaleNote: 'Prioritized from evidence-backed weak concept list.',
      });
    }
  }

  if (isMicro) {
    milestones.push(
      {
        title: isMl ? 'Binary, Bitwise & Register Masks അടിസ്ഥാനം' : 'Bitwise Operators & Register Masking',
        activityType: 'Learn',
        durationMinutes: slotDur,
        prerequisites: [],
        expectedOutcome: 'Confidently set, clear, and toggle hardware bits safely.',
        weaknessRef: weakPrimary || null,
        topicHint: 'Bitwise Operations',
      },
      {
        title: 'Pointer Arithmetic & Volatile Hardware Flags',
        activityType: 'Practise',
        durationMinutes: slotDur,
        prerequisites: ['Bitwise Operators & Register Masking'],
        expectedOutcome: 'Read/write memory-mapped registers cleanly in C.',
        weaknessRef: null,
        topicHint: 'GPIO Registers',
      },
      {
        title: 'Timers, Interrupts & ISR Latency Drills',
        activityType: 'Learn',
        durationMinutes: slotDur,
        prerequisites: ['Pointer Arithmetic & Volatile Hardware Flags'],
        expectedOutcome: 'Configure hardware timer interrupts without blocking loops.',
        weaknessRef: null,
        topicHint: 'Interrupts',
      },
      {
        title: isMix ? 'Mid-Plan Diagnostic Quiz & Weak Check' : 'Diagnostic Check & Concept Recall Quiz',
        activityType: 'Quiz',
        durationMinutes: Math.min(slotDur, 30),
        prerequisites: ['Timers, Interrupts & ISR Latency Drills'],
        expectedOutcome: 'Identify any remaining timing or pointer edge cases.',
        weaknessRef: null,
        topicHint: '',
      },
      {
        title: 'Mini UART / GPIO Hands-on Firmware Build',
        activityType: 'Project',
        durationMinutes: Math.min(dailyMinutes, 60),
        prerequisites: ['Diagnostic Check & Concept Recall Quiz'],
        expectedOutcome: 'Combine registers, interrupts, and serial debugging in one exercise.',
        weaknessRef: null,
        topicHint: '',
      }
    );
  } else {
    milestones.push(
      {
        title: isMl ? 'അടിസ്ഥാന ആശയങ്ങളുടെ വ്യക്തത' : `Core Foundations: ${cleanGoal.slice(0, 48)}`,
        activityType: 'Learn',
        durationMinutes: slotDur,
        prerequisites: [],
        expectedOutcome: 'Grasp core vocabulary, mental models, and structure.',
        weaknessRef: weakPrimary || null,
        topicHint: '',
      },
      {
        title: 'Worked Examples & Guided Exercises',
        activityType: 'Practise',
        durationMinutes: slotDur,
        prerequisites: [`Core Foundations: ${cleanGoal.slice(0, 48)}`],
        expectedOutcome: 'Solve standard problem patterns independently.',
        weaknessRef: null,
        topicHint: '',
      },
      {
        title: 'Timed Practice Quiz & Gap Diagnosis',
        activityType: 'Quiz',
        durationMinutes: Math.min(slotDur, 30),
        prerequisites: ['Worked Examples & Guided Exercises'],
        expectedOutcome: 'Pinpoint weak steps via deterministic score check.',
        weaknessRef: null,
        topicHint: '',
      },
      {
        title: 'Final Revision & Readiness Assessment',
        activityType: 'Assessment',
        durationMinutes: Math.min(slotDur, 45),
        prerequisites: ['Timed Practice Quiz & Gap Diagnosis'],
        expectedOutcome: 'Confirm syllabus mastery and long-term retention.',
        weaknessRef: weakPrimary || null,
        topicHint: '',
      }
    );
  }

  return {
    id: `mock-plan-${Date.now()}`,
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    choices: [
      {
        message: {
          content: JSON.stringify({
            title: cleanGoal.slice(0, 72),
            objective: cleanGoal.slice(0, 140),
            rationale: weakPrimary
              ? `[MOCK MODE · 0 CREDITS] Sequences weak concept "${weakPrimary}" first alongside unlearned fundamentals so difficult concepts get extra practice${hasDocRef ? ' (grounded in attached syllabus excerpts)' : ''}.`
              : `[MOCK MODE · 0 CREDITS] Ordered from ${profile?.level || 'beginner'} foundations into hands-on practice, diagnostic quizzes, and revision checkpoints.`,
            focusAreas: weakList.length > 0 ? weakList : [profile?.subject || 'Core Fundamentals', 'Applied Practice'],
            milestones,
          }),
        },
      },
    ],
  };
}
