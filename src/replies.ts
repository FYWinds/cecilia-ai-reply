/** The JSON Schema of the answer the model is held to: an object with exactly `count` replies. */
export function repliesSchema(count: number) {
  return {
    type: 'object',
    properties: { replies: { type: 'array', items: { type: 'string' }, minItems: count, maxItems: count } },
    required: ['replies'],
    additionalProperties: false,
  };
}

/**
 * Anthropic's structured-output grammar rejects `maxItems` and `minItems > 1`, so the schema keeps `minItems: 1`
 * and carries the exact count in its description alongside the system prompt.
 */
export function anthropicRepliesSchema(count: number) {
  return {
    type: 'object',
    properties: {
      replies: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        description: `恰好 ${count} 条候选回复`,
      },
    },
    required: ['replies'],
    additionalProperties: false,
  };
}

/** Google Gemini's OpenAPI-subset `responseSchema` (uppercase types, no `additionalProperties`). */
export function googleRepliesSchema(count: number) {
  return {
    type: 'OBJECT',
    properties: {
      replies: {
        type: 'ARRAY',
        items: { type: 'STRING' },
        minItems: count,
        maxItems: count,
      },
    },
    required: ['replies'],
  };
}

/** The text of a chat completion's first choice; empty when the server answered with another shape. */
export function completionText(body: unknown): string {
  if (!body || typeof body !== 'object' || !('choices' in body) || !Array.isArray(body.choices)) return '';
  const choice: unknown = body.choices[0];
  if (!choice || typeof choice !== 'object' || !('message' in choice)) return '';
  const { message } = choice;
  if (!message || typeof message !== 'object' || !('content' in message)) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .filter(
        (part): part is { type?: unknown; text: string } =>
          Boolean(part) &&
          typeof part === 'object' &&
          'text' in part &&
          typeof part.text === 'string' &&
          (!('type' in part) || part.type === 'text'),
      )
      .map((part) => part.text)
      .join('');
  }
  return '';
}

/**
 * The replies in the model's answer; none when the answer does not follow the schema, as one cut short by the output
 * limit does not. Left to write JSON unchecked, a model gets it wrong every few answers once a persona has it quoting
 * and dashing, so the server is asked to enforce the schema and nothing here guesses at a broken answer.
 */
export function parseReplies(content: string): string[] {
  let answer: unknown;
  try {
    answer = JSON.parse(content);
  } catch {
    return [];
  }
  if (!answer || typeof answer !== 'object' || !('replies' in answer) || !Array.isArray(answer.replies)) return [];
  const replies = answer.replies.filter((reply): reply is string => typeof reply === 'string');
  return [...new Set(replies.map((reply) => reply.trim()).filter(Boolean))];
}
