import Groq from 'groq-sdk';
import { GoogleGenAI, Type } from '@google/genai';
import { enforceUserRateAndQuota, verifyAuthenticatedRequest } from './_authGuard.js';

function buildSystemPrompt(contextString) {
  const todayStr = new Date().toISOString().split('T')[0];
  return [
    'You are a concise, retro-styled AI study coach and task manager inside RetroCal.',
    `Today's date is ${todayStr}.`,
    'Use the provided context (upcoming 7-day tasks, per-subject syllabus progress, and next upcoming unlearned topics with scheduled dates and YouTube links) to answer accurately.',
    'Rules:',
    '- Keep responses short, direct, and actionable.',
    '- Report exact syllabus learned/revised counts when asked about progress.',
    '- When asked for a lecture or video for a topic, share the exact clickable https://youtu.be/... link from the context if available, or state that it has not been fetched yet.',
    '- When the user asks to create or add a task/reminder, call the create_task function.',
    '- When the user asks to schedule or move a syllabus topic to a date, call the schedule_topic function.',
    '',
    '[USER STUDY CONTEXT]:',
    contextString || 'NO CONTEXT AVAILABLE',
  ].join('\n');
}

const GROQ_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: 'Create a new study or productivity task for the user.',
      parameters: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'The title or description of the task',
          },
          date: {
            type: 'string',
            description: 'The date for the task in YYYY-MM-DD format',
          },
          time: {
            type: 'string',
            description: 'The time for the task in HH:MM format',
          },
          priority: {
            type: 'string',
            enum: ['HIGH', 'MEDIUM', 'LOW'],
            description: 'The priority level of the task: HIGH, MEDIUM, or LOW',
          },
          tag: {
            type: 'string',
            description: 'A category tag for the task (e.g., #WORK, #STUDY, #EXAM)',
          },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_topic',
      description: 'Assign or update the scheduled study date for a syllabus topic.',
      parameters: {
        type: 'object',
        properties: {
          subject: {
            type: 'string',
            description: 'The syllabus subject name (e.g., COMPUTER ARCHITECTURE)',
          },
          topic: {
            type: 'string',
            description: 'The exact or closest topic name from the syllabus',
          },
          scheduled_date: {
            type: 'string',
            description: 'The target date in YYYY-MM-DD format',
          },
        },
        required: ['subject', 'topic', 'scheduled_date'],
      },
    },
  },
];

const GEMINI_FUNCTION_DECLARATIONS = [
  {
    name: 'create_task',
    description: 'Create a new study or productivity task for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'The title or description of the task',
        },
        date: {
          type: Type.STRING,
          description: 'The date for the task in YYYY-MM-DD format',
        },
        time: {
          type: Type.STRING,
          description: 'The time for the task in HH:MM format',
        },
        priority: {
          type: Type.STRING,
          description: 'The priority level: HIGH, MEDIUM, or LOW',
        },
        tag: {
          type: Type.STRING,
          description: 'Category tag (e.g., #WORK, #STUDY, #EXAM)',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'schedule_topic',
    description: 'Assign or update the scheduled study date for a syllabus topic.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        subject: {
          type: Type.STRING,
          description: 'The syllabus subject name (e.g., COMPUTER ARCHITECTURE)',
        },
        topic: {
          type: Type.STRING,
          description: 'The exact or closest topic name from the syllabus',
        },
        scheduled_date: {
          type: Type.STRING,
          description: 'The target date in YYYY-MM-DD format',
        },
      },
      required: ['subject', 'topic', 'scheduled_date'],
    },
  },
];

async function callGemini({ turns, systemPrompt }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const ai = new GoogleGenAI({ apiKey });

  // Gemini contents must use 'user' and 'model' roles and start with 'user'
  const contents = [];
  for (const turn of turns) {
    const role = turn.role === 'assistant' ? 'model' : 'user';
    if (contents.length === 0 && role !== 'user') continue;
    contents.push({
      role,
      parts: [{ text: turn.content }],
    });
  }

  if (contents.length === 0) {
    throw new Error('No valid user prompt provided');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents,
    config: {
      systemInstruction: systemPrompt,
      tools: [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }],
    },
  });

  const fnCalls = response?.functionCalls;
  if (Array.isArray(fnCalls) && fnCalls.length > 0) {
    const call = fnCalls[0];
    if (call?.name === 'create_task' || call?.name === 'schedule_topic') {
      return {
        type: 'action',
        action: call.name,
        payload: call.args || {},
      };
    }
  }

  return {
    type: 'message',
    text: response?.text || 'NO RESPONSE RECEIVED FROM GEMINI CORE.',
  };
}

async function callGroq({ turns, systemPrompt }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }

  const groq = new Groq({ apiKey });
  const groqMessages = [
    { role: 'system', content: systemPrompt },
    ...turns.map((t) => ({
      role: t.role === 'assistant' ? 'assistant' : 'user',
      content: t.content,
    })),
  ];

  let completion;
  try {
    completion = await groq.chat.completions.create({
      messages: groqMessages,
      model: 'llama-3.3-70b-versatile',
      tools: GROQ_TOOLS,
      tool_choice: 'auto',
    });
  } catch (modelError) {
    if (
      modelError?.status === 404 ||
      modelError?.code === 'model_not_found' ||
      modelError?.message?.includes('model_not_found')
    ) {
      completion = await groq.chat.completions.create({
        messages: groqMessages,
        model: 'openai/gpt-oss-120b',
        tools: GROQ_TOOLS,
        tool_choice: 'auto',
      });
    } else {
      throw modelError;
    }
  }

  const choiceMessage = completion?.choices?.[0]?.message;

  if (Array.isArray(choiceMessage?.tool_calls) && choiceMessage.tool_calls.length > 0) {
    const toolCall = choiceMessage.tool_calls[0];
    const fnName = toolCall?.function?.name;
    if (fnName === 'create_task' || fnName === 'schedule_topic') {
      let parsedArgs = {};
      try {
        parsedArgs =
          typeof toolCall.function.arguments === 'string'
            ? JSON.parse(toolCall.function.arguments)
            : toolCall.function.arguments || {};
      } catch {
        parsedArgs = {};
      }
      return {
        type: 'action',
        action: fnName,
        payload: parsedArgs,
      };
    }
  }

  return {
    type: 'message',
    text: choiceMessage?.content || 'NO RESPONSE RECEIVED FROM GROQ CORE.',
  };
}

export default async function handler(req, res, deps = {}) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const auth = await verifyAuthenticatedRequest(req, deps);
  if (!auth.ok) {
    return res.status(auth.status || 401).json({ error: auth.error, code: 'AUTH_REQUIRED' });
  }

  const env = deps.env || process.env;
  const quota = enforceUserRateAndQuota({
    userId: auth.user.id,
    bucket: 'legacy_chat',
    rpmLimit: Number(env.CHAT_USER_RPM_LIMIT) || 15,
    dailyLimit: Number(env.CHAT_USER_DAILY_LIMIT) || 120,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON request payload' });
      }
    }

    const { messages, userMessage, contextData, preferredProvider } = body || {};

    // Normalize up to last 6 conversation turns (preserving backward compatibility with userMessage)
    let rawTurns = Array.isArray(messages) ? messages : [];
    if (rawTurns.length === 0 && typeof userMessage === 'string' && userMessage.trim()) {
      rawTurns = [{ role: 'user', content: userMessage.trim() }];
    }

    const normalizedTurns = rawTurns
      .map((m) => ({
        role: m?.role === 'assistant' || m?.role === 'model' ? 'assistant' : 'user',
        content:
          typeof m?.content === 'string'
            ? m.content.trim().slice(0, 4000)
            : typeof m?.text === 'string'
              ? m.text.trim().slice(0, 4000)
              : '',
      }))
      .filter((m) => m.content.length > 0)
      .slice(-6);

    if (normalizedTurns.length === 0) {
      return res.status(400).json({ error: 'Missing conversation messages' });
    }

    const rawContext =
      typeof contextData === 'string'
        ? contextData
        : contextData?.compressedPayload || JSON.stringify(contextData || 'NO CONTEXT AVAILABLE');
    const contextString = String(rawContext || '').slice(0, 3200);

    const systemPrompt = buildSystemPrompt(contextString);

    const primaryProvider = preferredProvider === 'groq' ? 'groq' : 'gemini';
    const backupProvider = primaryProvider === 'gemini' ? 'groq' : 'gemini';

    const invokeProvider = (providerName) =>
      providerName === 'gemini'
        ? callGemini({ turns: normalizedTurns, systemPrompt })
        : callGroq({ turns: normalizedTurns, systemPrompt });

    try {
      const result = await invokeProvider(primaryProvider);
      return res.status(200).json({
        ...result,
        usedProvider: primaryProvider,
        fallbackTriggered: false,
      });
    } catch (primaryErr) {
      console.warn(
        `Primary AI provider (${primaryProvider}) failed, retrying on ${backupProvider}:`,
        primaryErr?.message || primaryErr
      );

      try {
        const fallbackResult = await invokeProvider(backupProvider);
        return res.status(200).json({
          ...fallbackResult,
          usedProvider: backupProvider,
          fallbackTriggered: true,
        });
      } catch (backupErr) {
        console.error(
          `Both AI providers failed (${primaryProvider} -> ${backupProvider}):`,
          backupErr?.message || backupErr
        );
        return res.status(502).json({
          error:
            'Both Gemini and Groq AI engines are temporarily unavailable. Please verify your API keys or try again in a moment.',
        });
      }
    }
  } catch (err) {
    console.error('AI chat handler error:', err?.message || err);
    return res.status(500).json({
      error: 'Unable to process AI request right now. Please try again.',
    });
  }
}
