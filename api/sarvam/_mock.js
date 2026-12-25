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
