/**
 * Deterministic Mock Document AI & Curriculum Organization Generator (0 credits).
 * Simulates real asynchronous job polling (`pending -> running -> completed / partially_completed`),
 * multiple modules, duplicates, partial pages, and failure states through shared validators.
 */

export function generateMockDocParsePages({
  filename = 'syllabus.pdf',
  processedPages = 2,
  simulateScenario = 'success',
} = {}) {
  const sim = String(simulateScenario || 'success').trim().toLowerCase();

  if (sim === 'timeout') {
    throw Object.assign(new Error('[MOCK] Document AI request timed out while reading PDF.'), {
      status: 504,
      code: 'mock_timeout',
    });
  }
  if (sim === 'insufficient_credits') {
    throw Object.assign(
      new Error('[MOCK] Insufficient Sarvam credits / protected reserve threshold reached (402).'),
      { status: 402, code: 'mock_insufficient_credits' }
    );
  }

  if (sim === 'partial') {
    return {
      status: 'partially_completed',
      warnings: [
        'Page 2 scan quality was blurry or incomplete; please review extracted topics carefully.',
      ],
      pageTexts: [
        {
          pageNum: 1,
          blockCount: 4,
          partial: false,
          warning: null,
          text:
            '[MOCK MODE · 0 CREDITS]\nCourse Code: EC301 · Embedded Systems\nModule 1: Microcontroller Foundations\n' +
            '1.1 Von Neumann vs Harvard Architecture & Bus Timing\n' +
            '1.2 AVR/ARM GPIO Direction Registers and Pin Multiplexing\n' +
            '1.3 External Interrupts and NVIC Vector Tables',
        },
        {
          pageNum: 2,
          blockCount: 1,
          partial: true,
          warning: 'Incomplete scan region detected on bottom half of page 2.',
          text: '[PARTIAL EXTRACTION · PAGE 2] Module 2: Communication Protocols — UART baud rate generation... [unreadable table cell]',
        },
      ],
    };
  }

  const page1 = {
    pageNum: 1,
    blockCount: 5,
    partial: false,
    warning: null,
    text:
      `[MOCK MODE · 0 CREDITS · Source: ${filename}]\n` +
      'Course Code: CS302 · COMPUTER ARCHITECTURE & EMBEDDED DESIGN\n' +
      'Module 1: Processor Organization\n' +
      '- Single-Cycle vs Multi-Cycle Datapath Design\n' +
      '- Pipelining Hazards and Data Forwarding Paths\n' +
      'Module 2: Memory & Peripherals\n' +
      '- Cache Mapping Strategies (Direct, Associative, Set-Associative)\n' +
      '- Interrupt Vector Handling and DMA Controllers',
  };

  const page2 = {
    pageNum: 2,
    blockCount: 4,
    partial: false,
    warning: null,
    text:
      'Module 3: Serial Communication Buses\n' +
      '- UART Asynchronous Framing and Baud Synchronization\n' +
      '- SPI Clock Polarity, Phase and Chip-Select Arbitration\n' +
      '- I2C Open-Drain Signalling and Clock Stretching',
  };

  const pages = [page1];
  for (let p = 2; p <= processedPages; p++) {
    pages.push({
      ...page2,
      pageNum: p,
      text: p === 2 ? page2.text : `Additional syllabus notes on page ${p}: Revision lab & mini-project milestones.`,
    });
  }

  return {
    status: 'completed',
    warnings: [],
    pageTexts: pages,
  };
}

export function generateMockOrganizedCurriculum({
  pageTexts = [],
  simulateScenario = 'success',
} = {}) {
  const sim = String(simulateScenario || 'success').trim().toLowerCase();

  if (sim === 'duplicates') {
    return {
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content: JSON.stringify({
              warnings: ['Matching topics detected against existing Classroom entries.'],
              subjects: [
                {
                  subject: 'COMPUTER ARCHITECTURE',
                  courseCode: 'CS302',
                  modules: [
                    {
                      moduleName: 'Module 1: Processor Datapath & Control',
                      topics: [
                        {
                          topic: 'Single-Cycle vs Multi-Cycle Datapath Design',
                          subtopics: ['Control signals', 'Cycle timing'],
                          sourcePage: 1,
                          needsReview: false,
                        },
                        {
                          topic: 'Branch Prediction & Speculative Execution',
                          subtopics: ['2-bit saturating counter', 'BTB'],
                          sourcePage: 1,
                          needsReview: false,
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
          },
        },
      ],
    };
  }

  const hasPartial = pageTexts.some((p) => p.partial);
  if (sim === 'partial' || hasPartial) {
    return {
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      choices: [
        {
          message: {
            content: JSON.stringify({
              warnings: [
                'Page 2 was partially extracted; verify Communication Protocols subtopics before importing.',
              ],
              subjects: [
                {
                  subject: 'EMBEDDED SYSTEMS (EC301)',
                  courseCode: 'EC301',
                  modules: [
                    {
                      moduleName: 'Module 1: Microcontroller Foundations',
                      topics: [
                        {
                          topic: 'Harvard vs Von Neumann Bus Architecture',
                          subtopics: ['Memory buses', 'Instruction fetch'],
                          sourcePage: 1,
                          needsReview: false,
                        },
                        {
                          topic: 'GPIO Direction Registers & Pin Multiplexing',
                          subtopics: ['Pull-up config', 'Alternate functions'],
                          sourcePage: 1,
                          needsReview: false,
                        },
                        {
                          topic: 'External Interrupts & NVIC Vector Tables',
                          subtopics: ['Priority preemption', 'ISR latency'],
                          sourcePage: 1,
                          needsReview: false,
                        },
                      ],
                    },
                    {
                      moduleName: 'Module 2: Communication Protocols',
                      topics: [
                        {
                          topic: 'UART Baud Rate Generation & Framing',
                          subtopics: ['Start/stop bits', 'Oversampling (verify unreadable table on p.2)'],
                          sourcePage: 2,
                          needsReview: true,
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
          },
        },
      ],
    };
  }

  // Default rich multi-module extraction
  return {
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    choices: [
      {
        message: {
          content: JSON.stringify({
            warnings: [],
            subjects: [
              {
                subject: 'COMPUTER ARCHITECTURE & EMBEDDED DESIGN (CS302)',
                courseCode: 'CS302',
                modules: [
                  {
                    moduleName: 'Module 1: Processor Organization',
                    topics: [
                      {
                        topic: 'Single-Cycle vs Multi-Cycle Datapath Design',
                        subtopics: ['Instruction steps', 'Control FSM'],
                        sourcePage: 1,
                        needsReview: false,
                      },
                      {
                        topic: 'Pipelining Hazards & Data Forwarding',
                        subtopics: ['RAW hazards', 'Stall cycles'],
                        sourcePage: 1,
                        needsReview: false,
                      },
                    ],
                  },
                  {
                    moduleName: 'Module 2: Memory & Peripherals',
                    topics: [
                      {
                        topic: 'Cache Mapping Strategies (Direct, Associative, Set-Associative)',
                        subtopics: ['Tag/index split', 'Hit ratio'],
                        sourcePage: 1,
                        needsReview: false,
                      },
                      {
                        topic: 'Interrupt Vector Handling & DMA Controllers',
                        subtopics: ['Cycle stealing', 'ISR dispatch'],
                        sourcePage: 1,
                        needsReview: false,
                      },
                    ],
                  },
                  ...(pageTexts.length >= 2
                    ? [
                        {
                          moduleName: 'Module 3: Serial Communication Buses',
                          topics: [
                            {
                              topic: 'UART Asynchronous Framing & Baud Synchronization',
                              subtopics: ['Parity bit', 'Clock drift tolerance'],
                              sourcePage: 2,
                              needsReview: false,
                            },
                            {
                              topic: 'SPI Clock Polarity, Phase & Chip-Select Arbitration',
                              subtopics: ['CPOL/CPHA modes', 'Full-duplex shift'],
                              sourcePage: 2,
                              needsReview: false,
                            },
                            {
                              topic: 'I2C Open-Drain Signalling & Clock Stretching',
                              subtopics: ['7-bit addressing', 'Pull-up resistors'],
                              sourcePage: 2,
                              needsReview: false,
                            },
                          ],
                        },
                      ]
                    : []),
                ],
              },
            ],
          }),
        },
      },
    ],
  };
}
