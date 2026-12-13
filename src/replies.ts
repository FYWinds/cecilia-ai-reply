/** The JSON Schema of the answer the model is held to: an object with exactly `count` replies. */
export function repliesSchema(count: number) {
  return {
    type: 'object',
    properties: { replies: { type: 'array', items: { type: 'string' }, minItems: count, maxItems: count } },
    required: ['replies'],
    additionalProperties: false,
  };
}

/** The text of a chat completion's first choice; empty when the server answered with another shape. */
export function completionText(body: unknown): string {
  if (!body || typeof body !== 'object' || !('choices' in body) || !Array.isArray(body.choices)) return '';
  const choice: unknown = body.choices[0];
  if (!choice || typeof choice !== 'object' || !('message' in choice)) return '';
  const { message } = choice;
  if (!message || typeof message !== 'object' || !('content' in message)) return '';
  return typeof message.content === 'string' ? message.content : '';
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
